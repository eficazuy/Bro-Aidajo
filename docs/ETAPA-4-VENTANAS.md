# Etapa 4 — Ventanas, formularios y celular

> Esta etapa no agrega una sola función: arregla el lugar donde el trabajo se hace. Una
> ventana que se cierra sola y se lleva lo escrito, una lista que queda partida al guardar,
> un campo que dice "escaneá" y no acepta el código de barras, un botón que con guantes no
> se toca. Nada de eso se ve leyendo el código: se ve midiendo la pantalla.

## 4.1 La lista ya no se parte al guardar

El panel del costado partía la pantalla en dos columnas con una clase. Al guardar, la
pantalla se dibujaba de nuevo y la clase quedaba puesta sin panel debajo: el buscador se iba
a una columna y la lista a la otra, con media página vacía al costado y sin más salida que
recargar.

Ahora la condición es que el costado **tenga una hoja adentro**
(`.con-costado:not(:has(> .al-costado > .hoja))`): si no la tiene, la pantalla vuelve sola a
ser una sola columna, en todas las pantallas a la vez y sin tocar ninguna. Además, al cerrar
el panel se saca la clase y se deshace la columna: una pantalla rota no puede depender de
que el navegador entienda un selector nuevo.

## 4.2 Un solo sistema de ventanas

- **Ficha**: pantalla propia, con su dirección (la del producto quedó así en la etapa 3).
- **Acción corta** (armar, subir, bajar, mover, desarmar, ajustar): panel al costado en la
  PC, hoja desde abajo en el celular. Las cinco acciones de pallets, que abrían una ventana
  negra que tapaba todo, pasaron al panel.
- **Confirmación**: cuadro chico centrado, y nada más. `preguntar()` ya no usa la ventana
  grande de los formularios.
- La etiqueta para imprimir se queda como ventana: no es un formulario, es una vista.

## 4.3 Lo escrito no se pierde de un toque

- Si hay algo escrito, tocar afuera **pregunta primero**, con un cuadro chico de dos
  salidas: *Seguir editando* y *Salir y perderlo*.
- **Escape** cierra, en la ventana y en el panel.
- Al abrir, el **foco va al primer campo**.
- **Enter guarda** (en un texto largo sigue siendo un renglón nuevo, y un lector de pistola
  que manda Enter cuenta como escaneo, no como envío).

Todo eso está una sola vez, en `hoja()` y en `hojaAlCostado()`, no doce veces repartidas: si
cada pantalla lo resolviera a su manera, el que aprende una no sabe las otras, que es justo
lo que se vino a arreglar.

**Y una corrección que salió de probar al revés**: "hay cambios" no se decide comparando el
formulario contra una foto de cómo estaba. La hoja se termina de llenar sola después de
abrirse —las posiciones libres, los embalajes del producto, lo que la base todavía traía— y
comparar daba "hay cambios" sin que nadie hubiera tocado una tecla: salir de una hoja recién
abierta preguntaba si se quería perder algo que no existía. Ahora se escucha lo que la
**persona** toca. Lo que escribe el programa no es trabajo de nadie.

## 4.4 y 4.8 El celular

- Medido a **360 y 390 px**: nada se va para el costado, en el turno y en la posición.
- **Ningún botón de menos de 48 px.** La chapa del Bro —que abre la portada— medía 42.
- El dato crítico (producto, cantidad, embalaje) se ve **sin desplazarse**.

## 4.5 Escanear adentro del formulario

El campo de producto decía "Escaneá o escribí el SKU" y sólo comparaba contra el SKU: el
código de barras de la caja, que es lo que el Bro tiene adelante, no lo reconocía. Ahora pasa
por **el mismo buscador que la cámara** —etiqueta nuestra, SKU, código de barras, y recién
después parecido—, dice debajo del campo qué entendió, y **si lo que entró fue el código de
la caja, elige la caja**: si no, se cargan 1 donde entraron 12, que es un faltante de once
que aparece recién en el inventario.

Tiene **botón de cámara adentro de la hoja**, porque salir a escanear a otra pantalla y
volver borraba lo ya escrito. Si la hoja se cierra con la cámara prendida, se apaga.

El campo de posición ganó lo mismo: la etiqueta del hueco es justo lo que se escanea, y antes
la dirección entera quedaba escrita como texto y la plataforma contestaba que esa posición no
existe.

**Lo que la persona eligió a mano no se pisa.** La lista de embalajes se rearma cuando el
producto cambia, y sólo entonces: rearmarla con el mismo producto la devuelve a "Unidad" y se
lleva puesta la caja recién elegida. Eso lo encontró la suite vieja, no el banco nuevo.

## 4.6 El buscador por código de barras

El del admin ya miraba los códigos; quedó con prueba que lo vigila. El del terminal entra por
`resolver()`, que es la misma puerta de la cámara.

## 4.7 Mensajes que ayudan

- Escanear una posición donde va un producto dice **"Escaneaste la posición 03-12-B-01 y acá
  va un producto"**, no "No conozco el producto". Lo mismo con un pallet, y al revés en el
  campo de posición.
- **Se fueron los dos `alert()` del celular.** Un cartel del navegador frena la pantalla
  entera y no se parece en nada al resto de la plataforma; ahora son avisos de la casa. El
  banco falla si vuelve a aparecer uno.

## Las reglas

Esta etapa no cambia qué se puede escribir en la base, así que `firestore.rules` queda igual:
se revisó que ningún camino nuevo escriba nada que antes no escribiera. Lo que cambió es por
dónde entra el dato, no qué dato entra.

## Las pruebas

`pruebas/probar-ventanas.js`, 37 verificaciones, midiendo en la PC (1440 y 1000 px de ancho)
y en el celular (360 y 390). Se probó al revés siete veces —la pantalla partida, la guardia
de lo escrito, Escape, el código de barras en el campo, el botón de 48 px, la ventana que
tapa todo y el cartel del navegador—, y las siete cayeron.

**Una se escapó la primera vez, y la causa vale**: el caso de "tocar afuera" medía sobre el
panel del costado, donde no hay un afuera —afuera está la lista, y tocarla es para lo que
está ahí—. Daba verde sin probar nada. Ahora ese caso se mide en una pantalla angosta, que es
donde la acción se abre como ventana encima. **Es la quinta vez en el proyecto que una prueba
se da la razón sola, y siempre por el mismo motivo: medir en el lugar donde la falla no
vive.**

Suite completa después de la etapa: **683 verificaciones, 0 mal**.
