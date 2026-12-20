import './style.css';
import type { ExportFormat } from './core/export';
import { deserialize, FIELD_GROUPS, serialize } from './core/fields';
import type { Params } from './core/params';
import { applyPreset, PRESETS } from './core/presets';
import { DEFAULT_VERSION, findVersion } from './core/versions';
import { Engine } from './engine';
import { Scene, type View } from './render/scene';
import { loadTextures } from './render/textures';
import { buildSettings, el, swatch, versionSelect } from './ui';
import type { GeneratedIsland } from './worker';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const integer = new Intl.NumberFormat('en-US');

let params: Params = deserialize(location.hash.slice(1));
let version = findVersion(DEFAULT_VERSION);

const seedInput = $<HTMLInputElement>('seed');
const nameInput = $<HTMLInputElement>('name');
const status = $('status');
const exportButtons = document.querySelectorAll<HTMLButtonElement>('[data-export]');

function announce(message: string, failed = false): void {
  status.textContent = message;
  status.classList.toggle('failed', failed);
}

// Swatches and scene both read the textures once, so they have to be there first.
if (!await loadTextures()) $('textures-note').textContent = "Minecraft's textures could not be loaded, so the preview uses look-alikes.";

const scene = new Scene($('view'));
const engine = new Engine({
  onBusy: (busy) => document.body.classList.toggle('busy', busy),
  onIsland: (island) => {
    scene.show(island.mesh, island.bounds);
    showFacts(island);
    $('loading').hidden = true;
    exportButtons.forEach((b) => { b.disabled = false; });
    announce('');
  },
  onError: (message) => {
    exportButtons.forEach((b) => { b.disabled = true; });
    announce(message, true);
  },
});

function showFacts({ bounds, blocks, inventory }: GeneratedIsland): void {
  const [x, y, z] = bounds.size;
  $('size').textContent = `${x} × ${y} × ${z}`;
  $('blocks').textContent = integer.format(blocks);
  $('inventory').replaceChildren(...inventory.map((line) =>
    el('li', {}, swatch(line.tile), el('span', {}, line.label), el('span', { class: 'count' }, integer.format(line.count)))));
}

const settings = buildSettings(FIELD_GROUPS, (changes) => update({ ...params, ...changes }));
$('settings').append(settings.node);

function update(next: Params): void {
  params = next;
  settings.sync(params, version);
  if (seedInput.value !== params.seed) seedInput.value = params.seed;
  history.replaceState(null, '', `#${serialize(params)}`);
  engine.generate(params);
}

// --- Seed and presets ---------------------------------------------------------------------------
seedInput.addEventListener('change', () => update({ ...params, seed: seedInput.value.trim() || 'azur' }));
$('reroll').addEventListener('click', () => update({ ...params, seed: Math.random().toString(36).slice(2, 8) }));
$('presets').append(...PRESETS.map((preset) => {
  const button = el('button', { type: 'button' }, preset.label);
  button.addEventListener('click', () => update(applyPreset(preset, params.seed)));
  return button;
}));
addEventListener('hashchange', () => update(deserialize(location.hash.slice(1))));

// --- Camera -------------------------------------------------------------------------------------
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
  button.addEventListener('click', () => scene.look(button.dataset.view as View));
});

// --- Export -------------------------------------------------------------------------------------
const select = versionSelect(version.label);
$('version-slot').append(select);
select.addEventListener('change', () => {
  version = findVersion(select.value);
  settings.sync(params, version);
  announce('');
});

exportButtons.forEach((button) => {
  button.addEventListener('click', async () => {
    const format = button.dataset.export as ExportFormat;
    const name = nameInput.value.trim() || 'Floating Island';
    try {
      const bytes = await engine.export(format, { name, author: 'Floating Islands', version, now: Date.now() });
      download(bytes, `${fileName(name)}.${format}`);
      announce(`${fileName(name)}.${format} downloaded for Minecraft ${version.label}.`);
    } catch (error) {
      announce((error as Error).message, true);
    }
  });
});

function fileName(name: string): string {
  const plain = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return plain.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'floating-island';
}

function download(bytes: Uint8Array<ArrayBuffer>, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const link = el('a', { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

update(params);
