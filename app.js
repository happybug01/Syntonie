// ============================================================
// app.js — câblage de l'interface
// ============================================================
import { spotify, deezer, apple, youtube, soundcloud, amazon, qobuz, boomplay, tidal, parseImport, resolveList, DEMO_TRACKS, fmtTime } from './platforms.js';
import { createRadio, STATIONS, buildProfile, generateIdentity } from './radio.js';
import { Player } from './player.js';
import { dj, PERSONAS, ENGINES, LOCAL_MODELS } from './dj.js';
import { account } from './account.js';

const $ = (s) => document.querySelector(s);

const el = {
  home: $('#screen-home'), radio: $('#screen-radio'),
  statusSpotify: $('#status-spotify'), statusDeezer: $('#status-deezer'),
  statusApple: $('#status-apple'), statusFile: $('#status-file'),
  statusYoutube: $('#status-youtube'), statusSoundcloud: $('#status-soundcloud'), statusAmazon: $('#status-amazon'),
  inputYoutube: $('#input-youtube'), inputSoundcloud: $('#input-soundcloud'), inputAmazon: $('#input-amazon'),
  statusMore: $('#status-more'), inputMore: $('#input-more'),
  btnScClientid: $('#btn-sc-clientid'),
  inputDeezer: $('#input-deezer'), inputApple: $('#input-apple'),
  btnDeezerConnect: $('#btn-deezer-connect'), btnDeezerAppid: $('#btn-deezer-appid'),
  picker: $('#playlist-picker'), pickerTitle: $('#picker-title'),
  pickerSearch: $('#picker-search'), pickerList: $('#picker-list'),
  stationTitle: $('#station-title'), stationSub: $('#station-sub'),
  art: $('#np-art'), artWrap: document.querySelector('.art-wrap'),
  viz: $('#viz'), npTitle: $('#np-title'), npArtist: $('#np-artist'), npWhy: $('#np-why'),
  btnPlay: $('#btn-playpause'), btnSkip: $('#btn-skip'), btnLike: $('#btn-like'), btnDislike: $('#btn-dislike'),
  volume: $('#volume'), seek: $('#seek'), timeCur: $('#time-cur'), timeDur: $('#time-dur'),
  playbackMode: $('#playback-mode'), playbackModeHome: $('#playback-mode-home'), srcBadge: $('#src-badge'),
  stationChips: $('#station-chips'), queueList: $('#queue-list'), nowCluster: $('#now-cluster'),
  profilePanel: $('#profile-panel'), profileGenres: $('#profile-genres'), profileStats: $('#profile-stats'),
  modal: $('#modal-spotify'), redirectUri: $('#redirect-uri'), inputClientId: $('#input-client-id'),
  statusModal: $('#status-modal'), toast: $('#toast'),
  djModal: $('#modal-dj'), djKey: $('#dj-key'), djVoice: $('#dj-voice'), djModel: $('#dj-model'),
  djFreq: $('#dj-freq'), djEnabled: $('#dj-enabled'), djStatus: $('#dj-status'), djLive: $('#dj-live'),
  djEngine: $('#dj-engine'), djJingles: $('#dj-jingles'), djCache: $('#dj-cache'), djQuota: $('#dj-quota'),
  djRegionRow: $('#dj-region-row'), djRegion: $('#dj-region'), djModelRow: $('#dj-model-row'),
  djKeyLink: $('#dj-key-link'),
  djLocalModelRow: $('#dj-local-model-row'), djLocalModel: $('#dj-local-model'), djDownloadModel: $('#dj-download-model'), djLocalModelDesc: $('#dj-local-model-desc'),
  accModal: $('#modal-account'), accStatus: $('#acc-status'), accSync: $('#acc-sync'),
  accFirebaseNote: $('#acc-firebase-note'), btnAccount: $('#btn-account'),
};

let platform = null;
let radio = null;
const player = new Player();
let pickerCtx = null;
let playlistLabel = '';
let playToken = 0;      // invalide les lectures en attente si l'utilisateur skip
let djCounter = 0;
let isFirstTrack = true;

// ---------- persistance : radios & titres likés ----------
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
// échappe une valeur avant insertion dans innerHTML (noms de playlists/artistes = données tierces)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getRadios = () => store.get('rp.radios', []);
const getLikedTracks = () => store.get('rp.likedTracks', []);
const liked = new Set(getLikedTracks().map(t => t.id));
let currentRadioName = 'Radio Perso';
let currentAnimator = PERSONAS[0].name;
let currentVoice = null; // voix propre à la radio {engine, voiceId, sysVoice}
let resumePositionMs = 0; // position de reprise d'une radio déjà écoutée
const warnedDj = new Set(); // moteurs déjà signalés en erreur (toast unique)

const cleanLabel = (s) => (s || 'Perso').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'Perso';
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Vrai nom de station, dérivé de la playlist (généré UNE fois à la création, puis mémorisé avec la radio)
const LIKED_NAMES = ['Cœur FM ❤️', 'Radio Cœur', 'La Fréquence du Cœur', 'Ondes du Cœur ❤️'];
const DEMO_NAMES = ['Syntonie Démo', 'Onde Test 📻', 'Fréquence Démo'];
function stationNameFor(label, kind = 'playlist') {
  if (kind === 'liked') {
    if (!localStorage.getItem('rp.likedRadioName')) localStorage.setItem('rp.likedRadioName', pick(LIKED_NAMES));
    return localStorage.getItem('rp.likedRadioName');
  }
  if (kind === 'demo') return pick(DEMO_NAMES);
  const c = cleanLabel(label);
  const patterns = [
    () => `Radio ${c}`, () => `${c} FM`, () => `Fréquence ${c}`, () => `Ondes ${c}`,
    () => `${c} Live`, () => `${c} Station`, () => `Le ${c} Club`, () => `${c} Vibes`,
    () => `La ${c} Wave`, () => `${c} Sessions`,
  ];
  return pick(patterns)();
}
const platformFor = (id) => (id === 'spotify' && !spotify.hasToken() ? deezer : ({ spotify, deezer, apple, youtube, soundcloud, amazon, qobuz, boomplay, tidal }[id] || deezer));

function saveRadio(platformObj, tracks, label, name, animator) {
  const prev = getRadios().find(r => r.platform === platformObj.id && r.label === label);
  const radios = getRadios().filter(r => !(r.platform === platformObj.id && r.label === label));
  radios.unshift({
    id: prev?.id || 'r' + Date.now(), platform: platformObj.id, label, name, animator,
    voice: prev?.voice || { engine: dj.engine, voiceId: dj.voiceId, sysVoice: dj.sysVoice }, // voix de l'animateur de CETTE radio
    seeds: tracks.slice(0, 100), createdAt: prev?.createdAt || Date.now(),
    state: prev?.state || null, // continuité d'antenne : file + morceau en cours + position
  });
  store.set('rp.radios', radios.slice(0, 20));
  account.touch();
}

// ---------- continuité d'antenne : sauvegarde file/morceau/position ----------
let saveStateTimer = null;
function saveStateNow() {
  if (!radio || !radio.current || !platform) return;
  const rec = getRadios().find(r => r.platform === platform.id && r.label === playlistLabel);
  if (!rec) return;
  rec.state = { queue: radio.queue, current: radio.current, positionMs: Math.floor(player.positionMs), updatedAt: Date.now() };
  store.set('rp.radios', getRadios());
  account.touch();
}
function scheduleSaveState() {
  clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(saveStateNow, 1500);
}
window.addEventListener('beforeunload', saveStateNow);

// ---------- utilitaires UI ----------
let toastTimer = null;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 3500);
}
const setStatus = (node, msg, isErr = false) => {
  node.textContent = msg;
  node.classList.toggle('error', isErr);
  node.classList.toggle('loading', !isErr && /…$|Chargement|Analyse|Résolution|Recherche|Connexion|télécharg/i.test(msg));
};

// ---------- taille de police (A− / A+, persistée + synchro compte) ----------
function applyFontSize(v) {
  v = Math.min(19, Math.max(13, Math.round(v)));
  document.documentElement.style.setProperty('--user-fs', v + 'px');
  localStorage.setItem('rp.fontSize', String(v));
  return v;
}
applyFontSize(+(localStorage.getItem('rp.fontSize') || 15));
const fsStep = (d) => { const v = applyFontSize(+(localStorage.getItem('rp.fontSize') || 15) + d); account.touch(); toast(`Taille du texte : ${v}px`); };
$('#fs-minus').onclick = () => fsStep(-1);
$('#fs-plus').onclick = () => fsStep(1);
$('#fs-minus-2').onclick = () => fsStep(-1);
$('#fs-plus-2').onclick = () => fsStep(1);

// ---------- recherche globale (hero) : un morceau -> une radio ----------
async function globalSearch() {
  const q = $('#global-search').value.trim();
  if (!q) return;
  const btn = $('#btn-global-search');
  btn.disabled = true; btn.textContent = 'Recherche…';
  try {
    const tracks = await resolveList([{ artist: '', title: q }]);
    if (!tracks.length) { toast('Aucun morceau trouvé pour « ' + q + ' » 😕'); return; }
    $('#global-search').value = '';
    startRadio(deezer, tracks, 'Recherche', { name: '🔍 ' + (tracks[0].artist ? tracks[0].artist + ' — ' + tracks[0].title : q) });
  } catch (e) { toast(e.message); }
  finally { btn.disabled = false; btn.textContent = '▶ Écouter'; }
}
$('#btn-global-search').onclick = globalSearch;
$('#global-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); globalSearch(); } });

// ---------- minuterie de sommeil ----------
let sleepTimer = null;
$('#sleep-timer').onchange = (e) => {
  clearTimeout(sleepTimer); sleepTimer = null;
  const m = +e.target.value;
  if (m > 0) {
    sleepTimer = setTimeout(() => {
      player.pause();
      toast('😴 Bonne nuit ! La radio s\'est arrêtée toute seule');
      e.target.value = '0';
    }, m * 60000);
    toast(`😴 Minuterie réglée : arrêt dans ${m} min`);
  }
};

// ---------- partage de la radio par lien (#r=…) ----------
$('#btn-share').onclick = async () => {
  try {
    const rec = getRadios().find(r => r.platform === platform?.id && r.label === playlistLabel);
    const seeds = rec?.seeds || [];
    if (!seeds.length) { toast('Rien à partager pour l\'instant 😕'); return; }
    const lines = seeds.slice(0, 80).map(t => `${t.artist || ''} - ${t.title || ''}`).filter(l => !l.startsWith(' -'));
    const payload = JSON.stringify({ label: playlistLabel, name: currentRadioName, tracks: lines });
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(payload)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const url = location.origin + location.pathname + '#r=' + b64;
    await navigator.clipboard.writeText(url);
    toast('🔗 Lien de ta radio copié ! Envoie-le à un ami 📋');
  } catch { toast('Copie manuelle : ' + location.origin + location.pathname + '#r=…'); }
};
// chargement d'une radio partagée via #r=…
async function loadSharedRadio() {
  if (!location.hash.startsWith('#r=')) return;
  try {
    const b64 = location.hash.slice(3).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const payload = JSON.parse(decodeURIComponent(Array.from(bin, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('')));
    history.replaceState(null, '', location.pathname);
    toast('📻 Chargement de la radio partagée…');
    const items = parseImport((payload.tracks || []).join('\n'));
    const tracks = await resolveList(items, (i, n) => toast(`📻 Radio partagée : résolution ${i}/${n}…`));
    if (tracks.length) startRadio(deezer, tracks, payload.label || 'Radio partagée', { name: payload.name || payload.label || 'Radio partagée 📻' });
    else toast('Impossible de résoudre la radio partagée 😕');
  } catch (e) { console.warn('lien radio partagé:', e.message); }
}
const showScreen = (name) => {
  el.home.classList.toggle('active', name === 'home');
  el.radio.classList.toggle('active', name === 'radio');
};
const PLACEHOLDER_ART = 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='600'><rect width='600' height='600' fill='#1d1d2a'/><text x='300' y='340' font-size='140' text-anchor='middle'>📻</text></svg>`);

// anneau de progression autour du vinyle
const ringFg = document.querySelector('#ring-fg');
const RING_C = 2 * Math.PI * 132;
const setRing = (ratio) => { if (ringFg) ringFg.style.strokeDashoffset = String(RING_C * (1 - Math.min(1, Math.max(0, ratio)))); };

// ============================================================
// CONNEXION — SPOTIFY
// ============================================================
$('#btn-spotify-connect').onclick = async () => {
  setStatus(el.statusSpotify, '');
  try {
    if (!spotify.hasToken()) {
      if (!spotify.clientId) { openModal(); return; }
      await spotify.startAuth(); // redirige vers Spotify
      return;
    }
    setStatus(el.statusSpotify, 'Connecté ✔ chargement de tes playlists…');
    await spotify.me();
    await loadMyPlaylists();
  } catch (e) {
    setStatus(el.statusSpotify, e.message, true);
  }
};

async function loadMyPlaylists() {
  const list = await spotify.myPlaylists();
  const items = [{ id: '__liked__', name: '♥ Mes titres likés', count: '…', cover: '', owner: 'Spotify' }, ...list];
  setStatus(el.statusSpotify, `${list.length} playlists trouvées — coche une ou plusieurs 👇`);
  showPicker('Spotify — coche une ou plusieurs playlists', items, { type: 'spotify', multi: true }, async (item) => {
    setStatus(el.statusSpotify, `Analyse de « ${item.name} »…`);
    const { name, tracks } = await tracksForItem(spotify, item);
    startRadio(spotify, tracks, name, item.id === '__liked__' ? { kind: 'liked' } : {});
  }, (items) => launchRadios(spotify, items));
}

// modale configuration Client ID
function openModal() {
  el.redirectUri.textContent = spotify.redirectUri();
  el.inputClientId.value = spotify.clientId;
  el.modal.classList.remove('hidden');
}
$('#btn-spotify-config').onclick = openModal;
$('#btn-close-modal').onclick = () => el.modal.classList.add('hidden');
$('#btn-copy-redirect').onclick = async () => {
  try { await navigator.clipboard.writeText(el.redirectUri.textContent); toast('Redirect URI copiée 📋'); }
  catch { toast('Copie manuelle : ' + el.redirectUri.textContent); }
};
$('#btn-save-client-id').onclick = () => {
  const v = el.inputClientId.value.trim();
  if (!v) {
    // champ vide = on efface l'override local et on retombe sur le Client ID partagé (committé)
    localStorage.removeItem('rp.spotify.clientId');
    spotify.clientId = spotify.defaultClientId;
    account.touch();
    el.statusModal.classList.remove('error');
    el.statusModal.textContent = 'Override effacé ✔ — retour au Client ID partagé intégré à Syntonie.';
    return;
  }
  spotify.clientId = v;
  localStorage.setItem('rp.spotify.clientId', v);
  account.touch();
  el.statusModal.classList.remove('error');
  el.statusModal.textContent = 'Client ID enregistré ✔ Tu peux maintenant te connecter.';
};

// retour OAuth Spotify au chargement de la page
(async () => {
  if (new URLSearchParams(location.search).get('code')) {
    try {
      if (await spotify.handleCallback()) {
        toast('Spotify connecté ✅');
        await spotify.me();
        await loadMyPlaylists();
      }
    } catch (e) { setStatus(el.statusSpotify, e.message, true); }
  } else if (spotify.hasToken()) {
    setStatus(el.statusSpotify, 'Session Spotify active ✔');
  }
  if (deezer.hasSession()) setStatus(el.statusDeezer, 'Session Deezer active ✔ — bouton « Se connecter avec Deezer » pour tes playlists privées + Flow');
  account.init(); // compte + synchro cloud (no-op si Firebase non configuré)
  updateAccountBtn();
  renderMyRadios();
  loadSharedRadio(); // lien #r=… partagé
})();

// ============================================================
// CONNEXION — DEEZER
// ============================================================
// Connexion compte Deezer (SDK officiel) : playlists privées, bibliothèque, Flow,
// et lecture intégrale via DZ.player si l'utilisateur a Deezer Premium.
el.btnDeezerConnect.onclick = async () => {
  setStatus(el.statusDeezer, '');
  try {
    if (!deezer.appId) {
      setStatus(el.statusDeezer, 'Deezer bloque temporairement la création de nouvelles applications — en attendant, colle un lien de playlist publique ci-dessus (zéro config ✅). Pour les playlists privées + Flow + lecture intégrale Premium : crée une app sur developers.deezer.com dès que c\'est rouvert, puis colle l\'Application ID via le bouton « App ID… ».', true);
      return;
    }
    if (!deezer.hasSession()) {
      setStatus(el.statusDeezer, 'Connexion Deezer… (popup d\'autorisation)');
      await deezer.connect();
    }
    setStatus(el.statusDeezer, 'Connecté ✔ chargement de tes playlists…');
    const list = await deezer.myPlaylists();
    // entrée Flow en haut de la liste : la radio perso officielle Deezer de l'utilisateur
    const items = [
      { id: '__liked__', name: '♥ Mes favoris', count: '…', cover: '', owner: 'deezer' },
      { id: '__flow__', name: '🌊 Flow — ta radio Deezer perso', count: '∞', cover: '', owner: 'deezer' },
      ...list,
    ];
    setStatus(el.statusDeezer, `${list.length} playlists trouvées — choisis-en une 👇`);
    showPicker('Deezer — coche une ou plusieurs playlists', items, { type: 'deezer', multi: true }, async (item) => {
      try {
        if (item.id === '__flow__') {
          setStatus(el.statusDeezer, 'Analyse du Flow…');
          const tracks = await deezer.flowTracks();
          if (!tracks.length) throw new Error('Flow vide.');
          startRadio(deezer, tracks, 'Flow Deezer', { name: stationNameFor('Flow Deezer', 'flow'), kind: 'flow' });
        } else {
          setStatus(el.statusDeezer, `Analyse de « ${item.name} »…`);
          const { name, tracks } = await tracksForItem(deezer, item);
          if (!tracks.length) throw new Error('Playlist vide.');
          startRadio(deezer, tracks, name, item.id === '__liked__' ? { kind: 'liked' } : {});
        }
      } catch (e) { setStatus(el.statusDeezer, e.message, true); }
    }, (items) => launchRadios(deezer, items));
  } catch (e) {
    setStatus(el.statusDeezer, e.message, true);
  }
};

// App ID Deezer saisi manuellement (localStorage) — utile quand Deezer rouvre les créations d'apps
el.btnDeezerAppid.onclick = () => {
  const v = prompt('Application ID Deezer (developers.deezer.com → My Apps → Create App). Public par design, aucun secret :', deezer.appId || '');
  if (v === null) return;
  const t = v.trim();
  if (!t) { localStorage.removeItem('rp.deezer.appId'); deezer.appId = ''; toast('App ID Deezer effacé'); return; }
  deezer.appId = t;
  localStorage.setItem('rp.deezer.appId', t);
  account.touch();
  setStatus(el.statusDeezer, 'App ID enregistré ✔ — bouton « Se connecter avec Deezer » disponible.');
};

$('#btn-deezer-go').onclick = async () => {
  const v = el.inputDeezer.value.trim();
  if (!v) return;
  setStatus(el.statusDeezer, 'Chargement…');
  try {
    if (deezer.playlistIdFrom(v)) {
      const { name, tracks } = await deezer.playlistTracks(v);
      if (!tracks.length) throw new Error('Playlist vide.');
      startRadio(deezer, tracks, name);
    } else {
      const res = await deezer.searchPlaylists(v);
      setStatus(el.statusDeezer, res.length ? `${res.length} playlists trouvées 👇` : 'Aucune playlist trouvée.', !res.length);
      showPicker(`Deezer — « ${v} »`, res, { type: 'deezer' }, async (item) => {
        setStatus(el.statusDeezer, `Analyse de « ${item.name} »…`);
        const { name, tracks } = await deezer.playlistTracks(item.id);
        startRadio(deezer, tracks, name);
      });
    }
  } catch (e) { setStatus(el.statusDeezer, e.message, true); }
};

// ============================================================
// CONNEXION — APPLE MUSIC / LISTE COLLÉE
// ============================================================
$('#btn-apple-go').onclick = async () => {
  const v = el.inputApple.value.trim();
  if (!v) return;
  if (/music\.apple\.com/i.test(v)) {
    setStatus(el.statusApple, 'Lecture du lien Apple Music…');
    try {
      const { name, tracks } = await apple.linkTracks(v);
      if (!tracks.length) throw new Error('Aucun morceau trouvé.');
      startRadio(apple, tracks, 'Apple Music · ' + name);
    } catch (e) { setStatus(el.statusApple, e.message, true); }
  } else {
    const items = parseImport(v);
    if (!items.length) { setStatus(el.statusApple, 'Aucun morceau reconnu dans ce texte.', true); return; }
    setStatus(el.statusApple, `${items.length} morceaux détectés, résolution…`);
    const tracks = await resolveList(items, (i, n) => setStatus(el.statusApple, `Résolution ${i}/${n}…`));
    startRadio(deezer, tracks, 'Apple Music (liste collée)');
  }
};

// ============================================================
// YOUTUBE MUSIC / SOUNDCLOUD / AMAZON MUSIC
// ============================================================
$('#btn-youtube-go').onclick = async () => {
  const v = el.inputYoutube.value.trim();
  if (!v) return;
  setStatus(el.statusYoutube, 'Récupération des titres YouTube…');
  try {
    const { name, tracks } = await youtube.tracksFromInput(v, (i, n) => setStatus(el.statusYoutube, `Analyse ${i}/${n}…`));
    if (!tracks.length) throw new Error('Aucun morceau trouvé.');
    startRadio(youtube, tracks, name);
  } catch (e) { setStatus(el.statusYoutube, e.message, true); }
};

// Client ID SoundCloud optionnel (meilleur accès aux sets) — developers.soundcloud.com
el.btnScClientid.onclick = () => {
  const v = prompt('Client ID SoundCloud (optionnel — developers.soundcloud.com → New App). Public, aucun secret. Laisse vide pour revenir aux IDs publics intégrés :', localStorage.getItem('rp.sc.clientId') || '');
  if (v === null) return;
  const t = v.trim();
  if (!t) { localStorage.removeItem('rp.sc.clientId'); toast('Client ID SoundCloud effacé — retour aux IDs publics'); return; }
  localStorage.setItem('rp.sc.clientId', t);
  account.touch();
  setStatus(el.statusSoundcloud, 'Client ID SoundCloud enregistré ✔ (sera essayé en priorité pour les sets)');
};

$('#btn-soundcloud-go').onclick = async () => {
  const v = el.inputSoundcloud.value.trim();
  if (!v) return;
  setStatus(el.statusSoundcloud, 'Récupération des titres SoundCloud…');
  try {
    const { name, tracks } = await soundcloud.tracksFromInput(v, (i, n) => setStatus(el.statusSoundcloud, `Analyse ${i}/${n}…`));
    if (!tracks.length) throw new Error('Aucun morceau trouvé.');
    startRadio(soundcloud, tracks, name);
  } catch (e) { setStatus(el.statusSoundcloud, e.message, true); }
};

$('#btn-amazon-go').onclick = async () => {
  const v = el.inputAmazon.value.trim();
  if (!v) return;
  setStatus(el.statusAmazon, 'Résolution des morceaux…');
  try {
    const { name, tracks } = await amazon.tracksFromList(v, (i, n) => setStatus(el.statusAmazon, `Résolution ${i}/${n}…`));
    if (!tracks.length) throw new Error('Aucun morceau reconnu.');
    startRadio(amazon, tracks, name);
  } catch (e) { setStatus(el.statusAmazon, e.message, true); }
};

// ============================================================
// BOOMPLAY · TIDAL · QOBUZ (carte groupée)
// ============================================================
$('#btn-more-go').onclick = async () => {
  const v = el.inputMore.value.trim();
  if (!v) return;
  setStatus(el.statusMore, 'Analyse…');
  try {
    let platformObj, res;
    if (/qobuz\.com/i.test(v)) {
      platformObj = qobuz;
      res = await qobuz.linkTracks(v);
    } else if (/tidal\.com|boomplay\.com/i.test(v) && !/\s[-–—]\s/.test(v)) {
      throw new Error('Les liens TIDAL/Boomplay ne contiennent qu\'un ID interne (pas de titre lisible) — colle plutôt la liste « Artiste — Titre » copiée depuis l\'app, ou importe un fichier CSV.');
    } else {
      platformObj = /tidal/i.test(v) ? tidal : (/boomplay/i.test(v) ? boomplay : qobuz);
      const cb = (i, n) => setStatus(el.statusMore, `Résolution ${i}/${n}…`);
      res = await platformObj.tracksFromList(v, cb);
    }
    if (!res.tracks.length) throw new Error('Aucun morceau trouvé.');
    startRadio(platformObj, res.tracks, res.name);
  } catch (e) { setStatus(el.statusMore, e.message, true); }
};

// ============================================================
// IMPORT FICHIER + DÉMO
// ============================================================
$('#input-file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = ''; // reset pour pouvoir re-choisir le même fichier
  if (!f) return;
  setStatus(el.statusFile, `Lecture de ${f.name}…`);
  const items = parseImport(await f.text());
  if (!items.length) { setStatus(el.statusFile, 'Aucun morceau reconnu dans ce fichier.', true); return; }
  setStatus(el.statusFile, `${items.length} morceaux détectés, résolution…`);
  const tracks = await resolveList(items, (i, n) => setStatus(el.statusFile, `Résolution ${i}/${n}…`));
  startRadio(deezer, tracks, f.name);
};

$('#btn-demo').onclick = async (e) => {
  const btn = e.target;
  btn.disabled = true;
  try {
    const items = DEMO_TRACKS.map(([artist, title]) => ({ artist, title }));
    const tracks = await resolveList(items, (i, n) => { btn.textContent = `Résolution ${i}/${n}…`; });
    startRadio(deezer, tracks, 'Démo', { kind: 'demo' });
  } finally { btn.disabled = false; btn.textContent = 'Lancer la démo'; }
};

// ============================================================
// PICKER DE PLAYLISTS
// ============================================================
function showPicker(title, items, ctx, onPick, onPickMulti) {
  pickerCtx = { ...ctx, onPick, onPickMulti, all: items, selected: new Set() };
  el.pickerTitle.textContent = title;
  el.pickerSearch.value = '';
  el.picker.classList.remove('hidden');
  renderPicker(items);
  updatePickerMultiBtn();
  el.picker.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function updatePickerMultiBtn() {
  const b = document.getElementById('picker-multi-go');
  if (!b) return;
  if (pickerCtx && pickerCtx.multi) {
    const n = pickerCtx.selected.size;
    b.classList.remove('hidden');
    b.textContent = `🎛️ Créer ${n} radio${n > 1 ? 's' : ''} ▶`;
    b.disabled = !n;
  } else b.classList.add('hidden');
}
document.getElementById('picker-multi-go')?.addEventListener('click', () => {
  if (!pickerCtx?.onPickMulti || !pickerCtx.selected.size) return;
  const items = [...pickerCtx.selected].map(id => pickerCtx.all.find(i => i.id === id)).filter(Boolean);
  pickerCtx.onPickMulti(items);
});
function renderPicker(items) {
  el.pickerList.innerHTML = '';
  for (const it of items) {
    const li = document.createElement('li');
    const multi = pickerCtx?.multi && it.id !== '__flow__';
    li.innerHTML = `${multi ? '<input type="checkbox" class="pl-check">' : ''}<img src="${esc(it.cover || PLACEHOLDER_ART)}" onerror="this.src='${PLACEHOLDER_ART}'" alt="">
      <div><div class="pl-name"></div><div class="pl-meta">${esc(it.count || 0)} morceaux${it.owner ? ' · ' + esc(it.owner) : ''}</div></div>`;
    li.querySelector('.pl-name').textContent = it.name;
    if (multi) {
      const cb = li.querySelector('.pl-check');
      cb.checked = pickerCtx.selected.has(it.id);
      li.onclick = () => {
        cb.checked = !cb.checked;
        if (cb.checked) pickerCtx.selected.add(it.id); else pickerCtx.selected.delete(it.id);
        updatePickerMultiBtn();
      };
    } else {
      li.onclick = () => pickerCtx && pickerCtx.onPick(it);
    }
    el.pickerList.appendChild(li);
  }
}
el.pickerSearch.addEventListener('input', async () => {
  if (!pickerCtx) return;
  const q = el.pickerSearch.value.trim();
  if (q.length < 2) { renderPicker(pickerCtx.all); return; }
  try {
    const res = pickerCtx.type === 'spotify' ? await spotify.searchPlaylists(q) : await deezer.searchPlaylists(q);
    renderPicker(res);
  } catch { /* garde la liste courante */ }
});

// ============================================================
// DJ VOCAL — multi-moteurs TTS (ElevenLabs, Google, Azure, OpenAI, Deepgram, navigateur)
// ============================================================
// construit le sélecteur de moteurs depuis ENGINES
(() => {
  el.djEngine.innerHTML = '';
  for (const [id, e] of Object.entries(ENGINES)) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = (id === 'browser' ? '💻 ' : '🎙️ ') + e.label + (e.note ? ` — ${e.note}` : '');
    el.djEngine.appendChild(o);
  }
})();

function refreshEngineFields() {
  const e = ENGINES[dj.engine] || {};
  const noKey = dj.engine === 'browser' || dj.engine === 'syntonie' || dj.engine === 'gtranslate';
  el.djKey.placeholder = noKey ? 'Aucune clé nécessaire (100 % local)' : `Clé API ${e.label} (${e.keyHint}) — reste dans ton navigateur`;
  el.djKey.closest('.row').style.display = noKey ? 'none' : '';
  // lien direct vers la page de création de la clé du moteur choisi
  if (el.djKeyLink) {
    if (e.keyUrl) {
      el.djKeyLink.href = e.keyUrl;
      el.djKeyLink.textContent = `🔑 ${e.keyUrlLabel || 'Créer ma clé ' + e.label} ↗`;
      el.djKeyLink.classList.remove('hidden');
    } else el.djKeyLink.classList.add('hidden');
  }
  el.djRegionRow.classList.toggle('hidden', !e.region);
  if (e.region) el.djRegion.value = dj.azureRegion;
  // champ modèle : utile pour elevenlabs / openai / deepgram
  el.djModelRow.style.display = ['elevenlabs', 'openai', 'deepgram'].includes(dj.engine) ? '' : 'none';
  // modèles IA locaux (Kokoro) : seulement pour le moteur syntonie
  const isLocal = dj.engine === 'syntonie';
  el.djLocalModelRow.classList.toggle('hidden', !isLocal);
  el.djLocalModelDesc.classList.toggle('hidden', !isLocal);
  if (isLocal) {
    el.djLocalModel.innerHTML = '';
    for (const [id, m] of Object.entries(LOCAL_MODELS)) {
      const o = document.createElement('option');
      o.value = id; o.textContent = m.label;
      el.djLocalModel.appendChild(o);
    }
    el.djLocalModel.value = dj.localModel;
    el.djLocalModelDesc.textContent = 'ℹ️ ' + (LOCAL_MODELS[dj.localModel]?.desc || '') + ' — voix 🇫🇷 française (ff_siwis) incluse, 100 % hors-ligne ensuite.';
  }
  el.djModel.placeholder = dj.engine === 'openai' ? 'tts-1-hd' : dj.engine === 'deepgram' ? 'aura-asteria-en' : 'eleven_multilingual_v2';
  el.djModel.value = dj.model;
  el.djKey.value = dj.apiKey;
  el.djQuota.textContent = dj.engine === 'browser' ? 'Gratuit, illimité, 100 % local 💻'
    : e.note ? `${e.label} : ${e.note}` : '';
}

function openDjModal() {
  el.djFreq.value = String(dj.frequency);
  el.djEnabled.checked = dj.enabled;
  el.djJingles.checked = dj.jingles;
  el.djCache.checked = dj.cache;
  el.djEngine.value = dj.engine;
  refreshEngineFields();
  el.djModal.classList.remove('hidden');
  refreshDjVoices();
  // quota ElevenLabs (seul moteur avec quota lisible simplement)
  if (dj.engine === 'elevenlabs') {
    el.djQuota.textContent = dj.apiKey ? 'Quota…' : ENGINES.elevenlabs.note;
    dj.quota().then(q => {
      if (dj._quotaOut) { el.djQuota.textContent = '🔋 Compte ElevenLabs bloqué/désactivé → voix du navigateur + jingles locaux (100 % gratuit)'; el.djQuota.classList.add('error'); return; }
      if (!q) { el.djQuota.textContent = dj.apiKey ? 'Quota indisponible (clé invalide ?)' : ENGINES.elevenlabs.note; return; }
      const reset = q.nextReset ? ' · reset le ' + q.nextReset.toLocaleDateString('fr-FR') : '';
      el.djQuota.textContent = q.limit
        ? `Quota ElevenLabs : ${q.used.toLocaleString('fr-FR')} / ${q.limit.toLocaleString('fr-FR')} caractères (${q.tier || 'free'})${reset}`
        : `Quota ElevenLabs : ${q.used.toLocaleString('fr-FR')} caractères utilisés${reset}`;
      el.djQuota.classList.toggle('error', dj.quotaExhausted(q));
    });
  } else {
    refreshEngineFields();
  }
}
$('#btn-dj-home').onclick = openDjModal;
$('#btn-dj-radio').onclick = openDjModal;
$('#dj-close').onclick = () => el.djModal.classList.add('hidden');

async function refreshDjVoices() {
  if (dj.engine === 'browser') {
    const voices = dj.listSystemVoices();
    fillVoiceSelect(voices, dj.sysVoice, (id) => { dj.sysVoice = id; });
    if (!voices.length && 'speechSynthesis' in window && 'addEventListener' in speechSynthesis) {
      // Chrome charge les voix de façon asynchrone (sans écraser les autres handlers)
      speechSynthesis.addEventListener('voiceschanged', refreshDjVoices);
    }
    setStatus(el.djStatus, voices.length ? `${voices.length} voix du système ✔` : 'Aucune voix chargée pour le moment…');
    return;
  }
  // voix statiques (openai/azure/deepgram/syntonie) : pas besoin de clé pour les lister
  const staticVoices = ['openai', 'azure', 'deepgram', 'syntonie', 'gtranslate'].includes(dj.engine);
  if (!dj.apiKey && !staticVoices) { setStatus(el.djStatus, `Colle d'abord ta clé ${ENGINES[dj.engine]?.label || dj.engine} pour lister les voix.`); return; }
  setStatus(el.djStatus, 'Chargement des voix…');
  try {
    const voices = await dj.listVoices();
    fillVoiceSelect(voices, dj.voiceId, (id) => { dj.voiceId = id; }, v => `${v.name}${v.language ? ' · ' + v.language : ''}${v.accent ? ' (' + v.accent + ')' : ''}`);
    setStatus(el.djStatus, `${voices.length} voix ✔`);
  } catch (e) {
    // ElevenLabs/Google sans clé valide : repli sur la liste statique si dispo
    if (staticVoices || dj.engine === 'google') {
      try {
        const voices = await dj.listVoices().catch(() => null) || [];
        if (voices.length) { fillVoiceSelect(voices, dj.voiceId, (id) => { dj.voiceId = id; }); setStatus(el.djStatus, `${voices.length} voix (liste intégrée) ✔`); return; }
      } catch { /* ignore */ }
    }
    setStatus(el.djStatus, e.message, true);
  }
}

function fillVoiceSelect(voices, currentId, onPick, labelFn = (v) => v.name) {
  el.djVoice.innerHTML = '';
  for (const v of voices) {
    const o = document.createElement('option');
    o.value = v.id;
    o.textContent = labelFn(v);
    if (v.id === currentId) o.selected = true;
    el.djVoice.appendChild(o);
  }
  if (!voices.some(v => v.id === currentId) && voices.length) onPick(voices[0].id);
  dj.save();
}

$('#dj-save-key').onclick = () => {
  dj.apiKey = el.djKey.value.trim();
  dj.save();
  setStatus(el.djStatus, 'Clé enregistrée ✔ (uniquement dans ton navigateur + synchro compte)');
  if (dj.apiKey) refreshDjVoices();
};
$('#dj-refresh-voices').onclick = refreshDjVoices;
// statut du chargement de la voix IA locale (Kokoro ~90 Mo)
window.addEventListener('rp-dj-status', (e) => {
  toast(e.detail);
  if (el.djStatus) setStatus(el.djStatus, e.detail);
});
el.djEngine.onchange = () => { dj.engine = el.djEngine.value; dj.save(); refreshEngineFields(); refreshDjVoices(); };
el.djRegion.onchange = () => { dj.azureRegion = el.djRegion.value.trim() || 'westeurope'; dj.save(); };
el.djLocalModel.onchange = () => {
  dj.localModel = el.djLocalModel.value;
  dj.resetLocalModel(); // rechargera le modèle choisi au prochain usage
  dj.save();
  el.djLocalModelDesc.textContent = 'ℹ️ ' + (LOCAL_MODELS[dj.localModel]?.desc || '');
  setStatus(el.djStatus, `Modèle local « ${LOCAL_MODELS[dj.localModel].label} » sélectionné — clique sur ⬇️ Télécharger pour le précharger`);
};
el.djDownloadModel.onclick = async () => {
  const b = el.djDownloadModel;
  b.disabled = true;
  try {
    setStatus(el.djStatus, `⬇️ Téléchargement du modèle ${LOCAL_MODELS[dj.localModel].label}… 0%`);
    await dj.downloadLocalModel(({ ratio, loaded, total, speed }) => {
      const pct = Math.round(ratio * 100);
      const mb = (n) => (n / 1e6).toFixed(1);
      // % + Mo faits / total + Mo restants + vitesse Mo/s
      const txt = total
        ? `${pct}% · ${mb(loaded)} / ${mb(total)} Mo · reste ${mb(total - loaded)} Mo · ${(speed / 1e6).toFixed(1)} Mo/s`
        : `${mb(loaded)} Mo · ${(speed / 1e6).toFixed(1)} Mo/s`;
      setStatus(el.djStatus, `⬇️ Téléchargement… ${txt}`);
    });
    setStatus(el.djStatus, `✅ Modèle ${LOCAL_MODELS[dj.localModel].size} téléchargé et mis en cache — la voix locale fonctionne même hors-ligne`);
  } catch (e) {
    setStatus(el.djStatus, '⚠️ ' + e.message, true);
  } finally { b.disabled = false; }
};
el.djVoice.onchange = () => {
  if (dj.engine === 'browser') dj.sysVoice = el.djVoice.value;
  else dj.voiceId = el.djVoice.value;
  dj.save();
};
el.djModel.onchange = () => { dj.model = el.djModel.value.trim() || dj.model; dj.save(); };
el.djFreq.onchange = () => { dj.frequency = +el.djFreq.value; dj.save(); };
el.djEnabled.onchange = () => { dj.enabled = el.djEnabled.checked; dj.save(); toast(dj.enabled ? '🎙️ Animateur activé' : 'Animateur désactivé'); };
el.djJingles.onchange = () => { dj.jingles = el.djJingles.checked; dj.save(); };
el.djCache.onchange = () => { dj.cache = el.djCache.checked; dj.save(); toast(dj.cache ? '💾 Cache activé : les sons joués seront rejoués gratuitement' : 'Cache désactivé'); };
$('#dj-test').onclick = async () => {
  // le test force un nouvel essai sur le vrai moteur (reset du flag de repli)
  if (dj.engine !== 'browser') { dj._quotaOut = false; dj._lastError = null; dj._lastFallback = null; }
  const label = ENGINES[dj.engine]?.label || dj.engine;
  setStatus(el.djStatus, dj.engine === 'browser' ? 'Voix du navigateur…' : `📡 Envoi à ${label}… (attends le résultat)`);
  let spoke;
  try {
    spoke = await dj.speak('Bonjour ! Vous écoutez ta radio personnelle. Ici, zéro publicité — que de la musique !', (b) => player.playVoice(b));
  } catch (e) { setStatus(el.djStatus, e.message, true); return; }
  if (spoke === false) { setStatus(el.djStatus, '⚠️ ' + (dj._lastError || 'Moteur indisponible') + ' — aucune voix jouée (pas de repli navigateur)', true); return; }
  const used = ENGINES[dj._lastEngine || dj.engine]?.label || dj.engine;
  const v = dj.engine === 'browser' ? dj.sysVoice : dj.voiceId;
  setStatus(el.djStatus, `OK ✔ — moteur : ${used}${v ? ' · voix ' + v : ''}`);
  if (dj.jingles) {
    setStatus(el.djStatus, 'Jingle…');
    const jb = (dj.engine === 'elevenlabs' && dj.apiKey)
      ? await dj.jingle('Syntonie', 'variété')
      : await dj.jingleLocal('Syntonie', 'variété');
    if (jb) { setStatus(el.djStatus, 'Jingle… 🎶'); await player.playVoice(jb); }
  }
};

// ============================================================
// COMPTE SYNTONIE (synchro multi-appareils via Firebase)
// ============================================================
function updateAccountBtn() {
  el.btnAccount.textContent = account.user ? '👤 ' + (account.user.email || 'Compte') : '👤 Compte';
}
function updateAccSync() {
  el.accSync.textContent = account.lastSync
    ? '☁️ Dernière synchro : ' + new Date(account.lastSync).toLocaleString('fr-FR')
    : '☁️ Synchro automatique active';
}
function openAccountModal() {
  el.accModal.classList.remove('hidden');
  const logged = !!account.user;
  document.getElementById('account-form').classList.toggle('hidden', logged);
  document.getElementById('account-user').classList.toggle('hidden', !logged);
  if (logged) document.getElementById('acc-email-view').textContent = account.user.email || '';
  el.accFirebaseNote.textContent = account.enabled
    ? ''
    : '⚠️ Mode local uniquement : remplis firebase-config.js (voir README « Compte ») pour activer les comptes et la synchro.';
  document.getElementById('acc-google').style.display = account.enabled ? '' : 'none';
  updateAccSync();
}
el.btnAccount.onclick = openAccountModal;
$('#acc-close').onclick = () => el.accModal.classList.add('hidden');
window.addEventListener('rp-account', () => { updateAccountBtn(); updateAccSync(); renderMyRadios(); });
$('#acc-login').onclick = async () => {
  el.accStatus.classList.remove('error');
  el.accStatus.textContent = 'Connexion…';
  try {
    await account.login($('#acc-email').value.trim(), $('#acc-pass').value);
    el.accStatus.textContent = 'Connecté ✅ (synchro en cours…)';
  } catch (e) { el.accStatus.textContent = e.message; el.accStatus.classList.add('error'); }
};
$('#acc-signup').onclick = async () => {
  el.accStatus.classList.remove('error');
  el.accStatus.textContent = 'Création du compte…';
  try {
    await account.signup($('#acc-email').value.trim(), $('#acc-pass').value);
    el.accStatus.textContent = 'Compte créé ✅ tes réglages partent dans le cloud';
  } catch (e) { el.accStatus.textContent = e.message; el.accStatus.classList.add('error'); }
};
$('#acc-logout').onclick = async () => { try { await account.logout(); } catch (e) { el.accStatus.textContent = e.message; } };
$('#acc-google').onclick = async () => {
  el.accStatus.classList.remove('error');
  el.accStatus.textContent = 'Connexion Google…';
  try {
    await account.loginGoogle();
    el.accStatus.textContent = 'Connecté avec Google ✅ (synchro en cours…)';
  } catch (e) { el.accStatus.textContent = e.message; el.accStatus.classList.add('error'); }
};
$('#acc-forgot').onclick = async (e) => {
  e.preventDefault();
  const email = $('#acc-email').value.trim();
  if (!email) { el.accStatus.textContent = 'Indique ton e-mail d\'abord.'; el.accStatus.classList.add('error'); return; }
  try { await account.resetPassword(email); el.accStatus.classList.remove('error'); el.accStatus.textContent = 'E-mail de réinitialisation envoyé ✉️'; }
  catch (err) { el.accStatus.textContent = err.message; el.accStatus.classList.add('error'); }
};

// ============================================================
// MES RADIOS (persistées) + RADIO DES TITRES LIKÉS
// ============================================================
function radioItem(name, meta, onclick) {
  const li = document.createElement('li');
  li.innerHTML = `<span class="radio-ico">📻</span><div class="radio-info"><div class="radio-name"></div><div class="radio-meta"></div></div><span class="radio-play">▶</span>`;
  li.querySelector('.radio-name').textContent = name;
  li.querySelector('.radio-meta').textContent = meta;
  li.onclick = onclick;
  return li;
}

function renderMyRadios() {
  const section = document.getElementById('my-radios');
  const list = document.getElementById('radios-list');
  if (!section || !list) return;
  list.innerHTML = '';
  const likedTracks = getLikedTracks();
  if (likedTracks.length >= 3) {
    list.appendChild(radioItem(
      stationNameFor('Titres likés', 'liked'),
      `❤️ ${likedTracks.length} morceaux aimés · profil analysé en profondeur`,
      () => startRadio(deezer, likedTracks, 'Titres likés', { name: stationNameFor('Titres likés', 'liked'), kind: 'liked', ephemeral: true })));
  }
  for (const r of getRadios()) {
    list.appendChild(radioItem(
      r.name,
      `${r.platform} · ${r.seeds?.length || 0} morceaux · 🎙️ ${r.animator || '—'}`,
      () => startRadio(platformFor(r.platform), r.seeds, r.label, { name: r.name, animator: r.animator, voice: r.voice })));
  }
  section.classList.toggle('hidden', list.children.length === 0);
}

// morceaux d'un item du picker : playlist classique, ou ♥ titres likés de la plateforme
async function tracksForItem(platformObj, item) {
  if (item.id === '__liked__') {
    if (platformObj.id === 'spotify') return { name: '♥ Titres likés Spotify', tracks: await spotify.likedTracks() };
    if (platformObj.id === 'deezer') return { name: '♥ Favoris Deezer', tracks: await deezer.likedTracks() };
  }
  const r = await platformObj.playlistTracks(item.id);
  return Array.isArray(r) ? { name: item.name, tracks: r } : r;
}

// ============================================================
// CRÉATION EN MASSE : une radio par playlist cochée, chacune avec
// son identité générée par l'analyse (nom, animateur, jingle…)
// ============================================================
async function launchRadios(platformObj, items) {
  el.picker.classList.add('hidden');
  let created = 0, first = true;
  for (const [i, item] of items.entries()) {
    toast(`📻 ${i + 1}/${items.length} — analyse de « ${item.name} »…`);
    try {
      const { name, tracks } = await tracksForItem(platformObj, item);
      if (!tracks || !tracks.length) continue;
      const prof = buildProfile(tracks);
      const identity = item.id === '__liked__'
        ? { name: stationNameFor(name || item.name, 'liked'), animator: generateIdentity(name || item.name, prof).animator }
        : generateIdentity(name || item.name, prof);
      if (first) {
        first = false;
        startRadio(platformObj, tracks, name || item.name, { name: identity.name, animator: identity.animator });
      } else {
        saveRadio(platformObj, tracks, name || item.name, identity.name, identity.animator);
      }
      created++;
    } catch (e) { console.warn('playlist « ' + item.name + ' »:', e.message); }
  }
  renderMyRadios();
  toast(created ? `✅ ${created} radio${created > 1 ? 's créées' : ' créée'} — dans « Mes stations » 👆` : 'Aucune radio créée 😕');
}

// ============================================================
// LANCEMENT DE LA RADIO
// ============================================================
async function startRadio(platformObj, tracks, label, opts = {}) {
  if (!tracks.length) { toast('Aucun morceau trouvé 😕'); return; }
  platform = platformObj;
  playlistLabel = label;
  // identité de la radio générée par l'analyse de la playlist (nom + animateur adaptés au contenu)
  const identity = (!opts.kind || opts.kind === 'playlist' || opts.kind === 'flow')
    ? generateIdentity(label, buildProfile(tracks)) : null;
  currentRadioName = opts.name || (identity ? identity.name : stationNameFor(label, opts.kind));
  currentAnimator = opts.animator || (identity ? identity.animator : PERSONAS[Math.floor(Math.random() * PERSONAS.length)].name);
  // voix de la radio = moteur ACTUEL ; on garde juste la voix choisie si c'est le même moteur
  // (évite qu'une vieille radio enregistrée du temps du moteur « navigateur » ne colle au navigateur)
  const sv = opts.voice;
  currentVoice = {
    engine: dj.engine,
    voiceId: dj.normVoice(dj.engine, (sv && sv.engine === dj.engine) ? sv.voiceId : ''), // voix FR par défaut, même sur les vieilles radios
    sysVoice: dj.sysVoice,
  };
  if (!opts.ephemeral) saveRadio(platformObj, tracks, label, currentRadioName, currentAnimator);
  // reprise d'antenne si cette radio a déjà été écoutée
  const existing = getRadios().find(r => r.platform === platformObj.id && r.label === label);
  resumePositionMs = existing?.state?.positionMs || 0;
  playToken++;
  djCounter = 0;
  isFirstTrack = true;
  showScreen('radio');

  // lecteur Spotify Premium si dispo (sinon extraits 30 s en fallback)
  if (platformObj.id === 'spotify') {
    player.setupSpotify(async () => {
      if (!spotify.hasToken()) await spotify._refresh();
      return spotify._token().access;
    }, spotify)
      .then(() => toast('Lecteur Spotify Premium actif 🎧 lecture intégrale'))
      .catch((e) => console.warn('SDK Spotify non dispo, extraits 30 s :', e.message));
  }

  // lecteur Deezer (SDK officiel) si connecté : lecture intégrale avec un compte Premium,
  // extraits 30 s sinon — le SDK gère ça tout seul
  if (platformObj.id === 'deezer' && deezer.hasSession() && deezer.appId) {
    player.setupDeezer(deezer)
      .then((ok) => { if (ok) toast('Lecteur Deezer actif 🎧'); })
      .catch((e) => console.warn('SDK Deezer non dispo, extraits 30 s :', e.message));
  }

  radio = createRadio({
    platform: platformObj, seedTracks: tracks, onEvent: handleRadioEvent,
    name: currentRadioName, animator: currentAnimator,
    initial: existing?.state ? { current: existing.state.current, queue: existing.state.queue } : null,
  });
  el.stationTitle.textContent = currentRadioName;
  const p = dj.persona(currentAnimator);
  el.stationSub.textContent = `animée par ${currentAnimator}${p ? ' (' + p.style + ')' : ''} 🎙️ · depuis « ${label} » · ${tracks.length} morceaux analysés` + (identity?.tagline ? ` · ${identity.tagline}` : '');
  renderStations();
  renderProfile();
  toast('📻 Ta radio est prête !');
  // pré-check quota : tier épuisé OU compte bloqué -> voix du navigateur gratuite pour la session
  if (dj.engine === 'elevenlabs' && dj.apiKey && dj.enabled) {
    dj.quota().then(q => {
      if (dj._quotaOut) toast('⚠️ ElevenLabs indisponible sur ce compte — pas de voix IA ce coup-ci (erreur affichée), la radio continue en musique');
      else if (dj.quotaExhausted(q)) { dj._quotaOut = true; toast('⚠️ Quota ElevenLabs atteint — pas de voix IA ce coup-ci, la radio continue en musique'); }
    }).catch(() => {});
  }
  await radio.start();
}

function handleRadioEvent(ev) {
  if (ev.type === 'current') {
    renderNowPlaying(ev.track, ev.reasons);
    if (radio && el.nowCluster) el.nowCluster.textContent = '🎧 ' + radio.clusterOf(ev.track);
    scheduleSaveState();
    void playCurrent(ev.track, ev.reasons);
  } else if (ev.type === 'queue') {
    renderQueue(ev.queue);
  } else if (ev.type === 'profile') {
    renderProfile();
  }
}

el.art.onerror = () => { if (el.art.src !== PLACEHOLDER_ART) el.art.src = PLACEHOLDER_ART; };
function renderNowPlaying(t, reasons) {
  el.art.src = t.albumArt || PLACEHOLDER_ART;
  updateMediaSession();
  el.npTitle.textContent = t.title;
  el.npArtist.textContent = t.artist + (t.album ? ' · ' + t.album : '');
  el.npWhy.textContent = reasons?.length ? 'Pourquoi ce morceau : ' + reasons.slice(0, 3).join(' · ') : '';
  el.npWhy.classList.toggle('hidden', !reasons?.length);
  el.btnLike.classList.toggle('active', liked.has(t.id));
  setRing(0);
  el.seek.value = 0;
  el.seek.style.background = 'rgba(255,255,255,0.12)';
  document.title = '📻 ' + t.title + ' — ' + t.artist;
}

// segment d'antenne avant un morceau : jingle 🎶, parole 🎙️, ou les deux
function chooseSegment(first) {
  if (!dj.jingles) return 'voice';
  if (first) return 'both';          // au démarrage : jingle + intro
  if (djCounter % 5 === 0) return 'jingle';
  if (djCounter % 7 === 0) return 'both';
  return 'voice';
}

// lecture d'un morceau, précédée éventuellement de l'antenne (jingle + voix)
async function playCurrent(track, reasons) {
  const my = ++playToken;
  const first = isFirstTrack;
  isFirstTrack = false;
  djCounter++;

  const voiceEngineOk = dj.engine === 'browser' || dj.engine === 'syntonie' || dj.engine === 'gtranslate' || !!dj.apiKey;
  // voix locale : on ne bloque PAS la radio sur un téléchargement de 92 Mo —
  // si le modèle n'est pas encore en cache, on saute la voix ce coup-ci (la musique passe d'abord)
  let localReady = true;
  if (dj.engine === 'syntonie') {
    localReady = await dj.isLocalModelCached();
    if (!localReady && !warnedDj.has('local-notl')) {
      warnedDj.add('local-notl');
      toast('⬇️ Voix locale : télécharge d\'abord le modèle dans 🎙️ Antenne (bouton ⬇️) — la musique continue sans voix pour l\'instant');
    }
  }
  const wantVoice = dj.enabled && voiceEngineOk && localReady && (first || djCounter % dj.frequency === 0);
  if (wantVoice) {
    el.djLive.textContent = '🎙️';
    el.djLive.classList.remove('hidden');
    try {
      const ctx = {
        station: currentRadioName, radioName: currentRadioName, animator: currentAnimator,
        playlist: playlistLabel, tracksCount: radio?.profile.count || 0,
        artist: track.artist, title: track.title, reasons: reasons || [],
      };
      let seg = chooseSegment(first);
      // 1) jingle IA (ElevenLabs Sound Generation, mis en cache) — repli : jingle 100 % local WebAudio
      if (seg === 'jingle' || seg === 'both') {
        const jb = await dj.jingle(currentRadioName, radio?.profile.topGenre) || await dj.jingleLocal(currentRadioName, radio?.profile.topGenre);
        if (jb) {
          if (my !== playToken) return;
          el.djLive.textContent = '🎶';
          await player.playVoice(jb);
          if (my !== playToken) return;
        } else if (seg === 'jingle') {
          seg = 'voice'; // pas de jingle dispo -> repli sur une réplique
        }
      }
      // 2) parole de l'animateur (intro / transition de cluster / liner / annonce)
      if (seg === 'voice' || seg === 'both') {
        const prevCluster = radio?.previous ? radio.clusterOf(radio.previous) : null;
        const curCluster = radio ? radio.clusterOf(track) : null;
        const text = chooseDjText(ctx, prevCluster, curCluster, first);
        if (my !== playToken) return;
        el.djLive.textContent = '🎙️';
        const spoke = await dj.speak(text, (b) => player.playVoice(b), currentVoice);
        if (my !== playToken) return;
        // repli cloud sur Edge TTS : on le signale UNE fois, clairement
        if (spoke && dj._lastFallback && !warnedDj.has('fallback')) {
          warnedDj.add('fallback');
          toast('🔀 ' + dj._lastFallback);
        }
        // moteur en erreur : on affiche l'erreur UNE fois, et on passe au morceau (pas de voix du navigateur)
        if (spoke === false && dj._lastError && !warnedDj.has(currentVoice.engine)) {
          warnedDj.add(currentVoice.engine);
          toast('⚠️ ' + dj._lastError + ' — pas de voix ce coup-ci, la musique continue 📻');
        }
      }
    } catch (e) {
      console.warn('DJ:', e.message);
    } finally {
      if (my === playToken) { el.djLive.classList.add('hidden'); el.djLive.textContent = '🎙️'; }
    }
  }
  if (my !== playToken) return;
  player.playTrack(track).then(() => {
    if (my !== playToken) return;
    prefetchNextDj(); // préchauffe la réplique suivante pendant la musique
    // continuité d'antenne : on reprend à la position sauvegardée…
    if (resumePositionMs > 1000 && (!track.durationMs || resumePositionMs < track.durationMs - 5000)) {
      player.seek(resumePositionMs);
      setTimeout(() => { if (my === playToken) player.seek(resumePositionMs); }, 900); // retry (SDK Spotify)
      resumePositionMs = 0;
    } else if (first && track.durationMs > 20000) {
      // comme une vraie radio : on accroche le morceau en cours, n'importe où dedans
      const pos = Math.floor(track.durationMs * (0.25 + Math.random() * 0.5));
      player.seek(pos);
      setTimeout(() => { if (my === playToken) player.seek(pos); }, 900);
      resumePositionMs = 0;
    }
  }).catch((e) => {
    console.warn(e);
    toast('Lecture impossible pour ce morceau, suivant…');
    radio?.next();
  });
}

// Choisit la réplique du DJ pour un morceau, de façon DÉTERMINISTE (hash artiste+titre)
// -> le prefetch pendant le morceau précédent tombe toujours sur le bon cache.
function chooseDjText(ctx, prevCluster, curCluster, first) {
  // hash du morceau -> réplique DÉTERMINISTE : le prefetch (warm) tombe pile sur le cache de speak()
  let h = 0;
  for (const c of String(ctx.artist + '|' + ctx.title)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  ctx._h = h;
  if (first) return dj.introLine(ctx);
  if (prevCluster && curCluster && prevCluster !== curCluster && h % 2 === 0)
    return dj.transitionLine({ ...ctx, cluster: curCluster });
  return h % 100 < 22 ? dj.imagingLine(ctx) : dj.nextLine(ctx);
}

// Préchauffe la prochaine réplique pendant la lecture du morceau en cours
function prefetchNextDj() {
  if (!dj.enabled || !radio || !radio.queue?.length) return;
  if (dj.engine === 'browser' || (dj.engine !== 'syntonie' && dj.engine !== 'gtranslate' && !dj.apiKey)) return;
  // voix locale : on ne déclenche jamais un téléchargement de ~92 Mo en plein morceau
  const gate = dj.engine === 'syntonie' ? dj.isLocalModelCached() : Promise.resolve(true);
  gate.then((ok) => {
    if (!ok || !radio || !radio.queue?.length) return;
    const next = radio.queue[0];
    if (!next) return;
    const prevCluster = radio.current ? radio.clusterOf(radio.current) : null;
    const ctx = {
      station: currentRadioName, radioName: currentRadioName, animator: currentAnimator,
      playlist: playlistLabel, tracksCount: radio.profile?.count || 0,
      artist: next.artist, title: next.title, reasons: [],
    };
    const text = chooseDjText(ctx, prevCluster, radio.clusterOf(next), false);
    dj.warm(text, currentVoice); // feu-et-oubli : met en cache pour le prochain morceau
  }).catch(() => {});
}

// ============================================================
// RENDU RADIO
// ============================================================
function renderStations() {
  el.stationChips.innerHTML = '';
  for (const [key, st] of Object.entries(STATIONS)) {
    const c = document.createElement('button');
    c.className = 'chip' + (radio?.stationKey === key ? ' on' : '');
    c.textContent = st.label;
    c.onclick = () => { radio?.setStation(key); renderStations(); };
    el.stationChips.appendChild(c);
  }
}

function renderQueue(queue) {
  el.queueList.innerHTML = '';
  queue.slice(0, 8).forEach((t, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<img src="${esc(t.albumArt || PLACEHOLDER_ART)}" onerror="this.src='${PLACEHOLDER_ART}'" alt="">
      <div><div class="q-title"></div><div class="q-artist"></div></div>`;
    li.querySelector('.q-title').textContent = t.title;
    li.querySelector('.q-artist').textContent = t.artist;
    li.title = '▶ Lire ce morceau maintenant';
    li.onclick = () => { if (radio) { toast('▶ ' + t.title); radio.playAt(i); } };
    el.queueList.appendChild(li);
  });
}

function renderProfile() {
  if (!radio) return;
  const p = radio.profile;
  el.profileGenres.innerHTML = '';
  // clusters détectés dans toute la playlist (ex. rap ×12, pop ×8…)
  for (const c of (p.clusters || []).slice(0, 8)) {
    const chip = document.createElement('span');
    chip.className = 'chip static';
    chip.textContent = `${c.key} ×${c.count}`;
    el.profileGenres.appendChild(chip);
  }
  for (const g of p.seedGenres.slice(0, 12)) {
    const c = document.createElement('span');
    c.className = 'chip static';
    c.textContent = g;
    el.profileGenres.appendChild(c);
  }
  const topArtists = p.seedArtists.slice(0, 5).map(a => a.name.split(',')[0]).join(', ');
  const feats = p.featMean?.energy != null
    ? `<br>énergie moyenne <b>${p.featMean.energy.toFixed(2)}</b> · tempo <b>${Math.round(p.featMean.tempo)} BPM</b> · valence <b>${p.featMean.valence.toFixed(2)}</b>`
    : '';
  el.profileStats.innerHTML =
    `<b>${esc(p.count)}</b> morceaux analysés<br>` +
    `artistes principaux : <b>${esc(topArtists || '—')}</b><br>` +
    (p.popMean != null ? `popularité moyenne <b>${Math.round(p.popMean)}/100</b><br>` : '') +
    (p.yearMean ? `année moyenne <b>${Math.round(p.yearMean)}</b>` : '') + feats;
}

// ---------- contrôles ----------
el.btnPlay.onclick = async () => { try { await player.toggle(); } catch (e) { toast(e.message); } };
el.btnSkip.onclick = () => { player.stopVoice(); dj.stop(); playToken++; radio?.skip(); };
el.btnLike.onclick = () => {
  if (!radio?.current) return;
  const t = radio.current;
  if (liked.has(t.id)) {
    liked.delete(t.id);
    store.set('rp.likedTracks', getLikedTracks().filter(x => x.id !== t.id));
  } else {
    liked.add(t.id);
    const lt = getLikedTracks().filter(x => x.id !== t.id);
    lt.unshift(t);
    store.set('rp.likedTracks', lt.slice(0, 300));
  }
  el.btnLike.classList.toggle('active', liked.has(t.id));
  radio.like();
  account.touch();
  toast(liked.has(t.id) ? '👍 Aimé ! La radio s\'adapte + alimente la radio Cœur ❤️.' : '👍 retiré');
  if (el.home.classList.contains('active')) renderMyRadios();
};
el.btnDislike.onclick = () => { radio?.dislike(); toast('👎 Noté — la radio évitera ce style'); };
el.volume.oninput = () => { player.setVolume(+el.volume.value); player.voice.volume = +el.volume.value / 100; };
el.seek.oninput = () => {
  const d = player.durationMs;
  if (d) player.seek((el.seek.value / 1000) * d);
};
$('#btn-back').onclick = () => { saveStateNow(); player.stopVoice(); dj.stop(); playToken++; showScreen('home'); renderMyRadios(); };
el.profilePanel && ($('#btn-profile-toggle').onclick = () => el.profilePanel.classList.toggle('hidden'));

player.on('ended', () => radio?.next());

// ============================================================
// MOBILE COMPLÈTE : Media Session (écran verrouillé / notif),
// Wake Lock (écran allumé en lecture), gestes tactiles sur le vinyle,
// bannière d'installation iOS, raccourcis ?demo=1 / ?dj=1
// ============================================================
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const t = radio?.current;
  try {
    navigator.mediaSession.metadata = t ? new MediaMetadata({
      title: t.title || 'Syntonie',
      artist: t.artist || '',
      album: currentRadioName,
      artwork: [
        { src: t.albumArt || 'icon-192.png', sizes: '192x192' },
        { src: t.albumArt || 'icon-512.png', sizes: '512x512' },
      ],
    }) : new MediaMetadata({ title: 'Syntonie', artist: 'Ta radio perso', album: 'Syntonie' });
    navigator.mediaSession.playbackState = player.playing ? 'playing' : 'paused';
  } catch { /* ignore */ }
}
for (const [act, h] of [
  ['play', () => player.resume()],
  ['pause', () => player.pause()],
  ['stop', () => player.pause()],
  ['nexttrack', () => { player.stopVoice(); dj.stop(); playToken++; radio?.skip(); }],
  ['previoustrack', () => player.seek(0)],
]) { try { navigator.mediaSession?.setActionHandler?.(act, h); } catch { /* action non supportée */ } }

let wakeLock = null;
async function setWakeLock(on) {
  try {
    if (on && 'wakeLock' in navigator && !document.hidden) wakeLock = await navigator.wakeLock.request('screen');
    else if (wakeLock) { await wakeLock.release().catch(() => {}); wakeLock = null; }
  } catch { /* Wake Lock non dispo (iOS…) */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && player.playing) setWakeLock(true); });

player.on('play', () => { setWakeLock(true); updateMediaSession(); });
player.on('pause', () => { setWakeLock(false); updateMediaSession(); });

// gestes sur le vinyle : 👆 double-tap = play/pause · swipe droite = 👍 · swipe gauche = ⏭
(() => {
  const aw = el.artWrap;
  if (!aw) return;
  let sx = 0, sy = 0, lastTap = 0;
  aw.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
  aw.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const now = Date.now();
      if (now - lastTap < 300) { lastTap = 0; el.btnPlay.onclick(); } else lastTap = now;
      return;
    }
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx > 0) el.btnLike.onclick(); else el.btnSkip.onclick();
    }
  }, { passive: true });
})();

// bannière d'installation sur iOS Safari (pas de beforeinstallprompt sur iOS)
(() => {
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const hint = document.getElementById('ios-install-hint');
  if (hint && isIOS && !standalone && !sessionStorage.getItem('rp.iosHint')) {
    hint.classList.remove('hidden');
    document.getElementById('ios-hint-close').onclick = () => { hint.classList.add('hidden'); sessionStorage.setItem('rp.iosHint', '1'); };
  }
})();
// raccourcis manifest : ?demo=1 lance la démo, ?dj=1 ouvre la modale antenne
(() => {
  const q = new URLSearchParams(location.search);
  if (q.get('demo')) setTimeout(() => document.getElementById('btn-demo')?.click(), 400);
  if (q.get('dj')) setTimeout(() => openDjModal(), 400);
})();
let lastStateSave = 0;
player.on('tick', () => {
  const d = player.durationMs, p = player.positionMs;
  el.timeCur.textContent = fmtTime(p);
  el.timeDur.textContent = fmtTime(d);
  if (d && document.activeElement !== el.seek) el.seek.value = Math.round((p / d) * 1000);
  if (d) {
    const r = Math.min(1, p / d);
    setRing(r);
    // remplissage de la barre de progression
    el.seek.style.background = `linear-gradient(90deg, var(--accent) ${r * 100}%, rgba(255,255,255,0.12) ${r * 100}%)`;
  }
  if (Date.now() - lastStateSave > 5000) { lastStateSave = Date.now(); scheduleSaveState(); } // position toutes les 5 s
});
player.on('play', () => {
  el.btnPlay.textContent = '⏸'; el.artWrap.classList.add('playing');
  // badge de la source audio réellement utilisée
  const label = { spotify: 'Spotify Premium', deezer: 'Deezer', youtube: '▶ YouTube intégral', html: '⏱ extrait 30 s' }[player.mode] || player.mode;
  if (el.srcBadge) el.srcBadge.textContent = label;
});
player.on('pause', () => { el.btnPlay.textContent = '▶'; el.artWrap.classList.remove('playing'); });

// ---------- source audio (auto / YouTube intégral / extraits 30 s) ----------
// Deux sélecteurs (accueil + écran radio) synchronisés via rp.playback
const PLAYBACK_MSGS = {
  auto: '🔀 Source auto : Premium si dispo, sinon YouTube intégral gratuit, sinon extrait 30 s',
  youtube: '▶ Morceaux entiers via YouTube (gratuit, sans compte) — idéal sans Premium',
  preview: '⏱ Extraits 30 s uniquement',
};
function setPlaybackMode(v, announce) {
  localStorage.setItem('rp.playback', v);
  if (el.playbackMode.value !== v) el.playbackMode.value = v;
  if (el.playbackModeHome && el.playbackModeHome.value !== v) el.playbackModeHome.value = v;
  account.touch();
  if (announce) toast(PLAYBACK_MSGS[v]);
}
el.playbackMode.value = localStorage.getItem('rp.playback') || 'auto';
el.playbackMode.onchange = () => setPlaybackMode(el.playbackMode.value, true);
if (el.playbackModeHome) {
  el.playbackModeHome.value = el.playbackMode.value;
  el.playbackModeHome.onchange = () => setPlaybackMode(el.playbackModeHome.value, true);
}

// ---------- PWA : service worker + installation ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  const b = document.getElementById('btn-install');
  if (b) b.classList.remove('hidden');
});
window.addEventListener('appinstalled', () => {
  const b = document.getElementById('btn-install');
  if (b) b.classList.add('hidden');
  toast('📲 Radio Perso installée !');
});
document.getElementById('btn-install')?.addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  document.getElementById('btn-install').classList.add('hidden');
});

// ---------- popup d'installation : APK Android natif sur Android, PWA ailleurs ----------
(() => {
  const pop = document.getElementById('install-pop');
  if (!pop) return;
  if (localStorage.getItem('rp.installPop')) return; // l'utilisateur a fermé
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) return; // déjà installée en standalone
  const ua = navigator.userAgent || '';
  const isAndroid = /android/i.test(ua);
  const isIOS = /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua);
  const isMobile = isAndroid || isIOS || /mobile/i.test(ua);

  const title = document.getElementById('install-pop-title');
  const args = document.getElementById('install-pop-args');
  const how = document.getElementById('install-pop-how');
  const cta = document.getElementById('install-pop-cta');
  const APK_URL = 'https://github.com/happybug01/Syntonie/releases/latest/download/Syntonie.apk';
  const rows = (list) => list.map(([i, t]) => `<li><span class="ico">${i}</span>${t}</li>`).join('');

  if (isAndroid) {
    title.textContent = '📱 Installe l’app Syntonie (APK Android)';
    args.innerHTML = rows([
      ['🎧', 'Lecture en arrière-plan, même écran éteint'],
      ['🔒', 'Contrôles écran verrouillé, Bluetooth et Android Auto'],
      ['🏠', 'Widget sur l’écran d’accueil (lecture / suivant)'],
      ['📤', '« Partager → Syntonie » depuis n’importe quelle appli'],
      ['💾', 'Extraits 30 s en cache pour le hors-ligne'],
      ['🗣️', 'Voix de l’animateur 100 % locale, aucune clé API'],
      ['🔄', 'Mise à jour intégrée : vérif auto, téléchargement avec % / Mo/s, install en un geste (Android 9+)'],
    ]);
    how.innerHTML = '<b>Comment faire :</b> 1) touche <b>⬇ Télécharger l’APK</b> · 2) ouvre le fichier téléchargé · 3) autorise <b>« Installer des applications inconnues »</b> pour ton navigateur · 4) ouvre <b>Syntonie</b>. Gratuit, ~10 Mo, aucun compte Play requis.';
    cta.textContent = '⬇ Télécharger l’APK';
    cta.href = APK_URL;
    cta.setAttribute('download', 'Syntonie.apk');
  } else {
    title.textContent = '📲 Installe Syntonie comme une vraie appli';
    args.innerHTML = rows([
      ['🏠', 'Une vraie icône sur ton écran d’accueil / bureau'],
      ['🚀', 'Ouverture plein écran, sans barre de navigateur'],
      ['⚡', 'Interface en cache : plus rapide, partiellement hors-ligne'],
      ['🎙️', 'Tes radios perso + animateur IA + jingles, zéro pub'],
    ]);
    const steps = isIOS
      ? '<b>iPhone / iPad (Safari) :</b> bouton <b>Partager ⬆️</b> en bas → <b>« Sur l’écran d’accueil »</b> → <b>Ajouter</b>.'
      : isMobile
        ? '<b>Mobile :</b> menu <b>⋮</b> du navigateur → <b>« Installer l’appli »</b> ou <b>« Ajouter à l’écran d’accueil »</b>.'
        : '<b>Ordinateur :</b> icône <b>⬇</b> dans la barre d’adresse → <b>« Installer »</b>.';
    how.innerHTML = `<b>Comment faire :</b> ${steps}`;
    cta.textContent = '📲 Installer l’app';
    cta.href = '#';
    cta.onclick = async (e) => {
      e.preventDefault();
      if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; }
      else toast(isIOS ? 'Safari : Partager ⬆️ → « Sur l’écran d’accueil »' : 'Menu ⋮ → « Installer l’appli »');
    };
  }

  const close = () => { pop.classList.add('hidden'); localStorage.setItem('rp.installPop', '1'); };
  document.getElementById('install-pop-x').onclick = close;
  document.getElementById('install-pop-close').onclick = close;
  pop.addEventListener('click', (e) => { if (e.target === pop) close(); });
  setTimeout(() => pop.classList.remove('hidden'), 1400);
})();

// ---------- raccourcis clavier (écran radio) ----------
document.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (!el.radio.classList.contains('active')) return;
  if (e.code === 'Space') { e.preventDefault(); el.btnPlay.onclick(); }
  else if (e.key === 'ArrowRight') { el.btnSkip.onclick(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); el.btnLike.onclick(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); el.btnDislike.onclick(); }
});

// ---------- visualiseur ----------
const cv = el.viz.getContext('2d');
(function drawViz() {
  requestAnimationFrame(drawViz);
  const W = el.viz.width, H = el.viz.height, bars = 48, bw = W / bars;
  cv.clearRect(0, 0, W, H);
  const data = player.getAnalyserData();
  const t = Date.now() / 250;
  for (let i = 0; i < bars; i++) {
    let v;
    if (data && player.playing && data.some(x => x > 0)) v = data[Math.floor((i / bars) * data.length)] / 255;
    else v = player.playing ? 0.12 + 0.1 * (0.5 + 0.5 * Math.sin(t + i * 0.7)) : 0.04;
    const h = Math.max(2, v * H * 0.92);
    cv.fillStyle = `hsl(${150 - i * 1.6}, 85%, ${45 + v * 25}%)`;
    cv.fillRect(i * bw + 1, H - h, bw - 2, h);
  }
})();
