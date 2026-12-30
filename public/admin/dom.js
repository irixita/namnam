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
