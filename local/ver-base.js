import { getPool } from '../db/client.js';

const FILAS = 200;
const LARGO = 120;
// Lo que no aporta mirar.
const OCULTAS = new Set(['schema_migrations', 'intentos']);

const seguro = (texto) => String(texto).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function mostrar(valor) {
  if (valor === null) return '<i>vacío</i>';
  if (Buffer.isBuffer(valor)) return `<i>archivo de ${Math.round(valor.length / 1024)} KB</i>`;
  const texto = valor instanceof Date ? valor.toLocaleString('es-AR') : typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
  return seguro(texto.length > LARGO ? `${texto.slice(0, LARGO)}…` : texto);
}

// Las tablas y lo que tienen adentro, solo para mirar.
export async function paginaBase(pedida) {
  const pool = getPool();
  try {
    const { rows } = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
    const tablas = rows.map((r) => r.tablename).filter((t) => !OCULTAS.has(t));
    const tabla = tablas.includes(pedida) ? pedida : tablas.includes('productos') ? 'productos' : tablas[0];
    const { rows: filas, fields } = await pool.query(`SELECT * FROM "${tabla}" ORDER BY 1 DESC LIMIT ${FILAS}`);
    const { rows: [{ n }] } = await pool.query(`SELECT count(*)::int AS n FROM "${tabla}"`);
    return `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Base de datos de prueba</title>
<style>
  body { margin: 0; background: white; color: #1C2B38; font: 15px/1.45 'Quicksand', system-ui, sans-serif; }
  header { background: #2B5A85; color: white; padding: 16px 24px; }
  header a { color: white; } h1 { margin: 4px 0 0; font-size: 22px; }
  nav { display: flex; flex-wrap: wrap; gap: 8px; padding: 16px 24px; }
  nav a { padding: 7px 14px; border: 1.5px solid #7499BC; border-radius: 999px; color: #2B5A85; text-decoration: none; font-weight: 600; }
  nav a[aria-current] { background: #2B5A85; border-color: #2B5A85; color: white; }
  main { padding: 0 24px 32px; } h2 { font-size: 18px; margin: 0 0 10px; }
  div { overflow-x: auto; } table { border-collapse: collapse; font-size: 14px; }
  th, td { padding: 8px 12px; border-bottom: 1px solid #DCE6EF; text-align: left; vertical-align: top; white-space: nowrap; }
  th { background: #EAF2F9; } i { color: #5F7385; }
</style>
<header><a href="/">Volver al inicio</a><h1>Base de datos de prueba</h1></header>
<nav>${tablas.map((t) => `<a href="/base?tabla=${encodeURIComponent(t)}"${t === tabla ? ' aria-current="page"' : ''}>${seguro(t)}</a>`).join('')}</nav>
<main><h2>${seguro(tabla)}: ${n} ${n === 1 ? 'fila' : 'filas'}${n > FILAS ? ` (las últimas ${FILAS})` : ''}</h2>
<div><table><tr>${fields.map((f) => `<th>${seguro(f.name)}</th>`).join('')}</tr>
${filas.map((fila) => `<tr>${fields.map((f) => `<td>${mostrar(fila[f.name])}</td>`).join('')}</tr>`).join('\n')}</table></div></main></html>`;
  } finally {
    await pool.end();
  }
}
