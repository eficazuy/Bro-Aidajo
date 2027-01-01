// LOS HUECOS DE PICKING, desde el tablero del encargado.
//
// Esta pantalla contesta una sola pregunta, y por eso es una pantalla y no una
// pestaña adentro de otra: ¿qué hueco se va a quedar vacío hoy?
//
// La lista se ordena por lo que está peor, no alfabéticamente. Un hueco en cero
// de un producto que sale todos los días es una preparación frenada dentro de
// un rato; uno al 80% no es nada. Ordenar por código de producto los mezcla y
// obliga a leerlos todos.

import { MODULOS } from './nube.js';
import { comoEstaElPicking, cuantoBajar, mandarLaReposicion, proponerLosMinimos, resumirElPicking } from './picking.js';
import { guardarProducto } from './maestros.js';
import { esc, numero, avisar, vacio, filtrar, mientrasCarga, preguntar, hoja } from './ui.js';

let lineas = [];
let filtro = 'bajos';

const FILTROS = [
  ['bajos', 'Hay que reponer'],
  ['sin-numeros', 'Sin números'],
  ['todos', 'Todos los huecos']
];

export async function pintarPicking(donde) {
  if (!MODULOS.picking) {
    donde.innerHTML = vacio('La reposición de picking no está habilitada en esta instalación.');
    return;
  }

  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Huecos de picking</h1>
        <p class="bajada">
          Los huecos de donde se prepara, y cuáles se están quedando sin mercadería.
          <strong>Nada se mueve solo</strong>: acá se ve qué falta y vos mandás la tarea, porque
          vos sabés si hay alguien libre y si el pasillo está ocupado.
        </p>
      </div>
      <span class="acciones-chicas">
        <button class="boton callado" id="proponer">Proponer los mínimos</button>
      </span>
    </div>
    <div id="resumen" class="ficha-cifras" style="margin:22px 0 0"></div>
    <div class="filtros" id="filtros" style="margin:18px 0 0">
      ${FILTROS.map(([id, t]) => `<button class="pildora" data-filtro="${id}" aria-pressed="${filtro === id}">${t}</button>`).join('')}
    </div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por producto o por hueco"></label>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <div id="lista" class="lista"></div>`;

  donde.querySelectorAll('[data-filtro]').forEach((b) => {
    b.onclick = () => {
      filtro = b.dataset.filtro;
      donde.querySelectorAll('[data-filtro]').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.filtro === filtro)));
      dibujar(donde, donde.querySelector('#buscar').value);
    };
  });
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);
  donde.querySelector('#proponer').onclick = () => verLosMinimos(donde);

  const yaCargo = mientrasCarga(donde);
  lineas = await comoEstaElPicking();
  yaCargo();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  if (!lineas.length) {
    resumen.innerHTML = '';
    lista.innerHTML = vacio(
      'Ningún producto tiene hueco de picking cargado. Se carga en la ficha del producto, en "Posición fija de picking": '
      + 'conviene empezar por los diez o quince que más se mueven, no por todos.'
    );
    return;
  }

  const r = resumirElPicking(lineas);
  resumen.innerHTML = `
    <div><span class="dato">${r.bajos}</span><span class="rotulo">hay que reponer</span></div>
    <div><span class="dato">${r.sinConQue}</span><span class="rotulo">sin nada arriba</span></div>
    <div><span class="dato">${r.pedidos}</span><span class="rotulo">ya tienen tarea</span></div>
    <div><span class="dato">${r.conHueco}</span><span class="rotulo">huecos en total</span></div>`;

  const delFiltro = filtro === 'todos' ? lineas
    : filtro === 'sin-numeros' ? lineas.filter((l) => l.minimo === null || l.maximo === null)
      : lineas.filter((l) => l.falta > 0);

  const vistos = filtrar(delFiltro, texto, ['sku', 'descripcion', 'hueco'])
    // Primero el que está peor: el que menos tiene respecto de lo que tendría
    // que tener. Un hueco en cero va arriba de uno que tiene la mitad, aunque
    // el de la mitad sea de un producto más caro.
    .sort((a, b) => comoDeMal(a) - comoDeMal(b));

  if (!vistos.length) {
    lista.innerHTML = vacio(texto
      ? 'No hay ningún hueco que diga eso.'
      : filtro === 'bajos'
        ? 'Todos los huecos están por encima del mínimo. No hay nada que bajar.'
        : 'No hay ninguno acá. Probá con otro filtro.');
    return;
  }

  lista.innerHTML = vistos.map((l) => renglon(l)).join('');

  lista.querySelectorAll('[data-mandar]').forEach((b) => {
    b.onclick = () => mandarla(donde, lineas.find((x) => llave(x) === b.dataset.mandar), b);
  });
}

const llave = (l) => `${l.sku}__${l.hueco}`;

/** Cuán mal está: 0 es vacío del todo, 1 es en el mínimo justo. */
function comoDeMal(l) {
  if (l.minimo === null || !l.minimo) return 9;
  return (l.hay || 0) / l.minimo;
}

function renglon(l) {
  const bajo = l.falta > 0;
  const cuanto = cuantoBajar(l);
  // La barra dice de un vistazo cuánto queda, que es más rápido de leer que
  // dos números. El ancho se calcula contra el máximo, que es el hueco lleno.
  const parte = l.maximo ? Math.min(100, Math.round(((l.hay || 0) / l.maximo) * 100)) : null;

  return `
    <div class="renglon${bajo ? '' : ' apagado'}">
      <span class="crece">
        <span class="nombre">
          ${esc(l.descripcion || l.sku)}
          <span class="etiqueta">${esc(l.hueco)}</span>
          ${l.yaPedido ? '<span class="etiqueta">ya tiene tarea</span>' : ''}
        </span>
        <div class="al-pie">
          ${l.minimo === null || l.maximo === null
            ? `Hay ${numero(l.hay)}. Falta decir cuánto tiene que haber.`
            : `Hay <strong>${numero(l.hay)}</strong> de ${numero(l.maximo)} · el mínimo es ${numero(l.minimo)}`}
          ${l.enLaReserva ? ` · arriba hay ${numero(l.enLaReserva)}` : ''}
        </div>
        ${parte !== null ? `
          <div class="cuanto-queda" role="img" aria-label="El hueco está al ${parte} por ciento">
            <span style="width:${parte}%"${bajo ? ' class="poco"' : ''}></span>
          </div>` : ''}
        ${l.porque ? `<div class="al-pie por-que-no">${esc(l.porque)}</div>` : ''}
        ${bajo && !l.porque && l.deDonde[0] ? `
          <div class="al-pie">
            Bajar ${numero(cuanto)} desde ${esc(l.deDonde[0].ubicacion)}${l.deDonde[0].vencimiento ? ` · vence ${esc(String(l.deDonde[0].vencimiento).slice(0, 10))}` : ''}
          </div>` : ''}
      </span>
      ${bajo && !l.porque && !l.yaPedido && cuanto > 0 ? `
        <span class="acciones-chicas">
          <button class="boton chico" data-mandar="${esc(llave(l))}">Mandar a reponer</button>
        </span>` : ''}
    </div>`;
}

/** Mandar la tarea dice el número y el lugar: el que la recibe va a hacer eso. */
async function mandarla(donde, l, boton) {
  if (!l) return;
  const cuanto = cuantoBajar(l);
  const de = l.deDonde[0];
  const vale = await preguntar(
    `Bajar ${numero(cuanto)} de ${l.descripcion || l.sku} desde ${de?.ubicacion || 'la reserva'} al hueco ${l.hueco}.`
    + ' La tarea la puede agarrar cualquiera, y se cierra sola cuando la mercadería llegue al hueco.',
    [{ valor: 'si', texto: `Mandar a bajar ${numero(cuanto)}` }]
  );
  if (vale !== 'si') return;
  boton.disabled = true;
  try {
    const { cuanto: mando } = await mandarLaReposicion(l);
    avisar(donde.querySelector('#dicho'), `Listo. Quedó la tarea de bajar ${numero(mando)} al hueco ${l.hueco}.`, 'bien');
    await pintarPicking(donde);
  } catch (e) {
    avisar(donde.querySelector('#dicho'), e.message, 'malo');
    boton.disabled = false;
  }
}

/**
 * LOS MÍNIMOS QUE LA PLATAFORMA PROPONE.
 *
 * Es una propuesta y se dice que lo es, con el número que la sostiene al lado:
 * cuánto salió en el mes. Quien la mira sabe cosas que el libro no —que hubo
 * una promoción, que viene temporada alta, que el producto se discontinúa—, así
 * que cada número se puede cambiar antes de guardar, y los que ya tienen número
 * cargado vienen destildados: lo que una persona decidió no se pisa sin que
 * ella lo diga.
 */
async function verLosMinimos(donde) {
  const cerrar = hoja(`
    <h2>Mínimos propuestos</h2>
    <p class="bajada">
      Mirando lo que salió en los últimos 30 días. Es un punto de partida, no una orden:
      cambiá lo que no cierre y tildá sólo lo que quieras guardar.
    </p>
    <div id="propuestas" class="lista">Mirando el libro…</div>
    <div id="dicho-hoja" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar-minimos" class="boton ancho" disabled>Guardar los tildados</button>
    <button id="cerrar-minimos" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`,
  { ancha: true });

  const tapa = document.querySelector('.hoja');
  tapa.querySelector('#cerrar-minimos').onclick = cerrar;

  let propuestas = [];
  try {
    propuestas = await proponerLosMinimos();
  } catch (e) {
    tapa.querySelector('#propuestas').innerHTML = vacio(`No se pudo mirar el libro: ${esc(e.message)}`);
    return;
  }

  const conVenta = propuestas.filter((p) => p.minimoPropuesto !== null);
  const caja = tapa.querySelector('#propuestas');

  if (!conVenta.length) {
    caja.innerHTML = vacio(
      'Ninguno de los productos con hueco tuvo salidas en los últimos 30 días, así que no hay nada que proponer. '
      + 'Los números los vas a tener que poner a mano en la ficha de cada producto.'
    );
    return;
  }

  caja.innerHTML = conVenta.map((p) => `
    <div class="renglon">
      <label class="tilde">
        <input type="checkbox" data-sku="${esc(p.sku)}" ${p.minimoDeAhora === null ? 'checked' : ''}>
        <span class="crece">
          <span class="nombre">${esc(p.descripcion || p.sku)} <span class="etiqueta">${esc(p.hueco)}</span></span>
          <div class="al-pie">
            Salieron ${numero(p.salioEnLosDias)} en 30 días · ${numero(p.porDia)} por día · bulto de ${numero(p.bulto)}
            ${p.minimoDeAhora !== null ? ` · hoy tiene ${numero(p.minimoDeAhora)}` : ''}
          </div>
        </span>
      </label>
      <span class="dos dos-angosto">
        <label class="campo"><span>Mínimo</span>
          <input inputmode="numeric" data-minimo="${esc(p.sku)}" value="${p.minimoPropuesto}">
        </label>
        <label class="campo"><span>Entra</span>
          <input inputmode="numeric" data-maximo="${esc(p.sku)}" value="${p.maximoPropuesto}">
        </label>
      </span>
    </div>`).join('');

  const guardar = tapa.querySelector('#guardar-minimos');
  guardar.disabled = false;
  guardar.onclick = async () => {
    const tildados = [...tapa.querySelectorAll('[data-sku]:checked')].map((c) => c.dataset.sku);
    if (!tildados.length) {
      avisar(tapa.querySelector('#dicho-hoja'), 'No tildaste ninguno.', 'malo');
      return;
    }
    guardar.disabled = true;
    let guardados = 0;
    const fallaron = [];
    for (const sku of tildados) {
      const minimo = Number(tapa.querySelector(`[data-minimo="${CSS.escape(sku)}"]`).value);
      const maximo = Number(tapa.querySelector(`[data-maximo="${CSS.escape(sku)}"]`).value);
      if (!Number.isFinite(minimo) || !Number.isFinite(maximo) || maximo < minimo) {
        fallaron.push(`${sku}: lo que entra no puede ser menos que el mínimo`);
        continue;
      }
      try {
        // Sólo estos dos campos: la ficha del producto se escribe con lo que la
        // llamada trae y nada más, que es la lección de la etapa 3.
        await guardarProducto({ sku, minimoEnPicking: minimo, maximoEnPicking: maximo }, { esAlta: false });
        guardados += 1;
      } catch (e) {
        fallaron.push(`${sku}: ${e.message}`);
      }
    }
    const caja2 = tapa.querySelector('#dicho-hoja');
    if (fallaron.length) {
      avisar(caja2, `Se guardaron ${guardados}. No se pudo con ${fallaron.length}: ${esc(fallaron[0])}`, 'malo');
      guardar.disabled = false;
      return;
    }
    cerrar();
    avisar(donde.querySelector('#dicho'), `Listo. Quedaron ${guardados} productos con su mínimo.`, 'bien');
    await pintarPicking(donde);
  };
}
