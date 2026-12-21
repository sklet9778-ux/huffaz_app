import { describe, expect, it } from 'vitest';
import { AVATAR_GROUPS, avatarById, isAvatarId } from './profile';
import { backupCode, backupFileText, parseBackup } from './backup';

describe('avatars', () => {
  it('has the five requested groups with choices each', () => {
    expect(AVATAR_GROUPS.map(g => g.label)).toEqual(['نساء', 'بنات', 'شباب', 'رجال', 'أطفال']);
    for (const g of AVATAR_GROUPS) expect(g.avatars.length).toBeGreaterThanOrEqual(4);
  });
  it('resolves ids and falls back safely', () => {
    expect(isAvatarId('men-mosque')).toBe(true);
    expect(isAvatarId('nope')).toBe(false);
    expect(avatarById('children-bear').symbol).toBe('🧸');
    expect(avatarById(undefined).id).toBeTruthy();
  });
});

describe('backup', () => {
  const state = { name: 'أمنية', avatar: 'women-moon', points: 120,
    levels: { 1: { tasmee: 100, quiz: 90, done: true } } };
  it('round-trips through copyable code (Arabic intact)', () => {
    expect(parseBackup(backupCode(state))).toEqual(state);
  });
  it('round-trips through file text', () => {
    expect(parseBackup(backupFileText(state))).toEqual(state);
  });
  it('rejects garbage and foreign files', () => {
    expect(parseBackup('hello')).toBeNull();
    expect(parseBackup('HUFFAZ1.%%%')).toBeNull();
    expect(parseBackup(JSON.stringify({ app: 'other', version: 1, state }))).toBeNull();
  });
});
