# Lo que falta para cerrar el círculo: reposición de picking y packing

**Esto es una propuesta, no está construido.** Es para leer y discutir antes de escribir una
línea. Si algo de acá no te cierra, se cambia ahora, que sale gratis.

---

## El problema, dicho en una frase

Hoy la plataforma sabe dónde está cada cosa y quién la movió, pero **trata a todo el depósito
como un solo lugar**. Para un depósito chico eso alcanza. Para uno que despacha todos los días
no, por dos motivos que se pagan en horas de gente:

1. **El que prepara camina de más.** Va al rack, sube, baja, vuelve. Un pedido de quince líneas
   son quince viajes al fondo. Un depósito que funciona tiene una planta baja de huecos de
   picking —uno por producto, a la altura de la mano— y alguien que los repone desde arriba.
   Esa persona hace un viaje con el autoelevador y ahorra veinte caminatas.

2. **Lo preparado no es un bulto.** Hoy lo que se prepara va a la zona de salida como
   mercadería suelta. Pero del depósito no sale mercadería: salen **cajas cerradas, con una
   etiqueta y un número**. Sin eso no hay nada que contar en la puerta, nada que firmarle al
   chofer y nada que reclamar cuando el cliente dice que le faltó una caja.

---

## 1. Reposición de picking

### Cómo queda el depósito

Cada producto que se mueve tiene **un hueco de picking**: uno solo, siempre el mismo, abajo y
sobre el pasillo principal. Lo demás del stock vive arriba, en los racks, en pallets enteros:
eso es **la reserva**.

El hueco de picking es el único del que se prepara. La reserva no se toca para preparar: se
toca para reponer.

Que el hueco sea siempre el mismo no es un detalle. Es lo que hace que el que prepara no tenga
que leer la pantalla para cada línea: a las dos semanas sabe dónde está cada cosa, y la
plataforma pasa de ser el que le dice qué hacer a ser el que anota lo que hizo.

### Qué datos hacen falta

En la ficha del producto, tres campos nuevos:

- **Hueco de picking**: en qué posición se busca.
- **Mínimo**: por debajo de eso, se repone.
- **Máximo**: cuánto entra en el hueco. Reponer de más deja mercadería en el pasillo.

No hay que inventarlos: el mínimo razonable es **lo que se despacha en un día y medio**, y eso
la plataforma ya lo puede calcular del libro. Se propone el número y la persona lo corrige.

### Cómo funciona

La plataforma mira los huecos de picking y arma **tareas de reposición**. Una tarea dice:
*"bajá 1 pallet de CER-473 de 03-12-B-02 al hueco P-CER-473"*. Es una tarea como las que ya
existen, con el mismo tablero y el mismo cierre: **se cierra con el trabajo, no con un tilde**.

Hay dos momentos en que se arma una tarea, y los dos importan:

- **Antes de que falte** (reposición por mínimo). Se mira una vez por turno: todo hueco por
  debajo del mínimo genera tarea. Es la reposición normal y es la que hace que nadie se quede
  esperando.
- **Cuando ya falta** (reposición por demanda). Al pasar un pedido a preparación, si una línea
  pide más de lo que hay en el hueco, la tarea de reposición nace **antes** que la de
  preparación y queda delante en el tablero. Si no, el que prepara llega al hueco, no hay, y
  tiene que ir a buscar arriba: que es exactamente el viaje que esto venía a evitar.

### Lo que no hay que hacer, y por qué

- **No reponer de a una unidad.** Se baja el pallet entero o el bulto entero. Bajar quince
  unidades sueltas cuesta el mismo viaje que bajar doscientas.
- **No reponer sin mirar el hueco.** Si el hueco está lleno porque alguien ya repuso, la tarea
  se cierra sola diciendo que no hacía falta, no se apila mercadería en el pasillo.
- **No mezclar lotes en el hueco de picking.** Es lo que la posición ya sabe frenar desde esta
  etapa. Si el hueco tiene el lote viejo y arriba está el nuevo, primero se vacía abajo. Si no,
  en el hueco quedan dos lotes y no hay forma de decir cuál salió.
- **No adivinar.** Si el producto no tiene hueco de picking cargado, no hay reposición y se
  prepara del rack, como hoy. Un módulo a medias es peor que no tenerlo.

### Qué se gana, en números del depósito

El que prepara deja de subir al rack: una preparación de quince líneas pasa de quince viajes a
quince pasos. El que repone hace tres o cuatro viajes por turno, con el autoelevador, en un
momento en que el pasillo está libre. **Es la misma mercadería movida por la mitad de la
gente,** y el pasillo deja de tener un autoelevador y una persona a pie al mismo tiempo, que es
de donde salen los accidentes.

---

## 2. Packing: bultos, etiquetas y control de salida

### El bulto

Lo que hoy termina en la zona de salida pasa a cerrarse en **bultos**. Un bulto es una caja, un
pallet o una bolsa con: un número propio (B-0001), el pedido al que pertenece, qué tiene
adentro y cuánto pesa.

El número no es burocracia: es lo que permite que el chofer firme "recibí cuatro bultos", que
el cliente reclame "me falta el bulto 3" y que alguien pueda contestar qué había adentro sin
abrir nada.

### Cómo se arma

El que termina de preparar un pedido lo cierra en bultos desde el celular. Para cada bulto:
qué líneas van adentro, y la plataforma suma el peso con el peso de cada producto —que ya está
en la ficha—. Si el pedido entra en una sola caja, es un toque y listo: **el caso simple tiene
que seguir siendo un toque**, o nadie lo usa.

### La etiqueta

Se imprime igual que las de posiciones y pallets, con el mismo generador que ya funciona sin
internet: número grande, el cliente, la dirección, "bulto 2 de 4" y el QR. El QR lleva a la
pantalla del bulto, que es lo que se escanea en la puerta.

### El control de salida

Antes de que el camión se vaya, alguien escanea los bultos. La plataforma cuenta y contesta una
sola cosa: **están los cuatro, o falta el 3**. Nada más. Ese es todo el control y es el que
evita la mitad de los reclamos.

Lo que sale escaneado queda registrado con la hora y la persona. Lo que no se escaneó, no salió:
si el camión se va igual, queda un bulto sin salida y eso se ve en el tablero al otro día.

### Lo que no hay que hacer

- **No obligar a embalar.** Hay pedidos que salen sueltos, y hay empresas que no embalan nunca.
  El módulo se enciende por empresa, como pedidos y lotes. **Un módulo apagado no existe.**
- **No pedir el peso a mano.** Se calcula y se deja corregir. Pedirlo bulto por bulto es
  garantizar que nadie lo cargue.
- **No frenar la salida por un bulto que falta.** Se avisa, fuerte, y queda anotado quién
  decidió que saliera igual. Frenar un camión desde una pantalla es la forma más rápida de que
  el depósito deje de usar la plataforma.

---

## El orden en que lo haría

1. **Los tres campos del producto y el hueco de picking.** Sin eso no hay nada. Es poco trabajo
   y ya sirve solo: tener un hueco fijo por producto ordena el depósito aunque no exista
   ninguna tarea automática.
2. **La reposición por mínimo**, que es la que ahorra las horas.
3. **El bulto y su etiqueta.** El control de salida sin bultos no tiene qué contar.
4. **La reposición por demanda**, que necesita que el punto 2 ya esté andando y probado.
5. **El control de salida en la puerta.**

Cada uno sirve solo, y si el proyecto se corta en cualquiera de los cinco, lo construido
funciona. Eso es a propósito.

---

## Las preguntas que hay que contestar antes

1. **¿Hay un pasillo de picking de verdad, o se prepara del rack?** Si el depósito no tiene
   planta baja dedicada, esto cambia de forma: el "hueco de picking" pasa a ser el nivel 0 del
   mismo rack, y la reposición es bajar del nivel 2 al 0, que igual ahorra el viaje.
2. **¿Un producto, un hueco?** Si hay productos que ocupan dos huecos por volumen, el dato pasa
   a ser una lista y todo se complica bastante. Conviene saberlo antes.
3. **¿Quién repone?** Si es la misma persona que prepara, la reposición por mínimo pierde
   sentido y queda sólo la que nace del pedido.
4. **¿El cliente cuenta bultos o cuenta unidades?** Si recibe por unidades, la etiqueta tiene
   que decir el contenido completo y la caja pasa a ser secundaria.
5. **¿Cuántos pedidos por día?** Abajo de diez, la reposición automática es ruido: alcanza con
   que la plataforma muestre qué huecos están bajos y que la persona decida.
