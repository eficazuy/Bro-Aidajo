// Banco de pruebas del módulo de pedidos y del perfil vendedor.
//
// Entra por la misma puerta que cada uno: el vendedor toma el pedido desde su
// pantalla, el encargado lo manda a preparar desde el tablero y el Bro lo
// prepara desde el celular.
//
// Lo que más vigila son las reglas de oficio del paso:
//   1. CONFIRMAR NO RESERVA NADA; la reserva se hace al pasar a preparación, y
//      es lo que evita que dos vendedores vendan el mismo pallet.
//   2. UN PEDIDO SE EDITA LIBREMENTE HASTA QUE ALGUIEN EMPIEZA A CAMINAR.
//   3. EL VENDEDOR VE EL DISPONIBLE, NUNCA EL TOTAL, y no toca el stock: eso
//      lo niegan las reglas, no la pantalla.
//   4. LA SUGERENCIA SE PROPONE, NO SE IMPONE: el Bro anota lo que sacó.
//   5. EL PRECIO SE CONGELA AL CONFIRMAR y después no se mueve.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8100';
const SIN_PEDIDOS = 'http://127.0.0.1:8101';
const DUENIO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const CELULAR = { width: 390, height: 844 };

let bien = 0, mal = 0;
const fallas = [];
const afirmar = (ok, que) => { if (ok) bien++; else { mal++; fallas.push(que); } };

const valor = (v) => {
  if (v === null) return { nullValue: null };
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
async function leerDoc(ruta) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, crudo(v)]));
}
async function listar(coleccion) {
  const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=300`, { headers: DUENIO });
  const d = await r.json();
  return (d.documents || []).map((x) => ({
    id: decodeURIComponent(x.name.split('/').pop()),
    ...Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, crudo(v)]))
  }));
}
async function hastaQue(f, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
/** Toca un botón. Si no está, lo cuenta como falla y sigue, sin esperar medio minuto. */
async function tocar(pagina, que, queFalla) {
  const hay = await pagina.waitForSelector(que, { timeout: 8000 }).then(() => true).catch(() => false);
  if (!hay) { afirmar(false, `${queFalla} (no apareció ${que})`); return false; }
  await pagina.click(que);
  return true;
}

async function elAvisoDiceEn(pagina, cual, que, queFalla) {
  const vino = await pagina.waitForSelector(`${cual}:not([hidden])`, { timeout: 8000 }).then(() => true).catch(() => false);
  const texto = vino ? await pagina.textContent(cual) : '(no avisó nada)';
  afirmar(vino && que.test(texto), `${queFalla}: "${texto.trim()}"`);
  return vino;
}

async function elAvisoDice(pagina, que, queFalla) {
  const vino = await pagina.waitForSelector('#dicho:not([hidden])', { timeout: 8000 }).then(() => true).catch(() => false);
  const texto = vino ? await pagina.textContent('#dicho') : '(no avisó nada)';
  afirmar(vino && que.test(texto), `${queFalla}: "${texto.trim()}"`);
  return vino;
}
const cuantoHay = async (llave) => (await leerDoc(`empresas/empresa/existencias/${encodeURIComponent(llave)}`))?.cantidad ?? 0;

function servir(carpeta, puerto) {
  return spawn('python3', ['-m', 'http.server', String(puerto), '--bind', '127.0.0.1'], {
    cwd: carpeta, stdio: 'ignore'
  });
}

const publico = new URL('../publico/', import.meta.url).pathname;
const servidores = [];
const navegadores = [];
const carpetas = [];

/** Deja pedidos y precios como los quiere cada sitio de la prueba. */
const prender = (texto, si) => texto
  .replace(/pedidos:\s*(true|false)/, `pedidos: ${si}`)
  .replace(/precios:\s*(true|false)/, `precios: ${si}`);


try {
  // ----------------------------------------------------- la mesa servida
  await vaciar();
  const nuevaCuenta = async (correo) => (await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: correo, password: 'una-clave-larga', returnSecureToken: true })
  })).json());
  const admin = await nuevaCuenta('jefe@acme.uy');
  const vendedor = await nuevaCuenta('vende@acme.uy');

  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });
  await sembrar(`usuarios/${vendedor.localId}`, {
    empresaId: 'empresa', miembroId: 'vend-1', rol: 'vendedor',
    numeroBro: null, nombre: 'Silvana', activo: true, codigo: null
  });
  await sembrar('empresas/empresa/miembros/vend-1', {
    miembroId: 'vend-1', rol: 'vendedor', nombre: 'Silvana', activo: true, uids: [vendedor.localId]
  });
  await sembrar('empresas/empresa/clientes/SUPER-01', {
    clienteId: 'SUPER-01', nombre: 'Supermercados del Centro', rut: '210123450011',
    direcciones: ['Casa central, Av. Italia 1234', 'Sucursal Norte, Camino Maldonado 5500'],
    contacto: { nombre: null, telefono: '099 123 456', mail: null },
    condiciones: { diasEntrega: 'Lunes y jueves', horarioRecepcion: '7 a 11', observacion: 'Entregar por el fondo' },
    vendedorUid: vendedor.localId, activo: true
  });
  for (const [sku, desc, precio] of [['CER-473', 'Cerveza rubia 473 cc', 48], ['AGU-2L', 'Agua sin gas 2 L', 62]]) {
    await sembrar(`empresas/empresa/productos/${sku}`, {
      sku, descripcion: desc, unidadBase: 'UN', activo: true, controlaLote: false, precio,
      presentaciones: [{ nombre: 'Unidad', barcode: null, unidades: 1, esBase: true }], barcodes: []
    });
  }
  // Dos posiciones de almacén con recorrido (la 05 se camina ANTES que la 03) y
  // un muelle, que es la zona de salida y de donde no se sugiere nada.
  for (const [codigo, zona, tipo, secuencia] of [
    ['MUELLE 1', 'Recepción', 'muelle', 10],
    ['03-12-B-01', 'Almacén', 'rack', 300],
    ['05-02-A-01', 'Almacén', 'rack', 120]
  ]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo, capacidadPallets: 4, ocupados: 0,
      estado: 'activa', nivel: 1, secuenciaPicking: secuencia
    });
  }
  const poner = (ubicacion, sku, cantidad, extra = {}) => sembrar(
    `empresas/empresa/existencias/${encodeURIComponent(`${ubicacion}__${extra.palletId || 'SIN-PALLET'}__${sku}__SIN-LOTE`)}`,
    {
      depositoId: 'principal', ubicacion, palletId: extra.palletId || 'SIN-PALLET', sku, loteId: 'SIN-LOTE',
      cantidad, reservado: extra.reservado || 0, vencimiento: null, estado: extra.estado || 'disponible'
    });
  await poner('03-12-B-01', 'CER-473', 120);
  await poner('05-02-A-01', 'CER-473', 60);
  await poner('05-02-A-01', 'AGU-2L', 40);
  // Una posición bloqueada: de ahí no se prepara un pedido aunque alcance.
  await poner('03-12-B-01', 'AGU-2L', 90, { palletId: 'P-0009', estado: 'bloqueado' });
  // Y algo en el muelle, que NO se sugiere: ya es de otro pedido.
  await poner('MUELLE 1', 'CER-473', 500);

  // Los dos sitios se arman acá, cada uno con su configuración escrita por la
  // prueba: uno con pedidos y precios prendidos y otro con los dos apagados.
  // NINGUNO se sirve tal como está en la carpeta, porque lo que hay ahí es la
  // configuración de una instalación concreta y mañana puede ser otra: una
  // prueba apoyada en eso mide el archivo de un cliente, no la plataforma.
  const conPedidos = mkdtempSync(join(tmpdir(), 'con-pedidos-'));
  carpetas.push(conPedidos);
  cpSync(publico, conPedidos, { recursive: true });
  const cfg = join(conPedidos, 'js', 'config.js');
  writeFileSync(cfg, prender(readFileSync(cfg, 'utf8'), true), 'utf8');

  servidores.push(servir(conPedidos, 8100));
  await new Promise((r) => setTimeout(r, 900));
  const navegador = await chromium.launch();
  navegadores.push(navegador);

  const abrir = async (pagina, cual, correo) => {
    await pagina.goto(`${SITIO}/${cual}?emulador=1`);
    await pagina.waitForSelector('#entrar');
    await pagina.fill('#correo', correo);
    await pagina.fill('#clave', 'una-clave-larga');
    await pagina.click('#entrar');
  };

  // --------------------------------------- 1. el vendedor y su pantalla
  const vnd = await (await navegador.newContext()).newPage();
  const erroresVnd = [];
  vnd.on('console', (m) => { if (m.type() === 'error') erroresVnd.push(m.text()); });
  await abrir(vnd, 'vendedor.html', 'vende@acme.uy');
  await vnd.waitForSelector('.nav', { timeout: 20000 });
  afirmar((await vnd.textContent('#donde h1')) === 'Mis pedidos', 'el vendedor no entra a sus pedidos');

  // EL DISPONIBLE, NUNCA EL TOTAL, Y ES LO MISMO QUE EL DEPÓSITO PUEDE SACAR.
  //
  // Hay 680 cervezas, pero 500 están en el muelle y 90 aguas están bloqueadas:
  // quedan 180. Esta prueba esperaba 680 y estaba mal, con la incoherencia a la
  // vista en su propio comentario: el vendedor prometía las 500 del muelle y la
  // preparación nunca se las iba a sugerir, porque eso ya está armado para otro
  // pedido. El vendedor y el depósito contestan ahora la misma pregunta.
  await vnd.click('[data-ir="disponible"]');
  await vnd.waitForSelector('#lista2 .renglon', { timeout: 15000 });
  const queHay = await vnd.textContent('#lista2');
  afirmar(/180/.test(queHay) && !/680/.test(queHay), `el vendedor tiene que ver el disponible: "${queHay.replace(/\s+/g, ' ').trim().slice(0, 100)}"`);
  afirmar(!/\b90\b/.test(queHay) && /\b40\b/.test(queHay),
    'el vendedor ve como disponible mercadería bloqueada: lo bloqueado no se promete');
  afirmar(!/posici|pallet|lote|P-0009/i.test(queHay),
    'la pantalla del vendedor nombra posiciones o pallets, y eso no es asunto suyo');

  // --------------------------------------------- 2. toma el pedido
  await vnd.click('[data-ir="pedidos"]');
  await vnd.waitForSelector('#nuevo', { timeout: 15000 });
  await vnd.click('#nuevo');
  await vnd.waitForSelector('#guardar');
  await vnd.selectOption('#cliente', 'SUPER-01');
  await vnd.selectOption('#direccion', 'Sucursal Norte, Camino Maldonado 5500');
  await vnd.fill('#referencia', 'OC 4471');
  await vnd.click('#guardar');
  await vnd.waitForSelector('#agregar', { timeout: 20000 });
  await hastaQue(async () => (await listar('pedidos')).length === 1, 40);

  const pedidos1 = await listar('pedidos');
  afirmar(pedidos1.length === 1, `tendría que haber un pedido y hay ${pedidos1.length}`);
  const pedido = pedidos1[0].id;
  afirmar(pedidos1[0].estado === 'borrador', 'un pedido nace borrador: todavía no existe para el depósito');
  afirmar(pedidos1[0].creadoPor?.rol === 'vendedor', 'el pedido tiene que saber que lo tomó un vendedor');
  afirmar(pedidos1[0].direccionEntrega === 'Sucursal Norte, Camino Maldonado 5500',
    'no quedó a cuál de las direcciones del cliente se entrega');

  const agregarLinea = async (pagina, sku, cuanto) => {
    await pagina.click('#agregar');
    await pagina.waitForSelector('#guardar');
    await pagina.fill('#sku', sku);
    await pagina.dispatchEvent('#sku', 'input');
    await pagina.fill('#cantidad', String(cuanto));
    await pagina.click('#guardar');
    await pagina.waitForSelector('#guardar', { state: 'detached', timeout: 15000 }).catch(() => {});
  };
  await agregarLinea(vnd, 'CER-473', 150);
  await hastaQue(async () => (await listar(`pedidos/${pedido}/lineas`)).length === 1, 40);
  await agregarLinea(vnd, 'AGU-2L', 30);
  await hastaQue(async () => (await listar(`pedidos/${pedido}/lineas`)).length === 2, 40);
  await vnd.waitForSelector('#agregar', { timeout: 15000 });

  const lineas1 = await listar(`pedidos/${pedido}/lineas`);
  afirmar(lineas1.length === 2, `el pedido tendría que tener 2 líneas y tiene ${lineas1.length}`);
  afirmar(lineas1.every((l) => l.precio === null),
    'el precio no se copia al agregar la línea: se congela al confirmar');

  // ------------------------------- 3. confirmar congela el precio y NO reserva
  const reservadoAntes = (await listar('existencias')).reduce((t, e) => t + (e.reservado || 0), 0);
  await vnd.click('#confirmar');
  // Se espera a que el pedido ESTÉ confirmado, no a que aparezca un botón que
  // ya estaba en la pantalla: esperar un cartel que ya estaba visible es la
  // falla mentirosa que esta casa ya se comió dos veces.
  const seConfirmo = await hastaQue(async () => (await leerDoc(`empresas/empresa/pedidos/${pedido}`))?.estado === 'confirmado', 60);
  afirmar(seConfirmo, 'el pedido no quedó confirmado');

  const lineas2 = await listar(`pedidos/${pedido}/lineas`);
  const cer = lineas2.find((l) => l.sku === 'CER-473');
  afirmar(cer?.precio === 48 && cer?.importe === 150 * 48,
    `el precio tiene que quedar congelado en la línea al confirmar: precio ${cer?.precio}, importe ${cer?.importe}`);
  const elPedido = await leerDoc(`empresas/empresa/pedidos/${pedido}`);
  afirmar(elPedido?.importe === 150 * 48 + 30 * 62, `el total del pedido está mal: ${elPedido?.importe}`);

  const reservadoDespues = (await listar('existencias')).reduce((t, e) => t + (e.reservado || 0), 0);
  afirmar(reservadoDespues === reservadoAntes,
    `CONFIRMAR NO RESERVA NADA, y reservó ${reservadoDespues - reservadoAntes}: el stock se compromete recién cuando alguien va a ir a buscarlo`);

  // El precio congelado NO se mueve aunque cambie la lista.
  await fetch(`${FIRESTORE}/empresas/empresa/productos/CER-473?updateMask.fieldPaths=precio`, {
    method: 'PATCH', headers: DUENIO, body: JSON.stringify({ fields: { precio: valor(99) } })
  });
  const lineaDespues = await leerDoc(`empresas/empresa/pedidos/${pedido}/lineas/CER-473`);
  afirmar(lineaDespues?.precio === 48,
    `cambió la lista de precios y el pedido viejo cambió solo de importe (${lineaDespues?.precio}): el vendedor quedaría contestando por un número que nunca dijo`);

  // ------------------------- 4. el vendedor no puede tocar el stock (reglas)
  const tokenVnd = await vnd.evaluate(async () => {
    const { auth } = await import('./js/nube.js');
    return auth.currentUser.getIdToken();
  });
  const comoVendedor = (ruta, fields) => fetch(`${FIRESTORE}/${ruta}`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${tokenVnd}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields })
  });
  const tocarStock = await comoVendedor(`empresas/empresa/existencias/${encodeURIComponent('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE')}`,
    { cantidad: valor(9999) });
  afirmar(tocarStock.status === 403, `un vendedor pudo escribir una existencia (${tocarStock.status})`);
  // Las existencias SÍ las lee, porque el disponible es un cálculo que no se
  // guarda y lo tiene que sumar él. Lo que no puede es leer el libro, los
  // pallets ni los inventarios, y eso sí se verifica.
  for (const [coleccion, que] of [['movimientos', 'el libro'], ['pallets', 'los pallets'], ['conteos', 'los inventarios'], ['tareas', 'las tareas del depósito']]) {
    const r = await fetch(`${FIRESTORE}/empresas/empresa/${coleccion}?pageSize=1`, { headers: { Authorization: `Bearer ${tokenVnd}` } });
    afirmar(r.status === 403, `un vendedor pudo leer ${que} (${r.status})`);
  }
  const moverAlgo = await comoVendedor('empresas/empresa/movimientos/inventado', { tipo: valor('ajuste') });
  afirmar(moverAlgo.status === 403, `un vendedor pudo escribir un movimiento (${moverAlgo.status})`);
  const mandarloAPreparar = await fetch(`${FIRESTORE}/empresas/empresa/pedidos/${pedido}?updateMask.fieldPaths=estado`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${tokenVnd}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { estado: valor('en preparación') } })
  });
  afirmar(mandarloAPreparar.status === 403,
    `un vendedor pudo mandar el pedido a preparación (${mandarloAPreparar.status}): mandar a alguien a caminar el depósito es del depósito`);

  // ------------------------------ 5. el encargado lo manda a preparar
  const pc = await (await navegador.newContext()).newPage();
  const errores = [];
  pc.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  await abrir(pc, 'index.html', 'jefe@acme.uy');
  await pc.waitForSelector('.nav', { timeout: 20000 });
  afirmar(await pc.isVisible('[data-ir="pedidos"]'), 'con el módulo prendido no aparece la pantalla de pedidos');

  await pc.click('[data-ir="pedidos"]');
  await pc.waitForSelector(`[data-pedido="${pedido}"]`, { timeout: 20000 });
  await pc.click(`[data-pedido="${pedido}"]`);
  await pc.waitForSelector('#preparar', { timeout: 15000 });
  await pc.click('#preparar');
  await pc.waitForSelector('#guardar3');
  await pc.selectOption('#bro', { index: 0 });
  await pc.click('#guardar3');
  const paso = await hastaQue(async () => (await leerDoc(`empresas/empresa/pedidos/${pedido}`))?.estado === 'en preparación', 60);
  afirmar(paso, 'el pedido no pasó a preparación');
  await pc.waitForSelector('#terminar', { timeout: 20000 }).catch(() => {});

  const enPreparacion = await leerDoc(`empresas/empresa/pedidos/${pedido}`);
  afirmar(enPreparacion?.ubicacionDeSalida === 'MUELLE 1',
    `lo preparado tiene que quedar en algún lado y no dice dónde: "${enPreparacion?.ubicacionDeSalida}"`);

  // LA RESERVA SE HACE ACÁ.
  const hayAhora = await listar('existencias');
  const reservado = (u, sku) => hayAhora.find((e) => e.ubicacion === u && e.sku === sku && e.palletId === 'SIN-PALLET')?.reservado || 0;
  afirmar(reservado('05-02-A-01', 'CER-473') + reservado('03-12-B-01', 'CER-473') === 150,
    `tenían que quedar 150 cervezas reservadas y quedaron ${reservado('05-02-A-01', 'CER-473') + reservado('03-12-B-01', 'CER-473')}`);
  afirmar(reservado('MUELLE 1', 'CER-473') === 0,
    'se reservó mercadería del muelle: lo que está en la zona de salida ya es de otro pedido');

  const lineasPrep = await listar(`pedidos/${pedido}/lineas`);
  const cerPrep = lineasPrep.find((l) => l.sku === 'CER-473');
  const aguaPrep = lineasPrep.find((l) => l.sku === 'AGU-2L');
  // RECORRIDO: la 05 se camina antes que la 03, así que de ahí sale primero.
  afirmar(cerPrep.sugerencias?.[0]?.ubicacion === '05-02-A-01',
    `la primera sugerencia tiene que seguir el recorrido del depósito y dice ${cerPrep.sugerencias?.[0]?.ubicacion}`);
  afirmar(cerPrep.sugerencias?.length === 2 && cerPrep.sugerencias[1].ubicacion === '03-12-B-01',
    'una línea que no entra en una sola posición se parte en dos, siguiendo el recorrido');
  afirmar((aguaPrep.sugerencias || []).every((s) => s.ubicacion !== '03-12-B-01'),
    'se sugirió sacar de un pallet bloqueado: de ahí no se prepara un pedido aunque alcance');
  afirmar(aguaPrep.faltaDesdeElVamos === 30 || (aguaPrep.sugerencias || []).length === 1,
    'el agua disponible estaba en una sola posición y tendría que salir de ahí');

  // El disponible del vendedor baja por la reserva, sin que nadie moviera nada.
  // Se vuelve a entrar como entraría él: cerrando lo que tenía abierto.
  await vnd.goto(`${SITIO}/vendedor.html?emulador=1`);
  await vnd.waitForSelector('[data-ir="disponible"]', { timeout: 20000 });
  await vnd.click('[data-ir="disponible"]');
  await vnd.waitForSelector('#lista2 .renglon', { timeout: 15000 });
  const queHay2 = await vnd.textContent('#lista2');
  afirmar(/\b30\b/.test(queHay2) && !/530/.test(queHay2),
    `al reservarse 150 el disponible tenía que bajar de 180 a 30: "${queHay2.replace(/\s+/g, ' ').trim().slice(0, 80)}"`);

  // ------------------- 6. el pedido ya no se edita solo: alguien está caminando
  const tocarLaLinea = await fetch(`${FIRESTORE}/empresas/empresa/pedidos/${pedido}/lineas/CER-473?updateMask.fieldPaths=cantidadPedida`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${tokenVnd}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { cantidadPedida: valor(500) } })
  });
  afirmar(tocarLaLinea.status === 403,
    `el vendedor pudo cambiar una línea con el pedido ya en preparación (${tocarLaLinea.status}): cada cambio de acá en adelante es un viaje más de una persona`);

  // ----------------------------------------- 7. el Bro lo prepara
  await pc.click('#cerrar');
  await pc.waitForSelector('#cerrar', { state: 'detached', timeout: 15000 }).catch(() => {});
  await pc.click('[data-ir="equipo"]');
  await pc.waitForSelector('#sumar');
  await pc.fill('#nombre', 'Marcelo');
  await pc.click('#sumar');
  await pc.waitForSelector('.qr-marco canvas', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 500));
  const invitaciones = await (await fetch(`${FIRESTORE.replace('/empresas', '')}/invitaciones?pageSize=5`, { headers: DUENIO })).json();
  const alta = decodeURIComponent(invitaciones.documents[0].name.split('/').pop());
  await pc.click('#listo');

  // El vendedor no tiene número de Bro, y una consulta ordenada por ese campo
  // lo deja afuera sin decir nada: el encargado no sabría quién puede tomarle
  // pedidos. Tiene que estar en la pantalla del equipo.
  const elEquipo = await pc.textContent('#gente');
  afirmar(/Silvana/.test(elEquipo),
    `el equipo tiene que mostrar a los vendedores: "${elEquipo.replace(/\s+/g, ' ').trim().slice(0, 140)}"`);

  const ctxBro = await navegador.newContext({ viewport: CELULAR, hasTouch: true, isMobile: true });
  const tel = await ctxBro.newPage();
  const erroresBro = [];
  tel.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/.test(m.text())) erroresBro.push(m.text());
  });
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await tel.waitForSelector('#escanear', { timeout: 20000 });
  afirmar(await tel.isVisible('[data-ir="pedidos"]'), 'el Bro no ve la tecla de los pedidos');

  await tel.click('[data-ir="pedidos"]');
  await tel.waitForSelector(`[data-pedido="${pedido}"]`, { timeout: 20000 });

  // El Bro tiene que ver A QUIÉN le está preparando, no un código de cliente.
  // "SUPER-01" no le dice nada a alguien que está armando el pedido en el
  // pasillo; "Supermercados del Centro" sí.
  afirmar(/Supermercados del Centro/.test(await tel.textContent('.lista')),
    'en el celular el pedido sale con el código del cliente y no con su nombre');
  await tel.click(`[data-pedido="${pedido}"]`);
  await tel.waitForSelector('[data-linea]', { timeout: 20000 });
  const loQueVe = await tel.textContent('.lista');
  afirmar(/05-02-A-01/.test(loQueVe), 'el celular no le dice de dónde sacar');

  const movimientosAntes = (await listar('movimientos')).length;

  // LA SUGERENCIA SE PROPONE, NO SE IMPONE: el pallet de la 05 estaba atrás de
  // otro, así que saca las 150 de la 03, que tiene 120... y después 30 de la 05.
  const tomar = async (sku, ubicacion, cuanto) => {
    await tel.click(`[data-linea="${sku}"]`);
    await tel.waitForSelector('#guardar');
    await tel.fill('#ubicacion', ubicacion);
    await tel.fill('#pallet', '');
    await tel.fill('#cantidad', String(cuanto));
    await tel.click('#guardar');
    await tel.waitForSelector('#guardar', { state: 'detached', timeout: 15000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 600));
  };
  await tomar('CER-473', '03-12-B-01', 120);
  await tomar('CER-473', '05-02-A-01', 30);
  await tomar('AGU-2L', '05-02-A-01', 30);

  const tomadas = await listar(`pedidos/${pedido}/lineas`);
  const cerTomada = tomadas.find((l) => l.sku === 'CER-473');
  afirmar(cerTomada?.cantidadPreparada === 150, `el Bro sacó 150 y quedó ${cerTomada?.cantidadPreparada}`);
  afirmar((cerTomada?.tomado || []).some((t) => t.ubicacion === '03-12-B-01'),
    'lo que el Bro sacó de verdad tiene que quedar anotado, aunque no sea lo sugerido');

  // El stock se movió a la zona de salida y la reserva se soltó al sacarlo.
  const hayDespues = await listar('existencias');
  const enLa03 = hayDespues.find((e) => e.ubicacion === '03-12-B-01' && e.sku === 'CER-473' && e.palletId === 'SIN-PALLET');
  afirmar(enLa03?.cantidad === 0, `de la 03 salieron 120 y quedó ${enLa03?.cantidad}`);
  afirmar((enLa03?.reservado || 0) === 0,
    `sacar lo reservado y soltar la reserva es un solo acto, y quedó reservado ${enLa03?.reservado}`);
  // En la zona de salida lo preparado va en la estiba del pedido, separado de
  // las 500 que ya estaban ahí para otro: por eso son dos documentos.
  const enElMuelle = hayDespues.filter((e) => e.ubicacion === 'MUELLE 1' && e.sku === 'CER-473');
  const totalMuelle = enElMuelle.reduce((t, e) => t + (e.cantidad || 0), 0);
  afirmar(totalMuelle === 650, `lo preparado tiene que quedar en el muelle: hay ${totalMuelle}`);
  afirmar(enElMuelle.some((e) => e.palletId === pedido && e.cantidad === 150),
    `lo preparado tiene que quedar en la estiba del pedido, no mezclado: ${enElMuelle.map((e) => `${e.palletId}=${e.cantidad}`).join(', ')}`);
  afirmar((await listar('movimientos')).length === movimientosAntes + 3,
    'preparar tiene que dejar un movimiento por cada cosa que se sacó');

  // De un pallet bloqueado no se saca ni a mano.
  await tel.click('[data-linea="AGU-2L"]');
  await tel.waitForSelector('#guardar');
  await tel.fill('#ubicacion', '03-12-B-01');
  await tel.fill('#pallet', 'P-0009');
  await tel.fill('#cantidad', '10');
  await tel.click('#guardar');
  await elAvisoDiceEn(tel, '#dicho-tomar', /bloqueado|vencido/i,
    'de un pallet bloqueado no se prepara un pedido, aunque alcance');
  await tel.click('#cerrar');

  // ------------------------------------------ 8. terminar y despachar
  await tel.waitForSelector('#terminar', { timeout: 15000 });
  await tel.click('#terminar');
  const quedoPreparado = await hastaQue(async () => (await leerDoc(`empresas/empresa/pedidos/${pedido}`))?.estado === 'preparado', 60);
  afirmar(quedoPreparado, 'el Bro terminó de prepararlo y el pedido no quedó preparado');
  const preparado = await leerDoc(`empresas/empresa/pedidos/${pedido}`);
  afirmar(preparado?.preparadoPor?.numeroBro === 1, 'el pedido preparado tiene que quedar firmado por quien lo preparó');
  afirmar(preparado?.completo === true, 'el pedido salió completo y quedó marcado como incompleto');

  // Lo que quedó reservado y no se tomó se libera: si no, el disponible miente.
  const sobras = (await listar('existencias')).reduce((t, e) => t + (e.reservado || 0), 0);
  afirmar(sobras === 0, `quedaron ${sobras} unidades reservadas por un pedido que ya está en el muelle`);

  // Un pedido preparado no se edita: se cancela y se rehace.
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('[data-ir="pedidos"]', { timeout: 20000 });
  await pc.click('[data-ir="pedidos"]');
  await pc.waitForSelector(`[data-pedido="${pedido}"]`, { timeout: 20000 });
  await pc.click(`[data-pedido="${pedido}"]`);
  await pc.waitForSelector('#despachar', { timeout: 15000 });
  const loQueDice = await pc.textContent('.hoja');
  afirmar(/se cancela y se rehace|ya está preparado/i.test(loQueDice),
    'con el pedido preparado tendría que decir que no se edita, y por qué');
  afirmar(!(await pc.isVisible('#agregar')), 'con el pedido preparado igual deja agregar líneas');

  const antesDeDespachar = (await listar('movimientos')).length;
  await pc.click('#despachar');
  const despachado = await hastaQue(async () => (await leerDoc(`empresas/empresa/pedidos/${pedido}`))?.estado === 'despachado', 60);
  afirmar(despachado, 'el pedido no quedó despachado');
  const salio = await hastaQue(async () => {
    const t = (await listar('existencias'))
      .filter((x) => x.ubicacion === 'MUELLE 1' && x.sku === 'CER-473')
      .reduce((a, x) => a + (x.cantidad || 0), 0);
    return t === 500;
  }, 60);
  afirmar(salio, 'lo despachado tiene que salir del muelle: la mercadería se fue del depósito');
  afirmar((await listar('movimientos')).length > antesDeDespachar,
    'el despacho tiene que quedar en el libro');

  // --------------------------------- 9. un módulo apagado no existe
  const sinPedidos = mkdtempSync(join(tmpdir(), 'sin-pedidos-'));
  carpetas.push(sinPedidos);
  cpSync(publico, sinPedidos, { recursive: true });
  const cfg2 = join(sinPedidos, 'js', 'config.js');
  writeFileSync(cfg2, prender(readFileSync(cfg2, 'utf8'), false), 'utf8');
  servidores.push(servir(sinPedidos, 8101));
  await new Promise((r) => setTimeout(r, 900));
  const otro = await (await navegador.newContext()).newPage();
  const pedidosDelNavegador = [];
  otro.on('request', (r) => pedidosDelNavegador.push(r.url()));
  await otro.goto(`${SIN_PEDIDOS}/index.html?emulador=1`);
  await otro.waitForSelector('#entrar');
  await otro.fill('#correo', 'jefe@acme.uy');
  await otro.fill('#clave', 'una-clave-larga');
  await otro.click('#entrar');
  await otro.waitForSelector('.nav', { timeout: 20000 });
  afirmar(!(await otro.isVisible('[data-ir="pedidos"]')), 'con el módulo apagado igual aparece la pantalla de pedidos');
  afirmar(!(await otro.isVisible('[data-ir="clientes"]')), 'con el módulo apagado igual aparece la pantalla de clientes');

  await otro.goto(`${SIN_PEDIDOS}/index.html?emulador=1#pedidos`);
  // El nombre de dónde estás vive ahora en la cabecera de arriba, no adentro
  // de la pantalla: una sola barra con el título, los números y las acciones.
  // Se verifica lo mismo de antes, leído donde la persona lo lee.
  await otro.waitForSelector('#titulo', { timeout: 15000 });
  afirmar((await otro.textContent('#titulo')) !== 'Pedidos',
    'con el módulo apagado se llega igual escribiendo el hash en la dirección');
  afirmar(!pedidosDelNavegador.some((u) => u.includes('pantalla-pedidos.js')),
    'con el módulo apagado el navegador igual se descarga el archivo de la pantalla');

  // Y la puerta del vendedor tampoco existe.
  await otro.goto(`${SIN_PEDIDOS}/vendedor.html?emulador=1`);
  await otro.waitForSelector('.hoja h2', { timeout: 15000 });
  afirmar(/no hay pedidos/i.test(await otro.textContent('.hoja h2')),
    'con el módulo apagado la pantalla del vendedor igual pide la contraseña');

  afirmar(errores.length === 0, `la consola del tablero tiró errores: ${errores.slice(0, 2).join(' · ')}`);
  afirmar(erroresVnd.length === 0, `la consola del vendedor tiró errores: ${erroresVnd.slice(0, 2).join(' · ')}`);
  afirmar(erroresBro.length === 0, `la consola del celular tiró errores: ${erroresBro.slice(0, 2).join(' · ')}`);
} catch (e) {
  mal++;
  fallas.push(`se cortó antes de terminar: ${e.message}`);
  console.error(e);
} finally {
  for (const n of navegadores) await n.close().catch(() => {});
  for (const s of servidores) s.kill();
}

console.log(`\n  ${bien} bien, ${mal} mal\n`);
if (fallas.length) {
  console.log('  Lo que falló:');
  for (const f of fallas) console.log(`   · ${f}`);
  console.log('');
}
process.exit(mal ? 1 : 0);
