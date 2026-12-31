// EL MOTOR. Acá se escribe el libro y se mueven las existencias.
//
// Las tres decisiones que lo sostienen, y por qué:
//
// 1. EL STOCK NO SE ESCRIBE, SE DERIVA. Nadie escribe un total: se escribe un
//    movimiento y la existencia se mueve con increment(). Sumar es conmutativo,
//    así que no importa en qué orden lleguen los de los demás, y dos Bros
//    tocando el mismo producto no se pisan. En Bro° había un candado de un solo
//    escritor y con tres Bros el segundo no podía guardar.
//
// 2. EL INCREMENTO FUNCIONA SIN SEÑAL y una transacción no. Firestore encola la
//    escritura en el teléfono y la aplica cuando vuelve la señal. Esta sola
//    decisión es la que hace que la app ande en el fondo del depósito.
//
// 3. NO SE ESPERA AL SERVIDOR PARA DECIR QUE SE GUARDÓ. Apenas la escritura
//    entra en la cola del teléfono ya está guardada, y la pantalla lo muestra.
//    Si se esperara la respuesta del servidor, el Bro sin señal se quedaría
//    mirando un botón girando para siempre. Lo que sí se avisa, fuerte, es si
//    el servidor después la rechaza.

import {
  db, EMPRESA, MODULOS,
  doc, getDoc, getDocs, collection, query, where, orderBy, limit,
  writeLote, increment, serverTimestamp, deleteDoc
} from './nube.js';
import { quienSoy } from './sesion.js';

export const SIN_LOTE = 'SIN-LOTE';
export const SIN_PALLET = 'SIN-PALLET';

export const MOTIVOS_DE_AJUSTE = ['Rotura', 'Faltante', 'Sobrante', 'Error al cargar', 'Mal etiquetado', 'Otro'];

/**
 * Qué hace cada verbo con el stock, y qué le hace falta para estar completo.
 * `exige` es lo que no puede faltar: 'ambos' es un movimiento de un lugar a
 * otro, y 'uno' son los que a veces suman y a veces restan, como el ajuste:
 * si sobró entra por 'hacia' y si faltó sale por 'desde'.
 */
export const TIPOS = {
  recepcion: { suma: true, resta: false, exige: 'hacia', dice: 'Entró' },
  ubicacion: { suma: true, resta: true, exige: 'ambos', dice: 'Se ubicó' },
  traslado: { suma: true, resta: true, exige: 'ambos', dice: 'Se movió' },
  armado: { suma: true, resta: true, exige: 'ambos', dice: 'Se armó' },
  desarme: { suma: true, resta: true, exige: 'uno', dice: 'Se desarmó' },
  picking: { suma: true, resta: true, exige: 'ambos', dice: 'Se preparó' },
  despacho: { suma: false, resta: true, exige: 'desde', dice: 'Salió' },
  ajuste: { suma: true, resta: true, exige: 'uno', dice: 'Se ajustó' },
  conteo: { suma: false, resta: false, exige: 'nada', dice: 'Se contó' }
};

// --------------------------------------------------------------- la llave
/**
 * La existencia es ubicación + pallet + producto + lote, y su llave se arma con
 * las cuatro. La barra se cambia por un guión porque en la base la barra separa
 * carpetas: una posición que se llame "MUELLE 1/2" partiría el documento en dos.
 */
export function llaveDeExistencia({ ubicacion, palletId, sku, loteId }) {
  const limpio = (t) => String(t ?? '').replace(/\//g, '-').trim();
  return [limpio(ubicacion), limpio(palletId || SIN_PALLET), limpio(sku), limpio(loteId || SIN_LOTE)].join('__');
}

/** El lote con el que se guarda, según lo que el cliente use de verdad. */
export function loteDe({ sku, lote, vencimiento }) {
  if (!MODULOS.lotes) return SIN_LOTE;
  if (lote) return `${sku}__${lote}`;
  // Vencimiento sin número de lote: la fecha hace de lote. Es lo que usa casi
  // toda la distribución de alimentos, y el FEFO funciona igual.
  if (vencimiento) return `${sku}__V-${String(vencimiento).replace(/-/g, '')}`;
  return SIN_LOTE;
}

// ---------------------------------------------------------- lo que avisa
const oyentes = [];
/** Para enterarse de que el servidor rechazó algo que el teléfono ya había guardado. */
export function alFallarUnaEscritura(f) { oyentes.push(f); }
const avisarFalla = (e, mov) => oyentes.forEach((f) => f(e, mov));

const mirones = [];
/**
 * Para enterarse de que se hizo un trabajo, apenas se hizo.
 *
 * Es lo que deja que una tarea se cierre sola con el movimiento que la cumple,
 * sin que el motor sepa qué es una tarea. El motor avisa lo que hizo; el que
 * quiera hacer algo con eso, que escuche.
 */
export function alEscribirUnMovimiento(f) { mirones.push(f); }
const avisarTrabajo = (mov) => mirones.forEach((f) => { try { f(mov); } catch { /* el motor no se cae por un mirón */ } });

// ------------------------------------------------------------ el movimiento
/**
 * Escribe un movimiento en el libro y mueve las existencias que toque.
 * No espera al servidor: devuelve apenas quedó guardado en el teléfono.
 *
 * @returns { clave, cuando, promesa } — `promesa` se cumple cuando el servidor
 *          lo confirma, y sirve para las pruebas y para el tablero del admin.
 */
export function registrarMovimiento({
  tipo, sku, cantidad, loteId = SIN_LOTE, desde = null, hacia = null,
  presentacion = null, bultos = null, motivo = null, vencimiento = null, ref = null,
  liberaReserva = false
}) {
  const verbo = TIPOS[tipo];
  if (!verbo) throw new Error(`No existe el movimiento "${tipo}".`);
  if (!sku) throw new Error('Falta el producto.');
  const c = Number(cantidad);
  if (!Number.isFinite(c) || c <= 0) throw new Error('La cantidad tiene que ser mayor que cero.');
  if (tipo === 'ajuste' && !motivo) throw new Error('Un ajuste sin motivo no se guarda: es el único movimiento donde el stock cambia sin que entre ni salga mercadería.');
  if ((verbo.exige === 'ambos' || verbo.exige === 'desde') && !desde) throw new Error('Falta de dónde sale.');
  if ((verbo.exige === 'ambos' || verbo.exige === 'hacia') && !hacia) throw new Error('Falta a dónde va.');
  if (verbo.exige === 'uno' && !desde && !hacia) throw new Error('Falta de dónde sale o a dónde va.');

  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');

  // La clave la genera el teléfono y ES el nombre del documento. Si la señal se
  // corta y el movimiento se sube dos veces, el segundo choca contra el primero
  // y la base lo rechaza, en vez de duplicar el stock.
  const clave = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  const movimiento = {
    tipo,
    sku,
    loteId,
    cantidad: c,
    presentacion,
    bultos,
    desde: desde ? { deposito: EMPRESA.deposito, ubicacion: desde.ubicacion, pallet: desde.palletId || SIN_PALLET } : null,
    hacia: hacia ? { deposito: EMPRESA.deposito, ubicacion: hacia.ubicacion, pallet: hacia.palletId || SIN_PALLET } : null,
    motivo,
    quien: { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null },
    aparato: navigator.userAgent.slice(0, 120),
    cuando: serverTimestamp(),
    ref,
    clave,
    depositoId: EMPRESA.deposito
  };

  const lote = writeLote(db);
  lote.set(doc(db, 'empresas', EMPRESA.id, 'movimientos', clave), movimiento);

  const tocar = (donde, signo) => {
    const llave = llaveDeExistencia({ ...donde, sku, loteId });
    lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', llave), {
      depositoId: EMPRESA.deposito,
      ubicacion: donde.ubicacion,
      palletId: donde.palletId || SIN_PALLET,
      sku,
      loteId,
      cantidad: increment(signo * c),
      vencimiento: vencimiento ?? null,
      estado: 'disponible',
      actualizado: serverTimestamp()
    }, { merge: true });
  };
  if (verbo.resta && desde) tocar(desde, -1);
  if (verbo.suma && hacia) tocar(hacia, +1);

  // SACAR LO RESERVADO Y SOLTAR LA RESERVA ES UN SOLO ACTO. Si fueran dos
  // escrituras, el teléfono que se queda sin señal entre una y la otra deja
  // mercadería comprometida para un pedido que ya se la llevó, y el disponible
  // miente hasta que alguien lo note a mano.
  //
  // Se recibe UNA LISTA, no un sí o un no, porque lo que se saca de una
  // posición no siempre estaba reservado ahí: la plataforma sugirió sacar de
  // dos lados y el Bro sacó todo de uno. Entonces lo que se suelta es la
  // reserva de donde estaba, y el que llama dice de dónde.
  for (const r of (Array.isArray(liberaReserva) ? liberaReserva : [])) {
    if (!r?.cantidad) continue;
    lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', llaveDeExistencia({ ...r, sku, loteId: r.loteId ?? loteId })), {
      reservado: increment(-r.cantidad)
    }, { merge: true });
  }
  if (liberaReserva === true && verbo.resta && desde) {
    lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', llaveDeExistencia({ ...desde, sku, loteId })), {
      reservado: increment(-c)
    }, { merge: true });
  }

  avisarTrabajo(movimiento);

  const promesa = lote.commit().catch((e) => {
    avisarFalla(e, movimiento);
    throw e;
  });

  return { clave, movimiento, promesa };
}

// ------------------------------------------------------------ lo que frena
/**
 * Mirar antes de sacar. Con señal se puede, y entonces se frena de entrada; sin
 * señal se mira contra lo último que el teléfono tenga guardado. Lo que NO se
 * hace nunca es ajustar el stock solo para que cierre.
 */
export async function hayDondeSacar({ ubicacion, palletId, sku, loteId, cantidad }) {
  const llave = llaveDeExistencia({ ubicacion, palletId, sku, loteId });
  const d = await getDoc(doc(db, 'empresas', EMPRESA.id, 'existencias', llave));
  const tiene = d.exists() ? (d.data().cantidad || 0) : 0;
  return { alcanza: tiene >= cantidad, tiene };
}

export async function sacarDeAhi(datos) {
  const { alcanza, tiene } = await hayDondeSacar(datos);
  if (!alcanza) {
    throw new Error(`En ${datos.ubicacion} hay ${tiene} y estás sacando ${datos.cantidad}. Si falta mercadería, se arregla con un ajuste y su motivo, no sacando de más.`);
  }
}

// --------------------------------------------------------------- lo que lee
/**
 * Las existencias en cero NO se borran. Borrar una pide leerla antes, y leer
 * pide señal: el Bro que vacía un hueco en el fondo del depósito no la tiene.
 * Queda en cero, que no molesta a nadie, y se filtra al leer.
 */
export async function existencias({ sku = null, ubicacion = null } = {}) {
  const partes = [collection(db, 'empresas', EMPRESA.id, 'existencias')];
  if (sku) partes.push(where('sku', '==', sku));
  if (ubicacion) partes.push(where('ubicacion', '==', ubicacion));
  partes.push(where('cantidad', '>', 0));
  const r = await getDocs(query(...partes));
  return r.docs.map((d) => ({ llave: d.id, ...d.data() }));
}

/** Lo que hay de cada producto, sumando todas sus posiciones. */
export async function porProducto() {
  const todas = await existencias();
  const mapa = new Map();
  for (const e of todas) {
    const x = mapa.get(e.sku) || { sku: e.sku, cantidad: 0, posiciones: [] };
    x.cantidad += e.cantidad;
    x.posiciones.push(e);
    mapa.set(e.sku, x);
  }
  return [...mapa.values()].sort((a, b) => a.sku.localeCompare(b.sku));
}

/** El libro, de lo más nuevo a lo más viejo. */
export async function libro({ cuantos = 60, sku = null } = {}) {
  const partes = [collection(db, 'empresas', EMPRESA.id, 'movimientos')];
  if (sku) partes.push(where('sku', '==', sku));
  partes.push(orderBy('cuando', 'desc'), limit(cuantos));
  const r = await getDocs(query(...partes));
  return r.docs.map((d) => ({ clave: d.id, ...d.data() }));
}

/**
 * El saldo del libro. Si alguna vez las existencias y el libro no coinciden,
 * MANDA EL LIBRO: las existencias son un resumen para no tener que sumar cinco
 * mil movimientos en cada pantalla, no la verdad.
 */
export async function saldoSegunElLibro() {
  const r = await getDocs(collection(db, 'empresas', EMPRESA.id, 'movimientos'));
  const saldo = new Map();
  const mover = (donde, sku, loteId, delta) => {
    const llave = llaveDeExistencia({ ubicacion: donde.ubicacion, palletId: donde.pallet, sku, loteId });
    saldo.set(llave, (saldo.get(llave) || 0) + delta);
  };
  for (const d of r.docs) {
    const m = d.data();
    const verbo = TIPOS[m.tipo];
    if (!verbo) continue;
    if (verbo.resta && m.desde) mover(m.desde, m.sku, m.loteId, -m.cantidad);
    if (verbo.suma && m.hacia) mover(m.hacia, m.sku, m.loteId, +m.cantidad);
  }
  return saldo;
}

/** Las que quedaron en negativo: no se arreglan solas, se muestran. */
export async function enNegativo() {
  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'existencias'),
    where('cantidad', '<', 0)
  ));
  return r.docs.map((d) => ({ llave: d.id, ...d.data() }));
}

/** Limpieza de las que quedaron en cero. La hace el admin, con señal y a mano. */
export async function limpiarLasVacias() {
  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'existencias'),
    where('cantidad', '==', 0)
  ));
  for (const d of r.docs) await deleteDoc(d.ref);
  return r.docs.length;
}
