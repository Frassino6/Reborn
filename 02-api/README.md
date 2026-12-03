# API

Come il sito ottiene e serve i contenuti.

## Deciso (2026-12-02)

Nessuna API: sito statico generato dai file Markdown. Gli "endpoint" sotto diventano pagine statiche (`/blog/:slug/`, `/tag/:tag/`, `/archivio/`, `/cerca/` con Pagefind).

## Domande iniziali

- Gli articoli stanno in file (es. Markdown nel repo) o in un database / CMS?
- Serve un'API vera, o basta un sito statico generato dai file?

## Endpoint (bozza, se serve un'API)

| Metodo | Percorso | Descrizione |
|--------|----------|-------------|
| GET | `/articles` | Lista articoli (con paginazione) |
| GET | `/articles/:slug` | Singolo articolo |
| GET | `/categories` | Lista categorie / tag |
| GET | `/archive/:year/:month` | Articoli per periodo |
| GET | `/search?q=` | Ricerca |
