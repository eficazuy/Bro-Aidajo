// El equipo: dar de alta un Bro y armarle su QR.
//
// El Bro no se crea solo. Si queremos venderle esto a una empresa, nadie
// gestiona nada sin que la empresa lo sepa: el alta la da el admin.

import {
  camino, db, EMPRESA,
  doc, getDoc, setDoc, updateDoc, getDocs, query, orderBy, where,
  runTransaction, serverTimestamp, arrayUnion, increment, collection
} from './nube.js';

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin I, O, 0 ni 1

function codigoNuevo(largo = 24) {
  const bytes = crypto.getRandomValues(new Uint8Array(largo));
  return Array.from(bytes, (b) => ALFABETO[b % ALFABETO.length]).join('');
}

/**
 * La dirección que lleva el QR. Tiene que ser absoluta: la cámara del celular
 * abre el navegador, no la plataforma, así que un camino relativo no lleva a
 * ningún lado.
 */
export function direccionDeAlta(codigo) {
  return new URL(`terminal.html?q=${codigo}`, location.href).href;
}

/**
 * Suma un Bro. Devuelve la persona creada con su código de invitación.
 *
 * EL NÚMERO NO SE REUSA. Si el Bro 2 se va, el que entra es el Bro 4: reusar el
 * número haría que los movimientos viejos del que se fue aparezcan firmados por
 * el que llegó, y el día que el jefe revise un ajuste de hace tres meses va a
 * estar mirando a la persona equivocada. Por eso el contador sólo sube.
 */
export async function sumarBro(nombre) {
  const limpio = String(nombre || '').trim();
  if (limpio.length < 2) throw new Error('Poné el nombre con el que lo van a reconocer sus compañeros.');

  const numero = await runTransaction(db, async (t) => {
    const ref = camino.contador('bros');
    const d = await t.get(ref);
    const siguiente = (d.exists() ? d.data().ultimo : 0) + 1;
    t.set(ref, { ultimo: siguiente, tocado: serverTimestamp() }, { merge: true });
    return siguiente;
  });

  const miembroId = `bro-${numero}`;
  const codigo = codigoNuevo();

  await setDoc(camino.miembro(miembroId), {
    rol: 'bro',
    nombre: limpio,
    numeroBro: numero,
    uids: [],
    activo: true,
    alta: serverTimestamp(),
    baja: null
  });

  // EL CÓDIGO NO VIVE EN EL DOCUMENTO DE LA PERSONA. Estaba ahí, y el
  // documento de la persona lo lee cualquiera de la empresa: con eso, un
  // vendedor o cualquier otro Bro se copiaba el código de Pedro, abría una
  // sesión nueva y entraba COMO PEDRO. Después movía mercadería firmada con
  // el nombre de Pedro, y la firma es lo único que esta plataforma promete
  // que no se puede falsear.
  //
  // Vive en un rincón que sólo lee el admin, que es lo que la pantalla del QR
  // ya decía: el código no circula, se escanea parado adelante de la PC.
  await setDoc(camino.codigoDe(miembroId), { codigo, guardado: serverTimestamp() });

  await setDoc(camino.invitacion(codigo), {
    empresaId: EMPRESA.id,
    depositoId: EMPRESA.deposito,
    rol: 'bro',
    miembroId,
    numeroBro: numero,
    nombre: limpio,
    reutilizable: true,
    revocada: false,
    usos: 0,
    ultimoUso: null,
    expira: null,
    creada: serverTimestamp()
  });

  return { miembroId, numeroBro: numero, nombre: limpio, codigo, uids: [], activo: true };
}

export async function listarMiembros() {
  // SIN orderBy A PROPÓSITO, y conviene saber por qué: Firestore deja afuera de
  // una consulta ordenada a todo documento que no tenga ese campo. Un vendedor
  // no tiene número de Bro, así que ordenar por numeroBro lo borraba de la
  // lista sin decir una palabra: la consulta no falla, devuelve menos. Se
  // ordena acá, que son unas pocas personas y no un depósito de datos.
  const r = await getDocs(camino.miembros());
  return r.docs.map((d) => ({ miembroId: d.id, ...d.data() }))
    .sort((a, b) => (a.numeroBro ?? Infinity) - (b.numeroBro ?? Infinity)
      || String(a.nombre || '').localeCompare(String(b.nombre || '')));
}

/** Cortar el acceso: la persona queda, su trabajo queda, el QR deja de servir. */
/** El código de alta de una persona. Lo lee el admin y nadie más. */
export async function codigoDe(miembroId) {
  const d = await getDoc(camino.codigoDe(miembroId));
  return d.exists() ? d.data().codigo : null;
}

export async function darDeBaja(miembroId, codigoDado) {
  const codigo = codigoDado || await codigoDe(miembroId);
  // CORTAR EL ACCESO ES APAGAR LOS TELÉFONOS, no marcar un campo. Acá se
  // marcaba `activo: false` en la persona y listo, pero las reglas no miran
  // ese campo en cada operación: miran /usuarios/{uid}, que es lo que cuesta
  // una sola lectura. Así que el Bro dado de baja SEGUÍA TRABAJANDO con el
  // teléfono que ya tenía conectado, y el aviso de la pantalla era mentira.
  //
  // Y SE BUSCAN EN /usuarios, NO EN LA LISTA QUE GUARDA LA PERSONA. Esa lista
  // la escribe el propio Bro cuando engancha un celular, así que puede estar
  // incompleta sin que nadie haga nada raro: alcanza con darse de alta y no
  // anotarse. Lo que autoriza de verdad es el documento de /usuarios, y ahí es
  // donde hay que ir a apagar.
  //
  // Son todos sus aparatos, porque una persona puede tener más de uno
  // enganchado: el celular que se le rompió y el que usa hoy.
  const suyos = await getDocs(query(
    collection(db, 'usuarios'),
    where('empresaId', '==', EMPRESA.id),
    where('miembroId', '==', miembroId)
  ));
  for (const d of suyos.docs) {
    await updateDoc(d.ref, { activo: false, baja: serverTimestamp() });
  }

  await updateDoc(camino.miembro(miembroId), { activo: false, baja: serverTimestamp() });
  if (codigo) await updateDoc(camino.invitacion(codigo), { revocada: true });
}

/**
 * Lo que corre del lado del Bro cuando escanea el QR de la pantalla del admin.
 *
 * Primero se crea su documento de autorización y recién después se suma el uid a
 * la persona: las reglas de Firestore recién lo reconocen como miembro cuando
 * ese documento existe, así que al revés no pasa.
 */
export async function engancharEsteAparato(uid, codigo) {
  const inv = await getDoc(camino.invitacion(codigo));
  if (!inv.exists()) throw new Error('Ese QR no corresponde a ningún alta. Pedile a tu encargado que te muestre el suyo.');
  const i = inv.data();
  if (i.revocada) throw new Error('Ese QR ya no sirve. Pedile a tu encargado que te dé de alta de nuevo.');

  const ya = await getDoc(camino.usuario(uid));
  if (!ya.exists()) {
    await setDoc(camino.usuario(uid), {
      empresaId: i.empresaId,
      miembroId: i.miembroId,
      rol: 'bro',
      numeroBro: i.numeroBro,
      nombre: i.nombre,
      activo: true,
      codigo,
      creado: serverTimestamp()
    });
  }

  await updateDoc(camino.miembro(i.miembroId), { uids: arrayUnion(uid), ultimoAcceso: serverTimestamp() });
  await updateDoc(camino.invitacion(codigo), { usos: increment(1), ultimoUso: serverTimestamp() });

  return { miembroId: i.miembroId, numeroBro: i.numeroBro, nombre: i.nombre };
}
