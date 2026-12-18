// Debug panel entry. `installDebugPanel` once at boot, then `panel.setPlayer(ch)`.
// `~` toggles it; `?debug` in the URL opens it at start. In dev, saving a file in
// data/ is validated first and applied live (see dataHotReload in vite.config.ts).
import { DebugPanel, type DebugPanelOptions } from './panel';
import { TunePanel } from './tunePanel';

export { DebugPanel, type AdaptHooks, type AudioReadout, type DebugPanelOptions, type SandboxHooks, type SaveHooks } from './panel';
export { EventFeed } from './eventFeed';
export { inspect, type Snapshot } from './inspect';
export { LiveData, dataName, knownTags } from './liveData';
export { TagForcer } from './tagForcer';
export { TUNABLES, Tuner, type TuneItem } from './tune';
export { TunePanel } from './tunePanel';

/** Sent by the dataHotReload Vite plugin. */
export interface DataChanged {
  name: string;
  json?: unknown;
  error?: string;
}

declare global {
  interface Window {
    __debug?: DebugPanel;
    __tune?: TunePanel;
  }
}

export interface InstallOptions extends DebugPanelOptions {
  /**
   * The game rebuilds from `store.onChange`, so a valid disk edit applies live.
   * Until then (false) a valid disk edit reloads the page; an invalid one never does.
   */
  live?: boolean;
}

export function installDebugPanel(opts: InstallOptions): DebugPanel {
  const panel = new DebugPanel(opts);
  window.__debug = panel;

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.repeat) return;
    e.preventDefault();
    panel.toggle();
  });
  // While the panel is open, 1–9 spawn the nth germ at the cursor (the panel itself swallows keys typed in it).
  window.addEventListener('keydown', (e) => {
    const n = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (n && panel.visible && !e.repeat && !e.ctrlKey && !e.metaKey) panel.spawnNth(Number(n) - 1);
  });
  if (new URLSearchParams(location.search).has('debug')) panel.toggle(true);

  // Tuning sliders for playtests: F1 or `?tune`. Same data path as the JSON editor, so edits are validated and live.
  const tune = new TunePanel(panel.data, opts.store);
  window.__tune = tune;
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F1' || e.repeat) return;
    e.preventDefault();
    tune.toggle();
  });
  if (new URLSearchParams(location.search).has('tune')) tune.toggle(true);

  if (import.meta.hot) {
    import.meta.hot.on('data:changed', (msg: DataChanged) => {
      if (msg.error !== undefined) {
        panel.showErrors(`disk: ${msg.name}`, [{ file: msg.name, path: '', message: msg.error }]);
        console.warn(`[data] ${msg.name}: ${msg.error}`);
        return;
      }
      const errors = panel.diskChanged(msg.name, msg.json);
      if (errors.length) console.warn(`[data] ${msg.name}: ${errors.length} error(s), old content kept`, errors);
      else if (!opts.live) location.reload();
      else console.info(`[data] reloaded ${msg.name}`);
    });
  }
  return panel;
}
