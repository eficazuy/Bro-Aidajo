# Reglas de la casa

Antes de tocar nada, leé `docs/METODO.md` y `docs/MODELO-DE-DATOS.md`. Lo que sigue es el
resumen que no se negocia.

## Cómo se trabaja

- **Una sola carpeta, ésta.** No hay copias paralelas ni versiones buenas en otro lado.
- **Leé el archivo justo antes de tocarlo** y editá por reemplazo puntual. Nunca reescribas un
  archivo entero de memoria: ahí empezaron casi todos los errores grandes del proyecto anterior.
- **Una prueba tiene que entrar por la misma puerta que el usuario.** Si no llama a la misma
  función que llama el botón, no probó nada: se da la razón a sí misma.
- **Una prueba nueva se prueba al revés**, rompiendo a propósito lo que vigila, y de una forma
  distinta de la que uno tenía en la cabeza al escribirla.
- **Si una restricción se queda sin motivo, se saca.** No se le busca un motivo nuevo.

## Cómo se construye

- **El stock no se escribe, se deriva.** Nadie escribe un total: se escribe un movimiento y la
  existencia se mueve con `FieldValue.increment()`, que es conmutativo y funciona sin señal.
- **Los movimientos son append-only.** Las reglas de Firestore impiden modificarlos o borrarlos.
  Si existencias y libro no coinciden, manda el libro.
- **Sin compilar.** Se sube `publico/` tal cual por FTP. Nada de empaquetadores, nada de pasos
  previos, todas las rutas relativas.
- **Sin librerías de CDN** en lo que tiene que andar sin señal. Una dependencia que un día no
  carga, no carga justo el día que el encargado está dando un alta en el fondo del depósito.
- **Ninguna pantalla tiene un color escrito a mano.** Las paletas viven en un solo archivo.

## Cómo se comporta la plataforma

- **No toca el inventario sola.** Ningún ajuste automático, nunca.
- **No inventa un dato.** `null` no es cero: es "no me lo dijeron". Se muestra lo que se sabe y
  se calla el resto.
- **Todo movimiento viene firmado por la persona**, no por el aparato. El aparato se guarda al lado.
- **Controlar una carga no es ingresarla:** deja la diferencia firmada y no toca el stock.
- **Una tarea se cierra con el trabajo, no con un tilde.**

## Estética

Se define al final, con todo funcionando. Mientras tanto: elegante, simple y moderna, **nunca
tablas tipo Excel**. Listas con aire, una acción principal por pantalla, tipografía grande, y los
números legibles con sol de frente y con guantes. Los temas entran después, sobre todo del lado
de los terminales.
