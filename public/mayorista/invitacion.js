import { crearFormulario, enviar } from '../ingreso.js';
import { renderEntrada } from './entrada.js';

const RUTA = '/api/mayorista-invitacion';

function parrafo(doc, texto) {
  const p = doc.createElement('p');
  p.textContent = texto;
  return p;
}

// Muestra el formulario para crear la contraseña. Consultar la invitación no
// la gasta: se usa recién al guardar.
export async function iniciarInvitacion(rootEl, { token, onListo, ...entrada }) {
  const doc = rootEl.ownerDocument;
  // Sin invitación, o si recargó la página: el código ya no está en la barra.
  if (!token) {
    return renderEntrada(rootEl, { onListo, ...entrada });
  }
  rootEl.replaceChildren(parrafo(doc, 'Cargando…'));

  let nombre;
  try {
    ({ nombre } = await enviar(RUTA, { body: { token } }));
  } catch (err) {
    rootEl.replaceChildren(parrafo(doc, err.message));
    if (err.status === 410) return;
    const reintentar = doc.createElement('button');
    reintentar.className = 'boton-principal';
    reintentar.textContent = 'Reintentar';
    reintentar.addEventListener('click', () => iniciarInvitacion(rootEl, { token, onListo }));
    rootEl.appendChild(reintentar);
    return;
  }

  const titulo = doc.createElement('h1');
  titulo.textContent = `Hola, ${nombre}`;
  const form = crearFormulario(doc, {
    campos: [
      { texto: 'Contraseña (8 caracteres o más)', name: 'password', type: 'password', autocomplete: 'new-password' },
      { texto: 'Repetila', name: 'repetida', type: 'password', autocomplete: 'new-password' },
    ],
    boton: 'Crear contraseña',
    alEnviar: async (valor) => {
      const password = valor('password');
      if (password.length < 8) throw new Error('La contraseña tiene que tener 8 caracteres o más.');
      if (password !== valor('repetida')) throw new Error('Las dos contraseñas no coinciden.');
      await enviar(RUTA, { body: { token, password } });
      onListo();
    },
  });
  rootEl.replaceChildren(titulo, parrafo(doc, 'Creá tu contraseña para ver los precios mayoristas. Después vas a entrar con tu teléfono y esta contraseña.'), form);
}
