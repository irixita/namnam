import { crearFormulario, enviar, renderIngreso } from '../ingreso.js';

// La puerta de los mayoristas: entrar, o pedir el acceso. Pedirlo no muestra
// ningún precio: primero lo autoriza el negocio.
export function renderEntrada(rootEl, { negocioId, pedir = false, onListo }) {
  const doc = rootEl.ownerDocument;
  const crear = (etiqueta, texto, clase = '') => {
    const nodo = doc.createElement(etiqueta);
    nodo.textContent = texto;
    nodo.className = clase;
    return nodo;
  };
  const ir = (texto, vista) => {
    const boton = crear('button', texto, 'boton-secundario');
    boton.type = 'button';
    boton.addEventListener('click', vista);
    return boton;
  };

  function ingresar() {
    rootEl.replaceChildren(crear('h1', 'Ingreso de mayoristas'));
    renderIngreso(rootEl, { negocioId, onListo });
    rootEl.append(ir('Todavía no tengo cuenta', solicitar));
  }

  function solicitar() {
    const form = crearFormulario(doc, {
      campos: [
        { texto: 'Tu nombre o el de tu negocio', name: 'nombre', autocomplete: 'organization', maxlength: 80, required: '' },
        { texto: 'Tu WhatsApp, con código de área', name: 'telefono', type: 'tel', autocomplete: 'tel', required: '' },
      ],
      boton: 'Pedir acceso',
      alEnviar: async (valor) => {
        await enviar('/api/mayorista-solicitud', { body: { negocio_id: negocioId, nombre: valor('nombre'), telefono: valor('telefono') } });
        const listo = crear('h1', '¡Listo! Recibimos tu pedido');
        listo.tabIndex = -1;
        rootEl.replaceChildren(listo, crear('p', 'Lo vamos a revisar. Si lo aprobamos, te mandamos por WhatsApp un link para crear tu contraseña y ver los precios.'));
        listo.focus();
      },
    });
    rootEl.replaceChildren(
      crear('h1', 'Quiero comprar por mayor'),
      crear('p', 'Dejanos tus datos. Los precios mayoristas se ven recién cuando aprobamos tu cuenta.'),
      form,
      ir('Ya tengo cuenta', ingresar)
    );
  }

  if (pedir) solicitar();
  else ingresar();
}
