// DOM bits for M3: DNA meter, "pick 1 of 3" overlay, Systems HUD (F2). Thin on purpose:
// the logic is in DnaSystem / SystemsFeed, which have tests.
import type { AdaptationDef } from '../core';
import type { Rarity } from '../core/content/schema';
import type { FeedLine } from './systemsFeed';
import { cardStyle } from './theme';
import { PadNav, padReader } from './menuModel';

const FONT = 'font:12px/1.4 ui-monospace,monospace;';

function el(tag: string, css: string, parent: HTMLElement = document.body): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent.appendChild(e);
  return e;
}

export function createMeter() {
  const root = el('div', 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 24px);color:var(--text);pointer-events:none;font:600 13px var(--hud-body);letter-spacing:.04em');
  root.className = 'hud-meter';
  // DNA is a currency (spent at the Gene Shaper), so the HUD shows a counter, not a bar that fills toward a pick
  const pill = el('div', 'display:flex;align-items:baseline;gap:10px;padding:5px 16px;background:#12070ecc;border:1px solid var(--edge);border-radius:999px;box-shadow:inset 0 2px 4px #000a,0 2px 8px #0008', root);
  const label = el('div', 'font-weight:800;color:var(--dna);letter-spacing:.1em;font-size:15px;transform-origin:center', pill);
  const info = el('div', 'color:var(--dim);font-weight:600;font-size:12px', pill);
  let shown = -1;
  return {
    /** hidden while the title card is up */
    show(v: boolean): void {
      root.style.display = v ? '' : 'none';
    },
    /** the pill swells and glows for a moment: DNA just landed */
    flash(l: { color: string; meterTime: number; meterScale: number }): void {
      pill.animate(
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
    /** the pouch; `hint` is a short line beside it (what the Gene Shaper can sell), empty for none */
    set(balance: number, hint = ''): void {
      if (balance !== shown) {
        shown = balance;
        label.textContent = `DNA ${balance}`;
      }
      if (info.textContent !== hint) info.textContent = hint;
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
  /** level the player has now (0 = new) */
  rank: number;
  rarity?: Rarity;
  /** the chance its trigger fires once it is yours (at the level you would have) */
  chance?: number;
}

const RARITY_COLOR: Record<Rarity, string> = { common: '#cfd8dc', uncommon: '#7fe08a', rare: '#5ab4ff', legendary: '#ffb02e' };

export interface OfferHooks {
  /** the pointer moved onto a card (a sound hook) */
  hover?: (index: number) => void;
}

/** One shelf card of the Gene Shaper. */
export interface ShopCardView extends OfferChoice {
  /** a fresh upgrade, a level-up of one you own, or a chain onto one you own */
  kind: 'new' | 'level' | 'chain';
  price: number;
  sold: boolean;
}

/** Everything the Gene Shaper screen shows; `shop()` and `refreshShop()` take it whole. */
export interface ShopView {
  balance: number;
  cards: ShopCardView[];
  rerollCost: number;
}

export interface ShopHooks {
  buy(index: number): void;
  reroll(): void;
  close(): void;
}

/**
 * The card screen. `show` is the free pick (the starter: take exactly one card, no price); `shop` is the Gene Shaper (prices in DNA,
 * buy any you can afford, SOLD cards stay, reroll, close). Keys 1/2/3, the mouse and the pad (left/right + A) work in both.
 */
export function createOffer(hooks: OfferHooks = {}) {
  const root = el('div', 'position:fixed;inset:0;z-index:16;background:radial-gradient(ellipse at 50% 50%,#2a0c1acc 0%,#0a0308ee 100%);display:none;align-items:center;justify-content:center;flex-direction:column;gap:22px;font:13px var(--hud-body);color:var(--text)');
  root.className = 'hud-offer';
  const title = el('div', 'font:clamp(30px,8vw,48px) var(--hud-display);letter-spacing:.2em;color:var(--accent);text-shadow:0 0 22px #7ff0d466,0 3px 0 #0008', root);
  title.textContent = 'ADAPT';
  title.className = 'hud-offer-title';
  const row = el('div', 'display:flex;gap:22px;align-items:stretch;flex-wrap:wrap;justify-content:center;max-width:100vw;padding:0 12px', root);
  // the shop's own bar: the pouch, the reroll and the way out
  const bar = el('div', 'display:none;align-items:center;gap:14px;flex-wrap:wrap;justify-content:center', root);
  const pouch = el('div', 'font:800 20px var(--hud-body);letter-spacing:.1em;color:var(--dna);text-shadow:0 1px 3px #000', bar);
  const rerollBtn = el('button', 'font:700 14px var(--hud-body);letter-spacing:.06em;color:var(--text);background:#ffffff10;border:2px solid var(--edge);border-radius:10px;padding:9px 16px;cursor:pointer', bar);
  rerollBtn.dataset.role = 'reroll';
  const closeBtn = el('button', 'font:700 14px var(--hud-body);letter-spacing:.06em;color:var(--text);background:#ffffff10;border:2px solid var(--edge);border-radius:10px;padding:9px 16px;cursor:pointer', bar);
  closeBtn.dataset.role = 'close';
  const hint = el('div', 'color:var(--dim);letter-spacing:.06em', root);
  hint.className = 'hud-offer-hint';
  hint.textContent = 'click an upgrade, or press 1 / 2 / 3';
  let current: { choices: OfferChoice[]; pick: (i: number) => void } | null = null;
  let shopHooks: ShopHooks | null = null;
  let view: ShopView | null = null;
  let sel = 0;
  const pads = new PadNav();
  const readPads = padReader();
  let raf = 0;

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

  /** Builds the cards into the row. `shop` adds the price tag and the sold stamp; `replay` false keeps the deal animation from running again. */
  function cards(choices: (OfferChoice & Partial<ShopCardView>)[], shop: boolean, replay: boolean): void {
    row.replaceChildren();
    choices.forEach(({ def, rank, price, sold, kind, rarity, chance }, i) => {
      const st = cardStyle(def);
      const c = st.color;
      const afford = !shop || (price ?? 0) <= (view?.balance ?? 0);
      const card = el(
        'div',
        `--i:${i};position:relative;width:236px;padding:16px 16px 14px;background:linear-gradient(170deg,#2c1424,#170a13);border:2px solid ${c};border-radius:14px;cursor:${sold || !afford ? 'default' : 'pointer'};display:flex;flex-direction:column;gap:9px;box-shadow:0 8px 28px #000a,0 0 18px ${c}44,inset 0 0 30px ${c}14${sold ? ';filter:grayscale(.85) brightness(.55)' : !afford ? ';filter:saturate(.55) brightness(.8)' : ''}${replay ? '' : ';animation:none'}`,
        row,
      );
      card.className = 'hud-card';
      card.dataset.index = String(i);
      if (shop) card.dataset.sold = String(!!sold);
      card.style.setProperty('--tilt', `${((i - (choices.length - 1) / 2) * 3).toFixed(1)}deg`);
      card.style.setProperty('--c', c);
      if (shop && i === sel && !sold) card.style.outline = '3px solid var(--accent)';
      card.addEventListener('mouseenter', () => {
        sel = i;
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
      const body = el('div', 'color:#e6d3da;line-height:1.45;font-size:13.5px;flex:1;display:flex;flex-direction:column;gap:6px', card);
      el('div', '', body).textContent = def.desc;
      if (rarity) {
        const rc = RARITY_COLOR[rarity];
        const line = el('div', `font:800 11px var(--hud-body);letter-spacing:.12em;color:${rc}`, body);
        line.dataset.role = 'rarity';
        line.textContent = `${rarity.toUpperCase()}${chance === undefined ? '' : ` · ${Math.round(chance * 100)}% CHANCE`}`;
      }
      if (def.negative) {
        const neg = el('div', 'font:700 12px var(--hud-body);color:#ff6b7a', body);
        neg.dataset.role = 'negative';
        neg.textContent = `COSTS YOU: ${def.negative}`;
      }
      if (shop) {
        const tag = el('div', `display:flex;justify-content:space-between;align-items:baseline;font:800 16px var(--hud-body);letter-spacing:.06em;color:${sold ? 'var(--dim)' : afford ? 'var(--dna)' : '#ff6b7a'}`, card);
        tag.dataset.role = 'price';
        el('span', 'font-size:11px;color:var(--dim);letter-spacing:.12em', tag).textContent = sold ? '' : kind === 'chain' ? 'CHAIN' : rank > 0 ? `LEVEL ${rank} → ${rank + 1}` : 'NEW';
        el('span', '', tag).textContent = sold ? '' : `${price} DNA`;
        if (sold) el('div', 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:800 34px var(--hud-display);letter-spacing:.2em;color:#fff;text-shadow:0 2px 10px #000;transform:rotate(-12deg);pointer-events:none', card).textContent = 'SOLD';
      }
      card.addEventListener('click', () => (shop ? shopHooks?.buy(i) : current?.pick(i)));
    });
  }

  function paintBar(): void {
    if (!view) return;
    pouch.textContent = `DNA ${view.balance}`;
    rerollBtn.textContent = `Reroll (${view.rerollCost} DNA) · R`;
    const can = view.balance >= view.rerollCost;
    rerollBtn.style.opacity = can ? '1' : '.45';
    rerollBtn.style.cursor = can ? 'pointer' : 'default';
    closeBtn.textContent = 'Leave · E';
  }

  function stop(): void {
    cancelAnimationFrame(raf);
  }

  const poll = (now: number): void => {
    if (!current && !shopHooks) return;
    const n = (view?.cards ?? current?.choices ?? []).length;
    for (const ev of pads.poll(now, readPads())) {
      if (ev === 'left') sel = (sel + n - 1) % Math.max(1, n);
      else if (ev === 'right') sel = (sel + 1) % Math.max(1, n);
      else if (ev === 'confirm') {
        if (shopHooks) shopHooks.buy(sel);
        else current?.pick(sel);
      } else if (ev === 'y') shopHooks?.reroll();
      else if (ev === 'back') shopHooks?.close();
      if (!current && !shopHooks) return;
      if (ev === 'left' || ev === 'right') {
        if (view) cards(view.cards, true, false);
        else row.querySelectorAll<HTMLElement>('.hud-card').forEach((c, i) => (c.style.outline = i === sel ? '3px solid var(--accent)' : ''));
      }
    }
    raf = requestAnimationFrame(poll);
  };

  addEventListener('keydown', (e) => {
    if (shopHooks) {
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'KeyR' || (i >= 0 && !e.repeat)) {
        e.preventDefault();
        e.stopImmediatePropagation(); // the screen owns these keys while it is open (Esc must not also open the pause menu)
        if (e.repeat) return;
        if (e.code === 'KeyR') shopHooks.reroll();
        else if (i >= 0) shopHooks.buy(i);
        else shopHooks.close();
      }
      return;
    }
    if (!current) return;
    const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
    if (i >= 0 && i < current.choices.length) {
      e.preventDefault();
      current.pick(i);
    }
  }, { capture: true });
  rerollBtn.addEventListener('click', () => shopHooks?.reroll());
  closeBtn.addEventListener('click', () => shopHooks?.close());

  function open(): void {
    sel = 0;
    pads.prime(readPads()); // the press that opened it must not also act in it
    stop();
    raf = requestAnimationFrame(poll);
    root.style.display = 'flex';
  }

  return {
    get open(): boolean {
      return current !== null || shopHooks !== null;
    },
    /** the free pick: three cards, take exactly one */
    show(choices: OfferChoice[], onPick: (def: AdaptationDef) => void): void {
      title.textContent = 'ADAPT';
      hint.textContent = 'click an upgrade, or press 1 / 2 / 3';
      bar.style.display = 'none';
      view = null;
      shopHooks = null;
      sel = 0;
      cards(choices, false, true);
      current = {
        choices,
        pick: (i) => {
          current = null;
          stop();
          flashOut(i);
          root.style.display = 'none';
          onPick(choices[i]!.def);
        },
      };
      open();
      row.querySelectorAll<HTMLElement>('.hud-card')[0]!.style.outline = '3px solid var(--accent)';
    },
    /** the Gene Shaper: prices, SOLD, reroll, leave */
    shop(v: ShopView, h: ShopHooks): void {
      title.textContent = 'GENE SHAPER';
      hint.textContent = '1 / 2 / 3 or click: buy · R: reroll · E / Esc: leave';
      bar.style.display = 'flex';
      current = null;
      shopHooks = h;
      view = v;
      open();
      cards(v.cards, true, true);
      paintBar();
    },
    /** the stock or the pouch changed: redraw without the deal animation */
    refreshShop(v: ShopView): void {
      if (!shopHooks) return;
      view = v;
      sel = Math.min(sel, Math.max(0, v.cards.length - 1));
      cards(v.cards, true, false);
      paintBar();
    },
    /** the card at `i` flares (bought, or turned down) */
    pulse(i: number, ok: boolean): void {
      const card = row.children[i] as HTMLElement | undefined;
      if (!card) return;
      if (ok) card.animate([{ boxShadow: '0 0 0 #7ff0d400' }, { boxShadow: '0 0 60px #7ff0d4cc' }, { boxShadow: '0 8px 28px #000a' }], { duration: 600, easing: 'ease-out' });
      else card.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }], { duration: 260 });
    },
    /** closes the shop screen */
    hideShop(): void {
      shopHooks = null;
      view = null;
      stop();
      root.style.display = 'none';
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
      for (const o of v.owned) line(`${o.name}  ${'●'.repeat(o.rank)}${'○'.repeat(Math.max(0, o.maxRank - o.rank))}  ${o.kind}`);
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
