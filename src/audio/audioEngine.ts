import {
  DEFAULT_SETTINGS,
  type AudioAdapter,
  type MusicContext,
  type SimEvent,
  type UserSettings,
} from '../contracts';
import type { SimState, Vec3 } from '../sim/types';

export interface ExtendedAudioAdapter extends AudioAdapter {
  isUnlocked(): boolean;
}

interface ChordProgressionStep {
  readonly pad: readonly number[];
  readonly arp: readonly number[];
}

// D major / F# minor nostalgic Frieren mood (Hz)
const TITLE_PROGRESSION: readonly ChordProgressionStep[] = [
  { pad: [146.83, 220.0, 293.66, 369.99], arp: [293.66, 440.0, 659.25, 739.99] }, // Dmaj9
  { pad: [123.47, 185.0, 293.66, 369.99], arp: [246.94, 369.99, 587.33, 659.25] }, // Bm7/9
  { pad: [196.0, 246.94, 293.66, 369.99], arp: [196.0, 293.66, 440.0, 587.33] }, // Gmaj7
  { pad: [220.0, 277.18, 329.63, 440.0], arp: [220.0, 329.63, 554.37, 659.25] }, // A
];

const BATTLE_PROGRESSION: readonly ChordProgressionStep[] = [
  { pad: [185.0, 220.0, 277.18, 329.63], arp: [369.99, 440.0, 554.37, 659.25] }, // F#m7
  { pad: [146.83, 220.0, 293.66, 329.63], arp: [293.66, 440.0, 659.25, 739.99] }, // Dsus2
  { pad: [164.81, 246.94, 293.66, 392.0], arp: [329.63, 493.88, 587.33, 739.99] }, // Em7
  { pad: [220.0, 277.18, 369.99, 440.0], arp: [277.18, 440.0, 554.37, 739.99] }, // A6
];

const VICTORY_PROGRESSION: readonly ChordProgressionStep[] = [
  { pad: [146.83, 220.0, 369.99, 440.0], arp: [293.66, 440.0, 587.33, 739.99] }, // D
  { pad: [185.0, 220.0, 293.66, 369.99], arp: [369.99, 440.0, 659.25, 880.0] }, // F#m/D
  { pad: [196.0, 246.94, 293.66, 440.0], arp: [392.0, 493.88, 587.33, 739.99] }, // Gmaj9
  { pad: [220.0, 329.63, 440.0, 554.37], arp: [440.0, 554.37, 659.25, 880.0] }, // A
];

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

interface ClashLoopNodes {
  osc: OscillatorNode;
  subOsc: OscillatorNode;
  lfo: OscillatorNode;
  lfoGain: GainNode;
  noiseSrc: AudioBufferSourceNode;
  noiseFilter: BiquadFilterNode;
  envGain: GainNode;
}

export function createAudioAdapter(): ExtendedAudioAdapter {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let sfxGain: GainNode | null = null;
  let musicGain: GainNode | null = null;
  let whiteNoiseBuffer: AudioBuffer | null = null;
  let brownNoiseBuffer: AudioBuffer | null = null;

  let settings: UserSettings = { ...DEFAULT_SETTINGS };
  let paused = false;
  let musicContext: MusicContext = 'title';
  let unlocked = false;
  let disposed = false;

  let clashNodes: ClashLoopNodes | null = null;
  let musicTimerId: number | null = null;
  let musicStep = 0;

  const BATTLE_OST_TRACKS = [
    './audio/background_ost.mp3',
    './audio/background_ost_2.mp3',
    './audio/background_ost_3.mp3',
    './audio/background_ost_4.mp3',
  ] as const;

  let zoltraakBuffer: AudioBuffer | null = null;
  let smallBlastBuffer: AudioBuffer | null = null;
  let customSfxLoading = false;
  let battleOstEl: HTMLAudioElement | null = null;
  let battleOstIndex = Math.floor(Math.random() * BATTLE_OST_TRACKS.length);
  let fettyWapEl: HTMLAudioElement | null = null;

  const pickNextOstIndex = (current: number): number => {
    const count = BATTLE_OST_TRACKS.length;
    if (count <= 1) return 0;
    const offset = 1 + Math.floor(Math.random() * (count - 1));
    return (current + offset) % count;
  };

  const advanceBattleOstTrack = (): void => {
    if (disposed || !battleOstEl) return;
    battleOstIndex = pickNextOstIndex(battleOstIndex);
    const nextSrc = BATTLE_OST_TRACKS[battleOstIndex] ?? BATTLE_OST_TRACKS[0];
    battleOstEl.src = nextSrc;
    battleOstEl.currentTime = 0;
    const vol = settings.muted
      ? 0
      : clamp(settings.masterVolume, 0, 1) * clamp(settings.musicVolume, 0, 1);
    const shouldPlay =
      !settings.fettyWapMode && musicContext === 'battle' && !paused && unlocked && vol > 0.001;
    if (shouldPlay) {
      battleOstEl.volume = clamp(vol, 0, 1);
      void battleOstEl.play().catch(() => {
        // Autoplay blocked until next gesture.
      });
    }
  };

  const ensureMusicElements = (): void => {
    if (typeof Audio === 'undefined') return;
    if (!battleOstEl) {
      battleOstEl = new Audio(BATTLE_OST_TRACKS[battleOstIndex]);
      battleOstEl.loop = false;
      battleOstEl.preload = 'auto';
      battleOstEl.addEventListener('ended', advanceBattleOstTrack);
    }
    if (!fettyWapEl) {
      fettyWapEl = new Audio('./audio/fetty_wap.mp3');
      fettyWapEl.loop = true;
      fettyWapEl.preload = 'auto';
    }
  };

  const syncBattleTrack = (): void => {
    if (disposed) return;
    ensureMusicElements();
    const vol = settings.muted
      ? 0
      : clamp(settings.masterVolume, 0, 1) * clamp(settings.musicVolume, 0, 1);
    const shouldPlayCustom = musicContext === 'battle' && !paused && unlocked && vol > 0.001;
    const activeEl = settings.fettyWapMode ? fettyWapEl : battleOstEl;
    const otherEl = settings.fettyWapMode ? battleOstEl : fettyWapEl;

    if (otherEl && !otherEl.paused) {
      otherEl.pause();
    }
    if (activeEl) {
      activeEl.volume = clamp(vol, 0, 1);
      if (shouldPlayCustom) {
        if (activeEl.paused) {
          void activeEl.play().catch(() => {
            // Autoplay blocked until next gesture.
          });
        }
      } else if (!activeEl.paused) {
        activeEl.pause();
      }
    }
  };

  const loadCustomSfx = (audioCtx: AudioContext): void => {
    if (customSfxLoading || typeof fetch === 'undefined') return;
    customSfxLoading = true;
    const loadOne = (url: string, assign: (buf: AudioBuffer) => void): void => {
      void fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((data) => (data ? audioCtx.decodeAudioData(data) : null))
        .then((decoded) => {
          if (decoded && !disposed) assign(decoded);
        })
        .catch(() => {
          // Gracefully fall back to procedural synth SFX.
        });
    };
    loadOne('./audio/zoltraak.mp3', (buf) => {
      zoltraakBuffer = buf;
    });
    loadOne('./audio/small_blast.mp3', (buf) => {
      smallBlastBuffer = buf;
    });
  };

  const playBufferSfx = (buffer: AudioBuffer | null, pos: Vec3 | undefined, gainLevel: number): boolean => {
    if (!ctx || !buffer || !canPlay()) return false;
    const out = createSfxOutput(pos, gainLevel);
    if (!out) return false;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    src.start(ctx.currentTime);
    return true;
  };

  const updateGains = (): void => {
    if (ctx && masterGain && sfxGain && musicGain) {
      const now = ctx.currentTime;
      const mVol = settings.muted ? 0 : clamp(settings.masterVolume, 0, 1);
      const sVol = clamp(settings.sfxVolume, 0, 1);
      const muVol = clamp(settings.musicVolume, 0, 1);
      masterGain.gain.setTargetAtTime(mVol, now, 0.03);
      sfxGain.gain.setTargetAtTime(sVol, now, 0.03);
      musicGain.gain.setTargetAtTime(muVol, now, 0.08);
    }
    syncBattleTrack();
  };

  const ensureNoiseBuffers = (audioCtx: AudioContext): void => {
    if (whiteNoiseBuffer && brownNoiseBuffer) return;
    const len = audioCtx.sampleRate * 2;
    const white = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const brown = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const wData = white.getChannelData(0);
    const bData = brown.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < len; i += 1) {
      const r = Math.random() * 2 - 1;
      wData[i] = r;
      lastOut = (lastOut + 0.025 * r) / 1.025;
      bData[i] = clamp(lastOut * 3.2, -1, 1);
    }
    whiteNoiseBuffer = white;
    brownNoiseBuffer = brown;
  };

  const createSfxOutput = (pos?: Vec3, gainScale = 1): AudioNode | null => {
    if (!ctx || !sfxGain) return null;
    const g = ctx.createGain();
    g.gain.value = gainScale;

    if (pos && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pos.x / 24, -0.75, 0.75);
      g.connect(panner);
      panner.connect(sfxGain);
    } else {
      g.connect(sfxGain);
    }
    return g;
  };

  const canPlay = (): boolean => {
    return !disposed && ctx !== null && sfxGain !== null && ctx.state === 'running';
  };

  const playMagicCircleChime = (pos?: Vec3): void => {
    if (!ctx || !canPlay()) return;
    const out = createSfxOutput(pos, 0.22);
    if (!out) return;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250, now);
    filter.Q.value = 2.6;
    filter.connect(out);

    const freqs = [880, 1318.5];
    for (let i = 0; i < freqs.length; i += 1) {
      const freq = freqs[i] ?? 880;
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime(i === 0 ? -4 : 6, now);

      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vib.frequency.value = 7.5;
      vibGain.gain.value = 6;
      vib.connect(vibGain);
      vibGain.connect(osc.frequency);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.45, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

      osc.connect(env);
      env.connect(filter);
      osc.start(now);
      vib.start(now);
      osc.stop(now + 0.28);
      vib.stop(now + 0.28);
    }
  };

  const playZoltraakQuick = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !whiteNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.34);
    if (!out) return;
    const now = ctx.currentTime;

    // Sawtooth zap sweep (1800 -> 240 Hz, 140ms)
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1800, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.14);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3600, now);
    filter.frequency.exponentialRampToValueAtTime(600, now + 0.14);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.55, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(filter);
    filter.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.18);

    // Sharp high-pass noise burst (40ms)
    const noise = ctx.createBufferSource();
    noise.buffer = whiteNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2600;
    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.32, now);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    noise.connect(hp);
    hp.connect(nEnv);
    nEnv.connect(out);
    noise.start(now);
    noise.stop(now + 0.055);

    // Crisp sub thump (120 -> 45 Hz)
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(120, now);
    sub.frequency.exponentialRampToValueAtTime(45, now + 0.11);
    const sEnv = ctx.createGain();
    sEnv.gain.setValueAtTime(0.65, now);
    sEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    sub.connect(sEnv);
    sEnv.connect(out);
    sub.start(now);
    sub.stop(now + 0.14);
  };

  const playChargedBeam = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !brownNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.36);
    if (!out) return;
    const now = ctx.currentTime;

    const saws = [110, 221, 442];
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.001, now);
    bus.gain.linearRampToValueAtTime(0.45, now + 0.04);
    bus.gain.setValueAtTime(0.38, now + 0.32);
    bus.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    bus.connect(out);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(480, now);
    lp.frequency.exponentialRampToValueAtTime(2400, now + 0.18);
    lp.frequency.exponentialRampToValueAtTime(420, now + 0.6);
    lp.connect(bus);

    for (let i = 0; i < saws.length; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(saws[i] ?? 220, now);
      osc.detune.setValueAtTime((i - 1) * 7, now);
      osc.connect(lp);
      osc.start(now);
      osc.stop(now + 0.65);
    }

    // Roaring bandpassed noise
    const noise = ctx.createBufferSource();
    noise.buffer = brownNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(320, now);
    bp.frequency.exponentialRampToValueAtTime(1400, now + 0.25);
    bp.Q.value = 1.2;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.5, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(out);
    noise.start(now);
    noise.stop(now + 0.64);

    // Crystalline 1760 Hz harmonic whine
    const whine = ctx.createOscillator();
    whine.type = 'sine';
    whine.frequency.setValueAtTime(1760, now);
    whine.frequency.exponentialRampToValueAtTime(1520, now + 0.52);
    const wEnv = ctx.createGain();
    wEnv.gain.setValueAtTime(0.001, now);
    wEnv.gain.linearRampToValueAtTime(0.16, now + 0.05);
    wEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    whine.connect(wEnv);
    wEnv.connect(out);
    whine.start(now);
    whine.stop(now + 0.58);
  };

  const playHexBarrierBlock = (pos?: Vec3): void => {
    if (!ctx || !canPlay()) return;
    const out = createSfxOutput(pos, 0.3);
    if (!out) return;
    const now = ctx.currentTime;

    const chord = [1046, 1568, 2349];
    for (let i = 0; i < chord.length; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(chord[i] ?? 1046, now);
      osc.detune.setValueAtTime(i * 4, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.32 / (i * 0.4 + 1), now + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
      osc.connect(env);
      env.connect(out);
      osc.start(now);
      osc.stop(now + 0.21);
    }
  };

  const playPerfectParryOrReflect = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !whiteNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.36);
    if (!out) return;
    const now = ctx.currentTime;

    // Bright glass-harp glissando C6-E6-G6-B6
    const notes = [1046.5, 1318.5, 1567.98, 1975.53];
    for (let i = 0; i < notes.length; i += 1) {
      const start = now + i * 0.032;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i] ?? 1046.5, start);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.34, start + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.48);

      osc.connect(env);
      env.connect(out);
      osc.start(start);
      osc.stop(start + 0.5);
    }

    // Subtle rising shimmer whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(800, now);
    bp.frequency.exponentialRampToValueAtTime(4200, now + 0.16);
    bp.Q.value = 3.5;
    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.001, now);
    nEnv.gain.linearRampToValueAtTime(0.24, now + 0.11);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    noise.connect(bp);
    bp.connect(nEnv);
    nEnv.connect(out);
    noise.start(now);
    noise.stop(now + 0.24);
  };

  const playBarrierShatter = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !whiteNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.42);
    if (!out) return;
    const now = ctx.currentTime;

    // 6 staggered high glass shards (1800-4800 Hz) over 220ms
    for (let i = 0; i < 6; i += 1) {
      const start = now + i * 0.032 + Math.random() * 0.018;
      const freq = 1800 + Math.random() * 3000;
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, start + 0.12);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, start);
      env.gain.linearRampToValueAtTime(0.24, start + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);

      osc.connect(env);
      env.connect(out);
      osc.start(start);
      osc.stop(start + 0.18);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = whiteNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.45, now);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    noise.connect(hp);
    hp.connect(nEnv);
    nEnv.connect(out);
    noise.start(now);
    noise.stop(now + 0.24);

    // Low glass crack thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(140, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.18);
    const tEnv = ctx.createGain();
    tEnv.gain.setValueAtTime(0.65, now);
    tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    thump.connect(tEnv);
    tEnv.connect(out);
    thump.start(now);
    thump.stop(now + 0.22);
  };

  const playJudradjimThunder = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !whiteNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.44);
    if (!out) return;
    const now = ctx.currentTime;

    // Jagged white noise crack
    const crack = ctx.createBufferSource();
    crack.buffer = whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.35);
    bp.Q.value = 0.8;

    const cEnv = ctx.createGain();
    cEnv.gain.setValueAtTime(0.001, now);
    cEnv.gain.linearRampToValueAtTime(0.7, now + 0.015);
    cEnv.gain.linearRampToValueAtTime(0.25, now + 0.05);
    cEnv.gain.linearRampToValueAtTime(0.55, now + 0.085);
    cEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    crack.connect(bp);
    bp.connect(cEnv);
    cEnv.connect(out);
    crack.start(now);
    crack.stop(now + 0.48);

    // Sub rumble 95 -> 28 Hz over 650ms
    const sub = ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(95, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.65);
    const subLp = ctx.createBiquadFilter();
    subLp.type = 'lowpass';
    subLp.frequency.value = 180;
    const sEnv = ctx.createGain();
    sEnv.gain.setValueAtTime(0.65, now);
    sEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
    sub.connect(subLp);
    subLp.connect(sEnv);
    sEnv.connect(out);
    sub.start(now);
    sub.stop(now + 0.7);
  };

  const playVollzanbelHellfire = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !brownNoiseBuffer || !whiteNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.42);
    if (!out) return;
    const now = ctx.currentTime;

    // Low-pass roaring brown noise (180 -> 620 -> 140 Hz, 800ms)
    const roar = ctx.createBufferSource();
    roar.buffer = brownNoiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(180, now);
    lp.frequency.exponentialRampToValueAtTime(620, now + 0.24);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.8);
    const rEnv = ctx.createGain();
    rEnv.gain.setValueAtTime(0.001, now);
    rEnv.gain.linearRampToValueAtTime(0.85, now + 0.08);
    rEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.82);
    roar.connect(lp);
    lp.connect(rEnv);
    rEnv.connect(out);
    roar.start(now);
    roar.stop(now + 0.86);

    // Crackling ember pops
    for (let i = 0; i < 4; i += 1) {
      const start = now + 0.08 + i * 0.14 + Math.random() * 0.06;
      const pop = ctx.createBufferSource();
      pop.buffer = whiteNoiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1800 + Math.random() * 2000;
      hp.Q.value = 4;
      const pEnv = ctx.createGain();
      pEnv.gain.setValueAtTime(0.28, start);
      pEnv.gain.exponentialRampToValueAtTime(0.0001, start + 0.035);
      pop.connect(hp);
      hp.connect(pEnv);
      pEnv.connect(out);
      pop.start(start);
      pop.stop(start + 0.045);
    }
  };

  const playReelseidenSlash = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !whiteNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.36);
    if (!out) return;
    const now = ctx.currentTime;

    // Fast high-pass sweep (5000 -> 900 Hz, 90ms)
    const noise = ctx.createBufferSource();
    noise.buffer = whiteNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(5000, now);
    hp.frequency.exponentialRampToValueAtTime(900, now + 0.09);
    hp.Q.value = 2.4;
    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.001, now);
    nEnv.gain.linearRampToValueAtTime(0.65, now + 0.008);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    noise.connect(hp);
    hp.connect(nEnv);
    nEnv.connect(out);
    noise.start(now);
    noise.stop(now + 0.12);

    // Metallic blade ring (2900 Hz)
    const ring = ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(2900, now);
    ring.frequency.exponentialRampToValueAtTime(2680, now + 0.18);
    const rEnv = ctx.createGain();
    rEnv.gain.setValueAtTime(0.22, now);
    rEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    ring.connect(rEnv);
    rEnv.connect(out);
    ring.start(now);
    ring.stop(now + 0.24);
  };

  const playAuserleseChime = (pos?: Vec3, reversal = false): void => {
    if (!ctx || !canPlay()) return;
    const out = createSfxOutput(pos, 0.38);
    if (!out) return;
    const now = ctx.currentTime;

    // Eerie detuned tritone bell pair (440 / 622 Hz) with long 1.8s tail
    const freqs = reversal ? [440, 622.25, 880, 1244.5] : [440, 622.25];
    for (let i = 0; i < freqs.length; i += 1) {
      const f = freqs[i] ?? 440;
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.detune.setValueAtTime(i % 2 === 0 ? -5 : 7, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.32 / (i * 0.3 + 1), now + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
      osc.connect(env);
      env.connect(out);
      osc.start(now);
      osc.stop(now + 1.85);
    }
  };

  const playDash = (pos?: Vec3): void => {
    if (!ctx || !canPlay() || !whiteNoiseBuffer) return;
    const out = createSfxOutput(pos, 0.24);
    if (!out) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(600, now);
    bp.frequency.exponentialRampToValueAtTime(2000, now + 0.07);
    bp.frequency.exponentialRampToValueAtTime(380, now + 0.18);
    bp.Q.value = 1.6;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.45, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    noise.connect(bp);
    bp.connect(env);
    env.connect(out);
    noise.start(now);
    noise.stop(now + 0.21);
  };

  const playDryFizzle = (pos?: Vec3): void => {
    if (!ctx || !canPlay()) return;
    const out = createSfxOutput(pos, 0.22);
    if (!out) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.38, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.12);
  };

  const playWallBounce = (pos?: Vec3): void => {
    if (!ctx || !canPlay()) return;
    const out = createSfxOutput(pos, 0.34);
    if (!out) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.2);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.7, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.24);
  };

  const playImpactThump = (pos?: Vec3, intensity = 0.7): void => {
    if (!ctx || !canPlay()) return;
    const scale = clamp(intensity, 0.25, 1.2);
    const out = createSfxOutput(pos, 0.32 * scale);
    if (!out) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 * (0.9 + scale * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.7, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.18);
  };

  const playStanceShift = (to: 'normal' | 'conceal' | 'unleash', pos?: Vec3): void => {
    if (!ctx || !canPlay()) return;
    const out = createSfxOutput(pos, 0.24);
    if (!out) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = to === 'unleash' ? 'sawtooth' : 'sine';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = to === 'unleash' ? 1600 : 900;

    if (to === 'conceal') {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(330, now + 0.24);
    } else if (to === 'unleash') {
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.34);
    } else {
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(392, now + 0.16);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.32, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    osc.connect(lp);
    lp.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.4);
  };

  const playFanfare = (kind: 'round' | 'ko' | 'match' | 'cutin'): void => {
    if (!ctx || !canPlay()) return;
    const out = createSfxOutput(undefined, 0.32);
    if (!out) return;
    const now = ctx.currentTime;

    const notes =
      kind === 'ko'
        ? [293.66, 220.0, 146.83]
        : kind === 'match'
          ? [293.66, 369.99, 440.0, 587.33, 739.99]
          : kind === 'cutin'
            ? [146.83, 440.0, 659.25, 880.0]
            : [369.99, 440.0, 587.33];

    for (let i = 0; i < notes.length; i += 1) {
      const start = now + i * (kind === 'cutin' ? 0.025 : 0.07);
      const osc = ctx.createOscillator();
      osc.type = kind === 'ko' ? 'sawtooth' : 'triangle';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = kind === 'ko' ? 950 : 2800;
      osc.frequency.setValueAtTime(notes[i] ?? 440, start);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, start);
      env.gain.linearRampToValueAtTime(0.32, start + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, start + (kind === 'match' ? 1.1 : 0.58));
      osc.connect(lp);
      lp.connect(env);
      env.connect(out);
      osc.start(start);
      osc.stop(start + 1.2);
    }
  };

  const stopClashLoop = (): void => {
    if (!clashNodes || !ctx) {
      clashNodes = null;
      return;
    }
    const nodes = clashNodes;
    clashNodes = null;
    const now = ctx.currentTime;
    try {
      nodes.envGain.gain.cancelScheduledValues(now);
      nodes.envGain.gain.setTargetAtTime(0.0001, now, 0.04);
      nodes.osc.stop(now + 0.14);
      nodes.subOsc.stop(now + 0.14);
      nodes.lfo.stop(now + 0.14);
      nodes.noiseSrc.stop(now + 0.14);
    } catch {
      // Already stopped
    }
  };

  const startClashLoop = (): void => {
    if (!ctx || !canPlay() || !sfxGain || !whiteNoiseBuffer) return;
    stopClashLoop();
    const now = ctx.currentTime;

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.001, now);
    envGain.gain.linearRampToValueAtTime(0.28, now + 0.08);
    envGain.connect(sfxGain);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(70, now);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 11;
    lfoGain.gain.value = 0.08;
    lfo.connect(lfoGain);
    lfoGain.connect(envGain.gain);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;

    osc.connect(lp);
    subOsc.connect(lp);
    lp.connect(envGain);

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = whiteNoiseBuffer;
    noiseSrc.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 1600;
    noiseFilter.Q.value = 2.0;
    const nGain = ctx.createGain();
    nGain.gain.value = 0.25;
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(nGain);
    nGain.connect(envGain);

    osc.start(now);
    subOsc.start(now);
    lfo.start(now);
    noiseSrc.start(now);

    clashNodes = { osc, subOsc, lfo, lfoGain, noiseSrc, noiseFilter, envGain };
  };

  const scheduleAmbientNote = (): void => {
    if (disposed || !ctx || !musicGain || ctx.state !== 'running') return;
    if (musicContext === 'battle' && !paused) return;
    if (settings.muted || settings.musicVolume <= 0.001 || settings.masterVolume <= 0.001) {
      return;
    }

    const prog =
      musicContext === 'victory'
        ? VICTORY_PROGRESSION
        : TITLE_PROGRESSION;

    const barIndex = Math.floor(musicStep / 4) % prog.length;
    const noteIndex = musicStep % 4;
    const chord = prog[barIndex];
    if (!chord) return;

    const now = ctx.currentTime;
    const noteFreq = chord.arp[noteIndex] ?? 440;
    const isBattle = false;

    // Celesta / Harp arpeggio pluck
    const harp = ctx.createOscillator();
    harp.type = 'triangle';
    harp.frequency.setValueAtTime(noteFreq, now);
    const overtone = ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(noteFreq * 2, now);

    const hEnv = ctx.createGain();
    hEnv.gain.setValueAtTime(0.0001, now);
    hEnv.gain.linearRampToValueAtTime(isBattle ? 0.095 : 0.12, now + 0.025);
    hEnv.gain.exponentialRampToValueAtTime(0.0001, now + (isBattle ? 1.15 : 1.9));

    const oGain = ctx.createGain();
    oGain.gain.value = 0.25;

    harp.connect(hEnv);
    overtone.connect(oGain);
    oGain.connect(hEnv);
    hEnv.connect(musicGain);
    harp.start(now);
    overtone.start(now);
    harp.stop(now + 2.0);
    overtone.stop(now + 2.0);

    // Warm string pad on downbeat of each bar
    if (noteIndex === 0) {
      const padDuration = isBattle ? 2.8 : 4.2;
      const padLp = ctx.createBiquadFilter();
      padLp.type = 'lowpass';
      padLp.frequency.value = isBattle ? 680 : 540;
      const pEnv = ctx.createGain();
      pEnv.gain.setValueAtTime(0.0001, now);
      pEnv.gain.linearRampToValueAtTime(isBattle ? 0.07 : 0.085, now + 0.7);
      pEnv.gain.linearRampToValueAtTime(0.06, now + padDuration - 0.9);
      pEnv.gain.exponentialRampToValueAtTime(0.0001, now + padDuration);
      padLp.connect(pEnv);
      pEnv.connect(musicGain);

      for (let i = 0; i < chord.pad.length; i += 1) {
        const pf = chord.pad[i] ?? 220;
        const pOsc = ctx.createOscillator();
        pOsc.type = 'sawtooth';
        pOsc.frequency.setValueAtTime(pf, now);
        pOsc.detune.setValueAtTime((i - 1.5) * 6, now);
        pOsc.connect(padLp);
        pOsc.start(now);
        pOsc.stop(now + padDuration + 0.1);
      }
    }

    musicStep += 1;
  };

  const restartMusicTimer = (): void => {
    if (musicTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(musicTimerId);
      musicTimerId = null;
    }
    if (disposed || typeof window === 'undefined' || !ctx) return;
    const intervalMs = musicContext === 'victory' ? 880 : 1000;
    musicTimerId = window.setInterval(scheduleAmbientNote, intervalMs);
  };

  const unlock = (): void => {
    if (disposed) return;
    try {
      if (!ctx) {
        const Ctor = getAudioContextCtor();
        if (!Ctor) return;
        ctx = new Ctor();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.18;

        masterGain = ctx.createGain();
        sfxGain = ctx.createGain();
        musicGain = ctx.createGain();

        sfxGain.connect(compressor);
        musicGain.connect(compressor);
        compressor.connect(masterGain);
        masterGain.connect(ctx.destination);

        ensureNoiseBuffers(ctx);
        loadCustomSfx(ctx);
        updateGains();
        restartMusicTimer();
      }

      if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            unlocked = ctx?.state === 'running';
            syncBattleTrack();
          })
          .catch(() => {
            // Autoplay blocked; will retry on next gesture.
          });
      } else {
        unlocked = ctx.state === 'running';
        syncBattleTrack();
      }
    } catch {
      // Gracefully no-op when Web Audio is unavailable.
    }
  };

  const dispatchSpellCast = (spellId: string, spellSlot: string, pos: Vec3): void => {
    const id = spellId.toLowerCase();
    if (id.includes('vollzanbel')) {
      playVollzanbelHellfire(pos);
      return;
    }
    if (id.includes('judradjim')) {
      playJudradjimThunder(pos);
      return;
    }
    if (id.includes('reelseiden') || id.includes('severance') || id.includes('rend')) {
      playReelseidenSlash(pos);
      return;
    }
    if (id.includes('auserlese') || id.includes('weight_of_mana')) {
      playAuserleseChime(pos, false);
      return;
    }
    if (id.includes('mistilziela')) {
      playPerfectParryOrReflect(pos);
      return;
    }
    if (id.includes('sorganeil')) {
      playMagicCircleChime(pos);
      playReelseidenSlash(pos);
      return;
    }
    if (spellSlot === 'primaryCharged' || id.includes('beam')) {
      playMagicCircleChime(pos);
      playChargedBeam(pos);
      playBufferSfx(zoltraakBuffer, pos, 0.85);
      return;
    }
    if (spellSlot === 'ultimate') {
      playChargedBeam(pos);
      playBufferSfx(zoltraakBuffer, pos, 0.9);
      playJudradjimThunder(pos);
      return;
    }
    if (spellSlot === 'primary' || id.includes('rapid')) {
      if (!playBufferSfx(smallBlastBuffer, pos, 0.9)) {
        playZoltraakQuick(pos);
      }
      return;
    }
    if (!playBufferSfx(smallBlastBuffer, pos, 0.85)) {
      playMagicCircleChime(pos);
      playZoltraakQuick(pos);
    }
  };

  return {
    unlock,

    isUnlocked(): boolean {
      return unlocked || ctx?.state === 'running';
    },

    handleEvents(events: readonly SimEvent[], state: SimState): void {
      if (!canPlay()) return;

      // Safety sync in case clash ended without explicit event
      if (clashNodes && (!state.beamClash || !state.beamClash.active)) {
        stopClashLoop();
      }

      for (let i = 0; i < events.length; i += 1) {
        const ev = events[i];
        if (!ev) continue;

        switch (ev.type) {
          case 'spellCast':
            dispatchSpellCast(ev.spellId, ev.spellSlot, ev.pos);
            break;
          case 'spellHit':
            playImpactThump(ev.pos, ev.heavy ? 1.0 : ev.chip ? 0.45 : 0.72);
            break;
          case 'shieldBlock':
            playHexBarrierBlock(ev.pos);
            break;
          case 'perfectParry':
          case 'spellReflected':
            playPerfectParryOrReflect(ev.pos);
            break;
          case 'guardShatter':
            playBarrierShatter(ev.pos);
            break;
          case 'pillarHit':
            playWallBounce(ev.pos);
            break;
          case 'sorganeilBlocked':
            playDryFizzle(ev.pos);
            break;
          case 'sorganeilBind':
            playAuserleseChime(ev.pos, false);
            break;
          case 'auserleseTrigger':
            playAuserleseChime(ev.pos, ev.reversal);
            break;
          case 'beamClashStart':
            startClashLoop();
            break;
          case 'beamClashTick':
            if (clashNodes && ctx) {
              const progress = clamp(1 - ev.remainingSec / 3.0, 0, 1);
              const now = ctx.currentTime;
              clashNodes.osc.frequency.setTargetAtTime(140 + progress * 190, now, 0.05);
              clashNodes.subOsc.frequency.setTargetAtTime(70 + progress * 75, now, 0.05);
              clashNodes.noiseFilter.frequency.setTargetAtTime(1400 + progress * 2200, now, 0.05);
              clashNodes.lfo.frequency.setTargetAtTime(11 + progress * 9, now, 0.05);
            }
            break;
          case 'beamClashEnd':
            stopClashLoop();
            playVollzanbelHellfire(ev.pos);
            break;
          case 'manaStanceChange':
            playStanceShift(ev.to, ev.pos);
            break;
          case 'dash':
            playDash(ev.pos);
            break;
          case 'hitstop':
            playImpactThump(undefined, ev.intensity);
            break;
          case 'ultimateCutIn':
            playFanfare('cutin');
            break;
          case 'roundStart':
            playFanfare('round');
            break;
          case 'roundEnd':
            playFanfare('ko');
            break;
          case 'matchEnd':
            playFanfare('match');
            break;
          case 'wallBounce':
            playWallBounce(ev.pos);
            break;
          case 'dryFizzle':
            playDryFizzle(ev.pos);
            break;
          case 'callout':
            break;
        }
      }
    },

    applySettings(nextSettings: UserSettings): void {
      settings = { ...nextSettings };
      updateGains();
    },

    setPaused(nextPaused: boolean): void {
      paused = nextPaused;
      updateGains();
      if (paused && clashNodes && ctx) {
        clashNodes.envGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
      } else if (!paused && clashNodes && ctx) {
        clashNodes.envGain.gain.setTargetAtTime(0.28, ctx.currentTime, 0.05);
      }
    },

    setMusicContext(nextCtx: MusicContext): void {
      if (musicContext === nextCtx) return;
      musicContext = nextCtx;
      musicStep = 0;
      restartMusicTimer();
      syncBattleTrack();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      stopClashLoop();
      if (battleOstEl) {
        battleOstEl.removeEventListener('ended', advanceBattleOstTrack);
        battleOstEl.pause();
        battleOstEl.src = '';
        battleOstEl = null;
      }
      if (fettyWapEl) {
        fettyWapEl.pause();
        fettyWapEl.src = '';
        fettyWapEl = null;
      }
      if (musicTimerId !== null && typeof window !== 'undefined') {
        window.clearInterval(musicTimerId);
        musicTimerId = null;
      }
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
      masterGain = null;
      sfxGain = null;
      musicGain = null;
    },
  };
}
