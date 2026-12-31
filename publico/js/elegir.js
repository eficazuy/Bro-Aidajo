// Elegir un producto o una posición escribiendo, con la lista a mano.
//
// Se usa un <datalist> y no una lista desplegable propia: la escribe el
// navegador, anda con el teclado del celular, filtra sola y no hay que
// mantenerla. Con cuatro mil productos, una lista desplegable es inusable; un
// campo donde se escriben tres letras, no.

import { esc } from './ui.js';

let cuenta = 0;

// Lo que ofrece cada lista, guardado por el id del datalist. Sirve para
// resolver lo que la persona escribió contra lo que la lista ofrecía, que es
// la única manera de aceptar el nombre del producto y no sólo su código.
const ofrecido = new Map();

/**
 * @param opciones [{ valor, dice }]  valor es lo que queda; dice es lo que se lee.
 */
export function campoConLista({ rotulo, opciones, valor = '', ayuda = '', id = '' }) {
  const lista = `lista-${++cuenta}`;
  ofrecido.set(lista, opciones);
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

/**
 * QUÉ ELIGIÓ, DE VERDAD.
 *
 * Nadie se acuerda del SKU. El encargado escribe "cerveza" y espera que la
 * plataforma entienda, porque el nombre del producto es lo que tiene en la
 * cabeza y el código es un invento del sistema. La versión anterior comparaba
 * contra el código y nada más, así que escribir el nombre terminaba en "ese
 * producto no está en el maestro" con el producto ahí mismo en la lista: es el
 * tipo de error que hace sentir que la plataforma está rota.
 *
 * Busca, en orden: el código exacto, el código adentro de "CÓDIGO — nombre", y
 * por último el nombre. Si el nombre alcanza para uno solo, ése es; si
 * alcanza para varios, no adivina y lo dice, porque elegir por su cuenta entre
 * dos productos parecidos es peor que preguntar.
 */
export function loQueEligio(entrada) {
  const texto = String(entrada?.value || '').trim();
  if (!texto) return { valor: null, porque: null };
  const opciones = ofrecido.get(entrada.getAttribute('list')) || [];
  const limpio = texto.toUpperCase();
  const corto = soloElValor(texto);

  const exacto = opciones.find((o) => String(o.valor).toUpperCase() === limpio)
    || opciones.find((o) => String(o.valor).toUpperCase() === corto);
  if (exacto) return { valor: exacto.valor, porque: null };

  const porNombre = opciones.filter((o) => String(o.dice || '').toUpperCase().includes(limpio));
  if (porNombre.length === 1) return { valor: porNombre[0].valor, porque: null };
  if (porNombre.length > 1) {
    return { valor: null, porque: `"${texto}" puede ser ${porNombre.length} cosas distintas (${porNombre.slice(0, 3).map((o) => o.valor).join(', ')}…). Elegí una de la lista.` };
  }
  // Sin lista cargada (un campo libre) vale lo que se escribió: hay campos
  // donde la lista es una ayuda y no un corral.
  if (!opciones.length) return { valor: corto, porque: null };
  return { valor: null, porque: `No encuentro "${texto}" en la lista.` };
}

/** El campo tiene que traer algo de la lista, y si no se entiende se dice por qué. */
export function exigir(entrada, queEs) {
  const r = loQueEligio(entrada);
  if (r.porque) throw new Error(r.porque);
  if (!r.valor) throw new Error(`Elegí ${queEs}.`);
  return r.valor;
}

/** El campo puede ir vacío; si trae algo, tiene que entenderse. */
export function opcional(entrada) {
  const r = loQueEligio(entrada);
  if (r.porque) throw new Error(r.porque);
  return r.valor || null;
}
