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

## 8. La cámara se prueba con una cámara

Chromium sabe tomar un archivo de video y pasárselo a la página como si fuera la cámara del
celular. Así que la prueba del terminal imprime la etiqueta de una posición desde el tablero,
la saca en PNG, la convierte en video con ffmpeg y abre el terminal con **esa** cámara
enchufada. El lector se prueba leyendo.

Si en vez de eso la prueba le pasara el texto del QR por la puerta de atrás, estaría
verificando que una función devuelve lo que le damos. Esta prueba ya encontró, la primera vez
que corrió, dos cosas que ninguna lectura del código había mostrado: que un Bro recién dado de
alta no podía mover nada, y que la cámara quedaba prendida al salir de la pantalla.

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
- **Una pantalla que no pudo abrir lo dice.** Nada de dejar un "Un segundo…" para siempre:
  alguien parado en un pasillo sin señal no sabe si esperar o si se colgó.
- **La cámara se apaga al salir.** Una que queda prendida se come la batería del turno, y en el
  pasillo no hay dónde enchufar.
- **Una lista vacía sin señal no es una lista vacía.** Si la respuesta vino de la cache y vino
  vacía, se dice; mostrarla como "no hay nada" es inventar un dato.

## Estética
Se define al final, con todo funcionando. Mientras tanto la plataforma se construye **elegante,
simple y moderna**, nunca con tablas tipo Excel: listas con aire, una acción principal por
pantalla, tipografía grande, y los números legibles con sol de frente y con guantes.
Los temas entran después, sobre todo del lado de los terminales.

## La prueba que entra por la ventana

Hay una sola prueba que rompe la regla de entrar por la misma puerta que el usuario, y rompe
la regla a propósito: **el que quiere los datos tampoco entra por esa puerta.** Abre la página,
se queda con la dirección de la base y le pide las colecciones a mano, una por una.

`pruebas/probar-desde-afuera.js` hace eso: se crea una sesión anónima —la misma que necesita un
Bro para entrar con el QR, así que la tiene cualquiera que abra la página— y trata de bajarse
cada colección, de leer documentos sueltos y de escribir. Todo tiene que rebotar. Las dos únicas
cosas que tienen que funcionar son las que sostienen el alta por QR: leer **esa** invitación, la
que se escaneó, y darse de alta como Bro con ella.

Existe porque el día que se probó contra la Firebase de verdad aparecieron dos agujeros que
**ningún otro banco podía ver**, y no por descuido de los bancos: todos tocan botones, y ninguna
pantalla pide esas listas. Se bajaba la lista de usuarios de la empresa, con nombres, roles y
uid, y —peor— la de invitaciones, con los códigos vigentes: con uno cualquiera se daba de alta
como Bro del depósito. Todo el sentido del QR es que el código lo tenga sólo quien lo escaneó.

La lección, que vale para lo que venga: **una prueba que sólo usa la aplicación mide lo que la
aplicación hace, no lo que la base permite.** Son dos preguntas distintas y hacen falta las dos.

## El que toca enseguida

Una pantalla se dibuja primero y pide sus listas después, que es lo correcto:
así se ve algo al instante. Pero entre una cosa y la otra hay un segundo en que
los botones están y los datos no, y el que toca ahí abre una ventana con las
listas vacías: ningún producto se encuentra, ninguna posición existe, y la
plataforma parece rota. **Los botones de acción nacen apagados en el HTML y se
encienden cuando llegan los datos.** Nacen apagados y no se apagan después,
porque apagarlos después deja justo el instante que se quería evitar.

Ninguna prueba lo había agarrado nunca, y el motivo vale: **una prueba espera.**
Para verlo hay que frenar la base a propósito, y eso es lo que hace ahora
`probar-gestion.js`.

## Cada pantalla, en su propio lienzo

Una acción que termina tarde vuelve a dibujar su pantalla cuando la base le
contesta. Si para entonces la persona se fue a otra, la vieja se dibuja encima
de la nueva: quedás en Cargas mirando Pallets, con botones que no responden
porque son de otra pantalla. Cada visita se dibuja en un `div` nuevo, así la
que llega tarde escribe en algo que ya no está en la página.

## Probar lo que falta, no sólo lo que hay

Todos los bancos probaban cargar datos y ninguno probaba corregirlos. Por eso
nadie había notado que no se podía borrar una posición, ni cambiarle el nombre,
ni anotar a mano una línea de un remito. **Un camino feliz probado diez veces
no prueba el camino de arreglar un error**, que es el que la gente recorre todos
los días.

