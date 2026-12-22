import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

const rewrite = (path: string) => proxy(new NextRequest(`http://localhost${path}`)).headers.get('x-middleware-rewrite');

describe('proxy', () => {
  it('sends a link address no link could have to the 404, and keeps well-formed ones', () => {
    expect(rewrite('/shared/xyz')).toBe('http://localhost/en/not-a-link');
    expect(rewrite('/de/homework/xyz')).toBe('http://localhost/de/not-a-link');
    expect(rewrite('/shared/AAAAAAAAAAAAAAAAAAAAAA')).toBe('http://localhost/en/shared/AAAAAAAAAAAAAAAAAAAAAA');
    expect(rewrite('/es/homework/AAAAAAAAAAAAAAAAAAAAAA')).toBeNull(); // NextResponse.next()
    expect(rewrite('/homework')).toBe('http://localhost/en/homework');
  });
});
