const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function responder(statusCode, cuerpo) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(cuerpo) };
}

// Para lo que depende de quién ingresó: nadie más debe recibir una copia.
export function responderPrivado(statusCode, cuerpo) {
  return { statusCode, headers: { ...JSON_HEADERS, 'Cache-Control': 'private, no-store' }, body: JSON.stringify(cuerpo) };
}

export function conCookie(cookie) {
  return { statusCode: 204, headers: { 'Set-Cookie': cookie, 'Cache-Control': 'private, no-store' }, body: '' };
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
