import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  afterMove,
  attackedBy,
  discovered,
  endgameType,
  endsInMate,
  lineAttacks,
  materialGain,
  phaseOf,
} from './motifs';

const FORK = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
const DISC = 'k6r/8/8/8/3N4/8/1B6/4K3 w - - 0 1';

describe('materialGain', () => {
  it('counts the line from the mover side and stops at illegal moves', () => {
    expect(materialGain(FORK, ['d5c7', 'e8d7', 'c7a8'])).toBe(5);
    expect(materialGain(FORK, ['d5c7', 'zz99', 'c7a8'])).toBe(0);
    expect(materialGain(FORK, [])).toBe(0);
  });
  it('is measured from black when black is to move', () => {
    expect(materialGain('4k3/8/8/3q4/4N3/8/8/4K3 b - - 0 1', ['d5e4'])).toBe(3);
  });
});

describe('endsInMate', () => {
  it('requires a legal PV ending in checkmate', () => {
    expect(endsInMate('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', ['a1a8'])).toBe(true);
    expect(endsInMate('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', ['a1a7'])).toBe(false);
    expect(endsInMate('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', ['a1a8', 'zz99'])).toBe(false);
  });
});

describe('geometry', () => {
  it('finds attacked enemy pieces', () => {
    expect(attackedBy(afterMove(FORK, 'd5c7')!, 'c7').sort()).toEqual(['a8', 'e8']);
  });
  it('finds pins and skewers', () => {
    const pin = afterMove('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5')!;
    expect(lineAttacks(pin, 'b5')).toEqual([{ kind: 'pin', front: 'c6', back: 'e8' }]);
    const skewer = afterMove('q7/8/8/k7/8/8/7K/7R w - - 0 1', 'h1a1')!;
    expect(lineAttacks(skewer, 'a1')).toEqual([{ kind: 'skewer', front: 'a5', back: 'a8' }]);
  });
  it('finds discovered attacks', () => {
    expect(discovered(new Chess(DISC), afterMove(DISC, 'd4f3')!, { from: 'd4', to: 'f3' })).toEqual(['h8']);
  });
});

describe('phase', () => {
  it('classifies phase and endgame type', () => {
    expect(phaseOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe('opening');
    expect(phaseOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 20')).toBe('middlegame');
    expect(phaseOf('4k3/8/8/8/8/8/4P3/R3K2R w - - 0 30')).toBe('endgame');
    expect(endgameType('4k3/8/8/8/8/8/4P3/R3K2R w - - 0 30')).toBe('rook');
  });
  it('W18: heavy pieces with the queens on are a middlegame; a queen ending stays an ending', () => {
    expect(phaseOf('r2qr1k1/5ppp/8/8/8/8/5PPP/R2QR1K1 w - - 0 30')).toBe('middlegame'); // Q+R+R each
    expect(phaseOf('3qr1k1/5ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 30')).toBe('middlegame'); // Q+R each
    expect(phaseOf('3q2k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 30')).toBe('endgame'); // Q against Q
    expect(phaseOf('3q2k1/4bppp/8/8/8/8/4NPPP/3Q2K1 w - - 0 30')).toBe('endgame'); // Q and a minor each
    expect(phaseOf('3q2k1/2bnbppp/8/8/8/8/5PPP/3Q2K1 w - - 0 30')).toBe('middlegame'); // three minors on a side
    expect(phaseOf('2r1r1k1/5ppp/8/8/8/8/5PPP/2R1R1K1 w - - 0 30')).toBe('endgame'); // queens off
    expect(endgameType('4k3/8/8/8/8/8/4P3/4K3 w - - 0 50')).toBe('pawn');
    expect(endgameType('4k3/8/8/8/8/8/4P3/3QK3 w - - 0 50')).toBe('queen');
    expect(endgameType('4k3/8/8/8/8/8/4P3/2B1K3 w - - 0 50')).toBe('minor');
  });
});
