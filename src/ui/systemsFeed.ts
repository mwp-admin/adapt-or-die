// The Systems HUD event feed: the player's events as readable chains,
// "hit -> Spore Shot 30% ok -> proc spore". Pure (no DOM) so it is testable.
import type { Character } from '../core';

export type FeedKind = 'event' | 'roll-ok' | 'roll-miss' | 'proc' | 'pick';

export interface FeedLine {
  /** seconds since attach */
  t: number;
  kind: FeedKind;
  text: string;
  /** proc depth, for indenting chains */
  depth: number;
  /** consecutive identical lines are collapsed into one; shown as `text ×count` */
  count: number;
}

export class SystemsFeed {
  readonly lines: FeedLine[] = [];
  private offs: (() => void)[] = [];
  private t0 = 0;
  /** `cast` lines flood the feed (the action:state line already shows them), so they are off by default. */
  showCast = false;

  constructor(
    private name: (adaptationId: string) => string,
    private max = 14,
    private now: () => number = () => performance.now() / 1000,
  ) {}

  attach(ch: Character): void {
    this.detach();
    this.t0 = this.now();
    const on = ch.events.on.bind(ch.events) as (type: string, fn: (p: any) => void) => () => void;
    this.offs.push(
      on('cast', (p) => {
        if (!this.showCast) return;
        const tags = p.tags as string[];
        this.push('event', `cast ${p.skill}${tags.length ? ` [${tags.join(' ')}]` : ''}`, 0);
      }),
      on('hit', (p) => this.push('event', `hit ${p.target ? (p.target as Character).defId : ''}`.trim(), p.depth ?? 0)),
      on('kill', (p) => this.push('event', `kill ${p.target ? (p.target as Character).defId : ''}`.trim(), p.depth ?? 0)),
      on('eat', (p) => this.push('event', `eat ${p.amount ?? ''} DNA`.replace(/ +/g, ' ').trim(), p.depth ?? 0)),
      on('spawn', (p) => this.push('event', `spawn ${p.target ? (p.target as Character).defId : (p.id ?? '')}`.trim(), 0)),
      on('procRoll', (p) => {
        const pct = `${Math.round(p.chance * 100)}%`;
        this.push(p.ok ? 'roll-ok' : 'roll-miss', `${this.name(p.adaptation)} ${pct} ${p.ok ? 'ok' : 'miss'} (on ${p.on})`, p.depth);
      }),
      on('proc', (p) => this.push('proc', `-> ${(p.tags as string[]).filter((t) => t !== 'proc' && t !== p.adaptation).join(' ') || 'effect'}`, p.depth)),
      on('adaptationChanged', (p) => this.push('pick', p.rank > 0 ? `${this.name(p.id)} level ${p.rank}` : `${this.name(p.id)} removed`, 0)),
    );
  }

  detach(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

  clear(): void {
    this.lines.length = 0;
  }

  private push(kind: FeedKind, text: string, depth: number): void {
    const last = this.lines[this.lines.length - 1];
    if (last && last.kind === kind && last.text === text && last.depth === depth) {
      last.count++;
      last.t = this.now() - this.t0;
      return;
    }
    this.lines.push({ t: this.now() - this.t0, kind, text, depth, count: 1 });
    if (this.lines.length > this.max) this.lines.shift();
  }
}
