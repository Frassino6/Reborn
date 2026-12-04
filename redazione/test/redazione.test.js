// Test dei due Worker con GitHub, Cloudflare Access e D1 simulati. Avvio: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/api.js';
import login from '../src/login.js';
import { firmaSessione, b64url } from '../src/comune.js';

const SITO = 'https://falkatraz.github.io';
const TEAM = 'https://falkatraz.cloudflareaccess.com';
const AUD = 'aud-di-prova';
const REPO = 'falkatraz/falkatraz.github.io';
const HEAD = 'a'.repeat(40);

// ---------- D1 finto ----------
function dbFinto() {
  const s = { utenti: new Map(), registro: [], impostazioni: new Map() };
  return {
    s,
    prepare(sql) {
      let args = [];
      const q = {
        bind: (...a) => ((args = a), q),
        async first() {
          if (sql.startsWith('SELECT 1 FROM utenti')) return s.utenti.has(args[0]) ? { 1: 1 } : null;
          if (sql.includes("chiave = 'sospesa'")) return s.impostazioni.has('sospesa') ? { valore: s.impostazioni.get('sospesa') } : null;
          throw new Error(`first non gestita: ${sql}`);
        },
        async all() {
          if (sql.startsWith('SELECT email, aggiunto_il')) return { results: [...s.utenti].map(([email, aggiunto_il]) => ({ email, aggiunto_il })) };
          if (sql.startsWith('SELECT quando')) return { results: [...s.registro].reverse() };
          if (sql === 'SELECT email FROM utenti') return { results: [...s.utenti.keys()].map((email) => ({ email })) };
          throw new Error(`all non gestita: ${sql}`);
        },
        async run() {
          if (sql.startsWith('INSERT INTO registro')) s.registro.push({ quando: args[0], email: args[1], azione: args[2], dettagli: args[3] });
          else if (sql.startsWith('INSERT OR IGNORE INTO utenti')) s.utenti.has(args[0]) || s.utenti.set(args[0], args[1]);
          else if (sql.startsWith('DELETE FROM utenti')) s.utenti.delete(args[0]);
          else if (sql.startsWith('DELETE FROM registro WHERE quando <')) s.registro = s.registro.filter((r) => r.quando >= args[0]);
          else if (sql.startsWith('INSERT OR REPLACE INTO impostazioni')) s.impostazioni.set('sospesa', args[0]);
          else throw new Error(`run non gestita: ${sql}`);
          return {};
        },
      };
      return q;
    },
  };
}

// ---------- Chiavi e GitHub/Access finti ----------
const chiaveApp = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', chiaveApp.privateKey));
const PEM = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;

const chiaveAccess = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);
const jwkAccess = { ...(await crypto.subtle.exportKey('jwk', chiaveAccess.publicKey)), kid: 'k1' };

async function jwtAccess(email, { aud = AUD, iss = TEAM, exp = 3600, chiave = chiaveAccess.privateKey } = {}) {
  const p = (o) => b64url.encode(new TextEncoder().encode(JSON.stringify(o)));
  const now = Math.floor(Date.now() / 1000);
  const dati = `${p({ alg: 'RS256', kid: 'k1' })}.${p({ email, aud: [aud], iss, exp: now + exp, iat: now })}`;
  const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chiave, new TextEncoder().encode(dati));
  return `${dati}.${b64url.encode(new Uint8Array(firma))}`;
}

let chiamateGitHub = [];
let chiamateCF = [];
let cfGuasto = false;
const REGOLA = { id: 'pol1', name: 'Redazione', decision: 'allow', include: [{ everyone: {} }], exclude: [], require: [], session_duration: '24h', reusable: true, created_at: 'x' };
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url === `${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwkAccess] });
  if (url.startsWith('https://api.cloudflare.com/')) {
    chiamateCF.push({ url, init });
    if (init.headers?.Authorization !== 'Bearer cf-token-finto') return Response.json({ success: false }, { status: 403 });
    if (url.endsWith('/access/policies/pol1') && (init.method ?? 'GET') === 'GET') return Response.json({ success: true, result: REGOLA });
    if (url.endsWith('/access/policies/pol1') && init.method === 'PUT') return cfGuasto ? Response.json({ success: false }, { status: 500 }) : Response.json({ success: true, result: {} });
    if (url.endsWith('/access/organizations/revoke_user')) return Response.json({ success: true });
    return Response.json({ success: false }, { status: 404 });
  }
  chiamateGitHub.push({ url, init });
  if (url.endsWith(`/repos/${REPO}/installation`)) return Response.json({ id: 42 });
  if (url.endsWith('/app/installations/42/access_tokens'))
    return Response.json({ token: 'ghs_finto', expires_at: new Date(Date.now() + 3600e3).toISOString() }, { status: 201 });
  if (url === `https://api.github.com/repos/${REPO}`) return Response.json({ full_name: REPO, default_branch: 'main' });
  if (url === 'https://api.github.com/graphql') {
    const corpo = JSON.parse(init.body);
    if (corpo.query.includes('createCommitOnBranch')) return Response.json({ data: { createCommitOnBranch: { commit: { oid: 'b'.repeat(40) } } } });
    return Response.json({ data: { repository: { id: 'R' } } });
  }
  return Response.json({ ok: true, url });
};

let env;
beforeEach(() => {
  chiamateGitHub = [];
  chiamateCF = [];
  cfGuasto = false;
  env = {
    SITE_ORIGIN: SITO,
    REPO,
    BRANCH: 'main',
    ADMIN_EMAILS: 'admin@proton.me',
    GITHUB_APP_ID: '123',
    GITHUB_APP_PRIVATE_KEY: PEM,
    SESSION_SECRET: 'x'.repeat(48),
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    CF_API_TOKEN: 'cf-token-finto',
    CF_ACCOUNT_ID: 'acc1',
    CF_ACCESS_POLICY_ID: 'pol1',
    DB: dbFinto(),
  };
  env.DB.s.utenti.set('compagna@esempio.org', '2026-12-04');
});

const b64 = (s) => Buffer.from(s).toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');

async function chiamaApi(percorso, { email = 'compagna@esempio.org', gettone, method = 'GET', body } = {}) {
  const tok = gettone ?? (email ? await firmaSessione(email, env.SESSION_SECRET) : null);
  const headers = { Origin: SITO, ...(tok ? { Authorization: `token ${tok}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
  return api.fetch(new Request(`https://falkatraz-api.esempio.workers.dev${percorso}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env);
}

const MUT = `mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid committedDate } } }`;
const commit = (additions = [], deletions = [], extra = {}) => ({
  query: MUT,
  variables: {
    input: {
      branch: { repositoryNameWithOwner: REPO, branchName: 'main' },
      expectedHeadOid: HEAD,
      fileChanges: { additions, deletions },
      message: { headline: 'Create Blog “prova”', body: 'Signed-off-by: Compagna <compagna@esempio.org>' },
      ...extra,
    },
  },
});
const scritture = () => chiamateGitHub.filter((c) => c.url.endsWith('/graphql') && c.init.body.includes('createCommitOnBranch'));

// ---------- API: identità ----------
test('senza sessione, con sessione falsa o di un estraneo: rifiutato', async () => {
  assert.equal((await chiamaApi('/api/v3/user', { email: null })).status, 401);
  assert.equal((await chiamaApi('/api/v3/user', { gettone: 'fk1.abc.def' })).status, 401);
  const altroSegreto = await firmaSessione('compagna@esempio.org', 'y'.repeat(48));
  assert.equal((await chiamaApi('/api/v3/user', { gettone: altroSegreto })).status, 401);
  assert.equal((await chiamaApi('/api/v3/user', { email: 'intruso@esempio.org' })).status, 401);
});

test('utente tolto dalla lista: fuori subito, anche con sessione ancora valida', async () => {
  const tok = await firmaSessione('compagna@esempio.org', env.SESSION_SECRET);
  assert.equal((await chiamaApi('/api/v3/user', { gettone: tok })).status, 200);
  env.DB.s.utenti.delete('compagna@esempio.org');
  assert.equal((await chiamaApi('/api/v3/user', { gettone: tok })).status, 401);
});

test('sessione scaduta: rifiutata', async () => {
  const p = b64url.encode(new TextEncoder().encode(JSON.stringify({ e: 'compagna@esempio.org', x: 1, n: 'z' })));
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const f = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`fk1.${p}`)));
  assert.equal((await chiamaApi('/api/v3/user', { gettone: `fk1.${p}.${b64url.encode(f)}` })).status, 401);
});

// ---------- API: REST ----------
test('/user restituisce un nome generico, mai l’email', async () => {
  const r = await chiamaApi('/api/v3/user');
  const t = await r.text();
  assert.equal(r.status, 200);
  assert.ok(!t.includes('@'));
});

test('repository: dichiara il permesso di scrittura al pannello', async () => {
  const d = await (await chiamaApi(`/api/v3/repos/${REPO}`)).json();
  assert.equal(d.permissions.push, true);
});

test('REST: niente scritture e niente altri repository', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
    assert.equal((await chiamaApi(`/api/v3/repos/${REPO}/contents/site/astro.config.mjs`, { method, body: {} })).status, 403, method);
  assert.equal((await chiamaApi('/api/v3/repos/falkatraz/altro/contents/x')).status, 403);
  assert.equal((await chiamaApi('/api/v3/orgs/falkatraz/members')).status, 403);
  assert.equal((await chiamaApi(`/api/v3/repos/${REPO}/git/trees/main?recursive=1`)).status, 200);
});

// ---------- API: GraphQL ----------
test('lettura GraphQL: passa', async () => {
  const r = await chiamaApi('/api/graphql', { method: 'POST', body: { query: 'query { viewer { login } }' } });
  assert.equal(r.status, 200);
});

test('pubblicare un articolo e un’immagine: passa, ripulito e registrato', async () => {
  const r = await chiamaApi('/api/graphql', {
    method: 'POST',
    body: commit([
      { path: 'site/src/content/blog/prova-articolo.md', contents: b64('---\ntitle: Prova\n---\nCiao') },
      { path: 'site/public/images/blog/foto-1.png', contents: PNG },
    ]),
  });
  assert.equal(r.status, 200);
  const inviato = JSON.parse(scritture()[0].init.body).variables.input;
  assert.deepEqual(inviato.message, { headline: 'Create Blog “prova”' }); // corpo con l'email tolto
  assert.ok(!JSON.stringify(inviato).includes('esempio.org'));
  const voce = env.DB.s.registro.at(-1);
  assert.equal(voce.azione, 'pubblicazione');
  assert.equal(voce.email, 'compagna@esempio.org');
  assert.match(voce.dettagli, /prova-articolo\.md/);
});

test('cancellare un articolo: passa', async () => {
  const r = await chiamaApi('/api/graphql', { method: 'POST', body: commit([], [{ path: 'site/src/content/blog/vecchio.md' }]) });
  assert.equal(r.status, 200);
});

const attacchi = {
  'modificare il codice del sito': commit([{ path: 'site/src/layouts/Base.astro', contents: b64('<script>') }]),
  'modificare la configurazione': commit([{ path: 'site/astro.config.mjs', contents: b64('x') }]),
  'modificare le automazioni': commit([{ path: '.github/workflows/deploy.yml', contents: b64('x') }]),
  'toccare l’archivio': commit([], [{ path: 'site/archivio/index.html' }]),
  'risalire le cartelle': commit([{ path: 'site/src/content/blog/../layouts/Base.md', contents: b64('x') }]),
  'sottocartella nascosta': commit([{ path: 'site/src/content/blog/a/b.md', contents: b64('x') }]),
  'file HTML travestito': commit([{ path: 'site/public/images/blog/foto.png', contents: b64('<html><script>alert(1)</script>') }]),
  'immagine SVG (può contenere script)': commit([{ path: 'site/public/images/blog/x.svg', contents: b64('<svg/>') }]),
  'pagina HTML nelle immagini': commit([{ path: 'site/public/images/blog/x.html', contents: b64('x') }]),
  'altro ramo': (() => { const c = commit([{ path: 'site/src/content/blog/a.md', contents: b64('x') }]); c.variables.input.branch.branchName = 'gh-pages'; return c; })(),
  'altro repository': (() => { const c = commit([{ path: 'site/src/content/blog/a.md', contents: b64('x') }]); c.variables.input.branch.repositoryNameWithOwner = 'falkatraz/altro'; return c; })(),
  'ramo indicato per id': (() => { const c = commit([{ path: 'site/src/content/blog/a.md', contents: b64('x') }]); c.variables.input.branch = { id: 'XYZ' }; return c; })(),
  'altra mutation (cancella ramo)': { query: 'mutation { deleteRef(input: {refId: "x"}) { clientMutationId } }' },
  'due mutation insieme': { query: `mutation($input: CreateCommitOnBranchInput!) { a: createCommitOnBranch(input: $input) { commit { oid } } b: updateRef(input: {refId: "x", oid: "y"}) { clientMutationId } }`, variables: commit().variables },
  'input scritto dentro la query': { query: `mutation { createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "${REPO}", branchName: "main"}, expectedHeadOid: "${HEAD}", message: {headline: "x"}, fileChanges: {additions: [{path: ".github/workflows/x.yml", contents: "eA=="}]}}) { commit { oid } } }` },
  'due operazioni nel documento': { query: `query A { viewer { login } } ${MUT.replace('mutation', 'mutation B')}`, variables: commit([{ path: '.github/x', contents: 'eA==' }]).variables },
  'subscription': { query: 'subscription { x }' },
  'mutation nascosta in un frammento': { query: 'mutation { ...F } fragment F on Mutation { deleteRef(input: {refId: "x"}) { clientMutationId } }' },
};
for (const [nome, corpo] of Object.entries(attacchi)) {
  test(`attacco bloccato: ${nome}`, async () => {
    const r = await chiamaApi('/api/graphql', { method: 'POST', body: corpo });
    assert.equal(r.status, 403, await r.text());
    assert.equal(scritture().length, 0);
    assert.ok(!chiamateGitHub.some((c) => c.url.endsWith('/graphql')));
  });
}

test('pubblicazione sospesa: niente scritture, le letture continuano', async () => {
  env.DB.s.impostazioni.set('sospesa', '1');
  const r = await chiamaApi('/api/graphql', { method: 'POST', body: commit([{ path: 'site/src/content/blog/a.md', contents: b64('x') }]) });
  assert.equal(r.status, 423);
  assert.equal(scritture().length, 0);
  assert.equal((await chiamaApi('/api/graphql', { method: 'POST', body: { query: 'query { viewer { login } }' } })).status, 200);
});

test('CORS: solo il sito può chiamare dal browser', async () => {
  const pre = (o) => api.fetch(new Request('https://x.workers.dev/api/graphql', { method: 'OPTIONS', headers: { Origin: o, 'Access-Control-Request-Headers': 'authorization' } }), env);
  assert.equal((await pre(SITO)).status, 204);
  assert.equal((await pre('https://cattivo.example')).status, 403);
  assert.equal((await chiamaApi('/api/v3/user')).headers.get('Access-Control-Allow-Origin'), SITO);
});

test('la chiave dell’app non esce mai verso il browser', async () => {
  const t = await (await chiamaApi(`/api/v3/repos/${REPO}/contents/x`)).text();
  assert.ok(!t.includes('ghs_finto') && !t.includes('PRIVATE KEY'));
});

// ---------- Login ----------
const chiamaLogin = async (percorso, { jwt, method = 'GET', body, origin } = {}) =>
  login.fetch(
    new Request(`https://falkatraz-login.esempio.workers.dev${percorso}`, {
      method,
      headers: { ...(jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {}), ...(origin ? { Origin: origin } : {}) },
      body,
    }),
    env,
  );

test('login senza Access, con JWT falso, scaduto o di un’altra app: rifiutato', async () => {
  assert.equal((await chiamaLogin('/auth')).status, 403);
  const altra = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  assert.equal((await chiamaLogin('/auth', { jwt: await jwtAccess('compagna@esempio.org', { chiave: altra.privateKey }) })).status, 403);
  assert.equal((await chiamaLogin('/auth', { jwt: await jwtAccess('compagna@esempio.org', { exp: -10 }) })).status, 403);
  assert.equal((await chiamaLogin('/auth', { jwt: await jwtAccess('compagna@esempio.org', { aud: 'altra' }) })).status, 403);
  assert.equal((await chiamaLogin('/auth', { jwt: await jwtAccess('compagna@esempio.org', { iss: 'https://altro.cloudflareaccess.com' }) })).status, 403);
});

test('login di chi non è in lista: rifiutato e registrato', async () => {
  const r = await chiamaLogin('/auth', { jwt: await jwtAccess('intruso@esempio.org') });
  assert.equal(r.status, 403);
  assert.equal(env.DB.s.registro.at(-1).azione, 'accesso rifiutato');
});

test('login di chi è in lista: consegna una sessione valida solo al sito', async () => {
  const r = await chiamaLogin('/auth', { jwt: await jwtAccess('Compagna@Esempio.org') });
  const t = await r.text();
  assert.equal(r.status, 200);
  assert.match(t, /authorization:github:success/);
  assert.match(r.headers.get('Content-Security-Policy'), /script-src 'nonce-/);
  assert.ok(t.includes(`var SITO = "${SITO}"`));
  const tok = /"token\\":\\"(fk1\.[^\\"]+)/.exec(t)[1];
  assert.equal((await chiamaApi('/api/v3/user', { gettone: tok })).status, 200);
});

test('gestione: solo l’amministratore', async () => {
  assert.equal((await chiamaLogin('/gestione', { jwt: await jwtAccess('compagna@esempio.org') })).status, 403);
  assert.equal((await chiamaLogin('/gestione')).status, 403);
  assert.equal((await chiamaLogin('/gestione', { jwt: await jwtAccess('admin@proton.me') })).status, 200);
});

test('gestione: aggiungere, togliere, sospendere; moduli da altri siti rifiutati', async () => {
  const jwt = await jwtAccess('admin@proton.me');
  const O = 'https://falkatraz-login.esempio.workers.dev';
  const modulo = (o) => new URLSearchParams(o);
  assert.equal((await chiamaLogin('/gestione', { jwt, method: 'POST', body: modulo({ azione: 'aggiungi', email: 'x@y.it' }), origin: 'https://cattivo.example' })).status, 403);
  assert.equal((await chiamaLogin('/gestione', { jwt, method: 'POST', body: modulo({ azione: 'aggiungi', email: 'x@y.it' }) })).status, 403);
  await chiamaLogin('/gestione', { jwt, method: 'POST', body: modulo({ azione: 'aggiungi', email: 'Nuova@Esempio.org' }), origin: O });
  assert.ok(env.DB.s.utenti.has('nuova@esempio.org'));
  await chiamaLogin('/gestione', { jwt, method: 'POST', body: modulo({ azione: 'togli', email: 'compagna@esempio.org' }), origin: O });
  assert.ok(!env.DB.s.utenti.has('compagna@esempio.org'));
  await chiamaLogin('/gestione', { jwt, method: 'POST', body: modulo({ azione: 'sospendi' }), origin: O });
  assert.equal(env.DB.s.impostazioni.get('sospesa'), '1');
  const pagina = await (await chiamaLogin('/gestione', { jwt })).text();
  assert.match(pagina, /SOSPESA/);
  assert.match(pagina, /utente tolto/);
});

test('gestione: un’email con HTML non diventa codice nella pagina', async () => {
  env.DB.s.registro.push({ quando: '2026-12-04T10:00:00Z', email: '<script>x</script>', azione: 'a', dettagli: '<img src=x onerror=alert(1)>' });
  const t = await (await chiamaLogin('/gestione', { jwt: await jwtAccess('admin@proton.me') })).text();
  assert.ok(!t.includes('<script>x') && !t.includes('<img src=x'));
});

test('registro: le voci oltre 90 giorni spariscono, la lista utenti resta', async () => {
  const vecchia = new Date(Date.now() - 91 * 86400e3).toISOString();
  const recente = new Date(Date.now() - 89 * 86400e3).toISOString();
  env.DB.s.registro.push({ quando: vecchia, email: 'a@b.it', azione: 'vecchia', dettagli: '' });
  env.DB.s.registro.push({ quando: recente, email: 'a@b.it', azione: 'recente', dettagli: '' });
  env.DB.s.utenti.set('storica@esempio.org', vecchia);
  await chiamaLogin('/auth', { jwt: await jwtAccess('compagna@esempio.org') });
  const azioni = env.DB.s.registro.map((r) => r.azione);
  assert.ok(!azioni.includes('vecchia'));
  assert.ok(azioni.includes('recente'));
  assert.ok(env.DB.s.utenti.has('storica@esempio.org'));
  assert.ok(env.DB.s.utenti.has('compagna@esempio.org'));
});

// ---------- Allineamento con Cloudflare Access ----------
const ADMIN_JWT = () => jwtAccess('admin@proton.me');
const ORIGINE_LOGIN = 'https://falkatraz-login.esempio.workers.dev';
const modulo = (o) => new URLSearchParams(o);
const ultimaRegola = () => JSON.parse(chiamateCF.filter((c) => c.init.method === 'PUT').at(-1).init.body);
const emailRegola = () => ultimaRegola().include.map((i) => i.email.email).sort();

test('Access: aggiungere una persona la mette anche nella regola di Cloudflare (niente più "Everyone")', async () => {
  await chiamaLogin('/gestione', { jwt: await ADMIN_JWT(), method: 'POST', body: modulo({ azione: 'aggiungi', email: 'Nuova@Esempio.org' }), origin: ORIGINE_LOGIN });
  assert.deepEqual(emailRegola(), ['admin@proton.me', 'compagna@esempio.org', 'nuova@esempio.org']);
  const r = ultimaRegola();
  assert.equal(r.decision, 'allow');
  assert.equal(r.session_duration, '24h'); // il resto della regola resta com'era
  assert.ok(!('id' in r) && !('created_at' in r));
  assert.ok(!JSON.stringify(r.include).includes('everyone'));
});

test('Access: togliere una persona la toglie dalla regola e chiude le sue sessioni', async () => {
  await chiamaLogin('/gestione', { jwt: await ADMIN_JWT(), method: 'POST', body: modulo({ azione: 'togli', email: 'compagna@esempio.org' }), origin: ORIGINE_LOGIN });
  assert.deepEqual(emailRegola(), ['admin@proton.me']);
  const revoca = chiamateCF.find((c) => c.url.endsWith('/revoke_user'));
  assert.equal(JSON.parse(revoca.init.body).email, 'compagna@esempio.org');
});

test('Access: se Cloudflare non risponde, la pagina lo dice e il robot blocca comunque chi è stato tolto', async () => {
  cfGuasto = true;
  const tok = await firmaSessione('compagna@esempio.org', env.SESSION_SECRET);
  const r = await chiamaLogin('/gestione', { jwt: await ADMIN_JWT(), method: 'POST', body: modulo({ azione: 'togli', email: 'compagna@esempio.org' }), origin: ORIGINE_LOGIN });
  assert.match(await r.text(), /non è stato aggiornato/);
  assert.equal((await chiamaApi('/api/v3/user', { gettone: tok })).status, 401);
});

test('Access: "Riallinea con Cloudflare" riscrive la regola', async () => {
  const r = await chiamaLogin('/gestione', { jwt: await ADMIN_JWT(), method: 'POST', body: modulo({ azione: 'riallinea' }), origin: ORIGINE_LOGIN });
  assert.match(await r.text(), /2 email autorizzate/);
  assert.deepEqual(emailRegola(), ['admin@proton.me', 'compagna@esempio.org']);
});

test('Access: la chiave Cloudflare non compare mai nella pagina', async () => {
  const t = await (await chiamaLogin('/gestione', { jwt: await ADMIN_JWT() })).text();
  assert.ok(!t.includes('cf-token-finto'));
});

test('gestione: la politica referrer lascia ai browser un Origin vero nei moduli', async () => {
  // Con "no-referrer" i browser mandano "Origin: null" e ogni pulsante di /gestione verrebbe rifiutato
  const r = await chiamaLogin('/gestione', { jwt: await ADMIN_JWT() });
  assert.equal(r.headers.get('Referrer-Policy'), 'same-origin');
});
