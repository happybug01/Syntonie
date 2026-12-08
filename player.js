// ============================================================
// player.js — lecture unifiée :
//  • Spotify Premium  -> Web Playback SDK (lecture intégrale)
//  • sinon            -> <audio> avec extrait 30 s (preview)
//  + analyseur Web Audio pour le visualiseur
// ============================================================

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

  playVoice(blob) {
    return new Promise((resolve) => {
      this._voiceResolve = resolve;
      try {
        this.voice.src = URL.createObjectURL(blob);
        this.voice.onended = () => { this._voiceResolve = null; resolve(true); };
        this.voice.onerror = () => { this._voiceResolve = null; resolve(false); };
        this.voice.play().catch(() => { this._voiceResolve = null; resolve(false); });
      } catch { this._voiceResolve = null; resolve(false); }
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
  }

  async _makeSpotifyPlayer(getToken) {
    const player = new Spotify.Player({
      name: 'Radio Perso 📻',
      getOAuthToken: (cb) => getToken().then(t => cb(t)).catch(() => {}),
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

  // ---------- lecture ----------
  async playTrack(track) {
    this.current = track;
    this._progressed = false;
    if (track.platform === 'spotify' && this.spotifyReady && track.uri) {
      this.mode = 'spotify';
      await this._spotifyApi.control('play-uris', { deviceId: this.deviceId, uris: [track.uri] });
    } else if (track.platform === 'deezer' && (this.dzReady || this._dzSetup)) {
      // attend que le SDK soit prêt (max 6 s) avant de choisir le mode de lecture
      if (!this.dzReady) await Promise.race([this._dzSetup, new Promise((r) => setTimeout(r, 6000))]);
      if (this.dzReady) {
        this.mode = 'deezer';
        const numId = +String(track.id).replace('deezer:', '');
        this._progressed = false;
        this._DZ.player.playTracks([numId]); // Premium = intégral, sinon extrait 30 s géré par le SDK
      } else {
        this.mode = 'html';
        if (!track.previewUrl) throw new Error('Pas d\'extrait audio pour ce morceau.');
        this._ensureAnalyser();
        this.audio.src = track.previewUrl;
        await this.audio.play();
      }
    } else {
      this.mode = 'html';
      if (!track.previewUrl) throw new Error('Pas d\'extrait audio pour ce morceau.');
      this._ensureAnalyser();
      this.audio.src = track.previewUrl;
      await this.audio.play();
    }
    this.emit('play');
  }

  async pause() {
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('pause', { deviceId: this.deviceId });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.pause();
    else this.audio.pause();
  }

  async resume() {
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('resume', { deviceId: this.deviceId });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.play();
    else { this._ensureAnalyser(); await this.audio.play(); }
  }

  get playing() {
    if (this.mode === 'spotify') return !(this.lastState && this.lastState.paused);
    if (this.mode === 'deezer') return this._dzPlaying;
    return !this.audio.paused;
  }

  async toggle() { this.playing ? await this.pause() : await this.resume(); }

  async seek(ms) {
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('seek', { deviceId: this.deviceId, ms });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.seek(ms / 1000);
    else if (this.audio.duration && isFinite(this.audio.duration)) this.audio.currentTime = ms / 1000;
    else this._pendingSeekMs = ms; // appliqué au loadedmetadata
  }

  async setVolume(v) { // 0..100
    if (this.mode === 'spotify' && this.spotifyReady) await this._spotifyApi.control('volume', { deviceId: this.deviceId, v: Math.round(v) });
    else if (this.mode === 'deezer' && this.dzReady) this._DZ.player.setVolume(v / 100);
    else this.audio.volume = v / 100;
  }

  get positionMs() {
    if (this.mode === 'spotify') return this.lastState ? this.lastState.position : 0;
    if (this.mode === 'deezer') return (this._dzPos || 0) * 1000;
    return (this.audio.currentTime || 0) * 1000;
  }
  get durationMs() {
    if (this.mode === 'spotify') return this.lastState ? this.lastState.duration : (this.current?.durationMs || 0);
    if (this.mode === 'deezer') return (this._dzDur || 0) * 1000 || (this.current?.durationMs || 0);
    return (this.audio.duration || (this.current?.durationMs ? this.current.durationMs / 1000 : 0)) * 1000;
  }
}
