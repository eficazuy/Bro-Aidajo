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
import { listarUbicaciones, listarProductos } from './maestros.js';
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

/**
 * LA ESTIBA DEL PEDIDO EN LA ZONA DE SALIDA.
 *
 * Lo que se prepara no se amontona suelto en el muelle: se apila como una
 * estiba identificada con el número del pedido. Sin esto, dos pedidos del
 * mismo producto quedan mezclados en la misma posición, despachar uno se lleva
 * lo del otro, y cuando uno se cancela nadie sabe qué cajas eran de quién.
 *
 * Es el mismo lugar donde el modelo guarda el pallet: en la zona de salida, la
 * unidad de manejo es el pedido.
 */
export const estibaDe = (pedidoId) => String(pedidoId);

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

/**
 * Poner o cambiar una línea.
 *
 * `como` dice qué hacer si el producto YA está en el pedido: 'sumar' le agrega
 * la cantidad, 'reemplazar' la pisa. No hay un valor por defecto a propósito:
 * agregar dos veces el mismo producto reemplazaba la cantidad en silencio, y
 * el que escribió 5 pensando que pedía 15 se entera cuando llega el camión. La
 * pantalla pregunta; el motor exige que le digan.
 */
export async function ponerLinea(pedidoId, { sku, presentacion = null, cantidadPedida, como = null }) {
  const pedido = await traerPedido(pedidoId);
  const yo = quienSoy.cache;
  const { firmado } = exigirQuePuedaEditar(pedido, yo);

  const n = Number(cantidadPedida);
  if (!Number.isFinite(n) || n <= 0) throw new Error('La cantidad tiene que ser mayor que cero.');
  if (!sku) throw new Error('Falta el producto.');

  // EL PRODUCTO TIENE QUE EXISTIR. Antes entraba cualquier texto como código, y
  // "cerveza" quedaba cargado como si fuera un SKU: el Bro después busca un
  // producto que no existe y el pedido no se puede preparar.
  const prod = await getDoc(doc(db, 'empresas', EMPRESA.id, 'productos', sku))
    .then((d) => (d.exists() ? d.data() : null)).catch(() => null);
  if (!prod) throw new Error(`No existe el producto ${sku}. Buscalo por nombre o escaneá su código.`);
  if (prod.activo === false) throw new Error(`${prod.descripcion || sku} está dado de baja: no se puede pedir.`);

  const lineas = await lineasDelPedido(pedidoId);
  const antes = lineas.find((l) => l.lineaId === sku);

  if (antes && (antes.cantidadPedida || 0) > 0 && !como) {
    const e = new Error(`${prod.descripcion || sku} ya está en el pedido, con ${antes.cantidadPedida}. ¿Le sumo ${n} o lo dejo en ${n}?`);
    e.yaEstaba = antes.cantidadPedida;
    throw e;
  }
  const cantidad = (antes && como === 'sumar') ? (antes.cantidadPedida || 0) + n : n;

  // LO QUE EL BRO YA CAMINÓ NO SE BORRA. Esta escritura pisaba
  // `cantidadPreparada`, `sugerencias`, `tomado` y `liberado`: bajar un pedido
  // de 10 a 6 con 4 ya sacados dejaba las 4 perdidas en el muelle y la reserva
  // colgada para siempre. Ahora sólo cambia lo que se pidió, y la reserva se
  // acomoda por la diferencia.
  await setDoc(unaLinea(pedidoId, sku), {
    sku,
    presentacion: presentacion || antes?.presentacion || null,
    cantidadPedida: cantidad,
    ...(antes ? {} : {
      cantidadPreparada: 0, faltante: null, motivoDelFaltante: null,
      sugerencias: [], tomado: [], liberado: {}, precio: null, importe: null
    }),
    orden: antes?.orden ?? lineas.length + 1,
    tocado: serverTimestamp()
  }, { merge: true });

  if (pedido.estado === 'en preparación') await acomodarLaReserva(pedidoId, sku, cantidad);
  await anotarElCambio(pedido, firmado, `cambió la línea de ${sku}`);
}

/**
 * LA RESERVA SIGUE A LO QUE SE PIDIÓ.
 *
 * Cuando una línea en preparación cambia de cantidad, lo reservado que ya no
 * hace falta se suelta en el acto. Se suelta de lo que todavía no se tocó
 * -nunca de lo que el Bro ya sacó-, empezando por el final del recorrido, que
 * es lo que menos duele si después hay que volver a reservar.
 */
async function acomodarLaReserva(pedidoId, sku, cantidadNueva) {
  const l = (await lineasDelPedido(pedidoId)).find((x) => x.lineaId === sku);
  if (!l) return;
  const yaSacado = l.cantidadPreparada || 0;
  const reservaQueHaceFalta = Math.max(0, cantidadNueva - yaSacado);

  const vivas = (l.sugerencias || []).map((sg) => {
    const k = llaveDeExistencia({ ...sg, sku });
    return { ...sg, k, viva: sg.cantidad - ((l.liberado || {})[k] || 0) };
  }).filter((x) => x.viva > 0);

  let sobra = vivas.reduce((a, x) => a + x.viva, 0) - reservaQueHaceFalta;
  if (sobra < 0) return reservarLoQueFalta(pedidoId, sku, -sobra);
  if (sobra === 0) return;

  const lote = writeLote(db);
  const liberado = { ...(l.liberado || {}) };
  for (const x of [...vivas].sort((a, b) => (b.secuencia ?? 0) - (a.secuencia ?? 0))) {
    if (sobra <= 0) break;
    const suelta = Math.min(x.viva, sobra);
    lote.set(doc(db, 'empresas', EMPRESA.id, 'existencias', x.k), { reservado: increment(-suelta) }, { merge: true });
    liberado[x.k] = (liberado[x.k] || 0) + suelta;
    sobra -= suelta;
  }
  lote.update(unaLinea(pedidoId, sku), { liberado, tocado: serverTimestamp() });
  await mandarLote(lote);
}

/** Cuántos días de vida pide la ficha para dejar salir este producto. */
async function diasParaDespachar(sku) {
  if (!MODULOS.lotes) return 0;
  const d = await getDoc(doc(db, 'empresas', EMPRESA.id, 'productos', sku)).catch(() => null);
  return d?.exists() ? (Number(d.data().diasMinimosDespacho) || 0) : 0;
}

/**
 * Si el pedido creció, se aparta la diferencia. Si no, el Bro sale a buscar 12
 * con 5 guardadas a su nombre, y las otras 7 se las puede llevar cualquiera.
 * En transacción, igual que al mandar a preparar: lo hace el encargado.
 */
async function reservarLoQueFalta(pedidoId, sku, cuanto) {
  const [ubicaciones, hay, diasMinimos] = await Promise.all([listarUbicaciones(), existencias({ sku }), diasParaDespachar(sku)]);
  await runTransaction(db, async (t) => {
    const refLinea = unaLinea(pedidoId, sku);
    const d = await t.get(refLinea);
    if (!d.exists()) return;
    const alDia = [];
    for (const e of hay) {
      const ref = doc(db, 'empresas', EMPRESA.id, 'existencias', e.llave);
      const x = await t.get(ref);
      if (x.exists()) alDia.push({ ...e, ...x.data(), llave: e.llave, ref });
    }
    const { sugerencias, falta } = sugerirDe(alDia, { sku, cantidad: cuanto, ubicaciones, diasMinimos });
    const todas = (d.data().sugerencias || []).map((s) => ({ ...s }));
    for (const s of sugerencias) {
      const k = llaveDeExistencia({ ...s, sku });
      const e = alDia.find((x) => x.llave === k);
      if (!e) continue;
      t.set(e.ref, { reservado: (e.reservado || 0) + s.cantidad }, { merge: true });
      // Una posición, un renglón: con dos, lo soltado se descontaba dos veces.
      const ya = todas.find((x) => llaveDeExistencia({ ...x, sku }) === k);
      if (ya) ya.cantidad += s.cantidad; else todas.push(s);
    }
    t.update(refLinea, { sugerencias: todas, faltaDesdeElVamos: falta > 0 ? falta : null, tocado: serverTimestamp() });
  });
}

/**
 * Sacar una línea del pedido.
 *
 * No alcanza con poner la cantidad en cero: hay que soltar lo que tenía
 * reservado -si no, ese stock queda comprometido para siempre y nadie se lo
 * puede prometer a nadie- y pedir que devuelvan a una posición lo que el Bro
 * ya había dejado en la zona de salida.
 */
export async function sacarLinea(pedidoId, sku) {
  const pedido = await traerPedido(pedidoId);
  const { firmado } = exigirQuePuedaEditar(pedido, quienSoy.cache);
  const l = (await lineasDelPedido(pedidoId)).find((x) => x.lineaId === sku);

  await updateDoc(unaLinea(pedidoId, sku), { cantidadPedida: 0, tocado: serverTimestamp() });
  if (pedido.estado === 'en preparación') {
    await acomodarLaReserva(pedidoId, sku, 0);
    if ((l?.cantidadPreparada || 0) > 0) {
      await pedirQueLoGuarden(pedido, [{ sku, cantidad: l.cantidadPreparada }], 'una línea que se sacó del pedido');
    }
  }
  await anotarElCambio(pedido, firmado, `sacó la línea de ${sku}`);
}

/**
 * LO QUE QUEDÓ EN LA SALIDA SIN DUEÑO SE GUARDA, Y ALGUIEN TIENE QUE IR.
 *
 * Una línea que se saca del pedido, o un pedido que se cancela después de
 * preparado, dejan mercadería en la zona de salida que ya no es de nadie: no
 * se ofrece como disponible -de la salida no se vende- y ningún pedido la
 * puede tomar. Sin una tarea, se queda ahí hasta que alguien tropiece.
 *
 * La tarea se cierra sola cuando la mercadería se mueve de verdad, como
 * cualquier otra: la cierra el trabajo, no un tilde.
 */
async function pedirQueLoGuarden(pedido, lineas, porque) {
  if (!MODULOS.tareas) return 0;
  const { mandarTarea } = await import('./tareas.js');
  let puestas = 0;
  for (const l of lineas) {
    if (!(l.cantidad > 0)) continue;
    await mandarTarea({
      tipo: 'mover',
      instruccion: `Guardá ${l.cantidad} de ${l.sku} que quedaron en ${pedido.ubicacionDeSalida}: ${porque} (${pedido.pedidoId}).`,
      ref: { ubicacion: pedido.ubicacionDeSalida, sku: l.sku, palletId: pedido.pedidoId }
    }).catch(() => null);
    puestas++;
  }
  return puestas;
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

  // EL VENCIMIENTO MANDA, Y EL PALLET ENTERO SÓLO DESEMPATA.
  //
  // Estaba al revés: el pallet entero iba primero y se sugirió un lote que
  // vence dentro de un año antes que uno que vence el mes que viene. Llevarse
  // un pallet entero ahorra pasos, sí, pero el lote que quedó atrás se vuelve
  // mercadería vieja en el fondo del rack y termina en la basura, que cuesta
  // mucho más que los pasos que se ahorraron. Entre dos que vencen el mismo
  // día -o cuando no hay fechas-, ahí sí gana el pallet entero, y después el
  // recorrido.
  const esEntero = (e) => e.palletId && e.palletId !== SIN_PALLET
    && (e.cantidad - (e.reservado || 0)) === cantidad;

  const ordenado = [...sirven].sort((a, b) => {
    const porVencimiento = MODULOS.lotes ? vencePrimero(a, b) : 0;
    if (porVencimiento) return porVencimiento;
    if (esEntero(a) !== esEntero(b)) return esEntero(a) ? -1 : 1;
    const sa = dondeEsta(a.ubicacion)?.secuenciaPicking ?? Infinity;
    const sb = dondeEsta(b.ubicacion)?.secuenciaPicking ?? Infinity;
    if (sa !== sb) return sa - sb;
    return String(a.ubicacion).localeCompare(String(b.ubicacion));
  });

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
  // Sólo lo de este pedido: antes se leía el depósito entero, posición por
  // posición, y con miles de huecos eso no termina.
  const skus = [...new Set(lineas.map((l) => l.sku))];
  const hay = (await Promise.all(skus.map((sku) => existencias({ sku })))).flat();
  const dias = new Map(await Promise.all(skus.map(async (sku) => [sku, await diasParaDespachar(sku)])));

  // DOS ENCARGADOS A LA VEZ NO PUEDEN RESERVAR LO MISMO.
  //
  // Esto leía las existencias y después escribía: dos personas tocando el
  // botón al mismo tiempo, un viernes a la tarde, reservaban las dos el mismo
  // pallet y el disponible quedaba prometiendo mercadería que no está. Acá se
  // usa una transacción -que relee cada existencia y reintenta si cambió-, y
  // se puede: esto lo hace el encargado desde la PC, con señal. En el celular
  // del Bro no se usaría nunca, porque una transacción no anda sin red.
  const conRecorrido = [];
  await runTransaction(db, async (t) => {
    conRecorrido.length = 0;
    // Y que nadie lo haya mandado a preparar en el medio: serían dos reservas.
    const fresco = await t.get(cual(id));
    if (!fresco.exists() || fresco.data().estado !== 'confirmado') throw new Error('Este pedido ya lo mandaron a preparar.');
    // Lo que de verdad hay AHORA, releído adentro de la transacción.
    const alDia = [];
    for (const e of hay) {
      const ref = doc(db, 'empresas', EMPRESA.id, 'existencias', e.llave);
      const d = await t.get(ref);
      if (!d.exists()) continue;
      alDia.push({ ...e, ...d.data(), llave: e.llave, ref });
    }

    for (const l of lineas) {
      const { sugerencias, falta } = sugerirDe(alDia, { sku: l.sku, cantidad: l.cantidadPedida, ubicaciones, diasMinimos: dias.get(l.sku) || 0 });
      for (const s of sugerencias) {
        const k = llaveDeExistencia({ ...s, sku: l.sku });
        const e = alDia.find((x) => x.llave === k);
        if (!e) continue;
        t.set(e.ref, { reservado: (e.reservado || 0) + s.cantidad }, { merge: true });
        // Lo que ya se reservó no se le puede ofrecer a la línea siguiente.
        e.reservado = (e.reservado || 0) + s.cantidad;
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
      t.update(unaLinea(id, linea.lineaId), {
        sugerencias,
        // NULL NO ES CERO: mientras nadie fue a buscar, no se sabe si falta.
        faltaDesdeElVamos: falta > 0 ? falta : null,
        orden: i + 1,
        tocado: serverTimestamp()
      });
    });

    t.update(cual(id), {
      estado: 'en preparación',
      asignadoA: asignadoA ?? null,
      ubicacionDeSalida: salida,
      aPreparacionPor: firma(),
      aPreparacionEl: serverTimestamp(),
      tocado: serverTimestamp()
    });
  });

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
  const linea = await getDoc(unaLinea(pedidoId, sku));
  const antes = linea.exists() ? linea.data() : {};
  // Lo que ESTE pedido tiene apartado acá no está ocupado para él.
  const propia = (antes.sugerencias || [])
    .filter((s) => llaveDeExistencia({ ...s, sku }) === llave)
    .reduce((a, s) => a + s.cantidad, 0) - ((antes.liberado || {})[llave] || 0);
  const { puede, porque } = sePuedeVender(existencia, u.exists() ? { codigo: ubicacion, ...u.data() } : null,
    { diasMinimos: await diasParaDespachar(sku), reservaPropia: Math.max(0, propia) });
  if (!puede) throw new Error(`${porque} De ahí no se prepara un pedido, aunque alcance.`);
  // Recién acá, y no antes: que esté bloqueado o vencido es lo más grave, y es
  // lo que tiene que leer el que lo tiene en la mano.
  const leFalta = (antes.cantidadPedida || 0) - (antes.cantidadPreparada || 0);
  if (linea.exists() && n > leFalta) throw new Error(`Al pedido le faltan ${leFalta} de ${sku} y estás sacando ${n}.`);
  if ((existencia.cantidad || 0) < n) {
    throw new Error(`En ${ubicacion} hay ${existencia.cantidad || 0} y estás sacando ${n}. Anotá lo que de verdad sacaste.`);
  }
  const libre = (existencia.cantidad || 0) - (existencia.reservado || 0) + Math.max(0, propia);
  if (libre < n) {
    throw new Error(`En ${ubicacion} hay ${existencia.cantidad}, pero para este pedido quedan ${libre}: el resto está comprometido para otro.`);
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

  // EL STOCK Y EL PEDIDO, EN UN SOLO ACTO. Separados, la base podía rechazar el
  // movimiento y la línea quedaba igual como preparada: el papel decía que
  // estaba en el muelle y la mercadería seguía en el rack.
  const lote = writeLote(db);
  const { clave } = registrarMovimiento({
    lote,
    tipo: 'picking',
    sku,
    cantidad: n,
    loteId,
    // La fecha viaja con la mercadería. Sin esto, lo que se prepara llega a la
    // zona de salida sin vencimiento y el control de salida no puede mirarlo.
    vencimiento: existencia.vencimiento ?? null,
    desde: { ubicacion, palletId },
    hacia: { ubicacion: pedido.ubicacionDeSalida, palletId: estibaDe(pedidoId) },
    ref: { pedidoId },
    liberaReserva: suelta
  });

  lote.update(unaLinea(pedidoId, sku), {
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
  await mandarLote(lote, (err) => (
    /permission|PERMISSION_DENIED|insufficient/i.test(String(err?.message || err))
      ? new Error(`No se pudo sacar ${sku} de ${ubicacion}: alguien tocó esa posición antes, o está contándose. Mirala de nuevo.`)
      : err
  ), { sku });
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
        desde: { ubicacion: pedido.ubicacionDeSalida, palletId: estibaDe(id) },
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
  // LO QUE YA ESTÁ EN LA SALIDA NO DESAPARECE PORQUE SE CANCELE EL PEDIDO.
  //
  // Cancelar soltaba las reservas y nada más, así que lo que el Bro ya había
  // preparado quedaba en el muelle: no se ofrece como disponible -de la zona
  // de salida no se vende- y ningún otro pedido lo puede tomar. Mercadería en
  // el limbo, que aparece recién el día del inventario. Ahora el pedido queda
  // "cancelado, falta guardar" y se manda la tarea de devolverlo a una
  // posición; cuando alguien lo guarda de verdad, la tarea se cierra sola y el
  // pedido deja de tener nada pendiente.
  const enLaSalida = lineas
    .filter((l) => (l.cantidadPreparada || 0) > 0)
    .map((l) => ({ sku: l.sku, cantidad: l.cantidadPreparada }));

  lote.update(cual(id), {
    estado: 'cancelado', motivo: motivo || null,
    faltaGuardar: enLaSalida.length > 0,
    canceladoPor: firma(), canceladoEl: serverTimestamp(), tocado: serverTimestamp()
  });
  await lote.commit();

  if (enLaSalida.length) await pedirQueLoGuarden(pedido, enLaSalida, 'el pedido se canceló');
  return { aGuardar: enLaSalida };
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
  const [ubicaciones, productos] = await Promise.all([listarUbicaciones(), listarProductos()]);
  const dias = new Map(productos.map((p) => [p.sku, MODULOS.lotes ? (Number(p.diasMinimosDespacho) || 0) : 0]));
  const dondeEsta = (u) => ubicaciones.find((x) => x.codigo === u) || null;
  const mapa = new Map();
  for (const e of hay) {
    // Lo que el vendedor ve prometible tiene que ser lo mismo que el depósito
    // puede sacar. Si acá entraba cuarentena o un lote vencido, el vendedor
    // prometía mercadería que después no salía.
    if (!sePuedeVender(e, dondeEsta(e.ubicacion), { diasMinimos: dias.get(e.sku) || 0 }).puede) continue;
    const libre = (e.cantidad || 0) - (e.reservado || 0);
    mapa.set(e.sku, (mapa.get(e.sku) || 0) + Math.max(0, libre));
  }
  return mapa;
}
