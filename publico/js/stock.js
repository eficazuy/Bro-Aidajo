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
/**
 * Lo que la ficha del producto exige de cada movimiento suyo.
 *
 * Sin producto no dice nada: hay caminos donde la ficha no está a mano -una
 * tanda armada desde el libro, un ajuste de inventario-, y frenar ahí sería
 * frenar trabajo por un dato que nadie tiene.
 */
export function exigirLoteSiLoLleva(producto, { loteId, vencimiento }) {
  if (!producto) return;
  if (producto.controlaLote && (!loteId || loteId === SIN_LOTE)) {
    throw new Error(`${producto.descripcion || producto.sku} lleva lote: anotá cuál, que está escrito en la caja.`);
  }
  if (producto.controlaVencimiento && !vencimiento) {
    throw new Error(`${producto.descripcion || producto.sku} lleva vencimiento: anotá la fecha que dice el envase.`);
  }
}

export function registrarMovimiento({
  tipo, sku, cantidad, loteId = SIN_LOTE, desde = null, hacia = null,
  presentacion = null, bultos = null, motivo = null, vencimiento = null, ref = null,
  liberaReserva = false, clave: claveDada = null, lote: loteDeAfuera = null,
  producto = null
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

  // SI LA FICHA DICE QUE LLEVA LOTE, SE PIDE EL LOTE.
  //
  // Estaba marcado en el producto y no lo exigía nadie: la mercadería entraba
  // como SIN-LOTE y el día que hay que retirar un lote del mercado no hay a
  // quién avisarle. Se mira acá, en el motor, porque el mismo movimiento entra
  // desde la PC, desde el celular y desde una planilla.
  //
  // El motor no va a buscar la ficha -eso pide señal, y esto tiene que andar
  // en el fondo del depósito-: la recibe de quien ya la tiene en la mano.
  exigirLoteSiLoLleva(producto, { loteId, vencimiento });

  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');

  // La clave la genera el teléfono y ES el nombre del documento. Si la señal se
  // corta y el movimiento se sube dos veces, el segundo choca contra el primero
  // y la base lo rechaza, en vez de duplicar el stock.
  //
  // CUANDO EL HECHO ES ÚNICO, LA CLAVE TAMBIÉN. Despachar el pedido PE-0007 o
  // ingresar la carga I-0001 pasa UNA sola vez, así que esos movimientos
  // llegan con su nombre ya escrito -DESP-PE-0007-CER-473-LOTE o
  // ING-I-0001-CER-473- y el segundo toque choca contra el primero en la base,
  // que no deja pisar un movimiento. Con una clave al azar, dos toques eran
  // dos movimientos y la mercadería entraba dos veces.
  const clave = claveDada || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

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
    // El vencimiento del lote que se movió. Va en el movimiento y no sólo en la
    // existencia porque el libro tiene que poder contestar, dentro de dos años,
    // con qué fecha salió cada lote: la existencia de hoy ya no lo sabe.
    vencimiento: vencimiento ?? null,
    depositoId: EMPRESA.deposito
  };

  // El lote de escritura puede venir de afuera: así MOVER UN PALLET ENTERO es
  // un solo acto -todos sus movimientos, sus existencias, el pallet y la
  // ocupación de las dos posiciones-, y no una fila de escrituras sueltas que
  // se pueden cortar por la mitad.
  const lote = loteDeAfuera || writeLote(db);
  lote.set(doc(db, 'empresas', EMPRESA.id, 'movimientos', clave), movimiento);

  const tocar = (donde, signo) => {
    const llave = llaveDeExistencia({ ...donde, sku, loteId });
    const campos = {
      depositoId: EMPRESA.deposito,
      ubicacion: donde.ubicacion,
      palletId: donde.palletId || SIN_PALLET,
      sku,
      loteId,
      cantidad: increment(signo * c),
      actualizado: serverTimestamp()
    };
    // LO QUE NO SE DIJO, NO SE ESCRIBE.
    //
    // Antes cada movimiento escribía `vencimiento: null` y `estado:
    // 'disponible'`, vinieran o no. Entonces sacar 10 de un lote de 100 con
    // fecha le borraba la fecha a las 90 que quedaban, y ese lote se iba al
    // final de la fila del FEFO: se vendía primero el que vence después, que
    // es exactamente lo contrario de para lo que existe el FEFO. Y un lote
    // bloqueado a mano se destrababa solo porque alguien le sacó una unidad.
    if (vencimiento !== null && vencimiento !== undefined) campos.vencimiento = vencimiento;
    lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', llave), campos, { merge: true });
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

  // Si el lote vino de afuera, el que lo armó decide cuándo se manda: lo suyo
  // es un solo acto y no una escritura por línea.
  if (loteDeAfuera) return { clave, movimiento, promesa: null };

  const promesa = lote.commit().catch((e) => {
    avisarFalla(e, movimiento);
    throw e;
  });

  return { clave, movimiento, promesa };
}

/**
 * MANDAR UNA TANDA SIN DEJAR A NADIE ESPERANDO.
 *
 * Con señal se espera la respuesta, porque así el error -"alguien lo movió
 * antes que vos"- se puede mostrar en el momento, que es cuando sirve. SIN
 * SEÑAL NO SE ESPERA NADA: la escritura ya quedó aplicada en el teléfono y
 * Firestore la manda cuando vuelva la red. Esperarla dejaría al Bro mirando
 * una pantalla trabada en el fondo del depósito, que es justo lo que este
 * proyecto no hace.
 */
export async function mandarLote(lote, traducir = (e) => e) {
  const promesa = lote.commit().catch((e) => { throw traducir(e); });
  const hayRed = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (hayRed) await promesa;
  else promesa.catch(() => { /* el aviso de falla ya lo da el motor */ });
  return { promesa };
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
  // NO ES LO MISMO "ACÁ NO HAY NADA" QUE "NO PUDE MIRAR".
  //
  // Sin señal -o en los primeros segundos después de abrir la pantalla, que es
  // lo mismo- el teléfono contesta con lo que tiene guardado. Si de esa
  // posición no tiene nada guardado, la respuesta honesta no es "hay 0": es
  // que no se sabe. Decirle "hay 0" al Bro que está parado frente al rack
  // mirando la mercadería es mentirle, y encima lo deja sin poder trabajar.
  //
  // Cuando no se pudo mirar se lo deja seguir: el movimiento queda en el libro
  // firmado por él, y el libro es el que manda. Cuando sí se pudo mirar, se
  // frena de entrada.
  const miro = d.exists() || !d.metadata?.fromCache;
  // LO RESERVADO NO ES DE QUIEN PASE. Está comprometido para un pedido que
  // alguien ya salió a preparar: moverlo de lugar deja al pedido apuntando a
  // una posición vacía. Se puede mover lo libre, no lo reservado. El picking
  // es la excepción y por eso no pregunta por acá: justamente va a buscar lo
  // que está reservado.
  const reservado = d.exists() ? (d.data().reservado || 0) : 0;
  return { alcanza: tiene >= cantidad, tiene, miro, reservado, libre: Math.max(0, tiene - reservado) };
}

/**
 * ¿ESTO SE PUEDE VENDER? UNA SOLA RESPUESTA, EN UN SOLO LUGAR.
 *
 * Antes cada pantalla tenía la suya, y ninguna era igual: la sugerencia miraba
 * sólo el estado, el picking miraba el estado y la cantidad, y el disponible
 * del vendedor miraba otra cosa. Así es como se sugirió preparar un lote
 * vencido en 2020 guardado en cuarentena. Ahora preguntan todos lo mismo acá.
 *
 * Qué frena, y por qué:
 * - El estado del lote. Bloqueado o en revisión no se vende, aunque alcance.
 * - La fecha. Un lote vencido no sale, y tampoco uno al que le quedan menos
 *   días de los que la empresa exige para despachar: llega al cliente vencido
 *   o casi, y eso vuelve como devolución.
 * - Dónde está. Cuarentena no se vende: por algo está ahí. Una posición
 *   bloqueada tampoco se toca. Y la zona de salida ya es mercadería preparada
 *   para otro pedido: sacar de ahí es robarle a un pedido para armar otro.
 * - Que quede algo libre después de lo reservado.
 *
 * `ubicacion` es el documento de la posición, no su nombre. Si no se pasa, no
 * se inventa nada: se contesta por lo que sí se sabe.
 */
export function sePuedeVender(e, ubicacion = null, { diasMinimos = 0, hoy = new Date() } = {}) {
  if (!e) return { puede: false, porque: 'No existe esa mercadería.' };
  if ((e.cantidad || 0) - (e.reservado || 0) <= 0) return { puede: false, porque: 'No queda nada libre: está todo reservado.' };
  if (e.estado && e.estado !== 'disponible') return { puede: false, porque: `Está ${e.estado}.` };

  if (e.vencimiento) {
    const vence = new Date(`${String(e.vencimiento).slice(0, 10)}T00:00:00`);
    const dias = Math.floor((vence - hoy) / 86400000);
    if (dias < 0) return { puede: false, porque: `Venció el ${String(e.vencimiento).slice(0, 10)}.` };
    if (diasMinimos && dias < diasMinimos) {
      return { puede: false, porque: `Le quedan ${dias} días y para despachar se piden ${diasMinimos}.` };
    }
  }

  if (ubicacion) {
    if (ubicacion.estado === 'bloqueada') return { puede: false, porque: `${ubicacion.codigo} está bloqueada.` };
    if (ubicacion.tipo === 'cuarentena') return { puede: false, porque: `${ubicacion.codigo} es cuarentena: por algo está ahí.` };
    if (ubicacion.tipo === 'muelle') return { puede: false, porque: `${ubicacion.codigo} es zona de salida: eso ya está preparado.` };
  }
  return { puede: true, porque: null };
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

/**
 * LAS QUE PERDIERON LA FECHA. Sólo las lista: no toca ni una.
 *
 * Mientras cada movimiento escribía `vencimiento: null` aunque no se lo
 * hubieran dado, preparar una parte de un lote le borraba la fecha al resto.
 * Esas existencias quedaron con lote y sin vencimiento, y el FEFO las manda al
 * final de la fila. Acá se las encuentra para poder mirarlas de a una y
 * decidir qué fecha tenían, que es un dato del papel del proveedor, no algo
 * que la plataforma pueda adivinar sola.
 *
 * Lo que sigue a esto NO es una corrección automática. Es una lista para
 * mirar, y después un ajuste firmado por una persona, si corresponde.
 */
export async function lasQuePerdieronLaFecha() {
  const todas = await existencias();
  const conLote = todas.filter((e) => e.loteId && e.loteId !== SIN_LOTE && !e.vencimiento);
  // Qué fecha tuvo ese lote la última vez que alguien la dijo, según el libro.
  const movs = await getDocs(query(collection(db, 'empresas', EMPRESA.id, 'movimientos'), orderBy('cuando', 'desc')));
  const ultimaFecha = new Map();
  for (const d of movs.docs) {
    const m = d.data();
    if (m.vencimiento && m.loteId && !ultimaFecha.has(m.loteId)) ultimaFecha.set(m.loteId, m.vencimiento);
  }
  return conLote.map((e) => ({
    ...e,
    fechaQueDiceElLibro: ultimaFecha.get(e.loteId) || null
  }));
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
