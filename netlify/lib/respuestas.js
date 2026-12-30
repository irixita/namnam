const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function responder(statusCode, cuerpo) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(cuerpo) };
}

// undefined si el cuerpo no es un objeto JSON.
export function leerCuerpo(event) {
  try {
    const cuerpo = JSON.parse(event.body ?? '');
    return cuerpo && typeof cuerpo === 'object' && !Array.isArray(cuerpo) ? cuerpo : undefined;
  } catch {
    return undefined;
  }
}
