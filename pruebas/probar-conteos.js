// Banco de pruebas de los conteos de inventario.
//
// Entra por la misma puerta que el usuario: el encargado abre el inventario
// desde el tablero y el Bro lo cuenta desde el celular, tocando los botones.
//
// Lo que más vigila son las cuatro reglas de oficio del paso:
//   1. CONTAR NO MUEVE STOCK. Se cuentan las existencias antes y después.
//   2. UNA DIFERENCIA SE RECUENTA ANTES DE AJUSTAR.
//   3. UNA LÍNEA QUE SE MOVIÓ DESPUÉS DE CONTADA NO SE AJUSTA.
//   4. EL AJUSTE LO FIRMA EL ADMIN, y eso lo frenan las reglas, no la pantalla.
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
const SITIO = 'http://127.0.0.1:8096';
const SIN_CONTEOS = 'http://127.0.0.1:8097';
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

/** El listado que manda el encargado para contar sólo eso. */
const LISTADO = ['Codigo;Detalle', 'CER-473;CERVEZA RUBIA LATA 473'].join('\n');

const publico = new URL('../publico/', import.meta.url).pathname;
const servidores = [];
const navegadores = [];
const carpetas = [];

try {
  // ----------------------------------------------------- la mesa servida
  await vaciar();
  const admin = await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jefe@acme.uy', password: 'una-clave-larga', returnSecureToken: true })
  })).json();
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });
  for (const [sku, desc] of [['CER-473', 'Cerveza rubia 473 cc'], ['AGU-2L', 'Agua sin gas 2 L'], ['GAL-5', 'Galletas surtidas 400 g']]) {
    await sembrar(`empresas/empresa/productos/${sku}`, {
      sku, descripcion: desc, unidadBase: 'UN', activo: true, controlaLote: false,
      presentaciones: [{ nombre: 'Unidad', barcode: null, unidades: 1, esBase: true }], barcodes: []
    });
  }
  for (const [codigo, zona] of [['MUELLE 1', 'Recepción'], ['03-12-B-01', 'Almacén'], ['03-12-B-02', 'Almacén']]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo: 'rack',
      capacidadPallets: 2, ocupados: 0, estado: 'activa', nivel: 1
    });
  }
  // Lo que el sistema dice que hay. La de MUELLE 1 está a propósito fuera de
  // la zona que se va a contar: un alcance que cuenta de más no es un alcance.
  const EXISTE = [
    ['03-12-B-01', 'CER-473', 120],
    ['03-12-B-01', 'AGU-2L', 60],
    ['03-12-B-02', 'GAL-5', 24],
    ['MUELLE 1', 'CER-473', 48]
  ];
  for (const [ubicacion, sku, cantidad] of EXISTE) {
    await sembrar(`empresas/empresa/existencias/${encodeURIComponent(`${ubicacion}__SIN-PALLET__${sku}__SIN-LOTE`)}`, {
      depositoId: 'principal', ubicacion, palletId: 'SIN-PALLET', sku, loteId: 'SIN-LOTE',
      cantidad, vencimiento: null, estado: 'disponible'
    });
  }

  const carpeta = mkdtempSync(join(tmpdir(), 'conteo-'));
  carpetas.push(carpeta);
  const listado = join(carpeta, 'para-contar.csv');
  writeFileSync(listado, LISTADO, 'utf8');

  servidores.push(servir(publico, 8096));
  await new Promise((r) => setTimeout(r, 900));
  const navegador = await chromium.launch();
  navegadores.push(navegador);
  const pc = await (await navegador.newContext()).newPage();
  const errores = [];
  pc.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });

  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav');

  afirmar(await pc.isVisible('[data-ir="conteos"]'), 'con el módulo de conteos prendido no aparece la pantalla de inventarios');

  // ---------------------------------------------- 1. el Bro que va a contar
  await pc.click('[data-ir="equipo"]');
  await pc.waitForSelector('#sumar');
  await pc.fill('#nombre', 'Marcelo');
  await pc.click('#sumar');
  await pc.waitForSelector('.qr-marco canvas', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 500));
  const invitaciones = await (await fetch(`${FIRESTORE.replace('/empresas', '')}/invitaciones?pageSize=5`, { headers: DUENIO })).json();
  const alta = decodeURIComponent(invitaciones.documents[0].name.split('/').pop());
  await pc.click('#listo');

  // ------------------------------------------- 2. abrir el inventario por zona
  await pc.click('[data-ir="conteos"]');
  await pc.waitForSelector('#nuevo:not([disabled])');
  await pc.click('#nuevo');
  await pc.waitForSelector('#alcance');
  await pc.selectOption('#alcance', 'zona');
  await pc.click('#elegir-zona input[value="Almacén"]');
  await pc.waitForFunction(() => /líneas en/.test(document.querySelector('#cuantas')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const dice = await pc.textContent('#cuantas');
  afirmar(/3 líneas en 2 posiciones/.test(dice),
    `antes de empezar tiene que decir cuántas líneas son: contar 900 no es lo mismo que 12. Dijo: "${dice.trim()}"`);

  await pc.selectOption('#bro', '1');
  await pc.click('#guardar');
  await pc.waitForSelector('#cerrar-conteo', { timeout: 15000 });

  const conteos1 = await listar('conteos');
  afirmar(conteos1.length === 1 && conteos1[0].estado === 'abierto', 'el inventario no quedó abierto');
  const conteo = conteos1[0].id;
  afirmar(conteos1[0].iniciadoPor?.nombre === 'Rodrigo', 'no queda quién abrió el inventario');
  afirmar(conteos1[0].modo === 'ciego', 'el inventario tendría que arrancar a ciegas');

  const lineas1 = await listar(`conteos/${conteo}/lineas`);
  afirmar(lineas1.length === 3, `el alcance tendría que traer 3 líneas y trajo ${lineas1.length}`);
  afirmar(!lineas1.some((l) => l.ubicacion === 'MUELLE 1'),
    'el inventario de una zona se llevó una posición de otra zona');
  afirmar(lineas1.every((l) => l.contado === null && l.esperado === null),
    'una línea recién abierta no puede traer nada contado: null no es cero');

  await pc.click('#cerrar-conteo');

  // Mientras el conteo está abierto, el depósito sigue andando: se prepararon
  // 4 galletas para un pedido. LA FOTO SE SACA AL CONTAR, no al abrir, así que
  // el Bro que encuentre 20 tiene que dar justo y no arrastrar una diferencia
  // que ya se explicó sola.
  await sembrar(`empresas/empresa/existencias/${encodeURIComponent('03-12-B-02__SIN-PALLET__GAL-5__SIN-LOTE')}`, {
    depositoId: 'principal', ubicacion: '03-12-B-02', palletId: 'SIN-PALLET', sku: 'GAL-5',
    loteId: 'SIN-LOTE', cantidad: 20, vencimiento: null, estado: 'disponible'
  });

  // -------------------------------------------- 3. el celular del que cuenta
  const movimientosAntes = (await listar('movimientos')).length;
  const ctxBro = await navegador.newContext({ viewport: CELULAR, hasTouch: true, isMobile: true });
  const tel = await ctxBro.newPage();
  const erroresBro = [];
  tel.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/.test(m.text())) erroresBro.push(m.text());
  });
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await tel.waitForSelector('#escanear', { timeout: 20000 });
  afirmar(await tel.isVisible('[data-ir="conteos"]'), 'el Bro no ve la tecla del inventario');

  await tel.click('[data-ir="conteos"]');
  await tel.waitForSelector('[data-conteo]', { timeout: 15000 });
  await tel.click('[data-conteo]');
  await tel.waitForSelector('[data-posicion]', { timeout: 15000 });

  const posiciones = await tel.$$eval('[data-posicion]', (bs) => bs.map((b) => b.dataset.posicion));
  afirmar(posiciones.join(',') === '03-12-B-01,03-12-B-02',
    `el conteo se camina por posición, no por producto: mostró ${posiciones.join(', ')}`);

  // ------------------------------------------------------ 4. contar a ciegas
  await tel.click('[data-posicion="03-12-B-01"]');
  await tel.waitForSelector('[data-linea]');
  const loQueSeVe = await tel.textContent('.pagina-bro');
  afirmar(!/120|El sistema dice/.test(loQueSeVe),
    `a ciegas no se puede ver lo que el sistema dice antes de contar: la pantalla mostró "${loQueSeVe.replace(/\s+/g, ' ').trim().slice(0, 120)}"`);

  const contarLinea = async (sku, cuanto) => {
    const b = await tel.$(`[data-linea*="__${sku}__"]`);
    await b.click();
    await tel.waitForSelector('#guardar');
    await tel.fill('#cantidad', String(cuanto));
    await tel.click('#guardar');
    // Se espera a que la hoja se vaya: si no, el próximo toque le pega a la
    // hoja que todavía está arriba y la prueba se cae por una razón que no es.
    await tel.waitForSelector('#guardar', { state: 'detached', timeout: 15000 }).catch(() => {});
  };

  await contarLinea('CER-473', 120);
  await tel.waitForSelector('[data-linea]', { timeout: 15000 });
  await hastaQue(async () => (await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${encodeURIComponent('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE')}`))?.contado === 120);
  const justa = await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${encodeURIComponent('03-12-B-01__SIN-PALLET__CER-473__SIN-LOTE')}`);
  afirmar(justa.diferencia === 0 && justa.esperado === 120, 'contar lo mismo que dice el sistema tendría que dar diferencia cero');
  afirmar(justa.contadoPor?.numeroBro === 1, 'lo contado no quedó firmado por el Bro que contó');

  // ------------------------------ 5. una diferencia se recuenta, y sin soplar
  const b2 = await tel.$('[data-linea*="__AGU-2L__"]');
  await b2.click();
  await tel.waitForSelector('#guardar');
  await tel.fill('#cantidad', '54');
  await tel.click('#guardar');
  await tel.waitForSelector('#dicho-hoja:not([hidden])', { timeout: 10000 });
  const pedido = await tel.textContent('#dicho-hoja');
  afirmar(/una vez más|de nuevo/i.test(pedido), `una diferencia tiene que pedir recuento: dijo "${pedido.trim()}"`);
  afirmar(!/60/.test(pedido), `el recuento no se pide soplando el número: dijo "${pedido.trim()}"`);

  await tel.fill('#cantidad', '54');
  await tel.click('#guardar');
  await tel.waitForSelector('[data-linea]', { timeout: 15000 });
  const llaveAgua = encodeURIComponent('03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE');
  await hastaQue(async () => (await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${llaveAgua}`))?.recontada === true);
  const agua = await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${llaveAgua}`);
  afirmar(agua.recontada === true && agua.contado === 54 && agua.diferencia === -6,
    'el recuento no quedó anotado como recuento');

  // ------------------------------------------- 6. CONTAR NO MUEVE UN SOLO BULTO
  afirmar(await cuantoHay('03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE') === 60,
    'contar movió el stock: contar es averiguar, no decidir');
  afirmar((await listar('movimientos')).length === movimientosAntes,
    'contar escribió movimientos en el libro, y no tendría que escribir ninguno');

  // -------------------------- 7. lo que apareció donde no tenía que haber nada
  await tel.click('#volver');
  await tel.waitForSelector('[data-posicion]');
  await tel.click('[data-posicion="03-12-B-02"]');
  await tel.waitForSelector('#aparecio');
  await tel.click('#aparecio');
  await tel.waitForSelector('#guardar');
  await tel.fill('#sku', 'AGU-2L');
  await tel.fill('#cantidad', '8');
  await tel.click('#guardar');
  const llaveAparecida = encodeURIComponent('03-12-B-02__SIN-PALLET__AGU-2L__SIN-LOTE');
  const aparecio = await hastaQue(async () => !!(await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${llaveAparecida}`)));
  const nueva = aparecio ? await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${llaveAparecida}`) : null;
  afirmar(nueva?.aparecida === true && nueva?.esperado === 0 && nueva?.diferencia === 8,
    'lo que apareció en un hueco que el sistema tenía vacío no quedó anotado: eso es la mitad del valor de contar');

  // ---------------------------- 8. no deja cerrar con una línea sin contar
  await tel.click('#volver');
  await tel.waitForSelector('#terminar');
  await tel.click('#terminar');
  await tel.waitForSelector('#dicho:not([hidden])', { timeout: 10000 });
  const sinContar = await tel.textContent('#dicho');
  afirmar(/sin contar no es cero/.test(sinContar),
    `faltando contar una línea no se puede cerrar, y hay que decir por qué: dijo "${sinContar.trim()}"`);

  // Se cuenta la que faltaba y recién ahí cierra.
  await tel.click('[data-posicion="03-12-B-02"]');
  await tel.waitForSelector('[data-linea]');
  await contarLinea('GAL-5', 20);
  await tel.waitForSelector('[data-linea]', { timeout: 15000 });
  const llaveGalletas = encodeURIComponent('03-12-B-02__SIN-PALLET__GAL-5__SIN-LOTE');
  await hastaQue(async () => (await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${llaveGalletas}`))?.contado === 20);
  const galletas = await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${llaveGalletas}`);
  afirmar(galletas?.esperado === 20 && galletas?.diferencia === 0,
    `la foto se saca al contar, no al abrir: el sistema tenía 20 cuando contaron y la línea dice que esperaba ${galletas?.esperado} (diferencia ${galletas?.diferencia})`);
  await tel.click('#volver');
  await tel.waitForSelector('#terminar');
  await tel.click('#terminar');
  await hastaQue(async () => (await leerDoc(`empresas/empresa/conteos/${conteo}`))?.estado === 'cerrado');
  afirmar((await leerDoc(`empresas/empresa/conteos/${conteo}`))?.estado === 'cerrado',
    'con todo contado el Bro tendría que poder cerrar el conteo');

  // --------------------- 9. LAS REGLAS: contar es del piso, ajustar es del admin
  const token = await tel.evaluate(async () => {
    const { auth } = await import('./js/nube.js');
    return auth.currentUser.getIdToken();
  });
  const comoBro = (ruta, datos, mascara) => fetch(
    `${FIRESTORE}/${ruta}?${mascara.map((c) => `updateMask.fieldPaths=${c}`).join('&')}`,
    { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });

  const marcarAjustada = await comoBro(`empresas/empresa/conteos/${conteo}/lineas/${llaveAgua}`,
    { fields: { ajustada: valor(true) } }, ['ajustada']);
  afirmar(marcarAjustada.status === 403,
    `un Bro pudo marcar una línea como ajustada (${marcarAjustada.status}): ajustar mueve stock y lo firma el encargado`);

  const cerrarloEl = await comoBro(`empresas/empresa/conteos/${conteo}`,
    { fields: { estado: valor('ajustado') } }, ['estado']);
  afirmar(cerrarloEl.status === 403,
    `un Bro pudo dejar el inventario en "ajustado" (${cerrarloEl.status}): eso es decir que la empresa se come la diferencia`);

  const abrirloEl = await fetch(`${FIRESTORE}/empresas/empresa/conteos/INVENTADO`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { alcance: valor('deposito') } })
  });
  afirmar(abrirloEl.status === 403, `un Bro pudo abrir un inventario por su cuenta (${abrirloEl.status})`);

  // ------------------------------------- 10. el encargado resuelve, de a una
  await pc.reload();
  await pc.waitForSelector('.nav');
  await pc.click('[data-ir="conteos"]');
  await pc.waitForSelector('[data-conteo]');
  await pc.click('[data-conteo]');
  await pc.waitForSelector('#cerrar-conteo');
  const resumen = await pc.textContent('.hoja .tarjetas');
  afirmar(/Dieron justo/.test(resumen) && /Unidades en juego/.test(resumen), 'el resumen del inventario no muestra lo que importa');

  // Una línea que nadie recontó NO se ajusta.
  await pc.click(`[data-linea="03-12-B-02__SIN-PALLET__AGU-2L__SIN-LOTE"]`);
  await pc.waitForSelector('#ajustarla');
  await pc.click('#ajustarla');
  await elAvisoDiceEn(pc, '#dicho-linea', /no se recontó/,
    'una diferencia sin recontar no se ajusta, y hay que decir por qué');
  afirmar(await cuantoHay('03-12-B-02__SIN-PALLET__AGU-2L__SIN-LOTE') === 0,
    'se ajustó una línea que nadie había recontado');
  await pc.click('#dejarla');

  // ---------------- 11. una línea que se movió después de contada no se ajusta
  // Alguien sacó dos más mientras el encargado miraba el informe. Es el caso
  // que el congelamiento del depósito quiere evitar, y acá se resuelve sin
  // parar el depósito: si el número cambió, se movió.
  await sembrar(`empresas/empresa/existencias/${decodeURIComponent(llaveAgua)}`, {
    depositoId: 'principal', ubicacion: '03-12-B-01', palletId: 'SIN-PALLET', sku: 'AGU-2L',
    loteId: 'SIN-LOTE', cantidad: 58, vencimiento: null, estado: 'disponible'
  });
  await pc.click(`[data-linea="03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE"]`);
  await pc.waitForSelector('#ajustarla');
  await pc.click('#ajustarla');
  await elAvisoDiceEn(pc, '#dicho-linea', /movió esta posición después/,
    'una línea que se movió después de contada no se ajusta');
  afirmar(await cuantoHay('03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE') === 58,
    'el ajuste de una línea movida igual tocó el stock');
  afirmar((await leerDoc(`empresas/empresa/conteos/${conteo}/lineas/${llaveAgua}`))?.movida === true,
    'la línea movida no quedó marcada para que alguien la mire');
  await pc.click('#dejarla');

  // Devolvieron las dos que faltaban, y ahora sí el ajuste corresponde.
  await sembrar(`empresas/empresa/existencias/${decodeURIComponent(llaveAgua)}`, {
    depositoId: 'principal', ubicacion: '03-12-B-01', palletId: 'SIN-PALLET', sku: 'AGU-2L',
    loteId: 'SIN-LOTE', cantidad: 60, vencimiento: null, estado: 'disponible'
  });
  await pc.click(`[data-linea="03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE"]`);
  await pc.waitForSelector('#ajustarla');
  await pc.click('#ajustarla');
  await hastaQue(async () => await cuantoHay('03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE') === 54);

  afirmar(await cuantoHay('03-12-B-01__SIN-PALLET__AGU-2L__SIN-LOTE') === 54,
    'el ajuste no dejó el stock en lo que se contó');
  const ajustes = (await listar('movimientos')).filter((m) => m.tipo === 'ajuste');
  afirmar(ajustes.length === 1, `el ajuste tendría que escribir un movimiento y escribió ${ajustes.length}`);
  afirmar(ajustes[0]?.motivo === 'Faltante', `un ajuste sin motivo no sirve para nada: puso "${ajustes[0]?.motivo}"`);
  afirmar(ajustes[0]?.quien?.nombre === 'Rodrigo', 'el ajuste no quedó firmado por quien lo aprobó');
  afirmar(ajustes[0]?.ref?.conteoId === conteo, 'el ajuste no dice de qué inventario salió');

  // ------------------------------------------------- 12. el informe se baja
  // Con el .catch puesto desde el vamos: una espera que falla sin nadie que la
  // atienda se lleva puesto el proceso entero y el banco no llega a contar nada.
  const bajada = pc.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await pc.click('#bajar');
  const archivo = await bajada;
  const texto = archivo ? readFileSync(await archivo.path(), 'utf8') : '(no bajó nada)';
  afirmar(/posicion;pallet;sku/.test(texto) && /AGU-2L/.test(texto) && /GAL-5/.test(texto) && /;54;/.test(texto),
    `el informe del inventario no sale completo: "${texto.replace(/\s+/g, ' ').slice(0, 200)}"`);
  await pc.click('#cerrar-conteo');

  // ------------------------------------------ 13. un inventario por listado
  await pc.click('#nuevo');
  await pc.waitForSelector('#alcance');
  await pc.selectOption('#alcance', 'listado');
  await pc.setInputFiles('#archivo', listado);
  await pc.waitForFunction(() => /líneas en/.test(document.querySelector('#cuantas')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const delListado = await pc.textContent('#cuantas');
  afirmar(/2 líneas en 2 posiciones/.test(delListado),
    `un listado de un solo producto tendría que traer sus dos posiciones: dijo "${delListado.trim()}"`);
  await pc.click('#guardar');
  await pc.waitForSelector('#cerrar-conteo', { timeout: 15000 });
  const porListado = (await listar('conteos')).find((c) => c.alcance === 'listado');
  const lineasListado = await listar(`conteos/${porListado.id}/lineas`);
  afirmar(lineasListado.length === 2 && lineasListado.every((l) => l.sku === 'CER-473'),
    'el inventario por listado se trajo productos que no estaban en el listado');
  await pc.click('#cerrar-conteo');

  // --------------------------------------------- 14. sin señal se sigue contando
  // El Bro abre el inventario UNA VEZ con señal, que es lo que pasa de verdad:
  // lo agarra en la oficina y después camina hasta el fondo del depósito.
  await tel.goto(`${SITIO}/terminal.html?emulador=1#conteos`);
  await tel.waitForSelector('[data-conteo]', { timeout: 15000 });
  await tel.click('[data-conteo]');
  await tel.waitForSelector('[data-posicion]', { timeout: 15000 });

  await ctxBro.setOffline(true);
  await tel.click('[data-posicion="MUELLE 1"]');
  await tel.waitForSelector('[data-linea]', { timeout: 15000 });
  await tel.click('#volver');
  const siguio = await tel.waitForSelector('[data-posicion]', { timeout: 15000 }).then(() => true).catch(() => false);
  if (!siguio) afirmar(false, `sin señal el inventario se colgó: ${(await tel.textContent('body')).replace(/\s+/g, ' ').trim().slice(0, 160)}`);
  if (siguio) {
    await tel.click('[data-posicion="MUELLE 1"]');
    await tel.waitForSelector('[data-linea]');
    await contarLinea('CER-473', 47);
    await new Promise((r) => setTimeout(r, 400));
    await new Promise((r) => setTimeout(r, 600));
    await ctxBro.setOffline(false);
    const subio = await hastaQue(async () => {
      const l = await leerDoc(`empresas/empresa/conteos/${porListado.id}/lineas/${encodeURIComponent('MUELLE 1__SIN-PALLET__CER-473__SIN-LOTE')}`);
      return l?.contado === 47;
    }, 60);
    afirmar(subio, 'lo que el Bro contó sin señal no subió solo al volver la señal');
    const sinSenial = await leerDoc(`empresas/empresa/conteos/${porListado.id}/lineas/${encodeURIComponent('MUELLE 1__SIN-PALLET__CER-473__SIN-LOTE')}`);
    afirmar(sinSenial?.contado === 47 && (sinSenial?.esperado === 48 || sinSenial?.deApertura === true),
      `lo contado sin señal tiene que quedar comparado contra algo y decir contra qué: esperado ${sinSenial?.esperado}, de apertura ${sinSenial?.deApertura}`);
  }

  // --------- 14 bis. una lista vacía sin señal no es una lista vacía
  const otroCel = await navegador.newContext({ viewport: CELULAR, hasTouch: true, isMobile: true });
  const tel2 = await otroCel.newPage();
  await tel2.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await tel2.waitForSelector('#escanear', { timeout: 20000 });
  await tel2.click('[data-ir="conteos"]');
  await tel2.waitForSelector('[data-conteo]', { timeout: 15000 });
  await otroCel.setOffline(true);
  await tel2.click('[data-conteo]');
  await tel2.waitForSelector('.pagina-bro', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 1200));
  const sinBajar = await tel2.textContent('.pagina-bro');
  afirmar(!/no tiene líneas/.test(sinBajar) && /señal/.test(sinBajar),
    `un inventario que el celular nunca abrió, sin señal, no puede decir que está vacío: "${sinBajar.replace(/\s+/g, ' ').trim().slice(0, 140)}"`);
  await otroCel.setOffline(false);

  // ---------- 14 ter. el interruptor de frenar el depósito mientras se cuenta
  //
  // Viene apagado: lo que protege al que contó bien ya está resuelto sin parar
  // nada. Pero cuando se prende, FRENA DE VERDAD, y lo que frena es la regla.
  afirmar((await leerDoc('empresas/empresa/estado/congelado'))?.activo !== true,
    'el congelamiento tendría que venir apagado: frenar el depósito no puede ser lo de fábrica');

  const uidDelBro = ((await listar('miembros'))[0]?.uids || [])[0];
  afirmar(!!uidDelBro, 'no se encontró el aparato del Bro para firmar los movimientos de prueba');

  // Se abre un inventario de una zona, frenándola.
  await pc.click('#nuevo');
  await pc.waitForSelector('#alcance');
  await pc.selectOption('#alcance', 'ubicaciones');
  await pc.fill('#ubis', '03-12-B-01');
  await pc.click('#frenar');
  await pc.waitForFunction(() => /líneas en/.test(document.querySelector('#cuantas')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  await pc.click('#guardar');
  await pc.waitForSelector('#cerrar-conteo', { timeout: 15000 });
  const frenado = (await listar('conteos')).find((c) => c.frenado === true);
  afirmar(!!frenado, 'el inventario no quedó marcado como frenado');
  const freno = await leerDoc('empresas/empresa/estado/congelado');
  afirmar(freno?.activo === true && (freno.ubicaciones || []).includes('03-12-B-01'),
    `al frenar no quedaron anotadas las posiciones: ${JSON.stringify(freno?.ubicaciones)}`);
  afirmar(await pc.isVisible('#avisofreno'), 'el encargado no ve que el depósito está frenado');

  // LA REGLA es la que frena, y se prueba por fuera de la app, con el token
  // del Bro: una posición de la zona congelada no se puede tocar, y una de
  // afuera sí.
  const escribirMovimiento = (ubicacion) => fetch(`${FIRESTORE}/empresas/empresa/movimientos/m-${Math.random().toString(36).slice(2, 12)}`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: {
      tipo: valor('recepcion'), sku: valor('CER-473'), loteId: valor('SIN-LOTE'), cantidad: valor(1),
      desde: valor(null), hacia: valor({ deposito: 'principal', ubicacion, pallet: 'SIN-PALLET' }),
      quien: valor({ uid: uidDelBro, nombre: 'Marcelo', numeroBro: 1 }), depositoId: valor('principal')
    } })
  });
  const adentro = await escribirMovimiento('03-12-B-01');
  afirmar(adentro.status === 403,
    `con el depósito frenado, un Bro igual pudo mover una posición que se está contando (${adentro.status}): el freno tiene que ser la regla, no la pantalla`);
  const afuera = await escribirMovimiento('MUELLE 1');
  afirmar(afuera.ok,
    `el freno de una zona se llevó puesto el resto del depósito (${afuera.status}): se frena lo que se cuenta, no todo`);

  // El celular lo dice antes, en vez de dejar que cargue y después rebote.
  await tel.goto(`${SITIO}/terminal.html?emulador=1&u=03-12-B-01`);
  await tel.waitForSelector('.pagina-bro', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 800));
  const loQueDice = await tel.textContent('.pagina-bro');
  afirmar(/contando inventario/.test(loQueDice) && !(await tel.isVisible('#poner')),
    `el celular tendría que avisar que la posición está contando, en vez de ofrecer cargar: "${loQueDice.replace(/\s+/g, ' ').trim().slice(0, 120)}"`);

  // Pausar un conteo es soltar el depósito: nadie frena un rack mientras el
  // equipo almuerza. Y al reanudarlo, vuelve a frenarse.
  await pc.click('#pausar');
  await pc.waitForSelector('#cerrar-conteo', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 800));
  afirmar((await leerDoc('empresas/empresa/estado/congelado'))?.activo === false,
    'pausar el conteo tendría que soltar el depósito');
  const enPausa = await escribirMovimiento('03-12-B-01');
  afirmar(enPausa.ok, `con el conteo pausado el depósito sigue frenado (${enPausa.status})`);

  await pc.click('#pausar');
  await pc.waitForSelector('#cerrar-conteo', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 800));
  const alVolver = await escribirMovimiento('03-12-B-01');
  afirmar(alVolver.status === 403, `al reanudar el conteo el depósito no volvió a frenarse (${alVolver.status})`);

  // Y el que termina de contar suelta el depósito, aunque sea el Bro: soltarlo
  // es parte de terminar, y la regla se lo deja sólo cuando el conteo cerró.
  await pc.click('#cerrar-conteo');
  await tel.goto(`${SITIO}/terminal.html?emulador=1#conteos`);
  await tel.waitForSelector(`[data-conteo="${frenado.id}"]`, { timeout: 15000 });
  await tel.click(`[data-conteo="${frenado.id}"]`);
  await tel.waitForSelector('[data-posicion]', { timeout: 15000 });
  await tel.click('[data-posicion="03-12-B-01"]');
  await tel.waitForSelector('[data-linea]');
  await contarLinea('CER-473', 120);
  await tel.waitForSelector('[data-linea]', { timeout: 15000 });
  await contarLinea('AGU-2L', 54);
  await tel.waitForSelector('[data-linea]', { timeout: 15000 });
  await tel.click('#volver');
  await tel.waitForSelector('#terminar');
  await tel.click('#terminar');
  const solto = await hastaQue(async () => (await leerDoc('empresas/empresa/estado/congelado'))?.activo === false, 60);
  afirmar(solto, 'el Bro terminó de contar y el depósito quedó frenado: soltarlo es parte de terminar');
  const despues = await escribirMovimiento('03-12-B-01');
  afirmar(despues.ok, `con el conteo cerrado el depósito sigue frenado (${despues.status})`);

  // ------------------------------------- 15. un módulo apagado no existe
  const apagado = mkdtempSync(join(tmpdir(), 'sin-conteos-'));
  carpetas.push(apagado);
  cpSync(publico, apagado, { recursive: true });
  const config = join(apagado, 'js', 'config.js');
  writeFileSync(config, readFileSync(config, 'utf8').replace(/conteos:\s*true/, 'conteos: false'), 'utf8');
  servidores.push(servir(apagado, 8097));
  await new Promise((r) => setTimeout(r, 900));

  const otro = await (await navegador.newContext()).newPage();
  const pedidos = [];
  otro.on('request', (r) => pedidos.push(r.url()));
  await otro.goto(`${SIN_CONTEOS}/index.html?emulador=1`);
  await otro.waitForSelector('#entrar');
  await otro.fill('#correo', 'jefe@acme.uy');
  await otro.fill('#clave', 'una-clave-larga');
  await otro.click('#entrar');
  await otro.waitForSelector('.nav');
  afirmar(!(await otro.isVisible('[data-ir="conteos"]')), 'con el módulo apagado igual aparece la pantalla de inventarios');

  await otro.goto(`${SIN_CONTEOS}/index.html?emulador=1#conteos`);
  // El nombre de dónde estás vive ahora en la cabecera de arriba y no adentro
  // de la pantalla: una sola barra con el título, los números y las acciones.
  // Lo que se verifica es lo mismo de antes, leído donde la persona lo lee.
  await otro.waitForSelector('#titulo', { timeout: 15000 });
  afirmar((await otro.textContent('#titulo')) !== 'Inventarios',
    'con el módulo apagado se llega igual escribiendo el hash en la dirección');
  afirmar(!pedidos.some((u) => u.includes('pantalla-conteos.js')),
    'con el módulo apagado el navegador igual se descarga el archivo de la pantalla');

  afirmar(errores.length === 0, `la consola del tablero tiró errores: ${errores.slice(0, 2).join(' · ')}`);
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
