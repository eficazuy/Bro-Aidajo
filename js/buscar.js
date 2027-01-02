// EL BUSCADOR CENTRAL. Una sola puerta: lo mismo da que el texto venga de la
// cámara, de una pistola o de los dedos del Bro.
//
// Por qué una sola puerta y no un buscador por pantalla: en el depósito no se
// sabe de antemano qué se tiene en la mano. Se apunta la cámara a lo que haya
// y la plataforma contesta qué es. Pedirle al Bro que primero elija "buscar un
// producto" o "buscar una posición" es pedirle que sepa la respuesta antes de
// preguntar.
//
// El orden en que se prueba NO es caprichoso: va de lo que no se puede
// confundir a lo que sí. Una etiqueta nuestra dice exactamente qué es; un
// código de barras tiene un solo dueño en la base; un SKU es exacto; recién al
// final se busca por parecido.

import { db, EMPRESA, doc, getDoc } from './nube.js';
import { dueñoDelCodigo, limpiarCodigo } from './maestros.js';

/** Lo que una etiqueta nuestra trae adentro, venga como URL o pelado. */
export function leerEtiqueta(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    const p = u.searchParams.get('p');
    if (p) return { que: 'pallet', id: p };
    const ubi = u.searchParams.get('u');
    if (ubi) return { que: 'ubicacion', id: ubi };
    const q = u.searchParams.get('q');
    if (q) return { que: 'alta', id: q };
    return null;
  } catch {
    // No era una dirección: puede ser el número de un pallet escrito a mano.
    if (/^P-\d{3,}$/i.test(t)) return { que: 'pallet', id: t.toUpperCase() };
    return null;
  }
}

// SIN SEÑAL ESTO TIENE QUE SEGUIR CONTESTANDO. Un documento que el teléfono
// nunca leyó no está en su cache, y entonces Firestore no devuelve "no existe":
// devuelve un error. Para el buscador eso es lo mismo que no encontrarlo, y el
// Bro está parado en un pasillo sin señal, que es justo donde más busca.
const traer = async (coleccion, id) => {
  if (!id) return null;
  try {
    const d = await getDoc(doc(db, 'empresas', EMPRESA.id, coleccion, String(id)));
    return d.exists() ? { id: d.id, ...d.data() } : null;
  } catch {
    return null;
  }
};

const dueñoSiSePuede = async (codigo) => {
  try { return await dueñoDelCodigo(codigo); } catch { return null; }
};

/**
 * Resuelve un texto a una sola cosa, o a una lista de candidatos.
 *
 * @returns { que: 'pallet'|'ubicacion'|'producto'|'varios'|'nada', ... }
 */
export async function resolver(texto, { productos = [], ubicaciones = [] } = {}) {
  const t = String(texto || '').trim();
  if (!t) return { que: 'nada', texto: t };

  // 1. Una etiqueta nuestra: dice qué es, no hay nada que adivinar.
  const etiqueta = leerEtiqueta(t);
  if (etiqueta?.que === 'pallet') {
    const p = await traer('pallets', etiqueta.id);
    return p ? { que: 'pallet', pallet: p } : { que: 'nada', texto: t, porque: `No existe el pallet ${etiqueta.id}. Puede ser una etiqueta vieja de un pallet que se desarmó.` };
  }
  if (etiqueta?.que === 'ubicacion') {
    const u = ubicaciones.find((x) => x.codigo === etiqueta.id) || await traer('ubicaciones', etiqueta.id);
    return u ? { que: 'ubicacion', ubicacion: u } : { que: 'nada', texto: t, porque: `No existe la posición ${etiqueta.id}.` };
  }
  if (etiqueta?.que === 'alta') {
    return { que: 'nada', texto: t, porque: 'Ese QR es el del alta de un Bro, no el de una posición ni el de un pallet.' };
  }

  // 2. Un SKU o un código de posición escrito tal cual. Va ANTES del código de
  //    barras a propósito: es igual de exacto y se contesta con lo que ya está
  //    en el teléfono, sin pedirle nada a la red. En el pasillo del fondo esa
  //    es la diferencia entre contestar y no contestar.
  const sku = productos.find((x) => x.sku.toLowerCase() === t.toLowerCase());
  if (sku) return { que: 'producto', producto: sku };
  const ubi = ubicaciones.find((x) => x.codigo.toLowerCase() === t.toLowerCase());
  if (ubi) return { que: 'ubicacion', ubicacion: ubi };

  // 3. Un código de barras: en la base tiene un solo dueño, así que es una
  //    sola lectura y no se puede confundir con otra cosa.
  const limpio = limpiarCodigo(t);
  const dueño = await dueñoSiSePuede(limpio);
  if (dueño?.tipo === 'producto') {
    const p = productos.find((x) => x.sku === dueño.ref) || await traer('productos', dueño.ref);
    if (p) return { que: 'producto', producto: p, porDondeVino: { codigo: limpio, unidades: dueño.unidades ?? null } };
  }
  if (dueño?.tipo === 'ubicacion') {
    const u = ubicaciones.find((x) => x.codigo === dueño.ref) || await traer('ubicaciones', dueño.ref);
    if (u) return { que: 'ubicacion', ubicacion: u };
  }

  // 4. Recién ahora, por parecido, y se devuelven todos: elige el Bro, que es
  //    el que tiene la caja en la mano.
  const pedazo = t.toLowerCase();
  const candidatos = [
    ...productos.filter((x) => `${x.sku} ${x.descripcion}`.toLowerCase().includes(pedazo))
      .map((x) => ({ que: 'producto', id: x.sku, titulo: x.descripcion, abajo: x.sku, producto: x })),
    ...ubicaciones.filter((x) => `${x.codigo} ${x.zona || ''}`.toLowerCase().includes(pedazo))
      .map((x) => ({ que: 'ubicacion', id: x.codigo, titulo: x.codigo, abajo: x.zona || 'Posición', ubicacion: x }))
  ].slice(0, 30);

  if (candidatos.length === 1) {
    const uno = candidatos[0];
    return uno.que === 'producto' ? { que: 'producto', producto: uno.producto } : { que: 'ubicacion', ubicacion: uno.ubicacion };
  }
  if (candidatos.length) return { que: 'varios', candidatos, texto: t };
  return { que: 'nada', texto: t, porque: `No encontré nada que diga "${t}".` };
}

/** La dirección que lleva la etiqueta de una posición. */
export function direccionDeUbicacion(codigo) {
  return new URL(`terminal.html?u=${encodeURIComponent(codigo)}`, location.href).href;
}
