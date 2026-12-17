// DOM bits for M3: DNA meter, "pick 1 of 3" overlay, Systems HUD (Tab). Thin on purpose:
// the logic is in DnaSystem / SystemsFeed, which have tests.
import type { AdaptationDef } from '../core';
import type { FeedLine } from './systemsFeed';

const FONT = 'font:12px/1.4 ui-monospace,monospace;';

function el(tag: string, css: string, parent: HTMLElement = document.body): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent.appendChild(e);
  return e;
}

export function createMeter() {
  const root = el('div', `position:fixed;left:50%;bottom:14px;transform:translateX(-50%);width:320px;${FONT}color:#cfe;pointer-events:none;text-align:center`);
  const label = el('div', 'margin-bottom:3px', root);
  const track = el('div', 'height:10px;background:#0008;border:1px solid #6fd;border-radius:6px;overflow:hidden', root);
  const bar = el('div', 'height:100%;width:0;background:#6fd', track);
  return {
    set(dna: number, threshold: number, picks: number, level: number): void {
      bar.style.width = `${Math.min(100, (dna / threshold) * 100)}%`;
      label.textContent = `DNA ${dna}/${threshold}  ·  adaptations ${level}${picks ? `  ·  ${picks} waiting` : ''}`;
    },
  };
}

export interface OfferChoice {
  def: AdaptationDef;
  /** rank the player has now (0 = new) */
  rank: number;
}

export function createOffer() {
  const root = el('div', `position:fixed;inset:0;background:#000a;display:none;align-items:center;justify-content:center;flex-direction:column;gap:18px;${FONT}color:#eee`);
  const title = el('div', 'font:bold 22px ui-monospace,monospace;color:#6fd', root);
  title.textContent = 'ADAPT';
  const row = el('div', 'display:flex;gap:18px', root);
  const hint = el('div', 'opacity:.7', root);
  hint.textContent = 'click a card, or press 1 / 2 / 3';
  let current: { choices: OfferChoice[]; pick: (i: number) => void } | null = null;

  addEventListener('keydown', (e) => {
    if (!current) return;
    const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
    if (i >= 0 && i < current.choices.length) {
      e.preventDefault();
      current.pick(i);
    }
  });

  return {
    get open(): boolean {
      return current !== null;
    },
    show(choices: OfferChoice[], onPick: (def: AdaptationDef) => void): void {
      row.replaceChildren();
      choices.forEach(({ def, rank }, i) => {
        const risky = def.risk === 'risky';
        const card = el('div', `width:210px;padding:14px;background:#1b1e24;border:2px solid ${risky ? '#ff5a5a' : '#6fd'};border-radius:10px;cursor:pointer`, row);
        el('div', 'font:bold 15px ui-monospace,monospace;margin-bottom:6px', card).textContent = `${i + 1}. ${def.name}`;
        el('div', `margin-bottom:8px;color:${risky ? '#ff8a8a' : '#9fe'}`, card).textContent = `${def.kind}${risky ? ' · RISKY' : ''} · ${rank ? `rank ${rank} -> ${rank + 1}/${def.maxRank}` : `new (max ${def.maxRank})`}`;
        el('div', 'opacity:.85', card).textContent = def.desc;
        card.addEventListener('click', () => current?.pick(i));
      });
      current = {
        choices,
        pick: (i) => {
          current = null;
          root.style.display = 'none';
          onPick(choices[i]!.def);
        },
      };
      root.style.display = 'flex';
    },
  };
}

export interface SystemsView {
  action: string;
  tags: string[];
  owned: { name: string; rank: number; maxRank: number; kind: string }[];
  feed: readonly FeedLine[];
}

const FEED_COLOR: Record<FeedLine['kind'], string> = { event: '#ccc', 'roll-ok': '#7f7', 'roll-miss': '#777', proc: '#ffd23f', pick: '#6fd' };

export function createSystemsHud() {
  const root = el('div', `position:fixed;right:8px;top:8px;width:340px;padding:8px 10px;background:#000a;border:1px solid #555;border-radius:6px;${FONT}color:#ddd;pointer-events:none;display:none;white-space:pre-wrap`);
  let visible = false;
  const toggle = (on = !visible) => {
    visible = on;
    root.style.display = on ? 'block' : 'none';
  };
  addEventListener('keydown', (e) => {
    if (e.code !== 'Tab') return;
    e.preventDefault();
    if (!e.repeat) toggle();
  });
  return {
    toggle,
    get visible(): boolean {
      return visible;
    },
    render(v: SystemsView): void {
      if (!visible) return;
      root.replaceChildren();
      const line = (text: string, color = '#ddd', indent = 0) => {
        const d = el('div', `color:${color};padding-left:${indent * 12}px`, root);
        d.textContent = text;
      };
      line('SYSTEMS (Tab)', '#6fd');
      line(`action  ${v.action || '-'}`);
      line(`tags    ${v.tags.join(' ') || '-'}`);
      line('');
      line('ADAPTATIONS', '#6fd');
      if (!v.owned.length) line('none yet: kill germs, eat DNA', '#777');
      for (const o of v.owned) line(`${o.name}  ${'●'.repeat(o.rank)}${'○'.repeat(o.maxRank - o.rank)}  ${o.kind}`);
      line('');
      line('EVENTS', '#6fd');
      for (const l of [...v.feed].reverse()) line(l.count > 1 ? `${l.text} ×${l.count}` : l.text, FEED_COLOR[l.kind], l.depth);
    },
  };
}
