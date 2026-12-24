import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// parse5 7.0.0 up to 8.1.0 can be stalled by a crafted page (GHSA-wp8c-jm64-5g84).
// jsdom 26 asks for parse5 7, so package.json forces the patched one. Both lockfiles
// count: npm installs CI, Bun installs the preview.
const PATCHED = '8.1.1';
const atLeastPatched = (version: string) => version.localeCompare(PATCHED, undefined, { numeric: true }) >= 0;

describe('parse5 is the patched release', () => {
  it('in package-lock.json', () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    const versions = Object.entries(lock.packages as Record<string, { version: string }>)
      .filter(([path]) => path.endsWith('node_modules/parse5'))
      .map(([, entry]) => entry.version);
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter((version) => !atLeastPatched(version))).toEqual([]);
  });

  it('in bun.lock', () => {
    const versions = [...readFileSync('bun.lock', 'utf8').matchAll(/"parse5@(\d+\.\d+\.\d+)"/g)].map((match) => match[1]);
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter((version) => !atLeastPatched(version))).toEqual([]);
  });
});
