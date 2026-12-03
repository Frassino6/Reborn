// @ts-check
import { defineConfig } from 'astro/config';

// SITE_URL e BASE_PATH arrivano dal workflow GitHub Pages (actions/configure-pages).
// In locale restano i default.
export default defineConfig({
  site: process.env.SITE_URL || 'http://localhost:4321',
  base: process.env.BASE_PATH || '/',
  trailingSlash: 'ignore',
  // Shiki usa stili inline, incompatibili con la CSP: Prism usa classi CSS
  markdown: { syntaxHighlight: 'prism' },
  server: { host: true, port: 4321 },
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      // Pagefind (ricerca) usa WebAssembly
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
    },
  },
});
