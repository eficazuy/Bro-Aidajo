# La reposición de los huecos de picking

## El problema, con el depósito adelante

El que prepara un pedido de quince líneas hace quince viajes al rack. Sube, baja, vuelve. Un
depósito que funciona tiene los productos que más se mueven en huecos a la altura de la mano,
**uno por producto y siempre el mismo**, y alguien que los repone desde arriba: esa persona hace
un viaje con el autoelevador y ahorra veinte caminatas. Y el pasillo deja de tener un
autoelevador y alguien a pie al mismo tiempo, que es de donde salen los accidentes.

Que el hueco sea siempre el mismo no es un detalle de orden. Es lo que hace que a las dos
semanas el que prepara no tenga que leer la pantalla para cada línea: sabe dónde está. La
plataforma pasa de decirle qué hacer a anotar lo que hizo.

## Lo que ya estaba

Los tres campos existían desde la etapa 3: **posición fija de picking**, stock mínimo, punto de
reposición. Y no los usaba nadie. Es la misma forma de falla que la etapa 5 entera: un dato que
la plataforma pide, guarda y después nadie mira.

Se sumaron dos, que contestan otra pregunta:

- **Mínimo en el hueco** y **cuánto entra en el hueco**. No es lo mismo que el stock mínimo del
  producto. Aquél dice cuándo pedirle al proveedor; estos dos dicen cuándo bajar mercadería de
  los racks. **Se puede tener el depósito lleno y el hueco de picking vacío**, y ése es el caso
  en el que el que prepara camina de más sin que falte nada.

## Cómo decide

Una sola función contesta "¿cómo está el picking?" y la pantalla la dibuja. Por cada producto con
hueco: cuánto hay abajo, cuánto tendría que haber, cuánto falta, de dónde traerlo y si se puede.

- **Se repone hasta el máximo, no hasta el mínimo.** Reponer hasta el mínimo obliga a volver
  mañana: el viaje cuesta lo mismo lleno que por la mitad.
- **Se baja de a bultos enteros**, y por eso se puede pasar un poco del máximo. El máximo dice
  cuánto entra cómodo, no es un tope físico, y nadie abre una caja para dejar dos unidades
  sueltas. Si no entra ni un bulto, se baja un bulto igual: el hueco está bajo el mínimo y
  alguien va a venir a buscar.
- **Primero lo que vence antes**, que es el mismo orden con el que se despacha. Si la reposición
  bajara lo más nuevo, el lote viejo se quedaría arriba hasta vencerse mientras abajo sale el
  nuevo: la forma más cara de perder mercadería, porque nadie hizo nada mal.
- **De cuarentena no se repone nada.** Eso está apartado por algo.
- **Si el hueco no mezcla lotes**, sólo sirve lo del lote que ya está abajo. Dos lotes en un hueco
  de picking hacen imposible decir cuál salió, y el que viene a buscar agarra del montón que
  tiene más cerca.
- **Sin los dos números cargados, ese producto no se repone solo** y la plataforma dice por qué.
  `null` no es cero: es que no me lo dijeron.

## Tres cosas que no hace

- **No mueve nada solo.** Calcula qué falta y lo muestra; **las tareas las manda el encargado**.
  La plataforma no toca el inventario sola, y esto no es la excepción: el que mira la pantalla
  sabe si hoy hay alguien libre y si el pasillo está ocupado, y la plataforma no.
- **No repone de a una unidad.**
- **No inventa los números.** Lo que sí hace es **proponerlos** mirando el libro: lo que salió en
  los últimos treinta días, dividido por treinta, por día y medio de cobertura, redondeado al
  bulto. Es una propuesta y se dice que lo es, con el número que la sostiene al lado. Quien la
  mira sabe cosas que el libro no: que hubo una promoción, que viene temporada alta, que el
  producto se discontinúa. Los que ya tienen número cargado vienen destildados: **lo que una
  persona decidió no se pisa sin que ella lo diga.**

## La tarea

Es una tarea de **mover** que apunta al hueco, así que **se cierra sola cuando la mercadería
llega ahí**, con el mismo mecanismo que cierra todas las demás. Nadie tilda nada. Sale sin dueño:
en un depósito la agarra el que está libre.

Y mientras esa tarea está abierta, ese hueco **no se vuelve a pedir**. Dos tareas para el mismo
hueco mandan a dos personas a hacer el mismo viaje, y la segunda llega, lo encuentra lleno y se
va con las manos vacías. Una vez que eso pasa dos veces, deja de mirar la pantalla.

## La pantalla

Ordenada por lo que está peor, no alfabéticamente: un hueco en cero de un producto que sale todos
los días es una preparación frenada dentro de un rato, y uno al 80% no es nada. Con una barra por
renglón, porque veinte renglones de dos números obligan a hacer veinte divisiones mentales.

Arriba, cuatro cifras. La que importa de verdad es **"sin nada arriba"**: los huecos que están
bajos y no se pueden reponer porque en el depósito no hay. Eso no es un problema de depósito: es
que falta mercadería, y lo tiene que ver el que compra.

## Lo que encontraron las pruebas

`pruebas/probar-picking.js`, 38 verificaciones. Once roturas a propósito: **diez cayeron**. Una
se escapó y no por culpa de la prueba —la rotura no rompía nada, porque en JavaScript `null - 0`
da `0` y el número salía bien igual—; rehecha de otra forma, cayó.

Y una falla real, mía, que la prueba agarró antes que nadie: la pantalla miraba **todas** las
tareas de reposición, cerradas incluidas, así que **el primer hueco que se reponía quedaba
marcado como "ya pedido" para siempre** y no se reponía nunca más. Un error así no se ve el
primer día: se ve un mes después, con el hueco vacío y nadie entendiendo por qué la plataforma no
avisó.

El banco que lee las consultas encontró otras tres, todas de instalación: la consulta nueva al
libro necesitaba un **índice declarado** (el emulador se lo inventa, la Firebase real no), y el
módulo nuevo **faltaba en los dos archivos de cliente**, así que una instalación nueva lo habría
escrito vacío sin avisar.

## Lo que queda de la propuesta

De los cinco pasos de `PROPUESTA-PICKING-Y-PACKING.md`, éste cierra los dos primeros. Falta el
packing: bultos numerados, etiqueta y control de salida. No está construido.


## Cómo se llenan los huecos

Primero el **dato**: qué hueco le toca a cada producto, y los dos números. Va en la ficha del
producto, en Almacenamiento, y **también en la planilla**: `hueco_picking`, `minimo_picking` y
`maximo_picking`, que bajan en el archivo modelo y en la exportación del maestro. De a uno en la
ficha sirve para los quince que más se mueven; para doscientos el camino es bajar el maestro,
llenar tres columnas y volver a subirlo, que es el mismo camino que ya usa todo lo demás acá.

Las tres columnas van **arriba del stock mínimo** en la lista, y el orden es el arreglo y no un
gusto: la primera columna cuya palabra encaja se lleva el dato, y `minimo` a secas es del stock
mínimo del producto. Puestas abajo, el stock mínimo se quedaba con `minimo_picking` y el mínimo
del hueco entraba vacío sin que nadie avisara nada. Y son dos cosas distintas: el del hueco dice
cuándo **bajar** mercadería; el stock mínimo, cuándo pedirle al proveedor.

El hueco se guarda en mayúsculas y sin espacios: una posición se nombra igual en toda la
plataforma, y `pick-03` apuntaría a un hueco que no existe sin que nadie entienda por qué la
pantalla dice que ese hueco no está.

"Proponer los mínimos" mira lo que salió los últimos treinta días y propone los dos números, pero
**sólo para los productos que ya tienen hueco**: cuál es el hueco de cada uno es una decisión del
depósito —dónde queda, qué tan cerca de la puerta, qué entra ahí— y eso no se adivina de las
ventas. El orden es: cargar los huecos por planilla, y después pedir que proponga los números.

Después se llena de **mercadería**, y eso lo hace la pantalla sola. El primer día todos los
huecos están en cero, así que van a aparecer todos juntos pidiendo reposición: se mandan las
tareas y los Bros bajan los pallets. De ahí en adelante sólo aparece el que bajó del mínimo.
