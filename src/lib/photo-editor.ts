/**
 * The photo editor: a list of rows, an Add button, and whatever it takes to get
 * a picture off a phone and into the URL field.
 *
 * This began inside `PlaceForm.astro`, where one form had one list of photos
 * and the two could be the same piece of code. A trip broke that: it has a
 * gallery of its own *and* a list per timeline entry, so a page now runs a
 * dozen of these at once. Everything here is therefore per-instance — rows,
 * template, Add button, ceiling — with nothing but the measurement cache
 * shared, and that deliberately (see below).
 *
 * The markup is `PhotoRow.astro`'s and is not described here; this only ever
 * reaches for `data-photo-*` hooks, so the two can be restyled apart.
 */

import { putPhoto, resizeForUpload } from './photo-upload';

type Size = { width: number; height: number };

export type CollectedPhoto = {
  url: string;
  caption: string;
  width: number | null;
  height: number | null;
};

export interface PhotoEditorOptions {
  /** The <ul> the rows live in. */
  rows: HTMLElement;
  /** Cloned for each new row — normally a <template> holding one `PhotoRow`. */
  template: HTMLTemplateElement;
  /** Adds an empty row. Disabled on this instance's behalf when it is full. */
  addButton: HTMLElement;
  /**
   * How many photos this list may hold. A function rather than a number
   * because a place's ceiling moves with its checkboxes, and re-attaching the
   * editor to find out would be absurd.
   */
  limit: () => number;
  /**
   * What to write under the first row. A place's first photo is its picture
   * everywhere else on the site, so it is worth pointing at; a timeline entry's
   * photos are just photos, and the label would be noise.
   */
  mainLabel?: string;
}

export interface PhotoEditor {
  /** The rows with a URL in them, measured, in the order they are shown. */
  collect: () => Promise<CollectedPhoto[]>;
  /** How many rows exist, whether or not they have been filled in. */
  count: () => number;
  /** Re-runs the enable/disable pass — for when the ceiling moves. */
  refresh: () => void;
}

/** Long enough for a large photo on a phone connection, short enough that a
 * dead host does not hold the save hostage. */
const MEASURE_TIMEOUT_MS = 8000;

/**
 * A photo's shape is stored so the page can reserve its box before the image
 * arrives, and the browser is the only thing here that knows it: the file lives
 * on another host, so measuring it on the server would mean fetching it, while
 * the browser is about to load it anyway.
 *
 * Keyed by URL and never evicted, so editing a caption, reordering rows or
 * saving twice measures nothing again. A failure is cached as firmly as a
 * success — a URL that does not load will not load on the second attempt
 * either, and null is a perfectly good answer.
 *
 * Shared across every editor on the page on purpose: putting the same
 * photograph on the trip and on the day it was taken is the obvious thing to
 * do, and it should cost one measurement rather than two.
 */
const measurements = new Map<string, Promise<Size | null>>();

function measure(url: string) {
  const known = measurements.get(url);
  if (known) return known;

  const pending = new Promise<Size | null>((resolve) => {
    const image = new Image();
    let settled = false;
    const settle = (size: Size | null) => {
      if (settled) return;
      settled = true;
      resolve(size);
    };

    // A host that accepts the connection and then says nothing would otherwise
    // hang the save for as long as it felt like.
    const timer = setTimeout(() => settle(null), MEASURE_TIMEOUT_MS);
    image.addEventListener('load', () => {
      clearTimeout(timer);
      settle(
        image.naturalWidth > 0 && image.naturalHeight > 0
          ? { width: image.naturalWidth, height: image.naturalHeight }
          : null,
      );
    });
    image.addEventListener('error', () => {
      clearTimeout(timer);
      settle(null);
    });

    image.src = url;
  });

  measurements.set(url, pending);

  return pending;
}

const field = (row: Element, name: string) =>
  row.querySelector<HTMLInputElement>(`[data-photo-${name}]`)!;

function preview(row: Element, url: string) {
  const image = row.querySelector<HTMLImageElement>('[data-photo-preview]')!;
  if (url) image.src = url;
  image.hidden = !url;
}

function say(row: Element, message: string) {
  row.querySelector<HTMLParagraphElement>('[data-photo-status]')!.textContent = message;
}

export function attachPhotoEditor({
  rows,
  template,
  addButton,
  limit,
  mainLabel = '',
}: PhotoEditorOptions): PhotoEditor {
  const photoRows = () => [...rows.querySelectorAll<HTMLLIElement>('[data-photo-row]')];

  /** The ends have nowhere to move to, and only the first photo is the one
   * that gets used as the picture — so it is worth saying which that is. */
  const paint = () => {
    const all = photoRows();

    all.forEach((row, index) => {
      row.querySelector<HTMLButtonElement>('[data-move-up]')!.disabled = index === 0;
      row.querySelector<HTMLButtonElement>('[data-move-down]')!.disabled =
        index === all.length - 1;
      row.querySelector<HTMLParagraphElement>('[data-photo-position]')!.textContent =
        index === 0 ? mainLabel : '';
    });

    addButton.toggleAttribute('disabled', all.length >= limit());
  };

  const addRow = (focus = true) => {
    const row = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
    rows.appendChild(row);
    paint();
    if (focus) field(row, 'url').focus();

    return row;
  };

  // What the server already knows, so an entry being edited does not re-measure
  // photos that were measured when they were added.
  for (const row of photoRows()) {
    const url = field(row, 'url').value.trim();
    const width = Number(row.dataset.photoWidth);
    const height = Number(row.dataset.photoHeight);
    if (url && width > 0 && height > 0) {
      measurements.set(url, Promise.resolve({ width, height }));
    }
  }

  const upload = async (row: HTMLElement, file: File) => {
    const button = row.querySelector<HTMLButtonElement>('[data-upload-photo]')!;
    const url = field(row, 'url');

    button.disabled = true;
    say(row, 'Preparing…');

    try {
      const { blob, width, height } = await resizeForUpload(file, () =>
        say(row, 'Converting from HEIC — this can take a few seconds…'),
      );

      say(row, 'Uploading…');
      const result = await putPhoto(blob);

      if (!result.ok) {
        say(row, result.error);
        return;
      }

      url.value = result.url;
      // Already measured, on the file itself: the upload knows the shape it
      // wrote, so saving never has to load the photo back to learn it.
      measurements.set(result.url, Promise.resolve({ width, height }));
      preview(row, result.url);
      say(row, '');
    } catch (error) {
      // The message is deliberately vague — a visitor cannot act on a wasm
      // fault — but the console gets the real thing, because "could not be
      // read" covers everything from a corrupt file to a decoder that failed
      // to load, and those want telling apart.
      console.error('Photo upload failed', error);
      say(row, 'That file could not be read. Try a JPEG, PNG or WebP.');
    } finally {
      button.disabled = false;
    }
  };

  /**
   * Spreads a batch of picked files across rows: the first lands in the row
   * whose Upload button was pressed, and every other one gets a row of its own.
   * Someone back from a trip has thirty photos to add, and doing that a click
   * at a time is thirty rounds of the same four gestures.
   *
   * Sequential rather than `Promise.all`, deliberately. Resizing is canvas and
   * — for HEIC — wasm work on the main thread, so twenty at once would lock the
   * tab solid for the length of the whole batch and finish no sooner. One at a
   * time also means each row's status line is telling the truth about what is
   * happening right now.
   *
   * A file that fails takes its own row down with it and nothing else: the row
   * keeps its message, and the rest of the batch carries on. Losing twenty-nine
   * good photos to one corrupt one would be a poor trade.
   */
  const uploadAll = async (first: HTMLElement, files: File[]) => {
    // The cap is counted against rows, not files, because the rows already
    // present — pasted links included — are what the server will be asked to
    // save. Anything over it is refused here rather than at the far end of a
    // long upload.
    const room = limit() - photoRows().length + 1;
    const accepted = files.slice(0, Math.max(room, 0));
    const dropped = files.length - accepted.length;

    const targets = [first, ...accepted.slice(1).map(() => addRow(false))];

    for (const [index, file] of accepted.entries()) {
      await upload(targets[index], file);
    }

    if (dropped > 0) {
      say(
        first,
        `Only ${accepted.length} would fit — ${dropped} ${
          dropped === 1 ? 'photo was' : 'photos were'
        } left out.`,
      );
    }
  };

  // Measuring as the URL is typed rather than only on save, so the request
  // overlaps with the rest of the form being filled in and submitting is still
  // instant. `change` rather than `input`: a URL is not worth loading halfway
  // through being typed.
  rows.addEventListener('change', (event) => {
    const target = event.target as HTMLElement;

    if (target.matches('[data-photo-url]')) {
      const url = (target as HTMLInputElement).value.trim();
      if (url) void measure(url);

      const row = target.closest<HTMLLIElement>('[data-photo-row]');
      if (row) preview(row, url);
      return;
    }

    // Picking files is the other half of the same listener: `change` is what a
    // file input fires too.
    if (target.matches('[data-photo-file]')) {
      const input = target as HTMLInputElement;
      const row = input.closest<HTMLLIElement>('[data-photo-row]');
      const files = Array.from(input.files ?? []);
      // Cleared so choosing the same file again still fires a change.
      input.value = '';
      if (row && files.length) void uploadAll(row, files);
    }
  });

  // One listener on the container, so rows added later need no wiring.
  rows.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest('button');
    const row = (event.target as HTMLElement).closest<HTMLLIElement>('[data-photo-row]');
    if (!button || !row || !rows.contains(button)) return;

    if (button.hasAttribute('data-upload-photo')) {
      field(row, 'file').click();
    } else if (button.hasAttribute('data-remove-photo')) {
      row.remove();
    } else if (button.hasAttribute('data-move-up')) {
      const previous = row.previousElementSibling;
      if (previous) rows.insertBefore(row, previous);
    } else if (button.hasAttribute('data-move-down')) {
      const next = row.nextElementSibling;
      if (next) rows.insertBefore(next, row);
    } else {
      return;
    }

    paint();
  });

  addButton.addEventListener('click', () => addRow());
  paint();

  return {
    count: () => photoRows().length,
    refresh: paint,
    /**
     * Waits for the measurements, which is the one place saving blocks on the
     * network. Nearly always instant: the URL was measured when it was typed,
     * and the answer is cached. When it is not — a URL pasted and saved in the
     * same breath, a slow host — the timeout bounds the wait and a photo simply
     * saves unmeasured.
     */
    collect: async () => {
      const photos = await Promise.all(
        photoRows().map(async (row) => {
          const url = field(row, 'url').value.trim();
          const caption = field(row, 'caption').value.trim();
          const size = url ? await measure(url) : null;

          return {
            url,
            caption,
            width: size?.width ?? null,
            height: size?.height ?? null,
          };
        }),
      );

      return photos.filter((photo) => photo.url.length > 0);
    },
  };
}
