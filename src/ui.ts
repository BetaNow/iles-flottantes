import { clampTo, type Choice, type Field, type FieldGroup } from './core/fields';
import type { Params } from './core/params';
import { existsIn, VERSIONS, type GameVersion } from './core/versions';
import { blockPixels, tilePixels } from './render/textures';
import { TILE } from './render/tiles';

type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Record<string, string | boolean> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === true) node.setAttribute(name, '');
    else if (value !== false) node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

const tileImages = new Map<string, string>();

/** One of our tiles, or any `block/…` texture of the game, as a small pixel-art square. */
export function swatch(tile: string): HTMLSpanElement {
  let url = tileImages.get(tile);
  if (!url) {
    const canvas = el('canvas', { width: String(TILE), height: String(TILE) });
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(tile.includes('/') ? blockPixels(tile) ?? tilePixels('stone') : tilePixels(tile)), TILE, TILE), 0, 0);
    url = canvas.toDataURL();
    tileImages.set(tile, url);
  }
  const span = el('span', { class: 'swatch', 'aria-hidden': 'true' });
  span.style.backgroundImage = `url(${url})`;
  return span;
}

interface Control {
  node: HTMLElement;
  sync(params: Params, version: GameVersion): void;
}

type Change = (changes: Partial<Params>) => void;

export interface Settings {
  node: HTMLElement;
  sync(params: Params, version: GameVersion): void;
}

export function buildSettings(groups: readonly FieldGroup[], onChange: Change): Settings {
  const controls: Control[] = [];
  const node = el('div', { class: 'groups' }, ...groups.map((group) => {
    const own = group.fields.map((f) => buildControl(f, onChange));
    controls.push(...own);
    return el('details', { class: 'group', open: group.open ?? false },
      el('summary', {}, group.title),
      el('div', { class: 'fields' }, ...own.map((c) => c.node)));
  }));
  return { node, sync: (params, version) => controls.forEach((c) => c.sync(params, version)) };
}

function buildControl(field: Field, onChange: Change): Control {
  switch (field.kind) {
    case 'range': return rangeControl(field, onChange);
    case 'choice': return choiceControl(field, onChange);
    case 'toggle': return toggleControl(field, onChange);
  }
}

function rangeControl(f: Extract<Field, { kind: 'range' }>, onChange: Change): Control {
  const { node, set } = slider(`f-${f.key}`, f, (value) => onChange({ [f.key]: value }));
  return { node, sync: (params) => set(params[f.key]) };
}

export interface SliderOptions {
  label: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
}

/** A slider paired with a number field for exact values. */
export function slider(id: string, f: SliderOptions, onInput: (value: number) => void): { node: HTMLElement; set(value: number): void } {
  const limits = { min: String(f.min), max: String(f.max), step: String(f.step ?? 1) };
  const track = el('input', { type: 'range', id, ...limits });
  const number = el('input', { type: 'number', 'aria-label': `${f.label}, exact value`, ...limits });
  const commit = (value: number) => onInput(clampTo(f, value));
  track.addEventListener('input', () => commit(track.valueAsNumber));
  number.addEventListener('change', () => commit(Number.isFinite(number.valueAsNumber) ? number.valueAsNumber : track.valueAsNumber));
  return {
    node: el('div', { class: 'range' },
      el('label', { for: id }, f.label),
      el('span', { class: 'value' }, number, el('span', { class: 'unit' }, f.unit ?? '')),
      track),
    set(value) {
      track.value = number.value = String(value);
      track.style.setProperty('--fill', `${((value - f.min) / (f.max - f.min || 1)) * 100}%`);
    },
  };
}

function choiceControl(f: Extract<Field, { kind: 'choice' }>, onChange: Change): Control {
  const id = `f-${f.key}`;
  const picture = el('span', { class: 'picture' }), name = el('span', { class: 'name' });
  const button = el('button', { type: 'button', class: 'choice', 'aria-expanded': 'false', 'aria-controls': id },
    picture, el('span', { class: 'role' }, f.label), name);
  const options = f.choices.map((choice) => {
    const option = el('button', { type: 'button', class: 'option', 'aria-label': choice.label }, swatch(choice.tile));
    option.addEventListener('click', () => onChange({ [f.key]: choice.key }));
    return { choice, option };
  });
  const hint = el('p', { class: 'hint', 'aria-hidden': 'true' });
  const palette = el('div', { id, class: 'palette', hidden: true, role: 'group', 'aria-label': f.label },
    el('div', { class: 'options' }, ...options.map((o) => o.option)), hint);

  let selected: Choice | undefined;
  const describe = (choice?: Choice) => { hint.textContent = (choice ?? selected)?.label ?? ''; };
  for (const { choice, option } of options) {
    option.addEventListener('pointerenter', () => describe(choice));
    option.addEventListener('focus', () => describe(choice));
    option.addEventListener('pointerleave', () => describe());
    option.addEventListener('blur', () => describe());
  }
  button.addEventListener('click', () => {
    palette.hidden = !palette.hidden;
    button.setAttribute('aria-expanded', String(!palette.hidden));
  });

  return {
    node: el('div', { class: 'choice-field' }, button, palette),
    sync(params, version) {
      const changed = selected?.key !== params[f.key];
      selected = f.choices.find((c) => c.key === params[f.key]);
      if (changed && selected) {
        picture.replaceChildren(swatch(selected.tile));
        name.textContent = selected.label;
        describe();
      }
      for (const { choice, option } of options) {
        const available = existsIn(choice, version);
        option.disabled = !available;
        option.title = available ? choice.label : `${choice.label}: not in Minecraft ${version.label}`;
        option.setAttribute('aria-pressed', String(choice === selected));
      }
      const missing = selected !== undefined && !existsIn(selected, version);
      button.classList.toggle('missing', missing);
      button.title = missing ? `Not in Minecraft ${version.label}` : '';
    },
  };
}

function toggleControl(f: Extract<Field, { kind: 'toggle' }>, onChange: Change): Control {
  const { node, set } = toggle(f.label, (checked) => onChange({ [f.key]: checked }));
  return { node, sync: (params) => set(params[f.key]) };
}

export function toggle(label: string, onInput: (checked: boolean) => void): { node: HTMLElement; set(checked: boolean): void } {
  const input = el('input', { type: 'checkbox' });
  input.addEventListener('change', () => onInput(input.checked));
  return { node: el('label', { class: 'toggle' }, input, el('span', {}, label)), set(checked) { input.checked = checked; } };
}

export function versionSelect(selected: string): HTMLSelectElement {
  const select = el('select', { id: 'version' }, ...VERSIONS.map((v) => el('option', { value: v.label }, v.label)));
  select.value = selected;
  return select;
}
