// @ts-check
import { defineConfig } from 'astro/config';
import { satteri } from '@astrojs/markdown-satteri';
import { markdownSicuro } from './src/lib/markdown-sicuro.mjs';

// SITE_URL e BASE_PATH arrivano dal workflow GitHub Pages (actions/configure-pages).
// In locale restano i default.
export default defineConfig({
  site: process.env.SITE_URL || 'http://localhost:4321',
  base: process.env.BASE_PATH || '/',
  trailingSlash: 'ignore',
  // Shiki usa stili inline, incompatibili con la CSP: Prism usa classi CSS
  markdown: {
    syntaxHighlight: 'prism',
    // Articoli nuovi: via l'HTML scritto a mano e i link pericolosi (vedi src/lib/markdown-sicuro.mjs)
    processor: satteri({ mdastPlugins: [markdownSicuro] }),
  },
  server: { host: true, port: 4321 },
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        // Gli articoli dell'archivio mostrano anche immagini ospitate altrove
        "img-src 'self' data: https:",
        // ...e video YouTube incorporati
        "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      // Pagefind (ricerca) usa WebAssembly
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
      // Gli articoli originali usano attributi style="…" (allineamenti, misure)
      styleDirective: { resources: ["'self'", { resource: "'unsafe-inline'", kind: 'attribute' }] },
    },
  },
});
