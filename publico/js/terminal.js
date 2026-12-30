// El terminal del Bro. Es para el celular, de parado y con guantes.

import { operativa } from './nube.js';
import { alCambiarLaSesion, entrarSinCuenta, quienSoy } from './sesion.js';
import { engancharEsteAparato } from './equipo.js';

const pantalla = document.getElementById('pantalla');
const pintar = (html) => { pantalla.innerHTML = html; };
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const codigo = new URLSearchParams(location.search).get('q');

function hoja(contenido) {
  pintar(`<div class="centro"><div class="hoja">${contenido}</div></div>`);
}

function sinFirebase() {
  hoja(`
    <p class="marca">Bro<i>°</i></p>
    <h2 style="margin:22px 0 12px">Falta conectar la base</h2>
    <p style="color:var(--tinta-suave)">Avisale a quien instaló la plataforma: falta completar <code>js/config.js</code>.</p>`);
}

function esperando(texto) {
  hoja(`<p class="marca">Bro<i>°</i></p><p style="color:var(--tinta-suave);margin-top:20px">${esc(texto)}</p>`);
}

function pedileElQR(porque = '') {
  hoja(`
    <p class="marca">Bro<i>°</i></p>
    <h2 style="margin:22px 0 12px">Pedile tu QR a tu encargado</h2>
    <p style="color:var(--tinta-suave)">
      Tu alta la da él desde la computadora. Apuntale con la cámara del celular al QR que te muestre
      en la pantalla, y entrás directo.
    </p>
    ${porque ? `<div class="aviso malo" style="margin-top:20px">${esc(porque)}</div>` : ''}
    <p class="al-margen" style="margin-top:22px">No hace falta que instales ni que escribas nada.</p>`);
}

function tuTurno(persona) {
  hoja(`
    <p class="marca">Bro<i>°</i> <span class="numero propio" style="min-width:auto;height:34px;font-size:14px;display:inline-grid;vertical-align:middle">Bro ${persona.numeroBro}</span></p>
    <h2 style="margin:22px 0 10px">Hola, ${esc(persona.nombre)}</h2>
    <p style="color:var(--tinta-suave)">Tu depósito todavía está vacío. Cuando tu encargado cargue los productos y las posiciones, acá te va a aparecer el trabajo del turno.</p>
    <div class="aviso" style="margin-top:22px">Estás dado de alta en este celular. No tenés que volver a escanear nada.</div>`);
}

async function arrancar(usuario) {
  // 1. Llega con un QR: se engancha este aparato a la persona que el admin dio de alta.
  if (codigo) {
    try {
      const persona = await engancharEsteAparato(usuario.uid, codigo);
      // Se saca el código de la dirección para que no quede en el historial del
      // navegador ni se comparta sin querer al pasar el link.
      history.replaceState(null, '', location.pathname);
      tuTurno(persona);
      return;
    } catch (e) {
      pedileElQR(e.message);
      return;
    }
  }

  // 2. Ya entró alguna vez en este celular.
  const yo = await quienSoy(usuario.uid);
  if (yo && yo.rol === 'bro') { tuTurno(yo); return; }

  // 3. Nunca entró.
  pedileElQR();
}

if (!operativa) {
  sinFirebase();
} else {
  esperando('Un segundo…');
  alCambiarLaSesion(async (usuario) => {
    if (!usuario) {
      // La sesión anónima es el llavero de este celular. No pide nada a nadie:
      // un operario de depósito no tiene casilla de la empresa, y pedirle una
      // frena el alta justo cuando está parado en el pasillo.
      try {
        await entrarSinCuenta();
      } catch (e) {
        pedileElQR('No se pudo conectar. Fijate que el celular tenga señal y probá de nuevo.');
      }
      return;
    }
    await arrancar(usuario);
  });
}
