import { describe, expect, it } from 'vitest';
import { againstBot, BOT_EVENT, botName, displayName, sameEvent } from './names';
import type { T } from '@/lib/i18n/t';

const t = ((key: string) => key) as unknown as T;

describe('displayName', () => {
  it('shows "Surname, First" as "First Surname"', () => {
    expect(displayName('Quill, Lia', t)).toBe('Lia Quill');
    expect(displayName(' Marsh-Quill ,Ana María ', t)).toBe('Ana María Marsh-Quill');
  });
  it('leaves other names alone', () => {
    expect(displayName('Lia Quill', t)).toBe('Lia Quill');
    expect(displayName('night_owl42', t)).toBe('night_owl42');
    expect(displayName('Quill, Lia, Jr.', t)).toBe('Quill, Lia, Jr.'); // more than one comma: not the PGN order
    expect(displayName('Quill,', t)).toBe('Quill,');
    expect(displayName('?', t)).toBe('?');
  });
  it('a bot in the reader\'s words, whatever language it was played in', () => {
    expect(displayName(botName(1), t)).toBe('games.bot.1');
    expect(displayName('Bot level 2', t)).toBe('Bot level 2'); // not one the app offers
  });
});

it('knows a game played here against a bot by its event, not by its source', () => {
  expect(againstBot({ source: 'pgn', event: BOT_EVENT })).toBe(true);
  expect(againstBot({ source: 'pgn', event: 'Club Championship' })).toBe(false);
  expect(againstBot({ source: 'pgn' })).toBe(false);
});

describe('sameEvent', () => {
  it('ignores case and outer spaces; one may contain the other', () => {
    expect(sameEvent('Riverbend Open', ' riverbend open ')).toBe(true);
    expect(sameEvent('Riverbend Open 2026', 'Riverbend Open')).toBe(true);
    expect(sameEvent('Riverbend Open', 'Lakeside Rapid')).toBe(false);
    expect(sameEvent('', 'Riverbend Open')).toBe(false);
    expect(sameEvent('Open', 'Lakeside Open')).toBe(false);
    expect(sameEvent('Riverbend Open', 'Open')).toBe(false);
    expect(sameEvent('Open', 'Open 2026')).toBe(true);
    expect(sameEvent('Riverbend Open', 'Riverbend Open, Section A')).toBe(true);
    expect(sameEvent('Riverbend', 'Riverbend Open')).toBe(true);
    expect(sameEvent('Club', 'Club Championship')).toBe(false);
  });
});
