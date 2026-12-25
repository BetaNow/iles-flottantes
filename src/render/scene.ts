import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { UV_STEPS, type BuildMesh } from './buildmesh';
import type { IslandMesh, MeshData } from './mesh';
import { tilePixels } from './textures';
import { TILE, TILE_NAMES } from './tiles';

export interface Bounds {
  min: [number, number, number];
  size: [number, number, number];
}

/** What the camera needs to frame an island: its middle, and a sample of its surface around it. */
interface Frame {
  center: THREE.Vector3;
  outline: number[];
}

export type View = 'front' | 'top' | 'below';

const DIRECTIONS: Record<View, THREE.Vector3> = {
  front: new THREE.Vector3(0.62, 0.3, 0.9),
  top: new THREE.Vector3(0.25, 1, 0.45),
  below: new THREE.Vector3(0.5, -0.62, 0.85),
};

export class Scene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.5, 4000);
  private readonly controls: OrbitControls;
  private readonly sun = new THREE.DirectionalLight('#fff3df', 2.6);
  private readonly cubes: THREE.Mesh;
  private readonly plants: THREE.Mesh;
  private frame: Frame | null = null;
  /** The user's build, drawn in its own coordinates and moved onto the island. */
  private build: THREE.Group | null = null;
  /** Towards the sun. */
  private sunDirection = new THREE.Vector3(0.75, 0.95, 0.55).normalize();
  private buildTiles: THREE.DataArrayTexture | null = null;
  private queued = false;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    host.append(this.renderer.domElement);

    const tiles = tileArray(TILE_NAMES.map(tilePixels), this.renderer.capabilities.getMaxAnisotropy());
    this.cubes = new THREE.Mesh(new THREE.BufferGeometry(), blockMaterial(tiles, {}));
    this.plants = new THREE.Mesh(new THREE.BufferGeometry(), blockMaterial(tiles, { side: THREE.DoubleSide, alphaTest: 0.4 }));
    this.cubes.castShadow = this.cubes.receiveShadow = this.plants.receiveShadow = true;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;

    // The underside is half the point of the island, so light bounces back up from the haze.
    const sky = new THREE.HemisphereLight('#eef6ff', '#bccad5', 2.35);
    const bounce = new THREE.DirectionalLight('#d5e4f2', 0.9);
    bounce.position.set(-0.5, -0.8, 0.7);
    this.scene.add(this.cubes, this.plants, this.sun, this.sun.target, sky, bounce);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.controls.dampingFactor = 0.12;
    this.controls.addEventListener('change', () => this.requestFrame());
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  /** Replaces the build. It stays hidden until `show` says where the island holds it. */
  setBuild(mesh: BuildMesh | null, pixels: Uint8ClampedArray[]): void {
    this.build?.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      child.customDepthMaterial?.dispose();
    });
    if (this.build) this.scene.remove(this.build);
    this.buildTiles?.dispose();
    this.build = this.buildTiles = null;
    if (!mesh) return;

    const tiles = tileArray(pixels, this.renderer.capabilities.getMaxAnisotropy());
    const solid = new THREE.Mesh(new THREE.BufferGeometry(), blockMaterial(tiles, { alphaTest: 0.4 }, 1 / UV_STEPS));
    const glass = new THREE.Mesh(new THREE.BufferGeometry(), blockMaterial(tiles, { transparent: true, depthWrite: false }, 1 / UV_STEPS));
    // Flowers, fences and ladders cast the shadow of their pixels, not of their whole faces.
    solid.customDepthMaterial = readTiles(new THREE.MeshDepthMaterial({ alphaTest: 0.4 }), tiles, 1 / UV_STEPS);
    solid.castShadow = solid.receiveShadow = glass.receiveShadow = true;
    fill(solid, mesh.solid);
    fill(glass, mesh.glass);
    this.build = new THREE.Group().add(solid, glass);
    this.build.visible = false;
    this.buildTiles = tiles;
    this.scene.add(this.build);
  }

  show(mesh: IslandMesh, bounds: Bounds, buildAt: { x: number; y: number; z: number } | null): void {
    fill(this.cubes, mesh.cubes);
    fill(this.plants, mesh.plants);
    if (this.build) {
      this.build.visible = buildAt !== null;
      if (buildAt) this.build.position.set(buildAt.x, buildAt.y, buildAt.z);
    }
    const min = new THREE.Vector3(...bounds.min), size = new THREE.Vector3(...bounds.size);
    const sphere = new THREE.Box3(min, min.clone().add(size)).getBoundingSphere(new THREE.Sphere());
    const surfaces: [Float32Array, THREE.Vector3][] = [[mesh.cubes.position, sphere.center]];
    if (this.build?.visible) {
      const shape = (this.build.children[0] as THREE.Mesh).geometry.getAttribute('position').array as Float32Array;
      surfaces.push([shape, sphere.center.clone().sub(this.build.position)]);
    }
    const frame: Frame = { center: sphere.center, outline: surfaces.flatMap(([points, center]) => outline(points, center)) };

    const previous = this.frame;
    this.frame = frame;
    if (previous) {
      // Keep the angle and zoom the user picked while the island changes size under them.
      const offset = this.camera.position.clone().sub(this.controls.target);
      const direction = offset.clone().normalize();
      const scale = this.fitDistance(frame, direction) / this.fitDistance(previous, direction);
      const pan = this.controls.target.clone().sub(previous.center).multiplyScalar(scale);
      this.controls.target.copy(frame.center).add(pan);
      this.camera.position.copy(this.controls.target).addScaledVector(offset, scale);
      this.controls.update();
    } else {
      this.look('front');
    }

    const r = sphere.radius;
    this.sun.target.position.copy(sphere.center);
    this.sun.position.copy(sphere.center).addScaledVector(this.sunDirection, r * 2);
    const shadow = this.sun.shadow;
    Object.assign(shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 3.5 });
    shadow.camera.updateProjectionMatrix();
    shadow.normalBias = Math.max(0.03, (r * 2 / 4096) * 1.5);
    this.renderer.shadowMap.needsUpdate = true;
    this.requestFrame();
  }

  /** Places the sun, in degrees; it moves with the next island shown. */
  setSun(azimuth: number, elevation: number): void {
    const az = THREE.MathUtils.degToRad(azimuth), el = THREE.MathUtils.degToRad(elevation);
    this.sunDirection.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  }

  look(view: View): void {
    if (!this.frame) return;
    const direction = DIRECTIONS[view].clone().normalize();
    this.controls.target.copy(this.frame.center);
    this.camera.position.copy(this.frame.center).addScaledVector(direction, this.fitDistance(this.frame, direction));
    this.controls.update();
    this.requestFrame();
  }

  /** Closest distance from which the whole island fits the window when seen from `direction`. */
  private fitDistance({ outline: points }: Frame, direction: THREE.Vector3): number {
    const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
    const up = direction.clone().cross(right);
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const p = new THREE.Vector3();
    let distance = 1;
    for (let i = 0; i < points.length; i += 3) {
      p.fromArray(points, i);
      const needed = Math.max(Math.abs(p.dot(up)), Math.abs(p.dot(right)) / this.camera.aspect) / tan;
      distance = Math.max(distance, p.dot(direction) + needed * 1.14);
    }
    return distance;
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestFrame();
  }

  /** Draws only when something moved, so an idle tab costs nothing. */
  private requestFrame(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  }
}

/** Keeps a few thousand vertices at most: plenty to find the silhouette. */
function outline(position: Float32Array, center: THREE.Vector3): number[] {
  const vertices = position.length / 3, step = Math.max(1, Math.floor(vertices / 6000));
  const out: number[] = [];
  for (let v = 0; v < vertices; v += step) {
    out.push(position[v * 3]! - center.x, position[v * 3 + 1]! - center.y, position[v * 3 + 2]! - center.z);
  }
  return out;
}

function fill(mesh: THREE.Mesh, data: MeshData): void {
  mesh.geometry.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(data.normal, 4, true));
  g.setAttribute('tile', new THREE.BufferAttribute(data.tile, 4));
  g.setIndex(new THREE.BufferAttribute(data.index, 1));
  mesh.geometry = g;
  mesh.frustumCulled = false;
}

/** One 16×16 layer per tile, so that textures never bleed into each other. */
function tileArray(tiles: readonly Uint8ClampedArray[], anisotropy: number): THREE.DataArrayTexture {
  const row = TILE * 4;
  const pixels = new Uint8Array(tiles.length * TILE * row);
  tiles.forEach((tile, layer) => {
    // Tiles come top row first, textures are read bottom row first.
    for (let y = 0; y < TILE; y++) {
      pixels.set(tile.subarray(y * row, (y + 1) * row), (layer * TILE + TILE - 1 - y) * row);
    }
  });
  const texture = new THREE.DataArrayTexture(pixels, TILE, TILE, tiles.length);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(8, anisotropy);
  texture.needsUpdate = true;
  return texture;
}

/** Three's Lambert shading, fed by the tile array and the baked ambient occlusion. */
function blockMaterial(tiles: THREE.DataArrayTexture, options: THREE.MeshLambertMaterialParameters, uvScale = 1): THREE.MeshLambertMaterial {
  return readTiles(new THREE.MeshLambertMaterial(options), tiles, uvScale);
}

/** Makes a built-in material take its color from the `tile` attribute. */
function readTiles<T extends THREE.Material>(material: T, tiles: THREE.DataArrayTexture, uvScale: number): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tiles = { value: tiles };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 tile;\nvarying vec4 vTile;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvTile = vec4(tile.xy * ${uvScale.toFixed(8)}, tile.zw);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform highp sampler2DArray tiles;\nvarying vec4 vTile;')
      .replace('#include <map_fragment>', [
        'diffuseColor *= texture(tiles, vec3(vTile.xy, floor(vTile.z + 0.5)));',
        'diffuseColor.rgb *= mix(0.42, 1.0, vTile.w / 3.0);',
      ].join('\n'));
  };
  // Materials that differ only by this scale would otherwise share one compiled program.
  material.customProgramCacheKey = () => `tiles/${uvScale}`;
  return material;
}
