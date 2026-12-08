import { describe, expect, it } from 'vitest';
import { kilterGenBoardForEditor, kilterGenServerUrl } from '../kiltergen-editor';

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
