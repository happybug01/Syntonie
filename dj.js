// ============================================================
// dj.js — l'antenne de ta radio, façon vraie station (sans les pubs) :
//  • un personnage d'animateur par radio, avec sa propre voix
//  • répliques d'antenne (liners : horloge, "vous écoutez…", zéro pub)
//  • jingles générés par IA (ElevenLabs Sound Generation), mis en cache
//  • moteur au choix : ElevenLabs (clé API, qualité studio) ou voix du
//    navigateur (gratuit, sans clé)
// ============================================================

import { account, FB_BASE } from './account.js';

const API = 'https://api.elevenlabs.io/v1';
const DEFAULT_VOICE = '21m00Tcm4TlvDq8ikWAM'; // Rachel (multilingue, très bonne en français)
const DEFAULT_MODEL = 'eleven_multilingual_v2';

// Un animateur par radio — chaque radio a son caractère
export const PERSONAS = [
  { name: 'Léa',   style: 'chaleureuse et solaire' },
  { name: 'Max',   style: 'énergique et cash' },
  { name: 'Nina',  style: 'douce et posée' },
  { name: 'Jules', style: 'excentrique et drôle' },
  { name: 'Sofia', style: 'pétillante' },
  { name: 'Karim', style: 'grave et charismatique' },
  { name: 'Inès',  style: 'moderne et directe' },
  { name: 'Théo',  style: 'décontracté' },
];
export const ANIMATORS = PERSONAS.map(p => p.name);

// ---------- cache local des sons générés (rejeu GRATUIT, zéro quota) ----------
// On ne génère que ce qui va être joué (jamais à l'avance) ; une fois joué,
// c'est mis en cache (LRU, ~3 Mo) pour être rejoué sans consommer de quota.
const CACHE_KEY = 'rp.ttsCache';
const CACHE_BUDGET = 3_000_000; // ~3 Mo de base64 (~2,2 Mo d'audio)
const hashStr = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return 'h' + (h >>> 0).toString(36); };
const cacheLoad = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || { entries: {}, total: 0 }; } catch { return { entries: {}, total: 0 }; } };
function cacheGet(key) { const e = cacheLoad().entries[key]; return e ? e.b64 : null; }
function cacheSet(key, b64) {
  try {
    const c = cacheLoad();
    if (c.entries[key]) c.total -= c.entries[key].size;
    c.entries[key] = { b64, size: b64.length, ts: Date.now() };
    c.total += b64.length;
    while (c.total > CACHE_BUDGET) { // éviction du plus ancien
      const oldest = Object.entries(c.entries).sort((a, b) => a[1].ts - b[1].ts)[0];
      if (!oldest) break;
      c.total -= oldest[1].size;
      delete c.entries[oldest[0]];
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch { /* localStorage plein : on continue sans cache */ }
}
// migration : anciens jingles stockés à part
try { for (const k of Object.keys(localStorage)) if (k.startsWith('rp.jingle64.')) localStorage.removeItem(k); } catch { /* ignore */ }

// ---------- cache CLOUD des sons (Firestore, GRATUIT plan Spark) ----------
// Storage exige le plan payant Blaze -> on stocke les sons comme petits
// documents Firestore users/{uid}/audio/{key} (b64, < 1 Mo). Grâce au compte,
// une voix/jingle généré sur un appareil est réutilisé sur tous les autres
// -> le quota ElevenLabs gratuit n'est jamais gaspillé.
async function cloudGet(key) {
  try {
    if (!account.user || !account.db) return null;
    const { doc, getDoc } = await import(FB_BASE + '/firebase-firestore.js');
    const snap = await getDoc(doc(account.db, 'users', account.user.uid, 'audio', key));
    return snap.exists() ? snap.data().b64 : null;
  } catch { return null; } // offline / pas de compte / pas encore généré ailleurs
}
async function cloudSet(key, b64) {
  try {
    if (!account.user || !account.db || !b64 || b64.length > 900_000) return; // limite doc Firestore 1 Mo
    const { doc, setDoc } = await import(FB_BASE + '/firebase-firestore.js');
    await setDoc(doc(account.db, 'users', account.user.uid, 'audio', key), { b64, ts: Date.now() });
  } catch { /* offline : le cache local suffit */ }
}

// encode un AudioBuffer en Blob WAV 16 bits (pour le jingle local)
function bufferToWavBlob(buf) {
  const sr = buf.sampleRate, len = buf.length;
  const data = buf.getChannelData(0);
  const b = new ArrayBuffer(44 + len * 2);
  const v = new DataView(b);
  const wstr = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); wstr(8, 'WAVE');
  wstr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  wstr(36, 'data'); v.setUint32(40, len * 2, true);
  let o = 44;
  for (let i = 0; i < len; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, data[i])) * 0x7fff, true);
  return new Blob([b], { type: 'audio/wav' });
}

const b64ToBlob = (b64, mime = 'audio/mpeg') => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
};
const blobToB64 = (blob) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).split(',')[1]);
  fr.onerror = reject;
  fr.readAsDataURL(blob);
});

export const dj = {
  enabled: localStorage.getItem('rp.dj.enabled') === '1',
  engine: localStorage.getItem('rp.dj.engine') || 'elevenlabs', // 'elevenlabs' | 'browser'
  apiKey: localStorage.getItem('rp.dj.key') || '',
  voiceId: localStorage.getItem('rp.dj.voice') || DEFAULT_VOICE,
  sysVoice: localStorage.getItem('rp.dj.sysvoice') || '',
  model: localStorage.getItem('rp.dj.model') || DEFAULT_MODEL,
  frequency: +(localStorage.getItem('rp.dj.freq') || 1),   // 1 = chaque morceau
  jingles: localStorage.getItem('rp.dj.jingles') !== '0',   // jingles IA activés par défaut
  cache: localStorage.getItem('rp.dj.cache') !== '0',       // cache local des sons joués (rejeu gratuit)
  _quotaOut: false,                                         // true si quota ElevenLabs épuisé -> voix navigateur

  save() {
    localStorage.setItem('rp.dj.enabled', this.enabled ? '1' : '0');
    localStorage.setItem('rp.dj.engine', this.engine);
    localStorage.setItem('rp.dj.key', this.apiKey);
    localStorage.setItem('rp.dj.voice', this.voiceId);
    localStorage.setItem('rp.dj.sysvoice', this.sysVoice);
    localStorage.setItem('rp.dj.model', this.model);
    localStorage.setItem('rp.dj.freq', String(this.frequency));
    localStorage.setItem('rp.dj.jingles', this.jingles ? '1' : '0');
    localStorage.setItem('rp.dj.cache', this.cache ? '1' : '0');
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('rp-change')); // synchro compte
  },

  // quota restant (tier gratuit = 10 000 caractères/mois)
  async quota() {
    if (!this.apiKey) return null;
    try {
      const r = await fetch(API + '/user/subscription', { headers: { 'xi-api-key': this.apiKey } });
      // compte désactivé/bloqué (401/403) ou quota 429 -> on bascule en voix navigateur pour la session
      if (r.status === 401 || r.status === 403 || r.status === 429) { this._quotaOut = true; return null; }
      if (!r.ok) return null;
      const j = await r.json();
      return {
        used: j.character_count || 0,
        limit: j.character_limit || 0,
        tier: j.tier || '',
        nextReset: j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000) : null,
      };
    } catch { return null; }
  },
  quotaExhausted(q) { return !!(q && q.limit && q.used >= q.limit); },

  persona(name) { return PERSONAS.find(p => p.name === name) || null; },

  // ---------- voix ----------
  async listVoices() {
    const r = await fetch(API + '/voices', { headers: { 'xi-api-key': this.apiKey } });
    if (!r.ok) throw new Error('ElevenLabs /voices -> ' + r.status + ' (clé API invalide ?)');
    const j = await r.json();
    return (j.voices || []).map(v => ({
      id: v.voice_id, name: v.name,
      language: v.labels?.language || '', accent: v.labels?.accent || '',
    })).sort((a, b) => (b.language === 'fr') - (a.language === 'fr')); // voix FR d'abord
  },

  listSystemVoices() {
    if (!('speechSynthesis' in window)) return [];
    const vs = speechSynthesis.getVoices() || [];
    return vs.filter(v => /^fr/i.test(v.lang)).map(v => ({ id: v.name, name: v.name, language: v.lang }))
      .concat(vs.filter(v => !/^fr/i.test(v.lang)).slice(0, 5).map(v => ({ id: v.name, name: v.name + ' (' + v.lang + ')', language: v.lang })));
  },

  // lookup cache : local d'abord, puis cloud (compte) -> rejoue gratuitement
  async _cacheLookup(key) {
    if (this.cache) { const hit = cacheGet(key); if (hit) return hit; }
    if (account.user) {
      const cloud = await cloudGet(key);
      if (cloud) { if (this.cache) { try { cacheSet(key, cloud); } catch { /* ignore */ } } return cloud; }
    }
    return null;
  },
  // store cache : local + cloud (synchro multi-appareils, sans bloquer)
  _cacheStore(key, b64) {
    if (this.cache) { try { cacheSet(key, b64); } catch { /* ignore */ } }
    if (account.user) cloudSet(key, b64).catch(() => {});
  },

  // texte -> blob audio (ElevenLabs), avec voix éventuellement remplacée (voix propre à la radio)
  // CACHE : si le texte a déjà été généré pour cette voix (local ou cloud), on le rejoue gratuitement
  async say(text, voiceIdOverride) {
    if (!this.apiKey) throw new Error('Clé API ElevenLabs manquante.');
    const voice = voiceIdOverride || this.voiceId;
    const key = 'tts:' + hashStr(voice + '|' + this.model + '|' + text);
    const hit = await this._cacheLookup(key);
    if (hit) return b64ToBlob(hit);
    const r = await fetch(`${API}/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': this.apiKey, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg' },
      body: JSON.stringify({
        text, model_id: this.model,
        voice_settings: { stability: 0.45, similarity_boost: 0.85 },
      }),
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const j = await r.json(); msg = j.detail?.message || msg; } catch { /* garde HTTP */ }
      throw new Error('ElevenLabs TTS : ' + msg);
    }
    const blob = await r.blob();
    if (this.cache || account.user) { try { this._cacheStore(key, await blobToB64(blob)); } catch { /* ignore */ } }
    return blob;
  },

  // ---------- jingle (ElevenLabs Sound Generation), mis en cache ----------
  jinglePrompt(radioName, genre) {
    const g = genre ? `dans un style ${genre}` : 'variété';
    return `Short 4-second FM radio station jingle for "${radioName}", ${g}: punchy synth stabs, tight drum hit, a big confident radio announcer voice shouting the station name in French, then a clean musical fade. No lyrics except the station name. Professional radio imaging, no ads.`.slice(0, 480);
  },

  async jingle(radioName, genre) {
    if (this.engine !== 'elevenlabs' || !this.apiKey || !this.jingles || this._quotaOut) return null;
    const key = 'jingle:' + hashStr(radioName);
    const hit = await this._cacheLookup(key);
    if (hit) return b64ToBlob(hit); // rejoué gratuitement (local ou cloud)
    try {
      const r = await fetch(API + '/sound-generation', {
        method: 'POST',
        headers: { 'xi-api-key': this.apiKey, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg' },
        body: JSON.stringify({ text: this.jinglePrompt(radioName, genre), duration_seconds: 4, prompt_influence: 0.4 }),
      });
      if (!r.ok) return null; // génération de son non dispo sur ce compte -> on fait sans
      const blob = await r.blob();
      if (this.cache || account.user) { try { this._cacheStore(key, await blobToB64(blob)); } catch { /* ignore */ } }
      return blob;
    } catch { return null; }
  },

  // ---------- jingle 100 % local (WebAudio) — aucun quota consommé ----------
  // Repli quand Sound Generation est indisponible (compte free bloqué, etc.)
  async synthJingle(radioName) {
    try {
      const sr = 22050, dur = 3.2;
      const ctx = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
      const master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
      // arpège "radio imaging" : do mi sol ré…
      const notes = [261.63, 329.63, 392.0, 587.33, 523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
        const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 2400;
        const g = ctx.createGain();
        const t0 = i * 0.18;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.11, t0 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
        o.connect(flt); flt.connect(g); g.connect(master);
        o.start(t0); o.stop(t0 + 0.55);
      });
      // sweep final façon « hit radio »
      const o2 = ctx.createOscillator(); o2.type = 'square';
      o2.frequency.setValueAtTime(1200, dur - 0.7);
      o2.frequency.exponentialRampToValueAtTime(320, dur - 0.1);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, dur - 0.7);
      g2.gain.exponentialRampToValueAtTime(0.22, dur - 0.62);
      g2.gain.exponentialRampToValueAtTime(0.0001, dur - 0.05);
      o2.connect(g2); g2.connect(master); o2.start(dur - 0.7); o2.stop(dur - 0.05);
      const buf = await ctx.startRendering();
      return bufferToWavBlob(buf);
    } catch { return null; }
  },

  // ---------- parole unifiée (avec bascule gratuite si quota épuisé) ----------
  async speak(text, playBlob, voiceOverride) {
    const eng = voiceOverride?.engine || this.engine;
    if (eng === 'browser' || this._quotaOut) return this._speakBrowser(text, voiceOverride?.sysVoice);
    try {
      const blob = await this.say(text, voiceOverride?.voiceId);
      if (blob && playBlob) await playBlob(blob);
      return true;
    } catch (e) {
      // toute erreur ElevenLabs (quota, compte bloqué « unusual activity », réseau…)
      // -> bascule gratuite pour toute la session, la radio ne reste jamais sans voix
      this._quotaOut = true;
      console.warn('ElevenLabs indisponible (' + e.message + ') -> voix du navigateur pour la session');
      return this._speakBrowser(text, voiceOverride?.sysVoice);
    }
  },

  _speakBrowser(text, sysVoiceOverride) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve(false);
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'fr-FR'; u.rate = 1.05;
        const voices = speechSynthesis.getVoices() || [];
        const v = voices.find(x => x.name === (sysVoiceOverride || this.sysVoice)) || voices.find(x => /^fr/i.test(x.lang));
        if (v) { u.voice = v; u.lang = v.lang; }
        u.onend = () => resolve(true);
        u.onerror = () => resolve(false);
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
      } catch { resolve(false); }
    });
  },

  stop() {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  },

  // ---------- répliques d'antenne ----------
  _pick(arr, lastRef) {
    let i;
    do { i = Math.floor(Math.random() * arr.length); } while (arr.length > 1 && i === lastRef.value);
    lastRef.value = i;
    return arr[i];
  },

  _host(ctx) {
    const p = this.persona(ctx.animator);
    return p ? `${ctx.animator} (${p.style})` : (ctx.animator || 'ton animateur');
  },

  introLine(ctx) {
    const r = ctx.radioName || 'ta radio';
    const a = ctx.animator || 'ton animateur';
    const lines = [
      `Bienvenue sur ${r} 📻 Ici ${a}, ta radio personnelle générée à partir de « ${ctx.playlist} ». ${ctx.tracksCount} morceaux analysés, c'est parti !`,
      `Salut ! Ici ${a} sur ${r}, créée rien que pour toi à partir de « ${ctx.playlist} ». On commence !`,
      `${r} en direct ! Ici ${a} — ${ctx.tracksCount} morceaux de « ${ctx.playlist} » ont nourri ta radio. Bonne écoute !`,
      `Tu écoutes ${r} 📻 Ici ${a}. Zéro publicité, que ta musique. C'est parti !`,
    ];
    return this._pick(lines, this._lastIntro || (this._lastIntro = { value: -1 }));
  },

  nextLine(ctx) {
    const a = ctx.artist, t = ctx.title;
    const host = ctx.animator ? `Ici ${ctx.animator}, ` : '';
    const onAir = ctx.radioName ? ` sur ${ctx.radioName}` : '';
    const openers = [
      `Et maintenant, ${a} avec « ${t} ».`,
      `On enchaîne tout de suite avec ${a} — « ${t} ».`,
      `Voilà un morceau qui devrait te plaire : ${a}, « ${t} ».`,
      `Et si on passait à ${a} ? « ${t} », c'est parti.`,
      `Maintenant, place à ${a} avec « ${t} ».`,
      `Hop, on continue avec ${a} — « ${t} ».`,
      `${host}${a} avec « ${t} »${onAir}.`,
      `${host}on enchaîne avec « ${t} » de ${a}.`,
    ];
    const whyLines = (ctx.reasons || []).slice(0, 1).map(r => ` ${r.charAt(0).toUpperCase() + r.slice(1)}.`);
    const closers = [
      'Bonne écoute ! 🎧', 'Enjoy !', 'Ça groove, non ?', 'Tu vois, je te connais. 😄',
      'Encore un bon choix de ta radio.', 'Et on reste sur l\'antenne.', '',
    ];
    return (this._pick(openers, this._lastOpener || (this._lastOpener = { value: -1 }))
      + (whyLines.length && Math.random() < 0.6 ? whyLines[0] : '')
      + (Math.random() < 0.5 ? ' ' + this._pick(closers, this._lastCloser || (this._lastCloser = { value: -1 })) : ''))
      .replace(/\s+/g, ' ').trim();
  },

  // annonce de changement de cluster ("on passe à autre chose")
  transitionLine(ctx) {
    const c = ctx.cluster ? ` ${ctx.cluster}` : '';
    const lines = [
      `Et maintenant, on change de registre${c ? ` — place au${c.startsWith(' ') ? c : ' ' + c} 🪩` : ''}.`,
      `Changement de décor${c ? `, direction${c} !` : ' !'}`,
      `On passe à autre chose${c ? `, cap sur${c}` : ''} 🎶`,
      `Et si on explorait ${ctx.cluster || 'une autre facette de ta playlist'} ?`,
    ];
    return this._pick(lines, this._lastTrans || (this._lastTrans = { value: -1 }));
  },

  // liners d'antenne façon vraie radio (horloge, "vous écoutez", zéro pub…)
  imagingLine(ctx) {
    const now = new Date();
    const time = `${now.getHours()}h${String(now.getMinutes()).padStart(2, '0')}`;
    const r = ctx.radioName || 'ta radio';
    const a = ctx.animator ? ` Ici ${ctx.animator}.` : '';
    const lines = [
      `Il est ${time}.${a}`,
      `Vous écoutez ${r}, la radio qui te ressemble.${a}`,
      `Ici, zéro publicité — que ta musique. 🎶`,
      `${r}, en direct de ton navigateur 📻`,
      `Restez branchés sur ${r}, la suite arrive.${a}`,
      `Sur ${r}, c'est toi qui décides. 👍`,
    ];
    return this._pick(lines, this._lastImaging || (this._lastImaging = { value: -1 }));
  },
};
