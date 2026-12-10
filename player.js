// ============================================================
// player.js — lecture unifiée (chaîne auto) :
//  • Spotify Premium  -> Web Playback SDK (lecture intégrale)
//  • Deezer connecté  -> SDK Deezer (intégrale si Premium)
//  • YouTube          -> IFrame API officiel (lecture intégrale GRATUITE,
//                        recherche sans clé via Piped/Invidious)
//  • sinon            -> <audio> avec extrait 30 s (preview)
//  + analyseur Web Audio pour le visualiseur
// ============================================================
import { ytFindTrack, deezerPreviewFor } from './platforms.js';

export class Player {
  constructor() {
    this.listeners = {};
    this.mode = null;            // 'spotify' | 'html'
    this.current = null;
    this.spotifyReady = false;
    this.deviceId = null;
    this.lastState = null;       // état Spotify
    this._progressed = false;

    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.addEventListener('ended', () => this.emit('ended'));
    this.audio.addEventListener('timeupdate', () => this.emit('tick'));
    this.audio.addEventListener('play', () => this.emit('play'));
    this.audio.addEventListener('pause', () => this.emit('pause'));
    // repli CORS : si un extrait 30 s refuse le crossOrigin (CDN sans ACAO), on rejoue sans
    // crossOrigin et on abandonne l'analyseur (visualiseur simulé) -> le son passe quand même
    this.audio.addEventListener('error', () => {
      if (this.audio.crossOrigin && this.audio.src && this.audio.error) {
        const src = this.audio.src, wasPlaying = !this.audio.paused;
        this._srcNode = null; // on ne pourra plus passer par MediaElementSource
        this.audio.crossOrigin = null;
        try { this.audio.src = src; if (wasPlaying || this._wantPlay) this.audio.play().catch(() => {}); } catch { /* ignore */ }
      }
    });
    // seek demandé avant que les métadonnées soient connues (ex. extraits 30 s)
    this._pendingSeekMs = null;
    this.audio.addEventListener('loadedmetadata', () => {
      if (this._pendingSeekMs != null && isFinite(this.audio.duration)) {
        this.audio.currentTime = this._pendingSeekMs / 1000;
        this._pendingSeekMs = null;
      }
    });

    // voix du DJ (ElevenLabs) — élément audio séparé
    this.voice = new Audio();
    this.voice.preload = 'auto';
    this._voiceResolve = null;

    // Web Audio (créé paresseusement au premier geste utilisateur)
    this.ctx = null;
    this.analyser = null;
    this._srcNode = null;
  }

  on(evt, cb) { (this.listeners[evt] ||= []).push(cb); return this; }
  off(evt, cb) { this.listeners[evt] = (this.listeners[evt] || []).filter(f => f !== cb); return this; }
  emit(evt, data) { (this.listeners[evt] || []).forEach(cb => { try { cb(data); } catch (e) { console.error(e); } }); }

  _ensureAnalyser() {
    try {
      if (!this.ctx) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 128;
        this.analyser.connect(this.ctx.destination);
      }
      if (!this._srcNode) {
        this.audio.crossOrigin = 'anonymous';
        this._srcNode = this.ctx.createMediaElementSource(this.audio);
        this._srcNode.connect(this.analyser);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { /* visualiseur simulé en secours */ }
  }

  // ---------- voix du DJ ----------
  get voicePlaying() { return !this.voice.paused && !this.voice.ended; }

  playVoice(src) { // src = Blob (cache local/cloud) OU URL string (ex. Google Translate TTS, lu directement sans CORS)
    return new Promise((resolve) => {
      if (this._voiceResolve) { const prev = this._voiceResolve; this._voiceResolve = null; prev(false); } // ne laisse jamais une promesse en suspens
      this._voiceResolve = resolve;
      let url = null;
      const cleanup = (ok) => { if (url) { try { URL.revokeObjectURL(url); } catch { /* ignore */ } } this._voiceResolve = null; resolve(ok); };
      try {
        if (typeof src === 'string') this.voice.src = src; // URL directe
        else { url = URL.createObjectURL(src); this.voice.src = url; }
        this.voice.onended = () => cleanup(true);
        this.voice.onerror = () => cleanup(false);
        this.voice.play().catch(() => cleanup(false));
      } catch { cleanup(false); }
    });
  }

  stopVoice() {
    try { this.voice.pause(); } catch { /* ignore */ }
    this.voice.onended = null;
    this.voice.onerror = null;
    if (this._voiceResolve) { const r = this._voiceResolve; this._voiceResolve = null; r(false); }
  }

  getAnalyserData() {
    if (!this.analyser) return null;
    const arr = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(arr);
    return arr;
  }

  // ---------- Spotify Web Playback SDK ----------
  async setupSpotify(getToken, spotifyApi) {
    this._spotifyApi = spotifyApi;
    if (this.spotifyReady && this.deviceId) return this.deviceId; // déjà initialisé
    if (this._spotifySetup) return this._spotifySetup;
    // un échec ne doit pas figer la promesse rejetée : on réessaiera au prochain appel
    this._spotifySetup = (async () => {
    if (window.Spotify) return this._makeSpotifyPlayer(getToken);
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://sdk.scdn.co/spotify-player.js';
      const timer = setTimeout(() => reject(new Error('SDK Spotify timeout')), 10000);
      window.onSpotifyWebPlaybackSDKReady = () => { clearTimeout(timer); resolve(); };
      s.onerror = () => { clearTimeout(timer); reject(new Error('SDK Spotify introuvable')); };
      document.head.appendChild(s);
    });
    return this._makeSpotifyPlayer(getToken);
    })().catch((e) => { this._spotifySetup = null; throw e; });
    return this._spotifySetup;
  }

  async _makeSpotifyPlayer(getToken) {
    const player = new Spotify.Player({
      name: 'Radio Perso 📻',
      getOAuthToken: (cb) => getToken().then(t => cb(t)).catch(() => cb('')), // notifie le SDK même en échec
      volume: 0.7,
    });
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 12000);
      player.addListener('ready', ({ device_id }) => { clearTimeout(timer); this.deviceId = device_id; resolve(device_id); });
      player.addListener('not_ready', () => { clearTimeout(timer); reject(new Error('not ready')); });
      player.addListener('initialization_error', ({ message }) => { clearTimeout(timer); reject(new Error(message)); });
      player.addListener('authentication_error', ({ message }) => { clearTimeout(timer); reject(new Error(message)); });
      player.addListener('account_error', ({ message }) => { clearTimeout(timer); reject(new Error('Premium requis: ' + message)); });
    });
    player.addListener('player_state_changed', (state) => {
      if (!state) return;
      this.lastState = state;
      if (state.position > 0) this._progressed = true;
      this.emit('tick');
      if (state.paused && state.position === 0 && this._progressed) this.emit('ended');
    });
    player.addListener('player_state_changed', () => {});
    await player.connect();
    await ready;
    this.spotifyReady = true;
    this._spotifyPlayer = player;
    return this.deviceId;
  }

  // ---------- Deezer SDK (lecture intégrale si compte Deezer Premium, sinon extrait 30 s) ----------
  async setupDeezer(deezerPlatform) {
    this._dzSetup = (async () => {
    try {
      this._DZ = await deezerPlatform.ensureSdk();
      this.dzReady = true;
      this._dzPos = 0; this._dzDur = 0; this._dzPlaying = false; this._dzLastPos = -1;
      clearInterval(this._dzPoll);
      this._dzPoll = setInterval(() => {
        if (this.mode !== 'deezer' || !this._DZ?.player) return;
        try {
          const pos = this._DZ.player.getPosition?.() || 0;
          const dur = this._DZ.player.getDuration?.() || 0;
          this._dzPlaying = pos > this._dzLastPos && pos < dur;
          if (pos > 0) this._progressed = true;
          this._dzLastPos = pos; this._dzPos = pos; this._dzDur = dur;
          this.emit('tick');
          if (dur > 0 && pos >= dur - 1 && this._progressed) this.emit('ended');
        } catch { /* ignore */ }
      }, 1000);
      return true;
    } catch (e) { console.warn('SDK Deezer non dispo, extraits 30 s :', e.message); return false; }
    })();
    return this._dzSetup;
  }

  // ---------- YouTube IFrame API : lecture intégrale gratuite, zéro clé ----------
  async setupYouTube() {
    if (this._ytSetup) return this._ytSetup;
    this._ytSetup = (async () => {
      // échec -> on réinitialise pour réessayer au prochain morceau
      try { return await this._ytSetupInner(); }
      catch (e) { this._ytSetup = null; console.warn('YouTube IFrame non dispo :', e.message); return false; }
    })();
    return this._ytSetup;
  }

  async _ytSetupInner() {
    {
      if (!window.YT || !window.YT.Player) {
          await new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error('YT API timeout')), 12000);
            window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); res(); };
            const s = document.createElement('script');
            s.src = 'https://www.youtube.com/iframe_api';
            s.onerror = () => { clearTimeout(timer); rej(new Error('YT API introuvable')); };
            document.head.appendChild(s);
          });
        }
        // conteneur visible mais minuscule (jamais display:none → sinon l'audio est coupé)
        let host = document.getElementById('yt-audio-host');
        if (!host) {
          host = document.createElement('div');
          host.id = 'yt-audio-host';
          // taille non nulle dans le viewport : Chrome refuse de lire une vidéo "invisible" (trop petit / masqué)
          host.style.cssText = 'position:fixed;right:6px;bottom:6px;width:64px;height:36px;opacity:0.05;overflow:hidden;pointer-events:none;z-index:2147483647';
          document.body.appendChild(host);
        }
        this._yt = await new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error('YT player timeout')), 12000);
          const p = new window.YT.Player(host, {
            width: 64, height: 36,
            playerVars: { controls: 0, disablekb: 1, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, origin: location.origin },
            events: {
              onReady: (e) => { clearTimeout(timer); res(e.target); },
              // NB: YT.Player n'est PAS un EventTarget — PAS de addEventListener ici (ça plantait
              // la promesse de setup et tuait la lecture YouTube définitivement)
              onError: (e) => { this._ytError = e && e.data; this.emit('ytError', e && e.data); clearTimeout(timer); rej(new Error('YT player erreur ' + (e && e.data))); },
              onStateChange: (e) => {
                const S = window.YT.PlayerState;
                if (e.data === S.PLAYING) { this._ytPlaying = true; this._progressed = true; this.emit('play'); this.emit('tick'); }
                else if (e.data === S.PAUSED) { this._ytPlaying = false; this.emit('pause'); this.emit('tick'); }
                else if (e.data === S.ENDED) { this._ytPlaying = false; if (this._progressed) this.emit('ended'); }
              },
            },
          });
        });
        clearInterval(this._ytPoll);
        this._ytPoll = setInterval(() => { if (this.mode === 'youtube' && this._ytPlaying) this.emit('tick'); }, 1000);
        this.ytReady = true;
        return true;
    }
  }

  async playYouTube(videoId) {
    if (!this.ytReady) { const ok = await this.setupYouTube(); if (!ok) throw new Error('YouTube indisponible'); }
    this.mode = 'youtube';
    this._ytError = null;
    this._ytPlaying = false;
    this._yt.loadVideoById(videoId);
    this._yt.playVideo();
  }

  // ---------- lecture ----------
  async playTrack(track) {
    this.current = track;
    this._progressed = false;
    const pref = localStorage.getItem('rp.playback') || 'auto'; // 'auto' | 'youtube' | 'preview'
    if (pref !== 'youtube' && track.platform === 'spotify' && this.spotifyReady && track.uri) {
      try {
        this.mode = 'spotify';
        await this._spotifyApi.control('play-uris', { deviceId: this.deviceId, uris: [track.uri] });
        this.emit('play');
        return;
      } catch (e) {
        // device envolé / pas Premium au niveau API -> repli YouTube/extrait au lieu de sauter le morceau
        console.warn('Spotify play KO, repli :', e.message);
        this.spotifyReady = false;
        await this._playPreviewOrYouTube(track, pref);
        this.emit('play');
        return;
      }
    }
    if (pref !== 'youtube' && track.platform === 'deezer' && (this.dzReady || this._dzSetup)) {
      // attend que le SDK soit prêt (max 6 s) avant de choisir le mode de lecture
      if (!this.dzReady) await Promise.race([this._dzSetup.catch(() => false), new Promise((r) => setTimeout(r, 6000))]);
      if (this.dzReady) {
        this.mode = 'deezer';
        const numId = +String(track.id).replace('deezer:', '');
        this._progressed = false;
        this._DZ.player.playTracks([numId]); // Premium = intégral, sinon extrait 30 s géré par le SDK
      } else {
        await this._playPreviewOrYouTube(track, pref);
      }
    } else {
      await this._playPreviewOrYouTube(track, pref);
    }
    this.emit('play');
  }

  // YouTube intégral (gratuit) si pref auto/youtube et vidéo trouvée, sinon extrait 30 s
  async _playPreviewOrYouTube(track, pref) {
    if (pref === 'youtube' || pref === 'auto') {
      let vid = null;
      try { vid = await ytFindTrack(track); } catch { vid = null; }
      if (vid) {
        try {
          await this.playYouTube(vid);
          // attend que ça démarre vraiment (PLAYING) ou échoue (max 6 s)
          const started = await new Promise((res) => {
            const done = (v) => { this.off('play', onP); this.off('ytError', onE); clearTimeout(t); res(v); };
            const onP = () => done(true);
            const onE = () => done(false);
            const t = setTimeout(() => done(this._ytPlaying), 6000);
            this.on('play', onP);
            this.on('ytError', onE);
          });
          if (started || this._ytPlaying) return; // mode = 'youtube'
          console.warn('YouTube a refusé la lecture, extrait 30 s…');
        } catch (e) { console.warn('YouTube KO :', e.message); }
      }
    }
    this.mode = 'html';
    // extrait 30 s : preview Spotify/Deezer d'abord, sinon preview Deezer trouvé par recherche (JSONP)
    let url = track.previewUrl;
    if (!url) { try { url = await deezerPreviewFor(track); } catch { url = null; } }
    if (!url) throw new Error('Pas d\'extrait audio pour ce morceau (et YouTube indisponible).');
    this._ensureAnalyser();
    this._wantPlay = true;
    this.audio.src = url;
    try { await this.audio.play(); }
    catch (e) { this.emit('error', e); throw e; } // autoplay refusé / CDN KO : on propage proprement
  }

  async pause() {
    this._wantPlay = false;
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('pause', { deviceId: this.deviceId });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.pause();
    else if (this.mode === 'youtube' && this.ytReady) this._yt.pauseVideo();
    else this.audio.pause();
  }

  async resume() {
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('resume', { deviceId: this.deviceId });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.play();
    else if (this.mode === 'youtube' && this.ytReady) this._yt.playVideo();
    else { this._ensureAnalyser(); this._wantPlay = true; await this.audio.play(); }
  }

  get playing() {
    if (this.mode === 'spotify') return !(this.lastState && this.lastState.paused);
    if (this.mode === 'deezer') return this._dzPlaying;
    if (this.mode === 'youtube') return !!this._ytPlaying;
    return !this.audio.paused;
  }

  async toggle() { this.playing ? await this.pause() : await this.resume(); }

  async seek(ms) {
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('seek', { deviceId: this.deviceId, ms });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.seek(ms / 1000);
    else if (this.mode === 'youtube' && this.ytReady) this._yt.seekTo(ms / 1000, true);
    else if (this.audio.duration && isFinite(this.audio.duration)) this.audio.currentTime = ms / 1000;
    else this._pendingSeekMs = ms; // appliqué au loadedmetadata
  }

  async setVolume(v) { // 0..100
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('volume', { deviceId: this.deviceId, v: Math.round(v) });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.setVolume(v / 100);
    else if (this.mode === 'youtube' && this.ytReady) this._yt.setVolume(v);
    else this.audio.volume = v / 100;
  }

  get positionMs() {
    if (this.mode === 'spotify') return this.lastState ? this.lastState.position : 0;
    if (this.mode === 'deezer') return (this._dzPos || 0) * 1000;
    if (this.mode === 'youtube' && this.ytReady) { try { return (this._yt.getCurrentTime() || 0) * 1000; } catch { return 0; } }
    return (this.audio.currentTime || 0) * 1000;
  }
  get durationMs() {
    if (this.mode === 'spotify') return this.lastState ? this.lastState.duration : (this.current?.durationMs || 0);
    if (this.mode === 'deezer') return (this._dzDur || 0) * 1000 || (this.current?.durationMs || 0);
    if (this.mode === 'youtube' && this.ytReady) { try { return (this._yt.getDuration() || 0) * 1000 || (this.current?.durationMs || 0); } catch { /* ignore */ } }
    return (this.audio.duration || (this.current?.durationMs ? this.current.durationMs / 1000 : 0)) * 1000;
  }
}
