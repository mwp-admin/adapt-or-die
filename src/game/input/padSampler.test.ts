import { describe, expect, it } from 'vitest';
import { PadSampler } from './padSampler';

const makePad = () => ({ connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] });

describe('pad sampler', () => {
  it('a press and release between two reads still shows once', () => {
    const pad = makePad();
    const s = new PadSampler(() => [pad]);
    const read = s.reader();
    expect(read()[0]!.buttons[0]).toBe(false);
    pad.buttons[0]!.pressed = true;
    s.sample(); // the timer saw it down
    pad.buttons[0]!.pressed = false;
    expect(read()[0]!.buttons[0]).toBe(true); // the frame poll sees the tap
    expect(read()[0]!.buttons[0]).toBe(false); // and only once
  });

  it('a tap nobody sampled stays invisible (the API gives no history)', () => {
    const pad = makePad();
    const s = new PadSampler(() => [pad]);
    const read = s.reader();
    pad.buttons[0]!.pressed = true;
    pad.buttons[0]!.pressed = false;
    expect(read()[0]!.buttons[0]).toBe(false);
  });

  it('a held button reads down on every read', () => {
    const pad = makePad();
    const s = new PadSampler(() => [pad]);
    const read = s.reader();
    pad.buttons[1]!.pressed = true;
    expect(read()[0]!.buttons[1]).toBe(true);
    expect(read()[0]!.buttons[1]).toBe(true);
    pad.buttons[1]!.pressed = false;
    expect(read()[0]!.buttons[1]).toBe(false); // released before this read: nothing new
  });

  it('readers do not take taps from each other', () => {
    const pad = makePad();
    const s = new PadSampler(() => [pad]);
    const a = s.reader();
    const b = s.reader();
    pad.buttons[12]!.pressed = true;
    s.sample();
    pad.buttons[12]!.pressed = false;
    expect(a()[0]!.buttons[12]).toBe(true);
    expect(b()[0]!.buttons[12]).toBe(true);
    expect(a()[0]!.buttons[12]).toBe(false);
  });

  it('skips disconnected pads and copies the axes', () => {
    const pad = makePad();
    const gone = { ...makePad(), connected: false };
    const s = new PadSampler(() => [gone, null, pad]);
    pad.axes[0] = 0.5;
    const out = s.reader()();
    expect(out).toHaveLength(1);
    expect(out[0]!.axes[0]).toBe(0.5);
  });
});
