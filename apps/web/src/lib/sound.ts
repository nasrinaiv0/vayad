import {usePreferences} from './preferences';

/** Interface sounds, synthesised with Web Audio: no files to fetch, license or cache. */
export type Cue = 'tap' | 'select' | 'advance' | 'back' | 'pop' | 'loading' | 'success' | 'celebrate';

/** Overall level: quiet by design, under typical system notification sounds. */
const MASTER_GAIN = 0.07;

interface Note { at: number; freq: number; length: number; type?: OscillatorType; gain?: number; slideTo?: number }

/** Each cue is a few short notes on a pentatonic palette, so any sequence of cues stays consonant. */
const CUES: Record<Cue, readonly Note[]> = {
  tap: [{at: 0, freq: 880, length: 0.05, type: 'triangle', gain: 0.5}],
  select: [{at: 0, freq: 660, length: 0.07, type: 'triangle'}, {at: 0.06, freq: 990, length: 0.09, type: 'triangle'}],
  advance: [{at: 0, freq: 520, length: 0.16, type: 'sine', slideTo: 880, gain: 0.8}, {at: 0.08, freq: 1320, length: 0.08, type: 'triangle', gain: 0.35}],
  back: [{at: 0, freq: 740, length: 0.14, type: 'sine', slideTo: 440, gain: 0.7}],
  pop: [{at: 0, freq: 300, length: 0.09, type: 'sine', slideTo: 900, gain: 0.9}],
  loading: [{at: 0, freq: 587, length: 0.1, type: 'sine', gain: 0.4}, {at: 0.12, freq: 784, length: 0.1, type: 'sine', gain: 0.4}],
  success: [{at: 0, freq: 784, length: 0.12, type: 'triangle'}, {at: 0.1, freq: 988, length: 0.12, type: 'triangle'}, {at: 0.2, freq: 1319, length: 0.28, type: 'triangle'}],
  celebrate: [
    {at: 0, freq: 523, length: 0.14, type: 'triangle'}, {at: 0.09, freq: 659, length: 0.14, type: 'triangle'},
    {at: 0.18, freq: 784, length: 0.14, type: 'triangle'}, {at: 0.27, freq: 1047, length: 0.42, type: 'triangle'},
    {at: 0.27, freq: 1568, length: 0.42, type: 'sine', gain: 0.3},
  ],
};

let context: AudioContext | null = null;
let unlocked = false;

/** Browsers allow audio only after a user gesture; the first tap or key press unlocks it. */
function unlock() {
  unlocked = true;
  window.removeEventListener('pointerdown', unlock, true);
  window.removeEventListener('keydown', unlock, true);
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

function audio(): AudioContext | null {
  if (!unlocked || typeof AudioContext === 'undefined') return null;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    return context;
  } catch {
    return null; // Audio unavailable (policy or device): stay silent.
  }
}

export function play(cue: Cue): void {
  if (typeof document === 'undefined' || document.hidden) return;
  const ctx = audio();
  if (!ctx) return;
  const start = ctx.currentTime + 0.005;
  const master = ctx.createGain();
  master.gain.value = MASTER_GAIN;
  master.connect(ctx.destination);
  for (const note of CUES[cue]) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const t = start + note.at;
    osc.type = note.type ?? 'sine';
    osc.frequency.setValueAtTime(note.freq, t);
    if (note.slideTo) osc.frequency.exponentialRampToValueAtTime(note.slideTo, t + note.length);
    // Short attack and exponential release: soft clicks, no pops.
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(note.gain ?? 1, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + note.length);
    osc.connect(env).connect(master);
    osc.start(t);
    osc.stop(t + note.length + 0.02);
  }
}

/** Sound cues that honour the Sound effects preference. */
export function useSound(): (cue: Cue) => void {
  const [prefs] = usePreferences();
  return prefs.sounds ? play : noop;
}
const noop = () => undefined;
