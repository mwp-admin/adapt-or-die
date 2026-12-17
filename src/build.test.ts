import { describe, expect, it } from 'vitest';
import { buildLabel } from './build';

describe('buildLabel', () => {
  it('shows build number and commit', () => {
    expect(buildLabel({ number: '42', commit: 'abc1234' })).toBe('build #42 · abc1234');
  });
});
