// El maestro de clientes: a quién se le vende.
//
// Es chico y vive sólo si el módulo de pedidos está prendido. Lo único que
// tiene de particular, y que casi todos los sistemas chicos se olvidan:
// UN CLIENTE ENTREGA EN MÁS DE UN LADO. La casa central, la sucursal, el
// depósito, la obra. Si el cliente tiene una sola dirección, el día que pida
// "mandámelo a la otra sucursal" alguien lo escribe en el campo de
// observaciones y el camión termina donde no era.

import {
  db, EMPRESA,
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, orderBy, limit, serverTimestamp
} from './nube.js';
import { sinBarras } from './maestros.js';

const cuales = () => collection(db, 'empresas', EMPRESA.id, 'clientes');
const cual = (id) => doc(db, 'empresas', EMPRESA.id, 'clientes', id);

/** El id lo pone el cliente, como el SKU: así su propio código entra tal cual. */
export const limpiarId = (t) => String(t || '').trim().toUpperCase().replace(/\s+/g, '-');

export function revisarCliente(c) {
  // La barra parte el nombre del documento en carpetas: el cliente se guardaría
  // donde después ninguna pantalla lo busca.
  const id = sinBarras(limpiarId(c.clienteId), 'El código de un cliente');
  if (!id) throw new Error('Falta el código del cliente.');
  if (!String(c.nombre || '').trim()) throw new Error('Falta el nombre.');
  if (!(c.direcciones || []).length) {
    throw new Error('Falta la dirección de entrega. Un cliente sin dirección es un pedido que después nadie sabe a dónde mandar.');
  }
  return id;
}

export async function guardarCliente(c, { esAlta }) {
  const id = revisarCliente(c);
  const ref = cual(id);
  const ya = await getDoc(ref);
  if (esAlta && ya.exists()) throw new Error(`Ya hay un cliente con el código ${id}: "${ya.data().nombre}".`);
  if (!esAlta && !ya.exists()) throw new Error(`No existe ningún cliente con el código ${id}.`);

  const datos = {
    clienteId: id,
    nombre: String(c.nombre).trim(),
    rut: String(c.rut || '').trim() || null,
    direcciones: (c.direcciones || []).map((d) => String(d).trim()).filter(Boolean),
    contacto: {
      nombre: String(c.contacto?.nombre || '').trim() || null,
      telefono: String(c.contacto?.telefono || '').trim() || null,
      mail: String(c.contacto?.mail || '').trim() || null
    },
    vendedorUid: c.vendedorUid || null,
    // El dato que evita el camión que llega y no lo reciben.
    condiciones: {
      diasEntrega: String(c.condiciones?.diasEntrega || '').trim() || null,
      horarioRecepcion: String(c.condiciones?.horarioRecepcion || '').trim() || null,
      observacion: String(c.condiciones?.observacion || '').trim() || null
    },
    activo: c.activo !== false,
    tocado: serverTimestamp()
  };
  if (esAlta) datos.creado = serverTimestamp();
  await setDoc(ref, datos, { merge: !esAlta });
  return datos;
}

export async function listarClientes() {
  const r = await getDocs(query(cuales(), orderBy('nombre')));
  return r.docs.map((d) => ({ ...d.data(), clienteId: d.id }));
}

export async function traerCliente(id) {
  const d = await getDoc(cual(limpiarId(id)));
  return d.exists() ? { ...d.data(), clienteId: d.id } : null;
}

/**
 * Dar de baja no borra: hay pedidos viejos que lo nombran.
 *
 * Y pide motivo, por lo mismo que en productos: dentro de seis meses, el que
 * abra la ficha y vea un cliente apagado va a querer saber por qué, y "me
 * parece que dejó de comprar" no es una respuesta. No se frena por pedidos
 * abiertos -eso sería dejar al encargado sin poder apagar a alguien que entró
 * en concurso-, pero se avisa cuántos quedan.
 */
export async function darDeBajaCliente(id, { motivo = '' } = {}) {
  if (!String(motivo || '').trim()) {
    throw new Error('Decí por qué se da de baja: el que lea la ficha más adelante va a querer saberlo.');
  }
  const abiertos = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'pedidos'),
    where('clienteId', '==', id), where('estado', 'in', ['borrador', 'confirmado', 'en preparación', 'preparado'])
  ));
  await updateDoc(cual(id), {
    activo: false, motivoDeBaja: String(motivo).trim(), bajaEl: serverTimestamp(), tocado: serverTimestamp()
  });
  return { pedidosAbiertos: abiertos.size };
}

/** Lo que se apagó por error vuelve. */
export async function volverAActivarCliente(id) {
  await updateDoc(cual(id), { activo: true, motivoDeBaja: null, bajaEl: null, tocado: serverTimestamp() });
}

// ------------------------------------------------------------- por planilla
/**
 * Borrar un cliente que se cargó por error. El que tiene pedidos no se borra:
 * se da de baja y deja de ofrecerse, porque sus pedidos lo nombran y un pedido
 * sin cliente no se puede leer.
 */
export async function borrarCliente(id) {
  const r = await getDocs(query(
    collection(db, 'empresas', EMPRESA.id, 'pedidos'), where('clienteId', '==', id), limit(1)
  ));
  if (!r.empty) {
    throw new Error('Este cliente ya tiene pedidos, así que no se borra: dale de baja y deja de aparecer en las listas, pero sus pedidos se siguen pudiendo leer.');
  }
  await deleteDoc(doc(db, 'empresas', EMPRESA.id, 'clientes', id));
}

export const COLUMNAS_DE_CLIENTES = [
  { campo: 'clienteId', dice: 'Código', pistas: ['codigo', 'cliente', 'id', 'cuenta'] },
  { campo: 'nombre', dice: 'Nombre', pistas: ['nombre', 'razon', 'razón', 'cliente'] },
  { campo: 'rut', dice: 'RUT', pistas: ['rut', 'ruc', 'cuit', 'documento'] },
  { campo: 'direcciones', dice: 'Direcciones', pistas: ['direccion', 'dirección', 'entrega', 'domicilio'] },
  { campo: 'telefono', dice: 'Teléfono', pistas: ['telefono', 'teléfono', 'celular', 'contacto'] },
  { campo: 'mail', dice: 'Correo', pistas: ['mail', 'correo', 'email'] },
  { campo: 'diasEntrega', dice: 'Días de entrega', pistas: ['dias', 'días', 'reparto'] },
  { campo: 'horarioRecepcion', dice: 'Horario', pistas: ['horario', 'hora', 'recepcion', 'recepción'] }
];

/** Varias direcciones en una celda, separadas por barra: "Casa central | Sucursal Norte". */
export const partirDirecciones = (t) => String(t || '').split('|').map((x) => x.trim()).filter(Boolean);

export function filaAcliente(f) {
  return {
    clienteId: f.clienteId,
    nombre: f.nombre,
    rut: f.rut,
    direcciones: partirDirecciones(f.direcciones),
    contacto: { nombre: null, telefono: f.telefono, mail: f.mail },
    condiciones: { diasEntrega: f.diasEntrega, horarioRecepcion: f.horarioRecepcion, observacion: null }
  };
}
