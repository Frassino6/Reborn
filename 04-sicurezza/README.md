# Sicurezza

Regole e controlli per il sito e per il repository.

**Principio guida:** ridurre la superficie d'attacco. Ogni componente in più (server, database, login, plugin) è una porta in più da difendere.

## 1. Architettura

- [ ] Sito statico (es. Astro / Hugo su GitHub Pages): niente database, niente pannello admin, niente server da mantenere
- [ ] Se in futuro serve un CMS o un pannello admin: autenticazione forte e accesso limitato

## 2. Account (la vera chiave del sito)

- [ ] Password lunga e unica, salvata in un password manager (Bitwarden, KeePassXC)
- [ ] Autenticazione a due fattori con app (Aegis, Google Authenticator) o chiave fisica (YubiKey), non SMS
- [ ] Codici di recupero 2FA salvati offline

## 3. Trasporto

- [ ] HTTPS attivo ("Enforce HTTPS" su GitHub Pages)
- [ ] Con dominio proprio: HSTS attivo

## 4. Header di sicurezza

- [ ] Content-Security-Policy: solo script dal proprio dominio (difesa contro XSS)
- [ ] X-Frame-Options / `frame-ancestors`: contro il clickjacking
- [ ] X-Content-Type-Options: `nosniff`
- [ ] Referrer-Policy e Permissions-Policy
- [ ] Valutare Cloudflare (gratis) davanti al sito per header, protezione DDoS e origine nascosta

## 5. Dipendenze

- [ ] Dependabot attivo su GitHub
- [ ] Poche dipendenze, scelte bene
- [ ] Nessuno script caricato da siti esterni non necessari (widget, tracker)
- [ ] Sanitizzazione dell'HTML degli articoli (contro XSS)

## 6. Segreti

- [ ] Mai chiavi API o password nel repo: usare `.env` e `.gitignore` (restano nella cronologia git anche se cancellate dopo)
- [ ] Secret scanning e push protection di GitHub attivi

## 7. Backup e ripristino

- [ ] Ogni versione è già salvata in git
- [ ] Copia del repo anche su un disco personale

## 8. Privacy e anonimato dell'autore

- [ ] Pseudonimo e email dedicata per l'account GitHub
- [ ] "Keep my email addresses private" + "Block command line pushes that expose my email" attivi
- [ ] Git configurato con l'email noreply di GitHub
- [ ] Nessun dato personale nei contenuti; rimuovere i metadati EXIF dalle foto
- [ ] Dominio con privacy WHOIS inclusa
- [ ] Cookie e analytics conformi GDPR (meglio analytics senza cookie o nessuno)

## Verifica

- [securityheaders.com](https://securityheaders.com): header di sicurezza
- [SSL Labs](https://www.ssllabs.com/ssltest/): configurazione HTTPS
- [Mozilla Observatory](https://observatory.mozilla.org): controllo generale

## Approfondimenti

- [Surveillance Self-Defense (EFF)](https://ssd.eff.org): guida a privacy e sicurezza personale
