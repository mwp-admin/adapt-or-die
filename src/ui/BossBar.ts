// Boss health bar: top centre (the last-hit enemy bar sits right below it), shown while a boss is alive. Listens to the boss's own `ch.events`
// (bossStart | bossHp | bossPhase | bossDead, payload {name, hp, max, phase}); knows nothing else about bosses.
// A name plate over a bar with a notch at each phase threshold; it drops in when the boss starts, the bar filling up, and a
// phase change cracks the notch and calls the phase out. Styled from the HUD variables (src/ui/theme.ts, the .hud-boss rules).
import { icon } from './icons';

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

function div(css: string, parent?: HTMLElement, cls?: string): HTMLElement {
  const e = document.createElement('div');
  e.style.cssText = css;
  if (cls) e.className = cls;
  parent?.appendChild(e);
  return e;
}

const PHASE_COLOR = ['linear-gradient(90deg,#7a1020,var(--danger))', 'linear-gradient(90deg,#b8420c,#ff8a3d)', 'linear-gradient(90deg,#8a1c8f,#ff5cd0)'];
/** the bar fills up over this long when the boss appears; hits move it faster afterwards */
const ENTRANCE_MS = 900;
const FILL_EASE = 'width .15s';

export class BossBar {
  private root = div('position:fixed;left:50%;top:14px;transform:translateX(-50%);width:min(520px,60vw);display:none;pointer-events:none;z-index:20;color:var(--text)', undefined, 'hud-boss-root');
  private plate = div('', this.root, 'hud-boss');
  private head = div('display:flex;align-items:center;gap:8px;margin-bottom:6px', this.plate);
  private nameEl = div('', this.head, 'hud-boss-name');
  private phaseEl = div('margin-left:auto;white-space:nowrap;font:800 12px var(--hud-body);letter-spacing:.2em;color:var(--dim);text-transform:uppercase;text-shadow:0 1px 3px #000', this.head, 'hud-boss-phase');
  private bar = div('position:relative;height:18px;background:#12070e;border:1px solid var(--edge);border-radius:9px;box-shadow:inset 0 2px 4px #000a', this.plate);
  private clip = div('position:absolute;inset:0;border-radius:8px;overflow:hidden', this.bar);
  private trail = div(`position:absolute;left:0;top:0;height:100%;width:100%;background:var(--trail);opacity:.85;transition:width .5s ease-out .35s`, this.clip);
  private fill = div(`position:absolute;left:0;top:0;height:100%;width:100%;transition:${FILL_EASE};border-radius:8px`, this.clip);
  private notches = div('position:absolute;inset:0', this.bar);
  private call = div('position:absolute;left:0;right:0;top:calc(100% + 10px);text-align:center;font:44px var(--hud-display);letter-spacing:.18em;opacity:0;text-shadow:0 3px 0 #0006,0 0 14px #000,0 0 24px var(--danger)', this.plate);
  private offs: (() => void)[] = [];
  private notchEls: HTMLElement[] = [];
  private thresholds: number[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private fadeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(parent: HTMLElement = document.body) {
    div('position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(#ffffff40,#ffffff00);border-radius:8px 8px 0 0;z-index:1', this.clip);
    const skull = div('width:22px;height:22px;color:var(--danger);filter:drop-shadow(0 0 6px var(--danger))', this.head);
    skull.innerHTML = icon('boss');
    this.head.prepend(skull);
    this.root.id = 'boss-bar';
    parent.appendChild(this.root);
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** the bar's lower edge on screen, in px (the last-hit enemy bar hangs from it) */
  get bottom(): number {
    return this.root.getBoundingClientRect().bottom;
  }

  /**
   * Follow a boss. Replaces any boss already tracked. `phaseAt` are the HP fractions where the later phases begin (the boss's data
   * says: 0.5 for a second phase at half health); each gets a notch on the bar. Returns a detach function.
   */
  track(source: BossEventSource, phaseAt: readonly number[] = []): () => void {
    this.detach();
    this.thresholds = [...phaseAt];
    this.drawNotches();
    this.offs = [
      source.on('bossStart', (s) => this.show(s)),
      source.on('bossHp', (s) => this.update(s)),
      source.on('bossPhase', (s) => {
        this.update(s);
        this.phaseChange(s);
      }),
      source.on('bossDead', () => this.leave()),
    ];
    return () => this.detach();
  }

  detach(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.hide();
  }

  private drawNotches(): void {
    this.notches.replaceChildren();
    this.notchEls = this.thresholds.map((f) => {
      const n = div(`position:absolute;top:-3px;bottom:-3px;left:${(f * 100).toFixed(1)}%;width:0`, this.notches, 'hud-boss-notch');
      div('', n, 'hud-boss-notch-mark');
      return n;
    });
  }

  private show(s: BossStatusLike): void {
    this.clearTimers();
    this.root.style.display = 'block';
    document.body.classList.add('boss-on');
    this.plate.classList.remove('hud-boss-out', 'hud-boss-shake');
    this.replay(this.plate, 'hud-boss-in');
    this.replay(this.nameEl, 'hud-boss-name-in');
    // the bar fills up from empty, trail and all, then settles into the quick hit-by-hit motion
    for (const e of [this.fill, this.trail]) e.style.transition = 'none';
    this.fill.style.width = this.trail.style.width = '0';
    void this.fill.offsetWidth;
    this.fill.style.transition = this.trail.style.transition = `width ${ENTRANCE_MS}ms cubic-bezier(.2,.8,.2,1) .25s`;
    this.update(s);
    this.timers.push(
      setTimeout(() => {
        this.fill.style.transition = FILL_EASE;
        this.trail.style.transition = 'width .5s ease-out .35s';
      }, ENTRANCE_MS + 300),
    );
  }

  private update(s: BossStatusLike): void {
    const frac = s.max > 0 ? Math.min(1, Math.max(0, s.hp / s.max)) : 0;
    this.nameEl.textContent = s.name;
    const phases = this.thresholds.length + 1;
    this.phaseEl.textContent = phases > 1 ? `Phase ${s.phase + 1}/${phases}` : '';
    this.fill.style.width = this.trail.style.width = `${(frac * 100).toFixed(1)}%`;
    this.fill.style.background = PHASE_COLOR[Math.min(s.phase, PHASE_COLOR.length - 1)]!;
    this.notchEls.forEach((n, i) => n.classList.toggle('hud-boss-notch-past', s.phase > i));
    this.root.dataset.phase = String(s.phase);
    this.root.dataset.hp = String(Math.round(s.hp));
  }

  /** The notch that was crossed flares, the plate shakes, and the new phase is called out under the bar. */
  private phaseChange(s: BossStatusLike): void {
    this.call.textContent = `PHASE ${s.phase + 1}`;
    this.replay(this.call, 'hud-boss-call');
    this.replay(this.plate, 'hud-boss-shake');
    const n = this.notchEls[s.phase - 1];
    if (n) this.replay(n, 'hud-boss-notch-pop');
    this.replay(this.bar, 'hud-boss-ring');
  }

  private replay(e: HTMLElement, cls: string): void {
    e.classList.remove(cls);
    void e.offsetWidth;
    e.classList.add(cls);
  }

  private clearTimers(): void {
    clearTimeout(this.fadeTimer);
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  /** the boss died: the plate lifts away */
  private leave(): void {
    this.clearTimers();
    this.plate.classList.remove('hud-boss-in', 'hud-boss-shake');
    this.plate.classList.add('hud-boss-out');
    this.fadeTimer = setTimeout(() => this.hide(), 500);
  }

  private hide(): void {
    this.clearTimers();
    this.root.style.display = 'none';
    document.body.classList.remove('boss-on');
  }
}
