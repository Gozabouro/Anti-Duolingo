# SPEC.md — 23:42 : GLEIS 7 (Anti-Duolingo Linguistic Survival PWA)

## 1. Vision & Objectif
Application web mobile-first (format vertical 9:16, prête pour PWA sur Android Chrome) d'apprentissage des langues par simulation de survie sous pression.
- Langue pilote : Allemand (niveau A0 / A1 débutant progressif).
- Ambiance : Thriller léger / Néo-Noir urbain.
- Philosophie SLA : Zéro QCM passif, zéro traduction mot à mot. Approche par lexical chunks tactiques, récupération active sous pression contrôlée (eustress), valve de décompression (Bullet-Time) et répétition espacée narrative (Cicatrices réinjectées).
- Architecture 100 % client-side (zéro backend/serveur, déployable en statique), persistance via `localStorage`, clé API Gemini saisie par l'utilisateur dans les réglages locaux. Architecture modulaire pour brancher ElevenLabs en v2.

## 2. Direction Artistique & Ergonomie (Règle « Zéro Cockpit »)
- Esthétique v0/v1 : Néo-Noir tactile. Fond noir profond (`#0A0A0F`), typographie sans-serif nette, effets de verre dépoli (`backdrop-blur`) et halo lumineux dynamique en arrière-plan selon la jauge de Méfiance (0-40 % Bleu nuit froid, 41-75 % Ambre tendu, 76-100 % Rouge alerte).
- Écran d'arène strictement épuré : uniquement 2 contrôles interactifs en bas d'écran (zone du pouce) : (1) Parler / Champ de saisie rapide, et (2) Bullet-Time (maintenir appuyé). Aucun menu, aucun score chiffré pendant la scène.

## 3. Stack Technique
- Frontend : React + Vite + Tailwind CSS (conteneur centré max-width 430px sur desktop pour simuler le 9:16, plein écran natif sur mobile).
- LLM : API Gemini (`gemini-3.5-flash-lite` ou modèle rapide équivalent) via `fetch` direct côté client avec réponse JSON structurée obligatoire (`responseMimeType: "application/json"`). Clé API saisie dans une modale sur l'Écran 1 et sauvegardée dans `localStorage`.
- Audio & Voix (pour l'Étape 3 uniquement, isolé dans `audioService.ts`) : `window.speechSynthesis` (`de-DE`), Web Speech API Push-to-Talk, Web Audio API (bruit de gare + filtre passe-bas Bullet-Time).

## 4. Scénarios Pilotes (A0/A1)
### Scène 1 : `23:42 — Gleis 7` (Berlin Hauptbahnhof)
- Pitch : Tu dois récupérer une enveloppe dans une consigne bloquée et attraper le dernier train dans 90 secondes. Un agent de sécurité (Herr Weber) t'interpelle, pressé et suspicieux.
- Victoire : Calmer sa méfiance et obtenir qu'il te laisse passer / t'aide avant `00:00`.
- Échec : Chrono à `00:00` OU Méfiance à `100 %`.
- 5 Munitions (Chunks A1) dans La Planque :
  1. [Gagner du temps] `Moment mal, ich schaue kurz...` (Attendez, je regarde vite fait...)
  2. [Désamorcer] `Kein Problem, mein Fehler.` (Pas de problème, c'est ma faute.)
  3. [Expliquer] `Ich suche nur mein Gepäck.` (Je cherche juste mon bagage.)
  4. [Insister poliment] `Es ist wirklich wichtig.` (C'est vraiment important.)
  5. [Faire répéter] `Können Sie das kurz wiederholen?` (Pouvez-vous répéter vite fait ?)

### Scène 2B (Branche Domino si échec) : `00:15 — Hôtel Friedrichstraße`
- Pitch : Tu as raté le train. Tu arrives dans un petit hôtel près de la gare à minuit passé. Le réceptionniste veut fermer et refuse de te donner une chambre sans réservation claire.
- Contrainte Roguelike : Le prompt système reçoit les 2 Cicatrices de la Scène 1 et oriente la conversation pour forcer le joueur à les réutiliser.

## 5. Architecture des 4 Écrans
- Écran 1 (La Planque) : Icône discrète pour la clé API Gemini, brief narratif (3 lignes max), 5 cartes de Munitions A1, switch [ Vocal | Furtif (Métro) ], bouton « ENTRER SUR LE QUAI ».
- Écran 2 (L'Arène) : En haut : Chrono (`01:30`) + Barre de Méfiance (démarre à 35 %). Au centre : Onde sonore animée + texte éphémère en Mode Furtif (apparaît puis s'estompe). En bas : Champ texte ultra-rapide (Mode Furtif) ou bouton Parler (Mode Vocal) + bouton BULLET-TIME (maintenir, 3 charges de Sang-froid).
- Écran 3 (Overlay Bullet-Time) : Ouverture instantanée (0 ms) au maintien du bouton grâce au pré-calcul JSON. Fond verre dépoli, chrono ralenti à 10 %, consomme 1 charge par tour. Affiche : (1) dernière phrase du PNJ avec 1 mot-pivot surligné + nuance courte en français, (2) Option Sûre A1, (3) Option Risquée i+1. Relâcher ferme l'overlay.
- Écran 4 (Autopsie du Légiste & Bifurcateur) : Zéro note scolaire. Affiche les 1-2 Cicatrices critiques + chunk natif d'upgrade (sauvegardé dans `localStorage`). Si échec : [ ↺ REMBOBINER ] ou [ ➔ ASSUMER LA GALÈRE (Scène 2B) ].

## 6. Contrat JSON Strict du Moteur LLM
Le prompt système impose au PNJ (allemand A0/A1 strict, max 12 mots, tolérant aux fautes de frappe et d'accents en Mode Furtif) de répondre EXCLUSIVEMENT avec ce JSON :
{
  "dialogue_de": "Phrase courte en allemand A0/A1 (max 12 mots).",
  "pivot_word": "Le mot-clé allemand le plus critique de dialogue_de.",
  "pivot_hint_fr": "Explication ultra-courte (3-5 mots) en français.",
  "safe_chunk_de": "Un chunk A1 pertinent du deck du joueur.",
  "risky_chunk_de": "Un chunk naturel i+1 plus ambitieux.",
  "risky_chunk_hint_fr": "Intention courte en français du risky_chunk_de.",
  "suspicion_delta": 0,
  "scene_status": "ongoing",
  "scar_detected": {
    "triggered": false,
    "player_attempt": "",
    "native_upgrade_de": "",
    "context_fr": ""
  }
}
- `suspicion_delta` : entier entre -25 et +35.
- `scene_status` : "ongoing" | "victory" | "defeat".

## 7. Plan d'Implémentation Séquentiel
1. Étape 1 : Initialiser Vite + React + Tailwind (layout 9:16 Néo-Noir), manifest PWA basique, créer les 4 écrans et la machine à états (chrono, méfiance, Bullet-Time, `localStorage`).
2. Étape 2 : Brancher l'API Gemini (modale clé API locale) et le contrat JSON strict pour rendre la Scène 1 100 % jouable en Mode Furtif (texte).
3. Étape 3 (PLUS TARD) : Ajouter `audioService.ts` (Web Audio bruit de gare + filtre passe-bas, TTS `de-DE`, Web Speech API Push-to-Talk).
4. Étape 4 (PLUS TARD) : Sauvegarde des Cicatrices et bifurcation vers la Scène 2B avec réinjection dynamique.
