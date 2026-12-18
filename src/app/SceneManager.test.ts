import { describe, expect, it } from 'vitest';
import { type AppContext, type Scene, type SceneId, SceneManager, type Veil } from './SceneManager';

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
    expect(() => m.go('map')).toThrow(/unknown scene/);
  });

  describe('with a veil', () => {
    function setup() {
      const log: string[] = [];
      let dark: (() => void) | null = null;
      const veil: Veil = { cover: (done) => ((dark = done), log.push('cover')), reveal: () => log.push('reveal') };
      const m = new SceneManager({ town: {} as AppContext['town'] }, veil);
      for (const id of ['town', 'map', 'run'] as const) m.register(fake(id, log));
      return { m, log, goDark: () => dark?.() };
    }

    it('the first scene comes in without a fade', () => {
      const { m, log } = setup();
      m.go('town');
      m.flush();
      expect(log).toEqual(['enter town']);
    });

    it('later switches wait for the dark, swap there, then fade back in', () => {
      const { m, log, goDark } = setup();
      m.go('town');
      m.flush();
      m.go('map');
      m.flush();
      expect(m.active?.id).toBe('town'); // still fading out
      expect(log).toEqual(['enter town', 'cover']);
      goDark();
      m.flush();
      expect(m.active?.id).toBe('map');
      expect(log).toEqual(['enter town', 'cover', 'exit town', 'enter map', 'reveal']);
    });

    it('the last go() during a fade wins and the screen is only covered once', () => {
      const { m, log, goDark } = setup();
      m.go('town');
      m.flush();
      m.go('map');
      m.go('run');
      goDark();
      m.flush();
      expect(m.active?.id).toBe('run');
      expect(log.filter((l) => l === 'cover')).toHaveLength(1);
    });
  });
});

describe('SceneManager ready gate', () => {
  it('holds a queued switch until the scene is ready', () => {
    const log: string[] = [];
    let ready = false;
    const m = new SceneManager({ town: {} as AppContext['town'] }, undefined, (id) => id !== 'run' || ready);
    m.register(fake('town', log));
    m.register(fake('run', log));
    m.go('town');
    m.flush();
    m.go('run');
    m.flush();
    expect(m.active?.id).toBe('town');
    ready = true;
    m.flush();
    expect(m.active?.id).toBe('run');
    expect(log).toEqual(['enter town', 'exit town', 'enter run']);
  });
});
