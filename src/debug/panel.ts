// The in-game debug panel (`~`). Thin DOM layer over inspect / EventFeed /
// TagForcer / LiveData, which hold the logic and have the tests.
import { Adaptations, formatError, type Character, type ContentError, type ContentStore } from '../core';
import type { AudioDiag } from '../audio/SfxEngine';
import { copyAudioReport } from '../ui/audioReportKey';
import type { Town } from '../meta/town';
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

/** What the sandbox buttons ask of the game. The game owns spawning, so the panel stays free of Three.js. */
export interface SandboxHooks {
  /** Spawns a character at the mouse cursor on the floor. */
  spawn(id: string): void;
  /** Removes every character except the player. */
  clear(): void;
  /** Fresh fight: germs cleared, room dummies back, player healed and moved to the spawn. */
  restart(): void;
  /** Characters currently in the fight, the player included. */
  count(): number;
  /** The weapon in hand (data/meta/weapons) and a way to switch it. */
  weapons?: { list(): { id: string; name: string }[]; current(): string; pick(id: string): void };
}

/** What the Save section needs: the town (it saves itself on every change) and the wipe that also clears storage. */
export interface SaveHooks {
  town: Town;
  reset(): void;
}

/** What the audio line of the Live section reads: the engine's diag and the soundscape's status. */
export interface AudioReadout extends AudioDiag {
  music: { scene: string; duck: number };
}

export interface DebugPanelOptions {
  store: ContentStore;
  /** the same files the store was loaded from (Vite glob of data/) */
  files: Record<string, unknown>;
  adapt?: AdaptHooks;
  sandbox?: SandboxHooks;
}

const REFRESH_MS = 100;

export class DebugPanel {
  readonly root: HTMLElement;
  readonly data: LiveData;
  readonly feed = new EventFeed();
  readonly forcer = new TagForcer();
  private player: Character | null = null;
  private adapt: AdaptHooks | undefined;
  private sandbox: SandboxHooks | undefined;
  private save: SaveHooks | undefined;
  private offSave: (() => void) | null = null;
  private store: ContentStore;
  private timer = 0;
  private offAdapt: (() => void) | null = null;
  private feedPaused = false;
  private lastFeedTop: unknown = null;

  private audio: (() => AudioReadout) | undefined;
  private audioEl: HTMLElement;
  private audioReport: (() => string) | undefined;
  private liveEl: HTMLElement;
  private tagsEl: HTMLElement;
  private adaptEl: HTMLElement;
  private sandboxEl: HTMLElement;
  private saveEl: HTMLElement;
  private spawnCount = 1;
  private feedEl: HTMLElement;
  private fileSel: HTMLSelectElement;
  private editor: HTMLTextAreaElement;
  private dataStatus: HTMLElement;

  constructor(opts: DebugPanelOptions) {
    this.store = opts.store;
    this.adapt = opts.adapt;
    this.sandbox = opts.sandbox;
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
    this.audioEl = el('div', { class: 'dbg-live' });
    this.tagsEl = el('div', { class: 'dbg-chips' });
    this.adaptEl = el('div', { class: 'dbg-adapt' });
    this.sandboxEl = el('div', { class: 'dbg-sandbox' });
    this.saveEl = el('div', { class: 'dbg-save' });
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
      section('Live', true, this.liveEl, this.audioEl, el('div', { class: 'dbg-row' }, button('copy audio report (F9)', () => this.audioReport && void copyAudioReport(this.audioReport)))),
      section('Tags (click to force)', true, this.tagsEl),
      section('Sandbox', true, this.sandboxEl),
      section('Adaptations', true, this.adaptEl),
      section('Save', true, this.saveEl),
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
      this.renderSandbox();
    });
    this.renderFiles();
    this.loadEditor();
    this.renderTags();
    this.renderAdapt();
    this.renderSandbox();
    this.renderSave();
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
    this.renderSandbox();
  }

  /** The audio read-out (state, voices, ducks, last sound): catches a dropout live. */
  setAudio(read: (() => AudioReadout) | undefined): void {
    this.audio = read;
    this.renderAudio();
  }

  /** What the "copy audio report" button (and F9) copies. */
  setAudioReport(build: (() => string) | undefined): void {
    this.audioReport = build;
  }

  setSandbox(sandbox: SandboxHooks | undefined): void {
    this.sandbox = sandbox;
    this.renderSandbox();
  }

  /** The town's save: resources, building levels and reset. Works in the town and in a run (same Town). */
  setSave(save: SaveHooks | undefined): void {
    this.offSave?.();
    this.save = save;
    this.offSave = save ? save.town.onChange(() => this.renderSave()) : null;
    this.renderSave();
  }

  private renderSave(): void {
    const save = this.save;
    if (!save) {
      this.saveEl.replaceChildren(el('div', { class: 'dbg-dim' }, 'no save hooks (panel.setSave)'));
      return;
    }
    const { town } = save;
    const resources = [...town.meta.resources.values()].map((r) => {
      const field = el('input', { type: 'number', min: '0', step: '1', value: String(town.resource(r.id)), 'data-resource': r.id, title: r.name }) as HTMLInputElement;
      field.addEventListener('change', () => town.debugSetResource(r.id, Number(field.value)));
      const step = (n: number) => button(n > 0 ? `+${n}` : `${n}`, () => town.debugSetResource(r.id, town.resource(r.id) + n));
      const found = button('found', () => town.debugSetDiscovered(r.id, !town.isDiscovered(r.id)));
      found.dataset.found = r.id;
      found.title = 'in the inventory (a run pickup finds it)';
      if (town.isDiscovered(r.id)) found.classList.add('dbg-on');
      return el('div', { class: 'dbg-row' }, el('span', { class: 'dbg-name' }, r.name), step(-10), step(-1), field, step(1), step(10), found);
    });
    const setAll = (n: number) => () => town.debugSetAllResources(n);
    const buildings = [...town.meta.buildings.values()].map((b) =>
      el('div', { class: 'dbg-row' }, el('span', { class: 'dbg-name' }, b.name),
        ...b.levels.map((_, lvl) => {
          const on = button(String(lvl), () => town.debugSetBuilding(b.id, lvl));
          on.dataset.building = b.id;
          on.dataset.level = String(lvl);
          if (town.buildingLevel(b.id) === lvl) on.classList.add('dbg-on');
          return on;
        })),
    );
    this.saveEl.replaceChildren(
      el('div', { class: 'dbg-row' }, button('Reset save', () => {
        if (window.confirm('Wipe the save? Fresh town, every building ruined, no resources.')) save.reset();
      }), button('All 999', setAll(999)), button('All 0', setAll(0))),
      ...resources,
      el('div', { class: 'dbg-dim' }, 'building level (0 = ruined)'),
      ...buildings,
    );
  }

  /** Characters the sandbox can spawn: everything but the player and its team. */
  spawnables(): string[] {
    const { characters } = this.store.content;
    const team = this.player ? characters.get(this.player.defId)?.team : undefined;
    return [...characters.values()].filter((c) => c.id !== this.player?.defId && c.team !== team).map((c) => c.id);
  }

  /** Spawns the nth spawnable (0-based) at the cursor, as many as the count box says. */
  spawnNth(n: number): void {
    const id = this.spawnables()[n];
    if (id) this.spawn(id);
  }

  /** God mode = a forced `god` tag on the player: Health ignores all damage, curse self-damage included. */
  toggleGod(): boolean {
    const on = this.forcer.toggle('god');
    this.renderTags();
    this.renderSandbox();
    return on;
  }

  private spawn(id: string): void {
    for (let i = 0; i < this.spawnCount; i++) this.sandbox?.spawn(id);
    this.renderSandbox();
  }

  private renderSandbox(): void {
    const box = this.sandbox;
    if (!box) {
      this.sandboxEl.replaceChildren(el('div', { class: 'dbg-dim' }, 'no sandbox hooks (panel.setSandbox)'));
      return;
    }
    const act = (fn: () => void) => () => {
      fn();
      this.renderSandbox();
      this.renderTags();
    };
    const god = button(`god mode ${this.forcer.isForced('god') ? 'ON' : 'off'}`, act(() => this.toggleGod()));
    if (this.forcer.isForced('god')) god.classList.add('dbg-on');
    god.disabled = !this.player;
    const count = el('input', { type: 'number', min: '1', max: '20', value: String(this.spawnCount), title: 'how many per click' }) as HTMLInputElement;
    count.addEventListener('input', () => {
      this.spawnCount = Math.max(1, Math.min(20, Math.floor(Number(count.value)) || 1));
    });
    const spawns = this.spawnables().map((id, i) =>
      button(`${i < 9 ? `[${i + 1}] ` : ''}${id}`, () => this.spawn(id)),
    );
    const weapons = box.weapons;
    const weaponRow = weapons
      ? el('div', { class: 'dbg-row' }, el('span', {}, 'weapon'), ...weapons.list().map((w, i) => {
          const b = button(`${w.name}`, act(() => weapons.pick(w.id)));
          if (weapons.current() === w.id) b.classList.add('dbg-on');
          b.title = `key ${i + 1} when the panel is closed`;
          return b;
        }))
      : el('div', {});
    this.sandboxEl.replaceChildren(
      weaponRow,
      el('div', { class: 'dbg-row' }, god, button('restart', act(() => box.restart())), button('clear germs', act(() => box.clear()))),
      el('div', { class: 'dbg-row' }, el('span', {}, 'spawn at cursor ×'), count, ...spawns),
      el('div', { class: 'dbg-dim' }, `${box.count()} in fight · hover the arena and press 1–9 to spawn`),
    );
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
    if (this.sandbox) this.renderCount();
    this.renderAudio();
    if (!this.feedPaused) this.renderFeed();
  }

  private renderCount(): void {
    const note = this.sandboxEl.lastElementChild;
    if (note?.classList.contains('dbg-dim') && this.sandbox) {
      note.textContent = `${this.sandbox.count()} in fight · hover the arena and press 1–9 to spawn`;
    }
  }

  private renderAudio(): void {
    const a = this.audio?.();
    if (!a) return this.audioEl.replaceChildren();
    const bad = a.state !== 'running' && a.state !== 'locked';
    const v = a.voices;
    const r = a.refused;
    this.audioEl.replaceChildren(
      line('audio', `${a.state}${a.stalled > 0.3 ? `  clock stalled ${a.stalled.toFixed(1)}s` : ''}  rebuilt ${a.rebuilds}  resumed ${a.resumes}  device events ${a.deviceEvents}`, bad || a.stalled > 0.3 ? 'dbg-err' : undefined),
      line('voices', `sfx ${v.sfx}  music ${v.music}  ambient ${v.ambient}  ·  ducks ${a.ducks} (music x${a.ducked.music.toFixed(2)}, ambient x${a.ducked.ambient.toFixed(2)})`),
      line('last sfx', a.last ? `${a.last.name}  ${a.last.ago.toFixed(1)}s ago` : '—'),
      line('refused', `muted ${r.muted}  locked ${r.locked}  cooldown ${r.cooldown}  cut ${r.stolen} (heard ${r.heard})  ·  files ${a.samples.ready} ok ${a.samples.failed} failed  ·  ${a.music.scene}`),
      line('clock', `audio ${a.clock.audio.toFixed(1)}s  ·  wall ${a.clock.wall.toFixed(1)}s  ·  drift ${a.clock.drift.toFixed(1)}s`, a.clock.drift < -0.5 ? 'dbg-err' : undefined),
      line('limiter', `now -${a.limiter.now.toFixed(1)} dB  ·  worst -${a.limiter.max.toFixed(1)} dB`, a.limiter.now >= 6 ? 'dbg-err' : undefined),
      ...(a.events.length === 0
        ? [line('quiet log', '— (nothing went silent)')]
        : a.events.map((e, i) => line(i === 0 ? 'quiet log' : '', `${e.ago.toFixed(1)}s ago  ${e.kind}  ${e.why}${e.n > 1 ? `  x${e.n}` : ''}`, e.kind === 'rebuild' || e.kind === 'silent' ? 'dbg-err' : undefined))),
    );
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
          this.renderSandbox();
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
      plus.disabled = !adapt || !ch || (!a.rarity && rank >= a.maxRank);
      return el('div', { class: `dbg-row${rank > 0 ? ' dbg-on-text' : ''}`, title: a.desc ?? '' },
        minus, plus, el('span', {}, ` ${a.name}  ${a.rarity ? `Lv ${rank}` : `${rank}/${a.maxRank}`}  (${a.kind})`));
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
#debug-panel input[type=number] { width: 3.5em; background: #1b1b24; color: #ddd; border: 1px solid #444; font: inherit; }
#debug-panel .dbg-name { width: 7.5em; color: #bbb; }
#debug-panel .dbg-dim { color: #888; }`;
  document.head.appendChild(s);
}
