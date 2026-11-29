import { describe, expect, it } from 'vitest';
import { compareScore, evaluate, fullDeck, shuffledDeck } from '../../src/server/games/poker/cards.js';

const ev = (s: string) => evaluate(s.split(' '));

describe('hand ranking (AC-13, FR-057)', () => {
  it('recognises every category', () => {
    expect(ev('As Ks Qs Js Ts 2d 3c').rank).toBe('straight-flush');
    expect(ev('9h 9d 9s 9c 2d 3c 4h').rank).toBe('four-of-a-kind');
    expect(ev('9h 9d 9s 2c 2d 3c 4h').rank).toBe('full-house');
    expect(ev('Ah 9h 7h 4h 2h 3c Kd').rank).toBe('flush');
    expect(ev('5h 6d 7s 8c 9d 2c Kh').rank).toBe('straight');
    expect(ev('Ah 2d 3s 4c 5d 9c Kh').rank).toBe('straight');
    expect(ev('9h 9d 9s 2c 5d 3c Kh').rank).toBe('three-of-a-kind');
    expect(ev('9h 9d 5s 5c 2d 3c Kh').rank).toBe('two-pair');
    expect(ev('9h 9d 5s 6c 2d 3c Kh').rank).toBe('one-pair');
    expect(ev('9h Td 5s 6c 2d 3c Kh').rank).toBe('high-card');
  });
  it('orders hands and handles kickers, wheel and ties', () => {
    const cmp = (a: string, b: string) => Math.sign(compareScore(ev(a).score, ev(b).score));
    expect(cmp('Ah 2d 3s 4c 5d', '2h 3d 4s 5c 6d')).toBe(-1); // wheel is lowest straight
    expect(cmp('Ah Ad Ks 4c 5d', 'Ah Ad Qs 4c 5d')).toBe(1); // kicker
    expect(cmp('Ah Ad Ks Kc 5d', 'Ah Ad Ks Kc 6d')).toBe(-1);
    expect(cmp('2h 2d 2s Kc Kd', '3h 3d 3s 4c 4d')).toBe(-1);
    expect(cmp('As Ks Qd Jc 9h 2c 3c', 'Ac Kd Qh Js 9s 2d 3d')).toBe(0);
    expect(cmp('9h 9d 5s 5c 2d', 'Th 4d 4s 3c 3d')).toBe(1);
  });
  it('deck has 52 unique cards and respects a prefix', () => {
    expect(new Set(fullDeck()).size).toBe(52);
    const d = shuffledDeck(['As', 'Kd']);
    expect(d.slice(0, 2)).toEqual(['As', 'Kd']);
    expect(new Set(d).size).toBe(52);
  });
});
