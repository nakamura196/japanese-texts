import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const news = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/news' }),
  schema: z.object({
    date: z.string(),
    order: z.number().default(0),
    title: z.object({
      en: z.string(),
      ja: z.string(),
    }),
    summary: z.object({
      en: z.string(),
      ja: z.string(),
    }),
  }),
});

export const collections = { news };
