// La pantalla de subir una planilla.
//
// En tres tiempos, y el del medio es el que importa: PRIMERO SE MUESTRA QUÉ
// ENTENDIÓ, y recién después se toca la base. En cuatrocientas filas nadie mira
// fila por fila, así que la revisión tiene que ser de las columnas, no de los
// datos.

import { esc, numero, hoja, avisar } from './ui.js';

export function pantallaDeImportar({ titulo, modelo, mirar, importar, alTerminar }) {
  const tapa = hoja(`
    <h2>${esc(titulo)}</h2>
    <p class="bajada">Vale CSV, y también el .csv que exporta Excel. Antes de guardar nada te muestro qué entendí de cada columna.</p>
    <button id="modelo" class="boton callado ancho">Bajar el archivo modelo</button>
    <div class="campo" style="margin-top:18px">
      <span>Tu planilla</span>
      <label class="elegir" for="archivo"><strong>Elegir el archivo</strong><em id="comollama">Ninguno todavía</em></label>
      <input id="archivo" type="file" accept=".csv,text/csv,text/plain" hidden>
    </div>
    <div id="lectura"></div>
    <div id="dicho" class="aviso" style="margin:14px 0" hidden></div>
    <button id="cerrar" class="boton callado ancho">Cerrar</button>`, { ancha: true });

  tapa.querySelector('#modelo').onclick = modelo;
  tapa.querySelector('#cerrar').onclick = () => { tapa.remove(); };

  tapa.querySelector('#archivo').onchange = async (e) => {
    const archivo = e.target.files[0];
    if (!archivo) return;
    tapa.querySelector('#comollama').textContent = archivo.name;
    const texto = await archivo.text();
    // Lo que la persona contestó sobre cada columna dudosa, campo → 'miles' o
    // 'decimal'. Se guarda acá y la planilla se vuelve a mirar con eso puesto:
    // así lo que se ve en pantalla es lo que se va a guardar, y no dos cuentas
    // distintas hechas en dos momentos.
    const comoSeLee = {};
    let leido;
    const mirarDeNuevo = () => { leido = mirar(texto, comoSeLee); };
    try {
      mirarDeNuevo();
    } catch (err) {
      avisar(tapa.querySelector('#dicho'), err.message, 'malo');
      return;
    }

    const caja = tapa.querySelector('#lectura');
    const pintar = () => {
      const entendido = Object.entries(leido.mapa)
        .map(([campo, i]) => `<li><strong>${esc(leido.encabezados[i])}</strong> → ${esc(leido.rotulos[campo] || campo)}</li>`).join('');
      const ignoradas = leido.encabezados
        .map((h, i) => (Object.values(leido.mapa).includes(i) ? null : h))
        .filter((h) => h && String(h).trim());

      caja.innerHTML = `
        <div class="tarjeta" style="margin:18px 0">
          <h3>Esto entendí</h3>
          <p class="al-margen" style="margin:6px 0 14px">${numero(leido.cuantas)} ${leido.cuantas === 1 ? 'fila' : 'filas'} debajo del encabezado.</p>
          <ul class="lectura">${entendido}</ul>
          ${ignoradas.length ? `<p class="al-margen" style="margin-top:12px">No uso estas columnas: ${esc(ignoradas.join(', '))}.</p>` : ''}
          ${leido.faltan.length ? `<div class="aviso malo" style="margin-top:14px">Falta lo más importante: ${esc(leido.faltan.join(', '))}. Fijate que el encabezado esté en la primera fila.</div>` : ''}
        </div>
        ${dudosas(leido.dudas)}
        ${leido.faltan.length ? '' : `<button id="dale" class="boton ancho"${leido.dudas.length ? ' disabled' : ''}>Cargar estas filas</button>`}`;

      // LAS DUDAS SE CONTESTAN Y LA PLANILLA SE VUELVE A MIRAR.
      //
      // Contestar no guarda nada: recalcula la lectura y la vuelve a mostrar, con
      // la columna ya resuelta fuera de la lista. El botón de cargar revive solo
      // cuando no queda ninguna.
      for (const b of caja.querySelectorAll('[data-duda]')) {
        b.addEventListener('click', () => {
          comoSeLee[b.dataset.duda] = b.dataset.lee;
          mirarDeNuevo();
          pintar();
        });
      }

      caja.querySelector('#dale')?.addEventListener('click', async () => {
        const b = caja.querySelector('#dale');
        b.disabled = true;
        b.textContent = 'Cargando…';
        const r = await importar(leido.filas, comoSeLee);
        b.remove();
        caja.insertAdjacentHTML('beforeend', `
          <div class="aviso ${r.rechazadas.length ? '' : 'bien'}" style="margin-top:16px">
            ${numero(r.creados)} ${r.creados === 1 ? 'nuevo' : 'nuevos'}, ${numero(r.actualizados)} ${r.actualizados === 1 ? 'actualizado' : 'actualizados'}${r.rechazadas.length ? `, ${numero(r.rechazadas.length)} sin cargar` : ''}.
          </div>
          ${r.rechazadas.length ? `<div class="tarjeta" style="margin-top:14px">
            <h3>Lo que no entró, y por qué</h3>
            <ul class="lectura">${r.rechazadas.slice(0, 40).map((x) => `<li>Fila ${x.fila}, ${esc(x.que)}: ${esc(x.porque)}</li>`).join('')}</ul>
            ${r.rechazadas.length > 40 ? `<p class="al-margen">Y ${numero(r.rechazadas.length - 40)} más.</p>` : ''}
          </div>` : ''}`);
        alTerminar();
      });
    };
    pintar();
  };
}

/**
 * LA PREGUNTA POR UN NÚMERO QUE SE PUEDE LEER DE DOS MANERAS.
 *
 * Acá el punto separa los miles, así que "1.250" kilos son mil doscientos
 * cincuenta. Y a veces lo son. Pero una caja de un kilo y cuarto escrita así
 * por un proveedor que usa la coma al revés también existe, y entra mil veces
 * más pesada. Antes se guardaba la primera lectura sin decir una palabra, que
 * es peor que frenar: un peso mil veces más grande no rompe nada hasta el día
 * que alguien arma un pallet con él.
 *
 * Se pregunta UNA VEZ POR COLUMNA, no fila por fila: una planilla viene de un
 * proveedor con una forma de escribir, y el que contesta cuatrocientas veces
 * deja de mirar a la tercera. Pero las filas se muestran, porque son la prueba
 * de qué se está decidiendo. Y las dos lecturas van con su número hecho, no con
 * el nombre de la regla: "1250 kg" y "1,25 kg" se eligen mirando; "el punto es
 * separador de miles" hay que traducirlo.
 */
/**
 * El número SIN el separador de miles, que es justo el que está en discusión.
 *
 * `numero()` escribe mil doscientos cincuenta como "1.250", que es idéntico a
 * lo que vino en la planilla: los dos botones decían lo mismo y no había nada
 * que elegir. Acá se escribe "1250" y "1,25", que se distinguen de un vistazo
 * y a un metro de distancia.
 */
const comoQueda = (n) => String(n).replace('.', ',');

function dudosas(dudas) {
  if (!dudas || !dudas.length) return '';
  return dudas.map((d) => {
    const cuantas = d.filas.length;
    const muestra = d.filas.slice(0, 6)
      .map((f) => `<li>Fila ${numero(f.fila)}: <strong>${esc(f.escrito)}</strong></li>`).join('');
    const una = d.filas[0];
    return `
      <div class="tarjeta duda" style="margin:0 0 18px">
        <h3>El ${esc(d.rotulo.toLowerCase())} se puede leer de dos maneras</h3>
        <p class="al-margen" style="margin:6px 0 12px">
          ${numero(cuantas)} ${cuantas === 1 ? 'fila escribe' : 'filas escriben'} el ${esc(d.rotulo.toLowerCase())} con un punto,
          y acá el punto separa los miles. Decime cómo lo escribió quien te mandó la planilla.
        </p>
        <ul class="lectura">${muestra}</ul>
        ${cuantas > 6 ? `<p class="al-margen">Y ${numero(cuantas - 6)} más.</p>` : ''}
        <div class="dos" style="margin-top:14px">
          <button class="boton callado" data-duda="${esc(d.campo)}" data-lee="miles">
            Son miles<em>${esc(una.escrito)} es ${esc(comoQueda(una.comoMiles))}</em>
          </button>
          <button class="boton callado" data-duda="${esc(d.campo)}" data-lee="decimal">
            Son decimales<em>${esc(una.escrito)} es ${esc(comoQueda(una.comoDecimal))}</em>
          </button>
        </div>
      </div>`;
  }).join('');
}
