// ============================================================
// account.js — compte Syntonie (Firebase Auth + Firestore, tier gratuit)
//  • e-mail + mot de passe
//  • synchro cloud de TOUT l'état local : tokens Spotify, clé ElevenLabs,
//    voix, radios, titres likés, historique, feedback, réglages DJ
//  • changement d'appareil = connexion au compte, tout revient
// Sans firebase-config.js valide -> mode local, aucune synchro.
// ============================================================
import { firebaseConfig, FIREBASE_ENABLED } from './firebase-config.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2';
export const FB_BASE = FB; // réutilisé par dj.js pour le cache audio cloud
// clés localStorage synchronisées vers le cloud
const KEYS = [
  'rp.spotify.clientId', 'rp.spotify.token',
  'rp.deezer.appId', 'rp.deezer.connected', 'rp.apple.devToken',
  'rp.dj.enabled', 'rp.dj.engine', 'rp.dj.keys', 'rp.dj.voices', 'rp.dj.models',
  'rp.dj.azureRegion', 'rp.dj.localModel', 'rp.dj.sysvoice', 'rp.dj.freq', 'rp.dj.jingles', 'rp.dj.cache',
  'rp.radios', 'rp.likedTracks', 'rp.likedRadioName', 'rp.history', 'rp.feedback',
  'rp.playback', 'rp.yt.map', 'rp.yt.api', 'rp.sc.clientId', 'rp.fontSize',
];

export const account = {
  enabled: FIREBASE_ENABLED,
  user: null,          // {uid, email} ou null
  ready: false,
  lastSync: null,
  _app: null, _auth: null, _db: null, _pushTimer: null,

  get db() { return this._db; },

  async init() {
    if (!this.enabled) { this.ready = true; return; }
    try {
      const [appMod, authMod, fsMod] = await Promise.all([
        import(FB + '/firebase-app.js'),
        import(FB + '/firebase-auth.js'),
        import(FB + '/firebase-firestore.js'),
      ]);
      this._app = appMod.initializeApp(firebaseConfig);
      this._auth = authMod.getAuth(this._app);
      this._db = fsMod.getFirestore(this._app); // données + cache audio des voix (gratuit, plan Spark)
      authMod.onAuthStateChanged(this._auth, async (u) => {
        this.user = u ? { uid: u.uid, email: u.email } : null;
        if (u) await this.syncDown();
        this.ready = true;
        window.dispatchEvent(new CustomEvent('rp-account', { detail: { user: this.user, lastSync: this.lastSync } }));
      });
      // à chaque changement local -> push cloud (debounced)
      window.addEventListener('rp-change', () => this.touch());
    } catch (e) {
      console.warn('Firebase init:', e.message);
      this.ready = true;
    }
  },

  async signup(email, password) {
    const { createUserWithEmailAndPassword } = await import(FB + '/firebase-auth.js');
    await createUserWithEmailAndPassword(this._auth, email, password);
    await this.syncUp(); // premier appareil : on pousse l'état local
  },
  async login(email, password) {
    const { signInWithEmailAndPassword } = await import(FB + '/firebase-auth.js');
    await signInWithEmailAndPassword(this._auth, email, password);
  },
  async loginGoogle() {
    const authMod = await import(FB + '/firebase-auth.js');
    const provider = new authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await authMod.signInWithPopup(this._auth, provider);
    return cred.user;
  },
  async resetPassword(email) {
    const { sendPasswordResetEmail } = await import(FB + '/firebase-auth.js');
    await sendPasswordResetEmail(this._auth, email);
  },
  async logout() {
    const { signOut } = await import(FB + '/firebase-auth.js');
    await signOut(this._auth);
  },

  // localStorage -> objet cloud
  collect() {
    const data = { v: 1, updatedAt: Date.now() };
    for (const k of KEYS) { const v = localStorage.getItem(k); if (v != null) data[k] = v; }
    return data;
  },
  // objet cloud -> localStorage
  apply(data) {
    for (const k of KEYS) if (data[k] != null) localStorage.setItem(k, data[k]);
  },

  touch() { // debounce 2 s
    if (!this.user) return;
    clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => this.syncUp().catch(() => {}), 2000);
  },

  async syncUp() {
    if (!this.user || !this._db) return;
    const { doc, setDoc } = await import(FB + '/firebase-firestore.js');
    await setDoc(doc(this._db, 'users', this.user.uid), this.collect(), { merge: true });
    this.lastSync = Date.now();
    window.dispatchEvent(new CustomEvent('rp-account', { detail: { user: this.user, lastSync: this.lastSync } }));
  },

  async syncDown() {
    if (!this._db) return;
    const { doc, getDoc } = await import(FB + '/firebase-firestore.js');
    const snap = await getDoc(doc(this._db, 'users', this.user.uid));
    if (snap.exists()) {
      this.apply(snap.data());
      this.lastSync = snap.data().updatedAt || Date.now();
      // recharge une fois pour que tous les modules relisent l'état synchronisé
      // (sans la query string : un ?code= Spotify ne doit pas être rejoué deux fois)
      if (!sessionStorage.getItem('rp.applied')) {
        sessionStorage.setItem('rp.applied', '1');
        location.href = location.pathname;
      }
    }
    // sinon : nouvel appareil vide -> le syncUp du signup/login pousse l'état local
  },
};
