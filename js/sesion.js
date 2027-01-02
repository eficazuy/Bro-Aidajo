// Quién está adelante de la pantalla.
//
// La autorización se lee de /usuarios/{uid} y no del documento de la persona,
// porque un Bro entra con sesión anónima y cambia de uid cada vez que cambia de
// celular. La persona es `bro-2`; el uid es apenas el llavero de hoy.

import {
  auth, camino,
  signInWithEmailAndPassword, signInAnonymously, sendPasswordResetEmail,
  onAuthStateChanged, signOut, getDoc
} from './nube.js';

export function alCambiarLaSesion(hacer) {
  return onAuthStateChanged(auth, hacer);
}

export async function entrarConCorreo(correo, clave) {
  try {
    await signInWithEmailAndPassword(auth, correo.trim(), clave);
    return { bien: true };
  } catch (e) {
    // Nunca se dice si el correo existe o no: eso le cuenta a cualquiera quién
    // trabaja en la empresa.
    const esDeClave = ['auth/wrong-password', 'auth/user-not-found', 'auth/invalid-credential', 'auth/invalid-email'].includes(e.code);
    return { bien: false, porque: esDeClave ? 'Ese correo y esa contraseña no coinciden.' : 'No se pudo entrar. Fijate la conexión y probá de nuevo.' };
  }
}

export async function pedirContraseniaNueva(correo) {
  try {
    await sendPasswordResetEmail(auth, correo.trim());
  } catch (e) {
    // A propósito se contesta lo mismo exista o no el correo.
  }
  return 'Si ese correo está registrado, te va a llegar un mensaje para poner una contraseña nueva.';
}

export async function entrarSinCuenta() {
  const { user } = await signInAnonymously(auth);
  return user;
}

export async function salir() {
  await signOut(auth);
}

/** Devuelve el documento de autorización, o null si este uid no está dado de alta. */
export async function quienSoy(uid) {
  const d = await getDoc(camino.usuario(uid));
  if (!d.exists()) { quienSoy.cache = null; return null; }
  const yo = { uid, ...d.data() };
  if (yo.activo === false) { quienSoy.cache = null; return null; }
  // Queda a mano para firmar los movimientos: TODO MOVIMIENTO VIENE FIRMADO POR
  // LA PERSONA, y si para firmarlo hubiera que ir a buscar quién sos, un Bro
  // sin señal no podría mover nada.
  quienSoy.cache = yo;
  return yo;
}

quienSoy.cache = null;
