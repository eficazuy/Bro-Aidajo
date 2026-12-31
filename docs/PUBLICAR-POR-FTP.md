# Cómo se publica, y cómo se arma un cliente nuevo

## 1. Publicar

Se sube **el contenido de `publico/`** por FTP, a la raíz del sitio o a una carpeta propia
(`sofisticado.uy/bro`, por ejemplo: todas las rutas son relativas y la plataforma anda igual).
Nada más: ni `docs/`, ni `pruebas/`, ni `clientes/`, ni `.git`. No hay que compilar, ni
instalar, ni correr ningún comando antes.

En lugar de `publico/js/config.js`, que tiene los PONER, se sube el archivo del cliente
renombrado a `config.js`. Es el único archivo que cambia entre un cliente y otro.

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
2. Subir `publico/` por FTP y, **en lugar de** `publico/js/config.js`, subir el archivo de ese
   cliente con ese nombre.

**El único archivo que cambia entre clientes es ése.** Si algún día hay que tocar otro para que
un cliente ande, es un defecto del diseño y hay que arreglarlo ahí, no en el FTP del cliente.
Y `publico/js/config.js` se queda siempre con los PONER: así una copia que se publique sin
completar no escribe en la base de datos de otro cliente.

## 4. Lo que todavía no está, y cuándo conviene hacerlo

Hoy un arreglo hay que subirlo a mano al FTP de cada cliente. Con tres clientes se aguanta;
**a partir de cinco conviene automatizarlo**, con una acción que publique sola al subir un cambio.
Para eso hacen falta las credenciales del FTP guardadas como secretos del repositorio.

**Las credenciales del FTP no van nunca en un archivo del repositorio**, ni siquiera en uno que
no se sube. Van como secreto, y se cambian desde ahí.
