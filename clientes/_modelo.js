// Modelo de configuración de un cliente.
// Se copia como clientes/<nombre-del-cliente>.js y se completa.
// Al publicar, este archivo se sube como publico/js/config.js
// Es el ÚNICO archivo que cambia entre un cliente y otro.

export const FIREBASE = {
  apiKey:            'PONER-LA-API-KEY',
  authDomain:        'PONER.firebaseapp.com',
  projectId:         'PONER',
  storageBucket:     'PONER.appspot.com',
  messagingSenderId: 'PONER',
  appId:             'PONER'
};

export const EMPRESA = {
  id:     'empresa',          // el id del documento en la colección empresas
  // El depósito. Va en cada movimiento, cada pallet y cada conteo, así que si
  // falta, todo queda firmado con un depósito vacío y el día que la empresa
  // abra el segundo no hay manera de separarlos. Faltaba en el modelo.
  deposito: 'principal',
  nombre: 'Nombre del cliente',
  moneda: 'UYU'               // UYU o USD. Una sola por empresa
};

// Qué partes de la plataforma existen en esta instalación.
// Un módulo apagado no aparece en la navegación y no crea sus colecciones:
// al cliente no se le muestra el hueco de una función que no compró.
export const MODULOS = {
  importaciones: true,   // control de cargas a llegar
  conteos:       true,
  tareas:        true,
  lotes:         false,  // lote y vencimiento. Hay empresas que no los usan
  pedidos:       false,  // el módulo de salida y el perfil vendedor
  precios:       false,  // sólo tiene sentido con pedidos prendido
  picking:       false,  // los huecos fijos de picking y su reposición
  packing:       false   // bultos, etiquetas y control de salida en la puerta
};
