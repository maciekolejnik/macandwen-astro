import { describe, expect, it } from 'vitest';
import { attachCombobox, attachSuggestions, filterOptions } from '../src/lib/combobox';

const options = [
  { value: 'beach', label: 'Beach' },
  { value: 'lake', label: 'Lake' },
  { value: 'wild', label: 'Wild swimming spot' },
  { value: 'cafe', label: 'Café' },
];

describe('filterOptions', () => {
  it('ranks prefix, then word start, then substring, ignoring accents', () => {
    expect(filterOptions(options, 'sw').map((o) => o.value)).toEqual(['wild']);
    expect(filterOptions(options, 'a').map((o) => o.value)).toEqual(['beach', 'lake', 'cafe']);
    expect(filterOptions(options, 'cafe').map((o) => o.value)).toEqual(['cafe']);
    expect(filterOptions(options, '  ')).toHaveLength(4);
  });
});

function mount(selected = '') {
  document.body.innerHTML = `
    <div data-combobox data-options='${JSON.stringify(options)}'>
      <input type="hidden" id="t" value="${selected}" data-combobox-value />
      <input type="text" data-combobox-input />
      <ul id="t-list" hidden data-combobox-list></ul>
    </div>`;
  attachCombobox(document.querySelector<HTMLElement>('[data-combobox]')!);
  return {
    input: document.querySelector<HTMLInputElement>('[data-combobox-input]')!,
    value: document.querySelector<HTMLInputElement>('#t')!,
    list: document.querySelector<HTMLUListElement>('ul')!,
  };
}

const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input'));
};
const key = (input: HTMLInputElement, k: string) =>
  input.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true }));

describe('attachCombobox', () => {
  it('shows the current choice and picks the top suggestion on Enter', () => {
    const { input, value, list } = mount('lake');
    expect(input.value).toBe('Lake');
    input.dispatchEvent(new Event('focus'));
    type(input, 'swim');
    expect(list.textContent).toBe('Wild swimming spot');
    key(input, 'Enter');
    expect(value.value).toBe('wild');
    expect(input.value).toBe('Wild swimming spot');
    expect(list.hidden).toBe(true);
  });

  it('settles on blur: exact name picks, junk reverts, empty clears', () => {
    const { input, value } = mount('lake');
    type(input, 'beach');
    input.dispatchEvent(new Event('blur'));
    expect([value.value, input.value]).toEqual(['beach', 'Beach']);
    type(input, 'nonsense');
    input.dispatchEvent(new Event('blur'));
    expect([value.value, input.value]).toEqual(['beach', 'Beach']);
    type(input, '');
    input.dispatchEvent(new Event('blur'));
    expect(value.value).toBe('');
  });
});

describe('attachSuggestions without autoHighlight (tags)', () => {
  it('leaves Enter to the caller until a suggestion is arrowed to', () => {
    document.body.innerHTML = `<input /><ul id="s" hidden></ul>`;
    const input = document.querySelector('input')!;
    const picked: string[] = [];
    const typed: string[] = [];
    attachSuggestions({
      input,
      list: document.querySelector('ul')!,
      options: () => options,
      onPick: (option) => picked.push(option.value),
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') typed.push(input.value);
    });

    type(input, 'la');
    key(input, 'Enter');
    expect([picked, typed]).toEqual([[], ['la']]);

    key(input, 'ArrowDown');
    key(input, 'Enter');
    expect([picked, typed]).toEqual([['lake'], ['la']]);
  });
});
