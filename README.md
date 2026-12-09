# 📻 Syntonie — ta playlist devient une radio

Transforme **n'importe quelle playlist** (Spotify Premium, Deezer, Apple Music, ou un fichier exporté) en une **radio infinie rien que pour toi**.

L'app analyse ta playlist (genres, artistes, années, énergie, tempo…), construit ton **profil musical**, puis génère un flux continu de morceaux similaires. Tes **👍 / 👎 / ⏭** affinent la radio en direct, et des **stations** (Énergie, Chill, Focus, Découverte…) biaisent le choix des morceaux.

## 📻 Mes radios (une radio par playlist)

Chaque playlist que tu écoutes devient **sa propre radio**, nommée d'après la playlist (ex. « Rap FR » → **Radio Rap FR**) et animée par un **DJ attitré** (Léa, Max, Nina…). Toutes tes radios sont sauvegardées dans ton navigateur et réapparaissent dans la section **📻 Mes radios** à l'accueil : un clic et la radio reprend instantanément (profil recalculé à partir des morceaux enregistrés).

**Radio ❤️ Titres likés** : dès que tu as aimé au moins 3 morceaux (👍), une radio dédiée apparaît. Elle est analysée **en profondeur** à partir de tes seuls titres likés : profil musical recomputed, genres/énergie/années de tes likes, et le DJ l'annonce comme une radio à part entière.

## ▶️ Lancer l'app

```bash
cd radio-perso
python3 -m http.server 8000
```

Ouvre **http://localhost:8000/** dans ton navigateur.

> Un serveur local est nécessaire (OAuth Spotify + modules ES). N'importe quel serveur statique fait l'affaire (`npx serve`, etc.). Pour la mettre en ligne : GitHub Pages, Netlify, Vercel… (gratuit, en déposant le dossier).

## 👤 Compte Syntonie (synchro multi-appareils)

Bouton **👤 Compte** en haut : crée un compte (e-mail + mot de passe) et tout se synchronise dans le cloud, pour changer d'appareil sans rien refaire :
**tokens Spotify Premium, Client ID, clé ElevenLabs, voix, radios + état d'antenne, titres likés, historique, 👍/👎, réglages DJ**.

Mise en place (gratuite, ~10 min) :
1. Crée un projet sur [console.firebase.google.com](https://console.firebase.google.com) (tier gratuit Spark suffisant).
2. **Authentication** → Sign-in method → activer **E-mail/Mot de passe** et/ou **Google** (bouton « Continuer avec Google » dans l'app). Pour Google : choisir un **e-mail de support** (Paramètres du projet → « E-mail de support du projet »), puis dans Authentication → **Settings → Authorized domains**, ajouter `happybug01.github.io` (sinon la popup est bloquée : `auth/unauthorized-domain`). Aucun client ID à créer : Firebase gère tout.
3. **Firestore Database** → Créer en mode **production** → région `europe-west` → onglet **Règles**, colle (couvre le doc utilisateur ET le cache audio `audio/…`) :
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{userId}/{allPaths=**} {
         allow read, write: if request.auth != null && request.auth.uid == userId;
       }
     }
   }
   ```
   (chaque utilisateur ne voit que SES données — tokens Spotify, clé ElevenLabs, cache des voix : ne partage jamais ton compte)
   > ℹ️ **Storage n'est pas nécessaire** : depuis 2024 il exige le plan payant Blaze. Le cache cloud des voix ElevenLabs passe par **Firestore** (gratuit, inclus dans Spark), sous forme de petits documents `users/{uid}/audio/{key}`.
4. Paramètres du projet → « Vos applications » → ajoute une app **Web** → copie la `firebaseConfig`.
5. Copie `firebase-config.example.js` en `firebase-config.js` et colle la config (laisse `YOUR_API_KEY` = mode local sans compte).

Fonctionnement : l'app reste **local-first** (localStorage), chaque changement pousse vers Firestore (debounced 2 s) quand tu es connecté ; à la connexion sur un nouvel appareil, l'état cloud est rechargé puis l'app se rafraîchit. Sans Firebase configuré, tout marche en local comme avant.

## 🚀 Déployer en ligne gratuitement — Cloudflare Pages (HTTPS auto)

Le site est 100 % statique (`index.html` + modules + `_headers` + `_redirects` + icônes) :

1. Compte sur [dash.cloudflare.com](https://dash.cloudflare.com) → **Pages** → « Create a project » → « Upload assets » (ou branche un repo Git) → sélectionne le dossier `radio-perso/` entier.
2. **Avant d'uploader** : remplis `firebase-config.js` avec ta config Firebase (sinon l'app reste en mode local sans compte).
3. Déploiement terminé → URL `https://<projet>.pages.dev` **en HTTPS automatique** (PWA installable ✅, service worker ✅, ElevenLabs/Spotify/iTunes/Deezer appellent l'API depuis le navigateur ✅).
4. Dashboard Spotify de ton app → Settings → **Redirect URI** = `https://<projet>.pages.dev/` (HTTPS obligatoire hors localhost).
5. Domaine perso plus tard : achat ~2–10 €/an (Cloudflare Registrar, Porkbun) → Pages → Custom domains → Cloudflare gère le certificat HTTPS. Évite freehosting.com (pas de HTTPS fiable) et les sous-domaines gratuits non garantis SSL.
**Voix ElevenLabs mises en cache dans le cloud (Firestore, 100 % gratuit)** : chaque voix/jingle généré est stocké comme document `users/{uid}/audio/{hash}` quand tu es connecté à ton compte. Sur un autre appareil, la même annonce est **lue depuis le cloud au lieu d'être regénérée** → le forfait gratuit de 10 000 caractères/mois n'est presque jamais touché. Cache local LRU (~3 Mo) en complément. (Firebase Storage exigerait le plan payant Blaze — on ne l'utilise pas.)

## 📱 Site web (PWA) + APK Android natif — les deux ✅

Deux versions, **deux vraies expériences** :

- **Site web / PWA** (installable, couvre Android + iOS + desktop) : manifest + service worker + icônes fournis, bouton **📲 Installer l'app**.
- **APK Android 100 % natif** (Kotlin, **pas une WebView**) : ⬇ **[Télécharger Syntonie.apk](https://github.com/happybug01/Syntonie/releases/latest/download/Syntonie.apk)** (build auto à chaque push via `.github/workflows/android.yml`, publié dans la release `apk`).

Ce que l'APK fait **en plus** du site :

| Avantage | Détail |
|---|---|
| 🎧 Lecture en arrière-plan | écran éteint, appli quittée — service média natif (ExoPlayer + WakeLock) |
| 🔒 Écran verrouillé / Bluetooth / Android Auto | contrôles média natifs (MediaSession) |
| 🏠 Widget écran d'accueil | morceau en cours + lecture / suivant depuis l'accueil |
| 📤 Partager → Syntonie | recevez n'importe quel lien musique dans l'app (intent Android) |
| 💾 Hors-ligne | extraits 30 s téléchargés en cache local |
| 🗣️ Voix IA 100 % hors-ligne | TTS système français intégré, aucune clé API requise |
| 🌐 Pas de limite CORS | appels directs Deezer / YouTube (Piped) / iTunes, lecture intégrale YouTube gratuite |
| 🔑 Spotify Premium | connexion OAuth PKCE (Custom Tab), import des playlists |

Installation : télécharge l'APK, ouvre-le, autorise « Installer des applications inconnues » pour ton navigateur/fichiers. Aucune store, aucun compte Play requis.

### 🔄 Mise à jour intégrée à l'APK

L'app vérifie elle-même les nouvelles versions (release GitHub `apk`, fichier `version.json`) dans **🎙️ Antenne → Mise à jour** : version actuelle affichée, bouton « Vérifier », puis téléchargement avec **% / Mo téléchargés / Mo total / Mo restants / Mo/s**, vérification **SHA-256** du fichier, installation via **PackageInstaller** (fenêtre de confirmation système, aucune permission spéciale, **fonctionne dès Android 9 / API 28**), et **suppression automatique de l'ancien APK** une fois la nouvelle version installée et vérifiée (aucun fichier ne s'accumule).

Sources natives : `android/` (AGP 8.7.3, Kotlin, Media3 ExoPlayer). Build local : `cd android && ./gradlew :app:assembleDebug`.

## 🔌 Les 4 façons de se connecter

| Plateforme | Comment | Lecture |
|---|---|---|
| **Spotify** | Bouton « Se connecter » + Client ID (gratuit, 2 min) | **Intégrale** si compte Premium (Web Playback SDK), sinon extraits 30 s |
| **Deezer** | Lien de playlist publique **ou** bouton « Se connecter avec Deezer » | Extraits 30 s ; **intégrale si compte Deezer Premium** (SDK officiel) |
| **Apple Music** | Lien **morceau / album / artiste** (`music.apple.com/fr/song|album|artist/…/ID`) ou liste « Artiste — Titre » | Extraits 30 s via iTunes (lookup par ID) |
| **YouTube · YouTube Music** | Un ou plusieurs liens vidéo (`watch?v=`, `youtu.be`, `music.youtube.com`, `/shorts/`) ou liste « Artiste — Titre » | Titre via oEmbed YouTube (CORS ok, zéro config) → extrait 30 s via Deezer/iTunes. Playlists entières : bloquées sans clé API YouTube (RSS supprimé) → colle les liens vidéo (l'ID d'un lien `watch?v=…&list=…` est extrait auto) ou importe un CSV |
| **SoundCloud** | Liens de morceaux (`soundcloud.com/artiste/titre`), sets (`/sets/…`, best-effort) ou liste collée | Titre via oEmbed SoundCloud (CORS `*`, zéro config) → extrait 30 s via Deezer/iTunes. Sets : API `api.soundcloud.com` avec client_id public intégré (rate-limité). **Chaque utilisateur peut créer son propre Client ID gratuit** : developers.soundcloud.com → compte → New App → copier le Client ID → bouton **« Client ID… »** sur la carte (essayé en priorité, synchronisé avec le compte Syntonie) |
| **Amazon Music** | Liste « Artiste — Titre » copiée depuis l'app (pas d'API publique) ou fichier | Extraits 30 s via Deezer/iTunes |
| **Boomplay · TIDAL · Qobuz** | Lien **Qobuz** album/artiste (le slug du lien est lu) ou liste « Artiste — Titre » | Lien Qobuz → album/artiste retrouvé via Deezer ; extraits 30 s via Deezer/iTunes |
| **Fichier** | CSV / TXT / JSON (export SongShift, Soundiiz, Exportify…) | Extraits 30 s |
| **Démo** | Un clic, aucun compte | Extraits 30 s |

> ℹ️ **Lecture intégrale gratuite via YouTube** : sans compte Premium, Syntonie cherche chaque morceau sur YouTube (recherche sans clé API via des instances publiques Piped/Invidious, CORS ok) et le lit **en entier** avec le lecteur IFrame officiel de YouTube — aucune clé, aucun compte. Chaîne auto (sélecteur « 🔀 Auto » sous le volume) : **Spotify Premium → Deezer (connecté) → YouTube intégral → extrait 30 s**. Modes forcés : « ▶ YouTube intégral » ou « ⏱ Extraits 30 s ». Les choix YouTube sont mis en cache (`rp.yt.map`) et synchronisés avec le compte. Si une vidéo bloque l'intégration, Syntonie retombe automatiquement sur l'extrait 30 s.
>
> Pourquoi des extraits 30 s en dernier recours ? SoundCloud / Amazon / Apple / Boomplay / TIDAL ne donnent pas l'audio complet sans clé API payante côté serveur ; Syntonie résout alors chaque titre en extrait 30 s officiel (Deezer/iTunes).

## 🛠 Spotify (lecture intégrale Premium)

**Un seul Client ID partagé suffit pour tous les utilisateurs** : crée UNE app sur <https://developer.spotify.com/dashboard> → **Create app** (« Syntonie ») → Settings → Redirect URIs :
```
https://happybug01.github.io/Syntonie/
http://localhost:8000/
```
Copie le **Client ID** (public par design en PKCE — jamais le Client Secret) → colle-le dans `spotify-client-id.js` du dépôt → déployé pour tout le monde. Chaque utilisateur clique alors directement **« Se connecter »** et s'autorise avec **son propre compte Spotify** (Premium = lecture intégrale via le Web Playback SDK, extraits 30 s sinon). Le bouton « Client ID… » de l'app permet de surcharger localement.

> ⚠️ **Mode Development** = seules les 25 personnes ajoutées dans *Users and Access* peuvent se connecter. Pour un usage public : demande l'**Extended Quota** (formulaire dans le dashboard Spotify, scopes read + streaming — généralement approuvé vite).

Scopes utilisés : `streaming`, lecture/modification de la lecture, playlists privées, bibliothèque.

> ⚠️ Le bouton lecture du navigateur doit rester sur l'onglet Syntonie pour le lecteur Spotify. Si le SDK n'est pas dispo (compte non Premium), l'app bascule automatiquement sur les extraits 30 s.

## 📻 Multi-playlists : une radio par playlist, identité générée automatiquement

Dans le sélecteur de playlists (Spotify/Deezer connecté), **coche plusieurs playlists** puis « 🎛️ Créer les radios ▶ » : chaque playlist devient une station dans « Mes stations ». Pour chacune, Syntonie analyse le contenu (genres, artistes, clusters k-means, humeur énergie/valence) et génère automatiquement :
- un **nom thématique** (ex. rap → « Boom … », electro → « Voltage/Warehouse … », jazz → « Blue … »),
- un **animateur adapté** au genre (rap → Max, electro → Jules, jazz/chill → Nina, rock → Karim, pop/chanson → Léa…),
- un **jingle** dont le prompt reprend le nom de la station + le genre dominant,
- la **voix** et l'animateur sont stockés par radio (ils se resynchronisent avec le compte).

L'identité est déterministe (même playlist → même nom/animateur). Les radios « Titres likés » et « Démo » gardent leurs noms dédiés.

## 🎙️ Plusieurs moteurs de voix IA (modale « Antenne »)

Toutes les clés restent dans le navigateur (synchronisées avec le compte Syntonie) ; toutes les API passent en CORS depuis le navigateur :

| Moteur | Clé | Gratuit | Notes |
|---|---|---|---|
| **☁️ Google Translate TTS** ⭐ défaut | **aucune** | illimité | voix FR `fr` par défaut (autres langues au choix), lecture directe de l'URL audio (pas de CORS nécessaire). Nécessite `<meta name="referrer" content="no-referrer">` (translate_tts renvoie 404 avec un Referer étranger) |
| **ElevenLabs** | `xi-…` (elevenlabs.io → Profile → API Keys) | 10 000 car./mois | qualité studio + **jingles Sound Generation** mis en cache |
| **Google Cloud TTS** | clé API Google Cloud (console.cloud.google.com, API Text-to-Speech activée) | ~1 000 000 car./mois (Neural2/Studio) | voix FR listées automatiquement (fr-FR-Neural2-*, Studio-*) |
| **Azure Speech** | clé d'abonnement + région (portal.azure.com, ressource Speech) | 500 000 car./mois | voix FR Neural (Denise, Henri, Alain…) via SSML |
| **OpenAI TTS** | `sk-…` (platform.openai.com) | payant | voix alloy/nova/echo…, modèles tts-1 / tts-1-hd |
| **Deepgram Aura** | clé Deepgram (console.deepgram.com) | 200 $ offerts | voix Aura (plutôt anglophones) |
| **Voix du navigateur** | aucune | illimité, 100 % local | `speechSynthesis`, voix FR d'abord — choisie explicitement, jamais en repli silencieux |
| **🧠 Voix Syntonie (IA locale)** | aucune | illimité | **Kokoro TTS en WASM dans le navigateur** (kokoro-js + onnxruntime-web via importmap jsDelivr) : modèle quantized ~90 Mo téléchargé une seule fois depuis Hugging Face (CORS `*`, puis mis en cache par le Cache API → fonctionne ensuite hors-ligne), voix FR `ff_siwis` (+ voix multilingues au choix). 100 % privé : aucun texte ne quitte l'appareil |

Si un moteur devient indisponible (quota atteint, compte free désactivé, clé invalide, réseau), Syntonie bascule **transparente­ment sur un autre moteur cloud sans clé (Google Translate TTS)** avec un toast explicite — jamais sur la voix du navigateur en repli silencieux. Jingle 100 % local (WebAudio) en repli de Sound Generation. Les sons déjà générés restent en cache (local ~3 Mo + cloud via le compte) et sont rejoués gratuitement. Les répliques du DJ sont **déterministes par morceau** (hash artiste+titre) : le préchauffage pendant le morceau en cours tombe exactement sur le cache.

## 🟣 Deezer (compte connecté = playlists privées + Flow + lecture intégrale Premium)

Sans config, Deezer marche déjà avec un simple lien de playlist publique (extraits 30 s via l'API publique, en JSONP car api.deezer.com n'ouvre pas les CORS).

Pour aller plus loin, crée **UNE app** sur <https://developers.deezer.com/> → **My Apps** → **Create App**, coche **Deezer** comme plateforme et mets l'URL du site (`https://happybug01.github.io/Syntonie/`) dans les domaines autorisés. Copie l'**Application ID** (public par design, le SDK gère l'OAuth — jamais de secret) → colle-le dans `deezer-app-id.js` (déployé pour tout le monde) **ou** chaque utilisateur peut le saisir via le bouton **« App ID… »** de la carte Deezer (stocké en localStorage + synchro compte). Chaque utilisateur clique ensuite **« Se connecter avec Deezer »** et s'autorise avec **son propre compte** :

> ⚠️ Deezer bloque parfois temporairement la création de nouvelles applications (« We're not accepting new application creation at this time ») — dans ce cas le mode lien de playlist publique continue de fonctionner sans compte, et l'App ID pourra être ajouté plus tard sans redéploiement.

- **Playlists privées** et bibliothèque perso (les mêmes que dans l'app Deezer),
- **🌊 Flow** : la radio perso officielle de l'utilisateur, passée dans le moteur Syntonie (clustering + enchaînement + animateur IA),
- **Lecture intégrale** via le SDK officiel (`DZ.player`) si l'utilisateur a **Deezer Premium**, extraits 30 s sinon — le SDK gère la bascule tout seul.

Permissions demandées : `basic_access email offline_access manage_library listening_history`.

## 🍎 Apple Music (option avancée)

Pour lire **directement** une playlist Apple Music (liens `music.apple.com/...`), il faut un **Developer Token MusicKit** (compte Apple Developer payant) : colle-le dans la console du navigateur :

```js
localStorage.setItem('rp.apple.devToken', 'eyJhbGciOi…')
```

Sans token, colle simplement la **liste des morceaux** (une ligne `Artiste — Titre` par morceau, export SongShift par ex.) ou importe un fichier CSV.

## 🎙️ Antenne façon vraie radio (sans les pubs)

Chaque radio a son **animateur personnage** (Léa la solaire, Max le cash, Nina la posée, Jules le drôle…) avec **sa propre voix** (chaque radio mémorise la voix choisie au moment de sa création).

Entre les morceaux, l'antenne enchaîne comme une vraie station :
- **Jingles 🎶** générés par IA (ElevenLabs *Sound Generation*, prompt adapté au genre de la radio), **mis en cache** dans le navigateur — au démarrage de la radio : jingle + intro ; puis toutes les ~5 pistes un jingle seul
- **Liners d'antenne 🎙️** : « Il est 14h32 », « Vous écoutez Radio… », « Ici, zéro publicité — que ta musique », « Restez branchés… »
- **Annonces de morceaux** avec le « pourquoi » du choix

Deux moteurs de voix : **ElevenLabs** (clé API, TTS + jingles) ou **voix du navigateur** (gratuit, sans clé, sans jingle). Réglages dans la modale 🎙️ : moteur, voix, fréquence, cases « Jingles IA » et « 💾 Cache », bouton **🔊 Tester** (voix + jingle).

**Gestion du quota (tier gratuit = 10 000 caractères/mois)** :
- La modale affiche ton **quota restant** (`/v1/user/subscription`), avec la date de reset
- On ne génère **que ce qui va être joué** (jamais de génération à l'avance)
- Tout son joué (voix ou jingle) est **mis en cache localement** (LRU ~3 Mo) : rejouer une annonce ou rouvrir une radio ne consomme **plus aucun caractère**
- Si le quota est épuisé (erreur 429/quota) ou à 0 au démarrage d'une radio, l'app **bascule automatiquement sur Google Translate TTS (cloud, gratuit, sans clé)** pour la session, sans interrompre la radio
- Case « 💾 Cache » désactivable si tu préfères ne rien stocker

## 🎙️ DJ vocal (deux moteurs au choix)

Ta radio a maintenant une **voix** : entre les morceaux, un DJ annonce ce qui passe à venir (« On enchaîne avec… ») et explique pourquoi ce morceau a été choisi.

**Moteur 1 — Voix du navigateur (gratuit, sans clé, test immédiat)** : voix françaises du système via `speechSynthesis`. Parfait pour essayer tout de suite.

**Moteur 2 — ElevenLabs (qualité studio)** :
1. Crée une **clé API** sur [elevenlabs.io](https://elevenlabs.io/app/settings/api-keys) (offre gratuite : 10 000 caractères/mois).
2. Dans l'app : **🎙️ Configurer le DJ vocal** → moteur « ElevenLabs » → colle la clé → « Lister mes voix » → choisis une voix (les voix `fr` apparaissent en premier).

Dans les deux cas : active « DJ vocal entre les morceaux », choisis la fréquence (chaque morceau / 1 sur 2 / 1 sur 3), et teste avec **🔊 Tester la voix**. Le voyant 🎙️ s'allume pendant que le DJ parle.

> 🔒 **Sécurité** : ne partage jamais ta clé API (ni avec moi, ni dans un chat) — elle donne accès à ton compte. L'app la stocke uniquement dans le `localStorage` de ton navigateur et ne l'envoie qu'à `api.elevenlabs.io`. En cas de doute, révoque la clé sur elevenlabs.io.

Modèle ElevenLabs par défaut : `eleven_multilingual_v2` (très bon en français). Sans aucun moteur configuré, la radio fonctionne normalement, sans voix.

## 🧠 Comment marche la radio ?

**Analyse complète + clusters** : toute la playlist est analysée et découpée en **clusters par genre** (visibles dans « Mon profil » : `rap ×12`, `pop ×8`…). La file est ordonnée pour que les morceaux **s'enchaînent avec du sens** : recouvrement de genres avec le morceau précédent, énergie/tempo proches (Spotify), même cluster favorisé, et **jamais deux fois le même artiste à la suite**. Quand la radio change de cluster, l'animateur l'annonce (« On passe à autre chose — place au disco 🪩 »).

**Continuité d'antenne** : chaque radio sauvegarde en continu sa file, le morceau en cours et la position de lecture. Si tu quittes et reviens plus tard (même radio rouverte depuis « Mes radios »), tu **reprend exactement où tu t'étais arrêté** — et l'historique global fait que tu ne réentends jamais les mêmes morceaux. À froid, la radio t'« accroche » **au milieu du premier morceau** (position aléatoire), comme quand on allume une vraie radio en cours de titre.

1. **Profil** — à partir de ta playlist : poids des genres, artistes favoris, popularité moyenne, année moyenne, et (Spotify) énergie / danceability / valence / tempo moyens.
2. **Candidats** — la plateforme propose des morceaux : top tracks des artistes de ta playlist + artistes similaires, radios de genres proches, recherche par genre.
3. **Score** — chaque candidat est noté : proximité de genre, popularité, année, distance aux audio-features, **plus tes 👍/👎** (persistés dans `localStorage`). Les morceaux déjà joués sont exclus.
4. **File infinie** — les 6 meilleurs candidats sont mis en file ; à chaque morceau terminé, le suivant est choisi et la file est re-remplie.
5. **« Pourquoi ce morceau »** — l'app explique chaque choix (genre dominant, énergie proche, artiste déjà aimé…).

## 📁 Fichiers

```
radio-perso/
├── index.html      # écrans : connexion, playlists, radio
├── styles.css      # thème sombre "radio"
├── app.js          # câblage UI + contrôles + visualiseur + DJ
├── platforms.js    # Spotify (OAuth PKCE + API), Deezer, Apple/iTunes, import, démo
├── radio.js        # moteur : profil, scoring, file d'attente, stations, feedback
├── dj.js           # DJ vocal ElevenLabs (TTS, voix au choix, répliques FR)
└── player.js       # lecture musique + voix DJ (Spotify SDK ou extraits 30 s)
```

Aucune dépendance, aucun build : HTML + ES modules purs.
