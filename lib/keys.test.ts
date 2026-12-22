import { describe, expect, it } from 'vitest';
import { keyIs } from './keys';

describe('keyIs', () => {
  it('reads the typed letter on Latin layouts and the physical key on others', () => {
    expect(keyIs({ key: 'm', code: 'Semicolon' }, 'm')).toBe(true); // AZERTY
    expect(keyIs({ key: ',', code: 'KeyM' }, 'm')).toBe(false); // AZERTY comma sits on QWERTY M
    expect(keyIs({ key: 'т', code: 'KeyN' }, 'n')).toBe(true); // Russian
    expect(keyIs({ key: 'מ', code: 'KeyN' }, 'n')).toBe(true); // Hebrew
    expect(keyIs({ key: 'b', code: 'KeyN' }, 'n')).toBe(false); // Dvorak
    expect(keyIs({ key: 'N', code: 'KeyN' }, 'n')).toBe(true);
  });
  it('brackets', () => {
    expect(keyIs({ key: '[', code: 'BracketLeft' }, '[')).toBe(true);
    expect(keyIs({ key: 'х', code: 'BracketLeft' }, '[')).toBe(true); // Russian
    expect(keyIs({ key: ']', code: 'BracketLeft' }, '[')).toBe(false); // Hebrew mirrors the brackets
    expect(keyIs({ key: ']', code: 'BracketLeft' }, ']')).toBe(true);
  });
});
