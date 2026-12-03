# Stack tecnologico

Tecnologie scelte e motivazioni.

## Scelte da fare

| Area | Opzioni | Scelta | Perché |
|------|---------|--------|--------|
| Framework / generatore | Astro, Next.js, Hugo, Eleventy | Astro 7 | Sito statico, veloce, Markdown nativo |
| Contenuti | Markdown nel repo, CMS headless | Markdown in `site/src/content/blog/` | Niente CMS da difendere, tutto versionato in git |
| Stile | CSS puro, Tailwind | CSS puro | Zero dipendenze, tema scuro automatico |
| Hosting | GitHub Pages, Netlify, Vercel | GitHub Pages | Gratis, deploy automatico con GitHub Actions |
| Ricerca | Pagefind, Fuse.js | Pagefind | Indice statico generato al build, nessun servizio esterno |

## Decisioni prese

<!-- Data · decisione · motivo -->
- 2026-12-02 · Stack Astro + Markdown + CSS puro + GitHub Pages + Pagefind · superficie d'attacco minima
- 2026-12-02 · Sviluppo in Docker (Compose Watch) · niente Node da gestire sul PC, ambiente identico ovunque
- 2026-12-02 · CSP integrata di Astro + Prism al posto di Shiki · Shiki usa stili inline incompatibili con la CSP
