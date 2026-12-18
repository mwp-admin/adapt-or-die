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
}

export const MODELS: readonly ViewModel[] = [
  { file: 'models/charview/s1_sword.glb', height: 2, turn: 0 },
  { file: 'models/charview/s1_spear.glb', height: 3.2, turn: 0 },
  { file: 'models/charview/s1_bow.glb', height: 2, turn: 0 },
];
