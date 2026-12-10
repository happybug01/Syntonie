// ============================================================
// app2.js — seconde moitié de l'app (chargée après app.js).
// Les bindings communs viennent du pont window.SYN exposé par app.js.
// ============================================================
import { buildProfile, generateIdentity, assignCluster } from './radio.js';

const SYN = window.SYN;
const { el, player, toast, account, dj, spotify, deezer, youtube,
        openDjModal, scheduleSaveState, setRing, fmtTime } = SYN;
window.SYN_updateMediaSession = updateMediaSession; // déclaration hoistée ci-dessous

// ============================================================
// MOBILE COMPLÈTE : Media Session (écran verrouillé / notif),
// Wake Lock (écran allumé en lecture), gestes tactiles sur le vinyle,
// bannière d'installation iOS, raccourcis ?demo=1 / ?dj=1
// ============================================================
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const t = SYN.radio?.current;
  try {
    navigator.mediaSession.metadata = t ? new MediaMetadata({
      title: t.title || 'Syntonie',
      artist: t.artist || '',
      album: SYN.currentRadioName,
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
  ['nexttrack', () => { player.stopVoice(); dj.stop(); SYN.playToken++; SYN.radio?.skip(); }],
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
  const APK_URL = 'Syntonie.apk';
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
  const dejaVu = localStorage.getItem('rp.visited') === '1';
  localStorage.setItem('rp.visited', '1');
  setTimeout(() => { if (!localStorage.getItem('rp.installPop')) pop.classList.remove('hidden'); }, dejaVu ? 8000 : 30000);
})();

// ---------- raccourcis clavier (tous écrans) ----------
const openModalEl = () => document.querySelector('.modal:not(.hidden)') || (!document.getElementById('install-pop').classList.contains('hidden') ? document.getElementById('install-pop') : null);
document.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
  // Échap : ferme la modale/popup ouverte, sinon retour accueil depuis l'écran radio
  if (e.key === 'Escape') {
    const m = openModalEl();
    if (m) { e.preventDefault(); m.classList.add('hidden'); if (m.id === 'install-pop') localStorage.setItem('rp.installPop', '1'); return; }
    if (el.radio.classList.contains('active') && !typing) { e.preventDefault(); el.btnBack?.click(); }
    return;
  }
  if (typing) return;
  // "?" : aide · "/" : focus sur la recherche
  if (e.key === '?') { e.preventDefault(); document.getElementById('btn-help')?.click(); return; }
  if (e.key === '/') { e.preventDefault(); document.getElementById('global-search')?.focus(); return; }
  if (!el.radio.classList.contains('active')) return;
  if (e.code === 'Space') { e.preventDefault(); el.btnPlay.onclick(); }
  else if (e.key === 'ArrowRight') { el.btnSkip.onclick(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); el.btnLike.onclick(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); el.btnDislike.onclick(); }
});

// ---------- modale aide ----------
(() => {
  const open = () => el.helpModal.classList.remove('hidden');
  document.getElementById('btn-help').onclick = open;
  document.getElementById('help-close').onclick = () => el.helpModal.classList.add('hidden');
  el.helpModal.addEventListener('click', (e) => { if (e.target === el.helpModal) el.helpModal.classList.add('hidden'); });
})();

// ---------- accessibilité des modales : focus à l'ouverture ----------
(() => {
  let lastFocus = null;
  const wrap = (openFn) => function (...a) {
    lastFocus = document.activeElement;
    const r = openFn.apply(this, a);
    const m = document.querySelector('.modal:not(.hidden) .modal-box');
    const f = m?.querySelector('input, select, button:not([id$="-close"])');
    (f || m)?.focus?.();
    return r;
  };
  for (const k of ['openDjModal']) if (typeof SYN[k] === 'function') SYN[k] = wrap(SYN[k]);
  // modales spotify / compte / aide : focus à l'ouverture via délégation
  document.querySelectorAll('.modal').forEach((m) => {
    const obs = new MutationObserver(() => {
      if (!m.classList.contains('hidden')) {
        lastFocus = document.activeElement;
        const f = m.querySelector('.modal-box input, .modal-box select, .modal-box .btn.primary') || m.querySelector('.modal-box');
        setTimeout(() => f?.focus?.(), 60);
      }
    });
    obs.observe(m, { attributes: true, attributeFilter: ['class'] });
  });
  // Échap déjà géré globalement ; on restaure le focus à la fermeture
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && lastFocus && document.querySelector('.modal:not(.hidden)') === null) {
      setTimeout(() => lastFocus?.focus?.(), 60);
    }
  });
  // aria-live sur tous les statuts (annonces lisibles par les lecteurs d'écran)
  document.querySelectorAll('.status').forEach((n) => n.setAttribute('aria-live', 'polite'));
})();

// ---------- recherche globale (déplacée depuis app.js) + historique ----------
window.SYN_renderSearchHistory = function () {
  const dl = document.getElementById('search-history');
  if (!dl) return;
  try {
    const h = JSON.parse(localStorage.getItem('rp.searches') || '[]');
    dl.innerHTML = h.map((q) => `<option value="${q.replace(/"/g, '&quot;')}">`).join('');
  } catch (e) {}
};
window.SYN_globalSearch = async function () {
  const inp = document.getElementById('global-search');
  const q = inp.value.trim();
  if (!q) return;
  const btn = document.getElementById('btn-global-search');
  btn.disabled = true; btn.textContent = 'Recherche…';
  try {
    const tracks = await resolveList([{ artist: '', title: q }]);
    if (!tracks.length) { toast('Aucun morceau trouvé pour « ' + q + ' » 😕'); return; }
    try {
      const h = JSON.parse(localStorage.getItem('rp.searches') || '[]');
      h.unshift(q); localStorage.setItem('rp.searches', JSON.stringify([...new Set(h)].slice(0, 8)));
      window.SYN_renderSearchHistory();
    } catch (e) {}
    inp.value = '';
    SYN.startRadio(SYN.deezer, tracks, 'Recherche', { name: '🔍 ' + (tracks[0].artist ? tracks[0].artist + ' — ' + tracks[0].title : q) });
  } catch (e) { toast(e.message); }
  finally { btn.disabled = false; btn.textContent = '▶ Écouter'; }
};
window.SYN_renderSearchHistory();

// ---------- minuterie de sommeil (déplacée depuis app.js) + chip compte à rebours ----------
(() => {
  const sel = document.getElementById('sleep-timer');
  const chip = document.getElementById('sleep-chip');
  if (!sel) return;
  let timer = null;
  window.SYN_sleepDeadline = 0;
  sel.onchange = (e) => {
    clearTimeout(timer); timer = null;
    window.SYN_sleepDeadline = 0;
    chip.classList.add('hidden');
    const m = +e.target.value;
    if (m > 0) {
      window.SYN_sleepDeadline = Date.now() + m * 60000;
      timer = setTimeout(() => {
        player.pause();
        toast('😴 Bonne nuit ! La radio s\'est arrêtée toute seule');
        e.target.value = '0';
        window.SYN_sleepDeadline = 0;
        chip.classList.add('hidden');
      }, m * 60000);
      toast(`😴 Minuterie réglée : arrêt dans ${m} min`);
    }
  };
  setInterval(() => { // chip "😴 23:41" mis à jour chaque minute
    const dl = window.SYN_sleepDeadline;
    if (!dl) return;
    const rest = dl - Date.now();
    if (rest <= 0) { chip.classList.add('hidden'); return; }
    const m = Math.floor(rest / 60000), sec = Math.floor((rest % 60000) / 1000);
    chip.textContent = `😴 ${m}:${String(sec).padStart(2, '0')}`;
    chip.classList.remove('hidden');
  }, 1000);
})();

// ---------- panneau « Écouté récemment » ----------
window.SYN_renderHistory = function () {
  const ul = document.getElementById('history-list');
  const empty = document.getElementById('history-empty');
  if (!ul) return;
  let rec = [];
  try { rec = JSON.parse(localStorage.getItem('rp.recently') || '[]'); } catch (e) {}
  ul.innerHTML = '';
  empty.classList.toggle('hidden', rec.length > 0);
  rec.slice(0, 10).forEach((t) => {
    const li = document.createElement('li');
    li.innerHTML = `<img src="${t.albumArt || ''}" onerror="this.style.visibility='hidden'" alt="">
      <div class="q-body"><div class="q-title"></div><div class="q-artist"></div></div>`;
    li.querySelector('.q-title').textContent = t.title;
    li.querySelector('.q-artist').textContent = t.artist;
    li.title = '▶ Relire ce morceau dans une radio';
    li.onclick = async () => {
      toast('🔍 ' + t.artist + ' — ' + t.title);
      try {
        const tracks = await resolveList([{ artist: t.artist, title: t.title }]);
        if (tracks.length) SYN.startRadio(SYN.deezer, tracks, 'Écouté récemment', { name: '⏮ ' + t.title });
        else toast('Morceau introuvable 😕');
      } catch (e) { toast(e.message); }
    };
    ul.appendChild(li);
  });
};
window.SYN_renderHistory();

// ---------- indice gestes vinyle (une seule fois) ----------
(() => {
  if (localStorage.getItem('rp.gestHint')) return;
  localStorage.setItem('rp.gestHint', '1');
  const show = () => { toast('👆 Double-tap sur le vinyle = pause · swipe ← → = 👎 / ⏭'); };
  const t = setInterval(() => {
    if (document.getElementById('screen-radio').classList.contains('active')) { clearInterval(t); setTimeout(show, 2500); }
  }, 1000);
})();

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

// ============================================================
// ANALYSE EN PROFONDEUR : une playlist choisie (souvent en vrac,
// 1000+ titres) -> profil complet de TOUS les morceaux -> clusters
// k-means -> UNE RADIO PAR grand cluster de style, chacune avec son
// nom et son animateur générés d'après le cluster. Prend le temps
// qu'il faut, avec progression affichée.
// ============================================================
window.SYN_deepCreate = async function deepCreate(platformObj, item) {
  const { setStatus, toast, el, tracksForItem, startRadio, saveRadio, renderMyRadios } = window.SYN;
  const status = platformObj.id === 'spotify' ? el.statusSpotify : (el.statusDeezer || el.statusMore);
  const tick = () => new Promise(r => setTimeout(r, 30));
  setStatus(status, `📥 Récupération de « ${item.name} »…`);
  const { name, tracks } = await tracksForItem(platformObj, item);
  if (!tracks || !tracks.length) throw new Error('Aucun morceau récupéré (playlist vide ou privée ?)');
  el.picker.classList.add('hidden');

  // 1) profil en profondeur : échantillon jusqu'à 1500 morceaux pour le clustering
  setStatus(status, `🔬 Analyse en profondeur de ${tracks.length} morceaux…`);
  await tick();
  const prof = buildProfile(tracks, 1500);

  // 2) chaque morceau rejoint son cluster -> groupes de style
  const groups = new Map();
  for (let i = 0; i < tracks.length; i++) {
    const key = assignCluster(tracks[i], prof);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tracks[i]);
    if (i % 250 === 0) { setStatus(status, `🎨 Classement des styles… ${Math.round((i / tracks.length) * 100)}%`); await tick(); }
  }
  const min = Math.max(6, Math.floor(tracks.length * 0.06)); // ignore les micro-clusters
  const sig = [...groups.entries()].filter(([, a]) => a.length >= min).sort((a, b) => b[1].length - a[1].length).slice(0, 8);

  const baseName = name || item.name;
  if (sig.length <= 1) { // playlist homogène -> une seule radio
    setStatus(status, `📻 Création de la radio « ${baseName} »…`);
    await startRadio(platformObj, tracks, baseName, item.id === '__liked__' ? { kind: 'liked' } : {});
    return;
  }

  // 3) une radio par cluster significatif, nommée d'après le style détecté
  let first = true, created = 0;
  for (const [key, arr] of sig) {
    setStatus(status, `🎛️ Radio ${created + 1}/${sig.length} — « ${key} » (${arr.length} morceaux)…`);
    await tick();
    const sub = buildProfile(arr, 800);
    const identity = generateIdentity(`${baseName} ${key}`, sub);
    const label = `${baseName} · ${key}`;
    if (first) {
      first = false;
      startRadio(platformObj, arr, label, { name: identity.name, animator: identity.animator })
        .catch(e => toast(`⚠️ « ${key} » : ${e.message}`));
    } else {
      saveRadio(platformObj, arr, label, identity.name, identity.animator);
    }
    created++;
  }
  renderMyRadios();
  setStatus(status, `✅ ${created} radios créées depuis « ${baseName} » — dans « Mes stations » 👆`);
  toast(`✅ ${created} radios créées depuis « ${baseName} » 📻`);
};

// ============================================================
// BOOT déplacé depuis app.js (marge de taille) + lien #r= partagé
// ============================================================
import { parseImport, resolveList } from './platforms.js';

window.SYN_updateAccountUI = function () {
  const { el, account } = window.SYN;
  if (el.btnAccount) el.btnAccount.textContent = account.user ? '👤 ' + (account.user.email || 'Compte') : '👤 Compte';
  if (el.accSync) el.accSync.textContent = account.lastSync
    ? '☁️ Dernière synchro : ' + new Date(account.lastSync).toLocaleString('fr-FR')
    : '☁️ Synchro automatique active';
};

async function loadSharedRadio() {
  if (!location.hash.startsWith('#r=')) return;
  const { toast, deezer, startRadio } = window.SYN;
  try {
    const b64 = location.hash.slice(3).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const payload = JSON.parse(decodeURIComponent(Array.from(bin, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('')));
    history.replaceState(null, '', location.pathname + location.hash); // garde le hash le temps du traitement
    toast('📻 Chargement de la radio partagée…');
    const items = parseImport((payload.tracks || []).join('\n'));
    const tracks = await resolveList(items, (i, n) => toast(`📻 Radio partagée : résolution ${i}/${n}…`));
    if (tracks.length) startRadio(deezer, tracks, payload.label || 'Radio partagée', { name: payload.name || payload.label || 'Radio partagée 📻' })
      .catch(e => toast('⚠️ ' + e.message));
    else toast('Impossible de résoudre la radio partagée 😕');
  } catch (e) { console.warn('lien radio partagé:', e.message); toast('⚠️ Lien de radio invalide'); }
}

// retour OAuth Spotify au chargement (?code= succès MAIS AUSSI ?error=invalid_client)
window.SYN_boot = async function boot() {
  const { el, toast, spotify, deezer, account, setStatus, renderMyRadios, loadMyPlaylists } = window.SYN;
  try {
    const q0 = new URLSearchParams(location.search);
    if (q0.get('code') || q0.get('error')) {
      try {
        const r = await spotify.handleCallback();
        if (r === true) {
          toast('Spotify connecté ✅');
          await spotify.me();
          await loadMyPlaylists();
        }
      } catch (e) { setStatus(el.statusSpotify, e.message, true); }
    } else if (spotify.hasToken()) {
      setStatus(el.statusSpotify, 'Session Spotify active ✔');
    }
    if (deezer.hasSession()) setStatus(el.statusDeezer, 'Session Deezer active ✔ — bouton « Se connecter avec Deezer » pour tes playlists privées + Flow');
  } catch (e) { console.warn('boot:', e); }
  try {
    account.init();
    window.SYN_updateAccountUI();
    renderMyRadios();
    loadSharedRadio();
  } catch (e) { console.warn('boot2:', e); }
};

// ---------- Spotify : déconnexion + retour au Client ID partagé + label du bouton ----------
(() => {
  const btnDisc = document.getElementById('btn-spotify-disconnect');
  const btnConn = document.getElementById('btn-spotify-connect');
  const refreshSpotifyBtn = () => {
    const on = SYN.spotify.hasToken();
    if (btnConn) btnConn.textContent = on ? 'Spotify connecté ✔ — recharger mes playlists' : 'Se connecter';
    if (btnDisc) btnDisc.classList.toggle('hidden', !on);
  };
  if (btnDisc) btnDisc.onclick = () => {
    SYN.spotify.disconnect();
    SYN.toast('Spotify déconnecté 👋 — reconnecte-toi pour retrouver tes playlists');
    refreshSpotifyBtn();
    const st = document.getElementById('status-spotify');
    if (st) { st.textContent = ''; st.classList.remove('error'); }
    document.getElementById('playlist-picker')?.classList.add('hidden');
  };
  const btnReset = document.getElementById('btn-reset-client-id');
  if (btnReset) btnReset.onclick = () => {
    const r = SYN.spotify.setClientId('');
    document.getElementById('input-client-id').value = '';
    const sm = document.getElementById('status-modal');
    if (sm) { sm.textContent = r.msg; sm.classList.toggle('error', !r.ok); }
    SYN.account.touch();
  };
  // si une session est invalide, on rebascule le label au chargement
  if (SYN.spotify.hasToken()) {
    SYN.spotify.me().then(refreshSpotifyBtn).catch((e) => {
      if (e.reauth || /invalid_client|invalid_grant|401/.test(e.message || '')) {
        SYN.spotify.recover(e.message || 'session invalide').catch(() => {});
      }
      refreshSpotifyBtn();
    });
  } else refreshSpotifyBtn();
  window.SYN_refreshSpotifyBtn = refreshSpotifyBtn;
})();
window.SYN_boot();
