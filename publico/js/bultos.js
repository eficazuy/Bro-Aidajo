// LOS BULTOS: lo que de verdad sale del depósito.
//
// Del depósito no sale mercadería: salen cajas cerradas, con una etiqueta y un
// número. Hasta acá, lo preparado quedaba en la zona de salida como mercadería
// suelta, y eso deja tres preguntas sin respuesta el día que hay un reclamo:
// cuántas cajas se le dieron al chofer, qué había adentro de cada una, y quién
// dijo que el camión podía irse.
//
// El número del bulto no es burocracia. Es lo que permite que el chofer firme
// "recibí cuatro bultos", que el cliente reclame "me falta el bulto 3", y que
// alguien pueda contestar qué había adentro de ese bulto sin abrir nada.
//
// Cuatro cosas que este módulo NO hace, cada una por su motivo:
//
// - NO OBLIGA A EMBALAR. Hay pedidos que salen sueltos y empresas que no
//   embalan nunca. Es un módulo, y un módulo apagado no existe.
// - NO PIDE EL PESO A MANO. Lo calcula con el peso de la ficha y lo deja
//   corregir. Pedirlo bulto por bulto es garantizar que nadie lo cargue.
// - NO FRENA LA SALIDA por un bulto que falta. Avisa fuerte y anota quién
//   decidió que saliera igual. Frenar un camión desde una pantalla es la forma
//   más rápida de que el depósito deje de usar la plataforma.
// - NO TOCA EL STOCK. El bulto dice cómo está empaquetado lo que ya se preparó;
//   la mercadería sale del depósito cuando se despacha el pedido, como siempre.
//   Si el bulto moviera stock, habría dos verdades sobre la misma caja.

import {
  db, EMPRESA, MODULOS, camino, collection, doc, getDoc, getDocs, query, where, orderBy,
  setDoc, updateDoc, runTransaction, serverTimestamp, writeLote
} from './nube.js';
import { quienSoy } from './sesion.js';
import { traerPedido, lineasDelPedido } from './pedidos.js';
import { listarProductos } from './maestros.js';

export const ESTADOS_DEL_BULTO = {
  armado: 'Armado',
  salido: 'Salió',
  anulado: 'Anulado'
};

export const codigoDeBulto = (n) => `B-${String(n).padStart(4, '0')}`;

const cuales = () => collection(db, 'empresas', EMPRESA.id, 'bultos');
const cual = (id) => doc(db, 'empresas', EMPRESA.id, 'bultos', id);

const firma = () => {
  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');
  return { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null };
};

const apagado = () => !MODULOS.packing;
const exigirModulo = () => {
  if (apagado()) throw new Error('El módulo de bultos no está habilitado en esta instalación.');
};

/**
 * El número NO SE REUSA, igual que el del pallet y el del Bro.
 *
 * Si B-0007 se anula y el siguiente volviera a ser B-0007, la etiqueta vieja
 * —que ya se imprimió y puede estar pegada en una caja— pasaría a nombrar otra
 * cosa. El contador sólo sube.
 */
async function numeroNuevo() {
  return runTransaction(db, async (t) => {
    const ref = camino.contador('bultos');
    const d = await t.get(ref);
    const siguiente = (d.exists() ? d.data().ultimo : 0) + 1;
    t.set(ref, { ultimo: siguiente, tocado: serverTimestamp() }, { merge: true });
    return siguiente;
  });
}

/**
 * ARMAR LOS BULTOS DE UN PEDIDO.
 *
 * Se le pasa cómo quedó repartido: una lista de bultos, y adentro de cada uno
 * qué líneas y cuánto. El caso simple —todo el pedido en una caja— entra como
 * un solo bulto con todo adentro, que es lo que hace la pantalla de un toque.
 *
 * Se arma sobre lo PREPARADO, no sobre lo pedido. Lo que no se encontró no está
 * en ninguna caja, y meterlo en la etiqueta es escribirle al cliente que le
 * mandaron algo que no salió.
 */
export async function armarBultos(pedidoId, reparto, { transporte = null } = {}) {
  exigirModulo();
  const pedido = await traerPedido(pedidoId);
  if (!pedido) throw new Error(`No existe el pedido ${pedidoId}.`);
  if (pedido.estado !== 'preparado' && pedido.estado !== 'en preparación') {
    throw new Error(`El pedido está ${pedido.estado}: los bultos se arman cuando la mercadería ya está juntada.`);
  }

  const lineas = (await lineasDelPedido(pedidoId)).filter((l) => (l.cantidadPreparada || 0) > 0);
  if (!lineas.length) throw new Error('No hay nada preparado: no hay qué embalar todavía.');

  const preparado = new Map(lineas.map((l) => [l.sku, l.cantidadPreparada || 0]));

  // Lo que ya está en una caja de un bulto anterior no se vuelve a embalar: si
  // no, dos etiquetas dicen tener la misma mercadería y el control de salida
  // cuenta dos veces lo que salió una.
  const yaArmados = (await bultosDelPedido(pedidoId)).filter((b) => b.estado !== 'anulado');
  const yaEmbalado = new Map();
  for (const b of yaArmados) {
    for (const c of b.contenido || []) yaEmbalado.set(c.sku, (yaEmbalado.get(c.sku) || 0) + (c.cantidad || 0));
  }

  const cajas = (Array.isArray(reparto) ? reparto : [reparto]).filter(Boolean);
  if (!cajas.length) throw new Error('¿Cuántos bultos son? Decí al menos uno.');

  // Se revisa TODO antes de escribir nada: un reparto que falla por la mitad
  // deja tres cajas etiquetadas y dos sin etiquetar, y nadie sabe cuáles.
  const pedidoPorSku = new Map();
  for (const caja of cajas) {
    const contenido = (caja.contenido || []).filter((c) => Number(c.cantidad) > 0);
    if (!contenido.length) throw new Error('Un bulto vacío no se etiqueta: decí qué va adentro, o sacalo.');
    for (const c of contenido) {
      if (!preparado.has(c.sku)) {
        throw new Error(`${c.sku} no está preparado en este pedido: no puede ir adentro de un bulto.`);
      }
      pedidoPorSku.set(c.sku, (pedidoPorSku.get(c.sku) || 0) + Number(c.cantidad));
    }
  }
  for (const [sku, cuanto] of pedidoPorSku) {
    const hay = preparado.get(sku) || 0;
    const puesto = yaEmbalado.get(sku) || 0;
    if (cuanto + puesto > hay) {
      throw new Error(
        `De ${sku} se prepararon ${hay}${puesto ? ` y ya hay ${puesto} en otro bulto` : ''}, `
        + `y estás poniendo ${cuanto} en las cajas. No se puede embalar más de lo que se juntó.`
      );
    }
  }

  const productos = await listarProductos();
  const pesoDe = new Map(productos.map((p) => [p.sku, p.peso ?? null]));

  const lote = writeLote(db);
  const hechos = [];
  for (const caja of cajas) {
    const numero = await numeroNuevo();
    const bultoId = codigoDeBulto(numero);
    const contenido = (caja.contenido || [])
      .filter((c) => Number(c.cantidad) > 0)
      .map((c) => ({ sku: c.sku, cantidad: Number(c.cantidad), loteId: c.loteId ?? null }));

    lote.set(cual(bultoId), {
      bultoId,
      numero,
      depositoId: EMPRESA.deposito,
      pedidoId,
      pedidoNumero: pedido.numero ?? null,
      clienteId: pedido.clienteId ?? null,
      // El nombre y la dirección se COPIAN al bulto, como el pedido ya los
      // copia del cliente: la etiqueta tiene que poder reimprimirse dentro de
      // un año igual a la que se pegó, aunque el cliente se haya mudado.
      clienteNombre: pedido.nombreCliente ?? null,
      direccion: pedido.direccionEntrega ?? null,
      contenido,
      // El peso se calcula y se puede corregir. `null` cuando algún producto de
      // adentro no tiene peso en la ficha: media caja pesada no es un peso, y
      // decir "2 kg" cuando faltan tres productos es peor que no decir nada.
      peso: pesarLa(contenido, pesoDe),
      pesoDeclarado: caja.peso != null ? Number(caja.peso) : null,
      transporte: transporte ?? pedido.transporte ?? null,
      estado: 'armado',
      armadoPor: firma(),
      armadoEl: serverTimestamp(),
      salidaPor: null,
      salidaEl: null,
      anuladoPorque: null,
      tocado: serverTimestamp()
    });
    hechos.push({ bultoId, numero, contenido });
  }

  await lote.commit();
  return { bultos: hechos, deCuantos: yaArmados.length + hechos.length };
}

/** Suma el peso de lo que va adentro; null si falta el peso de alguno. */
function pesarLa(contenido, pesoDe) {
  let total = 0;
  for (const c of contenido) {
    const p = pesoDe.get(c.sku);
    if (p === null || p === undefined) return null;
    total += Number(p) * Number(c.cantidad);
  }
  return Math.round(total * 1000) / 1000;
}

/**
 * EL PEDIDO ENTERO EN UNA SOLA CAJA.
 *
 * El caso simple tiene que seguir siendo un toque, o nadie lo usa. La mitad de
 * los pedidos de un depósito chico son esto.
 */
export async function embalarTodoJunto(pedidoId, { peso = null, transporte = null } = {}) {
  exigirModulo();
  const lineas = (await lineasDelPedido(pedidoId)).filter((l) => (l.cantidadPreparada || 0) > 0);
  if (!lineas.length) throw new Error('No hay nada preparado: no hay qué embalar todavía.');
  const contenido = lineas.map((l) => ({
    sku: l.sku,
    cantidad: l.cantidadPreparada,
    loteId: (l.tomado || [])[0]?.loteId ?? null
  }));
  return armarBultos(pedidoId, [{ contenido, peso }], { transporte });
}

export async function bultosDelPedido(pedidoId) {
  if (apagado()) return [];
  const r = await getDocs(query(cuales(), where('pedidoId', '==', pedidoId), orderBy('numero')));
  return r.docs.map((d) => ({ bultoId: d.id, ...d.data() }));
}

export async function traerBulto(bultoId) {
  if (apagado()) return null;
  const d = await getDoc(cual(bultoId));
  return d.exists() ? { bultoId: d.id, ...d.data() } : null;
}

/**
 * ANULAR UN BULTO: se rearmó la caja, se rompió, se repartió distinto.
 *
 * No se borra, se anula: la etiqueta ya se imprimió y puede estar pegada en
 * algo. Un bulto borrado deja una etiqueta que no nombra nada, y el que la
 * escanea en la puerta no sabe si es un error suyo o del sistema.
 */
export async function anularBulto(bultoId, porque) {
  exigirModulo();
  if (!String(porque || '').trim()) {
    throw new Error('Decí por qué se anula. Una etiqueta impresa que deja de valer sin explicación vuelve a aparecer en la puerta.');
  }
  const b = await traerBulto(bultoId);
  if (!b) throw new Error(`No existe el bulto ${bultoId}.`);
  if (b.estado === 'salido') {
    throw new Error(`${bultoId} ya salió del depósito: eso no se anula, se corrige con una devolución.`);
  }
  await updateDoc(cual(bultoId), {
    estado: 'anulado',
    anuladoPorque: String(porque).trim(),
    anuladoPor: firma(),
    anuladoEl: serverTimestamp(),
    tocado: serverTimestamp()
  });
  return { bultoId, estado: 'anulado' };
}

// ------------------------------------------------------------ la puerta
/**
 * EL CONTROL DE SALIDA: alguien escanea los bultos antes de que el camión se
 * vaya, y la plataforma contesta una sola cosa: están los cuatro, o falta el 3.
 *
 * Ese es todo el control, y es el que evita la mitad de los reclamos. Cualquier
 * cosa más que se le pida al que está parado en la puerta con el camión en
 * marcha, no se hace.
 */
export async function marcarSalida(bultoId) {
  exigirModulo();
  const b = await traerBulto(bultoId);
  if (!b) {
    throw new Error(`${bultoId} no existe. Fijate si la etiqueta es de otro depósito, o si el bulto se anuló y se rearmó.`);
  }
  if (b.estado === 'anulado') {
    throw new Error(`${bultoId} está anulado: ${b.anuladoPorque || 'sin motivo anotado'}. Esa caja no tendría que estar en el camión.`);
  }
  // Escanear dos veces la misma caja no es un error de nadie: en la puerta se
  // escanea rápido y se repite. Se contesta que ya estaba y no se escribe de
  // nuevo, para que la hora de salida siga siendo la del primer escaneo.
  if (b.estado === 'salido') return { bultoId, yaEstaba: true, cuando: b.salidaEl ?? null };

  await updateDoc(cual(bultoId), {
    estado: 'salido',
    salidaPor: firma(),
    salidaEl: serverTimestamp(),
    tocado: serverTimestamp()
  });
  return { bultoId, yaEstaba: false, pedidoId: b.pedidoId };
}

/**
 * Cómo viene el control de un pedido: cuántos bultos tiene, cuáles ya pasaron
 * por la puerta y cuáles faltan, por número.
 */
export async function comoVaLaSalida(pedidoId) {
  const todos = (await bultosDelPedido(pedidoId)).filter((b) => b.estado !== 'anulado');
  const salidos = todos.filter((b) => b.estado === 'salido');
  const faltan = todos.filter((b) => b.estado !== 'salido');
  return {
    deCuantos: todos.length,
    salieron: salidos.length,
    faltan: faltan.map((b) => b.bultoId),
    estanTodos: todos.length > 0 && faltan.length === 0,
    hayBultos: todos.length > 0
  };
}

/**
 * LOS BULTOS QUE NO SALIERON Y SU PEDIDO YA SE FUE.
 *
 * La salida no se frena por un bulto que falta: se avisa y se deja salir. Pero
 * eso no se puede perder, así que al otro día está acá. Una caja que quedó en
 * el muelle con su pedido despachado es, casi siempre, una caja que se quedó.
 */
export async function losQueSeQuedaron() {
  if (apagado()) return [];
  const r = await getDocs(query(cuales(), where('estado', '==', 'armado'), orderBy('numero')));
  const candidatos = r.docs.map((d) => ({ bultoId: d.id, ...d.data() }));
  if (!candidatos.length) return [];

  const porPedido = new Map();
  for (const b of candidatos) {
    if (!porPedido.has(b.pedidoId)) porPedido.set(b.pedidoId, []);
    porPedido.get(b.pedidoId).push(b);
  }

  const quedaron = [];
  for (const [pedidoId, suyos] of porPedido) {
    const p = await traerPedido(pedidoId).catch(() => null);
    // Sin el pedido no se decide nada: un bulto sin pedido legible puede estar
    // perfectamente bien, y acusarlo de quedado manda a alguien a buscar una
    // caja que no se perdió.
    if (!p || p.estado !== 'despachado') continue;
    for (const b of suyos) {
      quedaron.push({
        bultoId: b.bultoId,
        pedidoId,
        pedidoNumero: p.numero ?? null,
        clienteNombre: b.clienteNombre ?? null,
        despachadoEl: p.despachadoEl ?? null,
        contenido: b.contenido || []
      });
    }
  }
  return quedaron;
}

/**
 * LO QUE VA EN LA ETIQUETA.
 *
 * Se arma acá y no en la pantalla porque la etiqueta se imprime desde tres
 * lados —el celular del que embala, la pantalla del pedido y la de bultos— y
 * tres versiones distintas de la misma etiqueta es una de más.
 *
 * "Bulto 2 de 4" se calcula al imprimir y no se guarda: si después se agrega
 * una caja, las etiquetas ya impresas dirían "de 4" cuando son cinco. Es el
 * precio de imprimir antes de terminar, y por eso conviene imprimir al final.
 */
export async function loQueDiceLaEtiqueta(bultoId) {
  const b = await traerBulto(bultoId);
  if (!b) throw new Error(`No existe el bulto ${bultoId}.`);
  const hermanos = (await bultosDelPedido(b.pedidoId)).filter((x) => x.estado !== 'anulado');
  const cual = hermanos.findIndex((x) => x.bultoId === bultoId) + 1;
  return {
    bultoId: b.bultoId,
    numero: b.numero,
    esEl: cual || 1,
    deCuantos: hermanos.length || 1,
    pedido: b.pedidoId,
    pedidoNumero: b.pedidoNumero ?? null,
    cliente: b.clienteNombre || b.clienteId || null,
    direccion: b.direccion || null,
    transporte: b.transporte || null,
    peso: b.pesoDeclarado ?? b.peso ?? null,
    pesoEsCalculado: b.pesoDeclarado == null && b.peso != null,
    lineas: (b.contenido || []).length,
    unidades: (b.contenido || []).reduce((a, c) => a + (c.cantidad || 0), 0)
  };
}
