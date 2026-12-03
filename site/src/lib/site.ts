import { getCollection, type CollectionEntry } from 'astro:content';

export const SITE_TITLE = 'FALKATRAZ';
export const SITE_DESCRIPTION = 'Un archivio di articoli, vecchio stile.';

/** Articolo nuovo (Markdown) o del vecchio blog (archivio originale). */
export type Post = CollectionEntry<'blog'> | CollectionEntry<'archivio'>;

/** Link che rispetta il `base` (necessario su GitHub Pages /nome-repo/). */
export function url(path = '/'): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Articoli pubblicati, dal più recente. Le bozze si vedono solo in dev. */
export async function getPosts(): Promise<Post[]> {
  const visible = ({ data }: Post) => import.meta.env.DEV || !data.draft;
  const posts: Post[] = [
    ...(await getCollection('blog', visible)),
    ...(await getCollection('archivio', visible)),
  ];
  return posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

/** Una sola regola per gli indirizzi dei tag, condivisa con l'archivio. */
export { tagSlug } from './archivio';

/** Etichetta di un tag con il cancelletto, senza raddoppiarlo (alcune categorie lo hanno già). */
export const tagLabel = (tag: string) => (tag.startsWith('#') ? tag : `#${tag}`);

const dateFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
const monthFmt = new Intl.DateTimeFormat('it-IT', { month: 'long' });
export const formatDate = (d: Date) => dateFmt.format(d);
export const monthName = (d: Date) => monthFmt.format(d);
