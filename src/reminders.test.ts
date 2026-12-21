import { describe, expect, it } from 'vitest';
import { ADHKAR, adhkarDue, adhkarPool, clampInterval, dailyDue,
  defaultReminders, inQuietHours, nextDailyAt, nextDhikr } from './reminders';

const at = (h: number, m = 0) => new Date(2026, 11, 21, h, m);

describe('الأذكار', () => {
  it('كل ذكر موثق بمصدر وفضل، والأنواع المطلوبة موجودة', () => {
    expect(ADHKAR.length).toBeGreaterThanOrEqual(20);
    ADHKAR.forEach(d => { expect(d.text).toBeTruthy(); expect(d.source).toBeTruthy(); expect(d.virtue).toBeTruthy(); });
    for (const c of ['tasbih','tahmid','tahlil','takbir','istighfar','salawat','other'] as const)
      expect(ADHKAR.some(d => d.cat === c)).toBe(true);
  });
  it('التناوب لا يكرر نفس الذكر متتالياً، والاختيار يقتصر على الأنواع المحددة', () => {
    const r = { ...defaultReminders(), categories: ['istighfar' as const] };
    expect(adhkarPool(r).every(d => d.cat === 'istighfar')).toBe(true);
    const seq = [0,1,2,3].map(i => nextDhikr({ ...r, adhkarIndex: i }).text);
    seq.forEach((t, i) => { if (i) expect(t).not.toBe(seq[i-1]); });
  });
});

describe('جدولة التذكيرات', () => {
  it('اليومي: مستحق بعد وقته مرة واحدة في اليوم', () => {
    const r = { ...defaultReminders(), dailyEnabled: true, dailyTime: '20:00' };
    expect(dailyDue(r, at(19, 59))).toBe(false);
    expect(dailyDue(r, at(20, 0))).toBe(true);
    expect(dailyDue({ ...r, lastDailyFired: '2026-12-21' }, at(21))).toBe(false);
    expect(dailyDue({ ...r, dailyEnabled: false }, at(21))).toBe(false);
  });
  it('الأذكار: كل مدة محددة، والمدة تُضبط ضمن حدود معقولة', () => {
    const r = { ...defaultReminders(), adhkarEnabled: true, intervalMin: 30, lastAdhkarAt: at(10).getTime() };
    expect(adhkarDue(r, at(10, 29))).toBe(false);
    expect(adhkarDue(r, at(10, 30))).toBe(true);
    expect(adhkarDue({ ...r, categories: [] }, at(12))).toBe(false);
    expect(clampInterval(1)).toBe(5); expect(clampInterval(99999)).toBe(1440); expect(clampInterval(45)).toBe(45);
  });
  it('ساعات الهدوء تعبر منتصف الليل وتمنع التذكيرين', () => {
    const r = { ...defaultReminders(), dailyEnabled: true, dailyTime: '23:30',
      adhkarEnabled: true, lastAdhkarAt: 0,
      quietEnabled: true, quietFrom: '23:00', quietTo: '05:00' };
    expect(inQuietHours(r, at(23, 30))).toBe(true);
    expect(inQuietHours(r, at(3))).toBe(true);
    expect(inQuietHours(r, at(12))).toBe(false);
    expect(dailyDue(r, at(23, 30))).toBe(false);
    expect(adhkarDue(r, at(3))).toBe(false);
    expect(adhkarDue(r, at(12))).toBe(true);
  });
  it('موعد اليومي القادم غداً إن فات وقت اليوم', () => {
    const r = { ...defaultReminders(), dailyTime: '20:00' };
    expect(nextDailyAt(r, at(19)).getDate()).toBe(21);
    expect(nextDailyAt(r, at(21)).getDate()).toBe(22);
  });
});
