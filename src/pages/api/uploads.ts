import type { APIRoute } from 'astro';
import { error, json } from '../../lib/api';
import {
  ALLOWED_UPLOAD_TYPES,
  MAX_UPLOAD_BYTES,
  quotaFor,
  storeUpload,
} from '../../lib/media';
import { formatBytes } from '../../lib/places-constants';
import { isAdmin } from '../../lib/db/places';

export const prerender = false;

/**
 * Takes one photo and answers with the URL it now lives at.
 *
 * The body is the file itself rather than multipart form data: there is
 * exactly one field, and a raw body means no parser and no boundary handling
 * for something the editor already holds as a `Blob`. The content type is the
 * header, which is also the thing being checked.
 *
 * Nothing here knows about entries. An upload happens while the entry is still
 * being written, so this hands back a URL and the editor puts it in the photo
 * row like any other; saving the entry is what makes it stick. That is why the
 * only thing asked of the caller is a session.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to upload a photo');

  const contentType = request.headers.get('content-type')?.split(';')[0].trim() ?? '';
  if (!(contentType in ALLOWED_UPLOAD_TYPES)) {
    return error(415, 'Photos must be WebP, JPEG, PNG or AVIF');
  }

  // Checked before reading, so an oversized upload is refused rather than
  // buffered. The header is a claim, so the bytes are counted again below.
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
    return error(413, 'That photo is too large');
  }

  const body = await request.arrayBuffer();
  if (body.byteLength === 0) return error(400, 'That upload was empty');
  if (body.byteLength > MAX_UPLOAD_BYTES) {
    return error(413, 'That photo is too large');
  }

  // Checked per person, not per site: storage is the one thing here a single
  // account can spend without limit, and the photos of somebody who has been
  // adding places for years should not be squeezed by somebody who uploaded a
  // camera roll last week.
  //
  // Racy by construction — two uploads in flight both read the same total —
  // and deliberately left that way. Serialising them would need a lock for a
  // one-person-at-a-time form, and the worst case is a few hundred kilobytes
  // over a hundred-megabyte line.
  //
  // Not applied to an admin. The quota rations the site's storage between its
  // users; the person who pays for it is not one of the parties it is
  // protecting anyone from. The per-upload size cap still holds, since that
  // one is about not streaming half a gigabyte through a Worker.
  const unlimited = isAdmin(locals.user);
  const quota = await quotaFor(locals.user.id);
  if (!unlimited && body.byteLength > quota.remaining) {
    return error(
      507,
      `That would go over your ${formatBytes(quota.limit)} of photo storage. ` +
        `You have ${formatBytes(quota.remaining)} left — delete some photos to free space.`,
    );
  }

  const url = await storeUpload(locals.user.id, body, contentType);

  // Null rather than a negative number for an admin, since "how much is left"
  // is not a question their upload has an answer to.
  return json(
    { url, remaining: unlimited ? null : quota.remaining - body.byteLength },
    201,
  );
};
