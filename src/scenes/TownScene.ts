import * as THREE from 'three';
import type { AppContext, Scene, SceneParams } from '../app/SceneManager';
import type { ClipsTuning, InteractTuning, ModelDef, ParticlesTuning, SceneTuning } from '../core/content/schema';
import type { HeldDef } from '../meta/schema';
import { IsoCamera, type CameraConfig } from '../game/camera/IsoCamera';
import { Environment, type FloorLayout } from '../game/render/Environment';
import { Particles } from '../game/render/Particles';
import { ClipPlayer } from '../game/render/ClipPlayer';
import { HeldWeapon } from '../game/render/HeldWeapon';
import { buildBody } from '../game/render/Model';
import { Emitter } from '../core/events';
import { PlayerMover } from './PlayerMover';
import { type Interactable, nearestInteractable, type Zone } from './interactables';
import layout from './town.layout.json';
import { TownInput } from './townInput';
import { type BuildingSpec, buildingZone, buildTownModel, clampLevel, gateZone, treeZone } from './townModel';
import { loadTownModel, type TownModel } from './townGlb';
import { Sign, SignBoard, type SignTuning } from './townSigns';
import type { TownCombat } from './townSandbox';
import { buildPadExtras, buildPortal, columnTexture, popScale, Rate, RIM_WIDTH, stepPad, zoneBandGeometry, zoneShape, type PadView, type Portal } from './townFx';
import { buildRuin, hashSeed, type Ruin } from './townRuins';
import { islandOutline, islandRim } from './townIsland';
import { IslandView } from './townSky';

/** The town's floor: the island's outline, in the shape the level floors use (its bounding box as the one rectangle). */
const townFloor = (outline: ReturnType<typeof islandOutline>): FloorLayout => {
  const xs = outline.map((p) => p.x);
  const zs = outline.map((p) => p.z);
  const rect = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  return { y: layout.floor.y, rects: [rect], chambers: [rect], outline };
};

export interface TownDeps {
  renderer: THREE.WebGLRenderer;
  /** data/tuning/scene.json: the town is lit and graded with the same numbers as the arena */
  sceneTuning: () => SceneTuning;
  camera: CameraConfig;
  lowfx: boolean;
  /** the player's body (data/characters/player.json `model`) */
  player: { model: ModelDef; radius: number };
  /** tuning/clips.json, for a knight GLB that carries clips (idle / run while walking the town) */
  clips: () => ClipsTuning;
  /** the mesh of the weapon the player has picked, or undefined */
  weapon: () => HeldDef | undefined;
  input: TownInput;
  /** the "E: ..." line, or null to hide it */
  prompt(text: string | null): void;
  /** true while a panel is open: the walk and E wait */
  blocked(): boolean;
  /** data/tuning/interact.json: the pads' ripple and column, the gate's membrane */
  interact: () => InteractTuning;
  /** the particles tuning with the recipes of every tuning file merged in (the pads' motes and rings are recipes) */
  particles: ParticlesTuning;
  /** the run's combat on the town floor (the training dummy); without it the town just walks the knight */
  combat?: TownCombat;
}

const PLAYER_SPEED = 7;
const PLAYER_RADIUS = 0.6;
const PAD_IDLE = 0.32;
const cam = layout.camera;
const signs: SignTuning = layout.signs;

/**
 * The hub: a block-out town on the prototype's floor and lights (its own Environment, same tuning).
 * Buildings are lumpy flesh boxes that grow with their level (level 0 is a ruin of broken walls and rubble, rebuilt in three steps); a glowing pad on the ground in front of each entrance (and the gate) is where to stand: E on a pad fires `interact` with the building id,
 * on the gate's pad it fires it with 'gate'. What happens then is the caller's business (panel, start run).
 */
export class TownScene implements Scene {
  readonly id = 'town' as const;
  readonly label = 'Town';
  readonly interact = new Emitter<{ interact: string }>();

  private ctx!: AppContext;
  private built = false;
  private three = new THREE.Scene();
  private env!: Environment;
  private outline = islandOutline();
  /** the invisible wall along the island's edge (the sim's solids carry the same, see townSandbox) */
  private rim = islandRim(layout, this.outline);
  private island!: IslandView;
  private iso: IsoCamera;
  private clips?: ClipPlayer;
  private held?: HeldWeapon;
  private heldDef: HeldDef | undefined | null = null;
  private mover = new PlayerMover({ speed: PLAYER_SPEED, accel: 60, radius: PLAYER_RADIUS });
  private model = buildTownModel();
  private interactables: Interactable[] = [];
  private view = new THREE.Group();
  private body = new THREE.Group();
  private shadow!: THREE.Mesh;
  private facing = 0;
  private focus = new THREE.Vector3();
  private buildingViews = new Map<string, { mesh: THREE.Mesh; label: Sign; trim: THREE.Mesh; spec: BuildingSpec; ruin: Ruin; glb?: TownModel }>();
  /** buildings whose new look is popping in: seconds since the purchase */
  private pops = new Map<string, number>();
  private gateGroup: THREE.Group | null = null;
  private gateLabel: Sign | null = null;
  private board = new SignBoard();
  private vw = innerWidth;
  private vh = innerHeight;
  private treeView: THREE.Group | null = null;
  private unsubscribe: (() => void) | null = null;
  private nearId: string | null = null;
  private pads = new Map<string, PadView>();
  private particles!: Particles;
  private columnTex!: THREE.Texture;
  private portal: Portal | null = null;
  private portalMotes = new Rate();
  private wasNear: string | null = null;
  /** where the knight stood at the last update (a pad's enter burst starts there) */
  private at = { x: 0, z: 0 };
  private clock = 0;
  private frameNo = 0;
  private disposed = false;

  constructor(private deps: TownDeps) {
    this.iso = new IsoCamera(innerWidth / innerHeight, { ...deps.camera, ...cam });
    this.fitDistance();
  }

  enter(ctx: AppContext, _params: SceneParams): void {
    this.ctx = ctx;
    if (!this.built) this.build();
    this.mover.reset(layout.playerStart.x, layout.playerStart.z);
    this.facing = Math.PI;
    const c = this.deps.combat;
    if (c) {
      this.three.add(c.root);
      c.enter(layout.playerStart);
      for (const o of c.casters()) this.env.markShadows(o);
    }
    this.view.visible = this.shadow.visible = !c; // the sim's own knight stands in for this one
    this.refreshLevels();
    this.unsubscribe = ctx.town.onChange(() => this.refreshLevels());
    this.deps.input.reset();
    this.deps.input.enabled = true;
    const at = this.spot();
    this.iso.snapTo(this.focus.set(at.x, 0, at.z));
  }

  exit(): void {
    this.deps.combat?.exit();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.deps.input.enabled = false;
    this.deps.input.reset();
    this.deps.prompt(null);
    this.nearId = null;
  }

  /** Window resize: the camera aspect and the post chain. */
  resize(w: number, h: number): void {
    this.vw = w;
    this.vh = h;
    this.fitDistance();
    this.iso.camera.aspect = w / h;
    this.iso.camera.updateProjectionMatrix();
    this.env?.resize(w, h);
  }

  /** The town view is as close as the layout says; a narrow window pulls back until `portraitMinWidth` metres of ground fit across. */
  private fitDistance(): void {
    const aspect = this.vw / this.vh;
    const fov = THREE.MathUtils.degToRad(this.deps.camera.fov);
    const across = 2 * Math.tan(fov / 2) * aspect; // ground metres across per metre of distance
    const d = Math.min(cam.maxDistance, Math.max(cam.distance, cam.portraitMinWidth / across));
    this.iso.zoom = d / cam.distance;
  }

  /** Test/debug: where the player stands, the id of the spot in reach, the visual level of a building. */
  get position(): { x: number; z: number } {
    return this.spot();
  }
  /** the town's camera (the sandbox aims the cursor through it) */
  get cameraRig(): IsoCamera {
    return this.iso;
  }
  private spot(): { x: number; z: number } {
    return this.deps.combat ? this.deps.combat.position() : { x: this.mover.x, z: this.mover.z };
  }
  get near(): string | null {
    return this.nearId;
  }
  visualLevel(id: string): number | undefined {
    const v = this.buildingViews.get(id);
    return v && levelOfScale(v.mesh.userData.level as number);
  }
  teleport(x: number, z: number): void {
    this.mover.reset(x, z);
    this.deps.combat?.teleport(x, z);
  }
  /** Test/debug: stand in the middle of a building's (or the gate's) pad. */
  teleportToPad(id: string): void {
    const s = this.model.spots.find((p) => p.id === id);
    if (s) this.teleport(s.x, s.z);
  }

  private build(): void {
    this.built = true;
    const d = this.deps;
    const t = this.three;
    this.env = new Environment({ scene: t, renderer: d.renderer, camera: this.iso.camera, floor: townFloor(this.outline), cfg: () => ({ ...d.sceneTuning(), fog: layout.island.sky.fog }), lowfx: d.lowfx, poolScale: 2 });
    this.iso.setBounds(layout.bounds.halfX, layout.bounds.halfZ);
    this.island = new IslandView(this.outline, layout.island, d.lowfx);
    t.add(this.island.root);
    this.particles = new Particles(t, d.particles, { lowfx: d.lowfx });
    this.columnTex = columnTexture();

    // the Tree: a trunk and a crown, red and blue (arteries and veins), blocking its trunk
    const tree = new THREE.Group();
    const tr = layout.tree;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(tr.radius * 0.7, tr.radius, tr.height, 14), new THREE.MeshStandardMaterial({ color: tr.color, roughness: 0.6, emissive: tr.color, emissiveIntensity: 0.25 }));
    trunk.position.y = tr.height / 2;
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(tr.radius * 1.5, 1), new THREE.MeshStandardMaterial({ color: tr.accent, roughness: 0.5, emissive: tr.accent, emissiveIntensity: 0.3, flatShading: true }));
    crown.position.y = tr.height + tr.radius * 0.6;
    tree.add(trunk, crown);
    tree.position.set(tr.x, 0, tr.z);
    const treeLabel = new Sign(tr.name, tr.accent);
    treeLabel.place(tr.x, tr.z, tr.height + tr.radius * 2.6);
    t.add(tree, treeLabel.sprite);
    this.board.add(treeLabel);
    this.addPad(tr.id, treeZone(), tr.accent);
    this.treeView = tree;
    const treeRuin = this.addRuin(tr.id, tr.x, tr.z, { w: tr.radius * 2, d: tr.radius * 2, h: tr.height, color: tr.color, accent: tr.accent, tree: true });
    this.buildingViews.set(tr.id, { mesh: trunk, label: treeLabel, trim: crown, spec: undefined as never, ruin: treeRuin });

    layout.buildings.forEach((b, i) => {
      const mesh = this.env.buildBox({ pos: [b.x, b.h / 2, b.z], size: [b.w, b.h, b.d], kind: 'pillar' }, i);
      mesh.material = (mesh.material as THREE.MeshStandardMaterial).clone();
      (mesh.material as THREE.MeshStandardMaterial).color.set(b.color);
      // a roof slab in the building's accent colour: the block-out sign of what it is
      const trim = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.8, 0.5, b.d * 0.8), new THREE.MeshStandardMaterial({ color: b.accent, emissive: b.accent, emissiveIntensity: 0.5, roughness: 0.5 }));
      trim.position.set(b.x, b.h + 0.25, b.z);
      const sign = new Sign(b.name, b.accent);
      sign.place(b.x, b.z, b.h + 1.8);
      t.add(mesh, trim, sign.sprite);
      this.board.add(sign);
      this.addPad(b.id, buildingZone(b), b.accent);
      this.buildingViews.set(b.id, { mesh, label: sign, trim, spec: b, ruin: this.addRuin(b.id, b.x, b.z, b) });
    });

    // the gate: two posts and a glowing arch at the north edge, walk-through; E starts the run
    const g = layout.gate;
    const gate = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: g.color, emissive: g.color, emissiveIntensity: 0.6, roughness: 0.4 });
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, 4.5, 0.8), postMat);
      post.position.set(sx * g.w / 2, 2.25, 0);
      gate.add(post);
    }
    const arch = new THREE.Mesh(new THREE.BoxGeometry(g.w + 0.8, 0.8, 0.8), postMat);
    arch.position.y = 4.9;
    gate.add(arch);
    gate.position.set(g.x, 0, g.z);
    const gateLabel = new Sign(g.name, g.color);
    gateLabel.place(g.x, g.z, 6.6);
    t.add(gate, gateLabel.sprite);
    this.board.add(gateLabel);
    this.addPad(g.id, gateZone(), g.color);
    // the membrane in the arch stands apart from the block-out gate, so it stays when the GLB arch replaces it
    this.portal = buildPortal(this.deps.interact().gate);
    this.portal.mesh.position.set(g.x, this.deps.interact().gate.y, g.z + 0.1);
    t.add(this.portal.mesh);

    // the training dummy's spot: a ring on the floor and a plate (the dummy itself is the sim's, see main.ts)
    if (d.combat) {
      const dm = layout.dummy;
      const ring = new THREE.Mesh(new THREE.RingGeometry(dm.ringRadius * 0.92, dm.ringRadius, 48), new THREE.MeshBasicMaterial({ color: dm.color, transparent: true, opacity: 0.55, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(dm.x, 0.04, dm.z);
      const plate = new Sign(dm.name, dm.color);
      plate.place(dm.x, dm.z, dm.plateHeight); // above where the damage numbers rise (y 2 to 3.1) ...
      plate.sprite.renderOrder = 9; // ... and under them (Fx numbers draw at 10), so a hit is never hidden by the plate
      t.add(ring, plate.sprite);
      this.board.add(plate);
    }

    // the player: the arena's knight, standing still (the walk is a slide for now)
    const pr = this.deps.player.radius;
    const cell = buildBody(this.deps.player.model, pr, 1, this.body);
    // a GLB knight stands in its bind pose without its clips: idle and run play here as in the arena, with the weapon in hand
    const ud = cell.userData as { clips?: THREE.AnimationClip[]; clipRoot?: THREE.Object3D; clipNames?: Record<string, string> };
    const glb = this.deps.player.model.glb;
    if (ud.clips && ud.clipRoot) this.clips = new ClipPlayer(ud.clipRoot, ud.clips, this.deps.clips, ud.clipNames, glb?.file);
    if (ud.clipRoot && glb?.handBone) this.held = new HeldWeapon(ud.clipRoot, glb.handBone);
    this.view.add(this.body);
    t.add(this.view);
    this.shadow = this.env.contactShadow(pr);
    t.add(this.shadow);
    this.env.markShadows(this.view);

    this.gateGroup = gate;
    this.gateLabel = gateLabel;
    void this.loadModels();

    this.interactables = this.model.spots.map((s) => ({ ...s, onInteract: () => this.interact.emit('interact', s.id) }));
  }

  /** The glowing ground zone of one building (or the gate): a soft disc over the whole zone and a bright rim in the accent colour, a ripple always rising off it, a wall of light while stood in it. */
  private addPad(id: string, zone: Zone, color: string): void {
    const disc = new THREE.Mesh(new THREE.ShapeGeometry(zoneShape(zone)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: PAD_IDLE, depthWrite: false }));
    const rim = new THREE.Mesh(zoneBandGeometry(zone, RIM_WIDTH), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
    const g = new THREE.Group();
    g.add(disc, rim);
    g.rotation.x = -Math.PI / 2;
    g.position.set(zone.x, 0.04, zone.z);
    this.three.add(g);
    const base = { group: g, disc: disc.material as THREE.MeshBasicMaterial, rim: rim.material as THREE.MeshBasicMaterial, phase: this.pads.size * 1.3 };
    this.pads.set(id, buildPadExtras(zone, color, this.columnTex, this.deps.interact().pad, base));
  }

  /** The ruin of one building (level 0), standing where the building does. */
  private addRuin(id: string, x: number, z: number, spec: { w: number; d: number; h: number; color: string; accent: string; tree?: boolean }): Ruin {
    const ruin = buildRuin(spec, hashSeed(id));
    ruin.group.position.set(x, 0, z);
    this.three.add(ruin.group);
    this.env.markShadows(ruin.group);
    return ruin;
  }

  /** A building's look follows its level: level 0 is the ruin, then the same footprint with a bigger, brighter building at each step. */
  private refreshLevels(): void {
    for (const [id, v] of this.buildingViews) this.applyLevel(id, v, 1);
  }

  /** Shows building `id` at its level. `mult` scales the new look while it pops in (1 = settled). */
  private applyLevel(id: string, v: { mesh: THREE.Mesh; label: Sign; trim: THREE.Mesh; spec: BuildingSpec; ruin: Ruin; glb?: TownModel }, mult: number): void {
    const level = clampLevel(this.ctx.town.buildingLevel(id));
    const k = layout.heightByLevel[level]!;
    const ruined = level === 0;
    v.mesh.userData.level = k;
    v.ruin.setLevel(level);
    if (v.glb) {
      v.glb.root.visible = !ruined;
      this.applyGlbLevel(id, v, level, mult);
      return;
    }
    if (id === layout.tree.id) {
      this.treeView!.visible = !ruined;
      this.treeView?.scale.setY(k * mult);
      v.label.setHeight(ruined ? v.ruin.height + 1.4 : layout.tree.height * k * mult + layout.tree.radius * 2.6);
      return;
    }
    const b = v.spec;
    v.mesh.visible = !ruined;
    v.trim.visible = !ruined;
    v.mesh.scale.y = k * mult;
    v.mesh.position.y = (b.h * k * mult) / 2;
    v.trim.position.y = b.h * k * mult + 0.25;
    v.label.setHeight(ruined ? v.ruin.height + 1.4 : b.h * k * mult + 1.8);
    (v.trim.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.15 + 0.2 * level;
  }

  /** A building was just bought up a level: dust and a burst of its accent colour, and the new look pops in (sound is the caller's). */
  celebrate(id: string): void {
    const v = this.buildingViews.get(id);
    if (!v || !this.built) return;
    const t = this.deps.interact().build;
    const at = id === layout.tree.id ? layout.tree : v.spec;
    const accent = id === layout.tree.id ? layout.tree.accent : v.spec.accent;
    this.particles.emit(t.dustFx, { x: at.x, y: 0.2, z: at.z });
    this.particles.emit(t.fx, { x: at.x, y: 0.4, z: at.z }, { color: accent });
    this.pops.set(id, 0);
    this.applyLevel(id, v, t.popFrom);
  }

  /** Swaps each block-out for its GLB as it arrives (the box stays if the file fails). Collision and pads never change. */
  private async loadModels(): Promise<void> {
    const t = this.three;
    const tr = layout.tree;
    const jobs: Promise<void>[] = [];
    const place = (id: string, m: TownModel, x: number, z: number): void => {
      if (this.disposed) return this.free(m.root);
      m.root.position.set(x, 0, z);
      t.add(m.root);
      this.env.markShadows(m.root);
      const v = this.buildingViews.get(id);
      if (v) {
        v.glb = m;
        v.mesh.visible = false;
        v.trim.visible = false;
        if (id === layout.tree.id) this.treeView!.visible = false;
        this.refreshLevels();
      }
    };
    jobs.push(
      loadTownModel(tr.model, tr.radius * 2.4, tr.radius * 2.4).then((m) => {
        if (!m) return;
        if (this.disposed) return this.free(m.root);
        place(tr.id, m, tr.x, tr.z);
      }),
    );
    for (const b of layout.buildings) {
      jobs.push(loadTownModel(b.model, b.w, b.d).then((m) => void (m && place(b.id, m, b.x, b.z))));
    }
    const g = layout.gate;
    jobs.push(
      loadTownModel(g.model, g.w + 1, 3).then((m) => {
        if (!m || !this.gateGroup) return;
        if (this.disposed) return this.free(m.root);
        this.gateGroup.visible = false;
        m.root.position.set(g.x, 0, g.z);
        t.add(m.root);
        this.env.markShadows(m.root);
        this.gateLabel!.setHeight(m.height * m.fit + 1.4);
      }),
    );
    await Promise.all(jobs);
  }

  /** Frees a model's geometry and materials (one that arrived after `dispose`). */
  private free(root: THREE.Object3D): void {
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const m = o.material as THREE.MeshPhysicalMaterial;
      m.map?.dispose();
      m.dispose();
    });
  }

  /** The scene is gone: a GLB still loading is dropped when it arrives instead of being added to it. */
  dispose(): void {
    this.disposed = true;
    for (const v of this.buildingViews.values()) {
      v.ruin.dispose();
      if (v.glb) this.free(v.glb.root);
    }
    this.board.dispose();
    this.island?.dispose();
    this.portal?.dispose();
    this.columnTex?.dispose();
  }

  /** A GLB building grows uniformly with its level (never squashed) and its clay warms with an accent glow. */
  private applyGlbLevel(id: string, v: { label: Sign; glb?: TownModel }, level: number, mult: number): void {
    const m = v.glb!;
    const grow = layout.glbScaleByLevel[level]! * mult;
    m.root.scale.setScalar(m.fit * grow);
    v.label.setHeight(level === 0 ? this.buildingViews.get(id)!.ruin.height + 1.4 : m.height * m.fit * grow + 1.4);
    const accent = new THREE.Color(id === layout.tree.id ? layout.tree.accent : layout.buildings.find((b) => b.id === id)?.accent ?? '#ffffff');
    for (const mat of m.materials) {
      mat.emissive.copy(accent);
      mat.emissiveIntensity = 0.02 + 0.03 * level;
    }
  }

  update(dt: number): void {
    const blocked = this.deps.blocked();
    const c = this.deps.combat;
    const a = blocked ? null : this.deps.input.axis(this.iso.yaw);
    if (c) c.step(dt, !blocked); // the sim walks the knight (WASD, dash, attacks); `axis` above still reads the pad for E
    else {
      const dir = { x: a?.x ?? 0, z: a?.y ?? 0 };
      this.mover.step(dt, dir, { boxes: this.model.boxes, circles: [...this.model.circles, ...this.rim], halfX: layout.bounds.halfX, halfZ: layout.bounds.halfZ });
      if (Math.hypot(this.mover.vx, this.mover.vz) > 0.5) this.facing = Math.atan2(this.mover.vx, this.mover.vz);
    }

    const at = this.spot();
    const near = blocked ? null : nearestInteractable(this.interactables, at.x, at.z);
    this.nearId = near?.id ?? null;
    this.deps.prompt(near ? this.promptFor(near.id, near.label) : null);
    if (near && this.deps.input.takeInteract()) near.onInteract();
  }

  private stepPops(dt: number): void {
    if (!this.pops.size) return;
    const t = this.deps.interact().build;
    for (const [id, age] of this.pops) {
      const next = age + dt;
      const s = next / t.popTime;
      if (s >= 1) this.pops.delete(id);
      else this.pops.set(id, next);
      this.applyLevel(id, this.buildingViews.get(id)!, s >= 1 ? 1 : popScale(s, t.popFrom, t.overshoot));
    }
  }

  private promptFor(id: string, label: string): string {
    if (id === layout.gate.id) return `E: ${label} (start a run)`;
    const level = this.ctx.town.buildingLevel(id);
    return `E: ${label} (${level === 0 ? 'ruined' : `level ${level}`})`;
  }

  render(alpha: number, dt: number): void {
    this.clock += dt;
    this.stepPops(dt);
    const it = this.deps.interact();
    for (const [id, p] of this.pads) {
      const on = id === this.nearId;
      stepPad(p, this.clock, dt, on, it.pad, PAD_IDLE);
      if (on && id !== this.wasNear) this.particles.emit(it.pad.enterFx, { x: this.at.x, y: 0.1, z: this.at.z }, { color: p.color });
      for (let i = p.motes.step(dt, on ? it.pad.moteRate : 0); i > 0; i--) {
        const e = p.edge[Math.floor(Math.random() * p.edge.length)]!;
        this.particles.emit(it.pad.moteFx, { x: e.x, y: e.y, z: e.z }, { color: p.color });
      }
    }
    this.wasNear = this.nearId;
    const gate = layout.gate;
    this.portal?.step(this.clock, dt, this.nearId === gate.id);
    for (let i = this.portalMotes.step(dt, it.gate.moteRate); i > 0; i--) this.particles.emit(it.gate.moteFx, { x: gate.x, y: 0, z: gate.z + 0.3 }, { color: it.gate.rim });
    this.particles.update(dt);
    const c = this.deps.combat;
    let p: { x: number; z: number };
    if (c) {
      p = c.frame(alpha, dt, this.iso);
      if ((this.frameNo++ & 15) === 0) for (const o of c.casters()) this.env.markShadows(o); // parts added later (a swapped weapon) join in
    } else {
      const w = this.deps.weapon();
      if (this.held && w !== this.heldDef) this.held.set((this.heldDef = w));
      this.clips?.update(dt, { speed: Math.hypot(this.mover.vx, this.mover.vz) / PLAYER_SPEED, grounded: true, skill: null });
      p = this.mover.at(alpha);
      this.view.position.set(p.x, 0, p.z);
      this.view.rotation.y = this.facing;
      this.shadow.position.set(p.x, 0.02, p.z);
    }
    this.iso.update(Math.min(0.1, dt), this.focus.set(p.x, 0, p.z));
    this.board.update(this.iso.camera, this.vw, this.vh, signs, this.focus, dt);
    this.island.update(dt, this.iso.camera.position);
    this.env.update(dt, this.focus);
    this.env.render();
  }
}

/** The height factor a building was last given, back to a level 0..3 (for tests and the debug read-out). */
function levelOfScale(k: number): number {
  const i = layout.heightByLevel.indexOf(k);
  return i < 0 ? 0 : i;
}
