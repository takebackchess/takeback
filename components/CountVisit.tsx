'use client';

import { useEffect } from 'react';
import { count } from '@/lib/count';

let counted = false; // once a page load: switching language mounts the layout again

export default function CountVisit() {
  useEffect(() => {
    if (counted) return;
    counted = true;
    count('visit');
  }, []);
  return null;
}
