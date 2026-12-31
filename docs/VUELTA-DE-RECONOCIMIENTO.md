# La vuelta de reconocimiento, contra la Firebase de verdad

Las 778 verificaciones corren contra el emulador. El emulador es honesto en casi todo y miente
en tres cosas, siempre las mismas, y las tres aparecen recién el día de la instalación:

1. **Inventa los índices al vuelo.** Una consulta sin índice pasa en el emulador y en
   producción devuelve un error con un link para crearlo. (Ya hay un banco que lee el código y
   los compara contra `firestore.indexes.json`, pero sólo ve lo que están escrito en el código:
   la prueba de verdad es abrir la pantalla.)
2. **No tiene latencia.** Acá todo contesta en milisegundos. En la vida real hay un segundo o
   dos, y es justo el rato donde se tocan dos veces los botones.
3. **No tiene un celular de verdad en la mano**, con la cámara, el lector, los guantes y el sol
   de frente.

Esta vuelta es para eso. Son veinte minutos y se hace **una vez, entera, en orden**, porque
cada paso deja parado lo que el siguiente necesita.

---

## Antes de empezar

- [ ] **Subir los 14 archivos de la Etapa 5 por FTP** (la lista está en el mensaje del chat).
- [ ] **Republicar las reglas**: `firebase/firestore.rules`, pegadas enteras en la consola de
      Firebase → Firestore → Reglas → Publicar. Las de la Etapa 3 y las de la 5 van juntas en
      ese mismo pegado, porque es el archivo completo.
- [ ] **Publicar los índices**: consola → Firestore → Índices. Si alguno falta, la plataforma te
      lo va a decir con un link que lo crea solo; tarda unos minutos en quedar listo.
- [ ] Abrir la plataforma y **forzar la versión nueva**: si el pie no dice `2.16.0`, recargá con
      la pantalla cerrada y vuelta a abrir, o entrá una vez en modo incógnito.

Tené a mano **la consola del navegador abierta** (F12 en la PC). Lo que se busca ahí es una sola
clase de mensaje: el que dice *"The query requires an index"*. Si aparece, copiá el link, creá
el índice y seguí: no es un error de la plataforma, es un índice que falta.

---

## La vuelta, paso por paso

### 1. Entrar y mirar el tablero
- [ ] Entra con tu usuario y el tablero carga.
- [ ] El menú de la izquierda muestra **Ajustes**, entre Tareas e Inventarios.
- [ ] En el pie dice **2.16.0**.

> **Si el tablero queda en blanco**: índice faltante. Mirá la consola.

### 2. Una posición entera
- [ ] Posiciones → Nueva. Pasillo 09, módulo 04, **nivel C**, hueco 03. El nombre que se arma
      arriba tiene que decir **09-04-C-03**.
- [ ] Más abajo, cargá **peso máximo 400**, **altura 150**, lado izquierdo, y **destildá** las
      dos casillas de mezcla. Guardá.
- [ ] Volvé a abrirla. Tiene que seguir diciendo **09-04-C-03**, con los 400, los 150, el lado y
      las dos casillas destildadas. *Esta es la falla 5.1 y 5.2 de la auditoría: si el nombre
      cambió o los campos volvieron a cero, no se subió el archivo nuevo.*
- [ ] Cambiale la zona y guardá. Nada más tiene que haber cambiado.

### 3. Lo que el hueco aguanta
- [ ] Pallets → Armar uno en 09-04-C-03. Entra.
- [ ] Armá **otro** en la misma posición. Tiene que frenarte diciendo que entra uno y ya hay uno.
- [ ] Subile al primero unas unidades de un producto. Entra.
- [ ] Subile **otro producto distinto** al mismo pallet. Tiene que frenarte por la mezcla.
- [ ] Subile una cantidad que pase los 400 kg (si el producto tiene peso cargado). Tiene que
      frenarte por el peso.

### 4. El celular, con el celular en la mano
> Esto **no se puede hacer desde la PC**. Es el paso que más encuentra.

- [ ] Entrá al terminal desde el celular, escaneando el QR.
- [ ] Abrí una posición y tocá **Poner algo acá**. En el campo del producto, **escaneá el código
      de barras de una caja** con el botón de cámara. Tiene que entender el producto y, si
      escaneaste el código de la caja, **elegir la caja** en el embalaje, no "Unidad".
- [ ] Escaneá ahí mismo la **etiqueta de una posición**. Tiene que decirte *"escaneaste la
      posición tal y acá va un producto"*.
- [ ] Guardá un movimiento de verdad. Fijate que la cantidad que entró sea la que esperabas:
      si escaneaste una caja de doce y entró 1, hay algo mal.
- [ ] **Probalo con el celular en modo avión**, parado donde no haya señal: tenés que poder
      seguir cargando. Al volver la señal, lo cargado tiene que aparecer en la PC.
- [ ] Con el modo avión puesto, probá **mover un pallet que nunca escaneaste en ese teléfono**.
      Tiene que decirte que escanees su etiqueta con señal una vez. *No tiene que decir nada en
      inglés.*

### 5. El ajuste que pide permiso
- [ ] Desde el celular, en una posición con mercadería, tocá **Sacar** y elegí el motivo
      "Rotura". Tiene que decirte que **quedó anotado y lo resuelve el encargado**.
- [ ] Desde el celular, probá sacar mercadería **sin poner a qué posición va**. Tiene que
      frenarte diciendo que eso lo hace el encargado.
- [ ] En la PC, entrá a **Ajustes**. Tiene que estar la solicitud, con tu nombre de Bro, la
      posición, el motivo y la hora.
- [ ] Aprobala. El stock se mueve y la solicitud queda en "aprobado".
- [ ] Mirá **El libro**: el movimiento de ajuste tiene que estar firmado por el admin, no por el
      Bro.

> **Si el ajuste del celular entró directo al stock**, las reglas no se republicaron.

### 6. Una carga con sus tres números
- [ ] Cargas → anunciá una con una línea, con un lote anunciado.
- [ ] Contala: poné el total, y abajo **dañadas** y **rechazadas** (por ejemplo 100, 8 y 2).
- [ ] Escribí un **lote distinto** del anunciado, que es lo que pasa cuando la caja trae otro.
- [ ] Cerrá el control e ingresala.
- [ ] Tienen que haber entrado **90 al depósito**, **8 a CUARENTENA** y **ninguna de las 2
      rechazadas**. La plataforma te lo avisa al terminar.
- [ ] Buscá el producto en "Lo que hay": el lote tiene que ser **el que escribiste vos**, no el
      del remito.
- [ ] Armá un pedido con ese producto: la plataforma **no te tiene que ofrecer** lo que está en
      cuarentena.

### 7. El inventario que pasa por los huecos vacíos
- [ ] Inventarios → abrí uno de todo el depósito.
- [ ] En la lista de líneas tienen que aparecer **posiciones sin producto**: son los huecos que
      la plataforma da por vacíos.
- [ ] Desde el celular, confirmá uno vacío poniendo 0.
- [ ] En un hueco vacío donde **sí haya algo**, usá "Apareció algo acá". Poner un número en la
      línea vacía tiene que frenarte y mandarte ahí.

### 8. El pallet y su contador
- [ ] Abrí un pallet y anotá cuántas unidades dice que tiene.
- [ ] Sacale unidades con un ajuste, o movelas a otro lado.
- [ ] Volvé a abrirlo: el número tiene que haber **cambiado solo**.

### 9. Una planilla fea, de las de verdad
- [ ] Armá un CSV con sólo dos columnas: `Código;Descripción`, y dos filas.
- [ ] Productos → Importar. Tiene que entender que **Código es el SKU** y no pedirte nada más.
- [ ] Agregale una columna `Unidad` con el valor **CJ**. Esa fila tiene que quedar
      **rechazada**, diciendo que no entiende la unidad.

### 10. El cierre
- [ ] Mirá **El libro** de punta a punta: cada movimiento del día tiene que tener nombre y hora.
- [ ] Bajate el stock a planilla y comparalo con lo que hiciste. Tiene que cerrar.

---

## Qué anotar

Por cada paso que falle, tres cosas y nada más:

1. **Dónde** estabas (pantalla, y si era la PC o el celular).
2. **Qué hiciste** (el toque exacto).
3. **Qué dijo la plataforma**, textual, y si había algo en rojo en la consola.

Con eso alcanza para reproducirlo acá y escribir la prueba antes del arreglo. Sin eso, lo que
sigue es adivinar.

## Lo que esta vuelta no cubre, y hay que saberlo

- **Dos personas de verdad al mismo tiempo.** Se probó con dos celulares contra el emulador,
  cortando la señal; con gente real y una red real puede aparecer algo más. Vale la pena repetir
  los pasos 4 y 5 con dos teléfonos a la vez.
- **Volumen.** Todo esto corre con decenas de documentos. Con diez mil productos y un año de
  movimientos, lo que hay que mirar es cuánto tarda en abrir "Lo que hay" y el libro.
- **El lector de pistola**, si hay uno: manda un Enter al final, y eso en un formulario cuenta
  como escaneo y no como enviar. Está contemplado, pero nunca se probó con un lector físico.
