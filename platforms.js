import { SPOTIFY_CLIENT_ID } from './spotify-client-id.js';
import { DEEZER_APP_ID } from './deezer-app-id.js';

// ============================================================
// platforms.js — connexion & données : Spotify, Deezer, Apple Music,
// import de fichier, mode démo. Tout est normalisé vers un "track" :
// { id, platform, title, artist, artistId, album, albumArt, durationMs,
//   uri, previewUrl, externalUrl, genres[], popularity, year, features }
// ============================================================

// ---------- petits utilitaires ----------
const rand = (n, chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~') =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), b => chars[b % chars.length]).join('');

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const fmtTime = (ms) => {
  if (!ms || !isFinite(ms)) return '0:00';
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ============================================================
// SPOTIFY (OAuth PKCE + Web Playback SDK pour Premium)
// ============================================================
const SPOTIFY_SCOPES = [
  'streaming', 'user-read-email', 'user-read-private',
  'user-read-playback-state', 'user-modify-playback-state',
  'user-read-currently-playing', 'playlist-read-private',
  'playlist-read-collaborative', 'user-library-read',
].join(' ');

const redirectUri = () => {
  let p = location.pathname;
  if (p.endsWith('index.html')) p = p.slice(0, -'index.html'.length);
  if (!p.endsWith('/')) p += '/';
  return location.origin + p;
};

export const spotify = {
  id: 'spotify',
  label: 'Spotify',
  clientId: localStorage.getItem('rp.spotify.clientId') || SPOTIFY_CLIENT_ID, // défaut partagé (PKCE, public)
  defaultClientId: SPOTIFY_CLIENT_ID, // pour réinitialiser l'override local
  market: 'FR',

  hasToken() {
    const t = this._token();
    return !!(t && t.access && t.exp > Date.now());
  },
  _token() {
    try {
      // persistant (localStorage) pour survivre à la fermeture + synchro compte ; migration depuis sessionStorage
      let raw = localStorage.getItem('rp.spotify.token');
      if (!raw) {
        raw = sessionStorage.getItem('rp.spotify.token');
        if (raw) localStorage.setItem('rp.spotify.token', raw);
      }
      return JSON.parse(raw || 'null');
    } catch { return null; }
  },
  _saveToken(d) {
    localStorage.setItem('rp.spotify.token', JSON.stringify({
      access: d.access_token,
      refresh: d.refresh_token || (this._token() || {}).refresh,
      exp: Date.now() + (d.expires_in - 60) * 1000,
    }));
    window.dispatchEvent(new CustomEvent('rp-change')); // synchro compte
  },

  redirectUri,

  // Un Client ID Spotify = 32 caractères hexadécimaux (jamais le secret ni une clé « spak_… »)
  validClientId(v) { return typeof v === 'string' && /^[0-9a-f]{32}$/i.test(v.trim()); },

  _invalidClientIdMsg() {
    return 'Client ID Spotify invalide — un Client ID fait 32 caractères hexadécimaux (0-9, a-f), visible sur developer.spotify.com/dashboard → ton app. Ne colle PAS le Client Secret ni une clé « spak_… ».';
  },

  // Message guidé quand Spotify répond invalid_client : quasi toujours la Redirect URI
  // non enregistrée dans le dashboard de l'app liée à ce Client ID.
  _redirectHelpMsg() {
    return 'Spotify refuse ce Client ID pour l\'URL « ' + redirectUri() + ' ». Sur developer.spotify.com/dashboard → ton app → Edit Settings → Redirect URIs, ajoute EXACTEMENT : ' + redirectUri() + ' (slash final compris), puis réessaie.';
  },

  // Enregistre (ou efface) un Client ID perso. Retourne { ok, msg } pour l'UI.
  setClientId(v) {
    v = (v || '').trim();
    if (!v) {
      localStorage.removeItem('rp.spotify.clientId');
      this.clientId = this.defaultClientId;
      return { ok: true, msg: 'Client ID perso effacé ✔ — retour au Client ID partagé intégré à Syntonie.' };
    }
    if (!this.validClientId(v)) return { ok: false, msg: this._invalidClientIdMsg() };
    this.clientId = v;
    localStorage.setItem('rp.spotify.clientId', v);
    return { ok: true, msg: 'Client ID enregistré ✔ IMPORTANT : ajoute la Redirect URI affichée ci-dessus dans Edit Settings → Redirect URIs de CETTE app Spotify, sinon Spotify refusera la connexion (invalid_client).' };
  },

  // efface la session Spotify (token + PKCE) et revient au Client ID partagé
  disconnect() {
    localStorage.removeItem('rp.spotify.token');
    sessionStorage.removeItem('rp.spotify.token');
    sessionStorage.removeItem('rp.pkce');
    if (this.clientId !== this.defaultClientId) {
      localStorage.removeItem('rp.spotify.clientId');
      this.clientId = this.defaultClientId;
    }
    window.dispatchEvent(new CustomEvent('rp-change')); // synchro compte
  },

  // session morte (invalid_client / invalid_grant, souvent un token synchronisé depuis un
  // autre appareil avec un Client ID perso supprimé) : on nettoie et on relance l'OAuth
  // avec le Client ID partagé intégré.
  async recover(reason) {
    this.disconnect();
    const e = new Error('Session Spotify invalide (' + reason + ') — reconnexion automatique avec le Client ID partagé…');
    e.reauth = true;
    setTimeout(() => this.startAuth().catch(() => {}), 300);
    return e;
  },

  async startAuth() {
    if (!this.clientId) throw new Error('Client ID Spotify manquant — configure-le d\'abord.');
    if (!this.validClientId(this.clientId)) throw new Error(this._invalidClientIdMsg());
    const verifier = rand(64);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const state = rand(16);
    sessionStorage.setItem('rp.pkce', JSON.stringify({ verifier, state, redirect: redirectUri() }));
    const p = new URLSearchParams({
      response_type: 'code', client_id: this.clientId, scope: SPOTIFY_SCOPES,
      redirect_uri: redirectUri(), state, code_challenge: challenge,
      code_challenge_method: 'S256', show_dialog: 'true',
    });
    location.href = 'https://accounts.spotify.com/authorize?' + p.toString();
  },

  // À appeler au chargement de la page : finalise le retour OAuth.
  async handleCallback() {
    const q = new URLSearchParams(location.search);
    // Spotify a refusé la connexion (client_id inconnu / redirect_uri non enregistré sur CET appareil…)
    const oauthError = q.get('error');
    if (oauthError) {
      history.replaceState(null, '', location.pathname);
      if (oauthError === 'access_denied') return false; // annulation par l'utilisateur : silencieuse
      if (oauthError === 'invalid_client') {
        if (this.clientId !== this.defaultClientId) {
          // le Client ID perso (souvent synchronisé depuis un autre appareil) n'a pas cette URL
          // enregistrée dans son dashboard : on retombe sur le Client ID partagé et on relance
          localStorage.removeItem('rp.spotify.clientId');
          this.clientId = this.defaultClientId;
          window.dispatchEvent(new CustomEvent('rp-change'));
          setTimeout(() => this.startAuth().catch(() => {}), 400);
          return 'retry-default-client';
        }
        // même le Client ID partagé est refusé -> la Redirect URI n'est pas dans le dashboard de l'app
        throw new Error(this._redirectHelpMsg());
      }
      throw new Error('Spotify a refusé la connexion : ' + oauthError);
    }
    const code = q.get('code'), state = q.get('state');
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('rp.pkce') || 'null'); } catch { saved = null; }
    if (!code || !saved || saved.state !== state) return false;
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId, grant_type: 'authorization_code',
        code, redirect_uri: saved.redirect, code_verifier: saved.verifier,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      if (body.error === 'invalid_client' || body.error === 'invalid_grant') {
        if (this.clientId !== this.defaultClientId) {
          // Client ID perso (souvent synchronisé depuis un autre appareil) refusé ici :
          // on retombe sur le Client ID partagé et on relance
          localStorage.removeItem('rp.spotify.clientId');
          this.clientId = this.defaultClientId;
          window.dispatchEvent(new CustomEvent('rp-change'));
          sessionStorage.removeItem('rp.pkce');
          history.replaceState(null, '', location.pathname);
          setTimeout(() => this.startAuth().catch(() => {}), 400);
          return 'retry-default-client';
        }
        if (body.error === 'invalid_grant') {
          // code déjà consommé / expiré : on nettoie et on relance proprement
          throw await this.recover('invalid_grant');
        }
        throw new Error(this._redirectHelpMsg());
      }
      throw new Error('Échange du code Spotify impossible (' + res.status + (body.error ? ' : ' + body.error : '') + ')');
    }
    this._saveToken(await res.json());
    sessionStorage.removeItem('rp.pkce');
    history.replaceState(null, '', location.pathname);
    return true;
  },

  async _refresh() {
    const t = this._token();
    if (!t || !t.refresh) throw new Error('Session Spotify expirée, reconnecte-toi.');
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId, grant_type: 'refresh_token', refresh_token: t.refresh,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const err = body.error || '';
      if (err === 'invalid_client' || err === 'invalid_grant') {
        throw await this.recover(err); // nettoie + relance l'OAuth avec le Client ID partagé
      }
      throw new Error('Refresh Spotify impossible (' + res.status + (err ? ' : ' + err : '') + '), reconnecte-toi.');
    }
    this._saveToken(await res.json());
  },

  // 403 Spotify : souvent "compte non autorisé sur cette app" (mode développement, 25 users max)
  _403msg(m) {
    if (/not registered|developer dashboard/i.test(m || '')) return "Spotify refuse (403) : ton compte n'est PAS autorisé sur cette app Spotify (mode développement = 25 utilisateurs max). Ajoute ton e-mail Spotify sur developer.spotify.com/dashboard → ton app → « User Management », ou crée ta propre app et colle son Client ID via « Client ID… » (pense aussi à y enregistrer la Redirect URI). Sinon, crée ta radio SANS Spotify : colle un lien Deezer / YouTube / SoundCloud ou importe un fichier CSV ci-dessous.";
    if (/premium/i.test(m || '')) return "Spotify refuse (403) : cet appel exige un compte Premium. Utilise plutôt un lien public ou un fichier.";
    return "Spotify refuse (403 — Forbidden)" + (m ? ' : ' + m : '') + ". Réessaie avec un autre Client ID (« Client ID… »), ou crée ta radio depuis un lien Deezer / YouTube / SoundCloud / un fichier CSV (en bas de page).";
  },

  async api(path, opts = {}) {
    let t = this._token();
    if (!t) throw new Error('Non connecté à Spotify.');
    if (t.exp < Date.now()) { await this._refresh(); t = this._token(); }
    const url = path.startsWith('http') ? path : 'https://api.spotify.com/v1' + path;
    const doFetch = () => fetch(url, {
      ...opts,
      headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + t.access },
    });
    let res = await doFetch();
    if (res.status === 401) {
      try { await this._refresh(); } catch (e) { if (e.reauth) throw e; throw e; }
      t = this._token();
      if (!t) { const e = new Error('Session Spotify expirée, reconnecte-toi.'); e.reauth = true; throw e; }
      res = await doFetch();
    }
    if (res.status === 204) return null;
    if (res.status === 403) {
      // retente une fois avec un token tout frais (scopes complets re-demandés)
      try { await this._refresh(); t = this._token(); if (t) res = await doFetch(); } catch (e) { if (e.reauth) throw e; }
      if (res.status === 204) return null;
      if (res.ok) return res.json();
      const body = await res.json().catch(() => ({}));
      const msg = body?.error?.message || (typeof body?.error === 'string' ? body.error : '');
      const e = new Error(this._403msg(msg));
      e.status = 403;
      throw e;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const msg = body?.error?.message || (typeof body?.error === 'string' ? body.error : '');
      const e = new Error('Spotify API ' + res.status + (msg ? ' — ' + msg : ''));
      e.status = res.status;
      throw e;
    }
    return res.json();
  },

  async me() {
    const m = await this.api('/me');
    this.market = m.country || 'FR';
    return m;
  },

  async myPlaylists() {
    const out = [];
    let url = '/me/playlists?limit=50';
    while (url) {
      const r = await this.api(url);
      for (const p of r.items || []) {
        if (!p) continue;
        out.push({
          id: p.id, name: p.name, count: p.tracks?.total ?? '—',
          cover: p.images?.[0]?.url || p.images?.[1]?.url || '',
          owner: p.owner?.display_name || '',
        });
      }
      url = r.next || null;
    }
    return out;
  },

  // ♥ Mes titres likés Spotify (/me/tracks, paginé)
  async likedTracks(max = 500) {
    const out = [];
    let url = '/me/tracks?limit=50';
    while (url && out.length < max) {
      const r = await this.api(url);
      for (const it of r.items || []) {
        const t = it && it.track;
        if (t && t.id) out.push(this._normalize(t));
      }
      url = r.next || null;
    }
    return out;
  },

  async searchPlaylists(q) {
    const r = await this.api('/search?q=' + encodeURIComponent(q) + '&type=playlist&limit=20');
    return (r.playlists?.items || []).filter(Boolean).map(p => ({
      id: p.id, name: p.name, count: p.tracks?.total ?? '—',
      cover: p.images?.[0]?.url || '', owner: p.owner?.display_name || '',
    }));
  },

  async playlistTracks(id) {
    const grab = async (startUrl) => {
      const out = [];
      let url = startUrl;
      while (url) {
        const r = await this.api(url);
        for (const it of r.items || []) {
          const t = it && it.track;
          if (!t || !t.id) continue;
          out.push(this._normalize(t));
        }
        url = r.next || null;
      }
      return out;
    };
    let out;
    try {
      out = await grab(`/playlists/${id}/tracks?limit=100&fields=items(track(id,name,uri,preview_url,duration_ms,popularity,artists(id,name),album(name,images,release_date))),next`);
    } catch (e) {
      // repli : requête standard sans fields (plus robuste selon les comptes)
      out = await grab(`/playlists/${id}/tracks?limit=100`);
      if (!out.length) throw e; // on remonte l'erreur d'origine si le repli aussi échoue
    }
    // enrichissements : genres des artistes + audio features (peuvent être restreints)
    await this._enrich(out);
    return out;
  },

  _normalize(t) {
    return {
      id: 'spotify:' + t.id,
      platform: 'spotify',
      title: t.name,
      artist: (t.artists || []).map(a => a.name).join(', ') || 'Inconnu',
      artistId: t.artists?.[0]?.id || t.artists?.[0]?.name || t.artists?.[0]?.name,
      album: t.album?.name || '',
      albumArt: t.album?.images?.[0]?.url || t.album?.images?.[1]?.url || '',
      durationMs: t.duration_ms || 0,
      uri: t.uri,
      previewUrl: t.preview_url || '',
      externalUrl: t.external_urls?.spotify || '',
      genres: [],
      popularity: t.popularity ?? null,
      year: t.album?.release_date ? +String(t.album.release_date).slice(0, 4) : null,
      features: null,
    };
  },

  async _artists(ids) {
    if (!ids.length) return [];
    const r = await this.api('/artists?ids=' + ids.slice(0, 50).join(','));
    return r.artists || [];
  },

  async _enrich(tracks) {
    // genres via artistes (batch)
    const artistIds = [...new Set(tracks.map(t => t.artistId).filter(Boolean))];
    const genreMap = {};
    for (let i = 0; i < artistIds.length; i += 50) {
      try {
        const arts = await this._artists(artistIds.slice(i, i + 50));
        for (const a of arts) genreMap[a.id] = a.genres || [];
      } catch { /* ignore */ }
    }
    for (const t of tracks) t.genres = genreMap[t.artistId] || [];
    // audio features (endpoint parfois restreint -> on ignore l'erreur)
    try {
      for (let i = 0; i < tracks.length; i += 100) {
        const ids = tracks.slice(i, i + 100).map(t => t.id.replace('spotify:', ''));
        const r = await this.api('/audio-features?ids=' + ids.join(','));
        (r.audio_features || []).forEach((f, j) => {
          if (f && tracks[i + j]) tracks[i + j].features = {
            energy: f.energy, danceability: f.danceability, valence: f.valence,
            acousticness: f.acousticness, tempo: f.tempo,
          };
        });
      }
    } catch { /* audio-features restreint : on s'en passe */ }
  },

  // ---------- découverte de morceaux pour la radio ----------
  async discover(seeds, excludeIds) {
    const exclude = excludeIds || new Set();
    const candidates = [];
    const push = (t) => { if (!exclude.has(t.id)) candidates.push(t); };

    // 1) top tracks des artistes de la playlist + artistes similaires
    const seedArtistIds = seeds.artists.map(a => a.id).filter(Boolean).slice(0, 10);
    const relatedIds = new Set();
    for (const aid of seedArtistIds.slice(0, 5)) {
      try {
        const r = await this.api(`/artists/${aid}/related-artists`);
        (r.artists || []).slice(0, 5).forEach(a => relatedIds.add(a.id));
      } catch { /* ignore */ }
    }
    const allArtistIds = [...new Set([...seedArtistIds, ...relatedIds])].slice(0, 25);
    for (const aid of allArtistIds) {
      try {
        const r = await this.api(`/artists/${aid}/top-tracks?market=${this.market}`);
        (r.tracks || []).forEach(t => { if (t) push(this._normalize(t)); });
      } catch { /* ignore */ }
    }

    // 2) recherche par genre
    for (const g of seeds.genres.slice(0, 4)) {
      try {
        const r = await this.api(`/search?q=${encodeURIComponent('genre:"' + g + '"')}&type=track&limit=20&market=${this.market}`);
        (r.tracks?.items || []).forEach(t => { if (t) push(this._normalize(t)); });
      } catch { /* ignore */ }
    }

    // 3) endpoint recommendations (si autorisé pour cette app)
    try {
      const p = new URLSearchParams({ limit: '30', market: this.market });
      if (seedArtistIds.length) p.set('seed_artists', seedArtistIds.slice(0, 3).join(','));
      if (seeds.genres.length) p.set('seed_genres', seeds.genres.slice(0, 2).join(','));
      if (seeds.tracks.length) p.set('seed_tracks', seeds.tracks.slice(0, 2).join(','));
      const r = await this.api('/recommendations?' + p.toString());
      (r.tracks || []).forEach(t => { if (t) push(this._normalize(t)); });
    } catch { /* endpoint restreint pour les nouvelles apps */ }

    // dédoublonne + enrichit
    const seen = new Set();
    const uniq = candidates.filter(t => !seen.has(t.id) && (seen.add(t.id), true));
    await this._enrich(uniq);
    return uniq;
  },

  // ---------- lecture (Web Playback SDK, compte Premium requis) ----------
  async control(action, params = {}) {
    const q = new URLSearchParams({ device_id: params.deviceId, ...params.extra });
    if (action === 'play-uris') {
      return this.api(`/me/player/play?device_id=${params.deviceId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uris: params.uris }),
      });
    }
    if (action === 'resume') return this.api(`/me/player/play?device_id=${params.deviceId}`, { method: 'PUT' });
    if (action === 'pause') return this.api(`/me/player/pause?device_id=${params.deviceId}`, { method: 'PUT' });
    if (action === 'seek') return this.api(`/me/player/seek?device_id=${params.deviceId}&position_ms=${params.ms}`, { method: 'PUT' });
    if (action === 'volume') return this.api(`/me/player/volume?device_id=${params.deviceId}&volume_percent=${params.v}`, { method: 'PUT' });
  },
};

// ============================================================
// DEEZER (API publique, zéro configuration — extraits 30 s)
// ============================================================
function jsonp(url) {
  // Deezer n'autorise pas localhost en CORS -> JSONP (output=jsonp&callback=)
  return new Promise((resolve, reject) => {
    const cb = 'dzcb' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const timer = setTimeout(() => { delete window[cb]; s.remove(); reject(new Error('jsonp timeout')); }, 15000);
    window[cb] = (d) => { clearTimeout(timer); delete window[cb]; s.remove(); resolve(d); };
    s.onerror = () => { clearTimeout(timer); delete window[cb]; s.remove(); reject(new Error('jsonp deezer')); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'output=jsonp&callback=' + cb;
    document.head.appendChild(s);
  });
}

async function dzApi(path) {
  const url = 'https://api.deezer.com' + path;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Deezer ' + r.status);
    return await r.json();
  } catch (e) {
    return jsonp(url); // CORS bloqué depuis localhost -> JSONP
  }
}

const DZ_PERMS = ['basic_access', 'email', 'offline_access', 'manage_library', 'listening_history'];
const DZ_SDK = 'https://cdns-files.deezer.com/js/min/dz.js';

export const deezer = {
  id: 'deezer',
  label: 'Deezer',
  _genreCache: {},
  appId: localStorage.getItem('rp.deezer.appId') || DEEZER_APP_ID,
  _connected: localStorage.getItem('rp.deezer.connected') === '1',

  // charge le SDK officiel + init (une fois)
  async ensureSdk() {
    if (!this.appId) throw new Error('App ID Deezer manquant — crée une app sur developers.deezer.com et mets l\'ID dans deezer-app-id.js');
    if (!window.DZ) {
      await new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = DZ_SDK; s.onload = res; s.onerror = () => rej(new Error('SDK Deezer introuvable'));
        document.head.appendChild(s);
      });
    }
    if (!this._dzInit) { window.DZ.init({ appId: this.appId, permissions: DZ_PERMS }); this._dzInit = true; }
    return window.DZ;
  },
  hasSession() { return this._connected; },

  // connexion OAuth Deezer (popup) — playlists privées + Flow + lecture intégrale si Premium
  async connect() {
    const DZ = await this.ensureSdk();
    let st = await new Promise(res => DZ.getLoginStatus(res));
    if (st.status !== 'connected') {
      await new Promise(res => DZ.login(() => res(), { permissions: DZ_PERMS }));
      st = await new Promise(res => DZ.getLoginStatus(res));
    }
    if (st.status !== 'connected') throw new Error('Connexion Deezer refusée.');
    this._connected = true;
    localStorage.setItem('rp.deezer.connected', '1');
    window.dispatchEvent(new CustomEvent('rp-change'));
  },

  async apiDz(path) {
    const DZ = await this.ensureSdk(); // charge le SDK si la page a été rechargée (window.DZ sinon undefined)
    return new Promise((res, rej) => DZ.api(path, (r) => (r && r.error ? rej(new Error(r.error.message || 'Deezer')) : res(r))));
  },

  // ♥ Mes favoris Deezer (user/me/tracks, paginé) — compte connecté requis
  async likedTracks(max = 500) {
    if (!this.hasSession()) return [];
    const out = [];
    let index = 0;
    while (out.length < max) {
      const r = await this.apiDz(`user/me/tracks?limit=100&index=${index}`);
      const data = r.data || [];
      data.forEach(t => { if (t && t.id) out.push(this._normalize(t)); });
      if (!r.next || !data.length) break;
      index += 100;
    }
    await this._attachGenres(out);
    return out;
  },

  async myPlaylists() {
    if (!this.hasSession()) return [];
    const r = await this.apiDz('user/me/playlists?limit=100');
    return (r.data || []).filter(Boolean).map(p => ({
      id: String(p.id), name: p.title, count: p.nb_tracks,
      cover: p.picture_big || p.picture_medium || '', owner: 'moi',
    }));
  },

  // Flow Deezer : la radio perso officielle de l'utilisateur
  async flowTracks() {
    if (!this.hasSession()) return [];
    const r = await this.apiDz('user/me/flow?limit=50');
    const tracks = (r.data || []).filter(Boolean).map(t => this._normalize(t));
    await this._attachGenres(tracks);
    return tracks;
  },

  _normalize(t) {
    return {
      id: 'deezer:' + t.id,
      platform: 'deezer',
      title: t.title,
      artist: t.artist?.name || 'Inconnu',
      artistId: t.artist?.id || t.artist?.name,
      album: t.album?.title || '',
      albumArt: t.album?.cover_big || t.album?.cover_medium || t.album?.cover || '',
      durationMs: (t.duration || 0) * 1000,
      uri: null,
      previewUrl: t.preview || '',
      externalUrl: t.link || '',
      genres: [],
      popularity: t.rank ? Math.min(100, Math.round(t.rank / 10000)) : null,
      year: t.release_date ? +t.release_date.slice(0, 4) : (t.album?.release_date ? +t.album.release_date.slice(0, 4) : null),
      features: null,
      _albumId: t.album?.id ?? null,
    };
  },

  // Les listes de morceaux Deezer ne contiennent ni genre ni date de l'album :
  // on les récupère via /album/{id} (mis en cache), puis le nom du genre via /genre/{id}.
  async _attachGenres(tracks) {
    if (!this._albumCache) this._albumCache = {};
    // playlist de 1000+ titres : on enrichit jusqu'à 200 albums, par paquets de 20
    const albumIds = [...new Set(tracks.map(t => t._albumId).filter(Boolean))].slice(0, 200);
    for (let i = 0; i < albumIds.length; i += 20) {
      await Promise.all(albumIds.slice(i, i + 20).map(async (id) => {
        if (this._albumCache[id]) return;
        try {
          const a = await dzApi('/album/' + id);
          this._albumCache[id] = {
            genreId: a.genre_id ?? null,
            year: a.release_date ? +a.release_date.slice(0, 4) : null,
          };
        } catch { this._albumCache[id] = { genreId: null, year: null }; }
      }));
    }
    const genreIds = [...new Set(albumIds.map(id => this._albumCache[id]?.genreId).filter(Boolean))];
    await Promise.all(genreIds.map(async (gid) => {
      if (this._genreCache[gid]) return;
      try { const g = await dzApi('/genre/' + gid); this._genreCache[gid] = g.name ? [g.name.toLowerCase()] : []; }
      catch { this._genreCache[gid] = []; }
    }));
    for (const t of tracks) {
      const ai = this._albumCache[t._albumId] || {};
      t.genres = (ai.genreId && this._genreCache[ai.genreId]) || [];
      if (!t.year && ai.year) t.year = ai.year;
    }
  },

  playlistIdFrom(input) {
    const s = input.trim();
    if (/^\d+$/.test(s)) return s;
    const m = s.match(/deezer\.com\/[a-z-]+\/playlist\/(\d+)/i) || s.match(/playlist\/(\d+)/i);
    return m ? m[1] : null;
  },

  async playlistTracks(idOrUrl) {
    const id = this.playlistIdFrom(idOrUrl);
    if (!id) throw new Error('Lien de playlist Deezer invalide. Colle ex. https://www.deezer.com/fr/playlist/908622995');
    const pl = await dzApi('/playlist/' + id);
    if (pl.error) throw new Error(pl.error.message || 'Playlist introuvable');
    const tracks = [];
    let index = 0;
    while (true) {
      const r = await dzApi(`/playlist/${id}/tracks?limit=100&index=${index}`);
      if (r.error) break;
      (r.data || []).forEach(t => { if (t) tracks.push(this._normalize(t)); });
      if (!r.next || (r.data || []).length === 0) break;
      index += 100;
      if (tracks.length >= 2000) break;
    }
    await this._attachGenres(tracks);
    return { name: pl.title, tracks };
  },

  async searchPlaylists(q) {
    const r = await dzApi('/search/playlist?q=' + encodeURIComponent(q) + '&limit=25');
    return (r.data || []).filter(Boolean).map(p => ({
      id: String(p.id), name: p.title, count: p.nb_tracks,
      cover: p.picture_big || p.picture_medium || '', owner: p.user?.name || '',
    }));
  },

  async discover(seeds, excludeIds) {
    const exclude = excludeIds || new Set();
    const out = [];
    const push = (t) => { if (t.previewUrl && !exclude.has(t.id)) out.push(t); };

    // top tracks des artistes de ta playlist + artistes similaires
    const seedArtists = seeds.artists.slice(0, 8);
    const related = new Set();
    for (const a of seedArtists.slice(0, 5)) {
      if (!/^\d+$/.test(String(a.id))) continue;
      try {
        const r = await dzApi(`/artist/${a.id}/related`);
        (r.data || []).slice(0, 4).forEach(x => related.add(x.id));
      } catch { /* ignore */ }
    }
    const allIds = [...new Set([...seedArtists.map(a => a.id).filter(id => /^\d+$/.test(String(id))), ...related])].slice(0, 20);
    for (const aid of allIds) {
      try {
        const r = await dzApi(`/artist/${aid}/top?limit=40`);
        (r.data || []).forEach(t => { if (t) push(this._normalize(t)); });
      } catch { /* ignore */ }
    }

    // radios de genres proches de ton profil + recherche par genre
    try {
      const genres = await dzApi('/genre');
      const wanted = seeds.genres.map(g => g.toLowerCase());
      for (const g of genres.data || []) {
        if (!wanted.some(w => g.name.toLowerCase().includes(w) || w.includes(g.name.toLowerCase()))) continue;
        try {
          const radios = await dzApi(`/genre/${g.id}/radios`);
          for (const radio of (radios.data || []).slice(0, 2)) {
            const tr = await dzApi(`/radio/${radio.id}/tracks?limit=60`);
            (tr.data || []).forEach(t => { if (t) push(this._normalize(t)); });
          }
        } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    for (const g of seeds.genres.slice(0, 3)) {
      try {
        const r = await dzApi('/search?q=' + encodeURIComponent('genre:"' + g + '"') + '&limit=30');
        (r.data || []).forEach(t => { if (t) push(this._normalize(t)); });
      } catch { /* ignore */ }
    }

    const seen = new Set();
    const uniq = out.filter(t => !seen.has(t.id) && (seen.add(t.id), true));
    await this._attachGenres(uniq);
    return uniq;
  },
};

// ============================================================
// APPLE MUSIC / iTunes (aperçus 30 s via iTunes Search API, CORS ok)
// ============================================================
// Lookup iTunes par ID numérique (morceau / album / artist) — CORS *
async function itunesLookup(id, entity, limit = 200) {
  const url = `https://itunes.apple.com/lookup?id=${id}&country=FR` + (entity ? `&entity=${entity}` : '') + `&limit=${limit}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('iTunes ' + r.status);
  return (await r.json()).results || [];
}

export const apple = {
  id: 'apple',
  label: 'Apple Music',

  _normalize(r) {
    return {
      id: 'itunes:' + r.trackId,
      platform: 'apple',
      title: r.trackName,
      artist: r.artistName,
      artistId: r.artistName,
      album: r.collectionName || '',
      albumArt: (r.artworkUrl100 || '').replace('100x100', '600x600'),
      durationMs: r.trackTimeMillis || 0,
      uri: null,
      previewUrl: r.previewUrl || '',
      externalUrl: r.trackViewUrl || '',
      genres: r.primaryGenreName ? [r.primaryGenreName.toLowerCase()] : [],
      popularity: null,
      year: r.releaseDate ? +r.releaseDate.slice(0, 4) : null,
      features: null,
    };
  },

  async search(term, limit = 8) {
    const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=${limit}&country=FR`);
    if (!r.ok) throw new Error('iTunes ' + r.status);
    const j = await r.json();
    return (j.results || []).filter(x => x && x.previewUrl).map(x => this._normalize(x));
  },

  // Lien music.apple.com : morceau / album / artiste = ID numérique iTunes → lecture directe.
  // Les playlists (pl.*) ne passent pas par l'API publique → MusicKit si Developer Token, sinon astuce.
  async linkTracks(url) {
    const m = url.match(/music\.apple\.com\/([a-z]{2})\/(song|album|artist|playlist)\/[^/]*\/([^?\s]+)/i)
           || url.match(/music\.apple\.com\/([a-z]{2})\/(song|album|artist)\/([^?\s]+)/i);
    if (!m) throw new Error('Lien Apple Music non reconnu (attendu : music.apple.com/fr/song|album|artist/…/ID).');
    const kind = (m[2] || '').toLowerCase();
    const id = m[m.length - 1];
    if (kind === 'playlist' || /^pl\./i.test(id)) {
      if (localStorage.getItem('rp.apple.devToken')) return this.playlistTracks(url);
      throw new Error('Les playlists Apple Music (pl.*) ne sont pas lisibles sans Developer Token MusicKit. Astuce : exporte la playlist en CSV (SongShift / TuneMyMusic) et importe le fichier ici, ou colle la liste « Artiste — Titre ».');
    }
    if (!/^\d+$/.test(id)) throw new Error('ID Apple Music introuvable dans le lien.');
    if (kind === 'song') {
      const rs = await itunesLookup(id);
      const t = (rs || []).find(r => r && r.trackId) || (rs || [])[0];
      if (!t) throw new Error('Morceau introuvable sur iTunes.');
      return { name: `${t.artistName} — ${t.trackName}`, tracks: [this._normalize(t)] };
    }
    if (kind === 'album') {
      const rs = await itunesLookup(id, 'song', 200);
      const tracks = rs.filter(r => r.trackId).map(r => this._normalize(r));
      if (!tracks.length) throw new Error('Album introuvable sur iTunes.');
      return { name: rs[0]?.collectionName || 'Album Apple Music', tracks };
    }
    // artist → top morceaux
    const rs = await itunesLookup(id, 'song', 200);
    const tracks = rs.filter(r => r.trackId).map(r => this._normalize(r));
    if (!tracks.length) throw new Error('Artiste introuvable sur iTunes.');
    return { name: rs[0]?.artistName || 'Artiste Apple Music', tracks };
  },

  // Playlist Apple Music via MusicKit (nécessite un Developer Token perso)
  async playlistTracks(url) {
    const token = localStorage.getItem('rp.apple.devToken');
    if (!token) throw new Error('Pour lire une playlist Apple Music directement, configure un Developer Token MusicKit (voir README section Apple Music). Astuce : colle plutôt la liste des morceaux (export SongShift) ou importe un fichier.');
    const m = url.match(/music\.apple\.com\/([a-z]{2})\/playlist\/[^/]+\/([^?\s]+)/i);
    if (!m) throw new Error('Lien Apple Music invalide.');
    const [, storefront, id] = m;
    await new Promise((res, rej) => {
      if (window.MusicKit) return res();
      const s = document.createElement('script');
      s.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
      s.onload = res; s.onerror = () => rej(new Error('SDK MusicKit introuvable'));
      document.head.appendChild(s);
    });
    const music = MusicKit.getInstance();
    await MusicKit.configure({ developerToken: token, app: { name: 'Radio Perso', version: '1.0' } });
    await music.authorize();
    const tracks = [];
    let next = `/v1/catalog/${storefront}/playlists/${id}/tracks?limit=100`;
    while (next && tracks.length < 500) {
      const r = await music.api.music(next);
      for (const s of r.data || []) {
        const a = s.attributes;
        tracks.push({
          id: 'apple:' + s.id, platform: 'apple', title: a.name, artist: a.artistName,
          artistId: a.artistName, album: a.albumName || '',
          albumArt: (a.artwork?.url || '').replace('{w}x{h}', '600x600'),
          durationMs: a.durationInMillis || 0, uri: null,
          previewUrl: '', externalUrl: a.url || '',
          genres: (a.genreNames || []).map(g => g.toLowerCase()),
          popularity: null,
          year: a.releaseDate ? +a.releaseDate.slice(0, 4) : null,
          features: null,
        });
      }
      next = r.next ? r.next.replace('https://api.music.apple.com', '') : null;
    }
    // aperçus via iTunes pour chaque morceau
    for (const t of tracks) {
      if (!t.previewUrl) {
        try { const res = await this.search(`${t.artist} ${t.title}`, 3); if (res[0]) t.previewUrl = res[0].previewUrl; } catch { /* ignore */ }
      }
    }
    return { name: id, tracks };
  },

  async discover(seeds, excludeIds) {
    const exclude = excludeIds || new Set();
    const out = [];
    // morceaux des artistes de ta playlist + recherches par genre
    for (const a of seeds.artists.slice(0, 8)) {
      try {
        const res = await this.search(a.name, 25);
        res.forEach(t => { if (!exclude.has(t.id)) out.push(t); });
      } catch { /* ignore */ }
    }
    for (const g of seeds.genres.slice(0, 3)) {
      try {
        const res = await this.search(g + ' music', 20);
        res.forEach(t => { if (!exclude.has(t.id)) out.push(t); });
      } catch { /* ignore */ }
    }
    const seen = new Set();
    return out.filter(t => t.previewUrl && !seen.has(t.id) && (seen.add(t.id), true));
  },
};

// ============================================================
// YOUTUBE MUSIC — oEmbed public (CORS ok, aucun compte requis).
// On récupère le titre de chaque vidéo, puis on résout un extrait 30 s
// via Deezer/iTunes. Les playlists YouTube ne sont PAS lisibles sans clé
// API (RSS supprimé par YouTube) → on accepte une liste de liens vidéo.
// ============================================================
function cleanYTitle(t) {
  return String(t)
    .replace(/\([^)]*(official|music video|lyric|lyrics|video|live|audio|visualizer|4k|hd|remaster)[^)]*\)/gi, '')
    .replace(/\[[^]]*(official|lyric|lyrics|video|audio)[^]]*\]/gi, '')
    .replace(/\s*[-–]\s*Topic\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const youtube = {
  id: 'youtube',
  label: 'YouTube · YouTube Music',

  // extrait tous les IDs vidéo d'un texte collé (watch?v=, youtu.be, shorts, embed, music.youtube)
  extractIds(input) {
    const ids = [];
    const re = /(?:youtube\.com\/(?:watch\?[^\s]*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/g;
    let m;
    while ((m = re.exec(input))) ids.push(m[1]);
    return [...new Set(ids)];
  },

  hasPlaylistLink(input) { return /[?&]list=[\w-]+/.test(input); },

  async oembed(id) {
    const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}&format=json`);
    if (!r.ok) throw new Error('oEmbed ' + r.status);
    return r.json();
  },

  // texte collé (liens vidéo séparés par espace/saut de ligne/virgule) → morceaux avec extrait 30 s
  async tracksFromInput(input, onProgress) {
    const ids = this.extractIds(input);
    if (this.hasPlaylistLink(input) && !ids.length) {
      throw new Error('YouTube bloque la lecture des playlists entières sans clé API (flux RSS supprimé). Astuce : ouvre chaque vidéo de la playlist et colle ses liens ici (l\'ID vidéo d\'un lien « watch?v=…&list=… » est extrait automatiquement), ou exporte la playlist en CSV (SongShift) et importe le fichier.');
    }
    if (!ids.length) {
      // pas de lien vidéo : tente de traiter le texte comme une liste « Artiste — Titre »
      const items = parseImport(input);
      if (!items.length) throw new Error('Colle un ou plusieurs liens vidéo YouTube / YouTube Music (youtube.com/watch?v=…, youtu.be/…, music.youtube.com/watch?v=…).');
      const tracks = await resolveList(items, onProgress);
      return { name: 'YouTube (liste collée)', tracks: tracks.map(t => ({ ...t, platform: 'youtube', id: 'yt:' + t.id })) };
    }
    const items = [];
    for (let i = 0; i < ids.length; i++) {
      try {
        const o = await this.oembed(ids[i]);
        const clean = cleanYTitle(o.title);
        let artist = o.author_name || '', title = clean;
        const dash = clean.indexOf(' - ');
        if (dash > 0) { artist = clean.slice(0, dash).trim(); title = clean.slice(dash + 3).trim(); }
        items.push({ artist, title, art: o.thumbnail_url || '', srcId: ids[i] });
      } catch { /* vidéo supprimée / privée : on ignore */ }
      if (onProgress && i % 3 === 0) onProgress(i + 1, ids.length);
    }
    if (!items.length) throw new Error('Aucune vidéo lisible dans ce texte.');
    const tracks = await resolveList(items.map(({ artist, title }) => ({ artist, title })), onProgress);
    // on rattache l'ID vidéo + la miniature YouTube à l'extrait trouvé (par artiste|titre)
    const key = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const byKey = new Map(items.map(it => [key(it.artist) + '|' + key(it.title), it]));
    const out = tracks.map(t => {
      const src = byKey.get(key(t.artist) + '|' + key(t.title));
      return { ...t, platform: 'youtube', id: 'yt:' + (src?.srcId || t.id), albumArt: src?.art || t.albumArt };
    });
    return { name: ids.length > 1 ? `YouTube Music · ${ids.length} vidéos` : 'YouTube Music', tracks: out };
  },

  async discover(seeds, excludeIds) {
    const out = await deezer.discover(seeds, excludeIds);
    return out.map(t => ({ ...t, platform: 'youtube' }));
  },
};

// ============================================================
// SOUNDCLOUD — oEmbed public (CORS *) pour les liens de morceaux ;
// les sets (playlists) passent par api.soundcloud.com avec un client_id
// public (best-effort, rate-limité) ou celui mis dans rp.sc.clientId.
// ============================================================
export const soundcloud = {
  id: 'soundcloud',
  label: 'SoundCloud',

  // client_ids publics trouvés dans les assets officiels SoundCloud (tournent, rate-limités)
  _clientIds: ['ZQwbK1JR6Svs9xsJzQ0oDqiegz0A2U8d'],

  extractUrls(input) {
    const re = /soundcloud\.com\/[^\s,;"']+/g;
    return [...new Set((input.match(re) || []).map(u => u.replace(/[).,;]+$/, '')))];
  },

  async oembed(url) {
    const r = await fetch(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    if (!r.ok) throw new Error('oEmbed SC ' + r.status);
    return r.json();
  },

  async _api(path, url) {
    const custom = localStorage.getItem('rp.sc.clientId');
    const cids = [...(custom ? [custom] : []), ...this._clientIds];
    let lastErr = null;
    for (const cid of cids) {
      try {
        const r = await fetch(`https://api.soundcloud.com${path}${path.includes('?') ? '&' : '?'}client_id=${cid}`);
        // 429 rate-limit / 401-403 client_id invalide -> on essaie le client_id suivant
        if (r.status === 429 || r.status === 401 || r.status === 403) { lastErr = new Error('SC ' + r.status); continue; }
        if (!r.ok) throw new Error('SC ' + r.status);
        return await r.json();
      } catch (e) { lastErr = e; if (!/^SC (429|401|403)$/.test(e.message)) throw e; }
    }
    throw lastErr || new Error('SoundCloud indisponible');
  },

  _normalizeSc(t) {
    return {
      id: 'sc:' + t.id,
      platform: 'soundcloud',
      title: t.title,
      artist: t.user?.username || 'Inconnu',
      artistId: t.user?.username,
      album: '',
      albumArt: (t.artwork_url || '').replace('-large', '-t500x500'),
      durationMs: t.duration || 0,
      uri: null,
      previewUrl: '',
      externalUrl: t.permalink_url || '',
      genres: [],
      popularity: t.likes_count ? Math.min(100, Math.round(t.likes_count / 1000)) : null,
      year: t.created_at ? +t.created_at.slice(0, 4) : null,
      features: null,
    };
  },

  async tracksFromInput(input, onProgress) {
    const urls = this.extractUrls(input);
    if (!urls.length) {
      const items = parseImport(input);
      if (!items.length) throw new Error('Colle un ou plusieurs liens SoundCloud (soundcloud.com/artiste/titre ou soundcloud.com/artiste/sets/playlist).');
      const tracks = await resolveList(items, onProgress);
      return { name: 'SoundCloud (liste collée)', tracks: tracks.map(t => ({ ...t, platform: 'soundcloud' })) };
    }
    const sets = urls.filter(u => /\/sets\//.test(u));
    const tracks = urls.filter(u => !/\/sets\//.test(u));
    const items = [];
    // 1) liens de morceaux → oEmbed (fiable, pas de client_id)
    for (let i = 0; i < tracks.length; i++) {
      try {
        const o = await this.oembed(tracks[i]);
        const m = String(o.title || '').match(/^(.*)\s+by\s+(.+)$/i);
        items.push(m ? { artist: m[2].trim(), title: m[1].trim(), art: o.thumbnail_url || '' } : { artist: o.author_name || '', title: cleanYTitle(o.title || '') });
      } catch { /* ignore */ }
      if (onProgress && i % 3 === 0) onProgress(i + 1, tracks.length + sets.length);
    }
    // 2) sets → API resolve (best-effort) puis résolution des extraits
    const setTracks = [];
    for (const u of sets) {
      try {
        const res = await this._api('/resolve?url=' + encodeURIComponent(u));
        if (res.kind === 'playlist' && Array.isArray(res.tracks)) {
          for (const t of res.tracks.slice(0, 200)) {
            if (t && t.title) setTracks.push({ artist: t.user?.username || '', title: t.title });
          }
        }
      } catch { /* rate-limit ou set privé → on continue avec les liens unitaires */ }
    }
    const all = [...items, ...setTracks];
    if (!all.length) throw new Error('Rien de lisible : colle des liens de morceaux SoundCloud (les playlists /sets/ sont souvent rate-limités sans clé API).');
    const resolved = await resolveList(all, onProgress);
    return {
      name: sets.length ? `SoundCloud · set (${resolved.length} morceaux)` : (urls.length > 1 ? `SoundCloud · ${urls.length} liens` : 'SoundCloud'),
      tracks: resolved.map(t => ({ ...t, platform: 'soundcloud' })),
    };
  },

  async discover(seeds, excludeIds) {
    const out = await deezer.discover(seeds, excludeIds);
    return out.map(t => ({ ...t, platform: 'soundcloud' }));
  },
};

// ============================================================
// AMAZON MUSIC — pas d'API publique navigateur : on accepte une liste
// « Artiste — Titre » (copiée depuis l'app Amazon Music) ou un fichier,
// résolue en extraits 30 s via Deezer/iTunes.
// ============================================================
export const amazon = {
  id: 'amazon',
  label: 'Amazon Music',

  async tracksFromList(text, onProgress) {
    const items = parseImport(text);
    if (!items.length) throw new Error('Colle ta liste de morceaux Amazon Music au format « Artiste — Titre » (une par ligne), ou importe un fichier CSV exporté.');
    const tracks = await resolveList(items, onProgress);
    return { name: `Amazon Music · ${tracks.length} morceaux`, tracks: tracks.map(t => ({ ...t, platform: 'amazon' })) };
  },

  async discover(seeds, excludeIds) {
    const out = await deezer.discover(seeds, excludeIds);
    return out.map(t => ({ ...t, platform: 'amazon' }));
  },
};

// Plateforme "liste collée" générique (pas d'API publique navigateur)
function listPlatform(id, label) {
  return {
    id, label,
    async tracksFromList(text, onProgress) {
      const items = parseImport(text);
      if (!items.length) throw new Error(`Colle ta liste au format « Artiste — Titre » (une par ligne) — ou importe un fichier CSV exporté, ou un lien Qobuz album/artiste.`);
      const tracks = await resolveList(items, onProgress);
      return { name: `${label} · ${tracks.length} morceaux`, tracks: tracks.map(t => ({ ...t, platform: id })) };
    },
    async discover(seeds, excludeIds) {
      const out = await deezer.discover(seeds, excludeIds);
      return out.map(t => ({ ...t, platform: id }));
    },
  };
}

export const boomplay = listPlatform('boomplay', 'Boomplay');
export const tidal = listPlatform('tidal', 'TIDAL');

// ============================================================
// QOBUZ — l'API officielle exige une clé ; on exploite le slug des
// liens publics (qobuz.com/fr-fr/album|artist/<slug>/<id>) pour
// retrouver l'album/artiste via Deezer → extraits 30 s + métadonnées.
// ============================================================
export const qobuz = {
  id: 'qobuz',
  label: 'Qobuz',

  _slugQuery(url) {
    const m = url.match(/qobuz\.com\/[a-z]{2}-[a-z]{2}\/(album|artist|playlist|track)\/([^/?#]+)/i);
    if (!m) return null;
    const slug = decodeURIComponent(m[2]).replace(/-\d+$/, '');
    return { kind: m[1].toLowerCase(), q: slug.replace(/-/g, ' ').replace(/\s+/g, ' ').trim() };
  },

  async linkTracks(url) {
    const p = this._slugQuery(url);
    if (!p || !p.q) throw new Error('Lien Qobuz non reconnu (attendu : qobuz.com/fr-fr/album|artist/<nom>/<id>). Astuce : colle la liste « Artiste — Titre » ou importe un fichier.');
    if (p.kind === 'album' || p.kind === 'playlist' || p.kind === 'track') {
      const r = await dzApi('/search/album?q=' + encodeURIComponent(p.q) + '&limit=5');
      const alb = (r.data || [])[0];
      if (!alb) throw new Error('Album Qobuz introuvable — colle plutôt la liste des morceaux.');
      const tr = await dzApi(`/album/${alb.id}/tracks?limit=200`);
      const tracks = (tr.data || []).filter(Boolean).map(t => deezer._normalize(t));
      await deezer._attachGenres(tracks);
      return { name: `${alb.title} — ${alb.artist?.name || ''} (Qobuz)`, tracks: tracks.map(t => ({ ...t, platform: 'qobuz' })) };
    }
    // artist
    const r = await dzApi('/search/artist?q=' + encodeURIComponent(p.q) + '&limit=5');
    const art = (r.data || [])[0];
    if (!art) throw new Error('Artiste Qobuz introuvable — colle plutôt la liste des morceaux.');
    const tr = await dzApi(`/artist/${art.id}/top?limit=50`);
    const tracks = (tr.data || []).filter(Boolean).map(t => deezer._normalize(t));
    await deezer._attachGenres(tracks);
    return { name: `${art.name} (Qobuz)`, tracks: tracks.map(t => ({ ...t, platform: 'qobuz' })) };
  },

  async tracksFromList(text, onProgress) {
    const items = parseImport(text);
    if (!items.length) throw new Error('Colle un lien Qobuz (album/artiste) ou une liste « Artiste — Titre » par ligne.');
    const tracks = await resolveList(items, onProgress);
    return { name: `Qobuz · ${tracks.length} morceaux`, tracks: tracks.map(t => ({ ...t, platform: 'qobuz' })) };
  },

  async discover(seeds, excludeIds) {
    const out = await deezer.discover(seeds, excludeIds);
    return out.map(t => ({ ...t, platform: 'qobuz' }));
  },
};

// ============================================================
// Import de fichier / liste texte + résolution automatique
// ============================================================
export function parseImport(text) {
  const items = [];
  const push = (artist, title) => {
    if (title && String(title).trim()) items.push({ artist: (artist || '').trim(), title: String(title).trim() });
  };
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const j = JSON.parse(trimmed);
      const arr = Array.isArray(j) ? j : (j.tracks?.items || j.items || j.playlist?.tracks || []);
      for (const o of arr) {
        const t = o.track || o;
        const title = t.title || t.trackName || t.name;
        const artist = t.artist || t.artistName || (Array.isArray(t.artists) ? t.artists.map(a => a.name || a).join(', ') : t.artists);
        push(artist, title);
      }
      return items.slice(0, 300);
    } catch { /* tombera dans le parsing texte */ }
  }
  const lines = trimmed.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return items;
  const first = lines[0].toLowerCase();
  const delim = first.includes(';') ? ';' : first.includes('\t') ? '\t' : first.includes(',') ? ',' : null;
  let start = 0, cols = null;
  if (delim && /title|track|name| morceau/i.test(first) && /artist|artiste|interpr/i.test(first)) {
    cols = first.split(delim).map(h => h.trim().toLowerCase());
    start = 1;
  }
  for (let i = start; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (cols) {
      const parts = line.split(delim);
      const ti = cols.findIndex(c => /^(title|track|name|morceau|titre)$/.test(c));
      const ai = cols.findIndex(c => /^(artist|artiste|interprète|interprete)$/.test(c));
      push(parts[ai] || '', parts[ti] || parts[0]);
    } else {
      const m = line.split(/\s+[-–—]\s+/);
      if (m.length >= 2) push(m[0], m.slice(1).join(' - '));
      else push('', line);
    }
  }
  return items.slice(0, 300);
}

// Résout "Artiste - Titre" en vrai morceau (Deezer d'abord, iTunes en secours)
export async function resolveList(items, onProgress) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const { artist, title } = items[i];
    let t = null;
    const tiers = [];
    if (artist) tiers.push(`artist:"${artist}" track:"${title}"`, `artist:"${artist}"`, `"${title}"`);
    else tiers.push(`track:"${title}"`, `"${title}"`);
    for (const q of tiers) {
      try {
        const r = await dzApi('/search?q=' + encodeURIComponent(q) + '&limit=5');
        const hit = (r.data || []).find(x => x && x.preview) || (r.data || [])[0];
        if (hit) { t = deezer._normalize(hit); break; }
      } catch { /* essaie le suivant */ }
    }
    if (!t) {
      try { const res = await apple.search(`${artist} ${title}`.trim(), 3); t = res[0] || null; } catch { /* ignore */ }
    }
    if (t) { await deezer._attachGenres([t]); out.push(t); }
    if (onProgress && i % 5 === 0) onProgress(i + 1, items.length);
  }
  if (onProgress) onProgress(items.length, items.length);
  return out;
}

// ============================================================
// RECHERCHE YOUTUBE SANS CLÉ API (pour la lecture intégrale gratuite).
// Instances publiques Piped / Invidious avec CORS * ; l'instance qui
// marche est mémorisée en localStorage. Réponses normalisées :
// [{ id: videoId, title, dur: secondes }]
// ============================================================
// Instances testées vivantes (CORS * + contenu réel) — l'instance qui marche est mémorisée (rp.yt.api)
const YT_APIS = [
  { t: 'piped', b: 'https://api.piped.private.coffee' },
  { t: 'piped', b: 'https://pipedapi.ducks.party' },
];

function ytApisOrdered() {
  const cached = localStorage.getItem('rp.yt.api');
  if (!cached) return YT_APIS;
  const c = YT_APIS.find(x => x.b === cached);
  return c ? [c, ...YT_APIS.filter(x => x !== c)] : YT_APIS;
}

export async function ytSearchVideos(q) {
  let lastErr = null;
  for (const api of ytApisOrdered()) {
    try {
      const r = await fetch(
        api.t === 'piped'
          ? `${api.b}/search?q=${encodeURIComponent(q)}&filter=videos`
          : `${api.b}/api/v1/search?q=${encodeURIComponent(q)}&type=video`
      );
      if (!r.ok) throw new Error('yt api ' + r.status);
      const j = await r.json();
      let vids = [];
      if (api.t === 'piped') {
        const items = Array.isArray(j) ? j : (j.items || []);
        vids = items.filter(i => i.url && i.url.includes('watch?v='))
          .map(i => ({ id: i.url.split('v=')[1].slice(0, 11), title: i.title || '', dur: i.duration || 0 }));
      } else {
        vids = (Array.isArray(j) ? j : []).filter(i => i.type === 'video' && i.videoId)
          .map(i => ({ id: i.videoId, title: i.title || '', dur: i.lengthSeconds || 0 }));
      }
      vids = vids.slice(0, 12);
      if (vids.length) { localStorage.setItem('rp.yt.api', api.b); return vids; }
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Recherche YouTube indisponible');
}

function saveYtMap(map) {
  const keys = Object.keys(map);
  if (keys.length > 800) { const keep = {}; for (const k of keys.slice(-800)) keep[k] = map[k]; map = keep; }
  localStorage.setItem('rp.yt.map', JSON.stringify(map));
}

// Trouve la meilleure vidéo YouTube pour un morceau (cache local par track.id).
// Retourne le videoId ou null.
export async function ytFindTrack(track) {
  let map = {};
  try { map = JSON.parse(localStorage.getItem('rp.yt.map') || '{}'); } catch { /* ignore */ }
  if (track.id in map) return map[track.id] || null;
  let vids = [];
  try { vids = await ytSearchVideos((track.artist + ' - ' + track.title).slice(0, 120)); }
  catch { vids = []; }
  let best = null;
  if (vids.length) {
    const title = (track.title || '').toLowerCase();
    const artist = (track.artist || '').toLowerCase().split(',')[0];
    const durS = track.durationMs ? track.durationMs / 1000 : 0;
    let bestScore = -Infinity;
    for (const v of vids) {
      if (v.dur > 0 && v.dur < 25) continue; // shorts
      const t = (v.title || '').toLowerCase();
      let score = 0;
      if (title && t.includes(title)) score += 3;
      if (artist && t.includes(artist)) score += 2;
      if (/official|audio/.test(t)) score += 1;
      if (/live|concert|shorts/.test(t)) score -= 2;
      if (durS && v.dur) {
        const d = Math.abs(v.dur - durS) / durS;
        if (d < 0.1) score += 3; else if (d < 0.25) score += 1; else score -= 2;
      }
      if (score > bestScore) { bestScore = score; best = v; }
    }
    if (!best) best = vids.find(v => v.dur >= 25) || vids[0];
  }
  map[track.id] = best ? best.id : '';
  saveYtMap(map);
  return best ? best.id : null;
}

// ============================================================
// Extrait 30 s de SECOURS via l'API publique Deezer.
// api.deezer.com ne renvoie PAS de header CORS pour un fetch navigateur -> JSONP
// (paramètre callback=). Le CDN des previews (cdnt-preview.dzcdn.net) envoie
// Access-Control-Allow-Origin: * -> lisible directement dans un <audio>.
// ============================================================
// URL d'extrait 30 s Deezer pour un morceau quelconque (cache local par track.id). null si rien trouvé.
// Réutilise le jsonp() existant (ligne ~404) : api.deezer.com bloqué en CORS navigateur.
export async function deezerPreviewFor(track) {
  try {
    let map = {};
    try { map = JSON.parse(localStorage.getItem('rp.dz.prev') || '{}'); } catch { /* ignore */ }
    if (track.id in map) return map[track.id] || null;
    const q = (track.artist + ' ' + track.title).slice(0, 120);
    const j = await jsonp('https://api.deezer.com/search?q=' + encodeURIComponent(q) + '&limit=8');
    const data = (j && j.data) || [];
    const title = (track.title || '').toLowerCase();
    const artist = (track.artist || '').toLowerCase().split(',')[0];
    const durS = track.durationMs ? track.durationMs / 1000 : 0;
    let best = null, bestScore = -Infinity;
    for (const t of data) {
      const tt = (t.title || '').toLowerCase();
      let score = 0;
      if (title && tt.includes(title)) score += 3;
      if (artist && (t.artist && t.artist.name || '').toLowerCase().includes(artist)) score += 2;
      if (t.preview) score += 1;
      if (durS && t.duration) { const d = Math.abs(t.duration - durS) / durS; if (d < 0.1) score += 2; else if (d < 0.3) score += 1; }
      if (score > bestScore) { bestScore = score; best = t; }
    }
    const url = (best && best.preview) || (data.find(t => t.preview) || {}).preview || null;
    map[track.id] = url || '';
    try { localStorage.setItem('rp.dz.prev', JSON.stringify(map)); } catch { /* ignore */ }
    return url;
  } catch { return null; }
}

// ============================================================
// MODE DÉMO (aucun compte requis)
// ============================================================
export const DEMO_TRACKS = [
  ['Daft Punk', 'One More Time'], ['Phoenix', 'Lisztomania'], ['Stromae', 'Alors on danse'],
  ['Justice', 'D.A.N.C.E.'], ['Angèle', 'Balance ton quoi'], ['Christine and the Queens', 'Tilted'],
  ['Orelsan', 'Basique'], ['Lomepal', 'Trop beau'], ['Indochine', "L'Aventurier"],
  ['The Weeknd', 'Blinding Lights'], ['Dua Lipa', 'Levitating'], ['Måneskin', "Beggin'"],
  ['Queen', "Don't Stop Me Now"], ['Nirvana', 'Smells Like Teen Spirit'],
  ['Radiohead', 'No Surprises'], ['Amy Winehouse', 'Rehab'], ['Kendrick Lamar', 'HUMBLE.'],
  ['Beyoncé', 'Crazy in Love'], ['Michael Jackson', 'Billie Jean'], ['Fleetwood Mac', 'Dreams'],
  ['ABBA', 'Dancing Queen'], ['Édith Piaf', 'La Vie en rose'], ['Jacques Brel', 'Ne me quitte pas'],
  ['Daft Punk', 'Get Lucky'], ['Billie Eilish', 'bad guy'],
];
