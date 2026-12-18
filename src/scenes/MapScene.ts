import type { AppContext, Scene, SceneParams } from '../app/SceneManager';
import { BodyMap } from '../ui/BodyMap';

/** Body map: hover shapes per incursion in data; click one to go into its picture, click a run site to start the run. The UI lives in src/ui/BodyMap; this scene just hosts it over the canvas. */
export class MapScene implements Scene {
  readonly id = 'map' as const;
  readonly label = 'Body map';
  private map: BodyMap | null = null;

  enter(ctx: AppContext, _params: SceneParams): void {
    this.map = new BodyMap(
      ctx.town,
      (incursion, site) => ctx.go('run', { incursion, site }),
      () => ctx.go('town'),
    );
    document.body.appendChild(this.map.root);
  }

  /** Test/debug: the map in view, if any. */
  get view(): BodyMap | null {
    return this.map;
  }

  update(): void {}
  render(): void {}

  exit(): void {
    this.map?.destroy();
    this.map = null;
  }
}
