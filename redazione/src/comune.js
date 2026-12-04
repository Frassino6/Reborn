// Pezzi condivisi dai due Worker: sessioni firmate, lista utenti, registro.

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Durata di una sessione del pannello (12 ore). */
export const DURATA_SESSIONE = 12 * 60 * 60;

export const b64url = {
  encode(bytes) {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode(str) {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

const ora = () => Math.floor(Date.now() / 1000);

async function chiaveHmac(segreto) {
  if (!segreto || segreto.length < 32) throw new Error('SESSION_SECRET mancante o troppo corto');
  return crypto.subtle.importKey('raw', enc.encode(segreto), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

/** Crea un gettone di sessione firmato: "fk1.<dati>.<firma>". */
export async function firmaSessione(email, segreto) {
  const nonce = b64url.encode(crypto.getRandomValues(new Uint8Array(12)));
  const dati = b64url.encode(enc.encode(JSON.stringify({ e: email, x: ora() + DURATA_SESSIONE, n: nonce })));
  const firma = await crypto.subtle.sign('HMAC', await chiaveHmac(segreto), enc.encode(`fk1.${dati}`));
  return `fk1.${dati}.${b64url.encode(new Uint8Array(firma))}`;
}

/** Verifica un gettone: restituisce l'email, o null se falso o scaduto. */
export async function verificaSessione(gettone, segreto) {
  const parti = typeof gettone === 'string' ? gettone.split('.') : [];
  if (parti.length !== 3 || parti[0] !== 'fk1') return null;
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      await chiaveHmac(segreto),
      b64url.decode(parti[2]),
      enc.encode(`fk1.${parti[1]}`),
    );
    if (!ok) return null;
    const { e, x } = JSON.parse(dec.decode(b64url.decode(parti[1])));
    if (typeof e !== 'string' || typeof x !== 'number' || x < ora()) return null;
    return e;
  } catch {
    return null;
  }
}

export const normalizzaEmail = (e) => String(e ?? '').trim().toLowerCase();

const amministratori = (env) =>
  String(env.ADMIN_EMAILS ?? '')
    .split(',')
    .map(normalizzaEmail)
    .filter(Boolean);

export const eAmministratore = (env, email) => amministratori(env).includes(normalizzaEmail(email));

/** Chi può scrivere: gli amministratori più la lista nel database. Letto a ogni richiesta. */
export async function puoScrivere(env, email) {
  const e = normalizzaEmail(email);
  if (!e) return false;
  if (eAmministratore(env, e)) return true;
  const riga = await env.DB.prepare('SELECT 1 FROM utenti WHERE email = ?').bind(e).first();
  return !!riga;
}

export async function pubblicazioneSospesa(env) {
  const riga = await env.DB.prepare("SELECT valore FROM impostazioni WHERE chiave = 'sospesa'").first();
  return riga?.valore === '1';
}

/** Le voci del registro più vecchie di così vengono cancellate (la lista utenti non si tocca). */
export const GIORNI_REGISTRO = 90;

export async function registra(env, email, azione, dettagli = '') {
  try {
    const limite = new Date(Date.now() - GIORNI_REGISTRO * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare('DELETE FROM registro WHERE quando < ?').bind(limite).run();
    await env.DB.prepare('INSERT INTO registro (quando, email, azione, dettagli) VALUES (?, ?, ?, ?)')
      .bind(new Date().toISOString(), normalizzaEmail(email), azione, String(dettagli).slice(0, 2000))
      .run();
  } catch (err) {
    console.error('registro non scritto', err);
  }
}

export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
