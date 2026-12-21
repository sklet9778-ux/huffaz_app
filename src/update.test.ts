import { describe, expect, it } from 'vitest';
import { dismissedRecently, dueForCheck, isNewer, parseManifest } from './update';

describe('update check', () => {
  it('parses a valid manifest and rejects junk', () => {
    expect(parseManifest({ versionCode: 5, versionName: '1.4', downloadUrl: 'https://x/y.apk' })?.versionCode).toBe(5);
    expect(parseManifest({ versionCode: 'x', downloadUrl: 'https://x' })).toBeNull();
    expect(parseManifest({ versionCode: 5, downloadUrl: 'http://insecure' })).toBeNull();
    expect(parseManifest(null)).toBeNull();
  });
  it('only newer codes count', () => {
    const i = { versionCode: 5, versionName: '1.4', downloadUrl: 'https://x' };
    expect(isNewer(i, 4)).toBe(true); expect(isNewer(i, 5)).toBe(false); expect(isNewer(i, 6)).toBe(false);
  });
  it('checks at most daily and respects dismissal for a day', () => {
    const now = 10 * 864e5;
    expect(dueForCheck(0, now)).toBe(true);
    expect(dueForCheck(now - 3600e3, now)).toBe(false);
    expect(dueForCheck(now - 864e5, now)).toBe(true);
    const raw = JSON.stringify({ code: 5, at: now - 3600e3 });
    expect(dismissedRecently(5, raw, now)).toBe(true);
    expect(dismissedRecently(6, raw, now)).toBe(false);
    expect(dismissedRecently(5, JSON.stringify({ code: 5, at: now - 864e5 }), now)).toBe(false);
  });
});
