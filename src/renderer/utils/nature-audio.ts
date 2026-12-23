export type NatureSoundId = 'rain' | 'wind' | 'stream' | 'pink';

export interface NatureSoundOption {
  id: NatureSoundId;
  label: string;
}

export const NATURE_SOUND_OPTIONS: NatureSoundOption[] = [
  { id: 'rain', label: 'Дождь' },
  { id: 'wind', label: 'Ветер' },
  { id: 'stream', label: 'Ручей' },
  { id: 'pink', label: 'Розовый шум' },
];

class NatureAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sourceNodes: AudioNode[] = [];
  private activeSound: NatureSoundId | null = null;
  private volume = 0.25;

  getActiveSound(): NatureSoundId | null {
    return this.activeSound;
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(nextVolume: number): void {
    const clamped = Math.max(0, Math.min(1, nextVolume));
    this.volume = clamped;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(clamped * 0.45, this.ctx.currentTime, 0.08);
    }
  }

  play(soundId: NatureSoundId): void {
    this.stop();

    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) {
      return;
    }

    const ctx = new AudioCtor();
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, ctx.currentTime);
    masterGain.gain.setTargetAtTime(this.volume * 0.45, ctx.currentTime, 0.18);
    masterGain.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.activeSound = soundId;

    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);

    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      if (soundId === 'pink' || soundId === 'rain') {
        // Paul Kellet pink noise approximation.
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        let b3 = 0;
        let b4 = 0;
        let b5 = 0;
        let b6 = 0;
        for (let i = 0; i < bufferSize; i += 1) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
          b6 = white * 0.115926;
        }
      } else {
        // Brown/soft white noise foundation for wind and stream.
        let lastOut = 0;
        for (let i = 0; i < bufferSize; i += 1) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.03 * white) / 1.03;
          data[i] = soundId === 'wind' ? lastOut * 2.2 : white * 0.14 + lastOut * 1.1;
        }
      }
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    if (soundId === 'rain') {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 1850;
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 260;
      noise.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(masterGain);
      this.sourceNodes.push(noise, highpass, lowpass);
    } else if (soundId === 'wind') {
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 340;
      bandpass.Q.value = 0.85;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 0.11;
      lfoGain.gain.value = 160;
      lfo.connect(lfoGain);
      lfoGain.connect(bandpass.frequency);
      lfo.start();

      noise.connect(bandpass);
      bandpass.connect(masterGain);
      this.sourceNodes.push(noise, bandpass, lfo, lfoGain);
    } else if (soundId === 'stream') {
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 920;
      bandpass.Q.value = 0.55;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 0.35;
      lfoGain.gain.value = 210;
      lfo.connect(lfoGain);
      lfoGain.connect(bandpass.frequency);
      lfo.start();

      noise.connect(bandpass);
      bandpass.connect(masterGain);
      this.sourceNodes.push(noise, bandpass, lfo, lfoGain);
    } else {
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'lowpass';
      shelf.frequency.value = 1400;
      noise.connect(shelf);
      shelf.connect(masterGain);
      this.sourceNodes.push(noise, shelf);
    }

    noise.start();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  toggle(soundId: NatureSoundId): NatureSoundId | null {
    if (this.activeSound === soundId) {
      this.stop();
      return null;
    }
    this.play(soundId);
    return soundId;
  }

  stop(): void {
    const ctx = this.ctx;
    const nodes = this.sourceNodes;
    const masterGain = this.masterGain;

    this.ctx = null;
    this.masterGain = null;
    this.sourceNodes = [];
    this.activeSound = null;

    if (!ctx) {
      return;
    }

    try {
      if (masterGain) {
        masterGain.disconnect();
      }
      for (const node of nodes) {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          try {
            (node as OscillatorNode).stop();
          } catch {
            // Node may already be stopped.
          }
        }
        node.disconnect();
      }
    } finally {
      void ctx.close().catch(() => {
        // Ignore close errors.
      });
    }
  }
}

export const natureAudio = new NatureAudioEngine();
