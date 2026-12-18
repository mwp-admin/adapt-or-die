// Boss health bar: top centre, under the cell's own bar, shown while a boss is alive. Listens to the boss's own `ch.events`
// (bossStart | bossHp | bossPhase | bossDead, payload {name, hp, max, phase}); knows nothing else about bosses.
// Styled inline from the HUD variables (src/ui/theme.ts), like the rest of the prototype's HUD.

export interface BossStatusLike {
  name: string;
  hp: number;
  max: number;
  phase: number;
}

type BossEvent = 'bossStart' | 'bossHp' | 'bossPhase' | 'bossDead';

/** Anything with a typed `on` for the four boss events (a Character's `events`). */
export interface BossEventSource {
  on<K extends BossEvent>(type: K, cb: (s: BossStatusLike) => void): () => void;
}

function div(css: string, parent?: HTMLElement): HTMLElement {
  const e = document.createElement('div');
  e.style.cssText = css;
  parent?.appendChild(e);
  return e;
}

const PHASE_COLOR = ['linear-gradient(90deg,#7a1020,var(--danger))', 'linear-gradient(90deg,#b8420c,#ff8a3d)'];

export class BossBar {
  private root = div('position:fixed;left:50%;top:52px;transform:translateX(-50%);width:min(520px,60vw);display:none;pointer-events:none;z-index:20;color:var(--text)');
  private head = div('display:flex;justify-content:space-between;margin-bottom:4px;font:800 14px var(--hud-display);letter-spacing:.12em;text-transform:uppercase;text-shadow:0 1px 3px #000,0 0 8px #000', this.root);
  private nameEl = div('', this.head);
  private phaseEl = div('color:var(--dim)', this.head);
  private bar = div('position:relative;height:16px;background:#12070e;border:1px solid var(--edge);border-radius:8px;overflow:hidden;box-shadow:inset 0 2px 4px #000a,0 2px 8px #0008', this.root);
  private fill = div('height:100%;width:100%;transition:width .15s;border-radius:8px', this.bar);
  private offs: (() => void)[] = [];
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(parent: HTMLElement = document.body) {
    div('position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(#ffffff40,#ffffff00)', this.bar);
    this.root.id = 'boss-bar';
    parent.appendChild(this.root);
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** Follow a boss. Replaces any boss already tracked. Returns a detach function. */
  track(source: BossEventSource): () => void {
    this.detach();
    this.offs = [
      source.on('bossStart', (s) => this.show(s)),
      source.on('bossHp', (s) => this.update(s)),
      source.on('bossPhase', (s) => {
        this.update(s);
        this.flash();
      }),
      source.on('bossDead', () => this.hide()),
    ];
    return () => this.detach();
  }

  detach(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.hide();
  }

  private show(s: BossStatusLike): void {
    this.root.style.display = 'block';
    this.update(s);
  }

  private update(s: BossStatusLike): void {
    const frac = s.max > 0 ? Math.min(1, Math.max(0, s.hp / s.max)) : 0;
    this.nameEl.textContent = s.name;
    this.phaseEl.textContent = s.phase > 0 ? `Phase ${s.phase + 1}` : '';
    this.fill.style.width = `${(frac * 100).toFixed(1)}%`;
    this.fill.style.background = PHASE_COLOR[Math.min(s.phase, PHASE_COLOR.length - 1)]!;
    this.root.dataset.phase = String(s.phase);
    this.root.dataset.hp = String(Math.round(s.hp));
  }

  /** A white ring pulses once on the bar when the boss changes phase. */
  private flash(): void {
    clearTimeout(this.flashTimer);
    this.bar.style.boxShadow = 'inset 0 2px 4px #000a,0 0 0 8px #fff8';
    this.flashTimer = setTimeout(() => (this.bar.style.boxShadow = 'inset 0 2px 4px #000a,0 2px 8px #0008'), 250);
  }

  private hide(): void {
    this.root.style.display = 'none';
  }
}
