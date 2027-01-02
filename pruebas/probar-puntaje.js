// Banco del PUNTAJE.
//
// Lo que se vigila acá no es que la suma dé bien: es que el puntaje no mienta.
// Tres formas de mentir, y las tres tienen su prueba:
//
//   1. Pagar la línea en vez del acto. El libro escribe un movimiento por
//      producto, así que contar un pallet de catorce productos son catorce
//      movimientos y una sola caminata. Si eso pagara catorce veces, el
//      puntaje premiaría el pallet mixto y castigaría al que contó el de un
//      solo producto, habiendo hecho lo mismo.
//
//   2. Cobrarle al Bro encontrar un faltante. Contar paga lo mismo haya
//      diferencia o no: el inventario no es responsabilidad del Bro, él
//      cuenta. Una tabla que pagara menos por la diferencia le diría al Bro,
//      con números, que le conviene poner que dio bien.
//
//   3. Repartir entre la gente lo que nadie firmó. Eso es inventar quién lo
//      hizo, y un puntaje inventado rompe el personaje igual que un stock
//      inventado.
//
// Las pruebas entran por la misma puerta que el Bro: mueven mercadería de
// verdad con stock.js y recién después miran el puntaje. Un banco que le
// pasara movimientos armados a mano a contar() se daría la razón a sí mismo:
// probaría la suma y no la plataforma.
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

  // El admin entra con la pantalla de una PC: a 420 px de ancho su barra no se
  // dibuja, y la prueba se quedaba esperando algo que esa pantalla no tiene.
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

  /**
   * Dos Bros de verdad, dados de alta POR EL ADMIN desde su pantalla, que es la
   * única puerta que existe: el Bro no se crea solo. Y entran por su QR, no con
   * correo y contraseña. Sembrar el miembro a mano habría probado la suma sobre
   * datos que ningún camino de la plataforma produce.
   */
  const yaDadas = new Set();
  const darDeAlta = async (nombre) => {
    await pc.click('[data-ir="equipo"]');
    await pc.waitForSelector('#sumar');
    await pc.fill('#nombre', nombre);
    await pc.click('#sumar');
    await pc.waitForSelector('#listo', { timeout: 20000 });
    await pc.click('#listo');
    const r = await (await fetch(`${FIRESTORE}/invitaciones?pageSize=50`, { headers: DUENIO })).json();
    const codigos = (r.documents || []).map((x) => ({
      codigo: decodeURIComponent(x.name.split('/').pop()),
      para: crudo(x.fields?.miembroId)
    }));
    // Se toma la invitación nueva, no la del miembro por nombre: el miembro
    // tarda un instante más que la invitación en aparecer, y buscarlo por
    // nombre hacía fallar un alta que estaba bien.
    const inv = codigos.find((c) => !yaDadas.has(c.codigo));
    if (!inv) throw new Error(`el alta de ${nombre} no dejó invitación nueva: ${JSON.stringify(codigos)}`);
    yaDadas.add(inv.codigo);
    return inv.codigo;
  };

  const entraElBro = async (alta, nombre) => {
    const ctx = await navegador.newContext({ viewport: { width: 420, height: 880 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errores.push(`${nombre}: ${e}`));
    await p.goto(`${SITIO}/terminal.html?emulador=1&q=${alta}`);
    try {
      await p.waitForSelector('#escanear', { timeout: 25000 });
    } catch (e) {
      // El banco INFORMA en vez de reventar: uno que explota se lleva puestos
      // todos los hallazgos de atrás y deja mirando un stack en vez de un motivo.
      const dice = (await p.textContent('body').catch(() => '') || '').replace(/\s+/g, ' ').slice(0, 200);
      throw new Error(`${nombre} no pudo entrar con su QR. La pantalla dice: "${dice}"`);
    }
    return p;
  };

  const cel1 = await entraElBro(await darDeAlta('Diego'), 'Diego');
  const cel2 = await entraElBro(await darDeAlta('Richard'), 'Richard');

  const esperar = (ms = 900) => new Promise((r) => setTimeout(r, ms));
  /** Un movimiento hecho por el Bro, desde SU terminal. */
  const mueve = async (quien, datos) => {
    const r = await enElMotor(quien, 'stock.js', 'registrarMovimiento', [datos]);
    await esperar(600);
    return r;
  };
  /** El puntaje tal como lo arma la pantalla del admin, desde el libro de hoy. */
  const tabla = async () => {
    const r = await pc.evaluate(async () => {
      const { movimientosDeHoy } = await import('./js/stock.js');
      const { lineasContadasDeHoy } = await import('./js/conteos.js');
      const { contar } = await import('./js/puntaje.js');
      return JSON.parse(JSON.stringify(contar(await movimientosDeHoy(), await lineasContadasDeHoy())));
    });
    return r;
  };
  const puntosDe = async (nombre) => {
    const fila = (await tabla()).find((x) => x.nombre === nombre);
    return fila ? fila.puntos : 0;
  };

  // ================================================== 1. la tabla es una sola
  //
  // Lo que la pantalla del Bro le promete y lo que el admin ve tienen que salir
  // del mismo lugar. Dos tablas es el día que el jefe mira un número que la
  // plataforma nunca pagó.
  const laTabla = await pc.evaluate(async () => (await import('./js/puntaje.js')).PAGA);
  afirmar(laTabla.conteo.puntos === 40, `contar tendría que pagar 40 y paga ${laTabla.conteo?.puntos}`);
  afirmar(Object.keys(laTabla).length === 9,
    `la tabla cubre ${Object.keys(laTabla).length} de los 9 tipos del libro: un tipo sin precio es trabajo que no se paga`);
  const tiposDelLibro = await pc.evaluate(async () => Object.keys((await import('./js/stock.js')).TIPOS));
  afirmar(tiposDelLibro.every((t) => laTabla[t]),
    `hay tipos de movimiento sin precio: ${tiposDelLibro.filter((t) => !laTabla[t]).join(', ')}`);

  // ================================================== 2. antes de mover nada, nadie tiene puntos
  //
  // Es la regla de la casa: la plataforma no inventa un dato. Un puntaje que
  // arranca con algo adentro es una racha inventada.
  afirmar((await tabla()).length === 0, 'con el libro vacío ya hay puntajes: la plataforma se los inventó');

  // ================================================== 3. recibir paga, y le paga a quien recibió
  await mueve(cel1, {
    tipo: 'recepcion', sku: 'CER-473', cantidad: 240, loteId: 'L-2027-A',
    vencimiento: '2027-12-01', hacia: { ubicacion: '03-12-B-02', palletId: 'SIN-PALLET' }
  });
  afirmar(await puntosDe('Diego') === 10,
    `recibir paga 10 y Diego quedó con ${await puntosDe('Diego')}`);
  afirmar(await puntosDe('Richard') === 0,
    `Richard no movió nada y tiene ${await puntosDe('Richard')} puntos: el puntaje de uno se le está contando al otro`);

  // ================================================== 4. EL ACTO, NO LA LÍNEA
  //
  // Ésta es la prueba que importa. Richard recibe cinco productos en el mismo
  // pallet, de un viaje: eso son cinco movimientos en el libro y UNA recepción.
  // Si pagara por línea, Richard se llevaría 50 por el mismo trabajo por el que
  // Diego se llevó 10, y el camino para subir en la tabla pasaría a ser partir
  // el trabajo en pedacitos en vez de hacerlo bien.
  for (const sku of ['AGU-2L', 'YER-1K', 'ARR-1K']) {
    await mueve(cel2, {
      tipo: 'recepcion', sku, cantidad: 100,
      hacia: { ubicacion: '05-02-A-01', palletId: 'P-RICHARD' }
    });
  }
  const richardPorTres = await puntosDe('Richard');
  afirmar(richardPorTres === 10,
    `Richard recibió tres productos en un pallet, de un viaje, y la plataforma le pagó ${richardPorTres} en vez de 10: está pagando la línea y no el acto, así que conviene partir el trabajo en pedacitos`);

  // ================================================== 4b. dos viajes son dos viajes
  //
  // Al revés de la anterior, y es la que salva de agrupar de más: si todo lo
  // que es del mismo tipo contara una vez, el que recibe ocho camiones en el
  // día cobraría lo mismo que el que recibió uno.
  // Los dos van PEGADOS, sin nada en el medio, para que caigan en el mismo
  // minuto: si quedaran separados los salvaría el reloj y no el lote, y la
  // prueba daría verde sin haber probado lo que dice probar.
  const antesDelSegundo = await puntosDe('Diego');
  await mueve(cel1, {
    tipo: 'recepcion', sku: 'CER-473', cantidad: 120, loteId: 'L-2027-B',
    vencimiento: '2028-02-01', hacia: { ubicacion: '03-12-B-02', palletId: 'SIN-PALLET' }
  });
  await mueve(cel1, {
    tipo: 'recepcion', sku: 'CER-473', cantidad: 60, loteId: 'L-2027-C',
    vencimiento: '2028-05-01', hacia: { ubicacion: '03-12-B-02', palletId: 'SIN-PALLET' }
  });
  afirmar(await puntosDe('Diego') - antesDelSegundo === 20,
    `dos pallets sueltos de lotes distintos, en el mismo rack y el mismo minuto, pagaron ${await puntosDe('Diego') - antesDelSegundo} en vez de 20: la plataforma le comió un viaje al Bro`);

  // ================================================== 4c. dos pallets son dos pallets
  //
  // La misma guarda que la anterior pero por el lado del pallet, que es el otro
  // camino del acto. Sin esto, un Bro que descarga cuatro pallets en el mismo
  // rack cobraría uno: la plataforma le comería tres viajes.
  const antesDelPallet = await puntosDe('Richard');
  await mueve(cel2, {
    tipo: 'recepcion', sku: 'ARR-1K', cantidad: 80,
    hacia: { ubicacion: '05-02-A-01', palletId: 'P-RICHARD-2' }
  });
  afirmar(await puntosDe('Richard') - antesDelPallet === 10,
    `un segundo pallet en el mismo rack pagó ${await puntosDe('Richard') - antesDelPallet} en vez de 10: el Bro descargó dos y le pagaron uno`);

  // ================================================== 5. contar paga, y paga al que contó
  //
  // El conteo entra por su puerta: el encargado lo abre desde la PC, el Bro
  // cuenta línea por línea desde el celular y el encargado lo cierra. Los
  // puntos son del que contó, no del que apretó cerrar. Si fuera al revés, el
  // jefe cobraría la caminata del Bro.
  const abrir = async (ubicacion) => {
    const r = await enElMotor(pc, 'conteos.js', 'abrirConteo',
      [{ alcance: 'ubicaciones', alcanceRef: [ubicacion], modo: 'a la vista' }]);
    if (!r.ok) throw new Error(`no se pudo abrir el conteo de ${ubicacion}: ${r.error}`);
    await esperar(800);
    return r.dato.conteoId;
  };
  /** El Bro cuenta todas las líneas, poniendo lo que de verdad ve. */
  const contarTodo = async (quien, id, loQueVe = null) => {
    const r = await enElMotor(quien, 'conteos.js', 'lineasDelConteo', [id]);
    if (!r.ok) throw new Error(`no se pudieron traer las líneas: ${r.error}`);
    for (const l of r.dato) {
      const cuanto = loQueVe === null ? (l.esperado ?? 0) : loQueVe;
      const puesto = await enElMotor(quien, 'conteos.js', 'contarLinea',
        [id, l.lineaId || l.id, { contado: l.vacia ? 0 : cuanto }]);
      if (!puesto.ok) throw new Error(`no se pudo contar la línea ${l.lineaId || l.id}: ${puesto.error}`);
    }
    await esperar(800);
    return r.dato.length;
  };

  const antesDeContar = await puntosDe('Diego');
  const conteoA = await abrir('03-12-B-02');
  const lineasA = await contarTodo(cel1, conteoA);
  await enElMotor(pc, 'conteos.js', 'cerrarConteo', [conteoA]);
  await esperar(900);
  const pagoPorContar = await puntosDe('Diego') - antesDeContar;
  afirmar(lineasA > 0, 'el conteo se abrió sin una sola línea: no hay nada que contar ni que pagar');
  afirmar(pagoPorContar === lineasA * 4,
    `Diego contó ${lineasA} líneas y la plataforma le pagó ${pagoPorContar} en vez de ${lineasA * 4}`);
  const cerroElJefe = (await tabla()).find((x) => x.nombre === 'Laura');
  afirmar(!cerroElJefe || !cerroElJefe.hizo.conteo,
    'el encargado cerró el conteo y se llevó puntos de contar: cobró la caminata del Bro');

  // ================================================== 6. contar con diferencia paga IGUAL
  //
  // Es la prueba que decidió la tabla. El inventario no es responsabilidad del
  // Bro: él cuenta, y la diferencia es de quien la hizo. Si encontrar un
  // faltante pagara menos, la plataforma le estaría diciendo al Bro, con
  // números, que le conviene contar rápido y poner que dio bien. Mientras el
  // puntaje lo veía sólo él era un juego; con el admin mirando, es plata.
  const antesDelOtro = await puntosDe('Richard');
  const conteoB = await abrir('05-02-A-01');
  // Cuenta 94 donde el libro dice 100: seis de menos, firmadas por él.
  const lineasB = await contarTodo(cel2, conteoB, 94);
  await enElMotor(pc, 'conteos.js', 'cerrarConteo', [conteoB]);
  await esperar(900);
  const pagoConDiferencia = await puntosDe('Richard') - antesDelOtro;
  afirmar(pagoConDiferencia === lineasB * 4,
    `Richard contó ${lineasB} líneas y encontró faltantes, y la plataforma le pagó ${pagoConDiferencia} en vez de ${lineasB * 4}: encontrar un faltante le está costando puntos, así que le conviene poner que dio bien`);
  const diferenciasHubo = await enElMotor(pc, 'conteos.js', 'lineasDelConteo', [conteoB]);
  afirmar((diferenciasHubo.dato || []).some((l) => (l.diferencia || 0) !== 0),
    'la prueba creyó estar midiendo un conteo con diferencia y el conteo dio exacto: no probó nada');

  // ================================================== 7. recontar no paga de nuevo
  //
  // Un recuento es volver sobre lo mismo, no trabajo nuevo. Si pagara, el
  // camino más corto para subir en la tabla sería contar el mismo hueco diez
  // veces sin moverse de ahí.
  const antesDeRecontar = await puntosDe('Richard');
  const lineasDeB = await enElMotor(cel2, 'conteos.js', 'lineasDelConteo', [conteoB]);
  const unaLinea = (lineasDeB.dato || [])[0];
  await enElMotor(cel2, 'conteos.js', 'contarLinea',
    [conteoB, unaLinea.lineaId || unaLinea.id, { contado: 94, recontada: true }]);
  await esperar(900);
  afirmar(await puntosDe('Richard') === antesDeRecontar,
    `recontar una línea pagó ${await puntosDe('Richard') - antesDeRecontar} puntos de nuevo: conviene contar el mismo hueco diez veces sin moverse`);

  // Y que lo que lo protege sea la cuenta y no la casualidad: se le da la misma
  // línea dos veces y tiene que pagar una. Lo que hoy lo salva es que recontar
  // pisa el mismo documento; esta prueba vigila el día que alguien junte las
  // líneas de otra manera.
  const dosVeces = await pc.evaluate(async () => {
    const { contar, POR_LINEA_CONTADA } = await import('./js/puntaje.js');
    const una = { conteoId: 'X', lineaId: 'L1', contado: 5,
      contadoPor: { uid: 'u1', nombre: 'Uno', numeroBro: 1 } };
    return { uno: contar([], [una])[0].puntos, dos: contar([], [una, una])[0].puntos, paga: POR_LINEA_CONTADA };
  });
  afirmar(dosVeces.uno === dosVeces.paga && dosVeces.dos === dosVeces.paga,
    `la misma línea dos veces paga ${dosVeces.dos} en vez de ${dosVeces.paga}`);

  // ================================================== 8. lo que nadie firmó no se reparte
  //
  // Los movimientos de antes de que el equipo tuviera nombres existen en
  // cualquier depósito que migra. Repartirlos entre la gente sería inventar
  // quién los hizo.
  const antesDelAnonimo = Object.fromEntries((await tabla()).filter((x) => x.uid).map((x) => [x.nombre, x.puntos]));
  // Se siembra un ajuste SIN FIRMA directo en el libro, que es como quedan los
  // movimientos de una migración. Va con cantidad 0 a propósito: sembrar a mano
  // un movimiento que mueve mercadería dejaría el libro diciendo una cosa y las
  // existencias otra, y la prueba del final marcaría ese descuadre como si
  // fuera un defecto de la plataforma cuando lo habría hecho la prueba.
  await sembrar('empresas/empresa/movimientos/viejo-sin-firma', {
    tipo: 'traslado', sku: 'ARR-1K', cantidad: 0, loteId: 'SIN-LOTE',
    desde: null, hacia: { deposito: 'principal', ubicacion: '03-12-B-02', pallet: 'SIN-PALLET' },
    quien: { uid: null, nombre: null, numeroBro: null },
    cuando: new Date(), motivo: null, ref: null, clave: 'viejo-sin-firma'
  });
  const conSinFirmar = await tabla();
  const anonimo = conSinFirmar.find((x) => !x.uid);
  afirmar(anonimo && anonimo.puntos === 20,
    `el movimiento sin firma no aparece como "sin firmar" con sus 20 puntos: ${JSON.stringify(anonimo)}`);
  afirmar(conSinFirmar[conSinFirmar.length - 1] === anonimo,
    'el "sin firmar" no quedó último: se está mezclando con la gente, como si fuera una persona más');
  afirmar(conSinFirmar.filter((x) => x.uid).every((x) => x.nombre),
    'hay una fila de persona sin nombre: el admin no puede saber de quién es ese puntaje');
  // Y que no se lo haya comido nadie: los puntos de la gente tienen que ser
  // exactamente los mismos que antes de que ese movimiento existiera. Mirar
  // sólo que aparezca la fila "sin firmar" no alcanzaba: los 20 podían estar
  // en los dos lados a la vez.
  const despues = Object.fromEntries(conSinFirmar.filter((x) => x.uid).map((x) => [x.nombre, x.puntos]));
  afirmar(JSON.stringify(despues) === JSON.stringify(antesDelAnonimo),
    `un movimiento que nadie firmó le cambió el puntaje a la gente: antes ${JSON.stringify(antesDelAnonimo)}, ahora ${JSON.stringify(despues)}`);

  // ================================================== 9. el Bro ve el suyo, y sólo el suyo
  //
  // Sale de la misma cuenta que la del admin: si fueran dos cuentas, el día que
  // una cambie el Bro vería prometido un número que el jefe no ve pagado.
  const loQueVeDiego = await cel1.evaluate(async () => {
    const { movimientosDeHoy } = await import('./js/stock.js');
    const { lineasContadasDeHoy } = await import('./js/conteos.js');
    const { puntosDe } = await import('./js/puntaje.js');
    const { auth } = await import('./js/nube.js');
    return puntosDe(await movimientosDeHoy(), auth.currentUser.uid, await lineasContadasDeHoy());
  });
  afirmar(loQueVeDiego === await puntosDe('Diego'),
    `Diego ve ${loQueVeDiego} en su terminal y el admin le ve ${await puntosDe('Diego')}: dos verdades sobre lo mismo`);

  // ================================================== 10. y lo ve en la pantalla, no sólo en la cuenta
  //
  // Una cuenta que da bien y no se dibuja en ningún lado no defiende a nadie.
  await cel1.reload();
  await cel1.waitForSelector('#mis-puntos', { timeout: 25000 });
  await cel1.waitForFunction(() => document.querySelector('#mis-puntos')?.textContent.trim().length > 0, { timeout: 15000 })
    .catch(() => {});
  const chapa = (await cel1.textContent('#mis-puntos')) || '';
  afirmar(/\d+ pts hoy/.test(chapa),
    `el Bro no ve sus puntos en su chapa: dice "${chapa}"`);
  afirmar(chapa.includes(String(await puntosDe('Diego'))),
    `la chapa dice "${chapa}" y el admin le ve ${await puntosDe('Diego')} puntos`);

  // ============================== 10 bis. la chapa no le baja al Bro lo ajeno
  //
  // Este agujero lo encontró el banco de los conteos y no éste, así que queda
  // vigilado acá también. La primera versión leía TODAS las líneas contadas
  // del día para dibujar el número de la chapa: le costaba datos al celular y,
  // peor, le dejaba en el caché las líneas de conteos que ese Bro nunca abrió,
  // así que sin señal su pantalla las mostraba como si las hubiera visto. Una
  // pantalla que miente sin señal es de las peores que hay.
  //
  // Richard contó el 05-02-A-01; Diego no. Lo que Diego se baja para su chapa
  // no puede incluir una sola línea de ese conteo.
  const loQueSeBajaDiego = await cel1.evaluate(async () => {
    const { misLineasContadasDeHoy } = await import('./js/conteos.js');
    const { auth } = await import('./js/nube.js');
    const mias = await misLineasContadasDeHoy(auth.currentUser.uid);
    return mias.map((l) => ({ conteo: l.conteoId, quien: l.contadoPor?.nombre || null }));
  });
  afirmar(loQueSeBajaDiego.length > 0,
    'Diego contó un rack y para su chapa no se baja ni una línea: su puntaje de contar saldría en cero');
  afirmar(loQueSeBajaDiego.every((l) => l.quien === 'Diego'),
    `para su chapa, Diego se baja líneas contadas por otro: ${JSON.stringify(loQueSeBajaDiego.filter((l) => l.quien !== 'Diego').slice(0, 2))}`);
  afirmar(!loQueSeBajaDiego.some((l) => l.conteo === conteoB),
    'Diego se baja las líneas del conteo de Richard, que él nunca abrió: sin señal su pantalla las va a mostrar como si las hubiera visto');

  // ================================================== 11. el admin los ve en SU pantalla
  await pc.evaluate(async () => {
    const { pintarEquipo } = await import('./js/pantalla-equipo.js');
    const d = document.createElement('div');
    d.id = 'probando-equipo';
    document.body.appendChild(d);
    await pintarEquipo(d);
  });
  await pc.waitForSelector('#probando-equipo .renglon', { timeout: 20000 });
  const enPantalla = await pc.evaluate(() =>
    [...document.querySelectorAll('#probando-equipo .renglon')].map((r) => ({
      quien: r.querySelector('.nombre')?.textContent.trim(),
      tanto: r.querySelector('.tanto b')?.textContent.trim(),
      hizo: [...r.querySelectorAll('.hizo span')].map((x) => x.textContent.trim())
    })));
  const diegoEnPantalla = enPantalla.find((x) => x.quien === 'Diego');
  afirmar(diegoEnPantalla && diegoEnPantalla.tanto === String(await puntosDe('Diego')),
    `la pantalla del admin muestra ${diegoEnPantalla?.tanto} para Diego y la cuenta da ${await puntosDe('Diego')}`);
  afirmar(diegoEnPantalla && diegoEnPantalla.hizo.length > 0,
    'el admin ve el número de Diego pero no QUÉ hizo: un puntaje sin el detalle es una nota sin boletín');
  afirmar(diegoEnPantalla.hizo.some((h) => /cont/.test(h)),
    `lo que hizo Diego no dice que contó: ${diegoEnPantalla?.hizo.join(' | ')}`);
  afirmar(enPantalla.some((x) => x.quien === 'Sin firmar'),
    'el admin no ve la fila "sin firmar": esos puntos desaparecieron de la pantalla sin explicación');

  // ================================================== 12. el libro cierra igual
  //
  // El puntaje se deriva del libro, así que si el libro no cierra el puntaje
  // tampoco vale. Se mira al final, después de todo lo que se movió.
  const descuadre = await elLibroCierra(pc);
  afirmar(descuadre.length === 0, `el libro no cierra: ${descuadre.slice(0, 3).join(' | ')}`);

  // ================================================== 13. nadie puede escribir un puntaje
  //
  // Es lo que lo vuelve defendible: no hay un campo "puntos" que alguien pudo
  // haber tipeado, y el libro del que sale no se puede tocar ni borrar.
  const pisar = await pc.evaluate(async () => {
    const { db, EMPRESA } = await import('./js/nube.js');
    // Las funciones de la app, no otra copia de Firebase: dos copias tienen dos
    // registros distintos y collection() no reconoce el db de la otra.
    const { collection, getDocs, updateDoc, doc, deleteDoc, query, limit } = await import('./js/nube.js');
    const r = await getDocs(query(collection(db, 'empresas', EMPRESA.id, 'movimientos'), limit(1)));
    const uno = r.docs[0];
    const salidas = {};
    try { await updateDoc(doc(db, 'empresas', EMPRESA.id, 'movimientos', uno.id), { tipo: 'conteo' }); salidas.cambio = 'pasó'; }
    catch (e) { salidas.cambio = 'frenado'; }
    try { await deleteDoc(doc(db, 'empresas', EMPRESA.id, 'movimientos', uno.id)); salidas.borrado = 'pasó'; }
    catch (e) { salidas.borrado = 'frenado'; }
    return salidas;
  }).catch((e) => ({ error: String(e) }));
  afirmar(pisar.cambio === 'frenado',
    `un movimiento del libro se pudo CAMBIAR (${pisar.cambio || pisar.error}): entonces el puntaje se puede fabricar cambiando el libro`);
  afirmar(pisar.borrado === 'frenado',
    `un movimiento del libro se pudo BORRAR (${pisar.borrado || pisar.error}): entonces un ajuste se puede hacer desaparecer`);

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
