import type { AppContext, Scene, SceneParams } from '../app/SceneManager';

/**
 * The fight, as a scene. The sim, camera and drawing live in main.ts; this is the hand-off: entering the scene starts a
 * run (`start`), and the run ends when main.ts asks the manager for the town again. Keeping it this thin means the
 * run loop can change (waves, generated level, incursions) without touching the hub.
 */
export class RunScene implements Scene {
  readonly id = 'run' as const;
  readonly label = 'Run';

  constructor(private hooks: { start(params: SceneParams): void }) {}

  enter(_ctx: AppContext, params: SceneParams): void {
    this.hooks.start(params);
  }
  update(): void {}
  render(): void {}
  exit(): void {}
}
