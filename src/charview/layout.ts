// What charview.html shows: three S1 beans on a plain floor. Floor colour is complementary to the character (white body, cyan visor).
export const FLOOR = 0xb9633a;
/** Metres between the three characters along screen-right. */
export const SPACING = 3.2;

export interface ViewModel {
  /** Under public/. */
  file: string;
  /** Metres, whole model bounding box (weapon included). Set per model so the three bodies come out the same size (a long spear would otherwise shrink its wearer). */
  height: number;
  /** Extra yaw (radians) on top of "facing the camera". */
  turn: number;
  /** Caption under the model (sets with labels only). */
  label?: string;
  /** Animation clip to loop (rigged sets only). */
  clip?: string;
  /** Weapon held in the hand (?set=v5). */
  weapon?: WeaponKey;
  /** Grid cell (?set=v5): column along screen-right, row down the screen. */
  cell?: { col: number; row: number };
}

export type WeaponKey = 'sword' | 'spear' | 'bow';

/** How a v3 weapon GLB is held by the v4 rigged bean (?set=v5). */
export interface WeaponSpec {
  file: string;
  /** Hand bone the weapon is parented to. */
  hand: 'RightHand' | 'LeftHand';
  /** Metres, whole bounding box, in the same units as the bean's 2 m (the v3 viewer's heights). */
  height: number;
  /** Where along the weapon's height (0 = bottom, 1 = top) the fist closes. */
  grip: number;
  /** Metres from the hand joint to the grip, in the bean's own frame with the idle clip at frame 0 (x = its left, y = up, z = forward). */
  offset: [number, number, number];
  /** Degrees (XYZ euler) turning the upright weapon in that frame; +x tips the top forward. */
  rot: [number, number, number];
  /** Keep the weapon at that bean-frame orientation in every clip (the hand still carries it). For a bow, whose run pose would otherwise lay it flat. */
  upright?: boolean;
}

/** Distance between rows of the v5 grid, metres along the floor. */
export const ROW_SPACING = 2.6;


export const MODELS: readonly ViewModel[] = [
  { file: 'models/charview/s1_sword.glb', height: 2, turn: 0 },
  { file: 'models/charview/s1_spear.glb', height: 3.2, turn: 0 },
  { file: 'models/charview/s1_bow.glb', height: 2, turn: 0 },
];

/** ?set=v3: the unarmed S1 bean and the three weapons the Meshy image-to-3d made from the v3 concept images, each on its own and labelled. Heights are the whole bounding box, in metres. */
export const MODELS_V3: readonly ViewModel[] = [
  { file: 'models/style/v3/bean_s1.glb', height: 2, turn: 0, label: 'S1 unarmed' },
  { file: 'models/style/v3/weapon_sword.glb', height: 1.5, turn: 0, label: 'sword' },
  { file: 'models/style/v3/weapon_spear.glb', height: 3, turn: 0, label: 'spear' },
  { file: 'models/style/v3/weapon_bow.glb', height: 1.4, turn: 0, label: 'bow' },
];

/** ?set=v4: the rigged bean, the same GLB twice, each looping one clip. */
export const MODELS_V4: readonly ViewModel[] = [
  { file: 'models/style/v4/bean_s1_rigged.glb', height: 2, turn: 0, label: 'IDLE', clip: 'idle' },
  { file: 'models/style/v4/bean_s1_rigged.glb', height: 2, turn: 0, label: 'RUN', clip: 'run' },
];

export const WEAPONS: Record<WeaponKey, WeaponSpec> = {
  sword: { file: 'models/style/v3/weapon_sword.glb', hand: 'RightHand', height: 1.5, grip: 0.12, offset: [0, 0, 0], rot: [10, 0, 25] },
  spear: { file: 'models/style/v3/weapon_spear.glb', hand: 'RightHand', height: 3, grip: 0.35, offset: [0, 0, 0], rot: [15, 0, 0] },
  bow: { file: 'models/style/v3/weapon_bow.glb', hand: 'LeftHand', height: 1.4, grip: 0.5, offset: [0.2, 0.12, 0.04], rot: [0, 90, 0], upright: true },
};

/** ?set=v5: the one rigged bean, six times: rows sword / spear / bow, columns idle / run. */
export const MODELS_V5: readonly ViewModel[] = (['sword', 'spear', 'bow'] as const).flatMap((weapon, row) =>
  (['idle', 'run'] as const).map((clip, col) => ({
    file: 'models/style/v4/bean_s1_rigged.glb',
    height: 2,
    turn: 0,
    label: `${weapon.toUpperCase()} · ${clip.toUpperCase()}`,
    clip,
    weapon,
    cell: { col, row },
  })),
);
