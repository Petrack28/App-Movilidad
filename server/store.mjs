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
      try { value = JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { /* primer arranque */ }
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
