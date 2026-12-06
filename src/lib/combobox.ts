/**
 * Type-as-you-go suggestions under a text box. `attachSuggestions` is the
 * shared dropdown — matching, the list, arrow keys, picking — and says nothing
 * about what a pick means. `attachCombobox` builds a strict single choice on
 * it (place types, link targets, packing lists); `TagInput.astro` and the trip timeline's place field build free text with suggestions.
 */

export interface ComboOption {
  value: string;
  label: string;
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** Options matching `query`: those starting with it first, then any word
 * starting with it, then anything containing it. Empty query keeps them all. */
export function filterOptions(options: ComboOption[], query: string): ComboOption[] {
  const q = fold(query);
  if (!q) return options;

  const rank = (label: string) => {
    const l = fold(label);
    if (l.startsWith(q)) return 0;
    if (l.split(/[\s\-/]+/).some((word) => word.startsWith(q))) return 1;
    return l.includes(q) ? 2 : -1;
  };

  return options
    .map((option) => ({ option, rank: rank(option.label) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map(({ option }) => option);
}

/** The option the text exactly names, ignoring case and accents. */
export function exactMatch(options: ComboOption[], text: string): ComboOption | undefined {
  const t = fold(text);
  return t ? options.find((option) => fold(option.label) === t) : undefined;
}

export interface Suggestions {
  /** Filters by `query` (the box's text if omitted) and shows the list. */
  open(query?: string): void;
  close(): void;
  readonly isOpen: boolean;
}

interface SuggestOptions {
  input: HTMLInputElement;
  list: HTMLUListElement;
  /** Called on every open, so the caller can leave out what is already used. */
  options: () => ComboOption[];
  onPick: (option: ComboOption) => void;
  /** Highlight the top match as you type, so Enter takes it. Off for tags,
   * where Enter on "park" should add "park", not the suggested "Natural park". */
  autoHighlight?: boolean;
  /** Marks an option as the current choice in the list. */
  isCurrent?: (option: ComboOption) => boolean;
  emptyText?: string;
}

/** The dropdown both inputs share. Enter is only consumed when a suggestion is
 * highlighted; otherwise it falls through to the caller's own keydown. */
export function attachSuggestions({
  input,
  list,
  options,
  onPick,
  autoHighlight = false,
  isCurrent = () => false,
  emptyText = 'No matches',
}: SuggestOptions): Suggestions {
  let shown: ComboOption[] = [];
  let active = -1;

  // Rows cloned from a template cannot carry a fixed id, and the options'
  // ids hang off it for aria-activedescendant.
  list.id ||= `suggestions-${Math.random().toString(36).slice(2, 10)}`;
  input.setAttribute('aria-controls', list.id);

  const close = () => {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const pick = (option: ComboOption) => {
    close();
    onPick(option);
  };

  const paint = () => {
    list.replaceChildren(
      ...shown.map((option, index) => {
        const item = document.createElement('li');
        item.id = `${list.id}-${index}`;
        item.role = 'option';
        item.textContent = option.label;
        item.className =
          'cursor-pointer px-3 py-1.5 text-sm' +
          (index === active ? ' bg-stone-100' : '') +
          (isCurrent(option) ? ' font-medium' : '');
        item.setAttribute('aria-selected', String(index === active));
        // mousedown, not click: click comes after the input's blur.
        item.addEventListener('mousedown', (event) => {
          event.preventDefault();
          pick(option);
        });
        return item;
      }),
    );

    if (shown.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'px-3 py-1.5 text-sm text-stone-500';
      empty.textContent = emptyText;
      list.appendChild(empty);
    }

    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', `${list.id}-${active}`);
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const open = (query = input.value) => {
    shown = filterOptions(options(), query);
    active = autoHighlight && query.trim() && shown.length ? 0 : -1;
    paint();
  };

  input.addEventListener('input', () => open());
  input.addEventListener('blur', close);

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) return open();
      if (!shown.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = (active + step + shown.length) % shown.length;
      paint();
    } else if (event.key === 'Enter' && !list.hidden && shown[active]) {
      event.preventDefault();
      event.stopImmediatePropagation();
      pick(shown[active]);
    } else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  });

  return {
    open: (query?: string) => open(query),
    close,
    get isOpen() {
      return !list.hidden;
    },
  };
}

/** Wires one `[data-combobox]` rendered by `Combobox.astro`: a stand-in
 * for a `<select>` whose chosen value lives in a hidden input, and whose text
 * box only ever settles on a real option. */
export function attachCombobox(root: HTMLElement): void {
  const input = root.querySelector<HTMLInputElement>('[data-combobox-input]')!;
  const hidden = root.querySelector<HTMLInputElement>('[data-combobox-value]')!;
  const list = root.querySelector<HTMLUListElement>('[data-combobox-list]')!;
  const options: ComboOption[] = JSON.parse(root.dataset.options ?? '[]');

  const current = () => options.find((option) => option.value === hidden.value);

  const choose = (option: ComboOption | undefined) => {
    const value = option?.value ?? '';
    input.value = option?.label ?? '';
    if (hidden.value !== value) {
      hidden.value = value;
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  // Registered before the dropdown's own keydown, so Escape can still revert
  // the text before the dropdown swallows it.
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && suggestions.isOpen) choose(current());
  });

  const suggestions = attachSuggestions({
    input,
    list,
    options: () => options,
    onPick: choose,
    autoHighlight: true,
    isCurrent: (option) => option.value === hidden.value,
    emptyText: root.dataset.empty,
  });

  input.value = current()?.label ?? '';

  input.addEventListener('focus', () => {
    input.select();
    suggestions.open('');
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && suggestions.isOpen) {
      event.preventDefault();
      choose(exactMatch(options, input.value) ?? current());
      suggestions.close();
    }
  });

  // Leaving the box settles it: an exact name picks that type, an emptied box
  // clears the choice, and anything else goes back to what was chosen.
  input.addEventListener('blur', () => {
    if (!input.value.trim()) choose(undefined);
    else choose(exactMatch(options, input.value) ?? current());
  });
}
