import { esFechaCalendarioValida, seleccionValida, sumarDias } from '../pedido-reglas.js';

// Lee un mensaje de WhatsApp y arma lo que se entiende de un pedido. No
// adivina: lo que no está claro queda en `revisar` para que alguien lo mire.

export const llano = (texto) => String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const NUMEROS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, veinte: 20 };
const VACIAS = new Set('a al con de del e el en la las lo los o para por que x y mas eleccion hasta quiero queria'.split(' '));
// Palabras de medida: no dicen de qué producto se habla.
const MEDIDAS = new Set(['docena', 'kilo', 'kg', 'bandeja', 'combo', 'promo', 'porcion']);
const NO_ES_PEDIDO = new Set(['consulta', 'pregunta', 'pedido', 'abrazo', 'beso', 'saludo', 'favor', 'rato', 'persona', 'dia', 'vez']);
const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// "especiales" y "especial", "carnes" y "carne" quedan iguales.
const raiz = (palabra) => palabra.replace(/e?s$/, '').replace(/e$/, '');
const palabras = (texto) =>
  (llano(texto).match(/[a-z]+/g) ?? []).filter((p) => !VACIAS.has(p) && !(p in NUMEROS)).map(raiz);

// Saca del texto el día y devuelve los dos.
function sacarFecha(texto, hoy) {
  let fecha = null;
  const probar = (patron, leer) => {
    texto = texto.replace(patron, (...partes) => {
      fecha ??= leer(...partes);
      return ' ';
    });
  };
  texto = texto.replace(/\b(a|por|de|en) la manana\b/g, ' ');
  const anio = Number(hoy.slice(0, 4));
  const conMes = (dia, mes) => {
    const enAnio = (a) => `${a}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    // En diciembre, "el 3 de enero" es del año que viene.
    return [enAnio(anio), enAnio(anio + 1)].find((f) => esFechaCalendarioValida(f) && f >= hoy && f <= sumarDias(hoy, 180)) ?? null;
  };
  probar(/\bpasado manana\b/g, () => sumarDias(hoy, 2));
  probar(/\bmanana\b/g, () => sumarDias(hoy, 1));
  probar(/\bhoy\b/g, () => hoy);
  probar(/\b(\d{1,2})\s*[/-]\s*(\d{1,2})(\s*[/-]\s*\d{2,4})?\b/g, (_, dia, mes) => conMes(dia, mes));
  probar(new RegExp(`\\b(\\d{1,2}) de (${MESES.join('|')})\\b`, 'g'), (_, dia, mes) => conMes(dia, MESES.indexOf(mes) + 1));
  probar(new RegExp(`\\b(${DIAS.join('|')})( \\d{1,2}\\b(?! (?:de )?[a-z]))?`, 'g'), (_, dia) =>
    [1, 2, 3, 4, 5, 6, 7].map((n) => sumarDias(hoy, n)).find((f) => new Date(`${f}T00:00:00Z`).getUTCDay() === DIAS.indexOf(dia))
  );
  return { texto, fecha };
}

const principalDe = (producto) => palabras(producto.nombre).find((p) => !MEDIDAS.has(p));

// Un trozo por cada cantidad: "dos sorrentinos y | una torta de chocolate". Y
// otro si después de una coma o una "y" se nombra otro producto sin cantidad.
function trozos(texto, productos) {
  const principales = new Set(productos.map(principalDe));
  const partes = [];
  const abrir = (cantidad) => partes.push({ cantidad, tamano: null, texto: '', principal: null });
  abrir(null);
  let corta = false;
  for (const [ficha, , tamano] of texto.matchAll(/(\bx\s*(\d+))\b|\d+|[a-z]+|\n|[^\sa-z\d]/g)) {
    const numero = /^\d+$/.test(ficha) ? Number(ficha) : Object.hasOwn(NUMEROS, ficha) ? NUMEROS[ficha] : null;
    const nombra = /^[a-z]/.test(ficha) && !tamano && principales.has(raiz(ficha)) ? raiz(ficha) : null;
    if (numero !== null && !tamano) abrir(numero);
    else if (nombra && corta && partes.at(-1).principal && partes.at(-1).principal !== nombra) abrir(null);
    const actual = partes.at(-1);
    actual.principal ??= nombra;
    if (tamano) actual.tamano = Number(tamano);
    actual.texto += ` ${ficha}`;
    corta = /^(y|\n|[^a-z\d])$/.test(ficha) || (corta && (VACIAS.has(ficha) || MEDIDAS.has(raiz(ficha))));
  }
  return partes.map((t) => ({
    ...t,
    texto: t.texto.replace(/\s+/g, ' ').replace(/ ([^a-z\d])/g, '$1').trim(),
    palabras: new Set(palabras(t.texto)),
  }));
}

// De a cuántos se vende: "2 pizzas muzzarella" y "Clásicos x 8", pero no "Combo: 3 docenas de…".
const deACuantos = (nombre) => Number(llano(nombre).match(/^(\d+)\b|\bx (\d+)$/)?.slice(1).find(Boolean) ?? 0);

const sinPuntas = (texto) => {
  const suyas = texto.split(' ').map((p) => p.replace(/[^a-z\d]+$/, ''));
  while (suyas.length && (!suyas.at(-1) || VACIAS.has(suyas.at(-1)))) suyas.pop();
  return `"${suyas.join(' ')}"`;
};

// Qué producto es y cuántos. Devuelve null si no habla de ninguno, y sin
// `producto` si no se puede saber cuál o la cantidad no da justa.
function buscarProducto(trozo, productos) {
  const hay = productos.flatMap((producto) => {
    const suyas = [...new Set(palabras(producto.nombre))];
    const principal = principalDe(producto);
    if (!principal || !trozo.palabras.has(principal)) return [];
    const coinciden = suyas.filter((p) => trozo.palabras.has(p)).length;
    return [{ producto, principal, coinciden, entero: coinciden === suyas.length }];
  });
  if (!hay.length) return null;
  const conCantidad = hay.flatMap((x) => {
    const numero = deACuantos(x.producto.nombre);
    const pedida = trozo.cantidad ?? 1;
    if (trozo.tamano) return numero === trozo.tamano ? [{ ...x, cantidad: pedida }] : [];
    const porDocena = !numero && palabras(x.producto.nombre).includes('docena') && !trozo.palabras.has('docena');
    const trae = porDocena ? 12 : numero || 1;
    if (trozo.cantidad === null) return [{ ...x, cantidad: 1 }];
    return pedida % trae === 0 ? [{ ...x, cantidad: pedida / trae }] : [];
  });
  const mejores = conCantidad.filter((x) => x.coinciden === Math.max(...conCantidad.map((y) => y.coinciden)));
  const [elegido, ...otros] = mejores.length > 1 ? mejores.filter((x) => x.entero) : mejores;
  if (elegido && !otros.length) return elegido;
  return { palabra: trozo.texto.split(' ').find((p) => raiz(p.replace(/[^a-z]/g, '')) === hay[0].principal)?.replace(/[^a-z]/g, '') };
}

// Los sabores que nombra el trozo. Si nombra "jamón, queso y nuez", no cuenta "jamón y queso".
function buscarSabores(trozo, producto) {
  const todos = producto.opciones.map((o) => ({ ...o, suyas: [...new Set(palabras(o.nombre))] }));
  const enteros = todos.filter((o) => o.suyas.length && o.suyas.every((p) => trozo.palabras.has(p)));
  if (enteros.length) {
    return enteros.filter((o) => !enteros.some((otro) => otro.suyas.length > o.suyas.length && o.suyas.every((p) => otro.suyas.includes(p))));
  }
  const propias = new Set(palabras(producto.nombre));
  const parecidos = todos.filter((o) => o.suyas.some((p) => trozo.palabras.has(p) && !propias.has(p)));
  return parecidos.length === 1 ? parecidos : [];
}

// {opcionId: cantidad}, o null si lo que dice el mensaje no alcanza.
function repartir(trozo, siguientes, producto, cantidad) {
  const total = cantidad * (producto.unidades ?? 1);
  const suma = {};
  for (const siguiente of siguientes) for (const o of buscarSabores(siguiente, producto)) suma[o.id] = (suma[o.id] ?? 0) + siguiente.cantidad;
  if (!siguientes.length) {
    const nombrados = buscarSabores(trozo, producto);
    if (nombrados.length === 1) suma[nombrados[0].id] = total;
    else if (nombrados.length === total) for (const o of nombrados) suma[o.id] = 1;
  }
  const vale =
    Object.values(suma).reduce((a, b) => a + b, 0) === total &&
    (producto.reparto_opciones === 'independiente' ||
      seleccionValida({ cantidad, unidades: producto.unidades, opciones: producto.opciones, maxOpciones: producto.max_opciones, repartoOpciones: producto.reparto_opciones, seleccion: suma }));
  return vale ? suma : null;
}

const escapar = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buscarCliente(original, clientes) {
  const texto = llano(original).replace(/\bhola[,!]? [a-z]+/g, ' ');
  const nombra = (nombre) => new RegExp(`\\b${escapar(llano(nombre))}\\b`).test(texto);
  const enteros = clientes.filter((c) => nombra(c.nombre));
  const hay = enteros.length ? enteros : clientes.filter((c) => c.nombre.split(' ')[0].length > 2 && nombra(c.nombre.split(' ')[0]));
  if (hay.length === 1) return { cliente: hay[0], nombre: '' };
  const [, nombre = ''] = original.match(/\b(?:[Ss]oy|nombre de|de parte de)\s+(\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)?)/u) ?? [];
  return { cliente: null, nombre };
}

export function leerMensaje(original, { productos, clientes, hoy }) {
  const revisar = [];
  let { texto, fecha } = sacarFecha(llano(original), hoy);
  const sinHora = texto
    .replace(/\$\s*[\d.,]+/g, ' ')
    .replace(/\+?\d[\d\s-]{6,}\d/g, ' ')
    .replace(/\b(a las|tipo|desde las|hasta las) \d{1,2}([:.]\d{2})?\s*(hs?|horas?)?\b|\b\d{1,2}([:.]\d{2})?\s*(hs|horas?)\b|\b\d{1,2}:\d{2}\b/g, ' @ ');
  if (sinHora.includes('@')) revisar.push('el horario');
  texto = sinHora.replaceAll('@', ' ');

  const pedido = [];
  const lista = trozos(texto, productos);
  const encontrados = lista.map((t) => buscarProducto(t, productos));
  const usados = new Set();
  lista.forEach((trozo, i) => {
    if (usados.has(i)) return;
    const hallado = encontrados[i];
    if (!hallado) {
      const primera = palabras(trozo.texto)[0];
      const algo = trozo.cantidad !== null && trozo.cantidad <= 999 && primera && !NO_ES_PEDIDO.has(primera);
      if (algo) revisar.push(sinPuntas(trozo.texto));
      return;
    }
    if (!hallado.producto) {
      const cual = trozo.cantidad === null ? `"${hallado.palabra}"` : sinPuntas(trozo.texto);
      revisar.push(`${cual} (hay varios parecidos o la cantidad no da justa)`);
      return;
    }
    const { producto, cantidad } = hallado;
    if (producto.partes) {
      revisar.push(`lo que lleva "${producto.nombre}"`);
      return;
    }
    let sabores = {};
    if (producto.max_opciones) {
      const siguientes = [];
      for (let j = i + 1; j < lista.length && !encontrados[j] && buscarSabores(lista[j], producto).length === 1; j++) {
        siguientes.push(lista[j]);
        usados.add(j);
      }
      sabores = repartir(trozo, siguientes, producto, cantidad);
      if (!sabores) {
        revisar.push(`los sabores de "${producto.nombre}"`);
        return;
      }
    }
    if (trozo.cantidad === null) revisar.push(`cuántos son de "${producto.nombre}"`);
    pedido.push({ producto, cantidad, sabores });
  });

  const { cliente, nombre } = buscarCliente(original, clientes);
  if (!cliente && !nombre) revisar.push('para quién es');
  if (!fecha) revisar.push('el día');
  const entrega = /\b(envio|enviar?|envia(me|s|n)|manda(r|me|s|n|melo|melos)|delivery|domicilio|traer|trae(me|s|n))\b/.test(texto)
    ? 'envio'
    : /\b(retir[a-z]*|busc[a-z]*)\b/.test(texto)
      ? 'retiro'
      : null;
  return { pedido, revisar, fecha, cliente, nombre, entrega };
}
