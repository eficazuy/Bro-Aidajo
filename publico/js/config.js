// EL ÚNICO ARCHIVO QUE CAMBIA ENTRE UN CLIENTE Y OTRO.
//
// Mientras diga PONER, la plataforma arranca igual y avisa que falta
// configurarla, en vez de romperse con un error que nadie entiende.
//
// Estas claves van a la vista y está bien: cualquiera las ve mirando la página.
// Lo que cuida los datos son las reglas de firebase/firestore.rules.

export const FIREBASE = {
  apiKey: 'PONER-LA-API-KEY',
  authDomain: 'PONER.firebaseapp.com',
  projectId: 'PONER-EL-PROJECT-ID',
  storageBucket: 'PONER.appspot.com',
  messagingSenderId: 'PONER',
  appId: 'PONER'
};

export const EMPRESA = {
  id: 'empresa',
  nombre: 'Depósito',
  deposito: 'principal',
  moneda: 'UYU'
};

// Un módulo apagado no existe: no aparece en la navegación y no crea sus
// colecciones. Al cliente no se le muestra el hueco de algo que no compró.
export const MODULOS = {
  importaciones: true,
  conteos: true,
  tareas: true,
  lotes: false,
  pedidos: false,
  precios: false
};
