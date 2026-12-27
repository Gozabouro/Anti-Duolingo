import * as THREE from 'three'
import {
  approach, atmosphereTimeScale, CENTER, clamp, FrameMeter,
  GLEIS7_ASSETS, moodWeights, MOODS, portraitWidth, QUALITY,
} from './sceneModel'
import type { Look, RenderStats, SceneState } from './sceneModel'

interface RendererOptions {
  readLook: () => Look
  readState: () => SceneState
  onReady: () => void
  onFailure: () => void
  onStats: (stats: RenderStats) => void
}

const FOV = 46
const PORTRAIT_Z = 3.8
const BACKDROP_Z = 13
const MAX_RAIN = QUALITY.high.rainCount

function makeGlowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D context unavailable')
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.13, 'rgba(255,255,255,0.65)')
  gradient.addColorStop(0.38, 'rgba(255,255,255,0.17)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
}

function makeSignTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 144
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D context unavailable')
  context.fillStyle = '#12273b'
  context.fillRect(0, 0, 256, 144)
  context.strokeStyle = '#a7c7d4'
  context.lineWidth = 6
  context.strokeRect(4, 4, 248, 136)
  context.fillStyle = '#d7e4ea'
  context.font = 'bold 25px sans-serif'
  context.fillText('GLEIS', 20, 38)
  context.font = 'bold 90px sans-serif'
  context.fillText('7', 172, 111)
  context.fillStyle = '#6f8796'
  context.fillRect(19, 51, 120, 4)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function disposeScene(scene: THREE.Scene) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      geometries.add(object.geometry)
    }
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments || object instanceof THREE.Sprite) {
      const material = object.material
      for (const entry of Array.isArray(material) ? material : [material]) materials.add(entry)
    }
  })
  geometries.forEach((g) => g.dispose())
  materials.forEach((m) => m.dispose())
}

const portraitVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const portraitFragment = `
  uniform sampler2D calmMap;
  uniform sampler2D suspiciousMap;
  uniform sampler2D hostileMap;
  uniform vec3 weights;
  uniform float focusLight;
  uniform float cold;
  varying vec2 vUv;
  void main() {
    vec4 calm = texture2D(calmMap, vUv);
    vec4 suspicious = texture2D(suspiciousMap, vUv);
    vec4 hostile = texture2D(hostileMap, vUv);
    vec3 rgb = calm.rgb * weights.x + suspicious.rgb * weights.y + hostile.rgb * weights.z;
    rgb *= focusLight;
    float gray = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = mix(rgb, gray * vec3(0.73, 0.94, 1.06), cold * 0.78);
    // Shared alpha matte preserves the silhouette during expression transitions.
    gl_FragColor = vec4(rgb, calm.a);
    #include <colorspace_fragment>
  }
`

/** Imperative, purely visual renderer. No audio, storage of gameplay, or game callbacks. */
export function mountGleis7Renderer(host: HTMLDivElement, options: RendererOptions): () => void {
  let disposed = false
  let failed = false
  let renderer: THREE.WebGLRenderer | null = null
  let scene: THREE.Scene | null = null
  let observer: ResizeObserver | null = null
  let frameId = 0
  let visibilityCleanup: (() => void) | null = null
  let loadWatchdog = 0
  let contextCleanup: (() => void) | null = null
  const textures = new Set<THREE.Texture>()

  const stop = () => {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frameId)
    window.clearTimeout(loadWatchdog)
    observer?.disconnect()
    visibilityCleanup?.()
    contextCleanup?.()
    if (scene) disposeScene(scene)
    textures.forEach((texture) => texture.dispose())
    textures.clear()
    if (renderer) {
      renderer.domElement.remove()
      renderer.dispose()
      renderer.forceContextLoss()
    }
    renderer = null
    scene = null
  }
  const fail = () => {
    if (disposed || failed) return
    failed = true
    stop()
    options.onFailure()
  }

  async function init() {
    loadWatchdog = window.setTimeout(fail, 15000)
    try {
      // The canvas is not inserted until textures and world are ready.
      renderer = new THREE.WebGLRenderer({
        alpha: false, antialias: false, powerPreference: 'default', stencil: false,
      })
      const gpu = renderer
      gpu.setClearColor(0x08131b, 1)
      gpu.outputColorSpace = THREE.SRGBColorSpace
      gpu.domElement.className = 'gleis7-canvas'
      gpu.domElement.setAttribute('aria-hidden', 'true')
      const contextLost = (event: Event) => { event.preventDefault(); fail() }
      gpu.domElement.addEventListener('webglcontextlost', contextLost)
      contextCleanup = () => gpu.domElement.removeEventListener('webglcontextlost', contextLost)

      const loader = new THREE.TextureLoader()
      async function load(url: string) {
        const texture = await loader.loadAsync(url)
        if (disposed) {
          texture.dispose()
          throw new Error('Renderer unmounted')
        }
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = Math.min(2, gpu.capabilities.getMaxAnisotropy())
        textures.add(texture)
        return texture
      }
      const [backdrop, steel, calm, suspicious, hostile] = await Promise.all([
        load(GLEIS7_ASSETS.backdrop), load(GLEIS7_ASSETS.steel),
        ...MOODS.map((mood) => load(GLEIS7_ASSETS.portraits[mood])),
      ])
      if (disposed) return
      const world = new THREE.Scene()
      scene = world
      const camera = new THREE.PerspectiveCamera(FOV, 1, 0.15, 35)
      camera.rotation.order = 'YXZ'
      const halfHeightAt = (distance: number) => Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * distance

      const backdropMaterial = new THREE.MeshBasicMaterial({ map: backdrop, color: 0xffffff })
      const back = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backdropMaterial)
      back.position.z = -BACKDROP_Z
      world.add(back)

      const portraitMaterial = new THREE.ShaderMaterial({
        uniforms: {
          calmMap: { value: calm }, suspiciousMap: { value: suspicious }, hostileMap: { value: hostile },
          weights: { value: new THREE.Vector3(...moodWeights(options.readState().suspicion)) },
          focusLight: { value: 1 }, cold: { value: 0 },
        },
        vertexShader: portraitVertex, fragmentShader: portraitFragment,
        transparent: true, depthWrite: false,
      })
      const portrait = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), portraitMaterial)
      portrait.position.z = -PORTRAIT_Z
      portrait.renderOrder = 2
      world.add(portrait)

      // Solid riveted posts with faces/edges, not moving flat UI elements.
      const steelFace = new THREE.MeshLambertMaterial({ map: steel, color: 0x9caab2 })
      const steelSide = new THREE.MeshLambertMaterial({ color: 0x273c48 })
      const metalEdge = new THREE.MeshLambertMaterial({ color: 0x536875 })
      const postMaterial = [steelSide, steelSide, metalEdge, metalEdge, steelFace, steelSide]
      const makePost = (width: number, depth: number, x: number, z: number) => {
        const group = new THREE.Group()
        group.position.set(x, 0, z)
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(width, 5.8, depth), postMaterial)
        group.add(shaft)
        for (const side of [-1, 1]) {
          const flange = new THREE.Mesh(new THREE.BoxGeometry(0.025, 5.8, depth * 1.25), metalEdge)
          flange.position.x = side * width * 0.5
          group.add(flange)
        }
        world.add(group)
        return group
      }
      const nearLeft = makePost(0.21, 0.21, -0.75, -2.05)
      const midLeft = makePost(0.13, 0.15, -1.6, -6.2)
      const signTexture = makeSignTexture()
      textures.add(signTexture)
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.83, 0.46, 0.06),
        new THREE.MeshBasicMaterial({ map: signTexture, color: 0xb9d2dd }),
      )
      sign.position.set(-1.6, 1.15, -6.05)
      world.add(sign)
      // A low bollard on the track side provides a second close parallax anchor.
      const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 0.2), postMaterial)
      bollard.position.set(1.05, -1.28, -2.8)
      world.add(bollard)

      const ambient = new THREE.AmbientLight(0xa6c8ed, 1.1)
      const key = new THREE.PointLight(0xa7ddff, 8, 13, 2)
      key.position.set(-0.2, 1.9, -1)
      world.add(ambient, key)

      const glowTexture = makeGlowTexture()
      textures.add(glowTexture)
      const glowMaterial = new THREE.SpriteMaterial({
        map: glowTexture, color: 0x6ad9e2, transparent: true, opacity: 0.42,
        depthWrite: false, blending: THREE.AdditiveBlending,
      })
      const distantGlow = new THREE.Sprite(glowMaterial)
      distantGlow.position.set(1.15, 0.03, -11.9)
      distantGlow.scale.setScalar(1.2)
      world.add(distantGlow)
      const reflectedGlow = new THREE.Sprite(glowMaterial.clone())
      reflectedGlow.position.set(0.7, -2.2, -11.8)
      reflectedGlow.scale.set(0.55, 2.2, 1)
      reflectedGlow.material.opacity = 0.16
      world.add(reflectedGlow)

      // World-space rain lines: some distant, some closer, mostly over the tracks.
      const rainData = new Float32Array(MAX_RAIN * 6)
      const drops = Array.from({ length: MAX_RAIN }, (_, index) => {
        const z = -2.4 - Math.random() * 9.5
        return { x: 0.18 + Math.random() * 4.2, y: -3 + Math.random() * 6, z,
          speed: 2.7 + Math.random() * 3.3, length: 0.09 + Math.random() * 0.22, index }
      })
      const rainGeom = new THREE.BufferGeometry()
      const rainAttribute = new THREE.BufferAttribute(rainData, 3).setUsage(THREE.DynamicDrawUsage)
      rainGeom.setAttribute('position', rainAttribute)
      const rainMaterial = new THREE.LineBasicMaterial({
        color: 0xc3e4ee, transparent: true, opacity: 0.32, depthWrite: false,
      })
      const rain = new THREE.LineSegments(rainGeom, rainMaterial)
      rain.frustumCulled = false
      rain.renderOrder = 4
      world.add(rain)

      const meter = new FrameMeter()
      let width = 1
      let height = 1
      let currentQuality = meter.quality
      let portraitSize = 1
      const resize = () => {
        if (disposed) return
        width = Math.max(1, host.clientWidth)
        height = Math.max(1, host.clientHeight)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
        gpu.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[currentQuality].pixelRatio))
        gpu.setSize(width, height, false)
        const backH = halfHeightAt(BACKDROP_Z) * 2 * 1.24
        back.scale.set(Math.max(backH * 1.5, backH * camera.aspect * 1.35), backH, 1)
        const portraitWorldH = halfHeightAt(PORTRAIT_Z) * 2
        portraitSize = portraitWorldH * portraitWidth(width, height) / height
        portrait.scale.set(portraitSize, portraitSize, 1)
        // The artwork's lower crop stays beneath the dialogue panel.
        portrait.position.y = portraitWorldH * (0.50 - 0.125) - portraitSize / 2
        portrait.position.x = -portraitSize * 0.015
        const nearHalfW = halfHeightAt(2.05) * camera.aspect
        nearLeft.position.x = -nearHalfW - 0.055
        midLeft.position.x = -halfHeightAt(6.2) * camera.aspect * 1.1
        sign.position.x = midLeft.position.x + 0.26
        bollard.position.x = halfHeightAt(2.8) * camera.aspect * 1.10
        rainGeom.setDrawRange(0, QUALITY[currentQuality].rainCount * 2)
      }

      host.appendChild(gpu.domElement)
      resize()
      observer = new ResizeObserver(resize)
      observer.observe(host)
      let last = 0
      let lastRendered = 0
      let elapsed = 0
      let look = { ...CENTER }
      let tension = clamp(options.readState().suspicion / 100, 0, 1)
      let cold = 0
      const lightColor = new THREE.Color()
      const neutralColor = new THREE.Color(0xa7ddff)
      const warmColor = new THREE.Color(0xe4b165)
      const hostileColor = new THREE.Color(0xff664e)
      const backdropNeutral = new THREE.Color(0xffffff)
      const backdropWarm = new THREE.Color(0xffddaa)
      const backdropHostile = new THREE.Color(0xe1aaa1)
      const backdropCold = new THREE.Color(0xa0c7d5)
      const draw = (timestamp: number) => {
        if (disposed || document.hidden) return
        frameId = requestAnimationFrame(draw)
        if (lastRendered && timestamp - lastRendered < 1000 / QUALITY[currentQuality].fpsCap - 2) return
        const dt = last ? Math.min((timestamp - last) / 1000, 0.07) : 1 / 60
        last = lastRendered = timestamp
        const state = options.readState()
        const desired = state.locked || state.bulletTime ? CENTER : options.readLook()
        look.x = approach(look.x, desired.x, dt)
        look.y = approach(look.y, desired.y, dt)
        tension = approach(tension, clamp(state.suspicion / 100, 0, 1), dt, 3)
        cold = approach(cold, state.bulletTime ? 1 : 0, dt, 9)
        const clock = dt * atmosphereTimeScale(state.bulletTime)
        elapsed += clock

        // Track the player viewpoint with capped translation and real rotation.
        const yaw = Math.min(0.18, Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * camera.aspect) * 0.60)
        camera.position.set(look.x * 0.29, -look.y * 0.13, 0)
        camera.rotation.set(-look.y * 0.078, -look.x * yaw, 0)

        // Physical proximity and key lighting follow game tension, with no flash.
        const approachFactor = clamp((tension - 0.24) / 0.65, 0, 1)
        portrait.position.z = -PORTRAIT_Z + 0.37 * approachFactor
        const targetWeights = moodWeights(state.suspicion)
        const weights = portraitMaterial.uniforms.weights.value as THREE.Vector3
        weights.set(
          approach(weights.x, targetWeights[0], dt, 6),
          approach(weights.y, targetWeights[1], dt, 6),
          approach(weights.z, targetWeights[2], dt, 6),
        )
        portraitMaterial.uniforms.focusLight.value = approach(
          portraitMaterial.uniforms.focusLight.value, state.speaking ? 1.07 : 0.98, dt, 5,
        )
        portraitMaterial.uniforms.cold.value = cold

        lightColor.copy(neutralColor).lerp(warmColor, clamp((tension - 0.15) / 0.4, 0, 1))
          .lerp(hostileColor, clamp((tension - 0.6) / 0.35, 0, 1)).lerp(neutralColor, cold)
        key.color.copy(lightColor)
        backdropMaterial.color.copy(backdropNeutral)
          .lerp(backdropWarm, clamp((tension - 0.25) / 0.4, 0, 0.25))
          .lerp(backdropHostile, clamp((tension - 0.58) / 0.4, 0, 0.75))
          .lerp(backdropCold, cold * 0.72)
        glowMaterial.color.copy(lightColor)
        glowMaterial.opacity = 0.27 + 0.12 * Math.sin(elapsed * 1.1) + tension * 0.13
        reflectedGlow.material.color.copy(lightColor)
        rainMaterial.opacity = 0.26 + 0.13 * tension
        for (const drop of drops) {
          drop.y -= drop.speed * clock
          if (drop.y < -3.2) drop.y += 6.4
          const i = drop.index * 6
          rainData[i] = drop.x
          rainData[i + 1] = drop.y
          rainData[i + 2] = drop.z
          rainData[i + 3] = drop.x + 0.018
          rainData[i + 4] = drop.y + drop.length
          rainData[i + 5] = drop.z
        }
        rainAttribute.needsUpdate = true
        try {
          gpu.render(world, camera)
        } catch {
          fail()
          return
        }
        const stats = meter.sample(timestamp)
        if (stats) {
          if (stats.quality !== currentQuality) {
            currentQuality = stats.quality
            resize()
          }
          options.onStats(stats)
          if (meter.shouldFallback) fail()
        }
      }

      const visibilityChange = () => {
        cancelAnimationFrame(frameId)
        last = lastRendered = 0
        meter.reset()
        if (!document.hidden && !disposed) frameId = requestAnimationFrame(draw)
      }
      document.addEventListener('visibilitychange', visibilityChange)
      visibilityCleanup = () => document.removeEventListener('visibilitychange', visibilityChange)
      gpu.compile(world, camera)
      gpu.render(world, camera)
      window.clearTimeout(loadWatchdog)
      options.onReady()
      if (!document.hidden) frameId = requestAnimationFrame(draw)
    } catch (error) {
      if (!disposed) {
        console.warn('[Gleis 7] WebGL unavailable; using layered fallback.', error)
        fail()
      }
    }
  }

  void init()
  return stop
}
