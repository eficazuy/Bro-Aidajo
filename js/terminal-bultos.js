// EMBALAR Y DESPACHAR, en el celular.
//
// Dos trabajos distintos, con dos urgencias distintas, y por eso están
// separados:
//
// - **Embalar** lo hace el que terminó de preparar, con el pedido adelante y
//   tiempo para pensar cómo reparte las cajas.
// - **El control de salida** lo hace el que está parado en la puerta con el
//   camión en marcha y el chofer esperando. Ahí no se piensa: se escanea y la
//   plataforma contesta una cosa sola. Cualquier cosa más que se le pida, no se
//   hace.

import { MODULOS } from './nube.js';
import {
  armarBultos, embalarTodoJunto, bultosDelPedido, anularBulto,
  marcarSalida, comoVaLaSalida, loQueDiceLaEtiqueta, ESTADOS_DEL_BULTO
} from './bultos.js';
import { listarPedidos, traerPedido, lineasDelPedido } from './pedidos.js';
import { listarProductos } from './maestros.js';
import { esc, numero, avisar, hoja, vacio } from './ui.js';
import { exigirCantidad } from './numeros.js';
import { mirarPorLaCamara } from './camara.js';
import { dibujar as dibujarQR } from './qr.js';
import { ir } from './terminal.js';

let productos = [];

const cabecera = (titulo, abajo) => `
  <header class="barra-bro">
    <button id="volver" class="boton callado chico">Volver</button>
    <span class="crece"><strong>${esc(titulo)}</strong><span class="al-pie">${abajo}</span></span>
  </header>`;

const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;

export async function pintarBultos(pantalla, { arg, yo }) {
  if (!MODULOS.packing) {
    pantalla.innerHTML = `${cabecera('Bultos', 'No está habilitado')}
      <main class="pagina-bro">${vacio('Esta instalación no embala en bultos.')}</main>`;
    pantalla.querySelector('#volver').onclick = () => ir('turno');
    return;
  }
  if (!productos.length) productos = await listarProductos();
  // La etiqueta escaneada llega como "puerta/B-0001": se abre el control con esa
  // caja ya pasada, porque el escaneo que lo abrió ES el primer escaneo. Volver
  // a pedirlo sería hacerle apuntar dos veces a la misma caja.
  const [donde, ...resto] = String(arg || '').split('/');
  if (donde === 'puerta') return laPuerta(pantalla, decodeURIComponent(resto.join('/') || ''));
  if (arg) return elPedido(pantalla, arg, yo);

  // Los que ya se prepararon y todavía no se fueron: son los que hay que
  // embalar. Un pedido en preparación no se embala todavía —falta mercadería
  // por juntar— y uno despachado ya salió.
  const pedidos = (await listarPedidos({ cuantos: 50 })).filter((p) => p.estado === 'preparado');

  const cuantos = new Map();
  for (const p of pedidos) {
    const suyos = (await bultosDelPedido(p.pedidoId)).filter((b) => b.estado !== 'anulado');
    cuantos.set(p.pedidoId, suyos.length);
  }

  pantalla.innerHTML = `
    ${cabecera('Embalar', 'Lo preparado que todavía no salió')}
    <main class="pagina-bro">
      <button id="a-la-puerta" class="boton ancho" style="margin-bottom:18px">Control de salida</button>
      <div class="lista">
        ${pedidos.length ? pedidos.map((p) => {
          const n = cuantos.get(p.pedidoId) || 0;
          return `
          <button class="renglon tocable" data-pedido="${esc(p.pedidoId)}">
            <span class="numero${n ? '' : ' cuidado'}">${esc(String(p.numero ?? '?'))}</span>
            <span class="crece"><span class="nombre">${esc(p.nombreCliente || p.clienteId)}</span>
              <div class="al-pie">${n ? `${n} ${n === 1 ? 'bulto armado' : 'bultos armados'}` : 'sin embalar'}</div>
            </span>
          </button>`;
        }).join('') : vacio('No hay nada preparado esperando. Cuando termines de preparar un pedido, aparece acá para embalar.')}
      </div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('turno');
  pantalla.querySelector('#a-la-puerta').onclick = () => ir('bultos/puerta');
  pantalla.querySelectorAll('[data-pedido]').forEach((b) => {
    b.onclick = () => ir(`bultos/${encodeURIComponent(b.dataset.pedido)}`);
  });
}

// ------------------------------------------------------------- un pedido
async function elPedido(pantalla, id, yo) {
  const p = await traerPedido(id);
  if (!p) {
    pantalla.innerHTML = `${cabecera('Bultos', 'No está')}
      <main class="pagina-bro">${vacio(`No existe el pedido ${id}.`)}</main>`;
    pantalla.querySelector('#volver').onclick = () => ir('bultos');
    return;
  }

  const lineas = (await lineasDelPedido(id)).filter((l) => (l.cantidadPreparada || 0) > 0);
  const cajas = (await bultosDelPedido(id)).filter((b) => b.estado !== 'anulado');

  // Lo que todavía no entró en ninguna caja. Es el número que importa: mientras
  // quede algo sin embalar, el pedido no está listo para el camión.
  const embalado = new Map();
  for (const b of cajas) {
    for (const c of b.contenido || []) embalado.set(c.sku, (embalado.get(c.sku) || 0) + (c.cantidad || 0));
  }
  const suelto = lineas
    .map((l) => ({ sku: l.sku, queda: (l.cantidadPreparada || 0) - (embalado.get(l.sku) || 0) }))
    .filter((x) => x.queda > 0);

  pantalla.innerHTML = `
    ${cabecera(`Pedido ${p.numero ?? ''}`, esc(p.nombreCliente || p.clienteId || ''))}
    <main class="pagina-bro">
      <div id="dicho" class="aviso" hidden></div>

      ${suelto.length ? `
        <h3 class="titulito">Falta embalar</h3>
        <div class="lista">
          ${suelto.map((x) => `
            <div class="renglon">
              <span class="numero">${numero(x.queda)}</span>
              <span class="crece"><span class="nombre">${esc(describir(x.sku))}</span></span>
            </div>`).join('')}
        </div>
        <button id="todo-junto" class="boton ancho" style="margin-top:18px">
          ${cajas.length ? 'Lo que falta, en una caja' : 'Todo en una sola caja'}
        </button>
        <button id="repartir" class="boton callado ancho" style="margin-top:10px">Repartir en varias cajas</button>
      ` : `
        <div class="aviso bien">Está todo embalado en ${cajas.length} ${cajas.length === 1 ? 'bulto' : 'bultos'}.</div>
      `}

      ${cajas.length ? `
        <h3 class="titulito" style="margin-top:26px">Los bultos</h3>
        <div class="lista">
          ${cajas.map((b, i) => `
            <div class="renglon">
              <span class="numero${b.estado === 'salido' ? ' propio' : ''}">${i + 1}</span>
              <span class="crece">
                <span class="nombre">${esc(b.bultoId)}
                  ${b.estado === 'salido' ? '<span class="etiqueta">salió</span>' : ''}
                </span>
                <div class="al-pie">
                  ${(b.contenido || []).map((c) => `${numero(c.cantidad)} ${esc(describir(c.sku))}`).join(' · ')}
                  ${b.peso != null ? ` · ${numero(b.peso)} kg` : ''}
                </div>
              </span>
              <span class="acciones-chicas">
                <button class="boton chico callado" data-etiqueta="${esc(b.bultoId)}">Etiqueta</button>
                ${b.estado === 'armado' ? `<button class="boton chico callado" data-anular="${esc(b.bultoId)}">Anular</button>` : ''}
              </span>
            </div>`).join('')}
        </div>` : ''}
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('bultos');
  const dicho = pantalla.querySelector('#dicho');

  pantalla.querySelector('#todo-junto')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      // Con cajas ya armadas, "lo que falta" es el resto: se arma con lo suelto
      // y no con todo lo preparado, que ya está adentro de las otras.
      const r = cajas.length
        ? await armarBultos(id, [{ contenido: suelto.map((x) => ({ sku: x.sku, cantidad: x.queda })) }])
        : await embalarTodoJunto(id, {});
      const cual = r.bultos[0];
      avisar(dicho, `Listo: ${cual.bultoId}. Imprimí la etiqueta y pegala en la caja.`, 'bien');
      await verEtiqueta(cual.bultoId);
      await elPedido(pantalla, id, yo);
    } catch (err) {
      avisar(dicho, err.message, 'malo');
      e.target.disabled = false;
    }
  });

  pantalla.querySelector('#repartir')?.addEventListener('click', () => repartir(pantalla, id, suelto, yo));

  pantalla.querySelectorAll('[data-etiqueta]').forEach((b) => {
    b.onclick = () => verEtiqueta(b.dataset.etiqueta);
  });
  pantalla.querySelectorAll('[data-anular]').forEach((b) => {
    b.onclick = () => pedirElPorque(pantalla, id, b.dataset.anular, yo);
  });
}

/**
 * REPARTIR EN VARIAS CAJAS.
 *
 * Se arma una caja por vez: cuántas unidades de cada cosa van en ésta. Pedir el
 * reparto entero de una es una grilla, y una grilla en un celular con guantes no
 * se completa. El que embala pone una caja, la cierra, pone la otra.
 */
function repartir(pantalla, id, suelto, yo) {
  const tapa = hoja(`
    <h2>Esta caja lleva</h2>
    <p class="bajada">Poné cuánto de cada cosa va adentro de esta caja. Lo que dejes en cero queda para la siguiente.</p>
    ${suelto.map((x) => `
      <label class="campo">
        <span>${esc(describir(x.sku))} <span class="al-pie">(quedan ${numero(x.queda)})</span></span>
        <input inputmode="numeric" data-pone="${esc(x.sku)}" value="0" data-tope="${x.queda}">
      </label>`).join('')}
    <label class="campo">
      <span>Peso, si la pesaste <span class="al-pie">(vacío: lo calcula la plataforma)</span></span>
      <input inputmode="decimal" id="peso-caja" placeholder="en kilos">
    </label>
    <div id="dicho-caja" class="aviso" hidden></div>
    <button id="cerrar-caja" class="boton ancho">Cerrar esta caja</button>
    <button id="cancelar-caja" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cancelar-caja').onclick = () => tapa.remove();
  tapa.querySelector('#cerrar-caja').onclick = async (e) => {
    const caja = tapa.querySelector('#dicho-caja');
    const contenido = [];
    try {
      for (const campo of tapa.querySelectorAll('[data-pone]')) {
        const crudo = String(campo.value || '').trim();
        if (!crudo || crudo === '0') continue;
        // Por la misma puerta que el resto: el punto de los miles, la coma de
        // los decimales y la unidad del producto los resuelve un solo lugar.
        const unidad = productos.find((x) => x.sku === campo.dataset.pone)?.unidadBase || 'UN';
        const cuanto = exigirCantidad(crudo, unidad);
        const tope = Number(campo.dataset.tope);
        if (cuanto > tope) {
          throw new Error(`De ${describir(campo.dataset.pone)} quedan ${numero(tope)} sin embalar y estás poniendo ${numero(cuanto)}.`);
        }
        contenido.push({ sku: campo.dataset.pone, cantidad: cuanto });
      }
    } catch (err) {
      avisar(caja, err.message, 'malo');
      return;
    }
    if (!contenido.length) {
      avisar(caja, 'No pusiste nada adentro. Una caja vacía no se etiqueta.', 'malo');
      return;
    }
    e.target.disabled = true;
    try {
      const pesoCrudo = String(tapa.querySelector('#peso-caja').value || '').trim();
      const peso = pesoCrudo ? Number(pesoCrudo.replace(',', '.')) : null;
      if (pesoCrudo && !Number.isFinite(peso)) throw new Error('El peso no se entiende. Escribilo como 12,5.');
      const r = await armarBultos(id, [{ contenido, peso }]);
      tapa.remove();
      await verEtiqueta(r.bultos[0].bultoId);
      await elPedido(pantalla, id, yo);
    } catch (err) {
      avisar(caja, err.message, 'malo');
      e.target.disabled = false;
    }
  };
}

/** Anular pide el porqué: una etiqueta impresa que deja de valer sin explicación vuelve a aparecer en la puerta. */
function pedirElPorque(pantalla, pedidoId, bultoId, yo) {
  const tapa = hoja(`
    <h2>Anular ${esc(bultoId)}</h2>
    <p class="bajada">
      La etiqueta de esta caja ya se pudo haber impreso, así que el bulto no se borra: queda anulado
      y dicho por qué. Lo que tenía adentro vuelve a quedar para embalar.
    </p>
    <label class="campo"><span>¿Qué pasó?</span>
      <input id="porque" placeholder="Se rompió la caja, se repartió distinto…">
    </label>
    <div id="dicho-anular" class="aviso" hidden></div>
    <button id="confirmar-anular" class="boton ancho peligro">Anular el bulto</button>
    <button id="cancelar-anular" class="boton callado ancho" style="margin-top:10px">Dejarlo como está</button>`);

  tapa.querySelector('#cancelar-anular').onclick = () => tapa.remove();
  tapa.querySelector('#confirmar-anular').onclick = async (e) => {
    e.target.disabled = true;
    try {
      await anularBulto(bultoId, tapa.querySelector('#porque').value);
      tapa.remove();
      await elPedido(pantalla, pedidoId, yo);
    } catch (err) {
      avisar(tapa.querySelector('#dicho-anular'), err.message, 'malo');
      e.target.disabled = false;
    }
  };
}

// ------------------------------------------------------------- la etiqueta
/**
 * La etiqueta se pega en la caja. El número grande arriba, porque en una pila
 * de cajas el QR no se escanea: se lee el número. Y "2 de 4" al lado, que es
 * con lo que el cliente cuenta cuando abre el camión.
 */
async function verEtiqueta(bultoId) {
  let e;
  try {
    e = await loQueDiceLaEtiqueta(bultoId);
  } catch (err) {
    const t = hoja(`<div class="aviso malo">${esc(err.message)}</div>
      <button id="cerrar-et" class="boton callado ancho" style="margin-top:14px">Cerrar</button>`);
    t.querySelector('#cerrar-et').onclick = () => t.remove();
    return;
  }

  const tapa = hoja(`
    <div class="qr-hoja etiqueta">
      <h2 style="font-size:46px;letter-spacing:-.03em">${esc(e.bultoId)}</h2>
      <p style="font-size:22px;margin:-8px 0 14px"><strong>${e.esEl} de ${e.deCuantos}</strong></p>
      <div class="qr-marco"><canvas id="lienzo"></canvas></div>
      <p class="al-margen" style="margin-top:14px">
        ${esc(e.cliente || 'sin cliente')}${e.direccion ? `<br>${esc(e.direccion)}` : ''}
        ${e.pedidoNumero != null ? `<br>Pedido ${esc(String(e.pedidoNumero))}` : ''}
        ${e.peso != null ? `<br>${numero(e.peso)} kg${e.pesoEsCalculado ? ' (calculado)' : ''}` : ''}
      </p>
    </div>
    <button id="imprimir" class="boton ancho" style="margin-top:22px">Imprimirla</button>
    <button id="cerrar-etiqueta" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`);

  dibujarQR(tapa.querySelector('#lienzo'), direccionDeBulto(e.bultoId), { escala: 7, margen: 4 });
  tapa.querySelector('#cerrar-etiqueta').onclick = () => tapa.remove();
  tapa.querySelector('#imprimir').onclick = () => window.print();
}

/** Lo que dice la etiqueta cuando la escanea la cámara en la puerta. */
export function direccionDeBulto(bultoId) {
  return new URL(`terminal.html?b=${encodeURIComponent(bultoId)}`, location.href).href;
}

// --------------------------------------------------------------- la puerta
/**
 * EL CONTROL DE SALIDA.
 *
 * Se escanea y la plataforma contesta una cosa: esta caja salió, y del pedido
 * faltan éstas. Nada más. La cámara queda prendida entre caja y caja, porque en
 * la puerta se escanean cuatro seguidas y volver a tocar un botón cada vez es lo
 * que hace que se deje de usar.
 */
async function laPuerta(pantalla, primera = '') {
  pantalla.innerHTML = `
    ${cabecera('Control de salida', 'Escaneá cada caja antes de que el camión arranque')}
    <main class="pagina-bro">
      <div id="ojo"></div>
      <label class="campo"><span>O escribí el número de la etiqueta</span>
        <input id="a-mano" placeholder="B-0001" autocomplete="off">
      </label>
      <div id="dicho" class="aviso" hidden></div>
      <div id="cuenta"></div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('bultos');
  const dicho = pantalla.querySelector('#dicho');
  const cuenta = pantalla.querySelector('#cuenta');

  const pasar = async (texto) => {
    const bultoId = deLaDireccion(texto);
    if (!bultoId) {
      avisar(dicho, `Eso no es una etiqueta de bulto: "${String(texto).slice(0, 40)}".`, 'malo');
      return;
    }
    try {
      const r = await marcarSalida(bultoId);
      navigator.vibrate?.(r.yaEstaba ? 30 : 60);
      if (r.yaEstaba) {
        avisar(dicho, `${bultoId} ya estaba escaneado. No pasa nada: seguí con las otras.`, '');
      } else {
        avisar(dicho, `${bultoId} salió.`, 'bien');
      }
      await mostrarLaCuenta(cuenta, r.pedidoId || null, r.pedidoId ? null : bultoId);
    } catch (e) {
      navigator.vibrate?.([60, 60, 60]);
      avisar(dicho, e.message, 'malo');
    }
  };

  pantalla.querySelector('#a-mano').addEventListener('keydown', async (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const v = ev.target.value.trim();
    ev.target.value = '';
    if (v) await pasar(v);
  });

  // La caja con la que se entró ya está escaneada: se cuenta ahora.
  if (primera) await pasar(primera);

  // La cámara se queda prendida: en la puerta se escanean cuatro seguidas, y
  // volver a tocar un botón cada vez es lo que hace que se deje de usar. No hay
  // nada que pedirle: sigue mirando sola, y además ignora la misma etiqueta dos
  // segundos, que es exactamente la caja que todavía está adelante del lente.
  let ojo = null;
  try {
    ojo = await mirarPorLaCamara(pantalla.querySelector('#ojo'), async ({ texto }) => {
      await pasar(texto);
    });
  } catch (e) {
    avisar(dicho, `${e.message} Escribí el número de la etiqueta.`, '');
  }
  // Al salir de la pantalla se apaga: una cámara olvidada se come la batería.
  const { alSalirDeAca } = await import('./terminal.js');
  alSalirDeAca(() => ojo?.apagar());
}

/** El QR lleva una dirección; el lector de pistola, el número pelado. */
function deLaDireccion(texto) {
  const t = String(texto || '').trim();
  const directo = t.match(/^B-\d{3,}$/i);
  if (directo) return t.toUpperCase();
  try {
    const u = new URL(t);
    const b = u.searchParams.get('b');
    if (b && /^B-\d{3,}$/i.test(b)) return b.toUpperCase();
  } catch { /* no era una dirección */ }
  return null;
}

/** Están los cuatro, o falta el 3. Eso es todo el control. */
async function mostrarLaCuenta(donde, pedidoId, bultoSuelto) {
  let id = pedidoId;
  if (bultoSuelto) {
    const { traerBulto } = await import('./bultos.js');
    id = (await traerBulto(bultoSuelto))?.pedidoId || null;
  }
  if (!id) { donde.innerHTML = ''; return; }

  const c = await comoVaLaSalida(id);
  const p = await traerPedido(id).catch(() => null);
  donde.innerHTML = `
    <div class="aviso ${c.estanTodos ? 'bien' : 'malo'}" style="margin-top:18px">
      <strong style="font-size:20px">
        ${c.estanTodos ? `Están los ${c.deCuantos}.` : `Salieron ${c.salieron} de ${c.deCuantos}.`}
      </strong>
      ${c.estanTodos ? '' : `<div style="margin-top:8px">Falta ${c.faltan.length === 1 ? 'el' : 'el'} ${c.faltan.join(', ')}.</div>`}
      ${p ? `<div class="al-pie" style="margin-top:8px">Pedido ${p.numero ?? id} · ${esc(p.nombreCliente || p.clienteId || '')}</div>` : ''}
    </div>`;
}

export { ESTADOS_DEL_BULTO };
