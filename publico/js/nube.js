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
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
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
  limit,
  onSnapshot,
  waitForPendingWrites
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
  // EL BANCO DE PRUEBAS NUNCA USA EL PROYECTO DEL CLIENTE, ni siquiera su
  // nombre. Antes decía `configurada ? FIREBASE : …`, y mientras el archivo de
  // configuración tuvo los PONER eso daba igual; con una instalación de verdad
  // adentro, el banco se conectaba al emulador usando el nombre del proyecto
  // del cliente y no encontraba nada de lo que la prueba había sembrado.
  //
  // Y de paso cierra algo peor: abrir la plataforma publicada con ?emulador=1
  // ya no puede apuntar a la base de nadie.
  app = initializeApp(bancoDePrueba ? { apiKey: 'de-prueba', projectId: 'de-prueba' } : FIREBASE);
  auth = getAuth(app);

  // LA BASE GUARDADA EN EL TELÉFONO. Es lo que hace que el Bro pueda trabajar
  // en el fondo del depósito, donde no hay señal: lee de lo que ya tiene y
  // escribe en una cola que se vacía sola cuando vuelve la señal. Con varias
  // pestañas abiertas comparten la misma cola en vez de pelearse por ella.
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
  } catch {
    // Un navegador viejo, o una ventana de incógnito, puede no dejar guardar
    // nada. La plataforma anda igual, sólo que pide señal para todo.
    db = getFirestore(app);
  }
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
  limit,
  onSnapshot,
  waitForPendingWrites
};

/** Varias escrituras que entran o no entran juntas. Se llama lote para no mezclarlo con el lote de mercadería. */
export const writeLote = (base) => writeBatch(base);

/**
 * La configuración de la empresa (los interruptores que decide el admin).
 *
 * Se lee una vez y queda en memoria: la miran varias pantallas y no cambia
 * en medio de un turno. Si no se pudo leer, se devuelve vacía y cada pantalla
 * decide; ninguna debe ofrecer un botón que después las reglas van a rechazar.
 */
let laConfig = null;
export async function configDeLaEmpresa() {
  if (laConfig) return laConfig;
  try {
    const d = await getDoc(doc(db, 'empresas', EMPRESA.id));
    laConfig = (d.exists() && d.data().config) || {};
  } catch {
    laConfig = {};
  }
  return laConfig;
}

/** Atajos a los caminos, para no escribirlos a mano en cada pantalla. */
export const camino = {
  usuario: (uid) => doc(db, 'usuarios', uid),
  invitacion: (codigo) => doc(db, 'invitaciones', codigo),
  empresa: () => doc(db, 'empresas', EMPRESA.id),
  miembros: () => collection(db, 'empresas', EMPRESA.id, 'miembros'),
  miembro: (id) => doc(db, 'empresas', EMPRESA.id, 'miembros', id),
  // El código de alta, aparte y bajo llave: lo lee el admin y nadie más.
  codigoDe: (id) => doc(db, 'empresas', EMPRESA.id, 'miembros', id, 'privado', 'invitacion'),
  contador: (cual) => doc(db, 'empresas', EMPRESA.id, 'contadores', cual)
};
