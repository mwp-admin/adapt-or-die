// A resource's picture: its icon when the data names one, else a gem tinted with its colour (the same tint as its ore).
import type { ResourceDef } from '../meta';
import { div } from './BuildingPanel';

/** `size` px square. The icon file (`icon` in data/meta/resources) is a path under public/. */
export function resourceIcon(def: ResourceDef, size = 28): HTMLElement {
  const icon = def.icon;
  const box = div(`width:${size}px;height:${size}px;flex:none;display:flex;align-items:center;justify-content:center`);
  box.dataset.role = 'icon';
  if (icon) {
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${icon}`;
    img.alt = '';
    img.draggable = false;
    img.style.cssText = 'width:100%;height:100%;object-fit:contain';
    box.append(img);
  } else {
    div(`width:${Math.round(size * 0.6)}px;height:${Math.round(size * 0.6)}px;background:${def.color};transform:rotate(45deg);border-radius:3px;box-shadow:0 0 8px ${def.color}88,inset 0 0 0 2px #fff3`, undefined, box);
  }
  return box;
}
