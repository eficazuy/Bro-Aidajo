// Los inventarios, desde el tablero del admin.
//
// Son tres actos, y el orden importa: se abre el conteo sobre un alcance, el
// piso cuenta, y recién después se resuelven las diferencias de a una. El
// ajuste nunca es automático: contar es averiguar, ajustar es decidir que la
// empresa se come la diferencia.

import { listarProductos, listarUbicaciones } from './maestros.js';
import { listarMiembros } from './equipo.js';
import {
  ALCANCES, ESTADOS, abrirConteo, listarConteos, traerConteo, lineasDelConteo,
  cerrarConteo, cancelarConteo, pausarConteo, ajustarLinea, ajustarTodo, pedirRecuentoDe,
  queEntraEnElAlcance, resumir, descongelar, queEstaCongelado
} from './conteos.js';
import { leerCSV, adivinarColumnas, enFilas, armarCSV, bajarCSV } from './planilla.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado } from './ui.js';

let conteos = [];
let productos = [];
let ubicaciones = [];
let miembros = [];

const fecha = (t) => (t?.toDate
  ? t.toDate().toLocaleString('es-UY', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  : '—');
const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;

export async function pintarConteos(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Inventarios</h1>
        <p class="bajada">
          Contar es averiguar; ajustar es decidir. El piso cuenta desde el celular y vos
          resolvés las diferencias de a una: una que no se recontó, o una que alguien movió
          después de contarla, <strong>no se ajusta</strong>.
        </p>
      </div>
      <div class="acciones">
        <!-- Nace apagado: sin las zonas y los productos cargados, la hoja de
             "qué se cuenta" se abriría vacía y parecería que no hay nada. -->
        <button id="nuevo" class="boton" disabled>Empezar un inventario</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por alcance o por número"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#nuevo').onclick = () => nuevoConteo(donde);
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  [conteos, productos, ubicaciones, miembros] = await Promise.all([
    listarConteos(), listarProductos(), listarUbicaciones(), listarMiembros()
  ]);
  donde.querySelector('#nuevo').disabled = false;
  yaCargo();
  dibujar(donde, '');
}

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  if (!conteos.length) {
    resumen.innerHTML = '';
    lista.innerHTML = vacio('Todavía no se contó nada. Un inventario de las posiciones que más se mueven, una vez por semana, evita el inventario general de fin de año.');
    return;
  }

  resumen.innerHTML = [
    ['Contando ahora', conteos.filter((c) => c.estado === 'abierto').length],
    ['Esperando tu visto bueno', conteos.filter((c) => c.estado === 'cerrado').length],
    ['Cerrados', conteos.filter((c) => c.estado === 'ajustado').length]
  ].map(([t, n], i) => `<div class="tarjeta cifra"><span class="dato${i === 1 && n ? ' cuidado' : ''}">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  const plano = conteos.map((c) => ({ ...c, dice: ALCANCES[c.alcance] || c.alcance }));
  const vistos = filtrar(plano, texto, ['dice', 'conteoId', 'alcance']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay ningún inventario que diga eso.'); return; }

  lista.innerHTML = vistos.map((c) => `
    <button class="renglon tocable" data-conteo="${esc(c.conteoId)}">
      <span class="numero ${c.estado === 'cerrado' ? 'cuidado' : (c.estado === 'ajustado' ? '' : 'propio')}">${numero(c.contadas ?? 0)}</span>
      <span class="crece">
        <span class="nombre">${esc(ALCANCES[c.alcance] || c.alcance)}${c.alcanceRef?.length ? ` · ${esc(c.alcanceRef.slice(0, 3).join(', '))}${c.alcanceRef.length > 3 ? '…' : ''}` : ''}</span>
        <div class="al-pie">
          ${esc(ESTADOS[c.estado] || c.estado)} · ${numero(c.contadas ?? 0)} de ${numero(c.lineas ?? 0)} líneas
          ${c.modo === 'ciego' ? ' · a ciegas' : ''}
          · empezó ${esc(fecha(c.iniciadoEl))}
        </div>
      </span>
    </button>`).join('');

  lista.querySelectorAll('[data-conteo]').forEach((b) => {
    b.onclick = () => verConteo(b.dataset.conteo, donde);
  });
}

// ------------------------------------------------------------------- abrir
function nuevoConteo(donde) {
  const bros = miembros.filter((m) => m.rol === 'bro' && m.activo !== false);
  const zonas = [...new Set(ubicaciones.map((u) => u.zona).filter(Boolean))].sort();

  const tapa = hoja(`
    <h2>Empezar un inventario</h2>
    <p class="bajada">
      Elegí qué se cuenta. Contar poco y seguido encuentra más que contar todo una vez al año,
      porque la diferencia aparece cuando todavía se sabe de dónde salió.
    </p>
    <label class="campo"><span>Qué se cuenta</span>
      <select id="alcance">${Object.entries(ALCANCES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
    </label>

    <div id="elegir-zona" class="campo" hidden>
      <span>Qué zonas</span>
      <div class="tildes">${zonas.map((z) => `<label class="tilde"><input type="checkbox" value="${esc(z)}"> ${esc(z)}</label>`).join('') || '<p class="al-margen">No hay zonas cargadas.</p>'}</div>
    </div>

    <label id="elegir-ubicaciones" class="campo" hidden><span>Qué posiciones</span>
      <textarea id="ubis" rows="3" placeholder="Una por línea: 03-12-B-01"></textarea>
    </label>

    <label id="elegir-productos" class="campo" hidden><span>Qué productos</span>
      <textarea id="skus" rows="3" placeholder="Un SKU por línea"></textarea>
    </label>

    <div id="elegir-listado" class="campo" hidden>
      <span>El listado</span>
      <input id="archivo" type="file" accept=".csv,text/csv">
      <p class="al-margen" style="margin-top:8px">Un CSV con una columna de SKU. Es el mismo que exporta Excel.</p>
    </div>

    <div id="elegir-abc" class="campo" hidden>
      <span>Qué clase</span>
      <div class="tildes">
        <label class="tilde"><input type="checkbox" value="A" checked> A · los que más se mueven</label>
        <label class="tilde"><input type="checkbox" value="B"> B</label>
        <label class="tilde"><input type="checkbox" value="C"> C · los que duermen</label>
      </div>
    </div>

    <div class="dos">
      <label class="campo"><span>Cómo se cuenta</span>
        <select id="modo">
          <option value="ciego">A ciegas, sin ver lo que el sistema dice</option>
          <option value="abierto">Mostrando lo que el sistema dice</option>
        </select>
      </label>
      <label class="campo"><span>Quién cuenta</span>
        <select id="bro"><option value="">El que esté libre</option>
          ${bros.map((m) => `<option value="${esc(String(m.numeroBro))}">Bro ${esc(String(m.numeroBro))} · ${esc(m.nombre || '')}</option>`).join('')}
        </select>
      </label>
    </div>
    <label class="tilde" style="margin-top:6px">
      <input type="checkbox" id="frenar">
      Frenar los movimientos en esas posiciones mientras se cuenta
    </label>
    <p class="al-margen" style="margin:8px 0 0">
      No hace falta: si alguien mueve algo mientras se cuenta, la plataforma lo ve y no ajusta
      esa línea sin recontarla. Frenar es para cuando preferís contar con el depósito quieto.
    </p>
    <div id="cuantas" class="aviso" style="margin:14px 0" hidden></div>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Empezarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const sel = tapa.querySelector('#alcance');
  let delListado = [];

  const mostrar = () => {
    for (const k of ['zona', 'ubicaciones', 'productos', 'listado', 'abc']) {
      tapa.querySelector(`#elegir-${k}`).hidden = sel.value !== k;
    }
    contar();
  };
  sel.onchange = mostrar;

  const loElegido = () => {
    if (sel.value === 'zona') return [...tapa.querySelectorAll('#elegir-zona input:checked')].map((i) => i.value);
    if (sel.value === 'abc') return [...tapa.querySelectorAll('#elegir-abc input:checked')].map((i) => i.value);
    if (sel.value === 'ubicaciones') return tapa.querySelector('#ubis').value.split('\n').map((t) => t.trim()).filter(Boolean);
    if (sel.value === 'productos') return tapa.querySelector('#skus').value.split('\n').map((t) => t.trim()).filter(Boolean);
    if (sel.value === 'listado') return delListado;
    return [];
  };

  /**
   * Antes de empezar se dice cuántas líneas son: contar 900 no es lo mismo
   * que 12.
   *
   * Cada cuenta lleva su número de turno y la que vuelve tarde se tira. Sin
   * eso, el que toca rápido se queda mirando el resultado de la elección
   * anterior, y abre un inventario creyendo que son doce líneas.
   */
  let turno = 0;
  const contar = async () => {
    const aviso = tapa.querySelector('#cuantas');
    const mio = ++turno;
    avisar(aviso, 'Viendo cuántas líneas son…');
    try {
      const dentro = await queEntraEnElAlcance({ alcance: sel.value, alcanceRef: loElegido() });
      if (mio !== turno) return;
      const posiciones = new Set(dentro.map((e) => e.ubicacion)).size;
      avisar(aviso, dentro.length
        ? `Son ${dentro.length} líneas en ${posiciones} ${posiciones === 1 ? 'posición' : 'posiciones'}. Una línea es un producto y un lote en una posición.`
        : 'Con eso no entra ninguna línea: fijate el alcance.');
    } catch (e) {
      if (mio === turno) avisar(aviso, e.message);
    }
  };
  tapa.addEventListener('change', contar);
  tapa.addEventListener('input', () => { clearTimeout(contar.t); contar.t = setTimeout(contar, 400); });

  tapa.querySelector('#archivo').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const filas = leerCSV(await f.text());
    const mapa = adivinarColumnas(filas[0] || [], [{ campo: 'sku', palabras: ['sku', 'codigo', 'código', 'articulo', 'artículo', 'item'] }]);
    delListado = enFilas(filas, mapa).map((x) => String(x.sku || '').trim()).filter(Boolean);
    avisar(tapa.querySelector('#dicho'), `Del listado entendí ${delListado.length} ${delListado.length === 1 ? 'producto' : 'productos'}.`);
    contar();
  };

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const bro = tapa.querySelector('#bro').value;
      const { conteoId } = await abrirConteo({
        alcance: sel.value,
        alcanceRef: loElegido(),
        modo: tapa.querySelector('#modo').value,
        asignadoA: bro ? [Number(bro)] : [],
        frenar: tapa.querySelector('#frenar').checked
      });
      tapa.remove();
      conteos = await listarConteos();
      dibujar(donde, '');
      verConteo(conteoId, donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
  mostrar();
}

// -------------------------------------------------------------------- ver
async function verConteo(id, donde) {
  const c = await traerConteo(id);
  const ls = await lineasDelConteo(id);
  const freno = await queEstaCongelado();
  const frenoVivo = freno?.conteoId === id;
  const r = resumir(ls);
  const conDiferencia = ls.filter((l) => l.diferencia !== 0 && l.contado !== null && l.contado !== undefined);

  // El título dice QUÉ se contó, no de qué clase es el alcance: el encargado
  // que abre tres inventarios en la semana los distingue por la zona, no por
  // la palabra "zona".
  const tapa = hojaAlCostado(donde, `
    <h2>${esc(c.alcanceRef?.length ? c.alcanceRef.join(', ') : (ALCANCES[c.alcance] || c.alcance))}</h2>
    <p class="bajada">
      ${esc(ALCANCES[c.alcance] || c.alcance)} · ${esc(ESTADOS[c.estado] || c.estado)} · ${numero(r.contadas)} de ${numero(r.lineas)} líneas contadas ·
      empezó ${esc(fecha(c.iniciadoEl))} ${c.iniciadoPor?.nombre ? `· lo abrió ${esc(c.iniciadoPor.nombre)}` : ''}
    </p>
    ${frenoVivo ? `<div class="aviso cuidado" id="avisofreno">
      El depósito está frenado en esas posiciones: nadie puede mover nada de ahí hasta que
      termine el conteo. <button id="soltar" class="boton callado chico" style="margin-left:8px">Soltarlo ya</button>
    </div>` : ''}

    <div class="tarjetas" style="margin:18px 0">
      <div class="tarjeta cifra"><span class="dato">${numero(r.exactas)}</span><span class="rotulo">Dieron justo</span></div>
      <div class="tarjeta cifra"><span class="dato${r.faltantes.length ? ' cuidado' : ''}">${numero(r.faltantes.length)}</span><span class="rotulo">Faltan</span></div>
      <div class="tarjeta cifra"><span class="dato${r.sobrantes.length ? ' cuidado' : ''}">${numero(r.sobrantes.length)}</span><span class="rotulo">Sobran</span></div>
      <div class="tarjeta cifra"><span class="dato">${numero(r.unidadesEnJuego)}</span><span class="rotulo">Unidades en juego</span></div>
    </div>

    ${r.aparecidas.length ? `<div class="aviso" style="margin-bottom:14px">
      Aparecieron ${numero(r.aparecidas.length)} ${r.aparecidas.length === 1 ? 'línea' : 'líneas'} de mercadería que el sistema no tenía en esa posición.
      Eso es lo que un inventario encuentra y una pantalla no.</div>` : ''}

    <div class="lista" id="lineas">
      ${ls.length ? ls.map((l) => renglon(l)).join('') : vacio('Este conteo no tiene líneas.')}
    </div>

    <div id="dicho" class="aviso" style="margin:16px 0" hidden></div>
    <div class="acciones" style="margin-top:16px">
      ${c.estado === 'abierto' || c.estado === 'pausado'
        ? `<button id="pausar" class="boton callado">${c.estado === 'pausado' ? 'Reanudarlo' : 'Pausarlo'}</button>
           <button id="cerrarconteo" class="boton">Terminar de contar</button>`
        : ''}
      ${c.estado === 'cerrado' && conDiferencia.some((l) => !l.ajustada)
        ? '<button id="ajustar" class="boton">Ajustar el stock con lo contado</button>' : ''}
      <button id="bajar" class="boton callado">Bajar el informe</button>
      ${c.estado !== 'ajustado' && c.estado !== 'cancelado'
        ? '<button id="cancelarconteo" class="boton callado peligro">Cancelar el inventario</button>' : ''}
      <button id="cerrar-conteo" class="boton callado">Cerrar</button>
    </div>`, { ancha: true });

  tapa.querySelector('#cerrar-conteo').onclick = () => tapa.remove();
  // Cancelar un inventario que no se va a hacer: suelta el depósito si estaba
  // frenado, que es la mitad del problema que tenía quedarse sin salida.
  tapa.querySelector('#cancelarconteo')?.addEventListener('click', async () => {
    const dicho = tapa.querySelector('#dicho');
    avisar(dicho, 'Se cancela este inventario. Lo contado hasta ahora queda anotado pero no se ajusta nada, y si el depósito estaba frenado se suelta.', '');
    dicho.innerHTML += '<div style="margin-top:12px"><button id="va" class="boton">Cancelarlo</button></div>';
    dicho.querySelector('#va').onclick = async () => {
      try {
        await cancelarConteo(id);
        tapa.remove();
        conteos = await listarConteos();
        dibujar(donde, '');
      } catch (e) { avisar(dicho, e.message, 'malo'); }
    };
  });

  const refrescar = async () => { tapa.remove(); conteos = await listarConteos(); dibujar(donde, ''); verConteo(id, donde); };

  tapa.querySelector('#soltar')?.addEventListener('click', async () => {
    await descongelar(id);
    avisar(tapa.querySelector('#dicho'), 'Listo, el depósito se puede mover otra vez. El conteo sigue abierto.');
    tapa.querySelector('#avisofreno').hidden = true;
  });

  tapa.querySelector('#pausar')?.addEventListener('click', async () => {
    await pausarConteo(id, c.estado !== 'pausado');
    refrescar();
  });

  tapa.querySelector('#cerrarconteo')?.addEventListener('click', async () => {
    try {
      await cerrarConteo(id);
      refrescar();
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
    }
  });

  tapa.querySelector('#ajustar')?.addEventListener('click', async () => {
    const b = tapa.querySelector('#ajustar');
    b.disabled = true;
    const fin = await ajustarTodo(id);
    if (!fin.quedaron.length) {
      avisar(tapa.querySelector('#dicho'), `Listo: se ajustaron ${fin.hechas} ${fin.hechas === 1 ? 'línea' : 'líneas'} y quedó firmado en el libro.`);
      setTimeout(refrescar, 1200);
      return;
    }
    avisar(tapa.querySelector('#dicho'),
      `Se ajustaron ${fin.hechas}. Quedaron ${fin.quedaron.length} sin ajustar: ${fin.quedaron.slice(0, 2).map((q) => `${q.linea.ubicacion} ${q.linea.sku} (${q.porque})`).join(' · ')}${fin.quedaron.length > 2 ? '…' : ''}`,
      'malo');
    b.disabled = false;
  });

  tapa.querySelector('#bajar').onclick = () => {
    bajarCSV(`inventario-${id}.csv`, armarCSV(
      ['posicion', 'pallet', 'sku', 'descripcion', 'lote', 'esperado', 'contado', 'diferencia', 'recontada', 'aparecida', 'ajustada', 'conto', 'cuando'],
      ls.map((l) => ({
        posicion: l.ubicacion,
        pallet: l.palletId,
        sku: l.sku,
        descripcion: describir(l.sku),
        lote: l.loteId,
        esperado: l.esperado ?? l.esperadoAlAbrir ?? '',
        contado: l.contado ?? '',
        diferencia: l.diferencia ?? '',
        recontada: l.recontada ? 'sí' : '',
        aparecida: l.aparecida ? 'sí' : '',
        ajustada: l.ajustada ? 'sí' : '',
        conto: l.contadoPor?.nombre || '',
        cuando: fecha(l.contadoEl)
      }))
    ));
  };

  tapa.querySelectorAll('[data-linea]').forEach((b) => {
    b.onclick = async () => {
      const l = ls.find((x) => x.lineaId === b.dataset.linea);
      if (!l) return;
      if (l.diferencia === 0 || l.contado === null || l.contado === undefined) return;
      resolver(tapa, id, l, refrescar);
    };
  });

  function renglon(l) {
    const contada = l.contado !== null && l.contado !== undefined;
    const dif = l.diferencia;
    return `
      <button class="renglon ${contada && dif !== 0 ? 'tocable' : ''}" data-linea="${esc(l.lineaId)}">
        <span class="numero ${!contada ? 'propio' : (dif === 0 ? '' : 'cuidado')}">${contada ? numero(l.contado) : '·'}</span>
        <span class="crece">
          <span class="nombre">${esc(describir(l.sku))}</span>
          <div class="al-pie">
            ${esc(l.ubicacion)}${l.palletId && l.palletId !== 'SIN-PALLET' ? ` · ${esc(l.palletId)}` : ''}
            ${l.loteId && l.loteId !== 'SIN-LOTE' ? ` · lote ${esc(l.loteId)}` : ''}
            ${contada
              ? (dif === 0
                ? ' · dio justo'
                : ` · el sistema decía ${numero(l.esperado)}, <strong>${dif > 0 ? 'sobran' : 'faltan'} ${numero(Math.abs(dif))}</strong>`)
              : ' · sin contar'}
            ${l.aparecida ? ' · apareció contando' : ''}
            ${l.recontada ? ' · recontada' : ''}
            ${l.ajustada ? ' · <strong>ajustada</strong>' : ''}
            ${l.movida ? ' · <strong>se movió después de contarla</strong>' : ''}
            ${l.deApertura ? ' · contada sin señal, comparada contra la foto de apertura' : ''}
          </div>
        </span>
      </button>`;
  }
}

/** Una diferencia, de a una: ajustarla o mandarla a contar de nuevo. */
function resolver(padre, id, l, refrescar) {
  const tapa = hoja(`
    <h2>${esc(describir(l.sku))}</h2>
    <p class="bajada">
      ${esc(l.ubicacion)} · el sistema decía ${numero(l.esperado)} y contaron ${numero(l.contado)}
      ${l.contadoPor?.nombre ? ` · contó ${esc(l.contadoPor.nombre)}` : ''} ${l.recontada ? '· ya lo recontaron' : ''}
    </p>
    ${l.recontada ? '' : '<div class="aviso malo">Esta diferencia todavía no se recontó. La mitad de las diferencias de un inventario son de contar, no de stock.</div>'}
    ${l.observacion ? `<div class="aviso" style="margin-top:12px">Anotaron: ${esc(l.observacion)}</div>` : ''}
    <div id="dicho-linea" class="aviso" style="margin:14px 0" hidden></div>
    <button id="ajustarla" class="boton ancho">${l.diferencia > 0 ? `Dar de alta ${numero(l.diferencia)} que sobraban` : `Dar de baja ${numero(Math.abs(l.diferencia))} que faltaban`}</button>
    <button id="recontar" class="boton callado ancho" style="margin-top:10px">Que la cuenten de nuevo</button>
    <button id="dejarla" class="boton callado ancho" style="margin-top:10px">Dejarla como está</button>`);

  tapa.querySelector('#dejarla').onclick = () => tapa.remove();
  tapa.querySelector('#recontar').onclick = async () => {
    await pedirRecuentoDe(id, l.lineaId);
    tapa.remove();
    refrescar();
  };
  tapa.querySelector('#ajustarla').onclick = async () => {
    const b = tapa.querySelector('#ajustarla');
    b.disabled = true;
    try {
      await ajustarLinea(id, l.lineaId);
      tapa.remove();
      refrescar();
    } catch (e) {
      avisar(tapa.querySelector('#dicho-linea'), e.message, 'malo');
      b.disabled = false;
    }
  };
}
