import './style.css';
import type { ExportFormat } from './core/export';
import { clampParam, deserialize, FIELD_GROUPS, serialize } from './core/fields';
import { DEFAULT_PARAMS, type Params } from './core/params';
import { applyPreset, PRESETS } from './core/presets';
import { DEFAULT_VERSION, findVersion, VERSIONS, type GameVersion } from './core/versions';
import { Engine } from './engine';
import { Scene, type View } from './render/scene';
import { buildPixels, loadTextures } from './render/textures';
import { buildSettings, el, slider, swatch, toggle, versionSelect } from './ui';
import type { BuildSettings, GeneratedIsland, LoadedBuild } from './worker';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const integer = new Intl.NumberFormat('en-US');

let params: Params = deserialize(location.hash.slice(1));
let version = findVersion(DEFAULT_VERSION);
/** The build on the island, with the settings it replaced, to give them back when it goes. */
let build: { info: Omit<LoadedBuild, 'mesh'>; settings: BuildSettings; before: Params } | null = null;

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
/** Set when the next island deserves a fresh view, as when a build arrives. */
let reframe = false;
const engine = new Engine({
  onBusy: (busy) => document.body.classList.toggle('busy', busy),
  onIsland: (island) => {
    scene.show(island.mesh, island.bounds, island.buildAt);
    if (reframe) scene.look('front');
    reframe = false;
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
  settings.sync(params, fileVersion());
  if (seedInput.value !== params.seed) seedInput.value = params.seed;
  history.replaceState(null, '', `#${serialize(params)}`);
  scene.setSun(params.sunAzimuth, params.sunElevation);
  engine.generate(params, build?.settings ?? null);
}

/** Scales a style so that its island suits the build instead of the default radius. */
function fitted(p: Params): Params {
  if (!build) return p;
  const scale = Math.min(2.2, Math.max(0.5, (build.info.baseRadius + build.settings.margin) / DEFAULT_PARAMS.radius));
  // A tall build needs weight below it, or the island looks like a tray.
  const deeper = Math.max(scale, Math.min(2, build.info.size[1] / 40));
  return {
    ...p,
    radius: clampParam('radius', p.radius * scale),
    depth: clampParam('depth', p.depth * deeper),
    spikeLength: clampParam('spikeLength', p.spikeLength * deeper),
  };
}

// --- Seed and presets ---------------------------------------------------------------------------
seedInput.addEventListener('change', () => update({ ...params, seed: seedInput.value.trim() || 'azur' }));
$('reroll').addEventListener('click', () => update({ ...params, seed: Math.random().toString(36).slice(2, 8) }));
$('presets').append(...PRESETS.map((preset) => {
  const button = el('button', { type: 'button' }, preset.label);
  button.addEventListener('click', () => update(fitted(applyPreset(preset, params.seed))));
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

/** A file holding a build keeps that build's version: Minecraft upgrades old blocks, but cannot go back. */
function fileVersion(): GameVersion {
  if (!build?.settings.include || build.info.dataVersion <= 0) return version;
  const { dataVersion } = build.info;
  return { label: VERSIONS.find((v) => v.dataVersion <= dataVersion)?.label ?? VERSIONS.at(-1)!.label, dataVersion };
}

function syncVersion(): void {
  const forced = fileVersion() !== version;
  select.value = fileVersion().label;
  select.disabled = forced;
  select.title = forced ? 'Set by your build, which is included in the export' : '';
}

exportButtons.forEach((button) => {
  button.addEventListener('click', async () => {
    const format = button.dataset.export as ExportFormat;
    const name = nameInput.value.trim() || 'Floating Island';
    try {
      const bytes = await engine.export(format, { name, author: 'Floating Islands', version: fileVersion(), now: Date.now() });
      download(bytes, `${fileName(name)}.${format}`);
      announce(`${fileName(name)}.${format} downloaded for Minecraft ${fileVersion().label}.`);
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

// --- Your build ---------------------------------------------------------------------------------
const DEFAULT_MARGIN = 7;
const filePicker = $<HTMLInputElement>('build-file');
$('build-pick').addEventListener('click', () => filePicker.click());
filePicker.addEventListener('change', () => {
  if (filePicker.files?.[0]) void addBuild(filePicker.files[0]);
  filePicker.value = '';
});
$('build-remove').addEventListener('click', () => {
  const before = build?.before;
  build = null;
  scene.setBuild(null, []);
  showBuild();
  if (before) update({ ...params, radius: before.radius, depth: before.depth, spikeLength: before.spikeLength });
});

// Files can be dropped anywhere; a counter follows the drag across nested elements.
let dragDepth = 0;
const carriesFile = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
const showDrop = (visible: boolean) => { $('drop').hidden = !visible; };
addEventListener('dragenter', (e) => { if (carriesFile(e)) { dragDepth++; showDrop(true); } });
addEventListener('dragleave', (e) => { if (carriesFile(e) && --dragDepth <= 0) { dragDepth = 0; showDrop(false); } });
addEventListener('dragover', (e) => { if (carriesFile(e)) e.preventDefault(); });
addEventListener('drop', (e) => {
  if (!carriesFile(e)) return;
  e.preventDefault();
  dragDepth = 0;
  showDrop(false);
  if (e.dataTransfer?.files[0]) void addBuild(e.dataTransfer.files[0]);
});

async function addBuild(file: File): Promise<void> {
  if (!file.name.toLowerCase().endsWith('.litematic')) {
    announce(`${file.name} is not a .litematic file.`, true);
    return;
  }
  document.body.classList.add('busy');
  announce(`Reading ${file.name}…`);
  try {
    const { mesh, ...info } = await engine.load(new Uint8Array(await file.arrayBuffer()));
    const pixels = await buildPixels(mesh.textures);
    build = {
      info: { ...info, name: info.name || file.name.replace(/\.litematic$/i, '') },
      settings: { buried: info.buried, margin: DEFAULT_MARGIN, include: true },
      before: build?.before ?? params,
    };
    scene.setBuild(mesh, pixels);
    showBuild();
    reframe = true;
    update(fitted(build.before.seed === params.seed ? build.before : { ...build.before, seed: params.seed }));
  } catch (error) {
    document.body.classList.remove('busy');
    announce((error as Error).message, true);
  }
}

function showBuild(): void {
  $('build-empty').hidden = build !== null;
  $('build-card').hidden = $('build-remove').hidden = build === null;
  $('build-pick').textContent = build ? 'Replace it' : 'Choose a file';
  syncVersion();
  if (!build) return;

  const { info, settings: own } = build;
  $('build-name').textContent = info.name;
  $('build-facts').textContent = `${info.size.join(' × ')}, ${integer.format(info.blocks)} blocks`;
  const change = (changes: Partial<BuildSettings>) => {
    Object.assign(own, changes);
    buried.set(own.buried);
    margin.set(own.margin);
    include.set(own.include);
    syncVersion();
    update(params);
  };
  const buried = slider('build-buried', { label: 'Layers below ground', min: 0, max: Math.min(40, info.size[1] - 1), unit: 'layers' }, (value) => change({ buried: value }));
  const margin = slider('build-margin', { label: 'Land around it', min: 2, max: 30, unit: 'blocks' }, (value) => change({ margin: value }));
  const include = toggle('Include it in the export', (checked) => change({ include: checked }));
  buried.set(own.buried);
  margin.set(own.margin);
  include.set(own.include);
  $('build-fields').replaceChildren(buried.node, margin.node, include.node);
  $('build-note').hidden = info.unknown.length === 0;
  $('build-note').textContent = `Shown as plain cubes, their shape is unknown here: ${info.unknown.join(', ')}.`;
}

update(params);
