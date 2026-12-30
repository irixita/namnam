// La base de datos de la copia de prueba: vive en una carpeta de esta
// computadora y se maneja como cualquier Postgres, sin instalar nada.
import { mkdirSync, rmSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

export async function abrirBase(carpeta, puerto) {
  if (carpeta) mkdirSync(carpeta, { recursive: true });
  const db = await PGlite.create(carpeta);
  const servidor = new PGLiteSocketServer({ db, port: puerto, host: '127.0.0.1', maxConnections: 50 });
  await servidor.start();
  return {
    direccion: `postgresql://postgres@127.0.0.1:${puerto}/postgres?sslmode=disable`,
    async cerrar() {
      await servidor.stop();
      await db.close();
    },
  };
}

export const borrarBase = (carpeta) => rmSync(carpeta, { recursive: true, force: true });
