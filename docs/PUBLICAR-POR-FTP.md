# Cómo se publica, y cómo se arma un cliente nuevo

## 0. La instalación de Sofisticado se publica sola

`sofisticado.uy/bro` **no se sube por FTP**. Se manda el cambio a la rama `main` y:

1. GitHub corre todo el banco de pruebas con el emulador y las reglas de verdad.
2. Si pasa, copia el contenido de `publico/` a la rama `publicado`. Esa rama no se toca a mano.
3. El hosting tiene esa rama instalada en `/bro` (panel → Mi Sitio Web → GIT) y la baja.

Si una prueba falla, no se publica y el sitio sigue como estaba. **Hay que subir `VERSION` en
`publico/sw.js`** cada vez que cambia algo de `publico/`: si no, la publicación se frena sola.

No se suben archivos sueltos a `/bro` por FTP: el hosting los compara contra la rama y el próximo
cambio puede no entrar. Las reglas y los índices de Firestore se siguen publicando aparte, en la
consola de Firebase, y van **antes** que el código que los necesita.

Lo que sigue vale para las instalaciones de otros clientes, que van por FTP.

## 1. Publicar

Se sube **el contenido de `publico/`** por FTP, a la raíz del sitio o a una carpeta propia
(`sofisticado.uy/bro`, por ejemplo: todas las rutas son relativas y la plataforma anda igual).
Nada más: ni `docs/`, ni `pruebas/`, ni `clientes/`, ni `.git`. No hay que compilar, ni
instalar, ni correr ningún comando antes.

**`publico/js/config.js` ya trae la configuración de la instalación de Sofisticado**: se baja el
repositorio y se sube tal cual, sin editar nada. Ése es el único archivo que cambia entre un
cliente y otro, y para otro cliente se copia su archivo de `clientes/` encima de ése ANTES de
subir.

Dos que se pasan por alto: **`.htaccess` empieza con punto**, así que el programa de FTP puede
no mostrarlo si no tiene prendido "ver archivos ocultos", y es el que impide que el service
worker se sirva viejo. Y **`sw.js` se sube siempre, y último**.

**Una carpeta nueva al lado de una instalación vieja:** si en la raíz del mismo dominio quedó
un service worker de antes, ese alcanza también a la carpeta nueva hasta que el de la carpeta
toma el control, que es en la primera visita. Si algo se ve raro la primera vez, una recarga
forzada (Ctrl+Shift+R) lo arregla; en el celular, cerrar la pestaña y volver a abrir.

Lo que se sube la primera vez es todo. Después, sólo los archivos que cambiaron, **más
siempre `sw.js`**, porque es el que avisa a los celulares que hay una versión nueva.

## 2. Sacar una versión nueva

1. Subir el número de `VERSION` en `publico/sw.js`.
2. Subir por FTP los archivos cambiados y `sw.js`.

Eso es todo. La plataforma se fija al abrir, al volver del fondo y cada media hora, y baja una
barra arriba con *"Hay una versión nueva · Actualizar"*. Si el encargado está en medio de un
conteo o un movimiento, el aviso espera a que termine.

**Hace falta HTTPS.** Sin HTTPS el navegador no deja instalar la aplicación ni avisar de
actualizaciones, aunque la plataforma igual funcione.

## 3. Armar un cliente nuevo

Un cliente vendido es **una Firebase propia y una carpeta propia en el FTP**. Su entorno queda
aislado del de los demás. La secuencia completa, paso por paso, está en
[`INSTALAR-UN-CLIENTE.md`](INSTALAR-UN-CLIENTE.md). Lo que toca a la publicación es esto:

1. Copiar `clientes/_modelo.js` como `clientes/<nombre-del-cliente>.js` y completar la
   configuración de su Firebase y los módulos que ese cliente compró.
2. Copiar ese archivo **encima de `publico/js/config.js`**.
3. Subir `publico/` por FTP.

**El único archivo que cambia entre clientes es ése.** Si algún día hay que tocar otro para que
un cliente ande, es un defecto del diseño y hay que arreglarlo ahí, no en el FTP del cliente.

El repositorio trae ese archivo con una instalación de verdad adentro, no con los PONER. Se
eligió así porque la alternativa obligaba a editar un archivo a mano antes de cada publicación,
y un archivo editado a mano un viernes a las ocho de la noche es un error esperando; en Windows,
además, con las extensiones ocultas un renombrado deja `config.js.js` y la plataforma no abre.
El riesgo que queda —clonar para otro cliente y olvidarse del paso 2— se ve en la primera
pantalla, porque aparece el nombre del depósito de otro. El riesgo del camino contrario era
subir una plataforma que no abre y no saber por qué.

## 4. Lo que todavía no está, y cuándo conviene hacerlo

Hoy un arreglo hay que subirlo a mano al FTP de cada cliente. Con tres clientes se aguanta;
**a partir de cinco conviene automatizarlo**, con una acción que publique sola al subir un cambio.
Para eso hacen falta las credenciales del FTP guardadas como secretos del repositorio.

**Las credenciales del FTP no van nunca en un archivo del repositorio**, ni siquiera en uno que
no se sube. Van como secreto, y se cambian desde ahí.
