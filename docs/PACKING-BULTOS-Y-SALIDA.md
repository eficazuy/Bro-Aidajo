# Packing: bultos, etiquetas y control de salida

## El problema

**Del depósito no sale mercadería: salen cajas cerradas, con una etiqueta y un número.** Hasta
acá, lo preparado quedaba en la zona de salida como mercadería suelta, y eso deja tres preguntas
sin respuesta el día que hay un reclamo, que es el único día en que se preguntan:

1. ¿Cuántas cajas se le dieron al chofer?
2. ¿Qué había adentro de cada una?
3. ¿Quién dijo que el camión podía irse?

El número del bulto no es burocracia. Es lo que permite que el chofer firme "recibí cuatro
bultos", que el cliente reclame "me falta el bulto 3", y que alguien pueda contestar qué había
adentro **sin abrir nada**.

## Cómo se arma

El que terminó de preparar cierra el pedido en bultos desde el celular. Dos caminos:

- **Todo en una sola caja**: un toque. La mitad de los pedidos de un depósito chico son esto, y
  **el caso simple tiene que seguir siendo un toque o nadie lo usa.**
- **Repartir en varias**: se arma una caja por vez —cuánto de cada cosa va en ésta—, se cierra, y
  se arma la siguiente. Pedir el reparto entero de una es una grilla, y una grilla en un celular
  con guantes no se completa.

Se embala sobre **lo preparado, no sobre lo pedido**. Lo que no se encontró no está en ninguna
caja, y meterlo en la etiqueta es escribirle al cliente que le mandaron algo que no salió: la
etiqueta es lo que él cuenta contra la caja, y si dice 30 y hay 20, el reclamo lo gana él y tiene
razón.

Y lo que ya está en una caja no se vuelve a embalar, porque si no **dos etiquetas dirían tener la
misma mercadería** y el control de salida contaría dos veces lo que salió una vez.

## El peso

Se calcula con el peso de la ficha y se deja corregir. Pedirlo bulto por bulto es garantizar que
nadie lo cargue.

Y cuando falta el peso de alguno de los productos de adentro, **no dice nada**. Media caja pesada
no es un peso: declarar "2 kg" cuando faltan tres productos es peor que no declarar nada.

## La etiqueta

Con el mismo generador que ya funciona sin internet. **El número grande arriba**, porque en una
pila de cajas el QR no se escanea: se lee el número. Al lado, **"2 de 4"**, que es con lo que el
cliente cuenta cuando abre el camión. Después el cliente, la dirección, el pedido y el peso.

El "2 de 4" se calcula al imprimir y no se guarda: si después se agrega una caja, las etiquetas
ya impresas dirían "de 4" cuando son cinco. Es el precio de imprimir antes de terminar, y por eso
conviene imprimir al final.

## El control de salida

Antes de que el camión arranque, alguien escanea los bultos. **La plataforma contesta una sola
cosa: están los cuatro, o falta el B-0002.** Eso es todo el control, y es el que evita la mitad de
los reclamos. Cualquier cosa más que se le pida al que está parado en la puerta con el camión en
marcha, no se hace.

La cámara queda prendida entre caja y caja —se escanean cuatro seguidas y volver a tocar un botón
cada vez es lo que hace que se deje de usar— y **se apaga sola al salir de la pantalla**, porque
una cámara olvidada se come la batería del turno. Escanear dos veces la misma caja no es error de
nadie: se contesta que ya estaba y la hora de salida sigue siendo la del primer escaneo. Y el
número se puede escribir a mano, que es lo que se hace cuando el QR está arrugado o la caja está
abajo de otras tres.

**La salida no se frena por un bulto que falta.** Se avisa, fuerte, y el camión sale igual:
frenar un camión desde una pantalla es la forma más rápida de que el depósito deje de usar la
plataforma. Pero eso no se pierde: al otro día, los bultos que quedaron armados con su pedido ya
despachado están en una lista. Una caja que quedó en el muelle con su pedido despachado es, casi
siempre, una caja que se quedó.

## Lo que no hace

- **No obliga a embalar.** Hay pedidos que salen sueltos y empresas que no embalan nunca. Es un
  módulo, y **un módulo apagado no existe**.
- **No toca el stock.** El bulto dice cómo está empaquetado lo que ya se preparó; la mercadería
  sale del depósito cuando se despacha el pedido, como siempre. Si el bulto moviera stock,
  habría dos verdades sobre la misma caja.
- **No borra.** Un bulto se **anula**, con su motivo: la etiqueta ya se imprimió y puede estar
  pegada en algo, y una etiqueta que no nombra nada deja al de la puerta sin saber si el error es
  suyo o del sistema. Lo que tenía adentro vuelve a quedar libre para embalar, que es justamente
  para lo que se anula. Y un bulto que ya salió no se anula: eso se corrige con una devolución.
- **No reusa el número.** Si B-0007 se anula y el siguiente volviera a ser B-0007, la etiqueta
  vieja pasaría a nombrar otra cosa. El contador sólo sube.

## Las reglas

`firebase/firestore.rules` cambia, y hay que **republicarlas**:

- **El contenido de una caja etiquetada no se toca más.** Corregir un reparto se hace anulando y
  armando de nuevo, que deja las dos cosas escritas. Lo único que se corrige es el peso
  declarado, porque el resto de la etiqueta ya se imprimió.
- **Una salida no se deshace.** "Esta caja salió a las 16:40 y la despachó Richard" es la única
  respuesta que sirve cuando el cliente dice que le faltó una: si se pudiera borrar, no sirve.
- **Nadie borra un bulto.**
- Y el contador de bultos lo mueve el piso, igual que el de los pallets: el que cierra la caja es
  el que la preparó, a las seis de la tarde, y el número de la etiqueta no puede esperar a que
  alguien abra la oficina. *Esto se descubrió probando desde el celular: con la regla como
  estaba, embalar fallaba con un error de permisos que sólo aparecía ahí.*

## Las pruebas

`pruebas/probar-bultos.js`, 65 verificaciones: 48 por el motor y 17 **entrando por el celular**,
con cámara y todo. Veintidós roturas a propósito.

### Lo que encontraron, y es casi todo del lado de las pruebas

- **Una rotura se escapó por medir donde la falla no vive**, otra vez: la regla del contenido se
  probaba sobre una caja que ya había salido, así que lo que frenaba la escritura era la cláusula
  del estado y no la del contenido. Con la regla abierta de par en par, el banco siguió en verde.
  **Van dos en este proyecto, y las dos en reglas.**
- **El banco corría sin cámara.** El navegador no tenía una enchufada, así que `getUserMedia`
  fallaba y la pantalla caía en "escribí el número": las dos pruebas de cámara daban verde sin
  haber prendido nada. Con la cámara rota a propósito, el banco ni se enteraba.
- **Un QR en blanco contaba como dibujado.** La prueba contaba píxeles oscuros, y en un lienzo
  donde nadie dibujó los píxeles están *transparentes*, con el rojo en cero: se contaban todos
  como tinta. Había que mirar también el alfa.
- **Una aserción era `afirmar(true, …)`**: se daba la razón sola y no medía nada.
- **Y el banco reventaba en vez de informar.** Con una falla puesta, se caía en el primer
  `waitForSelector` y perdía los diez hallazgos que venían atrás. Ahora sigue y los cuenta: una
  falla que tapa a las otras diez es media prueba.

Del lado del producto, lo que encontraron fue la regla del contador (arriba) y un par de nombres
de campo que yo había adivinado mal, que habrían dejado la etiqueta **sin cliente y sin
dirección**: las dos cosas que hacen que la caja llegue a algún lado.

Suite completa: **894 verificaciones, 0 mal.**
