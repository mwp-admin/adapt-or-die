// What drifts through the air of a place. The gut has red blood cells; the lungs have air bubbles; the brain has electric
// clouds. A region picks one in data (data/meta/incursions/*.json `floaters`); size, count and motion stay the cells' own,
// only the body of each instance changes. Look numbers: data/tuning/scene.json `atmosphere.floaters`.
import * as THREE from 'three';
import type { SceneTuning } from '../../core/content/schema';

export type FloaterKind = 'cells' | 'bubbles' | 'clouds';
type Looks = SceneTuning['atmosphere']['floaters'];

let current: FloaterKind | null = null;

/** The floaters for the run that is starting (null = red cells, the plain arena and the town). */
export function setFloaters(kind: FloaterKind | null): void {
  current = kind;
}

export function floaterKind(): FloaterKind {
  return current ?? 'cells';
}

/** The unit-radius body an instance is scaled from: a red cell's disc spans the same radius, so size reads the same. */
const body = (): THREE.BufferGeometry => new THREE.IcosahedronGeometry(1, 2);

/** The shader half of both soft looks: the view-space normal and a per-instance seed go to the fragment shader. */
const VERT_HEAD = 'varying vec3 vFN; varying vec3 vFV; varying float vFSeed;';
const VERT_BODY = `#include <begin_vertex>
  mat4 fm = modelViewMatrix;
  float fseed = 0.0;
  #ifdef USE_INSTANCING
    fm = fm * instanceMatrix;
    fseed = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.91;
  #endif
  %LUMP%
  vFN = mat3(fm) * normal;
  vFV = -(fm * vec4(transformed, 1.0)).xyz;
  vFSeed = fseed;`;
const FRAG_HEAD = 'varying vec3 vFN; varying vec3 vFV; varying float vFSeed; uniform float uT; uniform vec4 uA;';

const LUMP = 'transformed *= 1.0 + 0.2 * sin(position.x * 3.1 + fseed) * sin(position.y * 2.7 + position.z * 3.3 + fseed * 1.7);';

/** Air: nearly clear in the middle, a bright rim where the skin turns edge-on, one small glint. uA = (opacity, rim, glint, -) */
const BUBBLE = `float ndv = clamp(dot(normalize(vFN), normalize(vFV)), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  vec3 lightDir = normalize(vec3(-0.4, 0.8, 0.5));
  float glint = pow(max(dot(normalize(vFN), lightDir), 0.0), 40.0);
  outgoingLight = outgoingLight * (0.7 + 0.5 * fres) + vec3(glint * uA.z);
  diffuseColor.a = clamp(uA.x * (0.35 + uA.y * fres * 4.0) + glint * uA.z * 0.8, 0.0, 1.0);`;

/** Electric cloud: a soft puff, brightest in the middle, that dips and crackles. uA = (opacity, flicker rate, depth, -) */
const CLOUD = `float ndv = clamp(dot(normalize(vFN), normalize(vFV)), 0.0, 1.0);
  float puff = pow(ndv, 1.5);
  float wave = 0.5 + 0.5 * sin(uT * uA.y + vFSeed * 13.0);
  float fast = 0.5 + 0.5 * sin(uT * uA.y * 2.3 + vFSeed * 7.0 + wave * 3.0);
  float crack = pow(fast, 12.0);
  outgoingLight *= 1.0 + crack * 1.6;
  diffuseColor.a = clamp(uA.x * puff * (1.0 - uA.z * wave) * (1.0 + crack * 2.5), 0.0, 1.0);`;

function softMaterial(kind: 'bubbles' | 'clouds', look: Looks): THREE.MeshBasicMaterial {
  const bubbles = kind === 'bubbles';
  const mat = new THREE.MeshBasicMaterial({
    color: look[kind].color,
    transparent: true,
    depthWrite: false,
    blending: bubbles ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
  const uniforms = { uT: { value: 0 }, uA: { value: new THREE.Vector4() } };
  mat.userData.floater = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
      .replace('#include <begin_vertex>', VERT_BODY.replace('%LUMP%', bubbles ? '' : LUMP));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace('#include <opaque_fragment>', `${bubbles ? BUBBLE : CLOUD}\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `floater-${kind}`;
  return mat;
}

/**
 * Gives an instanced mesh of red cells the body of whatever the region floats. The cells' own geometry and material are kept
 * and put back when the kind is cells again; the instances (their matrices, so size and motion) are never touched.
 */
export class FloaterSkin {
  private shown: FloaterKind = 'cells';
  private soft: Partial<Record<'bubbles' | 'clouds', THREE.MeshBasicMaterial>> = {};
  private geometry: THREE.BufferGeometry | null = null;
  private t = 0;
  private original: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] };

  constructor(
    private mesh: THREE.InstancedMesh,
    private kind: () => FloaterKind,
  ) {
    this.original = { geometry: mesh.geometry, material: mesh.material };
  }

  /** call each frame: swaps the body when the region changed and feeds the live look numbers (and the clock) to the soft ones. */
  update(dt: number, look: Looks): void {
    this.t += dt;
    const kind = this.kind();
    if (kind !== this.shown) {
      this.shown = kind;
      if (kind === 'cells') {
        this.mesh.geometry = this.original.geometry;
        this.mesh.material = this.original.material;
      } else {
        this.geometry ??= body();
        this.mesh.geometry = this.geometry;
        this.mesh.material = this.soft[kind] ??= softMaterial(kind, look);
      }
    }
    if (kind === 'cells') return;
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    const u = mat.userData.floater as { uT: { value: number }; uA: { value: THREE.Vector4 } };
    u.uT.value = this.t;
    if (kind === 'bubbles') {
      const b = look.bubbles;
      mat.color.set(b.color);
      u.uA.value.set(b.opacity, b.rim, b.glint, 0);
    } else {
      const c = look.clouds;
      mat.color.set(c.color);
      u.uA.value.set(c.opacity, c.flicker, c.depth, 0);
    }
  }
}
