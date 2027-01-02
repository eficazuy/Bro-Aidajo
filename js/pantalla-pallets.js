// Los pallets, desde el tablero del admin.

import { leerCantidad, exigirCantidad } from './numeros.js';
import { MODULOS } from './nube.js';
import { listarProductos, listarUbicaciones, hayLugar } from './maestros.js';
import {
  armarPallet, listarPallets, traerPallet, loQueTiene, subirAlPallet, bajarDelPallet,
  ubicarPallet, desarmarPallet, cerrarPallet, abrirPallet, borrarPallet, cambiarTarima,
  direccionDePallet, TIPOS_DE_TARIMA
} from './pallets.js';
import { loteDe, SIN_LOTE } from './stock.js';
import { dibujar as dibujarQR } from './qr.js';
import { campoConLista, exigir, opcional, loQueEligio } from './elegir.js';
import { esc, numero, avisar, hoja, vacio, filtrar, mientrasCarga, hojaAlCostado } from './ui.js';

let pallets = [];
let productos = [];
let ubicaciones = [];
let verLiberados = false;

export async function pintarPallets(donde) {
  donde.innerHTML = `
    <div class="titulo-con-acciones">
      <div>
        <h1>Pallets</h1>
        <p class="bajada">
          Cada uno lleva su número, quién lo armó y cuándo. El número no se reusa: si P-0007 se
          desarma, el que sigue es el P-0008, porque la etiqueta vieja puede seguir pegada en una tarima.
        </p>
      </div>
      <div class="acciones">
        <button id="armar" class="boton" disabled>Armar un pallet</button>
        <button id="ver" class="boton callado" disabled>Ver los desarmados</button>
      </div>
    </div>
    <div id="resumen" class="tarjetas" style="margin:24px 0 22px"></div>
    <label class="buscador"><input id="buscar" placeholder="Buscá por número o posición"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#armar').onclick = () => armar(donde);
  donde.querySelector('#ver').onclick = () => { verLiberados = !verLiberados; pintarPallets(donde); };
  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);

  const yaCargo = mientrasCarga(donde);
  [pallets, productos, ubicaciones] = await Promise.all([
    listarPallets({ incluirLiberados: verLiberados }), listarProductos(), listarUbicaciones()
  ]);
  donde.querySelector('#ver').textContent = verLiberados ? 'Esconder los desarmados' : 'Ver los desarmados';
  yaCargo();
  dibujar(donde, '');
}

const DICEN = { abierto: 'Abierto, se le puede cargar', cerrado: 'Cerrado, estiba terminada', liberado: 'Desarmado' };

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  const resumen = donde.querySelector('#resumen');

  if (!pallets.length) {
    resumen.innerHTML = '';
    lista.innerHTML = vacio(verLiberados
      ? 'No hay ningún pallet, ni armado ni desarmado.'
      : 'Todavía no hay pallets armados. El primero va a ser el P-0001.');
    return;
  }

  const enPie = pallets.filter((p) => p.estado !== 'liberado');
  resumen.innerHTML = [
    ['En pie', enPie.length],
    ['Abiertos', enPie.filter((p) => p.estado === 'abierto').length],
    ['Unidades arriba', enPie.reduce((a, b) => a + (b.unidades || 0), 0)]
  ].map(([t, n]) => `<div class="tarjeta cifra"><span class="dato">${numero(n)}</span><span class="rotulo">${t}</span></div>`).join('');

  const vistos = filtrar(pallets, texto, ['palletId', 'ubicacion']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay ningún pallet que diga eso.'); return; }

  lista.innerHTML = vistos.map((p) => `
    <button class="renglon tocable" data-pallet="${esc(p.palletId)}">
      <span class="numero ${p.estado === 'abierto' ? 'propio' : ''}">${esc(String(p.numero ?? '').padStart(2, '0'))}</span>
      <span class="crece">
        <span class="nombre">${esc(p.palletId)}${p.ubicacion ? ` · ${esc(p.ubicacion)}` : ''}</span>
        <div class="al-pie">
          ${esc(DICEN[p.estado] || p.estado)} · ${numero(p.unidades || 0)} unidades
          ${p.armadoPor?.nombre ? ` · lo armó ${esc(p.armadoPor.nombre)}` : ''}
          ${p.desarmadoPor?.nombre ? ` · lo desarmó ${esc(p.desarmadoPor.nombre)}` : ''}
        </div>
      </span>
    </button>`).join('');

  lista.querySelectorAll('[data-pallet]').forEach((b) => {
    b.onclick = () => verPallet(b.dataset.pallet, donde);
  });
}

// -------------------------------------------------------------------- armar
/**
 * ARMAR UN PALLET ES PONERLE ALGO ARRIBA.
 *
 * La versión anterior preguntaba "dónde lo estás armando", que es la pregunta
 * equivocada: al que dirige la operación le importa dónde queda el pallet, no
 * en qué baldosa se armó. Y lo dejaba guardar vacío, así que la lista se
 * llenaba de tarimas fantasma que nadie se animaba a borrar.
 *
 * Ahora es una sola ventana: dónde queda y qué le subís. Lo primero que se
 * carga entra en el mismo acto, y si de verdad es una tarima vacía esperando,
 * se dice en una línea y se arma igual.
 */
function armar(donde) {
  // La lista ofrece TODAS las posiciones, no sólo las que tienen lugar.
  // Esconder las llenas parece prolijo y es peor: el que busca 03-12-B-02 y no
  // la encuentra no se entera de que está llena, se entera de que la
  // plataforma no la conoce. Que esté llena lo dice la regla, con el número.
  const posiciones = ubicaciones.map((u) => ({
    valor: u.codigo,
    dice: `${u.zona || ''} ${hayLugar(u) ? `${u.capacidadPallets - (u.ocupados || 0)} libre(s)` : 'sin lugar'}`.trim()
  }));
  const tapa = hojaAlCostado(donde, `
    <h2>Armar un pallet</h2>
    <p class="bajada">
      Dónde queda y qué le ponés arriba, en una sola ventana. Si todavía no sabés qué le va,
      armalo vacío y cargale después.
    </p>
    ${campoConLista({ id: 'ubicacion', rotulo: 'Dónde queda', ayuda: 'MUELLE 1',
      opciones: posiciones })}
    <label class="campo"><span>Tarima</span>
      <select id="tarima"><option value="">No lo anotamos</option>${TIPOS_DE_TARIMA.map((t) => `<option>${t}</option>`).join('')}</select>
    </label>

    <h3 style="margin:26px 0 4px;font-size:17px">Lo primero que le subís</h3>
    <p class="al-margen" style="margin:0 0 14px">Opcional. Lo que sigue se carga desde el pallet, de a uno.</p>
    ${campoConLista({ id: 'sku', rotulo: 'Producto', ayuda: 'Escribí el nombre o el código',
      opciones: productos.filter((x) => x.activo !== false).map((x) => ({ valor: x.sku, dice: x.descripcion })) })}
    <div class="dos">
      <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal"></label>
      <label class="campo"><span>De qué</span><select id="presentacion"></select></label>
    </div>
    ${MODULOS.lotes ? `<div class="dos">
      <label class="campo"><span>Lote</span><input id="lote"></label>
      <label class="campo"><span>Vencimiento</span><input id="vencimiento" type="date"></label>
    </div>` : ''}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Armarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const v = (id) => tapa.querySelector(`#${id}`)?.value?.trim() ?? '';
  const elegido = () => productos.find((x) => x.sku === loQueEligio(tapa.querySelector('#sku')).valor);
  const refrescar = () => {
    const x = elegido();
    const lista = x?.presentaciones?.length ? x.presentaciones : [{ nombre: 'Unidad', unidades: 1, esBase: true }];
    tapa.querySelector('#presentacion').innerHTML = lista
      .map((y, i) => `<option value="${i}">${esc(y.nombre)}${y.unidades && !y.esBase ? ` (${y.unidades})` : ''}</option>`).join('');
    tapa.querySelector('#guardar').textContent = x ? 'Armarlo y subirle eso' : 'Armarlo vacío';
  };
  tapa.querySelector('#sku').oninput = refrescar;
  refrescar();

  tapa.querySelector('#cerrar').onclick = () => tapa.remove();
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const x = elegido();
      // Un pallet se puede armar VACÍO, así que la cantidad se exige sólo si
      // hay algo que subirle. Exigirla siempre dejaba al encargado sin poder
      // armar una tarima vacía, con un aviso que no venía al caso.
      const bultos = v('cantidad').trim() ? exigirCantidad(v('cantidad'), 'UN') : 0;
      // Si eligió producto pero no puso cuántos, se dice ANTES de crear el
      // pallet: si no, queda armado y el aviso parece de otra cosa.
      if (x && !bultos) throw new Error(`¿Cuántos ${esc(x.descripcion)} le subís?`);
      if (!x && v('sku')) throw new Error('Ese producto no está en la lista. Borrá el campo si querés armarlo vacío.');

      const nuevo = await armarPallet({
        ubicacion: exigir(tapa.querySelector('#ubicacion'), 'dónde queda el pallet'),
        tipoTarima: tapa.querySelector('#tarima').value || null
      });
      if (x) {
        const pres = x.presentaciones?.[Number(tapa.querySelector('#presentacion').value || 0)] || { nombre: 'Unidad', unidades: 1 };
        await subirAlPallet({
          palletId: nuevo.palletId,
          sku: x.sku,
          cantidad: bultos * (pres.unidades || 1),
          bultos,
          presentacion: pres.nombre,
          loteId: loteDe({ sku: x.sku, lote: v('lote'), vencimiento: v('vencimiento') }),
          vencimiento: v('vencimiento') || null,
          desde: null
        });
      }
      tapa.remove();
      await pintarPallets(donde);
      verPallet(nuevo.palletId, donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// ---------------------------------------------------------- ver un pallet
async function verPallet(palletId, donde) {
  const p = await traerPallet(palletId);
  const lineas = await loQueTiene(palletId);
  // El contador de la ficha sale de las líneas que tiene arriba, no del campo
  // guardado: ajustar o preparar no lo actualizaban y quedaba mintiendo.
  p.unidades = lineas.reduce((a2, e) => a2 + (e.cantidad || 0), 0);
  const describir = (sku) => productos.find((x) => x.sku === sku)?.descripcion || sku;
  // Hora de 24, que es como se habla en un depósito, y además así no queda
  // "12:29 a. m.." con dos puntos al final de la frase.
  const fecha = (t) => (t?.toDate
    ? t.toDate().toLocaleString('es-UY', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    : '—');

  const tapa = hojaAlCostado(donde, `
    <h2>${esc(palletId)}</h2>
    <p class="bajada">
      ${esc(DICEN[p.estado] || p.estado)}${p.ubicacion ? ` en <strong>${esc(p.ubicacion)}</strong>` : ''}.
      Lo armó ${esc(p.armadoPor?.nombre || 'alguien')} el ${esc(fecha(p.armadoEl))}.
      ${p.desarmadoEl ? `Lo desarmó ${esc(p.desarmadoPor?.nombre || 'alguien')} el ${esc(fecha(p.desarmadoEl))}.` : ''}
    </p>

    <div class="lista" style="margin-bottom:20px">
      ${lineas.length ? lineas.map((e) => `
        <div class="renglon">
          <span class="numero">${numero(e.cantidad)}</span>
          <span class="crece">
            <span class="nombre">${esc(describir(e.sku))}</span>
            <div class="al-pie">${esc(e.sku)}${MODULOS.lotes && e.loteId !== SIN_LOTE ? ` · lote ${esc(String(e.loteId).split('__').pop())}` : ''}</div>
          </span>
          ${p.estado !== 'liberado' ? `<button class="boton callado" data-bajar="${esc(e.llave)}">Bajar</button>` : ''}
        </div>`).join('') : vacio('Todavía no tiene nada arriba.')}
    </div>

    ${p.estado !== 'liberado' ? `
      <label class="campo"><span>Tarima</span>
        <select id="tarima">
          <option value="">No lo anotamos</option>
          ${TIPOS_DE_TARIMA.map((t) => `<option ${p.tipoTarima === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </label>
      <button id="subir" class="boton ancho">Subirle mercadería</button>
      <div class="acciones-chicas">
        <button id="mover" class="boton callado">Moverlo</button>
        <button id="etiqueta" class="boton callado">Etiqueta</button>
        <button id="estado" class="boton callado">${p.estado === 'abierto' ? 'Cerrarlo' : 'Abrirlo'}</button>
        ${lineas.length
          ? '<button id="desarmar" class="boton callado">Desarmarlo</button>'
          : '<button id="borrar" class="boton callado peligro">Borrarlo</button>'}
      </div>` : ''}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="cerrarhoja" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`, { ancha: true });

  const rehacer = async () => { tapa.remove(); await pintarPallets(donde); verPallet(palletId, donde); };
  const fallar = (e) => avisar(tapa.querySelector('#dicho'), e.message, 'malo');

  tapa.querySelector('#cerrarhoja').onclick = () => tapa.remove();
  tapa.querySelector('#subir')?.addEventListener('click', () => { tapa.remove(); subir(p, donde); });
  tapa.querySelector('#mover')?.addEventListener('click', () => { tapa.remove(); mover(p, donde); });
  tapa.querySelector('#etiqueta')?.addEventListener('click', () => verEtiqueta(p));
  tapa.querySelector('#estado')?.addEventListener('click', async () => {
    try {
      await (p.estado === 'abierto' ? cerrarPallet(palletId) : abrirPallet(palletId));
      await rehacer();
    } catch (e) { fallar(e); }
  });
  tapa.querySelector('#desarmar')?.addEventListener('click', () => { tapa.remove(); desarmar(p, donde); });
  // La tarima se corrige ahí mismo: es un dato que se anotó mal, no un hecho
  // del depósito que haya que firmar.
  tapa.querySelector('#tarima')?.addEventListener('change', async (e) => {
    try {
      await cambiarTarima(palletId, e.target.value);
      avisar(tapa.querySelector('#dicho'), 'Tarima guardada.', '');
    } catch (x) { fallar(x); }
  });
  tapa.querySelector('#borrar')?.addEventListener('click', async () => {
    try {
      await borrarPallet(palletId);
      tapa.remove();
      await pintarPallets(donde);
    } catch (x) { fallar(x); }
  });
  tapa.querySelectorAll('[data-bajar]').forEach((b) => {
    b.onclick = () => { tapa.remove(); bajar(p, lineas.find((x) => x.llave === b.dataset.bajar), donde); };
  });
}

// -------------------------------------------------------------- subir algo
function subir(p, donde) {
  const tapa = hojaAlCostado(donde, `
    <h2>Subir a ${esc(p.palletId)}</h2>
    <p class="bajada">Lo que subas queda en el pallet y se mueve con él. Si ya estaba en una posición, decí de cuál sale.</p>
    ${campoConLista({ id: 'sku', rotulo: 'Producto', ayuda: 'SKU o parte del nombre',
      opciones: productos.filter((x) => x.activo !== false).map((x) => ({ valor: x.sku, dice: x.descripcion })) })}
    <div class="dos">
      <label class="campo"><span>Cuántos</span><input id="cantidad" inputmode="decimal"></label>
      <label class="campo"><span>De qué</span><select id="presentacion"></select></label>
    </div>
    ${campoConLista({ id: 'desde', rotulo: 'De qué posición sale', ayuda: 'Vacío si recién entra al depósito',
      opciones: ubicaciones.map((u) => ({ valor: u.codigo, dice: u.zona || '' })) })}
    ${MODULOS.lotes ? `<div class="dos">
      <label class="campo"><span>Lote</span><input id="lote"></label>
      <label class="campo"><span>Vencimiento</span><input id="vencimiento" type="date"></label>
    </div>` : ''}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Subirlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  const v = (id) => tapa.querySelector(`#${id}`)?.value?.trim() ?? '';
  const elegido = () => productos.find((x) => x.sku === loQueEligio(tapa.querySelector('#sku')).valor);
  const refrescar = () => {
    const x = elegido();
    const lista = x?.presentaciones?.length ? x.presentaciones : [{ nombre: 'Unidad', unidades: 1, esBase: true }];
    tapa.querySelector('#presentacion').innerHTML = lista
      .map((y, i) => `<option value="${i}">${esc(y.nombre)}${y.unidades && !y.esBase ? ` (${y.unidades})` : ''}</option>`).join('');
  };
  tapa.querySelector('#sku').oninput = refrescar;
  refrescar();

  // Cancelar devuelve al pallet, no a la lista: el que entró a mirar un pallet
  // y se arrepintió de una acción sigue queriendo ver ese pallet.
  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); verPallet(p.palletId, donde); };
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const x = elegido();
      if (!x) throw new Error('Ese producto no está en el maestro.');
      const pres = x.presentaciones?.[Number(tapa.querySelector('#presentacion').value || 0)] || { nombre: 'Unidad', unidades: 1 };
      const bultos = exigirCantidad(v('cantidad'), 'UN');
      if (!bultos) throw new Error('¿Cuántos subís?');
      const desde = opcional(tapa.querySelector('#desde'));

      await subirAlPallet({
        palletId: p.palletId,
        sku: x.sku,
        cantidad: bultos * (pres.unidades || 1),
        bultos,
        presentacion: pres.nombre,
        loteId: loteDe({ sku: x.sku, lote: v('lote'), vencimiento: v('vencimiento') }),
        vencimiento: v('vencimiento') || null,
        desde: desde ? { ubicacion: desde } : null
      });
      tapa.remove();
      await pintarPallets(donde);
      verPallet(p.palletId, donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// ------------------------------------------------------- bajar una línea
function bajar(p, linea, donde) {
  const tapa = hojaAlCostado(donde, `
    <h2>Bajar de ${esc(p.palletId)}</h2>
    <p class="bajada">${numero(linea.cantidad)} de ${esc(linea.sku)}. Podés bajar una parte: el resto queda arriba.</p>
    <label class="campo"><span>Cuántos bajás</span><input id="cantidad" inputmode="decimal" value="${linea.cantidad}"></label>
    ${campoConLista({ id: 'hacia', rotulo: 'A qué posición', valor: p.ubicacion || '',
      opciones: ubicaciones.map((u) => ({ valor: u.codigo, dice: u.zona || '' })) })}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Bajarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  // Cancelar devuelve al pallet, no a la lista: el que entró a mirar un pallet
  // y se arrepintió de una acción sigue queriendo ver ese pallet.
  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); verPallet(p.palletId, donde); };
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const cantidad = exigirCantidad(tapa.querySelector('#cantidad').value, 'UN');
      if (!cantidad || cantidad > linea.cantidad) throw new Error(`Arriba hay ${linea.cantidad}: no se puede bajar más que eso.`);
      const hacia = exigir(tapa.querySelector('#hacia'), 'a qué posición va');
      if (!ubicaciones.some((u) => u.codigo === hacia)) throw new Error(`La posición ${hacia} no existe.`);
      await bajarDelPallet({ palletId: p.palletId, sku: linea.sku, cantidad, loteId: linea.loteId, vencimiento: linea.vencimiento ?? null, hacia });
      tapa.remove();
      await pintarPallets(donde);
      verPallet(p.palletId, donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// ------------------------------------------------------------ mover entero
function mover(p, donde) {
  const tapa = hojaAlCostado(donde, `
    <h2>Mover ${esc(p.palletId)}</h2>
    <p class="bajada">Se mueve entero, con todo lo que tiene arriba, y cada cosa queda anotada en el libro.</p>
    ${campoConLista({ id: 'ubicacion', rotulo: 'A qué posición',
      opciones: ubicaciones.filter((u) => u.codigo !== p.ubicacion).map((u) => ({
        valor: u.codigo,
        dice: `${u.zona || ''} ${hayLugar(u) ? `${u.capacidadPallets - (u.ocupados || 0)} libre(s)` : 'sin lugar'}`.trim()
      })) })}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Moverlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  // Cancelar devuelve al pallet, no a la lista: el que entró a mirar un pallet
  // y se arrepintió de una acción sigue queriendo ver ese pallet.
  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); verPallet(p.palletId, donde); };
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      await ubicarPallet({ palletId: p.palletId, ubicacion: exigir(tapa.querySelector('#ubicacion'), 'a qué posición lo movés') });
      tapa.remove();
      await pintarPallets(donde);
      verPallet(p.palletId, donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// --------------------------------------------------------------- desarmar
function desarmar(p, donde) {
  const tapa = hojaAlCostado(donde, `
    <h2>Desarmar ${esc(p.palletId)}</h2>
    <p class="bajada">
      Todo lo que tiene arriba baja a una posición y la tarima queda libre. El pallet no se borra:
      si la etiqueta aparece pegada en una tarima dentro de seis meses, tiene que poder contestar qué fue de ella.
    </p>
    ${campoConLista({ id: 'hacia', rotulo: 'A qué posición baja', valor: p.ubicacion || '',
      opciones: ubicaciones.map((u) => ({ valor: u.codigo, dice: u.zona || '' })) })}
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="guardar" class="boton ancho">Desarmarlo</button>
    <button id="cerrar" class="boton callado ancho" style="margin-top:10px">Cancelar</button>`, { ancha: true });

  // Cancelar devuelve al pallet, no a la lista: el que entró a mirar un pallet
  // y se arrepintió de una acción sigue queriendo ver ese pallet.
  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); verPallet(p.palletId, donde); };
  tapa.querySelector('#guardar').onclick = async () => {
    const b = tapa.querySelector('#guardar');
    b.disabled = true;
    try {
      const hacia = exigir(tapa.querySelector('#hacia'), 'a qué posición va');
      if (!ubicaciones.some((u) => u.codigo === hacia)) throw new Error(`La posición ${hacia} no existe.`);
      await desarmarPallet({ palletId: p.palletId, hacia });
      tapa.remove();
      await pintarPallets(donde);
    } catch (e) {
      avisar(tapa.querySelector('#dicho'), e.message, 'malo');
      b.disabled = false;
    }
  };
}

// --------------------------------------------------------------- etiqueta
/**
 * La etiqueta se imprime y se pega en la tarima. El QR lleva al terminal con
 * ese pallet abierto, así el Bro lo escanea y ya está parado en lo suyo.
 * El número va grande arriba de todo, porque a tres metros de altura el QR no
 * se escanea: se lee el número.
 */
function verEtiqueta(p) {
  const tapa = hoja(`
    <div class="qr-hoja etiqueta">
      <h2 style="font-size:46px;letter-spacing:-.03em">${esc(p.palletId)}</h2>
      <div class="qr-marco"><canvas id="lienzo"></canvas></div>
      <p class="al-margen" style="margin-top:14px">${esc(p.ubicacion || 'sin ubicar')}</p>
    </div>
    <button id="imprimir" class="boton ancho" style="margin-top:22px">Imprimirla</button>
    <button id="cerrar-etiqueta" class="boton callado ancho" style="margin-top:10px">Cerrar</button>`);
  dibujarQR(tapa.querySelector('#lienzo'), direccionDePallet(p.palletId), { escala: 7, margen: 4 });
  // Id propio: la etiqueta se abre ARRIBA de la hoja del pallet, que también
  // tiene un "Cerrar", y dos botones con el mismo nombre es un botón que no se
  // sabe cuál cierra.
  tapa.querySelector('#cerrar-etiqueta').onclick = () => tapa.remove();
  tapa.querySelector('#imprimir').onclick = () => window.print();
}
