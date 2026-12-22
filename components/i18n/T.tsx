'use client';

import { Fragment, type ReactNode } from 'react';
import { rich, type MsgKey, type Vars } from '@/lib/i18n/t';
import { figurines } from '@/components/chess/San';
import { useT } from './I18nProvider';

// <T k="x" components={{ link: (s) => <LocaleLink href="/y">{s}</LocaleLink> }} /> for "<link>…</link>" in the message.
// Its plain text goes through figurines, so a move or a signed number there ("−{drop}%") reads in order in Hebrew.
export function T({ k, vars, components = {} }: { k: MsgKey; vars?: Vars; components?: Record<string, (s: string) => ReactNode> }) {
  return <>{rich(useT()(k, vars), components).map((p, i) => typeof p === 'string' ? <Fragment key={i}>{figurines(p)}</Fragment> : p)}</>;
}
