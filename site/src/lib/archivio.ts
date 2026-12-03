/**
 * Lettura dell'archivio originale di falkatraz.noblogs.org.
 *
 * Le pagine in `site/archivio/` e i media in `site/public/files/` sono copie
 * identiche del vecchio blog e NON vanno mai modificate. Questo modulo le legge
 * soltanto: estrae titolo, data, categorie e testo dell'articolo, e al momento
 * della build adatta i link (che puntavano al vecchio dominio) al nuovo sito.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const OLD_ORIGIN = 'https://falkatraz.noblogs.org';

export interface ArchivedPost {
  /** es. "2025/02/04/in-assemblea-generale-sabato-8-febbraio" */
  id: string;
  title: string;
  description: string;
  date: Date;
  tags: string[];
  /** HTML originale del corpo dell'articolo, con i soli link adattati */
  html: string;
}

// ---------------------------------------------------------------- utilità HTML

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
  rarr: '→', larr: '←', laquo: '«', raquo: '»', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', euro: '€', deg: '°',
  agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù',
  Agrave: 'À', Egrave: 'È', Eacute: 'É',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e] ?? m;
  });
}

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

/** Contenuto interno del primo <div class="entry-content…">, con i div bilanciati. */
function entryContent(html: string): string | null {
  const start = html.search(/<div class="entry-content[^"]*">/);
  if (start < 0) return null;
  const from = html.indexOf('>', start) + 1;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = from;
  let depth = 1;
  for (let m; (m = re.exec(html)); ) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (depth === 0) return html.slice(from, m.index).trim();
  }
  return null;
}

const meta = (html: string, prop: string) =>
  html.match(new RegExp(`<meta[^>]+property="${prop}"[^>]+content="([^"]*)"`, 'i'))?.[1];

// ----------------------------------------------------------- adattamento link

/*
 * Alcuni nomi di file e cartelle nell'archivio sono "storpiati": i byte UTF-8
 * sono stati letti come Windows-1252 (es. "universitÃ " invece di "università",
 * "dâ€™italiano" invece di "d’italiano"). Non li rinominiamo mai: queste due
 * funzioni servono solo a passare da un nome all'altro al momento della build.
 */
const CP1252: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020,
  0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152,
  0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022,
  0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
  0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};
const CP1252_BACK = new Map(Object.entries(CP1252).map(([b, c]) => [c, Number(b)]));

/** "università" -> "universitÃ " (come appare il nome storpiato sul disco) */
function toMojibake(s: string): string {
  return [...Buffer.from(s, 'utf8')].map((b) => String.fromCodePoint(CP1252[b] ?? b)).join('');
}

/** "dâ€™italiano" -> "d’italiano"; null se il testo non è un nome storpiato */
function unMojibake(s: string): string | null {
  if (!/[Â-ô]/.test(s)) return null;
  const bytes: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const b = c < 0x100 ? c : CP1252_BACK.get(c);
    if (b === undefined) return null;
    bytes.push(b);
  }
  const fixed = Buffer.from(bytes).toString('utf8');
  return fixed.includes('�') ? null : fixed;
}

/** Percorso del media nella copia locale, oppure null se il file non c'è. */
function mediaPath(publicDir: string, pathname: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (existsSync(join(publicDir, decoded))) return pathname;
  const alt = toMojibake(decoded);
  if (alt !== decoded && existsSync(join(publicDir, alt)))
    return alt.split('/').map(encodeURIComponent).join('/');
  return null;
}

/** Stessa regola dei tag del sito (src/lib/site.ts la riusa da qui). */
export const tagSlug = (tag: string) =>
  tag.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Slug ridotto a sole lettere e numeri, per confrontare vecchi e nuovi permalink. */
const looseSlug = (s: string) =>
  safeDecode(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Permalink di un articolo: /AAAA/MM/GG/slug/ oppure il vecchio /post/AAAA/MM/GG/slug(.html) */
const POST_PATH = /^\/(?:post\/)?((\d{4}\/\d{2}\/\d{2})\/([^/]+?))(?:\.html|\/(?:index\.html)?)?$/;
/** Link "breve" di WordPress: ?p=123 (nella copia scaricata: index.html@p=123.html) */
const SHORT_PATH = /^\/(?:index\.html@p=(\d+)\.html|index\.html)?$/;
/** Pagina di categoria o tag: /category/slug/, /post/category/slug/, /category/slug.1.html */
const TAXONOMY_PATH = /^\/(?:post\/)?(category|tag)\/([^/]+?)(?:\.\d+\.html|\/(?:index\.html)?)?$/;

interface RewriteContext {
  base: string;
  publicDir: string;
  /** percorso decodificato o "p:123" -> id del nuovo sito */
  ids: Map<string, string>;
  /** "AAAA/MM/GG" -> articoli di quel giorno */
  byDate: Map<string, { loose: string; id: string }[]>;
  /** "category:slug" / "tag:slug" -> nome leggibile */
  taxonomy: Map<string, string>;
}

/** Trova l'articolo di un vecchio permalink, anche se nel frattempo lo slug è cambiato. */
function findPost(ctx: RewriteContext, path: string, date: string, slug: string): string | undefined {
  const exact = ctx.ids.get(safeDecode(path));
  if (exact) return exact;
  const day = ctx.byDate.get(date) ?? [];
  const want = looseSlug(slug);
  const same = day.filter((p) => p.loose === want);
  if (same.length === 1) return same[0].id;
  const prefix = day.filter((p) => want && (p.loose.startsWith(want) || want.startsWith(p.loose)));
  if (prefix.length === 1) return prefix[0].id;
  if (day.length === 1) return day[0].id; // un solo articolo quel giorno: è lui
  return undefined;
}

/**
 * Riscrive un singolo URL trovato nel testo. Solo i link al vecchio blog cambiano:
 * - media (/files/…, /gallery/…)            -> copia locale
 * - articoli (anche con slug vecchio)        -> pagina del nuovo sito
 * - categorie e tag                          -> pagina del tag
 * - home e archivio per anno                 -> home e archivio del nuovo sito
 * - tutto il resto, e ciò che non si trova   -> invariato
 */
function rewriteUrl(raw: string, pageUrl: URL, ctx: RewriteContext): string {
  const u = raw.trim();
  if (!u || /^(#|mailto:|tel:|data:|javascript:)/i.test(u)) return raw;
  let abs: URL;
  try { abs = new URL(u, pageUrl); } catch { return raw; }
  if (abs.origin !== OLD_ORIGIN) return raw;
  const path = abs.pathname;
  const hash = abs.hash === '#comments' || abs.hash === '#respond' ? '' : abs.hash;

  if (path.startsWith('/files/') || path.startsWith('/gallery/')) {
    const local = mediaPath(ctx.publicDir, path);
    return local ? ctx.base + local + abs.hash : raw;
  }
  const post = path.match(POST_PATH);
  if (post) {
    const id = findPost(ctx, post[1], post[2], post[3]);
    if (id) return `${ctx.base}/blog/${id}/${hash}`;
  }
  const short = path.match(SHORT_PATH);
  if (short) {
    const wpId = short[1] ?? abs.searchParams.get('p');
    if (!wpId) return `${ctx.base}/`; // home del vecchio blog
    const id = ctx.ids.get(`p:${wpId}`);
    if (id) return `${ctx.base}/blog/${id}/${hash}`;
  }
  const tax = path.match(TAXONOMY_PATH);
  if (tax) {
    const name = ctx.taxonomy.get(`${tax[1]}:${safeDecode(tax[2])}`);
    if (name) return `${ctx.base}/tag/${tagSlug(name)}/`;
  }
  // archivi per anno, mese o giorno (/2007/, /archives/2007/07/, /2011/04/04/index.html)
  const year = path.match(/^\/(?:post\/)?(?:archives\/)?(\d{4})(?:\/\d{2}){0,2}\/?(?:index\.html)?$/);
  if (year) return `${ctx.base}/archivio/#y${year[1]}`;
  return raw;
}

function rewriteLinks(html: string, pageUrl: URL, ctx: RewriteContext): string {
  return html
    .replace(/\s(src|href|poster|data-src)="([^"]*)"/gi, (_m, attr: string, val: string) =>
      ` ${attr}="${rewriteUrl(decodeEntities(val), pageUrl, ctx).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)
    .replace(/\ssrcset="([^"]*)"/gi, (_m, val: string) => {
      const list = decodeEntities(val).split(',').map((part) => {
        const [url, ...rest] = part.trim().split(/\s+/);
        return [rewriteUrl(url, pageUrl, ctx), ...rest].join(' ');
      });
      return ` srcset="${list.join(', ').replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
    });
}

// -------------------------------------------------------------- lettura

const POST_FILE = /^(\d{4})\/(\d{2})\/(\d{2})\/([^/]+)\/index\.html$/;

function listPostFiles(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(rel ? join(dir, rel) : dir)) {
    const r = rel ? `${rel}/${name}` : name;
    if (statSync(join(dir, r)).isDirectory()) out.push(...listPostFiles(dir, r));
    else if (POST_FILE.test(r)) out.push(r);
  }
  return out;
}

/**
 * Tra due copie dello stesso articolo preferisce: slug ASCII semplice, poi slug
 * codificato (%E2%80%99, l'indirizzo originale di WordPress), e per ultimo quello
 * con caratteri storpiati (â€™) creato dalla copia scaricata.
 */
const score = (f: string) => (/[^\x00-\x7f]/.test(f) ? 2 : 0) + (/%[0-9A-F]{2}/i.test(f) ? 1 : 0);

/** Decodifica %XX e ripara i nomi storpiati (â€™ -> ’) creati dalla copia scaricata. */
function safeDecode(s: string): string {
  let out = s;
  try { out = decodeURIComponent(s); } catch { /* resta com'è */ }
  return unMojibake(out) ?? out;
}

/**
 * Indirizzo "pulito" per il nuovo sito: AAAA/MM/GG/slug con solo lettere,
 * numeri e trattini (es. "d’italiano" -> "ditaliano", "liberə" -> "libera").
 */
function cleanId(dir: string): string {
  const [y, m, d, slug] = dir.split('/');
  const clean = safeDecode(slug)
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/ə/g, 'a')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/(^-|-$)/g, '');
  return `${y}/${m}/${d}/${clean || 'articolo'}`;
}

const titleOf = (html: string) => html.match(/<h1 class="entry-title">([\s\S]*?)<\/h1>/)?.[1];

/**
 * Legge tutti gli articoli in `archiveDir`.
 * La copia scaricata a volte contiene lo stesso articolo due volte (slug con e
 * senza caratteri codificati): ne teniamo una sola, preferendo lo slug "pulito".
 */
export function readArchive(archiveDir: string, publicDir: string, base: string): ArchivedPost[] {
  if (!existsSync(archiveDir)) return [];
  const files = listPostFiles(archiveDir).sort((a, b) => score(a) - score(b) || a.localeCompare(b));

  const ids = new Map<string, string>(); // percorso decodificato -> id
  const byDate = new Map<string, { loose: string; id: string }[]>();
  const taxonomy = new Map<string, string>(); // "category:slug" -> nome
  const seen = new Set<string>();
  const used = new Set<string>(); // id già assegnati
  const chosen: { id: string; dir: string; html: string }[] = [];
  for (const file of files) {
    const html = readFileSync(join(archiveDir, file), 'utf8');
    const published = meta(html, 'article:published_time');
    const title = titleOf(html);
    if (!published || !title) continue;
    const dupKey = `${published}|${stripTags(title)}`;
    if (seen.has(dupKey)) continue;
    seen.add(dupKey);
    const dir = file.replace(/\/index\.html$/, '');
    let id = cleanId(dir);
    for (let n = 2; used.has(id); n++) id = `${cleanId(dir)}-${n}`;
    used.add(id);
    ids.set(safeDecode(dir), id);
    const wpId = html.match(/\bpostid-(\d+)\b/)?.[1];
    if (wpId) ids.set(`p:${wpId}`, id);
    const [y, m, d, slug] = dir.split('/');
    const day = `${y}/${m}/${d}`;
    if (!byDate.has(day)) byDate.set(day, []);
    byDate.get(day)!.push({ loose: looseSlug(slug), id });
    // nomi di categorie e tag, per collegare i vecchi link alle pagine dei tag
    for (const t of html.matchAll(/<a href="([^"]+)" rel="(category tag|tag)">([^<]+)<\/a>/g)) {
      const slugOf = t[1].match(/\/(category|tag)\/([^/]+?)(?:\/(?:index\.html)?)?$/);
      if (slugOf) taxonomy.set(`${slugOf[1]}:${safeDecode(slugOf[2])}`, decodeEntities(t[3]).trim());
    }
    chosen.push({ id, dir, html });
  }

  const ctx: RewriteContext = { base: base.replace(/\/$/, ''), publicDir, ids, byDate, taxonomy };
  return chosen.flatMap(({ id, dir, html }) => {
    const content = entryContent(html);
    if (content === null) return [];
    // I link relativi vanno risolti rispetto all'indirizzo ORIGINALE della pagina
    const pageUrl = new URL(`/${dir}/index.html`, OLD_ORIGIN);
    const tags = [...html.matchAll(/rel="(?:category )?tag"[^>]*>([^<]+)</g)].map((m) => decodeEntities(m[1]).trim());
    const description = decodeEntities(meta(html, 'og:description') ?? '')
      .replace(/\s*…?\s*Continua a leggere\s*→?\s*$/, '…')
      .trim();
    return [{
      id,
      title: stripTags(titleOf(html)!),
      description,
      date: new Date(meta(html, 'article:published_time')!),
      tags: [...new Set(tags)],
      html: rewriteLinks(content, pageUrl, ctx),
    }];
  });
}
