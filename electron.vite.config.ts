import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const DEV_CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' ws: http:; base-uri 'none'; form-action 'none'";

const devCspPlugin: Plugin = {
  name: 'naranhi-dev-csp',
  transformIndexHtml(html, ctx) {
    if (!ctx.server) return html;
    return html.replace(
      /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]+)(")/,
      `$1${DEV_CSP}$3`,
    );
  },
};

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/main/index.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      isolatedEntries: true,
      externalizeDeps: false,
      rollupOptions: {
        input: {
          shell: resolve(import.meta.dirname, 'src/preload/shell.ts'),
          'guest-actions': resolve(import.meta.dirname, 'src/preload/guest-actions.ts'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    server: { port: 45208 },
    plugins: [react(), tailwindcss(), devCspPlugin],
  },
});
