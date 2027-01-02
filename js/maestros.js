// Los maestros: productos, códigos de barras y ubicaciones.
//
// Las validaciones viven acá y no en las pantallas, así valen igual desde la PC
// del admin, desde el celular del Bro y desde una planilla de cuatrocientas filas.

import {
  camino, db, EMPRESA, MODULOS,
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, orderBy, limit,
  serverTimestamp, writeLote
} from './nube.js';
import { quienSoy } from './sesion.js';

/** Todo lo que queda firmado lleva a la persona, no al aparato. */
const firma = () => {
  const yo = quienSoy.cache;
  if (!yo) throw new Error('No se sabe quién sos: volvé a entrar.');
  return { uid: yo.uid, nombre: yo.nombre || null, numeroBro: yo.numeroBro ?? null, rol: yo.rol || null };
};

// ------------------------------------------------------------------ productos
export const UNIDADES_BASE = ['UN', 'KG', 'LT', 'MT'];

export const CONDICIONES = ['seco', 'frío', 'congelado', 'peligroso'];
export const ROTACIONES = ['FEFO', 'FIFO'];

/**
 * LA FICHA DE UN PRODUCTO, CAMPO POR CAMPO.
 *
 * Está declarada en un solo lugar porque de acá salen tres cosas que antes se
 * escribían por separado y se desincronizaban: qué guarda el motor, qué pinta
 * la ficha y qué columnas entiende la planilla.
 *
 * `como` dice qué clase de dato es; `de` agrupa para la pantalla. Obligatorios
 * hay tres y nada más -SKU, descripción y unidad-, porque una ficha completa
 * el primer día no la llena nadie: el resto se carga después y la lista marca
 * las que están a medio hacer.
 */
export const CAMPOS_DEL_PRODUCTO = [
  { campo: 'descripcionCorta', rotulo: 'Descripción corta, para la etiqueta', como: 'texto', de: 'Identificación' },
  { campo: 'marca', rotulo: 'Marca', como: 'texto', de: 'Identificación' },
  { campo: 'familia', rotulo: 'Familia', como: 'texto', de: 'Identificación' },
  { campo: 'proveedor', rotulo: 'Proveedor', como: 'texto', de: 'Identificación' },
  { campo: 'codigoDelProveedor', rotulo: 'Su código', como: 'texto', de: 'Identificación' },

  { campo: 'cajasPorCamada', rotulo: 'Cajas por camada', como: 'entero', de: 'Embalajes' },
  { campo: 'camadasPorPallet', rotulo: 'Camadas por pallet', como: 'entero', de: 'Embalajes' },

  { campo: 'zonaPreferida', rotulo: 'Zona donde va guardado', como: 'texto', de: 'Almacenamiento' },
  { campo: 'posicionDePicking', rotulo: 'Posición fija de picking', como: 'texto', de: 'Almacenamiento' },
  // CUÁNTO TIENE QUE HABER EN ESE HUECO, que no es lo mismo que el stock
  // mínimo de más abajo. Aquél dice cuándo pedirle al proveedor; estos dos
  // dicen cuándo bajar mercadería de los racks al hueco de donde se prepara.
  // Son dos preguntas distintas y se contestan con números distintos: se puede
  // tener el depósito lleno y el hueco de picking vacío, que es el caso en el
  // que el que prepara camina de más sin que falte nada.
  { campo: 'minimoEnPicking', rotulo: 'Mínimo en el hueco de picking', como: 'numero', de: 'Almacenamiento', soloConPicking: true },
  { campo: 'maximoEnPicking', rotulo: 'Cuánto entra en el hueco', como: 'numero', de: 'Almacenamiento', soloConPicking: true },
  { campo: 'apiladoMaximo', rotulo: 'Cuántos pallets se apilan', como: 'entero', de: 'Almacenamiento' },
  { campo: 'condicion', rotulo: 'Condición', como: 'lista', opciones: CONDICIONES, de: 'Almacenamiento' },

  { campo: 'rotacion', rotulo: 'Cómo rota', como: 'lista', opciones: ROTACIONES, de: 'Lote y vencimiento', soloConLotes: true },
  { campo: 'diasMinimosRecepcion', rotulo: 'Días mínimos para recibir', como: 'entero', de: 'Lote y vencimiento', soloConLotes: true },
  { campo: 'diasMinimosDespacho', rotulo: 'Días mínimos para despachar', como: 'entero', de: 'Lote y vencimiento', soloConLotes: true },
  { campo: 'diasAlertaVencimiento', rotulo: 'Días para avisar', como: 'entero', de: 'Lote y vencimiento', soloConLotes: true },

  { campo: 'stockMinimo', rotulo: 'Stock mínimo', como: 'numero', de: 'Reposición' },
  { campo: 'puntoDeReposicion', rotulo: 'Punto de reposición', como: 'numero', de: 'Reposición' },
  { campo: 'stockMaximo', rotulo: 'Stock máximo', como: 'numero', de: 'Reposición' },

  { campo: 'precio', rotulo: 'Precio de venta, sin IVA', como: 'numero', de: 'Comercial', soloConPrecios: true },
  { campo: 'iva', rotulo: 'IVA, en %', como: 'numero', de: 'Comercial', soloConPrecios: true }
];

/** Una ficha que no sirve para trabajar: se marca en la lista, no se rechaza. */
export function loQueLeFalta(p) {
  const falta = [];
  if (!(p.barcodes || []).length) falta.push('código de barras');
  if (!p.familia) falta.push('familia');
  if (!((p.presentaciones || []).some((x) => !x.esBase))) falta.push('embalaje');
  if (p.peso === null || p.peso === undefined) falta.push('peso');
  return falta;
}

/**
 * NI EL SKU NI UN CÓDIGO LLEVAN BARRA.
 *
 * En esta base el nombre del documento ES el código, y una barra lo parte en
 * carpetas: "A/B/C" se guardaba adentro de dos niveles donde ninguna pantalla
 * lo busca, y "A/B" devolvía un error en inglés del propio Firestore. Se
 * rechaza acá, con el mismo mensaje para productos, códigos, posiciones y
 * clientes, que es donde un nombre se vuelve la llave de un documento.
 */
export function sinBarras(texto, queEs) {
  const t = String(texto || '').trim();
  if (t.includes('/') || t.includes('\\')) {
    throw new Error(`${queEs} no puede llevar una barra: la barra separa carpetas y el dato se guarda donde después nadie lo encuentra.`);
  }
  return t;
}

export function revisarProducto(p, { esAlta }) {
  const sku = sinBarras(String(p.sku || '').trim().toUpperCase(), 'El SKU');
  if (esAlta && !sku) throw new Error('El SKU no puede quedar vacío: es la llave con la que todo lo demás lo nombra.');
  if (sku.length > 32) throw new Error('El SKU no puede pasar de 32 caracteres.');
  if (vino(p, 'descripcion') && !String(p.descripcion || '').trim()) {
    throw new Error('Poné la descripción, que es lo que el Bro lee cuando tiene la caja en la mano.');
  }
  if (esAlta && !String(p.descripcion || '').trim()) {
    throw new Error('Poné la descripción, que es lo que el Bro lee cuando tiene la caja en la mano.');
  }
  if (vino(p, 'unidadBase') && !UNIDADES_BASE.includes(p.unidadBase)) {
    throw new Error('Elegí en qué unidad se guarda el stock.');
  }
  if (esAlta && !UNIDADES_BASE.includes(p.unidadBase)) throw new Error('Elegí en qué unidad se guarda el stock.');

  if (vino(p, 'presentaciones')) {
    for (const pr of p.presentaciones || []) {
      if (!String(pr.nombre || '').trim()) throw new Error('Cada presentación necesita un nombre: Unidad, Caja x12, lo que sea.');
      if (pr.unidades !== null && pr.unidades !== undefined && !(pr.unidades > 0)) {
        throw new Error(`"${pr.nombre}": las unidades que trae tienen que ser más que cero, o quedar vacías si no se saben.`);
      }
    }
    const base = (p.presentaciones || []).filter((x) => x.esBase);
    if (base.length !== 1) throw new Error('Una, y sólo una, de las presentaciones es la unidad base.');
    if (base[0].unidades !== 1) throw new Error('La presentación base vale una unidad: las otras se cuentan contra ella.');
  }
  if (vino(p, 'condicion') && p.condicion && !CONDICIONES.includes(p.condicion)) {
    throw new Error('La condición es seco, frío, congelado o peligroso.');
  }
  return sku;
}

/** Vino en esta llamada, aunque valga null: distinto de "ni lo mencionaron". */
const vino = (p, campo) => Object.prototype.hasOwnProperty.call(p, campo);

/**
 * LO QUE NO SE MANDÓ, NO SE TOCA.
 *
 * Antes se escribía la ficha entera con `?? null` en cada campo, así que el
 * formulario -que tiene la mitad de los campos- le borraba al producto el peso
 * y el stock mínimo que había cargado la planilla, y se comía los embalajes que
 * pasaban de uno. Corregir una letra costaba datos. Ahora se escribe sólo lo
 * que la llamada trae.
 *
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
  const antes = ya.exists() ? ya.data() : null;

  // LA UNIDAD DE STOCK NO SE CAMBIA CON MERCADERÍA CARGADA. Las existencias y
  // el libro entero están contados en esa unidad: cambiarla no convierte nada,
  // le cambia el significado a todos los números que ya están escritos.
  if (antes && vino(p, 'unidadBase') && p.unidadBase !== antes.unidadBase) {
    const donde = await dondeHayDeEste(sku);
    if (donde.length) {
      throw new Error(`No se puede cambiar la unidad de ${sku}: hay mercadería cargada en ${donde.slice(0, 3).join(', ')}${donde.length > 3 ? ` y ${donde.length - 3} más` : ''}. Los números que ya están escritos están contados en ${antes.unidadBase}.`);
    }
  }

  if (vino(p, 'presentaciones')) await reservarCodigos(sku, p.presentaciones || [], antes, porTarea);

  const datos = { sku, tocado: serverTimestamp() };
  const poner = (campo, valor) => { datos[campo] = valor; };

  // Los campos que alguna consulta ordena o filtra se escriben con su nombre a
  // la vista, no por una variable: hay una prueba que lee este archivo como
  // texto para avisar cuando una consulta pide un campo que nadie escribe, y
  // esa prueba es la única red contra una lista que queda vacía para siempre
  // sin dar un solo error.
  if (esAlta || vino(p, 'descripcion')) Object.assign(datos, { descripcion: String(p.descripcion).trim() });
  if (esAlta || vino(p, 'unidadBase')) Object.assign(datos, { unidadBase: p.unidadBase });
  if (esAlta || vino(p, 'presentaciones')) {
    poner('presentaciones', (p.presentaciones || []).map((x) => ({
      nombre: String(x.nombre).trim(),
      barcode: String(x.barcode || '').trim() || null,
      unidades: x.unidades ?? null,
      esBase: !!x.esBase,
      peso: x.peso ?? null,
      largo: x.largo ?? null,
      ancho: x.ancho ?? null,
      alto: x.alto ?? null
    })));
    poner('barcodes', (p.presentaciones || []).map((x) => String(x.barcode || '').trim()).filter(Boolean));
  }
  if (esAlta || vino(p, 'imagen')) poner('imagen', p.imagen ?? null);
  if (esAlta || vino(p, 'peso')) poner('peso', p.peso ?? null);
  if (esAlta || vino(p, 'volumen')) poner('volumen', p.volumen ?? null);
  if (esAlta || vino(p, 'activo')) poner('activo', p.activo !== false);
  if (vino(p, 'controlaLote')) poner('controlaLote', MODULOS.lotes ? !!p.controlaLote : false);
  if (vino(p, 'controlaVencimiento')) poner('controlaVencimiento', MODULOS.lotes ? !!p.controlaVencimiento : false);
  if (esAlta) {
    if (!vino(p, 'controlaLote')) poner('controlaLote', false);
    if (!vino(p, 'controlaVencimiento')) poner('controlaVencimiento', false);
  }
  for (const c of CAMPOS_DEL_PRODUCTO) {
    if (c.soloConLotes && !MODULOS.lotes) continue;
    if (c.soloConPrecios && !MODULOS.precios) continue;
    if (vino(p, c.campo)) poner(c.campo, p[c.campo] ?? null);
    else if (esAlta) poner(c.campo, null);
  }
  if (porTarea) poner('porTarea', porTarea);
  if (esAlta) datos.creado = serverTimestamp();

  await setDoc(ref, datos, { merge: !esAlta });
  return datos;
}

/** En qué posiciones hay mercadería de este producto, para poder decirlo. */
async function dondeHayDeEste(sku) {
  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'existencias'),
    where('sku', '==', sku), where('cantidad', '>', 0)
  ));
  return [...new Set(r.docs.map((d) => d.data().ubicacion))];
}

/**
 * DAR DE BAJA NO BORRA, Y NO ES UN TOQUE.
 *
 * No borra porque hay movimientos viejos que nombran este SKU. Y no es un
 * toque porque un producto con mercadería cargada que desaparece de la lista
 * no hace desaparecer la mercadería: la esconde, y aparece el día del
 * inventario. Pide motivo, mira el stock y dice dónde está.
 *
 * `liberarCodigos` suelta los códigos de barras, para el caso que la pantalla
 * viene prometiendo desde el primer día: un SKU mal cargado se da de baja y se
 * crea de nuevo. Sin esto, el nuevo se rechazaba porque el viejo seguía siendo
 * dueño del código.
 */
export async function darDeBajaProducto(sku, { motivo = '', liberarCodigos = true } = {}) {
  if (!String(motivo || '').trim()) {
    throw new Error('Decí por qué se da de baja: dentro de seis meses, el que lea la ficha va a querer saberlo.');
  }
  const donde = await dondeHayDeEste(sku);
  if (donde.length) {
    throw new Error(`${sku} tiene mercadería cargada en ${donde.slice(0, 3).join(', ')}${donde.length > 3 ? ` y ${donde.length - 3} más` : ''}. Sacala o ajustala primero: darlo de baja no la hace desaparecer, la esconde.`);
  }
  const ref = doc(db, 'empresas', EMPRESA.id, 'productos', sku);
  const d = await getDoc(ref);
  const codigos = d.exists() ? (d.data().barcodes || []) : [];

  const lote = writeLote(db);
  lote.update(ref, {
    activo: false,
    motivoDeBaja: String(motivo).trim(),
    bajaPor: firma(),
    bajaEl: serverTimestamp(),
    tocado: serverTimestamp()
  });
  if (liberarCodigos) {
    for (const c of codigos) lote.delete(doc(db, 'empresas', EMPRESA.id, 'barcodes', c));
  }
  await lote.commit();
  return { codigosLiberados: liberarCodigos ? codigos.length : 0 };
}

/** Lo que se dio de baja por error vuelve, con sus códigos. */
export async function volverAActivarProducto(sku) {
  const ref = doc(db, 'empresas', EMPRESA.id, 'productos', sku);
  const d = await getDoc(ref);
  if (!d.exists()) throw new Error(`No existe ningún producto con el SKU ${sku}.`);
  await reservarCodigos(sku, d.data().presentaciones || [], null, null);
  await updateDoc(ref, {
    activo: true, motivoDeBaja: null, bajaPor: null, bajaEl: null, tocado: serverTimestamp()
  });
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
  const limpio = /^\d+$/.test(sinGuiones) ? sinGuiones : t;
  // Un código es el nombre de un documento, así que tampoco lleva barra.
  return limpio ? sinBarras(limpio, 'Un código de barras') : limpio;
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
  // Lo que el código decía antes, para no reescribir lo que no cambió.
  const comoEstaba = new Map((anterior?.presentaciones || [])
    .map((x) => [limpiarCodigo(x.barcode), x.unidades ?? null]).filter(([c]) => c));

  for (const n of nuevos) {
    // Si ya estaba, es de este mismo producto Y TRAE LAS MISMAS UNIDADES, no se
    // vuelve a escribir. No es por ahorrar una escritura: pisar el documento es
    // un update, y un update lo hace sólo el admin, así que un Bro sumando el
    // código de la caja se quedaba afuera por un documento que ya decía lo
    // mismo.
    //
    // Pero antes alcanzaba con que el código ya estuviera, así que cambiar la
    // caja de 12 a 24 dejaba el escaneo sumando 12: la ficha decía una cosa y
    // el Bro cargaba otra, media carga menos, y nadie se enteraba hasta el
    // inventario. Si cambian las unidades, se reescribe.
    if (anterior?.barcodes?.includes(n.codigo) && comoEstaba.get(n.codigo) === n.unidades) continue;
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
  const codigo = sinBarras(String(u.codigo || '').trim().toUpperCase(), 'El nombre de una posición');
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

  // SÓLO LO QUE LA LLAMADA TRAE, igual que en la ficha del producto.
  //
  // Escribir los veinte campos siempre, tomando lo que no vino como null, le
  // borraba a la posición todo lo que no estaba en el formulario de turno:
  // corregir la zona desde una pantalla que no muestra el peso máximo dejaba la
  // posición sin tope de peso, sin altura, sin lado y aceptando cualquier
  // mezcla. Nadie se entera hasta que el rack aguanta de más.
  //
  // `null` no es cero y tampoco es "borralo": es que no me lo dijeron.
  const vino = (campo) => Object.prototype.hasOwnProperty.call(u, campo);
  const datos = {
    codigo,
    depositoId: EMPRESA.deposito,
    tipo: u.tipo,
    capacidadPallets: u.capacidadPallets,
    ocupados: ya.exists() ? (ya.data().ocupados || 0) : 0,
    tocado: serverTimestamp()
  };
  const siVino = (campo, como = (x) => x ?? null) => { if (vino(campo)) datos[campo] = como(u[campo]); };
  const texto = (x) => String(x || '').trim() || null;
  siVino('zona', texto);
  siVino('pasillo', texto);
  siVino('modulo', texto);
  siVino('hueco', texto);
  siVino('lado');
  siVino('secuenciaPicking');
  siVino('pesoMax');
  siVino('alturaMax');
  siVino('nivel');
  // EL NIVEL EN LETRA. Un rack se numera A, B, C de abajo hacia arriba igual de
  // seguido que 1, 2, 3, y el nivel se guardaba sólo como número: la letra se
  // perdía, la ficha reabría con el nivel vacío y el nombre se recomponía con
  // el hueco en su lugar. 03-12-B-02 se guardaba como 03-12-02-02, que no es un
  // nombre mal escrito: es OTRA posición, y la etiqueta pegada en el rack deja
  // de apuntar a algo que existe.
  siVino('nivelTexto', texto);
  if (vino('estado')) datos.estado = u.estado === 'bloqueada' ? 'bloqueada' : 'activa';
  else if (!ya.exists()) datos.estado = 'activa';
  if (vino('permiteMezclaSku')) datos.permiteMezclaSku = !!u.permiteMezclaSku;
  else if (!ya.exists()) datos.permiteMezclaSku = false;
  if (vino('permiteMezclaLote')) datos.permiteMezclaLote = !!u.permiteMezclaLote;
  else if (!ya.exists()) datos.permiteMezclaLote = false;
  if (!ya.exists()) datos.creada = serverTimestamp();

  await setDoc(ref, datos, { merge: !esAlta });
  return datos;
}

/**
 * EL NOMBRE SE ARMA CON LOS DATOS, no se escribe a mano.
 *
 * En un depósito el nombre de una posición NO es un nombre: es una dirección,
 * y cada pedazo dice algo (pasillo 3, módulo 12, nivel B, hueco 2). Escribirlo
 * a mano en un campo libre tiene dos costos que se pagan siempre: el día 40
 * conviven 03-12-B-02 y 3-12-B-2, que son el mismo hueco con dos nombres; y
 * nadie puede pedir "todo el pasillo 3" porque el pasillo no es un dato, es un
 * pedazo de texto adentro de otro.
 *
 * Los números se completan a dos cifras. Es lo que hace que la lista salga
 * ordenada caminando el depósito y no 1, 10, 11, 2.
 */
export function componerCodigo({ pasillo, modulo, nivel, hueco } = {}) {
  const parte = (v) => {
    const t = String(v ?? '').trim().toUpperCase();
    if (!t) return null;
    return /^\d+$/.test(t) ? t.padStart(2, '0') : t;
  };
  return [parte(pasillo), parte(modulo), parte(nivel), parte(hueco)].filter(Boolean).join('-');
}

/**
 * Un rango de posiciones de una vez.
 *
 * Nadie carga un rack de 240 huecos de a uno, y la planilla obliga a salir de
 * la plataforma para armarla. Un rack es un producto cartesiano: pasillos por
 * módulos por niveles por huecos, y eso se dice en seis campos.
 *
 * El orden de recorrido se numera en el orden en que se generan, que es
 * caminando: pasillo por pasillo, módulo por módulo. Es un punto de partida
 * razonable y se corrige a mano después.
 */
export function expandirRango(desde, hasta) {
  const a = String(desde ?? '').trim().toUpperCase();
  const b = String(hasta ?? '').trim().toUpperCase();
  if (!a) return [''];
  // Un solo valor pasa por la misma regla que el nombre: el 1 es el 01, así
  // el pedazo guardado y el nombre dicen lo mismo.
  const solo = (t) => (/^\d+$/.test(t) ? t.padStart(2, '0') : t);
  if (!b || a === b) return [solo(a)];
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    const [x, y] = [Number(a), Number(b)];
    if (y < x) throw new Error(`El rango ${a} a ${b} va para atrás.`);
    const ancho = Math.max(a.length, b.length, 2);
    return Array.from({ length: y - x + 1 }, (_, i) => String(x + i).padStart(ancho, '0'));
  }
  if (/^[A-Z]$/.test(a) && /^[A-Z]$/.test(b)) {
    const [x, y] = [a.charCodeAt(0), b.charCodeAt(0)];
    if (y < x) throw new Error(`El rango ${a} a ${b} va para atrás.`);
    return Array.from({ length: y - x + 1 }, (_, i) => String.fromCharCode(x + i));
  }
  throw new Error(`No entiendo el rango ${a} a ${b}: o son dos números, o son dos letras sueltas.`);
}

const TOPE_DE_RANGO = 2000;

/** Devuelve los nombres que generaría el rango, sin tocar la base. */
export function nombresDelRango({ pasillos, modulos, niveles, huecos }) {
  const codigos = [];
  for (const p of expandirRango(pasillos?.desde, pasillos?.hasta)) {
    for (const m of expandirRango(modulos?.desde, modulos?.hasta)) {
      for (const n of expandirRango(niveles?.desde, niveles?.hasta)) {
        for (const h of expandirRango(huecos?.desde, huecos?.hasta)) {
          const codigo = componerCodigo({ pasillo: p, modulo: m, nivel: n, hueco: h });
          if (codigo) codigos.push({ codigo, pasillo: p || null, modulo: m || null, nivel: n, hueco: h || null });
          if (codigos.length > TOPE_DE_RANGO) {
            throw new Error(`Son más de ${TOPE_DE_RANGO} posiciones de una vez. Hacelo por zona o por pasillo.`);
          }
        }
      }
    }
  }
  return codigos;
}

export async function crearUbicacionesEnRango(rango) {
  const codigos = nombresDelRango(rango);
  if (!codigos.length) throw new Error('Ese rango no da ninguna posición: llená al menos el pasillo.');
  if (!TIPOS_DE_LUGAR.includes(rango.tipo)) throw new Error('Elegí qué clase de lugar es.');
  const cap = Math.trunc(Number(rango.capacidadPallets || 1));
  if (!(cap >= 1)) throw new Error('¿Cuántos pallets entran en cada hueco?');

  // Las que ya existen NO se pisan: alguien pudo haberles puesto capacidad,
  // bloqueo u orden de recorrido a mano, y un alta masiva no es para borrar eso.
  const ya = new Set((await listarUbicaciones()).map((u) => u.codigo));
  const nuevas = codigos.filter((c) => !ya.has(c.codigo));
  if (!nuevas.length) return { creadas: 0, salteadas: codigos.length };

  let secuencia = Number(rango.secuenciaDesde);
  if (!Number.isFinite(secuencia)) secuencia = null;

  // De a 400, que es menos que el tope de 500 escrituras de un lote.
  for (let i = 0; i < nuevas.length; i += 400) {
    const lote = writeLote(db);
    for (const c of nuevas.slice(i, i + 400)) {
      const nivel = c.nivel === '' || c.nivel === null ? null
        : (/^\d+$/.test(String(c.nivel)) ? Number(c.nivel) : null);
      lote.set(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', c.codigo), {
        codigo: c.codigo,
        depositoId: EMPRESA.deposito,
        zona: String(rango.zona || '').trim() || null,
        pasillo: c.pasillo,
        modulo: c.modulo,
        nivel,
        // El nivel puede ser una letra (B) y entonces el número no existe,
        // pero el nombre sí lo dice: por eso se guarda también como texto.
        nivelTexto: c.nivel === '' ? null : String(c.nivel),
        hueco: c.hueco,
        lado: null,
        tipo: rango.tipo,
        capacidadPallets: cap,
        ocupados: 0,
        estado: 'activa',
        secuenciaPicking: secuencia === null ? null : secuencia++,
        pesoMax: null,
        alturaMax: null,
        permiteMezclaSku: !!rango.permiteMezclaSku,
        permiteMezclaLote: !!rango.permiteMezclaLote,
        creada: serverTimestamp(),
        tocado: serverTimestamp()
      });
    }
    await lote.commit();
  }
  return { creadas: nuevas.length, salteadas: codigos.length - nuevas.length };
}

/**
 * Borrar una posición.
 *
 * Se borra la que no tiene nada: ni mercadería ni un pallet parado encima. La
 * que tuvo algo alguna vez se borra igual, porque el libro de movimientos
 * guarda el nombre como texto y sigue contando la historia aunque el hueco ya
 * no exista. Lo que NO se borra es un lugar con mercadería adentro: eso sería
 * hacer desaparecer stock con un botón, y el stock se mueve con movimientos.
 */
export async function queHayEn(codigo) {
  const existe = query(
    collection(db, 'empresas', EMPRESA.id, 'existencias'),
    where('ubicacion', '==', codigo), where('cantidad', '>', 0), limit(1)
  );
  const pals = query(
    collection(db, 'empresas', EMPRESA.id, 'pallets'),
    where('ubicacion', '==', codigo), limit(1)
  );
  const [e, p] = await Promise.all([getDocs(existe), getDocs(pals)]);
  return { conMercaderia: !e.empty, conPallets: !p.empty };
}

export async function borrarUbicacion(codigo) {
  const { conMercaderia, conPallets } = await queHayEn(codigo);
  if (conMercaderia) {
    throw new Error(`${codigo} tiene mercadería adentro. Sacala o movela primero: borrar la posición no haría desaparecer el stock, lo dejaría escondido.`);
  }
  if (conPallets) {
    throw new Error(`${codigo} tiene un pallet parado ahí. Movelo o desarmalo primero.`);
  }
  await deleteDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', codigo));
}

/**
 * Cambiarle el nombre a una posición.
 *
 * El nombre es el id del documento, así que renombrar es crear la nueva y
 * borrar la vieja. Por eso sólo se puede con la posición vacía: si tuviera
 * mercadería habría que mover cada existencia, y mover mercadería se hace con
 * movimientos firmados y no con un cambio de nombre.
 */
export async function renombrarUbicacion(viejo, nuevo) {
  const codigo = String(nuevo || '').trim().toUpperCase();
  if (!codigo) throw new Error('Poné el nombre nuevo.');
  if (codigo === viejo) return codigo;
  const ya = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', codigo));
  if (ya.exists()) throw new Error(`Ya hay una posición que se llama ${codigo}.`);
  const vieja = await getDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', viejo));
  if (!vieja.exists()) throw new Error(`No existe la posición ${viejo}.`);
  const { conMercaderia, conPallets } = await queHayEn(viejo);
  if (conMercaderia || conPallets) {
    throw new Error(`${viejo} no está vacía, así que no se le puede cambiar el nombre: la etiqueta pegada en el rack dejaría de coincidir con lo que hay adentro. Vaciala primero.`);
  }
  const datos = { ...vieja.data(), codigo, tocado: serverTimestamp() };
  await setDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', codigo), datos);
  await deleteDoc(doc(db, 'empresas', EMPRESA.id, 'ubicaciones', viejo));
  return codigo;
}

export async function listarUbicaciones() {
  const r = await getDocs(query(collection(db, 'empresas', EMPRESA.id, 'ubicaciones'), orderBy('codigo')));
  return r.docs.map((d) => ({ ...d.data(), codigo: d.id }));
}

/** Las posiciones vacías importan tanto como las ocupadas: son las que dicen dónde hay lugar. */
export function hayLugar(u) {
  return u.estado === 'activa' && (u.ocupados || 0) < u.capacidadPallets;
}
