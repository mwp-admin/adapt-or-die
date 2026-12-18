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
}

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
