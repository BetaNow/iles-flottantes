import { clampTo, type Choice, type Field, type FieldGroup } from './core/fields';
import { MAX_LAYER_BLOCKS, MAX_WEIGHT, PATTERNS, type Layer, type Pattern } from './core/layers';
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
    case 'layer': return layerControl(field, onChange);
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

/** The block grid shared by single choices and layers. */
function blockPicker(label: string, choices: readonly Choice[], onPick: (choice: Choice) => void) {
  const hint = el('p', { class: 'hint', 'aria-hidden': 'true' });
  const options = choices.map((choice) => {
    const option = el('button', { type: 'button', class: 'option', 'aria-label': choice.label }, swatch(choice.tile));
    option.addEventListener('click', () => onPick(choice));
    option.addEventListener('pointerenter', () => { hint.textContent = choice.label; });
    option.addEventListener('focus', () => { hint.textContent = choice.label; });
    return { choice, option };
  });
  const node = el('div', { class: 'palette', hidden: true, role: 'group', 'aria-label': label }, el('div', { class: 'options' }, ...options.map((o) => o.option)), hint);
  return {
    node,
    sync(version: GameVersion, selected?: string) {
      for (const { choice, option } of options) {
        const available = existsIn(choice, version);
        option.disabled = !available;
        option.title = available ? choice.label : `${choice.label}: not in Minecraft ${version.label}`;
        option.setAttribute('aria-pressed', String(choice.key === selected));
      }
    },
  };
}

const PATTERN_LABELS: Record<Pattern, string> = { gradient: 'Gradient', random: 'Random', patches: 'Patches', sun: 'Sun' };
const BLEND_LABELS: Partial<Record<Pattern, string>> = { gradient: 'Blending', patches: 'Patch size', sun: 'Dithering' };

/** Several blocks with their shares, in order, and the pattern that spreads them. */
function layerControl(f: Extract<Field, { kind: 'layer' }>, onChange: Change): Control {
  let layer: Layer | undefined, version: GameVersion | undefined;
  let target: number | 'add' = 'add';
  const commit = (next: Layer) => onChange({ [f.key]: next });
  const edit = (change: (blocks: Layer['blocks']) => void) => {
    const blocks = layer!.blocks.map((b) => ({ ...b }));
    change(blocks);
    commit({ ...layer!, blocks });
  };
  const choiceOf = (key: string) => f.choices.find((c) => c.key === key);

  const patterns = PATTERNS.map((pattern) => {
    const button = el('button', { type: 'button' }, PATTERN_LABELS[pattern]);
    button.addEventListener('click', () => commit({ ...layer!, pattern }));
    return { pattern, button };
  });
  const list = el('ol', { class: 'layer-blocks' });
  const add = el('button', { type: 'button', class: 'add-block', 'aria-expanded': 'false' }, '+ Add a block');
  const picker = blockPicker(`Blocks for ${f.label}`, f.choices, (choice) => {
    if (target === 'add') {
      const mean = layer!.blocks.reduce((s, b) => s + b.weight, 0) / layer!.blocks.length;
      edit((blocks) => blocks.push({ key: choice.key, weight: Math.max(1, Math.round(mean)) }));
    } else {
      const at = target;
      edit((blocks) => { blocks[at]!.key = choice.key; });
    }
    close();
  });
  const open = (to: number | 'add', opener: HTMLElement) => {
    const same = !picker.node.hidden && target === to;
    close();
    if (same) return;
    target = to;
    picker.node.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    picker.sync(version!, to === 'add' ? undefined : layer!.blocks[to]?.key);
    opener.after(picker.node);
  };
  const close = () => {
    picker.node.hidden = true;
    for (const b of [add, ...list.querySelectorAll('.layer-swatch')]) b.setAttribute('aria-expanded', 'false');
  };
  add.addEventListener('click', () => open('add', add));

  const blend = slider(`f-${f.key}-blend`, { label: 'Blending', min: 0, max: 100, unit: '%' }, (value) => commit({ ...layer!, blend: value }));
  const hint = el('p', { class: 'layer-hint' });
  let rows: { key: string; set(weight: number, share: number, index: number, count: number): void }[] = [];

  const row = (key: string, index: number) => {
    const choice = choiceOf(key)!;
    const pick = el('button', { type: 'button', class: 'layer-swatch', 'aria-expanded': 'false', 'aria-label': `Change ${choice.label}` }, swatch(choice.tile));
    pick.addEventListener('click', () => open(index, pick));
    const share = el('span', { class: 'share' });
    const weight = el('input', { type: 'range', min: '1', max: String(MAX_WEIGHT), 'aria-label': `Share of ${choice.label}` });
    weight.addEventListener('input', () => edit((blocks) => { blocks[index]!.weight = weight.valueAsNumber; }));
    const move = (by: number, text: string, label: string) => {
      const button = el('button', { type: 'button', class: 'icon', 'aria-label': `${label} ${choice.label}` }, text);
      button.addEventListener('click', () => edit((blocks) => { [blocks[index], blocks[index + by]] = [blocks[index + by]!, blocks[index]!]; }));
      return button;
    };
    const up = move(-1, '↑', 'Move up'), down = move(1, '↓', 'Move down');
    const remove = el('button', { type: 'button', class: 'icon', 'aria-label': `Remove ${choice.label}` }, '×');
    remove.addEventListener('click', () => edit((blocks) => { blocks.splice(index, 1); }));
    const name = el('span', { class: 'name' }, choice.label);
    const item = el('li', {}, el('div', { class: 'layer-row' }, pick, name, share, up, down, remove), weight);
    list.append(item);
    return {
      key,
      set(value: number, part: number, at: number, count: number) {
        weight.value = String(value);
        weight.style.setProperty('--fill', `${((value - 1) / (MAX_WEIGHT - 1)) * 100}%`);
        share.textContent = `${Math.round(part * 100)}%`;
        up.disabled = at === 0;
        down.disabled = at === count - 1;
        remove.disabled = count === 1;
        // A lone block has nothing to share with.
        item.classList.toggle('alone', count === 1);
        const missing = version !== undefined && !existsIn(choice, version);
        name.classList.toggle('missing', missing);
        name.title = missing ? `Not in Minecraft ${version!.label}` : '';
      },
    };
  };

  const group = el('div', { class: 'patterns', role: 'group', 'aria-label': `${f.label} pattern` }, ...patterns.map((p) => p.button));
  return {
    node: el('fieldset', { class: 'layer' }, el('legend', {}, f.label), group, list, add, blend.node, hint),
    sync(params, current) {
      layer = params[f.key];
      version = current;
      if (rows.map((r) => r.key).join() !== layer.blocks.map((b) => b.key).join()) {
        close();
        list.replaceChildren();
        rows = layer.blocks.map((b, i) => row(b.key, i));
      }
      const total = layer.blocks.reduce((s, b) => s + b.weight, 0);
      layer.blocks.forEach((b, i) => rows[i]!.set(b.weight, b.weight / total, i, layer!.blocks.length));
      for (const { pattern, button } of patterns) button.setAttribute('aria-pressed', String(pattern === layer.pattern));
      add.disabled = layer.blocks.length >= MAX_LAYER_BLOCKS;
      const blendLabel = BLEND_LABELS[layer.pattern];
      blend.node.hidden = !blendLabel || layer.blocks.length === 1;
      blend.node.querySelector('label')!.textContent = blendLabel ?? '';
      blend.set(layer.blend);
      hint.textContent = layer.blocks.length === 1 ? 'Add blocks to mix them.' : f.order[layer.pattern];
      if (!picker.node.hidden) picker.sync(version, target === 'add' ? undefined : layer.blocks[target]?.key);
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
