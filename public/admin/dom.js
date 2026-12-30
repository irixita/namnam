// Crea un elemento. Los textos van siempre como texto (nunca como HTML):
// el panel muestra datos que escriben los clientes.
export function el(doc, etiqueta, atributos = {}, ...hijos) {
  const nodo = doc.createElement(etiqueta);
  for (const [clave, valor] of Object.entries(atributos)) {
    if (valor == null || valor === false) continue;
    if (clave.startsWith('on')) nodo.addEventListener(clave.slice(2), valor);
    else nodo.setAttribute(clave, valor === true ? '' : valor);
  }
  nodo.append(...hijos.flat().filter((h) => h != null && h !== false));
  return nodo;
}

// Un botón que prende y apaga algo, con la etiqueta que se ve cuando está
// prendido. `guardar` recibe el valor nuevo; si falla, todo queda como estaba.
export function interruptor(doc, { activo, etiqueta, clase, textos: [prender, apagar], guardar }) {
  const marca = el(doc, 'span', { class: `marca ${clase}` }, etiqueta);
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const boton = el(doc, 'button', { type: 'button', class: 'boton-enlace', onclick: alternar });
  function dibujar() {
    marca.hidden = !activo;
    boton.textContent = activo ? apagar : prender;
  }
  async function alternar() {
    boton.disabled = true;
    error.textContent = '';
    try {
      await guardar(!activo);
      activo = !activo;
      dibujar();
    } catch (err) {
      error.textContent = err.message;
    }
    boton.disabled = false;
  }
  dibujar();
  return { marca, error, boton };
}
