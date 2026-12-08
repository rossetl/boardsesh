import { describe, expect, it } from 'vitest';
import {
  gradeBars,
  kilterGenBoardForEditor,
  kilterGenServerUrl,
  nearestAngle,
  parseHandHolds,
} from '../kiltergen-editor';

const board = { boardName: 'kilter' as const, layoutId: 1, sizeId: 10, setIds: '1,20', angle: 40 };

describe('kilterGenServerUrl', () => {
  it('is off unless an http(s) address was set at bundle time', () => {
    expect(kilterGenServerUrl(undefined)).toBeNull();
    expect(kilterGenServerUrl('')).toBeNull();
    expect(kilterGenServerUrl('sakura:8000')).toBeNull();
    expect(kilterGenServerUrl('http://100.83.77.50:8000')).toBe('http://100.83.77.50:8000');
    expect(kilterGenServerUrl('https://kg.example.ts.net')).toBe('https://kg.example.ts.net');
  });
});

describe('kilterGenBoardForEditor', () => {
  it('maps the editor board, whose set ids are a comma string', () => {
    expect(kilterGenBoardForEditor(board)).toEqual({ boardName: 'kilter', layoutId: 1, sizeId: 10, setIds: [1, 20] });
  });

  it('is null where KilterGen cannot set climbs', () => {
    expect(kilterGenBoardForEditor({ ...board, setIds: '1' })).toBeNull();
    expect(kilterGenBoardForEditor({ ...board, sizeId: 27 })).toBeNull();
    expect(kilterGenBoardForEditor({ ...board, boardName: 'tension' as never, layoutId: 9 })).toBeNull();
  });
});

describe('nearestAngle', () => {
  it('snaps the working angle onto the angles KilterGen lists', () => {
    expect(nearestAngle([0, 5, 10, 40, 45], 42)).toBe(40);
    expect(nearestAngle([20, 25], 70)).toBe(25);
    expect(nearestAngle([], 33)).toBe(33);
  });
});

describe('gradeBars', () => {
  const dist = [
    { difficultyId: 12, probability: 0.001 },
    { difficultyId: 10, probability: 0 },
    { difficultyId: 13, probability: 0.2 },
    { difficultyId: 14, probability: 0.004 },
    { difficultyId: 15, probability: 0.5 },
    { difficultyId: 16, probability: 0.295 },
    { difficultyId: 17, probability: 0 },
  ];

  it('keeps the grades between the first and last with probability, in order, scaled to the tallest', () => {
    const bars = gradeBars(dist, (id) => `g${id}`);
    expect(bars.map((b) => b.difficultyId)).toEqual([13, 14, 15, 16]);
    expect(bars.map((b) => b.label)).toEqual(['g13', 'g14', 'g15', 'g16']);
    expect(bars[2]).toMatchObject({ share: 1, top: true });
    expect(bars[0]).toMatchObject({ share: 0.4, top: false });
  });

  it('is empty when nothing reaches the floor', () => {
    expect(gradeBars([{ difficultyId: 10, probability: 0.001 }], String)).toEqual([]);
  });
});

describe('parseHandHolds', () => {
  it('keeps digits only, and empty means any', () => {
    expect(parseHandHolds('', 2, 15, false)).toEqual({ text: '', value: null });
    expect(parseHandHolds('7a', 2, 15, false)).toEqual({ text: '7', value: 7 });
  });

  it('leaves an out-of-range number alone while typing and clamps it when the field is left', () => {
    expect(parseHandHolds('1', 2, 15, false)).toEqual({ text: '1', value: null });
    expect(parseHandHolds('1', 2, 15, true)).toEqual({ text: '2', value: 2 });
    expect(parseHandHolds('40', 2, 15, true)).toEqual({ text: '15', value: 15 });
  });
});
