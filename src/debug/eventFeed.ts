// Last N character events, newest first. Subscribes via ch.events.on('*').
import type { Character } from '../core';

export interface FeedEntry {
  /** seconds since the feed started */
  t: number;
  type: string;
  payload: string;
}

export class EventFeed {
  readonly entries: FeedEntry[] = [];
  private off: (() => void) | null = null;
  private t0 = 0;

  constructor(
    private max = 40,
    private now: () => number = () => performance.now() / 1000,
  ) {}

  attach(ch: Character | null): void {
    this.off?.();
    this.off = null;
    if (!ch) return;
    this.t0 = this.now();
    this.off = ch.events.on('*', (type, payload) => this.push(type, payload));
  }

  clear(): void {
    this.entries.length = 0;
  }

  private push(type: string, payload: unknown): void {
    this.entries.unshift({ t: this.now() - this.t0, type, payload: summarize(payload) });
    if (this.entries.length > this.max) this.entries.length = this.max;
  }
}

/** One short line; characters in payloads (hitTarget.target) become `defId#uid`. */
function summarize(payload: unknown): string {
  try {
    const s = JSON.stringify(payload, (_k, v: unknown) =>
      isCharacterLike(v) ? `${v.defId}#${v.uid}` : typeof v === 'number' ? Math.round(v * 100) / 100 : v,
    );
    return s === undefined || s === '{}' ? '' : s.length > 80 ? `${s.slice(0, 77)}...` : s;
  } catch {
    return '?';
  }
}

function isCharacterLike(v: unknown): v is { defId: string; uid: number } {
  return typeof v === 'object' && v !== null && 'defId' in v && 'uid' in v && 'events' in v;
}
