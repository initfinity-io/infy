// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { describe, expect, it } from 'vitest';
import { trimTrailingSlashes } from './url.js';

describe('trimTrailingSlashes', () => {
  it('removes every trailing slash and nothing else', () => {
    expect(trimTrailingSlashes('https://example.com///')).toBe('https://example.com');
    expect(trimTrailingSlashes('https://example.com/a/b')).toBe('https://example.com/a/b');
    expect(trimTrailingSlashes('///')).toBe('');
    expect(trimTrailingSlashes('')).toBe('');
  });

  it('is fast on a long run of slashes', () => {
    const start = performance.now();
    trimTrailingSlashes(`a${'/'.repeat(200_000)}b`);
    expect(performance.now() - start).toBeLessThan(100);
  });
});
