import { describe, expect, it } from 'vitest';
import { isSoftwareRenderer } from './Environment';

describe('software renderer detection', () => {
  it('flags CPU rasterisers', () => {
    for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Microsoft Basic Render Driver']) expect(isSoftwareRenderer(n)).toBe(true);
  });
  it('leaves real GPUs alone', () => {
    for (const n of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'NVIDIA GeForce RTX 3060', 'Intel(R) UHD Graphics 620', '']) expect(isSoftwareRenderer(n)).toBe(false);
  });
});
