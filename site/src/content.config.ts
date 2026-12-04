import { fileURLToPath } from 'node:url';
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { readArchive } from './lib/archivio';

const postSchema = z.object({
  title: z.string(),
  /** Riassunto facoltativo: vuoto non mostra nulla sotto il titolo. */
  description: z.string().trim().default(""),
  date: z.coerce.date(),
  tags: z.array(z.string()).default([]),
  draft: z.boolean().default(false),
  /** Firma facoltativa scelta da chi scrive (es. un nome di battaglia). */
  firma: z.string().trim().max(80).optional(),
});

/** Articoli nuovi, scritti in Markdown. */
const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: postSchema,
});

/**
 * Articoli del vecchio blog falkatraz.noblogs.org, letti dalle pagine originali
 * in `site/archivio/` (mai modificate). Vedi src/lib/archivio.ts.
 */
const archivio = defineCollection({
  loader: {
    name: 'archivio-noblogs',
    load: async ({ store, parseData, generateDigest, config, logger }) => {
      const posts = readArchive(
        fileURLToPath(new URL('archivio/', config.root)),
        fileURLToPath(config.publicDir),
        config.base,
      );
      store.clear();
      for (const p of posts) {
        const data = await parseData({ id: p.id, data: { title: p.title, description: p.description, date: p.date, tags: p.tags } });
        store.set({ id: p.id, data, digest: generateDigest(p.html), rendered: { html: p.html } });
      }
      logger.info(`${posts.length} articoli dall'archivio`);
    },
  },
  schema: postSchema,
});

export const collections = { blog, archivio };
