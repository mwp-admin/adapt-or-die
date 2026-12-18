// Usage (needs @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp): node knight_merge.mjs [out.glb]; input dir `dir` below holds the rigged.glb + anim_<clip>.glb files from the rigging service.
// Merge rigged.glb (mesh + skeleton once) with the 8 anim_*.glb clips into one file, clips renamed to clips.json keys.
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, textureCompress, meshopt, weld, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const dir = '../art/knight3d/';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(dir + 'rigged.glb');
const root = doc.getRoot();
for (const a of root.listAnimations()) a.dispose();
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
const names = ['idle', 'run', 'swing_1', 'swing_2', 'swing_3', 'dash', 'hurt', 'die'];
const buf = root.listBuffers()[0];
for (const n of names) {
  const src = await io.read(`${dir}anim_${n}.glb`);
  const sa = src.getRoot().listAnimations()[0];
  const anim = doc.createAnimation(n);
  const cache = new Map();
  const copyAcc = (acc) => { if (!cache.has(acc)) cache.set(acc, doc.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setBuffer(buf)); return cache.get(acc); };
  for (const ch of sa.listChannels()) {
    const tgt = byName.get(ch.getTargetNode().getName());
    if (!tgt) { console.warn('missing node', ch.getTargetNode().getName()); continue; }
    const ss = ch.getSampler();
    const s = doc.createAnimationSampler().setInput(copyAcc(ss.getInput())).setOutput(copyAcc(ss.getOutput())).setInterpolation(ss.getInterpolation());
    anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(tgt).setTargetPath(ch.getTargetPath()).setSampler(s));
  }
  console.log(n, sa.getName(), anim.listChannels().length);
}
await doc.transform(
  prune(), dedup(), resample({ tolerance: 0.0005 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 85 }),
  weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.8, error: 0.01 }),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);
await io.write(process.argv[2] || '../art/knight3d/knight_merged.glb', doc);
