/**
 * Client of the KilterGen API v1: generate, complete and grade Kilter Board
 * Original climbs with KilterGen's models (https://github.com/rossetl/KilterGen,
 * docs/api.md). KilterGen runs as a separate HTTP server; this package only talks
 * to it, so it is pure TS with no dependencies and works on web and mobile.
 *
 *   const kg = createKilterGenClient({ baseUrl: 'http://workstation:8000' });
 *   const climb = await kg.generate({ angle: 40, grade: 'V5' });
 *   climb.frames; // Boardsesh frames, Kilter role codes 42-45
 */
export * from './types';
export * from './client';
export * from './boardsesh';
