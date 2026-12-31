// Elegir un producto o una posición escribiendo, con la lista a mano.
//
// Se usa un <datalist> y no una lista desplegable propia: la escribe el
// navegador, anda con el teclado del celular, filtra sola y no hay que
// mantenerla. Con cuatro mil productos, una lista desplegable es inusable; un
// campo donde se escriben tres letras, no.

import { esc } from './ui.js';

let cuenta = 0;

/**
 * @param opciones [{ valor, dice }]  valor es lo que queda; dice es lo que se lee.
 */
export function campoConLista({ rotulo, opciones, valor = '', ayuda = '', id = '' }) {
  const lista = `lista-${++cuenta}`;
  return `
    <label class="campo">
      <span>${esc(rotulo)}</span>
      <input ${id ? `id="${id}"` : ''} list="${lista}" value="${esc(valor)}" placeholder="${esc(ayuda)}" autocomplete="off">
      <datalist id="${lista}">
        ${opciones.map((o) => `<option value="${esc(o.valor)}">${esc(o.dice || '')}</option>`).join('')}
      </datalist>
    </label>`;
}

/** Lo que el usuario escribió puede venir como "CER-473" o como "CER-473 — Cerveza". */
export function soloElValor(texto) {
  return String(texto || '').split('—')[0].trim().toUpperCase();
}
