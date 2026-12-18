# Design sheet: town, enemies, bosses, adaptations

Working document for the owner and the Game Director to discuss and lock. Each part has **Now** (what the live
game does, read from `data/` on main 3526997) and **Proposal**. Open questions are numbered **Q1, Q2, ...**, each
with a recommendation. Reply with the number, e.g. "Q3 yes" or "Q5: B".

Status: v2. Section 1.2 has the owner's decisions (2026-12-18). Sections 2-4 are still DRAFT, nothing there is locked.

---

## 1. Town buildings

### 1.1 Now

Resources: Glucose, Oxygen, Amino Acid, Iron, Calcium. Every building starts ruined (L0) and upgrades L0 -> L3.
Loot is banked only at home; death keeps 50%.

| Building | L1 | L2 | L3 | Works in a run today? |
|---|---|---|---|---|
| Bloodstream Tree | Opens Gut (10 O2, 2 Fe) | Opens Brain (16 Glu, 8 Ca, 1 AA) | "Harder incursion tiers" (40 O2, 20 Fe, 40 Glu, 20 Ca, 3 AA) | L1/L2 yes. L3 does nothing. |
| Armory | Spear + Chitin Plate (6 O2, 1 Fe) | Bow + Spiked Membrane (8 Fe, 6 Ca, 1 AA) | "Weapon tier 2" (20 Fe, 15 Ca, 2 AA) | Weapons yes. **Armor no** (never applied). L3 does nothing. |
| Marrow Gym | Membrane (+20 HP/lvl) + Enzymes (+10% dmg/lvl) | Cilia (+1 dash charge) + Flagellum (+5% move) | Metabolism (+15% DNA) | **No.** Upgrades can be bought and saved, but the run never reads them. |
| Heart | Fever 1: germs +25% HP, ore +50% (8 O2, 8 Glu) | Fever 2: elite germs, ore +100% (6 Fe, 4 Ca) | Fever 3: the Colossus gains an attack, ore +150% (15 Fe, 12 Ca, 1 AA) | Yes: the Fever is set in the Heart panel (data/tuning/fever.json). |
| Adaptation Lab | Build common blueprints | Build rare blueprints | Build exotic blueprints | **No.** Bosses drop blueprints into the save, but built blueprints never reach the DNA offer. |

So today the loop "earn resources -> upgrade town -> stronger next run" works only through the Tree (new regions) and
the Armory (new weapons). This is the biggest gap in the game.

### 1.2 Decisions (v2, owner)

One rule for every building: **each level must change the next run in a way you can feel and name.** No level that
"does nothing yet", and no in-game text for things that don't exist.

**Renames:** Bloodstream Tree -> **World Tree**. Marrow Gym -> **Gym**. Adaptation Lab -> **Lab**.

**Core loop rules (locked):**
- **One weapon per run**, picked in the Armory. No 1/2/3 weapon switching, in the run or anywhere else.
- **One character upgrade per run**, picked in the Gym, the same way.
- **Dash cooldown is 3 s** by default (was 0.6 s). Dash charges (Gym) now matter.
- Building upgrades cost resources **and** can require a World Tree level.

**World Tree: where you can go**
- L0: Lungs. L1: Gut. L2: Brain (as now). L3: open (Q3).
- Its level gates the other buildings (see Armory).

**Armory: what you fight with (locked)**
- Upgrading the Armory unlocks weapons: L1 Spear, L2 Bow (as now). The Armory is where you pick the run's weapon.
- Each Armory level needs resources **and** the matching World Tree level. Default: Armory Ln needs World Tree Ln.
- L3: open (Q4, weapon mastery). Armor: open (Q2, rec cut).

**Gym: who you are (locked: one pick per run)**
- Gym levels unlock character upgrades; you take one into each run. Upgrades change the character: move speed,
  health, weapon speed, dash charges and more.
- Proposed list (Q17): L1 Vitality (+30 max HP), Swift (+15% move). L2 Cilia (+1 dash charge), Haste (+15% attack
  speed). L3 Metabolism (+25% DNA), Thick Membrane (-20% damage taken).

**Lab: what DNA can build (locked direction)**
- The Lab researches the adaptations your character can meet; research unlocks what you can build with DNA in a run.
- Exact levels depend on section 4 (the adaptation system, Q11-Q16).

**Heart: how hard you play (locked)**
- The Heart sets a **Fever** you can switch on before a run: harder run, bigger rewards. Off by default.
- L1 Fever 1: germs +25% HP, +50% resources.
- L2 Fever 2: adds elite germs, +100% resources.
- L3 Fever 3: the boss gets an extra attack, +150% resources.
- Reuses the per-leg scaling from chain-runs. Exact numbers get balanced from playtests.

Open questions:
- **Q2.** Armor: wire it in or cut it? *Rec: cut.*
- **Q3.** World Tree L3 = Deep start (begin at Depth 2)? *Rec: yes.*
- **Q4.** Armory L3 = one mastery perk per weapon? *Rec: yes.*
- **Q17.** Gym list as above? *Rec: yes.*
- ~~Q18~~ Locked: Heart (Fever).

---

## 2. Enemies (germs)

### 2.1 Now

Packs grow through a level: budget 4 at the start, 13 at the boss room, germ HP x1.3 by the boss. Germs marked
"from 20%/40%" only show up after that much of the level. Chained runs add +25% germ HP and damage per depth and
+1 pack (max +3). Every attack has a telegraph: a ground shape, a glowing body part and a sound.

| Germ | HP | Move | Attack (tell -> hit) | Notes | DNA | Shows up |
|---|---|---|---|---|---|---|
| **Chaser** (bacterium) | 30 | fast 3.8 | Bite lunge: 0.8 s tell, 2.2 m 100° arc, 10 dmg, every 2.2 s | Swarm fodder; the Colossus summons them | 1 | From start, up to 6 |
| **Spitter** (virus) | 20 | 2.2 | Keeps 6-11 m. Spit: 0.9 s tell, one slow wobbling glob, 8 dmg. Every 3rd: 3-glob fan, 6 dmg each | Lane telegraph on the ground | 2 | From start, up to 3 |
| **Shelled** | 45 | 3.0 | Bite lunge like the Chaser | **Shell: swings deal only 20%.** Dash, triggered effects and shockwaves deal 150%. Poise 6 | 3 | From 20%, up to 3 |
| **Bloater** | 40 | slow 1.6 | No attack. Walks at you | **On death** swells 0.5 s (can't be hurt), then pops: 2.8 m, 35 dmg (you take half), hurts germs too | 3 | From 20%, up to 2 |
| **Lobber** | 25 | 2.0 | Keeps 7-12 m. Lobs acid on an arc: 2.2 m blast, 10 dmg, then an acid puddle for 4 s (6 dps, 55% slow, hurts everyone) | Every ~5 s | 2 | From 40%, up to 2 |
| **Brute** | 140 | 2.6 | Smash: 1.1 s tell, 3.4 m 140° arc, 22 dmg, big knockback. Hurl: at up to 11 m, a slow homing glob, 14 dmg | Poise 8 (hard to stagger) | 4 | From 40%, up to 2 |

Also in the game: the **Training dummy** (town only, static, 50,000 HP).

Problems found:
- Region text names germs that don't exist (coccus, capsid, puffball, fluke, toxin bloater). Every region spawns
  the same six germs. This breaks the "no text about features that don't exist" rule; a fix is queued.
- Regions don't feel different: same germ mix, only the tint and level size change.

### 2.2 Proposal

- **Fix the text now** (queued): region info lists the germs that really spawn.
- **Per-region germ mix** using the six germs we have (no new art needed):
  - Lungs: Chaser, Spitter, Bloater (learn melee, ranged, explode).
  - Gut: + Lobber, Shelled (acid and armor).
  - Brain: all six, + Brute from the start.
- **Elite germs** (later): any germ can roll an elite tag with a visible aura: bigger, 3x HP, one extra trait
  (shielded, splits on death, hastes others, leaves acid). Elites drop a guaranteed ore chunk. This reuses the
  modular parts from section 4, with the germs as the owners.
- **New germs** only after the town and adaptations are done.

- **Q7.** Per-region germ mix as above? *Rec: yes, cheap and it makes the regions feel different.*
- **Q8.** Elite germs: yes, later (after adaptations)? *Rec: yes, later.*

---

## 3. Bosses

### 3.1 Now

Only the **Colony Colossus** has a fight. The body map rolls one of four bosses per site (Colossus, Capsid Prime,
Spore Queen, Gut Worm), but every one of them is fought as the Colossus.

**Colony Colossus**: 900 HP, can't be staggered. 2.4 s intro.

| Phase | Attacks | Pace |
|---|---|---|
| **1. Smash** (100% -> 50% HP) | **Rockfall** (at 3-16 m): 1.3 s tell, 7 rocks fall on telegraphed circles near you, 16 dmg each. **Stomp** (at 0-5.5 m): 1.0 s tell, 5.5 m circle, 20 dmg, big knockback. | 1.8 s between attacks |
| **2. Shatter** (below 50%) | Starts with a **Roar**: can't be hurt for 1.4 s, 7.5 m knockback blast, summons 14 Chasers. Then 1.5x speed and: **Ram** (aim line 0.95 s, charges at 20 m/s, 20 dmg, ends in a slam), **Rockfall+** (12 rocks, each leaves a **lava pool** for 5.5 s at 8 dps, plus a **ring wave** across the arena, 18 dmg, dash through it), **Spray** (10 globs in a 36° fan, 8 dmg each). | 1.0-1.1 s between attacks |

Drops: its blueprint (Acid Grenade) on a win. The blueprint doesn't affect anything yet (see 1.1).

### 3.2 Proposal: one boss per region, each teaches one skill

| Boss | Region | Tests | Phase 1 | Phase 2 | Drops (boss part, 4.4) |
|---|---|---|---|---|---|
| **Colony Colossus** (done) | Lungs | Reading ground telegraphs, dashing through waves | as now | as now | Rockfall payload |
| **Spore Queen** | Gut | Crowd and area control | Floats, lays spore pods that hatch Chasers if not popped in 4 s; acid lob volleys | Spore cloud slowly fills the arena edge (safe zone shrinks), pods hatch Lobbers | Spore Cloud payload |
| **Gut Worm** | Gut / Brain | Positioning, burst windows | Burrows, surfaces under you (ground ring tell), bite + acid trail | Splits into 2 half-HP worms when it reaches 50% | Burrow trigger ("when you dash, you go under...") |
| **Capsid Prime** | Brain | Precision, priority targets | Shielded virus: the shield drops only while its 3 "spikes" (orbiting nodes) are broken; ranged needle fans | Clones itself (decoys explode), faster needle patterns | Clone / decoy payload |

Each boss reuses existing building blocks (rockfall, zones, rings, summons, projectiles, lobs, shields), so most of
it is data plus one or two new effects.

- **Q9.** Boss order: Spore Queen next, then Gut Worm, then Capsid Prime? *Rec: yes. Spore Queen reuses the most
  existing parts.*
- **Q10.** Should the map only roll bosses that have a fight, until each one exists? *Rec: yes. Right now the card
  can promise a boss you don't get.*

---

## 4. Adaptations (the modular system)

### 4.1 Now

During a run, killed germs drop DNA. Each DNA level-up (first at 3 DNA, then each one costs 1.35x more) pauses the
game and offers 3 cards; at most 1 is "risky". Germs feed the cards: a germ's DNA tags make matching cards
likelier ("fed by").

**Decision (owner, v2):** germs must NOT affect which adaptations are offered. The "fed by" bias and its card
label are removed (queued as dna-bias-off). Offers depend only on the weapon, the parts pool (Lab) and rank rules.

The offer already mixes two sources:
- **Handmade adaptations** (`data/adaptations/`, 25% of cards): Acid Grenade, Infection, Spore Shot, Shockwave
  Rings, Mitosis, Synapse, Cytokine Storm (risky), plus Lunge and Charged Slam (not offered).
- **Generated adaptations** (`data/tuning/gen.json`, 75% of cards) built from parts:
  - 10 **Triggers**: swing hits, shot hits, you swing, you shoot, combo finisher, a germ dies, you dash, you get hit,
    every 3 s, you eat DNA.
  - 6 **Payloads**: spores, ring wave, blast, toxin glob, zap chain, needle fan.
  - 9 **Boosts** (stat changes): wider/longer/heavier swings, shove, proc chance/damage/area, +1 projectile, +1 chain.
  - 4 **Drawbacks** (risky cards, 1.7x power): each trigger costs 1 HP, getting hit costs +3 HP, each dash costs
    2 HP, swings -20%.
  - Ranks 1-3 (x1, x1.4, x1.8 power), a random roll of 0.85-1.25, and a name built from word lists ("Barbed Spores").
  - Cards are weapon-aware: swing parts never offer on the bow, projectile parts never on the sword.

So the base is there: 10 x 6 proc cards plus boosts and drawbacks is about 100 distinct cards. The proposal widens
each part list and adds two new part kinds (Conditions and Modifiers), and through statuses the parts start to
combine with each other.

### 4.2 Direction (owner, v3): generic effects that chain

The v2 proposal (many specific payloads + conditions + modifiers) is replaced. Keep the 10 triggers; what they fire
is one of **5 generic effect types**. Each type has **variants**, each effect can be **levelled up** (capped), and
each effect has **its own triggers**, so effects chain into each other. Depth comes from building on what you own,
not from a huge random pool.

```
Trigger -> Effect (type + variant) -> levels (capped)
                  |
                  +-- the effect's own trigger (on hit / on land / ...) -> another Effect -> ...
```

Example chain: "When you dash, fire a bolt at the nearest germ" -> "When your bolt hits, a lightning strike falls on
it" -> "When your lightning strikes, the germ is slowed".

### 4.3 The 5 effect types

| Type | What it is | Variants (first set) | Level-ups | Its own triggers |
|---|---|---|---|---|
| **AOE** | an area effect, placed on a **random germ** (default) | lightning strike (instant); acid bomb (lobbed from the player, lands, leaves an acid pool); fireball (lobbed, leaves a magma pool) | bigger area, +1 strike/bomb, more damage, pool lasts longer | on land, on germ hit, on kill inside |
| **Projectile** | a shot from the player | straight bolt; homing; piercing needle; bouncing | +1 projectile, faster, more damage, +1 pierce/bounce | on hit, on kill, on end of range |
| **Arc** | see Q19 | chain lightning (jumps germ to germ) | +1 jump, more damage, longer jump range | on each jump, on last target |
| **Buff** | a timed boost on the player | damage up, attack speed, move speed, shield | longer, stronger | on start, while active (every 1 s), on end |
| **Negative effect** | a debuff on germs (see Q20) | slow, poison, mark (+25% damage taken), weaken | longer, stronger, spreads on death | on apply, on death while affected |

Rules:
- **Level cap** per effect (Q21, rec 5).
- **Chain depth cap** (Q22, rec 3: trigger -> effect -> effect -> effect). A chained effect can never re-fire its own
  parent in the same chain, so no infinite loops.
- The statuses from v2 (infected, acid, burning, slowed, marked) become the **Negative effect** variants. Pools
  (acid, magma) apply them.
- **Weapon-aware** as now: no swing-only triggers on the bow, and so on.

### 4.4 What a level-up offers

Each DNA level-up still shows 3 cards. A card is one of:
1. **New root:** "When <trigger>, <effect>". (e.g. "When you get hit, lob an acid bomb at a random germ")
2. **Level up** an effect you own. (e.g. "Acid bomb: +1 bomb")
3. **Chain** a new effect onto the trigger of an effect you own. (e.g. "When your acid bomb lands, chain lightning
   from it")

Rec (Q23): once you own any effect, at least 1 of the 3 cards builds on it (level or chain). Ranks x1.4/x1.8 from
v2 are replaced by the effect levels. Handmade cards (Acid Grenade, Infection...) are rebuilt as preset chains.

### 4.5 How the town feeds this (link to 1.2)

- **Starter pool:** a few variants per type from the first run.
- **Adaptation Lab** unlocks more **variants** (blueprints = variants).
- **Bosses drop a variant** (Colossus = rockfall as an AOE variant).

Open questions (Q11-Q13 from v2 are answered by 4.2; Q14-Q16 still open):
- **Q14.** Should adaptations show on the knight? *Rec: yes but later, as a polish pass.*
- **Q15.** Limit on adaptations per run? *Rec: no limit on roots; the level and depth caps bound each chain.*
- **Q16.** Keep risky cards with drawbacks? *Rec: yes, max 1 per offer, as now.*
- **Q19.** "Arc" = chain lightning jumping germ to germ, or a sweeping arc in front of the player? *Rec: chain
  lightning (it chains, and the sweep overlaps the weapons).*
- **Q20.** "Negative effect" = a debuff on germs (slow, poison, mark)? *Rec: yes; drawbacks on the player stay the
  risky-card price (Q16).*
- **Q21.** Level cap per effect? *Rec: 5.*
- **Q22.** Chain depth cap? *Rec: 3 links.*
- **Q23.** At least 1 of the 3 offers builds on what you own? *Rec: yes.*
- **Q24.** (owner: the level-up pause interrupts play, make it fluid.) How do offers appear? Options:
  A. **Bank + pick on room clear:** a full DNA bar banks a pick (HUD pip + sound, no pause). The 3 cards open by
     themselves when the room is cleared; a key opens them early with the game slowed to ~25%.
  B. **Slow-mo side cards:** cards slide in at the screen edge, game runs at ~25% until you pick with 1/2/3.
  C. **World pickups:** 3 orbs drop at your feet; walk into one to take it (no menu, but less room for card text).
  *Rec: A (fights are never stopped, and chain cards have text worth reading in a calm moment).*
  **Answered by 4.6 (owner, v4):** no level-ups at all; DNA is spent at Gene Shaper rooms.

### 4.6 DNA is a currency: the Gene Shaper (owner, v4)

DNA is no longer an XP bar. Germs drop DNA, you carry it as a run currency, and you spend it in **Gene Shaper**
rooms inside the level to adapt. Combat is never paused; the choice happens in a calm room.

- **Level:** a new room type `shop` (today: start, combat, chest, antechamber, boss). How many per level: Q26.
- **HUD:** the DNA bar becomes a DNA counter. No level-up pause, no "full bar" moment.
- **The Gene Shaper:** shows the cards from 4.4 (new root, level up, chain), each with a DNA price. Walk up, press E,
  buy any you can afford. Stock and prices: Q27.
- **Town link:** the Adaptation Lab still decides which variants can appear in the shop (4.5).

Questions:
- **Q26.** Gene Shapers per level? *Rec: 1 in the middle of the level + 1 in the antechamber before the boss.*
  **Locked (owner):** 1 per level, in its own extra room off the main path. You can always backtrack to it before
  the boss.
- **Q27.** What it sells? *Rec: 3 cards (Q23 rule applies), prices: new root 10, level up 6 x level, chain 15;
  reroll for 3 DNA (+3 each time); bought cards are not replaced.*
  **Locked (owner):** start with the rec, balance later from playtests.
- **Q28.** DNA after the run? *Rec: carries across chained legs (chain-runs), lost when you go home or die; the
  town economy stays on resources.* **Locked (owner): yes, as rec.**
- **Q29.** Free starter pick? *Rec: no.* **Locked (owner): yes.** At run start the Gene Shaper card screen opens
  once with 3 cards for free; you take exactly one.

---

## 5. Suggested build order (after the questions are answered)

1. Town v2: renames, dash 3 s, one weapon per run from the Armory with World Tree requirements, then the Gym pick,
   then the Lab and the Heart (Fever). (Section 1.)
2. Adaptations v3: the 5 effect types with variants, levels and chains, bought at the Gene Shaper. (Section 4.)
3. Per-region germ mix. (Section 2, Q7.)
4. Spore Queen, then Gut Worm, then Capsid Prime. (Section 3.)
5. Elite germs. (Section 2, Q8.)
