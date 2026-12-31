// Banco de la etapa 5: POSICIONES, RECEPCIÓN, INVENTARIO Y PERMISOS.
//
// Es la etapa que cierra la auditoría, y las ocho fallas tienen una misma
// forma: un dato que la plataforma guarda y después nadie usa. El peso máximo
// de una posición, su altura, las reglas de mezcla, la capacidad al armar un
// pallet, el lote que de verdad trajo el camión. Están ahí, escritos, y el
// trabajo del día pasa por encima.
//
// Y una que no es de datos sino de permisos: desde el celular, un operario
// ajusta el inventario y saca mercadería del depósito sin pedido. Eso no se
// arregla escondiendo un botón.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8093';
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
async function sembrar(ruta, datos) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, {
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
const leer = async (ruta) => {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, crudo(v)]));
};
async function listar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=300`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).map((x) => ({
    id: decodeURIComponent(x.name.split('/').pop()),
    ...Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, crudo(v)]))
  }));
}

function servir() {
  return spawn('python3', ['-m', 'http.server', '8093', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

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
 * EL LIBRO CIERRA CONTRA LAS EXISTENCIAS, y se mira después de cada prueba.
 * Si no coinciden, la etapa no está terminada: el libro manda, y una
 * existencia que no se explica con movimientos es una segunda verdad.
 */
async function elLibroCierra(pagina) {
  const r = await pagina.evaluate(async () => {
    const m = await import('./js/stock.js');
    const segunElLibro = await m.saldoSegunElLibro();
    const hay = await m.existencias();
    const fuera = [];
    const vistas = new Set();
    for (const e of hay) {
      vistas.add(e.llave);
      const esperado = segunElLibro.get(e.llave) ?? 0;
      if ((e.cantidad || 0) !== esperado) fuera.push(`${e.llave}: existencia ${e.cantidad}, libro ${esperado}`);
    }
    for (const [llave, cuanto] of segunElLibro) {
      if (!vistas.has(llave) && cuanto !== 0) fuera.push(`${llave}: no hay existencia y el libro dice ${cuanto}`);
    }
    return fuera;
  });
  return r;
}

/**
 * Escribe el movimiento SALTEANDO EL MOTOR, con el SDK en la mano.
 *
 * Medir que "el ajuste del Bro no quedó escrito" llamando al motor no prueba
 * nada de la base: el motor lo frena antes de que salga el pedido, y la regla
 * podría estar abierta de par en par sin que la prueba se entere. Eso ya pasó
 * una vez en esta misma etapa, con la regla rota a propósito y el banco en
 * verde. La pantalla es del lado de afuera: lo que importa se frena en la
 * regla, y para verlo hay que golpear la regla.
 */
async function derechoALaBase(pagina, movimiento) {
  return pagina.evaluate(async (m) => {
    try {
      const n = await import('./js/nube.js');
      await n.setDoc(n.doc(n.db, 'empresas', 'empresa', 'movimientos', m.clave), {
        ...m, cuando: n.serverTimestamp(), depositoId: 'principal'
      });
      return { ok: true };
    } catch (e) { return { ok: false, error: `${e?.code || ''} ${e?.message || e}`.trim() }; }
  }, movimiento);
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
  await sembrar('empresas/empresa/miembros/bro-1', {
    miembroId: 'bro-1', rol: 'bro', nombre: 'Richard', activo: true, uids: [], numeroBro: 1, codigo: 'CODIGOCODIGOCODIGOCODIGO1'
  });
  await sembrar('invitaciones/CODIGOCODIGOCODIGOCODIGO1', {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro', numeroBro: 1, nombre: 'Richard',
    usada: false, revocada: false, creadaEl: new Date(), expira: new Date(Date.now() + 864e5)
  });

  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' }],
    barcodes: ['7730111000111'], controlaLote: true, controlaVencimiento: true, peso: 0.52
  });
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false, peso: 2
  });

  // UNA POSICIÓN COMO LA DEJA LA PLANILLA DE LA PROPIA PLATAFORMA: con el nivel
  // en letra, que es como se numera un rack de verdad.
  await sembrar('empresas/empresa/ubicaciones/03-12-B-02', {
    codigo: '03-12-B-02', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    pasillo: '03', modulo: '12', nivel: null, nivelTexto: 'B', hueco: '02', lado: 'izquierdo',
    capacidadPallets: 1, ocupados: 0, estado: 'activa', secuenciaPicking: 300,
    pesoMax: 400, alturaMax: 150, permiteMezclaSku: false, permiteMezclaLote: false
  });
  await sembrar('empresas/empresa/ubicaciones/05-02-A-01', {
    codigo: '05-02-A-01', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    pasillo: '05', modulo: '02', nivel: null, nivelTexto: 'A', hueco: '01', lado: 'derecho',
    capacidadPallets: 2, ocupados: 0, estado: 'activa', secuenciaPicking: 120,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  // Un hueco que el sistema cree vacío: es el que nunca entra a un inventario.
  await sembrar('empresas/empresa/ubicaciones/07-01-A-01', {
    codigo: '07-01-A-01', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    pasillo: '07', modulo: '01', nivel: null, nivelTexto: 'A', hueco: '01',
    capacidadPallets: 2, ocupados: 0, estado: 'activa', secuenciaPicking: 700,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });

  const navegador = await chromium.launch();
  navegadores.push(navegador);
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Montevideo', locale: 'es-UY' });
  const pc = await ctx.newPage();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav', { timeout: 25000 });

  // ======================================================= 5.1 el nombre no se recalcula
  //
  // El nivel de un rack se numera con letra, y la plataforma guardaba el nivel
  // sólo como número. Al reabrir la ficha, el nivel volvía vacío y el nombre se
  // recomponía con el hueco en su lugar: 03-12-B-02 se guardaba como
  // 03-12-02-02. Eso no es un nombre mal escrito: es OTRA posición, y las
  // etiquetas pegadas en el rack dejan de apuntar a algo que existe.
  const soloLaZona = await enElMotor(pc, 'maestros.js', 'guardarUbicacion', [{
    codigo: '03-12-B-02', zona: 'Almacén frío', tipo: 'rack', capacidadPallets: 1
  }, { esAlta: false }]);
  afirmar(soloLaZona.ok, `no se pudo corregir la zona de una posición: ${soloLaZona.error}`);
  const laPosicion = await leer('empresas/empresa/ubicaciones/03-12-B-02');
  afirmar(!!laPosicion, 'corregir la zona le cambió el nombre a la posición: la 03-12-B-02 ya no existe');
  const altaConLetra = await enElMotor(pc, 'maestros.js', 'guardarUbicacion', [{
    codigo: '09-04-C-03', tipo: 'rack', capacidadPallets: 1,
    pasillo: '09', modulo: '04', nivel: null, nivelTexto: 'C', hueco: '03', zona: 'Almacén'
  }, { esAlta: true }]);
  afirmar(altaConLetra.ok, `no se pudo dar de alta una posición con el nivel en letra: ${altaConLetra.error}`);
  const laDeLetra = await leer('empresas/empresa/ubicaciones/09-04-C-03');
  afirmar(laDeLetra?.nivelTexto === 'C',
    `el nivel en letra no se guarda: quedó ${JSON.stringify(laDeLetra?.nivelTexto)}, así que al reabrir la ficha el nombre se recompone con el hueco en lugar del nivel y 09-04-C-03 se transforma en otra posición`);

  // ======================================================= 5.2 y no borra lo demás
  afirmar(laPosicion?.pesoMax === 400,
    `corregir la zona borró el peso máximo: quedó ${laPosicion?.pesoMax}`);
  afirmar(laPosicion?.alturaMax === 150,
    `corregir la zona borró la altura máxima: quedó ${laPosicion?.alturaMax}`);
  afirmar(laPosicion?.lado === 'izquierdo',
    `corregir la zona borró de qué lado del pasillo está: quedó ${JSON.stringify(laPosicion?.lado)}`);
  afirmar(laPosicion?.permiteMezclaSku === false && laPosicion?.permiteMezclaLote === false,
    'corregir la zona aflojó las reglas de mezcla: la posición pasó a aceptar cualquier cosa');

  // Y con mercadería adentro el nombre no se toca ni aunque se pida.
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
    tipo: 'recepcion', sku: 'AGU-2L', cantidad: 10,
    hacia: { ubicacion: '05-02-A-01', palletId: 'SIN-PALLET' }
  }]);
  await new Promise((r) => setTimeout(r, 900));
  const renombrarConCosas = await enElMotor(pc, 'maestros.js', 'renombrarUbicacion', ['05-02-A-01', '05-02-A-99']);
  afirmar(!renombrarConCosas.ok && /mercadería|hay/i.test(renombrarConCosas.error || ''),
    `se le puede cambiar el nombre a una posición que tiene mercadería: "${renombrarConCosas.error}"`);

  // La vacía sí se renombra: fue un error de tipeo y tiene que poder arreglarse.
  const renombrarVacia = await enElMotor(pc, 'maestros.js', 'renombrarUbicacion', ['07-01-A-01', '07-01-A-02']);
  afirmar(renombrarVacia.ok, `no se puede corregir el nombre de una posición vacía: ${renombrarVacia.error}`);
  afirmar(!!(await leer('empresas/empresa/ubicaciones/07-01-A-02')), 'la posición renombrada no quedó con el nombre nuevo');
  afirmar(!(await leer('empresas/empresa/ubicaciones/07-01-A-01')), 'la posición vieja quedó duplicada con el nombre anterior');

  // ======================================================= 5.3 los límites se usan
  //
  // Capacidad, peso, altura y mezclas se guardaban y nadie los miraba. En
  // 03-12-B-02 entra UN pallet: el segundo no entra, y la plataforma lo tiene
  // que decir antes de que alguien lo suba con el autoelevador.
  const primero = await enElMotor(pc, 'pallets.js', 'armarPallet', [{ ubicacion: '03-12-B-02' }]);
  afirmar(primero.ok, `no se pudo armar el primer pallet: ${primero.error}`);
  const segundo = await enElMotor(pc, 'pallets.js', 'armarPallet', [{ ubicacion: '03-12-B-02' }]);
  afirmar(!segundo.ok && /entra|capacidad|lugar/i.test(segundo.error || ''),
    `armar un pallet no mira la capacidad: entraron dos donde cabe uno ("${segundo.error}")`);

  // La mezcla de productos: esa posición no la permite.
  const palletId = primero.dato?.palletId;
  const cerveza = { sku: 'CER-473', peso: 0.52, unidadBase: 'UN', controlaLote: true, controlaVencimiento: true };
  const agua = { sku: 'AGU-2L', peso: 2, unidadBase: 'UN' };
  const subieron = await enElMotor(pc, 'pallets.js', 'subirAlPallet', [{
    palletId, sku: 'CER-473', cantidad: 100, loteId: 'L1', vencimiento: '2027-06-30', producto: cerveza
  }]);
  afirmar(subieron.ok, `no se pudo subir mercadería al pallet: ${subieron.error}`);
  await new Promise((r) => setTimeout(r, 900));
  const otroSku = await enElMotor(pc, 'pallets.js', 'subirAlPallet', [{
    palletId, sku: 'AGU-2L', cantidad: 5, producto: agua
  }]);
  afirmar(!otroSku.ok && /mezcl|otro producto|sólo/i.test(otroSku.error || ''),
    `una posición que no permite mezclar productos aceptó un segundo producto ("${otroSku.error}")`);

  // Y el peso: 400 kg de tope, y 1000 cervezas de medio kilo no entran.
  const muchoPeso = await enElMotor(pc, 'pallets.js', 'subirAlPallet', [{
    palletId, sku: 'CER-473', cantidad: 900, loteId: 'L1', vencimiento: '2027-06-30', producto: cerveza
  }]);
  afirmar(!muchoPeso.ok && /peso|kg/i.test(muchoPeso.error || ''),
    `el peso máximo de la posición no se respeta: entraron más de 400 kg ("${muchoPeso.error}")`);

  const otroLote = await enElMotor(pc, 'pallets.js', 'subirAlPallet', [{
    palletId, sku: 'CER-473', cantidad: 10, loteId: 'L2', vencimiento: '2027-09-30', producto: cerveza
  }]);
  afirmar(!otroLote.ok && /lote/i.test(otroLote.error || ''),
    `una posición que no mezcla lotes aceptó un segundo lote ("${otroLote.error}")`);

  // ======================================================= 5.7 el contador del pallet
  //
  // El pallet guardaba sus unidades en un campo, y ajustar, mover o preparar no
  // lo tocaban: el número de la etiqueta y el de la pantalla se iban separando
  // sin que nadie se enterara. Lo que se puede calcular no se guarda.
  await enElMotor(pc, 'stock.js', 'registrarMovimiento', [{
    tipo: 'ajuste', sku: 'CER-473', cantidad: 40, motivo: 'Rotura',
    loteId: 'L1', desde: { ubicacion: '03-12-B-02', palletId }
  }]);
  await new Promise((r) => setTimeout(r, 1000));
  const cuantoDice = await enElMotor(pc, 'pallets.js', 'unidadesDelPallet', [palletId]);
  afirmar(cuantoDice.ok && cuantoDice.dato === 60,
    `el pallet dice ${JSON.stringify(cuantoDice.dato)} unidades y tiene 60: el contador no se calcula desde las existencias`);

  // ======================================================= 5.5 el inventario incluye lo vacío
  //
  // Un conteo que sólo recorre lo que el sistema cree ocupado nunca encuentra la
  // mercadería perdida, que es la mitad del valor de contar: lo que falta se
  // nota el día que se va a buscar, y lo que sobra no se nota nunca.
  const conteo = await enElMotor(pc, 'conteos.js', 'abrirConteo', [{ alcance: 'deposito', modo: 'ciego' }]);
  afirmar(conteo.ok, `no se pudo abrir el inventario: ${conteo.error}`);
  const lineasDelConteo = await pc.evaluate(async (id) => {
    const m = await import('./js/conteos.js');
    const l = await m.lineasDelConteo(id);
    return l.map((x) => x.ubicacion);
  }, conteo.dato?.conteoId);
  afirmar(lineasDelConteo.includes('07-01-A-02'),
    'el inventario de todo el depósito no incluye las posiciones que el sistema cree vacías: la mercadería perdida se encuentra de casualidad');

  // ======================================================= 5.8 la planilla no adivina
  //
  // "Código; Descripción" es la planilla más común que existe, y la plataforma
  // tomaba el código como código de barras y después decía que faltaba el SKU.
  const miradaCorta = await enElMotor(pc, 'importar.js', 'mirarPlanilla', [
    'Código;Descripción\nCER-900;Cerveza negra 1 L\n', 'productos'
  ]);
  const mapa = miradaCorta.dato?.mapa || {};
  const falta = miradaCorta.dato?.faltan || [];
  afirmar('sku' in mapa && !falta.length,
    `una planilla de "Código; Descripción" no entiende que el código es el SKU: lo tomó como ${Object.keys(mapa).join(', ')} y dice que falta ${falta.join(', ') || 'nada'}`);
  afirmar(miradaCorta.dato?.filas?.[0]?.sku === 'CER-900',
    `la fila quedó sin SKU: ${JSON.stringify(miradaCorta.dato?.filas?.[0] || null)}`);
  // Y si de verdad son dos cosas distintas, se tiene que poder corregir a mano.
  const corregida = await enElMotor(pc, 'importar.js', 'mirarPlanilla', [
    'Código;Descripción\n7730111000999;Cerveza negra 1 L\n', 'productos', { barcode: 0 }
  ]);
  afirmar(corregida.ok && corregida.dato?.mapa?.barcode === 0,
    `no se puede corregir a mano qué es cada columna antes de importar: ${corregida.error || JSON.stringify(corregida.dato?.mapa)}`);

  // Y una unidad que no conoce no se convierte sola: CJ no es UN.
  const conUnidadRara = await enElMotor(pc, 'importar.js', 'importarProductos', [
    [{ sku: 'CJ-001', descripcion: 'Algo por cajón', unidadBase: 'CJ' }]
  ]);
  const quedo = await leer('empresas/empresa/productos/CJ-001');
  afirmar(!quedo || quedo.unidadBase !== 'UN',
    'una unidad que la plataforma no conoce (CJ) se guarda como UN sin avisar: todos los números de ese producto quedan contados en otra cosa');
  afirmar(/CJ|unidad/i.test(JSON.stringify(conUnidadRara.dato || conUnidadRara.error || '')),
    'la planilla con una unidad desconocida no dice cuál es el problema');

  // ======================================================= el libro cierra
  const descuadre = await elLibroCierra(pc);
  afirmar(descuadre.length === 0, `el libro no cierra contra las existencias: ${descuadre.slice(0, 3).join(' | ')}`);

  // ======================================================= 5.4 la recepción real
  //
  // Hoy entra al stock el lote que ANUNCIÓ el proveedor, no el que trajo el
  // camión, y no hay dónde anotar lo que llegó roto. Lo dañado entra igual que
  // lo bueno y se vende.
  const carga = await enElMotor(pc, 'importaciones.js', 'anunciar', [{
    tipo: 'compra local', proveedor: 'Cervecera del Sur', referencia: { remito: 'OC-55' }
  }]);
  afirmar(carga.ok, `no se pudo anunciar la carga: ${carga.error}`);
  const laCarga = carga.dato?.importacionId || carga.dato;
  await enElMotor(pc, 'importaciones.js', 'anotarLineas', [laCarga, [{
    sku: 'CER-473', cantidadEsperada: 100, loteEsperado: 'LOTE-DEL-REMITO', vencimientoEsperado: '2027-01-31'
  }]]);
  const susLineas = await pc.evaluate(async (id) => {
    const m = await import('./js/importaciones.js');
    return (await m.lineas(id)).map((l) => l.id || l.lineaId);
  }, laCarga);

  const contada = await enElMotor(pc, 'importaciones.js', 'contarLinea', [laCarga, susLineas[0], {
    cantidadContada: 100, buenas: 90, dañadas: 8, rechazadas: 2,
    loteReal: 'LOTE-QUE-VINO', vencimientoReal: '2026-11-30'
  }]);
  afirmar(contada.ok, `no se puede anotar lo bueno, lo dañado y lo rechazado: ${contada.error}`);
  const laLinea = await leer(`empresas/empresa/importaciones/${laCarga}/lineas/${susLineas[0]}`);
  afirmar(laLinea?.dañadas === 8 && laLinea?.rechazadas === 2,
    `la línea no guarda lo dañado ni lo rechazado: ${JSON.stringify({ d: laLinea?.dañadas, r: laLinea?.rechazadas })}`);
  afirmar(laLinea?.loteReal === 'LOTE-QUE-VINO',
    'la línea no guarda el lote que de verdad trajo el camión');

  await enElMotor(pc, 'importaciones.js', 'cerrarControl', [laCarga]);
  const ingreso = await enElMotor(pc, 'importaciones.js', 'ingresarAlStock', [laCarga, { ubicacion: '05-02-A-01' }]);
  afirmar(ingreso.ok, `no se pudo ingresar la carga: ${ingreso.error}`);
  await new Promise((r) => setTimeout(r, 1200));

  const existenciasTrasIngreso = await listar('existencias');
  const delLoteDelRemito = existenciasTrasIngreso.filter((e) => String(e.loteId || '').includes('LOTE-DEL-REMITO'));
  const delLoteReal = existenciasTrasIngreso.filter((e) => String(e.loteId || '').includes('LOTE-QUE-VINO'));
  afirmar(delLoteDelRemito.length === 0,
    'al stock entró el lote que anunció el proveedor, no el que trajo el camión: el día del retiro se llama a los clientes equivocados');
  afirmar(delLoteReal.length > 0, 'el lote real no quedó en el stock');

  const enCuarentena = existenciasTrasIngreso.filter((e) => e.ubicacion === 'CUARENTENA' || /cuarentena/i.test(String(e.ubicacion || '')));
  afirmar(enCuarentena.reduce((a, e) => a + (e.cantidad || 0), 0) === 8,
    `lo dañado no fue a cuarentena: quedó ${enCuarentena.reduce((a, e) => a + (e.cantidad || 0), 0)} de 8, así que se vende`);
  const buenas = existenciasTrasIngreso
    .filter((e) => e.ubicacion === '05-02-A-01' && e.sku === 'CER-473')
    .reduce((a, e) => a + (e.cantidad || 0), 0);
  afirmar(buenas === 90, `al depósito entraron ${buenas} y tenían que entrar 90: lo rechazado no se recibe`);

  const descuadre2 = await elLibroCierra(pc);
  afirmar(descuadre2.length === 0, `tras la recepción el libro no cierra: ${descuadre2.slice(0, 3).join(' | ')}`);

  // ======================================================= 5.6 los permisos
  //
  // Un operario que puede ajustar el inventario puede tapar cualquier
  // diferencia, y uno que puede sacar mercadería sin pedido puede vaciar el
  // depósito sin que quede un pedido que lo explique. Esto NO se arregla
  // escondiendo el botón: se frena en la regla.
  const ctxBro = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const celu = await ctxBro.newPage();
  celu.on('pageerror', (e) => errores.push(`celular: ${String(e)}`));
  await celu.goto(`${SITIO}/terminal.html?emulador=1&q=CODIGOCODIGOCODIGOCODIGO1`);
  await celu.waitForSelector('#escanear', { timeout: 25000 });

  const ajustePorElBro = await enElMotor(celu, 'stock.js', 'registrarMovimiento', [{
    tipo: 'ajuste', sku: 'AGU-2L', cantidad: 3, motivo: 'Rotura',
    desde: { ubicacion: '05-02-A-01', palletId: 'SIN-PALLET' }
  }]);
  await new Promise((r) => setTimeout(r, 1200));
  const movimientos = await listar('movimientos');
  const delBro = (m) => m.quien?.numeroBro === 1;
  afirmar(!movimientos.some((m) => m.tipo === 'ajuste' && delBro(m)),
    `un operario puede ajustar el inventario desde el celular: cualquier diferencia se tapa sin que nadie la vea (el movimiento quedó escrito${ajustePorElBro.ok ? ' y el motor lo dio por bueno' : ''})`);

  // Y la regla, que es lo único que de verdad lo impide: el celular escribe el
  // movimiento sin pasar por el motor, como lo haría cualquiera con la consola
  // abierta, y la base lo tiene que rechazar.
  const yo = await celu.evaluate(async () => (await import('./js/sesion.js')).quienSoy.cache?.uid || null);
  const dePrepo = await derechoALaBase(celu, {
    clave: 'DE-PREPO-AJUSTE', tipo: 'ajuste', sku: 'AGU-2L', cantidad: 3, loteId: 'SIN-LOTE',
    motivo: 'Rotura', desde: { deposito: 'principal', ubicacion: '05-02-A-01', pallet: 'SIN-PALLET' },
    hacia: null, presentacion: null, bultos: null, ref: null, vencimiento: null,
    quien: { uid: yo, nombre: 'Richard', numeroBro: 1 }, aparato: 'prueba'
  });
  await new Promise((r) => setTimeout(r, 1500));
  const quedoDePrepo = await leer('empresas/empresa/movimientos/DE-PREPO-AJUSTE');
  afirmar(!quedoDePrepo,
    `la REGLA deja que un operario escriba un ajuste salteando la pantalla: quedó en la base (${dePrepo.ok ? 'el SDK lo dio por bueno' : dePrepo.error})`);

  const dePrepoSalida = await derechoALaBase(celu, {
    clave: 'DE-PREPO-SALIDA', tipo: 'despacho', sku: 'AGU-2L', cantidad: 2, loteId: 'SIN-LOTE',
    motivo: null, desde: { deposito: 'principal', ubicacion: '05-02-A-01', pallet: 'SIN-PALLET' },
    hacia: null, presentacion: null, bultos: null, ref: null, vencimiento: null,
    quien: { uid: yo, nombre: 'Richard', numeroBro: 1 }, aparato: 'prueba'
  });
  await new Promise((r) => setTimeout(r, 1500));
  const salioDePrepo = await leer('empresas/empresa/movimientos/DE-PREPO-SALIDA');
  afirmar(!salioDePrepo,
    `la REGLA deja que un operario saque mercadería sin pedido salteando la pantalla: quedó en la base (${dePrepoSalida.ok ? 'el SDK lo dio por bueno' : dePrepoSalida.error})`);

  // Y no alcanza con frenarlo: el ajuste del operario TIENE que llegar a algún
  // lado, porque la rotura existe. Queda como solicitud y la aprueba el
  // encargado, que es el que puede decidir.
  const pedido = await enElMotor(celu, 'stock.js', 'pedirAjuste', [{
    sku: 'AGU-2L', cantidad: 3, ubicacion: '05-02-A-01', motivo: 'Rotura',
    observacion: 'Tres botellas pinchadas en el pallet de abajo'
  }]);
  afirmar(pedido.ok, `el operario no puede ni reportar la rotura que ve: ${pedido.error}`);
  await new Promise((r) => setTimeout(r, 1200));
  const solicitudes = await listar('ajustesPedidos');
  afirmar(solicitudes.length === 1 && solicitudes[0].sku === 'AGU-2L' && solicitudes[0].estado === 'pedido',
    `el ajuste del operario no quedó como solicitud para que lo apruebe el encargado: ${JSON.stringify(solicitudes.map((x) => ({ sku: x.sku, estado: x.estado })))}`);

  // El encargado la aprueba desde la PC y recién ahí se mueve el stock.
  const aprobada = await enElMotor(pc, 'stock.js', 'aprobarAjuste', [solicitudes[0]?.id]);
  afirmar(aprobada.ok, `el encargado no puede aprobar la solicitud de ajuste: ${aprobada.error}`);
  await new Promise((r) => setTimeout(r, 1200));
  const trasAprobar = await listar('movimientos');
  afirmar(trasAprobar.some((m) => m.tipo === 'ajuste' && m.sku === 'AGU-2L' && m.ref?.ajusteId === solicitudes[0]?.id),
    'aprobar la solicitud no dejó el movimiento de ajuste en el libro');

  const salidaSinPedido = await enElMotor(celu, 'stock.js', 'registrarMovimiento', [{
    tipo: 'despacho', sku: 'AGU-2L', cantidad: 2,
    desde: { ubicacion: '05-02-A-01', palletId: 'SIN-PALLET' }
  }]);
  await new Promise((r) => setTimeout(r, 1200));
  const movimientos2 = await listar('movimientos');
  afirmar(!movimientos2.some((m) => m.tipo === 'despacho' && !m.ref?.pedidoId && m.quien?.numeroBro === 1),
    `un operario saca mercadería del depósito sin pedido y sin permiso: el stock se vacía sin nada que lo explique${salidaSinPedido.ok ? ' (el motor lo dio por bueno)' : ''}`);
  afirmar(!salidaSinPedido.ok && /permiso|pedido/i.test(salidaSinPedido.error || ''),
    `sacar sin pedido no dice que hace falta permiso: "${salidaSinPedido.error}"`);

  const descuadre3 = await elLibroCierra(pc);
  afirmar(descuadre3.length === 0, `tras los intentos del operario el libro no cierra: ${descuadre3.slice(0, 3).join(' | ')}`);

  await ctxBro.close();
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
