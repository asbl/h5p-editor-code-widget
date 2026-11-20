import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@libcodetools': path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../H5P.LibCodeTools-6.0/src') } },
  plugins: [{ name: 'python-worker-assets', load(id) {
    if (id.endsWith('.py') || id.endsWith('pyodide-worker.txt')) {
      return `export default ${JSON.stringify(readFileSync(id, 'utf8'))}`;
    }
  } }],
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.js'],
    include: ['tests/**/*.test.js'],
  },
});
