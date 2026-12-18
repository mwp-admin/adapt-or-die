// The look of the first-run flow: control prompts, pad glyphs, the title card and the run recap. Injected once, on the same
// variables the rest of the HUD reads (theme.ts), so a re-skin of data/tuning/hud.json carries over.
const CSS = `
.hud-glyphs{display:inline-flex;gap:4px;align-items:center}
.hud-pad{display:inline-block;min-width:26px;height:26px;box-sizing:border-box;padding:0 8px;line-height:24px;border:2px solid var(--edge);border-radius:13px;background:#ffffff14;color:var(--text);font:800 12px/22px var(--hud-body);letter-spacing:.04em;text-align:center}
.hud-pad-a,.hud-pad-b,.hud-pad-x,.hud-pad-y{width:26px;padding:0;border-radius:50%;font-size:13px}
.hud-pad-a{border-color:#5ac15a;color:#9af09a}
.hud-pad-b{border-color:#e0524f;color:#ff9a98}
.hud-pad-x{border-color:#4f8fe0;color:#9cc4ff}
.hud-pad-y{border-color:#e0b84f;color:#ffe29a}
.hud-tip{position:fixed;left:50%;bottom:calc(136px + env(safe-area-inset-bottom,0px));z-index:19;display:none;align-items:center;gap:12px;padding:9px 18px;max-width:calc(100vw - 24px);box-sizing:border-box;background:#14070fea;border:1px solid var(--edge);border-radius:14px;box-shadow:0 8px 28px #000b,0 0 22px #7ff0d41f;font:700 15px/1.25 var(--hud-body);letter-spacing:.03em;color:var(--text);pointer-events:none;transform:translateX(-50%)}
.hud-tip.in{display:flex;animation:hud-tip-in .38s cubic-bezier(.2,1.2,.3,1) both}
.hud-tip.in::after{content:"";position:absolute;inset:-1px;border-radius:14px;border:1px solid var(--accent);opacity:0;animation:hud-tip-ring 1.6s ease-out .3s 2}
.hud-tip.done{border-color:var(--accent);box-shadow:0 8px 28px #000b,0 0 26px #7ff0d466}
.hud-tip.out{display:flex;animation:hud-tip-out .32s ease-in forwards}
.hud-tip-tick{color:var(--accent);font-size:20px;line-height:1}
.hud-tip-text{min-width:0}
@keyframes hud-tip-in{from{opacity:0;transform:translate(-50%,14px) scale(.92)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
@keyframes hud-tip-out{to{opacity:0;transform:translate(-50%,-8px)}}
@keyframes hud-tip-ring{0%{opacity:.8;transform:scale(1)}100%{opacity:0;transform:scale(1.12,1.35)}}

.hud-title-card{position:fixed;inset:0;z-index:50;overflow:hidden auto;display:flex;flex-direction:column;align-items:center;justify-content:safe center;gap:14px;padding:18px 16px;box-sizing:border-box;cursor:pointer;font:14px var(--hud-body);color:var(--text);text-align:center;background:radial-gradient(ellipse at 50% 42%,#3a0f1f99 0%,#14040bee 66%,#070208f7 100%)}
.hud-title-bg{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.hud-title-bg i{position:absolute;display:block;border-radius:50%;background:radial-gradient(circle at 36% 32%,#ff6a82aa 0%,#c0243f88 38%,#5a0c1c55 70%,transparent 72%);filter:blur(1.5px);animation:hud-drift var(--d,26s) linear var(--delay,0s) infinite}
.hud-title-bg i:nth-child(3n){background:radial-gradient(circle at 36% 32%,#ffd9e255 0%,#c0546a44 40%,#5a0c1c33 70%,transparent 72%)}
.hud-title-bg i:nth-child(5n){background:radial-gradient(circle at 40% 36%,#7ff0d433 0%,#2a8a7a22 45%,transparent 70%)}
.hud-title-main{position:relative;display:flex;align-items:center;justify-content:center;gap:clamp(16px,4vw,56px);flex-wrap:wrap;width:100%}
.hud-title-left{display:flex;flex-direction:column;align-items:center;gap:12px}
.hud-logo{display:flex;flex-direction:column;align-items:center;line-height:.92;font-family:var(--hud-display);text-transform:uppercase;animation:hud-logo-in .7s cubic-bezier(.2,1.2,.3,1) both}
.hud-logo-adapt{font-size:clamp(54px,min(15vw,17vh),120px);letter-spacing:.1em;margin-right:-.1em;color:#fff;filter:drop-shadow(0 4px 0 #6a0f24) drop-shadow(0 0 24px #ff2a4a88)}
.hud-logo-or{display:flex;align-items:center;gap:12px;width:100%;margin:6px 0 4px;font:800 clamp(14px,2.6vw,20px) var(--hud-body);letter-spacing:.5em;color:var(--accent);text-shadow:0 0 12px #7ff0d466}
.hud-logo-or::before,.hud-logo-or::after{content:"";flex:1;height:2px;background:linear-gradient(90deg,transparent,var(--accent));opacity:.7}
.hud-logo-or::after{transform:scaleX(-1)}
.hud-logo-die{font-size:clamp(54px,min(15vw,17vh),120px);letter-spacing:.14em;margin-right:-.14em;color:#ff3b5c;filter:drop-shadow(0 4px 0 #3a0610) drop-shadow(0 0 28px #ff2a4acc);animation:hud-die-pulse 3.2s ease-in-out infinite alternate}
.hud-tagline{font:600 clamp(14px,2.2vw,19px)/1.3 var(--hud-body);letter-spacing:.05em;color:var(--accent);text-shadow:0 0 14px #0008;animation:hud-fade .6s ease-out .5s both}
.hud-title-right{display:flex;flex-direction:column;align-items:center;gap:10px}
.hud-title-right canvas,.hud-recap-body canvas{-webkit-mask-image:linear-gradient(#000 82%,transparent);mask-image:linear-gradient(#000 82%,transparent)}
.hud-title-right canvas{width:min(210px,24vw);height:auto;animation:hud-pop .6s cubic-bezier(.2,1.3,.4,1) .3s both}
.hud-controls{display:grid;grid-template-columns:auto auto;gap:7px 14px;align-items:center;text-align:left;padding:12px 18px;background:#1a0a12f0;border:1px solid var(--edge);border-radius:12px;animation:hud-fade .5s ease-out .6s both}
.hud-controls .k{display:flex;justify-content:flex-end}
.hud-controls .w{color:var(--dim)}
.hud-title-btns{position:relative;display:flex;flex-direction:column;align-items:center;gap:10px;margin-top:8px}
.hud-title-btn{display:flex;align-items:center;justify-content:center;gap:12px;min-height:46px;min-width:min(300px,80vw);box-sizing:border-box;padding:8px 26px;border:2px solid var(--edge);border-radius:12px;background:#1a0a12f2;color:var(--text);font:800 16px var(--hud-body);letter-spacing:.1em;text-transform:uppercase;cursor:pointer;user-select:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:transform .12s,border-color .12s,background .12s}
.hud-title-btn:hover{transform:translateY(-2px);border-color:var(--accent)}
.hud-title-btn.go{min-height:54px;border-color:var(--accent);color:var(--accent);background:#7ff0d414;box-shadow:0 0 18px #7ff0d433;font-size:19px;animation:hud-pulse 1.4s ease-in-out infinite}
.hud-title-btn .hud-key,.hud-title-btn .hud-pad{text-transform:none}
.hud-title-note{font-size:13px;color:#f96}
.hud-title-sound{font-size:13px;font-weight:700}
@media (max-width:640px),(max-height:520px){
.hud-title-card{gap:10px;padding:12px}
.hud-title-right canvas{display:none}
.hud-controls{gap:5px 12px;padding:9px 12px;font-size:13px}
.hud-title-btn{min-height:44px}
.hud-title-btn.go{min-height:48px}
}
@media (max-width:640px){
.hud-title-main{flex-direction:column;flex-wrap:nowrap;gap:10px}
.hud-title-left{display:contents}
.hud-logo{order:1}
.hud-tagline{order:2}
.hud-title-right{order:3}
.hud-title-btns{order:4;margin-top:6px}
}
@media (prefers-reduced-motion:reduce){.hud-title-bg i,.hud-logo-die{animation:none}}
@keyframes hud-drift{0%{transform:translate(0,0) rotate(0deg)}50%{transform:translate(var(--dx,40px),-55vh) rotate(180deg)}100%{transform:translate(calc(var(--dx,40px) * -1),-115vh) rotate(360deg)}}
@keyframes hud-logo-in{from{opacity:0;transform:translateY(-18px) scale(1.06)}to{opacity:1;transform:none}}
@keyframes hud-die-pulse{from{filter:drop-shadow(0 4px 0 #3a0610) drop-shadow(0 0 16px #ff2a4a88)}to{filter:drop-shadow(0 4px 0 #3a0610) drop-shadow(0 0 34px #ff2a4add)}}

.hud-recap{position:fixed;inset:0;z-index:30;display:none;flex-direction:column;align-items:center;justify-content:safe center;gap:12px;padding:18px 14px;box-sizing:border-box;overflow-y:auto;font:14px var(--hud-body);color:var(--text);text-align:center}
.hud-recap-title{font:clamp(44px,11vw,76px)/1 var(--hud-display);letter-spacing:.16em;margin-right:-.16em;text-shadow:0 3px 0 #0008,0 0 22px #000a}
.hud-recap-sub{font:600 clamp(14px,2.4vw,18px) var(--hud-body);color:#d9c7cc;letter-spacing:.04em;max-width:min(560px,92vw)}
.hud-recap-body{display:flex;align-items:center;justify-content:center;gap:clamp(14px,3vw,36px);flex-wrap:wrap;width:100%}
.hud-recap-body canvas{width:min(250px,34vw);height:auto}
.hud-recap-side{display:flex;flex-direction:column;gap:12px;text-align:left;width:min(360px,92vw)}
.hud-recap-stats{display:flex;flex-direction:column;padding:6px 14px;background:#12070ee0;border:1px solid var(--edge);border-radius:12px}
.hud-recap-stat{display:flex;justify-content:space-between;gap:16px;padding:5px 0;font:600 15px var(--hud-body);border-bottom:1px solid #ffffff12}
.hud-recap-stat:last-child{border-bottom:0}
.hud-recap-stat .l{color:var(--dim)}
.hud-recap-stat .v{color:#fff;font-weight:800;font-variant-numeric:tabular-nums;text-align:right}
.hud-recap-head{font:800 13px var(--hud-body);color:var(--accent);letter-spacing:.2em;text-transform:uppercase}
.hud-recap-list{display:flex;flex-direction:column;gap:3px;font:600 15px var(--hud-body)}
.hud-recap-btns{display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin-top:4px}
.hud-recap-btn{display:flex;align-items:center;justify-content:center;gap:10px;min-height:48px;min-width:min(190px,44vw);box-sizing:border-box;padding:8px 22px;border:2px solid var(--edge);border-radius:12px;background:#1a0a12f2;color:var(--text);font:800 16px var(--hud-body);letter-spacing:.1em;text-transform:uppercase;cursor:pointer;user-select:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:transform .12s,border-color .12s,background .12s,box-shadow .12s}
.hud-recap-btn.on{border-color:var(--accent);color:var(--accent);background:#7ff0d41a;box-shadow:0 0 16px #7ff0d44d;transform:translateY(-2px)}
.hud-recap-btn .hud-key,.hud-recap-btn .hud-pad{text-transform:none}
.hud-recap-hint{font-size:12px;color:var(--dim);letter-spacing:.04em}
@media (max-height:620px),(max-width:520px){
.hud-recap{gap:8px;padding:10px}
.hud-recap-body canvas{width:min(150px,36vw)}
.hud-recap-stat{padding:3px 0;font-size:14px}
.hud-recap-side{gap:8px}
}
`;

export function installOnboardingCss(): void {
  if (document.getElementById('hud-onboarding-css')) return;
  const style = document.createElement('style');
  style.id = 'hud-onboarding-css';
  style.textContent = CSS;
  document.head.appendChild(style);
}
