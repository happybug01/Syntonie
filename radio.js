// ============================================================
// radio.js — le moteur de la radio :
//  1. analyse COMPLÈTE de la playlist (échantillon si > 400 titres)
//     et clustering k-means (genres + audio-features) -> "blocs" de style
//  2. candidats via la plateforme
//  3. scoring profil + station + 👍👎 + transition douce avec le précédent
//  4. file ordonnancée en chaîne optimale (greedy) -> les titres s'enchaînent bien
//  5. anti-répétition : jamais 2x le même artiste dans les 3 derniers morceaux
// ============================================================

export const STATIONS = {
  auto:       { label: '📻 Auto',        w: { genre: 1.0, pop: 1.0, year: 0.6, feat: 1.0, feedback: 1.0 }, targets: {} },
  energie:    { label: '⚡ Énergie',      w: { genre: 0.8, pop: 1.0, year: 0.4, feat: 1.6, feedback: 1.0 }, targets: { energy: 0.85, danceability: 0.8, tempo: 135 } },
  chill:      { label: '🌙 Chill',        w: { genre: 1.0, pop: 0.8, year: 0.5, feat: 1.6, feedback: 1.0 }, targets: { energy: 0.3, valence: 0.65, acousticness: 0.6, tempo: 90 } },
  focus:      { label: '🎧 Focus',        w: { genre: 0.9, pop: 0.7, year: 0.5, feat: 1.6, feedback: 1.0 }, targets: { energy: 0.45, valence: 0.5, tempo: 100 } },
  decouverte: { label: '🔭 Découverte',   w: { genre: 1.1, pop: 1.4, year: 0.4, feat: 1.0, feedback: 0.8 }, targets: {}, targetPop: 25 },
  moi:        { label: '❤️ 100% moi',     w: { genre: 1.6, pop: 1.0, year: 0.8, feat: 1.2, feedback: 1.5 }, targets: {} },
};

const gauss = (x, mu, sigma) => Math.exp(-((x - mu) ** 2) / (2 * sigma * sigma));
const mean = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

// ---------- k-means déterministe ----------
const mulberry32 = (seed) => function () {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const dist2 = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return s; };

function kmeans(points, k, iters = 30, seed = 42) {
  const rnd = mulberry32(seed);
  const centroids = [points[Math.floor(rnd() * points.length)]];
  while (centroids.length < k) { // init k-means++
    const d2 = points.map(p => Math.min(...centroids.map(c => dist2(p, c))));
    const sum = d2.reduce((a, b) => a + b, 0) || 1;
    let r = rnd() * sum, idx = 0;
    for (let i = 0; i < d2.length; i++) { r -= d2[i]; if (r <= 0) { idx = i; break; } }
    centroids.push(points[idx]);
  }
  const assign = new Array(points.length).fill(0);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < points.length; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < centroids.length; c++) { const d = dist2(points[i], centroids[c]); if (d < bd) { bd = d; best = c; } }
      assign[i] = best;
    }
    const sums = centroids.map(c => ({ s: new Array(c.length).fill(0), n: 0 }));
    points.forEach((p, i) => { const a = assign[i]; sums[a].n++; for (let j = 0; j < p.length; j++) sums[a].s[j] += p[j]; });
    centroids.forEach((c, ci) => { if (sums[ci].n) for (let j = 0; j < c.length; j++) c[j] = sums[ci].s[j] / sums[ci].n; });
  }
  return { centroids, assign };
}

// vecteur d'un morceau : one-hot des genres + audio-features normalisées
const vecOf = (t, genreList, hasFeat) => {
  const v = genreList.map(g => ((t.genres || []).includes(g) ? 1 : 0));
  if (hasFeat) {
    const f = t.features || {};
    v.push(f.energy ?? 0.5, f.danceability ?? 0.5, f.valence ?? 0.5, f.acousticness ?? 0.2, (f.tempo || 120) / 180);
  }
  return v;
};

// cluster d'un morceau = centroïde le plus proche
export function assignCluster(t, profile) {
  if (!t) return 'variétés';
  if (!profile?.centroids?.length) return (t.genres && t.genres[0]) || 'variétés';
  const v = vecOf(t, profile.genreList, profile.hasFeat);
  let best = 0, bd = Infinity;
  profile.centroids.forEach((c, i) => { const d = dist2(v, c); if (d < bd) { bd = d; best = i; } });
  return profile.clusters[best]?.key || 'variétés';
}

// score de transition prev -> cand : les morceaux doivent s'enchaîner avec du sens
function transitionScore(prev, cand, recentArtists) {
  if (!prev) return 0;
  let s = 0;
  const pg = prev.genres || [], cg = cand.genres || [];
  if (pg.length && cg.length) {
    const inter = pg.filter(g => cg.includes(g)).length;
    s += 2 * (inter / Math.max(pg.length, cg.length)); // recouvrement de genres
  }
  const recent = recentArtists || [];
  if (cand.artistId && recent.some(a => a && String(a) === String(cand.artistId))) s -= 6; // pas de répétition d'artiste récente
  if (prev.features && cand.features) {
    s += 1.2 * (1 - Math.abs(prev.features.energy - cand.features.energy));
    s += 0.8 * (1 - Math.abs(prev.features.valence - cand.features.valence));
    s += 0.6 * gauss(Math.abs(prev.features.tempo - cand.features.tempo), 0, 25);
  }
  return s;
}

export function buildProfile(tracks, sampleCap = 400) {
  // garde-fou : playlist vide -> profil neutre (pas de crash k-means)
  if (!tracks || !tracks.length) {
    return {
      count: 0, sampleSize: 0, genreW: {}, artistW: {}, clusters: [{ key: 'variétés', genre: 'variétés', mood: '', count: 0 }],
      centroids: [], genreList: [], hasFeat: false, popMean: null, yearMean: null, featMean: {},
      seedArtists: [], seedGenres: [], seedTracks: [], topGenre: null,
    };
  }
  // grosse playlist (1000+ titres) : échantillon représentatif pour l'analyse
  const sample = tracks.length > sampleCap
    ? Array.from({ length: sampleCap }, (_, i) => tracks[Math.floor(i * tracks.length / sampleCap)])
    : tracks;

  const genreW = {}, artistW = {}, years = [], pops = [];
  const feat = { energy: [], danceability: [], valence: [], acousticness: [], tempo: [] };
  for (const t of sample) {
    (t.genres || []).forEach(g => { genreW[g] = (genreW[g] || 0) + 1; });
    if (t.artistId) artistW[t.artistId] = (artistW[t.artistId] || 0) + 1;
    if (t.year) years.push(t.year);
    if (t.popularity != null) pops.push(t.popularity);
    if (t.features) for (const k in feat) if (t.features[k] != null) feat[k].push(t.features[k]);
  }
  const maxG = Math.max(1, ...Object.values(genreW));
  for (const g in genreW) genreW[g] /= maxG;
  const maxA = Math.max(1, ...Object.values(artistW));
  for (const a in artistW) artistW[a] /= maxA;

  const artists = Object.entries(artistW).sort((a, b) => b[1] - a[1])
    .map(([id, w]) => ({ id, w, name: sample.find(t => String(t.artistId) === String(id))?.artist || id }));
  const genres = Object.entries(genreW).sort((a, b) => b[1] - a[1]).map(([g]) => g);

  // ---------- clustering k-means de toute la playlist ----------
  const genreList = genres.slice(0, 12);
  const hasFeat = sample.some(t => t.features);
  const points = sample.map(t => vecOf(t, genreList, hasFeat));
  const k = Math.max(3, Math.min(10, Math.round(Math.sqrt(sample.length / 8))));
  const { centroids, assign } = kmeans(points, k);
  const pairs = centroids.map((c, ci) => {
    const members = sample.filter((_, i) => assign[i] === ci);
    const gc = {};
    members.forEach(t => (t.genres || []).forEach(g => { gc[g] = (gc[g] || 0) + 1; }));
    const genre = Object.entries(gc).sort((a, b) => b[1] - a[1])[0]?.[0] || 'variétés';
    let mood = '';
    if (hasFeat) {
      const fe = members.filter(t => t.features);
      if (fe.length) {
        const e = mean(fe.map(t => t.features.energy)), v = mean(fe.map(t => t.features.valence)), a = mean(fe.map(t => t.features.acousticness));
        mood = e > 0.7 ? 'énergique' : v < 0.35 ? 'mélancolique' : a > 0.6 ? 'acoustique' : e < 0.35 ? 'calme' : '';
      }
    }
    return { centroid: c, cluster: { key: mood ? `${genre} ${mood}` : genre, genre, mood, count: members.length } };
  }).filter(p => p.cluster.count > 0); // pas de clusters vides
  const clusters = pairs.map(p => p.cluster).sort((a, b) => b.count - a.count);
  const finalCentroids = pairs.map(p => p.centroid);
  if (!clusters.length) { // garde-fou
    clusters.push({ key: 'variétés', genre: 'variétés', mood: '', count: sample.length });
    finalCentroids.push(points[0]);
  }

  return {
    count: tracks.length,
    sampleSize: sample.length,
    genreW, artistW,
    clusters,
    centroids: finalCentroids,
    genreList, hasFeat,
    popMean: mean(pops),
    yearMean: mean(years),
    featMean: Object.fromEntries(Object.entries(feat).map(([k, v]) => [k, mean(v)])),
    seedArtists: artists.slice(0, 10),
    seedGenres: genres.slice(0, 6),
    seedTracks: sample.slice(0, 50).map(t => String(t.id || '').replace(/^spotify:/, '')).filter(Boolean),
    topGenre: genres[0] || null,
  };
}

// score un candidat + raisons explicables ("pourquoi ce morceau")
function scoreTrack(t, profile, station, feedback, history, prev, recentArtists) {
  const w = station.w, tg = station.targets || {};
  let s = 0;
  const reasons = [];

  if (t.genres?.length && profile.genreW) {
    const g = t.genres.reduce((a, g) => a + (profile.genreW[g] || 0), 0) / t.genres.length;
    s += w.genre * g * 2;
    const best = t.genres.reduce((a, g) => (profile.genreW[g] || 0) > (profile.genreW[a] || 0) ? g : a, t.genres[0]);
    if ((profile.genreW[best] || 0) > 0.25) reasons.push(`genre « ${best} » très présent dans ta playlist`);
  }
  if (t.artistId && (profile.artistW[t.artistId] || 0) > 0.15) {
    s += 0.8;
    reasons.push(`artiste déjà dans ta playlist (${t.artist.split(',')[0]})`);
  }
  if (t.popularity != null && profile.popMean != null) {
    const target = station.targetPop != null ? station.targetPop : profile.popMean;
    s += w.pop * gauss(t.popularity, target, 25) * 1.2;
    if (station.targetPop != null && station.targetPop <= 30) reasons.push('morceau peu connu, idéal pour découvrir');
  }
  if (t.year && profile.yearMean) {
    s += w.year * gauss(t.year, profile.yearMean, 10);
    if (Math.abs(t.year - profile.yearMean) < 4) reasons.push(`sorti en ${t.year}, comme la plupart de tes morceaux`);
  }
  if (t.features && profile.featMean && profile.featMean.energy != null) {
    let d = 0, n = 0;
    for (const k of ['energy', 'danceability', 'valence', 'acousticness']) {
      const target = tg[k] ?? profile.featMean[k];
      if (target != null && t.features[k] != null) { d += Math.abs(t.features[k] - target); n++; }
    }
    if (n) {
      s += w.feat * (1 - d / n) * 1.6;
      const e = t.features.energy ?? 0;
      if (tg.energy != null && Math.abs(e - tg.energy) < 0.2) reasons.push(tg.energy > 0.7 ? 'énergie élevée 🔥' : 'ambiance posée 🌿');
      else if (profile.featMean.energy != null && Math.abs(e - profile.featMean.energy) < 0.15) reasons.push('énergie proche de ta moyenne');
    }
    const tempo = t.features.tempo;
    if (tg.tempo != null && tempo && Math.abs(tempo - tg.tempo) < 25) reasons.push(`tempo ${Math.round(tempo)} BPM dans le ton de la station`);
  }
  const fbA = (feedback.artists[t.artistId] || 0);
  const fbG = (t.genres || []).reduce((a, g) => a + (feedback.genres[g] || 0), 0);
  const fb = fbA + fbG;
  if (fb !== 0) {
    s += fb * w.feedback;
    if (fb > 0) reasons.push('tu as aimé des morceaux comme celui-ci 👍');
    else reasons.push('écarté par tes écoutes précédentes 👎');
  }
  // enchaînement avec le morceau précédent
  if (prev) {
    s += transitionScore(prev, t, recentArtists) * 1.2;
    if (assignCluster(t, profile) === assignCluster(prev, profile)) {
      s += 0.8;
      if ((prev.genres || []).some(g => (t.genres || []).includes(g))) reasons.push('s\'enchaîne bien avec le morceau précédent');
    }
  }
  if (history.has(t.id)) s -= 100;

  return { score: s, reasons };
}

export function createRadio({ platform, seedTracks, onEvent, name, animator, initial }) {
  const emit = (type, data) => onEvent && onEvent({ type, ...data });
  const safeParse = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const _hist = safeParse('rp.history', []);
  const history = new Set(Array.isArray(_hist) ? _hist : []); // valeur corrompue = historique vide, pas de crash
  const _fb = safeParse('rp.feedback', null);
  const feedback = (_fb && typeof _fb === 'object' && _fb.artists && _fb.genres) ? _fb : { artists: {}, genres: {} };
  const save = () => {
    localStorage.setItem('rp.history', JSON.stringify([...history].slice(-300)));
    localStorage.setItem('rp.feedback', JSON.stringify(feedback));
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('rp-change')); // synchro compte
  };

  const profile = buildProfile(seedTracks);
  // forme attendue par platform.discover()
  const discoverSeeds = { artists: profile.seedArtists, genres: profile.seedGenres, tracks: profile.seedTracks };
  const recentArtists = []; // anti-répétition sur les derniers morceaux

  const radio = {
    profile,
    name: name || 'Radio Perso',
    animator: animator || null,
    queue: initial?.queue ? [...initial.queue] : [],
    current: initial?.current || null,
    previous: null,
    station: STATIONS.auto,
    stationKey: 'auto',
    history, feedback,

    // NB: arrow -> "this" n'est PAS l'objet radio en module ESM : on ferme sur la variable radio
    clusterOf: (t) => assignCluster(t || radio.current, profile),

    async start() {
      // reprise d'antenne : on rend le morceau en cours + la file tels quels
      if (this.current) {
        const { reasons } = scoreTrack(this.current, profile, this.station, feedback, history, null, recentArtists);
        this.currentReasons = reasons;
        emit('current', { track: this.current, reasons });
        emit('queue', { queue: this.queue });
        await this._fill();
        return;
      }
      await this._fill();
      await this._next();
    },

    // sérialisé : évite que deux remplissages concurrents choisissent les mêmes morceaux
    _fill() {
      this._fillChain = (this._fillChain || Promise.resolve()).then(() => this._fillNow());
      return this._fillChain;
    },

    async _fillNow() {
      const need = 6 - this.queue.length;
      if (need <= 0) { emit('queue', { queue: this.queue }); return; }
      const exclude = new Set([...history, ...this.queue.map(t => t.id), this.current?.id].filter(Boolean));
      const prev = this.current || this.previous;
      const curCluster = prev ? assignCluster(prev, profile) : null;

      // 1) pool de candidats scorés (avec bonus de bloc = même cluster que le morceau en cours)
      const pool = [];
      for (let round = 0; round < 4 && pool.length < 24; round++) {
        let cands = [];
        try { cands = await platform.discover(discoverSeeds, exclude); } catch (e) { console.warn('discover', e); }
        if (!cands.length) break;
        for (const t of cands) {
          if (exclude.has(t.id) || pool.some(p => p.t.id === t.id)) continue;
          const sc = scoreTrack(t, profile, this.station, feedback, history, prev, recentArtists);
          pool.push({ t, score: sc.score, reasons: sc.reasons }); // bonus de bloc appliqué dans la chaîne gloutonne
        }
        cands.forEach(t => exclude.add(t.id));
      }
      // la playlist elle-même participe toujours (base de la radio + repli si discover échoue)
      for (const t of seedTracks) {
        if (exclude.has(t.id) || pool.some(p => p.t.id === t.id)) continue;
        const sc = scoreTrack(t, profile, this.station, feedback, history, prev, recentArtists);
        pool.push({ t, score: sc.score + 2, reasons: ['dans ta playlist', ...sc.reasons] });
      }
      if (!pool.length && history.size) {
        // toute la playlist a déjà été écoutée (history pleine) : on efface l'historique
        // et on re-rempit le pool depuis les seeds pour recommencer la radio
        history.clear(); save(); exclude.clear();
        for (const t of seedTracks) {
          if (pool.some(p2 => p2.t.id === t.id)) continue;
          const sc = scoreTrack(t, profile, this.station, feedback, history, prev, recentArtists);
          pool.push({ t, score: sc.score + 2, reasons: ['dans ta playlist', ...sc.reasons] });
        }
      }
      if (!pool.length) { emit('queue', { queue: this.queue }); return; }

      // 2) sélection DIVERSIFIÉE par cluster (round-robin) puis chaîne gloutonne :
      //    la file ordonnée pour des transitions douces, avec changement de bloc
      //    (cluster) toutes les 3 à 5 pistes comme une vraie radio
      pool.sort((a, b) => b.score - a.score);
      const byCluster = new Map();
      for (const p of pool) {
        const cl = assignCluster(p.t, profile);
        if (!byCluster.has(cl)) byCluster.set(cl, []);
        byCluster.get(cl).push(p);
      }
      const selected = [];
      const groups = [...byCluster.values()];
      const target = Math.max(need + 6, 16);
      for (let idx = 0; selected.length < target && groups.some(q => q.length > idx); idx++) {
        for (const q of groups) if (q[idx]) selected.push(q[idx]);
      }
      const rest = [...selected];
      const path = [];
      const blockSize = 3 + Math.floor(Math.random() * 3); // 3..5 morceaux par bloc
      let streak = 0;
      let cursor = prev;
      let cursorCluster = cursor ? assignCluster(cursor, profile) : null;
      while (rest.length && path.length < need + 4) {
        const forceSwitch = streak >= blockSize;
        const hasAlt = rest.some(r => assignCluster(r.t, profile) !== cursorCluster);
        let bi = 0, bs = -Infinity;
        for (let i = 0; i < rest.length; i++) {
          const cl = assignCluster(rest[i].t, profile);
          if (forceSwitch && hasAlt && cl === cursorCluster) continue; // on force le changement de bloc
          let ts = transitionScore(cursor, rest[i].t, recentArtists) + rest[i].score * 0.15;
          if (!forceSwitch && cl === cursorCluster) ts += 1.5; // bonus de bloc (3-5 pistes de suite)
          if (ts > bs) { bs = ts; bi = i; }
        }
        const nxt = rest.splice(bi, 1)[0];
        const nc = assignCluster(nxt.t, profile);
        streak = (nc === cursorCluster) ? streak + 1 : 0;
        path.push(nxt);
        cursor = nxt.t;
        cursorCluster = nc;
      }
      for (const p of path) {
        if (this.queue.length >= 6) break;
        this.queue.push({ ...p.t, _score: p.score });
      }
      emit('queue', { queue: this.queue });
    },

    async _next() {
      if (this.current) { history.add(this.current.id); save(); }
      this.previous = this.current;
      await this._fill();
      this.current = this.queue.shift() || null;
      if (this.current) {
        if (this.current.artistId) {
          recentArtists.unshift(this.current.artistId);
          if (recentArtists.length > 3) recentArtists.pop();
        }
        const { reasons } = scoreTrack(this.current, profile, this.station, feedback, history, this.previous, recentArtists);
        this.currentReasons = reasons;
        emit('current', { track: this.current, reasons });
      }
      this._avoidArtistRepeat(); // garde l'ordre en chaîne, échange juste la tête si artiste répété
      return this.current;
    },

    // si la tête de file répète un artiste des 3 derniers morceaux, on la pousse derrière une alternative
    _avoidArtistRepeat() {
      if (!this.queue.length) return;
      const head = this.queue[0];
      if (!head?.artistId || !recentArtists.some(a => String(a) === String(head.artistId))) return;
      const j = this.queue.findIndex((t, i) => i > 0 && !recentArtists.some(a => String(a) === String(t.artistId)));
      if (j > 0) {
        const [t] = this.queue.splice(j, 1);
        this.queue.unshift(t);
        emit('queue', { queue: this.queue });
      }
    },

    next() { return this._next(); },

    // joue immédiatement le morceau n°i de la file (clic sur la file)
    async playAt(i) {
      if (!this.queue[i]) return this._next();
      const [t] = this.queue.splice(i, 1);
      this.queue.unshift(t);
      return this._next();
    },

    skip() {
      this._applyFeedback(this.current, -0.5, -0.2);
      return this._next();
    },

    // réordonne la file (drag & drop / boutons ↑↓)
    move(from, to) {
      if (from === to || !this.queue[from] || to < 0 || to >= this.queue.length) return;
      const [t] = this.queue.splice(from, 1);
      this.queue.splice(to, 0, t);
      emit('queue', { queue: this.queue });
    },

    // retire un morceau de la file
    removeAt(i) {
      if (!this.queue[i]) return null;
      const [t] = this.queue.splice(i, 1);
      emit('queue', { queue: this.queue });
      this._fill();
      return t;
    },

    clearQueue() {
      this.queue = [];
      emit('queue', { queue: this.queue });
      this._fill();
    },

    like() {
      this._applyFeedback(this.current, +0.6, +0.3, true);
      this._rescore();
      emit('profile', { profile, feedback });
    },

    dislike() {
      this._applyFeedback(this.current, -0.7, -0.3, true);
      this._rescore();
      emit('profile', { profile, feedback });
    },

    _applyFeedback(track, da, dg, saveIt = false) {
      if (!track) return;
      if (track.artistId) feedback.artists[track.artistId] = (feedback.artists[track.artistId] || 0) + da;
      for (const g of track.genres || []) feedback.genres[g] = (feedback.genres[g] || 0) + dg;
      if (saveIt) save();
    },

    _rescore() {
      const prev = this.current || this.previous;
      for (const item of this.queue) {
        item._score = scoreTrack(item, profile, this.station, feedback, history, prev, recentArtists).score;
      }
      this.queue.sort((a, b) => b._score - a._score);
      emit('queue', { queue: this.queue });
    },

    setStation(key) {
      if (!STATIONS[key]) return;
      this.stationKey = key;
      this.station = STATIONS[key];
      this._rescore();
      if (this.current) {
        const { reasons } = scoreTrack(this.current, profile, this.station, feedback, history, this.previous, recentArtists);
        this.currentReasons = reasons;
        emit('current', { track: this.current, reasons });
      }
    },

    reasonsFor(track) {
      return scoreTrack(track || this.current, profile, this.station, feedback, history, this.previous, recentArtists).reasons;
    },
  };
  return radio;
}

// ============================================================
// Identité d'une radio générée par l'analyse de la playlist :
// nom thématique, animateur adapté au genre/humeur, ambiance.
// Déterministe (hash du nom) : la même playlist donne toujours
// la même identité.
// ============================================================
const GENRE_NAME_PATTERNS = [
  [/rap|hip.?hop|trap|drill/, ['Boom {X}', '{X} 9.2 FM', 'La {X} Tape', '{X} Street', 'Block {X}']],
  [/electro|techno|house|edm|dance|club/, ['Voltage {X}', '{X} Club', 'Néon {X}', 'Pulse {X}', 'Warehouse {X}']],
  [/jazz|blues|soul|funk/, ['Blue {X}', '{X} Blue Note', 'Smoky {X}', 'Velours {X}']],
  [/rock|metal|punk|indie|alternatif|grunge/, ['{X} Rock', 'Guitar {X}', 'Feedback {X}', 'Loud {X}']],
  [/pop|variété|chanson|franç|french|disco/, ['{X} Pop', 'La {X} Wave', 'Ondes {X}', 'Hit Parade {X}']],
  [/classique|classical|opéra|opera|baroque/, ['{X} Classique', 'Allegro {X}', '{X} Philharmonie']],
  [/reggae|dancehall|afro|world|latino/, ['Sun {X}', '{X} Vibes', 'Island {X}', 'Ritmo {X}']],
  [/rap|rn.?b|urbain/, ['{X} Urbain', 'City {X}']],
  [/énergique|energetic/, ['Turbo {X}', '{X} Power']],
  [/calme|acoustique|acoustic|folk|ambient|mélancolique|chill|doux|lo.?fi/, ['Cocoon {X}', '{X} Doux', 'Slow {X}', 'Home {X}']],
];
const GENERIC_NAME_PATTERNS = ['Radio {X}', '{X} FM', 'Fréquence {X}', 'Ondes {X}', '{X} Live', '{X} Station', 'Le {X} Club', '{X} Sessions', 'La {X} Wave', '{X} Vibes'];
const PERSONA_BY_GENRE = [
  [/rap|hip.?hop|trap|drill|urbain/, 'Max'],
  [/electro|techno|house|edm|dance|énergique|club/, 'Jules'],
  [/jazz|blues|soul|funk|chill|calme|acoustique|folk|ambient|mélancolique|lo.?fi|doux/, 'Nina'],
  [/rock|metal|punk|indie|grunge/, 'Karim'],
  [/pop|variété|chanson|franç|french|disco/, 'Léa'],
  [/classique|opéra|opera|baroque/, 'Inès'],
  [/reggae|dancehall|afro|world|latino/, 'Sofia'],
];
const PERSONA_NAMES = ['Léa', 'Max', 'Nina', 'Jules', 'Sofia', 'Karim', 'Inès', 'Théo'];

export function generateIdentity(label, profile) {
  const base = (label || 'Syntonie').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'Syntonie';
  let h = 0;
  for (const c of base.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pick = (arr) => arr[h % arr.length];
  const genre = (profile?.topGenre || '').toLowerCase();
  const mood = profile?.clusters?.[0]?.mood || '';
  const haystack = genre + ' ' + mood + ' ' + base.toLowerCase();
  let patterns = GENERIC_NAME_PATTERNS;
  for (const [re, pats] of GENRE_NAME_PATTERNS) { if (re.test(haystack)) { patterns = pats; break; } }
  const name = pick(patterns).replace('{X}', base);
  let animator = null;
  for (const [re, p] of PERSONA_BY_GENRE) { if (re.test(haystack)) { animator = p; break; } }
  if (!animator) animator = PERSONA_NAMES[h % PERSONA_NAMES.length];
  const topArtists = (profile?.seedArtists || []).slice(0, 3).map(a => a.name.split(',')[0]);
  const tagline = [genre || 'variétés', ...topArtists].filter(Boolean).slice(0, 3).join(' · ');
  return { name, animator, genre: profile?.topGenre || null, mood, tagline, hash: h };
}
