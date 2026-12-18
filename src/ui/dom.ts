// DOM bits for M3: DNA meter, "pick 1 of 3" overlay, Systems HUD (F2). Thin on purpose:
// the logic is in DnaSystem / SystemsFeed, which have tests.
import type { AdaptationDef } from '../core';
import type { FeedLine } from './systemsFeed';
import { cardStyle } from './theme';

const FONT = 'font:12px/1.4 ui-monospace,monospace;';

function el(tag: string, css: string, parent: HTMLElement = document.body): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent.appendChild(e);
  return e;
}

export function createMeter() {
  const root = el('div', 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);width:min(380px,calc(100vw - 24px));color:var(--text);pointer-events:none;font:600 13px var(--hud-body);letter-spacing:.04em');
  root.className = 'hud-meter';
  const top = el('div', 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px;text-shadow:0 1px 3px #000', root);
  const label = el('div', 'font-weight:800;color:var(--dna);letter-spacing:.1em;transform-origin:left center', top);
  const info = el('div', 'color:var(--dim);font-weight:600', top);
  const track = el('div', 'position:relative;height:14px;background:#12070e;border:1px solid var(--edge);border-radius:8px;overflow:hidden;box-shadow:inset 0 2px 4px #000a', root);
  const bar = el('div', 'height:100%;width:0;background:linear-gradient(90deg,var(--dna2),var(--dna));border-radius:8px;transition:width .25s ease-out;box-shadow:0 0 10px var(--dna)', track);
  el('div', 'position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(#ffffff40,#ffffff00);border-radius:8px 8px 0 0', track);
  const ticks = el('div', 'position:absolute;inset:0', track);
  let tickCount = -1;
  return {
    /** hidden while the title card is up */
    show(v: boolean): void {
      root.style.display = v ? '' : 'none';
    },
    /** the bar swells and glows for a moment: DNA just landed */
    flash(l: { color: string; meterTime: number; meterScale: number }): void {
      track.animate(
        [
          { transform: `scale(${l.meterScale})`, boxShadow: `0 0 16px 4px ${l.color}`, filter: 'brightness(1.6)' },
          { transform: 'scale(1)', boxShadow: '0 0 0 0 transparent', filter: 'brightness(1)' },
        ],
        { duration: l.meterTime * 1000, easing: 'ease-out' },
      );
      // the counter pops too and flares to the pickup colour, so a gain reads even when the eye is on the cell
      label.animate(
        [
          { transform: 'scale(1.45)', color: l.color, textShadow: `0 0 10px ${l.color}, 0 1px 3px #000` },
          { transform: 'scale(1)', color: 'var(--dna)', textShadow: '0 1px 3px #000' },
        ],
        { duration: l.meterTime * 1000 * 1.4, easing: 'cubic-bezier(.2,1.4,.4,1)' },
      );
    },
    set(dna: number, threshold: number, picks: number, level: number): void {
      bar.style.width = `${Math.min(100, (dna / threshold) * 100)}%`;
      label.textContent = `DNA ${dna}/${threshold}`;
      info.textContent = `adaptations ${level - picks}${picks ? `  ·  ${picks} waiting` : ''}`;
      info.style.color = picks ? 'var(--gold)' : 'var(--dim)';
      // one divider between each DNA the next adaptation costs
      if (threshold !== tickCount) {
        tickCount = threshold;
        ticks.replaceChildren();
        for (let i = 1; i < threshold && i < 24; i++) el('div', `position:absolute;top:0;bottom:0;left:${(i / threshold) * 100}%;width:1px;background:#0009`, ticks);
      }
      const full = dna >= threshold || picks > 0;
      track.classList.toggle('hud-full', full);
    },
  };
}

export function createHpBar() {
  const root = el('div', 'position:fixed;left:14px;bottom:16px;width:clamp(120px,calc(50vw - 218px),300px);display:flex;align-items:center;gap:8px;pointer-events:none;z-index:12;font:700 13px var(--hud-body);color:var(--text)');
  root.className = 'hud-hp';
  const heart = el('div', 'font-size:22px;line-height:1;color:var(--hp);text-shadow:0 0 8px var(--hp2),0 1px 2px #000', root);
  heart.textContent = '♥';
  const track = el('div', 'position:relative;flex:1;height:20px;background:#12070e;border:1px solid var(--edge);border-radius:10px;overflow:hidden;box-shadow:inset 0 2px 4px #000a,0 2px 8px #0008', root);
  const trail = el('div', 'position:absolute;left:0;top:0;height:100%;width:100%;background:linear-gradient(90deg,var(--trail) calc(100% - 7px),var(--danger));opacity:.9;transition:width .4s ease-out .3s', track);
  const bar = el('div', 'position:absolute;left:0;top:0;height:100%;width:100%;background:linear-gradient(90deg,var(--hp2),var(--hp));border-radius:10px;transition:width .08s;box-shadow:0 0 8px var(--hp)', track);
  el('div', 'position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(#ffffff45,#ffffff00)', track);
  const label = el('div', 'position:absolute;inset:0;line-height:20px;text-align:center;font-weight:800;letter-spacing:.06em;text-shadow:0 1px 3px #000,0 0 3px #000', track);
  let last = -1;
  return {
    /** bottom-left, under the weapon slots; hidden while the title card is up */
    show(v: boolean): void {
      root.style.display = v ? 'flex' : 'none'; // '' would drop the inline flex: the heart then sat above the bar after the first town visit
    },
    set(hp: number, max: number): void {
      const pct = Math.max(0, Math.min(100, (hp / max) * 100));
      bar.style.width = `${pct}%`;
      trail.style.width = `${pct}%`;
      label.textContent = `${Math.ceil(Math.max(0, hp))} / ${max}`;
      if (last >= 0 && hp < last) {
        // a hit: the bar shakes and the pale trail takes its time catching up
        root.classList.remove('hud-hit');
        void root.offsetWidth;
        root.classList.add('hud-hit');
      }
      heart.classList.toggle('hud-pulse', pct <= 30 && pct > 0);
      last = hp;
    },
  };
}

/**
 * The last-hit enemy: its name over a health bar, top middle (in the player bar's old place). `set(view)` once a frame with the
 * tracker's view (null = nothing to show); the bar drains with a pale trail like the others and fades out on its own.
 * While a boss bar is up the game moves it below that bar with `setTop`.
 */
export function createTargetBar() {
  const root = el('div', 'position:fixed;left:50%;transform:translateX(-50%);width:min(320px,calc(100vw - 28px));pointer-events:none;z-index:19;opacity:0;transition:opacity .25s,top .2s;color:var(--text);display:none');
  root.className = 'hud-target';
  const name = el('div', 'margin-bottom:3px;text-align:center;font:800 12px var(--hud-body);letter-spacing:.14em;text-transform:uppercase;text-shadow:0 1px 3px #000,0 0 4px #000', root);
  const track = el('div', 'position:relative;height:12px;background:#12070e;border:1px solid var(--edge);border-radius:7px;overflow:hidden;box-shadow:inset 0 2px 4px #000a,0 2px 8px #0008', root);
  const trail = el('div', 'position:absolute;left:0;top:0;height:100%;width:100%;background:var(--trail);opacity:.9;transition:width .4s ease-out .25s', track);
  const bar = el('div', 'position:absolute;left:0;top:0;height:100%;width:100%;background:linear-gradient(90deg,var(--hp2),var(--hp));border-radius:7px;transition:width .08s;box-shadow:0 0 6px var(--hp)', track);
  el('div', 'position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(#ffffff40,#ffffff00)', track);
  let enabled = true;
  let up = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const fade = (on: boolean): void => {
    if (on === up) return;
    up = on;
    clearTimeout(hideTimer);
    if (on) {
      root.style.display = 'block';
      void root.offsetWidth;
      root.style.opacity = '1';
    } else {
      root.style.opacity = '0';
      hideTimer = setTimeout(() => !up && (root.style.display = 'none'), 300);
    }
  };
  return {
    /** off under the title card and the recap */
    show(v: boolean): void {
      enabled = v;
      if (!v) {
        clearTimeout(hideTimer);
        up = false;
        root.style.opacity = '0';
        root.style.display = 'none';
      }
    },
    /** `px` = top edge in pixels (below the boss bar), null = the default place */
    setTop(px: number | null): void {
      if (px === null) root.style.removeProperty('--tt');
      else root.style.setProperty('--tt', `${Math.round(px)}px`);
    },
    set(v: { name: string; frac: number; dead: boolean } | null): void {
      if (!v || !enabled) return fade(false);
      if (name.textContent !== v.name) name.textContent = v.name;
      const pct = `${(v.frac * 100).toFixed(1)}%`;
      bar.style.width = trail.style.width = pct;
      fade(true);
    },
  };
}

export interface BannerOptions {
  /** a smaller line under the text (DOORS OPEN) */
  sub?: string;
  /** a soft wash of the banner's colour over the screen */
  flash?: boolean;
}

/** Big centre text that slams in, holds, and lifts away: CHAMBER N on waveStart, CLEARED on cleared. */
export function createBanner(holdMs = 1000) {
  const root = el('div', 'position:fixed;left:0;right:0;top:28%;text-align:center;font:64px var(--hud-display);letter-spacing:.14em;color:#fff;text-shadow:0 3px 0 #0006,0 0 14px #000,0 0 30px #e24;pointer-events:none;opacity:0');
  const text = el('div', '', root);
  const line = el('div', 'height:3px;width:min(46vw,420px);margin:6px auto 0;border-radius:2px;opacity:0', root);
  const sub = el('div', 'font:700 15px var(--hud-body);letter-spacing:.4em;margin-top:12px;text-shadow:0 2px 0 #0008,0 0 10px #000;opacity:0', root);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let up = false;
  /** restarts a CSS animation that is already on the element */
  const replay = (e: HTMLElement, cls: string): void => {
    e.classList.remove(cls);
    void e.offsetWidth;
    e.classList.add(cls);
  };
  const hide = (): void => {
    clearTimeout(timer);
    if (!up) return;
    up = false;
    root.classList.remove('hud-banner-in');
    root.classList.add('hud-banner-out');
  };
  return {
    /** the banner is on screen (other overlays wait for it) */
    get visible(): boolean {
      return up;
    },
    show(msg: string, color = '#fff', o: BannerOptions = {}): void {
      clearTimeout(timer);
      text.textContent = msg;
      root.style.color = color;
      line.style.background = `linear-gradient(90deg,transparent,${color},transparent)`;
      line.style.boxShadow = `0 0 12px ${color}`;
      sub.textContent = o.sub ?? '';
      sub.style.display = o.sub ? 'block' : 'none';
      root.classList.remove('hud-banner-out');
      replay(root, 'hud-banner-in');
      replay(line, 'hud-banner-line');
      if (o.sub) replay(sub, 'hud-banner-sub');
      if (o.flash) {
        const wash = el('div', `background:radial-gradient(ellipse at 50% 32%,${color}55 0%,${color}18 45%,transparent 75%)`);
        wash.className = 'hud-wash';
        setTimeout(() => wash.remove(), 1000);
      }
      up = true;
      timer = setTimeout(hide, holdMs);
    },
    hide,
  };
}

export interface OfferChoice {
  def: AdaptationDef;
  /** rank the player has now (0 = new) */
  rank: number;
  /** "fed by: shelled ×3" when the DNA eaten favoured this option */
  fed?: string | null;
}

export interface OfferHooks {
  /** the pointer moved onto a card (a sound hook) */
  hover?: (index: number) => void;
}

export function createOffer(hooks: OfferHooks = {}) {
  const root = el('div', 'position:fixed;inset:0;z-index:16;background:radial-gradient(ellipse at 50% 50%,#2a0c1acc 0%,#0a0308ee 100%);display:none;align-items:center;justify-content:center;flex-direction:column;gap:22px;font:13px var(--hud-body);color:var(--text)');
  root.className = 'hud-offer';
  const title = el('div', 'font:48px var(--hud-display);letter-spacing:.2em;color:var(--accent);text-shadow:0 0 22px #7ff0d466,0 3px 0 #0008', root);
  title.textContent = 'ADAPT';
  title.className = 'hud-offer-title';
  const row = el('div', 'display:flex;gap:22px;align-items:stretch', root);
  const hint = el('div', 'color:var(--dim);letter-spacing:.06em', root);
  hint.className = 'hud-offer-hint';
  hint.textContent = 'click a card, or press 1 / 2 / 3';
  let current: { choices: OfferChoice[]; pick: (i: number) => void } | null = null;

  /** The pick beat: a copy of the open screen stays for a moment over the resumed game. The picked card flashes and flies up, the others drop away, the backdrop fades. */
  function flashOut(picked: number): void {
    const ghost = root.cloneNode(true) as HTMLElement;
    ghost.classList.add('hud-ghost');
    // the copy is only to look at: its text moves into CSS (theme.ts), so it is never found as page text
    ghost.querySelectorAll<HTMLElement>('*').forEach((n) => {
      if (n.childElementCount || !n.textContent) return;
      n.dataset.text = n.textContent;
      n.textContent = '';
    });
    [...ghost.children[1]!.children].forEach((c, i) => {
      if (i !== picked) return void c.classList.add('hud-spurned');
      c.classList.add('hud-picked');
      const f = document.createElement('div');
      f.className = 'hud-flash';
      c.appendChild(f);
    });
    document.body.appendChild(ghost);
    setTimeout(() => ghost.remove(), 600);
  }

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
      choices.forEach(({ def, rank, fed }, i) => {
        const st = cardStyle(def);
        const c = st.color;
        const card = el(
          'div',
          `--i:${i};position:relative;width:236px;padding:16px 16px 14px;background:linear-gradient(170deg,#2c1424,#170a13);border:2px solid ${c};border-radius:14px;cursor:pointer;display:flex;flex-direction:column;gap:9px;box-shadow:0 8px 28px #000a,0 0 18px ${c}44,inset 0 0 30px ${c}14`,
          row,
        );
        card.className = 'hud-card';
        card.style.setProperty('--tilt', `${((i - (choices.length - 1) / 2) * 3).toFixed(1)}deg`);
        card.style.setProperty('--c', c);
        card.addEventListener('mouseenter', () => {
          card.style.boxShadow = `0 12px 34px #000c,0 0 30px ${c}88,inset 0 0 36px ${c}28`;
          hooks.hover?.(i);
        });
        card.addEventListener('mouseleave', () => (card.style.boxShadow = `0 8px 28px #000a,0 0 18px ${c}44,inset 0 0 30px ${c}14`));
        const head = el('div', 'display:flex;align-items:center;gap:10px', card);
        const badge = el('div', `width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:24px;color:${c};background:radial-gradient(circle at 35% 30%,${c}44,#0006);border:2px solid ${c};text-shadow:0 0 10px ${c}`, head);
        badge.textContent = st.icon;
        const meta = el('div', 'display:flex;flex-direction:column;gap:3px;flex:1', head);
        el('div', `font:800 11px var(--hud-body);letter-spacing:.14em;color:${c}`, meta).textContent = st.label === def.kind.toUpperCase() ? st.label : `${st.label} · ${def.kind.toUpperCase()}`;
        const keyChip = el('span', '', head);
        keyChip.className = 'hud-key';
        keyChip.textContent = String(i + 1);
        el('div', 'font:800 19px/1.15 var(--hud-body);letter-spacing:.01em;text-shadow:0 2px 4px #000a', card).textContent = def.name;
        el('div', 'color:#e6d3da;line-height:1.45;font-size:13.5px;flex:1', card).textContent = def.desc;
        // risky badge and fed-by sit above the pips, so the pips are the last row on every card
        card.addEventListener('click', () => current?.pick(i));
      });
      current = {
        choices,
        pick: (i) => {
          current = null;
          flashOut(i);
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
    if (e.code !== 'F2') return;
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
      line('SYSTEMS (F2)', '#6fd');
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

/** Red screen-edge vignette for low HP. `set(alpha, color)` every frame. */
export function createVignette() {
  const root = el('div', 'position:fixed;inset:0;pointer-events:none;opacity:0;z-index:4');
  root.dataset.role = 'lowhp-vignette';
  let shown = '';
  return {
    set(alpha: number, color: string): void {
      root.style.opacity = alpha.toFixed(3);
      if (color !== shown) {
        shown = color;
        root.style.background = `radial-gradient(ellipse at center, transparent 25%, ${color} 100%)`;
      }
    },
  };
}

/** A red flash at the screen edge when the player is hit: fades over `time` seconds from `peak` opacity. Separate from the low-HP vignette, which it never touches. */
export function createHurtFlash() {
  const root = el('div', 'position:fixed;inset:0;pointer-events:none;opacity:0;z-index:4');
  root.dataset.role = 'hurt-flash';
  let shown = '';
  return {
    pulse(color: string, peak: number, time: number): void {
      if (color !== shown) {
        shown = color;
        root.style.background = `radial-gradient(ellipse at center, transparent 25%, ${color} 100%)`;
      }
      root.getAnimations().forEach((a) => a.cancel());
      root.animate([{ opacity: peak }, { opacity: 0 }], { duration: time * 1000, easing: 'ease-out' });
    },
  };
}

/** One arrow per off-screen germ, pooled. `begin()`, then `mark()` for each, then `end()`. */
export function createEdgeArrows() {
  const pool: HTMLElement[] = [];
  let used = 0;
  const make = (): HTMLElement => {
    const a = el('div', 'position:fixed;left:0;top:0;pointer-events:none;z-index:4;display:none;will-change:transform');
    a.dataset.role = 'edge-arrow';
    pool.push(a);
    return a;
  };
  return {
    begin(): void {
      used = 0;
    },
    mark(x: number, y: number, angle: number, size: number, color: string, opacity: number, scale = 1): void {
      const a = pool[used] ?? make();
      used++;
      a.style.display = 'block';
      a.style.opacity = String(opacity);
      a.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${angle.toFixed(3)}rad) scale(${scale.toFixed(2)})`;
      // a triangle pointing +x (the angle 0 direction), centred on its anchor
      a.style.width = '0';
      a.style.height = '0';
      a.style.marginLeft = `${-size / 2}px`;
      a.style.marginTop = `${-size / 2}px`;
      a.style.borderTop = `${size / 2}px solid transparent`;
      a.style.borderBottom = `${size / 2}px solid transparent`;
      a.style.borderLeft = `${size}px solid ${color}`;
      a.style.filter = 'drop-shadow(0 0 3px #000)';
    },
    end(): void {
      for (let i = used; i < pool.length; i++) pool[i]!.style.display = 'none';
    },
  };
}

/** A dark layer for scene changes: `cover` fades to dark and calls `done` when it is dark, `reveal` fades back out. */
export function createVeil() {
  const root = el('div', 'position:fixed;inset:0;z-index:40;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 50% 50%,#1a0610 0%,#050106 100%)');
  root.className = 'hud-veil';
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    cover(done: () => void, ms = 260): void {
      clearTimeout(timer);
      root.style.setProperty('--ms', `${ms}ms`);
      root.style.pointerEvents = 'auto'; // clicks during the fade don't reach the scene
      root.style.opacity = '1';
      timer = setTimeout(done, ms);
    },
    reveal(ms = 420): void {
      clearTimeout(timer);
      root.style.setProperty('--ms', `${ms}ms`);
      root.style.pointerEvents = 'none';
      root.style.opacity = '0';
    },
  };
}
