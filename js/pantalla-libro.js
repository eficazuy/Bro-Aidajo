// El libro. Lo que pasó, quién lo hizo y cuándo.
//
// Es la pantalla que convierte un número en una explicación: el stock es el
// saldo de esto, así que cualquier cifra rara se termina de entender acá.

import { libro, TIPOS, SIN_LOTE } from './stock.js';
import { listarProductos } from './maestros.js';
import { MODULOS } from './nube.js';
import { esc, numero, vacio, filtrar } from './ui.js';

let movimientos = [];
let productos = [];

export async function pintarLibro(donde) {
  donde.innerHTML = `
    <h1>El libro</h1>
    <p class="bajada">
      Se escribe una vez y no se toca nunca más, ni el admin. Si el stock y el libro alguna vez no
      coinciden, manda el libro.
    </p>
    <label class="buscador"><input id="buscar" placeholder="Buscá por producto, posición o quién lo hizo"></label>
    <div id="lista" class="lista"></div>`;

  donde.querySelector('#buscar').oninput = (e) => dibujar(donde, e.target.value);
  [movimientos, productos] = await Promise.all([libro({ cuantos: 120 }), listarProductos()]);
  dibujar(donde, '');
}

const cuando = (t) => {
  // Un movimiento recién hecho todavía no tiene la hora del servidor: el
  // teléfono lo guardó y la hora la pone el servidor al recibirlo.
  if (!t?.toDate) return 'recién, todavía sin confirmar';
  const d = t.toDate();
  return d.toLocaleString('es-UY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
};

function dibujar(donde, texto) {
  const lista = donde.querySelector('#lista');
  if (!movimientos.length) {
    lista.innerHTML = vacio('El libro está vacío: todavía no se movió nada.');
    return;
  }
  const conNombre = movimientos.map((m) => ({
    ...m,
    descripcion: productos.find((p) => p.sku === m.sku)?.descripcion || m.sku,
    quienDice: m.quien?.nombre || (m.quien?.numeroBro ? `Bro ${m.quien.numeroBro}` : 'alguien'),
    dondeDice: [m.desde?.ubicacion, m.hacia?.ubicacion].filter(Boolean).join(' → ')
  }));

  const vistos = filtrar(conNombre, texto, ['sku', 'descripcion', 'dondeDice', 'quienDice', 'motivo']);
  if (!vistos.length) { lista.innerHTML = vacio('No hay movimientos que digan eso.'); return; }

  lista.innerHTML = vistos.map((m) => `
    <div class="renglon">
      <span class="numero ${m.tipo === 'ajuste' ? 'cuidado' : ''}">${numero(m.cantidad)}</span>
      <span class="crece">
        <span class="nombre">${esc(TIPOS[m.tipo]?.dice || m.tipo)} · ${esc(m.descripcion)}</span>
        <div class="al-pie">
          ${m.dondeDice ? `${esc(m.dondeDice)} · ` : ''}${esc(m.quienDice)} · ${esc(cuando(m.cuando))}${
            m.motivo ? ` · <strong>${esc(m.motivo)}</strong>` : ''}${
            MODULOS.lotes && m.loteId && m.loteId !== SIN_LOTE ? ` · lote ${esc(String(m.loteId).split('__').pop())}` : ''}
        </div>
      </span>
    </div>`).join('');
}
