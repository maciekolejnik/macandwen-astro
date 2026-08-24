import { defineCollection } from 'astro:content';
import { z } from 'zod';
import { glob } from 'astro/loaders';

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    date: z.string().optional(),
    featured_image: z.url(),
    publishdate: z.string().optional(),
    small_image: z.url().optional(),
    summary: z.string().optional(),
  }),
});

const tips = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/tips' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    tags: z.array(z.string()).default([]),
    link: z.url().optional(),
    featured_image: z.url().optional(),
    small_image: z.url().optional(),
    // Required, and the sort key: a recommendation is a live claim, so what
    // matters is when we last stood behind it, not when we first wrote it.
    updated: z.string(),
  }),
});

export const collections = { blog, tips };