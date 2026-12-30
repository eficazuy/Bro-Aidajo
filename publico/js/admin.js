// El tablero del admin. Es para la PC del que dirige la operación.

import { operativa } from './nube.js';
import { alCambiarLaSesion, entrarConCorreo, pedirContraseniaNueva, quienSoy, salir } from './sesion.js';
import { sumarBro, listarMiembros, darDeBaja, direccionDeAlta } from './equipo.js';
import { dibujar } from './qr.js';

const pantalla = document.getElementById('pantalla');
const pintar = (html) => { pantalla.innerHTML = html; };
const $ = (sel) => pantalla.querySelector(sel);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let yo = null;

// ------------------------------------------------------- falta configurar
function sinFirebase() {
  pintar(`
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 12px">Falta conectar la base</h2>
      <p class="al-pie" style="color:var(--tinta-suave)">
        Abrí <code>js/config.js</code> y poné ahí los datos del proyecto de Firebase de este cliente.
        Es el único archivo que cambia entre un cliente y otro.
      </p>
      <p class="al-margen" style="margin-top:18px">
        Mientras diga PONER, la plataforma arranca y avisa, en vez de romperse con un error que nadie entiende.
      </p>
    </div></div>`);
}

// ----------------------------------------------------------------- la puerta
function puerta(mensaje = '') {
  pintar(`
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 24px">Entrá a tu depósito</h2>
      <label class="campo"><span>Correo</span><input id="correo" type="email" autocomplete="username" inputmode="email"></label>
      <label class="campo"><span>Contraseña</span><input id="clave" type="password" autocomplete="current-password"></label>
      <div id="dicho" class="aviso ${/no coinciden|no se pudo/i.test(mensaje) ? 'malo' : ''}" ${mensaje ? '' : 'hidden'}>${esc(mensaje)}</div>
      <button id="entrar" class="boton ancho" style="margin-top:18px">Entrar</button>
      <button id="olvide" class="boton callado ancho" style="margin-top:12px">Me olvidé la contraseña</button>
      <p class="al-margen" style="margin-top:22px">
        Las cuentas las da Sofisticado. Acá no se crean cuentas solas.
      </p>
    </div></div>`);

  const intentar = async () => {
    const b = $('#entrar');
    b.disabled = true;
    b.textContent = 'Entrando…';
    const r = await entrarConCorreo($('#correo').value, $('#clave').value);
    if (!r.bien) puerta(r.porque);
  };
  $('#entrar').onclick = intentar;
  $('#clave').onkeydown = (e) => { if (e.key === 'Enter') intentar(); };
  $('#olvide').onclick = async () => {
    const correo = $('#correo').value.trim();
    if (!correo) { puerta('Escribí tu correo y volvé a tocar.'); return; }
    puerta(await pedirContraseniaNueva(correo));
  };
}

function noEsTuPantalla() {
  pintar(`
    <div class="centro"><div class="hoja">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <h2 style="margin:22px 0 12px">Esta pantalla es la del encargado de la operación</h2>
      <p style="color:var(--tinta-suave)">Si trabajás en el depósito, tu pantalla es la del celular: pedile a tu encargado que te muestre tu QR.</p>
      <button id="salir" class="boton callado ancho" style="margin-top:22px">Salir</button>
    </div></div>`);
  $('#salir').onclick = () => salir();
}

// ----------------------------------------------------------------- el tablero
async function tablero() {
  pintar(`
    <header class="barra">
      <p class="marca">Bro<i>°</i> Aidajo</p>
      <span class="crece"></span>
      <span class="al-margen">${esc(yo.nombre || 'Encargado')}</span>
      <button id="salir" class="boton callado">Salir</button>
    </header>
    <main class="pagina">
      <h1>El equipo</h1>
      <p style="color:var(--tinta-suave);margin:10px 0 28px;max-width:52ch">
        Cada Bro tiene número, no cargo. El número no se reusa: si el Bro 2 se va, el que entra es el Bro 4,
        así lo que hizo cada uno queda firmado por quien lo hizo.
      </p>
      <div class="tarjeta" style="margin-bottom:26px">
        <h3 style="margin-bottom:16px">Sumar un Bro</h3>
        <label class="campo"><span>Su nombre</span><input id="nombre" placeholder="Con el que lo reconocen sus compañeros"></label>
        <button id="sumar" class="boton">Darlo de alta</button>
        <div id="dicho" class="aviso" style="margin-top:16px" hidden></div>
      </div>
      <div id="gente" class="lista"></div>
    </main>`);

  $('#salir').onclick = () => salir();
  $('#sumar').onclick = async () => {
    const b = $('#sumar');
    const avisar = (texto, clase = '') => {
      const d = $('#dicho');
      d.className = `aviso ${clase}`;
      d.textContent = texto;
      d.hidden = false;
    };
    b.disabled = true;
    try {
      const nuevo = await sumarBro($('#nombre').value);
      $('#nombre').value = '';
      avisar(`Listo. ${nuevo.nombre} es el Bro ${nuevo.numeroBro}. Mostrale su QR para que entre.`, 'bien');
      await dibujarGente();
      verQR(nuevo);
    } catch (e) {
      avisar(e.message || 'No se pudo dar el alta.', 'malo');
    }
    b.disabled = false;
  };

  await dibujarGente();
}

async function dibujarGente() {
  const gente = (await listarMiembros()).filter((m) => m.rol === 'bro');
  const caja = $('#gente');
  if (!gente.length) {
    caja.innerHTML = `<div class="aviso">Todavía no hay nadie en el equipo. El primero que sumes va a ser el Bro 1.</div>`;
    return;
  }
  caja.innerHTML = gente.map((m) => `
    <div class="renglon">
      <span class="numero ${m.activo ? 'propio' : ''}">Bro ${m.numeroBro}</span>
      <span class="crece">
        <span class="nombre">${esc(m.nombre)}</span>
        <div class="al-pie">${m.activo
          ? (m.uids?.length ? `Conectado en ${m.uids.length} ${m.uids.length === 1 ? 'terminal' : 'terminales'}` : 'Todavía no escaneó su QR')
          : 'Dado de baja. Lo que hizo queda.'}</div>
      </span>
      ${m.activo ? `<button class="boton callado" data-qr="${esc(m.miembroId)}">Su QR</button>
      <button class="boton callado" data-baja="${esc(m.miembroId)}">Dar de baja</button>` : ''}
    </div>`).join('');

  caja.querySelectorAll('[data-qr]').forEach((b) => {
    b.onclick = () => verQR(gente.find((m) => m.miembroId === b.dataset.qr));
  });
  caja.querySelectorAll('[data-baja]').forEach((b) => {
    b.onclick = async () => {
      const m = gente.find((x) => x.miembroId === b.dataset.baja);
      b.disabled = true;
      await darDeBaja(m.miembroId, m.codigo);
      await dibujarGente();
    };
  });
}

// --------------------------------------------------------------------- el QR
// El QR NO se entrega: vive acá, en la pantalla del admin. El Bro lo escanea
// parado adelante de la PC, con la cámara del celular. Así nunca circula, y
// nadie puede entrar como ese Bro sin estar físicamente acá. La presencia hace
// de contraseña, y es una contraseña que no se olvida.
function verQR(miembro) {
  const tapa = document.createElement('div');
  tapa.className = 'centro';
  tapa.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.72);backdrop-filter:blur(8px);z-index:200';
  tapa.innerHTML = `
    <div class="hoja qr-hoja">
      <span class="numero propio" style="margin-bottom:16px">Bro ${miembro.numeroBro}</span>
      <h2 style="margin:8px 0 6px">${esc(miembro.nombre)}</h2>
      <p style="color:var(--tinta-suave);margin-bottom:22px">Que lo escanee con la cámara del celular, parado acá.</p>
      <div class="qr-marco"><canvas id="lienzo"></canvas></div>
      <p class="al-margen" style="margin-top:18px">
        No lo imprimas ni se lo mandes. Si cambia de celular, que venga y lo escanee de nuevo.
      </p>
      <button id="listo" class="boton ancho" style="margin-top:22px">Listo</button>
    </div>`;
  document.body.appendChild(tapa);
  dibujar(tapa.querySelector('#lienzo'), direccionDeAlta(miembro.codigo), { escala: 8, margen: 4 });
  tapa.querySelector('#listo').onclick = () => tapa.remove();
  tapa.onclick = (e) => { if (e.target === tapa) tapa.remove(); };
}

// ------------------------------------------------------------------ arranque
if (!operativa) {
  sinFirebase();
} else {
  alCambiarLaSesion(async (usuario) => {
    if (!usuario) { yo = null; puerta(); return; }
    yo = await quienSoy(usuario.uid);
    if (!yo || yo.rol !== 'admin') { noEsTuPantalla(); return; }
    await tablero();
  });
}
