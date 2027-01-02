# Separar la Bro° original en su propio proyecto

**Esto es una propuesta. No toqué ni una regla ni un dato.**

**DECIDIDO el 2/1/2027: no hay datos en uso en la Bro° original.** Eso saca del
medio la única parte cara. El proyecto nuevo arranca vacío, no hay nada que
exportar, nada que volver a importar y ningún uid que reescribir. Lo que queda
abajo sobre mudar datos ya no aplica; se deja escrito porque explica por qué la
separación se hace en este sentido y no en el otro.

## Qué está pasando hoy

La Bro° original (`sofisticado.uy/bro°`) y esta plataforma **comparten el mismo
proyecto de Firebase**. La original guarda en dos colecciones que cuelgan de la
raíz:

```
/depositos/{uid}      ← el depósito entero de cada persona, en un documento
/altas/{id}
```

Esta plataforma guarda todo bajo `empresas/{empresa}/…`, y sus reglas
(`firebase/firestore.rules`, 706 líneas) **no nombran ninguna de esas dos rutas
en la raíz**. Firestore niega todo lo que ninguna regla permite, y las reglas no
tienen ningún `match` de último recurso.

Resultado: **la app original no puede leer ni escribir nada**. No es que
sincronice mal; no sincroniza. Es lo que vos ya viste.

### Y ahora sé exactamente cuándo se rompió

Leí las reglas de la app original, que están en su propia carpeta
(`firebase/firestore.rules` de la Bro°). Son buenas y son completas: cada uno
entra sólo a su depósito, el plan y la fecha de alta los escribe el servidor una
sola vez, y el aviso de alta es un buzón que nadie puede leer ni reescribir.

El punto es que **publicar un juego de reglas reemplaza el anterior entero**. No
se suman: se pisan. Así que la app original dejó de funcionar **el 1/1/2027 a las
21:03**, el minuto exacto en que publicaste las reglas de esta plataforma. No se
rompió de a poco ni se desconfiguró: la reemplazaron.

Eso es una buena noticia para la separación, porque quiere decir que **en el
proyecto no hay nada mezclado**. No hay que desenredar: la app vieja está afuera
y lo único que falta es darle una casa propia donde sus reglas vuelvan a estar
publicadas.

## Por qué no recomiendo agregarle las reglas

Es el arreglo de tres líneas, y por eso es el tentador:

```
match /depositos/{uid} { allow read, write: if request.auth.uid == uid; }
match /altas/{id}      { allow read, write: if request.auth != null; }
```

Andaría. Y sin embargo:

**1. Es justo el muro que te hizo empezar de nuevo.** En el arranque del proyecto
quedó escrito el motivo: en la original el depósito colgaba de la persona
(`bro_cuentas/{uid}`, hoy `depositos/{uid}`), así que el encargado no veía el
trabajo del Bro, y el guardado reescribía el depósito entero con un candado de un
solo escritor, así que con tres Bros el segundo no podía guardar. Volver a
abrirle la puerta a ese modelo es pagar de nuevo el problema que ya pagaste.

**2. Dos modelos en una base se contagian.** Cada vez que se toquen las reglas
hay que acordarse de las dos formas. Ya pasó una vez en este proyecto: dos
bloques viejos de clientes y pedidos, escritos cuando el módulo no existía,
convivían con los nuevos, y **el más permisivo mandaba y aflojaba todo**. Lo
agarró el banco como "un vendedor pudo mandar el pedido a preparación". Lo mismo
va a pasar acá, y la próxima vez puede no agarrarlo nadie.

**3. Los clones.** La plataforma se va a clonar con una Firebase por cliente a
medida que se venda. Si el proyecto lleva adentro la app vieja, cada clon nace
con ella: colecciones que ese cliente no usa, reglas que nadie entiende, y un
día alguien pregunta qué es `/depositos` y no hay quien conteste.

**4. `allow write` sobre un documento entero no tiene vuelta atrás.** Es lo
contrario de lo que sostiene esta plataforma, donde el libro es append-only y ni
el admin lo toca.

## Lo que propongo

**Un proyecto de Firebase propio para la Bro° original.** Se llama, por ejemplo,
`bro-original`, y queda igual a como está hoy: mismo modelo, mismas colecciones,
mismas reglas de ella. No se migra nada de forma: se mudan los datos tal cual.

Lo que cambia en la app original es **un archivo**: su configuración de Firebase.
Nada de su código.

### Por qué así y no al revés

Mover la app VIEJA y dejar quieta la nueva, y no al revés. Tres razones, y la
tercera es la que manda:

- La plataforma nueva ya tiene reglas publicadas, ocho índices creados y su
  configuración dentro del archivo que se sube. Moverla es mover todo eso.
- La original no va a crecer más: lo que se mude queda mudado para siempre.
- **Los usuarios.** Las cuentas viven en el proyecto, no en la base. Si se muda
  la plataforma nueva, cada encargado y cada Bro pierde su cuenta. Si se muda la
  original, el que pierde la cuenta es el de la app que estamos dando de baja.

### Qué pasa con la gente que hoy usa la original

Acá necesito que me digas algo: **¿hay alguien usándola hoy con datos que le
importen?**

- **Si no**: el proyecto nuevo arranca vacío, se cambia la configuración, y listo.
  Es media hora.
- **Si sí, pero son pocos**: cada uno vuelve a entrar una vez en el proyecto
  nuevo y se le copian sus dos colecciones. Se hace de a uno y se verifica de a
  uno.
- **Si sí, y son varios**: hay que exportar y volver a importar, y **los uid
  cambian**, porque son de Auth y no de la base. Eso significa reescribir la
  clave de cada documento de `/depositos`. Se puede, pero es el único camino de
  los tres que toca datos de verdad, y no lo haría sin mostrarte antes, documento
  por documento, qué se mueve y adónde.

## Lo que hace falta de tu lado, ahora que no hay datos

1. **Crear el proyecto nuevo en la consola**, con Firestore y Authentication
   (correo y contraseña, que es como entra la app original).
2. **Publicar ahí las reglas de la Bro°**, que ya existen y están escritas: el
   archivo `firebase/firestore.rules` de su propia carpeta. No hay que escribir
   ninguna regla nueva.
3. **Instalar la extensión Trigger Email** en el proyecto nuevo. Ojo con ésta,
   que es la que se olvida: la colección `altas` no la lee la app, la lee esa
   extensión para mandarte el aviso de cada alta nueva a
   `hola@sofisticado.uy`. Si el proyecto nuevo no la tiene, **las altas van a
   seguir funcionando y los avisos no van a llegar nunca, sin un solo error**.
   Es exactamente la clase de falla que se descubre seis meses después.
4. **Pasarme su configuración web**, que no es secreta y se versiona.

Con eso te dejo armado el bloque de configuración listo para reemplazar.

## Un detalle que conviene arreglar de paso

La copia de la app original que tengo acá tiene la configuración **sin
completar**: dice `PONER-LA-API-KEY`, `PONER-EL-PROJECT-ID` y así. O sea que la
configuración de verdad vive **solamente** en el archivo que está subido a tu
hosting, escrita a mano alguna vez, y no en ninguna copia del código.

Es justo el problema que ya decidiste sacar de esta plataforma: *un paso manual
antes de cada publicación es un error esperando*. Si algún día hay que volver a
subir la app original, el que la suba va a pisar la configuración con los
`PONER` y la app va a dejar de abrir, sin que nada diga por qué.

Ya que hay que tocar ese bloque igual para la mudanza, lo dejaría con la
configuración del proyecto nuevo **escrita adentro**, como se hizo acá.

## Lo que NO propongo, y por qué

- **Tocar las reglas de esta plataforma.** Me pediste consultarte y además no
  hace falta: la separación no les agrega ni una línea. Quedan como están.
- **Borrar nada de la original.** Mientras no esté andando en su proyecto nuevo,
  sus datos se quedan donde están. Se copian, no se mueven.
- **Reescribir la app original** para que use el modelo nuevo. Esa app muere; lo
  que vale de ella ya está acá. Reescribirla es trabajo pagado dos veces.
