import Dexie from 'dexie';
import { expect, it } from 'vitest';
import { errorLine, hideSaveFailure, saveFailure, saveResult, sayAgain } from './saving';

it('a failed save is said until one works again, and each failure anew', async () => {
  const fail = () => saveResult(Promise.reject(new Error('full.\nstack'))).catch((e: Error) => e.message);
  expect(await fail()).toBe('full.\nstack'); // the caller still hears of it
  expect(saveFailure()).toEqual({ n: 1, error: 'full', full: false });
  await fail();
  expect(saveFailure()).toEqual({ n: 2, error: 'full', full: false });
  // only the browser's own word counts as full, on its own or inside Dexie's error
  const quota = new DOMException('no room', 'QuotaExceededError');
  for (const e of [quota, new Dexie.AbortError('aborted', quota)]) {
    await saveResult(Promise.reject(e)).catch(() => {});
    expect(saveFailure()).toMatchObject({ full: true });
  }
  await saveResult(Promise.resolve());
  expect(saveFailure()).toBeNull();
});

it('says an error in one line, without the browser\'s own under it (325)', () => {
  expect(errorLine(new Error('The storage is full.\n QuotaExceededError: The storage is full.'))).toBe('The storage is full.');
});

it('after "Got it" stays quiet until a save works again, or is asked to speak (329)', async () => {
  const fail = () => saveResult(Promise.reject(new Error('full'))).catch(() => {});
  for (const again of [() => saveResult(Promise.resolve()), sayAgain]) {
    await fail();
    expect(saveFailure()).not.toBeNull();
    hideSaveFailure();
    await fail();
    expect(saveFailure()).toBeNull();
    await again();
    await fail();
    expect(saveFailure()).not.toBeNull();
  }
});
