// Banco de pruebas de las tareas y del tablero en vivo.
//
// Entra por la misma puerta que el usuario: el encargado manda la tarea desde
// su pantalla y el Bro la ve y la cumple desde el celular, tocando botones.
//
// Lo que más vigila son las reglas de oficio del paso:
//   1. LA TAREA SE CIERRA CON EL TRABAJO, NO CON UN TILDE, firmada por quien
//      lo hizo, y el trabajo que no corresponde no la cierra.
//   2. Sólo lo que no deja rastro en el stock se marca a mano.
//   3. MANDAR LA TAREA ES DAR EL PERMISO, y eso lo sostienen las reglas: sin
//      tarea el Bro no da altas, con la tarea sí, y cerrada vuelve a no poder.
//   4. UN BRO NO SE DA PERMISOS SOLO: no puede tocarle el interruptor a una
//      tarea ni reescribir la orden.
//   5. EL TABLERO SE ACTUALIZA SOLO: lo que pasa en el depósito aparece sin
//      que nadie recargue nada.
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
const SITIO = 'http://127.0.0.1:8098';
const SIN_TAREAS = 'http://127.0.0.1:8099';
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


try {
  // ----------------------------------------------------- la mesa servida
  await vaciar();
  const admin = await (await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jefe@acme.uy', password: 'una-clave-larga', returnSecureToken: true })
  })).json();
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    // El interruptor general de altas APAGADO: es lo que hace que la tarea
    // tenga que dar el permiso por su cuenta.
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${admin.localId}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });
  for (const [sku, desc] of [['CER-473', 'Cerveza rubia 473 cc'], ['AGU-2L', 'Agua sin gas 2 L']]) {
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
  await sembrar(`empresas/empresa/existencias/${encodeURIComponent('03-12-B-02__SIN-PALLET__AGU-2L__SIN-LOTE')}`, {
    depositoId: 'principal', ubicacion: '03-12-B-02', palletId: 'SIN-PALLET', sku: 'AGU-2L',
    loteId: 'SIN-LOTE', cantidad: 30, vencimiento: null, estado: 'disponible'
  });

  // Una carga anunciada, para que el tablero tenga algo que mostrar en "para
  // mirar". Sirve para agarrar algo que no falla nunca y se nota menos: una
  // consulta ordenada por un campo que los documentos no tienen devuelve vacío
  // y se calla, así que el tablero mostraría cero cargas para siempre.
  await sembrar('empresas/empresa/importaciones/IMP-0001', {
    importacionId: 'IMP-0001', depositoId: 'principal', proveedor: 'Distribuidora del Sur',
    estado: 'anunciada', creadaEl: { timestampValue: '2026-12-30T12:00:00Z' }.timestampValue,
    documento: 'Remito 8891'
  });

  servidores.push(servir(publico, 8098));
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

  // ------------------------------------------- 1. el tablero es lo primero
  // La pantalla se llama "El depósito" y el grupo del costado "Hoy", como la
  // maqueta aprobada. Lo que se vigila es lo mismo: que al entrar caiga en el
  // tablero y no en una lista.
  afirmar((await pc.textContent('#titulo')) === 'El depósito',
    'lo primero que ve el encargado al entrar tendría que ser el tablero de hoy');
  afirmar(await pc.isVisible('[data-ir="tareas"]'), 'con el módulo prendido no aparece la pantalla de tareas');

  // ------------------------------------------------------ 2. el Bro que trabaja
  await pc.click('[data-ir="equipo"]');
  await pc.waitForSelector('#sumar');
  await pc.fill('#nombre', 'Marcelo');
  await pc.click('#sumar');
  await pc.waitForSelector('.qr-marco canvas', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 500));
  const invitaciones = await (await fetch(`${FIRESTORE.replace('/empresas', '')}/invitaciones?pageSize=5`, { headers: DUENIO })).json();
  const alta = decodeURIComponent(invitaciones.documents[0].name.split('/').pop());
  await pc.click('#listo');

  // Y un segundo Bro, para probar que una tarea con dueño es de su dueño.
  await pc.fill('#nombre', 'Vanesa');
  await pc.click('#sumar');
  await pc.waitForSelector('.qr-marco canvas', { timeout: 20000 });
  await pc.click('#listo');

  // --------------------------------------------- 3. mandar las tareas
  await pc.click('[data-ir="tareas"]');
  await pc.waitForSelector('#mandar:not([disabled])', { timeout: 15000 });

  const mandar = async ({ tipo, instruccion, bro = '', ubicacion = '', sku = '', altas = false }) => {
    await pc.click('#mandar');
    await pc.waitForSelector('#guardar');
    await pc.selectOption('#tipo', tipo);
    if (bro) await pc.selectOption('#bro', bro);
    await pc.fill('#instruccion', instruccion);
    if (ubicacion) await pc.fill('#ubicacion', ubicacion);
    if (sku) await pc.fill('#sku', sku);
    if (altas) await pc.click('#altas');
    await pc.click('#guardar');
    await pc.waitForSelector('#guardar', { state: 'detached', timeout: 15000 });
  };

  await mandar({ tipo: 'cargar', instruccion: 'Cargá las cervezas en 03-12-B-01', bro: '1', ubicacion: '03-12-B-01' });
  await mandar({ tipo: 'revisar', instruccion: 'Fijate si el extintor del pasillo 3 está vencido', bro: '1' });
  await mandar({ tipo: 'mover', instruccion: 'Bajá el agua de 03-12-B-02 al muelle', ubicacion: '03-12-B-02' });
  await mandar({ tipo: 'cargar', instruccion: 'Acomodá el muelle', bro: '2', ubicacion: 'MUELLE 1' });

  const mandadas = await listar('tareas');
  afirmar(mandadas.length === 4, `tendría que haber 4 tareas mandadas y hay ${mandadas.length}`);
  afirmar(mandadas.every((t) => t.estado === 'pendiente'), 'una tarea recién mandada nace pendiente');
  afirmar(mandadas.every((t) => t.creadaPor?.nombre === 'Rodrigo'), 'no queda firmado quién mandó la tarea');
  const sinDuenio = mandadas.find((t) => t.tipo === 'mover');
  afirmar(sinDuenio?.paraBro === null, 'una tarea sin dueño tiene que quedar sin dueño, no asignada al primero');

  // --------------------------------------------- 4. el celular del Bro
  const ctxBro = await navegador.newContext({ viewport: CELULAR, hasTouch: true, isMobile: true });
  const tel = await ctxBro.newPage();
  const erroresBro = [];
  tel.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/.test(m.text())) erroresBro.push(m.text());
  });
  await tel.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await tel.waitForSelector('#escanear', { timeout: 20000 });
  afirmar(await tel.isVisible('[data-ir="tareas"]'), 'el Bro no ve la tecla de las tareas');

  await tel.click('[data-ir="tareas"]');
  await tel.waitForSelector('[data-tarea]', { timeout: 15000 });
  const enElCelular = await tel.$$eval('[data-tarea]', (bs) => bs.map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
  afirmar(enElCelular.length === 3,
    `el Bro 1 tendría que ver 3 tareas (las suyas y la que no es de nadie) y ve ${enElCelular.length}`);
  afirmar(enElCelular.some((t) => /Bajá el agua/.test(t)), 'la tarea sin dueño no aparece: la puede agarrar cualquiera');
  afirmar(!enElCelular.some((t) => /Acomodá el muelle/.test(t)), 'al Bro 1 le aparece una tarea que es del Bro 2');

  // ------------------------- 5. la que no deja rastro en el stock se tilda
  const revisar = mandadas.find((t) => t.tipo === 'revisar');
  await tel.click(`[data-tarea="${revisar.id}"]`);
  const tildada = await hastaQue(async () => (await leerDoc(`empresas/empresa/tareas/${revisar.id}`))?.estado === 'cerrada');
  afirmar(tildada, 'la tarea de ir a mirar algo tendría que poder cerrarse a mano: mirar no deja rastro en el stock');
  const revisada = await leerDoc(`empresas/empresa/tareas/${revisar.id}`);
  afirmar(revisada?.cerradaCon === 'mano' && revisada?.cerradaPor?.numeroBro === 1,
    'la tarea tildada tiene que quedar firmada por quien la tildó y decir que fue a mano');

  // ----------------- 6. LA TAREA SE CIERRA CON EL TRABAJO, NO CON UN TILDE
  const cargar = mandadas.find((t) => t.instruccion?.startsWith('Cargá'));
  await tel.goto(`${SITIO}/terminal.html?emulador=1#tareas`);
  await tel.waitForSelector(`[data-tarea="${cargar.id}"]`, { timeout: 15000 });
  await tel.click(`[data-tarea="${cargar.id}"]`);
  // Tocarla lleva al lugar donde se hace, y NO la cierra.
  const llevo = await tel.waitForSelector('#poner', { timeout: 15000 }).then(() => true).catch(() => false);
  afirmar(llevo, 'tocar una tarea de cargar tendría que llevar a la posición donde se hace el trabajo');
  afirmar((await leerDoc(`empresas/empresa/tareas/${cargar.id}`))?.estado === 'pendiente',
    'tocar una tarea no es hacerla: no se puede cerrar por abrirla');

  // Primero se hace un trabajo que NO es el de la tarea: cargar otra posición.
  await tel.goto(`${SITIO}/terminal.html?emulador=1&u=${encodeURIComponent('MUELLE 1')}`);
  await tel.waitForSelector('#poner', { timeout: 20000 });
  const cargarAhi = async (sku, cuanto) => {
    await tel.click('#poner');
    await tel.waitForSelector('#guardar');
    await tel.fill('#sku', sku);
    await tel.fill('#cantidad', String(cuanto));
    await tel.click('#guardar');
    await tel.waitForSelector('#guardar', { state: 'detached', timeout: 15000 }).catch(() => {});
  };
  await cargarAhi('CER-473', 10);
  await new Promise((r) => setTimeout(r, 1200));
  afirmar((await leerDoc(`empresas/empresa/tareas/${cargar.id}`))?.estado === 'pendiente',
    'un trabajo que no es el que pedía la tarea igual la cerró: la tarea se cierra con SU trabajo');

  // Y ahora el trabajo de la tarea.
  await tel.goto(`${SITIO}/terminal.html?emulador=1&u=03-12-B-01`);
  await tel.waitForSelector('#poner', { timeout: 20000 });
  await cargarAhi('CER-473', 24);
  const sola = await hastaQue(async () => (await leerDoc(`empresas/empresa/tareas/${cargar.id}`))?.estado === 'cerrada');
  afirmar(sola, 'el Bro hizo el trabajo y la tarea quedó abierta: la tarea se cierra con el trabajo');
  const hecha = await leerDoc(`empresas/empresa/tareas/${cargar.id}`);
  afirmar(hecha?.cerradaCon === 'trabajo', `la tarea tendría que quedar cerrada con el trabajo y dice "${hecha?.cerradaCon}"`);
  afirmar(hecha?.cerradaPor?.numeroBro === 1, 'la tarea cerrada por el trabajo tiene que quedar firmada por quien lo hizo');
  afirmar(!!hecha?.movimiento, 'la tarea cerrada por el trabajo tendría que decir con qué movimiento se cerró');

  // --------------------- 7. MANDAR LA TAREA ES DAR EL PERMISO (las reglas)
  const token = await tel.evaluate(async () => {
    const { auth } = await import('./js/nube.js');
    return auth.currentUser.getIdToken();
  });
  const comoBro = (ruta, fields, mascara) => fetch(
    `${FIRESTORE}/${ruta}${mascara ? `?${mascara.map((c) => `updateMask.fieldPaths=${c}`).join('&')}` : ''}`,
    { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }) });

  // Sin tarea que lo permita, con el interruptor general apagado, no puede.
  const sinPermiso = await comoBro('empresas/empresa/barcodes/7730000111111',
    { tipo: valor('producto'), ref: valor('CER-473'), unidades: valor(12), porTarea: valor(null) });
  afirmar(sinPermiso.status === 403,
    `con el interruptor de altas apagado y sin tarea, un Bro no puede dar de alta un código (${sinPermiso.status})`);

  // Con la tarea que lo permite, sí. Y es la REGLA la que lo permite: esto no
  // pasa por ninguna pantalla.
  await mandar({ tipo: 'revisar', instruccion: 'Sumale el código de la caja a la cerveza', bro: '1', sku: 'CER-473', altas: true });
  const conPermiso = (await listar('tareas')).find((t) => t.dejaDarAltas === true);
  afirmar(!!conPermiso, 'la tarea con permiso de altas no quedó marcada');
  const conLaTarea = await comoBro('empresas/empresa/barcodes/7730000111111',
    { tipo: valor('producto'), ref: valor('CER-473'), unidades: valor(12), porTarea: valor(conPermiso.id) });
  afirmar(conLaTarea.ok,
    `con una tarea que lo pide, el Bro tendría que poder dar de alta el código (${conLaTarea.status}): mandar la tarea es dar el permiso`);

  // Y no se puede dar el permiso a sí mismo. Se prueba sobre una tarea que NO
  // lo tiene: pisar un campo con el mismo valor que ya tenía no cambia nada, y
  // una prueba que pasa por eso no probó la regla.
  await mandar({ tipo: 'revisar', instruccion: 'Contá los pallets rotos del fondo', bro: '1' });
  const pelada = (await listar('tareas')).find((t) => /pallets rotos/.test(t.instruccion || ''));
  afirmar(pelada?.dejaDarAltas === false, 'una tarea mandada sin el tilde no puede venir con el permiso puesto');
  const darseElGusto = await comoBro(`empresas/empresa/tareas/${pelada.id}`,
    { dejaDarAltas: valor(true) }, ['dejaDarAltas']);
  afirmar(darseElGusto.status === 403,
    `un Bro pudo tocarle a una tarea el interruptor de las altas (${darseElGusto.status})`);
  const reescribirla = await comoBro(`empresas/empresa/tareas/${conPermiso.id}`,
    { instruccion: valor('Otra cosa') }, ['instruccion']);
  afirmar(reescribirla.status === 403,
    `un Bro pudo reescribir la orden que le mandaron (${reescribirla.status})`);

  // Cerrada la tarea, el permiso se termina: valía para eso y nada más.
  //
  // Se cierra CON MÁSCARA, tocando el estado y nada más. Sembrarla de nuevo
  // pisa el documento entero y le borra el permiso, y entonces la prueba da
  // verde porque el campo no existe, no porque la tarea esté cerrada: eso es
  // una prueba que se da la razón a sí misma.
  await fetch(`${FIRESTORE}/empresas/empresa/tareas/${conPermiso.id}?updateMask.fieldPaths=estado`, {
    method: 'PATCH', headers: DUENIO, body: JSON.stringify({ fields: { estado: valor('cerrada') } })
  });
  const sigueConPermiso = await leerDoc(`empresas/empresa/tareas/${conPermiso.id}`);
  afirmar(sigueConPermiso?.dejaDarAltas === true && sigueConPermiso?.estado === 'cerrada',
    'la tarea tenía que quedar cerrada pero con el permiso puesto, para probar que lo que corta es el estado');
  const yaNo = await comoBro('empresas/empresa/barcodes/7730000222222',
    { tipo: valor('producto'), ref: valor('CER-473'), unidades: valor(6), porTarea: valor(conPermiso.id) });
  afirmar(yaNo.status === 403,
    `con la tarea ya cerrada el permiso siguió valiendo (${yaNo.status}): la orden vale para lo que dice y mientras dura`);

  // La orden vale PARA QUIEN SE LA MANDARON: la de otro no me da permiso.
  await mandar({ tipo: 'revisar', instruccion: 'Sumale el código de la botella al agua', bro: '2', sku: 'AGU-2L', altas: true });
  const deVanesa = (await listar('tareas')).find((t) => t.dejaDarAltas === true && t.paraBro === 2);
  afirmar(!!deVanesa, 'no quedó la tarea con permiso mandada al otro Bro');
  const conLaDeOtro = await comoBro('empresas/empresa/barcodes/7730000333333',
    { tipo: valor('producto'), ref: valor('AGU-2L'), unidades: valor(6), porTarea: valor(deVanesa.id) });
  afirmar(conLaDeOtro.status === 403,
    `el Bro 1 usó la tarea del Bro 2 para darse permiso (${conLaDeOtro.status}): la orden vale para quien se la mandaron`);

  // --------------------------- 8. el celular ofrece el botón sólo con la tarea
  await mandar({ tipo: 'revisar', instruccion: 'Sumale el código del pack al agua', bro: '1', sku: 'AGU-2L', altas: true });
  await tel.goto(`${SITIO}/terminal.html?emulador=1&p=AGU-2L`);
  await tel.waitForSelector('.pagina-bro', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 600));
  afirmar(await tel.isVisible('#sumarcodigo'),
    'con una tarea que lo pide, el celular tendría que ofrecerle sumar el código');

  // -------------------------------------- 9. EL TABLERO SE ACTUALIZA SOLO
  await pc.click('[data-ir="hoy"]');
  const pinto = await pc.waitForSelector('#movimientos .renglon', { timeout: 20000 }).then(() => true).catch(() => false);
  afirmar(pinto, 'el tablero no llegó a mostrar ningún movimiento y hubo varios');
  const antes = pinto ? await pc.$$eval('#movimientos .renglon', (rs) => rs.length) : 0;
  afirmar(antes > 0, 'el tablero no muestra ningún movimiento y hubo varios');
  const paraMirar = await pc.textContent('#pendientes');
  afirmar(/Distribuidora del Sur|IMP-0001/.test(paraMirar),
    `el tablero tiene que mostrar la carga que está esperando: "${paraMirar.replace(/\s+/g, ' ').trim().slice(0, 120)}"`);
  const dicenCifras = await pc.textContent('#cifras');
  afirmar(/carga esperando|cargas esperando/.test(dicenCifras),
    `el tablero tiene que contar las cargas esperando: "${dicenCifras.replace(/\s+/g, ' ').trim().slice(0, 140)}"`);
  afirmar(/movimiento/.test(dicenCifras) && /tareas sin hacer/.test(dicenCifras),
    `el tablero tendría que decir los movimientos de hoy y las tareas sin hacer: "${dicenCifras.replace(/\s+/g, ' ').trim().slice(0, 120)}"`);

  // El Bro carga algo mientras el encargado mira el tablero, SIN TOCAR NADA.
  await tel.goto(`${SITIO}/terminal.html?emulador=1&u=03-12-B-02`);
  await tel.waitForSelector('#poner', { timeout: 20000 });
  await cargarAhi('AGU-2L', 6);
  const creció = await hastaQue(async () => (await pc.$$eval('#movimientos .renglon', (rs) => rs.length)) > antes, 60);
  afirmar(creció, 'el tablero no se actualizó solo: lo que pasa en el depósito tiene que aparecer sin recargar');
  const loUltimo = await pc.textContent('#movimientos');
  afirmar(/Agua sin gas/.test(loUltimo), 'el tablero muestra el SKU en vez del nombre del producto');
  afirmar(/Marcelo/.test(loUltimo), 'el tablero no dice quién hizo el movimiento');

  // ------------------------------- 10. la tarea de mover se cerró con el trabajo
  const mover = await leerDoc(`empresas/empresa/tareas/${sinDuenio.id}`);
  afirmar(mover?.estado === 'cerrada' && mover?.cerradaPor?.numeroBro === 1,
    'la tarea sin dueño la cumplió el Bro que estaba cerca y tendría que haber quedado cerrada y firmada por él');

  // --------------------------------- 11. un módulo apagado no existe
  const apagado = mkdtempSync(join(tmpdir(), 'sin-tareas-'));
  carpetas.push(apagado);
  cpSync(publico, apagado, { recursive: true });
  const config = join(apagado, 'js', 'config.js');
  writeFileSync(config, readFileSync(config, 'utf8').replace(/tareas:\s*true/, 'tareas: false'), 'utf8');
  servidores.push(servir(apagado, 8099));
  await new Promise((r) => setTimeout(r, 900));

  const otro = await (await navegador.newContext()).newPage();
  const pedidos = [];
  otro.on('request', (r) => pedidos.push(r.url()));
  await otro.goto(`${SIN_TAREAS}/index.html?emulador=1`);
  await otro.waitForSelector('#entrar');
  await otro.fill('#correo', 'jefe@acme.uy');
  await otro.fill('#clave', 'una-clave-larga');
  await otro.click('#entrar');
  await otro.waitForSelector('.nav');
  afirmar(!(await otro.isVisible('[data-ir="tareas"]')), 'con el módulo apagado igual aparece la pantalla de tareas');

  await otro.goto(`${SIN_TAREAS}/index.html?emulador=1#tareas`);
  // El nombre de dónde estás vive ahora en la cabecera de arriba, no adentro
  // de la pantalla: una sola barra con el título, los números y las acciones.
  // Se verifica lo mismo de antes, leído donde la persona lo lee.
  await otro.waitForSelector('#titulo', { timeout: 15000 });
  afirmar((await otro.textContent('#titulo')) !== 'Tareas',
    'con el módulo apagado se llega igual escribiendo el hash en la dirección');
  afirmar(!pedidos.some((u) => u.includes('pantalla-tareas.js')),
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
