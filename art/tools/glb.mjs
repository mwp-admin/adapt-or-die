// Shared GLB helpers for the art tools: read/write with meshopt, and measure triangles, size, bounds, textures.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { statSync } from 'node:fs';

export async function makeIO() {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
}

/** Triangles of every mesh instance in the scene (a mesh used by two nodes counts twice, like the GPU draws it). */
export function countTris(doc) {
  let tris = 0;
  const visit = (node) => {
    const mesh = node.getMesh();
    if (mesh) {
      for (const prim of mesh.listPrimitives()) {
        const idx = prim.getIndices();
        const pos = prim.getAttribute('POSITION');
        const n = idx ? idx.getCount() : pos ? pos.getCount() : 0;
        tris += Math.floor(n / 3);
      }
    }
    node.listChildren().forEach(visit);
  };
  doc.getRoot().listScenes().forEach((s) => s.listChildren().forEach(visit));
  return tris;
}

function mulMat(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const xform = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
];

/**
 * World-space bounding box of the scene in its load pose, [minX,minY,minZ,maxX,maxY,maxZ], or null when empty.
 * Skinned meshes are posed through their joints (Meshy rigs scale the armature, so the raw vertices say nothing).
 */
export function sceneBounds(doc) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const add = (p) => {
    for (let i = 0; i < 3; i++) {
      if (p[i] < min[i]) min[i] = p[i];
      if (p[i] > max[i]) max[i] = p[i];
    }
  };
  const visit = (node) => {
    const mesh = node.getMesh();
    if (mesh) {
      const skin = node.getSkin();
      const world = node.getWorldMatrix();
      let jointMats = null;
      if (skin) {
        const ibm = skin.getInverseBindMatrices();
        const ibmv = new Array(16);
        jointMats = skin.listJoints().map((j, i) => {
          if (ibm) ibm.getElement(i, ibmv);
          return mulMat(j.getWorldMatrix(), ibm ? ibmv.slice() : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
        });
      }
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const j0 = prim.getAttribute('JOINTS_0');
        const w0 = prim.getAttribute('WEIGHTS_0');
        const skinned = jointMats && j0 && w0;
        const v = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v);
          if (skinned) {
            j0.getElement(i, j);
            w0.getElement(i, w);
            const acc = [0, 0, 0];
            for (let k = 0; k < 4; k++) {
              if (!w[k]) continue;
              const p = xform(jointMats[j[k]], v);
              acc[0] += p[0] * w[k]; acc[1] += p[1] * w[k]; acc[2] += p[2] * w[k];
            }
            add(acc);
          } else add(xform(world, v));
        }
      }
    }
    node.listChildren().forEach(visit);
  };
  doc.getRoot().listScenes().forEach((s) => s.listChildren().forEach(visit));
  return min[0] === Infinity ? null : [...min, ...max];
}

export function textureSizes(doc) {
  return doc.getRoot().listTextures().map((t) => t.getSize() ?? [0, 0]);
}

export async function glbStats(path, io) {
  const doc = await (io ?? (await makeIO())).read(path);
  const bounds = sceneBounds(doc);
  return {
    path,
    bytes: statSync(path).size,
    tris: countTris(doc),
    bounds,
    height: bounds ? bounds[4] - bounds[1] : 0,
    textures: textureSizes(doc),
    maxTex: Math.max(0, ...textureSizes(doc).map((s) => Math.max(s[0], s[1]))),
    clips: doc.getRoot().listAnimations().map((a) => a.getName()),
    skins: doc.getRoot().listSkins().length,
  };
}
