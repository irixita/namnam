const SIN_CONEXION = 'No hay conexión. Fijate internet y probá de nuevo.';
const FALLA = 'Algo falló. Probá de nuevo en un momento.';

// Llama al servidor. Si no sale bien, lanza un error con el texto para mostrar.
export async function enviar(ruta, { method = 'POST', body } = {}) {
  let res;
  try {
    res = await fetch(ruta, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error(SIN_CONEXION);
  }
  const datos = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.ok) return datos;
  throw Object.assign(new Error(res.status >= 500 ? FALLA : (datos?.error ?? FALLA)), { status: res.status });
}

// Un formulario con sus campos ({ texto, ...atributos del input }). Bloquea el
// botón mientras envía y muestra el error sin borrar lo escrito.
export function crearFormulario(doc, { campos, boton: textoBoton, alEnviar }) {
  const form = doc.createElement('form');
  for (const { texto, ...atributos } of campos) {
    const etiqueta = doc.createElement('label');
    etiqueta.className = 'campo';
    const nombre = doc.createElement('span');
    nombre.textContent = texto;
    const input = doc.createElement('input');
    for (const [clave, valor] of Object.entries(atributos)) input.setAttribute(clave, valor);
    etiqueta.append(nombre, input);
    form.appendChild(etiqueta);
  }
  const error = doc.createElement('p');
  error.className = 'formulario-error';
  error.setAttribute('role', 'alert');
  const boton = doc.createElement('button');
  boton.type = 'submit';
  boton.className = 'boton-principal';
  boton.textContent = textoBoton;
  form.append(error, boton);

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    boton.disabled = true;
    error.textContent = '';
    try {
      await alEnviar((nombre) => form.elements.namedItem(nombre).value);
    } catch (err) {
      error.textContent = err.message;
    }
    boton.disabled = false;
  });
  return form;
}

export function renderIngreso(contenedor, { negocioId, onListo }) {
  const doc = contenedor.ownerDocument;
  const form = crearFormulario(doc, {
    campos: [
      { texto: 'Teléfono', name: 'ingreso_telefono', type: 'tel', autocomplete: 'username', required: '' },
      { texto: 'Contraseña', name: 'ingreso_password', type: 'password', autocomplete: 'current-password', required: '' },
    ],
    boton: 'Ingresar',
    alEnviar: async (valor) => {
      await enviar('/api/mayorista-ingreso', {
        body: { negocio_id: negocioId, telefono: valor('ingreso_telefono'), password: valor('ingreso_password') },
      });
      await onListo();
    },
  });
  form.setAttribute('data-ingreso', '');
  const ayuda = doc.createElement('p');
  ayuda.className = 'formulario-ayuda';
  ayuda.textContent = '¿No te acordás la contraseña? Pedile al negocio una invitación nueva. Si ya te mandaron una, volvé a abrir ese link.';
  contenedor.append(form, ayuda);
}
