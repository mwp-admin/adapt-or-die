import type { AppContext, Scene, SceneParams } from '../app/SceneManager';
import { BodyMap } from '../ui/BodyMap';

/** Body map: a marker per incursion in data, a card, Go. The UI lives in src/ui/BodyMap; this scene just hosts it over the canvas. */
export class MapScene implements Scene {
  readonly id = 'map' as const;
  readonly label = 'Body map';
  private map: BodyMap | null = null;

  enter(ctx: AppContext, _params: SceneParams): void {
    this.map = new BodyMap(
      ctx.town,
      (incursion) => ctx.go('run', { incursion }),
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
