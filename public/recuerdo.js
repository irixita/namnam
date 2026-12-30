const CAMPOS = ['nombre', 'telefono', 'direccion'];

// Los datos del último pedido, guardados solo en este navegador. Puede estar
// bloqueado o lleno: en ese caso la tienda funciona igual, sin recordar.
export function crearRecuerdo(window, negocioId) {
  const clave = `namnam-datos-${negocioId}`;
  const intentar = (fn, siFalla) => {
    try {
      return fn();
    } catch {
      return siFalla;
    }
  };
  return {
    leer: () =>
      intentar(() => {
        const datos = JSON.parse(window.localStorage.getItem(clave));
        return CAMPOS.every((campo) => typeof datos[campo] === 'string') ? datos : null;
      }, null),
    // Devuelve si se pudo guardar.
    guardar: ({ nombre, telefono, direccion }) =>
      intentar(() => {
        window.localStorage.setItem(clave, JSON.stringify({ nombre, telefono, direccion }));
        return true;
      }, false),
    borrar: () => intentar(() => window.localStorage.removeItem(clave)),
  };
}
