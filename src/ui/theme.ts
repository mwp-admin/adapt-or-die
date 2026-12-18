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
.hud-card{transition:transform .14s,box-shadow .14s,border-color .14s,filter .14s;animation:hud-deal .5s cubic-bezier(.2,1.25,.4,1) both;animation-delay:calc(var(--i,0) * var(--stagger))}
.hud-card:hover{transform:translateY(-10px) scale(1.045);filter:brightness(1.12)}
.hud-card::after{content:"";position:absolute;inset:0;border-radius:12px;pointer-events:none;background:linear-gradient(115deg,transparent 35%,#ffffff2e 50%,transparent 65%);background-size:250% 100%;background-position:130% 0;opacity:0;transition:opacity .14s}
.hud-card:hover::after{opacity:1;animation:hud-sheen .7s ease-out}
.hud-offer{animation:hud-fade .35s ease-out both}
.hud-offer-title{animation:hud-slam .5s cubic-bezier(.2,1.2,.3,1) both}
.hud-offer-hint{animation:hud-fade .4s ease-out calc(var(--stagger) * 4 + .35s) both}
.hud-ghost{pointer-events:none;animation:hud-ghost .45s ease-in forwards}
.hud-ghost .hud-card,.hud-ghost .hud-offer-title,.hud-ghost .hud-offer-hint{animation:none;transition:none}
.hud-ghost .hud-card:hover{transform:none;filter:none}
.hud-ghost .hud-card::after{display:none}
.hud-ghost [data-text]::before{content:attr(data-text)}
.hud-ghost .hud-picked{animation:hud-picked .45s cubic-bezier(.2,.9,.3,1) forwards;z-index:2}
.hud-ghost .hud-spurned{animation:hud-spurned .3s ease-in forwards}
.hud-flash{position:absolute;inset:-2px;border-radius:14px;pointer-events:none;background:radial-gradient(circle at 50% 40%,#fff 0%,var(--c,#fff) 60%,transparent 100%);animation:hud-flash .4s ease-out forwards}
.hud-banner-in{animation:hud-banner-in .5s cubic-bezier(.2,1.1,.3,1) both}
.hud-banner-out{animation:hud-banner-out .4s ease-in forwards}
.hud-banner-line{animation:hud-line .6s cubic-bezier(.2,.8,.2,1) .1s both}
.hud-banner-sub{animation:hud-fade .35s ease-out .25s both}
.hud-wash{position:fixed;inset:0;pointer-events:none;animation:hud-wash .9s ease-out forwards}
.hud-end{animation:hud-fade .5s ease-out both}
.hud-end-title{animation:hud-slam .7s cubic-bezier(.2,1.2,.3,1) .15s both}
.hud-end-sub{animation:hud-fade .5s ease-out .75s both}
.hud-end-line{animation:hud-rise .4s cubic-bezier(.2,1.1,.4,1) calc(.7s + var(--i,0) * .09s) both}
.hud-end-row{animation:hud-slide .4s cubic-bezier(.2,1.1,.4,1) calc(1s + var(--i,0) * .1s) both}
.hud-end-cell{animation:hud-pop .6s cubic-bezier(.2,1.3,.4,1) .5s both}
.hud-end-btn{animation:hud-rise .5s cubic-bezier(.2,1.1,.4,1) var(--ready,.9s) both,hud-pulse 1.4s ease-in-out calc(var(--ready,.9s) + .5s) infinite}
.hud-win-title{animation:hud-slam .7s cubic-bezier(.2,1.2,.3,1) .15s both,hud-glow 1.6s ease-in-out .9s infinite alternate}
.hud-win-ring{position:absolute;left:50%;top:50%;width:80px;height:80px;margin:-40px;border-radius:50%;border:3px solid var(--c);pointer-events:none;animation:hud-ring 1.1s ease-out forwards}
.hud-veil{transition:opacity var(--ms,.3s) ease-in-out}
.hud-key{display:inline-block;min-width:22px;padding:2px 7px;border:1px solid var(--edge);border-bottom-width:3px;border-radius:6px;background:#ffffff10;color:var(--text);font:600 13px var(--hud-body);text-align:center}
.hud-pulse{animation:hud-pulse 1.4s ease-in-out infinite}
.hud-full{animation:hud-full .7s ease-in-out infinite alternate}
.hud-hit{animation:hud-hit .28s ease-out}
.hud-float{animation:hud-float 5s ease-in-out infinite alternate}
@keyframes hud-rise{from{opacity:0;transform:translateY(26px) scale(.94)}to{opacity:1;transform:none}}
@keyframes hud-deal{0%{opacity:0;transform:translateY(46px) rotate(var(--tilt,-4deg)) scale(.86)}60%{opacity:1}100%{opacity:1;transform:none}}
@keyframes hud-fade{from{opacity:0}to{opacity:1}}
@keyframes hud-slam{0%{opacity:0;transform:scale(1.7);letter-spacing:.7em;filter:blur(6px)}55%{opacity:1;filter:none}100%{opacity:1;transform:none}}
@keyframes hud-sheen{from{background-position:130% 0}to{background-position:-30% 0}}
@keyframes hud-ghost{0%,45%{opacity:1}100%{opacity:0}}
@keyframes hud-picked{0%{transform:scale(1);filter:brightness(1)}30%{transform:translateY(-14px) scale(1.14);filter:brightness(1.5)}100%{transform:translateY(-70px) scale(1.2);opacity:0;filter:brightness(1.2)}}
@keyframes hud-spurned{to{opacity:0;transform:translateY(34px) scale(.86)}}
@keyframes hud-flash{0%{opacity:.95}100%{opacity:0}}
@keyframes hud-banner-in{0%{opacity:0;transform:scale(.7);letter-spacing:.5em}100%{opacity:1;transform:none}}
@keyframes hud-banner-out{to{opacity:0;transform:translateY(-14px) scale(1.04)}}
@keyframes hud-line{from{transform:scaleX(0);opacity:1}to{transform:scaleX(1);opacity:.9}}
@keyframes hud-wash{0%{opacity:0}18%{opacity:1}100%{opacity:0}}
@keyframes hud-slide{from{opacity:0;transform:translateX(-26px)}to{opacity:1;transform:none}}
@keyframes hud-pop{0%{opacity:0;transform:scale(.6) translateY(24px)}100%{opacity:1;transform:none}}
@keyframes hud-glow{from{text-shadow:0 0 12px #7dffb088,0 0 14px #000}to{text-shadow:0 0 34px #7dffb0,0 0 60px #7dffb066,0 0 14px #000}}
@keyframes hud-ring{0%{opacity:.9;transform:scale(.4)}100%{opacity:0;transform:scale(9)}}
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
