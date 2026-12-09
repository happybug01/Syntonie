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
const DEFAULT_VOICE = '21m00Tcm4TlvDq8ikWAM'; // Rachel (EN) — ancien défaut automatique, plus utilisé
const DEFAULT_VOICE_FR = 'XB0fDUnXU5powFXDhCwa'; // Charlotte — voix FRANÇAISE par défaut (premade ElevenLabs)
const DEFAULT_MODEL = 'eleven_multilingual_v2';

// ============================================================
// Moteurs TTS — tous appelables depuis le navigateur (CORS ok),
// clé API côté client uniquement (jamais de secret serveur).
// ============================================================
export const ENGINES = {
  edge:       { label: 'Edge TTS (Microsoft)', note: '☁️ cloud, GRATUIT, AUCUNE CLÉ — voix neuronales FR 🇫🇷 studio (recommandé, marche pour tout le monde)' },
  elevenlabs: { label: 'ElevenLabs', keyHint: 'xi-…', note: '10 000 car./mois gratuits (compte free parfois bloqué)', jingles: true,
    keyUrl: 'https://elevenlabs.io/app/settings/api-keys', keyUrlLabel: 'Créer ma clé ElevenLabs' },
  google:     { label: 'Google Cloud TTS', keyHint: 'AIza…', note: '~1 000 000 car./mois gratuits — nécessite un projet avec FACTURATION activée (même pour le tier gratuit)',
    keyUrl: 'https://console.cloud.google.com/apis/credentials', keyUrlLabel: 'Créer ma clé Google Cloud (API Text-to-Speech à activer + facturation)' },
  azure:      { label: 'Azure Speech', keyHint: 'clé d’abonnement', note: '500 000 car./mois gratuits', region: true,
    keyUrl: 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices', keyUrlLabel: 'Créer ma ressource Azure Speech (clé dans « Keys and Endpoint »)' },
  openai:     { label: 'OpenAI TTS', keyHint: 'sk-…', note: 'payant (tts-1 / tts-1-hd) — voix multilingues, le français passe très bien', model: ['tts-1', 'tts-1-hd'],
    keyUrl: 'https://platform.openai.com/api-keys', keyUrlLabel: 'Créer ma clé OpenAI' },
  deepgram:   { label: 'Deepgram Aura', keyHint: 'clé Deepgram', note: '200 $ de crédit offert (voix Aura = anglais uniquement)',
    keyUrl: 'https://console.deepgram.com/', keyUrlLabel: 'Créer ma clé Deepgram' },
  syntonie:   { label: 'Voix Syntonie (IA locale)', note: 'gratuit, sans clé, 100 % local — voix 🇫🇷 FR (ff_siwis) + multilingue, modèle téléchargé une seule fois' },
  browser:    { label: 'Voix du navigateur', note: 'gratuit, sans clé, 100 % local' },
};

// voix Kokoro disponibles — le dépôt HF embarque les voix de TOUTES les langues
// (kokoro-js ne les liste pas, mais on passe par generate_from_ids + phonémiseur espeak
//  avec la bonne langue, donc ff_siwis 🇫🇷 et consorts fonctionnent).
const KOKORO_ESPEAK = { af: 'en-us', am: 'en-us', bf: 'en-gb', bm: 'en-gb', ef: 'es', em: 'es', ff: 'fr-fr', hf: 'hi', hm: 'hi', if: 'it', im: 'it', jf: 'ja', jm: 'ja', pf: 'pt-br', pm: 'pt-br', zf: 'cmn', zm: 'cmn' };
const KOKORO_LANG = { af: '🇺🇸 en-US', am: '🇺🇸 en-US', bf: '🇬🇧 en-GB', bm: '🇬🇧 en-GB', ef: '🇪🇸 es', em: '🇪🇸 es', ff: '🇫🇷 fr-FR', hf: '🇮🇳 hi', hm: '🇮🇳 hi', if: '🇮🇹 it', im: '🇮🇹 it', jf: '🇯🇵 ja', jm: '🇯🇵 ja', pf: '🇧🇷 pt-BR', pm: '🇧🇷 pt-BR', zf: '🇨🇳 zh', zm: '🇨🇳 zh' };
// FR en premier (voix par défaut), puis autres langues, puis anglais
const KOKORO_VOICES = ['ff_siwis', 'ef_dora', 'if_sara', 'pf_dora', 'jf_alpha', 'hf_alpha', 'zf_xiaoxiao',
  'af_heart', 'af_bella', 'am_adam', 'am_echo', 'bf_emma', 'bf_alice', 'bm_george', 'bm_lewis']
  .map(v => ({ id: v, name: v + ' · ' + (KOKORO_LANG[v.slice(0, 2)] || 'multi'), language: v.slice(0, 2) }));

const STATIC_VOICES = {
  // Edge TTS : voix neuronales Microsoft, FR en premier (gratuit, sans clé, via WebSocket)
  edge: ['fr-FR-DeniseNeural', 'fr-FR-HenriNeural', 'fr-FR-VivienneNeural', 'fr-FR-RemyMultilingualNeural',
    'fr-FR-AlainNeural', 'fr-FR-BrigitteNeural', 'fr-FR-CelesteNeural', 'fr-FR-JeromeNeural',
    'en-US-AriaNeural', 'en-US-GuyNeural', 'en-GB-SoniaNeural']
    .map(v => ({ id: v, name: v + (v.startsWith('fr-') ? ' · FR 🇫🇷' : ' · EN'), language: v.slice(0, 2) })),
  syntonie: KOKORO_VOICES,
  openai: ['nova', 'shimmer', 'alloy', 'ash', 'coral', 'echo', 'fable', 'onyx', 'sage'].map(v => ({ id: v, name: v + ' · multi (FR ok)', language: 'multi' })),
  azure: ['fr-FR-DeniseNeural', 'fr-FR-HenriNeural', 'fr-FR-AlainNeural', 'fr-FR-BrigitteNeural', 'fr-FR-CelesteNeural', 'fr-FR-JeromeNeural', 'fr-FR-RemyMultilingualNeural', 'fr-FR-VivienneNeural']
    .map(v => ({ id: v, name: v })),
  deepgram: ['aura-asteria-en', 'aura-luna-en', 'aura-stella-en', 'aura-athena-en', 'aura-hera-en', 'aura-orion-en', 'aura-arcas-en', 'aura-perseus-en', 'aura-angus-en', 'aura-orpheus-en', 'aura-zeus-en', 'aura-asteria-multi']
    .map(v => ({ id: v, name: v + ' · EN 🇬🇧', language: 'en' })),
  google: ['fr-FR-Neural2-A', 'fr-FR-Neural2-B', 'fr-FR-Neural2-C', 'fr-FR-Neural2-D', 'fr-FR-Studio-A', 'fr-FR-Studio-D', 'fr-FR-Wavenet-A', 'fr-FR-Wavenet-B', 'fr-FR-Wavenet-C', 'fr-FR-Wavenet-D']
    .map(v => ({ id: v, name: v })),
};

// Modèles IA locaux Kokoro (taille mesurée sur Hugging Face) — du plus léger au plus lourd
export const LOCAL_MODELS = {
  'q8f16': { label: '⚡ Léger · 86 Mo', desc: 'le plus rapide, idéal sur téléphone — qualité très proche du standard', file: 'model_q8f16.onnx', dtype: 'q8f16', size: '86 Mo' },
  'q8':    { label: '⭐ Recommandé · 92 Mo', desc: 'meilleur compromis qualité / vitesse / taille — choisi par défaut', file: 'model_quantized.onnx', dtype: 'q8', size: '92 Mo' },
  'fp16':  { label: '🎯 Précis · 163 Mo', desc: 'voix plus nette et plus stable, un peu plus lent', file: 'model_fp16.onnx', dtype: 'fp16', size: '163 Mo' },
  'fp32':  { label: '🔬 Maximum · 325 Mo', desc: 'qualité brute maximale — lent sur mobile, plutôt pour PC', file: 'model.onnx', dtype: 'fp32', size: '325 Mo' },
};

const escXml = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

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
function cacheDel(key) { try { const c = cacheLoad(); if (c.entries[key]) { c.total -= c.entries[key].size; delete c.entries[key]; localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } } catch { /* ignore */ } }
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

// mixe plusieurs blobs WAV (voix + bed) dans un OfflineAudioContext → Blob WAV
async function mixWavBlobs(parts) {
  const probe = new OfflineAudioContext(1, 1, 8000);
  const bufs = [];
  for (const p of parts) {
    const ab = (await p.blob.arrayBuffer()).slice(0); // decodeAudioData détache le buffer
    bufs.push({ buf: await probe.decodeAudioData(ab), gain: p.gain ?? 1 });
  }
  const sr = 22050;
  const dur = Math.max(...bufs.map(x => x.buf.duration)) + 0.15;
  const ctx = new OfflineAudioContext(1, Math.ceil(dur * sr), sr);
  const out = ctx.createGain(); out.gain.value = 0.9; out.connect(ctx.destination);
  for (const { buf, gain } of bufs) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = buf.sampleRate / sr; // resample
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(out);
    src.start(0);
  }
  return bufferToWavBlob(await ctx.startRendering());
}

// encode un Float32Array PCM en Blob WAV 16 bits (voix IA locale)
function floatToWavBlob(samples, sampleRate) {
  const len = samples.length;
  const b = new ArrayBuffer(44 + len * 2);
  const v = new DataView(b);
  const wstr = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); wstr(8, 'WAVE');
  wstr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  wstr(36, 'data'); v.setUint32(40, len * 2, true);
  let o = 44;
  for (let i = 0; i < len; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([b], { type: 'audio/wav' });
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

// migration des anciennes clés uniques vers les maps par moteur
const _migrate = (mapKey, oldKey, dflt) => {
  try {
    const m = JSON.parse(localStorage.getItem(mapKey) || 'null');
    if (m && typeof m === 'object') return m;
  } catch { /* ignore */ }
  const old = localStorage.getItem(oldKey);
  const m = {};
  if (old) m.elevenlabs = old;
  return Object.keys(m).length ? m : (dflt ? { elevenlabs: dflt } : {});
};

// voix par défaut : FRANÇAIS partout (ElevenLabs Charlotte, Kokoro ff_siwis, Google/Azure fr-FR…)
const _voices = _migrate('rp.dj.voices', 'rp.dj.voice', DEFAULT_VOICE_FR);
if (_voices.elevenlabs === DEFAULT_VOICE) _voices.elevenlabs = DEFAULT_VOICE_FR; // ancien défaut auto (Rachel EN) -> FR

export const dj = {
  enabled: localStorage.getItem('rp.dj.enabled') === '1',
  engine: localStorage.getItem('rp.dj.engine') || 'edge', // clé de ENGINES — défaut = Edge TTS (cloud, sans clé, FR)
  keys: _migrate('rp.dj.keys', 'rp.dj.key', null),          // { elevenlabs: 'xi-…', google: 'AIza…', … }
  voices: _voices,                                          // { moteur: voiceId }
  models: _migrate('rp.dj.models', 'rp.dj.model', DEFAULT_MODEL), // { moteur: modèle }
  azureRegion: localStorage.getItem('rp.dj.azureRegion') || 'westeurope',
  localModel: localStorage.getItem('rp.dj.localModel') || 'q8', // modèle Kokoro local (syntonie)
  sysVoice: localStorage.getItem('rp.dj.sysvoice') || '',
  frequency: +(localStorage.getItem('rp.dj.freq') || 1),   // 1 = chaque morceau
  jingles: localStorage.getItem('rp.dj.jingles') !== '0',   // jingles IA activés par défaut
  cache: localStorage.getItem('rp.dj.cache') !== '0',       // cache local des sons joués (rejeu gratuit)
  _outEngines: {},
  _lastError: null,   // dernière erreur du moteur (affichée dans la modale)                                          // moteurs indisponibles -> voix navigateur (par moteur)
  get _quotaOut() { return !!this._outEngines[this.engine]; },
  set _quotaOut(v) { if (v) this._outEngines[this.engine] = true; else delete this._outEngines[this.engine]; },

  // compatibilité : apiKey / voiceId / model = valeurs du moteur courant
  get apiKey() { return this.keys[this.engine] || ''; },
  set apiKey(v) { this.keys[this.engine] = v; this.save(); },
  get voiceId() { return this.voices[this.engine] || (this.engine === 'elevenlabs' ? DEFAULT_VOICE_FR : (STATIC_VOICES[this.engine]?.[0]?.id || '')); },
  set voiceId(v) { this.voices[this.engine] = v; this.save(); },
  // normalise une voix (ex: stockée sur une vieille radio) : vide ou ancien défaut EN -> défaut FR du moteur
  normVoice(eng, voiceId) {
    const v = voiceId || this.voices[eng] || '';
    if (eng === 'elevenlabs') return (!v || v === DEFAULT_VOICE) ? DEFAULT_VOICE_FR : v;
    return v || (STATIC_VOICES[eng]?.[0]?.id || '');
  },
  get model() { return this.models[this.engine] || (ENGINES[this.engine]?.model?.[1] || ENGINES[this.engine]?.model?.[0] || DEFAULT_MODEL); },
  set model(v) { this.models[this.engine] = v; this.save(); },

  save() {
    localStorage.setItem('rp.dj.enabled', this.enabled ? '1' : '0');
    localStorage.setItem('rp.dj.engine', this.engine);
    localStorage.setItem('rp.dj.keys', JSON.stringify(this.keys));
    localStorage.setItem('rp.dj.voices', JSON.stringify(this.voices));
    localStorage.setItem('rp.dj.models', JSON.stringify(this.models));
    localStorage.setItem('rp.dj.azureRegion', this.azureRegion);
    localStorage.setItem('rp.dj.localModel', this.localModel);
    localStorage.setItem('rp.dj.sysvoice', this.sysVoice);
    localStorage.setItem('rp.dj.freq', String(this.frequency));
    localStorage.setItem('rp.dj.jingles', this.jingles ? '1' : '0');
    localStorage.setItem('rp.dj.cache', this.cache ? '1' : '0');
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('rp-change')); // synchro compte
  },

  // quota restant (uniquement ElevenLabs l'expose simplement ; tier gratuit = 10 000 car./mois)
  async quota() {
    if (this.engine !== 'elevenlabs' || !this.apiKey) return null;
    try {
      const r = await fetch(API + '/user/subscription', { headers: { 'xi-api-key': this.apiKey } });
      // compte désactivé/bloqué (401/403) ou quota 429 -> on bascule en voix navigateur pour la session
      if (r.status === 401 || r.status === 403 || r.status === 429) { this._quotaOut = true; return null; }
      if (!r.ok) return null;
      this._quotaOut = false; // le compte répond : on réessaiera au prochain appel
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
    if (this.engine === 'browser') return this.listSystemVoices();
    if (this.engine === 'google') {
      // liste les vraies voix FR via l'API (clé en header, CORS ok) ; repli sur liste statique
      try {
        const r = await fetch('https://texttospeech.googleapis.com/v1/voices?languageCode=fr-FR', { headers: { 'X-Goog-Api-Key': this.apiKey } });
        if (r.ok) {
          const j = await r.json();
          const vs = (j.voices || []).map(v => ({ id: v.name, name: v.name + ' (' + (v.ssmlGender || '') + ')', language: 'fr-FR' }));
          if (vs.length) return vs;
        }
      } catch { /* repli statique */ }
      return STATIC_VOICES.google;
    }
    if (STATIC_VOICES[this.engine]) return STATIC_VOICES[this.engine];
    // elevenlabs
    const r = await fetch(API + '/voices', { headers: { 'xi-api-key': this.apiKey } });
    if (!r.ok) throw new Error('ElevenLabs /voices -> ' + r.status + ' (clé API invalide ?)');
    const j = await r.json();
    const vs = (j.voices || []).map(v => ({
      id: v.voice_id, name: v.name,
      language: (v.labels?.language || v.fine_tuning?.language || '').toLowerCase(),
      accent: v.labels?.accent || '',
    })).sort((a, b) => ((b.language === 'fr') - (a.language === 'fr')) // voix FR d'abord
      || ((b.language.startsWith('fr') ? 1 : 0) - (a.language.startsWith('fr') ? 1 : 0))
      || a.name.localeCompare(b.name));
    // aucune voix choisie -> on prend la 1re voix FR de la liste et on la mémorise
    if (!this.voices.elevenlabs) {
      const fr = vs.find(v => v.language === 'fr' || v.language.startsWith('fr'));
      if (fr) { this.voices.elevenlabs = fr.id; this.save(); }
    }
    return vs;
  },

  // résout la voix française par défaut d'ElevenLabs (liste API si clé dispo, sinon Charlotte intégrée)
  async _frenchElevenLabsVoice() {
    const key = this.keys.elevenlabs;
    if (key) {
      try {
        const r = await fetch(API + '/voices', { headers: { 'xi-api-key': key } });
        if (r.ok) {
          const j = await r.json();
          const fr = (j.voices || []).find(v => (v.labels?.language || v.fine_tuning?.language || '').toLowerCase() === 'fr')
                  || (j.voices || []).find(v => (v.labels?.language || '').toLowerCase().startsWith('fr'));
          if (fr) { this.voices.elevenlabs = fr.voice_id; this.save(); return fr.voice_id; }
        }
      } catch { /* repli sur la voix FR intégrée */ }
    }
    return DEFAULT_VOICE_FR; // Charlotte (FR)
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
  // dispatch vers le moteur demandé (avec cache partagé, clé par moteur)
  async say(text, voiceIdOverride, engineOverride) {
    const eng = engineOverride || this.engine;
    if (eng === 'browser') throw new Error('Moteur navigateur : utiliser _speakBrowser.');
    const key = this.keys[eng];
    if (eng !== 'syntonie' && eng !== 'edge' && !key) throw new Error('Clé API ' + (ENGINES[eng]?.label || eng) + ' manquante.');
    let voice = voiceIdOverride || this.voices[eng] || (STATIC_VOICES[eng]?.[0]?.id) || '';
    if (eng === 'elevenlabs' && (!voice || voice === DEFAULT_VOICE)) voice = await this._frenchElevenLabsVoice(); // défaut = voix FR
    const model = this.models[eng] || (ENGINES[eng]?.model?.[1] || ENGINES[eng]?.model?.[0]) || DEFAULT_MODEL;
    const cacheKey = 'tts:' + eng + '|' + hashStr(voice + '|' + model + '|' + text);
    const hit = await this._cacheLookup(cacheKey);
    if (hit) {
      try { const b = b64ToBlob(hit); if (b.size > 200) return b; } catch { /* entrée corrompue */ }
      cacheDel(cacheKey); // on régénère proprement ci-dessous
    }
    // le moteur a besoin de SA clé : on passe par les setters temporaires
    const blob = await {
      edge:       () => this._sayEdge(text, voice),
      elevenlabs: () => this._withEngine(eng, key, model, () => this._sayElevenLabs(text, voice)),
      openai:     () => this._withEngine(eng, key, model, () => this._sayOpenAI(text, voice)),
      google:     () => this._withEngine(eng, key, model, () => this._sayGoogle(text, voice)),
      azure:      () => this._withEngine(eng, key, model, () => this._sayAzure(text, voice)),
      deepgram:   () => this._withEngine(eng, key, model, () => this._sayDeepgram(text, voice)),
      syntonie:   () => this._saySyntonie(text, voice),
    }[eng]();
    if (!blob || blob.size < 200) throw new Error((ENGINES[eng]?.label || eng) + ' a renvoyé une réponse vide (' + (blob?.size || 0) + ' octets)');
    if (this.cache || account.user) { try { this._cacheStore(cacheKey, await blobToB64(blob)); } catch { /* ignore */ } }
    return blob;
  },

  // exécute fn avec apiKey/model du moteur eng (les méthodes _say* lisent this.apiKey/this.model)
  _withEngine(eng, key, model, fn) {
    const curEngine = this.engine, curKeys = this.keys[eng], curModels = this.models[eng];
    this.engine = eng; // apiKey/model passent par les getters -> lisent keys[eng]/models[eng]
    return Promise.resolve(fn()).finally(() => { this.engine = curEngine; });
  },

  async _sayElevenLabs(text, voice) {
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
    return await r.blob();
  },

  async _sayOpenAI(text, voice) {
    const r = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + this.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model || 'tts-1-hd', voice: voice || 'nova', input: text, response_format: 'mp3' }),
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const j = await r.json(); msg = j.error?.message || msg; } catch { /* garde HTTP */ }
      throw new Error('OpenAI TTS : ' + msg);
    }
    return await r.blob(); // audio/mpeg
  },

  async _sayGoogle(text, voice) {
    const r = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST',
      headers: { 'X-Goog-Api-Key': this.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: 'fr-FR', name: voice || 'fr-FR-Neural2-A' },
        audioConfig: { audioEncoding: 'MP3' },
      }),
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const j = await r.json(); msg = j.error?.message || msg; } catch { /* garde HTTP */ }
      throw new Error('Google TTS : ' + msg);
    }
    const j = await r.json();
    if (!j.audioContent) throw new Error('Google TTS : aucune audio renvoyée');
    return b64ToBlob(j.audioContent, 'audio/mpeg');
  },

  async _sayAzure(text, voice) {
    const region = this.azureRegion || 'westeurope';
    const ssml = `<speak version="1.0" xml:lang="fr-FR"><voice name="${escXml(voice || 'fr-FR-DeniseNeural')}"><prosody rate="1.05">${escXml(text)}</prosody></voice></speak>`;
    const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': this.apiKey,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-16khz-32kbitrate-mono-mp3',
        'User-Agent': 'Syntonie',
      },
      body: ssml,
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const t = await r.text(); msg = t.slice(0, 160) || msg; } catch { /* garde HTTP */ }
      throw new Error('Azure Speech : ' + msg);
    }
    return await r.blob(); // audio/mpeg
  },

  // ---------- Voix Syntonie : Kokoro TTS en WASM, 100 % local, aucune clé ----------
  // Le modèle (~90 Mo quantized) est téléchargé une fois depuis Hugging Face (CORS *)
  // puis mis en cache par le Cache API du navigateur (kokoro-js) → ensuite hors-ligne.
  async _kokoro() {
    if (this._kokoroReady) return this._kokoroReady;
    if (this._kokoroP) return this._kokoroP;
    this._kokoroP = (async () => {
      try { window.dispatchEvent(new CustomEvent('rp-dj-status', { detail: '⏳ Téléchargement de la voix IA Syntonie (~90 Mo, une seule fois)…' })); } catch { /* ignore */ }
      const { KokoroTTS } = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.min.js');
      const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: this.localModel || 'q8', device: 'wasm' });
      this._kokoroReady = tts;
      try { window.dispatchEvent(new CustomEvent('rp-dj-status', { detail: '🧠 Voix IA Syntonie prête (100 % locale)' })); } catch { /* ignore */ }
      return tts;
    })();
    return this._kokoroP;
  },

  // Télécharge le modèle local choisi (1re fois) avec progression, et le met
  // dans le Cache API "transformers-cache" utilisé par kokoro-js -> ensuite hors-ligne.
  async downloadLocalModel(onProgress) {
    const m = LOCAL_MODELS[this.localModel] || LOCAL_MODELS.q8;
    const url = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/${m.file}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = +res.headers.get('content-length') || 0;
    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    const t0 = Date.now();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); loaded += value.length;
      const elapsed = (Date.now() - t0) / 1000;
      const speed = elapsed > 0 ? loaded / elapsed : 0; // octets/s
      onProgress?.({ ratio: total ? loaded / total : 0, loaded, total, speed, elapsed });
    }
    const blob = new Blob(chunks);
    try {
      const cache = await caches.open('transformers-cache');
      await cache.put(url, new Response(blob));
    } catch { /* le cache HTTP fera le reste */ }
    onProgress?.({ ratio: 1, loaded, total, speed: loaded / Math.max(0.001, (Date.now() - t0) / 1000), elapsed: (Date.now() - t0) / 1000 });
    // préchauffe aussi le phonémiseur espeak-ng (18 Mo) dans le cache HTTP du navigateur
    try {
      const b = 'https://cdn.jsdelivr.net/npm/espeak-ng@1.0.2/dist/';
      await Promise.all([fetch(b + 'espeak-ng.js'), fetch(b + 'espeak-ng.wasm')]);
    } catch { /* le premier usage le téléchargera */ }
    return loaded;
  },

  // change de modèle local -> on jette le modèle chargé pour recharger le bon
  resetLocalModel() { this._kokoroReady = null; this._kokoroP = null; },

  // le modèle local choisi est-il déjà téléchargé (Cache API) ?
  async isLocalModelCached() {
    try {
      if (this._kokoroReady) return true;
      if (!('caches' in window)) return false;
      const m = LOCAL_MODELS[this.localModel] || LOCAL_MODELS.q8;
      const url = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/${m.file}`;
      const c = await caches.open('transformers-cache');
      return !!(await c.match(url));
    } catch { return false; }
  },

  // ---------- phonémiseur espeak-ng WASM (npm espeak-ng@1.0.2, voix FR incluses) ----------
  // kokoro-js 1.2.1 ne phonémise qu'en anglais : on phonémise nous-mêmes (espeak-ng,
  // bonne langue selon le préfixe de la voix) puis on appelle generate_from_ids du modèle.
  // factory espeak-ng (module importé une fois ; le WASM de 18 Mo est en cache HTTP ensuite)
  async _espeakFactory() {
    if (this._espeakMod) return this._espeakMod;
    if (this._espeakP) return this._espeakP;
    const ESPEAK_BASE = 'https://cdn.jsdelivr.net/npm/espeak-ng@1.0.2/dist/';
    this._espeakP = (async () => {
      try { window.dispatchEvent(new CustomEvent('rp-dj-status', { detail: '⏳ Chargement du phonémiseur local espeak-ng (18 Mo, une seule fois)…' })); } catch { /* ignore */ }
      const mod = await import(ESPEAK_BASE + 'espeak-ng.js');
      this._espeakMod = { factory: mod.default, base: ESPEAK_BASE };
      return this._espeakMod;
    })();
    return this._espeakP;
  },

  // ce build emscripten n'exporte pas callMain : on crée UNE instance par phonémisation
  // (le .wasm est déjà en cache HTTP, l'instanciation reste rapide)
  async _phonemizeIpa(text, lang) {
    const { factory, base } = await this._espeakFactory().catch(e => { throw new Error('Phonémiseur local indisponible : ' + e.message); });
    const inst = await factory({
      locateFile: (f) => base + f,
      arguments: ['-q', '-b=1', '--ipa=3', '--sep=', '--phonout', 'out.phon', '-v', lang, String(text)],
      print: () => {}, printErr: () => {},
    });
    const ipa = inst.FS.readFile('out.phon', { encoding: 'utf8' });
    // espeak insère des marqueurs de changement de langue "(en)" "(fr)"… -> on les vire
    return ipa.replace(/\s*\([a-z]{2,3}(?:-[a-z]+)?\)\s*/g, ' ').replace(/\s*\n\s*/g, ' ').trim();
  },

  async _saySyntonie(text, voice) {
    const tts = await this._kokoro();
    const v = voice || 'ff_siwis';
    const lang = KOKORO_ESPEAK[v.slice(0, 2)] || 'en-us';
    // 1) phonemes IPA dans la bonne langue (espeak-ng local)
    let ipa = await this._phonemizeIpa(text, lang);
    // 2) nettoyage IPA façon kokoro (les "r→ɹ" etc. seulement pour l'anglais)
    ipa = ipa.replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ').replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
      .replace(/ʲ/g, 'j').replace(/x/g, 'k').replace(/ɬ/g, 'l')
      .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');
    if (lang.startsWith('en')) ipa = ipa.replace(/r/g, 'ɹ');
    // 3) tokenize + inférence kokoro avec la voix demandée (ff_siwis.bin existe sur HF)
    const { input_ids } = tts.tokenizer(ipa, { truncation: true });
    const out = await tts.generate_from_ids(input_ids, { voice: v, speed: 1 });
    // out.audio = Float32Array PCM ; kokoro-js renvoie { audio, sampling_rate: 24000 }
    return floatToWavBlob(out.audio, out.sampling_rate || out.sampleRate || 24000);
  },

  // ---------- Edge TTS (Microsoft) : cloud GRATUIT, AUCUNE CLÉ, voix neuronales FR ----------
  // WebSocket vers speech.platform.bing.com (les WebSockets ne sont pas soumis au CORS).
  // Sec-MS-GEC = SHA-256 base64 du nombre de ticks 100 ns (époque Windows) arrondi à 30 s + token public connu.
  async _sayEdge(text, voice) {
    const v = voice || 'fr-FR-DeniseNeural';
    const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
    const rid = hex(16), cid = hex(16);
    const ticks = Math.floor((Date.now() / 1000 + 11644473600) * 1e7); // ticks 100 ns depuis l'époque Windows
    const rounded = ticks - (ticks % 3000000); // arrondi à 30 s
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(rounded) + '6A5AA1D4EAFF4E9FB37E23D68491D6F4'));
    const gec = btoa(String.fromCharCode(...new Uint8Array(digest)));
    const url = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1'
      + '?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4'
      + '&Sec-MS-GEC=' + encodeURIComponent(gec)
      + '&Sec-MS-GEC-Version=1-131.0.3124.67&ConnectionId=' + cid;
    const chunks = [];
    let settled = false;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const p = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { if (!settled) { settled = true; try { ws.close(); } catch { /* ignore */ } reject(new Error('Edge TTS : délai dépassé (15 s)')); } }, 15000);
      ws.onopen = () => {
        try {
          ws.send(`X-RequestId:${rid}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n${JSON.stringify({ context: { system: { name: 'SpeechSynthesizer', version: '1.18.2' } } })}`);
          const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="fr-FR"><voice name="${v}">${escXml(text)}</voice></speak>`;
          ws.send(`X-RequestId:${rid}\r\nContent-Type:application/ssml+xml\r\nX-TraceId:${rid}\r\nPath:ssml\r\n\r\n${ssml}`);
        } catch (e) { if (!settled) { settled = true; clearTimeout(timer); reject(e); } }
      };
      ws.onmessage = (e) => {
        if (typeof e.data === 'string') {
          if (e.data.includes('Path:turn.end')) { if (!settled) { settled = true; clearTimeout(timer); try { ws.close(); } catch { /* ignore */ } resolve(); } }
          else if (/Path:error|"code"\s*:\s*1\d{3}/.test(e.data)) { if (!settled) { settled = true; clearTimeout(timer); try { ws.close(); } catch { /* ignore */ } reject(new Error('Edge TTS a renvoyé une erreur : ' + e.data.slice(0, 120))); } }
          return;
        }
        const buf = new Uint8Array(e.data);
        if (buf.length < 2) return;
        const hl = (buf[0] << 8) | buf[1]; // 2 octets = taille du header
        const header = String.fromCharCode(...buf.slice(2, 2 + hl));
        if (header.includes('Path:audio')) chunks.push(buf.slice(2 + hl));
      };
      ws.onerror = () => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error('Edge TTS : connexion WebSocket refusée')); } };
      ws.onclose = (ev) => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error('Edge TTS : connexion fermée (' + ev.code + ')')); } };
    });
    await p;
    if (!chunks.length) throw new Error('Edge TTS : aucune donnée audio reçue');
    return new Blob(chunks, { type: 'audio/mpeg' });
  },

  async _sayDeepgram(text, voice) {
    const r = await fetch(`https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voice || this.model || 'aura-asteria-en')}`, {
      method: 'POST',
      headers: { Authorization: 'Token ' + this.apiKey, 'Content-Type': 'text/plain' },
      body: text,
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const j = await r.json(); msg = j.message || j.err_msg || msg; } catch { /* garde HTTP */ }
      throw new Error('Deepgram : ' + msg);
    }
    return await r.blob(); // audio/mpeg
  },

  // ---------- jingle LOCAL : bed WebAudio + voix IA locale (Kokoro) qui dit le nom de la station ----------
  // Utilisé quand le moteur courant est "syntonie" (ou en repli de Sound Generation).
  async jingleLocal(radioName, genre) {
    if (!this.jingles) return null;
    const key = 'jingle-local:' + hashStr(radioName);
    const hit = await this._cacheLookup(key);
    if (hit) return b64ToBlob(hit, 'audio/wav');
    let blob = await this.synthJingle(radioName); // bed seul par défaut
    if (this.engine === 'syntonie') {
      try {
        const line = `${radioName} ! ${radioName} ! ${genre ? 'Le son ' + genre + ' est ici' : 'Ta radio, ta musique'} !`;
        const voice = await this._saySyntonie(line, this.voiceId); // WAV, mis en cache aussi
        blob = (await mixWavBlobs([{ blob: voice, gain: 1.0 }, { blob, gain: 0.4 }])) || blob;
      } catch (e) { console.warn('jingle vocal local KO, bed seul :', e.message); }
    }
    if (blob && (this.cache || account.user)) { try { this._cacheStore(key, await blobToB64(blob)); } catch { /* ignore */ } }
    return blob;
  },

  // ---------- jingle (ElevenLabs Sound Generation), mis en cache ----------
  jinglePrompt(radioName, genre) {
    const g = genre ? `dans un style ${genre}` : 'variété';
    return `Short 4-second FM radio station jingle for "${radioName}", ${g}: punchy synth stabs, tight drum hit, a big confident radio announcer voice shouting the station name in French, then a clean musical fade. No lyrics except the station name. Professional radio imaging, no ads.`.slice(0, 480);
  },

  async jingle(radioName, genre) {
    if (this.engine !== 'elevenlabs' || !this.apiKey || !this.jingles || this._outEngines.elevenlabs) return null;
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

  // ---------- prefetch : génère la réplique EN AVANCE (pendant la musique en cours) ----------
  // Elle est mise en cache : au prochain morceau, speak() la trouve instantanément.
  async warm(text, voiceOverride) {
    const eng = voiceOverride?.engine || this.engine;
    if (eng === 'browser' || !text || this._quotaOut) return; // navigateur = déjà instantané
    if (eng !== 'syntonie' && eng !== 'edge' && !this.keys[eng]) return;
    try {
      await this.say(text, voiceOverride?.voiceId, eng); // say() met en cache (local + cloud)
      delete this._outEngines[eng];
    } catch (e) {
      // un prefetch qui échoue (réseau, rate-limit…) ne doit PAS désactiver le moteur pour toute la session :
      // speak() réessaiera et ne marquera le moteur KO qu'après un vrai appel en lecture
      console.warn('Prefetch ' + eng + ' KO (on réessaiera à la lecture):', e.message);
    }
  },

  // ---------- parole unifiée (avec bascule gratuite si quota épuisé) ----------
  async speak(text, playBlob, voiceOverride) {
    const eng = voiceOverride?.engine || this.engine;
    const sysVoice = voiceOverride?.sysVoice || this.sysVoice;
    // moteur navigateur : choisi explicitement -> voix du système
    if (eng === 'browser') { this._lastEngine = 'browser'; return this._speakBrowser(text, sysVoice); }
    // moteur déjà KO dans la session : on ne réessaie pas, on ne met PAS la voix du navigateur
    if (this._outEngines[eng]) { this._lastEngine = eng + ' (indispo)'; return false; }
    try {
      // on attend VRAIMENT la réponse du moteur (timeout 20 s pour ne jamais bloquer la radio)
      const blob = await Promise.race([
        this.say(text, voiceOverride?.voiceId, eng),
        new Promise((_, rej) => setTimeout(() => rej(new Error('délai de réponse dépassé (20 s)')), 20000)),
      ]);
      delete this._outEngines[eng]; // un appel réussi réactive le moteur
      this._lastEngine = eng;
      this._lastError = null;
      this._lastFallback = null;
      if (blob && playBlob) await playBlob(blob);
      return true;
    } catch (e) {
      // REPLI CLOUD TRANSPARENT : si le moteur choisi est indisponible (clé invalide, compte bloqué,
      // quota épuisé…) et que ce n'est pas déjà Edge, on essaie Edge TTS (gratuit, sans clé, FR).
      // Jamais de voix du navigateur en repli : seulement un autre moteur cloud, signalé clairement.
      if (eng !== 'edge') {
        try {
          const blob2 = await Promise.race([
            this.say(text, voiceOverride?.voiceId, 'edge'),
            new Promise((_, rej) => setTimeout(() => rej(new Error('délai dépassé')), 20000)),
          ]);
          this._lastEngine = eng + ' → edge (repli)';
          this._lastFallback = (ENGINES[eng]?.label || eng) + ' indisponible (' + e.message.slice(0, 80) + ') → voix Edge TTS utilisée 🔀';
          this._lastError = null;
          delete this._outEngines[eng];
          if (blob2 && playBlob) await playBlob(blob2);
          return true;
        } catch (e2) { /* Edge aussi KO -> erreur ci-dessous */ }
      }
      // VRAI problème -> erreur affichée, AUCUNE substitution par la voix du navigateur
      this._outEngines[eng] = true;
      this._lastEngine = eng + ' (erreur)';
      this._lastError = (ENGINES[eng]?.label || eng) + ' : ' + e.message;
      console.warn(this._lastError);
      return false;
    }
  },

  _speakBrowser(text, sysVoiceOverride) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve(false);
      let done = false;
      const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'fr-FR'; u.rate = 1.05; u.pitch = 1.0; u.volume = 1;
        const pickVoice = () => {
          const voices = speechSynthesis.getVoices() || [];
          if (!voices.length) return;
          const v = voices.find(x => x.name === (sysVoiceOverride || this.sysVoice))
                 || voices.find(x => /^fr/i.test(x.lang) && x.localService)
                 || voices.find(x => /^fr/i.test(x.lang));
          if (v) { u.voice = v; u.lang = v.lang; }
        };
        pickVoice();
        // Chrome charge les voix en async : on re-sélectionne quand elles arrivent
        // (addEventListener pour ne pas écraser un handler posé ailleurs, ex. la modale DJ)
        if (!speechSynthesis.getVoices().length && 'addEventListener' in speechSynthesis) {
          speechSynthesis.addEventListener('voiceschanged', pickVoice);
        }
        u.onend = () => finish(true);
        u.onerror = (e) => finish(e.error === 'canceled' || e.error === 'interrupted' ? true : false);
        // SÉCURITÉ : jamais de blocage — si onend n'arrive pas, on rend la main
        setTimeout(() => finish(true), Math.min(20000, 1000 + text.length * 110));
        speechSynthesis.cancel();
        // Chrome : cancel() puis speak() dans la même frame peut jeter la phrase → petit délai
        setTimeout(() => { try { speechSynthesis.speak(u); } catch { finish(false); } }, 60);
      } catch { finish(false); }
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
