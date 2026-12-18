// Builds the three held weapons (grip at the origin, tip along +Y, 1 unit = 1 m) as tiny GLBs: enamel white + cyan, like the knight.
import { Document, NodeIO } from '@gltf-transform/core';
const out = process.argv[2] || '../art/knight3d/';

function mesh() { return { pos: [], nor: [], idx: [] }; }
function addTri(m, a, b, c) { // flat-shaded triangle
  const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2], vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2];
  let nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx; const l = Math.hypot(nx, ny, nz) || 1; nx/=l; ny/=l; nz/=l;
  const base = m.pos.length / 3; for (const p of [a, b, c]) { m.pos.push(...p); m.nor.push(nx, ny, nz); } m.idx.push(base, base+1, base+2);
}
const quad = (m, a, b, c, d) => { addTri(m, a, b, c); addTri(m, a, c, d); };
function box(m, cx, cy, cz, w, h, d) {
  const x0 = cx-w/2, x1 = cx+w/2, y0 = cy-h/2, y1 = cy+h/2, z0 = cz-d/2, z1 = cz+d/2;
  quad(m, [x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]); quad(m, [x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]);
  quad(m, [x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]); quad(m, [x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]);
  quad(m, [x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]); quad(m, [x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]);
}
// a ring-section tube along a polyline `pts`, radius r (round, 10 sides, smooth normals approximated by flat)
function tube(m, pts, r, sides = 10) {
  const rings = pts.map((p, i) => {
    const a = pts[Math.max(0, i-1)], b = pts[Math.min(pts.length-1, i+1)];
    let t = [b[0]-a[0], b[1]-a[1], b[2]-a[2]]; const l = Math.hypot(...t); t = t.map(v => v/l);
    const up = Math.abs(t[2]) > 0.9 ? [1,0,0] : [0,0,1];
    let n1 = [t[1]*up[2]-t[2]*up[1], t[2]*up[0]-t[0]*up[2], t[0]*up[1]-t[1]*up[0]]; const l1 = Math.hypot(...n1); n1 = n1.map(v => v/l1);
    const n2 = [t[1]*n1[2]-t[2]*n1[1], t[2]*n1[0]-t[0]*n1[2], t[0]*n1[1]-t[1]*n1[0]];
    return Array.from({ length: sides }, (_, k) => { const an = k/sides*Math.PI*2; return [0,1,2].map(j => p[j] + r*(Math.cos(an)*n1[j] + Math.sin(an)*n2[j])); });
  });
  for (let i = 0; i < rings.length-1; i++) for (let k = 0; k < sides; k++) quad(m, rings[i][k], rings[i][(k+1)%sides], rings[i+1][(k+1)%sides], rings[i+1][k]);
}
const cyl = (m, x, y0, y1, r, sides = 10) => tube(m, [[x,y0,0],[x,y1,0]], r, sides);
function cone(m, y0, y1, r, sides = 8) { // base at y0, tip at y1 along Y
  for (let k = 0; k < sides; k++) { const a = k/sides*Math.PI*2, b = (k+1)/sides*Math.PI*2;
    addTri(m, [r*Math.cos(a), y0, r*Math.sin(a)], [r*Math.cos(b), y0, r*Math.sin(b)], [0, y1, 0]);
    addTri(m, [0, y0, 0], [r*Math.cos(b), y0, r*Math.sin(b)], [r*Math.cos(a), y0, r*Math.sin(a)]); }
}

const MATS = { steel: { c: [0.86, 0.93, 0.97], m: 0.55, r: 0.28 }, cyan: { c: [0.10, 0.80, 0.90], m: 0.1, r: 0.35, e: [0.0, 0.25, 0.32] }, wood: { c: [0.80, 0.84, 0.88], m: 0.1, r: 0.5 } };

function sword() {
  const steel = mesh(), cy = mesh();
  // blade: a tapered flat prism, tip along +Y
  const w = 0.065, t = 0.016, y0 = 0.12, y1 = 0.74, ytip = 0.9;
  const v = (x, y, z) => [x, y, z];
  const A = v(-w,y0,t), B = v(w,y0,t), C = v(w,y1,t*0.6), D = v(-w,y1,t*0.6), T = v(0,ytip,0);
  const A2 = v(-w,y0,-t), B2 = v(w,y0,-t), C2 = v(w,y1,-t*0.6), D2 = v(-w,y1,-t*0.6);
  quad(steel, A, B, C, D); quad(steel, B2, A2, D2, C2); quad(steel, A2, A, D, D2); quad(steel, B, B2, C2, C);
  addTri(steel, D, C, T); addTri(steel, C2, D2, T); addTri(steel, C, C2, T); addTri(steel, D2, D, T);
  box(cy, 0, 0.12, 0, 0.34, 0.045, 0.09); // guard
  cyl(cy, 0, -0.13, 0.11, 0.022); // grip
  box(cy, 0, -0.15, 0, 0.065, 0.05, 0.065); // pommel
  return { steel, cyan: cy };
}
function spear() {
  const wood = mesh(), steel = mesh(), cy = mesh();
  cyl(wood, 0, -0.55, 1.35, 0.022); // shaft; the grip at 0 is a third of the way up
  const y0 = 1.35, y1 = 1.72, ytip = 1.88, w = 0.07, t = 0.014; // leaf blade, a flat diamond
  const A = [0,y0,t], B = [w,y0+0.08,t*0.8], C = [0,y1,t*0.4], D = [-w,y0+0.08,t*0.8], T = [0,ytip,0];
  const A2 = [0,y0,-t], B2 = [w,y0+0.08,-t*0.8], C2 = [0,y1,-t*0.4], D2 = [-w,y0+0.08,-t*0.8];
  addTri(steel, A, B, D); addTri(steel, B, C, D); addTri(steel, A2, D2, B2); addTri(steel, B2, D2, C2);
  addTri(steel, A, A2, B2); addTri(steel, A, B2, B); addTri(steel, A, D, D2); addTri(steel, A, D2, A2);
  addTri(steel, B, B2, C2); addTri(steel, B, C2, C); addTri(steel, D, C, C2); addTri(steel, D, C2, D2);
  addTri(steel, C, C2, T); addTri(steel, C2, C, T);
  cyl(cy, 0, y0-0.05, y0+0.01, 0.034); // collar
  box(cy, 0, -0.56, 0, 0.05, 0.05, 0.05); // butt cap
  return { steel, cyan: cy, wood };
}
function bow() {
  const wood = mesh(), cy = mesh(), steel = mesh();
  // the limbs curve toward -Z (towards the string side is +Z); riser straight at the grip
  const limb = Array.from({ length: 21 }, (_, i) => { const u = i/20*2-1; return [0, u*0.62, 0.20*u*u]; });
  tube(cy, limb, 0.028);
  cyl(wood, 0, -0.13, 0.13, 0.04); // riser / grip
  tube(steel, [[0,-0.62,0.20],[0,0,0.04],[0,0.62,0.20]], 0.007, 5); // string pulled slightly back
  return { steel, cyan: cy, wood };
}

async function write(name, parts) {
  const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene(name);
  const node = doc.createNode(name); scene.addChild(node);
  const m = doc.createMesh(name); node.setMesh(m);
  for (const [k, g] of Object.entries(parts)) {
    if (!g.idx.length) continue;
    const mc = MATS[k];
    const mat = doc.createMaterial(k).setBaseColorFactor([...mc.c, 1]).setMetallicFactor(mc.m).setRoughnessFactor(mc.r).setDoubleSided(true);
    if (mc.e) mat.setEmissiveFactor(mc.e);
    const prim = doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.pos)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.nor)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(g.idx)).setBuffer(buf));
    m.addPrimitive(prim);
  }
  await new NodeIO().write(`${out}weapon_${name}.glb`, doc);
}
await write('sword', sword()); await write('spear', spear()); await write('bow', bow());
