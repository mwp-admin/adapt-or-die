// The run's ore on the HUD: one chip per resource carried (a coloured crystal and the count). Hidden until something is picked up.
// Finn's inventory screen shows the same pouch as "this run"; this strip is the always-on glance.
const el = (tag: string, css: string, parent: HTMLElement): HTMLElement => {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent.appendChild(e);
  return e;
};

export function createOrePouchHud() {
  const root = el('div', 'position:fixed;left:12px;top:76px;display:none;gap:6px;flex-wrap:wrap;max-width:calc(100vw - 134px);pointer-events:none;z-index:15', document.body);
  root.dataset.role = 'ore-pouch';
  const chips = new Map<string, { chip: HTMLElement; n: HTMLElement; last: number }>();
  return {
    show(v: boolean): void {
      root.dataset.shown = v ? '1' : '0';
      root.style.display = v && chips.size ? 'flex' : 'none';
    },
    /** `carried`: resource id -> count. `info` names and tints a resource. */
    set(carried: Record<string, number>, info: (id: string) => { name: string; color: string } | undefined): void {
      for (const [id, count] of Object.entries(carried)) {
        const def = info(id);
        let c = chips.get(id);
        if (!c) {
          const chip = el('div', 'display:flex;align-items:center;gap:6px;padding:3px 9px 3px 6px;background:#000a;border:1px solid var(--edge,#6fd);border-radius:8px;color:var(--text,#eee);font:800 13px var(--hud-body,ui-monospace,monospace);text-shadow:0 1px 3px #000', root);
          chip.dataset.resource = id;
          if (def) chip.title = def.name;
          const gem = el('div', `width:10px;height:14px;background:${def?.color ?? '#ccc'};clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%);box-shadow:0 0 8px ${def?.color ?? '#ccc'}`, chip);
          gem.style.filter = 'drop-shadow(0 0 3px ' + (def?.color ?? '#ccc') + ')';
          c = { chip, n: el('span', '', chip), last: 0 };
          chips.set(id, c);
          root.style.display = root.dataset.shown === '0' ? 'none' : 'flex';
        }
        c.n.textContent = `${def?.name ?? id}  ${count}`;
        if (count !== c.last) {
          c.last = count;
          c.chip.animate([{ transform: 'scale(1.25)', filter: 'brightness(2)' }, { transform: 'none', filter: 'none' }], { duration: 220, easing: 'ease-out' });
        }
      }
    },
    /** A new run: no chips. */
    reset(): void {
      root.replaceChildren();
      chips.clear();
      root.style.display = 'none';
    },
  };
}
export type OrePouchHud = ReturnType<typeof createOrePouchHud>;
