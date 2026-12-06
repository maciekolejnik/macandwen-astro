// One-off: turns the Markdown posts in src/content/blog into
// migrations/0017_import_blog_posts.sql, so production receives them through
// the same migrate job as the schema. Re-run it if a post changes before the
// move merges:
//
//   node scripts/import-blog-posts.mjs
//
// See docs/features/blog.md.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const source = 'src/content/blog';
const target = 'migrations/0017_import_blog_posts.sql';

function frontmatter(text, file) {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) throw new Error(`${file}: no frontmatter`);

  const data = {};
  for (const line of match[1].split('\n')) {
    const field = /^([a-z_]+): (".*")$/.exec(line);
    if (!field) throw new Error(`${file}: cannot read "${line}"`);
    data[field[1]] = JSON.parse(field[2]);
  }
  return { data, body: text.slice(match[0].length) };
}

// Strava's script-driven embed is stripped by the sanitiser, which allows no
// <script>. Its embed.js swaps the placeholder for this iframe, so the post
// gets the same thing without running Strava's code on the page.
function stravaIframes(body) {
  // The older iframe, www.strava.com/activities/<id>/embed/<hash>, is retired:
  // Strava answers 403 and forbids framing. Same activity, current embed.
  body = body.replace(
    /<iframe[^>]*src=["']https:\/\/www\.strava\.com\/activities\/(\d+)\/embed\/[0-9a-f]+["'][^>]*><\/iframe>/g,
    (_, id) =>
      `<iframe src="https://strava-embeds.com/activity/${id}?style=standard" width="100%" height="650" frameborder="0" title="Strava activity"></iframe>`,
  );
  return body.replace(
    /<div class="strava-embed-placeholder"([^>]*)><\/div>\s*<script src="https:\/\/strava-embeds\.com\/embed\.js"><\/script>/g,
    (_, attributes) => {
      const attr = (name) => new RegExp(`data-${name}="([^"]*)"`).exec(attributes)?.[1];
      const params = new URLSearchParams({ style: attr('style') ?? 'standard' });
      if (attr('token')) params.set('token', attr('token'));
      const src = `https://strava-embeds.com/${attr('embed-type')}/${attr('embed-id')}?${params}`;
      return `<iframe src="${src}" width="100%" height="650" frameborder="0" title="Strava activity"></iframe>`;
    },
  );
}

// Leftovers from when the blog was Hugo, which Astro printed as text.
function hugoShortcodes(body, file) {
  body = body
    .replace(
      /\{\{<\s*youtube\s+([\w-]+)\s*>\}\}/g,
      (_, id) =>
        `<iframe width="560" height="315" src="https://www.youtube.com/embed/${id}" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`,
    )
    .replace(/\{\{<\s*ref\s+"([\w-]+)\.md"\s*>\}\}/g, (_, slug) => `/blog/${slug}`);
  if (body.includes('{{<')) throw new Error(`${file}: unconverted Hugo shortcode`);
  return body;
}

const isoDate = (value, file) => {
  if (value === undefined) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${file}: date "${value}" is not YYYY-MM-DD`);
  return value;
};

const sqlString = (value) => (value === null ? 'NULL' : `'${value.replaceAll("'", "''")}'`);

// Stable ids, so re-running the script does not churn the migration.
const idFor = (slug) => {
  const hex = createHash('sha256').update(`blog_post:${slug}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const rows = readdirSync(source)
  .filter((name) => name.endsWith('.md'))
  .sort()
  .map((name) => {
    const slug = name.replace(/\.md$/, '');
    const { data, body } = frontmatter(readFileSync(join(source, name), 'utf8'), name);
    for (const key of Object.keys(data)) {
      if (!['title', 'date', 'publishdate', 'featured_image', 'small_image', 'summary'].includes(key)) {
        throw new Error(`${name}: unexpected field "${key}"`);
      }
    }
    if (!data.title || !data.featured_image) throw new Error(`${name}: title and featured_image are required`);

    const activity = isoDate(data.date, name);
    const published = isoDate(data.publishdate, name) ?? activity;
    if (!published) throw new Error(`${name}: needs a date or a publishdate`);

    return [
      idFor(slug),
      slug,
      data.title,
      data.summary?.trim() || null,
      hugoShortcodes(stravaIframes(body), name).trim() + '\n',
      data.featured_image,
      data.small_image ?? null,
      'published',
      activity,
      published,
    ];
  });

// One statement per post: D1 refuses a single statement over 100 KB.
const inserts = rows
  .map(
    (row) =>
      'INSERT INTO `blog_post`\n' +
      '  (`id`, `slug`, `title`, `summary`, `body`, `featured_image`, `thumbnail_image`, `status`, `activity_date`, `published_on`)\n' +
      `VALUES (${row.map(sqlString).join(', ')});`,
  )
  .join('\n--> statement-breakpoint\n');

writeFileSync(
  target,
  `-- The ${rows.length} posts that were Markdown files in src/content/blog, generated by
-- scripts/import-blog-posts.mjs. See docs/features/blog.md.

${inserts}
`,
);

console.log(`Wrote ${rows.length} posts to ${target}`);
