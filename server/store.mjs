// Persistencia mínima en archivos JSON (data/state). Suficiente para un solo servidor
// pequeño; si crece, se cambia por SQLite sin tocar el resto.
import fs from 'node:fs';
import path from 'node:path';

export function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cache = new Map();
  const file = (name) => path.join(dir, `${name}.json`);

  return {
    dir,
    read(name, fallback) {
      if (cache.has(name)) return cache.get(name);
      let value = fallback;
      const f = file(name);
      if (fs.existsSync(f)) {
        try { value = JSON.parse(fs.readFileSync(f, 'utf8')); }
        catch (e) {
          // Archivo dañado: se aparta (no se sobrescribe) para poder recuperarlo, y se sigue con datos vacíos.
          const backup = `${f}.danado-${new Date().toISOString().replace(/[:.]/g, '-')}`;
          try { fs.renameSync(f, backup); } catch { /* sin permiso: se deja */ }
          console.warn(`estado: ${name}.json estaba dañado (${e.message}); copia apartada en ${path.basename(backup)}`);
        }
      }
      cache.set(name, value);
      return value;
    },
    write(name, value) {
      cache.set(name, value);
      const tmp = `${file(name)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(value, null, 1));
      fs.renameSync(tmp, file(name));
    },
  };
}
