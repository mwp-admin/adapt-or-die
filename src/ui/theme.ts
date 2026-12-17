// HUD look: the CSS every overlay shares (fonts, palette, animations) comes from data/tuning/hud.json.
// Inline styles in dom.ts read the variables below, so changing the data re-skins the whole HUD.
import type { AdaptationDef } from '../core';
import type { HudTuning } from '../core/content/schema';

let hud: HudTuning | null = null;

/** Call once with the loaded data before any overlay is built; calling again re-skins (hot reload). */
export function installHud(cfg: HudTuning): void {
  hud = cfg;
  let style = document.getElementById('hud-theme') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'hud-theme';
    document.head.appendChild(style);
  }
  const p = cfg.palette;
  style.textContent = `
:root{--hud-body:${cfg.fonts.body};--hud-display:${cfg.fonts.display};--panel:${p.panel};--edge:${p.panelEdge};--text:${p.text};--dim:${p.dim};--accent:${p.accent};--danger:${p.danger};--dna:${p.dna};--dna2:${p.dnaDeep};--hp:${p.hp};--hp2:${p.hpDeep};--trail:${p.hpTrail};--gold:${p.gold};--stagger:${cfg.cardStagger}s}
.hud-title{font-family:var(--hud-display);letter-spacing:.08em;text-transform:uppercase}
.hud-body{font-family:var(--hud-body)}
.hud-card{transition:transform .14s,box-shadow .14s,border-color .14s;animation:hud-rise .32s cubic-bezier(.2,1.3,.4,1) both;animation-delay:calc(var(--i,0) * var(--stagger))}
.hud-card:hover{transform:translateY(-6px) scale(1.03)}
.hud-key{display:inline-block;min-width:22px;padding:2px 7px;border:1px solid var(--edge);border-bottom-width:3px;border-radius:6px;background:#ffffff10;color:var(--text);font:600 13px var(--hud-body);text-align:center}
.hud-pulse{animation:hud-pulse 1.4s ease-in-out infinite}
.hud-full{animation:hud-full .7s ease-in-out infinite alternate}
.hud-hit{animation:hud-hit .28s ease-out}
.hud-float{animation:hud-float 5s ease-in-out infinite alternate}
@keyframes hud-rise{from{opacity:0;transform:translateY(26px) scale(.94)}to{opacity:1;transform:none}}
@keyframes hud-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.75;transform:scale(1.04)}}
@keyframes hud-full{from{box-shadow:0 0 6px var(--dna),0 0 0 1px var(--dna)}to{box-shadow:0 0 22px var(--dna),0 0 0 1px var(--dna)}}
@keyframes hud-hit{0%{transform:translateX(0)}20%{transform:translateX(-5px)}45%{transform:translateX(4px)}70%{transform:translateX(-2px)}100%{transform:none}}
@keyframes hud-float{from{transform:translateY(-4px)}to{transform:translateY(4px)}}
`;
}

export interface CardStyle {
  icon: string;
  color: string;
  label: string;
  risky: boolean;
}

/** The icon, colour and label for an adaptation's card: risky first, then its first listed tag, then its kind. */
export function cardStyle(def: Pick<AdaptationDef, 'kind' | 'tags' | 'risk'>, cfg: HudTuning | null = hud): CardStyle {
  const fallback = { icon: '●', color: '#cccccc', label: def.kind.toUpperCase() };
  if (!cfg) return { ...fallback, risky: def.risk === 'risky' };
  if (def.risk === 'risky') return { ...cfg.risky, risky: true };
  const t = cfg.tags.find((x) => def.tags.includes(x.tag));
  if (t) return { icon: t.icon, color: t.color, label: t.label, risky: false };
  const k = cfg.kinds[def.kind];
  return { ...(k ?? fallback), risky: false };
}

export function hudConfig(): HudTuning {
  if (!hud) throw new Error('installHud() has not run');
  return hud;
}
