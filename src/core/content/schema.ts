// Zod schemas for every file in data/. docs/DATA_FORMAT.md explains them.
// Objects are strict: unknown fields are errors, so typos never pass silently.
import { z } from 'zod';
import { ExprError, parseExpr } from '../expr';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'ids are lowercase words: a-z, 0-9, _');
/** code building-block names (effect types, AI brains) may be camelCase */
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
  'bounce', 'knockback', 'homing', 'radius', 'arc', 'amount', 'time', 'dps',
] as const;

export interface EffectDef {
  type: string;
  tags?: string[];
  at?: number | string | number[];
  vfx?: string;
  color?: string;
  status?: string;
  onHit?: EffectDef[];
  onExpire?: EffectDef[];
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
      color: z.string().optional(),
      status: id.optional(),
      onHit: z.array(schema).optional(),
      onExpire: z.array(schema).optional(),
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
  comboGrace: z.number().min(0).optional(),
  /** grounded only: while the button stays down, keep pressing the tap combo */
  repeat: z.boolean().optional(),
});
export type SlotDef = z.infer<typeof Slot>;

export const CHARACTER_STATS = [
  'maxHp', 'moveSpeed', 'accel', 'decel', 'airControl', 'turnRate',
  'gravity', 'fallGravityMul', 'coyoteTime', 'size', 'poise', 'knockTime', 'knockScale',
] as const;

export const Character = z.strictObject({
  id,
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
  model: z.strictObject({ shape: z.string(), color: z.string(), radius: z.number().positive() }),
  stats: z.strictObject({
    maxHp: z.number().positive(),
    moveSpeed: z.number().min(0),
    ...Object.fromEntries(CHARACTER_STATS.slice(2).map((s) => [s, z.number().optional()])),
  }),
  slots: z.partialRecord(z.enum(SLOTS), Slot).default({}),
  reactions: z.strictObject({ damaged: id.optional(), death: id.optional() }).default({}),
  dna: z.number().min(0).default(0),
  adaptations: z.array(id).default([]),
});
export type CharacterDef = z.infer<typeof Character> & { stats: Record<string, number> };

export const EVENTS = [
  'cast', 'hit', 'kill', 'finisher', 'chargeFull', 'jump', 'land', 'dash', 'damaged', 'eat', 'proc', 'stateStart',
] as const;

const Proc = z.strictObject({
  on: z.enum(EVENTS),
  match: tagList.optional(),
  target: tagList.optional(),
  min: z.record(z.string(), RankNum).optional(),
  chance: RankNum.optional(),
  cooldown: RankNum.optional(),
  every: z.number().int().positive().optional(),
  at: z.enum(['self', 'target', 'event']).optional(),
  dir: z.enum(['aim', 'facing', 'event', 'nearestEnemy']).optional(),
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

export const Adaptation = z.strictObject({
  id,
  name: z.string().min(1),
  desc: z.string(),
  kind: z.enum(['proc', 'mod', 'rewrite']),
  risk: z.enum(['safe', 'risky']).default('safe'),
  maxRank: z.number().int().min(1).default(1),
  /** false = never in the DNA offer (still grantable from the debug panel and tests). */
  offered: z.boolean().default(true),
  rules: z.array(Rule).min(1),
});
export type AdaptationDef = z.infer<typeof Adaptation>;

export const Config = z.strictObject({
  id: z.literal('config'),
  fixedHz: z.number().int().positive().default(60),
  inputBuffer: z.number().min(0).default(0.12),
  procScale: z.number().min(0).max(1).default(0.5),
  maxProcDepth: z.number().int().min(0).default(2),
});
export type ConfigDef = z.infer<typeof Config>;

const V3 = z.tuple([z.number(), z.number(), z.number()]);

/** data/rooms/*.json: grey-box geometry plus spawn points. */
export const Room = z.strictObject({
  id,
  floor: z.strictObject({ y: z.number(), size: z.tuple([z.number().positive(), z.number().positive()]) }),
  spawn: V3,
  boxes: z.array(z.strictObject({ pos: V3, size: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]), kind: id })),
  dummies: z.array(V3).default([]),
});
export type RoomDef = z.infer<typeof Room>;

export const Arena = z.strictObject({ id: z.literal('arena'), radius: z.number().positive() });

export const Dna = z.strictObject({
  id: z.literal('dna'),
  magnetRadius: z.number().min(0),
  magnetSpeed: z.number().min(0),
  pickupRadius: z.number().min(0),
  firstPick: z.number().positive(),
  growth: z.number().min(1),
  offer: z.strictObject({ choices: z.number().int().positive(), maxRisky: z.number().int().min(0), pause: z.boolean() }),
});

export const Waves = z.strictObject({
  id: z.literal('waves'),
  firstDelay: z.number().min(0),
  nextAfter: z.number().positive(),
  nextWhenClearedAfter: z.number().min(0),
  spawnMinDist: z.number().min(0),
  spawnTell: z.number().min(0),
  /** each wave: character id -> count */
  list: z.array(z.record(id, z.number().int().min(0))).min(1),
  afterLast: z.strictObject({
    repeatLast: z.boolean(),
    hpMulPerWave: z.number().positive(),
    addOneEvery: z.number().int().positive(),
  }),
});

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
});

export const TUNING = { arena: Arena, dna: Dna, waves: Waves, camera: Camera } as const;
export type Tuning = { [K in keyof typeof TUNING]: z.infer<(typeof TUNING)[K]> };
