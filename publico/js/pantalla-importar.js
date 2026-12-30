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
    let leido;
    try {
      leido = mirar(await archivo.text());
    } catch (err) {
      avisar(tapa.querySelector('#dicho'), err.message, 'malo');
      return;
    }

    const caja = tapa.querySelector('#lectura');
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
      ${leido.faltan.length ? '' : '<button id="dale" class="boton ancho">Cargar estas filas</button>'}`;

    caja.querySelector('#dale')?.addEventListener('click', async () => {
      const b = caja.querySelector('#dale');
      b.disabled = true;
      b.textContent = 'Cargando…';
      const r = await importar(leido.filas);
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
}
