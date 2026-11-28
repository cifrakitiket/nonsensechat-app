import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

export const firebaseConfig = {
  apiKey: 'AIzaSyCVH8_UhxO5hAj0ZBlA_lRw3B0hnN1zEOc',
  authDomain: 'nonsensechattm-e5d18.firebaseapp.com',
  databaseURL: 'https://nonsensechattm-e5d18-default-rtdb.firebaseio.com',
  projectId: 'nonsensechattm-e5d18',
  storageBucket: 'nonsensechattm-e5d18.firebasestorage.app',
  messagingSenderId: '497380539024',
  appId: '1:497380539024:web:cace5570f62f9e073af615',
};

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});
export const rtdb = getDatabase(app);
