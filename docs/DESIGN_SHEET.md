# Design sheet: town, enemies, bosses, adaptations

Working document for the owner and the Game Director to discuss and lock. Each part has **Now** (what the live
game does, read from `data/` on main 3526997) and **Proposal**. Open questions are numbered **Q1, Q2, ...**, each
with a recommendation. Reply with the number, e.g. "Q3 yes" or "Q5: B".

Status: v6. The owner answered Q2-Q31 (2026-12-18). No open questions.
Sections marked **Locked** are decided; everything else is a proposal.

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
| Heart | Switch Tough germs: germs +25% HP, ore +50% (8 O2, 8 Glu) | Switch Elites: elite germs, ore +50% (6 Fe, 4 Ca) | Switch Boss rage: the Colossus gains an attack, ore +50% (15 Fe, 12 Ca, 1 AA) | Yes: the Fever switches are set in the Heart panel (data/tuning/fever.json). |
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
- L0: Lungs. L1: Gut. L2: Brain (as now). **The World Tree stops at L2** (Q3 locked: B) until a 4th region exists;
  then L3 opens it. Its old L3 ("Harder incursion tiers") is removed.
- Its level gates the other buildings (see Armory).

**Armory: what you fight with (locked)**
- Upgrading the Armory unlocks weapons: L1 Spear, L2 Bow (as now). The Armory is where you pick the run's weapon.
- Each Armory level needs resources **and** the matching World Tree level. Default: Armory Ln needs World Tree Ln.
  While the Tree stops at L2, **Armory L3 needs World Tree L2**.
- L3: one **mastery perk** per weapon (Q4, Q30 locked): Sword **Cleave** (the combo finisher hits all around you),
  Spear **Skewer** (a full flurry ends with a thrust that pierces every germ in a line), Bow **Split** (a charged
  arrow splits into 3 on its first hit). The perk is on for the weapon you pick once the Armory is L3.
- **Armor is cut** (Q2, locked): Chitin Plate and Spiked Membrane are removed from the Armory and the save.

**Gym: who you are (locked: one pick per run)**
- Gym levels unlock character upgrades; you take one into each run. Upgrades change the character: move speed,
  health, weapon speed, dash charges and more.
- **Locked list (Q17):** L1 Vitality (+30 max HP), Swift (+15% move). L2 Cilia (+1 dash charge), Haste (+15% attack
  speed). L3 Metabolism (+25% DNA), Thick Membrane (-20% damage taken).

**Lab: what DNA can build (locked direction)**
- The Lab researches the adaptations your character can meet; research unlocks what you can build with DNA in a run.
- **Locked (Q31):** the Lab unlocks upgrade **rarities** in the Gene Shaper (4.3). L0: Common only. L1: + Uncommon.
  L2: + Rare. L3: + Legendary. Blueprints are removed.

**Heart: how hard you play (locked)**
- The Heart has **Fever switches** you turn on before a run: harder run, bigger rewards. Independent on/off switches, any mix, all off by default.
- L1 Tough germs: germs +25% HP, +50% resources.
- L2 Elites: elite germs, +50% resources.
- L3 Boss rage: the boss gets an extra attack, +50% resources. (All three on = x2.5 resources.)
- Reuses the per-leg scaling from chain-runs. Exact numbers get balanced from playtests.

Open questions:
- ~~Q2~~ Locked: cut armor.
- ~~Q3~~ Locked: B, the World Tree stops at L2 until a 4th region exists.
- ~~Q4~~ Locked: one mastery perk per weapon at Armory L3.
- ~~Q17~~ Locked: Gym list as above.
- ~~Q30~~ Locked: Cleave / Skewer / Split as above.
- ~~Q31~~ Locked: the Lab unlocks rarities.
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

- ~~Q7~~ Locked (owner): **no** per-region germ mix. Every region keeps the same six germs.
- ~~Q8~~ Locked: elite germs later, after adaptations (the Heart's Fever 2 uses a first simple elite).

---

## 3. Bosses

### 3.1 Now

Only the **Colony Colossus** has a fight. The body map (and every chain leg) rolls only bosses listed in
`implementedBosses` in data/meta/config.json, so every site shows the Colossus until another fight exists; add a boss
to that list when its fight is built.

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

- ~~Q9~~ Locked: Spore Queen next, then Gut Worm, then Capsid Prime.
- ~~Q10~~ Locked: the map only rolls bosses that have their own fight. Until the Spore Queen exists, every site
  rolls the Colony Colossus.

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

### 4.2 Direction (owner, v5, locked)

Keep the 10 triggers. A trigger fires an **effect**. Each effect has a **type**, a **variant**, a **rarity**, a
**level**, and **its own triggers**, so effects chain into each other. Everything is bought with DNA at the Gene
Shaper (4.6). There are no card offers any more.

```
Trigger --(chance, from rarity + level)--> Effect (type + variant, level n)
                                            |
                                            +-- the effect's own trigger (on hit / on land / ...) -> Effect -> ...
```

Example chain: "When you dash, fire a bolt at the nearest germ" -> "When your bolt hits, an arc jumps to the
nearest germ" -> "When the arc hits, the germ is set ablaze".

### 4.3 Effects, statuses, drawbacks (locked)

**Effect types**

| Type | What it is | Variants (first set) | Level-ups | Its own triggers |
|---|---|---|---|---|
| **AOE** | an area effect, on a **random germ** (default) | lightning strike (instant); acid bomb (lobbed, leaves an acid pool); fireball (lobbed, leaves a magma pool) | bigger area, +1 strike/bomb, more damage, pool lasts longer | on land, on germ hit, on kill inside |
| **Projectile** | a shot from the player | straight bolt; homing; piercing needle; bouncing | +1 projectile, faster, more damage, +1 pierce/bounce | on hit, on kill, on end of range |
| **Arc** | jumps from the point where it was triggered to the **nearest germ**. Lightning is only its look; other elements are variants | lightning arc; fire arc; frost arc; toxic arc | +1 chain (jumps on to the next nearest germ), +targets (bonus arcs leave the trigger point at once), more damage | **every hit is a new trigger** (on arc hit) |
| **Buff** | a timed boost on the player | damage up, attack speed, move speed, shield | longer, stronger | on start, while active (every 1 s), on end |

**Debuffs (statuses on germs).** Effects and their variants can apply: **Frozen** (slowed, then frozen solid),
**Electrocuted** (stunned in short bursts, shock jumps to touching germs), **Poisoned** (damage over time,
stacks), **Ablaze** (burning damage over time, spreads on death). "Status applied" and "germ dies while affected"
are triggers too.

**Negative effects (on the player).** Some shop upgrades come with a negative effect: a price you pay for more power
(e.g. each trigger costs 1 HP, dashes cost HP, -20% swing damage). The shop shows it on the upgrade. Not every
upgrade has one.

**Rarity and chance.** Each upgrade has a rarity. Rarity sets how likely its trigger fires and how strong it is;
levels raise the chance or other numbers. Starting values (data, balanced from playtests):

| Rarity | Trigger chance | Power | Shop price x |
|---|---|---|---|
| Common | 25% | x1 | x1 |
| Uncommon | 40% | x1.3 | x1.5 |
| Rare | 60% | x1.7 | x2 |
| Legendary | 100% | x2.2 | x3 |

Each level: +10% chance (up to 100%) or a level-up from the table above, as the upgrade defines.

**No caps (owner).** No level cap per effect, no chain depth cap, no limit on how many upgrades you own. If a build
breaks the game, that is part of the game. The only guard is invisible: if one frame has too many triggers, the
extra ones run on the next frame, so the tab never freezes (nothing is dropped).

**Weapon-aware** as now: no swing-only triggers on the bow, and so on. Adaptations do not show on the knight (Q14).

### 4.4 What the shop sells (locked)

No cards. You spend DNA on upgrades at the Gene Shaper. Each item in stock is either:
1. **A fresh upgrade:** "When <trigger>, <effect>" with its rarity.
2. **A level-up** of an upgrade you own.
3. **A chain:** a new effect on the trigger of an effect you own.

Some items carry a negative effect (4.3). The old ranks (x1.4/x1.8) and the generated card names go; handmade
adaptations (Acid Grenade, Infection...) are rebuilt as preset chains.

### 4.5 How the town feeds this (link to 1.2)

- **Lab** unlocks rarities in the shop (Q31).
- **Bosses drop a variant** (Colossus = rockfall as an AOE variant).

Answered (owner, v5):
- Q14 no adaptations on the knight. Q15 no limit. Q16 negative effects stay, on some shop upgrades.
- Q19 Arc = trigger point -> nearest germ, chains, +targets, each hit is a new trigger.
- Q20 negative effects are on the player; germ debuffs are Frozen / Electrocuted / Poisoned / Ablaze.
- Q21, Q22 no caps. Q23 no cards: DNA buys fresh upgrades or level-ups. Q24 replaced by the Gene Shaper (4.6).
- Q25 triggers fire by chance, set by the upgrade's rarity; levels raise the chance or other numbers.

### 4.6 DNA is a currency: the Gene Shaper (owner, v4)

DNA is no longer an XP bar. Germs drop DNA, you carry it as a run currency, and you spend it in **Gene Shaper**
rooms inside the level to adapt. Combat is never paused; the choice happens in a calm room.

- **Level:** a new room type `shop` (today: start, combat, chest, antechamber, boss). How many per level: Q26.
- **HUD:** the DNA bar becomes a DNA counter. No level-up pause, no "full bar" moment.
- **The Gene Shaper:** shows the stock from 4.4 (fresh upgrade, level-up, chain), each with a DNA price. Walk up, press E,
  buy any you can afford. Stock and prices: Q27.
- **Town link:** the Lab decides which rarities can appear in the shop (4.5, Q31).

Questions:
- **Q26.** Gene Shapers per level? *Rec: 1 in the middle of the level + 1 in the antechamber before the boss.*
  **Locked (owner):** 1 per level, in its own extra room off the main path. You can always backtrack to it before
  the boss.
- **Q27.** What it sells? *Rec: 3 cards (Q23 rule applies), prices: new root 10, level up 6 x level, chain 15;
  reroll for 3 DNA (+3 each time); bought cards are not replaced.*
  **Locked (owner):** start with the rec, balance later from playtests.
- **Q28.** DNA after the run? *Rec: carries across chained legs (chain-runs), lost when you go home or die; the
  town economy stays on resources.* **Locked (owner): yes, as rec.**
- **Q29.** Free starter pick? *Rec: no.* **Locked (owner): yes.** At run start the Gene Shaper screen opens
  once with 3 free Common upgrades; you take exactly one.

---

## 5. Suggested build order (after the questions are answered)

1. Town v2: renames, dash 3 s, one weapon per run (done), the Heart (in progress), the Gym pick + armor cut, then
   Armory L3 mastery (Q30) and the Lab (Q31). (Section 1.)
2. Gene Shaper shop (in progress), then adaptations v5: effect types, debuffs, rarity, levels, chains, no caps.
   (Section 4.)
3. Map rolls only real bosses (Q10), then Spore Queen, Gut Worm, Capsid Prime. (Section 3.)
4. Elite germs. (Section 2, Q8.)
