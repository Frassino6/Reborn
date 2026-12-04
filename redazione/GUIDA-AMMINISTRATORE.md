# Redazione FALKATRAZ: guida per chi amministra

## Come funziona

```
chi scrive ──► falkatraz.github.io/admin   (il pannello, pagina statica del sito)
                 │  1. "Accedi": finestrella ──► falkatraz-login (Worker)
                 │        protetto da Cloudflare Access: codice via email
                 │        se l'email è in lista ──► consegna una sessione di 12 ore
                 │  2. ogni richiesta ──► falkatraz-api (Worker, "il robot")
                 │        controlla la sessione e che l'email sia ANCORA in lista
                 │        lascia passare: letture + commit che toccano SOLO
                 │          site/src/content/blog/*.md  e  site/public/images/blog/*
                 ▼
               GitHub (app "falkatraz-redazione", solo permesso Contents)
                 │  il commit su main fa partire la pubblicazione (≈ 2 minuti)
                 ▼
               falkatraz.github.io
```

- **La lista di chi può scrivere** sta nel database del robot (Cloudflare D1) e la gestisci dalla pagina **/gestione**. Gli amministratori (segreto `ADMIN_EMAILS`) possono sempre entrare.
- **La stessa lista viene ricopiata in Cloudflare Access** a ogni modifica: solo quelle email ricevono il codice. Uno sconosciuto non riceve nulla e **non occupa posti** del piano Free.
- **La chiave GitHub** sta solo dentro il Worker `falkatraz-api` e il browser non la vede mai. Per giunta l'app GitHub non ha il permesso di toccare le automazioni (`.github/workflows`).
- **Su GitHub tutti i commit risultano dell'app**, mai di chi ha scritto. Il messaggio del commit viene ripulito da eventuali email.
- **Il sito toglie l'HTML scritto a mano** negli articoli nuovi (`site/src/lib/markdown-sicuro.mjs`). L'archivio non viene toccato.

## Uso di tutti i giorni: la pagina di gestione

Apri **https://falkatraz-login.falkatraz-redazione.workers.dev/gestione** e accedi con la tua email e il codice.

| Vuoi… | Fai così |
|---|---|
| Aggiungere una persona | Scrivi la sua email in "Chi può pubblicare" e premi **Aggiungi**. Poi mandale `GUIDA-REDAZIONE.md`. |
| Togliere una persona | Premi **Togli** accanto alla sua email: **da quel momento non può più fare nulla**, anche se ha il pannello aperto. |
| Sapere chi ha pubblicato cosa | Guarda il **Registro**: accessi, pubblicazioni (con i file toccati), tentativi bloccati. Ora UTC. Le voci più vecchie di **90 giorni** si cancellano da sole (la lista di chi può pubblicare invece non scade). |
| Controllare i posti del piano Free | Zero Trust → **Settings** → **Account**: "N / 50 seats". Il piano Free non manda avvisi: dai un'occhiata ogni tanto. Con la lista sincronizzata non si supera il numero di persone del collettivo. |
| Fermare tutto subito | **Sospendi la pubblicazione per tutti**: nessuno pubblica, modifica o cancella finché non riattivi. |
| Cancellare un articolo | Dal pannello (`/admin`), come chiunque altro, oppure da GitHub. Sparisce dal sito in circa 2 minuti. **Le sue immagini restano**: se servono via anche quelle, cancellale a parte dalla sezione immagini del pannello. |

## Emergenze

**Qualcuno ha pubblicato una cosa che non va.**
1. Cancella l'articolo dal pannello.
2. Nel **Registro** guarda chi è stato e, se serve, toglilo dalla lista.

**Temi che sia stata rubata la mail di qualcuno.** Toglilo dalla lista subito, poi chiarisci con calma.

**Temi che sia compromesso il robot o Cloudflare.** Stacca la chiave GitHub e nessuno può più scrivere:
- GitHub → organizzazione falkatraz → Settings → GitHub Apps → falkatraz-redazione → **Suspend** (o *Uninstall*).
- Il sito resta online com'è. Per ripartire riattivi l'app o ne crei una nuova.

**Far sparire un articolo anche dalla cronologia di GitHub.** È un'operazione delicata e si fa insieme:
1. riscrivere la cronologia con `git filter-repo` e caricarla;
2. chiedere al supporto GitHub di eliminare le copie in cache;
3. chiedere la rimozione da Google Search Console.

Le copie che altri hanno già salvato (fork, RSS, archivi) restano fuori dal nostro controllo.

## Account da proteggere

Tutto dipende da due account: **GitHub** (Frassino6, organizzazione falkatraz) e **Cloudflare**.
- Verifica in due passaggi attiva su entrambi.
- **Codici di recupero** salvati offline, in un posto sicuro.
- Una sola persona di fiducia con accesso di riserva, se lo ritenete utile.

## Installazione (si fa una volta)

Cartella `redazione/`. I comandi `npx wrangler …` girano dal computer dell'amministratore dopo `npx wrangler login`.

1. **Cloudflare**
   - Account gratuito con verifica in due passaggi.
   - Zero Trust attivato (piano Free), con un nome di team: `ACCESS_TEAM_DOMAIN` = `https://<team>.cloudflareaccess.com`.
   - Tra i metodi di accesso deve esserci **One-time PIN**.
2. **Database**
   - `npx wrangler d1 create falkatraz-redazione`, poi l'id va messo nei due `wrangler.*.jsonc`.
   - `npx wrangler d1 execute falkatraz-redazione --remote --file schema.sql`
3. **App GitHub** (organizzazione falkatraz → Settings → Developer settings → GitHub Apps → New)
   - Nome `falkatraz-redazione`, Webhook disattivato.
   - Permessi: Repository → **Contents: Read and write** e nient'altro.
   - Installabile solo su questo account. Annota l'**App ID** e genera una **chiave privata** (file `.pem`).
   - *Install App* → solo il repository `falkatraz.github.io`.
4. **Segreti**, mai nel repository:
   - `SESSION_SECRET`: lo stesso valore casuale in entrambi i Worker.
   - `ADMIN_EMAILS`: in entrambi.
   - `GITHUB_APP_PRIVATE_KEY`: solo in `falkatraz-api`, letto direttamente dal file `.pem`, che poi va cancellato.
5. **Pubblicazione dei Worker**: `npm run deploy:login` e `npm run deploy:api`.
6. **Cloudflare Access sul Worker del login**
   - Workers → falkatraz-login → Settings → Domains & Routes → `workers.dev` → abilita **Cloudflare Access**.
   - Regola: *Allow*, con le **email** degli amministratori (poi la riscrive il robot). **Mai "Everyone"**: chiunque potrebbe occupare posti e far scattare il piano a pagamento.
   - Copia l'**AUD** in `ACCESS_AUD`, e l'**ID della regola** e l'**ID dell'account** in `CF_ACCESS_POLICY_ID` e `CF_ACCOUNT_ID`.
   - **Chiave API** (Profilo → API Tokens → Create custom token): permessi *Account → Access: Apps and Policies → Edit* e *Account → Access: Organizations, Identity Providers, and Groups → Edit*, solo su questo account. Va nel segreto `CF_API_TOKEN` di `falkatraz-login`.
   - Zero Trust → Settings → Account → **Seat expiration**: per esempio 1 mese, così chi non entra da tempo libera il posto da solo.
   - In `/gestione` premi **Riallinea con Cloudflare** una volta.
7. **Indirizzi nel sito**: sostituisci `falkatraz-redazione` in `site/public/admin/config.yml` e `site/public/admin/index.html`, poi fai commit su main.
8. **Prova completa**:
   - accesso;
   - articolo di prova, poi cancellato;
   - accesso con un'email non in lista (deve fallire);
   - controllo del registro.

## Sviluppo

- Test del robot: `cd redazione && npm test` (43 test, compresi i tentativi di attacco).
- Il pannello viene impacchettato dentro il sito da `site/scripts/costruisci-pannello.mjs`, senza CDN esterni, e gira da solo prima di `dev` e `build`.
