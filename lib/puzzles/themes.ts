import type { MsgKey, T } from '@/lib/i18n/t';

// The translated label; a theme with no message falls back to its key split into words.
export function themeLabel(key: string, t?: T): string {
  const k = `puzzles.theme.${key}`;
  const msg = t?.(k as MsgKey);
  if (msg && msg !== k) return msg;
  const s = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-zA-Z])(\d)/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** One plain line on what the pattern is; none for a name that says it all (a rook endgame) or an obscure mate. */
export function themeAbout(key: string, t: T): string {
  const k = `puzzles.about.${key}`;
  const msg = t(k as MsgKey);
  return msg === k ? '' : msg;
}

/** The first patterns to learn, in order: all a player sees before asking for the rest. */
export const BASIC = ['fork', 'pin', 'skewer', 'hangingPiece', 'discoveredAttack', 'backRankMate', 'mateIn1', 'mateIn2'];

const GROUPS = {
  basic: BASIC,
  ideas: ['trappedPiece', 'capturingDefender', 'deflection', 'attraction', 'discoveredCheck', 'doubleCheck', 'intermezzo', 'clearance', 'interference', 'xRayAttack', 'quietMove',
    'sacrifice', 'defensiveMove', 'zugzwang'],
  king: ['exposedKing', 'attackingF2F7', 'kingsideAttack', 'queensideAttack', 'castling', 'smotheredMate', 'mateIn3', 'mateIn4', 'mateIn5'],
  pawns: ['advancedPawn', 'promotion', 'underPromotion', 'enPassant'],
  endings: ['pawnEndgame', 'knightEndgame', 'bishopEndgame', 'rookEndgame', 'queenEndgame', 'queenRookEndgame'],
};
export type ThemeGroup = keyof typeof GROUPS | 'mates' | 'rest';

/** Every theme in the puzzle index, grouped; what no group names is a named mate or goes last, so none is ever lost. */
export function groupThemes(keys: string[]): [ThemeGroup, string[]][] {
  const named = new Set(Object.values(GROUPS).flat());
  const left = keys.filter((k) => k !== 'mix' && !named.has(k));
  return ([
    ...Object.entries(GROUPS).map(([g, list]) => [g, list.filter((k) => keys.includes(k))]),
    ['mates', left.filter((k) => k.endsWith('Mate'))], ['rest', left.filter((k) => !k.endsWith('Mate'))],
  ] as [ThemeGroup, string[]][]).filter(([, list]) => list.length > 0);
}
