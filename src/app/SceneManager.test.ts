import { describe, expect, it } from 'vitest';
import { type AppContext, type Scene, type SceneId, SceneManager } from './SceneManager';

function fake(id: SceneId, log: string[]): Scene {
  return {
    id,
    label: id,
    enter: () => log.push(`enter ${id}`),
    update: () => log.push(`update ${id}`),
    render: () => {},
    exit: () => log.push(`exit ${id}`),
  };
}

describe('SceneManager', () => {
  it('exits the old scene before entering the new one, at flush time', () => {
    const log: string[] = [];
    const m = new SceneManager({ town: {} as AppContext['town'] });
    m.register(fake('town', log));
    m.register(fake('run', log));
    m.go('town');
    m.flush();
    m.go('run');
    expect(log).toEqual(['enter town']);
    m.flush();
    expect(log).toEqual(['enter town', 'exit town', 'enter run']);
    expect(m.active?.id).toBe('run');
  });

  it('rejects an unknown scene', () => {
    const m = new SceneManager({ town: {} as AppContext['town'] });
    expect(() => m.go('run')).toThrow(/unknown scene/);
  });
});
