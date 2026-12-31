// Banco de pruebas del paso 1, de punta a punta y contra el emulador.
//
// ENTRA POR LA MISMA PUERTA QUE EL USUARIO: no llama a las funciones por su
// nombre ni arma los datos a mano. Abre las páginas de verdad en un navegador,
// escribe en los campos, toca los botones y LEE EL QR DE LA PANTALLA con jsQR,
// igual que la cámara de un celular. Una prueba que no entra por esa puerta se
// da la razón a sí misma: ya pasó tres veces en el proyecto anterior.
//
// Necesita el emulador levantado:
//   cd firebase && ../node_modules/.bin/firebase emulators:start --project de-prueba --only firestore,auth

import jsQR from 'jsqr';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';

// Playwright viene con el entorno, no con el proyecto, así que se pide así.
const { chromium } = createRequire(import.meta.url)('playwright');

const PROYECTO = 'de-prueba';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROYECTO}/databases/(default)/documents`;
const AUTH = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1`;
const SITIO = 'http://127.0.0.1:8099';
const DUENIO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

let bien = 0, mal = 0;
const fallas = [];
const afirmar = (ok, que) => { if (ok) bien++; else { mal++; fallas.push(que); } };

// --------------------------------------------------------- la base en blanco
// Cada tanda vacía la base al empezar: si no, el orden en que se corren las
// pruebas cambia el resultado, que es otra forma de darse la razón sola.
async function vaciar() {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROYECTO}/accounts`, { method: 'DELETE' });
}

const valor = (v) => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valor(x)])) } };
  return { stringValue: String(v) };
};

async function sembrar(ruta, datos) {
  const r = await fetch(`${FIRESTORE}/${ruta}?${new URLSearchParams()}`, {
    method: 'PATCH',
    headers: DUENIO,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, valor(v)])) })
  });
  if (!r.ok) throw new Error(`no se pudo sembrar ${ruta}: ${r.status} ${await r.text()}`);
}

async function crearCuenta(correo, clave) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=de-prueba`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: correo, password: clave, returnSecureToken: true })
  });
  const d = await r.json();
  if (!d.localId) throw new Error(`no se pudo crear la cuenta: ${JSON.stringify(d)}`);
  return d.localId;
}

async function leerDoc(ruta) {
  const r = await fetch(`${FIRESTORE}/${ruta}`, { headers: DUENIO });
  return r.ok ? (await r.json()).fields : null;
}

// ------------------------------------------------------------- el servidorcito
function servir() {
  const p = spawn('python3', ['-m', 'http.server', '8099', '--bind', '127.0.0.1'], {
    cwd: new URL('../publico/', import.meta.url).pathname,
    stdio: 'ignore'
  });
  return p;
}

// ---------------------------------------------------- leer el QR de la pantalla
async function leerElQRDeLaPantalla(pagina) {
  const png = await pagina.locator('.qr-marco canvas').screenshot();
  const img = PNG.sync.read(png);
  const r = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
  return r ? r.data : null;
}

// --------------------------------------------------------------------- la tanda
const servidor = servir();
await new Promise((r) => setTimeout(r, 900));
const navegador = await chromium.launch();

try {
  await vaciar();

  // La empresa y el admin los crea Sofisticado desde la consola, no la
  // plataforma, así que acá se siembran igual que en la vida real.
  const adminUid = await crearCuenta('jefe@acme.uy', 'una-clave-larga');
  await sembrar('empresas/empresa', {
    nombre: 'Acme', plan: 'vip', moneda: 'UYU',
    config: { brosDanAltas: false, conteoCiego: 'opcional', fefo: 'sugerido', permiteStockNegativo: false }
  });
  await sembrar(`usuarios/${adminUid}`, {
    empresaId: 'empresa', miembroId: 'admin-1', rol: 'admin',
    numeroBro: null, nombre: 'Rodrigo', activo: true, codigo: null
  });

  // ------------------------------------------------- 1. el admin entra y suma un Bro
  const pc = await navegador.newPage();
  const errores = [];
  pc.on('pageerror', (e) => errores.push(String(e)));
  await pc.goto(`${SITIO}/index.html?emulador=1`);

  await pc.waitForSelector('#entrar', { timeout: 15000 });
  afirmar(!(await pc.locator('text=Crear cuenta').count()), 'la puerta del admin no puede ofrecer crear una cuenta');

  // Primero, una contraseña equivocada: no puede decir si el correo existe.
  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'cualquier-cosa');
  await pc.click('#entrar');
  await pc.waitForSelector('#dicho:not([hidden])', { timeout: 15000 });
  const dicho = await pc.textContent('#dicho');
  afirmar(/no coinciden/i.test(dicho), `con la clave mal tendría que decir que no coinciden, y dijo: ${dicho}`);
  afirmar(!/no existe|no está registrado/i.test(dicho), 'el mensaje de error no puede contar si el correo existe');

  await pc.fill('#correo', 'jefe@acme.uy');
  await pc.fill('#clave', 'una-clave-larga');
  await pc.click('#entrar');
  // La primera pantalla del encargado es el tablero de hoy, así que al equipo
  // se entra desde la navegación, igual que lo hace él.
  await pc.waitForSelector('[data-ir="equipo"]', { timeout: 20000 });
  afirmar(true, 'el admin entra');
  await pc.click('[data-ir="equipo"]');
  await pc.waitForSelector('text=El equipo', { timeout: 20000 });
  // Se espera a que la lista termine de dibujarse: leerla apenas aparece el
  // título la encuentra vacía por carrera, y eso es una falla de la prueba y no
  // de la plataforma. Pasó una vez y dio una falla mentirosa.
  await pc.waitForSelector('#gente .aviso, #gente .renglon', { timeout: 20000 });
  afirmar(/Todavía no hay nadie/.test(await pc.textContent('#gente')), 'un equipo vacío tiene que decirlo, no mostrar una lista en blanco');

  await pc.fill('#nombre', 'Marcelo');
  await pc.click('#sumar');
  await pc.waitForSelector('.qr-marco canvas', { timeout: 20000 });
  afirmar(/es el Bro 1/.test(await pc.textContent('#dicho')), 'el primero que se suma tiene que ser el Bro 1');

  // ------------------------------------------- 2. el QR de la pantalla se lee
  const direccion = await leerElQRDeLaPantalla(pc);
  afirmar(!!direccion, 'el QR de la pantalla del admin no se pudo leer');
  afirmar(/\/terminal\.html\?q=[A-Z2-9]{24}$/.test(direccion || ''), `el QR tendría que llevar a terminal.html con un código: ${direccion}`);
  afirmar((direccion || '').startsWith('http'), 'la dirección del QR tiene que ser absoluta: la cámara abre el navegador, no la plataforma');

  await pc.click('#listo');

  // ------------------------------------------- 3. el Bro entra escaneando ese QR
  const celular = await navegador.newPage();
  celular.on('pageerror', (e) => errores.push(String(e)));
  await celular.goto(`${direccion}&emulador=1`);
  await celular.waitForSelector('#escanear', { timeout: 25000 });
  // El que llega con el QR entra DERECHO a su turno: ya sabe a qué vino, y
  // mostrarle la portada sería un paso de más parado en el pasillo.
  const barra = await celular.textContent('.tapa-bro');
  afirmar(barra.includes('Marcelo'), 'el Bro entra y no ve su nombre');
  afirmar(barra.includes('1'), 'el Bro tiene que ver su número');
  afirmar(!celular.url().includes('q='), 'el código tiene que salir de la dirección, para que no quede en el historial ni se comparta sin querer');

  // Vuelve a abrir sin el código: ya está enganchado en este celular. El que
  // abre la app porque sí ve primero la portada, y de ahí entra al turno sin
  // escanear nada.
  await celular.goto(`${SITIO}/terminal.html?emulador=1`);
  await celular.waitForSelector('#entrar-al-turno', { timeout: 25000 });
  await celular.click('#entrar-al-turno');
  await celular.waitForSelector('#escanear', { timeout: 25000 });
  afirmar((await celular.textContent('.tapa-bro')).includes('Marcelo'),
    'el Bro vuelve a abrir el terminal y no lo reconoce: tendría que entrar sin escanear de nuevo');

  // ------------------------------- 4. el segundo Bro es el 2, y el tercero el 3
  await pc.fill('#nombre', 'Diego');
  await pc.click('#sumar');
  await pc.waitForSelector('.qr-marco canvas', { timeout: 20000 });
  afirmar(/es el Bro 2/.test(await pc.textContent('#dicho')), 'el segundo tiene que ser el Bro 2');
  const direccion2 = await leerElQRDeLaPantalla(pc);
  const codigoDelBro2 = new URL(direccion2).searchParams.get('q');
  afirmar(!!codigoDelBro2 && codigoDelBro2 !== new URL(direccion).searchParams.get('q'), 'cada Bro tiene que tener su propio QR, no uno compartido');
  await pc.click('#listo');

  // Se da de baja al Bro 1 y se suma otro: tiene que ser el 3, no el 1.
  // Reusar el número haría que lo que hizo Marcelo aparezca firmado por el nuevo.
  await pc.click('[data-baja="bro-1"]');
  await pc.waitForSelector('text=Lo que hizo queda', { timeout: 15000 });
  await pc.fill('#nombre', 'Fabián');
  await pc.click('#sumar');
  await pc.waitForSelector('.qr-marco canvas', { timeout: 20000 });
  afirmar(/es el Bro 3/.test(await pc.textContent('#dicho')), 'después de una baja, el número NO se reusa: el que entra tiene que ser el Bro 3');
  await pc.click('#listo');

  // ------------------------------------------- 5. lo que no tiene que pasar
  const colado = await navegador.newPage();
  await colado.goto(`${SITIO}/terminal.html?q=INVENTADOINVENTADOINVENTA&emulador=1`);
  await colado.waitForSelector('text=Pedile tu QR', { timeout: 25000 });
  afirmar(/no corresponde a ningún alta/.test(await colado.textContent('#pantalla')), 'un código inventado tiene que rebotar y explicar qué hacer');

  // Un Bro que abre el tablero del admin. Primero se engancha en este navegador
  // con el QR del Bro 2, y después prueba de entrar a la PC.
  const broEnLaPC = await navegador.newPage();
  await broEnLaPC.goto(`${SITIO}/terminal.html?q=${codigoDelBro2}&emulador=1`);
  await broEnLaPC.waitForSelector('#escanear', { timeout: 25000 });
  await broEnLaPC.goto(`${SITIO}/index.html?emulador=1`);
  await broEnLaPC.waitForSelector('text=la del encargado', { timeout: 25000 });
  afirmar(true, 'un Bro no puede ver el tablero del admin');

  // Y lo que de verdad lo frena, que son las reglas y no la pantalla:
  // un Bro no puede dar de alta un producto con el interruptor apagado.
  const prohibido = await broEnLaPC.evaluate(async () => {
    const { db } = await import('./js/nube.js');
    const { doc, setDoc } = await import('./js/vendor/firebase-firestore.js');
    try {
      await setDoc(doc(db, 'empresas', 'empresa', 'productos', 'COLADO-1'), { descripcion: 'colado' });
      return 'lo dejó';
    } catch (e) {
      return e.code || String(e);
    }
  });
  afirmar(prohibido !== 'lo dejó', 'un Bro pudo dar de alta un producto con el interruptor apagado: las reglas no están frenando nada');

  const ascenso = await broEnLaPC.evaluate(async () => {
    const { db, auth } = await import('./js/nube.js');
    const { doc, updateDoc } = await import('./js/vendor/firebase-firestore.js');
    try {
      await updateDoc(doc(db, 'usuarios', auth.currentUser.uid), { rol: 'admin' });
      return 'se ascendió solo';
    } catch (e) {
      return e.code || String(e);
    }
  });
  afirmar(ascenso !== 'se ascendió solo', 'un Bro se pudo poner admin solo: eso es exactamente lo que las reglas tienen que impedir');

  // ------------------------------------------------- 6. quedó bien en la base
  const bro1 = await leerDoc('empresas/empresa/miembros/bro-1');
  afirmar(bro1 && bro1.activo?.booleanValue === false, 'dar de baja tiene que dejar el registro, no borrarlo');
  afirmar(bro1 && (bro1.uids?.arrayValue?.values || []).length === 1, 'el uid del celular tiene que haber quedado anotado en la persona');

  // DAR DE BAJA TIENE QUE APAGAR EL TELÉFONO, no marcar un campo. Las reglas
  // no miran a la persona en cada operación, miran /usuarios/{uid}: si la baja
  // no apaga ese documento, el Bro sigue trabajando con el celular que ya
  // tenía conectado y el aviso de la pantalla es mentira. Pasó: la baja no lo
  // apagaba, y ninguna prueba lo miraba.
  const uidDelBro1 = bro1?.uids?.arrayValue?.values?.[0]?.stringValue;
  const suUsuario = uidDelBro1 ? await leerDoc(`usuarios/${uidDelBro1}`) : null;
  afirmar(suUsuario && suUsuario.activo?.booleanValue === false,
    'al Bro dado de baja le quedó el teléfono andando: la baja apagó a la persona pero no su acceso');

  // ------------- 7. la baja encuentra los teléfonos aunque la lista mienta
  // La lista de aparatos la escribe el propio Bro al enganchar un celular, así
  // que puede estar incompleta: alcanza con darse de alta y no anotarse. Si la
  // baja se guiara por esa lista, ese teléfono quedaría trabajando.
  //
  // Primero: el Bro no puede borrarse de la lista. Eso no le daría más
  // permisos, pero ensucia el registro de quién tiene qué aparato.
  const seBorra = await broEnLaPC.evaluate(async () => {
    const { db, auth } = await import('./js/nube.js');
    const { doc, updateDoc, arrayRemove } = await import('./js/vendor/firebase-firestore.js');
    try {
      await updateDoc(doc(db, 'empresas', 'empresa', 'miembros', 'bro-2'), { uids: arrayRemove(auth.currentUser.uid) });
      return 'se borró de la lista';
    } catch (e) { return e.code || String(e); }
  });
  afirmar(seBorra !== 'se borró de la lista', 'un Bro se pudo borrar de la lista de aparatos de su persona');

  // Y aun así, con la lista vaciada a mano desde afuera, la baja tiene que
  // dejarlo afuera: lo que autoriza es /usuarios, y ahí es donde va a buscar.
  const bro2Antes = await leerDoc('empresas/empresa/miembros/bro-2');
  const uidDelBro2 = bro2Antes?.uids?.arrayValue?.values?.[0]?.stringValue;
  afirmar(!!uidDelBro2, 'el Bro 2 tendría que tener su celular anotado antes de esta prueba');
  // Se vacía SÓLO ese campo, con una escritura cruda: pasar por `sembrar` con
  // lo que devuelve `leerDoc` envuelve los valores dos veces y deja el
  // documento roto, y la pantalla deja de dibujar a esa persona.
  await fetch(`${FIRESTORE}/empresas/empresa/miembros/bro-2?updateMask.fieldPaths=uids`, {
    method: 'PATCH', headers: DUENIO,
    body: JSON.stringify({ fields: { uids: { arrayValue: { values: [] } } } })
  });

  await pc.goto(`${SITIO}/index.html?emulador=1`);
  await pc.waitForSelector('[data-ir="equipo"]', { timeout: 25000 });
  await pc.click('[data-ir="equipo"]');
  await pc.waitForSelector('[data-baja="bro-2"]', { timeout: 25000 });
  await pc.click('[data-baja="bro-2"]');
  await pc.waitForSelector('[data-baja="bro-2"]', { state: 'detached', timeout: 25000 }).catch(() => {});

  const usuarioDelBro2 = await leerDoc(`usuarios/${uidDelBro2}`);
  afirmar(usuarioDelBro2 && usuarioDelBro2.activo?.booleanValue === false,
    'con la lista de aparatos vacía, la baja dejó el teléfono del Bro andando: hay que buscar en /usuarios, que es lo que autoriza');

  const codigoDelBro1 = new URL(direccion).searchParams.get('q');
  const laSuya = await leerDoc(`invitaciones/${codigoDelBro1}`);
  afirmar(laSuya && laSuya.revocada?.booleanValue === true,
    'la baja tiene que revocar la invitación, si no el mismo QR lo vuelve a meter adentro');

  afirmar(errores.length === 0, `la consola del navegador tiró errores: ${errores.slice(0, 2).join(' | ')}`);
} finally {
  await navegador.close();
  servidor.kill();
}

console.log(`\n${bien} bien, ${mal} mal`);
for (const f of fallas) console.log(`  ✗ ${f}`);
process.exit(mal ? 1 : 0);
