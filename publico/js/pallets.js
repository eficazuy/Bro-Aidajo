// Los pallets: armar, ubicar, mover, desarmar y rearmar.
//
// El pallet es la unidad de manejo: una etiqueta que agrupa mercadería y se
// mueve entera. Dos ideas lo sostienen:
//
// 1. UN PALLET NO ES UNA CAJA CON COSAS ADENTRO. Lo que tiene son existencias
//    que llevan su número, y por eso dos Bros pueden tocar el mismo pallet al
//    mismo tiempo sin pisarse: cada uno escribe su propia línea.
//
// 2. MOVER EL PALLET ES MOVER CADA UNA DE SUS LÍNEAS, y cada una deja su
//    movimiento en el libro. Es más escritura, sí, pero es lo que permite
//    contestar "¿por dónde pasó este lote?" sin reconstruir nada.

import {
  camino, db, EMPRESA,
  doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, query, where, orderBy,
  runTransaction, serverTimestamp, increment, writeLote
} from './nube.js';
import { quienSoy } from './sesion.js';
import { existencias, registrarMovimiento, llaveDeExistencia, hayDondeSacar, mandarLote, SIN_PALLET } from './stock.js';

export const TIPOS_DE_TARIMA = ['chep', 'blanco', 'propio'];

/**
 * Cuando la base rechaza el movimiento del pallet, casi siempre es porque otro
 * llegó primero. Decirlo así, y no con el error crudo de Firestore, es la
 * diferencia entre volver a intentar y quedarse mirando la pantalla.
 */
function seAdelantoOtro(e, palletId) {
  const porLaVersion = /permission|PERMISSION_DENIED|insufficient/i.test(String(e?.message || e));
  if (!porLaVersion) return e;
  return new Error(`Alguien movió ${palletId} antes que vos y tu movimiento no entró. Escaneá la etiqueta de nuevo para ver dónde está ahora.`);
}

const firma = () => {
  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');
  return { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null };
};

// ------------------------------------------------------------- la numeración
/**
 * El número del pallet NO SE REUSA, igual que el del Bro. Si P-0007 se desarmó
 * y el siguiente volviera a ser P-0007, la etiqueta vieja que quedó pegada en
 * una tarima apuntaría a mercadería que no es. El contador sólo sube.
 */
async function numeroNuevo() {
  return runTransaction(db, async (t) => {
    const ref = camino.contador('pallets');
    const d = await t.get(ref);
    const siguiente = (d.exists() ? d.data().ultimo : 0) + 1;
    t.set(ref, { ultimo: siguiente, tocado: serverTimestamp() }, { merge: true });
    return siguiente;
  });
}

export const codigoDePallet = (n) => `P-${String(n).padStart(4, '0')}`;

// ----------------------------------------------------------------- armar
/**
 * Un pallet se arma parado en algún lado: en el muelle, en la zona de armado,
 * al pie del rack. Por eso la posición no es opcional. Un pallet "en el aire"
 * obliga después a inventar dónde estaba su mercadería.
 */
export async function armarPallet({ ubicacion, tipoTarima = null, importacionId = null }) {
  if (!ubicacion) throw new Error('¿Dónde queda el pallet? Un pallet siempre está parado en algún lado.');
  const u = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', ubicacion));
  if (!u.exists()) throw new Error(`La posición ${ubicacion} no existe.`);

  const numero = await numeroNuevo();
  const palletId = codigoDePallet(numero);
  const quien = firma();

  const lote = writeLote(db);
  lote.set(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId), {
    codigo: palletId,
    numero,
    // La versión del pallet. Sube de a uno en cada movimiento, y la regla de
    // la base sólo acepta la siguiente: dos personas que lo mueven a la vez
    // -aunque las dos hayan trabajado sin señal- no pueden ganar las dos.
    version: 1,
    depositoId: EMPRESA.deposito,
    ubicacion,
    estado: 'abierto',
    tipoTarima,
    importacionId,
    armadoPor: quien,
    armadoEl: serverTimestamp(),
    cerradoEl: null,
    desarmadoPor: null,
    desarmadoEl: null,
    alturaCm: null,
    pesoKg: null,
    lineas: 0,
    unidades: 0,
    tocado: serverTimestamp()
  });
  ocuparEn(lote, ubicacion, +1);
  await mandarLote(lote);
  return { palletId, numero, ubicacion };
}

/** Cuántos pallets hay en una posición. Es lo que dice si todavía entra otro. */
function ocuparEn(lote, ubicacion, cuantos) {
  if (!ubicacion) return;
  lote.set(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', ubicacion), {
    ocupados: increment(cuantos), tocado: serverTimestamp()
  }, { merge: true });
}

/**
 * Un pallet con demasiadas líneas no entra en una sola tanda, y moverlo en dos
 * sería justo lo que acabamos de sacar: la mitad movida y la mitad no. Se
 * frena con un mensaje que dice qué hacer.
 */
const TOPE_DE_LINEAS = 150;
function noSeaTanGrande(lineas, que) {
  if (lineas.length > TOPE_DE_LINEAS) {
    throw new Error(`Este pallet tiene ${lineas.length} líneas distintas y ${que} tiene que ser un solo acto. Bajá una parte a una posición y después seguí.`);
  }
}

export async function hayLugarPara(ubicacion) {
  const d = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', ubicacion));
  if (!d.exists()) return { entra: false, porque: `La posición ${ubicacion} no existe.` };
  const u = d.data();
  if (u.estado === 'bloqueada') return { entra: false, porque: `${ubicacion} está bloqueada: no recibe mercadería.` };
  if ((u.ocupados || 0) >= u.capacidadPallets) {
    return { entra: false, porque: `En ${ubicacion} entran ${u.capacidadPallets} y ya hay ${u.ocupados}.` };
  }
  return { entra: true };
}

// --------------------------------------------------- subir y bajar del pallet
/** Sube mercadería que ya está en el depósito, o que recién entra, al pallet. */
export async function subirAlPallet({ palletId, sku, cantidad, loteId, vencimiento = null, desde = null, presentacion = null, bultos = null }) {
  const p = await traerPallet(palletId);
  if (p.estado === 'liberado') throw new Error(`${palletId} está desarmado. Armá uno nuevo: el número no se reusa.`);
  if (p.estado === 'cerrado') throw new Error(`${palletId} está cerrado. Si le vas a seguir cargando, abrilo primero.`);

  // LO QUE NO ESTÁ, NO SE SUBE. Validar esto en la pantalla no alcanzaba: se
  // pudo subir 50 unidades desde una posición vacía y la posición quedó en
  // -50. Con señal se frena de entrada; sin señal, contra lo último que el
  // teléfono tenga guardado, que es lo mismo que ve la persona.
  if (desde) {
    const u = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', desde.ubicacion));
    if (!u.exists() && !u.metadata?.fromCache) throw new Error(`La posición ${desde.ubicacion} no existe. Fijate la etiqueta.`);
    const { alcanza, tiene, miro, libre, reservado } = await hayDondeSacar({
      ubicacion: desde.ubicacion, palletId: desde.palletId || SIN_PALLET, sku, loteId, cantidad
    });
    if (miro && !alcanza) throw new Error(`En ${desde.ubicacion} hay ${tiene} y estás subiendo ${cantidad}.`);
    if (miro && reservado > 0 && cantidad > libre) {
      throw new Error(`En ${desde.ubicacion} hay ${tiene}, pero ${reservado} están comprometidas para un pedido. Libres quedan ${libre}.`);
    }
  }

  const lote = writeLote(db);
  const movimiento = registrarMovimiento({
    tipo: desde ? 'armado' : 'recepcion',
    sku, cantidad, loteId, vencimiento, presentacion, bultos,
    desde: desde ? { ubicacion: desde.ubicacion, palletId: desde.palletId || SIN_PALLET } : null,
    hacia: { ubicacion: p.ubicacion, palletId },
    lote
  });
  resumirEn(lote, palletId, +cantidad, p.version);
  await mandarLote(lote, (e) => seAdelantoOtro(e, palletId));
  return movimiento;
}

/** Baja una parte, o todo lo de una línea, a una posición. */
export async function bajarDelPallet({ palletId, sku, cantidad, loteId, vencimiento = null, hacia }) {
  const p = await traerPallet(palletId);
  if (!hacia) throw new Error('¿A qué posición lo bajás?');
  const u = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', hacia));
  if (!u.exists() && !u.metadata?.fromCache) throw new Error(`La posición ${hacia} no existe. Fijate la etiqueta.`);
  const { alcanza, tiene, miro } = await hayDondeSacar({ ubicacion: p.ubicacion, palletId, sku, loteId, cantidad });
  if (miro && !alcanza) throw new Error(`Arriba de ${palletId} hay ${tiene} y estás bajando ${cantidad}.`);

  const lote = writeLote(db);
  const movimiento = registrarMovimiento({
    tipo: 'desarme',
    sku, cantidad, loteId, vencimiento,
    desde: { ubicacion: p.ubicacion, palletId },
    hacia: { ubicacion: hacia, palletId: SIN_PALLET },
    lote
  });
  resumirEn(lote, palletId, -cantidad, p.version);
  await mandarLote(lote, (e) => seAdelantoOtro(e, palletId));
  return movimiento;
}

function resumirEn(lote, palletId, delta, version) {
  const campos = { unidades: increment(delta), tocado: serverTimestamp() };
  if (Number.isFinite(version)) campos.version = version + 1;
  lote.set(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId), campos, { merge: true });
}

// ------------------------------------------------------------------- ubicar
/**
 * Mover el pallet entero. Se mueve cada línea, y cada una deja su movimiento:
 * así el libro puede contestar por dónde pasó un lote sin reconstruir nada.
 */
export async function ubicarPallet({ palletId, ubicacion }) {
  const p = await traerPallet(palletId);
  if (p.estado === 'liberado') throw new Error(`${palletId} está desarmado.`);
  if (p.ubicacion === ubicacion) throw new Error(`${palletId} ya está en ${ubicacion}.`);

  const { entra, porque } = await hayLugarPara(ubicacion);
  if (!entra) throw new Error(porque);

  const lineas = await loQueTiene(palletId);
  noSeaTanGrande(lineas, 'moverlo');

  // UN PALLET COMPROMETIDO NO SE MUEVE SIN AVISAR.
  //
  // La reserva está anotada en la existencia, que lleva la posición adentro de
  // su nombre: moviendo el pallet, la reserva quedaba en la posición vieja -que
  // queda vacía- y el pedido apuntaba a un lugar donde ya no hay nada. Se frena
  // acá, diciendo para qué pedido está comprometido, en vez de arrastrar la
  // reserva en silencio: si el pedido ya no va, el encargado lo cancela o le
  // saca la línea, y entonces el pallet queda libre para moverse.
  const comprometido = lineas.filter((e) => (e.reservado || 0) > 0);
  if (comprometido.length) {
    const cuanto = comprometido.reduce((a, e) => a + e.reservado, 0);
    const para = await paraQuePedido(palletId).catch(() => null);
    throw new Error(`${palletId} tiene ${cuanto} unidades comprometidas${para ? ` para el pedido ${para}` : ' para un pedido'}. Primero hay que prepararlo o soltar la reserva.`);
  }

  // MOVER UN PALLET ES UN SOLO ACTO. Antes era una escritura por línea, más el
  // pallet, más las dos posiciones, cada una esperando al servidor: dos
  // personas moviéndolo a la vez dejaban el origen en negativo y la mercadería
  // en los dos destinos. Ahora entra todo junto o no entra nada, y la versión
  // del pallet hace que la segunda se rechace entera.
  const lote = writeLote(db);
  for (const e of lineas) {
    registrarMovimiento({
      tipo: 'ubicacion',
      sku: e.sku, cantidad: e.cantidad, loteId: e.loteId, vencimiento: e.vencimiento ?? null,
      desde: { ubicacion: p.ubicacion, palletId },
      hacia: { ubicacion, palletId },
      lote
    });
  }
  lote.set(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId), {
    ubicacion, tocado: serverTimestamp(),
    ...(Number.isFinite(p.version) ? { version: p.version + 1 } : {})
  }, { merge: true });
  ocuparEn(lote, p.ubicacion, -1);
  ocuparEn(lote, ubicacion, +1);
  await mandarLote(lote, (e) => seAdelantoOtro(e, palletId));
  return lineas.length;
}

// ---------------------------------------------------------------- desarmar
/**
 * Desarme total: todo baja a una posición y la tarima queda libre. El pallet no
 * se borra: la etiqueta que anduvo dando vueltas por el depósito tiene que
 * poder contestar qué fue de ella.
 */
export async function desarmarPallet({ palletId, hacia }) {
  const p = await traerPallet(palletId);
  if (p.estado === 'liberado') throw new Error(`${palletId} ya estaba desarmado.`);
  const destino = hacia || p.ubicacion;
  const lineas = await loQueTiene(palletId);
  noSeaTanGrande(lineas, 'desarmarlo');

  const lote = writeLote(db);
  for (const e of lineas) {
    registrarMovimiento({
      tipo: 'desarme',
      sku: e.sku, cantidad: e.cantidad, loteId: e.loteId, vencimiento: e.vencimiento ?? null,
      desde: { ubicacion: p.ubicacion, palletId },
      hacia: { ubicacion: destino, palletId: SIN_PALLET },
      lote
    });
  }
  lote.set(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId), {
    estado: 'liberado',
    ubicacion: null,
    unidades: 0,
    desarmadoPor: firma(),
    desarmadoEl: serverTimestamp(),
    tocado: serverTimestamp(),
    ...(Number.isFinite(p.version) ? { version: p.version + 1 } : {})
  }, { merge: true });
  ocuparEn(lote, p.ubicacion, -1);
  await mandarLote(lote, (e) => seAdelantoOtro(e, palletId));
  return lineas.length;
}

/**
 * BORRAR UN PALLET QUE NUNCA DEBIÓ EXISTIR.
 *
 * Es distinto de desarmarlo. Desarmar es un hecho del depósito: la mercadería
 * bajó a una posición y eso queda en el libro. Borrar es admitir que el pallet
 * fue un error de tipeo y nunca hubo tal tarima, así que no tiene que ensuciar
 * la lista para siempre.
 *
 * Por eso sólo se borra el que está vacío. Con mercadería encima habría que
 * hacerla desaparecer, y el stock no desaparece con un botón.
 *
 * El número igual no se reusa: el contador sólo sube. Si P-0007 se borra, el
 * que sigue es el P-0008, porque la etiqueta ya se pudo haber impreso.
 */
export async function borrarPallet(palletId) {
  const p = await traerPallet(palletId);
  const lineas = await loQueTiene(palletId);
  if (lineas.length) {
    throw new Error(`${palletId} tiene mercadería arriba. Bajala o desarmalo: un pallet con carga no se borra, se desarma y queda en el libro.`);
  }
  const lote = writeLote(db);
  ocuparEn(lote, p.ubicacion, -1);
  lote.delete(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId));
  await mandarLote(lote);
}

/** Qué pedido tiene comprometido este pallet, para poder decirlo con nombre. */
async function paraQuePedido(palletId) {
  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'pedidos'),
    where('estado', '==', 'en preparación')
  ));
  for (const d of r.docs) {
    const lineas = await getDocs(collection(db, 'empresas', EMPRESA.id, 'pedidos', d.id, 'lineas'));
    for (const l of lineas.docs) {
      if ((l.data().sugerencias || []).some((s) => s.palletId === palletId)) return d.id;
    }
  }
  return null;
}

/** La tarima se corrige sin tocar nada más: es un dato del pallet, no un hecho del depósito. */
export async function cambiarTarima(palletId, tipoTarima) {
  await updateDoc(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId), {
    tipoTarima: tipoTarima || null, tocado: serverTimestamp()
  });
}

/** Cerrar es decir "esta estiba está terminada". Abrir es rearmarla. */
export async function cerrarPallet(palletId) {
  await updateDoc(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId), {
    estado: 'cerrado', cerradoEl: serverTimestamp(), tocado: serverTimestamp()
  });
}

export async function abrirPallet(palletId) {
  const p = await traerPallet(palletId);
  if (p.estado === 'liberado') throw new Error(`${palletId} está desarmado: no se reabre, se arma uno nuevo.`);
  await updateDoc(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId), {
    estado: 'abierto', cerradoEl: null, tocado: serverTimestamp()
  });
}

// ------------------------------------------------------------------- leer
export async function traerPallet(palletId) {
  const d = await getDoc(doc(db, 'empresas', EMPRESA.id, 'pallets', palletId));
  if (!d.exists()) throw new Error(`No existe el pallet ${palletId}.`);
  return { palletId: d.id, ...d.data() };
}

export async function loQueTiene(palletId) {
  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'existencias'),
    where('palletId', '==', palletId),
    where('cantidad', '>', 0)
  ));
  return r.docs.map((d) => ({ llave: d.id, ...d.data() }));
}

export async function listarPallets({ incluirLiberados = false } = {}) {
  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'pallets'),
    orderBy('numero', 'desc')
  ));
  const todos = r.docs.map((d) => ({ palletId: d.id, ...d.data() }));
  return incluirLiberados ? todos : todos.filter((p) => p.estado !== 'liberado');
}

/** Lo que dice la etiqueta cuando la escanea la cámara del Bro. */
export function direccionDePallet(palletId) {
  return new URL(`terminal.html?p=${encodeURIComponent(palletId)}`, location.href).href;
}
