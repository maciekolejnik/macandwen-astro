/**
 * Turning a file somebody picked into a URL in the bucket.
 *
 * Extracted from the place editor when trips needed the same thing. What lives
 * here is the part that is genuinely hard and identical either way — decoding
 * a format the browser may refuse, shrinking it, and posting it. What does not
 * live here is any of the row choreography around it: the two editors lay
 * their photos out differently and share nothing useful by pretending
 * otherwise.
 *
 * Browser-only, and imported from `<script>` blocks rather than the server.
 */

/**
 * How big an uploaded photo is kept. A phone shoots 4000 px wide and the
 * widest this is ever drawn is a full-width hero on a large screen, so
 * anything beyond this is bytes nobody sees. Resizing happens on the device:
 * `sharp` is native and does not run on Workers, Cloudflare Images is a paid
 * product for a problem this size, and a canvas turns a 5 MB photo into
 * roughly 300 KB before it leaves the phone — a faster upload as well as a
 * smaller object.
 */
export const MAX_UPLOAD_EDGE = 2000;

/** WebP because everything already in the bucket is WebP, and because the
 * quality difference against JPEG at this size is invisible while the file
 * is a third smaller. */
export const UPLOAD_TYPE = 'image/webp';
export const UPLOAD_QUALITY = 0.82;

export type Resized = { blob: Blob; width: number; height: number };

/**
 * Hands back a decoded bitmap, whatever the browser thinks of the format.
 *
 * Everything except Safari is missing a HEIC decoder, and there is no way to
 * ask a browser whether it has one short of trying, so this tries: a file the
 * browser handles costs nothing extra, and only when the decode fails is
 * `heic-to` — libheif compiled to wasm, and three megabytes of it — fetched to
 * do the work in software.
 *
 * The import is dynamic for exactly that reason. Safari users, and anyone
 * uploading a JPEG, never download the decoder at all; it arrives as its own
 * chunk the first time somebody actually needs it. The intermediate is JPEG at
 * high quality rather than PNG because libheif hands back raw pixels either
 * way and a lossless PNG of a twelve-megapixel photo is large enough to be
 * worth avoiding, while this is re-encoded to WebP a moment later regardless.
 */
async function bitmapOf(file: Blob, onSoftwareDecode: () => void) {
  try {
    return await createImageBitmap(file);
  } catch {
    onSoftwareDecode();
    const { heicTo } = await import('heic-to');
    const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.94 });
    return await createImageBitmap(jpeg);
  }
}

/**
 * Decodes the file, shrinks it to fit `MAX_UPLOAD_EDGE` and re-encodes it as
 * WebP. Returns the blob and the size it ended up, which is also what gets
 * stored on the row — so an uploaded photo never has to be downloaded again to
 * find out what shape it is.
 *
 * `createImageBitmap` is what refuses HEIC: Safari decodes it and Chrome and
 * Firefox do not. Since an iPhone shoots HEIC by default, refusing it would
 * refuse the most likely photo anybody has, so `bitmapOf` decodes it in wasm
 * instead.
 *
 * That path is slow enough to be worth admitting to — several seconds for a
 * large photo, on the main thread — hence the callback, which the caller uses
 * to say so rather than leave the row looking stuck.
 */
export async function resizeForUpload(
  file: Blob,
  onSoftwareDecode: () => void,
): Promise<Resized> {
  const source = await bitmapOf(file, onSoftwareDecode);
  const scale = Math.min(1, MAX_UPLOAD_EDGE / Math.max(source.width, source.height));
  const width = Math.round(source.width * scale);
  const height = Math.round(source.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(source, 0, 0, width, height);
  source.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, UPLOAD_TYPE, UPLOAD_QUALITY),
  );
  if (!blob) throw new Error('encode failed');

  return { blob, width, height };
}

/**
 * Posts the resized blob and answers with the URL it now lives at, or the
 * message to show when it did not work.
 *
 * The route takes the file as the raw body rather than multipart form data:
 * there is exactly one field, and the content type header is also the thing
 * being checked.
 */
export async function putPhoto(
  blob: Blob,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const response = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'content-type': UPLOAD_TYPE },
    body: blob,
  });

  const payload = (await response.json().catch(() => null)) as
    | { url?: string; error?: string }
    | null;

  if (!response.ok || !payload?.url) {
    return {
      ok: false,
      error: payload?.error ?? 'That upload did not work. Try again.',
    };
  }

  return { ok: true, url: payload.url };
}
