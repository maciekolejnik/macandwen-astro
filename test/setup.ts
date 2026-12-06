import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, beforeEach } from 'vitest';

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

beforeEach(async () => {
  // Order matters: sessions and accounts reference users.
  await env.DB.batch([
    // Tips and posts outlive their author (`set null`), and a migration seeds
    // the imported posts, so both are cleared by hand.
    env.DB.prepare('DELETE FROM tip'),
    env.DB.prepare('DELETE FROM blog_post'),
    env.DB.prepare('DELETE FROM session'),
    env.DB.prepare('DELETE FROM account'),
    env.DB.prepare('DELETE FROM verification'),
    env.DB.prepare('DELETE FROM user'),
  ]);
});
