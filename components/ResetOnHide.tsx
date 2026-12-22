'use client';

import { Fragment, useLayoutEffect, useState, type ReactNode } from 'react';

/**
 * With cacheComponents, Next keeps a left route mounted inside a hidden <Activity>: state stays,
 * effects (timers, workers, game loops) are cleaned up. Pages built on those effects remount
 * fresh instead of coming back as a stalled game.
 */
export default function ResetOnHide({ children }: { children: ReactNode }) {
  const [key, setKey] = useState(0);
  useLayoutEffect(() => () => setKey((k) => k + 1), []);
  return <Fragment key={key}>{children}</Fragment>;
}
