// El arranque de Firebase. El SDK está acá al lado, en vendor/, así que la
// plataforma no le pide nada a ningún otro servidor para funcionar.

import { FIREBASE, EMPRESA, MODULOS } from './config.js';
import { initializeApp } from './vendor/firebase-app.js';
import {
  getAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
  signInAnonymously,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut
} from './vendor/firebase-auth.js';
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  runTransaction,
  serverTimestamp,
  arrayUnion,
  increment,
  deleteDoc,
  writeBatch,
  limit
} from './vendor/firebase-firestore.js';

/** Si todavía dice PONER, no se inicializa nada y la pantalla lo explica. */
export const configurada = !JSON.stringify(FIREBASE).includes('PONER');

/** El banco de pruebas corre contra el emulador, no contra la base de nadie. */
export const bancoDePrueba = new URLSearchParams(location.search).has('emulador');

/** Si hay con qué trabajar: o está configurada de verdad, o es el banco de pruebas. */
export const operativa = configurada || bancoDePrueba;

let app = null;
let auth = null;
let db = null;

if (configurada || bancoDePrueba) {
  app = initializeApp(configurada ? FIREBASE : { apiKey: 'de-prueba', projectId: 'de-prueba' });
  auth = getAuth(app);
  db = getFirestore(app);
  if (bancoDePrueba) {
    // El banco de pruebas corre contra el emulador, entrando por las MISMAS
    // funciones que usa la plataforma. Una prueba que arma los datos por su
    // cuenta se da la razón a sí misma.
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
}

export { app, auth, db, EMPRESA, MODULOS };
export {
  signInWithEmailAndPassword,
  signInAnonymously,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  runTransaction,
  serverTimestamp,
  arrayUnion,
  increment,
  deleteDoc,
  limit
};

/** Varias escrituras que entran o no entran juntas. Se llama lote para no mezclarlo con el lote de mercadería. */
export const writeLote = (base) => writeBatch(base);

/** Atajos a los caminos, para no escribirlos a mano en cada pantalla. */
export const camino = {
  usuario: (uid) => doc(db, 'usuarios', uid),
  invitacion: (codigo) => doc(db, 'invitaciones', codigo),
  empresa: () => doc(db, 'empresas', EMPRESA.id),
  miembros: () => collection(db, 'empresas', EMPRESA.id, 'miembros'),
  miembro: (id) => doc(db, 'empresas', EMPRESA.id, 'miembros', id),
  contador: (cual) => doc(db, 'empresas', EMPRESA.id, 'contadores', cual)
};
