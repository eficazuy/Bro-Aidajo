// Banco de la etapa 4: VENTANAS, FORMULARIOS Y CELULAR.
//
// Esta etapa no agrega ninguna función: arregla el lugar donde el trabajo se
// hace. Una ventana que se cierra sola y se lleva lo escrito, una lista que
// queda partida al guardar, un campo que dice "escaneá" y no acepta el código
// de barras, un botón que no se puede tocar con guantes. Nada de eso se ve
// leyendo el código: se ve midiendo la pantalla.
//
// Por eso casi todo acá se mide en el navegador, y en dos anchos de celular de
// verdad (360 y 390 px), que son los dos que cubren a casi todo Android y al
// iPhone.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITIO = 'http://127.0.0.1:8095';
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

function servir() {
  return spawn('python3', ['-m', 'http.server', '8095', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname, stdio: 'ignore'
  });
}

/** ¿Se puede tocar con un guante? 48 px es el mínimo que recomienda cualquiera. */
const medir = (pagina, selector) => pagina.evaluate((s) => {
  const e = document.querySelector(s);
  if (!e) return null;
  const r = e.getBoundingClientRect();
  return { ancho: Math.round(r.width), alto: Math.round(r.height) };
}, selector);

/** ¿La página se va para el costado? En un celular eso se nota enseguida. */
const seVaAlCostado = (pagina) => pagina.evaluate(() => {
  const d = document.documentElement;
  const culpables = [];
  for (const e of document.querySelectorAll('body *')) {
    const r = e.getBoundingClientRect();
    if (r.width > 0 && r.right > d.clientWidth + 2) {
      culpables.push(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${e.className && typeof e.className === 'string' ? `.${e.className.split(' ')[0]}` : ''} (hasta ${Math.round(r.right)})`);
    }
    if (culpables.length > 3) break;
  }
  return { ancho: d.scrollWidth, visible: d.clientWidth, culpables };
});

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

  // El Bro, que entra por QR y es el que sufre el celular.
  await sembrar('empresas/empresa/miembros/bro-1', {
    miembroId: 'bro-1', rol: 'bro', nombre: 'Richard', activo: true, uids: [], numeroBro: 1, codigo: 'CODIGOCODIGOCODIGOCODIGO1'
  });
  await sembrar('invitaciones/CODIGOCODIGOCODIGOCODIGO1', {
    empresaId: 'empresa', miembroId: 'bro-1', rol: 'bro', numeroBro: 1, nombre: 'Richard',
    usada: false, revocada: false, creadaEl: new Date(), expira: new Date(Date.now() + 864e5)
  });

  await sembrar('empresas/empresa/productos/CER-473', {
    sku: 'CER-473', descripcion: 'Cerveza rubia 473 cc', unidadBase: 'UN', activo: true,
    presentaciones: [
      { nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000111' },
      { nombre: 'Caja x12', unidades: 12, esBase: false, barcode: '7730111000128' }
    ],
    barcodes: ['7730111000111', '7730111000128'],
    controlaLote: false, controlaVencimiento: false, precio: 48, peso: 0.52
  });
  await sembrar('empresas/empresa/barcodes/7730111000111', { tipo: 'producto', ref: 'CER-473', unidades: 1 });
  await sembrar('empresas/empresa/barcodes/7730111000128', { tipo: 'producto', ref: 'CER-473', unidades: 12 });
  await sembrar('empresas/empresa/productos/AGU-2L', {
    sku: 'AGU-2L', descripcion: 'Agua sin gas 2 L', unidadBase: 'UN', activo: true,
    presentaciones: [{ nombre: 'Unidad', unidades: 1, esBase: true, barcode: '7730111000222' }],
    barcodes: ['7730111000222'], controlaLote: false
  });
  await sembrar('empresas/empresa/barcodes/7730111000222', { tipo: 'producto', ref: 'AGU-2L', unidades: 1 });

  for (const [codigo, zona, secuencia] of [['03-12-B-01', 'Almacén', 300], ['05-02-A-01', 'Almacén', 120]]) {
    await sembrar(`empresas/empresa/ubicaciones/${encodeURIComponent(codigo)}`, {
      codigo, zona, depositoId: 'principal', tipo: 'rack', capacidadPallets: 6, ocupados: 0,
      estado: 'activa', secuenciaPicking: secuencia, permiteMezclaSku: true, permiteMezclaLote: true
    });
  }
  await sembrar('empresas/empresa/clientes/CL-001', {
    clienteId: 'CL-001', nombre: 'Almacén del centro', activo: true,
    direcciones: [{ nombre: 'Casa central', direccion: 'Rivera 1234' }], condiciones: {}
  });

  const navegador = await chromium.launch();
  navegadores.push(navegador);

  // ====================================================================
  //  LA PC
  // ====================================================================
  const enLaPc = await navegador.newContext({
    viewport: { width: 1440, height: 900 }, timezoneId: 'America/Montevideo', locale: 'es-UY'
  });
  const pc = await enLaPc.newPage();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));
  // Un alert() frena la pantalla entera y no se parece en nada al resto de la
  // plataforma: se anota cada vez que aparece.
  const alertas = [];
  await pc.exposeFunction('seAviso', (t) => { alertas.push(String(t)); });
  await pc.addInitScript(() => {
    const original = window.alert;
    window.alert = (t) => { window.seAviso?.(t); return original ? undefined : undefined; };
    window.confirm = (t) => { window.seAviso?.(`confirm: ${t}`); return true; };
  });
  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('#entrar');
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  await pc.waitForSelector('.nav', { timeout: 25000 });

  // Para ir de una pantalla a otra sin depender de que la ventana de turno se
  // pueda cerrar: si una ventana tapa la navegación -que es justo una de las
  // fallas que se están midiendo-, el banco no podría ni moverse.
  const irA = async (pantalla, esperar) => {
    // Se saca a la fuerza cualquier ventana que haya quedado abierta: que no se
    // pueda cerrar es una de las fallas que se están midiendo, y el banco no
    // puede quedar preso de ella.
    await pc.evaluate(() => { document.querySelectorAll('div.centro').forEach((t) => t.remove()); });
    await pc.click(`[data-ir="${pantalla}"]`);
    await pc.waitForSelector(esperar, { timeout: 20000 });
  };

  // ============================ 4.1 la lista no se parte al guardar
  //
  // El panel del costado parte la pantalla en dos columnas con una clase. Si la
  // pantalla se vuelve a dibujar y la clase se queda puesta, el buscador se va
  // a una columna y la lista a la otra: queda una pantalla rota, con media
  // página vacía al costado y sin forma de arreglarla salvo recargando.
  await irA('clientes', '#lista .renglon');
  await pc.click('[data-editar="CL-001"]');
  await pc.waitForSelector('#nombre', { timeout: 15000 });
  afirmar(await pc.evaluate(() => !!document.querySelector('#donde .con-costado, #donde.con-costado')),
    'en una pantalla ancha el detalle del cliente no se abre al costado');

  await pc.fill('#nombre', 'Almacén del centro S.A.');
  await pc.click('#guardar');
  await pc.waitForSelector('#lista .renglon', { timeout: 15000 });
  await pc.waitForTimeout(400);
  afirmar(await pc.evaluate(() => {
    const partido = document.querySelector('.con-costado');
    return !partido || !!partido.querySelector(':scope > .al-costado .hoja');
  }), 'después de guardar, la pantalla queda partida en dos columnas con el costado vacío');

  // Y lo mismo al cerrar el panel con la cruz: si la clase queda, la lista se
  // queda hablando sola en media pantalla.
  await pc.click('[data-editar="CL-001"]');
  await pc.waitForSelector('.cerrar-costado, #nombre', { timeout: 15000 });
  if (await pc.isVisible('.cerrar-costado')) {
    await pc.click('.cerrar-costado');
    await pc.waitForTimeout(300);
    afirmar(await pc.evaluate(() => !document.querySelector('.con-costado')),
      'al cerrar el panel del costado la pantalla sigue partida en dos columnas');
  }

  // ============================ 4.2 un solo sistema de ventanas
  //
  // Hoy "Nuevo producto" abre una pantalla, el detalle de un cliente abre un
  // panel al costado y "Armar un pallet" abre una ventana negra que tapa todo.
  // Son tres sistemas para lo mismo, y el que aprende uno no sabe los otros.
  await irA('pallets', '#armar, #lista');
  await pc.click('#armar');
  await pc.waitForSelector('#ubicacion, .hoja', { timeout: 15000 });
  afirmar(await pc.evaluate(() => {
    const alCostado = document.querySelector('#donde .al-costado .hoja, #donde.con-costado .al-costado .hoja');
    return !!alCostado;
  }), 'armar un pallet abre una ventana que tapa toda la pantalla en vez del panel del costado');

  // ============================ 4.3 lo escrito no se pierde de un toque
  //
  // La ventana se cierra tocando afuera. Con medio formulario cargado, un toque
  // al costado lo borra todo sin preguntar: el que estaba anotando el remito de
  // dieciocho renglones vuelve a empezar.
  const abrirArmar = async () => {
    await irA('pallets', '#armar');
    await pc.click('#armar');
    await pc.waitForSelector('#ubicacion', { timeout: 15000 });
  };
  await abrirArmar();
  afirmar(await pc.evaluate(() => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)),
    'al abrir el panel el foco no queda en el primer campo: hay que ir a buscarlo con el mouse');
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(400);
  afirmar(!(await pc.isVisible('#ubicacion').catch(() => false)),
    'Escape no cierra el panel del costado');

  // AHORA EN UNA PANTALLA ANGOSTA, que es donde la acción se abre como ventana
  // encima: ahí sí hay un "afuera" que se toca sin querer. Medirlo en la
  // pantalla ancha no probaba nada -en el panel del costado, afuera está la
  // lista y tocarla es para lo que está ahí-, y por eso una rotura a propósito
  // de esta misma guardia pasó en verde la primera vez.
  await pc.setViewportSize({ width: 1000, height: 820 });
  await irA('pallets', '#armar');
  await pc.click('#armar');
  await pc.waitForSelector('#ubicacion', { timeout: 15000 });
  afirmar(await pc.evaluate(() => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)),
    'al abrir la ventana el foco no queda en el primer campo');

  await pc.fill('#ubicacion', '03-12-B-01');
  await pc.mouse.click(8, 8);          // el toque al costado, sin querer
  await pc.waitForTimeout(500);
  const siguePuesto = await pc.isVisible('#ubicacion').catch(() => false);
  const preguntoAntes = await pc.evaluate(() => /sin guardar|perderlo|descartar/i.test(document.body.textContent || ''));
  afirmar(siguePuesto && preguntoAntes,
    'un toque afuera borra lo que se había escrito sin preguntar nada');
  // Y la pregunta deja volver: "Seguir editando" tiene que devolver el
  // formulario tal cual estaba, no uno vacío.
  if (await pc.isVisible('#seguir').catch(() => false)) {
    await pc.click('#seguir');
    await pc.waitForTimeout(300);
    afirmar(await pc.evaluate(() => document.querySelector('#ubicacion')?.value) === '03-12-B-01',
      'volver de la pregunta deja el formulario en blanco: lo escrito se perdió igual');
  }

  // Escape cierra lo que está vacío, sin preguntar: es el camino de salida de
  // toda la plataforma y tiene que ser uno solo.
  await pc.evaluate(() => { document.querySelectorAll('div.centro').forEach((t) => t.remove()); });
  await irA('pallets', '#armar');
  await pc.click('#armar');
  await pc.waitForSelector('#ubicacion', { timeout: 15000 });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(400);
  afirmar(!(await pc.isVisible('#ubicacion').catch(() => false)),
    'Escape no cierra la ventana');
  await pc.setViewportSize({ width: 1440, height: 900 });

  // ============================ 4.6 el buscador por código de barras
  //
  // El campo promete "buscá por código de barras". Si no lo hace, el que tiene
  // la caja en la mano y el lector en la otra escribe el código y la
  // plataforma le contesta que no hay nada.
  await irA('productos', '[data-sku]');
  await pc.fill('#buscar', '7730111000128');
  await pc.waitForTimeout(500);
  afirmar(await pc.evaluate(() => (document.querySelector('#lista')?.textContent || '').includes('Cerveza')),
    'buscar por el código de barras de la caja no encuentra el producto, y el campo dice que se puede');

  // ============================ 4.2 bis: una confirmación es un cuadro chico
  //
  // Tres formas de preguntar lo mismo es lo que hace que nadie sepa qué va a
  // pasar al tocar. Una pregunta es un cuadro chico y centrado, y nada más.
  const comoPregunta = await pc.evaluate(async () => {
    const m = await import('./js/ui.js');
    const promesa = m.preguntar('¿Esto es una pregunta?', [{ valor: 'si', texto: 'Sí' }]);
    await new Promise((r) => setTimeout(r, 120));
    const hay = !!document.querySelector('.centro .hoja.chica');
    document.querySelector('.centro .hoja.chica')?.closest('.centro')?.remove();
    void promesa;
    return hay;
  });
  afirmar(comoPregunta, 'una confirmación no se abre como cuadro chico centrado: usa la ventana grande de los formularios');

  // ====================================================================
  //  EL CELULAR
  // ====================================================================
  for (const ancho of [360, 390]) {
    const enElCelu = await navegador.newContext({
      viewport: { width: ancho, height: 740 }, isMobile: true, hasTouch: true,
      timezoneId: 'America/Montevideo', locale: 'es-UY'
    });
    const celu = await enElCelu.newPage();
    celu.on('pageerror', (e) => errores.push(`celular ${ancho}: ${String(e)}`));
    await celu.exposeFunction('seAviso', (t) => { alertas.push(`celular: ${t}`); });
    await celu.addInitScript(() => {
      window.alert = (t) => { window.seAviso?.(t); };
      window.confirm = (t) => { window.seAviso?.(`confirm: ${t}`); return true; };
    });

    // El Bro entra por su QR: no tiene correo.
    await celu.goto(`${SITIO}/terminal.html?emulador=1&q=CODIGOCODIGOCODIGOCODIGO1`);
    await celu.waitForSelector('#escanear', { timeout: 25000 });
    await celu.waitForTimeout(600);

    // ---- 4.4 nada se va para el costado
    const turno = await seVaAlCostado(celu);
    afirmar(turno.ancho <= turno.visible + 2,
      `a ${ancho} px la pantalla del Bro se va para el costado (${turno.ancho} de ${turno.visible}): ${turno.culpables.join(', ') || 'sin culpable claro'}`);

    // ---- 4.8 los botones se pueden tocar con guantes
    const abajo = await celu.evaluate(() => {
      const fuera = [];
      for (const b of document.querySelectorAll('button, .boton, [data-abajo]')) {
        const r = b.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.height < 48) fuera.push(`${(b.textContent || b.id || b.dataset.abajo || '?').trim().slice(0, 18)} (${Math.round(r.height)} px)`);
      }
      return fuera;
    });
    afirmar(abajo.length === 0,
      `a ${ancho} px hay botones de menos de 48 px, que con guantes no se tocan: ${abajo.slice(0, 4).join(', ')}`);

    // ---- 4.5 escanear adentro del formulario
    //
    // El campo dice "Escaneá o escribí el SKU", pero sólo compara contra el
    // SKU: el código de barras de la caja, que es lo que el Bro tiene adelante,
    // no lo reconoce. Y cuando lo reconozca tiene que elegir solo el embalaje,
    // porque si no entran 1 donde entraron 12.
    await celu.goto(`${SITIO}/terminal.html?emulador=1&n=${Date.now()}#cosa/${encodeURIComponent('03-12-B-01')}`);
    // Se espera al botón mismo y no a "la pantalla o el botón": un selector con
    // coma se cumple con lo primero que aparezca, así que la pantalla vacía lo
    // daba por cumplido y después el botón no estaba todavía.
    const hayPoner = await celu.waitForSelector('#poner', { timeout: 25000 }).then(() => true).catch(() => false);
    afirmar(hayPoner, `a ${ancho} px no se llega a poner mercadería en la posición`);
    if (hayPoner) {
      await celu.click('#poner');
      await celu.waitForSelector('#sku', { timeout: 15000 });

      afirmar(await celu.isVisible('#con-camara').catch(() => false),
        'el campo de producto del formulario no tiene botón de cámara: hay que salir a escanear y volver');

      await celu.fill('#sku', '7730111000128');
      await celu.evaluate(() => document.querySelector('#sku')?.dispatchEvent(new Event('change', { bubbles: true })));
      await celu.waitForTimeout(700);
      // Se mira el renglón que el campo escribe debajo de sí mismo, no la
      // página entera: la lista de ayuda del campo ya trae las descripciones de
      // todos los productos, así que buscar "Cerveza" en el cuerpo daba verde
      // sin que el campo hubiera entendido nada.
      const loEntendio = await celu.textContent('#que-es').catch(() => '');
      afirmar(/Cerveza/.test(loEntendio || ''),
        `el campo de producto no acepta el código de barras: dice "escaneá" y sólo entiende el SKU (dijo "${loEntendio}")`);
      afirmar(await celu.evaluate(() => document.querySelector('#sku')?.value) === 'CER-473',
        'el campo se queda con el código de barras escrito en vez de dejar puesto el producto');
      const embalaje = await celu.evaluate(() => {
        const s = document.querySelector('#presentacion');
        return s ? Number(s.value) : null;
      });
      afirmar(embalaje === 12,
        `escaneando el código de la caja el formulario no eligió la caja: quedó en ${embalaje} unidades, así que entra la doceava parte`);

      // ---- 4.5 bis: la posición del formulario también se escanea
      afirmar(await celu.isVisible('#camara-de-posicion').catch(() => false),
        'el campo de posición del formulario no tiene botón de cámara, y la etiqueta del hueco es justo lo que se escanea');
      await celu.fill('#desde', 'http://x/terminal.html?u=05-02-A-01');
      await celu.evaluate(() => document.querySelector('#desde')?.dispatchEvent(new Event('change', { bubbles: true })));
      await celu.waitForTimeout(500);
      afirmar(await celu.evaluate(() => document.querySelector('#desde')?.value) === '05-02-A-01',
        'escanear la etiqueta de una posición en el campo de posición no la reconoce: queda la dirección entera escrita');

      // ---- 4.8 bis: el dato crítico se ve sin desplazarse
      const seVen = await celu.evaluate(() => {
        const alto = window.innerHeight;
        const fuera = [];
        for (const id of ['sku', 'cantidad', 'presentacion']) {
          const e = document.querySelector(`#${id}`);
          if (!e) { fuera.push(`${id} (no está)`); continue; }
          const r = e.getBoundingClientRect();
          if (r.bottom > alto) fuera.push(`${id} (empieza en ${Math.round(r.top)} de ${alto})`);
        }
        return fuera;
      });
      afirmar(seVen.length === 0,
        `en el celular hay que desplazarse para ver el dato crítico: ${seVen.join(', ')}`);

      // ---- 4.7 el error dice qué se escaneó
      await celu.fill('#sku', '03-12-B-01');
      await celu.evaluate(() => document.querySelector('#sku')?.dispatchEvent(new Event('change', { bubbles: true })));
      await celu.fill('#cantidad', '5');
      await celu.click('#guardar');
      await celu.waitForTimeout(800);
      const dijo = `${await celu.textContent('#que-es').catch(() => '')} ${await celu.textContent('#dicho').catch(() => '')}`;
      afirmar(/posición/i.test(dijo) && /03-12-B-01/.test(dijo),
        `escanear una posición donde va un producto no dice que eso es una posición: dijo "${dijo.trim()}"`);
      afirmar(!alertas.length,
        `el celular todavía usa el cartel del navegador en vez de los avisos de la plataforma: "${alertas[0] || ''}"`);
    }

    await enElCelu.close();
  }

  // ------------------------------------------ la cabecera, en las que haya
  // El nombre de dónde estás vive arriba, en la barra, y una sola vez. Antes
  // estaba arriba Y adentro de la pantalla: en una laptop eso empujaba el
  // trabajo abajo del pliegue, que es exactamente de lo que se trataba.
  // Se recorre la navegación entera y no una pantalla elegida a dedo, porque
  // el armazón es uno solo pero los cuerpos son catorce archivos distintos.
  {
    await pc.click('[data-ir="hoy"]');
    await pc.waitForTimeout(700);
    const menu = await pc.$$eval('.nav [data-ir]', (bs) =>
      bs.map((b) => [b.dataset.ir, b.textContent.replace(/\s*\d+\s*$/, '').trim()]));
    afirmar(menu.length >= 10, `la navegación del admin quedó con ${menu.length} pantallas`);
    for (const [id, nombre] of menu) {
      await pc.click(`[data-ir="${id}"]`);
      await pc.waitForTimeout(650);
      const arriba = (await pc.textContent('#titulo') || '').trim();
      afirmar(arriba === nombre,
        `en "${id}" la cabecera dice "${arriba}" y el menú "${nombre}": no se sabe dónde se está`);
      // El cuerpo no repite el nombre. Se miran los títulos grandes que la
      // pantalla pinta de entrada, no los de una ficha abierta adentro.
      // Se comparan parecidos y no iguales: el menú dice "Equipo" y la
      // pantalla decía "El equipo". Para quien mira son la misma palabra dos
      // veces, aunque para un === sean distintas. Esto lo encontró una rotura
      // a propósito que la primera versión de esta prueba dejaba pasar.
      const igualito = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/^(el|la|los|las)\s+/, '').replace(/[^a-z0-9 ]/g, '').trim();
      const repite = await pc.$$eval('#donde h1', (hs) => hs.map((h) => h.textContent.trim()));
      const choca = repite.find((t) => igualito(t) === igualito(arriba));
      afirmar(!choca,
        `en "${id}" el título "${arriba}" se dice dos veces: arriba y de nuevo adentro como "${choca}"`);
    }
  }

  // ------------------------------------ la lista deja comparar, no mirar de a uno
  // El encargado entra a posiciones para COMPARAR pasillos, no para mirar un
  // hueco. Con el renglón como ficha entraban seis de las noventa y seis, y
  // para comparar dos había que acordarse del primero. Se mide cuántos
  // renglones entran de verdad en la ventana, que es la promesa de la etapa.
  {
    await pc.click('[data-ir="ubicaciones"]');
    await pc.waitForSelector('#donde .lista > .renglon', { timeout: 15000 });
    // Y con el buscador vacío: un caso anterior deja algo escrito y entonces
    // la lista tiene DOS renglones de verdad, así que medir cuántos entran
    // contesta cuántos hay y no cuántos entran. Eran dos, y la pantalla
    // muestra once.
    if (await pc.isVisible('#buscar')) { await pc.fill('#buscar', ''); await pc.waitForTimeout(500); }
    // Se mide desde arriba de todo y sobre la lista de la pantalla, no sobre
    // cualquier lista que haya quedado abierta en un panel al costado: casos
    // anteriores dejan la página corrida, y midiendo así daban dos renglones
    // cuando en la pantalla entran once. Una medición que arrastra el estado
    // del caso anterior no mide la pantalla.
    await pc.evaluate(() => document.scrollingElement.scrollTo(0, 0));
    await pc.waitForTimeout(900);
    // SE MIDE CUÁNTOS CABEN, NO CUÁNTOS HAY. Este banco siembra dos
    // posiciones, así que contar las que se ven contesta cuántas sembró la
    // prueba y no qué tan densa es la lista: daba dos con la lista ya
    // arreglada. El espacio libre dividido el alto del renglón no depende de
    // la siembra y es justamente la promesa: cuántas ve el encargado de una.
    const medida = await pc.$eval('#donde .lista > .renglon', (r) => ({
      arriba: r.getBoundingClientRect().top,
      alto: r.getBoundingClientRect().height,
      ventana: window.innerHeight,
    }));
    const caben = Math.floor((medida.ventana - medida.arriba) / medida.alto);
    afirmar(caben >= 10,
      `en una ventana de ${Math.round(medida.ventana)} px caben ${caben} posiciones sin desplazarse (renglón de ${Math.round(medida.alto)} px que arranca en ${Math.round(medida.arriba)}): con tan pocas no se puede comparar un pasillo con otro`);

    // PERO LA DENSIDAD NO SE PAGA CON LA LETRA. Es la regla de la casa: los
    // números se leen con sol de frente y con guantes. El dato principal del
    // renglón -el código de la posición- se queda grande; lo que se achica es
    // lo de al lado, que se mira cuando ya encontraste el renglón. Sin esto,
    // la forma más fácil de que entren más es encoger todo, y ahí se gana
    // densidad y se pierde la pantalla.
    const [tam, peso] = await pc.$eval('#donde .lista > .renglon .nombre', (n) => {
      const e = getComputedStyle(n);
      return [parseFloat(e.fontSize), parseInt(e.fontWeight, 10)];
    });
    afirmar(tam >= 15, `el dato principal del renglón quedó en ${tam} px: no se lee parado con guantes`);
    afirmar(peso >= 600, `el dato principal del renglón quedó en peso ${peso}: no se despega de lo de al lado`);

    // Y los renglones miden todos lo mismo: uno que a veces mide el doble
    // rompe el ritmo de la columna, que es lo que deja bajar rápido.
    // Acá había una aserción más, sobre que todos los renglones midan lo
    // mismo. Se sacó: este banco siembra DOS posiciones, así que una regla
    // que descoloque uno de cada tres no la toca nunca, y se comprobó
    // rompiéndola a propósito. Una aserción que no puede agarrar su propia
    // rotura no vigila nada y da la sensación de que sí, que es peor que no
    // tenerla. El renglón que mide el doble igual cae, por `caben`.
  }

  afirmar(!errores.length, `la pantalla tiró errores: ${errores.slice(0, 2).join(' | ')}`);
  void leer; void medir;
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
