import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getPosts, SITE_TITLE, SITE_DESCRIPTION } from '../lib/site';

export async function GET(context: APIContext) {
  const posts = await getPosts();
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return rss({
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    site: context.site!,
    items: posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: `${base}/blog/${p.id}/`,
    })),
    customData: '<language>it-it</language>',
  });
}
