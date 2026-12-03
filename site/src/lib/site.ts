import { getCollection, type CollectionEntry } from 'astro:content';

export const SITE_TITLE = 'FALKATRAZ';
export const SITE_DESCRIPTION = 'Un archivio di articoli, vecchio stile.';

export type Post = CollectionEntry<'blog'>;

/** Link che rispetta il `base` (necessario su GitHub Pages /nome-repo/). */
export function url(path = '/'): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Articoli pubblicati, dal più recente. Le bozze si vedono solo in dev. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('blog', ({ data }) => import.meta.env.DEV || !data.draft);
  return posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export const tagSlug = (tag: string) =>
  tag.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const dateFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
const monthFmt = new Intl.DateTimeFormat('it-IT', { month: 'long' });
export const formatDate = (d: Date) => dateFmt.format(d);
export const monthName = (d: Date) => monthFmt.format(d);
