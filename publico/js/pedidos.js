// Los pedidos: la salida de la mercadería.
//
// Es el módulo que separa un WMS de un gestor de stock, y va aparte porque se
// le puede entregar a un vendedor sin abrirle el resto del depósito.
//
// TRES REGLAS DE OFICIO lo sostienen, y conviene leerlas antes de tocar nada:
//
// 1. UN PEDIDO SE EDITA LIBREMENTE HASTA QUE ALGUIEN EMPIEZA A CAMINAR EL
//    DEPÓSITO. Después de eso cada cambio es un viaje más de una persona, así
//    que lo autoriza el admin y queda firmado. Si no, el vendedor agrega una
//    línea a las cuatro de la tarde y el Bro se entera con el camión cerrado.
//
// 2. CONFIRMAR NO RESERVA NADA. La reserva se hace al pasar a preparación, y
//    es lo que evita que dos vendedores vendan el mismo pallet un viernes a la
//    tarde: el disponible es cantidad menos reservado, y ése es el único
//    número que ve un vendedor.
//
// 3. LA SUGERENCIA SE PROPONE, NO SE IMPONE. El Bro escanea lo que realmente
//    sacó: el pallet sugerido puede estar atrás de otro, y tiene razón más
//    veces de las que uno cree. Lo que no se acepta nunca es sacar de un lote
//    bloqueado o vencido.

import {
  camino, db, EMPRESA, MODULOS,
  doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, orderBy, limit,
  runTransaction, serverTimestamp, increment, writeLote
} from './nube.js';
import { quienSoy } from './sesion.js';
import { existencias, registrarMovimiento, llaveDeExistencia, sePuedeVender, mandarLote, SIN_PALLET, SIN_LOTE } from './stock.js';
import { listarUbicaciones } from './maestros.js';
import { traerCliente } from './clientes.js';

export const ESTADOS = {
  borrador: 'Borrador',
  confirmado: 'Confirmado',
  'en preparación': 'En preparación',
  preparado: 'Preparado',
  despachado: 'Despachado',
  cancelado: 'Cancelado'
};

/** Hasta acá se edita solo; de acá en adelante alguien ya caminó. */
export const SE_EDITA_SOLO = ['borrador', 'confirmado'];

const firma = () => {
  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');
  return { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null, rol: yo.rol || null };
};

const cuales = () => collection(db, 'empresas', EMPRESA.id, 'pedidos');
const cual = (id) => doc(db, 'empresas', EMPRESA.id, 'pedidos', id);
const lineasDe = (id) => collection(db, 'empresas', EMPRESA.id, 'pedidos', id, 'lineas');
const unaLinea = (id, linea) => doc(db, 'empresas', EMPRESA.id, 'pedidos', id, 'lineas', linea);

async function numeroNuevo() {
  return runTransaction(db, async (t) => {
    const ref = camino.contador('pedidos');
    const d = await t.get(ref);
    const siguiente = (d.exists() ? d.data().ultimo : 0) + 1;
    t.set(ref, { ultimo: siguiente, tocado: serverTimestamp() }, { merge: true });
    return siguiente;
  });
}

export const codigoDePedido = (n) => `PED-${String(n).padStart(5, '0')}`;

// ------------------------------------------------------------------- crear
export async function crearPedido({
  clienteId, direccionEntrega = null, referencia = null,
  fechaEntrega = null, prioridad = 'normal', observacion = null
}) {
  if (!MODULOS.pedidos) throw new Error('El módulo de pedidos está apagado.');
  if (!clienteId) throw new Error('Falta el cliente.');
  // El NOMBRE del cliente queda escrito en el pedido, no sólo su código: un
  // pedido tiene que poder leerse dentro de dos años aunque el cliente ya no
  // esté en la lista, y el nombre del día del pedido es el que vale si la
  // empresa después cambia de razón social.
  const elCliente = await traerCliente(clienteId).catch(() => null);
  if (!direccionEntrega) throw new Error('Falta a cuál de sus direcciones se entrega.');

  const n = await numeroNuevo();
  const id = codigoDePedido(n);
  await setDoc(cual(id), {
    pedidoId: id,
    numero: n,
    depositoId: EMPRESA.deposito,
    clienteId,
    nombreCliente: elCliente?.nombre || null,
    direccionEntrega,
    referencia: referencia || null,
    estado: 'borrador',
    fechaPedido: serverTimestamp(),
    fechaEntrega: fechaEntrega || null,
    prioridad: prioridad === 'urgente' ? 'urgente' : 'normal',
    // UN PEDIDO SABE SI LO CREÓ EL ADMIN O EL VENDEDOR: después, cuando falte
    // algo, la pregunta "¿quién prometió esto?" tiene respuesta.
    creadoPor: firma(),
    asignadoA: null,
    ubicacionDeSalida: null,
    preparadoEl: null,
    despachadoEl: null,
    transporte: null,
    observacion: observacion || null,
    importe: null,
    editadoEnPreparacion: null,
    tocado: serverTimestamp()
  });
  return id;
}

export async function traerPedido(id) {
  const d = await getDoc(cual(id));
  if (!d.exists()) throw new Error('No existe ese pedido.');
  return { pedidoId: d.id, ...d.data() };
}

export async function listarPedidos({ cuantos = 200, vendedorUid = null } = {}) {
  const partes = [cuales()];
  if (vendedorUid) partes.push(where('creadoPor.uid', '==', vendedorUid));
  partes.push(orderBy('numero', 'desc'), limit(cuantos));
  const r = await getDocs(query(...partes));
  return r.docs.map((d) => ({ pedidoId: d.id, ...d.data() }));
}

export async function lineasDelPedido(id) {
  const r = await getDocs(query(lineasDe(id), orderBy('orden')));
  return r.docs.map((d) => ({ lineaId: d.id, ...d.data() }));
}

// ------------------------------------------------------------------ editar
/**
 * Quién puede tocar este pedido, y por qué.
 *
 * Devuelve `{ puede, porque, firmado }`: `firmado` avisa que el cambio se va a
 * anotar, porque ya hay alguien caminando el depósito por este pedido.
 */
export function quienPuedeEditar(pedido, yo) {
  const rol = yo?.rol;
  if (pedido.estado === 'preparado') {
    return { puede: false, porque: 'El pedido ya está preparado. Si cambió, se cancela y se rehace: lo que está armado en el muelle tiene que coincidir con el papel.' };
  }
  if (pedido.estado === 'despachado') {
    return { puede: false, porque: 'El pedido ya salió a la calle. Un pedido despachado no se edita nunca.' };
  }
  if (pedido.estado === 'cancelado') return { puede: false, porque: 'El pedido está cancelado.' };

  if (SE_EDITA_SOLO.includes(pedido.estado)) {
    if (rol === 'admin') return { puede: true, firmado: false };
    if (rol === 'vendedor') {
      if (pedido.creadoPor?.uid === yo.uid) return { puede: true, firmado: false };
      return { puede: false, porque: 'Este pedido es de otro vendedor.' };
    }
    return { puede: false, porque: 'Los pedidos los arman el encargado y los vendedores.' };
  }
  // en preparación
  if (rol === 'admin') return { puede: true, firmado: true };
  return {
    puede: false,
    porque: 'El pedido ya está en preparación: alguien está caminando el depósito con él. De acá en adelante los cambios los hace el encargado, y quedan firmados.'
  };
}

const exigirQuePuedaEditar = (pedido, yo) => {
  const r = quienPuedeEditar(pedido, yo);
  if (!r.puede) throw new Error(r.porque);
  return r;
};

async function anotarElCambio(pedido, firmado, que) {
  if (!firmado) return;
  await updateDoc(cual(pedido.pedidoId), {
    editadoEnPreparacion: { quien: firma(), que, cuando: serverTimestamp() },
    tocado: serverTimestamp()
  });
}

export async function ponerLinea(pedidoId, { sku, presentacion = null, cantidadPedida }) {
  const pedido = await traerPedido(pedidoId);
  const yo = quienSoy.cache;
  const { firmado } = exigirQuePuedaEditar(pedido, yo);

  const n = Number(cantidadPedida);
  if (!Number.isFinite(n) || n <= 0) throw new Error('La cantidad tiene que ser mayor que cero.');
  if (!sku) throw new Error('Falta el producto.');

  const yaHay = (await lineasDelPedido(pedidoId)).length;
  await setDoc(unaLinea(pedidoId, sku), {
    sku,
    presentacion: presentacion || null,
    cantidadPedida: n,
    cantidadPreparada: 0,
    faltante: null,
    motivoDelFaltante: null,
    sugerencias: [],
    tomado: [],
    liberado: {},
    precio: null,
    importe: null,
    orden: yaHay + 1,
    tocado: serverTimestamp()
  }, { merge: true });
  await anotarElCambio(pedido, firmado, `cambió la línea de ${sku}`);
}

export async function sacarLinea(pedidoId, sku) {
  const pedido = await traerPedido(pedidoId);
  const { firmado } = exigirQuePuedaEditar(pedido, quienSoy.cache);
  await updateDoc(unaLinea(pedidoId, sku), { cantidadPedida: 0, tocado: serverTimestamp() });
  await anotarElCambio(pedido, firmado, `sacó la línea de ${sku}`);
}

// --------------------------------------------------------------- confirmar
/**
 * Confirmar es decir "esto es lo que se pidió". NO RESERVA NADA.
 *
 * Lo único que pasa acá, y es importante, es que EL PRECIO SE CONGELA EN LA
 * LÍNEA. Si no, el día que el encargado actualiza la lista, los pedidos de la
 * semana pasada cambian de importe solos y el vendedor queda contestando por
 * un número que nunca dijo.
 */
export async function confirmarPedido(id) {
  const pedido = await traerPedido(id);
  if (pedido.estado !== 'borrador') throw new Error('Sólo se confirma un borrador.');
  exigirQuePuedaEditar(pedido, quienSoy.cache);

  const lineas = (await lineasDelPedido(id)).filter((l) => l.cantidadPedida > 0);
  if (!lineas.length) throw new Error('Un pedido sin líneas no se confirma: no hay nada que preparar.');

  const lote = writeLote(db);
  let total = 0;
  if (MODULOS.precios) {
    const { listarProductos } = await import('./maestros.js');
    const productos = await listarProductos();
    for (const l of lineas) {
      const precio = productos.find((p) => p.sku === l.sku)?.precio ?? null;
      const importe = precio === null ? null : precio * l.cantidadPedida;
      if (importe !== null) total += importe;
      lote.update(unaLinea(id, l.lineaId), { precio, importe, tocado: serverTimestamp() });
    }
  }
  lote.update(cual(id), {
    estado: 'confirmado',
    confirmadoPor: firma(),
    confirmadoEl: serverTimestamp(),
    // El importe es sin IVA, y así está escrito en la pantalla.
    importe: MODULOS.precios ? total : null,
    tocado: serverTimestamp()
  });
  await lote.commit();
  return { lineas: lineas.length, importe: MODULOS.precios ? total : null };
}

// ------------------------------------------------------------- la sugerencia
const vencePrimero = (a, b) => {
  const x = a.vencimiento ? new Date(a.vencimiento.toDate ? a.vencimiento.toDate() : a.vencimiento).getTime() : Infinity;
  const y = b.vencimiento ? new Date(b.vencimiento.toDate ? b.vencimiento.toDate() : b.vencimiento).getTime() : Infinity;
  return x - y;
};

/**
 * De dónde sacar una línea. Tres criterios, EN ESTE ORDEN:
 *
 *   1. FEFO: primero lo que vence antes. Sólo con el módulo de lotes prendido,
 *      porque sin lotes no hay vencimiento que ordenar.
 *   2. PALLET ENTERO ANTES QUE SUELTO: si el pedido se lleva un pallet
 *      completo, se saca completo. Abrir un pallet para sacar dos cajas crea
 *      una posición de picking que nadie pidió y que después hay que contar.
 *   3. SECUENCIA DE RECORRIDO: las líneas se ordenan por `secuenciaPicking`,
 *      así el recorrido es una sola pasada. Sin esto el picking existe pero el
 *      Bro camina el doble.
 *
 * Y NO SE SUGIERE NADA DE LA ZONA DE SALIDA: lo que está en el muelle ya es de
 * otro pedido. Sugerirlo sería mandar a dos personas a buscar lo mismo.
 */
export function sugerirDe(hay, { sku, cantidad, ubicaciones = [], diasMinimos = 0 }) {
  const dondeEsta = (u) => ubicaciones.find((x) => x.codigo === u) || null;

  // La misma pregunta que hace el picking y que hace el disponible del
  // vendedor: `sePuedeVender`. Tres respuestas distintas era lo que dejaba
  // sugerir cuarentena, posiciones bloqueadas y lotes vencidos.
  const sirven = hay
    .filter((e) => e.sku === sku)
    .filter((e) => sePuedeVender(e, dondeEsta(e.ubicacion), { diasMinimos }).puede);

  const enteros = sirven.filter((e) => e.palletId && e.palletId !== SIN_PALLET
    && (e.cantidad - (e.reservado || 0)) === cantidad);
  const resto = sirven.filter((e) => !enteros.includes(e));

  const ordenado = [
    ...enteros,
    ...resto.sort((a, b) => {
      const porVencimiento = MODULOS.lotes ? vencePrimero(a, b) : 0;
      if (porVencimiento) return porVencimiento;
      const sa = dondeEsta(a.ubicacion)?.secuenciaPicking ?? Infinity;
      const sb = dondeEsta(b.ubicacion)?.secuenciaPicking ?? Infinity;
      if (sa !== sb) return sa - sb;
      return String(a.ubicacion).localeCompare(String(b.ubicacion));
    })
  ];

  const sugerencias = [];
  let falta = cantidad;
  for (const e of ordenado) {
    if (falta <= 0) break;
    const libre = (e.cantidad || 0) - (e.reservado || 0);
    const toma = Math.min(libre, falta);
    sugerencias.push({
      ubicacion: e.ubicacion, palletId: e.palletId || SIN_PALLET,
      loteId: e.loteId || SIN_LOTE, cantidad: toma,
      vencimiento: e.vencimiento ?? null,
      secuencia: dondeEsta(e.ubicacion)?.secuenciaPicking ?? null
    });
    falta -= toma;
  }
  return { sugerencias, falta };
}

// ------------------------------------------------- pasar a preparación
/**
 * Acá es donde SE RESERVA, y no antes: el stock queda comprometido recién
 * cuando alguien va a ir a buscarlo. También se eligen las posiciones y se
 * ordena el recorrido, así que a partir de acá el pedido es un camino.
 */
export async function aPreparacion(id, { asignadoA = null, ubicacionDeSalida = null } = {}) {
  const pedido = await traerPedido(id);
  if (pedido.estado !== 'confirmado') throw new Error('A preparación pasa un pedido confirmado.');

  const ubicaciones = await listarUbicaciones();
  const salida = ubicacionDeSalida
    || ubicaciones.find((u) => String(u.tipo || '').toLowerCase() === 'muelle')?.codigo;
  if (!salida) {
    throw new Error('No hay ninguna posición de tipo muelle para dejar lo preparado. Creala en el maestro de posiciones: lo que se prepara tiene que quedar en algún lado.');
  }

  const lineas = (await lineasDelPedido(id)).filter((l) => l.cantidadPedida > 0);
  const hay = await existencias();

  // La reserva se escribe en la misma tanda que las sugerencias: o queda todo
  // o no queda nada. Reservar sin anotar de dónde deja stock comprometido que
  // nadie sabe para qué.
  const lote = writeLote(db);
  const conRecorrido = [];
  for (const l of lineas) {
    const { sugerencias, falta } = sugerirDe(hay, { sku: l.sku, cantidad: l.cantidadPedida, ubicaciones });
    for (const s of sugerencias) {
      lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', llaveDeExistencia({ ...s, sku: l.sku })), {
        reservado: increment(s.cantidad)
      }, { merge: true });
      // Lo que ya se reservó no se le puede ofrecer a la línea siguiente.
      const e = hay.find((x) => x.ubicacion === s.ubicacion && x.sku === l.sku
        && (x.palletId || SIN_PALLET) === s.palletId && (x.loteId || SIN_LOTE) === s.loteId);
      if (e) e.reservado = (e.reservado || 0) + s.cantidad;
    }
    conRecorrido.push({ linea: l, sugerencias, falta });
  }

  // Las líneas se ordenan por el recorrido: una sola pasada por el depósito.
  conRecorrido.sort((a, b) => {
    const sa = a.sugerencias[0]?.secuencia ?? Infinity;
    const sb = b.sugerencias[0]?.secuencia ?? Infinity;
    return sa - sb;
  });
  conRecorrido.forEach(({ linea, sugerencias, falta }, i) => {
    lote.update(unaLinea(id, linea.lineaId), {
      sugerencias,
      // NULL NO ES CERO: mientras nadie fue a buscar, no se sabe si falta.
      faltaDesdeElVamos: falta > 0 ? falta : null,
      orden: i + 1,
      tocado: serverTimestamp()
    });
  });

  lote.update(cual(id), {
    estado: 'en preparación',
    asignadoA: asignadoA ?? null,
    ubicacionDeSalida: salida,
    aPreparacionPor: firma(),
    aPreparacionEl: serverTimestamp(),
    tocado: serverTimestamp()
  });
  await lote.commit();

  return {
    lineas: conRecorrido.length,
    sinStock: conRecorrido.filter((x) => x.falta > 0).map((x) => ({ sku: x.linea.sku, falta: x.falta }))
  };
}

// ------------------------------------------------------------- la preparación
/**
 * Lo que el Bro sacó de verdad. Se escribe el movimiento de picking (de la
 * posición a la zona de salida) y se libera la reserva de esa posición EN LA
 * MISMA TANDA, porque sacar lo reservado y soltar la reserva son un solo acto.
 */
export async function tomarDeLaLinea(pedidoId, sku, { ubicacion, palletId = SIN_PALLET, loteId = SIN_LOTE, cantidad }) {
  const pedido = await traerPedido(pedidoId);
  if (pedido.estado !== 'en preparación') throw new Error('Este pedido no está en preparación.');

  const n = Number(cantidad);
  if (!Number.isFinite(n) || n <= 0) throw new Error('La cantidad tiene que ser mayor que cero.');

  // Lo único que no se acepta nunca: sacar de algo que no se puede vender. La
  // pregunta es la misma que hace la sugerencia, para que no pase que la
  // plataforma sugiera una posición y después no la acepte, ni al revés.
  const llave = llaveDeExistencia({ ubicacion, palletId, sku, loteId });
  const e = await getDoc(doc(db, 'empresas', EMPRESA.id, 'existencias', llave));
  if (!e.exists()) throw new Error(`En ${ubicacion} no hay nada de ${sku} con ese lote. Fijate la etiqueta.`);
  const u = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', ubicacion));
  const existencia = e.data();
  const { puede, porque } = sePuedeVender(existencia, u.exists() ? { codigo: ubicacion, ...u.data() } : null);
  if (!puede) throw new Error(`${porque} De ahí no se prepara un pedido, aunque alcance.`);
  if ((existencia.cantidad || 0) < n) {
    throw new Error(`En ${ubicacion} hay ${existencia.cantidad || 0} y estás sacando ${n}. Anotá lo que de verdad sacaste.`);
  }

  // DE DÓNDE SE SUELTA LA RESERVA. Lo que el Bro saca no siempre estaba
  // reservado donde lo sacó: la plataforma sugirió dos posiciones y él sacó
  // todo de una, porque la otra estaba atrás de un pallet. Entonces se suelta
  // primero la de esa posición y el resto se va descontando de las demás que
  // este pedido tenía reservadas, en el orden del recorrido.
  //
  // Sin esto, soltar a ciegas la cantidad que sacó deja la reserva EN
  // NEGATIVO, y una reserva negativa infla el disponible: el vendedor termina
  // prometiendo mercadería que no está. Lo encontró el banco de pruebas.
  const linea = await getDoc(unaLinea(pedidoId, sku));
  const antes = linea.exists() ? linea.data() : {};
  const yaLiberado = { ...(antes.liberado || {}) };
  const deAca = llaveDeExistencia({ ubicacion, palletId, sku, loteId });
  const enOrden = [
    ...(antes.sugerencias || []).filter((s) => llaveDeExistencia({ ...s, sku }) === deAca),
    ...(antes.sugerencias || []).filter((s) => llaveDeExistencia({ ...s, sku }) !== deAca)
  ];
  const suelta = [];
  let porSoltar = n;
  for (const s of enOrden) {
    if (porSoltar <= 0) break;
    const k = llaveDeExistencia({ ...s, sku });
    const queda = s.cantidad - (yaLiberado[k] || 0);
    if (queda <= 0) continue;
    const cuanto = Math.min(queda, porSoltar);
    suelta.push({ ubicacion: s.ubicacion, palletId: s.palletId, loteId: s.loteId, cantidad: cuanto });
    yaLiberado[k] = (yaLiberado[k] || 0) + cuanto;
    porSoltar -= cuanto;
  }

  const { clave } = registrarMovimiento({
    tipo: 'picking',
    sku,
    cantidad: n,
    loteId,
    // La fecha viaja con la mercadería. Sin esto, lo que se prepara llega a la
    // zona de salida sin vencimiento y el control de salida no puede mirarlo.
    vencimiento: existencia.vencimiento ?? null,
    desde: { ubicacion, palletId },
    hacia: { ubicacion: pedido.ubicacionDeSalida, palletId: SIN_PALLET },
    ref: { pedidoId },
    liberaReserva: suelta
  });

  await updateDoc(unaLinea(pedidoId, sku), {
    liberado: yaLiberado,
    // Se anota lo que sacó, no lo que se le sugirió. Si el lote no es el
    // sugerido se acepta y queda anotado, en vez de discutirle a alguien que
    // está mirando el rack y tiene el pallet sugerido atrás de otro.
    tomado: [...(antes.tomado || []), {
      ubicacion, palletId, loteId, cantidad: n, movimiento: clave, quien: firma(),
      // La fecha de lo que de verdad se sacó, para que el despacho y el remito
      // la lleven sin tener que ir a buscarla a una existencia que ya cambió.
      vencimiento: existencia.vencimiento ?? null
    }],
    cantidadPreparada: increment(n),
    tocado: serverTimestamp()
  });
  return clave;
}

/**
 * Terminar de preparar. Lo que quedó reservado y no se tomó SE LIBERA ACÁ: si
 * no, el disponible queda mintiendo para siempre por un pedido que ya está en
 * el muelle.
 */
export async function terminarPreparacion(id, { motivoDelFaltante = null } = {}) {
  const pedido = await traerPedido(id);
  if (pedido.estado !== 'en preparación') throw new Error('Este pedido no está en preparación.');

  const lineas = (await lineasDelPedido(id)).filter((l) => l.cantidadPedida > 0);
  const lote = writeLote(db);

  for (const l of lineas) {
    // Lo que sobra es lo que este pedido reservó y TODAVÍA NO SOLTÓ: se mira
    // lo ya liberado, no lo tomado, porque el Bro pudo sacar de otra posición
    // y la reserva de ésta ya se fue descontando ahí.
    for (const s of l.sugerencias || []) {
      const k = llaveDeExistencia({ ...s, sku: l.sku });
      const sobra = s.cantidad - ((l.liberado || {})[k] || 0);
      if (sobra > 0) {
        lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', k), { reservado: increment(-sobra) }, { merge: true });
      }
    }
    const falta = l.cantidadPedida - (l.cantidadPreparada || 0);
    lote.update(unaLinea(id, l.lineaId), {
      faltante: falta > 0 ? falta : null,
      motivoDelFaltante: falta > 0 ? (motivoDelFaltante || 'no había') : null,
      tocado: serverTimestamp()
    });
  }

  const faltaAlgo = lineas.some((l) => l.cantidadPedida - (l.cantidadPreparada || 0) > 0);
  lote.update(cual(id), {
    estado: 'preparado',
    preparadoPor: firma(),
    preparadoEl: serverTimestamp(),
    completo: !faltaAlgo,
    tocado: serverTimestamp()
  });
  await lote.commit();
  return { completo: !faltaAlgo };
}

// ---------------------------------------------------------------- despachar
/** Sale a la calle. Lo que sale es lo que se preparó, no lo que se pidió. */
export async function despachar(id, { transporte = null } = {}) {
  const pedido = await traerPedido(id);
  if (pedido.estado !== 'preparado') throw new Error('Se despacha un pedido preparado.');

  const lineas = (await lineasDelPedido(id)).filter((l) => (l.cantidadPreparada || 0) > 0);
  if (!lineas.length) throw new Error('No hay nada preparado para despachar.');

  // UN PEDIDO SALE UNA SOLA VEZ. El camión se va una vez, así que el despacho
  // es un solo acto: los movimientos y el cambio de estado van en la misma
  // tanda, y cada movimiento lleva su nombre ya escrito -DESP-PE-0007-CER-473
  // más el lote-. Si la red estaba mala y el encargado tocó dos veces, el
  // segundo choca contra el primero y no sale nada de más.
  const lote = writeLote(db);
  for (const l of lineas) {
    // Sale de la zona de salida, que es donde el Bro lo dejó. El lote se
    // mantiene por línea tomada, para que la trazabilidad llegue hasta el
    // cliente: el día del retiro de un producto, esto es lo que se pregunta.
    const porLote = new Map();
    for (const t of l.tomado || []) porLote.set(t.loteId || SIN_LOTE, (porLote.get(t.loteId || SIN_LOTE) || 0) + t.cantidad);
    if (!porLote.size) porLote.set(SIN_LOTE, l.cantidadPreparada);
    const fechaDe = new Map((l.tomado || []).filter((t) => t.vencimiento).map((t) => [t.loteId || SIN_LOTE, t.vencimiento]));
    for (const [loteId, cantidad] of porLote) {
      registrarMovimiento({
        tipo: 'despacho',
        sku: l.sku,
        cantidad,
        loteId,
        vencimiento: fechaDe.get(loteId) || null,
        desde: { ubicacion: pedido.ubicacionDeSalida, palletId: SIN_PALLET },
        motivo: null,
        ref: { pedidoId: id, clienteId: pedido.clienteId },
        clave: `DESP-${id}-${l.sku}-${loteId}`.replaceAll('/', '-').slice(0, 1400),
        lote
      });
    }
  }

  lote.update(cual(id), {
    estado: 'despachado',
    transporte: transporte || null,
    despachadoPor: firma(),
    despachadoEl: serverTimestamp(),
    tocado: serverTimestamp()
  });
  await mandarLote(lote, (e) => (
    /permission|PERMISSION_DENIED|already exists|insufficient/i.test(String(e?.message || e))
      ? new Error('Este pedido ya se despachó. No salió dos veces.')
      : e
  ));
  return { lineas: lineas.length };
}

/** Cancelar libera todo lo que este pedido tenga reservado. */
export async function cancelarPedido(id, { motivo = null } = {}) {
  const pedido = await traerPedido(id);
  if (pedido.estado === 'despachado') throw new Error('Un pedido despachado no se cancela: ya salió a la calle.');

  const lineas = await lineasDelPedido(id);
  const lote = writeLote(db);
  if (pedido.estado === 'en preparación') {
    for (const l of lineas) {
      for (const s of l.sugerencias || []) {
        const k = llaveDeExistencia({ ...s, sku: l.sku });
        const sobra = s.cantidad - ((l.liberado || {})[k] || 0);
        if (sobra > 0) lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', k), { reservado: increment(-sobra) }, { merge: true });
      }
    }
  }
  lote.update(cual(id), {
    estado: 'cancelado', motivo: motivo || null,
    canceladoPor: firma(), canceladoEl: serverTimestamp(), tocado: serverTimestamp()
  });
  await lote.commit();
}

// ------------------------------------------------------------- el disponible
/**
 * EL ÚNICO NÚMERO QUE VE UN VENDEDOR. Nunca el total.
 *
 * Un vendedor que ve el inventario completo termina prometiendo mercadería que
 * está bloqueada o comprometida. Mostrarle sólo el disponible no es
 * desconfianza: es lo que hace que su promesa se pueda cumplir.
 */
export async function disponiblePorProducto() {
  const hay = await existencias();
  const ubicaciones = await listarUbicaciones();
  const dondeEsta = (u) => ubicaciones.find((x) => x.codigo === u) || null;
  const mapa = new Map();
  for (const e of hay) {
    // Lo que el vendedor ve prometible tiene que ser lo mismo que el depósito
    // puede sacar. Si acá entraba cuarentena o un lote vencido, el vendedor
    // prometía mercadería que después no salía.
    if (!sePuedeVender(e, dondeEsta(e.ubicacion)).puede) continue;
    const libre = (e.cantidad || 0) - (e.reservado || 0);
    mapa.set(e.sku, (mapa.get(e.sku) || 0) + Math.max(0, libre));
  }
  return mapa;
}
