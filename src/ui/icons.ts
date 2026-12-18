// Line icons for the ability bar and the weapon slots: 24x24, drawn with currentColor so a tile's state colours them.
// The names are what data/meta/weapons/*.json calls `hud.*.icon`.

const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS: Record<string, string> = {
  sword: svg('<path d="M20 4 9.5 14.5"/><path d="M6.5 12.5l5 5"/><path d="M8 16 4.5 19.5"/><circle cx="4" cy="20" r="1.1" fill="currentColor"/><path d="M20 4h-3.5M20 4v3.5" stroke-width="1.6"/>'),
  spear: svg('<path d="M3.5 20.5 16 8"/><path d="M14 10 15.5 4 21 3 20 8.5Z" fill="currentColor"/><path d="M6.5 14.5l3 3" stroke-width="1.6"/>'),
  bow: svg('<path d="M8 3C18 8 18 16 8 21"/><path d="M8 3v18" stroke-width="1.2"/><path d="M3 12h15"/><path d="M15 9l3 3-3 3"/>'),
  slam: svg('<path d="M12 3v10"/><path d="M8 9.5l4 4 4-4"/><path d="M3.5 17.5c3-2 14-2 17 0"/><path d="M6 21c3-1.4 9-1.4 12 0" stroke-width="1.6"/>'),
  harpoon: svg('<path d="M3 21c4-1 6-3 9-8"/><path d="M12 12 20 4"/><path d="M14 4h6v6"/><path d="M13.5 9.5l-2 2" stroke-width="1.6"/>'),
  volley: svg('<path d="M4 20 19 5M19 5h-5M19 5v5"/><path d="M4 14 13 5M13 5h-3.5M13 5v3.5" stroke-width="1.6"/><path d="M10 20 19 11M19 11h-3.5M19 11v3.5" stroke-width="1.6"/>'),
  dash: svg('<path d="M4 6l6 6-6 6"/><path d="M12 6l6 6-6 6"/><path d="M20 6v12" stroke-width="1.4" opacity=".5"/>'),
  special: svg('<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z" fill="currentColor" fill-opacity=".25"/>'),
  boss: svg('<path d="M5 14a7 7 0 1 1 14 0v3l-2 1v2h-3v-2h-4v2H7v-2l-2-1Z" fill="currentColor" fill-opacity=".2"/><circle cx="9.3" cy="13" r="1.4" fill="currentColor"/><circle cx="14.7" cy="13" r="1.4" fill="currentColor"/>'),
};

/** The icon for a name, or a plain dot for one nobody drew. */
export const icon = (name: string): string => ICONS[name] ?? svg('<circle cx="12" cy="12" r="4" fill="currentColor"/>');
