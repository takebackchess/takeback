// Thin browser-only wrapper over the Web Speech API; every global is guarded for SSR.
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function speechSupported(): boolean {
  return ctor() !== undefined;
}

/** onEnd fires whenever recognition stops, including with no result and no error. */
export function listen(onText: (t: string) => void, onError: (e: string) => void, onEnd?: () => void): () => void {
  const Ctor = ctor();
  if (!Ctor) {
    onError('unsupported');
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = 'en-US';
  rec.continuous = false;
  rec.interimResults = false;
  rec.onresult = (e) => onText(e.results[0][0].transcript);
  rec.onerror = (e) => onError(e.error);
  rec.onend = () => onEnd?.();
  rec.start();
  return () => rec.stop();
}

const VOICE_LANG: Record<string, string> = { en: 'en-US', ru: 'ru-RU', de: 'de-DE', es: 'es-ES' };

export function say(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  // The announcements are in the page's language, move words included (moveWords).
  u.lang = VOICE_LANG[document.documentElement.lang] ?? 'en-US';
  window.speechSynthesis.speak(u);
}
