// LA REPOSICIÓN DE LOS HUECOS DE PICKING.
//
// El problema que resuelve, dicho con el depósito adelante: el que prepara un
// pedido de quince líneas hace quince viajes al rack. Sube, baja, vuelve. Un
// depósito que funciona tiene los productos que se mueven en huecos a la altura
// de la mano, uno por producto y siempre el mismo, y alguien que los repone
// desde arriba. Esa persona hace un viaje con el autoelevador y ahorra veinte
// caminatas; y el pasillo deja de tener un autoelevador y alguien a pie al
// mismo tiempo, que es de donde salen los accidentes.
//
// Que el hueco sea SIEMPRE EL MISMO no es un detalle de orden: es lo que hace
// que a las dos semanas el que prepara no tenga que leer la pantalla para cada
// línea. La plataforma pasa de decirle qué hacer a anotar lo que hizo.
//
// Tres cosas que este módulo NO hace, y cada una por su motivo:
//
// - NO MUEVE NADA SOLO. Calcula qué falta y lo muestra; las tareas las manda el
//   encargado. La plataforma no toca el inventario sola, nunca, y esto no es la
//   excepción: el que mira la pantalla sabe si hoy hay alguien libre y si el
//   pasillo está ocupado, y la plataforma no.
// - NO REPONE DE A UNA UNIDAD. Se baja el bulto o el pallet entero. Bajar
//   quince unidades sueltas cuesta el mismo viaje que bajar doscientas.
// - NO INVENTA LOS NÚMEROS. Sin mínimo cargado, ese producto no entra: null no
//   es cero, es que no me lo dijeron. Lo que sí hace es PROPONER un mínimo
//   mirando el libro, para que la persona lo corrija en vez de escribirlo de la
//   nada.

import { db, EMPRESA, MODULOS, collection, getDocs, query, where, orderBy } from './nube.js';
import { existencias, SIN_LOTE, SIN_PALLET, sePuedeVender } from './stock.js';
import { listarProductos, listarUbicaciones } from './maestros.js';
import { mandarTarea, listarTareas } from './tareas.js';

/** Cuántos días de venta cubre el mínimo que la plataforma propone. */
export const DIAS_QUE_CUBRE_EL_MINIMO = 1.5;

/** Lo que el hueco de picking necesita para que nadie se quede esperando. */
const apagado = () => !MODULOS.picking;

/**
 * UN SOLO LUGAR CONTESTA "¿CÓMO ESTÁ EL PICKING?".
 *
 * Devuelve, por cada producto con hueco cargado: cuánto hay abajo, cuánto
 * tendría que haber, cuánto falta, de dónde traerlo y si se puede.
 *
 * Lo que se cuenta como "hay" es lo que está en el hueco, reservado incluido:
 * la mercadería comprometida para un pedido está ahí y alguien la va a venir a
 * buscar, así que ocupa el hueco igual. Lo que no se cuenta es lo que está en
 * cero, que son huecos vacíos que quedaron anotados.
 */
export async function comoEstaElPicking() {
  if (apagado()) return [];

  const [productos, ubicaciones, hay, tareas] = await Promise.all([
    listarProductos(),
    listarUbicaciones(),
    existencias(),
    listarTareas({ cuantas: 300 }).catch(() => [])
  ]);

  const dondeEsta = new Map(ubicaciones.map((u) => [u.codigo, u]));
  const conHueco = productos.filter((p) => p.activo !== false && String(p.posicionDePicking || '').trim());

  // Una tarea de reposición abierta para ese hueco: no se manda otra. Dos
  // tareas para el mismo hueco mandan a dos personas a hacer el mismo viaje, y
  // la segunda llega, lo encuentra lleno y se va con las manos vacías.
  //
  // Y se miran SÓLO LAS ABIERTAS. Una tarea cerrada quiere decir que la
  // reposición ya se hizo, que es justo lo contrario: ese hueco vuelve a estar
  // disponible para pedir. Tomando también las cerradas, el primer hueco que se
  // repuso quedaba marcado como "ya pedido" para siempre y no se reponía nunca
  // más; un error así no se ve el primer día, se ve cuando el hueco está vacío.
  const abiertas = tareas.filter((t) => t.estado === 'pendiente' || t.estado === 'en curso');
  const yaPedido = new Set(abiertas
    .filter((t) => t.ref?.esReposicion === true)
    .map((t) => `${t.ref?.sku}__${t.ref?.ubicacion}`));

  return conHueco.map((p) => {
    const hueco = String(p.posicionDePicking).trim();
    const laUbicacion = dondeEsta.get(hueco) || null;
    const enElHueco = hay.filter((e) => e.ubicacion === hueco && e.sku === p.sku && (e.cantidad || 0) > 0);
    const cuanto = enElHueco.reduce((a, e) => a + (e.cantidad || 0), 0);

    const minimo = numeroDe(p.minimoEnPicking);
    const maximo = numeroDe(p.maximoEnPicking);

    // De dónde traerlo: todo lo que esté FUERA del hueco y se pueda vender.
    // Primero lo que vence antes, que es el mismo orden con el que se despacha:
    // si la reposición bajara lo más nuevo, el lote viejo se quedaría arriba
    // hasta vencerse mientras abajo sale el nuevo.
    const laReserva = hay
      .filter((e) => e.sku === p.sku && e.ubicacion !== hueco && (e.cantidad || 0) > 0)
      .filter((e) => sePuedeVender(e, dondeEsta.get(e.ubicacion) || null).puede)
      .sort(porFechaYDespuesPorCantidad);

    // Y si el hueco no mezcla lotes, sólo sirve lo del lote que ya está abajo:
    // dos lotes en un hueco de picking hacen imposible decir cuál salió, y el
    // que viene a buscar agarra del montón que tiene más cerca.
    const loteAbajo = enElHueco[0]?.loteId || null;
    const mezclaLote = laUbicacion ? laUbicacion.permiteMezclaLote !== false : true;
    const sirve = (!mezclaLote && loteAbajo && loteAbajo !== SIN_LOTE)
      ? laReserva.filter((e) => e.loteId === loteAbajo)
      : laReserva;

    const falta = (minimo !== null && maximo !== null && cuanto < minimo)
      ? Math.max(0, maximo - cuanto)
      : 0;
    const arriba = sirve.reduce((a, e) => a + (e.cantidad || 0), 0);

    return {
      sku: p.sku,
      descripcion: p.descripcion,
      hueco,
      existeElHueco: !!laUbicacion,
      hay: cuanto,
      minimo,
      maximo,
      falta,
      // Lo que de verdad se puede bajar: no tiene sentido pedir cien si arriba
      // hay cuarenta.
      sePuedeBajar: Math.min(falta, arriba),
      enLaReserva: arriba,
      deDonde: sirve.slice(0, 3).map((e) => ({
        ubicacion: e.ubicacion, palletId: e.palletId || SIN_PALLET,
        loteId: e.loteId || SIN_LOTE, vencimiento: e.vencimiento ?? null, cantidad: e.cantidad
      })),
      // Por qué no se puede, cuando no se puede. Con el motivo adelante, el
      // encargado resuelve; con un renglón en gris, pregunta.
      porque: porqueNo({ p, laUbicacion, minimo, maximo, cuanto, arriba, mezclaLote, loteAbajo, sirve, laReserva }),
      yaPedido: yaPedido.has(`${p.sku}__${hueco}`),
      // El bulto, para no mandar a bajar unidades sueltas.
      bulto: elBulto(p)
    };
  });
}

/** Lo que vence primero se baja primero; sin fecha, lo que más tenga. */
function porFechaYDespuesPorCantidad(a, b) {
  const fa = a.vencimiento ? String(a.vencimiento).slice(0, 10) : null;
  const fb = b.vencimiento ? String(b.vencimiento).slice(0, 10) : null;
  if (fa && fb && fa !== fb) return fa < fb ? -1 : 1;
  if (fa && !fb) return -1;
  if (!fa && fb) return 1;
  return (b.cantidad || 0) - (a.cantidad || 0);
}

const numeroDe = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Cuántas unidades trae el bulto más chico que no sea la unidad suelta. */
function elBulto(p) {
  const otras = (p.presentaciones || []).filter((x) => !x.esBase && Number(x.unidades) > 1);
  if (!otras.length) return 1;
  return Math.min(...otras.map((x) => Number(x.unidades)));
}

function porqueNo({ p, laUbicacion, minimo, maximo, cuanto, arriba, mezclaLote, loteAbajo, sirve, laReserva }) {
  if (!laUbicacion) return `La posición ${p.posicionDePicking} no existe: el hueco está cargado en la ficha y en el depósito no está.`;
  if (laUbicacion.estado === 'bloqueada') return `${laUbicacion.codigo} está bloqueada: ahí no entra nada hasta que la liberen.`;
  if (minimo === null || maximo === null) {
    return 'Falta decir cuánto tiene que haber en el hueco y cuánto entra. Sin esos dos números no se repone solo.';
  }
  if (maximo < minimo) return 'El máximo es menor que el mínimo: con esos números el hueco nunca queda bien.';
  if (cuanto >= minimo) return null;
  if (arriba === 0) {
    if (laReserva.length && !sirve.length && !mezclaLote) {
      return `Arriba hay, pero de otro lote, y ${laUbicacion.codigo} no mezcla lotes. Primero se vacía el hueco o se cambia esa regla.`;
    }
    return 'No hay nada arriba para bajar: esto no se arregla moviendo mercadería, hay que comprarla.';
  }
  return null;
}

/**
 * LO QUE HAY QUE BAJAR, EN BULTOS.
 *
 * Se baja de a bultos enteros, y por eso se puede pasar un poco del máximo: el
 * máximo dice cuánto entra cómodo, no es un tope físico, y partir un bulto para
 * ajustar al número cuesta más de lo que arregla. Si ni un bulto entra, se baja
 * un bulto igual: el hueco está por debajo del mínimo y alguien va a venir a
 * buscar.
 */
export function cuantoBajar(linea) {
  const { sePuedeBajar, bulto } = linea;
  if (!(sePuedeBajar > 0)) return 0;
  if (!(bulto > 1)) return sePuedeBajar;
  const bultosEnteros = Math.floor(sePuedeBajar / bulto);
  return bultosEnteros >= 1 ? bultosEnteros * bulto : Math.min(bulto, linea.enLaReserva);
}

/**
 * Manda la tarea de reposición. La manda UNA PERSONA, mirando la lista.
 *
 * La tarea es de tipo `mover` y apunta al hueco: así se cierra sola cuando el
 * Bro deja la mercadería ahí, con el mismo mecanismo que ya cierra todas las
 * demás. Una tarea se cierra con el trabajo, no con un tilde.
 */
export async function mandarLaReposicion(linea, { paraBro = null } = {}) {
  if (apagado()) throw new Error('El módulo de reposición de picking está apagado.');
  if (!linea?.sku || !linea?.hueco) throw new Error('¿Qué hay que reponer?');
  if (linea.porque) throw new Error(linea.porque);

  const cuanto = cuantoBajar(linea);
  if (!(cuanto > 0)) throw new Error(`En ${linea.hueco} hay ${linea.hay} y el mínimo es ${linea.minimo}: no hay nada que bajar.`);

  const de = linea.deDonde[0];
  const comoSeLlama = linea.descripcion || linea.sku;
  const instruccion = de
    ? `Reponer picking: bajá ${cuanto} de ${comoSeLlama} desde ${de.ubicacion}${de.palletId && de.palletId !== SIN_PALLET ? ` (pallet ${de.palletId})` : ''} al hueco ${linea.hueco}.`
    : `Reponer picking: llevá ${cuanto} de ${comoSeLlama} al hueco ${linea.hueco}.`;

  const tareaId = await mandarTarea({
    tipo: 'mover',
    paraBro,
    instruccion,
    ref: { sku: linea.sku, ubicacion: linea.hueco, palletId: de?.palletId || null, esReposicion: true }
  });
  return { tareaId, cuanto, de: de?.ubicacion || null };
}

/**
 * EL MÍNIMO QUE LA PLATAFORMA PROPONE, mirando lo que de verdad salió.
 *
 * Nadie sabe de memoria cuántas unidades por día sale un producto, y pedirle a
 * una persona que llene doscientos mínimos a ojo termina en doscientos números
 * inventados. Se mira el libro: lo que salió en los últimos treinta días,
 * dividido por treinta, por los días que se quiere cubrir.
 *
 * Es una PROPUESTA y se dice que lo es. Quien la mira sabe cosas que el libro
 * no: que el mes pasado hubo una promoción, que viene temporada alta, que ese
 * producto se discontinúa. El número de la plataforma es el punto de partida
 * de esa conversación, no su final.
 */
export async function proponerLosMinimos({ dias = 30, cubrir = DIAS_QUE_CUBRE_EL_MINIMO } = {}) {
  if (apagado()) return [];
  const desde = new Date(Date.now() - dias * 86400000);

  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'movimientos'),
    where('tipo', '==', 'despacho'),
    orderBy('cuando', 'desc')
  ));

  const porSku = new Map();
  for (const d of r.docs) {
    const m = d.data();
    const cuando = m.cuando?.toDate ? m.cuando.toDate() : null;
    // Sin fecha todavía (el servidor no la escribió) no se cuenta: contarla
    // como de hoy inflaría el promedio del día que se mira.
    if (!cuando || cuando < desde) continue;
    porSku.set(m.sku, (porSku.get(m.sku) || 0) + (m.cantidad || 0));
  }

  const productos = await listarProductos();
  return productos
    .filter((p) => p.activo !== false && String(p.posicionDePicking || '').trim())
    .map((p) => {
      const salio = porSku.get(p.sku) || 0;
      const porDia = salio / dias;
      const bulto = elBulto(p);
      const crudo = porDia * cubrir;
      // Redondeado para arriba al bulto: un mínimo de media caja no sirve para
      // decidir nada, porque no se baja media caja.
      const minimo = crudo > 0 ? Math.ceil(crudo / bulto) * bulto : 0;
      return {
        sku: p.sku,
        descripcion: p.descripcion,
        hueco: String(p.posicionDePicking).trim(),
        salioEnLosDias: salio,
        porDia: Math.round(porDia * 10) / 10,
        bulto,
        // Si no salió nada en el mes, no se propone nada: puede ser un producto
        // nuevo, o uno que no se mueve, y en los dos casos el número lo pone
        // una persona.
        minimoPropuesto: minimo || null,
        maximoPropuesto: minimo ? minimo * 2 : null,
        minimoDeAhora: numeroDe(p.minimoEnPicking),
        maximoDeAhora: numeroDe(p.maximoEnPicking)
      };
    });
}

/** Un resumen de una línea para el tablero: cuántos huecos están por debajo. */
export function resumirElPicking(lineas) {
  const bajos = lineas.filter((l) => l.falta > 0);
  return {
    conHueco: lineas.length,
    bajos: bajos.length,
    sinNumeros: lineas.filter((l) => l.minimo === null || l.maximo === null).length,
    // El que importa de verdad: los huecos que están bajos y NO se pueden
    // reponer, porque arriba no hay. Eso no es un problema de depósito, es que
    // falta mercadería, y lo tiene que ver el que compra.
    sinConQue: bajos.filter((l) => l.sePuedeBajar === 0).length,
    pedidos: bajos.filter((l) => l.yaPedido).length
  };
}
