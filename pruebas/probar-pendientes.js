// Banco de LO QUE QUEDÓ SIN CONFIRMAR.
//
// Un Bro mueve un pallet en el fondo del depósito, donde no hay señal. El
// trabajo está hecho y guardado en el teléfono, y va a salir solo cuando
// vuelva la red. Lo que la plataforma NO puede hacer es callarlo: el Bro se va
// del rack creyendo que el encargado ya lo ve, y el encargado no lo ve.
//
// Y tampoco puede decirlo como si fuera un error. La diferencia entre "no
// quedó guardado" y "falta confirmar" es la diferencia entre volver a hacerlo
// y esperar: si los dos avisos se parecen, el Bro rehace un trabajo que ya
// hizo, y ahí sí la mercadería entra dos veces.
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

/** El libro manda: una existencia que no se explica con movimientos es una segunda verdad. */
async function elLibroCierra(pagina) {
  return pagina.evaluate(async () => {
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
}

/** Lo que la pantalla del encargado tiene adelante, por producto. */
const comoEsta = async (pagina, sku) => {
  const r = await enElMotor(pagina, 'picking.js', 'comoEstaElPicking');
  if (!r.ok) throw new Error(`comoEstaElPicking falló: ${r.error}`);
  return r.dato.find((l) => l.sku === sku) || null;
};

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

  // CERVEZA: el que más se mueve, con lote y vencimiento, y con caja de 12.
  // Es el producto que de verdad justifica un hueco de picking.
  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [
      { nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' },
      { nombre: 'Caja', unidades: 12, esBase: false, barcode: '17730111000118' }
    ],
    barcodes: ['7730111000111', '17730111000118'], controlaLote: true, controlaVencimiento: true, peso: 0.52,
    posicionDePicking: 'PICK-01', minimoEnPicking: 48, maximoEnPicking: 240
  });
  // AGUA: con hueco cargado y SIN los dos números. No se repone solo, y la
  // plataforma tiene que decir por qué en vez de ignorarlo.
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false, peso: 2,
    posicionDePicking: 'PICK-02', minimoEnPicking: null, maximoEnPicking: null
  });
  // YERBA: el hueco cargado apunta a una posición QUE NO EXISTE. Pasa siempre:
  // se carga la ficha antes de dar de alta el hueco, o se renombra el hueco.
  await sembrar('empresas/empresa/productos/YER-1K', {
    sku: 'YER-1K', descripcion: 'Yerba 1 kg', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000333' }],
    barcodes: ['7730111000333'], controlaLote: false, peso: 1,
    posicionDePicking: 'PICK-99', minimoEnPicking: 10, maximoEnPicking: 50
  });
  // ARROZ: sin hueco de picking. No tiene que aparecer en la pantalla.
  await sembrar('empresas/empresa/productos/ARR-1K', {
    sku: 'ARR-1K', descripcion: 'Arroz 1 kg', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000444' }],
    barcodes: ['7730111000444'], controlaLote: false, peso: 1
  });

  // El hueco de picking de la cerveza: no mezcla lotes, que es lo normal en un
  // hueco de donde se prepara.
  await sembrar('empresas/empresa/ubicaciones/PICK-01', {
    codigo: 'PICK-01', zona: 'Picking', depositoId: 'principal', tipo: 'picking',
    capacidadPallets: 1, ocupados: 0, estado: 'activa', secuenciaPicking: 10,
    pesoMax: null, alturaMax: null, permiteMezclaSku: false, permiteMezclaLote: false
  });
  await sembrar('empresas/empresa/ubicaciones/PICK-02', {
    codigo: 'PICK-02', zona: 'Picking', depositoId: 'principal', tipo: 'picking',
    capacidadPallets: 1, ocupados: 0, estado: 'activa', secuenciaPicking: 20,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  // La reserva, arriba.
  await sembrar('empresas/empresa/ubicaciones/03-12-B-02', {
    codigo: '03-12-B-02', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    pasillo: '03', modulo: '12', nivelTexto: 'B', hueco: '02',
    capacidadPallets: 2, ocupados: 0, estado: 'activa', secuenciaPicking: 300,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });
  await sembrar('empresas/empresa/ubicaciones/05-02-A-01', {
    codigo: '05-02-A-01', zona: 'Almacén', depositoId: 'principal', tipo: 'rack',
    pasillo: '05', modulo: '02', nivelTexto: 'A', hueco: '01',
    capacidadPallets: 2, ocupados: 0, estado: 'activa', secuenciaPicking: 120,
    pesoMax: null, alturaMax: null, permiteMezclaSku: true, permiteMezclaLote: true
  });

  const navegador = await chromium.launch();
  navegadores.push(navegador);

  const ctxPC = await navegador.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Montevideo', locale: 'es-UY' });
  const pc = await ctxPC.newPage();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav', { timeout: 25000 });

  // El Bro se da de alta por la pantalla del admin y entra por su QR, que es la
  // única puerta que existe.
  await pc.click('[data-ir="equipo"]');
  await pc.waitForSelector('#sumar');
  await pc.fill('#nombre', 'Diego');
  await pc.click('#sumar');
  await pc.waitForSelector('#listo', { timeout: 20000 });
  await pc.click('#listo');
  const inv = await (await fetch(`${FIRESTORE}/invitaciones?pageSize=10`, { headers: DUENIO })).json();
  const alta = decodeURIComponent(inv.documents[0].name.split('/').pop());

  const ctxCel = await navegador.newContext({ viewport: { width: 420, height: 880 }, hasTouch: true, isMobile: true });
  const cel = await ctxCel.newPage();
  cel.on('pageerror', (e) => errores.push(`Bro: ${e}`));
  await cel.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
  await cel.waitForSelector('#escanear', { timeout: 25000 });

  const esperar = (ms = 900) => new Promise((r) => setTimeout(r, ms));
  /**
   * Un movimiento, SIN esperar a que el servidor lo acuse.
   *
   * No se usa `enElMotor` porque ése espera la promesa del commit, y sin señal
   * esa promesa NO RESUELVE NUNCA: el banco se quedaba colgado para siempre
   * justo en la prueba que mide qué pasa sin señal. Es la misma trampa que la
   * plataforma resuelve con los tres segundos de espera.
   */
  const mueve = (datos) => cel.evaluate(async (d) => {
    const m = await import('./js/stock.js');
    const r = await m.registrarMovimiento(d);
    return { confirmado: r?.confirmado ?? null };
  }, datos);

  // ============================== 1. con señal no se avisa nada
  //
  // Primero la contraria, que es la que salva de un cartel que sale siempre: si
  // apareciera con señal, el Bro aprende a no leerlo y el día que importe no lo
  // va a ver.
  //
  // Se mide EN EL MOTOR y no sólo en la pantalla. Mirar el cartel no alcanza:
  // si la plataforma avisara de más, la pantalla lo borraría en el mismo
  // instante -la escritura ya salió, así que el aviso se retira enseguida- y
  // la prueba daría verde con el motor hablando de más. Está bien que esté
  // protegido dos veces; lo que no sirve es medir sólo la segunda.
  const avisoConSenial = await cel.evaluate(async () => {
    const m = await import('./js/stock.js');
    let dijo = false;
    m.alQuedarPendiente(() => { dijo = true; });
    await m.registrarMovimiento({
      tipo: 'recepcion', sku: 'CER-473', cantidad: 100, loteId: 'L-A',
      vencimiento: '2027-12-01', hacia: { ubicacion: '03-12-B-02', palletId: 'SIN-PALLET' }
    });
    // Más de los tres segundos que la plataforma aguanta antes de hablar.
    await new Promise((r) => setTimeout(r, 4500));
    return dijo;
  });
  afirmar(!avisoConSenial,
    'con señal la plataforma igual avisa que falta confirmar: un cartel que sale siempre no lo lee nadie');
  afirmar(await cel.locator('.pendiente').count() === 0,
    'con señal quedó un cartel de "falta confirmar" en la pantalla');

  // ============================== 2. sin señal lo dice
  await ctxCel.setOffline(true);
  await mueve({
    tipo: 'recepcion', sku: 'AGU-2L', cantidad: 40,
    hacia: { ubicacion: '05-02-A-01', palletId: 'P-SIN-SENIAL' }
  });
  await cel.waitForSelector('.pendiente', { timeout: 15000 }).catch(() => {});
  const hay = await cel.locator('.pendiente').count();
  afirmar(hay === 1, 'el Bro movió mercadería sin señal y la pantalla no le dijo nada: se va del rack creyendo que el encargado ya lo ve');
  const dice = hay ? (await cel.locator('.pendiente').first().textContent()) : '';
  afirmar(/falta confirmar/i.test(dice), `el aviso no dice que falta confirmar: "${dice}"`);
  afirmar(/[Gg]uardado en el tel/.test(dice), `el aviso no dice que está guardado en el teléfono, que es lo que lo distingue de un error: "${dice}"`);

  // ============================== 3. y NO lo dice como un error
  //
  // Si los dos avisos se parecen, el Bro rehace un trabajo que ya hizo y la
  // mercadería entra dos veces. Son tres cosas distintas: el de error es fijo
  // arriba, tiene borde rojo y tiene un botón que hay que apretar.
  afirmar(await cel.locator('.rechazo').count() === 0,
    'lo que falta confirmar se está mostrando con el cartel de "no quedó guardado": el Bro lo va a rehacer');
  const comoSeVe = await cel.evaluate(() => {
    const e = document.querySelector('.pendiente');
    if (!e) return null;
    const c = getComputedStyle(e);
    // Dónde está DE VERDAD en la pantalla, no qué dice la hoja de estilos: el
    // valor calculado de `bottom` nunca vuelve 'auto', así que preguntarle a
    // él daba verde con el cartel puesto arriba de todo.
    const caja = e.getBoundingClientRect();
    return {
      botones: e.querySelectorAll('button').length,
      borde: c.borderTopColor,
      abajo: caja.top > window.innerHeight / 2
    };
  });
  afirmar(comoSeVe && comoSeVe.botones === 0,
    'el aviso de que falta confirmar tiene un botón: eso lo convierte en algo que hay que atender, y no hay nada que hacer');
  afirmar(comoSeVe && comoSeVe.abajo,
    'el aviso de que falta confirmar está arriba, en el lugar del cartel de error: se confunden');
  const rojo = await cel.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--malo').trim());
  afirmar(comoSeVe && !comoSeVe.borde.includes(rojo.replace('#', '')),
    `el aviso de que falta confirmar tiene el borde rojo del error: ${comoSeVe?.borde}`);

  // ============================== 4. dos cosas pendientes no son dos carteles
  //
  // Un Bro sin señal carga diez cosas seguidas. Diez carteles apilados le tapan
  // la pantalla justo cuando más la necesita.
  await mueve({
    tipo: 'recepcion', sku: 'YER-1K', cantidad: 20,
    hacia: { ubicacion: '05-02-A-01', palletId: 'P-SIN-SENIAL' }
  });
  // Más de los tres segundos que la plataforma espera antes de decir nada:
  // con 1200 ms la prueba miraba antes de que el segundo aviso existiera y
  // leía el cartel del primero, que decía la verdad de ese momento.
  await esperar(4500);
  const cuantos = await cel.locator('.pendiente').count();
  afirmar(cuantos === 1, `con dos cosas pendientes hay ${cuantos} carteles: se le tapa la pantalla`);
  const conDos = cuantos ? await cel.locator('.pendiente').first().textContent() : '(no hay cartel)';
  afirmar(/2 cosas/.test(conDos),
    `con dos cosas pendientes el aviso no dice cuántas son: "${conDos}"`);

  // ============================== 5. cuando vuelve la señal, se va solo
  //
  // Un cartel que aparece y no se va nunca deja al Bro sin saber si salió o no,
  // y termina rehaciendo el trabajo igual.
  await ctxCel.setOffline(false);
  const seFue = await cel.waitForFunction(() => !document.querySelector('.pendiente'), { timeout: 30000 })
    .then(() => true).catch(() => false);
  afirmar(seFue, 'volvió la señal, el servidor confirmó y el aviso sigue ahí: el Bro no sabe si salió');

  // Y que de verdad haya salido, no que sólo se haya ido el cartel.
  const llego = await (async () => {
    for (let i = 0; i < 30; i++) {
      const m = await listar('movimientos');
      if (m.some((x) => x.hacia?.pallet === 'P-SIN-SENIAL')) return true;
      await esperar(500);
    }
    return false;
  })();
  afirmar(llego, 'el aviso se fue pero lo que el Bro hizo sin señal nunca llegó al servidor');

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
