// Configuración del cliente: Bro Sofisticado.
// La instalación de Sofisticado, que es la primera y la de prueba.
// Al publicar, este archivo se sube como publico/js/config.js
// Es el ÚNICO archivo que cambia entre un cliente y otro.

export const FIREBASE = {
  apiKey:            'AIzaSyBoLr9sH6QAsFaVtPPKMaWi2GEYxczi4cw',
  authDomain:        'bro-sofisticado.firebaseapp.com',
  projectId:         'bro-sofisticado',
  storageBucket:     'bro-sofisticado.firebasestorage.app',
  messagingSenderId: '264531248744',
  appId:             '1:264531248744:web:8ab0ac193b0b8d358d5ddd'
};

export const EMPRESA = {
  id:     'empresa',          // el id del documento en la colección empresas
  // El depósito. Va en cada movimiento, cada pallet y cada conteo, así que si
  // falta, todo queda firmado con un depósito vacío y el día que la empresa
  // abra el segundo no hay manera de separarlos. Faltaba en el modelo.
  deposito: 'principal',
  nombre: 'Sofisticado',
  moneda: 'UYU'               // UYU o USD. Una sola por empresa
};

// Qué partes de la plataforma existen en esta instalación.
// Un módulo apagado no aparece en la navegación y no crea sus colecciones:
// al cliente no se le muestra el hueco de una función que no compró.
export const MODULOS = {
  importaciones: true,   // control de cargas a llegar
  conteos:       true,
  tareas:        true,
  lotes:         true,   // acá prendido: es la instalación que se muestra
  pedidos:       true,   // acá prendido: es la instalación que se muestra
  precios:       true,   // acá prendido: es la instalación que se muestra
  picking:       true,   // acá prendido: es la instalación que se muestra
  packing:       true    // acá prendido: es la instalación que se muestra
};
