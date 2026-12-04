// Worker "falkatraz-api": il filtro tra il pannello e GitHub.
// Il pannello (Sveltia CMS) usa questo Worker come se fosse l'API di GitHub (api_root).
// - chi non ha una sessione valida, o non è più nella lista, viene rifiutato a ogni richiesta;
// - le letture passano (il repository è comunque pubblico);
// - l'unica scrittura ammessa è un commit su main che tocca SOLO articoli e immagini del blog;
// - la chiave dell'app GitHub resta qui dentro: il browser non la vede mai.

import { Kind, parse } from 'graphql';
import { b64url, puoScrivere, pubblicazioneSospesa, registra, verificaSessione } from './comune.js';

const enc = new TextEncoder();

// ---------- Regole su cosa si può scrivere ----------

export const ARTICOLO = /^site\/src\/content\/blog\/[a-z0-9](?:[a-z0-9-]{0,150}[a-z0-9])?\.md$/;
export const IMMAGINE = /^site\/public\/images\/blog\/[a-z0-9](?:[a-z0-9_-]|\.(?!\.)){0,150}\.(?:jpe?g|png|gif|webp|avif)$/i;
const MAX_ARTICOLO = 1024 * 1024; // 1 MB di testo
const MAX_IMMAGINE = 15 * 1024 * 1024; // 15 MB
const MAX_FILE = 40;

/** Riconosce davvero il formato dell'immagine dai primi byte, non dal nome. */
function eImmagineVera(path, b) {
  const est = path.split('.').pop().toLowerCase();
  const ini = (...x) => x.every((v, i) => b[i] === v);
  const asc = (s, off = 0) => [...s].every((c, i) => b[off + i] === c.charCodeAt(0));
  switch (est) {
    case 'jpg':
    case 'jpeg':
      return ini(0xff, 0xd8, 0xff);
    case 'png':
      return ini(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case 'gif':
      return asc('GIF87a') || asc('GIF89a');
    case 'webp':
      return asc('RIFF') && asc('WEBP', 8);
    case 'avif':
      return asc('ftyp', 4) && (asc('avif', 8) || asc('avis', 8));
    default:
      return false;
  }
}

function decodificaBase64(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('contenuto non valido');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** Controlla l'input di createCommitOnBranch. Restituisce { input ripulito, file toccati } o lancia un errore. */
export function controllaCommit(input, env) {
  if (!input || typeof input !== 'object') throw new Error('commit mancante');
  const consentite = new Set(['branch', 'expectedHeadOid', 'fileChanges', 'message', 'clientMutationId']);
  for (const k of Object.keys(input)) if (!consentite.has(k)) throw new Error(`campo non ammesso: ${k}`);

  const ramo = input.branch ?? {};
  if (Object.keys(ramo).some((k) => k !== 'repositoryNameWithOwner' && k !== 'branchName'))
    throw new Error('ramo non ammesso');
  if (String(ramo.repositoryNameWithOwner).toLowerCase() !== env.REPO.toLowerCase())
    throw new Error('repository non ammesso');
  if (ramo.branchName !== env.BRANCH) throw new Error('ramo non ammesso');
  if (typeof input.expectedHeadOid !== 'string' || !/^[0-9a-f]{40}$/.test(input.expectedHeadOid))
    throw new Error('expectedHeadOid mancante');

  const fc = input.fileChanges ?? {};
  if (Object.keys(fc).some((k) => k !== 'additions' && k !== 'deletions')) throw new Error('modifica non ammessa');
  const aggiunte = fc.additions ?? [];
  const cancellate = fc.deletions ?? [];
  if (!Array.isArray(aggiunte) || !Array.isArray(cancellate)) throw new Error('modifica non ammessa');
  if (aggiunte.length + cancellate.length === 0) throw new Error('nessuna modifica');
  if (aggiunte.length + cancellate.length > MAX_FILE) throw new Error('troppi file in una volta');

  const toccati = [];
  for (const a of aggiunte) {
    if (!a || typeof a !== 'object' || Object.keys(a).some((k) => k !== 'path' && k !== 'contents'))
      throw new Error('file non valido');
    const { path } = a;
    const byte = decodificaBase64(a.contents);
    if (ARTICOLO.test(path)) {
      if (byte.length > MAX_ARTICOLO) throw new Error(`articolo troppo grande: ${path}`);
      new TextDecoder('utf-8', { fatal: true }).decode(byte); // deve essere testo UTF-8
    } else if (IMMAGINE.test(path)) {
      if (byte.length > MAX_IMMAGINE) throw new Error(`immagine troppo grande: ${path}`);
      if (!eImmagineVera(path, byte)) throw new Error(`il file non è un'immagine vera: ${path}`);
    } else {
      throw new Error(`percorso non ammesso: ${path}`);
    }
    toccati.push(`+${path}`);
  }
  for (const d of cancellate) {
    if (!d || typeof d !== 'object' || Object.keys(d).some((k) => k !== 'path')) throw new Error('file non valido');
    if (!ARTICOLO.test(d.path) && !IMMAGINE.test(d.path)) throw new Error(`percorso non ammesso: ${d.path}`);
    toccati.push(`-${d.path}`);
  }

  // Il messaggio del commit è pubblico: niente email, niente corpo (dove finirebbe un "Signed-off-by")
  const titolo =
    String(input.message?.headline ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\S+@\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'Aggiornamento articoli';

  const pulito = {
    branch: { repositoryNameWithOwner: env.REPO, branchName: env.BRANCH },
    expectedHeadOid: input.expectedHeadOid,
    fileChanges: {
      ...(aggiunte.length ? { additions: aggiunte.map(({ path, contents }) => ({ path, contents })) } : {}),
      ...(cancellate.length ? { deletions: cancellate.map(({ path }) => ({ path })) } : {}),
    },
    message: { headline: titolo },
  };
  return { input: pulito, toccati, titolo };
}

/**
 * Esamina una richiesta GraphQL. Le query (letture) passano; una mutation passa solo se è un
 * unico createCommitOnBranch(input: $variabile) e quella variabile supera controllaCommit.
 */
export function controllaGraphQL(corpo, env) {
  if (!corpo || typeof corpo.query !== 'string') throw new Error('richiesta GraphQL non valida');
  const doc = parse(corpo.query, { noLocation: true, maxTokens: 20000 });
  const operazioni = doc.definitions.filter((d) => d.kind === Kind.OPERATION_DEFINITION);
  if (operazioni.length !== 1) throw new Error('una sola operazione per richiesta');
  if (doc.definitions.some((d) => d.kind !== Kind.OPERATION_DEFINITION && d.kind !== Kind.FRAGMENT_DEFINITION))
    throw new Error('definizione non ammessa');
  const op = operazioni[0];

  if (op.operation === 'query') return { tipo: 'lettura', corpo };
  if (op.operation !== 'mutation') throw new Error('operazione non ammessa');

  const campi = op.selectionSet.selections;
  if (campi.length !== 1 || campi[0].kind !== Kind.FIELD || campi[0].name.value !== 'createCommitOnBranch')
    throw new Error('mutation non ammessa');
  if (campi[0].directives?.length) throw new Error('direttive non ammesse');
  const args = campi[0].arguments ?? [];
  if (args.length !== 1 || args[0].name.value !== 'input' || args[0].value.kind !== Kind.VARIABLE)
    throw new Error('argomenti non ammessi');
  const nomeVar = args[0].value.name.value;
  const variabili = corpo.variables ?? {};
  const { input, toccati, titolo } = controllaCommit(variabili[nomeVar], env);
  return {
    tipo: 'commit',
    toccati,
    titolo,
    corpo: { query: corpo.query, variables: { ...variabili, [nomeVar]: input } },
  };
}

// ---------- Gettone dell'app GitHub ----------

function pemInDer(pem) {
  const corpo = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(corpo), (c) => c.charCodeAt(0));
  if (!pem.includes('BEGIN RSA PRIVATE KEY')) return der; // già PKCS#8
  // GitHub dà la chiave in PKCS#1: la avvolgo in PKCS#8 per WebCrypto
  const lung = (n) =>
    n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : n < 0x10000 ? [0x82, n >> 8, n & 0xff] : [0x83, n >> 16, (n >> 8) & 0xff, n & 0xff];
  const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const ottetti = [0x04, ...lung(der.length)];
  const interno = [0x02, 0x01, 0x00, ...algo, ...ottetti];
  return new Uint8Array([0x30, ...lung(interno.length + der.length), ...interno, ...der]);
}

let gettoneApp = { valore: '', scadenza: 0 };

async function jwtApp(env) {
  const chiave = await crypto.subtle.importKey(
    'pkcs8',
    pemInDer(env.GITHUB_APP_PRIVATE_KEY),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const adesso = Math.floor(Date.now() / 1000);
  const parte = (o) => b64url.encode(enc.encode(JSON.stringify(o)));
  const dati = `${parte({ alg: 'RS256', typ: 'JWT' })}.${parte({ iat: adesso - 60, exp: adesso + 540, iss: env.GITHUB_APP_ID })}`;
  const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chiave, enc.encode(dati));
  return `${dati}.${b64url.encode(new Uint8Array(firma))}`;
}

const intestazioniGitHub = (gettone) => ({
  Authorization: `Bearer ${gettone}`,
  Accept: 'application/vnd.github+json',
  'User-Agent': 'falkatraz-redazione',
  'X-GitHub-Api-Version': '2022-11-28',
});

async function gettoneInstallazione(env) {
  if (gettoneApp.valore && Date.now() < gettoneApp.scadenza) return gettoneApp.valore;
  const jwt = await jwtApp(env);
  const inst = await fetch(`https://api.github.com/repos/${env.REPO}/installation`, { headers: intestazioniGitHub(jwt) });
  if (!inst.ok) throw new Error(`app GitHub non installata sul repository (${inst.status})`);
  const { id } = await inst.json();
  const r = await fetch(`https://api.github.com/app/installations/${id}/access_tokens`, {
    method: 'POST',
    headers: { ...intestazioniGitHub(jwt), 'Content-Type': 'application/json' },
    // Il gettone vale solo per questo repository e solo per i contenuti, anche se l'app avesse di più
    body: JSON.stringify({ repositories: [env.REPO.split('/')[1]], permissions: { contents: 'write', metadata: 'read' } }),
  });
  if (!r.ok) throw new Error(`gettone GitHub non ottenuto (${r.status})`);
  const { token, expires_at } = await r.json();
  gettoneApp = { valore: token, scadenza: Date.parse(expires_at) - 5 * 60 * 1000 };
  return token;
}

// ---------- Risposte ----------

function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.SITE_ORIGIN,
    'Access-Control-Expose-Headers': 'ETag, Link, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Used, Retry-After',
    Vary: 'Origin',
  };
}

const json = (env, dati, status = 200, extra = {}) =>
  new Response(JSON.stringify(dati), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(env), ...extra },
  });

const rifiuto = (env, status, message) => json(env, { message }, status);

async function inoltra(env, percorso, init = {}) {
  const gettone = await gettoneInstallazione(env);
  return fetch(`https://api.github.com${percorso}`, {
    ...init,
    headers: { ...intestazioniGitHub(gettone), ...(init.headers ?? {}) },
  });
}

function rispostaDaGitHub(env, r, corpo) {
  const h = new Headers({ ...cors(env), 'Cache-Control': 'no-store' });
  for (const k of ['Content-Type', 'ETag', 'Link', 'Retry-After', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'X-RateLimit-Used']) {
    const v = r.headers.get(k);
    if (v) h.set(k, v);
  }
  return new Response(corpo ?? r.body, { status: r.status, headers: h });
}

// ---------- REST: solo letture ----------

async function rest(request, env, percorso, search) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return rifiuto(env, 403, 'Scrittura non ammessa da qui');

  // Il pannello chiede chi sei: rispondo con un nome generico, così il tuo nome non finisce mai su GitHub
  if (percorso === '/user')
    return json(env, { login: 'redazione', id: 0, name: 'Redazione', html_url: env.SITE_ORIGIN, avatar_url: '', type: 'User' });
  if (percorso === '/user/repository_invitations') return json(env, []);

  const base = `/repos/${env.REPO}`;
  if (percorso.toLowerCase() === base.toLowerCase()) {
    const r = await inoltra(env, `${base}${search}`);
    if (!r.ok) return rispostaDaGitHub(env, r);
    const dati = await r.json();
    // Con il gettone di un'app GitHub non dice i "permessi" dell'utente: il pannello deve sapere che può scrivere
    dati.permissions = { admin: false, maintain: false, push: true, triage: false, pull: true };
    return json(env, dati);
  }
  if (percorso.toLowerCase().startsWith(`${base.toLowerCase()}/`)) {
    const accept = request.headers.get('Accept');
    const inm = request.headers.get('If-None-Match');
    const r = await inoltra(env, `${base}${percorso.slice(base.length)}${search}`, {
      method: request.method,
      headers: { ...(accept ? { Accept: accept } : {}), ...(inm ? { 'If-None-Match': inm } : {}) },
    });
    return rispostaDaGitHub(env, r);
  }
  return rifiuto(env, 403, 'Percorso non ammesso');
}

// ---------- GraphQL ----------

async function graphql(request, env, email) {
  if (request.method !== 'POST') return rifiuto(env, 405, 'Metodo non permesso');
  let esame;
  try {
    const testo = await request.text();
    if (testo.length > 60 * 1024 * 1024) throw new Error('richiesta troppo grande');
    esame = controllaGraphQL(JSON.parse(testo), env);
  } catch (err) {
    await registra(env, email, 'richiesta bloccata', err.message);
    return rifiuto(env, 403, `Bloccato: ${err.message}`);
  }
  if (esame.tipo === 'commit' && (await pubblicazioneSospesa(env)))
    return rifiuto(env, 423, "La pubblicazione è sospesa dall'amministratore.");

  const r = await inoltra(env, '/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(esame.corpo),
  });
  const corpo = await r.text();
  if (esame.tipo === 'commit') {
    let oid = '';
    try {
      oid = JSON.parse(corpo)?.data?.createCommitOnBranch?.commit?.oid ?? '';
    } catch {}
    await registra(env, email, oid ? 'pubblicazione' : 'pubblicazione fallita', `${esame.titolo} | ${esame.toccati.join(' ')}${oid ? ` | commit ${oid.slice(0, 7)}` : ''}`);
  }
  return rispostaDaGitHub(env, r, corpo);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origine = request.headers.get('Origin');

    if (request.method === 'OPTIONS') {
      if (origine !== env.SITE_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          ...cors(env),
          'Access-Control-Allow-Methods': 'GET, HEAD, POST',
          'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') ?? 'Authorization, Content-Type',
          'Access-Control-Max-Age': '600',
        },
      });
    }

    const m = /^(?:token|bearer)\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '');
    const email = m ? await verificaSessione(m[1], env.SESSION_SECRET) : null;
    if (!email) return rifiuto(env, 401, 'Sessione non valida o scaduta: rientra dal pannello.');
    if (!(await puoScrivere(env, email))) return rifiuto(env, 401, 'Non sei più nella lista di chi può pubblicare.');

    try {
      if (url.pathname === '/api/graphql') return await graphql(request, env, email);
      if (url.pathname.startsWith('/api/v3/'))
        return await rest(request, env, url.pathname.slice('/api/v3'.length), url.search);
      return rifiuto(env, 404, 'Non trovato');
    } catch (err) {
      console.error(err);
      return rifiuto(env, 502, 'Errore nel collegamento con GitHub');
    }
  },
};
