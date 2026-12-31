// Contar inventario, desde el celular.
//
// Un inventario se cuenta caminando, con el celular en una mano y el estante
// adelante. Por eso esta pantalla se ordena POR POSICIÓN y no por producto:
// nadie recorre el depósito en orden alfabético de SKU.
//
// Dos cosas que no se mueven de acá:
// - A CIEGAS: no se muestra lo que el sistema dice hasta que se escribe lo
//   contado. Si ves el número, contás hasta el número.
// - LO QUE APARECIÓ TAMBIÉN SE CUENTA. Un conteo que sólo recorre lo que el
//   sistema dice que hay nunca encuentra la mercadería que está de más, y esa
//   es la mitad del valor de caminar el depósito.

import {
  ALCANCES, listarConteos, traerConteo, lineasDelConteo, contarLinea,
  sumarLoQueAparecio, cerrarConteo, resumir
} from './conteos.js';
import { listarProductos } from './maestros.js';
import { esc, numero, avisar, hoja, vacio } from './ui.js';
import { ir } from './terminal.js';

/**
 * Cuántas son. El conteo guarda `lineas` como un número, pero un documento
 * viejo, importado o escrito a mano puede traer el arreglo entero: ahí la
 * resta daba NaN y el Bro veía "0 de NaN contadas" en la cara. Un dato raro
 * se muestra como se pueda, nunca como NaN.
 */
const cuantas = (x) => (Array.isArray(x) ? x.length : Number(x) || 0);

let productos = [];
const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;

export async function pintarConteos(pantalla, { arg, yo }) {
  if (!productos.length) productos = await listarProductos();
  if (arg) {
    const [id, posicion] = arg.split('|');
    return posicion ? verPosicion(pantalla, id, decodeURIComponent(posicion), yo) : verConteo(pantalla, id, yo);
  }

  const mios = await listarConteos({ paraBro: yo?.numeroBro ?? null });

  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>Inventarios</strong><span class="al-pie">Lo que hay para contar</span></span>
    </header>
    <main class="pagina-bro">
      <div class="lista">
        ${mios.length ? mios.map((c) => `
          <button class="renglon tocable" data-conteo="${esc(c.conteoId)}">
            <span class="numero propio">${numero(cuantas(c.lineas) - cuantas(c.contadas))}</span>
            <span class="crece"><span class="nombre">${esc(c.alcanceValor || ALCANCES[c.alcance] || c.alcance)}</span>
              <div class="al-pie">${numero(cuantas(c.contadas))} de ${numero(cuantas(c.lineas))} contadas${c.estado === 'pausado' ? ' · pausado' : ''}</div></span>
          </button>`).join('') : vacio('No hay ningún inventario para contar. Cuando el encargado abra uno, te aparece acá.')}
      </div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('turno');
  pantalla.querySelectorAll('[data-conteo]').forEach((b) => {
    b.onclick = () => ir(`conteos/${encodeURIComponent(b.dataset.conteo)}`);
  });
}

/** El conteo, agrupado por posición: así es como se camina el depósito. */
async function verConteo(pantalla, id, yo) {
  const c = await traerConteo(id);
  const ls = await lineasDelConteo(id, { paraContar: true });
  const r = resumir(ls);

  const porPosicion = new Map();
  for (const l of ls) {
    const x = porPosicion.get(l.ubicacion) || { ubicacion: l.ubicacion, lineas: [], faltan: 0 };
    x.lineas.push(l);
    if (l.contado === null || l.contado === undefined) x.faltan++;
    porPosicion.set(l.ubicacion, x);
  }
  const posiciones = [...porPosicion.values()].sort((a, b) => a.ubicacion.localeCompare(b.ubicacion));

  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>${esc(ALCANCES[c.alcance] || c.alcance)}</strong>
        <span class="al-pie">${numero(r.contadas)} de ${numero(r.lineas)} contadas</span></span>
    </header>
    <main class="pagina-bro">
      <div class="lista">
        ${posiciones.length ? posiciones.map((p) => `
          <button class="renglon tocable" data-posicion="${esc(p.ubicacion)}">
            <span class="numero ${p.faltan ? 'propio' : ''}">${p.faltan ? numero(p.faltan) : '✓'}</span>
            <span class="crece"><span class="nombre">${esc(p.ubicacion)}</span>
              <div class="al-pie">${p.faltan ? `faltan ${numero(p.faltan)} de ${numero(p.lineas.length)}` : 'contada entera'}</div></span>
          </button>`).join('') : vacio('Este inventario no tiene líneas.')}
      </div>
      ${c.estado === 'abierto' || c.estado === 'pausado'
        ? `<button id="terminar" class="boton ancho" style="margin-top:18px">Terminar de contar</button>` : ''}
      <div id="dicho" class="aviso" style="margin-top:14px" hidden></div>
    </main>`;

  pantalla.querySelector('#volver').onclick = () => ir('conteos');
  pantalla.querySelectorAll('[data-posicion]').forEach((b) => {
    b.onclick = () => ir(`conteos/${encodeURIComponent(id)}|${encodeURIComponent(b.dataset.posicion)}`);
  });
  pantalla.querySelector('#terminar')?.addEventListener('click', async () => {
    try {
      const fin = await cerrarConteo(id);
      avisar(pantalla.querySelector('#dicho'),
        fin.faltantes.length + fin.sobrantes.length
          ? `Listo. Quedaron ${fin.faltantes.length + fin.sobrantes.length} diferencias anotadas para que las mire el encargado.`
          : 'Listo, dio todo justo.',
        fin.faltantes.length + fin.sobrantes.length ? 'malo' : '');
      setTimeout(() => ir('conteos'), 1600);
    } catch (e) {
      avisar(pantalla.querySelector('#dicho'), e.message, 'malo');
    }
  });
}

/** Una posición, con todo lo que tiene que haber adentro. */
async function verPosicion(pantalla, id, ubicacion, yo) {
  const ls = (await lineasDelConteo(id, { paraContar: true })).filter((l) => l.ubicacion === ubicacion);

  pantalla.innerHTML = `
    <header class="barra-bro">
      <button id="volver" class="boton callado chico">Volver</button>
      <span class="crece"><strong>${esc(ubicacion)}</strong>
        <span class="al-pie">Contá lo que ves, no lo que esperás</span></span>
    </header>
    <main class="pagina-bro">
      <div class="lista">
        ${ls.map((l) => {
          const contada = l.contado !== null && l.contado !== undefined;
          return `
          <button class="renglon tocable" data-linea="${esc(l.lineaId)}">
            <span class="numero ${contada ? (l.diferencia === 0 ? '' : 'cuidado') : 'propio'}">${contada ? numero(l.contado) : '·'}</span>
            <span class="crece"><span class="nombre">${esc(describir(l.sku))}</span>
              <div class="al-pie">
                ${esc(l.sku)}${l.loteId && l.loteId !== 'SIN-LOTE' ? ` · lote ${esc(l.loteId)}` : ''}
                ${l.palletId && l.palletId !== 'SIN-PALLET' ? ` · ${esc(l.palletId)}` : ''}
                ${contada
                  ? (l.diferencia === 0 ? ' · dio justo' : ` · <strong>${l.diferencia > 0 ? 'sobran' : 'faltan'} ${numero(Math.abs(l.diferencia))}</strong>`)
                  : ' · tocá para contar'}
              </div></span>
          </button>`;
        }).join('')}
      </div>
      <button id="aparecio" class="boton callado ancho" style="margin-top:18px">Acá hay algo que no está en la lista</button>
      <div id="dicho" class="aviso" style="margin-top:14px" hidden></div>
    </main>`;

  const volver = () => ir(`conteos/${encodeURIComponent(id)}`);
  pantalla.querySelector('#volver').onclick = volver;
  pantalla.querySelectorAll('[data-linea]').forEach((b) => {
    b.onclick = () => contar(pantalla, id, ubicacion, ls.find((x) => x.lineaId === b.dataset.linea));
  });
  pantalla.querySelector('#aparecio').onclick = () => aparecio(pantalla, id, ubicacion);
}

function contar(pantalla, id, ubicacion, l) {
  if (!l) return;
  const yaSeVe = l.esperado !== undefined && l.esperado !== null;
  const tapa = hoja(`
    <h2>${esc(describir(l.sku))}</h2>
    <p class="bajada">
      ${esc(l.sku)}${l.loteId && l.loteId !== 'SIN-LOTE' ? ` · lote ${esc(l.loteId)}` : ''} · ${esc(ubicacion)}.
      ${yaSeVe ? `El sistema dice ${numero(l.esperado)}.` : 'Contá lo que ves. El número del sistema aparece recién cuando guardes.'}
    </p>
    <label class="campo"><span>Cuántos hay</span>
      <input id="cantidad" inputmode="decimal" enterkeyhint="done" autofocus>
    </label>
    <label class="campo"><span>Algo para avisar</span><input id="observacion" placeholder="Caja rota, etiqueta ilegible"></label>
    <div id="dicho-hoja" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Guardarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const volver = () => { tapa.remove(); ir(`conteos/${encodeURIComponent(id)}|${encodeURIComponent(ubicacion)}`); };
  tapa.querySelector('#cerrar').onclick = volver;

  let yaPidioRecuento = false;
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const fin = await contarLinea(id, l.lineaId, {
        contado: tapa.querySelector('#cantidad').value,
        observacion: tapa.querySelector('#observacion').value.trim() || null,
        recontada: yaPidioRecuento
      });
      if (fin.pedirRecuento && !yaPidioRecuento) {
        yaPidioRecuento = true;
        navigator.vibrate?.([40, 60, 40]);
        avisar(tapa.querySelector('#dicho-hoja'), 'Quedó guardado. Contalo una vez más, por favor, y escribí de nuevo lo que te dé.', 'malo');
        tapa.querySelector('#cantidad').value = '';
        tapa.querySelector('#cantidad').focus();
        b.disabled = false;
        b.textContent = 'Guardar el recuento';
        return;
      }
      volver();
    } catch (e) {
      avisar(tapa.querySelector('#dicho-hoja'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

/** Mercadería que está en el estante y no está en la lista. */
function aparecio(pantalla, id, ubicacion) {
  const tapa = hoja(`
    <h2>Algo que no está en la lista</h2>
    <p class="bajada">
      En ${esc(ubicacion)}. Esto es lo que un inventario encuentra y una pantalla no:
      lo que falta se nota el día que se va a buscar, lo que sobra no se nota nunca.
    </p>
    <label class="campo"><span>Qué producto</span>
      <input id="sku" list="productos-aparecidos" placeholder="SKU o código" autofocus autocomplete="off">
      <datalist id="productos-aparecidos">
        ${productos.map((p) => `<option value="${esc(p.sku)}">${esc(p.descripcion || '')}</option>`).join('')}
      </datalist>
    </label>
    <label class="campo"><span>Cuántos hay</span><input id="cantidad" inputmode="decimal"></label>
    <div id="dicho-hoja" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Sumarlo al conteo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      await sumarLoQueAparecio(id, {
        ubicacion,
        sku: tapa.querySelector('#sku').value.trim(),
        contado: tapa.querySelector('#cantidad').value
      });
      tapa.remove();
      ir(`conteos/${encodeURIComponent(id)}|${encodeURIComponent(ubicacion)}`);
    } catch (e) {
      avisar(tapa.querySelector('#dicho-hoja'), e.message, 'malo');
      b.disabled = false;
    }
  };
}
