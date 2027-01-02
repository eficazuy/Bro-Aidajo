// Los conteos de inventario.
//
// LAS TRES REGLAS DE OFICIO QUE ORDENAN ESTE ARCHIVO:
//
// 1. SE RECONCILIA POR PRODUCTO Y POR LOTE EN CADA POSICIÓN, NUNCA POR TOTAL.
//    Un pallet mixto da bien el total con dos diferencias adentro, y es el
//    error más caro de todos porque pasa inadvertido: el stock dice la verdad
//    en el papel y miente en el estante.
//
// 2. UNA DIFERENCIA SE RECUENTA ANTES DE AJUSTAR. La mitad de las diferencias
//    de un inventario son de contar, no de stock.
//
// 3. EL AJUSTE NO ES AUTOMÁTICO NUNCA, y lo aprueba el admin. Contar es
//    averiguar; ajustar es decidir que la empresa se come la diferencia.
//
// Y LA DECISIÓN QUE REEMPLAZA AL CONGELAMIENTO, que es la parte interesante:
//
// El problema clásico es que alguien cuente 40, otro saque 6 mientras tanto, y
// la diferencia la pague el que contó bien. La respuesta de manual es congelar
// el alcance: frenar los movimientos sobre esas posiciones mientras dure el
// conteo. Eso para el depósito, que es caro, y encima no se puede hacer
// cumplir de verdad desde las reglas sin pagar una lectura extra en cada
// movimiento, para siempre, por una función que se usa unos días al año.
//
// Acá se hace de otra manera, que sale más barata y protege mejor:
//
// - LA FOTO SE SACA AL CONTAR, no al abrir el conteo. Lo esperado de una línea
//   es lo que el sistema decía en el instante en que el Bro escribió lo que
//   contó, así que la diferencia compara contra lo que había en ese momento.
//
// - UNA LÍNEA QUE SE MOVIÓ DESPUÉS DE CONTADA NO SE AJUSTA. Al ajustar se mira
//   el stock de nuevo: si no es el mismo que cuando se contó, alguien tocó esa
//   posición y la cuenta ya no es de esa línea. La plataforma lo dice y pide
//   recontarla. No hace falta leer el libro ni un índice nuevo: si el número
//   cambió, se movió.
//
// Así el depósito no para y el que contó bien no paga nada.

import {
  db, EMPRESA, MODULOS,
  doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, orderBy,
  serverTimestamp, writeLote
} from './nube.js';
import { quienSoy } from './sesion.js';
import {
  existencias, llaveDeExistencia, registrarMovimiento, libro,
  SIN_LOTE, SIN_PALLET
} from './stock.js';
import { listarUbicaciones } from './maestros.js';

/** Los alcances son los seis de la lista, y cada uno contesta otra pregunta. */
export const ALCANCES = {
  deposito: 'Todo el depósito',
  zona: 'Una o varias zonas',
  ubicaciones: 'Posiciones elegidas',
  productos: 'Productos elegidos',
  listado: 'Un listado que subo',
  abc: 'Los que más se mueven (ABC)'
};

export const ESTADOS = {
  abierto: 'Contando',
  pausado: 'Pausado',
  cerrado: 'Contado, falta resolver las diferencias',
  ajustado: 'Cerrado y ajustado',
  cancelado: 'Cancelado, no se contó'
};

const firma = () => {
  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');
  return { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null };
};

const cuales = () => collection(db, 'empresas', EMPRESA.id, 'conteos');
const cual = (id) => doc(db, 'empresas', EMPRESA.id, 'conteos', id);
const lineasDe = (id) => collection(db, 'empresas', EMPRESA.id, 'conteos', id, 'lineas');
const existencia = (llave) => doc(db, 'empresas', EMPRESA.id, 'existencias', llave);
const elCongelado = () => doc(db, 'empresas', EMPRESA.id, 'estado', 'congelado');

/** Más de esto no entra en un documento, y tampoco se camina en un turno. */
const TOPE_DE_POSICIONES_CONGELADAS = 200;

// ------------------------------------------------------------- congelar
/**
 * FRENAR EL DEPÓSITO MIENTRAS SE CUENTA. Es un interruptor del conteo y viene
 * apagado, porque lo que protege al que contó bien ya está resuelto de otra
 * manera: la foto se saca al contar, y una línea que se movió después no se
 * ajusta. Pero hay operaciones donde el encargado prefiere frenar y contar
 * tranquilo, y entonces se frena de verdad: lo que decide es la regla de
 * Firestore, no esta función ni un botón escondido.
 *
 * Se paga con una lectura más por movimiento, siempre. Está dicho en las
 * reglas y en el modelo.
 */
export async function congelar({ conteoId, ubicaciones = [], todo = false }) {
  if (!todo && ubicaciones.length > TOPE_DE_POSICIONES_CONGELADAS) {
    throw new Error(`Son ${ubicaciones.length} posiciones: para frenar tantas conviene frenar el depósito entero, que además es lo que de verdad va a pasar.`);
  }
  await setDoc(elCongelado(), {
    activo: true,
    conteoId,
    todo,
    ubicaciones: todo ? [] : [...new Set(ubicaciones)],
    congeladoPor: firma(),
    desde: serverTimestamp()
  });
}

export async function descongelar(conteoId = null) {
  const d = await getDoc(elCongelado());
  if (!d.exists() || d.data().activo !== true) return false;
  // No se descongela un conteo con el botón de otro.
  if (conteoId && d.data().conteoId !== conteoId) return false;
  await setDoc(elCongelado(), { activo: false, conteoId: null, todo: false, ubicaciones: [] }, { merge: true });
  return true;
}

/**
 * Para avisar ANTES. La regla es la que frena; esto es para que el Bro no
 * cargue veinte cajas y recién ahí se entere de que no se podía.
 */
export async function queEstaCongelado() {
  try {
    const d = await getDoc(elCongelado());
    if (!d.exists() || d.data().activo !== true) return null;
    return d.data();
  } catch {
    return null;
  }
}

export function estaCongelada(congelamiento, ubicacion) {
  if (!congelamiento) return false;
  return congelamiento.todo === true || (congelamiento.ubicaciones || []).includes(ubicacion);
}

// ------------------------------------------------------------------- el ABC
/**
 * El ABC por movimiento, que es para lo que sirve de verdad: los productos que
 * más se mueven se cuentan seguido y los que duermen, una vez al año. No se
 * clasifica por plata, porque un producto barato que sale todos los días se
 * descuadra mucho más que uno caro que sale una vez por mes.
 *
 * A = el 20% con más movimientos, B = el 30% que sigue, C = el resto.
 */
export async function claseABC({ cuantos = 600 } = {}) {
  const movs = await libro({ cuantos });
  const veces = new Map();
  for (const m of movs) veces.set(m.sku, (veces.get(m.sku) || 0) + 1);
  const orden = [...veces.entries()].sort((a, b) => b[1] - a[1]).map(([sku]) => sku);
  const clase = new Map();
  orden.forEach((sku, i) => {
    clase.set(sku, i < orden.length * 0.2 ? 'A' : i < orden.length * 0.5 ? 'B' : 'C');
  });
  return clase;
}

// -------------------------------------------------------------- qué se cuenta
/**
 * Las existencias que caen adentro del alcance elegido.
 *
 * OJO CON LO QUE *NO* ESTÁ ACÁ: un conteo que sólo recorre lo que el sistema
 * dice que hay nunca encuentra mercadería fantasma, que es la mitad del valor
 * de contar. Por eso el Bro puede sumar una línea de algo que apareció en un
 * hueco donde el sistema no tenía nada (ver `sumarLoQueAparecio`).
 */
export async function queEntraEnElAlcance({ alcance, alcanceRef = [], conVacias = true }) {
  const todas = await existencias();

  /**
   * LAS POSICIONES VACÍAS ENTRAN AL CONTEO.
   *
   * Un inventario que sólo recorre lo que el sistema cree ocupado encuentra, en
   * el mejor de los casos, que falta algo. Lo que SOBRA no lo encuentra nunca:
   * la mercadería que está en un hueco donde el sistema no tiene nada aparece
   * de casualidad, meses después, cuando alguien pasa y la ve. Y es la mitad
   * del valor de contar, porque esa mercadería existe, ocupa lugar y está
   * comprada.
   *
   * Por eso la hoja de ruta lleva al Bro también a los huecos que la plataforma
   * da por vacíos, con una línea sin producto: ahí no hay nada que contar, hay
   * algo que confirmar. Confirmar que un hueco está vacío es trabajo, y lleva
   * diez segundos.
   *
   * Un hueco vacío NO es una línea de cero: es una línea sin producto, y por
   * eso `sku` viene en null. Null no es cero.
   */
  const conLasVacias = async (dentro, cuales) => {
    if (!conVacias) return dentro;
    const ocupadas = new Set(dentro.map((e) => e.ubicacion));
    const ubis = await listarUbicaciones();
    const vacias = ubis
      .filter((u) => u.estado !== 'bloqueada' && !ocupadas.has(u.codigo) && (!cuales || cuales.has(u.codigo)))
      .map((u) => ({
        llave: `${u.codigo}__VACIA`, ubicacion: u.codigo, palletId: null,
        sku: null, loteId: null, vencimiento: null, cantidad: 0, vacia: true
      }));
    return [...dentro, ...vacias];
  };

  if (alcance === 'deposito') return conLasVacias(todas, null);

  if (alcance === 'zona') {
    const ubis = await listarUbicaciones();
    const dentro = new Set(ubis.filter((u) => alcanceRef.includes(u.zona)).map((u) => u.codigo));
    return conLasVacias(todas.filter((e) => dentro.has(e.ubicacion)), dentro);
  }
  if (alcance === 'ubicaciones') {
    return conLasVacias(todas.filter((e) => alcanceRef.includes(e.ubicacion)), new Set(alcanceRef));
  }
  if (alcance === 'productos' || alcance === 'listado') return todas.filter((e) => alcanceRef.includes(e.sku));
  if (alcance === 'abc') {
    const clase = await claseABC();
    const pedidas = alcanceRef.length ? alcanceRef : ['A'];
    return todas.filter((e) => pedidas.includes(clase.get(e.sku) || 'C'));
  }
  throw new Error(`No existe el alcance "${alcance}".`);
}

// ------------------------------------------------------------------- abrir
export async function abrirConteo({ alcance, alcanceRef = [], modo = 'ciego', asignadoA = [], frenar = false }) {
  if (!ALCANCES[alcance]) throw new Error('Elegí qué se va a contar.');
  if (alcance !== 'deposito' && alcance !== 'abc' && !alcanceRef.length) {
    throw new Error('Elegí al menos uno.');
  }

  const dentro = await queEntraEnElAlcance({ alcance, alcanceRef });

  const id = `I-${Date.now().toString(36).toUpperCase()}`;
  const lote = writeLote(db);
  lote.set(cual(id), {
    conteoId: id,
    depositoId: EMPRESA.deposito,
    alcance,
    alcanceRef,
    modo,
    estado: 'abierto',
    frenado: frenar,
    asignadoA,
    iniciadoPor: firma(),
    iniciadoEl: serverTimestamp(),
    cerradoPor: null,
    cerradoEl: null,
    ajustadoPor: null,
    ajustadoEl: null,
    lineas: dentro.length,
    contadas: 0,
    tocado: serverTimestamp()
  });

  for (const e of dentro) {
    lote.set(doc(lineasDe(id), e.llave), {
      lineaId: e.llave,
      ubicacion: e.ubicacion,
      palletId: e.palletId || SIN_PALLET,
      sku: e.sku ?? null,
      loteId: e.sku ? (e.loteId || SIN_LOTE) : null,
      vencimiento: e.vencimiento ?? null,
      // Un hueco que la plataforma da por vacío: no hay nada que contar, hay
      // que confirmar que está vacío. Si aparece algo, se suma con
      // `sumarLoQueAparecio`, que es el camino que ya existía para la
      // mercadería fantasma.
      vacia: !!e.vacia,
      // La foto al abrir queda sólo para el informe. La que manda es la que se
      // saca al contar, en `esperado`.
      esperadoAlAbrir: e.cantidad,
      esperado: null,
      contado: null,          // null NO es cero: es que nadie contó todavía
      diferencia: null,
      contadoPor: null,
      contadoEl: null,
      recontada: false,
      observacion: null,
      aparecida: false,
      ajustada: false,
      movida: false,
      deApertura: false
    });
  }
  await lote.commit();

  if (frenar) {
    const posiciones = [...new Set(dentro.map((e) => e.ubicacion))];
    await congelar({ conteoId: id, ubicaciones: posiciones, todo: alcance === 'deposito' });
  }
  return { conteoId: id, lineas: dentro.length, frenadas: frenar ? new Set(dentro.map((e) => e.ubicacion)).size : 0 };
}

// ------------------------------------------------------------------ contar
/**
 * Se guarda DE A UNA LÍNEA. Un inventario se hace en varios ratos y lo cortan
 * todo el tiempo: lo contado hasta ahí tiene que quedar guardado.
 *
 * EL MODO CIEGO es el de fábrica: la pantalla no recibe lo esperado hasta que
 * la línea está contada. Igual que en el control de cargas, esto es disciplina
 * de la app y no un candado, y está dicho así a propósito: el número vive en
 * las existencias y el teléfono puede leerlas. Esconderlo de verdad costaría
 * que el teléfono no pueda comparar solo, que es justo lo que le permite pedir
 * el recuento sin señal.
 */
export async function contarLinea(id, lineaId, { contado, observacion = null, recontada = false }) {
  const n = Number(contado);
  if (!Number.isFinite(n) || n < 0) throw new Error('Poné cuánto contaste. Si no hay nada, poné 0.');

  const ref = doc(lineasDe(id), lineaId);
  const d = await getDoc(ref);
  if (!d.exists()) throw new Error('Esa línea no es de este conteo.');
  const l = d.data();

  // UN HUECO VACÍO SE CONFIRMA, NO SE CUENTA. La línea no tiene producto, así
  // que un número ahí no quiere decir nada: si apareció mercadería, se suma
  // con `sumarLoQueAparecio`, que pide qué producto y qué lote es. Esa es la
  // mercadería fantasma, y es el motivo por el que el Bro pasa por el hueco.
  if (l.vacia && n > 0) {
    throw new Error(`${l.ubicacion} figura vacía. Si apareció algo, agregalo con "Apareció algo acá" y decí qué producto es: así queda con su lote y su número, no como una cantidad suelta.`);
  }

  // LA FOTO SE SACA ACÁ, en el momento de contar, no cuando se abrió el conteo.
  //
  // SIN SEÑAL puede no haber foto de hoy: una existencia que el teléfono nunca
  // leyó no está en su cache. Ahí se compara contra la foto de apertura, que
  // viaja adentro de la línea y el teléfono sí tiene, y la línea queda marcada
  // para que el encargado sepa contra qué se comparó. Lo que no se hace nunca
  // es dejar al Bro sin poder anotar lo que contó: contar es el trabajo.
  let esperado;
  let deApertura = false;
  try {
    const hoy = await getDoc(existencia(lineaId));
    esperado = hoy.exists() ? (hoy.data().cantidad || 0) : 0;
  } catch {
    esperado = l.esperadoAlAbrir || 0;
    deApertura = true;
  }

  await updateDoc(ref, {
    esperado,
    deApertura,
    contado: n,
    diferencia: n - esperado,
    contadoPor: firma(),
    contadoEl: serverTimestamp(),
    recontada: recontada || l.recontada || false,
    observacion: observacion || null
  });

  const primeraVez = l.contado === null || l.contado === undefined;
  if (primeraVez) {
    const c = await getDoc(cual(id));
    if (c.exists()) await updateDoc(cual(id), { contadas: (c.data().contadas || 0) + 1, tocado: serverTimestamp() });
  }

  return {
    diferencia: n - esperado,
    // No se le dice cuánto tendría que dar: si se lo decís, el segundo conteo
    // no es un conteo, es copiar el número.
    pedirRecuento: n !== esperado && !(recontada || l.recontada)
  };
}

/**
 * Mercadería que apareció donde el sistema no tenía nada.
 *
 * Es la mitad del valor de un inventario y la razón por la que se camina el
 * depósito en vez de mirar la pantalla: lo que falta se nota solo el día que
 * se va a buscar, pero lo que sobra no se nota nunca.
 */
export async function sumarLoQueAparecio(id, { ubicacion, palletId = null, sku, loteId = null, contado }) {
  if (!ubicacion || !sku) throw new Error('Falta la posición o el producto.');
  const n = Number(contado);
  if (!Number.isFinite(n) || n <= 0) throw new Error('¿Cuántos aparecieron?');

  const lote = MODULOS.lotes ? (loteId || SIN_LOTE) : SIN_LOTE;
  const llave = llaveDeExistencia({ ubicacion, palletId, sku, loteId: lote });

  const ya = await getDoc(doc(lineasDe(id), llave));
  if (ya.exists() && ya.data().contado !== null) {
    throw new Error('Esa combinación ya está contada en este conteo.');
  }

  const hoy = await getDoc(existencia(llave));
  const esperado = hoy.exists() ? (hoy.data().cantidad || 0) : 0;

  await setDoc(doc(lineasDe(id), llave), {
    lineaId: llave,
    ubicacion,
    palletId: palletId || SIN_PALLET,
    sku,
    loteId: lote,
    vencimiento: null,
    esperadoAlAbrir: 0,
    esperado,
    contado: n,
    diferencia: n - esperado,
    contadoPor: firma(),
    contadoEl: serverTimestamp(),
    recontada: false,
    observacion: 'Apareció contando',
    aparecida: true,
    ajustada: false,
    movida: false,
    deApertura: false
  }, { merge: true });

  const c = await getDoc(cual(id));
  if (c.exists()) {
    await updateDoc(cual(id), {
      lineas: (c.data().lineas || 0) + (ya.exists() ? 0 : 1),
      contadas: (c.data().contadas || 0) + 1,
      tocado: serverTimestamp()
    });
  }
  return { llave, diferencia: n - esperado };
}

// ------------------------------------------------------------------- leer
/**
 * UNA LISTA VACÍA SIN SEÑAL NO ES UNA LISTA VACÍA.
 *
 * Cuando el teléfono no tiene señal, Firestore contesta con lo que tiene
 * guardado, y de una colección que nunca leyó eso es: nada. Pero "nada" en un
 * inventario se lee como "ya está todo contado", que es la mentira más cara
 * que puede decir esta pantalla. Si la respuesta vino de la cache y vino
 * vacía, se dice lo que pasa y se explica qué hacer.
 */
async function traerLista(consulta, queEs) {
  const r = await getDocs(consulta);
  if (r.empty && r.metadata?.fromCache) {
    throw new Error(`${queEs} no está en este celular todavía y ahora no hay señal. Abrilo una vez donde tengas señal y después podés seguir sin ella.`);
  }
  return r;
}

export async function lineasDelConteo(id, { paraContar = false } = {}) {
  const r = await traerLista(query(lineasDe(id), orderBy('ubicacion')), 'Este inventario');
  const todas = r.docs.map((d) => ({ lineaId: d.id, ...d.data() }));
  if (!paraContar) return todas;
  const c = await traerConteo(id);
  if (c.modo !== 'ciego') return todas;
  return todas.map((l) => (l.contado === null || l.contado === undefined
    ? { ...l, esperadoAlAbrir: undefined, esperado: undefined }
    : l));
}

export async function traerConteo(id) {
  const d = await getDoc(cual(id));
  if (!d.exists()) throw new Error('No existe ese conteo.');
  return { conteoId: d.id, ...d.data() };
}

/**
 * LAS LÍNEAS QUE SE CONTARON HOY, de donde sale el puntaje de contar.
 *
 * Contar no deja movimiento en el libro porque no mueve mercadería, así que el
 * registro firmado de ese trabajo es la línea: `contadoPor` y `contadoEl`, que
 * escribe `contarLinea`. El puntaje sale de ahí, y por eso sale firmado por el
 * que contó y no por el que apretó cerrar.
 *
 * Se recorren los conteos que se tocaron hoy y no todas las líneas de la base:
 * un conteo viejo puede tener miles de líneas y ninguna es de hoy. Un conteo
 * que se abrió ayer y se sigue contando hoy tiene `tocado` de hoy, así que
 * entra igual; sus líneas de ayer quedan afuera por la fecha de la línea.
 */
export async function lineasContadasDeHoy() {
  const cero = new Date();
  cero.setHours(0, 0, 0, 0);
  const conteos = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'conteos'),
    where('tocado', '>=', cero)));
  const todas = [];
  for (const c of conteos.docs) {
    const r = await getDocs(query(lineasDe(c.id), where('contadoEl', '>=', cero)));
    for (const l of r.docs) todas.push({ conteoId: c.id, lineaId: l.id, ...l.data() });
  }
  return todas;
}

/**
 * LAS LÍNEAS QUE CONTÓ UNA PERSONA HOY. Es lo que mira el Bro en su chapa.
 *
 * Baja SÓLO LAS SUYAS, y eso es lo importante. La primera versión leía todas
 * las líneas contadas del día para adornar un número arriba de la pantalla.
 * Eso cuesta datos en un depósito con mala señal, y además dejaba en el caché
 * del teléfono las líneas de conteos que ese Bro nunca abrió: sin señal su
 * pantalla las mostraba como si las hubiera visto. Lo cantó el banco de los
 * conteos, no el ojo, y una pantalla que miente sin señal es de las peores
 * que hay.
 *
 * NO va por collectionGroup aunque sea la consulta obvia. Una regla de grupo
 * se escribe sobre un comodín de ruta, así que no puede saber de qué empresa
 * es la línea que está dejando leer: en una base con varias empresas adentro,
 * eso abre las líneas de todas. Y hay tres subcolecciones que se llaman
 * `lineas` -conteos, pedidos e importaciones-, así que la consulta de grupo
 * además barre dos que no son de acá. Se recorren los conteos del día, que son
 * pocos, y de cada uno se piden sólo las líneas que firmó esta persona.
 */
export async function misLineasContadasDeHoy(uid) {
  if (!uid) return [];
  const cero = new Date();
  cero.setHours(0, 0, 0, 0);
  const conteos = await getDocs(query(cuales(), where('tocado', '>=', cero)));
  const todas = [];
  for (const c of conteos.docs) {
    const r = await getDocs(query(lineasDe(c.id), where('contadoPor.uid', '==', uid)));
    for (const l of r.docs) {
      const d = l.data();
      const cuando = d.contadoEl?.toMillis ? d.contadoEl.toMillis() : Date.parse(d.contadoEl) || 0;
      if (cuando >= cero.getTime()) todas.push({ conteoId: c.id, lineaId: l.id, ...d });
    }
  }
  return todas;
}

export async function listarConteos({ paraBro = null } = {}) {
  const r = await getDocs(query(cuales(), orderBy('iniciadoEl', 'desc')));
  const todos = r.docs.map((d) => ({ conteoId: d.id, ...d.data() }));
  if (paraBro === null) return todos;
  // Mandar la tarea es dar el permiso: un conteo sin asignar lo puede agarrar
  // el que esté libre, igual que una carga.
  return todos.filter((c) => (!c.asignadoA?.length || c.asignadoA.includes(paraBro))
    && (c.estado === 'abierto' || c.estado === 'pausado'));
}

/** El resumen que se mira al cerrar. */
export function resumir(todas) {
  const contadas = todas.filter((l) => l.contado !== null && l.contado !== undefined);
  const con = contadas.filter((l) => l.diferencia !== 0);
  return {
    lineas: todas.length,
    contadas: contadas.length,
    faltantes: con.filter((l) => l.diferencia < 0),
    sobrantes: con.filter((l) => l.diferencia > 0),
    aparecidas: contadas.filter((l) => l.aparecida),
    exactas: contadas.filter((l) => l.diferencia === 0).length,
    sinAjustar: con.filter((l) => !l.ajustada).length,
    // La plata del inventario: cuántas unidades bailan en total, sin netear.
    unidadesEnJuego: con.reduce((t, l) => t + Math.abs(l.diferencia), 0)
  };
}

// ------------------------------------------------------------------- cerrar
/** NO DEJA CERRAR CON UNA LÍNEA SIN CONTAR: una línea sin contar no es cero. */
export async function cerrarConteo(id) {
  const todas = await lineasDelConteo(id);
  if (!todas.length) throw new Error('Este conteo no tiene ninguna línea.');
  const faltan = todas.filter((l) => l.contado === null || l.contado === undefined);
  if (faltan.length) {
    throw new Error(`Faltan contar ${faltan.length} ${faltan.length === 1 ? 'línea' : 'líneas'}: ${faltan.slice(0, 3).map((l) => `${l.ubicacion} ${l.sku}`).join(', ')}${faltan.length > 3 ? '…' : ''}. Una línea sin contar no es cero.`);
  }
  const r = resumir(todas);
  await updateDoc(cual(id), {
    estado: 'cerrado',
    cerradoPor: firma(),
    cerradoEl: serverTimestamp(),
    tocado: serverTimestamp()
  });

  // Se congela MIENTRAS SE CUENTA, no mientras se decide: terminado el conteo
  // el depósito sigue andando, aunque falte resolver las diferencias. Y si
  // alguien mueve algo en el medio, esa línea no se ajusta sola.
  //
  // Va DESPUÉS de cerrar y entre paréntesis a propósito: el que termina de
  // contar suele ser el Bro, y soltar el depósito es algo que la regla sólo
  // le deja hacer una vez que el conteo está cerrado. Si no se pudo soltar, el
  // conteo igual quedó cerrado y el encargado lo suelta con un botón: lo que
  // no puede pasar es que el trabajo de contar se pierda por esto.
  try {
    await descongelar(id);
  } catch {
    r.quedoFrenado = true;
  }

  // Terminar de contar es trabajo, aunque no deje rastro en el stock: la tarea
  // que mandaba contar esto se cierra sola.
  if (MODULOS.tareas) {
    try {
      const { cerrarLasDe } = await import('./tareas.js');
      await cerrarLasDe({ conteoId: id });
    } catch { /* la tarea queda abierta y se ve abierta */ }
  }
  return r;
}

/** Pausar es soltar el depósito: nadie frena un rack mientras el equipo almuerza. */
/**
 * CANCELAR UN INVENTARIO QUE NO SE VA A HACER.
 *
 * Faltaba, y es el hueco más caro de los que quedaban: un inventario abierto
 * por error sobre todo el depósito no se podía cerrar nunca, porque cerrarlo
 * exige contar todas las líneas. Y si se había abierto con el freno puesto,
 * el depósito quedaba frenado hasta que alguien se diera cuenta.
 *
 * Se cancela el que todavía no ajustó nada. El que ya ajustó movió stock
 * firmado y ése no se cancela: ya pasó.
 */
export async function cancelarConteo(id) {
  const c = await traerConteo(id);
  if (c.estado === 'ajustado') {
    throw new Error('Este inventario ya ajustó stock. No se cancela: lo que se movió está firmado en el libro.');
  }
  const todas = await lineasDelConteo(id);
  const yaAjustadas = todas.filter((l) => l.ajustada).length;
  if (yaAjustadas) {
    throw new Error(`Este inventario ya ajustó ${yaAjustadas} ${yaAjustadas === 1 ? 'línea' : 'líneas'}. Terminá de resolver las otras: lo que ya se movió no se deshace cancelando.`);
  }
  // Soltar el depósito es parte de cancelar: si el freno quedara puesto, nadie
  // podría trabajar por un inventario que ya no existe.
  await descongelar(id);
  await updateDoc(cual(id), {
    estado: 'cancelado',
    canceladoPor: firma(),
    canceladoEl: serverTimestamp(),
    tocado: serverTimestamp()
  });
}

export async function pausarConteo(id, pausado = true) {
  const c = await traerConteo(id);
  if (c.frenado) {
    if (pausado) await descongelar(id);
    else {
      const dentro = await queEntraEnElAlcance(c);
      await congelar({ conteoId: id, ubicaciones: dentro.map((e) => e.ubicacion), todo: c.alcance === 'deposito' });
    }
  }
  await updateDoc(cual(id), { estado: pausado ? 'pausado' : 'abierto', tocado: serverTimestamp() });
}

// ------------------------------------------------------------------ ajustar
/**
 * EL SEGUNDO ACTO, y lo aprueba el admin. Recién acá se mueve el stock.
 *
 * Dos cosas frenan un ajuste, y las dos son de oficio:
 *
 * 1. UNA DIFERENCIA SIN RECONTAR NO SE AJUSTA. La mitad son de contar.
 * 2. UNA LÍNEA QUE SE MOVIÓ DESPUÉS DE CONTADA TAMPOCO. Si el stock de hoy no
 *    es el que había cuando se contó, alguien tocó esa posición: ajustar al
 *    número contado borraría ese movimiento, y el que lo hizo tenía razón.
 */
export async function ajustarLinea(id, lineaId) {
  const ref = doc(lineasDe(id), lineaId);
  const d = await getDoc(ref);
  if (!d.exists()) throw new Error('Esa línea no es de este conteo.');
  const l = d.data();

  if (l.vacia) return { movio: false, porque: 'era un hueco vacío confirmado' };
  if (l.ajustada) throw new Error('Esa línea ya se ajustó. No se ajusta dos veces.');
  if (l.contado === null || l.contado === undefined) throw new Error('Esa línea todavía no se contó.');
  if (l.diferencia === 0) return { movio: false, porque: 'no hay diferencia' };
  if (!l.recontada) {
    throw new Error('Esta diferencia no se recontó. La mitad de las diferencias de un inventario son de contar, no de stock: pedí el recuento antes de ajustar.');
  }

  const hoy = await getDoc(existencia(lineaId));
  const ahora = hoy.exists() ? (hoy.data().cantidad || 0) : 0;
  if (ahora !== l.esperado) {
    await updateDoc(ref, { movida: true });
    throw new Error(`Cuando contaron había ${l.esperado} y ahora hay ${ahora}: alguien movió esta posición después del conteo. Hay que contarla de nuevo; ajustar ahora borraría ese movimiento.`);
  }

  const falta = l.diferencia < 0;
  const donde = { ubicacion: l.ubicacion, palletId: l.palletId };
  const { clave, promesa } = registrarMovimiento({
    tipo: 'ajuste',
    sku: l.sku,
    cantidad: Math.abs(l.diferencia),
    loteId: l.loteId,
    vencimiento: l.vencimiento ?? null,
    motivo: falta ? 'Faltante' : 'Sobrante',
    desde: falta ? donde : null,
    hacia: falta ? null : donde,
    ref: { conteoId: id, lineaId }
  });
  await updateDoc(ref, { ajustada: true, ajusteClave: clave, movida: false });
  return { movio: true, clave, promesa, cantidad: Math.abs(l.diferencia), falta };
}

/**
 * Ajusta todas las que se puedan y DEVUELVE LAS QUE NO. No se calla ninguna:
 * una línea que no se pudo ajustar es justamente la que hay que mirar.
 */
export async function ajustarTodo(id) {
  const todas = await lineasDelConteo(id);
  const hechas = [];
  const quedaron = [];
  for (const l of todas.filter((x) => x.diferencia !== 0 && !x.ajustada)) {
    try {
      await ajustarLinea(id, l.lineaId);
      hechas.push(l.lineaId);
    } catch (e) {
      quedaron.push({ linea: l, porque: e.message });
    }
  }
  if (!quedaron.length) {
    await updateDoc(cual(id), {
      estado: 'ajustado',
      ajustadoPor: firma(),
      ajustadoEl: serverTimestamp(),
      tocado: serverTimestamp()
    });
  }
  return { hechas: hechas.length, quedaron };
}

/** Para volver a contar una línea que se movió o que quedó en duda. */
export async function pedirRecuentoDe(id, lineaId) {
  await updateDoc(doc(lineasDe(id), lineaId), {
    contado: null, esperado: null, diferencia: null, recontada: false, movida: false
  });
  const c = await getDoc(cual(id));
  if (c.exists()) {
    await updateDoc(cual(id), {
      estado: c.data().estado === 'cerrado' ? 'abierto' : c.data().estado,
      contadas: Math.max(0, (c.data().contadas || 0) - 1),
      tocado: serverTimestamp()
    });
  }
}
