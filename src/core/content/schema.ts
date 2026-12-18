// Zod schemas for every file in data/. docs/DATA_FORMAT.md explains them.
// Objects are strict: unknown fields are errors, so typos never pass silently.
import { z } from 'zod';
import { ExprError, parseExpr } from '../expr';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'ids are lowercase words: a-z, 0-9, _');
const color = z.string().regex(/^#[0-9a-fA-F]{3,8}$/);
/** code building-block names (effect types, AI brains) may be camelCase */
/** a tag the player's kit must provide; "primary:swing" is the tag on the LMB skills alone */
const need = z.string().regex(/^(primary:)?[a-z][a-zA-Z0-9_]*$/, 'a tag, or primary:tag');
const Needs = z.array(need).default([]);
const typeName = z.string().regex(/^[a-z][a-zA-Z0-9_]*$/, 'type names are single words');
const tag = z.string().regex(/^!?[a-zA-Z][a-zA-Z0-9_]*$/, 'tags are single words');
const tagList = z.array(tag);

// One schema (not a union) so errors say what is wrong instead of "Invalid input".
function numSchema<T>(allowRank: boolean): z.ZodType<T> {
  return z.unknown().check((ctx) => {
    const v = ctx.value;
    const fail = (message: string) => ctx.issues.push({ code: 'custom', input: v, message });
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) fail('must be a finite number');
    } else if (typeof v === 'string') {
      try {
        parseExpr(v);
      } catch (e) {
        fail(`bad expression "${v}": ${e instanceof ExprError ? e.message : String(e)}`);
      }
    } else if (Array.isArray(v)) {
      if (!allowRank) fail('per-rank arrays are only allowed in adaptations');
      else if (v.length === 0 || !v.every((x) => typeof x === 'number')) fail('per-rank array must be non-empty numbers');
    } else {
      fail(allowRank ? 'must be a number, an expression or a per-rank array' : 'must be a number or an expression');
    }
  }) as unknown as z.ZodType<T>;
}

/** number | "expression" (skills, characters). */
export const Num = numSchema<number | string>(false);
/** number | "expression" | per-rank array (adaptations). */
export const RankNum = numSchema<number | string | number[]>(true);
type NumSchema = typeof Num | typeof RankNum;

/** Stats that mods can change by name. */
export const EFFECT_STATS = [
  'damage', 'count', 'spread', 'size', 'speed', 'range', 'duration', 'chain', 'pierce',
  'bounce', 'knockback', 'homing', 'radius', 'arc', 'amount', 'time', 'dps', 'slow', 'arcs',
] as const;

export interface EffectDef {
  type: string;
  tags?: string[];
  at?: number | string | number[];
  vfx?: string;
  /** a preset in tuning/sfx.json (type `sfx`) */
  sfx?: string;
  /** projectiles: a sound (preset or recording) played where the shot lands */
  impactSfx?: string;
  color?: string;
  status?: string;
  /** arc: a key of tuning/arc.json `variants` (its colour and debuff) */
  variant?: string;
  targets?: 'enemies' | 'all';
  playerDamageMul?: number;
  onHit?: EffectDef[];
  onExpire?: EffectDef[];
  /** lobs: what spawns where the shot lands (at the landing point) */
  onGround?: EffectDef[];
  /** only spawns while the owner's tags match (`"phase_shatter"`, `"!x"`): a boss's later-phase extras */
  requires?: string[];
  [stat: string]: unknown;
}

function effectSchema(n: NumSchema): z.ZodType<EffectDef> {
  const stats = Object.fromEntries(EFFECT_STATS.map((s) => [s, n.optional()]));
  const schema: z.ZodType<EffectDef> = z.lazy(() =>
    z.strictObject({
      type: typeName,
      tags: tagList.optional(),
      at: n.optional(),
      vfx: z.string().optional(),
      sfx: id.optional(),
      impactSfx: id.optional(),
      /** projectiles: how the shot is drawn, a key of tuning/weaponfx.json `looks` (an arrow, a harpoon); default a glowing ball */
      look: id.optional(),
      /** projectiles: the particle recipe where it lands, instead of weaponfx.json `impact.recipe` */
      impactFx: id.optional(),
      /** projectiles: the flight path (default straight); `sine` swings it sideways by `wobble` m at `wobbleHz` */
      path: z.enum(['straight', 'sine']).optional(),
      wobble: z.number().min(0).optional(),
      wobbleHz: z.number().positive().optional(),
      /** projectiles: tail length and width, x the values in tuning/trails.json */
      trailLife: z.number().min(0).optional(),
      trailWidth: z.number().min(0).optional(),
      /** strikes (swing, shockwave) and the telegraph vfx: the zone's shape, the same word for the hitbox and the look (arc | circle | ring | rect) */
      shape: z.enum(['arc', 'circle', 'ring', 'rect']).optional(),
      /** rect strikes and telegraphs: a lane `width` m wide and `length` m long in front of the owner */
      width: n.optional(),
      length: n.optional(),
      /** telegraph vfx (circle): the radius is re-read every frame, so a ring tied to a charge grows with it; `until` names the state whose start ends it (the strike) */
      live: z.boolean().optional(),
      until: id.optional(),
      /** telegraph vfx: a ring's danger band from `inner` to `outer` (m) */
      inner: n.optional(),
      outer: n.optional(),
      /** vfx tell_glow: the body part that glows (`jaw`, `mouth`, `lobe`, `piece`, `head`, or a bone name); none = the whole body */
      part: z.string().optional(),
      /** vfx tell_glow / telegraph: a colour of the shared danger code in tuning/tells.json `colors` (`light`, `heavy`, `blast`) */
      tier: id.optional(),
      /** rockfall: rocks spread over the arena (`count`) plus `near` round each enemy, landing `nearMin`..`nearMax` m from it; they start over `stagger` s and keep `lane` m between circles */
      near: n.optional(),
      stagger: n.optional(),
      lane: n.optional(),
      nearMin: n.optional(),
      nearMax: n.optional(),
      /** rockfall: draw the falling shot as a tumbling rock */
      rock: z.boolean().optional(),
      /** rockfall (and lobs): the particle recipe where it lands */
      landVfx: id.optional(),
      /** rockfall: different `count` / `near` while the owner has this tag (a boss's later phase, `phase_<id>`) */
      more: z.strictObject({ tag: id, count: z.number().min(0).optional(), near: z.number().min(0).optional() }).optional(),
      /** hitbox: how far in front of the owner its centre sits */
      offset: n.optional(),
      /** summon: the character id to call */
      who: id.optional(),
      /** summon: most of its adds alive at once */
      cap: n.optional(),
      /** projectiles: metres a hit germ is dragged toward the owner (germs with poise are not pulled) */
      pull: n.optional(),
      /** projectiles: on its first germ hit the shot sends `split` more arrows out `splitSpread` degrees to each side in turn (the hit germ is not hit again), each doing `splitDamage` x its damage */
      split: n.optional(),
      splitSpread: n.optional(),
      splitDamage: n.optional(),
      pitch: n.optional(),
      volume: n.optional(),
      color: z.string().optional(),
      status: id.optional(),
      /** arc: a key of tuning/arc.json `variants` */
      variant: id.optional(),
      /** who a strike hits: the owner's enemies (default) or everyone alive but the owner (blasts) */
      targets: z.enum(['enemies', 'all']).optional(),
      /** a strike's damage x this when the target is on the player's team (blasts that hurt germs more than you) */
      playerDamageMul: z.number().min(0).optional(),
      onHit: z.array(schema).optional(),
      onExpire: z.array(schema).optional(),
      onGround: z.array(schema).optional(),
      requires: tagList.optional(),
      /** ring: the wave stands this many metres tall (drawn as a wall, and it is the wave you must dash through); 0 = a flat ring on the floor */
      height: n.optional(),
      /** zone: drawn glowing (additive) instead of as a flat puddle (lava) */
      glow: z.boolean().optional(),
      ...stats,
    }),
  ) as z.ZodType<EffectDef>;
  return schema;
}
export const Effect = effectSchema(Num);
export const RankEffect = effectSchema(RankNum);

export const EXIT_ON = ['release', 'landed', 'hitWall', 'hitTarget'] as const;
export const FACE = ['aim', 'move', 'target', 'lock'] as const;

export const State = z.strictObject({
  name: id,
  duration: Num,
  exitOn: z.array(z.enum(EXIT_ON)).optional(),
  steer: Num.optional(),
  gravity: Num.optional(),
  face: z.enum(FACE).optional(),
  interruptible: z.boolean().optional(),
  /** a charge cut short by another action fires this state's effects at once, at the charge reached (a bow looses the arrow); without it an interrupted charge does nothing. Death and errors never fire it. */
  onInterrupt: id.optional(),
  /** the state is skipped unless the owner's tags match (a boss's later-phase slam at the end of a charge) */
  requires: tagList.optional(),
  /** body-animation pose this state plays (a key of tuning/anim.json `poses`); defaults to `states[name]` there */
  anim: id.optional(),
  /** behaviour tags with data; `true` for tags without data */
  tags: z.record(tag, z.unknown()).optional(),
  effects: z.array(Effect).optional(),
});
export type StateDef = z.infer<typeof State>;

export const Skill = z.strictObject({
  id,
  extends: id.optional(),
  tags: tagList.default([]),
  priority: z.number().int().min(0).max(10).default(0),
  cooldown: Num.default(0),
  requires: tagList.optional(),
  states: z.array(State).min(1, 'a skill needs at least one state'),
});
export type SkillDef = z.infer<typeof Skill>;

export const SLOTS = ['jump', 'dash', 'primary', 'secondary', 'special'] as const;
export type SlotName = (typeof SLOTS)[number];

export const Slot = z.strictObject({
  tap: z.array(id).min(1).optional(),
  hold: id.optional(),
  airTap: id.optional(),
  airHold: id.optional(),
  holdTime: z.number().positive().optional(),
  /** with a hold: the tap starts on release (before holdTime) instead of on press, so holding to charge never fires a tap first */
  deferTap: z.boolean().optional(),
  comboGrace: z.number().min(0).optional(),
  /** grounded only: while the button stays down, keep pressing the tap combo */
  repeat: z.boolean().optional(),
});
export type SlotDef = z.infer<typeof Slot>;

export const CHARACTER_STATS = [
  'maxHp', 'moveSpeed', 'accel', 'decel', 'turnBoost', 'airControl', 'turnRate',
  'gravity', 'fallGravityMul', 'coyoteTime', 'size', 'poise', 'knockTime', 'knockScale',
] as const;

/** Parts a model can carry (builders in game/render/Model.ts). Animatable ones are named nodes: tail, cilia_N, tentacle_N, nucleus, pore, bubble_N. */
export const MODEL_PARTS = ['nucleus', 'tail', 'cilia', 'tentacles', 'pore', 'bubbles', 'bumps', 'shell', 'pseudopod'] as const;
const ModelPart = z.strictObject({
  part: z.enum(MODEL_PARTS),
  color: z.string().optional(),
  /** how many (cilia, tentacles, bumps, bubbles, nucleus lobes) */
  count: z.number().int().min(1).max(40).optional(),
  /** thickness / blob size, relative to the body radius */
  size: z.number().positive().optional(),
  /** how far it reaches, relative to the body radius */
  length: z.number().positive().optional(),
  /** where on the body it sits (+Z is the face) */
  at: z.enum(['front', 'back', 'around', 'top', 'inside']).optional(),
});
const ModelBody = z.strictObject({
  /** `lobed` merges `lobes` overlapping blobs into one lumpy body */
  kind: z.enum(['sphere', 'capsule', 'lobed']).default('sphere'),
  /** sphere/lobed: radius multiplier per axis; capsule: [width, _, total length] */
  axes: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).optional(),
  lobes: z.number().int().min(2).max(8).optional(),
  /** seeded vertex noise: no two germs are the same shape */
  noise: z.strictObject({ amount: z.number().min(0), freq: z.number().positive() }).optional(),
  /** `membrane` is the translucent physical look: sheen, clearcoat, fresnel rim */
  material: z
    .strictObject({
      kind: z.enum(['matte', 'membrane']).default('matte'),
      opacity: z.number().min(0.1).max(1).optional(),
      roughness: z.number().min(0).max(1).optional(),
      sheen: z.number().min(0).max(1).optional(),
      clearcoat: z.number().min(0).max(1).optional(),
      rim: z.strictObject({ color: z.string(), power: z.number().positive(), strength: z.number().min(0) }).optional(),
    })
    .optional(),
});

/**
 * A code skeleton for a GLB mesh that has none (game/render/GermRig.ts): the mesh is skinned to a spine chain by position along its
 * length, and appendages (mandibles, a mouth, a tail, tentacles) are built on it. Sizes are fractions of the body's longest side.
 * Rotations are degrees in each bone's own frame (+Z along the chain, +Y up): rx nods, ry swings sideways, rz rolls.
 */
const RigVec = z.tuple([z.number(), z.number(), z.number()]);
const RigColor = z.string().regex(/^#[0-9a-fA-F]{3,8}$/);
/** `[t, rx, ry, rz]`, or `[t, rx, ry, rz, sx, sy, sz]` to scale the bone too */
const RigKey = z.array(z.number()).min(4).max(7);
const RigTrack = z.strictObject({
  /** seconds each bone down a chain trails the one before it (a wave travelling along it) */
  lag: z.number().default(0),
  /** amplitude multiplier per bone down the chain */
  gain: z.number().default(1),
  /** fraction of the clip each further chain of the group (tentacle 0, 1, 2...) is shifted by */
  phase: z.number().default(0),
  /** every odd chain gets ry and rz negated (the right mandible mirrors the left) */
  mirror: z.boolean().default(false),
  keys: z.array(RigKey).min(2),
});
const RigClip = z.strictObject({
  duration: z.number().positive(),
  loop: z.boolean().default(false),
  tracks: z.partialRecord(z.enum(['root', 'spine', 'lobes', 'piece', 'jaw', 'mouth', 'tail', 'tentacles']), RigTrack),
});
const Rig = z.strictObject({
  /** bones in the spine, tail end to head end */
  spine: z.number().int().min(2).max(8).default(4),
  /** the mesh's side lobes (fins) follow a bone of their own: vertices further out than `from` (body lengths from the middle) start to, and past `to` they follow it fully; `pivot` is [y, z] of the joint (default: the middle of those vertices) */
  lobes: z.strictObject({ from: z.number().positive(), to: z.number().positive(), pivot: z.tuple([z.number(), z.number()]).optional() }).optional(),
  /** a heavy piece on the body (a mortar, a shell) that follows a bone of its own: the vertices on the far side of a plane, blended over `feather`, swing about `pivot` (body frame) */
  piece: z
    .strictObject({
      point: RigVec,
      normal: RigVec,
      feather: z.number().positive().default(0.1),
      pivot: RigVec,
    })
    .optional(),
  /** two curved mandibles hinged at the front, `dir` is where each points at rest (x mirrored for the second) */
  jaw: z.strictObject({ length: z.number().positive().default(0.28), width: z.number().positive().default(0.09), dir: RigVec.default([0.5, 0, 1]), color: RigColor.optional() }).optional(),
  /** a dark mouth on the face, in a lip ring; it opens by scale */
  mouth: z.strictObject({ size: z.number().positive().default(0.16), dir: RigVec.default([0, 0.25, 1]), color: RigColor.optional(), lip: RigColor.optional() }).optional(),
  tail: z.strictObject({ bones: z.number().int().min(2).max(8).default(4), length: z.number().positive().default(0.5), width: z.number().positive().default(0.06), dir: RigVec.default([0, 0.15, -1]), color: RigColor.optional() }).optional(),
  /** `count` tentacles fanned over `arc` degrees about the face, `pitch` degrees below (-) or above (+) the horizon */
  tentacles: z
    .strictObject({
      count: z.number().int().min(1).max(10).default(5),
      bones: z.number().int().min(2).max(6).default(3),
      length: z.number().positive().default(0.35),
      width: z.number().positive().default(0.05),
      arc: z.number().default(120),
      pitch: z.number().default(-20),
      color: RigColor.optional(),
    })
    .optional(),
  /** keyframe clips by name: the locomotion ones (`idle`, `move`) and the skill ids (`bite_lunge`, `stagger`, `die`) */
  clips: z.record(z.string(), RigClip).default({}),
});
export type RigDef = z.infer<typeof Rig>;
export type RigClipDef = z.infer<typeof RigClip>;

/** A GLB body (game/render/Model.ts): fitted so its longest side spans the body's diameter, then `scale`d, turned by `yaw` and moved by `offset`. */
const ModelGlb = z.strictObject({
  /** path under the site base, e.g. `models/spitter.glb` */
  file: z.string().regex(/^[\w./-]+\.glb$/, 'a .glb path under public/'),
  /** multiplier on the fitted size */
  scale: z.number().positive().default(1),
  /** degrees about y added to the body's facing (a GLB is expected to face +Z) */
  yaw: z.number().default(0),
  /** multiplies every material's colour (one GLB reused for another germ: a pale model, a warm tint) */
  tint: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
  /** shift of the centre, in body radii: [right, up, forward] */
  offset: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  /** < 1 makes every material translucent (the white cell's membrane) */
  opacity: z.number().min(0.1).max(1).optional(),
  roughness: z.number().min(0).max(1).optional(),
  /** a fresnel glow at the silhouette so the body pops off the floor (same as `body.material.rim`) */
  rim: z.strictObject({ color: z.string(), power: z.number().positive(), strength: z.number().min(0) }).optional(),
  /** the bone a held weapon (weapon `held`) is parented to, e.g. `RightHand`; a file without that bone shows no weapon (its mesh carries one) */
  handBone: z.string().optional(),
  /** tuning/clips.json clip name -> the clip's name in this file, where the file names it differently (`{ "run": "Armature|Run_A" }`) */
  clipNames: z.record(z.string(), z.string()).optional(),
  /** a code skeleton + keyframe clips for this mesh (game/render/GermRig.ts); the mesh is baked to the body frame, so `yaw` is applied to the geometry */
  rig: Rig.optional(),
  /** the wet-jelly look (game/render/GlbMaterial.ts): gloss, rim, fake translucency, a pulsing core. Every colour defaults to the character's `model.color`. */
  material: z
    .strictObject({
      /** 0..1: clearcoat + a view-space specular glint that doesn't depend on where the key light is */
      wet: z.number().min(0).max(1).default(0),
      /** physical sheen (a soft grazing-angle haze) */
      sheen: z.number().min(0).max(1).default(0),
      /** fresnel glow at the silhouette; overrides `glb.rim` */
      rim: z.strictObject({ color: z.string().optional(), power: z.number().positive().default(2.2), strength: z.number().min(0).default(1.2) }).optional(),
      /** fake subsurface: light bleeding through the thin edges and the thick middle */
      translucency: z.strictObject({ color: z.string().optional(), strength: z.number().min(0).default(0.4), power: z.number().positive().default(1.6) }).optional(),
      /** an emissive core seen through the body that pulses (`hz` should match anim.json idle.breath.hz so it breathes with the vertex deform) */
      core: z.strictObject({ color: z.string().optional(), strength: z.number().min(0).default(0.5), sharpness: z.number().positive().default(2.5), hz: z.number().min(0).default(0.55), depth: z.number().min(0).max(1).default(0.45) }).optional(),
    })
    .optional(),
});
export type GlbDef = z.infer<typeof ModelGlb>;

const CharacterModel = z.strictObject({
    shape: z.string(),
    color: z.string(),
    radius: z.number().positive(),
    body: ModelBody.optional(),
    parts: z.array(ModelPart).default([]),
    /** An authored mesh in place of the procedural body + parts (which stay as the fallback if the file doesn't load). */
    glb: ModelGlb.optional(),
    /** the body breathes: scale swings by +-`amount` at `hz` */
    pulse: z.strictObject({ amount: z.number().positive(), hz: z.number().positive(), /** emissive intensity at the top of the pulse (0 at the bottom), in the body colour */ glow: z.number().min(0).optional() }).optional(),
    /** overrides on top of tuning/anim.json, merged key by key (`{ "amount": 0.6, "poses": { "strike": { "stretch": 0.9 } } }`); checked by resolveAnim */
    anim: z.record(z.string(), z.unknown()).optional(),
  });

export const Character = z.strictObject({
  id,
  /** what the HUD calls it (the target bar); the id when missing */
  name: z.string().min(1).optional(),
  extends: id.optional(),
  tags: tagList.default([]),
  team: id,
  input: z.union([
    z.literal('player'),
    z.looseObject({ ai: typeName }).check((ctx) => {
      for (const [k, v] of Object.entries(ctx.value)) {
        if (k !== 'ai' && typeof v !== 'number' && typeof v !== 'string') {
          ctx.issues.push({ code: 'custom', input: v, path: [k], message: 'AI params must be numbers or strings' });
        }
      }
    }),
  ]),
  model: CharacterModel,
  /** other bodies the same character can wear, by name (`?oldknight` puts `oldknight` on the player to compare two models) */
  altModels: z.record(id, CharacterModel).default({}),
  stats: z.strictObject({
    maxHp: z.number().positive(),
    moveSpeed: z.number().min(0),
    ...Object.fromEntries(CHARACTER_STATS.slice(2).map((s) => [s, z.number().optional()])),
  }),
  slots: z.partialRecord(z.enum(SLOTS), Slot).default({}),
  reactions: z.strictObject({ damaged: id.optional(), death: id.optional() }).default({}),
  /** the germ's own voice (sfx names, see tuning/sfx.json): `spawn` when it rises into the room, `hurt` when the player lands a hit that does not kill, `death` instead of the generic `kill` event */
  voice: z.strictObject({ spawn: id.optional(), hurt: id.optional(), death: id.optional() }).default({}),
  dna: z.number().min(0).default(0),
  adaptations: z.array(id).default([]),
  /** Damage multiplier per attacking tag (<1 resists, >1 is a weakness): `{ "swing": 0.2, "proc": 1.5 }`. The strongest match wins. */
  resist: z.record(typeName, z.number().min(0)).default({}),
});
export type CharacterDef = z.infer<typeof Character> & { stats: Record<string, number> };
export type ModelDef = NonNullable<CharacterDef['model']>;

export const EVENTS = [
  'cast', 'hit', 'kill', 'finisher', 'chargeFull', 'jump', 'land', 'dash', 'damaged', 'eat', 'proc', 'stateStart', 'tick',
  // what a spawned effect does on its own, emitted with its tags so a rule can hang a follow-up on it:
  // a lob landed, a projectile / zone ended without a hit, a status was applied, a chain shot hopped to the next germ
  'impact', 'expire', 'apply', 'hop',
] as const;

const Proc = z.strictObject({
  on: z.enum(EVENTS),
  match: tagList.optional(),
  target: tagList.optional(),
  min: z.record(z.string(), RankNum).optional(),
  chance: RankNum.optional(),
  cooldown: RankNum.optional(),
  every: z.number().int().positive().optional(),
  /** where it spawns; `randomEnemy` = on a random living enemy near the player, else a random point around the player */
  at: z.enum(['self', 'target', 'event', 'randomEnemy']).optional(),
  dir: z.enum(['aim', 'facing', 'event', 'nearestEnemy', 'randomEnemy']).optional(),
  /** where a `lob` lands, separate from where it is thrown from (`at`): the hit germ, the event's point, the nearest or a random enemy. Other effects ignore it. */
  to: z.enum(['target', 'event', 'nearestEnemy', 'randomEnemy']).optional(),
  spawn: RankEffect,
});
const Mod = z.strictObject({
  match: tagList,
  add: z.record(z.string(), RankNum).optional(),
  mul: z.record(z.string(), RankNum).optional(),
});
const Rewrite = z.strictObject({
  match: tagList,
  states: z.string().default('all'),
  addTags: z.record(tag, z.unknown()).optional(),
  addEffects: z.array(RankEffect).optional(),
  addSkillTags: tagList.optional(),
});
const Bind = z.strictObject({
  slot: z.enum(SLOTS),
  tap: id.optional(),
  hold: id.optional(),
  airTap: id.optional(),
  airHold: id.optional(),
});
export const Rule = z.union([
  z.strictObject({ proc: Proc }),
  z.strictObject({ mod: Mod }),
  z.strictObject({ rewrite: Rewrite }),
  z.strictObject({ bind: Bind }),
]);
export type RuleDef = z.infer<typeof Rule>;
export type ProcDef = z.infer<typeof Proc>;
export type ModDef = z.infer<typeof Mod>;
export type RewriteDef = z.infer<typeof Rewrite>;
export type BindDef = z.infer<typeof Bind>;

/** The body parts the cell can grow (src/game/render/CellLook.ts has one builder per name). */
export const LOOK_PARTS = ['spikes', 'bumps', 'halo', 'tail', 'orbs', 'glow'] as const;
/** Where on the body a part sits (parts that wrap the whole body ignore it). */
export const LOOK_AT = ['around', 'front', 'back', 'top'] as const;
const perRank = z.union([z.number().positive(), z.array(z.number().positive()).min(1)]);
/** What an adaptation looks like on the cell. `count` and `size` may be per-rank arrays; plain numbers grow by `grow` per extra rank. */
export const Look = z.strictObject({
  part: z.enum(LOOK_PARTS),
  color: z.string().regex(/^#[0-9a-fA-F]{3,6}$/, 'color is #rgb or #rrggbb'),
  count: perRank.optional(),
  size: perRank.optional(),
  at: z.enum(LOOK_AT).optional(),
  grow: z.number().min(0).default(0.5),
});
export type LookDef = z.infer<typeof Look>;
/** One look or a list of them; always a list once loaded. */
const Looks = z.union([Look, z.array(Look).min(1)]).transform((l) => (Array.isArray(l) ? l : [l]));

/** Upgrade rarities, weakest first: they set how likely a trigger fires, how hard its effect hits and what it costs (data/tuning/gen.json `rarities`). */
export const RARITIES = ['common', 'uncommon', 'rare', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];

export const Adaptation = z.strictObject({
  id,
  name: z.string().min(1),
  desc: z.string(),
  kind: z.enum(['proc', 'mod', 'rewrite']),
  /** what it is about ("dash", "projectile", "shockwave"): matched against the DNA eaten so far to weight the offer */
  tags: z.array(typeName).default([]),
  /** 'risky' = it carries a negative effect on the player (`negative` says which) */
  risk: z.enum(['safe', 'risky']).default('safe'),
  /** the price paid for the power: shown on the shop item ("each dash costs 2 HP") */
  negative: z.string().optional(),
  /** set = a shop upgrade: its trigger chance and power come from the rarity table and its level (= rank) has NO cap; maxRank then only sizes per-rank arrays */
  rarity: z.enum(RARITIES).optional(),
  maxRank: z.number().int().min(1).default(1),
  /** false = never in the DNA offer (still grantable from the debug panel and tests). */
  offered: z.boolean().default(true),
  /** tags the player's kit must provide for this to be offered ("swing", "projectile"); empty = fits any weapon */
  needs: Needs,
  /** "you become what you eat": parts the cell grows while this is owned, bigger with rank. */
  look: Looks.optional(),
  rules: z.array(Rule).min(1),
});
export type AdaptationDef = z.infer<typeof Adaptation>;

export const Config = z.strictObject({
  id: z.literal('config'),
  fixedHz: z.number().int().positive().default(60),
  inputBuffer: z.number().min(0).default(0.12),
  /** a proc's chance is x this per proc depth: 0.5 = half at the second hop, a quarter at the third (1 = chains are as likely as the first proc) */
  procScale: z.number().min(0).max(1).default(0.5),
  /** the one guard against a hung tab: at most this many procs fire per frame; the rest wait in a queue for the next frame (none are dropped) */
  procBudget: z.number().int().min(1).default(300),
  /** `at` / `to` / `dir: randomEnemy`: enemies within `range` m of the player are candidates; with none, a random point `pointMin`..`pointMax` m away */
  randomTarget: z.strictObject({
    range: z.number().positive().default(14),
    pointMin: z.number().min(0).default(2),
    pointMax: z.number().positive().default(8),
  }).default({ range: 14, pointMin: 2, pointMax: 8 }),
  /** master volume, 0..1 (N mutes everything) */
  volume: z.number().min(0).max(1).default(0.6),
  /** per-bus volume on top of the master: sound effects, the music loop, the ambient bed (heartbeat + blood flow) */
  sfxVolume: z.number().min(0).max(1).default(1),
  musicVolume: z.number().min(0).max(1).default(0.5),
  ambientVolume: z.number().min(0).max(1).default(0.6),
});
export type ConfigDef = z.infer<typeof Config>;

const V3 = z.tuple([z.number(), z.number(), z.number()]);

const pt = z.strictObject({ x: z.number(), z: z.number() });

/** Axis-aligned block (centre + size) inside a chamber. */
export const Obstacle = z.strictObject({
  x: z.number(),
  z: z.number(),
  w: z.number().positive(),
  d: z.number().positive(),
  h: z.number().positive().default(2.5),
});
export type ObstacleDef = z.infer<typeof Obstacle>;

/** A floor zone that hurts whoever stands in it: `damage` the moment you step in, then every `interval` s. Acid is a pool (damage over time), spikes bite harder and slower. */
export const Hazard = z.strictObject({
  id,
  kind: z.enum(['acid', 'spikes']),
  x: z.number(),
  z: z.number(),
  w: z.number().positive(),
  d: z.number().positive(),
  damage: z.number().positive(),
  interval: z.number().positive().default(0.5),
});
export type HazardDef = z.infer<typeof Hazard>;

/** A breakable cyst: solid until `hp` swings have landed, then it bursts into `loot.dna` DNA orbs. */
export const Chest = z.strictObject({
  id,
  x: z.number(),
  z: z.number(),
  hp: z.number().positive().default(3),
  size: z.number().positive().default(1.4),
  loot: z.strictObject({ dna: z.number().int().positive() }),
});
export type ChestDef = z.infer<typeof Chest>;

/**
 * data/rooms/*.json: a chamber template. The level generator (src/world/level) picks one per chamber (mirroring some), places it on a
 * grid and joins neighbours with corridors. Everything is in metres, relative to the chamber's centre (x right, z down the screen).
 */
export const Room = z.strictObject({
  id,
  kind: z.enum(['combat', 'boss', 'shop']),
  /** playable half extents */
  bounds: z.strictObject({ halfX: z.number().min(6), halfZ: z.number().min(5) }),
  obstacles: z.array(Obstacle).default([]),
  spawns: z.strictObject({
    /** where the player stands when this is the start chamber */
    player: pt,
    /** germ spawn points; a chamber's pack picks from these */
    enemies: z.array(pt).min(1),
    boss: pt.optional(),
  }),
  hazards: z.array(Hazard).max(4).default([]),
  chests: z.array(Chest).max(2).default([]),
});
export type RoomDef = z.infer<typeof Room>;

/** One attack a boss may pick: press `slot` when the target is minRange..maxRange away, then rest `gap` s after it ends. */
export const BossPattern = z.strictObject({
  slot: z.enum(SLOTS),
  weight: z.number().positive().default(1),
  minRange: z.number().min(0).default(0),
  maxRange: z.number().positive(),
  gap: z.number().min(0).default(1),
}).check((ctx) => {
  if (ctx.value.minRange >= ctx.value.maxRange) ctx.issues.push({ code: 'custom', input: ctx.value, path: ['minRange'], message: 'minRange must be below maxRange' });
});
/**
 * A boss phase starts when HP drops below `hpBelow` (a fraction; the first phase is 1). `enter` is a slot pressed once on
 * the change (its skill should out-prioritise attacks and set the `invulnerable` tag for its length). `speedMul` scales moveSpeed.
 */
export const BossPhase = z.strictObject({
  id,
  hpBelow: z.number().gt(0).max(1),
  enter: z.enum(SLOTS).optional(),
  speedMul: z.number().positive().default(1),
  patterns: z.array(BossPattern).min(1),
});
/** data/bosses/*.json: pattern lists and phases for a boss character (`character`, whose input is `{ "ai": "boss", "boss": "<id>" }`). */
export const Boss = z.strictObject({
  id,
  character: id,
  name: z.string().min(1),
  /** seconds the boss stands still after it appears, before its first move (its entrance clip plays) */
  intro: z.number().min(0).default(1),
  phases: z.array(BossPhase).min(1),
}).check((ctx) => {
  const b = ctx.value;
  const fail = (path: (string | number)[], message: string) => ctx.issues.push({ code: 'custom', input: b, path, message });
  b.phases.forEach((p, i) => {
    if (i === 0 && p.hpBelow !== 1) fail(['phases', 0, 'hpBelow'], 'the first phase must start at 1');
    if (i > 0 && p.hpBelow >= b.phases[i - 1]!.hpBelow) fail(['phases', i, 'hpBelow'], 'phase thresholds must fall');
    if (b.phases.findIndex((q) => q.id === p.id) !== i) fail(['phases', i, 'id'], `duplicate phase id "${p.id}"`);
  });
});
export type BossDef = z.infer<typeof Boss>;
export type BossPhaseDef = z.infer<typeof BossPhase>;

export const Arena = z.strictObject({ id: z.literal('arena'), radius: z.number().positive() });

export const Dna = z.strictObject({
  id: z.literal('dna'),
  magnetRadius: z.number().min(0),
  magnetSpeed: z.number().min(0),
  pickupRadius: z.number().min(0),
  /** how many items a shelf (and the free starter pick) holds */
  offer: z.strictObject({
    choices: z.number().int().positive(),
  }),
  /** the Gene Shaper (DNA is a currency): what an upgrade costs, and the reroll */
  shop: z.strictObject({
    prices: z.strictObject({
      /** a fresh upgrade (x the rarity's price) */
      root: z.number().int().min(0),
      /** a level-up: this x the level the player has now */
      levelUp: z.number().int().min(0),
      /** a chain onto an owned upgrade (x the rarity's price) */
      chain: z.number().int().min(0),
    }),
    reroll: z.strictObject({
      /** DNA for the first reroll of a level's stock */
      cost: z.number().int().min(0),
      /** each further reroll costs this much more */
      step: z.number().int().min(0),
    }),
    /** metres from the machine within which E opens it */
    reach: z.number().positive(),
  }),
});

/** data/tuning/level.json: how a run's level is generated and drawn (src/world/level). */
export const Level = z.strictObject({
  id: z.literal('level'),
  /** chambers on the main path before the boss chamber, the start chamber included: [min, max] */
  chambers: z.tuple([z.number().int().min(2), z.number().int().min(2)]),
  /** dead-end side chambers (each holds a cyst): [min, max] */
  branches: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  /** templates (data/rooms) the start and combat chambers are built from, picked at random */
  rooms: z.array(id).min(1),
  bossRoom: id,
  /** the template of the one Gene Shaper room per level, an extra dead end off the main path (absent = no shop) */
  shopRoom: id.optional(),
  wall: z.strictObject({ thickness: z.number().min(0.2).max(2), height: z.number().positive(), frontHeight: z.number().positive() }),
  corridor: z.strictObject({ width: z.number().min(3), length: z.number().min(4) }),
  /** the plugs that close a chamber's corridor mouths while its fight runs */
  door: z.strictObject({
    thickness: z.number().positive(),
    height: z.number().positive(),
    /** the player must be this far inside the chamber before its doors close */
    lockInset: z.number().min(0),
    color: color,
    glow: z.number().min(0),
  }),
  hazard: z.strictObject({
    acid: z.strictObject({ color, opacity: z.number().min(0).max(1) }),
    spikes: z.strictObject({ color, tip: color, glow: z.number().min(0) }),
    /** an airborne cell (higher than this, m) is not touched */
    reach: z.number().positive(),
  }),
  chest: z.strictObject({ color, glow: z.number().min(0), pulseHz: z.number().min(0) }),
});
export type LevelTuning = z.infer<typeof Level>;

/** data/tuning/packs.json: the germ pack each chamber holds (src/game/encounter). Spent from a budget, so the level builds up toward the boss. */
export const Packs = z.strictObject({
  id: z.literal('packs'),
  /** seconds a spawn ring shows on the floor before the germ appears */
  spawnTell: z.number().min(0),
  /** germs appear at least this far from the player when a spawn point allows */
  minDist: z.number().min(0),
  minGerms: z.number().int().min(1),
  maxGerms: z.number().int().min(1),
  /** budget of a pack at the start of the path and just before the boss (linear in between) */
  budget: z.strictObject({ start: z.number().positive(), boss: z.number().positive() }),
  /** a side chamber's pack is this share of the budget at its place on the path */
  branchMul: z.number().positive(),
  /** germ HP multiplier at the boss end of the path (1 at the start) */
  hpMulAtBoss: z.number().min(1),
  /** germ id -> what it costs the budget; `from` = how far along the path (0..1) it first appears */
  pool: z
    .record(id, z.strictObject({ cost: z.number().positive(), weight: z.number().positive(), cap: z.number().int().min(1), from: z.number().min(0).max(1).default(0) }))
    .refine((p) => Object.keys(p).length > 0, 'needs at least one germ'),
});
export type PacksTuning = z.infer<typeof Packs>;

export const Camera = z.strictObject({
  id: z.literal('camera'),
  pitchDeg: z.number().min(0).max(90),
  yawDeg: z.number(),
  distance: z.number().positive(),
  fov: z.number().positive().max(179),
  /** 1/s, exponential follow. */
  followSharpness: z.number().min(0),
  /** World units the view leans toward aim. */
  aimLead: z.number().min(0),
  /** Added to the room half-extents when clamping the view focus (negative keeps the void out of frame). */
  boundsMargin: z.number().optional(),
  /** Camera-side walls near the player fade to `opacity` (1/s `sharpness`). */
  wallFade: z
    .strictObject({ distance: z.number().positive(), opacity: z.number().min(0).max(1), sharpness: z.number().positive() })
    .optional(),
  /** Presentation only (src/game/camera/CameraDirector.ts): omit it for the plain follow camera. */
  feel: z
    .strictObject({
      /** world units the view leans toward where the knight is moving, on top of `aimLead` */
      moveLead: z.number().min(0),
      /** the total lead never exceeds this (world units) */
      maxLead: z.number().min(0),
      /** 1/s: how fast the lead eases */
      leadSharpness: z.number().positive(),
      /** multipliers on the distance: wider in a chamber, widest in the boss chamber; `sharpness` 1/s */
      zoom: z.strictObject({ chamber: z.number().positive(), boss: z.number().positive(), sharpness: z.number().positive() }),
      /** inside a chamber the view drifts this fraction toward its centre (at most `max` world units) */
      roomBias: z.strictObject({ amount: z.number().min(0).max(1), max: z.number().min(0), sharpness: z.number().positive() }),
      /** crossing a chamber threshold multiplies the follow sharpness by `follow` (0..1) for `time` seconds */
      transition: z.strictObject({ time: z.number().min(0), follow: z.number().min(0).max(1) }),
      /** boss intro: distance multiplier while on the boss, pan in/out seconds, minimum hold seconds */
      intro: z.strictObject({ zoom: z.number().positive(), panIn: z.number().positive(), panOut: z.number().positive(), hold: z.number().min(0) }),
      /** kill micro-zoom: fraction of the distance pulled in (clearing a chamber / killing the boss), 1/s decay */
      punch: z.strictObject({ clear: z.number().min(0).max(0.5), boss: z.number().min(0).max(0.5), decay: z.number().positive() }),
    })
    .optional(),
});

/** data/tuning/gen.json: the parts random adaptations are rolled from (src/core/adapt/generate.ts). */
const words = z.array(z.string().min(1)).min(1);
const RarityRow = z.strictObject({ chance: z.number().min(0).max(1), power: z.number().positive(), price: z.number().positive(), weight: z.number().min(0) });
export const Gen = z.strictObject({
  id: z.literal('gen'),
  /** chance a fresh shop item is a hand-made preset (the rest are rolled from the parts below) */
  presetShare: z.number().min(0).max(1),
  /** of the rolled ones: trigger -> effect (the rest are boosts) */
  procShare: z.number().min(0).max(1),
  /** chance a roll carries a negative effect on the player */
  riskyChance: z.number().min(0).max(1),
  /** a roll with a negative effect is this much stronger */
  riskyPower: z.number().min(1),
  /** per rarity: trigger chance at level 1, power multiplier, shop price multiplier, and how often the shop rolls it */
  rarities: z.strictObject({ common: RarityRow, uncommon: RarityRow, rare: RarityRow, legendary: RarityRow }),
  /** each level above 1 adds this much trigger chance (until 100%) */
  levelChance: z.number().min(0),
  /** each level above 1 adds this fraction of the base power */
  levelPower: z.number().min(0),
  /** what a shop slot holds: weights of a fresh upgrade, a level-up of one owned, a chain onto one owned */
  stock: z.strictObject({ fresh: z.number().min(0), level: z.number().min(0), chain: z.number().min(0) }),
  /** negative effects also grow this (an angry glow) */
  riskyLook: Look,
  /** every roll is scaled by a random number in this range */
  roll: z.tuple([z.number().positive(), z.number().positive()]),
  triggers: z.array(z.strictObject({
    id, word: words, text: z.string(), weight: z.number().positive().default(1),
    /** the trigger in the upgrade's name ("Spores · dash") */
    short: z.string().min(1),
    /** tags the player's kit must provide for this trigger to be rolled (see Adaptation.needs) */
    needs: Needs,
    /** how strong a payload is on this trigger (rare triggers hit harder) */
    power: z.number().positive(),
    /** where `at: target` payloads land, for the text: "it" or "you" */
    where: z.string(),
    /** where on the body the payload's part grows ("dash" -> back, "swing" -> front) */
    look: z.strictObject({ at: z.enum(LOOK_AT) }).optional(),
    proc: z.strictObject({
      on: z.enum(EVENTS), match: tagList.optional(), target: tagList.optional(), chance: z.number().min(0).max(1).optional(),
      cooldown: z.number().min(0).optional(), every: z.number().int().positive().optional(), at: z.enum(['self', 'target', 'event']),
    }),
  })).min(1),
  payloads: z.array(z.strictObject({
    id, word: words, text: z.string(), weight: z.number().positive().default(1),
    dir: z.enum(['aim', 'facing', 'event', 'nearestEnemy']).optional(),
    needs: Needs,
    /** extra adaptation tags this payload gives a roll (its spawn type and spawn tags always count) */
    tags: z.array(typeName).default([]),
    /** stats scaled by power x roll x rank */
    scale: z.array(z.enum(EFFECT_STATS)).default(['damage']),
    look: Look,
    spawn: Effect,
  })).min(1),
  boosts: z.array(z.strictObject({
    id, word: words, text: z.string(), weight: z.number().positive().default(1),
    match: tagList, stat: z.string(), op: z.enum(['add', 'mul']), value: z.number(),
    needs: Needs,
    look: Look,
  })).min(1),
  drawbacks: z.array(z.strictObject({
    id, text: z.string(), weight: z.number().positive().default(1),
    /** only on trigger -> effect rolls ("each trigger costs 1 HP") */
    procOnly: z.boolean().default(false),
    needs: Needs,
    /** a rule; the tag "SELF" is replaced by the rolled adaptation's id */
    rule: Rule,
  })).min(1),
});
export type GenDef = z.infer<typeof Gen>;

/** data/tuning/sfx.json: procedural sound presets (src/audio) and which game events play which. */
const hz = z.number().positive();
/** a number, or [from, to] swept exponentially over the layer */
const sweep = z.union([hz, z.tuple([hz, hz])]);
const SfxLayer = z
  .strictObject({
    wave: z.enum(['sine', 'square', 'sawtooth', 'triangle', 'noise']),
    /** Hz; ignored by `noise` */
    freq: sweep.optional(),
    filter: z.strictObject({ type: z.enum(['lowpass', 'highpass', 'bandpass']), freq: sweep, q: z.number().positive().default(1) }).optional(),
    attack: z.number().min(0).default(0.004),
    decay: z.number().positive(),
    gain: z.number().min(0).max(2).default(1),
    /** seconds after the sound starts */
    delay: z.number().min(0).default(0),
  })
  .refine((l) => l.wave === 'noise' || l.freq !== undefined, { message: 'oscillator layers need a freq', path: ['freq'] });
const SfxPreset = z.strictObject({
  layers: z.array(SfxLayer).min(1),
  gain: z.number().min(0).max(2).default(1),
  /** which volume control and voice pool it belongs to */
  bus: z.enum(['sfx', 'music', 'ambient']).default('sfx'),
  /** base pitch multiplier */
  pitch: z.number().positive().default(1),
  /** random volume, +-fraction (default: tuning `volumeJitter`) */
  volumeJitter: z.number().min(0).max(0.9).optional(),
  /** random pitch, +-fraction (default: tuning `jitter`) */
  jitter: z.number().min(0).max(0.5).optional(),
  /** seconds before this sound may play again (a spin hitting five germs is one thwack) */
  cooldown: z.number().min(0).default(0),
  /** repeats within `window` seconds climb `step` semitones each, up to `max` steps */
  chain: z.strictObject({ step: z.number(), window: z.number().positive(), max: z.number().int().positive(), /** presets with the same group climb one shared ladder (a combo's swing and finisher) */ group: id.optional() }).optional(),
});
/** A recorded sound for a preset name (or a name with no preset): played instead of the synth once loaded, the synth stays the fallback. */
const SfxSample = z.strictObject({
  /** files under `sampleBase`; one is picked at random, never the same twice in a row */
  files: z.array(z.string().min(1)).min(1),
  volume: z.number().min(0).max(2).default(1),
  /** random pitch, +-fraction */
  pitchJitter: z.number().min(0).max(0.5).default(0.05),
  /** base playback rate */
  pitch: z.number().positive().default(1),
  /** copies of this sound playing at once; the oldest is cut */
  maxVoices: z.number().int().positive().default(3),
  /** seconds before it may play again */
  cooldown: z.number().min(0).default(0),
  bus: z.enum(['sfx', 'music', 'ambient']).default('sfx'),
  /** while it plays, the music and the ambient bed dip: `music` / `ambient` are the gain they sink to (1 = untouched) */
  duck: z
    .strictObject({
      music: z.number().min(0).max(1).default(1),
      ambient: z.number().min(0).max(1).default(1),
      /** seconds to sink, to stay down, to come back */
      attack: z.number().min(0.01).default(0.06),
      hold: z.number().min(0).default(0.5),
      release: z.number().positive().default(0.7),
    })
    .optional(),
});
export const Sfx = z.strictObject({
  id: z.literal('sfx'),
  /** folder of the sample files, relative to the site root (public/) */
  sampleBase: z.string().default('sfx/'),
  /** preset name -> recorded sound (`play(name)` uses it when loaded, else the preset) */
  samples: z.record(id, SfxSample).default({}),
  /** voices playing at once; the oldest is cut */
  maxVoices: z.number().int().positive(),
  jitter: z.number().min(0).max(0.5),
  /** random volume, +-fraction, so repeats never sound identical */
  volumeJitter: z.number().min(0).max(0.9).default(0.1),
  /** voices playing at once on the other buses */
  busVoices: z.strictObject({ music: z.number().int().positive(), ambient: z.number().int().positive() }).default({ music: 32, ambient: 6 }),
  presets: z.record(id, SfxPreset),
  /** footsteps: a `sfx` sound every `stride` metres a grounded walker covers at `minSpeed`..`maxSpeed` m/s (a dash is not walking) */
  footsteps: z.strictObject({ sfx: id, stride: z.number().positive(), minSpeed: z.number().min(0), maxSpeed: z.number().positive() }).optional(),
  /** town: `pad` plays when you step on an entrance pad, `door` when the gate (start a run) is used */
  town: z.strictObject({ pad: id, door: id }).optional(),
  /** game event -> sound. Events: kill, hurt, playerDeath, pickup, meterFull, cardPick, waveStart, waveClear, resist */
  events: z.record(typeName, z.strictObject({ sfx: id, pitch: z.number().positive().optional(), volume: z.number().min(0).max(2).optional() })),
});
export type SfxTuning = z.infer<typeof Sfx>;
export type SfxPresetDef = z.infer<typeof SfxPreset>;
export type SfxSampleDef = z.infer<typeof SfxSample>;

/** data/tuning/music.json: the music loop and the ambient bed (src/audio/Soundscape.ts). Notes play sfx presets on the `music` bus with pitch = Hz. */
const Note = z.union([z.number().int(), z.array(z.number().int()).min(1), z.null()]);
export const Music = z.strictObject({
  id: z.literal('music'),
  /** tempo at intensity 0 and 1 */
  bpm: z.tuple([z.number().positive(), z.number().positive()]),
  /** the wave at which the music is at full intensity (wave 1 is the quietest) */
  rampWaves: z.number().int().min(2),
  /** intensity moves toward its target by at most this per second */
  smooth: z.number().positive(),
  /** with no germs alive the target drops by this much */
  lull: z.number().min(0).max(1),
  /** a track fades in over this much intensity above its `from` */
  fadeIn: z.number().positive(),
  /** seconds of notes scheduled ahead of the audio clock */
  lookahead: z.number().positive(),
  /** Hz of the key's root note */
  root: z.number().positive(),
  /** semitones above the root: a note is a degree of this (past the end it wraps up an octave) */
  scale: z.array(z.number().int()).min(1),
  /** semitone shift per bar (the loop is as long as this) for tracks that follow it */
  progression: z.array(z.number().int()).min(1),
  tracks: z
    .array(
      z.strictObject({
        name: id,
        preset: id,
        octave: z.number().int().default(0),
        /** 16th notes in a bar: a scale degree, a chord (several), or null for a rest */
        steps: z.array(Note).min(4),
        /** intensity range (0..1) this track plays in */
        from: z.number().min(0).max(1).default(0),
        to: z.number().min(0).max(1).default(1),
        volume: z.number().min(0).max(2).default(1),
        /** false for noise / drums: the preset plays at its own pitch */
        pitched: z.boolean().default(true),
        /** shifts with the progression */
        follow: z.boolean().default(true),
      }),
    )
    .refine((t) => t.every((x) => x.steps.length === t[0]!.steps.length), { message: 'every track needs the same number of steps' }),
  /**
   * Recorded music, crossfaded on the `music` bus. A track plays in the `when` scenes at the gain its `curve` gives for the
   * run's intensity; tracks of one `group` start together on the same tick (stems of one piece stay in step) and a group
   * stops once it has been silent a while, so it starts from its first bar the next time. The synth tracks are the fallback.
   * The ambient bed stays either way.
   */
  loops: z
    .strictObject({
      /** folder under the site root */
      base: z.string().default('music/'),
      tracks: z
        .array(
          z.strictObject({
            name: id,
            file: z.string().min(1),
            volume: z.number().min(0).max(2).default(1),
            /** seconds into the file where the loop begins and ends (mp3 padding leaves a gap at the file's own ends); omitted = the whole file */
            loopStart: z.number().min(0).optional(),
            loopEnd: z.number().positive().optional(),
            /** [intensity, gain] points, linear between them and flat outside; the gain is square-rooted so a crossfade keeps its power */
            curve: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(1),
            /** the scenes it plays in: the town and title card, a run's chambers, the boss chamber */
            when: z.array(z.enum(['town', 'run', 'boss'])).min(1).default(['town', 'run', 'boss']),
            /** plays from this boss phase on (0 = the whole fight; 1 = after the first phase change) */
            phase: z.number().int().min(0).default(0),
            /** loops that start together */
            group: id.default('main'),
            /** seconds to ease this track's gain (default: the set's `ease`); a short one is a lift */
            ease: z.number().positive().optional(),
          }),
        )
        .min(1),
      /** seconds to ease a gain change (the crossfade between scenes) */
      ease: z.number().positive().default(0.8),
      /** seconds to fade out when the run is won or lost, under the sting */
      endEase: z.number().positive().default(0.4),
    })
    .optional(),
  /**
   * The room bed: recorded loops on the `ambient` bus that follow the chamber the player stands in. A `palette` bed plays in every
   * chamber of that tissue palette (data/tuning/dressing.json `palettes`, by depth), a `room` bed in chambers of that type (a
   * tint over the palette's). Beds fade in and out as the player walks from room to room; the town has none.
   */
  beds: z
    .strictObject({
      base: z.string().default('ambient/'),
      tracks: z
        .array(
          z.strictObject({
            name: id,
            file: z.string().min(1),
            volume: z.number().min(0).max(2).default(1),
            palette: id.optional(),
            room: z.enum(['start', 'combat', 'chest', 'antechamber', 'boss']).optional(),
            /** seconds to fade this bed (default: the set's `ease`) */
            ease: z.number().positive().optional(),
          }).refine((t) => (t.palette === undefined) !== (t.room === undefined), { message: 'a bed names either a palette or a room type', path: ['palette'] }),
        )
        .min(1),
      ease: z.number().positive().default(2),
    })
    .optional(),
  /** one-shot stings when the run ends: a sample name (data/tuning/sfx.json `samples`, on the music bus) */
  stings: z.strictObject({ won: id.optional(), dead: id.optional() }).default({}),
  ambient: z.strictObject({
    /** a slow thump under everything */
    heartbeat: z.strictObject({ preset: id, bpm: z.number().positive(), volume: z.number().min(0).max(2) }),
    /** filtered noise swells, like blood flow, started every `every` seconds */
    flow: z.strictObject({ preset: id, every: z.number().positive(), volume: z.number().min(0).max(2) }),
  }),
});
export type MusicTuning = z.infer<typeof Music>;

/** data/tuning/readability.json: what the HUD shows so a fixed camera stays fair (src/game/readability.ts). */
export const Readability = z.strictObject({
  id: z.literal('readability'),
  /** an edge arrow, in the germ's colour, for each germ off screen */
  offscreen: z.strictObject({
    /** px the arrow sits in from the screen edge */
    inset: z.number().min(0),
    /** px */
    size: z.number().positive(),
    opacity: z.number().min(0).max(1),
    /** while that germ is winding up an attack */
    alertColor: color,
    alertPulseHz: z.number().positive(),
  }),
  /** red screen-edge vignette and a heartbeat (sfx event `heartbeat`) below `threshold` of max HP */
  lowHp: z.strictObject({
    /** 0..1 fraction of max HP */
    threshold: z.number().min(0).max(1),
    color,
    /** vignette opacity at 1 HP; it grows from 0 at the threshold */
    maxAlpha: z.number().min(0).max(1),
    /** seconds between beats at the threshold, and at 0 HP */
    beatSlow: z.number().positive(),
    beatFast: z.number().positive(),
    /** how much of the vignette swells on each beat (0 = steady, 1 = it breathes in from nothing); default 0.35 */
    pulse: z.number().min(0).max(1).default(0.35),
  }),
  /** the cell blinks while it carries one of these tags */
  iframes: z.strictObject({
    tags: z.array(z.string()).min(1),
    blinkHz: z.number().positive(),
    /** opacity of the cell in the "off" half of the blink (a fraction of its own): dimmed, never hidden */
    dimOpacity: z.number().min(0.05).max(1),
    /** no blink while the cell also carries one of these (the adapt moment: the new part grows in view) */
    steadyTags: z.array(z.string()).default([]),
  }),
  /** the warm pulse on the cell when it takes a hit; the blink leaves the cell solid while it plays */
  hitFlash: z.strictObject({
    color,
    /** emissive intensity at the first frame; it fades to 0 */
    peak: z.number().positive(),
    duration: z.number().positive(),
    /** the membrane's cyan rim is scaled to this while the flash plays (1 = untouched), so the warm colour isn't washed out */
    rimMul: z.number().min(0).max(1).default(1),
    /** how far the body's base colour is lerped toward `color` at the first frame (0 = off); it eases back with the flash */
    bodyTint: z.number().min(0).max(1).default(0),
    /** the glow starts in this colour (a white snap) and settles into `color` over the first `coreTime` of the flash; absent = plain `color` */
    core: color.optional(),
    /** fraction (0..1) of `duration` the core colour takes to settle */
    coreTime: z.number().min(0.05).max(1).default(0.35),
  }),
  /** a germ's hit flash: its own colour with a white core, so a 3-hit combo never turns every germ the same white */
  germHitFlash: z
    .strictObject({
      /** how far the germ's colour is lerped toward white (0 = its own colour, 1 = pure white) */
      whiteMix: z.number().min(0).max(1),
      /** emissive intensity at the first frame (kept <= 0.5 so the germ stays recognisable) */
      peak: z.number().positive().max(1),
      duration: z.number().positive(),
    })
    .default({ whiteMix: 0.35, peak: 0.5, duration: 0.12 }),
});
export type ReadabilityTuning = z.infer<typeof Readability>;

/** data/tuning/hints.json: one-time tips floated over a germ the first time something happens in a run. */
const HintDef = z.strictObject({
  /** `resisted`: the player's hit met a `resist` multiplier below 1 on a germ. `spawn`: the first time `germ` appears */
  on: z.enum(['resisted', 'spawn']),
  /** for `spawn`: the germ id whose first appearance in a run shows the tip */
  germ: id.optional(),
  text: z.string().min(1),
  /** seconds on screen */
  life: z.number().positive(),
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/),
  /** text size relative to the damage numbers' font (the tip sits at gameplay distance, so smaller is better) */
  size: z.number().positive().default(0.6),
  /** world units above the germ's feet */
  height: z.number().default(2.6),
});
export const Hints = z.strictObject({
  id: z.literal('hints'),
  list: z.record(id, HintDef),
});
export type HintsTuning = z.infer<typeof Hints>;
export type HintDefn = z.infer<typeof HintDef>;

/** data/tuning/deathcard.json: the run summary shown when the run ends, won or lost (src/game/deathCard.ts, src/ui/dom.ts). */
export const DeathCard = z.strictObject({
  id: z.literal('deathcard'),
  /** the headline is the entry with the highest `minAdaptations` the run reached (needs one with 0) */
  titles: z
    .array(z.strictObject({ minAdaptations: z.number().int().min(0), text: z.string().min(1), color, subtitle: z.string() }))
    .min(1)
    .refine((t) => t.some((x) => x.minAdaptations === 0), 'needs a title with minAdaptations 0'),
  /** the headline when the run reached the boss chamber */
  win: z.strictObject({ text: z.string().min(1), color, subtitle: z.string() }),
  /** seconds between reaching the boss chamber (its doors slam) and the summary */
  winDelay: z.number().min(0),
  /** the recap rows under the headline: a label and a value, where {time} {chambers} {total} {kills} {dna} {adaptations} {weapon} are filled in */
  stats: z.array(z.strictObject({ id, label: z.string().min(1), value: z.string().min(1) })),
  adaptationsHeading: z.string(),
  /** shown in the list when the run owned nothing */
  noAdaptations: z.string(),
  /** one row per adaptation: {name} {rank} {max} {pips} */
  row: z.string().min(1),
  /** one row per shop upgrade (it has no cap, so no pips): {name} {rank}; `row` when absent */
  rowLevel: z.string().min(1).optional(),
  /** the ore recap under the adaptations: a heading, a row per resource ({name} {kept} {lost} {total}; the second is used when a death left some behind), and the line when none was picked up */
  oreHeading: z.string(),
  oreRow: z.string().min(1),
  oreRowLost: z.string().min(1),
  noOre: z.string(),
  pipOn: z.string().min(1),
  pipOff: z.string().min(1),
  safeColor: color,
  riskyColor: color,
  /** shown for a risky adaptation's row, after the text */
  riskyTag: z.string(),
  /** the line under the buttons, for the keyboard and for a gamepad (whichever was used last) */
  hintKb: z.string().min(1),
  hintPad: z.string().min(1),
  /** the two buttons under the recap; the town one only shows when the run started from the town */
  retryLabel: z.string().min(1),
  townLabel: z.string().min(1),
  /** seconds the card ignores restart input, so mashing during the death doesn't skip it */
  inputDelay: z.number().min(0),
  turntable: z.strictObject({
    /** px, square */
    size: z.number().int().min(60),
    /** radians per second */
    spin: z.number(),
    /** camera distance in cell radii, and its height above the cell centre in radii */
    distance: z.number().positive(),
    height: z.number(),
    /** the height the camera looks at, in cell radii (a tall model with a sword needs it above the cell centre) */
    focus: z.number(),
    background: color,
    /** the stand's lights: a cool tint keeps the pale knight from reading pink against the red card */
    light: z.strictObject({ sky: color, ground: color, sun: color }),
  }),
});
export type DeathCardTuning = z.infer<typeof DeathCard>;

/**
 * data/tuning/prompts.json: the one-time control prompts of the first run (src/ui/promptModel.ts, src/ui/Tips.ts) and the controls the title card lists.
 * Glyph names are drawn as keys on the keyboard and as pad buttons on a gamepad, following whichever was used last.
 */
const PROMPT_CONDITIONS = ['always', 'fighting', 'hasSpecial', 'nearPad'] as const;
const PROMPT_ACTIONS = ['move', 'primary', 'dash', 'secondary', 'special', 'interact'] as const;
const PromptDef = z.strictObject({
  /** `any`: wherever the player is first */
  scene: z.enum(['any', 'run', 'town']),
  /** every condition must hold (and keep holding for `after` seconds) before the prompt shows */
  when: z.array(z.enum(PROMPT_CONDITIONS)).default(['always']),
  after: z.number().min(0).default(0),
  /** prompts that must have been shown (or done) first, so the tips come one at a time in order */
  requires: z.array(id).default([]),
  /** the input that completes the prompt; doing it early (before the prompt shows) skips it for good */
  done: z.enum(PROMPT_ACTIONS),
  text: z.string().min(1),
  /** glyphs per device; an empty list means the prompt never shows for that device */
  kb: z.array(z.string().min(1)).default([]),
  pad: z.array(z.string().min(1)).default([]),
  /** seconds on screen when ignored; it then counts as shown */
  life: z.number().positive().default(12),
});
export const Prompts = z.strictObject({
  id: z.literal('prompts'),
  /** list order is the order they are tried in */
  list: z.record(id, PromptDef),
  /** the title card's controls panel */
  controls: z.array(z.strictObject({ text: z.string().min(1), kb: z.array(z.string().min(1)), pad: z.array(z.string().min(1)) })),
});
export type PromptsTuning = z.infer<typeof Prompts>;
export type PromptDefn = z.infer<typeof PromptDef>;
export type PromptCondition = (typeof PROMPT_CONDITIONS)[number];
export type PromptAction = (typeof PROMPT_ACTIONS)[number];

/** data/tuning/adapt.json: the beat after a card is picked (src/game/adaptMoment.ts, CellLook.play, Fx.adaptBurst). */
export const Adapt = z.strictObject({
  id: z.literal('adapt'),
  /** real seconds: the world runs at `scale` for `hold`, then eases back to full speed over `recover` */
  slowmo: z.strictObject({ scale: z.number().positive().max(1), hold: z.number().min(0), recover: z.number().min(0) }),
  /** real seconds germs can't hurt the cell (tag `invulnerable`), and the tag that stops its blink meanwhile */
  invulnerable: z.strictObject({ duration: z.number().min(0), tag: z.string().min(1), steadyTag: z.string().min(1) }),
  /** a new part: scale 0 -> 1 with an elastic overshoot (`peak` = the first swing's height, 1.4 = 40% past full size) */
  grow: z.strictObject({ duration: z.number().positive(), peak: z.number().min(1), wobbles: z.number().min(0) }),
  /** a rank-up: the part swells by `scale` and settles */
  pulse: z.strictObject({ duration: z.number().positive(), scale: z.number().min(1) }),
  /** rings on the floor, in the adaptation's colour */
  ring: z.strictObject({
    count: z.number().int().min(0),
    /** seconds between rings */
    stagger: z.number().min(0),
    duration: z.number().positive(),
    /** radius in metres, start and end */
    from: z.number().min(0),
    to: z.number().positive(),
    opacity: z.number().min(0).max(1),
    /** white flash on the body, seconds (0 = none) */
    flash: z.number().min(0),
  }),
  /** risky picks: ring and flash move toward `color` by `mix`, and the sound is `sfx` */
  risky: z.strictObject({ color, mix: z.number().min(0).max(1), sfx: z.string().min(1) }),
  /** the sound event for a safe pick (see sfx.json) */
  sfx: z.string().min(1),
  /** colour when the adaptation has no look */
  fallbackColor: color,
});
export type AdaptTuning = z.infer<typeof Adapt>;

const Spring = z.strictObject({
  /** oscillations per second */
  freq: z.number().positive(),
  /** 0 never settles, 1 settles without overshoot */
  damp: z.number().min(0),
});

/**
 * The vertex deform of a soft body (src/game/render/Jelly.ts): every number is in radii of the body unless it says otherwise.
 * `default` is the full set; a character's entry in `germs` overrides single numbers of it.
 */
export const JellyDef = z.strictObject({
  /** the whole belly swells and relaxes (fraction of the radius), strongest at mid-height */
  breath: z.strictObject({ amount: z.number().min(0), hz: z.number().positive() }),
  /** the top of the body lags and sways about the feet: `amount` radii at the top, `hz`, `wave` = phase delay per height (radians) */
  wobble: z.strictObject({ amount: z.number().min(0), hz: z.number().positive(), wave: z.number().min(0) }),
  move: z.strictObject({
    /** the top trails the velocity by this many radii at full speed */
    drag: z.number().min(0),
    /** it stretches along the motion by this fraction at full speed (the sides give a half of it) */
    stretch: z.number().min(0),
    /** how quickly the trail follows the velocity */
    spring: Spring,
  }),
  /** an attack wind-up (`build` pose): swells over the state's progress, then shivers; the same clock as the floor wedge */
  tell: z.strictObject({
    swell: z.number().min(0),
    shiver: z.strictObject({ amount: z.number().min(0), hz: z.number().positive(), freq: z.number().positive() }),
    /** the shiver builds from this share of the wind-up */
    from: z.number().min(0).max(1),
  }),
  /** a hit: `shear` shoves the body along the blow, `squish` flattens it along the blow and bulges the sides (both x the hurt spring) */
  hit: z.strictObject({ shear: z.number().min(0), squish: z.number().min(0) }),
  /** thin parts (far from the axis) wave about: `from`..`to` is the share of the body's reach where it fades in */
  sway: z.strictObject({
    amount: z.number().min(0),
    hz: z.number().positive(),
    from: z.number().min(0).max(1),
    to: z.number().positive().max(1.5),
    /** waves around the body */
    around: z.number().min(0),
    /** moving speeds it up */
    moveBoost: z.number().min(0),
  }),
});
export type JellyTuning = z.infer<typeof JellyDef>;

/** One body pose, drawn on top of everything else. Springs chase it, so entering and leaving it overshoots. */
export const AnimPose = z.strictObject({
  /** along the facing: > 0 long and thin (a strike), < 0 short and wide (a squash back). Volume is kept. */
  stretch: z.number().default(0),
  /** height only: > 0 taller, < 0 flatter (the sides give way) */
  lift: z.number().default(0),
  /** the body moves along its facing, in radii (negative pulls back) */
  shift: z.number().default(0),
  /** uniform growth: 0.4 = 40% bigger */
  scale: z.number().default(0),
  /** rocking amplitude (radians) at the pose's full strength */
  tremble: z.number().min(0).default(0),
  /** reach the pose over the whole state instead of at once (wind-ups) */
  build: z.boolean().default(false),
  /** how fast the springs chase this pose (defaults to `pose.spring`) */
  spring: Spring.optional(),
});
export type AnimPoseDef = z.infer<typeof AnimPose>;

const AnimNode = z.strictObject({
  /** `sine` rotates about `axis`, `drift` wanders the node's position, `pulse` swells it */
  kind: z.enum(['sine', 'drift', 'pulse']),
  axis: z.enum(['x', 'y', 'z']).default('y'),
  /** radians (sine), radii (drift) or scale (pulse) */
  amount: z.number(),
  hz: z.number().positive(),
  /** phase added per node of the same kind (`cilia_0`, `cilia_1`...), so they wave instead of nodding together */
  phaseStep: z.number().default(0),
  /** moving speeds the wiggle up: hz and amount grow by this much at full speed */
  moveBoost: z.number().min(0).default(0),
});

/** data/tuning/anim.json: how every body moves (src/game/render/Animator.ts). A character's `model.anim` overrides it. */
export const Anim = z.strictObject({
  id: z.literal('anim'),
  /** every deviation from the rest pose is scaled by this (a heavy germ moves less) */
  amount: z.number().min(0).default(1),
  /** false: the body's root is never leaned, squashed or shifted (a GLB whose skeletal clips carry the motion); node wiggles still run */
  procedural: z.boolean().default(true),
  idle: z.strictObject({
    /** height breathing, fraction of height */
    breath: z.strictObject({ amount: z.number().min(0), hz: z.number().positive() }),
    /** the membrane quivering: width and depth swell out of phase */
    wobble: z.strictObject({ amount: z.number().min(0), hz: z.number().positive() }),
  }),
  move: z.strictObject({
    /** tilt into the velocity, radians at full speed */
    lean: z.strictObject({ angle: z.number().min(0), spring: Spring }),
    /** hop per step, in radii; `hz` steps per second at full speed */
    bob: z.strictObject({ amount: z.number().min(0), hz: z.number().positive() }),
    /** squash on starting, stretch on stopping: speed change (fraction of move speed) x `kick` becomes a velocity on the squash spring */
    squash: z.strictObject({ kick: z.number().min(0), spring: Spring }),
    air: z.strictObject({
      /** height stretch per m/s of vertical speed, up to `max` */
      stretch: z.number().min(0),
      max: z.number().min(0),
      /** crouch on take-off; landing squash scales with the fall speed (1 at `landSpeed` m/s) */
      jumpKick: z.number().min(0),
      landKick: z.number().min(0),
      landSpeed: z.number().positive(),
    }),
  }),
  /** the default springs chasing a pose */
  pose: z.strictObject({ spring: Spring }),
  /** a hit: the body jiggles, kicked along the hit */
  hurt: z.strictObject({ kick: z.number().min(0), spring: Spring, tilt: z.number().min(0) }),
  /** skill state name -> pose name (a state's own `anim` wins). Unlisted states settle to rest. */
  states: z.record(z.string(), z.string()),
  poses: z.record(z.string(), AnimPose),
  /** wiggle for the named nodes of a body: `tail`, `cilia_0`, `cilia_1`, `tentacle_0`, `nucleus` */
  nodes: z.record(z.string(), AnimNode),
  /** the soft-body vertex deform, for the characters named in `germs` (character id -> overrides of `default`, number by number) */
  jelly: z.strictObject({ default: JellyDef, germs: z.record(z.string(), z.record(z.string(), z.unknown())) }),
});
export type AnimTuning = z.infer<typeof Anim>;

/** One entry of tuning/clips.json: the skeletal clip a state of the body plays. */
const ClipEntry = z.strictObject({
  /** the clip's name (see `clipNames` on a GLB); defaults to the entry's own key */
  clip: z.string().optional(),
  /** loops while the state lasts (idle, run); otherwise it plays once */
  loop: z.boolean().default(false),
  /** the clip stays on its last frame after its skill ends, until the body is revived (die) */
  hold: z.boolean().default(false),
  /** squeeze or stretch the clip so it lasts as long as the skill (every state's duration added up) */
  fit: z.boolean().default(false),
  /** seconds into the clip where it starts: skips a wind-up the skill already has, so the clip's strike lands in the skill's strike */
  start: z.number().min(0).default(0),
  /** playback speed on top of `fit` */
  speed: z.number().positive().default(1),
  /** crossfade into this clip, seconds (default: the tuning's `fade`) */
  fade: z.number().min(0).optional(),
  /** a skill's entry only: the clip is for the skill from this state on, and `fit` and the hit are counted from it (a charged attack's release; the hold before it is an entry keyed `skill:state`) */
  from: z.string().optional(),
  /** a clip of upper-body tracks only: `cue` lays it over the clip playing (the weapon switch), the legs keep running under it */
  overlay: z.boolean().default(false),
});
export type ClipEntryDef = z.infer<typeof ClipEntry>;

/**
 * Where a clip's moments are, in the clip's own seconds, for one GLB file (a property of the animation, so it lives next to the
 * entries, keyed by `glb.file`): the clip is played from `start`, its strike lands on the skill's hit time, and it stops at `end`.
 * Anything left out falls back to the clip's entry in `states`.
 */
const ClipTiming = z.strictObject({
  start: z.number().min(0).optional(),
  /** the frame the blow connects; ClipPlayer lines it up with the skill's `swing` effect (the start of the state that has it) */
  hit: z.number().min(0).optional(),
  /** trims the clip: it freezes here (the rest of the file's clip is a recovery the skill does not have time for) */
  end: z.number().positive().optional(),
  speed: z.number().positive().optional(),
  /** the clip has root motion (the hips travel across the floor, e.g. a run or a lunge): pin the hips' floor position to the clip's first frame so the body stays under its actor, which the game moves */
  inPlace: z.boolean().optional(),
});
export type ClipTimingDef = z.infer<typeof ClipTiming>;

/**
 * data/tuning/clips.json: which skeletal clip a body plays (src/game/render/ClipPlayer.ts), for GLBs that carry clips.
 * Keys of `states` are skill ids (`swing_1`, `dash`, `hurt`, `die`) or the reserved locomotion names `idle`, `run`, `air`.
 * A GLB without a clip for a key keeps the procedural pose (tuning/anim.json), which always runs on top.
 */
export const Clips = z.strictObject({
  id: z.literal('clips'),
  /** default crossfade, seconds */
  fade: z.number().min(0),
  /** `run` plays above this fraction of the body's move speed */
  runAbove: z.number().min(0),
  /** `run` plays faster with speed: its time scale follows the speed (fraction of move speed), clamped to this range */
  runSpeed: z.tuple([z.number().positive(), z.number().positive()]),
  states: z.record(z.string(), ClipEntry),
  /** `glb.file` -> clip key -> timing, over `states` (a second knight file has other clips) */
  files: z.record(z.string(), z.record(z.string(), ClipTiming)).default({}),
});
export type ClipsTuning = z.infer<typeof Clips>;

/** data/tuning/scene.json: renderer, lights, post-processing and the look of the world (src/game/render/Environment.ts). */
export const Scene = z.strictObject({
  id: z.literal('scene'),
  renderer: z.strictObject({
    /** tone-mapping exposure (ACES) */
    exposure: z.number().positive(),
    /** shadow map size in pixels, set at boot */
    shadowMap: z.number().int().min(256).max(4096),
    /** how many germs cast a shadow (the nearest to the player; the player and a boss always do): each caster is drawn twice */
    shadowActors: z.number().int().min(0).default(8),
  }),
  /** the body-coloured fog, also the clear colour */
  fog: z.strictObject({ color, near: z.number().min(0), far: z.number().positive() }),
  lights: z.strictObject({
    /** warm key from above, casts the soft shadows */
    key: z.strictObject({ color, intensity: z.number().min(0), position: z.tuple([z.number(), z.number(), z.number()]), shadowRadius: z.number().min(0), shadowBias: z.number() }),
    /** cool-pink sky over a deep red ground */
    hemi: z.strictObject({ sky: color, ground: color, intensity: z.number().min(0) }),
    /** from behind the cells (opposite the camera) so they pop off the floor */
    rim: z.strictObject({ color, intensity: z.number().min(0), position: z.tuple([z.number(), z.number(), z.number()]) }),
    /** a second, differently coloured light from the other back corner: two-colour edge light on every actor */
    back: z.strictObject({ color, intensity: z.number().min(0), position: z.tuple([z.number(), z.number(), z.number()]) }),
  }),
  post: z.strictObject({
    bloom: z.strictObject({
      strength: z.number().min(0),
      radius: z.number().min(0).max(1),
      /** only pixels brighter than this glow (linear, before tone mapping) */
      threshold: z.number().min(0),
    }),
    /** the corners fade toward `color` (a deep tint, not black) */
    vignette: z.strictObject({ strength: z.number().min(0).max(1), softness: z.number().min(0.01).max(2), color }),
    /** colour grade after tone mapping: shadows and highlights are pushed toward a tint, then contrast and saturation */
    grade: z.strictObject({
      saturation: z.number().min(0),
      contrast: z.number().min(0),
      shadows: color,
      highlights: color,
      /** 0..1: how hard the tints bite */
      tint: z.number().min(0).max(1),
    }),
  }),
  /** the soft dark pool under every actor and along the wall feet (fake ambient occlusion) */
  contact: z.strictObject({
    opacity: z.number().min(0).max(1),
    /** blob diameter as a multiple of the body diameter */
    size: z.number().positive(),
    /** darkness of the strip at the base of the walls */
    wallAo: z.number().min(0).max(1),
  }),
  /** branching capillaries painted on the floor and glowing in the walls */
  veins: z.strictObject({
    seed: z.number().int(),
    /** vessels per texture (floor: whole room; each wall face gets its own) */
    trunks: z.number().int().min(0).max(80),
    depth: z.number().int().min(0).max(4),
    width: z.number().positive(),
    floorColor: color,
    floorCore: color,
    floorOpacity: z.number().min(0).max(1),
    wallColor: color,
    wallCore: color,
    /** the ground the wall's vessels are drawn on (default a dark red) */
    wallBase: color.optional(),
    /** emissive strength of the wall veins; 0 keeps the plain wall glow */
    wallGlow: z.number().min(0),
    pulseHz: z.number().min(0),
    /** 0..1 of the glow that breathes */
    pulseDepth: z.number().min(0).max(1),
  }),
  /** floating dust and big soft out-of-focus blobs that drift between the camera and the fight */
  motes: z.strictObject({
    dust: z.number().int().min(0).max(600),
    bokeh: z.number().int().min(0).max(100),
    color,
    bokehColor: color,
    dustSize: z.number().positive(),
    bokehSize: z.number().positive(),
    dustOpacity: z.number().min(0).max(1),
    bokehOpacity: z.number().min(0).max(1),
    /** metres from the player the cloud reaches (it wraps, so it follows) */
    radius: z.number().positive(),
    maxHeight: z.number().positive(),
    /** metres per second */
    drift: z.number().min(0),
  }),
  /** procedural tissue: voronoi cells, soft red/pink, a slight normal map; one tile repeats over the whole floor */
  floor: z.strictObject({
    seed: z.number().int(),
    /** texture size in pixels (power of two) */
    resolution: z.number().int().min(64).max(2048),
    /** voronoi cells per tile side */
    cells: z.number().int().min(2).max(64),
    /** metres per tile side */
    tileSize: z.number().positive(),
    cellColor: color,
    edgeColor: color,
    /** 0..1: how much each cell's colour varies */
    variation: z.number().min(0).max(1),
    /** width of the dark seam between cells, 0..1 of a cell */
    seam: z.number().min(0).max(1),
    normalStrength: z.number().min(0),
    roughness: z.number().min(0).max(1),
    /** the outside of the arena is this much darker (multiplier) */
    outsideDim: z.number().min(0).max(1),
    /** optional painted tile (public/ path) used instead of the procedural cells; `?lowfx`, a load failure or no entry keep the procedural floor */
    texture: z
      .strictObject({
        url: z.string(),
        /** tiles across the room's width */
        repeat: z.number().positive(),
        /** colour multiplier on the texture (white = as painted; darker cuts brightness) */
        tint: color,
        roughness: z.number().min(0).max(1).optional(),
      })
      .optional(),
  }),
  /** boxes (pillars, steps, walls) between the camera and the player fade so the knight is never hidden */
  occlusion: z.strictObject({
    opacity: z.number().min(0).max(1),
    /** metres: how thick the camera-to-player sight line is */
    radius: z.number().min(0),
    /** 1/s fade speed */
    sharpness: z.number().positive(),
    /** heights on the player (metres above the feet) the sight line aims at: feet, chest, head */
    heights: z.array(z.number()).min(1),
  }),
  /** the wall ring: lumpy flesh instead of a grey box */
  wall: z.strictObject({
    color,
    emissive: color,
    emissiveIntensity: z.number().min(0),
    roughness: z.number().min(0).max(1),
    /** how far the surface bulges, metres */
    lumpiness: z.number().min(0),
    /** how many lumps along a metre */
    lumpFrequency: z.number().positive(),
    /** a glowing rim light along the base of the wall */
    rimColor: color,
    rimOpacity: z.number().min(0).max(1),
  }),
  /** instanced red blood cells and specks drifting outside the arena */
  life: z.strictObject({
    cells: z.number().int().min(0).max(1000),
    specks: z.number().int().min(0).max(2000),
    color,
    speckColor: color,
    /** the ring they live in: metres from the arena centre */
    innerRadius: z.number().min(0),
    outerRadius: z.number().positive(),
    minHeight: z.number(),
    maxHeight: z.number(),
    size: z.tuple([z.number().positive(), z.number().positive()]),
    /** metres per second, drift direction in degrees */
    speed: z.number().min(0),
    directionDeg: z.number(),
    /** tumbling, radians per second */
    spin: z.number().min(0),
  }),
  /** the mood of a place: a warm pool of light around the player, a wet sheen, ambient cells and bubbles, and moods like the boss chamber */
  atmosphere: z.strictObject({
    /** the lit pool: floor, walls and props darken beyond `radius` (over `softness` metres) to `edgeDark` x, and warm by `warm` x `warmGain` near the player */
    pool: z.strictObject({ radius: z.number().min(0), softness: z.number().positive(), edgeDark: z.number().min(0).max(1), warm: color, warmGain: z.number().min(0) }),
    /** clearcoat on the tissue (the glint of a wet surface) and how much the floor undulates under it */
    wet: z.strictObject({
      floorCoat: z.number().min(0).max(1),
      floorCoatRoughness: z.number().min(0).max(1),
      wallCoat: z.number().min(0).max(1),
      wallCoatRoughness: z.number().min(0).max(1),
      /** strength of the soft undulation that breaks the sheen up */
      undulation: z.number().min(0),
      /** metres per tile of the undulation */
      tile: z.number().positive(),
    }),
    /** red blood cells tumbling through the air above the fight (instanced; they shrink away on the camera side) */
    drift: z.strictObject({
      count: z.number().int().min(0).max(200),
      color,
      size: z.tuple([z.number().positive(), z.number().positive()]),
      minHeight: z.number(),
      maxHeight: z.number(),
      /** metres per second along the current, whose heading is in degrees */
      speed: z.number().min(0),
      directionDeg: z.number(),
      /** metres from the player the cloud reaches (it wraps, so it follows) */
      radius: z.number().positive(),
    }),
    /** bubbles rising from the tissue */
    bubbles: z.strictObject({
      count: z.number().int().min(0).max(300),
      color,
      opacity: z.number().min(0).max(1),
      size: z.tuple([z.number().positive(), z.number().positive()]),
      /** metres per second */
      rise: z.number().min(0),
      maxHeight: z.number().positive(),
      radius: z.number().positive(),
    }),
    /** the other things that drift where the red cells do, by a region's `floaters` (data/meta/incursions); same size, count and motion as the cells */
    floaters: z.strictObject({
      /** air bubbles: a glass sphere, near clear in the middle, a bright rim and a small glint */
      bubbles: z.strictObject({ color, opacity: z.number().min(0).max(1), rim: z.number().min(0), glint: z.number().min(0) }),
      /** electric clouds: soft puffs of light that flicker and crackle; `flicker` is how fast, `depth` how far the glow dips (0..1) */
      clouds: z.strictObject({ color, opacity: z.number().min(0).max(1), flicker: z.number().min(0), depth: z.number().min(0).max(1) }),
    }),
    /** how long a mood takes to settle in, seconds */
    fade: z.number().positive(),
    /** looks a place can lean into, by chamber kind (`boss`); each entry is where the plain scene numbers end up */
    moods: z.record(
      z.string(),
      z.strictObject({
        fog: z.strictObject({ color, near: z.number().positive(), far: z.number().positive() }),
        /** multipliers on the key and hemisphere light */
        keyScale: z.number().min(0),
        hemiScale: z.number().min(0),
        /** the rim light (a hot one for the boss) and its multiplier */
        rim: z.strictObject({ color, scale: z.number().min(0) }),
        pool: z.strictObject({ radius: z.number().min(0), edgeDark: z.number().min(0).max(1) }),
        /** the glowing strip along the foot of the walls */
        wallRim: z.strictObject({ color, opacity: z.number().min(0).max(1) }),
        /** multiplier on the wall vein glow */
        glowScale: z.number().min(0),
        vignette: z.number().min(0).max(1),
      }),
    ),
  }),
});
export type SceneTuning = z.infer<typeof Scene>;

/** data/tuning/style.json: the look behind `?style=NAME` (src/game/render/StyleLook.ts). Each style is a post pass over the lit scene plus a few scene.json overrides. */
export const StyleLook = z.strictObject({
  /** the shading collapses to these tones: `thresholds` (linear luminance, ascending) split it, `levels` (one more than thresholds) are the brightness each band gets;
   * `keep` (0..1) lets the lit brightness show through the band (0 = flat bands, so dark and light parts of one band look alike); `shade` multiplies the lowest band (the cool shadow tone); under luminance `black` a colour fades to black (ink and dark details stay dark) */
  ramp: z.strictObject({ thresholds: z.array(z.number().min(0)).min(1).max(3), levels: z.array(z.number().min(0)).min(2).max(4), soften: z.number().min(0).max(0.3), keep: z.number().min(0).max(1), shade: color, black: z.number().min(0).max(0.5) }),
  /** colour pulled toward the nearest palette colour (0 = as lit, 1 = snapped), then saturated */
  palette: z.strictObject({ colors: z.array(color).min(1).max(12), pull: z.number().min(0).max(1), saturation: z.number().min(0) }),
  /** ink lines: `px` thick; a line where the depth jumps by more than `depth` (fraction of the distance) or the hue changes by more than `hue`; `skip` lists GLBs (file name without .glb) that carry their own ink and get no line (skipInk) */
  outline: z.strictObject({ px: z.number().min(0).max(6), color, depth: z.number().min(0), hue: z.number().min(0), strength: z.number().min(0).max(1), skip: z.array(z.string()) }),
  /** dots in the darkest band: `size` px cells at `angleDeg`, `strength` = how dark a dot gets (0 = none) */
  halftone: z.strictObject({ size: z.number().positive(), angleDeg: z.number(), strength: z.number().min(0).max(1) }),
  /** replaces these scene.json numbers while the style is on */
  scene: z.strictObject({
    exposure: z.number().positive(),
    fog: z.strictObject({ color, near: z.number().min(0), far: z.number().positive() }),
    hemi: z.strictObject({ sky: color, ground: color, intensity: z.number().min(0) }),
    key: z.strictObject({ color, intensity: z.number().min(0) }),
    rim: z.number().min(0),
    back: z.number().min(0),
    /** `texture` false = the procedural cells in `cellColor`/`edgeColor` instead of the painted flesh texture (tinted `tint` when kept); `variation` = how much each cell's shade differs, `normal` = the bumpiness */
    floor: z.strictObject({ cellColor: color, edgeColor: color, tint: color, texture: z.boolean(), variation: z.number().min(0), normal: z.number().min(0), seam: z.number().min(0), outsideDim: z.number().min(0).max(1) }),
    /** the veins painted on the floor (opacity) and glowing in the walls (glow) */
    veins: z.strictObject({ floorColor: color, floorCore: color, floorOpacity: z.number().min(0).max(1), wallColor: color, wallCore: color, wallBase: color, wallGlow: z.number().min(0), trunks: z.number().int().min(0).max(80) }),
    wall: z.strictObject({ color, emissive: color, emissiveIntensity: z.number().min(0) }),
    /** the wet clearcoat on floor and walls (0 = matte, as drawn) */
    wet: z.strictObject({ floor: z.number().min(0), wall: z.number().min(0) }),
    /** a room type (boss chamber, antechamber...) never lights below this share of the key and fill light: the style stays bright everywhere */
    moodMin: z.number().min(0).max(1),
    /** true = no drifting cells, bubbles, motes or far life: the room is as drawn, with nothing floating in it */
    calm: z.boolean(),
  }),
});
export const Style = z.strictObject({ id: z.literal('style'), b1: StyleLook });
export type StyleTuning = z.infer<typeof Style>;
export type StyleLookTuning = z.infer<typeof StyleLook>;

/** data/tuning/hud.json: fonts, palette and the per-tag icon/colour of the pick cards (src/ui/theme.ts, src/ui/dom.ts). */
export const Hud = z.strictObject({
  id: z.literal('hud'),
  /** CSS font stacks (system fonts only, nothing to download) */
  fonts: z.strictObject({ body: z.string().min(1), display: z.string().min(1) }),
  palette: z.strictObject({
    panel: color,
    panelEdge: color,
    text: color,
    dim: color,
    accent: color,
    danger: color,
    dna: color,
    dnaDeep: color,
    hp: color,
    hpDeep: color,
    hpTrail: color,
    gold: color,
  }),
  /** the card shows the first of these an adaptation has, in this order; `kinds` is the fallback by adaptation kind */
  tags: z.array(z.strictObject({ tag: z.string().min(1), icon: z.string().min(1), color, label: z.string().min(1) })),
  kinds: z.record(z.string(), z.strictObject({ icon: z.string().min(1), color, label: z.string().min(1) })),
  risky: z.strictObject({ icon: z.string().min(1), color, label: z.string().min(1) }),
  /** the pick cards slide in one after the other */
  cardStagger: z.number().min(0),
  /** seconds a hit's white trail takes to catch up on the HP bar */
  hpTrail: z.number().min(0),
});
export type HudTuning = z.infer<typeof Hud>;

/** data/tuning/trails.json: glowing tails behind projectiles and DNA, and the pop when DNA lands (src/game/render/Trails.ts). */
const TrailLook = z.strictObject({
  /** seconds a point of the tail lasts; the tail tapers to nothing over it */
  life: z.number().positive(),
  /** tail width at the head, in world units (projectiles: x the shot's size) */
  width: z.number().positive(),
  /** 0..1 at the head */
  opacity: z.number().min(0).max(1),
});
export const Trails = z.strictObject({
  id: z.literal('trails'),
  /** a shot's tail is in the shot's own colour */
  projectile: TrailLook.extend({ fallbackColor: color }),
  /** DNA tail while it magnets toward the cell (in the drop's germ colour; `color` when it has none) */
  dna: TrailLook.extend({ color }),
  /** the drop itself: a glowing orb with two beads circling it, tinted by the germ it came from */
  orb: z.strictObject({
    radius: z.number().positive(),
    /** halo sprite size (world units) and strength */
    glow: z.number().positive(),
    glowOpacity: z.number().min(0).max(1),
    /** 0..1 blend of the germ colour toward white for the core */
    brighten: z.number().min(0).max(1),
    /** circling beads: orbit radius, size, half-height apart; 0 radius = none */
    bead: z.strictObject({ orbit: z.number().min(0), size: z.number().positive(), rise: z.number().min(0) }),
    bobAmp: z.number().min(0),
    bobHz: z.number().min(0),
    /** radians per second */
    spin: z.number(),
    /** colour when the drop has no germ colour */
    color,
  }),
  /** the pop where DNA lands on the cell, and the meter flash that goes with it */
  land: z.strictObject({
    color,
    /** the ring grows to this radius */
    radius: z.number().positive(),
    time: z.number().positive(),
    opacity: z.number().min(0).max(1),
    /** meter flash (HUD): how long, and how much the bar swells */
    meterTime: z.number().positive(),
    meterScale: z.number().min(1),
  }),
});
export type TrailsTuning = z.infer<typeof Trails>;

/** data/tuning/smear.json: the curved sweep a swing leaves on the floor (src/game/render/Smear.ts). Styles are keyed by a skill's `vfx` name. */
const SmearLook = z.strictObject({
  /** seconds the whole smear lasts */
  life: z.number().positive(),
  /** seconds the bright head takes to cross the arc */
  sweep: z.number().positive(),
  /** how much of the arc the glowing tail trails behind the head (0..1) */
  tail: z.number().positive().max(2),
  /** inner edge as a share of the radius: the smear is a band, not a pie slice */
  inner: z.number().min(0).max(0.95),
  /** the inner edge's brightness against the outer edge (0..1) */
  innerDim: z.number().min(0).max(1),
  /** brightness at the head; above 1 reads hot under bloom */
  peak: z.number().positive(),
  /** height above the floor */
  lift: z.number().min(0),
  /** arc steps: more is smoother */
  segments: z.number().int().min(4).max(64),
});
export const Smear = z.strictObject({
  id: z.literal('smear'),
  base: SmearLook,
  styles: z.record(
    z.string(),
    SmearLook.partial().extend({
      /** 1 sweeps from the right of the facing to the left, -1 the other way */
      dir: z.union([z.literal(1), z.literal(-1)]).optional(),
      /** the head blends toward this colour (the hot leading edge) */
      hot: color.optional(),
    }),
  ),
});
export type SmearTuning = z.infer<typeof Smear>;

/** data/tuning/killpop.json: the flash a kill leaves at the death spot (src/game/render/Fx.ts, vfx 'kill_pop'). Sizes scale with the body, so a brute pops bigger than a chaser. */
export const KillPop = z.strictObject({
  id: z.literal('killpop'),
  /** the white ring that spreads over the floor */
  ring: z.strictObject({ color, radiusPerSize: z.number().positive(), time: z.number().positive(), opacity: z.number().min(0).max(1) }),
  /** the hot disc at the centre */
  flash: z.strictObject({ radiusPerSize: z.number().positive(), time: z.number().positive(), opacity: z.number().min(0).max(1) }),
  /** one shared point light (none on ?lowfx), moved to the latest kill */
  light: z.strictObject({ color, intensity: z.number().min(0), distance: z.number().positive(), height: z.number().min(0), time: z.number().positive() }),
});
export type KillPopTuning = z.infer<typeof KillPop>;

/**
 * data/tuning/hitfeel.json: how hard a hit reads. A hit's weight is its damage over `ref`, clamped to `min`..`max`, times `killMul`
 * when it kills. Weight scales the `hitstop` and `shake` an `onHit` list asks for (so a skill's written numbers are for a hit of
 * `ref` damage) and the squash the body takes (src/game/combat/hitWeight.ts).
 */
export const HitFeel = z.strictObject({
  id: z.literal('hitfeel'),
  weight: z.strictObject({ ref: z.number().positive(), min: z.number().positive(), max: z.number().positive(), killMul: z.number().min(1) }),
  /** longest hitstop (s) and strongest shake (world units) weight may ask for */
  caps: z.strictObject({ hitstop: z.number().positive(), shake: z.number().positive() }),
  /** body squash on a hit at weight 1, its ceiling and how long it lasts (s) */
  squash: z.strictObject({ amount: z.number().min(0), max: z.number().min(0), time: z.number().positive() }),
  /** when the player is the one hit: a short freeze of the cell (s at weight 1, under `caps.hitstop`) and a red flash at the screen edge */
  player: z
    .strictObject({
      hitstop: z.number().min(0),
      edge: z.strictObject({ color, peak: z.number().min(0).max(1), time: z.number().positive() }),
    })
    .default({ hitstop: 0.05, edge: { color: '#ff2038', peak: 0.7, time: 0.35 } }),
});
export type HitFeelTuning = z.infer<typeof HitFeel>;

/** data/tuning/afterimage.json: the fading ghost copies of the cell a dash leaves (vfx "afterimage", src/game/render/Fx.ts). */
export const Afterimage = z.strictObject({
  id: z.literal('afterimage'),
  /** metres of travel between ghosts, and the most one dash leaves */
  spacing: z.number().positive(),
  max: z.number().int().min(1).max(12),
  /** seconds each ghost takes to fade out */
  life: z.number().positive(),
  /** 0..1 brightness of a fresh ghost */
  opacity: z.number().min(0).max(1),
  color,
  /** a ghost is a glowing ball of the body's size times this; it shrinks by `shrink` (0..1) as it fades */
  scale: z.number().positive(),
  shrink: z.number().min(0).max(1),
  /** the floor smear of the same dash (vfx "streak"): its peak brightness 0..1 and colour; additive, so a hot value blows out under bloom */
  streak: z.strictObject({ opacity: z.number().min(0).max(1), color }).optional(),
});
export type AfterimageTuning = z.infer<typeof Afterimage>;

/** data/tuning/telegraph.json: the floor wedge that warns of a germ's strike (src/game/render/Fx.ts, vfx 'telegraph'). The attack's own colour tints it. */
export const Telegraph = z.strictObject({
  id: z.literal('telegraph'),
  /** the whole danger zone, readable from the first frame: a dark underlay (the colour x `shade`, normal blending) so it shows on a floor of the same hue */
  zone: z.strictObject({ opacity: z.number().min(0).max(1), shade: z.number().min(0).max(1) }),
  /** the fill growing out from the body: dim at the centre (`core`) to bright at the leading edge, `from`..`to` over the wind-up */
  fill: z.strictObject({ core: z.number().min(0).max(1), from: z.number().min(0).max(1), to: z.number().min(0).max(2) }),
  /** the glowing outline: `width` is a share of the radius, brightness pulses `min`..`max` and the pulse speeds up from `hzStart` to `hzEnd` (Hz) toward the strike */
  edge: z.strictObject({ width: z.number().positive().max(0.5), min: z.number().min(0), max: z.number().min(0), hzStart: z.number().positive(), hzEnd: z.number().positive() }),
  /** the flash the moment the wind-up ends and the strike lands */
  land: z.strictObject({ time: z.number().positive(), color, opacity: z.number().min(0).max(1) }),
});
export type TelegraphTuning = z.infer<typeof Telegraph>;

/** data/tuning/tells.json: one tell language for every germ and the boss (src/game/render/Fx.ts, vfx 'tell_glow', 'emerge'). */
export const Tells = z.strictObject({
  id: z.literal('tells'),
  /** the danger code: every wind-up glow and floor telegraph takes one of these by `tier`; hot amber on a red floor, never the germ's own colour */
  colors: z.record(id, color),
  /** the windup glow on the attacking part: a soft additive orb */
  glow: z.strictObject({
    /** orb size x the body's height at the start and at the strike */
    from: z.number().positive(),
    to: z.number().positive(),
    /** the pulse speeds up from `hzStart` to `hzEnd` (Hz) toward the strike */
    hzStart: z.number().positive(),
    hzEnd: z.number().positive(),
    /** the whole-body wash under the orb, 0..1 (0 = none) */
    body: z.number().min(0).max(1),
    /** the white pop the moment the strike lands: its size x the orb's and how long it takes to fade (s) */
    land: z.strictObject({ scale: z.number().positive(), time: z.number().positive() }),
  }),
  /** a germ appearing where its spawn ring was: it unfurls from the floor over `time` s */
  spawn: z.strictObject({
    time: z.number().positive(),
    /** how flat and wide it starts (height, width x its size) */
    from: z.strictObject({ y: z.number().min(0), xz: z.number().min(0) }),
    /** the stretch overshoot on the way up (1 = none) */
    overshoot: z.number().min(1),
    /** the ring of light that spreads from the spot, a tier colour */
    ring: z.strictObject({ tier: id, scale: z.number().positive() }),
  }),
});
export type TellsTuning = z.infer<typeof Tells>;

const range = z.union([z.number(), z.tuple([z.number(), z.number()])]);
/** One burst of soft atlas sprites. Every number may be a `[min, max]` pair (rolled per sprite). */
export const ParticleLayer = z.strictObject({
  /** atlas cell name(s) (`cells` below); a list picks one per sprite */
  frame: z.union([z.string(), z.array(z.string()).min(1)]),
  count: range,
  /** seconds before the sprite appears (staggers rings) */
  delay: range.optional(),
  life: range,
  /** metres per second along the aim */
  speed: range.optional(),
  /** half-angle (degrees) the speed fans around the aim; 180 = all round. Ignored when there is no aim. */
  spread: z.number().min(0).max(180).optional(),
  /** upward speed on top of `speed` */
  lift: range.optional(),
  gravity: z.number().optional(),
  /** share of the speed lost per second */
  drag: z.number().min(0).optional(),
  /** diameter in metres at birth and at death */
  size: range,
  sizeEnd: range.optional(),
  /** start angle (degrees) and spin (degrees per second) */
  rot: range.optional(),
  spin: range.optional(),
  /** stretch along the way it moves: length x (1 + stretch * speed); 0 = round billboard */
  stretch: z.number().min(0).optional(),
  /** lies on the floor facing up (rings, splats) instead of facing the camera */
  flat: z.boolean().optional(),
  /** alpha-blended goo (opaque body, wet highlight) instead of additive light; `alpha` is then its opacity (0..1) */
  solid: z.boolean().optional(),
  /** multiplies the colour (darker floor splats, brighter wet blobs); default 1 */
  shade: z.number().min(0).max(3).optional(),
  /** where it starts: spread over a disc of this radius, and this high above the origin */
  radius: range.optional(),
  height: range.optional(),
  /** colour over life, evenly spaced; "$" is the colour the caller passes (team / germ colour) */
  color: z.array(z.union([color, z.literal('$')])).min(1),
  /** brightness over life, evenly spaced (above 1 burns out additively) */
  alpha: z.array(z.number().min(0).max(4)).min(1),
});
export type ParticleLayerDef = z.infer<typeof ParticleLayer>;

/** data/tuning/particles.json: the sprite atlas and the recipes (src/game/render/Particles.ts). New look = a new recipe. */
export const Particles = z.strictObject({
  id: z.literal('particles'),
  /** atlas image under public/, its grid, and the cell names row-major from the top-left */
  atlas: z.strictObject({ image: z.string(), grid: z.number().int().min(1), cells: z.array(z.string()).min(1) }),
  /** most sprites alive at once */
  capacity: z.number().int().min(16),
  /** share of every count kept on ?lowfx */
  lowfxCount: z.number().min(0).max(1),
  recipes: z.record(z.string(), z.strictObject({ layers: z.array(ParticleLayer).min(1) })),
});
export type ParticlesTuning = z.infer<typeof Particles>;

/**
 * data/tuning/weaponfx.json: the feel of the weapon in the player's hand (src/game/render/WeaponFx.ts). Looks only: no number here
 * changes damage, timing or reach. Per skill id, per state name: where a trail is live, how the weapon is thrown about, what glows,
 * which arrows are nocked, what bursts and what plays.
 */
const wfxState = z.string().min(1);
const WfxTrailLook = z.strictObject({
  /** `edge`: a ribbon between two points on the blade (a sweep); `tip`: a camera-facing streak from the tip (a thrust) */
  mode: z.enum(['edge', 'tip']),
  /** the ribbon's two points along the weapon, 0 = grip, 1 = tip (`edge` only) */
  inner: z.number().min(0).max(1).default(0.4),
  outer: z.number().min(0).max(1.2).default(1),
  /** metres wide at least (a tip streak is this wide; an edge ribbon never gets thinner) */
  width: z.number().positive(),
  /** seconds a point of the tail lives */
  life: z.number().positive(),
  color,
  /** the freshest part of the tail blends toward this */
  hot: color,
  opacity: z.number().positive(),
});

const WfxSkillFx = z.strictObject({
  /** a key of `trails`, live in the `windows` */
  trail: z.string().optional(),
  /** `edge` trail only: pull the ribbon out along the blade so its outer edge is `outer` x the swing's hit radius from the body (and the inner edge `inner` x), so the trail is as big as the hit area */
  reach: z.strictObject({ inner: z.number().min(0).max(1), outer: z.number().min(0).max(1.2) }).optional(),
  /** [state, from, to]: the trail records while that state is between those shares of its duration (a wind-up's last part, the strike, the start of the recover) */
  windows: z.array(z.tuple([wfxState, z.number().min(0).max(1), z.number().min(0).max(1)])).optional(),
  /** state -> metres the weapon is pushed along its own axis (spring-eased): a spear draws back, then jabs */
  along: z.record(wfxState, z.number()).optional(),
  /** state -> metres the weapon is pushed along the aim (a bow recoils) */
  push: z.record(wfxState, z.number()).optional(),
  /** state -> [from, to] glow 0..1 over the state's duration, or over the charge when the state is held */
  glow: z.record(wfxState, z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).optional(),
  glowColor: color.optional(),
  /** states in which the weapon leaves the hand (a thrown harpoon) */
  hide: z.array(wfxState).optional(),
  /** arrows laid on the string while `state` runs (or while the charge builds): `count` fanned `spread` degrees apart as it completes */
  nock: z
    .strictObject({ state: wfxState, count: z.number().int().min(1).max(9).default(1), spread: z.number().min(0).default(0), length: z.number().positive(), pull: z.number().min(0), color, hot: color })
    .optional(),
  /** where `emit` bursts: 0 = the grip, 1 = the weapon's tip */
  emitAt: z.number().min(0).max(1).optional(),
  /** state -> particle recipe (`recipes` here or in particles.json) played at `emitAt` when the state begins, aimed along the facing */
  emit: z.record(wfxState, z.string()).optional(),
  /** state -> sfx preset played when the state begins */
  sfx: z.record(wfxState, z.string()).optional(),
});
export const WeaponFx = z.strictObject({
  id: z.literal('weaponfx'),
  trails: z.record(z.string(), WfxTrailLook),
  skills: z.record(z.string(), WfxSkillFx),
  /** how the weapon is eased toward its pose */
  spring: z.strictObject({ freq: z.number().positive(), damp: z.number().min(0) }),
  /** the beat when the weapon is switched: it spins about its own axis and pops, then settles */
  flourish: z.strictObject({ time: z.number().positive(), spin: z.number(), pop: z.number().min(0), ring: z.string().optional(), sfx: z.string().optional(), color }),
  /** what a flying projectile looks like by its `look` name: an arrow (slim shaft and head) or the weapon's own mesh */
  looks: z.record(
    z.string(),
    z.strictObject({ model: z.string().optional(), length: z.number().positive(), width: z.number().positive(), scale: z.number().positive().default(1), glow: z.number().min(0).default(0) }),
  ),
  /** the puff where a projectile ends (a hit or the end of its range) */
  impact: z.strictObject({ recipe: z.string(), minRecipe: z.string().optional() }),
  /** extra particle recipes, merged into the particles.json ones */
  recipes: z.record(z.string(), z.strictObject({ layers: z.array(ParticleLayer).min(1) })),
});
export type WeaponFxTuning = z.infer<typeof WeaponFx>;
export type WeaponSkillFx = z.infer<typeof WfxSkillFx>;
export type WeaponTrailLook = z.infer<typeof WfxTrailLook>;

/** What a chamber is for, as its minimap icon tells it: home, a fight, a cyst, the fight before the boss, the boss. */
export const ROOM_TYPES = ['start', 'combat', 'chest', 'antechamber', 'boss'] as const;
export type RoomType = (typeof ROOM_TYPES)[number];
const RoomTypeEnum = z.enum(ROOM_TYPES);
const RoomSet = z.strictObject({ density: z.number().min(0), weights: z.record(id, z.number().min(0)) });

/** data/tuning/dressing.json: the props scattered over a level's chambers (src/world/level/dressing.ts, LevelDressing.ts). Looks only: no collision. */
export const Dressing = z.strictObject({
  id: z.literal('dressing'),
  /** props per 100 m2 of chamber floor, by where they stand */
  density: z.strictObject({ rim: z.number().min(0), floor: z.number().min(0) }),
  /** a rim prop stands this far (m, its edge to the wall) from the wall, at most `rimDepth` */
  rimGap: z.number().min(0),
  rimDepth: z.number().positive(),
  /** a landmark stands this much (m) further in from the wall than the small props, so more of it is on screen from the room's middle */
  landmarkInset: z.number().min(0),
  /** keep-out (m) round a corridor mouth, a door, a hazard, a cyst, a pillar, a spawn slot, the player and boss spot */
  clearance: z.strictObject({ mouth: z.number().min(0), hazard: z.number().min(0), solid: z.number().min(0), spawn: z.number().min(0), between: z.number().min(0) }),
  /** share of the count kept on ?lowfx */
  lowfxCount: z.number().min(0).max(1),
  props: z
    .array(
      z.strictObject({
        id: id,
        model: z.string(),
        /** footprint width, m: [min, max] */
        size: z.tuple([z.number().positive(), z.number().positive()]),
        /** relative chance of being picked */
        weight: z.number().positive(),
        /** where it may stand: along a wall (`rim`), out on the open floor (`floor`) */
        where: z.array(z.enum(['rim', 'floor'])).min(1),
        /** may stand along the camera-side (south) wall, where a tall prop would hide the player */
        south: z.boolean(),
        /** a faint glow of the prop's own colour, 0 = none */
        glow: z.number().min(0).default(0),
        /** stands only in these room types (default: every one) */
        rooms: z.array(RoomTypeEnum).min(1).optional(),
        /** the one big prop of a room type: placed once on the back wall at this footprint (m), and `size` above is its small kin scattered in the same room */
        landmark: z.strictObject({ room: RoomTypeEnum, size: z.tuple([z.number().positive(), z.number().positive()]) }).optional(),
      }),
    )
    .min(1),
  /** the tissue sets: a chamber takes the set whose `from` its place along the main path (0 entrance .. 1 boss) has reached. The first has `from` 0. */
  palettes: z
    .array(
      z.strictObject({
        id: id,
        from: z.number().min(0).max(1),
        /** multiplies the floor colour */
        floor: color,
        /** capillary sheet colour on the floor (multiplies the vein map) */
        veins: color,
        /** the walls lean this far (0..1) toward `wall`; `glow` colours their vein light (white = the vein map as drawn) */
        wall: z.strictObject({ color, mix: z.number().min(0).max(1), glow: color }),
        /** the fog and background lean toward this colour while the player is in a chamber of the set */
        fog: z.strictObject({ color, mix: z.number().min(0).max(1) }),
        /** multiplies the colour of every prop (white = as modelled) */
        prop: color,
        /** relative chance of a prop id on top of the room type's (missing = 1) */
        weights: z.record(id, z.number().min(0)),
      }),
    )
    .min(1),
  /** the dressing set of each room type: a density multiplier and a relative chance per prop id (missing = 1, 0 = never) */
  rooms: z.strictObject({ start: RoomSet, combat: RoomSet, chest: RoomSet, antechamber: RoomSet, boss: RoomSet }),
});
export type DressingTuning = z.infer<typeof Dressing>;

/**
 * data/tuning/interact.json: how the things you walk up to look and react (src/world/level/doorAnim.ts, LevelView, render/DnaOrbs,
 * scenes/padLook.ts). Looks and sound only: nothing here changes what a door, cyst, pad or orb does.
 */
export const Interact = z.strictObject({
  id: z.literal('interact'),
  /** the plugs that close a chamber's corridor mouths: they slam shut hot, and when the chamber is cleared turn cool and peel apart */
  door: z.strictObject({
    hot: color,
    cool: color,
    /** emissive strength while shut, and while it is turning cool */
    glow: z.number().min(0),
    glowOpen: z.number().min(0),
    /** seconds: the plug closing, waiting before it opens (the clear sting plays), turning cool, then peeling away */
    closeTime: z.number().positive(),
    openDelay: z.number().min(0),
    turnTime: z.number().positive(),
    peelTime: z.number().positive(),
    /** how far each half slides while peeling, as a share of its own length */
    slide: z.number().min(0),
    /** a glowing strip of chevrons left on the floor where a door opened, pointing out of the chamber: seconds, brightness, length down the corridor (m) */
    path: z.strictObject({ time: z.number().min(0), opacity: z.number().min(0).max(1), length: z.number().positive() }),
    /** recipes at the doorway: shut / opened */
    closeFx: z.string(),
    openFx: z.string(),
    /** sfx preset on the slam (empty = none) */
    closeSfx: id.optional(),
  }),
  /** the cysts: how they crack and burst */
  chest: z.strictObject({
    /** seconds the sac swells before it bursts, and how much (x) */
    swell: z.number().positive(),
    swellScale: z.number().min(1),
    /** the colour the sac flashes to on a hit */
    flash: color,
    hitFx: z.string(),
    burstFx: z.string(),
    hitSfx: id.optional(),
    burstSfx: id.optional(),
    /** the soft light inside the sac: size (m) and opacity */
    core: z.strictObject({ size: z.number().positive(), opacity: z.number().min(0).max(1) }),
  }),
  /** loot flying out of a burst: seconds in the air, the arc's height (m) */
  launch: z.strictObject({ time: z.number().positive(), height: z.number().min(0), landFx: z.string().optional() }),
  /** a DNA orb: how long it grows in, a soft ring on the floor under it, and the sparkle where it is picked up */
  orb: z.strictObject({ growTime: z.number().min(0), shadow: z.strictObject({ size: z.number().positive(), opacity: z.number().min(0).max(1) }), collectFx: z.string() }),
  /** town pads: a rising ripple always, and a column of light and motes while stood on */
  pad: z.strictObject({
    ripple: z.strictObject({ period: z.number().positive(), opacity: z.number().min(0).max(1) }),
    column: z.strictObject({ height: z.number().positive(), opacity: z.number().min(0).max(1) }),
    enterFx: z.string(),
    moteFx: z.string(),
    /** motes per second while stood on */
    moteRate: z.number().min(0),
  }),
  /** the gate: the swirling membrane in the arch (size in metres, the arch's centre height) and the motes drawn into it */
  gate: z.strictObject({ width: z.number().positive(), height: z.number().positive(), y: z.number(), inner: color, outer: color, rim: color, speed: z.number(), opacity: z.number().min(0).max(1), moteFx: z.string(), moteRate: z.number().min(0) }),
  /** a town building bought up a level: `fx` bursts at it and `dustFx` puffs off the rubble, `sfx` plays (`denySfx` when it can't be afforded); the new look pops in over `popTime` s from `popFrom` x its size, springing `overshoot` x past it */
  build: z.strictObject({ fx: z.string(), dustFx: z.string(), sfx: id, denySfx: id, popTime: z.number().positive(), popFrom: z.number().min(0).max(1), overshoot: z.number().min(0) }),
  /** extra particle recipes, merged into the particles.json ones */
  recipes: z.record(z.string(), z.strictObject({ layers: z.array(ParticleLayer).min(1) })),
});
export type InteractTuning = z.infer<typeof Interact>;

/**
 * data/tuning/ore.json: ore nodes in a run (src/world/level/generate.ts places them, src/game/ore runs them, render/OreView + OreDrops draw them).
 * Which resource a node holds and how much it gives come from data/meta/resources; this file is where nodes go, how tough they are and how they look and sound.
 */
const Range = z.tuple([z.number().int().min(0), z.number().int().min(0)]).refine(([a, b]) => a <= b, 'min is more than max');
export const Ore = z.strictObject({
  id: z.literal('ore'),
  place: z.strictObject({
    /** nodes per chamber by kind: [min, max] */
    perChamber: z.strictObject({ start: Range, combat: Range, branch: Range, boss: Range, shop: Range }),
    /** footprint (m) and swings to break */
    size: z.number().positive(),
    hp: z.number().int().min(1),
    /** nodes keep this far (m) from a chamber's walls, and from each other */
    edge: z.number().min(0),
    gap: z.number().min(0),
    /** random spots tried per node before it is skipped */
    tries: z.number().int().min(1),
  }),
  /** the crystal cluster (the stand-in for a resource's own model): spikes per node, emissive strength, and the pulse */
  look: z.strictObject({ spikes: z.tuple([z.number().int().min(3), z.number().int().min(3)]), glow: z.number().min(0), pulseHz: z.number().min(0), flash: color, base: color }),
  hitFx: z.string(),
  breakFx: z.string(),
  hitSfx: id.optional(),
  breakSfx: id.optional(),
  /** a pickup on the floor: size (m), bob, spin (turns/s), the throw out of a break (seconds, arc height m, how far it lands m), the magnet and pickup reach (m) and speed (m/s) */
  pickup: z.strictObject({
    size: z.number().positive(),
    bobAmp: z.number().min(0),
    bobHz: z.number().min(0),
    spin: z.number(),
    launch: z.strictObject({ time: z.number().positive(), height: z.number().min(0), spread: z.number().min(0) }),
    magnetRadius: z.number().positive(),
    pickupRadius: z.number().positive(),
    magnetSpeed: z.number().positive(),
    collectFx: z.string(),
    collectSfx: id.optional(),
  }),
});
export type OreTuning = z.infer<typeof Ore>;

/**
 * data/tuning/pool.json: germ bodies are built once and reused (src/game/render/Pool.ts), so a wave spawning builds nothing.
 * `prewarm` is how many bodies of each character the town builds and draws once behind its load (a first wave of the biggest
 * pack roll: `packs.json` pool caps), `keep` how many idle bodies one character holds before a spare is freed.
 */
export const PoolTuning = z.strictObject({
  id: z.literal('pool'),
  prewarm: z.record(z.string(), z.number().int().min(0)),
  keep: z.number().int().min(1),
});
export type PoolTuningDef = z.infer<typeof PoolTuning>;

/**
 * data/tuning/chain.json: a chained run. After a boss falls the player may enter the bloodstream and pick another site, and each leg
 * is harder than the last (src/game/chain.ts). Leg 1 is the plain numbers; every leg after it adds these per leg, in a straight line.
 */
export const Chain = z.strictObject({
  id: z.literal('chain'),
  /** germ max HP and the damage germs deal: +this per extra leg (0.25 = +25%) */
  germHp: z.number().min(0),
  germDamage: z.number().min(0),
  /** extra germ packs (a full roll each) in every fighting chamber per extra leg, up to `extraPacksCap` in all */
  extraPacks: z.number().min(0),
  extraPacksCap: z.number().int().min(0),
  /** the boss's max HP and damage: +this per extra leg */
  bossHp: z.number().min(0),
  bossDamage: z.number().min(0),
  /** the bloodstream card between legs: {depth} is the leg it leads to */
  mapTitle: z.string(),
  mapSub: z.string(),
  homeLabel: z.string(),
  /** the banner when a leg starts, the HUD tag and the recap row */
  depthBanner: z.string(),
  depthTag: z.string(),
});
export type ChainTuning = z.infer<typeof Chain>;

/**
 * data/tuning/arc.json: the `arc` effect, an instant bolt from the trigger point to the nearest germ that may jump on. The look and the debuff
 * of each variant (lightning, fire, frost, toxic) live here; the effect itself only says `variant`, `damage`, `chain` (jumps) and `arcs` (bolts at once).
 */
export const Arc = z.strictObject({
  id: z.literal('arc'),
  /** how far from the trigger point the first germ of a bolt may be (m); the effect's own `range` overrides it */
  range: z.number().positive(),
  /** how far a bolt may jump from the germ it just hit to the next one (m) */
  jumpRange: z.number().positive(),
  /** how long a bolt stays drawn (s) */
  life: z.number().positive(),
  /** how thick a bolt is drawn (m) */
  width: z.number().positive(),
  /** the variant an effect without one uses */
  fallback: id,
  variants: z.record(id, z.strictObject({
    color: z.string(),
    /** a sound preset (tuning/sfx.json) played per bolt */
    sfx: id.optional(),
    /** the debuff each hit leaves: a key of data/tuning/statuses.json, applied as a `status` effect */
    status: id.optional(),
  })).refine((v) => Object.keys(v).length > 0, 'at least one variant'),
}).superRefine((a, ctx) => {
  if (!(a.fallback in a.variants)) ctx.addIssue({ code: 'custom', message: `fallback "${a.fallback}" is not one of the variants`, path: ['fallback'] });
});
export type ArcTuning = z.infer<typeof Arc>;

/** One extra boss attack Fever adds: the same fields as a phase pattern (`slot` is one of the boss character's slots). */
const FeverBossPattern = z.strictObject({ slot: z.enum(SLOTS), weight: z.number().positive(), minRange: z.number().min(0), maxRange: z.number().positive(), gap: z.number().min(0) });

/** What one Fever switch does. Each switch lists its own numbers; the active ones combine (HP multiplies, ore bonuses add, boss attacks stack). */
const FeverSwitch = z.strictObject({
  id,
  /** the Heart panel row, the run banner and the HUD tag */
  name: z.string(),
  /** the one-line effect shown under the name */
  text: z.string(),
  /** the Heart level that unlocks this switch */
  heartLevel: z.number().int().min(1),
  /** germ max HP multiplier (1.25 = +25%) */
  germHp: z.number().min(1).default(1),
  /** ore yield bonus added to x1 when on (0.5 = +50%); applied when a pickup is collected and rounded */
  ore: z.number().min(0),
  /** elite germs: each germ of a chamber fight is one with this chance */
  elite: z
    .strictObject({
      chance: z.number().min(0).max(1),
      /** max HP and damage multipliers, and body size (radius) multiplier */
      hp: z.number().min(1),
      damage: z.number().min(1),
      size: z.number().min(1),
      /** the body colour leans toward `color` by `mix` (0..1) */
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      mix: z.number().min(0).max(1),
    })
    .optional(),
  /** extra boss attacks: boss id -> phase id -> patterns added to that phase */
  boss: z.record(id, z.record(id, z.array(FeverBossPattern).min(1))).default({}),
});
export type FeverSwitchTuning = z.infer<typeof FeverSwitch>;

/**
 * data/tuning/fever.json: the Heart's Fever, a set of independent on/off switches (all off by default = the plain game).
 * A switch is pickable once the Heart reaches its `heartLevel` (src/game/fever.ts reads this).
 */
export const Fever = z.strictObject({
  id: z.literal('fever'),
  switches: z.array(FeverSwitch).min(1),
  /** the run HUD tag ({switches} = the active names joined by `sep`) and the run-start banner (the same list under it) */
  tag: z.string(),
  banner: z.string(),
  sep: z.string(),
  /** the Heart panel's switch rows */
  panelTitle: z.string(),
  panelOn: z.string(),
  panelOff: z.string(),
});
export type FeverTuning = z.infer<typeof Fever>;

/**
 * data/tuning/aim.json: the aim ring's arrow size, and the big crosshair that stands in for the mouse cursor while you play
 * (src/ui/reticle.ts). Menus get the normal OS cursor back.
 */
export const Aim = z.strictObject({
  id: z.literal('aim'),
  /** the aim ring's chevron is this many times the base size (AIM_RING in render/AimRing.ts) in length and width */
  arrowScale: z.number().positive(),
  reticle: z.strictObject({
    /** the crosshair's width and height in screen px (a stock cursor is ~16-20) */
    size: z.number().positive(),
    /** white ring thickness, px */
    stroke: z.number().positive(),
    /** dark outline added on each side of the ring and the dot, px, so it reads on any floor */
    outline: z.number().min(0),
    /** radius of the solid white dot in the middle (the exact aim point), px */
    dotRadius: z.number().positive(),
    opacity: z.number().min(0).max(1),
  }),
});
export type AimTuning = z.infer<typeof Aim>;

/**
 * data/tuning/statuses.json: the debuffs a germ can carry (src/game/effects/status.ts). A `status` effect that names one of these takes
 * its numbers from here unless the effect sets its own; a status that is not listed (the Infection card's `infected`, the acid and lava
 * puddles) is a plain timed tag with optional damage over time. Each is read on the germ by its particles (src/game/render/StatusLook.ts).
 */
const StatusDef = z.strictObject({
  name: z.string().min(1),
  /** seconds, when the effect does not say */
  duration: z.number().positive(),
  /** damage per second per stack, when the effect does not say */
  dps: z.number().min(0).default(0),
  /** every application adds a stack (no cap): the damage is dps x stacks, and the duration refreshes */
  stacks: z.boolean().default(false),
  /** chill: the walk slows from x`from` toward 0 over `ramp` s of being affected, then the target is frozen solid (stunned) until it ends. Each repeat application chills `perHit` s further. */
  slow: z.strictObject({ from: z.number().min(0).max(1), ramp: z.number().positive(), perHit: z.number().min(0) }).optional(),
  /** shocks: every `every` s the target is stunned for `length` s (it cannot move or cast) */
  stun: z.strictObject({ every: z.number().positive(), length: z.number().positive() }).optional(),
  /** each stun burst jumps to every touching ally (within `reach` m of its body) that does not have it yet, for `duration` s */
  jump: z.strictObject({ reach: z.number().min(0), duration: z.number().positive() }).optional(),
  /** when the target dies with it, it spreads to every ally within `reach` m, for `duration` s */
  spreadOnDeath: z.strictObject({ reach: z.number().min(0), duration: z.number().positive() }).optional(),
  /** how it reads on the germ: a recipe of data/tuning/particles.json emitted at the body every `every` s, in `color` */
  look: z.strictObject({ recipe: z.string().min(1), every: z.number().positive(), color }),
  /** the beat a germ gets when the status lands on it: a sound preset (tuning/sfx.json) and a one-off burst of a particles.json recipe in the look's colour */
  apply: z.strictObject({ sfx: z.string().min(1), recipe: z.string().min(1) }).optional(),
});
export type StatusDefTuning = z.infer<typeof StatusDef>;
export const Statuses = z.strictObject({
  id: z.literal('statuses'),
  statuses: z.record(id, StatusDef),
});
export type StatusesTuning = z.infer<typeof Statuses>;

export const TUNING = { statuses: Statuses, aim: Aim, arena: Arena, dna: Dna, level: Level, packs: Packs, camera: Camera, gen: Gen, sfx: Sfx, readability: Readability, hints: Hints, deathcard: DeathCard, adapt: Adapt, anim: Anim, clips: Clips, music: Music, scene: Scene, style: Style, hud: Hud, trails: Trails, smear: Smear, killpop: KillPop, hitfeel: HitFeel, afterimage: Afterimage , telegraph: Telegraph, tells: Tells, particles: Particles, dressing: Dressing, weaponfx: WeaponFx, interact: Interact, ore: Ore, chain: Chain, pool: PoolTuning, arc: Arc, fever: Fever, prompts: Prompts } as const;
export type Tuning = { [K in keyof typeof TUNING]: z.infer<(typeof TUNING)[K]> };
