'use client';

import { useLocale } from '@/components/i18n/I18nProvider';
import { localPiece } from '@/lib/play/notation';

/** The letter under a figurine, as the page's language writes it: a screen reader says it (Db3 in German, not Qb3). */
export const PieceLetter = ({ p }: { p: string }) => localPiece(p, useLocale());
