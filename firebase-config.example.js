// ============================================================
// firebase-config.example.js — COPIE ce fichier en firebase-config.js
// et remplace par la config de TON projet Firebase (voir README) :
//
//   export const firebaseConfig = { apiKey: '...', authDomain: '...', projectId: '...', appId: '...' };
//   export const FIREBASE_ENABLED = true;
//
// Sans firebase-config.js valide, l'app fonctionne en mode local
// (sans compte ni synchro) — aucun changement nécessaire ailleurs.
// ============================================================
export const firebaseConfig = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT',
  appId: 'YOUR_APP_ID',
};
export const FIREBASE_ENABLED = firebaseConfig.apiKey !== 'YOUR_API_KEY';
