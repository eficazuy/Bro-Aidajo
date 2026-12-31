// Los maestros: productos, códigos de barras y ubicaciones.
//
// Las validaciones viven acá y no en las pantallas, así valen igual desde la PC
// del admin, desde el celular del Bro y desde una planilla de cuatrocientas filas.

import {
  camino, db, EMPRESA, MODULOS,
  doc, getDoc, setDoc, updateDoc, collection, getDocs, query, orderBy,
  serverTimestamp, writeLote
} from './nube.js';

// ------------------------------------------------------------------ productos
export const UNIDADES_BASE = ['UN', 'KG', 'LT', 'MT'];

export function revisarProducto(p, { esAlta }) {
  const sku = String(p.sku || '').trim().toUpperCase();
  if (esAlta && !sku) throw new Error('El SKU no puede quedar vacío: es la llave con la que todo lo demás lo nombra.');
  if (sku.length > 32) throw new Error('El SKU no puede pasar de 32 caracteres.');
  if (!String(p.descripcion || '').trim()) throw new Error('Poné la descripción, que es lo que el Bro lee cuando tiene la caja en la mano.');
  if (!UNIDADES_BASE.includes(p.unidadBase)) throw new Error('Elegí en qué unidad se guarda el stock.');

  for (const pr of p.presentaciones || []) {
    if (!String(pr.nombre || '').trim()) throw new Error('Cada presentación necesita un nombre: Unidad, Caja x12, lo que sea.');
    if (pr.unidades !== null && !(pr.unidades > 0)) {
      throw new Error(`"${pr.nombre}": las unidades que trae tienen que ser más que cero, o quedar vacías si no se saben.`);
    }
  }
  const base = (p.presentaciones || []).filter((x) => x.esBase);
  if (base.length !== 1) throw new Error('Una, y sólo una, de las presentaciones es la unidad base.');
  if (base[0].unidades !== 1) throw new Error('La presentación base vale una unidad: las otras se cuentan contra ella.');
  return sku;
}

/**
 * `porTarea` es el número de la tarea con la que el encargado pidió esto.
 * Viaja adentro del documento porque las reglas la leen de ahí: mandar la
 * tarea es dar el permiso, y el permiso vale para esta alta y nada más.
 */
export async function guardarProducto(p, { esAlta, porTarea = null }) {
  const sku = revisarProducto(p, { esAlta });

  // EL SKU NO SE CAMBIA NUNCA. Cada movimiento viejo lo nombra; si cambiara,
  // la trazabilidad se rompería hacia atrás sin que nadie se entere. Uno mal
  // cargado se da de baja y se crea de nuevo.
  const ref = doc(db, 'empresas', EMPRESA.id, 'productos', sku);
  const ya = await getDoc(ref);
  if (esAlta && ya.exists()) throw new Error(`Ya hay un producto con el SKU ${sku}: "${ya.data().descripcion}".`);
  if (!esAlta && !ya.exists()) throw new Error(`No existe ningún producto con el SKU ${sku}.`);

  await reservarCodigos(sku, p.presentaciones || [], ya.exists() ? ya.data() : null, porTarea);

  const datos = {
    sku,
    descripcion: String(p.descripcion).trim(),
    unidadBase: p.unidadBase,
    presentaciones: (p.presentaciones || []).map((x) => ({
      nombre: String(x.nombre).trim(),
      barcode: String(x.barcode || '').trim() || null,
      unidades: x.unidades ?? null,
      esBase: !!x.esBase
    })),
    barcodes: (p.presentaciones || []).map((x) => String(x.barcode || '').trim()).filter(Boolean),
    imagen: p.imagen ?? null,
    controlaLote: MODULOS.lotes ? !!p.controlaLote : false,
    controlaVencimiento: MODULOS.lotes ? !!p.controlaVencimiento : false,
    diasAlertaVencimiento: p.diasAlertaVencimiento ?? null,
    peso: p.peso ?? null,
    volumen: p.volumen ?? null,
    stockMinimo: p.stockMinimo ?? null,
    precio: MODULOS.precios ? (p.precio ?? null) : null,
    activo: p.activo !== false,
    porTarea: porTarea || null,
    tocado: serverTimestamp()
  };
  if (esAlta) datos.creado = serverTimestamp();

  await setDoc(ref, datos, { merge: !esAlta });
  return datos;
}

/** Dar de baja no borra: hay movimientos viejos que nombran este SKU. */
export async function darDeBajaProducto(sku) {
  await updateDoc(doc(db, 'empresas', EMPRESA.id, 'productos', sku), { activo: false, tocado: serverTimestamp() });
}

export async function listarProductos() {
  const r = await getDocs(query(collection(db, 'empresas', EMPRESA.id, 'productos'), orderBy('descripcion')));
  return r.docs.map((d) => ({ ...d.data(), sku: d.id }));
}

// ------------------------------------------------------- códigos de barras
/**
 * Un código es de un solo dueño, y eso lo garantiza la base: el id del
 * documento ES el código. Acá sólo se avisa con nombre y apellido antes de
 * pisarlo, en vez de dejar un código apuntando a dos cosas.
 */
export function limpiarCodigo(codigo) {
  const t = String(codigo || '').trim();
  // Los guiones se sacan sólo si lo que queda son puros números: así un EAN
  // tipeado con guiones encuentra al producto, pero P-04812 conserva el suyo.
  const sinGuiones = t.replace(/[-\s]/g, '');
  return /^\d+$/.test(sinGuiones) ? sinGuiones : t;
}

export async function dueñoDelCodigo(codigo) {
  const c = limpiarCodigo(codigo);
  if (!c) return null;
  const d = await getDoc(doc(db, 'empresas', EMPRESA.id, 'barcodes', c));
  return d.exists() ? { codigo: c, ...d.data() } : null;
}

async function reservarCodigos(sku, presentaciones, anterior, porTarea = null) {
  const nuevos = presentaciones.map((p) => ({ codigo: limpiarCodigo(p.barcode), unidades: p.unidades ?? null })).filter((x) => x.codigo);

  for (const n of nuevos) {
    const d = await dueñoDelCodigo(n.codigo);
    if (d && !(d.tipo === 'producto' && d.ref === sku)) {
      throw new Error(`El código ${n.codigo} ya es de ${d.tipo === 'producto' ? `el producto ${d.ref}` : `la posición ${d.ref}`}. Un código es de uno solo.`);
    }
  }

  const lote = writeLote(db);
  let hayQueEscribir = false;
  for (const n of nuevos) {
    // Si ya estaba y es de este mismo producto, no se vuelve a escribir. No es
    // por ahorrar una escritura: pisar el documento es un update, y un update
    // lo hace sólo el admin, así que un Bro sumando el código de la caja se
    // quedaba afuera por un documento que ya decía lo mismo.
    if (anterior?.barcodes?.includes(n.codigo)) continue;
    lote.set(doc(db, 'empresas', EMPRESA.id, 'barcodes', n.codigo), {
      tipo: 'producto', ref: sku, unidades: n.unidades, porTarea: porTarea || null, creado: serverTimestamp()
    });
    hayQueEscribir = true;
  }
  // Los que este producto tenía y ya no tiene quedan libres.
  for (const viejo of (anterior?.barcodes || [])) {
    if (!nuevos.some((n) => n.codigo === viejo)) {
      lote.delete(doc(db, 'empresas', EMPRESA.id, 'barcodes', viejo));
      hayQueEscribir = true;
    }
  }
  if (!hayQueEscribir) return;
  try {
    await lote.commit();
  } catch (e) {
    if (String(e?.code || '').includes('permission')) {
      throw new Error('Un código que ya estaba cargado lo cambia o lo libera el admin. Vos podés sumar uno nuevo.');
    }
    throw e;
  }
}

// ----------------------------------------------------------------- ubicaciones
export const TIPOS_DE_LUGAR = ['rack', 'piso', 'muelle', 'picking', 'cuarentena', 'transito', 'nombrada'];

/**
 * EL FORMATO LO PONE EL USUARIO. 03-12-B-02, 1C2, MUELLE 1, CÁMARA: todo entra.
 * Si el encargado dice que ese lugar existe, existe, porque él está parado ahí
 * y la plataforma no. Lo único que se rechaza es lo que rompe algo concreto.
 */
export function revisarUbicacion(u) {
  const codigo = String(u.codigo || '').trim().toUpperCase();
  if (!codigo) throw new Error('Poné el nombre de la posición.');
  if (codigo.length > 24) throw new Error('El nombre no puede pasar de 24 caracteres: más largo no entra en una etiqueta.');
  if (!/[A-Z0-9]/i.test(codigo)) throw new Error('El nombre tiene que tener al menos una letra o un número.');
  if (!TIPOS_DE_LUGAR.includes(u.tipo)) throw new Error('Elegí qué clase de lugar es.');
  const cap = u.capacidadPallets;
  if (!(Number.isInteger(cap) && cap >= 1)) throw new Error('¿Cuántos pallets entran ahí? Tiene que ser uno o más.');
  // El nivel 0 existe y es el piso: por eso se admite, y por eso no se valida
  // contra cero como si fuera un error.
  if (u.nivel !== null && u.nivel !== undefined && !(Number.isInteger(u.nivel) && u.nivel >= 0)) {
    throw new Error('El nivel se cuenta de abajo hacia arriba y el 0 es el piso.');
  }
  return codigo;
}

export async function guardarUbicacion(u, { esAlta }) {
  const codigo = revisarUbicacion(u);
  const ref = doc(db, 'empresas', EMPRESA.id, 'ubicaciones', codigo);
  const ya = await getDoc(ref);
  if (esAlta && ya.exists()) throw new Error(`La posición ${codigo} ya existe.`);

  const datos = {
    codigo,
    depositoId: EMPRESA.deposito,
    zona: String(u.zona || '').trim() || null,
    pasillo: String(u.pasillo || '').trim() || null,
    modulo: String(u.modulo || '').trim() || null,
    nivel: u.nivel ?? null,
    hueco: String(u.hueco || '').trim() || null,
    lado: u.lado || null,
    tipo: u.tipo,
    capacidadPallets: u.capacidadPallets,
    ocupados: ya.exists() ? (ya.data().ocupados || 0) : 0,
    estado: u.estado === 'bloqueada' ? 'bloqueada' : 'activa',
    secuenciaPicking: u.secuenciaPicking ?? null,
    pesoMax: u.pesoMax ?? null,
    alturaMax: u.alturaMax ?? null,
    permiteMezclaSku: !!u.permiteMezclaSku,
    permiteMezclaLote: !!u.permiteMezclaLote,
    tocado: serverTimestamp()
  };
  if (!ya.exists()) datos.creada = serverTimestamp();

  await setDoc(ref, datos, { merge: !esAlta });
  return datos;
}

export async function listarUbicaciones() {
  const r = await getDocs(query(collection(db, 'empresas', EMPRESA.id, 'ubicaciones'), orderBy('codigo')));
  return r.docs.map((d) => ({ ...d.data(), codigo: d.id }));
}

/** Las posiciones vacías importan tanto como las ocupadas: son las que dicen dónde hay lugar. */
export function hayLugar(u) {
  return u.estado === 'activa' && (u.ocupados || 0) < u.capacidadPallets;
}
