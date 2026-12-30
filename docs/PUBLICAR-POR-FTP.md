# Cómo se publica, y cómo se arma un cliente nuevo

## 1. Publicar

Se sube **el contenido de `publico/`** por FTP a la raíz del sitio. Nada más: ni `docs/`,
ni `clientes/`, ni `.git`. No hay que compilar, ni instalar, ni correr ningún comando antes.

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
aislado del de los demás.

1. Crear el proyecto en la consola de Firebase.
2. En Authentication, prender **Correo y contraseña** y también **Google**.
3. Publicar las reglas de `firebase/firestore.rules` y los índices de `firebase/firestore.indexes.json`.
4. Copiar `clientes/_modelo.js` como `clientes/<nombre-del-cliente>.js` y completar la
   configuración y los módulos que ese cliente compró.
   En Authentication hay que prender además el **acceso anónimo**: es con lo que entra un Bro
   por el QR, sin casilla de correo.
5. Subir `publico/` por FTP y, **en lugar de** `publico/js/config.js`, subir el archivo del
   cliente con ese nombre.
6. Crear el usuario admin desde la consola y mandarle el **link de establecer contraseña** que
   Firebase ya trae. No se manda una contraseña por mail: el control no viene de saber la
   contraseña, viene de ser dueño del proyecto.

**El único archivo que cambia entre clientes es ése.** Si algún día hay que tocar otro para que
un cliente ande, es un defecto del diseño y hay que arreglarlo ahí, no en el FTP del cliente.

## 4. Lo que todavía no está, y cuándo conviene hacerlo

Hoy un arreglo hay que subirlo a mano al FTP de cada cliente. Con tres clientes se aguanta;
**a partir de cinco conviene automatizarlo**, con una acción que publique sola al subir un cambio.
Para eso hacen falta las credenciales del FTP guardadas como secretos del repositorio.

**Las credenciales del FTP no van nunca en un archivo del repositorio**, ni siquiera en uno que
no se sube. Van como secreto, y se cambian desde ahí.
