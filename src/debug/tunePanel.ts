// The tuning panel's DOM: one slider + number box per tunable, grouped. Built once and only
// refreshed afterwards (a rebuild would drop the slider being dragged).
import { type ContentStore, formatError } from '../core';
import type { LiveData } from './liveData';
import { type TuneItem, Tuner } from './tune';

interface Row {
  item: TuneItem;
  root: HTMLElement;
  slider: HTMLInputElement;
  num: HTMLInputElement;
  reset: HTMLButtonElement;
}

export class TunePanel {
  readonly root: HTMLElement;
  readonly tuner: Tuner;
  private rows = new Map<string, Row>();
  private status: HTMLElement;
  private out: HTMLTextAreaElement;
  private dashNote: HTMLElement;
  private pending = new Map<string, number>();
  private raf = 0;

  constructor(data: LiveData, store: ContentStore) {
    this.tuner = new Tuner(data);
    injectStyle();
    this.root = el('div', { id: 'tune-panel', hidden: '' });
    // Typing here must not move the player (the page listens on window).
    for (const type of ['keydown', 'keyup'] as const) {
      this.root.addEventListener(type, (e) => {
        if ((e as KeyboardEvent).code !== 'F1') e.stopPropagation();
      });
    }
    this.status = el('div', { class: 'tn-status' });
    this.out = el('textarea', { readonly: '', rows: '6', spellcheck: 'false', placeholder: 'Copy JSON shows the changed values here' }) as HTMLTextAreaElement;
    this.dashNote = el('div', { class: 'tn-dim' });

    const head = el('div', { class: 'tn-head' }, 'TUNING  F1 to close');
    const bar = el('div', { class: 'tn-row' }, button('Copy JSON (changed only)', () => void this.copy()), button('reset all', () => this.resetAll()));
    this.root.append(head, bar, this.status);

    const groups = new Map<string, HTMLElement>();
    for (const item of this.tuner.items()) {
      let box = groups.get(item.group);
      if (!box) {
        box = el('details', { open: '' }, el('summary', {}, item.group));
        groups.set(item.group, box);
        this.root.append(box);
        if (item.group === 'Dash') box.append(this.dashNote);
      }
      const row = this.makeRow(item);
      this.rows.set(item.id, row);
      box.append(row.root);
    }
    this.root.append(this.out);
    document.body.appendChild(this.root);

    store.onChange(() => this.refresh());
    this.refresh();
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  toggle(force?: boolean): void {
    this.root.hidden = !(force ?? this.root.hidden);
    if (this.visible) this.refresh();
  }

  /** Re-reads every value from the data (after any edit, from here, the data editor or disk). */
  refresh(): void {
    const items = new Map(this.tuner.items().map((i) => [i.id, i]));
    for (const [id, row] of this.rows) {
      const it = items.get(id);
      row.root.hidden = !it;
      if (!it) continue;
      row.item = it;
      const text = fmt(it.value);
      if (document.activeElement !== row.num) row.num.value = text;
      if (document.activeElement !== row.slider) row.slider.value = String(it.value);
      row.root.classList.toggle('tn-changed', it.changed);
      row.reset.hidden = !it.changed;
      row.reset.title = `back to ${fmt(it.original)}`;
    }
    const v = (id: string) => items.get(id)?.value;
    const [speed, time] = [v('dash.speed'), v('dash.time')];
    this.dashNote.textContent = speed !== undefined && time !== undefined ? `dash distance ≈ ${fmt(speed * time)} m` : '';
  }

  private makeRow(item: TuneItem): Row {
    const slider = el('input', { type: 'range', min: String(item.min), max: String(item.max), step: String(item.step) }) as HTMLInputElement;
    const num = el('input', { type: 'number', step: String(item.step), min: '0' }) as HTMLInputElement;
    const reset = button('↺', () => this.report(this.tuner.reset(item.id)));
    const row: Row = {
      item,
      slider,
      num,
      reset,
      root: el('div', { class: 'tn-item' },
        el('div', { class: 'tn-label' }, item.label, item.unit ? el('span', { class: 'tn-dim' }, ` (${item.unit})`) : ''),
        el('div', { class: 'tn-row' }, slider, num, reset)),
    };
    slider.addEventListener('input', () => this.queue(item.id, Number(slider.value)));
    num.addEventListener('input', () => num.value !== '' && this.queue(item.id, Number(num.value)));
    // Hand the keyboard back to the game: after a drag, or Enter in the box, WASD must move the cell again.
    slider.addEventListener('change', () => slider.blur());
    num.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === 'Escape') && num.blur());
    return row;
  }

  /** One apply per frame per tunable: dragging fires far more events than the game needs. */
  private queue(id: string, value: number): void {
    this.pending.set(id, value);
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const todo = [...this.pending];
      this.pending.clear();
      for (const [pid, v] of todo) this.report(this.tuner.set(pid, v));
    });
  }

  private report(errors: ReturnType<Tuner['set']>): void {
    this.status.className = errors.length ? 'tn-status tn-err' : 'tn-status';
    this.status.textContent = errors.map(formatError).join('\n');
    this.refresh();
  }

  private resetAll(): void {
    this.tuner.resetAll();
    this.out.value = '';
    this.report([]);
  }

  private async copy(): Promise<void> {
    const text = this.tuner.copyText();
    this.out.value = text;
    const n = Object.values(this.tuner.diff()).reduce((sum, f) => sum + Object.keys(f).length, 0);
    if (n === 0) {
      this.status.className = 'tn-status';
      this.status.textContent = 'nothing changed yet';
      return;
    }
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      this.out.select();
    }
    this.status.className = 'tn-status tn-ok';
    this.status.textContent = copied ? `copied ${n} changed value${n === 1 ? '' : 's'}` : `${n} changed value${n === 1 ? '' : 's'}: select the text below and copy it`;
  }
}

/** 8 → "8", 0.1800000001 → "0.18" */
function fmt(n: number): string {
  return String(Number(n.toPrecision(6)));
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

function injectStyle(): void {
  if (document.getElementById('tune-panel-style')) return;
  const s = document.createElement('style');
  s.id = 'tune-panel-style';
  s.textContent = `
#tune-panel { position: fixed; top: 0; left: 0; width: 330px; max-height: 100%; overflow: auto; z-index: 100;
  background: rgba(12,12,18,.9); color: #ddd; font: 12px/1.35 ui-monospace, monospace; padding: 6px 8px; box-sizing: border-box; }
#tune-panel[hidden], #tune-panel [hidden] { display: none; }
#tune-panel .tn-head { color: #8cf; margin-bottom: 4px; }
#tune-panel summary { cursor: pointer; color: #fc8; margin-top: 6px; }
#tune-panel .tn-row { display: flex; align-items: center; gap: 4px; }
#tune-panel .tn-item { margin: 2px 0 4px; }
#tune-panel .tn-changed .tn-label { color: #8f8; }
#tune-panel input[type=range] { flex: 1; min-width: 0; }
#tune-panel input[type=number], #tune-panel textarea { background: #1b1b24; color: #ddd; border: 1px solid #444; font: inherit; }
#tune-panel input[type=number] { width: 4.5em; }
#tune-panel textarea { width: 100%; box-sizing: border-box; margin-top: 6px; }
#tune-panel button { font: inherit; background: #2a2a36; color: #ddd; border: 1px solid #444; padding: 1px 5px; cursor: pointer; }
#tune-panel .tn-dim { color: #888; }
#tune-panel .tn-status { white-space: pre-wrap; margin-top: 3px; }
#tune-panel .tn-err { color: #f77; }
#tune-panel .tn-ok { color: #8f8; }`;
  document.head.appendChild(s);
}
