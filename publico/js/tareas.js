// Las tareas: lo que la empresa le manda a una persona.
//
// LA REGLA QUE ORDENA TODO ESTE ARCHIVO: LA TAREA SE CIERRA CON EL TRABAJO,
// NO CON UN TILDE.
//
// Cuando el movimiento que la cumple se escribe, la tarea se cierra sola y
// firmada por quien la hizo. Un tilde aparte sería una segunda verdad sobre lo
// mismo: el primero que carga sin tildar deja al encargado mirando como
// pendiente algo que ya está hecho, y a la semana el tablero no le sirve a
// nadie. La única que se marca a mano es "revisar", porque revisar no deja
// rastro en el stock.
//
// Y LA SEGUNDA: MANDAR LA TAREA ES DAR EL PERMISO. Si no, el encargado manda
// "dale de alta el código de la caja" y al Bro le salta que las altas las hace
// el encargado. La orden vale sólo para lo que dice y para quien se la
// mandaron, y eso lo sostienen las reglas, no la pantalla.

import {
  db, EMPRESA,
  doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, orderBy, limit,
  onSnapshot, serverTimestamp
} from './nube.js';
import { quienSoy } from './sesion.js';
import { alEscribirUnMovimiento, SIN_PALLET } from './stock.js';

export const TIPOS_DE_TAREA = {
  cargar: 'Cargar mercadería en una posición',
  mover: 'Mover algo de lugar',
  armar: 'Armar un pallet',
  contar: 'Contar un inventario',
  'controlar carga': 'Controlar una carga del muelle',
  revisar: 'Ir a mirar algo'
};

export const ESTADOS = {
  pendiente: 'Pendiente',
  'en curso': 'En curso',
  cerrada: 'Hecha',
  cancelada: 'Cancelada'
};

/** La única que se cierra a mano, porque no deja rastro en el stock. */
export const SE_CIERRA_A_MANO = ['revisar'];

const firma = () => {
  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');
  return { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null };
};

const cuales = () => collection(db, 'empresas', EMPRESA.id, 'tareas');
const cual = (id) => doc(db, 'empresas', EMPRESA.id, 'tareas', id);

// ------------------------------------------------------------------- mandar
export async function mandarTarea({
  tipo, paraBro = null, instruccion = '', ref = {}, vence = null, dejaDarAltas = false
}) {
  if (!TIPOS_DE_TAREA[tipo]) throw new Error('Elegí qué hay que hacer.');
  if (!String(instruccion || '').trim()) throw new Error('Escribí qué hay que hacer, en una línea.');

  const id = `T-${Date.now().toString(36).toUpperCase()}`;
  await setDoc(cual(id), {
    tareaId: id,
    depositoId: EMPRESA.deposito,
    tipo,
    // Sin dueño la ve cualquiera, A PROPÓSITO: en un depósito la agarra el que
    // está libre, y obligar a elegir a quién se la mandás antes de saberlo es
    // pedirle al encargado que adivine quién va a estar cerca.
    paraBro: paraBro ?? null,
    instruccion: String(instruccion).trim(),
    ref: {
      ubicacion: ref.ubicacion || null,
      palletId: ref.palletId || null,
      sku: ref.sku || null,
      importacionId: ref.importacionId || null,
      conteoId: ref.conteoId || null,
      // Marca que esta tarea es una reposición de picking. Va acá y no se
      // adivina leyendo la instrucción: el texto lo escribe una persona y
      // cualquiera puede escribir "reponer" en una tarea que no lo es.
      esReposicion: ref.esReposicion === true
    },
    vence: vence || null,
    estado: 'pendiente',
    dejaDarAltas: dejaDarAltas === true,
    creadaPor: firma(),
    creadaEl: serverTimestamp(),
    cerradaPor: null,
    cerradaEl: null,
    cerradaCon: null,
    tocado: serverTimestamp()
  });
  return id;
}

export async function cancelarTarea(id) {
  await updateDoc(cual(id), {
    estado: 'cancelada', cerradaPor: firma(), cerradaEl: serverTimestamp(),
    cerradaCon: 'mano', tocado: serverTimestamp()
  });
}

/**
 * CORREGIR UNA TAREA YA MANDADA, mientras nadie la tocó.
 *
 * Se manda "bajá 20 cajas de la 03-12" y era la 03-13, o había que mandársela
 * a otro. Cancelar y mandar de nuevo deja dos tareas en la pantalla del Bro,
 * y la vieja cancelada confunde más que ayudar.
 *
 * Sólo mientras está abierta y nadie empezó: una tarea que ya se empezó a
 * cumplir no se edita, porque el trabajo que se hizo era el de la tarea vieja.
 */
export async function corregirTarea(id, cambios) {
  const d = await getDoc(cual(id));
  if (!d.exists()) throw new Error('No existe esa tarea.');
  const t = d.data();
  if (t.estado === 'en curso') throw new Error('Alguien ya empezó esta tarea. Cancelala y mandá una nueva: el trabajo que se hizo era el de la vieja.');
  if (t.estado !== 'pendiente') throw new Error(`Esta tarea está ${ESTADOS[t.estado] || t.estado}: ya no se corrige.`);
  if (cambios.tipo && !TIPOS_DE_TAREA[cambios.tipo]) throw new Error('Elegí qué hay que hacer.');
  if ('instruccion' in cambios && !String(cambios.instruccion || '').trim()) {
    throw new Error('Escribí qué hay que hacer, en una línea.');
  }
  const limpio = {};
  for (const campo of ['tipo', 'paraBro', 'instruccion', 'vence', 'dejaDarAltas']) {
    if (campo in cambios) limpio[campo] = cambios[campo];
  }
  if ('instruccion' in limpio) limpio.instruccion = String(limpio.instruccion).trim();
  if (cambios.ref) {
    limpio.ref = {
      ubicacion: cambios.ref.ubicacion || null,
      palletId: cambios.ref.palletId || null,
      sku: cambios.ref.sku || null,
      importacionId: cambios.ref.importacionId ?? t.ref?.importacionId ?? null,
      conteoId: cambios.ref.conteoId ?? t.ref?.conteoId ?? null
    };
  }
  if (!Object.keys(limpio).length) return;
  // Queda anotado que se corrigió y quién: una tarea que cambió entre que se
  // mandó y se hizo tiene que poder explicarse después.
  limpio.corregidaPor = firma();
  limpio.corregidaEl = serverTimestamp();
  limpio.tocado = serverTimestamp();
  await updateDoc(cual(id), limpio);
}

/** A mano se cierra SÓLO lo que no deja rastro en el stock. */
export async function cerrarAMano(id) {
  const d = await getDoc(cual(id));
  if (!d.exists()) throw new Error('No existe esa tarea.');
  const t = d.data();
  if (!SE_CIERRA_A_MANO.includes(t.tipo)) {
    throw new Error('Esta tarea se cierra sola cuando hagas el trabajo. Si la tildás a mano quedan dos verdades sobre lo mismo.');
  }
  await updateDoc(cual(id), {
    estado: 'cerrada', cerradaPor: firma(), cerradaEl: serverTimestamp(),
    cerradaCon: 'mano', tocado: serverTimestamp()
  });
}

// -------------------------------------------------------------------- leer
/**
 * Las últimas tareas, para el encargado. Con tope, porque las tareas se
 * acumulan para siempre y la pantalla no tiene por qué traerse tres años de
 * órdenes cumplidas para mostrar las de hoy.
 */
export async function listarTareas({ cuantas = 200 } = {}) {
  const r = await getDocs(query(cuales(), orderBy('creadaEl', 'desc'), limit(cuantas)));
  return r.docs.map((d) => ({ tareaId: d.id, ...d.data() }));
}

/**
 * Las que tiene que hacer este Bro: las suyas y las que no son de nadie.
 *
 * Son dos consultas y no una porque "mías o de nadie" no se pide en una sola;
 * se traen las abiertas nada más, que es lo único que le sirve a alguien
 * parado en un pasillo.
 */
export async function misTareasAbiertas(numeroBro) {
  const abiertas = ['pendiente', 'en curso'];
  const dos = await Promise.all([
    getDocs(query(cuales(), where('paraBro', '==', numeroBro ?? null), where('estado', 'in', abiertas))),
    getDocs(query(cuales(), where('paraBro', '==', null), where('estado', 'in', abiertas)))
  ]);
  const vistas = new Map();
  for (const r of dos) for (const d of r.docs) vistas.set(d.id, { tareaId: d.id, ...d.data() });
  return [...vistas.values()].sort((a, b) => (a.vence?.seconds || Infinity) - (b.vence?.seconds || Infinity));
}

export async function traerTarea(id) {
  const d = await getDoc(cual(id));
  if (!d.exists()) throw new Error('No existe esa tarea.');
  return { tareaId: d.id, ...d.data() };
}

/** A dónde lleva tocar una tarea en el celular. */
export function aDondeLleva(t) {
  if (t.ref?.conteoId) return `conteos/${encodeURIComponent(t.ref.conteoId)}`;
  if (t.ref?.importacionId) return `cargas/${encodeURIComponent(t.ref.importacionId)}`;
  if (t.ref?.palletId) return `cosa/${encodeURIComponent(t.ref.palletId)}`;
  if (t.ref?.ubicacion) return `cosa/${encodeURIComponent(t.ref.ubicacion)}`;
  return null;
}

/**
 * Las tareas abiertas que me dan permiso de dar altas.
 *
 * MANDAR LA TAREA ES DAR EL PERMISO: esto es lo que la pantalla usa para
 * ofrecer el botón, y las reglas lo verifican aparte leyendo la misma tarea.
 * La pantalla no decide nada: decide la regla. Acá sólo se evita ofrecerle al
 * Bro un botón que iba a terminar en un portazo.
 */
export async function tareasQueDejanAltas(numeroBro) {
  try {
    const r = await getDocs(query(cuales(), where('dejaDarAltas', '==', true)));
    return r.docs.map((d) => ({ tareaId: d.id, ...d.data() }))
      .filter((t) => (t.estado === 'pendiente' || t.estado === 'en curso')
        && (t.paraBro == null || t.paraBro === numeroBro));
  } catch {
    // Sin señal no se ofrece: más vale no ofrecer un botón que las reglas van
    // a rechazar que prometer algo y que el portazo llegue después.
    return [];
  }
}

/** De esas, la que corresponde a este producto (una sin producto sirve para cualquiera). */
export function laQueSirvePara(tareas, sku) {
  const exacta = tareas.find((t) => t.ref?.sku && t.ref.sku === sku);
  return (exacta || tareas.find((t) => !t.ref?.sku))?.tareaId || null;
}

// ------------------------------------------------- la tarea la cierra el trabajo
/**
 * ¿Este movimiento cumple esta tarea?
 *
 * Se mira lo que la tarea apunta, no quién la hizo: si el encargado le mandó a
 * uno cargar la posición 03-12-B-01 y la cargó otro que pasaba por ahí, el
 * trabajo está hecho igual. La tarea se cierra firmada por el que lo hizo, y
 * ahí el encargado ve lo que de verdad pasó.
 */
export function elMovimientoCumple(t, m) {
  if (!t || !m) return false;
  if (t.estado !== 'pendiente' && t.estado !== 'en curso') return false;
  if (SE_CIERRA_A_MANO.includes(t.tipo)) return false;

  const ref = t.ref || {};
  if (ref.sku && m.sku !== ref.sku) return false;

  const salio = m.desde?.ubicacion;
  const entro = m.hacia?.ubicacion;
  const palletSalio = m.desde?.pallet;
  const palletEntro = m.hacia?.pallet;

  if (t.tipo === 'cargar') return !!ref.ubicacion && entro === ref.ubicacion;
  if (t.tipo === 'armar') {
    if (ref.palletId) return palletEntro === ref.palletId;
    return !!ref.ubicacion && entro === ref.ubicacion && !!palletEntro && palletEntro !== SIN_PALLET;
  }
  if (t.tipo === 'mover') {
    if (ref.palletId) return palletSalio === ref.palletId || palletEntro === ref.palletId;
    if (ref.ubicacion) return salio === ref.ubicacion || entro === ref.ubicacion;
    return false;
  }
  return false;
}

/** Se cierra sin esperar al servidor, igual que el movimiento que la cumplió. */
function cerrarPorTrabajo(t, clave) {
  updateDoc(cual(t.tareaId), {
    estado: 'cerrada',
    cerradaPor: firma(),
    cerradaEl: serverTimestamp(),
    cerradaCon: 'trabajo',
    movimiento: clave || null,
    tocado: serverTimestamp()
  }).catch(() => { /* si el servidor la rechaza, queda abierta y se ve abierta */ });
}

let mirando = null;
let misTareas = [];

/**
 * Deja la plataforma mirando el trabajo: cada movimiento que se escriba cierra
 * la tarea que cumple.
 *
 * La lista de tareas abiertas se sigue en vivo (onSnapshot), que además
 * funciona sin señal con lo último que el teléfono tenga. Así el Bro que
 * trabaja en el fondo del depósito igual cierra sus tareas, y el cierre sube
 * cuando vuelve la señal.
 */
export function vigilarElTrabajo(yo) {
  if (mirando) return mirando;

  const mias = query(cuales(), where('estado', 'in', ['pendiente', 'en curso']));
  const soltar = onSnapshot(mias, (r) => {
    misTareas = r.docs.map((d) => ({ tareaId: d.id, ...d.data() }))
      // == null: una tarea para cualquiera es tanto null como un documento sin
      // el campo. Con === null se le escondía al Bro una tarea que es suya.
      .filter((t) => t.paraBro == null || t.paraBro === (yo?.numeroBro ?? null) || yo?.rol === 'admin');
  }, () => { /* sin señal se sigue con lo último que haya */ });

  alEscribirUnMovimiento((m) => {
    for (const t of misTareas) {
      if (elMovimientoCumple(t, m)) {
        cerrarPorTrabajo(t, m.clave);
        t.estado = 'cerrada';   // para no cerrarla dos veces con el próximo bulto
      }
    }
  });

  mirando = soltar;
  return soltar;
}

/**
 * Las tareas que cumple algo que no es un movimiento: terminar de contar un
 * inventario o cerrar el control de una carga. Son trabajo igual, sólo que el
 * rastro no está en el stock.
 */
export async function cerrarLasDe(ref) {
  const [campo, valor] = Object.entries(ref)[0] || [];
  if (!campo || !valor) return 0;
  const r = await getDocs(query(cuales(), where(`ref.${campo}`, '==', valor)));
  let n = 0;
  for (const d of r.docs) {
    const t = d.data();
    if (t.estado !== 'pendiente' && t.estado !== 'en curso') continue;
    await updateDoc(d.ref, {
      estado: 'cerrada', cerradaPor: firma(), cerradaEl: serverTimestamp(),
      cerradaCon: 'trabajo', tocado: serverTimestamp()
    });
    n++;
  }
  return n;
}
