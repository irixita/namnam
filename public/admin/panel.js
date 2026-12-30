import { alVolverAtras, prepararAtras } from '../atras.js';
import { crearIcono } from '../contador.js';
import { hoyEnNegocio } from '../pedido-reglas.js';
import { renderAjustes } from './ajustes.js';
import { crearAvisos } from './avisos.js';
import { renderCalendario } from './calendario.js';
import { renderCargarPedido, renderRecien } from './cargar-pedido.js';
import { renderClientes } from './clientes.js';
import { crearDeslizar } from './deslizar.js';
import { el } from './dom.js';
import { achicarFoto } from './foto.js';
import { guiaPendiente, mostrarGuia } from './guia.js';
import { desplegados, desplegar, renderPedidos } from './pedidos.js';
import { renderProductos } from './productos.js';
import { sumarDias } from './reglas.js';

const PERSONA = 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5';
const PUERTA = 'M14 4H6v16h8M10 12h11M17 8l4 4-4 4';
const PARA_CARGAR = '/api/admin-pedidos?para_cargar=1';
const INICIO = 'pedidos';
const SIN_CONEXION = 'No hay conexión. Fijate internet y probá de nuevo.';

// Lo que alguien está usando y una recarga le borraría.
const EN_USO = '[data-en-uso], [data-mayorista] details[open]';

async function vistaPedidos(contenedor, contexto) {
  const doc = contenedor.ownerDocument;
  const { memoria, mostrar } = contexto;
  const hoy = hoyEnNegocio(contexto.ahora());
  const { negocio, pedidos } = await contexto.api(`/api/admin-pedidos?desde=${sumarDias(hoy, -30)}&hasta=${sumarDias(hoy, 60)}&abiertos=1`);
  const boton = (texto, clase, onclick) => el(doc, 'button', { type: 'button', class: clase, onclick }, texto);
  const lista = el(doc, 'div', {});
  const volver = (recien = null) => {
    memoria.recien = recien;
    doc.defaultView.scrollTo(0, 0);
    return mostrar();
  };
  const cargar = boton('Cargar pedido', 'boton-principal con-mas cargar-pedido', async () => {
    cargar.disabled = true;
    try {
      const datos = await contexto.api(PARA_CARGAR);
      memoria.recien = null;
      contexto.abrirPantalla(contenedor, renderCargarPedido(doc, { ...contexto, datos, volver, pedirDatos: () => contexto.api(PARA_CARGAR) }));
    } catch (err) {
      error.textContent = err.message;
      cargar.disabled = false;
    }
  });
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  contenedor.append(cargar, error);
  if (memoria.recien) contenedor.append(renderRecien(doc, memoria.recien, hoy, () => volver()));
  contenedor.append(lista);
  renderPedidos(lista, {
    pedidos,
    hoy,
    negocioNombre: negocio.nombre,
    onCambiar: contexto.cambiarPedido,
    errores: contexto.errores,
    resumenHoy: true,
    vacio: 'Todavía no hay pedidos.',
  });
}

// recargable: la vista solo muestra datos, así que puede redibujarse sola
// cuando entra un pedido. Un formulario a medio llenar no lo es.
export const VISTAS = {
  pedidos: { titulo: 'Pedidos', render: vistaPedidos, recargable: true },
  calendario: { titulo: 'Calendario', render: renderCalendario, recargable: true },
  productos: { titulo: 'Productos', render: renderProductos, recargable: true },
  clientes: { titulo: 'Clientes', render: renderClientes, recargable: true },
  ajustes: { titulo: 'Ajustes', render: renderAjustes },
};

const PESTANAS = Object.keys(VISTAS);

export async function iniciarPanel(rootEl, { fetch, ahora, navegador, instalador, storage, achicarFoto: achicar = achicarFoto }) {
  const doc = rootEl.ownerDocument;
  prepararAtras(doc.defaultView);
  const guardando = new Set();
  let vista = INICIO;
  let vigente = 0;
  let cambios = 0;
  let cuerpo = null;
  let aviso = null;
  let irA = null;
  let entra = '';
  let sinGuardar = false;
  let abierta = null;
  let soltarPantalla = null;
  let soltarPestana = null;

  async function api(ruta, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(ruta, {
        method,
        ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
      });
    } catch {
      throw new Error(SIN_CONEXION);
    }
    const datos = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.ok) {
      if (method !== 'GET') sinGuardar = false;
      return datos;
    }
    if (res.status === 401 && ruta !== '/api/admin-login') {
      mostrarIngreso();
      // Sin sesión, este dispositivo tampoco debe seguir recibiendo pedidos.
      quitarAvisos();
    }
    const mensaje = res.status >= 500 && res.status !== 503 ? 'Algo falló. Probá de nuevo en un momento.' : datos?.error;
    throw Object.assign(new Error(mensaje ?? 'Algo falló. Probá de nuevo en un momento.'), {
      status: res.status,
      codigo: datos?.codigo,
      pedido: datos?.pedido,
    });
  }

  // Guarda un cambio avisándole a mostrarVista, que no debe dibujar datos viejos.
  async function cambiar(ruta, body, method = 'PATCH') {
    const envio = api(ruta, { method, body });
    guardando.add(envio);
    try {
      return await envio;
    } finally {
      guardando.delete(envio);
      cambios++;
    }
  }

  const cambiarPedido = async (id, body) => (await cambiar(`/api/admin-pedidos?id=${id}`, body)).pedido;

  const avisos = navegador && crearAvisos({ doc, navegador, api, recargar });
  const contexto = { api, ahora, achicarFoto: achicar, instalador, probarSonido: avisos?.sonar, cambiar, cambiarPedido, recargar, abrirPantalla, mostrar: () => mostrarVista(), mostrarGuia: () => mostrarGuia(rootEl, { storage }), memoria: {}, errores: new Map() };

  // Una pantalla adentro de la vista. "Atrás" hace lo mismo que su flecha, que
  // puede preguntar antes de salir.
  function abrirPantalla(contenedor, nodo) {
    contenedor.replaceChildren(nodo);
    abierta = nodo;
    doc.defaultView.scrollTo(0, 0);
    nodo.querySelector('h2').focus({ preventScroll: true });
    soltarPantalla = alVolverAtras(doc.defaultView, () => {
      nodo.querySelector('[data-volver]').click();
      return !nodo.isConnected;
    });
  }

  // Dibuja la vista aparte y la muestra recién cuando está lista. Si mientras
  // tanto se guardó un cambio, lo leído puede ser viejo: vuelve a leer.
  async function mostrarVista({ silenciosa = false } = {}) {
    const turno = ++vigente;
    const actual = VISTAS[vista];
    if (!silenciosa) {
      soltarPantalla?.();
      sinGuardar = false;
      cuerpo.replaceChildren(el(doc, 'p', { class: 'vacio' }, 'Cargando…'));
    }
    try {
      let nuevo;
      let antes;
      do {
        await Promise.allSettled([...guardando]);
        antes = cambios;
        nuevo = el(doc, 'div', { 'data-contenido': vista });
        await actual.render(nuevo, contexto);
        if (turno !== vigente) return;
      } while (guardando.size || cambios !== antes);
      if (silenciosa && cuerpo.querySelector(EN_USO)) return;
      const abiertos = silenciosa ? desplegados(cuerpo) : [];
      if (entra) nuevo.classList.add(entra);
      entra = '';
      cuerpo.replaceChildren(nuevo);
      desplegar(cuerpo, abiertos);
      aviso.textContent = '';
    } catch (err) {
      if (turno !== vigente || err.status === 401) return;
      if (silenciosa) {
        aviso.textContent = 'No pudimos actualizar la lista. Puede faltar algún pedido nuevo.';
        return;
      }
      cuerpo.replaceChildren(
        el(doc, 'p', { class: 'aviso-error', role: 'alert' }, 'No pudimos cargar esta pantalla. ', err.message),
        el(doc, 'button', { type: 'button', class: 'boton-principal', onclick: () => mostrarVista() }, 'Reintentar')
      );
    }
  }

  async function recargar() {
    if (cuerpo && VISTAS[vista].recargable && !cuerpo.querySelector(EN_USO)) await mostrarVista({ silenciosa: true });
  }

  function mostrarIngreso() {
    vigente++;
    cuerpo = null;
    soltarPantalla?.();
    soltarPestana?.();
    soltarPestana = null;
    avisos?.detener();
    const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
    const password = el(doc, 'input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
    const boton = el(doc, 'button', { type: 'submit', class: 'boton-principal' }, 'Entrar');
    async function entrar(evento) {
      evento.preventDefault();
      boton.disabled = true;
      error.textContent = '';
      try {
        await api('/api/admin-login', { method: 'POST', body: { password: password.value } });
        await mostrarPanel();
      } catch (err) {
        error.textContent = err.message;
        boton.disabled = false;
      }
    }
    rootEl.replaceChildren(
      el(
        doc,
        'form',
        { class: 'ingreso', 'data-ingreso': true, onsubmit: entrar },
        el(doc, 'h1', {}, 'Panel de pedidos'),
        el(doc, 'label', { class: 'campo' }, el(doc, 'span', {}, 'Contraseña'), password),
        error,
        boton
      )
    );
  }

  async function quitarAvisos() {
    try {
      return await avisos?.olvidar();
    } catch (err) {
      console.error('no se pudieron quitar los avisos:', err);
    }
  }

  function cerrarCuenta(tocado) {
    const cuenta = rootEl.querySelector('.cuenta');
    if (cuenta?.open && !cuenta.contains(tocado)) cuenta.open = false;
  }
  doc.addEventListener('pointerdown', (e) => cerrarCuenta(e.target));

  // Con una pantalla abierta o algo escrito sin guardar no se desliza: un
  // roce lo perdería. Para eso están los botones de abajo.
  doc.addEventListener('input', (e) => {
    if (cuerpo?.contains(e.target)) sinGuardar = true;
  });
  const alLado = (hacia) => PESTANAS[PESTANAS.indexOf(vista) + hacia];
  crearDeslizar(doc, {
    mueve: () => (sinGuardar || rootEl.querySelector('[data-en-uso], [data-guia]') ? null : cuerpo),
    hay: (hacia) => Boolean(alLado(hacia)),
    alPasar: (hacia) => irA(alLado(hacia)),
  });

  async function salir() {
    cerrarCuenta();
    try {
      const endpoint = await quitarAvisos();
      // Si esto falla, igual hay que poder salir: el navegador ya no recibe nada.
      if (endpoint) await api('/api/admin-avisos', { method: 'DELETE', body: { endpoint } }).catch(() => {});
      await api('/api/admin-login', { method: 'DELETE' });
      mostrarIngreso();
    } catch (err) {
      aviso.textContent = err.message;
    }
  }

  async function mostrarPanel() {
    const titulo = el(doc, 'h1', {});
    cuerpo = el(doc, 'main', {});
    aviso = el(doc, 'p', { class: 'aviso', role: 'status', 'data-aviso': true });
    const cartelAvisos = el(doc, 'div', { 'data-avisos': true });
    const botones = Object.entries(VISTAS).map(([clave, { titulo: texto }]) =>
      el(doc, 'button', { type: 'button', 'data-vista': clave, onclick: () => elegir(clave) }, texto)
    );
    const elegir = (clave) => {
      if (abierta?.isConnected && !abierta.puedeSalir()) return false;
      const pasos = PESTANAS.indexOf(clave) - PESTANAS.indexOf(vista);
      entra = pasos && (pasos > 0 ? 'entra-derecha' : 'entra-izquierda');
      vista = clave;
      // Desde otra pestaña, "atrás" vuelve a los pedidos.
      if (clave !== INICIO) soltarPestana ??= alVolverAtras(doc.defaultView, () => elegir(INICIO));
      else {
        soltarPestana?.();
        soltarPestana = null;
      }
      contexto.errores.clear();
      titulo.textContent = VISTAS[clave].titulo;
      for (const b of botones) {
        if (b.dataset.vista === clave) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      }
      return mostrarVista();
    };
    irA = elegir;
    rootEl.replaceChildren(
      el(
        doc,
        'header',
        { class: 'encabezado' },
        titulo,
        el(
          doc,
          'details',
          { class: 'cuenta', onkeydown: (e) => e.key === 'Escape' && cerrarCuenta() },
          el(doc, 'summary', { class: 'boton-icono', 'aria-label': 'Tu cuenta' }, crearIcono(doc, PERSONA)),
          el(doc, 'div', { class: 'cuenta__menu' }, el(doc, 'button', { type: 'button', onclick: salir }, crearIcono(doc, PUERTA), 'Cerrar sesión'))
        )
      ),
      aviso,
      cartelAvisos,
      cuerpo,
      el(doc, 'nav', { class: 'navegacion' }, botones)
    );
    await elegir(vista);
    if (cuerpo && guiaPendiente(storage)) mostrarGuia(rootEl, { storage });
    if (cuerpo) await avisos?.iniciar(cartelAvisos);
  }

  // Otra persona pudo cambiar algo mientras esta pantalla estaba guardada.
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') recargar();
  });

  await mostrarPanel();
  return { recargar };
}
