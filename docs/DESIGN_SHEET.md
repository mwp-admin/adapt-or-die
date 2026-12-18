# Design sheet: town, enemies, bosses, adaptations

Working document for the owner and the Game Director to discuss and lock. Each part has **Now** (what the live
game does, read from `data/` on main 3526997) and **Proposal**. Open questions are numbered **Q1, Q2, ...**, each
with a recommendation. Reply with the number, e.g. "Q3 yes" or "Q5: B".

Status: DRAFT v1, nothing here is locked yet.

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
| Medicine Lab | Antibiotic (+50% dmg, 12 s) | Adrenaline (+30% speed, 10 s), Painkiller (-50% dmg taken, 10 s) | Medicines last +50% | **No.** No way to take or use a medicine in a run. |
| Adaptation Lab | Build common blueprints | Build rare blueprints | Build exotic blueprints | **No.** Bosses drop blueprints into the save, but built blueprints never reach the DNA offer. |

So today the loop "earn resources -> upgrade town -> stronger next run" works only through the Tree (new regions) and
the Armory (new weapons). This is the biggest gap in the game.

### 1.2 Proposal

One rule for every building: **each level must change the next run in a way you can feel and name.** No level that
"does nothing yet", and no in-game text for things that don't exist.

**Bloodstream Tree: where you can go**
- L0: Lungs. L1: Gut. L2: Brain (as now).
- L3: **Deep start.** You can start a run at Depth 2 (tougher germs, +50% ore per node). Replaces "harder tiers".
- Every level also adds +1 run site per region on the body map (4-6 -> 5-7 -> ...).

**Armory: what you fight with**
- L1: Spear. L2: Bow (as now).
- Armor (Q2): either wire it in (one armor slot, picked in the Armory like weapons) or cut it.
- L3: **Weapon mastery.** Each weapon gets one mastery perk, e.g. Sword: the 3rd swing sends a short wave. Spear:
  the flurry's last thrust pierces. Bow: charged shots split on the first wall hit. Exact perks go in the weapons pass.

**Marrow Gym: who you are (permanent stats)**
- Keep the five upgrades as they are and **wire them in** (HP, damage, dash charges, move speed, DNA gain).
- Levels gate which upgrades you can buy (as now). Costs stay data-driven.

**Medicine Lab: an emergency button**
- Wire medicines in as a **consumable on one key** (R / pad Y). You start each run with doses.
- L1: Antibiotic, 1 dose. L2: + Adrenaline and Painkiller, pick 1 to carry, 2 doses. L3: 3 doses, +50% duration.

**Adaptation Lab: shapes your DNA offers** (ties into section 4)
- L1: **Reroll**: once per run, reroll a DNA offer.
- L2: **4 choices** per DNA offer instead of 3, and boss parts (4.4) you bring home can be built here.
- L3: **Seed**: start each run with one adaptation you choose from those you have built.

Open questions:
- **Q1.** Wire Marrow Gym, Medicine Lab and Adaptation Lab in before anything else in this sheet? *Rec: yes, it's
  the core loop and the content already exists.*
- **Q2.** Armor: wire it in (an armor slot in the Armory) or cut it? *Rec: cut for now. Fewer systems, and the Gym
  already covers "tankier".*
- **Q3.** Tree L3 = Deep start (begin at Depth 2)? *Rec: yes.*
- **Q4.** Armory L3 = one mastery perk per weapon? *Rec: yes.*
- **Q5.** Medicine as a key with doses per run? *Rec: yes.*
- **Q6.** Adaptation Lab levels = reroll / 4 choices / seed? *Rec: yes.*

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

### 4.2 Proposal: the card formula

```
Adaptation = Trigger  [+ Condition]  -> Payload  [+ Modifier x0-2]  [+ Drawback]  x Rank
       or  = Boost                                                  [+ Drawback]  x Rank
```

Read as a sentence: **"When a shot hits (Trigger), if the germ is infected (Condition), fire 3 spores
(Payload) that home in (Modifier)."** The card text is built from the parts' text, as it already is.

Each part carries a **power** number. The card's power = trigger frequency x payload strength x modifiers. A rare
trigger (combo finisher, every 3 s) gets a stronger payload than a constant one (every hit). A drawback raises the
budget. This keeps any random combination roughly balanced without hand-tuning every pair.

### 4.3 The parts

**A. Triggers: when it happens.** Existing 10, plus:
| New trigger | Text | Notes |
|---|---|---|
| charged | "When you release a charged attack" | bow/spear/sword hold, power scales with charge |
| secondary | "When you use your secondary" | slam / harpoon / volley |
| perfect_dash | "When you dash through an attack" | rewards skill, high power |
| low_hp | "While below 30% HP, every 2 s" | comeback |
| room_clear | "When a chamber is cleared" | rare, big payload |
| nth_hit | "Every 5th hit" | rhythm, reliable |
| status_applied | "When you infect / burn / slow a germ" | the main combo glue (see E) |
| pierce | "When an arrow passes through a germ" | bow identity |
| ore_break | "When you break an ore node" | ties into resources |

**B. Conditions (new, optional): only if...** Each one narrows the trigger and raises the power.
- target is infected / acid / burning / slowed / marked (status checks)
- target is big (Brute, boss)
- you are below 50% HP / at full HP
- germ is within 3 m / beyond 8 m
- you are standing still / moving
- first hit on that germ

**C. Payloads: what happens.** Existing 6, plus:
| New payload | What it does |
|---|---|
| puddle | leaves a zone: acid (slow + DoT), lava (DoT), or glue (heavy slow) |
| orbiter | a cell that circles you and hits germs it touches (duration or permanent per rank) |
| phage | summons a small ally that chases germs for 6 s |
| mark | the germ takes +25% damage for 4 s |
| pull | a vortex that drags germs to a point for 1 s |
| shield | gives you a shield that blocks the next hit |
| heal | heals you for a small amount (low weight, capped) |
| rockfall | (Colossus part) rocks fall on nearby germs |
| beam | a short line beam toward the aim |

**D. Modifiers (new, 0-2 per card): how it behaves.** They attach to the payload:
homing · pierces · splits on hit (x2 smaller) · chains +1 · bigger area · lasts longer · leaves a puddle on impact ·
applies a status (infect / acid / burn / slow / mark) · knocks back · pulls in · repeats once after 0.5 s.

**E. Statuses: the glue.** Five shared statuses that payloads apply and conditions check:
| Status | Effect | Already in game |
|---|---|---|
| infected | DoT, spreads to a nearby germ on death | yes (Infection) |
| acid | DoT + slow | yes (acid puddles) |
| burning (lava) | stronger DoT, short | yes (Colossus lava) |
| slowed | -50% move and attack speed | partly (puddle slow) |
| marked | takes +25% damage | no |

Example combo across three cards: "Hits infect" + "When you infect a germ, mark it" + "If the germ is marked,
spores home in". None of those cards is strong alone; together they are a build.

**F. Boosts: stat cards.** Existing 9, plus: dash distance/cooldown, move speed, max HP, DNA magnet radius, charge
speed, status duration, status damage. Weapon-aware as now.

**G. Drawbacks: the risky price.** Existing 4, plus: -15% move speed, max HP -20, germs move 10% faster, -25% DNA,
your own blasts hurt you more. Max 1 risky card per offer (as now).

**H. Rank and look.** Taking the same card again ranks it up (x1.4, x1.8), as now. Each part has a look (body
part, colour). The knight doesn't show adaptation looks yet; see Q14.

### 4.4 How the town feeds this (link to 1.2)

- **Starter pool:** about half the parts are available from the first run.
- **Adaptation Lab** builds more parts into the pool (blueprints = parts, not whole cards).
- **Bosses drop a part** (their signature: Colossus = rockfall payload). The first win drops the blueprint; you build
  it in the Lab; from then on it can show up in DNA offers.
- **Handmade adaptations** stay as rare "named" cards (Acid Grenade, Infection...), hand-tuned and always strong.

### 4.5 Count

Triggers 19 x (Condition 10 + none) x Payloads 15 x Modifiers (11 choose 0-2, about 67 combinations) x ranks, plus
boosts and drawbacks. That is well over 100,000 distinct cards, and each one reads as a plain sentence and stays
inside a power budget.

Open questions:
- **Q11.** Card formula as in 4.2 (Trigger + Condition -> Payload + Modifiers, power budget)? *Rec: yes.*
- **Q12.** Statuses as the glue (5 statuses, conditions check them)? *Rec: yes, it's what turns random cards into
  builds.*
- **Q13.** Lab builds *parts* and bosses drop *parts* (not whole cards)? *Rec: yes.*
- **Q14.** Should adaptations show on the knight (glows, spikes, orbiting cells)? *Rec: yes but later, as a polish
  pass. Readable text comes first.*
- **Q15.** Limit on adaptations per run? *Rec: no limit. Ranks and the DNA cost curve already slow it down.*
- **Q16.** Keep risky cards with drawbacks? *Rec: yes, max 1 per offer, as now.*

---

## 5. Suggested build order (after the questions are answered)

1. Wire the town: Gym stats, Medicine key, Lab reroll / 4 choices / seed, blueprints into the DNA pool. Fix region
   germ text. (Section 1, Q1-Q6.)
2. Adaptations v2: statuses, conditions, modifiers, new triggers and payloads, power budget. (Section 4.)
3. Per-region germ mix. (Section 2, Q7.)
4. Spore Queen, then Gut Worm, then Capsid Prime. (Section 3.)
5. Elite germs. (Section 2, Q8.)
