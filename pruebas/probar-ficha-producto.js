// Banco de la etapa 3: LA FICHA DE PRODUCTO.
//
// La ficha de hoy tiene código, descripción, unidad, un embalaje, dos tildes y
// precio. Con eso no se puede calcular un pallet, elegir una posición ni avisar
// un faltante. Y peor: corregir una letra borra lo que se había cargado por
// planilla.
//
// Cada caso entra por la misma puerta que el usuario: o toca el botón, o llama
// la misma función que ese botón llama, con la sesión iniciada.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8099';
const DUENIO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

let bien = 0, mal = 0;
const fallas = [];
const afirmar = (ok, que) => { if (ok) bien++; else { mal++; fallas.push(que); } };

const valor = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valor(x)])) } };
  return { stringValue: String(v) };
};
const crudo = (f) => {
  if (!f) return null;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return f.doubleValue;
  if ('stringValue' in f) return f.stringValue;
  if ('timestampValue' in f) return f.timestampValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('nullValue' in f) return null;
  if ('mapValue' in f) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, crudo(v)]));
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(crudo);
  return null;
};

async function vaciar() {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROYECTO}/accounts`, { method: 'DELETE' });
}
async function sembrar(ruta, datos, soloEstos = null) {
  const mascara = soloEstos ? `?${soloEstos.map((c) => `updateMask.fieldPaths=${c}`).join('&')}` : '';
  const r = await fetch(`${FIRESTORE}/${ruta}${mascara}`, {
    method: 'PATCH', headers: DUENIO,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, valor(v)])) })
  });
  if (!r.ok) throw new Error(`no se pudo sembrar ${ruta}: ${r.status} ${await r.text()}`);
}
async function crearCuenta(correo, clave) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: correo, password: clave, returnSecureToken: true })
  });
  const d = await r.json();
  if (!d.localId) throw new Error(`no se pudo crear la cuenta: ${JSON.stringify(d)}`);
  return d;
}
async function listar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=300`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).map((x) => ({
    id: decodeURIComponent(x.name.split('/').pop()),
    ...Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, crudo(v)]))
  }));
}
const leer = async (ruta) => {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, crudo(v)]));
};
async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8099', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

/** El motor, llamado desde la página con la sesión puesta. */
async function enElMotor(pagina, modulo, fn, arg) {
  return pagina.evaluate(async ({ modulo, fn, arg }) => {
    try {
      const m = await import(`./js/${modulo}`);
      const r = await m[fn](...(Array.isArray(arg) ? arg : [arg]));
      if (r?.promesa) await r.promesa;
      return { ok: true, dato: JSON.parse(JSON.stringify(r ?? null)) };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  }, { modulo, fn, arg });
}

/**
 * Escribir DERECHO a la base, con la sesión del admin y sin pasar por el
 * motor. Es la única forma de probar que lo que frena algo es la regla y no la
 * pantalla: el que entra por la consola de Firebase o por un script escribe
 * así, sin que ninguna validación nuestra le salga al paso.
 */
async function derechoALaBase(pagina, camino, datos) {
  return pagina.evaluate(async ({ camino, datos }) => {
    try {
      const n = await import('./js/nube.js');
      await n.updateDoc(n.doc(n.db, ...camino.split('/')), datos);
      return { ok: true };
    } catch (e) { return { ok: false, error: `${e?.code || ''} ${e?.message || e}`.trim() }; }
  }, { camino, datos });
}

const servidores = [];
const navegadores = [];

try {
  servidores.push(servir());
  await new Promise((r) => setTimeout(r, 900));
  await vaciar();

  const admin = await crearCuenta('jefe@acme.uy', 'una-clave-larga');
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: {
      brosDanAltas: true, conteoCiego: 'opcional', fefo: 'sugerido',
      permiteStockNegativo: false, diasMinimosDespacho: 0,
      modulos: { pedidos: true, precios: true, lotes: true, pallets: true, conteos: true, tareas: true }
    }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'jefe', rol: 'admin', numeroBro: null,
    nombre: 'Laura', activo: true, codigo: null
  });
  await sembrar('empresas/empresa/miembros/jefe', {
    miembroId: 'jefe', rol: 'admin', nombre: 'Laura', activo: true, uids: [admin.localId], numeroBro: null, codigo: null
  });

  // UN PRODUCTO COMO LO DEJA UNA PLANILLA: con peso, stock mínimo y tres
  // niveles de embalaje. Es el caso que rompía la ficha.
  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [
      { nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' },
      { nombre: 'Caja x12', unidades: 12, esBase: false, barcode: '7730111000128' },
      { nombre: 'Pallet x600', unidades: 600, esBase: false, barcode: '7730111000609' }
    ],
    barcodes: ['7730111000111', '7730111000128', '7730111000609'],
    controlaLote: true, controlaVencimiento: true, precio: 48,
    peso: 0.52, stockMinimo: 240
  });
  await sembrar('empresas/empresa/barcodes/7730111000128', { tipo: 'producto', ref: 'CER-473', unidades: 12 });
  await sembrar('empresas/empresa/barcodes/7730111000111', { tipo: 'producto', ref: 'CER-473', unidades: 1 });
  await sembrar('empresas/empresa/barcodes/7730111000609', { tipo: 'producto', ref: 'CER-473', unidades: 600 });
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false
  });
  await sembrar('empresas/empresa/productos/VIE-001', {
    sku: 'VIE-001', descripcion: 'Producto viejo que ya no se vende', unidadBase: 'UN',
    activo: false, presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000999' }],
    barcodes: ['7730111000999']
  });
  await sembrar('empresas/empresa/barcodes/7730111000999', { tipo: 'producto', ref: 'VIE-001', unidades: 1 });

  for (const [codigo, zona, tipo, secuencia] of [
    ['03-12-B-01', 'Almacén', 'rack', 300],
    ['05-02-A-01', 'Almacén', 'rack', 120]
  ]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo, capacidadPallets: 6, ocupados: 0,
      estado: 'activa', secuenciaPicking: secuencia, permiteMezclaSku: true, permiteMezclaLote: true
    });
  }

  const navegador = await chromium.launch();
  navegadores.push(navegador);
  const ctx = await navegador.newContext({ timezoneId: 'America/Montevideo', locale: 'es-UY' });
  const pc = await ctx.newPage();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav', { timeout: 25000 });

  const irAProductos = async () => {
    await pc.click('[data-ir="productos"]');
    await pc.waitForSelector('[data-sku]', { timeout: 20000 });
  };
  const abrirFicha = async (sku) => {
    await irAProductos();
    await pc.click(`[data-sku="${sku}"]`);
    await pc.waitForSelector('#descripcion, #editar', { timeout: 15000 });
  };

  // ======================================================= 3.1 qué tiene que tener
  //
  // Sin estos datos no se puede calcular un pallet, elegir una posición ni
  // avisar un faltante: son el trabajo de todos los días, no un lujo de ficha.
  await abrirFicha('CER-473');
  // La ficha se abre en modo lectura: se mira muchas más veces de las que se
  // corrige. Para cambiar algo hay que decir que se va a editar.
  const aEditar = await pc.waitForSelector('#editar', { timeout: 10000 }).catch(() => null);
  afirmar(!!aEditar, 'la ficha no se abre en modo lectura con un botón de editar');
  if (aEditar) {
    await aEditar.click();
    await pc.waitForSelector('#descripcion:not([disabled])', { timeout: 10000 });
  }
  const hayCampo = async (id) => pc.isVisible(`#${id}`).catch(() => false);
  for (const [campo, para] of [
    ['marca', 'la marca'],
    ['familia', 'la familia, que es como se agrupa un depósito'],
    ['proveedor', 'el proveedor'],
    ['zonaPreferida', 'la zona donde va guardado'],
    ['condicion', 'la condición: seco, frío, congelado o peligroso'],
    ['apiladoMaximo', 'cuántos pallets se pueden apilar'],
    ['diasMinimosDespacho', 'los días mínimos para despachar'],
    ['stockMinimo', 'el stock mínimo'],
    ['puntoDeReposicion', 'el punto de reposición']
  ]) {
    afirmar(await hayCampo(campo), `la ficha no tiene dónde cargar ${para}`);
  }

  // ======================================================= 3.2 cómo se tiene que ver
  afirmar(await pc.isVisible('.ficha-encabezado'),
    'la ficha no tiene encabezado fijo con la foto, el nombre, el SKU y el stock');
  afirmar((await pc.locator('[data-solapa]').count()) >= 3,
    'la ficha no tiene solapas: Ficha, Stock y posiciones, Movimientos');
  // El botón de guardar tiene que estar a la vista sin bajar: la ficha mide más
  // de mil pixeles de alto y el que la llena no sabe si quedó guardada.
  const guardarALaVista = await pc.evaluate(() => {
    const b = document.querySelector('#guardar');
    if (!b) return false;
    const r = b.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight + 1;
  });
  afirmar(guardarALaVista, 'hay que bajar hasta el fondo de la ficha para encontrar el botón de guardar');

  // ======================================================= 3.3.1 editar no borra
  //
  // Corregir una letra dejaba en blanco el peso y el stock mínimo cargados por
  // planilla, y se comía los embalajes que pasaban de uno: el formulario no los
  // mandaba y el motor los escribía como null.
  await pc.fill('#descripcion', 'Cerveza rubia 473 cc (lata)');
  await pc.click('#guardar');
  await hastaQue(async () => (await leer('empresas/empresa/productos/CER-473'))?.descripcion?.includes('lata'));

  const despues = await leer('empresas/empresa/productos/CER-473');
  afirmar(despues?.peso === 0.52, `corregir la descripción borró el peso: quedó en ${despues?.peso}`);
  afirmar(despues?.stockMinimo === 240, `corregir la descripción borró el stock mínimo: quedó en ${despues?.stockMinimo}`);
  afirmar((despues?.presentaciones || []).length === 3,
    `corregir la descripción se comió embalajes: quedaron ${(despues?.presentaciones || []).length} de 3`);

  // Y LO MISMO DESDE CUALQUIER OTRA PUERTA. La ficha hoy manda todos los
  // campos, así que por ahí sola la falla ya no se ve; pero el mismo motor lo
  // llaman la planilla, el celular y la pantalla de tareas, cada uno con la
  // mitad de los datos. Lo que no se mandó, no se toca: si no, el que corrige
  // el nombre desde el celular le borra al producto el peso y la reposición.
  const aMedias = await enElMotor(pc, 'maestros.js', 'guardarProducto', [
    { sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc (lata)' }, { esAlta: false }
  ]);
  afirmar(aMedias.ok, `no se pudo corregir sólo la descripción: ${aMedias.error}`);
  const trasElParcial = await leer('empresas/empresa/productos/CER-473');
  afirmar(trasElParcial?.peso === 0.52,
    `guardar sólo la descripción borró el peso: quedó en ${trasElParcial?.peso}`);
  afirmar(trasElParcial?.stockMinimo === 240,
    `guardar sólo la descripción borró el stock mínimo: quedó en ${trasElParcial?.stockMinimo}`);
  afirmar((trasElParcial?.presentaciones || []).length === 3,
    `guardar sólo la descripción se comió los embalajes: quedaron ${(trasElParcial?.presentaciones || []).length} de 3`);

  // ======================================================= 3.3.2 cambiar la caja cambia el escaneo
  //
  // La ficha decía 24 y el código de barras seguía sumando 12: el Bro escanea
  // una caja y entran la mitad de las unidades que entraron de verdad.
  const cambio = await enElMotor(pc, 'maestros.js', 'guardarProducto', [{
    sku: 'CER-473',
    descripcion: 'Cerveza rubia 473 cc (lata)',
    unidadBase: 'UN',
    presentaciones: [
      { nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' },
      { nombre: 'Caja x24', unidades: 24, esBase: false, barcode: '7730111000128' }
    ]
  }, { esAlta: false }]);
  afirmar(cambio.ok, `no se pudo cambiar el embalaje: ${cambio.error}`);
  await hastaQue(async () => (await leer('empresas/empresa/barcodes/7730111000128'))?.unidades === 24, 20);
  const elCodigo = await leer('empresas/empresa/barcodes/7730111000128');
  afirmar(elCodigo?.unidades === 24,
    `la caja pasó de 12 a 24 y el escaneo sigue sumando ${elCodigo?.unidades}: entra la mitad de lo que llegó`);

  // ======================================================= 3.3.4 la unidad no se cambia con stock
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', {
    tipo: 'recepcion', sku: 'AGU-2L', cantidad: 100, loteId: 'SIN-LOTE', vencimiento: null,
    hacia: { ubicacion: '05-02-A-01', palletId: 'SIN-PALLET' }
  });
  await hastaQue(async () => (await listar('existencias')).some((e) => e.sku === 'AGU-2L' && e.cantidad === 100));

  const cambioDeUnidad = await enElMotor(pc, 'maestros.js', 'guardarProducto', [{
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'LT',
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }]
  }, { esAlta: false }]);
  afirmar(!cambioDeUnidad.ok,
    'se cambió la unidad de stock de un producto que tiene mercadería cargada: los 100 que había pasan a significar otra cosa');
  if (!cambioDeUnidad.ok) {
    afirmar(/stock|movimiento|mercader/i.test(cambioDeUnidad.error),
      `el aviso de la unidad bloqueada no dice por qué: "${cambioDeUnidad.error}"`);
  }

  // ======================================================= 3.3.5 la barra no entra en un SKU
  //
  // Un SKU con dos barras se guardaba en un lugar donde nadie lo ve, y con una
  // sola daba un error en inglés.
  const conBarra = await enElMotor(pc, 'maestros.js', 'guardarProducto', [{
    sku: 'A/B/C', descripcion: 'Uno con barras', unidadBase: 'UN',
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: null }]
  }, { esAlta: true }]);
  afirmar(!conBarra.ok, 'se guardó un producto con barras en el SKU, donde nadie lo ve');
  afirmar(/barra|\//.test(conBarra.error || '') && !/invalid|segment|document path/i.test(conBarra.error || ''),
    `el SKU con barra se rechaza con un error en inglés: "${conBarra.error}"`);

  const posicionConBarra = await enElMotor(pc, 'maestros.js', 'guardarUbicacion', [{
    codigo: 'A/B', zona: 'Almacén', tipo: 'rack', capacidadPallets: 1, estado: 'activa'
  }, { esAlta: true }]);
  afirmar(!posicionConBarra.ok && /barra|\//.test(posicionConBarra.error || ''),
    `una posición con barra en el código tiene que rechazarse con un mensaje claro: "${posicionConBarra.error}"`);

  // ======================================================= 3.4 dados de baja
  await irAProductos();
  for (const filtro of ['activos', 'baja', 'incompletos', 'todos']) {
    afirmar(await pc.isVisible(`[data-filtro="${filtro}"]`).catch(() => false),
      `falta el filtro "${filtro}": los dados de baja sólo aparecen si se escribe algo en el buscador`);
  }
  if (await pc.isVisible('[data-filtro="baja"]').catch(() => false)) {
    await pc.click('[data-filtro="baja"]');
    await pc.waitForTimeout(400);
    const enLaLista = await pc.textContent('#lista');
    afirmar(/VIE-001/.test(enLaLista), 'el filtro de dados de baja no muestra los dados de baja');
  }
  // Y las tarjetas de arriba tienen que filtrar: están ahí, dicen un número y
  // no se pueden tocar.
  afirmar(await pc.isVisible('.tarjeta.cifra[data-filtro]').catch(() => false),
    'las tarjetas de arriba muestran un número y no se pueden tocar para filtrar');

  // Volver a activar, que hoy no existe en ningún lado.
  const reactivado = await enElMotor(pc, 'maestros.js', 'volverAActivarProducto', 'VIE-001');
  afirmar(reactivado.ok, `no hay manera de volver a activar un producto dado de baja: ${reactivado.error}`);
  if (reactivado.ok) {
    afirmar((await leer('empresas/empresa/productos/VIE-001'))?.activo === true,
      'volver a activar no dejó el producto activo');
  }

  // ======================================================= 3.4 la baja pide motivo y mira el stock
  const sinMotivo = await enElMotor(pc, 'maestros.js', 'darDeBajaProducto', ['AGU-2L', {}]);
  afirmar(!sinMotivo.ok, 'se dio de baja un producto sin decir por qué');

  const conStock = await enElMotor(pc, 'maestros.js', 'darDeBajaProducto',
    ['AGU-2L', { motivo: 'ya no se compra' }]);
  afirmar(!conStock.ok,
    'se dio de baja con un toque un producto que tiene 100 unidades cargadas: la mercadería queda escondida');
  if (!conStock.ok) {
    afirmar(/05-02-A-01/.test(conStock.error || ''),
      `al negar la baja hay que decir DÓNDE está la mercadería: "${conStock.error}"`);
  }

  // Sin stock sí se puede, y queda firmado: quién, cuándo y por qué.
  const bajaBuena = await enElMotor(pc, 'maestros.js', 'darDeBajaProducto',
    ['CER-473', { motivo: 'lo discontinuó el proveedor' }]);
  afirmar(bajaBuena.ok, `no se pudo dar de baja un producto sin stock: ${bajaBuena.error}`);
  const dadoDeBaja = await leer('empresas/empresa/productos/CER-473');
  afirmar(dadoDeBaja?.activo === false && dadoDeBaja?.motivoDeBaja === 'lo discontinuó el proveedor'
    && !!dadoDeBaja?.bajaPor, 'la baja no quedó firmada con quién la hizo y por qué');

  // ======================================================= 3.4 liberar el código al dar de baja
  //
  // La pantalla decía "se da de baja y se crea de nuevo", pero el nuevo se
  // rechazaba porque el viejo seguía siendo dueño del código de barras.
  const elNuevo = await enElMotor(pc, 'maestros.js', 'guardarProducto', [{
    sku: 'CER-473-B', descripcion: 'Cerveza rubia 473 cc, ficha nueva', unidadBase: 'UN',
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' }]
  }, { esAlta: true }]);
  afirmar(elNuevo.ok,
    `se da de baja y se crea de nuevo, pero el código sigue siendo del viejo: ${elNuevo.error}`);

  // ======================================================= 3.4 la planilla no resucita a nadie
  const antesDeLaPlanilla = (await leer('empresas/empresa/productos/VIE-002')) || null;
  await sembrar('empresas/empresa/productos/VIE-002', {
    sku: 'VIE-002', descripcion: 'Otro que se dio de baja', unidadBase: 'UN', activo: false,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: null }], barcodes: []
  });
  afirmar(antesDeLaPlanilla === null, 'el banco esperaba sembrar VIE-002 recién ahora');

  const laPlanilla = await enElMotor(pc, 'importar.js', 'importarProductos', [[
    { sku: 'VIE-002', descripcion: 'Otro que se dio de baja', unidadBase: 'UN' }
  ]]);
  afirmar(laPlanilla.ok, `la planilla no se pudo subir: ${laPlanilla.error}`);
  afirmar((await leer('empresas/empresa/productos/VIE-002'))?.activo === false,
    'subir la planilla volvió a activar un producto dado de baja: una planilla sin columna estado no cambia el estado de nadie');

  // Y con la columna, sí: es la manera de reactivar en masa.
  await enElMotor(pc, 'importar.js', 'importarProductos', [[
    { sku: 'VIE-002', descripcion: 'Otro que se dio de baja', unidadBase: 'UN', estado: 'activo' }
  ]]);
  afirmar((await leer('empresas/empresa/productos/VIE-002'))?.activo === true,
    'con la columna estado en "activo", la planilla tiene que poder reactivar');

  // ======================================================= la ficha incompleta se marca
  await irAProductos();
  if (await pc.isVisible('[data-filtro="incompletos"]').catch(() => false)) {
    await pc.click('[data-filtro="incompletos"]');
    await pc.waitForTimeout(400);
    const incompletos = await pc.textContent('#lista');
    afirmar(/AGU-2L|VIE-002/.test(incompletos),
      'el filtro de fichas incompletas no encuentra las que están a medio cargar');
  }

  // ======================================================= 3.3.3 el lote se exige
  //
  // Estaba marcado en la ficha y no lo pedía nadie: la mercadería entraba como
  // SIN-LOTE, y el día que hay que retirar un lote del mercado no hay a quién
  // avisarle.
  await enElMotor(pc, 'maestros.js', 'volverAActivarProducto', 'CER-473');
  const sinLote = await enElMotor(pc, 'stock.js', 'registrarMovimiento', {
    tipo: 'recepcion', sku: 'CER-473', cantidad: 10,
    hacia: { ubicacion: '03-12-B-01', palletId: 'SIN-PALLET' },
    producto: { sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', controlaLote: true, controlaVencimiento: true }
  });
  afirmar(!sinLote.ok,
    'entró mercadería sin lote de un producto que en su ficha dice que lleva lote');
  afirmar(/lote/i.test(sinLote.error || ''), `el aviso del lote no se entiende: "${sinLote.error}"`);

  const sinFecha = await enElMotor(pc, 'stock.js', 'registrarMovimiento', {
    tipo: 'recepcion', sku: 'CER-473', cantidad: 10, loteId: 'CER-473__L99',
    hacia: { ubicacion: '03-12-B-01', palletId: 'SIN-PALLET' },
    producto: { sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', controlaLote: true, controlaVencimiento: true }
  });
  afirmar(!sinFecha.ok, 'entró mercadería sin vencimiento de un producto que lleva vencimiento');

  // Y el celular tiene que tener los campos: exigirlo en el motor sin darle al
  // Bro dónde escribirlo es dejarlo trabado en el pasillo.
  // El Bro entra como entra de verdad: escaneando el QR de la pantalla del
  // encargado, con una sesión anónima atada a su número.
  await sembrar('empresas/empresa/miembros/bro-1', {
    miembroId: 'bro-1', rol: 'bro', nombre: 'Diego', numeroBro: 1, activo: true, uids: []
  });
  await sembrar('invitaciones/CODIGOCODIGOCODIGOCODIGO1', {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro', numeroBro: 1, nombre: 'Diego',
    usada: false, revocada: false, creadaEl: new Date(), expira: new Date(Date.now() + 864e5)
  });
  const ctxBro = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const tel = await ctxBro.newPage();
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=CODIGOCODIGOCODIGOCODIGO1`);
  await tel.waitForSelector('#escanear', { timeout: 25000 });
  await tel.goto(`${SITIO}/terminal.html?emulador=1&n=${Date.now()}#cosa/${encodeURIComponent('03-12-B-01')}`);
  const hayBoton = await tel.waitForSelector('#poner', { timeout: 20000 }).then(() => true).catch(() => false);
  if (hayBoton) {
    await tel.click('#poner');
    await tel.waitForSelector('#guardar');
    afirmar(await tel.isVisible('#lote'),
      'el celular no tiene dónde anotar el lote al cargar una posición, y la ficha lo exige');
    afirmar(await tel.isVisible('#vence'),
      'el celular no tiene dónde anotar el vencimiento al cargar una posición');
  } else {
    afirmar(false, 'no se pudo abrir la posición desde el celular para mirar los campos de lote');
  }

  // ======================================================= el cliente tampoco lleva barra
  const clienteConBarra = await enElMotor(pc, 'clientes.js', 'guardarCliente', [{
    clienteId: 'A/B', nombre: 'Uno con barras', direcciones: ['Rivera 1234']
  }, { esAlta: true }]);
  afirmar(!clienteConBarra.ok && /barra/.test(clienteConBarra.error || ''),
    `un cliente con barra en el código tiene que rechazarse con un mensaje claro: "${clienteConBarra.error}"`);

  // ============================== 3.4 bis: el mismo criterio en clientes
  // Un cliente dado de baja desaparecía de la lista y no había forma de verlo
  // sin adivinar qué escribir en el buscador. Y la baja era un toque, sin
  // motivo: dentro de seis meses nadie sabe por qué ese cliente está apagado.
  await enElMotor(pc, 'clientes.js', 'guardarCliente', [{
    clienteId: 'CL-VIVO', nombre: 'Almacén del centro', direcciones: ['Rivera 1234']
  }, { esAlta: true }]);
  await enElMotor(pc, 'clientes.js', 'guardarCliente', [{
    clienteId: 'CL-MUERTO', nombre: 'Kiosco de la esquina', direcciones: ['18 de Julio 99']
  }, { esAlta: true }]);

  const clienteSinMotivo = await enElMotor(pc, 'clientes.js', 'darDeBajaCliente', ['CL-MUERTO', {}]);
  afirmar(!clienteSinMotivo.ok && /por qué/.test(clienteSinMotivo.error || ''),
    `se puede dar de baja a un cliente sin decir por qué: "${clienteSinMotivo.error}"`);

  const conMotivo = await enElMotor(pc, 'clientes.js', 'darDeBajaCliente', ['CL-MUERTO', { motivo: 'Cerró el local' }]);
  afirmar(conMotivo.ok, `no se pudo dar de baja al cliente con motivo: ${conMotivo.error}`);
  const bajado = await leer('empresas/empresa/clientes/CL-MUERTO');
  afirmar(bajado?.activo === false, 'el cliente dado de baja sigue activo');
  afirmar(bajado?.motivoDeBaja === 'Cerró el local', `el motivo de la baja no quedó guardado: ${bajado?.motivoDeBaja}`);

  await pc.click('[data-ir="clientes"]');
  await pc.waitForSelector('#lista .renglon, #lista .aviso', { timeout: 15000 });
  await pc.waitForFunction(() => document.querySelectorAll('#lista .renglon').length > 0, null, { timeout: 15000 });
  afirmar(await pc.isVisible('[data-filtro="baja"]'),
    'la lista de clientes no tiene a la vista el filtro de los dados de baja');
  const clientesActivos = (await pc.textContent('#lista')).replace(/\s+/g, ' ');
  afirmar(clientesActivos.includes('Almacén del centro') && !clientesActivos.includes('Kiosco de la esquina'),
    'la lista de clientes activos muestra los dados de baja, o se come los vivos');

  await pc.click('[data-filtro="baja"]');
  await pc.waitForFunction(() => document.querySelector('#lista')?.textContent.includes('Kiosco'), null, { timeout: 10000 }).catch(() => null);
  const clientesDeBaja = (await pc.textContent('#lista')).replace(/\s+/g, ' ');
  afirmar(clientesDeBaja.includes('Kiosco de la esquina'),
    'el filtro de dados de baja no muestra al cliente dado de baja');
  afirmar(await pc.isVisible('#lista .renglon.apagado'),
    'el cliente dado de baja no se muestra atenuado');

  const vuelto = await enElMotor(pc, 'clientes.js', 'volverAActivarCliente', ['CL-MUERTO']);
  afirmar(vuelto.ok, `no se pudo volver a activar al cliente: ${vuelto.error}`);
  const otraVez = await leer('empresas/empresa/clientes/CL-MUERTO');
  afirmar(otraVez?.activo === true, 'el cliente no volvió a quedar activo');
  afirmar(!otraVez?.motivoDeBaja, 'al reactivar al cliente le quedó pegado el motivo de la baja vieja');

  // ====================== la baja sin motivo la frena la BASE, no la pantalla
  // Esconder un campo no es un control. Si la única defensa fuera el
  // formulario, el que entra por la consola apagaría el producto sin dejar
  // dicho por qué, y dentro de seis meses nadie podría explicarlo.
  // Y se mira la BASE, no lo que dice el navegador: con los datos guardados
  // para trabajar sin señal, el programa da la escritura por hecha apenas la
  // anota en el teléfono, y el servidor la rechaza después, en silencio. Lo que
  // vale es lo que quedó escrito del otro lado.
  // Un producto nuevo y vivo, para que la prueba mida la regla y no el estado
  // que le dejó el caso anterior.
  await enElMotor(pc, 'maestros.js', 'guardarProducto', [{
    sku: 'REG-001', descripcion: 'Para probar la regla', unidadBase: 'UN',
    presentaciones: [{ nombre: 'Unidad', barcode: '', unidades: 1, esBase: true }]
  }, { esAlta: true }]);

  await derechoALaBase(pc, 'empresas/empresa/productos/REG-001', { activo: false });
  await new Promise((r) => setTimeout(r, 1500));
  const trasElIntento = await leer('empresas/empresa/productos/REG-001');
  afirmar(trasElIntento?.activo !== false,
    'la base dejó apagar un producto sin decir por qué: la regla no lo frena');

  await derechoALaBase(pc, 'empresas/empresa/productos/REG-001',
    { activo: false, motivoDeBaja: 'Prueba de la regla' });
  await new Promise((r) => setTimeout(r, 1500));
  const conSuMotivo = await leer('empresas/empresa/productos/REG-001');
  afirmar(conSuMotivo?.activo === false,
    'la regla también frena la baja que SÍ trae motivo: así no se puede dar de baja nada');

  await derechoALaBase(pc, 'empresas/empresa/clientes/CL-VIVO', { activo: false });
  await new Promise((r) => setTimeout(r, 1500));
  const clienteTrasElIntento = await leer('empresas/empresa/clientes/CL-VIVO');
  afirmar(clienteTrasElIntento?.activo !== false,
    'la base dejó apagar un cliente sin decir por qué: la regla no lo frena');

  afirmar(!errores.length, `la pantalla tiró errores: ${errores.slice(0, 2).join(' | ')}`);
} finally {
  for (const n of navegadores) await n.close();
  for (const s of servidores) s.kill();
}

console.log(`\n  ${bien} bien, ${mal} mal`);
if (fallas.length) {
  console.log('\n  Lo que falló:');
  for (const f of fallas) console.log(`   · ${f}`);
}
process.exit(mal ? 1 : 0);
