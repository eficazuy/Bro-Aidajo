# Cómo se trabaja en este proyecto

Esto existe por un pedido concreto de Martín: **nada de loops de errores y correcciones de
errores creados acá adentro.** Son seis reglas, salieron todas de algo que ya pasó en Bro°.

## 1. Una sola carpeta
Ésta. No hay copias paralelas ni versiones "buenas" en otro lado. Si hay trabajo a medio hacer,
tiene que estar construido de modo que la plataforma ande igual con eso adentro.

## 2. Se lee el archivo justo antes de tocarlo
Y se edita por reemplazo puntual. **Nunca se reescribe un archivo entero de memoria.**
Casi todos los errores grandes de Bro° empezaron con una reescritura de memoria.

## 3. Una prueba tiene que entrar por la misma puerta que el usuario
Pasó tres veces en Bro° y las tres costó caro: una prueba que arma los datos a mano, o que
recorre las mismas rutas que las reglas, **se da la razón a sí misma** mientras la app, por su
cuenta, hace otra cosa. Si la prueba no llama a la misma función que llama el botón, no probó nada.

## 4. Una prueba nueva se prueba al revés
Se rompe a propósito lo que vigila y se verifica que lo agarre. Y se rompe **de una forma
distinta** de la que uno tenía en la cabeza al escribirla, porque si no sólo verifica su propio supuesto.

## 5. Un arreglo de datos puede romper la capa de al lado
El respaldo local y las marcas de sincronización son dos fuentes de verdad sobre el mismo
depósito. Arreglar una sin mirar la otra las deja diciendo cosas distintas. Después de tocar
el motor de datos, se corre todo, aunque el cambio parezca de dos funciones.

## 6. Si una restricción se queda sin motivo, se saca
No se le busca un motivo nuevo. Un motivo falso lo descubre el primero que lo lee y lo prueba.

## 7. El emulador no controla los índices, y la Firebase de verdad sí
Una consulta con dos condiciones, o con una condición y un orden, necesita un índice declarado.
El emulador los inventa al vuelo, así que una consulta sin índice **pasa todas las pruebas y
falla recién en el depósito del cliente**. Cada consulta nueva de ésas se agrega a
`firebase/firestore.indexes.json` en el mismo cambio, y el banco de pruebas verifica que estén.

---

## Lo que no se negocia en el producto

- **La app no toca el inventario sola.** Ningún ajuste automático, nunca.
- **La app no inventa un dato.** Ni una racha, ni un puntaje, ni un resultado de fútbol.
  `null` no es cero: es "no me lo dijeron", y ahí se muestra lo que se sabe y se calla el resto.
- **Los puntos que promete una tarea son los que la plataforma paga de verdad.**
- **El rol vive en las reglas de Firestore**, no en el navegador: esconder un botón es
  comodidad, lo que de verdad frena es la regla. Era al revés en Bro°, y por eso ahí había que
  decir que el reparto de roles no era seguridad. Acá sí lo es, y hay pruebas que lo verifican
  entrando por fuera de la app, con el token de un Bro.
- **El stock no se escribe, se deriva**, y el libro es append-only: ni el admin puede tocarlo.

## Estética
Se define al final, con todo funcionando. Mientras tanto la plataforma se construye **elegante,
simple y moderna**, nunca con tablas tipo Excel: listas con aire, una acción principal por
pantalla, tipografía grande, y los números legibles con sol de frente y con guantes.
Los temas entran después, sobre todo del lado de los terminales.
