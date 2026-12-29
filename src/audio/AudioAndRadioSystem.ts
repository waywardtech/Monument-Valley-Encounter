import * as THREE from 'three';
import { SurfaceType, TerrainSystem } from '../geo/TerrainSystem';

export interface RadioStation {
  freq: number; // kHz (AM)
  callsign: string;
  label: string;
  audioUrl: string;
  style: 'country' | 'rockabilly' | 'jazz' | 'conelrad';
  txDir: THREE.Vector3;
}

export const STATIONS: RadioStation[] = [
  {
    freq: 600,
    callsign: 'KCLS Flagstaff',
    label: 'KCLS Flagstaff • 50s Country',
    audioUrl: './audio/kcls_country.mp3',
    style: 'country',
    txDir: new THREE.Vector3(-0.7, 0.04, 0.7).normalize(),
  },
  {
    freq: 770,
    callsign: 'KOB Albuquerque',
    label: 'KOB Albuquerque • Rockabilly',
    audioUrl: './audio/kob_rockabilly.mp3',
    style: 'rockabilly',
    txDir: new THREE.Vector3(0.75, 0.04, 0.65).normalize(),
  },
  {
    freq: 1160,
    callsign: 'KSL Salt Lake',
    label: 'KSL Salt Lake • Big Band Jazz',
    audioUrl: './audio/ksl_jazz.mp3',
    style: 'jazz',
    txDir: new THREE.Vector3(-0.2, 0.04, -0.98).normalize(),
  },
  {
    freq: 1240,
    callsign: 'CONELRAD CD',
    label: '1240 CONELRAD • Civil Defense',
    audioUrl: './audio/conelrad_cd.wav',
    style: 'conelrad',
    txDir: new THREE.Vector3(0.1, 0.12, -0.98).normalize(),
  },
];

interface StationChannel {
  station: RadioStation;
  audioEl: HTMLAudioElement;
  gainNode: GainNode;
  loaded: boolean;
}

export interface AudioFrameTelemetry {
  dt: number;
  elapsed: number;
  rpm: number;
  throttleLoad: number;
  speedMps: number;
  surface: SurfaceType;
  lateralSqueal: number;
  electricsAlive: boolean;
  isRepairing: boolean;
  carPos: THREE.Vector3;
  terrain: TerrainSystem;
  ufoProximity: number;
  inBeam: boolean;
  beamCaptureRatio: number; // 0..1 growing louder as lifted!
}

export class AudioAndRadioSystem {
  private ctx: AudioContext | null = null;
  private initialized = false;

  // 1950s V8 Engine multi-harmonic synth
  private engOsc1!: OscillatorNode;
  private engOsc2!: OscillatorNode;
  private engSubOsc!: OscillatorNode;
  private engFilter!: BiquadFilterNode;
  private engGain!: GainNode;

  // Surface & Tire Squeal audio
  private surfaceFilter!: BiquadFilterNode;
  private surfaceGain!: GainNode;
  private squealOsc!: OscillatorNode;
  private squealGain!: GainNode;
  private rockThumpTimer = 0;
  private wrenchTickTimer = 0;

  // AM Radio nodes
  public radioPower = true;
  public frequency = 600;
  public signalQuality = 0.9;
  public currentStationName = STATIONS[0].label;

  private radioMasterGain!: GainNode;
  private staticGain!: GainNode;
  private tuneBurstBoost = 0;
  private djTimer = 28;
  private djSpeaking = false;
  private channels: StationChannel[] = [];
  private ufoInterferenceOsc!: OscillatorNode;
  private ufoInterferenceGain!: GainNode;

  // UFO Theremin + Deep Throbbing Tractor-Beam Energy Drone
  private ufoOsc!: OscillatorNode;
  private ufoGain!: GainNode;
  private beamSubOsc!: OscillatorNode;
  private beamHarmOsc!: OscillatorNode;
  private beamLfo!: OscillatorNode;
  private beamLfoGain!: GainNode;
  private beamMasterGain!: GainNode;

  private makeTubeDistortionCurve(): Float32Array<ArrayBuffer> {
    const n = 256;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * 2.2) * 0.85;
    }
    return curve;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') this.ctx.resume();
      for (const ch of this.channels) {
        if (ch.audioEl.paused) ch.audioEl.play().catch(() => {});
      }
      return;
    }
    this.initialized = true;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();

    // Shared white/pink noise buffer for AM static & road surfaces
    const bufLen = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * (Math.random() > 0.994 ? 1.9 : 0.5);
    }

    // --- 1. Realistic 1950s V8 Engine Synth (3-oscillator rumble + load-sensitive exhaust filter) ---
    this.engFilter = this.ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 180;
    this.engFilter.Q.value = 1.8;

    this.engGain = this.ctx.createGain();
    this.engGain.gain.value = 0.07;

    this.engOsc1 = this.ctx.createOscillator();
    this.engOsc1.type = 'sawtooth';
    this.engOsc1.frequency.value = 44;

    this.engOsc2 = this.ctx.createOscillator();
    this.engOsc2.type = 'triangle';
    this.engOsc2.frequency.value = 66; // V8 firing-order fifth harmonic

    this.engSubOsc = this.ctx.createOscillator();
    this.engSubOsc.type = 'sine';
    this.engSubOsc.frequency.value = 22;

    this.engOsc1.connect(this.engFilter);
    this.engOsc2.connect(this.engFilter);
    this.engSubOsc.connect(this.engFilter);
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.ctx.destination);
    this.engOsc1.start();
    this.engOsc2.start();
    this.engSubOsc.start();

    // --- 2. Surface Noise (Tarmac / Gravel / Sand & Rock) + Tire Squeal ---
    const surfNoise = this.ctx.createBufferSource();
    surfNoise.buffer = noiseBuf;
    surfNoise.loop = true;

    this.surfaceFilter = this.ctx.createBiquadFilter();
    this.surfaceFilter.type = 'bandpass';
    this.surfaceFilter.frequency.value = 260;
    this.surfaceFilter.Q.value = 0.8;

    this.surfaceGain = this.ctx.createGain();
    this.surfaceGain.gain.value = 0;

    surfNoise.connect(this.surfaceFilter);
    this.surfaceFilter.connect(this.surfaceGain);
    this.surfaceGain.connect(this.ctx.destination);
    surfNoise.start();

    // Tire squeal resonant oscillator (tarmac sharp turns / drifts)
    const sqFilter = this.ctx.createBiquadFilter();
    sqFilter.type = 'bandpass';
    sqFilter.frequency.value = 1120;
    sqFilter.Q.value = 6.5;

    this.squealGain = this.ctx.createGain();
    this.squealGain.gain.value = 0;

    this.squealOsc = this.ctx.createOscillator();
    this.squealOsc.type = 'sawtooth';
    this.squealOsc.frequency.value = 1080;
    this.squealOsc.connect(sqFilter);
    sqFilter.connect(this.squealGain);
    this.squealGain.connect(this.ctx.destination);
    this.squealOsc.start();

    // --- 3. 1950s Vacuum-Tube AM Radio Bus ---
    const amHighpass = this.ctx.createBiquadFilter();
    amHighpass.type = 'highpass';
    amHighpass.frequency.value = 320;

    const amLowpass = this.ctx.createBiquadFilter();
    amLowpass.type = 'lowpass';
    amLowpass.frequency.value = 3100;

    const tubeShaper = this.ctx.createWaveShaper();
    tubeShaper.curve = this.makeTubeDistortionCurve();

    this.radioMasterGain = this.ctx.createGain();
    this.radioMasterGain.gain.value = 0.28;

    amHighpass.connect(amLowpass);
    amLowpass.connect(tubeShaper);
    tubeShaper.connect(this.radioMasterGain);
    this.radioMasterGain.connect(this.ctx.destination);

    for (const station of STATIONS) {
      const el = new Audio(station.audioUrl);
      el.loop = true;
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';

      const gainNode = this.ctx.createGain();
      gainNode.gain.value = 0;

      const src = this.ctx.createMediaElementSource(el);
      src.connect(gainNode);
      gainNode.connect(amHighpass);

      const ch: StationChannel = { station, audioEl: el, gainNode, loaded: false };
      el.addEventListener('canplay', () => {
        ch.loaded = true;
      });
      el.play().catch(() => {});
      this.channels.push(ch);
    }

    const radioNoiseSrc = this.ctx.createBufferSource();
    radioNoiseSrc.buffer = noiseBuf;
    radioNoiseSrc.loop = true;
    this.staticGain = this.ctx.createGain();
    this.staticGain.gain.value = 0.08;
    radioNoiseSrc.connect(this.staticGain);
    this.staticGain.connect(amHighpass);
    radioNoiseSrc.start();

    this.ufoInterferenceGain = this.ctx.createGain();
    this.ufoInterferenceGain.gain.value = 0;
    this.ufoInterferenceOsc = this.ctx.createOscillator();
    this.ufoInterferenceOsc.type = 'sine';
    this.ufoInterferenceOsc.frequency.value = 720;
    this.ufoInterferenceOsc.connect(this.ufoInterferenceGain);
    this.ufoInterferenceGain.connect(amHighpass);
    this.ufoInterferenceOsc.start();

    // --- 4. UFO Theremin + Deep Throbbing Tractor-Beam Energy Drone ---
    this.ufoGain = this.ctx.createGain();
    this.ufoGain.gain.value = 0;
    this.ufoOsc = this.ctx.createOscillator();
    this.ufoOsc.type = 'sine';
    this.ufoOsc.frequency.value = 520;
    this.ufoOsc.connect(this.ufoGain);
    this.ufoGain.connect(this.ctx.destination);
    this.ufoOsc.start();

    // Deep throbbing tractor beam energy sound (pulsing sub-bass + harmonic swell)
    this.beamMasterGain = this.ctx.createGain();
    this.beamMasterGain.gain.value = 0;
    this.beamMasterGain.connect(this.ctx.destination);

    const beamPulseGain = this.ctx.createGain();
    beamPulseGain.gain.value = 0.65;
    beamPulseGain.connect(this.beamMasterGain);

    this.beamLfo = this.ctx.createOscillator();
    this.beamLfo.type = 'sine';
    this.beamLfo.frequency.value = 5.2;
    this.beamLfoGain = this.ctx.createGain();
    this.beamLfoGain.gain.value = 0.38;
    this.beamLfo.connect(this.beamLfoGain);
    this.beamLfoGain.connect(beamPulseGain.gain);
    this.beamLfo.start();

    this.beamSubOsc = this.ctx.createOscillator();
    this.beamSubOsc.type = 'sawtooth';
    this.beamSubOsc.frequency.value = 54;

    const beamLowpass = this.ctx.createBiquadFilter();
    beamLowpass.type = 'lowpass';
    beamLowpass.frequency.value = 185;
    beamLowpass.Q.value = 3.2;

    this.beamHarmOsc = this.ctx.createOscillator();
    this.beamHarmOsc.type = 'triangle';
    this.beamHarmOsc.frequency.value = 108;

    this.beamSubOsc.connect(beamLowpass);
    this.beamHarmOsc.connect(beamLowpass);
    beamLowpass.connect(beamPulseGain);
    this.beamSubOsc.start();
    this.beamHarmOsc.start();
  }

  /** Trigger authentic AM radio static burst & click when changing channels */
  public triggerTuningStatic(): void {
    this.tuneBurstBoost = 0.55;
    if (this.djSpeaking && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      this.djSpeaking = false;
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1600, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.04);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /** Mechanical 1950s transmission clunk / intake surge on gear shifts */
  public playGearShift(upshift: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(upshift ? 110 : 155, now);
    osc.frequency.exponentialRampToValueAtTime(upshift ? 48 : 85, now + 0.09);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playTireBlowout(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.38);
    g.gain.setValueAtTime(0.48, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  public playEmpCutout(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.7);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.74);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.76);
  }

  private playOneShotClick(freq: number, vol: number, dur: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  public update(t: AudioFrameTelemetry): void {
    const { dt, elapsed, rpm, throttleLoad, speedMps, surface, lateralSqueal, electricsAlive, isRepairing, carPos, terrain, ufoProximity, inBeam, beamCaptureRatio } = t;

    let bestStation: RadioStation | null = null;
    let bestDelta = 999;
    for (const s of STATIONS) {
      const d = Math.abs(this.frequency - s.freq);
      if (d < bestDelta) {
        bestDelta = d;
        bestStation = s;
      }
    }

    const tuneLock = bestDelta < 22 ? 1.0 - bestDelta / 22.0 : 0;

    // Terrain mesa line-of-sight occlusion toward distant 1950s AM transmitter
    let mesaFactor = 1.0;
    if (bestStation && tuneLock > 0.05) {
      const txTestPt = carPos.clone().addScaledVector(bestStation.txDir, 3200);
      txTestPt.y = Math.max(txTestPt.y, carPos.y + 240);
      if (!terrain.hasLineOfSight(carPos.clone().add(new THREE.Vector3(0, 2, 0)), txTestPt, 18)) {
        mesaFactor = 0.58; // Audible with nostalgic AM crackle behind tall mesas
      }
    }

    this.tuneBurstBoost = Math.max(0, this.tuneBurstBoost - dt * 2.4);
    const ufoJam = ufoProximity > 0.25 ? (ufoProximity - 0.25) * 1.15 : 0;
    this.signalQuality = electricsAlive && this.radioPower ? Math.max(0, tuneLock * mesaFactor * (1.0 - Math.min(0.92, ufoJam))) : 0;
    this.currentStationName =
      !electricsAlive
        ? 'NO POWER (EMP)'
        : !this.radioPower
        ? 'RADIO OFF'
        : tuneLock > 0.25 && bestStation
        ? bestStation.label
        : 'STATIC — TUNE DIAL';

    if (!this.ctx || !this.initialized) return;
    const now = this.ctx.currentTime;

    // --- 1. V8 Engine + Acceleration Roar ---
    const engFreq = electricsAlive ? 32 + (rpm / 5400) * 140 : 18;
    this.engOsc1.frequency.setTargetAtTime(engFreq, now, 0.05);
    this.engOsc2.frequency.setTargetAtTime(engFreq * 1.5, now, 0.05);
    this.engSubOsc.frequency.setTargetAtTime(engFreq * 0.5, now, 0.05);
    const filterCutoff = 145 + throttleLoad * 460 + (rpm / 5400) * 280;
    this.engFilter.frequency.setTargetAtTime(filterCutoff, now, 0.06);
    const engVol = electricsAlive ? 0.042 + throttleLoad * 0.055 + (rpm / 6000) * 0.05 : 0.0;
    this.engGain.gain.setTargetAtTime(engVol, now, 0.06);

    // --- 2. Surface Noise (Tarmac / Gravel / Off-road Sand & Rock) & Tire Squeal ---
    const absSpeed = Math.abs(speedMps);
    const speedFactor = THREE.MathUtils.clamp(absSpeed / 30, 0, 1);
    if (surface === 'paved') {
      this.surfaceFilter.frequency.setTargetAtTime(210 + absSpeed * 5, now, 0.08);
      this.surfaceFilter.Q.setTargetAtTime(0.7, now, 0.08);
      this.surfaceGain.gain.setTargetAtTime(speedFactor * 0.065, now, 0.08);
    } else if (surface === 'dirt') {
      // Crisp gravel / dirt road crunch
      this.surfaceFilter.frequency.setTargetAtTime(980 + Math.sin(elapsed * 28) * 180, now, 0.05);
      this.surfaceFilter.Q.setTargetAtTime(1.4, now, 0.08);
      this.surfaceGain.gain.setTargetAtTime(speedFactor * 0.14, now, 0.06);
    } else {
      // Off-road sand hiss + intermittent rock clacks under fenders
      this.surfaceFilter.frequency.setTargetAtTime(1450 + Math.cos(elapsed * 22) * 260, now, 0.05);
      this.surfaceFilter.Q.setTargetAtTime(1.1, now, 0.08);
      this.surfaceGain.gain.setTargetAtTime(speedFactor * 0.18, now, 0.06);
      this.rockThumpTimer -= dt;
      if (absSpeed > 3.5 && this.rockThumpTimer <= 0) {
        this.rockThumpTimer = 0.18 + Math.random() * 0.35;
        this.playOneShotClick(95 + Math.random() * 140, 0.075 * speedFactor, 0.06);
      }
    }

    // Tire squeals on sharp paved turns / drifts
    this.squealOsc.frequency.setTargetAtTime(1020 + Math.sin(elapsed * 19) * 110 + lateralSqueal * 240, now, 0.03);
    this.squealGain.gain.setTargetAtTime(lateralSqueal * 0.11, now, 0.04);

    // Hydraulic jack & lug-wrench ratcheting sounds during animated tire swap!
    if (isRepairing) {
      this.wrenchTickTimer -= dt;
      if (this.wrenchTickTimer <= 0) {
        this.wrenchTickTimer = 0.24;
        this.playOneShotClick(620 + Math.random() * 240, 0.07, 0.035);
      }
    }

    // --- 3. AM Radio + Channel-Switch Static Bursts ---
    const radioActive = electricsAlive && this.radioPower;
    this.radioMasterGain.gain.setTargetAtTime(radioActive ? 0.58 : 0.0, now, 0.06);
    const staticVol = radioActive
      ? 0.025 + (1.0 - this.signalQuality) * 0.24 + this.tuneBurstBoost + ufoJam * 0.38
      : 0;
    this.staticGain.gain.setTargetAtTime(staticVol, now, 0.04);

    // Periodic vintage 1950s DJ / Weather / CONELRAD radio voiceovers when reception is strong
    if (radioActive && this.signalQuality > 0.58 && bestStation && !inBeam && 'speechSynthesis' in window) {
      this.djTimer -= dt;
      if (this.djTimer <= 0 && !this.djSpeaking) {
        this.djTimer = 42 + Math.random() * 25;
        const lines: Record<RadioStation['style'], string> = {
          country: 'K C L S Flagstaff, six hundred on your A M dial. Clear desert skies and ninety-four degrees out across Monument Valley.',
          rockabilly: 'K O B Albuquerque, seven seventy A M, spinning the hottest nineteen fifty-seven rockabilly across the Four Corners.',
          jazz: 'K S L Salt Lake City. Motorists on Highway one sixty-three are advised the U S Army perimeter roadblocks remain closed.',
          conelrad: 'Attention. CONELRAD Civil Defense bulletin. Unidentified silver aerial craft reported over Monument Valley. Remain inside the perimeter.',
        };
        const utt = new SpeechSynthesisUtterance(lines[bestStation.style]);
        utt.rate = 0.96;
        utt.pitch = bestStation.style === 'conelrad' ? 0.82 : 0.94;
        utt.volume = 0.45;
        this.djSpeaking = true;
        utt.onend = () => { this.djSpeaking = false; };
        utt.onerror = () => { this.djSpeaking = false; };
        window.speechSynthesis.speak(utt);
      }
    } else if ((!radioActive || inBeam || this.signalQuality < 0.25) && this.djSpeaking && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      this.djSpeaking = false;
    }

    const duck = this.djSpeaking ? 0.35 : 1.0;
    for (const ch of this.channels) {
      const isSelected = bestStation?.freq === ch.station.freq;
      if (radioActive && isSelected && ch.audioEl.paused) {
        ch.audioEl.play().catch(() => {});
      }
      const g = radioActive && isSelected ? this.signalQuality * (1.0 - this.tuneBurstBoost * 0.85) * 1.15 * duck : 0;
      ch.gainNode.gain.setTargetAtTime(Math.max(0, g), now, 0.05);
    }

    // --- 4. UFO Theremin + Deep Throbbing Tractor-Beam Energy Drone ---
    const thereminFreq = 480 + Math.sin(elapsed * 7.5) * 140 + Math.sin(elapsed * 2.1) * 90;
    this.ufoInterferenceOsc.frequency.setTargetAtTime(thereminFreq * 1.25, now, 0.03);
    this.ufoInterferenceGain.gain.setTargetAtTime(radioActive && ufoProximity > 0.08 ? ufoProximity * 0.22 : 0, now, 0.05);

    this.ufoOsc.frequency.setTargetAtTime(thereminFreq, now, 0.03);
    this.ufoGain.gain.setTargetAtTime(ufoProximity > 0.05 ? ufoProximity * 0.1 : 0, now, 0.08);

    // Deep throbbing energy sound grows louder & faster-pulsing as car enters beam & lifts to UFO!
    const beamEnergy = inBeam ? 0.22 + beamCaptureRatio * 0.48 : ufoProximity > 0.5 ? (ufoProximity - 0.5) * 0.18 : 0;
    this.beamSubOsc.frequency.setTargetAtTime(52 + beamCaptureRatio * 34, now, 0.08);
    this.beamHarmOsc.frequency.setTargetAtTime(104 + beamCaptureRatio * 72, now, 0.08);
    this.beamLfo.frequency.setTargetAtTime(4.8 + beamCaptureRatio * 5.2, now, 0.08);
    this.beamMasterGain.gain.setTargetAtTime(beamEnergy, now, 0.08);
  }
}
