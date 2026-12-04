# FALKATRAZ

Knowledge base per un sito web in stile blog classico, con interfaccia moderna: un archivio di articoli (per ora senza commenti).

## Struttura

| Cartella | Contenuto |
|----------|-----------|
| [01-funzionalita-base](01-funzionalita-base/) | Cosa fa il sito: MVP e idee future |
| [02-api](02-api/) | Come vengono gestiti e serviti i contenuti |
| [03-stack-tecnologico](03-stack-tecnologico/) | Tecnologie scelte e perché |
| [04-sicurezza](04-sicurezza/) | Checklist e regole di sicurezza |
| [site](site/) | Il sito (Astro) |

## Avviare il sito (serve solo Docker Desktop)

Sviluppo con hot reload, http://localhost:4321:

```powershell
docker compose watch
```

Anteprima della versione di produzione (build + ricerca + header di sicurezza), http://localhost:8080:

```powershell
docker compose --profile preview up --build preview
```

Nuovo articolo: dal pannello [falkatraz.github.io/admin](https://falkatraz.github.io/admin/) (guida: [redazione/GUIDA-REDAZIONE.md](redazione/GUIDA-REDAZIONE.md)), oppure un file `.md` in `site/src/content/blog/`. Il push su `main` pubblica su GitHub Pages.

Gestione della redazione (chi può scrivere, registro, emergenze): [redazione/GUIDA-AMMINISTRATORE.md](redazione/GUIDA-AMMINISTRATORE.md).
