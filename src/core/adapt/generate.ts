// Random shop upgrades: rolled when the Gene Shaper restocks from the parts in tuning/gen.json, so the stock is
// not a fixed list. A roll is a trigger -> payload proc ("When you dash: a ring...") or a boost (a tag-matched mod),
// with a random strength and a rarity; one with a negative effect is stronger and carries a drawback rule. A chain is
// a payload hung on the proc of an upgrade you own. The result goes through the same schema as a hand-made adaptation;
// the trigger chance and the damage of a rarity + level are applied by the runtime (adaptations.ts), not baked here.
import { Adaptation, type AdaptationDef, type GenDef, type LookDef, type Rarity, type RuleDef } from '../content/schema';

export type Rand = () => number;

export interface Rolled {
  def: AdaptationDef;
  /** what it is made of ("dash+ring", "boost:wide_swings"): one offer never shows the same twice */
  sig: string;
}

export interface RollOptions {
  /** false = never carries a negative effect */
  allowRisky?: boolean;
  /** the rarity of the roll (default common) */
  rarity?: Rarity;
  /** chain: the owned upgrade whose proc this one hangs on (it must have a proc rule) */
  after?: Pick<AdaptationDef, 'id' | 'name'>;
  /** sigs already on the table */
  avoid?: ReadonlySet<string>;
  /** the tags the player's kit provides (weapon + owned adaptations): parts whose `needs` it lacks are not rolled. Unset = everything fits. */
  kit?: ReadonlySet<string>;
}

/** Whether a kit of tags provides everything in `needs` (no kit = no filtering). */
export const fits = (needs: readonly string[], kit?: ReadonlySet<string>): boolean => !kit || needs.every((n) => kit.has(n));
const usable = <T extends { needs: readonly string[] }>(list: readonly T[], kit?: ReadonlySet<string>): readonly T[] => {
  const ok = list.filter((x) => fits(x.needs, kit));
  return ok.length ? ok : list;
};

const INTEGER_STATS = new Set(['count', 'chain', 'pierce', 'bounce', 'arcs']);

function pick<T extends { weight: number }>(list: readonly T[], rand: Rand): T {
  const w = (x: T) => x.weight;
  let r = rand() * list.reduce((s, x) => s + w(x), 0);
  for (const x of list) if ((r -= w(x)) < 0) return x;
  return list[list.length - 1]!;
}

const uniq = (tags: readonly (string | undefined)[]) => [...new Set(tags.filter((t): t is string => !!t && !t.startsWith('!')))];
type Trigger = GenDef['triggers'][number];
type Payload = GenDef['payloads'][number];
const triggerTags = (t: Trigger) => uniq([t.proc.on, ...(t.proc.match ?? [])]);
const payloadTags = (p: Payload) => uniq([p.spawn.type, ...(p.spawn.tags ?? []), ...p.tags]);

const word = (list: readonly string[], rand: Rand) => list[Math.floor(rand() * list.length)]!;
const tidy = (v: number) => (Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
/** Germs one arc strikes: the nearest one, then `chain` jumps on (see effects/arc.ts). */
export const arcGerms = (chain: number): number => chain + 1;
const fill = (text: string, vals: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vals ? String(vals[k]) : m));

/** Rolls one adaptation called `id`. Retries a few times to avoid `opts.avoid`. */
export function rollAdaptation(gen: GenDef, id: string, rand: Rand = Math.random, opts: RollOptions = {}): Rolled {
  let out = rollOnce(gen, id, rand, opts);
  for (let i = 0; i < 12 && opts.avoid?.has(out.sig); i++) out = rollOnce(gen, id, rand, opts);
  return out;
}

function rollOnce(gen: GenDef, id: string, rand: Rand, opts: RollOptions): Rolled {
  const risky = opts.allowRisky !== false && rand() < gen.riskyChance;
  const [lo, hi] = gen.roll;
  const strength = (lo + rand() * (hi - lo)) * (risky ? gen.riskyPower : 1);
  const rarity = opts.rarity ?? 'common';
  const isProc = opts.after ? true : rand() < gen.procShare;

  let name: string;
  let desc: string;
  let sig: string;
  const rules: RuleDef[] = [];
  const look: LookDef[] = [];
  let tags: string[];
  let negative: string | undefined;
  /** A stronger roll grows a bigger part (scalar sizes only; per-rank arrays are the author's call). */
  const sized = (l: LookDef): LookDef => (typeof l.size === 'number' || l.size === undefined ? { ...l, size: tidy((l.size ?? 1) * Math.min(1.5, Math.max(0.85, strength))) } : l);
  if (isProc) {
    const picked = opts.after ? null : pick(usable(gen.triggers, opts.kit), rand);
    const payload = pick(usable(gen.payloads, opts.kit), rand);
    // a chain fires on the proc of the upgrade it hangs on (not on the drawback's own proc)
    const trigger = picked ?? {
      id: `chain_${opts.after!.id}`, short: 'chain', text: `When ${opts.after!.name} triggers`, where: 'it', power: 1,
      proc: { on: 'proc' as const, match: [opts.after!.id, '!drawback'], at: 'event' as const },
    };
    tags = uniq([...(picked ? triggerTags(picked) : ['proc']), ...payloadTags(payload)]);
    const power = strength * trigger.power;
    const spawn: Record<string, unknown> = { ...payload.spawn };
    const first: Record<string, number> = {};
    for (const stat of payload.scale) {
      const base = spawn[stat];
      if (typeof base !== 'number') continue;
      spawn[stat] = first[stat] = INTEGER_STATS.has(stat) ? Math.max(1, Math.round(base * power)) : tidy(base * power);
    }
    for (const [k, v] of Object.entries(payload.spawn)) if (typeof v === 'number' && !(k in first)) first[k] = v;
    const { chance: _chance, ...proc } = trigger.proc as typeof trigger.proc & { chance?: number };
    rules.push({ proc: { ...proc, ...(payload.dir ? { dir: payload.dir } : {}), spawn } } as RuleDef);
    look.push(sized({ ...payload.look, ...(picked?.look ?? {}) }));
    name = `${word(payload.word, rand)} · ${trigger.short}`;
    desc = `${trigger.text}: ${fill(payload.text, { ...first, ...(first.chain !== undefined ? { germs: arcGerms(first.chain) } : {}), where: trigger.where, s: first.count === 1 ? '' : 's' })}.`;
    sig = `${trigger.id}+${payload.id}`;
  } else {
    const boost = pick(usable(gen.boosts, opts.kit), rand);
    tags = uniq(boost.match);
    // the level (rank) is in the expression, so the boost grows with every level and never stops
    const grow = `(1+${gen.levelPower}*(rank-1))`;
    const at1 = (v: number) => (boost.op === 'mul' ? Math.round((1 + (boost.value - 1) * v) * 100) / 100 : INTEGER_STATS.has(boost.stat) ? Math.max(1, Math.round(boost.value * v)) : tidy(boost.value * v));
    const expr =
      boost.op === 'mul'
        ? `1+${Math.round((boost.value - 1) * strength * 1000) / 1000}*${grow}`
        : INTEGER_STATS.has(boost.stat)
          ? `max(1,floor(${Math.round(boost.value * strength * 1000) / 1000}*${grow}+0.5))`
          : `${Math.round(boost.value * strength * 1000) / 1000}*${grow}`;
    rules.push({ mod: { match: boost.match, [boost.op]: { [boost.stat]: expr } } } as RuleDef);
    look.push(sized(boost.look));
    name = word(boost.word, rand);
    const n = boost.op === 'mul' ? Math.round((at1(strength) - 1) * 100) : at1(strength);
    desc = `${fill(boost.text, { n, s: n === 1 ? '' : 's' })}.`;
    sig = `boost:${boost.id}`;
  }

  if (risky) {
    const drawbacks = usable(gen.drawbacks.filter((d) => isProc || !d.procOnly), opts.kit);
    const d = pick(drawbacks, rand);
    rules.push(JSON.parse(JSON.stringify(d.rule).replaceAll('"SELF"', JSON.stringify(id))) as RuleDef);
    look.push(gen.riskyLook);
    negative = d.text;
  }

  const def = Adaptation.parse({ id, name, desc, kind: isProc ? 'proc' : 'mod', tags, risk: risky ? 'risky' : 'safe', ...(negative ? { negative } : {}), rarity, look, rules });
  return { def, sig };
}
