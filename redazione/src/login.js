// Worker "falkatraz-login": sta dietro Cloudflare Access (codice via email).
//   /auth      -> finestrella di accesso del pannello: consegna al pannello una sessione firmata
//   /gestione  -> pagina dell'amministratore: utenti, registro, sospensione
// Se Access non c'è o è configurato male, manca il JWT firmato e tutto viene rifiutato.

import {
  b64url,
  escapeHtml,
  eAmministratore,
  firmaSessione,
  normalizzaEmail,
  pubblicazioneSospesa,
  puoScrivere,
  registra,
} from './comune.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- Verifica del JWT di Cloudflare Access ----------

let certificati = { chiavi: new Map(), scadenza: 0 };

async function chiavePubblica(env, kid) {
  if (Date.now() > certificati.scadenza || !certificati.chiavi.has(kid)) {
    const r = await fetch(`${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
    if (!r.ok) throw new Error('certificati Access non disponibili');
    const { keys } = await r.json();
    const chiavi = new Map();
    for (const jwk of keys ?? []) {
      chiavi.set(
        jwk.kid,
        await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']),
      );
    }
    certificati = { chiavi, scadenza: Date.now() + 60 * 60 * 1000 };
  }
  return certificati.chiavi.get(kid);
}

/** Email verificata da Cloudflare Access, oppure null. */
export async function emailDaAccess(request, env) {
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const [h, p, s] = jwt.split('.');
  if (!h || !p || !s) return null;
  try {
    const testata = JSON.parse(dec.decode(b64url.decode(h)));
    if (testata.alg !== 'RS256') return null;
    const chiave = await chiavePubblica(env, testata.kid);
    if (!chiave) return null;
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chiave, b64url.decode(s), enc.encode(`${h}.${p}`));
    if (!ok) return null;
    const dati = JSON.parse(dec.decode(b64url.decode(p)));
    const adesso = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(dati.aud) ? dati.aud : [dati.aud];
    if (!aud.includes(env.ACCESS_AUD)) return null;
    if (dati.iss !== env.ACCESS_TEAM_DOMAIN) return null;
    if (typeof dati.exp !== 'number' || dati.exp < adesso) return null;
    if (typeof dati.nbf === 'number' && dati.nbf > adesso + 60) return null;
    return normalizzaEmail(dati.email) || null;
  } catch {
    return null;
  }
}

// ---------- Pagine ----------

const STILE = `
  body{font:16px/1.5 system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#111;background:#fafafa}
  h1{font-size:1.4rem} h2{font-size:1.1rem;margin-top:2rem}
  table{border-collapse:collapse;width:100%;font-size:.9rem} td,th{border-bottom:1px solid #ddd;padding:.35rem;text-align:left;vertical-align:top}
  form{display:inline} input[type=email]{padding:.4rem;width:18rem} button{padding:.35rem .8rem;cursor:pointer}
  .avviso{padding:.8rem;border-radius:.4rem;background:#fee;border:1px solid #c33} .ok{background:#efe;border-color:#3a3}
  code{word-break:break-all}`;

function pagina(titolo, corpo, { nonce, status = 200 } = {}) {
  const csp = [
    "default-src 'none'",
    `style-src 'unsafe-inline'`,
    nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join('; ');
  return new Response(
    `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(titolo)}</title><style>${STILE}</style></head><body>${corpo}</body></html>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': csp,
        'Cache-Control': 'no-store',
        // Non "no-referrer": con quello i browser mandano "Origin: null" nei POST e il controllo qui sotto rifiuterebbe tutto
        'Referrer-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

const nonAutorizzato = (email) =>
  pagina(
    'Accesso non autorizzato',
    `<h1>Accesso non autorizzato</h1><p class="avviso">L'indirizzo <b>${escapeHtml(email ?? '?')}</b> non è nella lista di chi può pubblicare.</p><p>Se pensi sia un errore, chiedi a chi gestisce il sito di aggiungerti.</p>`,
    { status: 403 },
  );

/** Finestrella di accesso: consegna la sessione al pannello con il protocollo Netlify/Decap. */
async function auth(request, env) {
  const email = await emailDaAccess(request, env);
  if (!email || !(await puoScrivere(env, email))) {
    if (email) await registra(env, email, 'accesso rifiutato');
    return nonAutorizzato(email);
  }
  const gettone = await firmaSessione(email, env.SESSION_SECRET);
  await registra(env, email, 'accesso');
  const nonce = b64url.encode(crypto.getRandomValues(new Uint8Array(16)));
  const sito = env.SITE_ORIGIN;
  const risultato = `authorization:github:success:${JSON.stringify({ token: gettone, provider: 'github' })}`;
  const script = `
    (function () {
      var SITO = ${JSON.stringify(sito)};
      var RISULTATO = ${JSON.stringify(risultato)};
      var GETTONE = ${JSON.stringify(gettone)};
      function riserva() {
        document.getElementById('attesa').hidden = true;
        document.getElementById('riserva').hidden = false;
        document.getElementById('gettone').textContent = GETTONE;
      }
      if (!window.opener) { riserva(); return; }
      window.addEventListener('message', function (e) {
        if (e.origin !== SITO || e.source !== window.opener || e.data !== 'authorizing:github') return;
        window.opener.postMessage(RISULTATO, SITO);
        setTimeout(function () { window.close(); }, 300);
      });
      window.opener.postMessage('authorizing:github', SITO);
      setTimeout(riserva, 8000);
    })();`;
  return pagina(
    'Accesso al pannello',
    `<h1>Accesso in corso…</h1>
     <p id="attesa">Un momento, ti sto collegando al pannello. Questa finestra si chiuderà da sola.</p>
     <div id="riserva" hidden>
       <p>La finestra non riesce a parlare con il pannello. Nessun problema: copia questo codice e incollalo nel pannello, scegliendo <b>"Accedi con token"</b>. Vale 12 ore, non darlo a nessuno.</p>
       <p><code id="gettone"></code></p>
     </div>
     <script nonce="${nonce}">${script}</script>`,
    { nonce },
  );
}

// ---------- Gestione (solo amministratori) ----------

const EMAIL_VALIDA = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

// ---------- Allineamento con la regola di Cloudflare Access ----------
// Access fa passare SOLO le email della lista: così uno sconosciuto non riceve nemmeno il codice
// e non occupa un posto del piano Free (50). La lista vera resta nel database; qui la si ricopia
// nella regola di Access a ogni aggiunta/rimozione, con una chiave API limitata ad Access.

const API_CF = 'https://api.cloudflare.com/client/v4';
const CAMPI_REGOLA = [
  'name',
  'decision',
  'exclude',
  'require',
  'session_duration',
  'isolation_required',
  'approval_required',
  'approval_groups',
  'purpose_justification_required',
  'purpose_justification_prompt',
];

function percorsoRegola(env) {
  const base = `${API_CF}/accounts/${env.CF_ACCOUNT_ID}/access`;
  return env.CF_ACCESS_APP_ID
    ? `${base}/apps/${env.CF_ACCESS_APP_ID}/policies/${env.CF_ACCESS_POLICY_ID}`
    : `${base}/policies/${env.CF_ACCESS_POLICY_ID}`;
}

/** Riscrive le email della regola di Access = amministratori + lista. Lancia un errore se non riesce. */
export async function allineaAccess(env) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID || !env.CF_ACCESS_POLICY_ID)
    throw new Error('allineamento con Cloudflare Access non configurato');
  const intestazioni = { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' };
  const url = percorsoRegola(env);

  const letta = await fetch(url, { headers: intestazioni });
  const regola = (await letta.json().catch(() => ({})))?.result;
  if (!letta.ok || !regola) throw new Error(`regola di Access non letta (${letta.status})`);
  if (regola.decision !== 'allow') throw new Error('la regola di Access non è di tipo "allow"');

  const utenti = (await env.DB.prepare('SELECT email FROM utenti').all()).results ?? [];
  const email = [
    ...new Set([
      ...String(env.ADMIN_EMAILS ?? '').split(',').map(normalizzaEmail),
      ...utenti.map((u) => normalizzaEmail(u.email)),
    ]),
  ].filter(Boolean);
  if (!email.length) throw new Error('nessun amministratore configurato');

  const nuova = Object.fromEntries(CAMPI_REGOLA.filter((k) => regola[k] !== undefined).map((k) => [k, regola[k]]));
  nuova.include = email.map((e) => ({ email: { email: e } }));
  const scritta = await fetch(url, { method: 'PUT', headers: intestazioni, body: JSON.stringify(nuova) });
  if (!scritta.ok) throw new Error(`regola di Access non aggiornata (${scritta.status})`);
  return email.length;
}

/** Chiude subito le sessioni di Access di chi è stato tolto (se non riesce, il robot lo blocca comunque). */
async function revocaSessioniAccess(env, chi) {
  try {
    await fetch(`${API_CF}/accounts/${env.CF_ACCOUNT_ID}/access/organizations/revoke_user`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: chi }),
    });
  } catch {}
}

async function gestione(request, env, email) {
  const url = new URL(request.url);
  let messaggio = '';
  let errore = '';

  if (request.method === 'POST') {
    // Solo moduli inviati da questa stessa pagina
    const origine = request.headers.get('Origin');
    if (origine !== url.origin) return new Response('Richiesta rifiutata', { status: 403 });
    const dati = await request.formData();
    const azione = dati.get('azione');
    const chi = normalizzaEmail(dati.get('email'));
    if (azione === 'aggiungi' && EMAIL_VALIDA.test(chi)) {
      await env.DB.prepare('INSERT OR IGNORE INTO utenti (email, aggiunto_il) VALUES (?, ?)')
        .bind(chi, new Date().toISOString())
        .run();
      await registra(env, email, 'utente aggiunto', chi);
      messaggio = `Aggiunto: ${chi}`;
      try {
        await allineaAccess(env);
      } catch (err) {
        errore = `Attenzione: ${chi} è in lista ma Cloudflare Access non è stato aggiornato (${err.message}), quindi non riceverà il codice. Riprova con "Riallinea con Cloudflare".`;
      }
    } else if (azione === 'togli' && chi) {
      await env.DB.prepare('DELETE FROM utenti WHERE email = ?').bind(chi).run();
      await registra(env, email, 'utente tolto', chi);
      messaggio = `Tolto: ${chi}. Da adesso non può più pubblicare.`;
      try {
        await allineaAccess(env);
        await revocaSessioniAccess(env, chi);
      } catch (err) {
        errore = `Il robot lo blocca già, ma Cloudflare Access non è stato aggiornato (${err.message}): può ancora ricevere il codice e occupare un posto. Riprova con "Riallinea con Cloudflare".`;
      }
    } else if (azione === 'riallinea') {
      try {
        const n = await allineaAccess(env);
        messaggio = `Cloudflare Access riallineato: ${n} email autorizzate.`;
      } catch (err) {
        errore = `Riallineamento non riuscito: ${err.message}`;
      }
    } else if (azione === 'sospendi' || azione === 'riattiva') {
      await env.DB.prepare("INSERT OR REPLACE INTO impostazioni (chiave, valore) VALUES ('sospesa', ?)")
        .bind(azione === 'sospendi' ? '1' : '0')
        .run();
      await registra(env, email, azione === 'sospendi' ? 'pubblicazione sospesa' : 'pubblicazione riattivata');
      messaggio = azione === 'sospendi' ? 'Pubblicazione sospesa per tutti.' : 'Pubblicazione riattivata.';
    } else {
      messaggio = 'Azione non valida (controlla l’email).';
    }
  }

  const utenti = (await env.DB.prepare('SELECT email, aggiunto_il FROM utenti ORDER BY email').all()).results ?? [];
  const registro =
    (await env.DB.prepare('SELECT quando, email, azione, dettagli FROM registro ORDER BY id DESC LIMIT 300').all())
      .results ?? [];
  const sospesa = await pubblicazioneSospesa(env);
  const data = (iso) => escapeHtml(String(iso).replace('T', ' ').slice(0, 16));

  return pagina(
    'Gestione FALKATRAZ',
    `<h1>Gestione della redazione</h1>
     <p>Sei entrat* come <b>${escapeHtml(email)}</b> (amministratore).</p>
     ${messaggio ? `<p class="avviso ok">${escapeHtml(messaggio)}</p>` : ''}
     ${errore ? `<p class="avviso">${escapeHtml(errore)}</p>` : ''}

     <h2>Interruttore d'emergenza</h2>
     ${
       sospesa
         ? `<p class="avviso">La pubblicazione è <b>SOSPESA</b>: nessuno può pubblicare, modificare o cancellare.</p>
            <form method="post"><input type="hidden" name="azione" value="riattiva"><button>Riattiva la pubblicazione</button></form>`
         : `<p>La pubblicazione è attiva.</p>
            <form method="post"><input type="hidden" name="azione" value="sospendi"><button>Sospendi la pubblicazione per tutti</button></form>`
     }

     <h2>Chi può pubblicare</h2>
     <form method="post"><input type="hidden" name="azione" value="aggiungi">
       <input type="email" name="email" required placeholder="nome@esempio.org"> <button>Aggiungi</button></form>
     <table><tr><th>Email</th><th>Aggiunta il</th><th></th></tr>
     ${utenti
       .map(
         (u) =>
           `<tr><td>${escapeHtml(u.email)}</td><td>${data(u.aggiunto_il)}</td><td><form method="post"><input type="hidden" name="azione" value="togli"><input type="hidden" name="email" value="${escapeHtml(u.email)}"><button>Togli</button></form></td></tr>`,
       )
       .join('')}
     </table>
     <p><small>Gli amministratori (impostati nella configurazione del Worker) possono sempre entrare e non compaiono qui.
       Ogni modifica viene ricopiata anche in Cloudflare Access, così solo queste email ricevono il codice.</small></p>
     <form method="post"><input type="hidden" name="azione" value="riallinea"><button>Riallinea con Cloudflare</button></form>

     <h2>Registro (ultime 300 voci, ora UTC)</h2>
     <p><small>Le voci più vecchie di 90 giorni si cancellano da sole. La lista di chi può pubblicare non scade.</small></p>
     <table><tr><th>Quando</th><th>Chi</th><th>Cosa</th><th>Dettagli</th></tr>
     ${registro
       .map(
         (r) =>
           `<tr><td>${data(r.quando)}</td><td>${escapeHtml(r.email)}</td><td>${escapeHtml(r.azione)}</td><td>${escapeHtml(r.dettagli)}</td></tr>`,
       )
       .join('')}
     </table>`,
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/auth') {
      if (request.method !== 'GET') return new Response('Metodo non permesso', { status: 405 });
      return auth(request, env);
    }
    if (url.pathname === '/gestione') {
      const email = await emailDaAccess(request, env);
      if (!email || !eAmministratore(env, email)) return nonAutorizzato(email);
      if (request.method !== 'GET' && request.method !== 'POST')
        return new Response('Metodo non permesso', { status: 405 });
      return gestione(request, env, email);
    }
    return new Response('Non trovato', { status: 404 });
  },
};
