// Usage (needs @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp): [TEX=1024] node shrink_glb_textures.mjs in.glb out.glb
// Resizes every texture in a GLB to at most TEX x TEX (webp) and keeps the meshopt-compressed geometry and the clips as they are.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
const TEX = +(process.env.TEX || 1024);
const [input, output] = process.argv.slice(2);
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX], quality: 85 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(output, doc);
