// Move sounds made on the spot with Web Audio: a short filtered noise burst reads as a piece set down on wood.
// No audio files to load or license. The context starts on the first sound, which always follows a click or key.

import { Chess } from 'chess.js';

export type MoveSound = 'move' | 'capture' | 'check';

let ctx: AudioContext | null = null;

function knock(ac: AudioContext, at: number, freq: number, gain: number, ms: number) {
  const len = Math.ceil((ac.sampleRate * ms) / 1000);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; // a fast-decaying click
  const src = ac.createBufferSource();
  src.buffer = buf;
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = 1.2;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(band).connect(g).connect(ac.destination);
  src.start(at);
}

const RATTLE_MS = 220; // moves closer together than this are someone going through a game, not playing one
let lastAsked = -Infinity;
let waiting: ReturnType<typeof setTimeout> | undefined;

/** A move's sound. Moves that follow each other quickly (an arrow key held down) stay silent; the last one sounds (391). */
export function playMove(kind: MoveSound) {
  const quick = performance.now() - lastAsked < RATTLE_MS;
  lastAsked = performance.now();
  clearTimeout(waiting);
  if (quick) waiting = setTimeout(() => sound(kind), RATTLE_MS);
  else sound(kind);
}

function sound(kind: MoveSound) {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    if (kind === 'capture') {
      knock(ctx, now, 700, 0.7, 70);
      knock(ctx, now + 0.045, 480, 0.55, 70);
    } else {
      knock(ctx, now, 850, 0.55, 60);
    }
    if (kind === 'check') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.035, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(now + 0.06);
      o.stop(now + 0.26);
    }
  } catch {
    // no Web Audio (old browser, test runner): stay silent
  }
}

/** What the step from one position to the next sounds like: fewer pieces is a capture; a check wins over both. */
export function soundFor(prevFen: string, nextFen: string, inCheck: boolean): MoveSound {
  if (inCheck) return 'check';
  const count = (f: string) => f.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;
  return count(nextFen) < count(prevFen) ? 'capture' : 'move';
}

// Same placement, side, castling and en passant: the move counters may be written differently.
const core = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
/** Whether `to` is one legal move after `from`. */
export function oneMove(from: string, to: string): boolean {
  try {
    const want = core(to);
    return new Chess(from).moves({ verbose: true }).some((m) => core(m.after) === want);
  } catch { return false; }
}

/**
 * Whether a board change sounds like a move: one or two moves on (a move and its reply land together in puzzles and
 * the masters guess) or one back (stepping back through a game). A jump of three or more, like a calculated line
 * revealed at its end, would sound like a capture or check it doesn't show.
 */
export function nearMove(from: string, to: string): boolean {
  try {
    // squares whose piece differs: two moves change at most 6 (castling 4, a capture or move 2); the first move
    // starts on one of them, so only those few moves are tried
    const b1 = new Chess(from).board().flat(), b2 = new Chess(to).board().flat();
    const changed = new Set<string>();
    b1.forEach((p, i) => { const q = b2[i]; if (p?.type !== q?.type || p?.color !== q?.color) changed.add('abcdefgh'[i % 8] + (8 - Math.floor(i / 8))); });
    if (changed.size === 0 || changed.size > 6) return false;
    if (oneMove(from, to) || oneMove(to, from)) return true;
    return new Chess(from).moves({ verbose: true }).some((m) => changed.has(m.from) && oneMove(m.after, to));
  } catch { return false; }
}
