// El control de cargas en el muelle.
//
// LA REGLA QUE ORDENA TODO ESTE ARCHIVO: CONTROLAR NO ES INGRESAR.
//
// Controlar es comparar lo que llegó contra lo que el proveedor dijo que
// mandaba, y dejar la diferencia firmada. No toca el stock. Si la mercadería
// entrara sola al cerrar el control, el faltante de un proveedor se volvería
// stock de la empresa sin que nadie lo mirara, y la diferencia aparecería
// recién en el inventario de fin de año, cuando ya no hay a quién reclamarle.
//
// El ingreso es un SEGUNDO ACTO y lo aprueba el admin, no el Bro que controló:
// el que recibe la mercadería no puede ser el único que decide que lo que falta
// ya es problema de la empresa.

import {
  db, EMPRESA, MODULOS,
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, orderBy,
  serverTimestamp, writeLote
} from './nube.js';
import { quienSoy } from './sesion.js';
import { registrarMovimiento, loteDe, mandarLote, SIN_PALLET } from './stock.js';

export const TIPOS_DE_CARGA = ['importación', 'compra local', 'devolución', 'transferencia'];

export const ESTADOS = {
  anunciada: 'Anunciada, todavía no llegó',
  'en control': 'La están controlando en el muelle',
  'cerrada ok': 'Controlada, llegó todo',
  'cerrada con diferencias': 'Controlada, con diferencias',
  ingresada: 'Ingresada al stock'
};

const firma = () => {
  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');
  return { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null };
};

const cuales = () => collection(db, 'empresas', EMPRESA.id, 'importaciones');
const cual = (id) => doc(db, 'empresas', EMPRESA.id, 'importaciones', id);
const lineasDe = (id) => collection(db, 'empresas', EMPRESA.id, 'importaciones', id, 'lineas');

// ------------------------------------------------------------------ anunciar
export async function anunciar({ tipo, proveedor, referencia = {}, eta = null, asignadaA = null, incoterm = null }) {
  if (!String(proveedor || '').trim()) throw new Error('¿De quién viene la carga?');
  if (!TIPOS_DE_CARGA.includes(tipo)) throw new Error('Elegí qué clase de carga es.');

  const id = `C-${Date.now().toString(36).toUpperCase()}`;
  await setDoc(cual(id), {
    importacionId: id,
    depositoId: EMPRESA.deposito,
    tipo,
    proveedor: String(proveedor).trim(),
    referencia: {
      remito: referencia.remito || null,
      factura: referencia.factura || null,
      embarque: referencia.embarque || null,
      contenedor: referencia.contenedor || null,
      buque: referencia.buque || null,
      bl: referencia.bl || null
    },
    eta: eta || null,
    llegada: null,
    estado: 'anunciada',
    asignadaA: asignadaA ?? null,
    creadaPor: firma(),
    creadaEl: serverTimestamp(),
    cerradaPor: null,
    cerradaEl: null,
    ingresadaPor: null,
    ingresadaEl: null,
    incoterm: incoterm || null,
    lineas: 0,
    tocado: serverTimestamp()
  });
  return id;
}

/** Las líneas del remito, tal como el proveedor dice que vienen. */
export async function anotarLineas(id, filas) {
  const lote = writeLote(db);
  let n = 0;
  for (const f of filas) {
    if (!f.sku || !(Number(f.cantidadEsperada) > 0)) continue;
    const lineaId = `${f.sku}__${f.loteEsperado || 'SIN-LOTE'}`.replace(/\//g, '-');
    lote.set(doc(lineasDe(id), lineaId), {
      lineaId,
      sku: f.sku,
      descripcionProveedor: f.descripcionProveedor || null,
      loteEsperado: MODULOS.lotes ? (f.loteEsperado || null) : null,
      vencimientoEsperado: MODULOS.lotes ? (f.vencimientoEsperado || null) : null,
      cantidadEsperada: Number(f.cantidadEsperada),
      presentacion: f.presentacion || null,
      unidadesPorPresentacion: f.unidadesPorPresentacion ?? null,
      cantidadContada: null,     // null NO es cero: es que todavía nadie contó
      contadaPor: null,
      contadaEl: null,
      diferencia: null,
      observacion: null,
      cerrada: false
    }, { merge: true });
    n++;
  }
  lote.update(cual(id), { lineas: n, tocado: serverTimestamp() });
  await lote.commit();
  return n;
}

/**
 * UNA LÍNEA A MANO.
 *
 * La planilla sirve para el contenedor de ochenta líneas, pero el remito de
 * tres renglones que trae la camioneta del proveedor local no tiene planilla:
 * tiene un papel. Obligar a armar un CSV para anotar tres productos es
 * mandarlo a Excel, y el que va a Excel no vuelve.
 *
 * Es la misma función que usa la planilla, con una fila sola.
 */
export async function agregarLinea(id, fila) {
  if (!fila.sku) throw new Error('¿Qué producto es?');
  if (!(Number(fila.cantidadEsperada) > 0)) throw new Error('¿Cuántos dice el remito que vienen?');
  const c = await traerCarga(id);
  if (c.estado === 'ingresada') throw new Error('Esta carga ya entró al stock: no se le agregan líneas.');
  const lineaId = `${fila.sku}__${fila.loteEsperado || 'SIN-LOTE'}`.replace(/\//g, '-');
  const ya = await getDoc(doc(lineasDe(id), lineaId));
  if (ya.exists() && ya.data().cerrada) {
    throw new Error('Esa línea ya está contada y cerrada. Corregila desde la línea, no agregándola de nuevo.');
  }
  await anotarLineas(id, [fila]);
  return lineaId;
}

/**
 * Borrar una línea mal anotada. Lo que el proveedor dijo que mandaba lo
 * escribe el admin, así que también es el que lo corrige; una línea ya contada
 * no se borra, porque borrarla sería tapar una diferencia que alguien firmó.
 */
export async function borrarLinea(id, lineaId) {
  const d = await getDoc(doc(lineasDe(id), lineaId));
  if (!d.exists()) return;
  if (d.data().cantidadContada !== null && d.data().cantidadContada !== undefined) {
    throw new Error('Esa línea ya se contó. Borrarla taparía una diferencia firmada: corregí la cantidad contada o cerrá el control con la diferencia.');
  }
  await deleteDoc(doc(lineasDe(id), lineaId));
  const quedan = await getDocs(lineasDe(id));
  await updateDoc(cual(id), { lineas: quedan.size, tocado: serverTimestamp() });
}

/**
 * Borrar una carga entera. Es para la que se anunció mal o nunca llegó.
 * La que ya entró al stock no se borra: hay movimientos firmados que la
 * nombran, y el libro no se edita.
 */
export async function borrarCarga(id) {
  const c = await traerCarga(id);
  if (c.estado === 'ingresada') {
    throw new Error('Esta carga ya entró al stock. No se borra: la mercadería está adentro y el libro la nombra.');
  }
  const ls = await getDocs(lineasDe(id));
  const lote = writeLote(db);
  ls.docs.forEach((d) => lote.delete(d.ref));
  lote.delete(cual(id));
  await lote.commit();
}

// ------------------------------------------------------------------ controlar
/**
 * LO ESPERADO NO SE MUESTRA HASTA QUE SE ESCRIBE LO CONTADO. Acá el conteo a
 * ciegas importa más que en el inventario, porque hay un proveedor a quien
 * reclamarle: si el Bro ve "vienen 120" antes de contar, cuenta hasta 120.
 *
 * Esta función devuelve las líneas SIN la cantidad esperada mientras no estén
 * contadas, así la pantalla no tiene el número ni para mostrarlo sin querer.
 *
 * DICHO DE FRENTE: esto es disciplina de la app, NO un candado. El número está
 * en el documento y el teléfono del Bro puede leerlo, así que alguien que se
 * ponga a buscarlo lo encuentra. Esconderlo de verdad pide guardarlo donde el
 * Bro no pueda leer, y eso cuesta dos cosas que valen más: que el teléfono
 * pueda comparar solo, que es lo que le permite pedir un recuento cuando no
 * coincide, y que todo esto siga andando sin señal. La trampa que sí frena es
 * otra: quién contó queda firmado en cada línea, y el recuento también.
 */
export async function lineasParaControlar(id) {
  const r = await getDocs(query(lineasDe(id), orderBy('sku')));
  return r.docs.map((d) => {
    const l = { lineaId: d.id, ...d.data() };
    return l.cerrada ? l : { ...l, cantidadEsperada: undefined, loteEsperado: undefined, vencimientoEsperado: undefined };
  });
}

/** Lo que ve el admin: todo, porque es el que lo anotó. */
export async function lineas(id) {
  const r = await getDocs(query(lineasDe(id), orderBy('sku')));
  return r.docs.map((d) => ({ lineaId: d.id, ...d.data() }));
}

/**
 * Se guarda DE A UNA LÍNEA, porque en una descarga interrumpen: suena el
 * teléfono, llega otro camión, hay que firmarle algo al chofer. Lo contado
 * hasta ahí tiene que quedar guardado.
 */
export async function contarLinea(id, lineaId, { cantidadContada, observacion = null, recontada = false }) {
  const n = Number(cantidadContada);
  if (!Number.isFinite(n) || n < 0) throw new Error('Poné cuántos contaste. Si no llegó nada, poné 0.');

  const ref = doc(lineasDe(id), lineaId);
  const d = await getDoc(ref);
  if (!d.exists()) throw new Error('Esa línea no está en esta carga.');
  const l = d.data();

  await updateDoc(ref, {
    cantidadContada: n,
    contadaPor: firma(),
    contadaEl: serverTimestamp(),
    diferencia: n - l.cantidadEsperada,
    observacion: observacion || null,
    recontada: recontada || l.recontada || false,
    cerrada: true
  });

  // La carga pasa a "en control" sola con la primera línea contada.
  const imp = await getDoc(cual(id));
  if (imp.exists() && imp.data().estado === 'anunciada') {
    await updateDoc(cual(id), { estado: 'en control', llegada: serverTimestamp(), tocado: serverTimestamp() });
  }
  return {
    diferencia: n - l.cantidadEsperada,
    esperada: l.cantidadEsperada,
    // Si no coincide, lo primero que se hace en un muelle es contar de nuevo,
    // SIN decirle cuánto tendría que dar. La mitad de las diferencias de un
    // remito son de contar, no de lo que mandó el proveedor.
    pedirRecuento: n !== l.cantidadEsperada && !(recontada || l.recontada)
  };
}

/** NO DEJA CERRAR CON UNA LÍNEA SIN CONTAR: una línea sin contar no es cero. */
export async function cerrarControl(id) {
  const todas = await lineas(id);
  if (!todas.length) throw new Error('Esta carga no tiene ninguna línea anotada.');
  const faltan = todas.filter((l) => !l.cerrada);
  if (faltan.length) {
    throw new Error(`Faltan contar ${faltan.length} ${faltan.length === 1 ? 'línea' : 'líneas'}: ${faltan.slice(0, 3).map((l) => l.sku).join(', ')}${faltan.length > 3 ? '…' : ''}. Una línea sin contar no es cero.`);
  }
  const conDiferencia = todas.filter((l) => l.diferencia !== 0);
  await updateDoc(cual(id), {
    estado: conDiferencia.length ? 'cerrada con diferencias' : 'cerrada ok',
    cerradaPor: firma(),
    cerradaEl: serverTimestamp(),
    tocado: serverTimestamp()
  });

  // Controlar la carga era la tarea: queda hecha con el trabajo, no con un tilde.
  if (MODULOS.tareas) {
    try {
      const { cerrarLasDe } = await import('./tareas.js');
      await cerrarLasDe({ importacionId: id });
    } catch { /* la tarea queda abierta y se ve abierta */ }
  }
  return { diferencias: conDiferencia.length, lineas: todas.length };
}

// -------------------------------------------------------------- ingresar
/**
 * EL SEGUNDO ACTO, y lo aprueba el admin. Recién acá se mueve el stock, y
 * entra LO QUE SE CONTÓ, no lo que el proveedor dijo que mandaba. Esa es toda
 * la diferencia: la plataforma nunca ingresa un número que nadie vio.
 */
export async function ingresarAlStock(id, { ubicacion, palletId = null }) {
  const imp = await getDoc(cual(id));
  if (!imp.exists()) throw new Error('No existe esa carga.');
  const i = imp.data();
  if (i.estado === 'ingresada') throw new Error('Esta carga ya se ingresó al stock. No se ingresa dos veces.');
  if (!String(i.estado).startsWith('cerrada')) throw new Error('Primero hay que terminar de controlarla en el muelle.');
  if (!ubicacion) throw new Error('¿A qué posición entra?');

  const u = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', ubicacion));
  if (!u.exists()) throw new Error(`La posición ${ubicacion} no existe.`);

  const todas = await lineas(id);

  // UNA CARGA ENTRA UNA SOLA VEZ, aunque se toque el botón dos veces con mala
  // red. Todo va en una sola tanda -los movimientos, las existencias y el
  // estado de la carga- y cada movimiento lleva su nombre ya escrito:
  // ING-I-0001-CER-473. El segundo toque choca contra el primero y la base lo
  // rechaza, porque un movimiento no se puede pisar. Antes la clave era al
  // azar: dos toques eran dos movimientos y entraba el doble de mercadería.
  const lote = writeLote(db);
  let entraron = 0;
  for (const l of todas) {
    if (!l.cantidadContada) continue;   // lo que no llegó, no entra
    registrarMovimiento({
      tipo: 'recepcion',
      sku: l.sku,
      cantidad: l.cantidadContada,
      loteId: loteDe({ sku: l.sku, lote: l.loteEsperado, vencimiento: l.vencimientoEsperado }),
      vencimiento: l.vencimientoEsperado || null,
      presentacion: l.presentacion,
      bultos: l.unidadesPorPresentacion ? l.cantidadContada / l.unidadesPorPresentacion : null,
      hacia: { ubicacion, palletId: palletId || SIN_PALLET },
      ref: { importacionId: id },
      clave: `ING-${id}-${l.sku}`.replaceAll('/', '-').slice(0, 1400),
      lote
    });
    entraron++;
  }

  lote.update(cual(id), {
    estado: 'ingresada',
    ingresadaPor: firma(),
    ingresadaEl: serverTimestamp(),
    tocado: serverTimestamp()
  });
  await mandarLote(lote, (e) => (
    /permission|PERMISSION_DENIED|already exists|insufficient/i.test(String(e?.message || e))
      ? new Error('Esta carga ya se ingresó al stock. No entró dos veces.')
      : e
  ));
  return entraron;
}

// ----------------------------------------------------------------- leer
export async function traerCarga(id) {
  const d = await getDoc(cual(id));
  if (!d.exists()) throw new Error('No existe esa carga.');
  return { importacionId: d.id, ...d.data() };
}

export async function listarCargas({ paraBro = null } = {}) {
  const r = await getDocs(query(cuales(), orderBy('creadaEl', 'desc')));
  const todas = r.docs.map((d) => ({ importacionId: d.id, ...d.data() }));
  if (paraBro === null) return todas;
  // Al Bro se le muestran las suyas y las que no son de nadie: MANDAR LA TAREA
  // ES DAR EL PERMISO, y una carga sin asignar la puede agarrar el que esté.
  // == null a propósito: sin asignar es tanto null como un documento viejo o
  // importado que nunca tuvo el campo. Con === null, esa carga desaparecía de
  // la pantalla del Bro sin que nadie se enterara.
  return todas.filter((c) => (c.asignadaA == null || c.asignadaA === paraBro) && c.estado !== 'ingresada');
}

/** El resumen que se mira al cerrar: qué faltó, qué sobró y de qué. */
export function resumir(todas) {
  const contadas = todas.filter((l) => l.cerrada);
  return {
    lineas: todas.length,
    contadas: contadas.length,
    faltantes: contadas.filter((l) => l.diferencia < 0),
    sobrantes: contadas.filter((l) => l.diferencia > 0),
    exactas: contadas.filter((l) => l.diferencia === 0).length
  };
}
