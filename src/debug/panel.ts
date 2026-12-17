// The in-game debug panel (`~`). Thin DOM layer over inspect / EventFeed /
// TagForcer / LiveData, which hold the logic and have the tests.
import { Adaptations, formatError, type Character, type ContentError, type ContentStore } from '../core';
import { EventFeed } from './eventFeed';
import { inspect } from './inspect';
import { LiveData, dataName, knownTags } from './liveData';
import { TagForcer } from './tagForcer';

/** What the panel needs from the adaptation runtime (rex). Optional until it lands. */
export interface AdaptHooks {
  owned(ch: Character): readonly { id: string; rank: number }[];
  /** rank + 1 (first grant = rank 1) */
  grant(ch: Character, id: string): void;
  /** removes the adaptation completely */
  revoke(ch: Character, id: string): void;
}

export interface DebugPanelOptions {
  store: ContentStore;
  /** the same files the store was loaded from (Vite glob of data/) */
  files: Record<string, unknown>;
  adapt?: AdaptHooks;
}

const REFRESH_MS = 100;

export class DebugPanel {
  readonly root: HTMLElement;
  readonly data: LiveData;
  readonly feed = new EventFeed();
  readonly forcer = new TagForcer();
  private player: Character | null = null;
  private adapt: AdaptHooks | undefined;
  private store: ContentStore;
  private timer = 0;
  private offAdapt: (() => void) | null = null;
  private feedPaused = false;
  private lastFeedTop: unknown = null;

  private liveEl: HTMLElement;
  private tagsEl: HTMLElement;
  private adaptEl: HTMLElement;
  private feedEl: HTMLElement;
  private fileSel: HTMLSelectElement;
  private editor: HTMLTextAreaElement;
  private dataStatus: HTMLElement;

  constructor(opts: DebugPanelOptions) {
    this.store = opts.store;
    this.adapt = opts.adapt;
    this.data = new LiveData(opts.files, opts.store);

    injectStyle();
    this.root = el('div', { id: 'debug-panel', hidden: '' });
    // Typing in the panel must not move the player.
    for (const type of ['keydown', 'keyup'] as const) {
      this.root.addEventListener(type, (e) => {
        if ((e as KeyboardEvent).code !== 'Backquote') e.stopPropagation();
      });
    }

    const head = el('div', { class: 'dbg-head' }, 'DEBUG  ~ to close');
    this.liveEl = el('div', { class: 'dbg-live' });
    this.tagsEl = el('div', { class: 'dbg-chips' });
    this.adaptEl = el('div', { class: 'dbg-adapt' });
    this.feedEl = el('div', { class: 'dbg-feed' });

    const pause = button('pause', () => {
      this.feedPaused = !this.feedPaused;
      pause.textContent = this.feedPaused ? 'resume' : 'pause';
    });
    const clear = button('clear', () => {
      this.feed.clear();
      this.renderFeed(true);
    });

    this.fileSel = el('select') as HTMLSelectElement;
    this.fileSel.addEventListener('change', () => this.loadEditor());
    this.editor = el('textarea', { spellcheck: 'false', rows: '14' }) as HTMLTextAreaElement;
    this.editor.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) this.applyEdit();
    });
    this.dataStatus = el('div', { class: 'dbg-status' });

    this.root.append(
      head,
      section('Live', true, this.liveEl),
      section('Tags (click to force)', true, this.tagsEl),
      section('Adaptations', true, this.adaptEl),
      section('Events', false, el('div', { class: 'dbg-row' }, pause, clear), this.feedEl),
      section(
        'Data (JSON hot reload)',
        false,
        this.fileSel,
        this.editor,
        el('div', { class: 'dbg-row' },
          button('apply (ctrl+enter)', () => this.applyEdit()),
          button('revert', () => this.revertEdit()),
          button('copy', () => void navigator.clipboard?.writeText(this.editor.value)),
        ),
        this.dataStatus,
      ),
    );
    document.body.appendChild(this.root);

    this.store.onChange(() => {
      this.renderTags();
      this.renderAdapt();
    });
    this.renderFiles();
    this.loadEditor();
    this.renderTags();
    this.renderAdapt();
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  setPlayer(ch: Character | null): void {
    this.player = ch;
    this.offAdapt?.();
    this.offAdapt = ch ? ch.events.on('adaptationChanged', () => this.renderAdapt()) : null;
    this.feed.attach(ch);
    this.forcer.attach(ch);
    this.renderTags();
    this.renderAdapt();
  }

  setAdapt(adapt: AdaptHooks | undefined): void {
    this.adapt = adapt;
    this.renderAdapt();
  }

  toggle(show = !this.visible): void {
    this.root.hidden = !show;
    window.clearInterval(this.timer);
    if (show) {
      this.tick();
      this.timer = window.setInterval(() => this.tick(), REFRESH_MS);
    }
  }

  /** Shows errors in the Data section (boot errors, disk hot reload). */
  showErrors(title: string, errors: readonly ContentError[]): void {
    this.dataStatus.className = `dbg-status ${errors.length ? 'dbg-err' : 'dbg-ok'}`;
    this.dataStatus.textContent = errors.length
      ? `${title}: ${errors.length} error(s), old content kept\n${errors.map(formatError).join('\n')}`
      : `${title} ✓ ${time()}`;
  }

  /** Dev: a data file changed on disk. */
  diskChanged(name: string, json: unknown): ContentError[] {
    const errors = this.data.fromDisk(name, json);
    this.showErrors(`disk: ${name}`, errors);
    this.renderFiles();
    if (errors.length === 0 && this.fileSel.value && dataName(this.fileSel.value) === name) this.loadEditor();
    return errors;
  }

  private tick(): void {
    this.renderLive();
    if (!this.feedPaused) this.renderFeed();
  }

  private renderLive(): void {
    const ch = this.player;
    if (!ch) {
      this.liveEl.textContent = 'no player attached (panel.setPlayer(ch))';
      return;
    }
    const s = inspect(ch);
    const stuck = s.action === null && s.overrides > 0;
    this.liveEl.replaceChildren(
      line('action', s.action ? `${s.action}  (prio ${s.priority}${s.interruptible ? ', interruptible' : ''})` : '—'),
      line('state', s.state ? `${s.state}  ${s.stateTime.toFixed(2)}s` : '—'),
      line('overrides', `${s.overrides}${stuck ? '  STUCK (no action running)' : ''}`, stuck ? 'dbg-err' : undefined),
      line('tags', s.tags.length ? s.tags.join(' ') : '—'),
    );
  }

  private renderFeed(force = false): void {
    const top = this.feed.entries[0] ?? null;
    if (!force && top === this.lastFeedTop) return;
    this.lastFeedTop = top;
    this.feedEl.replaceChildren(
      ...this.feed.entries.map((e) => el('div', {}, `${e.t.toFixed(2).padStart(7)}  ${e.type} ${e.payload}`)),
    );
  }

  private renderTags(): void {
    const tags = new Set([...knownTags(this.store.content), ...this.forcer.list()]);
    this.tagsEl.replaceChildren(
      ...[...tags].sort().map((t) => {
        const b = button(t, () => {
          this.forcer.toggle(t);
          this.renderTags();
        });
        if (this.forcer.isForced(t)) b.classList.add('dbg-on');
        if (!this.player) b.disabled = true;
        return b;
      }),
    );
  }

  private renderAdapt(): void {
    const ch = this.player;
    const adapt = this.hooks();
    const owned = new Map((ch && adapt ? adapt.owned(ch) : []).map((a) => [a.id, a.rank]));
    const rows = [...this.store.content.adaptations.values()].map((a) => {
      const rank = owned.get(a.id) ?? 0;
      const act = (fn: () => void) => () => {
        fn();
        this.renderAdapt();
      };
      const minus = button('−', act(() => adapt && ch && adapt.revoke(ch, a.id)));
      const plus = button('+', act(() => adapt && ch && adapt.grant(ch, a.id)));
      minus.disabled = !adapt || !ch || rank === 0;
      plus.disabled = !adapt || !ch || rank >= a.maxRank;
      return el('div', { class: `dbg-row${rank > 0 ? ' dbg-on-text' : ''}`, title: a.desc ?? '' },
        minus, plus, el('span', {}, ` ${a.name}  ${rank}/${a.maxRank}  (${a.kind})`));
    });
    const note = !adapt ? [el('div', { class: 'dbg-dim' }, 'player has no Adaptations component yet')] : [];
    this.adaptEl.replaceChildren(...note, ...rows);
  }

  /** Explicit hooks win; otherwise the player's own Adaptations component. */
  private hooks(): AdaptHooks | undefined {
    if (this.adapt) return this.adapt;
    const a = this.player?.find(Adaptations);
    return a && { owned: () => a.owned(), grant: (_, id) => void a.grant(id), revoke: (_, id) => a.revoke(id) };
  }

  private renderFiles(): void {
    const current = this.fileSel.value;
    this.fileSel.replaceChildren(
      ...this.data.list().map((f) => el('option', { value: f.key }, `${f.edited ? '* ' : ''}${f.name}`)),
    );
    if (current) this.fileSel.value = current;
  }

  private loadEditor(): void {
    if (this.fileSel.value) this.editor.value = this.data.text(this.fileSel.value);
  }

  private applyEdit(): void {
    const key = this.fileSel.value;
    if (!key) return;
    const errors = this.data.apply(key, this.editor.value);
    this.showErrors('apply', errors);
    this.renderFiles();
  }

  private revertEdit(): void {
    const key = this.fileSel.value;
    if (!key) return;
    this.showErrors('revert', this.data.revert(key));
    this.renderFiles();
    this.loadEditor();
  }
}

function el(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button' }, label) as HTMLButtonElement;
  b.addEventListener('click', onClick);
  return b;
}

function section(title: string, open: boolean, ...children: Node[]): HTMLElement {
  const d = el('details', open ? { open: '' } : {}, el('summary', {}, title), ...children);
  return d;
}

function line(label: string, value: string, cls?: string): HTMLElement {
  return el('div', cls ? { class: cls } : {}, el('b', {}, label.padEnd(10)), value);
}

function time(): string {
  return new Date().toLocaleTimeString();
}

function injectStyle(): void {
  if (document.getElementById('debug-panel-style')) return;
  const s = document.createElement('style');
  s.id = 'debug-panel-style';
  s.textContent = `
#debug-panel { position: fixed; top: 0; right: 0; width: 380px; max-height: 100%; overflow: auto; z-index: 100;
  background: rgba(12,12,18,.9); color: #ddd; font: 12px/1.35 ui-monospace, monospace; padding: 6px 8px; box-sizing: border-box; }
#debug-panel[hidden] { display: none; }
#debug-panel .dbg-head { color: #8cf; margin-bottom: 4px; }
#debug-panel summary { cursor: pointer; color: #fc8; margin-top: 6px; }
#debug-panel b { color: #999; font-weight: normal; white-space: pre; }
#debug-panel button { font: inherit; background: #2a2a36; color: #ddd; border: 1px solid #444; margin: 1px; padding: 1px 5px; cursor: pointer; }
#debug-panel button:disabled { opacity: .4; cursor: default; }
#debug-panel button.dbg-on { background: #2d6a3a; border-color: #5c5; }
#debug-panel .dbg-on-text { color: #8f8; }
#debug-panel .dbg-row { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; }
#debug-panel .dbg-feed { max-height: 180px; overflow: auto; white-space: pre; color: #bbb; }
#debug-panel select, #debug-panel textarea { width: 100%; box-sizing: border-box; background: #1b1b24; color: #ddd; border: 1px solid #444; font: inherit; }
#debug-panel .dbg-status { white-space: pre-wrap; margin-top: 3px; }
#debug-panel .dbg-err { color: #f77; }
#debug-panel .dbg-ok { color: #8f8; }
#debug-panel .dbg-dim { color: #888; }`;
  document.head.appendChild(s);
}
