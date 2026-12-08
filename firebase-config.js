// Config Firebase de TON projet (copie firebase-config.example.js et remplis).
// Laisser tel quel = mode local uniquement (pas de compte / synchro).
export const firebaseConfig = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT',
  appId: 'YOUR_APP_ID',
};
export const FIREBASE_ENABLED = firebaseConfig.apiKey !== 'YOUR_API_KEY';
