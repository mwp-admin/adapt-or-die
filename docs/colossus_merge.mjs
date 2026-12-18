// Usage (needs @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp): [RATIO=0.8 TEX=1024] node colossus_merge.mjs [out.glb]; input dir `dir` below holds the rigged.glb + anim_<clip>.glb files from the rigging service (Meshy rig + animation ids).
// Merge rigged.glb (mesh + skeleton once) with the 10 anim_*.glb clips into one file, clips renamed to the names data/characters/colony_colossus.json maps.
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, textureCompress, meshopt, weld, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const RATIO = +(process.env.RATIO||0.8), TEX = +(process.env.TEX||1024);
const dir = '../art/colossus/';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(dir + 'rigged.glb');
const root = doc.getRoot();
for (const a of root.listAnimations()) a.dispose();
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
const names = ['idle','move','entrance','smash','stomp','spray','ram','burst','stagger','die'];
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
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX], quality: 85 }),
  weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: 0.01 }),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);
await io.write(process.argv[2] || '../art/colossus/colossus_merged.glb', doc);
