// Authored poses for knight_clips.mjs. World-space euler deltas (degrees, XYZ) over the idle stance; +x = the knight's left,
// +y up, +z forward. Hanging limbs: -x swings forward, +x back; the right arm goes out sideways with -z. Spine/hips: +x leans
// forward, +y brings the right side forward. `hips` moves the hips (cm), `aim` points the held weapon's tip (world), `roll` spins it.
const sin = (d) => Math.sin((d * Math.PI) / 180);
/** sums poses bone by bone (aim and roll: the last one wins) */
const P = (...ps) => {
  const o = {};
  for (const p of ps) for (const [k, v] of Object.entries(p)) {
    if (k === 'aim' || k === 'roll' || k.endsWith('>')) o[k] = v;
    else o[k] = o[k] ? o[k].map((x, i) => x + v[i]) : [...v];
  }
  return o;
};
/** both knees bent, feet planted: the hips sink `d` cm, thighs forward `a`, shins back, feet level */
const crouch = (a, d) => ({ hips: [0, -d, -8 * sin(a)], RightUpLeg: [-a, 0, 0], RightLeg: [2 * a, 0, 0], RightFoot: [-a, 0, 0], LeftUpLeg: [-a, 0, 0], LeftLeg: [2 * a, 0, 0], LeftFoot: [-a, 0, 0] });
/** a lunge: right foot forward `f`, left foot back `b`, knees bent */
const lunge = (f, b, d) => ({ hips: [0, -d, 0], RightUpLeg: [-f, 0, 0], RightLeg: [f * 1.5, 0, 0], RightFoot: [-f * 0.5, 0, 0], LeftUpLeg: [b, 0, 0], LeftLeg: [b * 0.7, 0, 0], LeftFoot: [-b * 0.7, 0, 0] });
const FWD = [0, 0.12, 1];
const hold = (t, pose, ease) => ({ t, pose, ease });

// ---- spear: the tip stays pointed down the thrust line whatever the arm does (aim)
const coil1 = P({ aim: FWD, Hips: [0, -22, 0], Spine02: [-5, -12, 0], RightArm: [30, 0, 0], RightForeArm: [-40, 0, 0], LeftArm: [-30, 0, 0] }, lunge(-5, 10, 3), { hips: [0, 0, -5] });
const jab1 = P({ aim: FWD, Hips: [6, 22, 0], Spine02: [8, 12, 0], RightArm: [-75, 0, 0], LeftArm: [-30, 0, 10] }, lunge(30, 18, 6), { hips: [0, 0, 10] });
const coil2 = P({ aim: [0, 0.35, 1], Hips: [-6, 14, 0], Spine02: [-4, 10, 0], RightArm: [18, 0, 0], RightForeArm: [-30, 0, 0], LeftArm: [-40, 0, -8] }, lunge(8, 14, 6), { hips: [0, 0, -4] });
const jab2 = P({ aim: [0, 0.2, 1], Hips: [10, -20, 0], Spine02: [10, -14, 0], RightArm: [-82, 0, -6], LeftArm: [-20, 0, 6] }, lunge(34, 20, 8), { hips: [0, 0, 8] });
const coil3 = P({ aim: [0, 0.3, 1], Hips: [-8, -30, 0], Spine02: [-4, -14, 0], RightArm: [38, 0, 0], RightForeArm: [-30, 0, 0], LeftArm: [-55, 0, 14], Head: [0, 10, 0] }, lunge(-6, 22, 10), { hips: [0, 0, -7] });
const jab3 = P({ aim: [0, 0.05, 1], Hips: [8, 30, 0], Spine02: [6, 14, 0], Head: [-14, -10, 0], RightArm: [-88, 0, 0], LeftArm: [30, 0, 24] }, lunge(52, 30, 17), { hips: [0, 0, 8] });

// ---- bow: the right hand holds the bow out (tip up, belly forward), the left hand draws the string to the cheek.
// Limbs are posed by direction (`Bone>`: the bone points that way): the arm lines are what the eye reads.
const stance = { Hips: [0, 30, 0], Spine02: [0, 10, 0], Head: [0, -32, 0] };
const bowHand = { aim: [0, 1, 0.05], roll: 0, 'RightArm>': [-0.12, 0.1, 1], 'RightForeArm>': [-0.12, 0.1, 1] };
const nock = P(stance, bowHand, { 'LeftArm>': [0.2, 0.1, 1], 'LeftForeArm>': [0.15, 0.1, 1] });
const full = P(stance, bowHand, { 'LeftArm>': [0.82, 0.12, -0.57], 'LeftForeArm>': [-0.9, 0.25, 0.35] }, crouch(10, 3));
const loosed = P(stance, { aim: [0, 1, 0.12], roll: 0, 'RightArm>': [-0.1, 0.3, 1], 'RightForeArm>': [-0.1, 0.3, 1], 'LeftArm>': [0.9, 0.2, -0.4], 'LeftForeArm>': [0.95, 0.1, -0.3], Spine02: [-6, 0, 0] }, crouch(10, 3));
const BOW0 = { aim: [0, 0.3, 1], roll: 0 };

export const CLIPS = {
  thrust_1: { grip: 'spear', keys: [hold(0, { aim: FWD }), hold(0.18, coil1), hold(0.3, jab1, 'snap'), hold(0.6, { aim: FWD }, 'out')] },
  thrust_2: { grip: 'spear', keys: [hold(0, { aim: FWD }), hold(0.18, coil2), hold(0.3, jab2, 'snap'), hold(0.6, { aim: FWD }, 'out')] },
  thrust_3: { grip: 'spear', keys: [hold(0, { aim: FWD }), hold(0.22, coil3), hold(0.32, jab3, 'snap'), hold(0.75, jab3), hold(1.15, { aim: FWD }, 'io')] },
  // charge: the coil of the finisher, deeper and deeper, trembling at the end (the file's last frame is held)
  thrust_charge: { grip: 'spear', keys: [hold(0, { aim: FWD }), hold(0.5, coil3, 'out'), hold(0.58, P(coil3, { hips: [0.6, -0.6, 0] })), hold(0.66, P(coil3, { hips: [-0.6, 0.4, 0.4] })), hold(0.74, P(coil3, { hips: [0.5, -0.5, -0.3] })), hold(0.82, coil3)] },
  harpoon: { grip: 'spear', keys: [hold(0, { aim: FWD }), hold(0.2, P({ aim: [0, 0.8, 1], Hips: [-10, -20, 0], Spine02: [-14, -10, 0], RightArm: [10, 0, -30], RightForeArm: [-70, 0, 0], LeftArm: [-70, 0, 18] }, lunge(-4, 12, 4))), hold(0.3, P({ aim: [0, 0.1, 1], Hips: [14, 22, 0], Spine02: [14, 10, 0], RightArm: [-70, 0, 0], LeftArm: [30, 0, 20] }, lunge(34, 18, 8)), 'snap'), hold(0.75, { aim: FWD }, 'out')] },
  bow_draw: { grip: 'bow', keys: [hold(0, BOW0), hold(0.2, nock, 'out'), hold(0.7, full, 'io'), hold(0.78, P(full, { hips: [0.4, 0, 0] })), hold(0.86, P(full, { hips: [-0.4, 0.3, 0] })), hold(0.94, P(full, { hips: [0.3, -0.3, 0] })), hold(1.02, full)] },
  bow_shot: { grip: 'bow', keys: [hold(0, BOW0), hold(0.1, nock, 'out'), hold(0.3, full, 'io'), hold(0.36, loosed, 'snap'), hold(0.9, BOW0, 'io')] },
  bow_release: { grip: 'bow', keys: [hold(0, full), hold(0.06, loosed, 'snap'), hold(0.55, BOW0, 'io')] },
  // ---- jump and air (the sword hangs ready, tip forward-down)
  jump_start: { grip: 'sword', keys: [
    hold(0, { aim: [0, -0.2, 1] }),
    hold(0.1, P(crouch(55, 15), { aim: [0, -0.3, 1], Spine02: [20, 0, 0], 'RightArm>': [-0.4, -0.5, -0.8], 'LeftArm>': [0.4, -0.5, -0.8] }), 'out'),
    hold(0.26, P(crouch(6, 0), { hips: [0, 5, 0], aim: [0, 0.3, 1], Spine02: [-8, 0, 0], 'RightArm>': [-0.5, 0.9, 0.3], 'LeftArm>': [0.5, 0.9, 0.3], 'RightForeArm>': [-0.5, 0.9, 0.3], 'LeftForeArm>': [0.5, 0.9, 0.3], RightUpLeg: [14, 0, 0], LeftUpLeg: [-14, 0, 0] }), 'snap'),
  ] },
  air: { grip: 'sword', keys: [
    hold(0, P(crouch(22, 4), { aim: [0, 0.2, 1], 'RightArm>': [-1, 0.45, 0.2], 'LeftArm>': [1, 0.45, 0.2], Spine02: [6, 0, 0], RightUpLeg: [14, 0, 0], LeftUpLeg: [-18, 0, 0] })),
    hold(0.4, P(crouch(28, 6), { aim: [0, 0.3, 1], 'RightArm>': [-0.9, 0.8, 0.15], 'LeftArm>': [0.9, 0.8, 0.15], Spine02: [2, 0, 0], RightUpLeg: [20, 0, 0], LeftUpLeg: [-10, 0, 0] })),
    hold(0.8, P(crouch(22, 4), { aim: [0, 0.2, 1], 'RightArm>': [-1, 0.45, 0.2], 'LeftArm>': [1, 0.45, 0.2], Spine02: [6, 0, 0], RightUpLeg: [14, 0, 0], LeftUpLeg: [-18, 0, 0] })),
  ] },
  // ---- slams: crouch -> sword overhead -> dive -> land
  slam_crouch: { grip: 'sword', keys: [hold(0, { aim: [0, -0.2, 1] }), hold(0.12, P(crouch(45, 13), { aim: [0, 0.6, 0.5], Spine02: [12, 0, 0], 'RightArm>': [-0.3, 0.3, -0.9], 'LeftArm>': [0.3, 0.3, -0.9] }), 'out')] },
  slam_raise: { grip: 'sword', keys: [hold(0, P(crouch(25, 6), { aim: [0, 0.2, 1] })), hold(0.2, P(crouch(14, 2), { aim: [0, 1, 0.1], Spine02: [-14, 0, 0], 'RightArm>': [-0.12, 1, 0.05], 'LeftArm>': [0.12, 1, 0.05], 'RightForeArm>': [-0.08, 1, 0.05], 'LeftForeArm>': [0.08, 1, 0.05], RightUpLeg: [12, 0, 0], LeftUpLeg: [4, 0, 0] }), 'out')] },
  slam_dive: { grip: 'sword', keys: [
    hold(0, P({ aim: [0, -1, 0.4], Spine02: [30, 0, 0], Hips: [14, 0, 0], 'RightArm>': [-0.1, -0.6, 0.8], 'LeftArm>': [0.1, -0.6, 0.8], 'RightForeArm>': [-0.1, -0.6, 0.8], 'LeftForeArm>': [0.1, -0.6, 0.8], RightUpLeg: [22, 0, 0], RightLeg: [30, 0, 0], LeftUpLeg: [14, 0, 0], LeftLeg: [26, 0, 0] })),
    hold(0.2, P({ aim: [0, -1, 0.35], Spine02: [34, 0, 0], Hips: [16, 0, 0], 'RightArm>': [-0.1, -0.7, 0.7], 'LeftArm>': [0.1, -0.7, 0.7], 'RightForeArm>': [-0.1, -0.7, 0.7], 'LeftForeArm>': [0.1, -0.7, 0.7], RightUpLeg: [26, 0, 0], RightLeg: [34, 0, 0], LeftUpLeg: [16, 0, 0], LeftLeg: [30, 0, 0] })),
    hold(0.4, P({ aim: [0, -1, 0.4], Spine02: [30, 0, 0], Hips: [14, 0, 0], 'RightArm>': [-0.1, -0.6, 0.8], 'LeftArm>': [0.1, -0.6, 0.8], 'RightForeArm>': [-0.1, -0.6, 0.8], 'LeftForeArm>': [0.1, -0.6, 0.8], RightUpLeg: [22, 0, 0], RightLeg: [30, 0, 0], LeftUpLeg: [14, 0, 0], LeftLeg: [26, 0, 0] })),
  ] },
  slam_impact: { grip: 'sword', keys: [
    hold(0, P(crouch(55, 17), { aim: [0, -0.8, 0.6], Spine02: [22, 0, 0], 'RightArm>': [-0.1, -0.8, 0.6], 'LeftArm>': [0.1, -0.8, 0.6], 'RightForeArm>': [-0.1, -0.8, 0.6], 'LeftForeArm>': [0.1, -0.8, 0.6] })),
    hold(0.3, P(crouch(55, 17), { aim: [0, -0.8, 0.6], Spine02: [22, 0, 0], 'RightArm>': [-0.1, -0.8, 0.6], 'LeftArm>': [0.1, -0.8, 0.6], 'RightForeArm>': [-0.1, -0.8, 0.6], 'LeftForeArm>': [0.1, -0.8, 0.6] })),
    hold(0.75, { aim: [0, -0.2, 1] }, 'io'),
  ] },
  // ---- weapon switch: the weapon arm flicks up and round, the body rocks with it (the weapon's own flourish is in weaponfx)
  weapon_switch: { upper: true, keys: [hold(0, {}), hold(0.1, { Spine02: [-4, -10, 0], 'RightArm>': [-0.45, 0.85, 0.3], 'RightForeArm>': [-0.2, 1, 0.1], 'LeftArm>': [0.35, -0.8, 0.3] }, 'out'), hold(0.22, { Spine02: [4, 12, 0], 'RightArm>': [-0.6, 0.1, 0.8], 'RightForeArm>': [-0.4, 0.2, 0.9], 'LeftArm>': [0.3, -0.7, 0.4] }, 'io'), hold(0.4, {}, 'io')] },
};
