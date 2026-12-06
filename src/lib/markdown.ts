import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkSmartypants from 'remark-smartypants';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import type { Element, Root } from 'hast';

/**
 * Markdown stored in D1, rendered on request. The same remark/rehype family
 * Astro uses for the content collections, so a post reads the same whichever
 * side of the move it is on.
 *
 * Only admins write, but the output is sanitised anyway: a stolen admin
 * session should not become a stored script on every visitor's page. Raw HTML
 * is allowed through `rehype-raw` because embeds need it, and then the
 * sanitiser decides what survives — GitHub's rules, plus iframes from the few
 * hosts we actually embed.
 */

export const EMBED_HOSTS = [
  'www.youtube.com',
  'www.youtube-nocookie.com',
  'www.strava.com',
  'strava-embeds.com',
];

const schema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'iframe'],
  attributes: {
    ...defaultSchema.attributes,
    iframe: [
      'src',
      'width',
      'height',
      'title',
      'allow',
      'allowFullScreen',
      'frameBorder',
      'referrerPolicy',
      'loading',
    ],
  },
  protocols: { ...defaultSchema.protocols, src: ['https'] },
};

function isAllowedEmbed(src: unknown): boolean {
  if (typeof src !== 'string') return false;
  try {
    const url = new URL(src);
    return url.protocol === 'https:' && EMBED_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

/** The schema can allow a tag but not a host, so this finishes the job. */
function rehypeEmbeds() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName !== 'iframe' || !parent || index === undefined) return;

      if (!isAllowedEmbed(node.properties.src)) {
        parent.children.splice(index, 1);
        return index;
      }
      node.properties.loading = 'lazy';
    });
  };
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  // Curly quotes and ellipses, as Astro renders Markdown by default.
  .use(remarkSmartypants)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeSanitize, schema)
  .use(rehypeEmbeds)
  .use(rehypeStringify);

export async function renderMarkdown(markdown: string): Promise<string> {
  return String(await processor.process(markdown));
}
