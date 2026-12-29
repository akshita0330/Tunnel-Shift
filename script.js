(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // DOM References
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const instructionText = document.getElementById("instructionText");
  const subStatus = document.getElementById("subStatus");
  const scoreDisplay = document.getElementById("scoreDisplay");
  const phaseProgress = document.getElementById("phaseProgress");
  const keyGroupLeft = document.getElementById("keyGroupLeft");
  const keyGroupRight = document.getElementById("keyGroupRight");

  const leftBtn = document.getElementById("leftBtn");
  const rightBtn = document.getElementById("rightBtn");
  const startBtn = document.getElementById("startBtn");
  const continueReplayBtn = document.getElementById("continueReplayBtn");
  const continueReplayLabel = document.getElementById("continueReplayLabel");
  const replayBtn = document.getElementById("replayBtn");
  const audioBtn = document.getElementById("audioBtn");
  const audioIconOn = document.getElementById("audioIconOn");
  const audioIconOff = document.getElementById("audioIconOff");
  const levelMenu = document.getElementById("levelMenu");
  const levelSelectBtn = document.getElementById("levelSelectBtn");
  const resumeRunBtn = document.getElementById("resumeRunBtn");
  const campaignProgress = document.getElementById("campaignProgress");
  const levelCards = Array.from(document.querySelectorAll(".level-card"));

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------------------------------------------------------------------------
  // Synthesized Web Audio Engine (Music + Engine Hum + Soft Lane-Switch SFX)
  // ---------------------------------------------------------------------------
  class TunnelAudio {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.engineGain = null;
      this.sfxGain = null;
      this.noiseBuffer = null;

      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineFilter = null;

      this.enabled = true;
      this.started = false;
      this.musicTimer = null;
      this.stepIndex = 0;
      this.energy = 0;

      // Gentle ambient chord progression: Am9 -> Fmaj7 -> Cmaj7 -> G6
      this.chords = [
        { bass: 55.0, pad: [220.0, 261.63, 329.63, 392.0, 493.88], arp: [329.63, 392.0, 493.88, 523.25] },
        { bass: 43.65, pad: [174.61, 220.0, 261.63, 329.63], arp: [261.63, 329.63, 392.0, 440.0] },
        { bass: 65.41, pad: [261.63, 329.63, 392.0, 493.88], arp: [329.63, 392.0, 493.88, 659.25] },
        { bass: 49.0, pad: [196.0, 246.94, 293.66, 329.63], arp: [293.66, 329.63, 392.0, 493.88] }
      ];
    }

    init() {
      if (this.started) {
        if (this.ctx && this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.85 : 0.0;
      this.masterGain.connect(this.ctx.destination);

      // Gentle master limiter/softener feel using low-volume buses
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.32;
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.42;
      this.sfxGain.connect(this.masterGain);

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      this.engineGain.connect(this.masterGain);

      // Subtle stereo-like delay for the music arp
      this.delayNode = this.ctx.createDelay(0.6);
      this.delayNode.delayTime.value = 0.34;
      this.delayFeedback = this.ctx.createGain();
      this.delayFeedback.gain.value = 0.28;
      this.delayFilter = this.ctx.createBiquadFilter();
      this.delayFilter.type = "lowpass";
      this.delayFilter.frequency.value = 1200;
      this.delayNode.connect(this.delayFilter);
      this.delayFilter.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
      this.delayFilter.connect(this.musicGain);

      // Pre-generate soft noise buffer for lane-switch air whoosh
      const bufferSize = this.ctx.sampleRate * 0.5;
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = data[i];
        data[i] *= 2.4;
      }

      this._startEngineHum();
      this._startMusicSequencer();
      this.started = true;
    }

    _startEngineHum() {
      const now = this.ctx.currentTime;
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = "lowpass";
      this.engineFilter.frequency.value = 185;
      this.engineFilter.Q.value = 2.0;

      const osc1 = this.ctx.createOscillator();
      osc1.type = "triangle";
      osc1.frequency.setValueAtTime(58, now);

      const osc2 = this.ctx.createOscillator();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(116.6, now);

      const osc2Gain = this.ctx.createGain();
      osc2Gain.gain.value = 0.36;

      osc1.connect(this.engineFilter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);

      osc1.start(now);
      osc2.start(now);

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;

      this.engineGain.gain.setTargetAtTime(0.085, now, 0.35);
    }

    updateEngine(speedRatio, shiftIntensity) {
      if (!this.started || !this.ctx || !this.engineOsc1) return;
      const now = this.ctx.currentTime;
      const baseFreq = 52 + speedRatio * 32 + Math.abs(shiftIntensity) * 16;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.09);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.09);
      const cutoff = 170 + speedRatio * 210 + Math.abs(shiftIntensity) * 110;
      this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.1);
      const vol = 0.06 + speedRatio * 0.075;
      this.engineGain.gain.setTargetAtTime(vol, now, 0.18);
    }

    updateMusicIntensity(speedRatio) {
      this.energy = Math.max(0, Math.min(1, speedRatio));
      if (this.musicGain && this.ctx) {
        this.musicGain.gain.setTargetAtTime(0.36 + this.energy * 0.22, this.ctx.currentTime, 0.25);
      }
      if (this.delayFeedback && this.ctx) {
        this.delayFeedback.gain.setTargetAtTime(0.28 + this.energy * 0.12, this.ctx.currentTime, 0.35);
      }
    }

    _startMusicSequencer() {
      // 120 BPM eighth-notes keep the challenge moving.
      const stepMs = 250;
      this._playMusicStep();
      this.musicTimer = window.setInterval(() => {
        if (!this.ctx || this.ctx.state !== "running") return;
        this._playMusicStep();
      }, stepMs);
    }

    _playMusicStep() {
      const now = this.ctx.currentTime;
      const chordIdx = Math.floor(this.stepIndex / 8) % this.chords.length;
      const beatInBar = this.stepIndex % 8;
      const chord = this.chords[chordIdx];

      if (this.energy > 0.68 && (beatInBar === 2 || beatInBar === 6)) {
        this._playSoftPulse(now);
      }

      // Bright chord pad and bass anchor each bar.
      if (beatInBar === 0) {
        this._playPad(chord.pad, now, 1.9);
        this._playBass(chord.bass, now, 1.85);
      }

      // A steady electronic kick anchors beats 0 and 4.
      if (beatInBar === 0 || beatInBar === 4) {
        this._playSoftPulse(now);
      }

      const freq = chord.arp[beatInBar % chord.arp.length];
      this._playPluck(freq, now, beatInBar % 2 === 0 ? 0.09 : 0.065);

      this.stepIndex++;
    }

    _playPad(notes, startTime, duration) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(520, startTime);
      filter.frequency.linearRampToValueAtTime(860, startTime + duration * 0.45);
      filter.frequency.linearRampToValueAtTime(480, startTime + duration);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(0.11, startTime + 0.55);
      env.gain.setValueAtTime(0.095, startTime + duration - 0.8);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      filter.connect(env);
      env.connect(this.musicGain);

      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i % 2 === 0 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, startTime);
        osc.detune.setValueAtTime((i - 2) * 3.5, startTime);
        osc.connect(filter);
        osc.start(startTime);
        osc.stop(startTime + duration + 0.05);
      });
    }

    _playBass(freq, startTime, duration) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, startTime);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(0.24, startTime + 0.25);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(env);
      env.connect(this.musicGain);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.05);
    }

    _playPluck(freq, startTime, peak) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, startTime);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peak, startTime + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.62);

      osc.connect(env);
      env.connect(this.musicGain);
      env.connect(this.delayNode);
      osc.start(startTime);
      osc.stop(startTime + 0.65);
    }

    _playSoftPulse(startTime) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(92, startTime);
      osc.frequency.exponentialRampToValueAtTime(38, startTime + 0.16);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(0.2, startTime + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.2);

      osc.connect(env);
      env.connect(this.musicGain);
      osc.start(startTime);
      osc.stop(startTime + 0.22);
    }

    playLaneSwitch(direction) {
      if (!this.started || !this.ctx || !this.enabled) return;
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }

      const now = this.ctx.currentTime;

      // 1) Silky filtered air-whoosh
      if (this.noiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = 1.8;
        filter.frequency.setValueAtTime(direction > 0 ? 340 : 480, now);
        filter.frequency.exponentialRampToValueAtTime(direction > 0 ? 1150 : 920, now + 0.09);
        filter.frequency.exponentialRampToValueAtTime(420, now + 0.24);

        const nEnv = this.ctx.createGain();
        nEnv.gain.setValueAtTime(0.0001, now);
        nEnv.gain.linearRampToValueAtTime(0.22, now + 0.045);
        nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

        noise.connect(filter);
        filter.connect(nEnv);
        nEnv.connect(this.sfxGain);
        noise.start(now);
        noise.stop(now + 0.26);
      }

      // 2) Soft harmonic glide tone
      const tone = this.ctx.createOscillator();
      tone.type = "sine";
      const startF = direction > 0 ? 329.63 : 440.0;
      const endF = direction > 0 ? 493.88 : 329.63;
      tone.frequency.setValueAtTime(startF, now);
      tone.frequency.exponentialRampToValueAtTime(endF, now + 0.14);

      const tEnv = this.ctx.createGain();
      tEnv.gain.setValueAtTime(0.0001, now);
      tEnv.gain.linearRampToValueAtTime(0.14, now + 0.02);
      tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      tone.connect(tEnv);
      tEnv.connect(this.sfxGain);
      tone.start(now);
      tone.stop(now + 0.24);
    }

    playBarrierWhoosh() {
      if (!this.started || !this.ctx || !this.enabled || !this.noiseBuffer) return;
      const now = this.ctx.currentTime;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 1.2;
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(1450, now + 0.12);
      filter.frequency.exponentialRampToValueAtTime(360, now + 0.34);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.16, now + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

      noise.connect(filter);
      filter.connect(env);
      env.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + 0.38);
    }

    playObstacleCleared() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 987.77]; // Cmaj7 gentle rise
      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = "sine";
        const t = now + i * 0.07;
        osc.frequency.setValueAtTime(freq, t);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.11, t + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);

        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.68);
      });
    }

    playGentlePause() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [220, 196].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = "triangle";
        const t = now + i * 0.14;
        osc.frequency.setValueAtTime(freq, t);

        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 500;

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.12, t + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);

        osc.connect(filter);
        filter.connect(env);
        env.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.28);
      });
    }

    playCrashSound() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;

      if (this.noiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(720, now);
        filter.frequency.exponentialRampToValueAtTime(150, now + 0.22);

        const noiseEnv = this.ctx.createGain();
        noiseEnv.gain.setValueAtTime(0.0001, now);
        noiseEnv.gain.linearRampToValueAtTime(0.18, now + 0.012);
        noiseEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

        noise.connect(filter);
        filter.connect(noiseEnv);
        noiseEnv.connect(this.sfxGain);
        noise.start(now);
        noise.stop(now + 0.25);
      }

      const impact = this.ctx.createOscillator();
      impact.type = "triangle";
      impact.frequency.setValueAtTime(118, now);
      impact.frequency.exponentialRampToValueAtTime(42, now + 0.2);

      const impactEnv = this.ctx.createGain();
      impactEnv.gain.setValueAtTime(0.0001, now);
      impactEnv.gain.linearRampToValueAtTime(0.16, now + 0.01);
      impactEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      impact.connect(impactEnv);
      impactEnv.connect(this.sfxGain);
      impact.start(now);
      impact.stop(now + 0.24);
    }

    playWarningBeep() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [740, 980].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i === 0 ? "square" : "sine";
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.82, now + 0.18);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(i === 0 ? 0.045 : 0.065, now + 0.018);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.24);
      });
    }

    playGateCue() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [392, 523.25, 659.25].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i === 1 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.055);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.08, now + 0.28);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now + i * 0.055);
        env.gain.linearRampToValueAtTime(0.07, now + i * 0.055 + 0.018);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);

        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start(now + i * 0.055);
        osc.stop(now + 0.42);
      });
    }

    playEnergyCharge() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [110, 165, 220, 330].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i % 2 === 0 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.55, now + 0.75);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.055, now + 0.16);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.82);

        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 900 + i * 250;
        osc.connect(filter);
        filter.connect(env);
        env.connect(this.sfxGain);
        osc.start(now + i * 0.035);
        osc.stop(now + 0.86);
      });
    }

    playTransition() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [220, 277.18, 329.63, 440].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i === 3 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.08);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now + i * 0.08);
        env.gain.linearRampToValueAtTime(0.06, now + i * 0.08 + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.38);

        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start(now + i * 0.08);
        osc.stop(now + i * 0.08 + 0.4);
      });
    }

    playLaneLockWarning() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [196, 246.94, 196].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i === 1 ? "square" : "triangle";
        const t = now + i * 0.11;
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t + 0.08);
        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.055, t + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.18);
      });
    }

    playChampionshipFanfare() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [261.63, 329.63, 392, 523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i % 2 === 0 ? "triangle" : "sine";
        const t = now + i * 0.09;
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.04, t + 0.34);
        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.08, t + 0.018);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.64);
      });
    }

    playBoost() {
      if (!this.started || !this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      [220, 330, 440, 660].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i === 0 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 2.2, now + 0.42);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.075, now + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start(now + i * 0.018);
        osc.stop(now + 0.58);
      });

      if (this.noiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(500, now);
        filter.frequency.exponentialRampToValueAtTime(1800, now + 0.28);
        filter.Q.value = 1.4;
        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.12, now + 0.05);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
        noise.connect(filter);
        filter.connect(env);
        env.connect(this.sfxGain);
        noise.start(now);
        noise.stop(now + 0.52);
      }
    }

    toggle() {
      this.enabled = !this.enabled;
      if (this.enabled && !this.started) {
        this.init();
      } else if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.enabled ? 0.85 : 0.0, this.ctx.currentTime, 0.06);
      }
      return this.enabled;
    }
  }

  const audio = new TunnelAudio();

  // ---------------------------------------------------------------------------
  // Simulation Constants & State
  // ---------------------------------------------------------------------------
  const D_CAMERA = 2.65;
  const D_FAR = 20.0;
  const D_PLAYER = 0.48;
  const OBSTACLE_START_D = 5.8;
  const OBSTACLE_GAP_D = 7.8;
  const OBSTACLE_BARRIER_WHOOSH_D = 5.4;
  const OBSTACLE_WARNING_D = 4.8;
  const OBSTACLE_SAFE_STOP_D = D_PLAYER + 1.18;
  const BASE_CRUISE_SPEED = 0.98; // Moderate, readable approach speed
  const FREE_CRUISE_SPEED = 1.36; // Controlled acceleration after clearing obstacles

  function createObstacles(level, campaignPhase) {
    const globalPhase = (level - 1) * 5 + campaignPhase;
    const count = 3 + Math.ceil(globalPhase * 0.4);
    const typeOrder = level === 1
      ? ["stationary"]
      : level === 2
        ? ["stationary", "moving", "gate"]
        : level === 3
          ? ["stationary", "gate", "moving", "gate"]
          : ["moving", "gate", "stationary", "gate", "moving"];
    const obstacles = [];
    let d = OBSTACLE_START_D + 2.4;

    for (let index = 0; index < count; index++) {
      const recovery = index > 0 && index % 4 === 0;
      if (index > 0) {
        d += recovery ? 11.2 : Math.max(5.5, OBSTACLE_GAP_D - level * 0.35 - campaignPhase * 0.12);
      }

      obstacles.push({
        lane: (index + campaignPhase + level) % 2,
        type: typeOrder[(index + campaignPhase - 1) % typeOrder.length],
        d,
        paired: index > 0 && index % 2 === 1,
        pairIndex: Math.floor(index / 2) + 1,
        barrierWhooshPlayed: false,
        cuePlayed: false,
        revealed: level === 1,
        cueD: level >= 2 ? 10.2 : OBSTACLE_WARNING_D + 1.2,
        revealD: level === 1 ? 0 : 7.0,
        recovery,
        finalWarningPlayed: false,
        active: true
      });
    }

    return obstacles;
  }

  function createBoostZones(level, obstacles) {
    if (level < 3) return [];
    return obstacles
      .filter((obstacle, index) => index > 1 && index % (level === 3 ? 4 : 3) === 0)
      .map((obstacle) => ({
        lane: 1 - obstacle.lane,
        d: obstacle.d + 2.2,
        active: true
      }));
  }

  function createLaneLocks(level, obstacles) {
    if (level < 3) return [];
    return obstacles
      .filter((obstacle, index) => index > 1 && index % (level === 3 ? 5 : 4) === 0)
      .map((obstacle) => ({
        lane: obstacle.lane,
        d: obstacle.d + 2.5,
        active: true,
        warningPlayed: false
      }));
  }

  const savedUnlockedLevel = Number.parseInt(localStorage.getItem("tunnelShiftUnlockedLevel") || "1", 10);
  const savedCampaignLevel = Number.parseInt(localStorage.getItem("tunnelShiftCampaignLevel") || "1", 10);
  const savedCampaignPhase = Number.parseInt(localStorage.getItem("tunnelShiftCampaignPhase") || "1", 10);
  const savedCompletedPhases = Number.parseInt(localStorage.getItem("tunnelShiftCompletedPhases") || "0", 10);
  const initialUnlockedLevel = Number.isFinite(savedUnlockedLevel) ? Math.min(4, Math.max(1, savedUnlockedLevel)) : 1;
  const initialLevel = Number.isFinite(savedCampaignLevel)
    ? Math.min(initialUnlockedLevel, Math.max(1, savedCampaignLevel))
    : 1;
  const initialCampaignPhase = Number.isFinite(savedCampaignPhase) ? Math.min(5, Math.max(1, savedCampaignPhase)) : 1;
  const initialObstacles = createObstacles(initialLevel, initialCampaignPhase);

  const state = {
    phase: "menu", // 'menu' | 'ready' | 'running' | 'paused_at_obstacle' | 'cleared'
    tutorialPhase: initialLevel,
    campaignPhase: initialCampaignPhase,
    unlockedLevel: initialUnlockedLevel,
    completedPhases: Number.isFinite(savedCompletedPhases) ? Math.min(20, Math.max(0, savedCompletedPhases)) : 0,
    phaseBeforeMenu: "ready",
    targetLane: 0, // 0 = left, 1 = right
    lanePos: 0, // smoothly eases 0 -> 1 (left -> right)
    laneVel: 0,
    cameraX: 0,
    cameraY: 0,
    tilt: 0, // visual roll angle during lane shift
    speed: 0,
    scrollOffset: 0,
    tunnelRotation: 0,
    elapsed: 0,
    obstacles: initialObstacles,
    boostZones: createBoostZones(initialLevel, initialObstacles),
    boostTimer: 0,
    boostFlash: 0,
    laneLocks: createLaneLocks(initialLevel, initialObstacles),
    laneLockLane: -1,
    laneLockTimer: 0,
    laneLockWarning: 0,
    championshipComplete: false,
    championshipRank: "",
    obstacleIndex: 0,
    completedMoves: 0,
    score: Number.parseInt(localStorage.getItem("tunnelShiftCampaignScore") || "0", 10) || 0,
    scoreAtStepStart: Number.parseInt(localStorage.getItem("tunnelShiftCampaignScore") || "0", 10) || 0,
    totalObstaclesCleared: 0,
    obstaclesClearedAtStepStart: 0,
    warningBeepPlayed: false,
    passPulse: 0, // glowing ripple when clearing obstacle
    passLane: 1,
    warnPulse: 0, // soft pulse when paused at obstacle
    switchFlash: 0, // brief glow trail on lane switch
    switchDir: 0
  };
  document.documentElement.dataset.level = String(initialLevel);

  // Cyan-purple tunnel particles drift toward the viewer.
  const motes = Array.from({ length: 24 }, (_, i) => ({
    side: i % 2 === 0 ? -1 : 1,
    d: (i / 24) * D_FAR,
    height: 0.18 + ((i * 37) % 100) / 140,
    radius: 0.7 + ((i * 19) % 100) / 90
  }));

  const speedStreaks = Array.from({ length: 12 }, (_, i) => ({
    laneX: [-0.9, -0.78, -0.66, 0.66, 0.78, 0.9][i % 6],
    d: (i * 1.67) % D_FAR
  }));

  const cosmicStars = Array.from({ length: 72 }, (_, i) => ({
    x: ((i * 83) % 997) / 997,
    y: ((i * 47 + 19) % 640) / 640,
    size: 0.6 + ((i * 29) % 100) / 90,
    phase: (i * 1.31) % (Math.PI * 2)
  }));

  // Viewport geometry
  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let horizonY = 0;
  let baseY = 0;
  let trackHalfWidth = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    vw = window.innerWidth;
    vh = window.innerHeight;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = `${vw}px`;
    canvas.style.height = `${vh}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Position vanishing point and near road nicely between header and touch controls
    horizonY = vh * 0.34;
    baseY = vh * 0.89;
    trackHalfWidth = Math.min(vw * 0.43, Math.max(210, vh * 0.44));
  }

  window.addEventListener("resize", resize);
  resize();

  // Perspective projection: x in [-1, 1] maps outer-left (-1), center (0), outer-right (+1)
  function project(laneX, d, elev = 0) {
    const safeD = Math.max(-0.5, d);
    const scale = D_CAMERA / (D_CAMERA + safeD);
    const x = vw * 0.5 + (laneX - state.cameraX) * trackHalfWidth * scale;
    const y = horizonY + (baseY - horizonY) * scale
      - elev * trackHalfWidth * scale + state.cameraY * trackHalfWidth * scale;
    return { x, y, scale };
  }

  // ---------------------------------------------------------------------------
  // UI Synchronization
  // ---------------------------------------------------------------------------
  function currentObstacle() {
    return state.obstacles[state.obstacleIndex] || null;
  }

  function laneName(lane) {
    return lane === 0 ? "left" : "right";
  }

  function laneKeys(lane) {
    return lane === 0 ? "<strong>&larr;</strong> or <strong>A</strong>" : "<strong>&rarr;</strong> or <strong>D</strong>";
  }

  function isLevelThree() {
    return state.tutorialPhase >= 3;
  }

  function levelName(level) {
    return ["", "Neon Starter", "Velocity Rush", "Gravity Pulse", "Quantum Overdrive"][level];
  }

  function syncLevelMenu() {
    const completeCount = Math.min(20, state.completedPhases);
    campaignProgress.textContent = `${completeCount} / 20 PHASES CLEARED`;
    resumeRunBtn.textContent = state.tutorialPhase === 4 && state.campaignPhase === 5 && state.phase === "cleared"
      ? "REPLAY CHAMPIONSHIP"
      : `RESUME ${levelName(state.tutorialPhase).toUpperCase()} · PHASE ${state.campaignPhase}`;

    levelCards.forEach((card) => {
      const level = Number(card.dataset.level);
      const status = card.querySelector(".level-status");
      const locked = level > state.unlockedLevel;
      card.disabled = locked;
      if (locked) {
        status.textContent = "LOCKED · CLEAR PREVIOUS LEVEL";
      } else if (state.completedPhases >= level * 5) {
        status.textContent = "COMPLETE · REPLAY AVAILABLE";
      } else {
        const clearedInLevel = Math.max(0, Math.min(5, state.completedPhases - (level - 1) * 5));
        status.textContent = `UNLOCKED · ${clearedInLevel}/5 PHASES`;
      }
    });
  }

  function obstacleName(obstacle) {
    if (!obstacle) return "Obstacle";
    return obstacle.type === "moving"
      ? "Moving barrier"
      : obstacle.type === "gate"
        ? "Energy gate"
        : "Neon block";
  }

  function showLaneHint(lane) {
    const group = lane === 0 ? keyGroupLeft : keyGroupRight;
    const button = lane === 0 ? leftBtn : rightBtn;
    group.classList.add("hint-pulse");
    button.classList.add("hint-pulse");
  }

  function syncUI() {
    const isReady = state.phase === "ready";
    const isPaused = state.phase === "paused_at_obstacle";
    const isCleared = state.phase === "cleared";
    const isFinalResult = state.tutorialPhase === 4 && state.campaignPhase === 5 && isCleared;
    const isLevelComplete = state.campaignPhase === 5 && isCleared;
    const phaseCount = state.obstacles.length;
    const obstacle = currentObstacle();
    const needsSwitch = obstacle && state.targetLane === obstacle.lane && !isCleared;

    levelMenu.hidden = state.phase !== "menu";
    syncLevelMenu();
    startBtn.hidden = !isReady;
    continueReplayBtn.hidden = !isCleared;
    scoreDisplay.textContent = `${state.score.toLocaleString()} PTS`;
    phaseProgress.textContent = isFinalResult
      ? "CHAMPION RESULTS"
      : `LEVEL ${state.tutorialPhase} · PHASE ${state.campaignPhase}/5`;
    continueReplayLabel.textContent = isFinalResult
      ? "REPLAY CHAMPIONSHIP"
      : isLevelComplete
        ? `UNLOCK ${levelName(state.tutorialPhase + 1).toUpperCase()}`
        : "NEXT PHASE";

    instructionText.textContent = isFinalResult
      ? `CHAMPIONSHIP RESULTS — ${state.score} PTS`
      : isLevelComplete
        ? `${levelName(state.tutorialPhase)} complete`
        : `${levelName(state.tutorialPhase)} · Phase ${state.campaignPhase}`;

    subStatus.classList.remove("state-warn", "state-success");
    keyGroupRight.classList.remove("hint-pulse");
    rightBtn.classList.remove("hint-pulse");
    keyGroupLeft.classList.remove("hint-pulse");
    leftBtn.classList.remove("hint-pulse");

    if (isFinalResult) {
      subStatus.classList.add("state-success");
      subStatus.innerHTML = `${state.championshipRank} &mdash; 20 / 20 PHASES &mdash; <strong>CAMPAIGN COMPLETE</strong> &mdash; replay championship or choose a level`;
    } else if (isLevelComplete) {
      subStatus.classList.add("state-success");
      subStatus.innerHTML = `${levelName(state.tutorialPhase)} cleared &mdash; <strong>${state.tutorialPhase < 4 ? `${levelName(state.tutorialPhase + 1)} unlocked` : "CHAMPIONSHIP COMPLETE"}</strong>`;
    } else if (state.tutorialPhase >= 3 && obstacle && obstacle.recovery && obstacle.d > 12) {
      instructionText.textContent = "Recovery space — stabilize speed";
      subStatus.classList.add("state-success");
      subStatus.innerHTML = `Recovery gap &mdash; prepare for phase ${state.campaignPhase} hazard ${state.completedMoves + 1}/${phaseCount}`;
    } else if (state.tutorialPhase >= 3 && state.laneLockTimer > 0) {
      const safeLane = 1 - state.laneLockLane;
      instructionText.textContent = "Lane lock — stay on the safe route";
      subStatus.classList.add("state-warn");
      subStatus.innerHTML = `${laneName(state.laneLockLane)} lane locked &mdash; keep ${laneName(safeLane)} lane for ${state.laneLockTimer.toFixed(1)}s`;
      showLaneHint(safeLane);
    } else if (state.tutorialPhase >= 3 && state.laneLockWarning > 0) {
      const nextLock = state.laneLocks.find((lock) => lock.active && lock.warningPlayed);
      if (nextLock) {
        instructionText.textContent = "Lane-lock warning — prepare to switch";
        subStatus.classList.add("state-warn");
        subStatus.innerHTML = `${laneName(nextLock.lane)} lane will lock &mdash; move to ${laneName(1 - nextLock.lane)} now`;
        showLaneHint(1 - nextLock.lane);
      }
    } else if (state.tutorialPhase >= 3 && state.boostTimer > 0) {
      subStatus.classList.add("state-success");
      subStatus.innerHTML = `<strong>BOOST ACTIVE</strong> &mdash; ${state.boostTimer.toFixed(1)}s &mdash; hold your lane`;
    } else if (state.tutorialPhase >= 2 && obstacle && obstacle.cuePlayed && !obstacle.revealed) {
      const safeLane = 1 - obstacle.lane;
      instructionText.textContent = "Gate illuminated — switch lane";
      subStatus.classList.add("state-warn");
      subStatus.innerHTML = `Paired-route warning &mdash; switch ${laneName(safeLane)} before the obstacle appears`;
      showLaneHint(safeLane);
    } else if (state.tutorialPhase >= 2 && isPaused) {
      const safeLane = 1 - obstacle.lane;
      subStatus.classList.add("state-warn");
      subStatus.innerHTML = `${obstacleName(obstacle)} ahead &mdash; hazard ${state.completedMoves + 1}/${phaseCount}: switch ${laneName(safeLane)} ${laneKeys(safeLane)} &bull; <strong>R</strong> restarts`;
      showLaneHint(safeLane);
    } else if (state.tutorialPhase >= 2 && isReady) {
      const safeLane = obstacle ? 1 - obstacle.lane : 1;
      subStatus.innerHTML = `${obstacleName(obstacle)} · ${state.completedMoves + 1}/${phaseCount} &mdash; switch ${laneName(safeLane)} with ${laneKeys(safeLane)}`;
      showLaneHint(safeLane);
    } else if (state.tutorialPhase >= 2 && obstacle && needsSwitch) {
      const safeLane = 1 - obstacle.lane;
      subStatus.innerHTML = `${obstacleName(obstacle)} · ${state.completedMoves + 1}/${phaseCount} &mdash; switch ${laneName(safeLane)} with ${laneKeys(safeLane)}`;
      showLaneHint(safeLane);
    } else if (state.tutorialPhase >= 2 && obstacle) {
      subStatus.innerHTML = `Stay ${laneName(state.targetLane)} to clear hazard ${state.completedMoves + 1}/${phaseCount} &bull; <strong>R</strong> restarts`;
    } else if (isReady) {
      subStatus.innerHTML = "Press <strong>&larr;</strong> / <strong>&rarr;</strong> or <strong>A</strong> / <strong>D</strong>";
      showLaneHint(1);
    } else if (isPaused) {
      subStatus.classList.add("state-warn");
      const safeLane = obstacle ? 1 - obstacle.lane : 1;
      subStatus.innerHTML = `Obstacle ahead &mdash; switch ${laneName(safeLane)} with ${laneKeys(safeLane)}`;
      showLaneHint(safeLane);
    } else if (isCleared) {
      subStatus.classList.add("state-success");
      subStatus.innerHTML = "Nice shift! Lane clear &mdash; keep switching with <strong>&larr;</strong> / <strong>&rarr;</strong> or <strong>A</strong> / <strong>D</strong>";
    } else if (obstacle && needsSwitch) {
      const safeLane = 1 - obstacle.lane;
      subStatus.innerHTML = `${laneName(safeLane)} lane is clear &mdash; press ${laneKeys(safeLane)}`;
      showLaneHint(safeLane);
    } else {
      subStatus.innerHTML = `Nice shift! Stay ${laneName(state.targetLane)} to pass the obstacle`;
    }
  }

  function flashControl(direction) {
    const group = direction < 0 ? keyGroupLeft : keyGroupRight;
    const btn = direction < 0 ? leftBtn : rightBtn;
    group.classList.add("is-pressed");
    btn.classList.add("is-pressed");
    window.setTimeout(() => {
      group.classList.remove("is-pressed");
      btn.classList.remove("is-pressed");
    }, 150);
  }

  // ---------------------------------------------------------------------------
  // Actions / Tutorial State Machine
  // ---------------------------------------------------------------------------
  function startTutorial() {
    if (state.phase !== "ready") return;
    audio.init();
    if (state.phase === "ready") {
      state.phase = "running";
      if (isLevelThree()) audio.playEnergyCharge();
      syncUI();
    }
  }

  function persistCampaign() {
    localStorage.setItem("tunnelShiftUnlockedLevel", String(state.unlockedLevel));
    localStorage.setItem("tunnelShiftCampaignLevel", String(state.tutorialPhase));
    localStorage.setItem("tunnelShiftCampaignPhase", String(state.campaignPhase));
    localStorage.setItem("tunnelShiftCampaignScore", String(state.score));
    localStorage.setItem("tunnelShiftCompletedPhases", String(state.completedPhases));
  }

  function resetPhase(level, campaignPhase, runtimePhase, preserveCampaign) {
    if (!preserveCampaign) {
      state.score = 0;
      state.totalObstaclesCleared = 0;
    }

    state.tutorialPhase = level;
    state.campaignPhase = campaignPhase;
    state.phase = runtimePhase;
    state.phaseBeforeMenu = runtimePhase;
    state.targetLane = (level + campaignPhase) % 2;
    state.lanePos = state.targetLane;
    state.laneVel = 0;
    state.tilt = 0;
    state.speed = runtimePhase === "ready" ? 0 : 0.25;
    state.scrollOffset = 0;
    state.tunnelRotation = 0;
    state.obstacles = createObstacles(level, campaignPhase);
    state.boostZones = createBoostZones(level, state.obstacles);
    state.boostTimer = 0;
    state.boostFlash = 0;
    state.laneLocks = createLaneLocks(level, state.obstacles);
    state.laneLockLane = -1;
    state.laneLockTimer = 0;
    state.laneLockWarning = 0;
    state.championshipComplete = false;
    state.championshipRank = "";
    state.scoreAtStepStart = state.score;
    state.obstaclesClearedAtStepStart = state.totalObstaclesCleared;
    state.obstacleIndex = 0;
    state.completedMoves = 0;
    state.warningBeepPlayed = false;
    state.passPulse = 0;
    state.passLane = 1;
    state.warnPulse = 0;
    state.switchFlash = 0;
    state.switchDir = 0;
    document.documentElement.dataset.level = String(level);
    persistCampaign();
    syncUI();
  }

  function restartTutorial() {
    if (state.phase === "menu") return;
    audio.init();
    if (isLevelThree()) audio.playTransition();
    state.score = state.scoreAtStepStart;
    state.totalObstaclesCleared = state.obstaclesClearedAtStepStart;
    resetPhase(state.tutorialPhase, state.campaignPhase, "running", true);
  }

  function continueTutorial() {
    audio.init();
    audio.playTransition();
    if (state.phase !== "cleared") {
      restartTutorial();
      return;
    }

    if (state.tutorialPhase === 4 && state.campaignPhase === 5) {
      resetPhase(1, 1, "ready", false);
      return;
    }

    if (state.campaignPhase < 5) {
      resetPhase(state.tutorialPhase, state.campaignPhase + 1, "ready", true);
      return;
    }

    state.unlockedLevel = Math.max(state.unlockedLevel, state.tutorialPhase + 1);
    localStorage.setItem("tunnelShiftUnlockedLevel", String(state.unlockedLevel));
    resetPhase(state.tutorialPhase + 1, 1, "ready", true);
  }

  function openLevelMenu() {
    state.phaseBeforeMenu = state.phase === "menu" ? "ready" : state.phase;
    state.phase = "menu";
    syncUI();
  }

  function resumeCampaign() {
    audio.init();
    if (state.phaseBeforeMenu === "menu" || state.phaseBeforeMenu === "ready") {
      resetPhase(state.tutorialPhase, state.campaignPhase, "ready", true);
    } else {
      state.phase = state.phaseBeforeMenu;
      syncUI();
    }
  }

  function selectLevel(level) {
    if (level > state.unlockedLevel) return;
    audio.init();
    resetPhase(level, 1, "ready", false);
  }

  function recordPhaseClear() {
    const clearedTotal = (state.tutorialPhase - 1) * 5 + state.campaignPhase;
    state.completedPhases = Math.max(state.completedPhases, clearedTotal);
    if (state.campaignPhase === 5 && state.tutorialPhase < 4) {
      state.unlockedLevel = Math.max(state.unlockedLevel, state.tutorialPhase + 1);
    }
    if (state.tutorialPhase === 4 && state.campaignPhase === 5) {
      state.championshipComplete = true;
      state.championshipRank = state.score >= 1800
        ? "COSMIC CHAMPION"
        : state.score >= 1200
          ? "STAR MASTER"
          : "CHAMPIONSHIP FINISHER";
      audio.playChampionshipFanfare();
    }
    persistCampaign();
  }

  function switchLane(target) {
    if (state.phase === "menu" || state.phase === "cleared") return;
    audio.init();

    // Pressing any movement key on the ready state starts seamlessly!
    const wasReady = state.phase === "ready";
    if (wasReady) {
      state.phase = "running";
      if (isLevelThree()) audio.playEnergyCharge();
    }

    const clamped = target <= 0 ? 0 : 1;
    const dir = clamped === 0 ? -1 : 1;
    flashControl(dir);

    if (clamped !== state.targetLane) {
      if (isLevelThree() && state.laneLockTimer > 0 && clamped === state.laneLockLane) {
        state.switchFlash = 0.55;
        state.switchDir = dir;
        audio.playLaneLockWarning();
        flashControl(dir);
        syncUI();
        return;
      }
      state.targetLane = clamped;
      state.switchFlash = 1.0;
      state.switchDir = dir;
      audio.playLaneSwitch(dir);

      const obstacle = currentObstacle();
      if (state.phase === "paused_at_obstacle" && obstacle && clamped !== obstacle.lane) {
        state.phase = "running";
      }

      syncUI();
    } else if (wasReady) {
      syncUI();
    }
  }

  // ---------------------------------------------------------------------------
  // Input Listeners (Keyboard + Touch Buttons + Canvas Swipe)
  // ---------------------------------------------------------------------------
  window.addEventListener("keydown", (e) => {
    const code = e.code;
    const key = e.key ? e.key.toLowerCase() : "";

    if (code === "ArrowLeft" || code === "KeyA" || key === "a") {
      e.preventDefault();
      switchLane(0);
    } else if (code === "ArrowRight" || code === "KeyD" || key === "d") {
      e.preventDefault();
      switchLane(1);
    } else if (code === "Space" || code === "Enter") {
      if (state.phase === "menu") {
        e.preventDefault();
        resumeCampaign();
      } else if (state.phase === "ready") {
        e.preventDefault();
        startTutorial();
      }
    } else if (code === "KeyR") {
      if (state.phase !== "menu") restartTutorial();
    }
  });

  function bindTouchButton(btn, lane) {
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      switchLane(lane);
    });
  }

  bindTouchButton(leftBtn, 0);
  bindTouchButton(rightBtn, 1);

  startBtn.addEventListener("click", startTutorial);
  continueReplayBtn.addEventListener("click", continueTutorial);
  replayBtn.addEventListener("click", restartTutorial);
  levelSelectBtn.addEventListener("click", openLevelMenu);
  resumeRunBtn.addEventListener("click", resumeCampaign);
  levelCards.forEach((card) => {
    card.addEventListener("click", () => selectLevel(Number(card.dataset.level)));
  });

  audioBtn.addEventListener("click", () => {
    const on = audio.toggle();
    audioBtn.setAttribute("aria-pressed", String(on));
    audioIconOn.hidden = !on;
    audioIconOff.hidden = on;
  });

  // Gentle swipe left/right anywhere on the canvas for mobile convenience
  let touchStartX = null;
  let touchStartY = null;
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      touchStartX = e.clientX;
      touchStartY = e.clientY;
      audio.init();
    },
    { passive: true }
  );

  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (touchStartX === null || touchStartY === null) return;
      const dx = e.clientX - touchStartX;
      const dy = e.clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy)) {
        switchLane(dx > 0 ? 1 : 0);
      }
    },
    { passive: true }
  );

  // ---------------------------------------------------------------------------
  // Simulation Update
  // ---------------------------------------------------------------------------
  function update(dt) {
    state.elapsed += dt;

    // Smooth near-critically-damped lane shift interpolation (crisp, zero wobble)
    const springK = 120.0;
    const dampC = 21.0;
    const diff = state.targetLane - state.lanePos;
    const accel = diff * springK - state.laneVel * dampC;
    state.laneVel += accel * dt;
    state.lanePos += state.laneVel * dt;

    const cameraTargetX = (state.lanePos - 0.5) * 0.14;
    state.cameraX += (cameraTargetX - state.cameraX) * Math.min(1, dt * 4.5);
    const cameraTargetY = Math.sin(state.elapsed * 1.1) * 0.006;
    state.cameraY += (cameraTargetY - state.cameraY) * Math.min(1, dt * 3.5);

    // Keep visual tilt proportional to horizontal velocity
    const targetTilt = Math.max(-0.22, Math.min(0.22, state.laneVel * 0.08));
    state.tilt += (targetTilt - state.tilt) * Math.min(1, dt * 12);

    // Decay visual pulses
    state.passPulse = Math.max(0, state.passPulse - dt * 1.15);
    state.switchFlash = Math.max(0, state.switchFlash - dt * 2.8);
    state.boostTimer = Math.max(0, state.boostTimer - dt);
    state.boostFlash = Math.max(0, state.boostFlash - dt * 2.2);
    state.laneLockTimer = Math.max(0, state.laneLockTimer - dt);
    state.laneLockWarning = Math.max(0, state.laneLockWarning - dt);
    if (state.laneLockTimer === 0) state.laneLockLane = -1;

    // Speed & obstacle progression
    let targetSpeed = 0;
    const obstacle = currentObstacle();

    if (state.phase === "ready") {
      targetSpeed = 0.14; // whisper-slow living atmosphere behind ready state
    } else if (state.phase === "running") {
      const stageBoost = isLevelThree()
        ? Math.min(0.48, state.completedMoves * 0.038)
        : 0;
      targetSpeed = Math.min(
        FREE_CRUISE_SPEED * (isLevelThree() ? 1.08 : 1),
        BASE_CRUISE_SPEED
          + state.totalObstaclesCleared * (state.tutorialPhase >= 2 ? 0.1 : 0.07)
          + Math.min(state.elapsed * 0.018, 0.18)
          + stageBoost
      );

      if (obstacle && obstacle.recovery && obstacle.d > 12) {
        targetSpeed = Math.min(targetSpeed, 0.82);
      }

      if (obstacle && obstacle.active && state.targetLane === obstacle.lane) {
        // Ease to a stop before the obstacle, giving the player time to switch.
        const distAhead = obstacle.d - OBSTACLE_SAFE_STOP_D;
        if (distAhead < 1.8) {
          targetSpeed = Math.max(0, BASE_CRUISE_SPEED * (distAhead / 1.8));
        }
        if (distAhead <= 0.02) {
          obstacle.d = OBSTACLE_SAFE_STOP_D;
          state.speed = 0;
          state.phase = "paused_at_obstacle";
          audio.playGentlePause();
          audio.playCrashSound();
          syncUI();
        }
      }

      if (state.boostTimer > 0) {
        targetSpeed = Math.min(FREE_CRUISE_SPEED * 1.55, targetSpeed * 1.55);
      }
    } else if (state.phase === "paused_at_obstacle") {
      targetSpeed = 0;
      state.warnPulse = 0.5 + 0.5 * Math.sin(state.elapsed * 4.2);

      if (obstacle && state.targetLane !== obstacle.lane) {
        state.phase = "running";
        syncUI();
      }
    } else if (state.phase === "cleared") {
      targetSpeed = FREE_CRUISE_SPEED;
    }

    const speedLerp = targetSpeed < state.speed ? 4.8 : 2.8;
    state.speed += (targetSpeed - state.speed) * Math.min(1, dt * speedLerp);

    // Scroll tunnel arches & lane dashes
    state.scrollOffset = (state.scrollOffset + state.speed * dt) % 2.0;
    if (isLevelThree() && !prefersReducedMotion) {
      const targetRotation = Math.sin(state.elapsed * 0.42) * 0.018;
      state.tunnelRotation += (targetRotation - state.tunnelRotation) * Math.min(1, dt * 1.8);
    } else {
      state.tunnelRotation *= Math.max(0, 1 - dt * 2);
    }

    // Move ambient wall motes slowly past the viewer
    for (let i = 0; i < motes.length; i++) {
      motes[i].d -= state.speed * dt;
      if (motes[i].d < 0.15) {
        motes[i].d += D_FAR;
      }
    }

    for (let i = 0; i < speedStreaks.length; i++) {
      speedStreaks[i].d -= state.speed * 2.8 * dt;
      if (speedStreaks[i].d < 0.15) {
        speedStreaks[i].d += D_FAR;
      }
    }

    if (isLevelThree()) {
      state.boostZones.forEach((zone) => {
        if (!zone.active) return;
        zone.d -= state.speed * dt;
        if (zone.d < D_PLAYER - 0.12 && zone.d > D_PLAYER - 0.72) {
          if (state.targetLane === zone.lane) {
            zone.active = false;
            state.boostTimer = 2.8;
            state.boostFlash = 1;
            state.score += 75;
            audio.playBoost();
            syncUI();
          }
        }
        if (zone.d < -0.5) zone.active = false;
      });

      state.laneLocks.forEach((lock) => {
        if (!lock.active) return;
        lock.d -= state.speed * dt;
        if (lock.d <= 9.2 && lock.d > 6.2 && !lock.warningPlayed) {
          lock.warningPlayed = true;
          state.laneLockWarning = 2.4;
          audio.playLaneLockWarning();
          syncUI();
        }
        if (lock.d <= 5.8 && lock.d > 0.2) {
          state.laneLockLane = lock.lane;
          state.laneLockTimer = 3.8;
        }
        if (lock.d < -0.5) lock.active = false;
      });
    }

    if (state.phase === "running" || state.phase === "cleared") {
      state.obstacles.forEach((item) => {
        if (item.active) {
          item.d -= state.speed * dt;
        }
      });

      const nextObstacle = currentObstacle();
      if (state.phase === "running" && nextObstacle && nextObstacle.active) {
        if (state.tutorialPhase >= 2 && nextObstacle.d <= nextObstacle.cueD && !nextObstacle.cuePlayed) {
          nextObstacle.cuePlayed = true;
          audio.playGateCue();
          audio.playWarningBeep();
          syncUI();
        }
        if (state.tutorialPhase >= 2 && nextObstacle.d <= nextObstacle.revealD) {
          nextObstacle.revealed = true;
        }

        if (nextObstacle.type === "moving"
          && !nextObstacle.barrierWhooshPlayed
          && nextObstacle.d <= OBSTACLE_BARRIER_WHOOSH_D) {
          audio.playBarrierWhoosh();
          nextObstacle.barrierWhooshPlayed = true;
        }

        if (!state.warningBeepPlayed && nextObstacle.d <= OBSTACLE_WARNING_D) {
          audio.playWarningBeep();
          state.warningBeepPlayed = true;
        }

        if (isLevelThree()
          && nextObstacle.d <= 3.2
          && !nextObstacle.finalWarningPlayed) {
          audio.playWarningBeep();
          nextObstacle.finalWarningPlayed = true;
        }

        const passed = nextObstacle.d < D_PLAYER - 0.18;
        const laneCleared = state.targetLane !== nextObstacle.lane
          && (nextObstacle.lane === 0 ? state.lanePos >= 0.45 : state.lanePos <= 0.55);

        if (passed && laneCleared) {
          nextObstacle.active = false;
          state.obstacleIndex++;
          state.completedMoves++;
          state.totalObstaclesCleared++;
          state.score += 100 + Math.round(Math.min(state.speed / FREE_CRUISE_SPEED, 1) * 50);
          state.warningBeepPlayed = false;
          state.passPulse = 1.0;
          state.passLane = state.targetLane;
          audio.playObstacleCleared();

          if (!currentObstacle()) {
            state.phase = "cleared";
            recordPhaseClear();
          }
          syncUI();
        } else if (passed && !laneCleared) {
          nextObstacle.d = OBSTACLE_SAFE_STOP_D;
          state.speed = 0;
          targetSpeed = 0;
          state.phase = "paused_at_obstacle";
          audio.playGentlePause();
          audio.playCrashSound();
          syncUI();
        }
      }

      state.obstacles.forEach((item) => {
        if (item.d < -0.35) {
          item.active = false;
        }
      });
    }

    // Update live engine hum pitch & filter
    const engineRatio = state.boostTimer > 0
      ? Math.min(1.55, state.speed / FREE_CRUISE_SPEED)
      : Math.min(1, state.speed / FREE_CRUISE_SPEED);
    audio.updateEngine(engineRatio, state.laneVel * 0.25);
    audio.updateMusicIntensity(engineRatio);
  }

  // ---------------------------------------------------------------------------
  // Rendering Helpers
  // ---------------------------------------------------------------------------
  function drawBackground() {
    const bg = ctx.createLinearGradient(0, 0, 0, vh);
    if (isLevelThree()) {
      bg.addColorStop(0, "#02051c");
      bg.addColorStop(0.32, "#09164a");
      bg.addColorStop(0.55, "#071127");
      bg.addColorStop(1, "#02040d");
    } else {
      bg.addColorStop(0, "#020713");
      bg.addColorStop(0.32, "#07172d");
      bg.addColorStop(0.55, "#051123");
      bg.addColorStop(1, "#02060f");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, vw, vh);

    // Calm radial cyan horizon glow at the vanishing point
    const glowRadius = Math.max(vw, vh) * 0.42;
    const hGlow = ctx.createRadialGradient(vw * 0.5, horizonY, 2, vw * 0.5, horizonY, glowRadius);
    if (isLevelThree()) {
      hGlow.addColorStop(0, "rgba(255, 145, 38, 0.38)");
      hGlow.addColorStop(0.24, "rgba(45, 209, 166, 0.18)");
      hGlow.addColorStop(0.58, "rgba(24, 92, 72, 0.09)");
    } else {
      hGlow.addColorStop(0, "rgba(155, 105, 255, 0.38)");
      hGlow.addColorStop(0.24, "rgba(92, 52, 205, 0.16)");
      hGlow.addColorStop(0.58, "rgba(24, 16, 76, 0.08)");
    }
    hGlow.addColorStop(1, "rgba(2, 7, 19, 0)");
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, 0, vw, vh);

    const violetGlow = ctx.createRadialGradient(vw * 0.78, horizonY * 1.15, 1, vw * 0.78, horizonY * 1.15, glowRadius * 0.72);
    if (isLevelThree()) {
      violetGlow.addColorStop(0, "rgba(61, 231, 166, 0.22)");
      violetGlow.addColorStop(0.55, "rgba(20, 150, 126, 0.09)");
      violetGlow.addColorStop(1, "rgba(4, 35, 31, 0)");
    } else {
      violetGlow.addColorStop(0, "rgba(188, 95, 255, 0.2)");
      violetGlow.addColorStop(0.55, "rgba(104, 50, 196, 0.08)");
      violetGlow.addColorStop(1, "rgba(34, 12, 82, 0)");
    }
    ctx.fillStyle = violetGlow;
    ctx.fillRect(0, 0, vw, vh);

    if (isLevelThree()) {
      ctx.save();
      cosmicStars.forEach((star) => {
        const flicker = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(state.elapsed * 1.7 + star.phase));
        const x = star.x * vw;
        const y = star.y * horizonY * 1.42;
        ctx.beginPath();
        ctx.arc(x, y, star.size * flicker, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(220, 236, 255, ${(0.42 + flicker * 0.48).toFixed(3)})`;
        ctx.shadowColor = star.phase % 2 > 1 ? "#73dfff" : "#ffc46b";
        ctx.shadowBlur = star.size * 4;
        ctx.fill();
      });
      ctx.restore();
    }
  }

  function drawTunnelArches() {
    const archSpacing = 2.0;
    const count = 11;

    ctx.save();
    if (isLevelThree()) {
      ctx.translate(vw * 0.5, horizonY);
      ctx.rotate(state.tunnelRotation);
      ctx.translate(vw * -0.5, -horizonY);
    }
    for (let i = count; i >= 0; i--) {
      const d = i * archSpacing - state.scrollOffset;
      if (d < 0.05 || d > D_FAR) continue;

      const fade = Math.pow(1 - d / D_FAR, 1.35);
      const bl = project(-1.02, d, 0);
      const br = project(1.02, d, 0);
      const tl = project(-1.08, d, 1.25);
      const tr = project(1.08, d, 1.25);
      const crown = project(0, d, 1.68);

      // Soft outer arch rib
      ctx.beginPath();
      ctx.moveTo(bl.x, bl.y);
      ctx.lineTo(tl.x, tl.y);
      ctx.quadraticCurveTo(crown.x, crown.y, tr.x, tr.y);
      ctx.lineTo(br.x, br.y);

      const archColor = isLevelThree()
        ? (i % 6 === 0 ? "255, 94, 156" : i % 6 === 1 ? "255, 178, 76" : i % 6 === 2 ? "255, 238, 104" : i % 6 === 3 ? "72, 229, 164" : i % 6 === 4 ? "67, 194, 255" : "173, 112, 255")
        : (i % 2 === 0 ? "138, 84, 255" : "196, 102, 255");
      ctx.strokeStyle = `rgba(${archColor}, ${(fade * 0.32).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, bl.scale * 4.5);
      ctx.stroke();

      // Subtle inner bright filament
      ctx.strokeStyle = `rgba(205, 219, 255, ${(fade * 0.22).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.6, bl.scale * 1.4);
      ctx.stroke();
    }

    // Subtle side wall light motes drifting toward viewer
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const p = project(m.side * 1.07, m.d, m.height);
      const fade = (1 - m.d / D_FAR) * 0.45;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.8, p.scale * m.radius * 2.2), 0, Math.PI * 2);
      const moteColor = isLevelThree()
        ? (i % 3 === 0 ? "255, 156, 54" : i % 3 === 1 ? "54, 229, 169" : "54, 196, 208")
        : (i % 2 === 0 ? "0, 234, 255" : "166, 92, 255");
      ctx.fillStyle = `rgba(${moteColor}, ${fade.toFixed(3)})`;
      ctx.shadowColor = `rgba(${moteColor}, 0.8)`;
      ctx.shadowBlur = Math.max(1.5, p.scale * 4);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function drawRoadSurface() {
    const fl = project(-1.0, D_FAR, 0);
    const fr = project(1.0, D_FAR, 0);
    const nr = project(1.0, 0, 0);
    const nl = project(-1.0, 0, 0);

    // Base dark reflective tunnel deck
    const roadGrad = ctx.createLinearGradient(0, horizonY, 0, baseY);
    if (isLevelThree()) {
      roadGrad.addColorStop(0, "rgba(56, 73, 154, 0.44)");
      roadGrad.addColorStop(0.28, "rgba(12, 25, 72, 0.96)");
      roadGrad.addColorStop(1, "rgba(2, 7, 28, 0.98)");
    } else {
      roadGrad.addColorStop(0, "rgba(82, 44, 152, 0.38)");
      roadGrad.addColorStop(0.28, "rgba(15, 12, 44, 0.94)");
      roadGrad.addColorStop(1, "rgba(3, 12, 26, 0.98)");
    }

    ctx.beginPath();
    ctx.moveTo(fl.x, fl.y);
    ctx.lineTo(fr.x, fr.y);
    ctx.lineTo(nr.x, nr.y);
    ctx.lineTo(nl.x, nl.y);
    ctx.closePath();
    ctx.fillStyle = roadGrad;
    ctx.fill();

    drawReflectivePanels();

    const obstacle = currentObstacle();
    if (obstacle && obstacle.active && state.phase !== "cleared") {
      const blockedOuter = obstacle.lane === 0 ? -1 : 1;
      const clearOuter = -blockedOuter;
      const clearFar = project(clearOuter, D_FAR, 0);
      const clearCenterFar = project(0, D_FAR, 0);
      const clearNear = project(clearOuter, 0, 0);
      const clearCenterNear = project(0, 0, 0);

      const clearGrad = ctx.createLinearGradient(0, horizonY, 0, baseY);
      clearGrad.addColorStop(0, "rgba(52, 128, 255, 0.16)");
      clearGrad.addColorStop(0.6, "rgba(52, 128, 255, 0.06)");
      clearGrad.addColorStop(1, "rgba(52, 128, 255, 0.02)");
      ctx.beginPath();
      ctx.moveTo(clearFar.x, clearFar.y);
      ctx.lineTo(clearCenterFar.x, clearCenterFar.y);
      ctx.lineTo(clearCenterNear.x, clearCenterNear.y);
      ctx.lineTo(clearNear.x, clearNear.y);
      ctx.closePath();
      ctx.fillStyle = clearGrad;
      ctx.fill();

      const obstacleDepth = Math.min(D_FAR, obstacle.d + 0.1);
      const blockedFar = project(blockedOuter, obstacleDepth, 0);
      const blockedCenterFar = project(0, obstacleDepth, 0);
      const blockedCenterNear = project(0, 0, 0);
      const blockedNear = project(blockedOuter, 0, 0);
      const warnAlpha = state.phase === "paused_at_obstacle" ? 0.12 + state.warnPulse * 0.08 : 0.06;
      ctx.beginPath();
      ctx.moveTo(blockedFar.x, blockedFar.y);
      ctx.lineTo(blockedCenterFar.x, blockedCenterFar.y);
      ctx.lineTo(blockedCenterNear.x, blockedCenterNear.y);
      ctx.lineTo(blockedNear.x, blockedNear.y);
      ctx.closePath();
      const warningGrad = ctx.createLinearGradient(0, blockedFar.y, 0, baseY);
      warningGrad.addColorStop(0, `rgba(255, 58, 205, ${warnAlpha.toFixed(3)})`);
      warningGrad.addColorStop(1, "rgba(255, 58, 205, 0.0)");
      ctx.fillStyle = warningGrad;
      ctx.fill();
    }

    // Pass celebration glow pulse in the right lane
    if (state.passPulse > 0) {
      const outer = state.passLane === 0 ? -1 : 1;
      const fc = project(outer, D_FAR, 0);
      const nc = project(outer, 0, 0);
      const farCenter = project(0, D_FAR, 0);
      const nearCenter = project(0, 0, 0);
      ctx.beginPath();
      ctx.moveTo(fc.x, fc.y);
      ctx.lineTo(farCenter.x, farCenter.y);
      ctx.lineTo(nearCenter.x, nearCenter.y);
      ctx.lineTo(nc.x, nc.y);
      ctx.closePath();
      ctx.fillStyle = `rgba(95, 160, 255, ${(state.passPulse * 0.18).toFixed(3)})`;
      ctx.fill();
    }

    // Subtle horizontal distance lines scrolling toward camera
    const gridSpacing = 1.0;
    for (let i = 0; i <= 18; i++) {
      const d = i * gridSpacing - (state.scrollOffset % gridSpacing);
      if (d < 0.05 || d > D_FAR) continue;
      const pL = project(-1.0, d, 0);
      const pR = project(1.0, d, 0);
      const alpha = Math.pow(1 - d / D_FAR, 1.5) * 0.14;
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      const gridColor = isLevelThree()
        ? (i % 6 === 0 ? "255, 94, 156" : i % 6 === 1 ? "255, 178, 76" : i % 6 === 2 ? "255, 238, 104" : i % 6 === 3 ? "72, 229, 164" : i % 6 === 4 ? "67, 194, 255" : "173, 112, 255")
        : (i % 2 === 0 ? "0, 234, 255" : "150, 85, 255");
      ctx.strokeStyle = `rgba(${gridColor}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.75, pL.scale * 1.4);
      ctx.stroke();
    }

    if (obstacle && obstacle.active && state.phase !== "cleared") {
      drawClearLaneChevrons(1 - obstacle.lane);
    }

    // Crisp glowing outer borders + bold center lane divider
    if (isLevelThree()) {
      drawGlowingRail(-1.0, 5.2, "rgba(54, 229, 169, 0.98)", "#baffdd");
      drawGlowingRail(1.0, 5.2, "rgba(54, 196, 208, 0.98)", "#ffb44f");
      drawRainbowRail(-1.0);
      drawRainbowRail(1.0);
    } else {
      drawGlowingRail(-1.0, 5.2, "rgba(0, 234, 255, 0.98)", "#e0feff");
      drawGlowingRail(1.0, 5.2, "rgba(0, 234, 255, 0.98)", "#e0feff");
    }
    drawCenterDivider();
  }

  function drawReflectivePanels() {
    ctx.save();
    for (let i = 0; i < 11; i++) {
      const nearD = i * 2.0 - state.scrollOffset;
      const farD = nearD + 1.18;
      if (farD < 0.05 || nearD > D_FAR) continue;

      const panelNear = Math.max(0.05, nearD);
      const panelFar = Math.min(D_FAR, farD);
      const fade = Math.pow(1 - panelNear / D_FAR, 1.2);
      const pulse = isLevelThree()
        ? 0.72 + 0.28 * Math.sin(state.elapsed * 2.4 + i * 0.9)
        : 1;

      [-1, 1].forEach((side) => {
        const leftX = side < 0 ? -0.94 : 0.06;
        const rightX = side < 0 ? -0.06 : 0.94;
        const farLeft = project(leftX, panelFar, 0.018);
        const farRight = project(rightX, panelFar, 0.018);
        const nearRight = project(rightX, panelNear, 0.018);
        const nearLeft = project(leftX, panelNear, 0.018);

        ctx.beginPath();
        ctx.moveTo(farLeft.x, farLeft.y);
        ctx.lineTo(farRight.x, farRight.y);
        ctx.lineTo(nearRight.x, nearRight.y);
        ctx.lineTo(nearLeft.x, nearLeft.y);
        ctx.closePath();
        const panelGrad = ctx.createLinearGradient(farLeft.x, farLeft.y, nearRight.x, nearRight.y);
        if (isLevelThree()) {
          panelGrad.addColorStop(0, `rgba(34, 166, 123, ${(fade * 0.24 * pulse).toFixed(3)})`);
          panelGrad.addColorStop(0.48, `rgba(54, 229, 169, ${(fade * 0.18 * pulse).toFixed(3)})`);
          panelGrad.addColorStop(0.52, `rgba(255, 188, 74, ${(fade * 0.16 * pulse).toFixed(3)})`);
          panelGrad.addColorStop(1, `rgba(54, 196, 208, ${(fade * 0.22 * pulse).toFixed(3)})`);
        } else {
          panelGrad.addColorStop(0, `rgba(24, 56, 142, ${(fade * 0.2).toFixed(3)})`);
          panelGrad.addColorStop(0.48, `rgba(32, 119, 211, ${(fade * 0.16).toFixed(3)})`);
          panelGrad.addColorStop(0.52, `rgba(194, 247, 255, ${(fade * 0.13).toFixed(3)})`);
          panelGrad.addColorStop(1, `rgba(31, 29, 104, ${(fade * 0.17).toFixed(3)})`);
        }
        ctx.fillStyle = panelGrad;
        ctx.fill();
        ctx.strokeStyle = isLevelThree()
          ? `rgba(54, 229, 169, ${(fade * 0.28 * pulse).toFixed(3)})`
          : `rgba(75, 175, 255, ${(fade * 0.22).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, panelNear < 2 ? 1 : 0.7);
        ctx.stroke();

        const reflectionStart = project(leftX + (rightX - leftX) * 0.18, panelNear + 0.22, 0.022);
        const reflectionEnd = project(leftX + (rightX - leftX) * 0.82, panelNear + 0.22, 0.022);
        ctx.beginPath();
        ctx.moveTo(reflectionStart.x, reflectionStart.y);
        ctx.lineTo(reflectionEnd.x, reflectionEnd.y);
        ctx.strokeStyle = isLevelThree()
          ? `rgba(255, 156, 54, ${(fade * 0.34 * pulse).toFixed(3)})`
          : `rgba(0, 220, 255, ${(fade * 0.26).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.7, reflectionStart.scale * 1.7);
        ctx.stroke();

        if (isLevelThree()) {
          const cx = (farLeft.x + farRight.x + nearRight.x + nearLeft.x) * 0.25;
          const cy = (farLeft.y + farRight.y + nearRight.y + nearLeft.y) * 0.25;
          const rx = Math.abs(nearRight.x - nearLeft.x) * 0.22;
          const ry = Math.abs(nearLeft.y - farLeft.y) * 0.38;
          const holo = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
          holo.addColorStop(0, `rgba(255, 94, 156, ${(fade * 0.32 * pulse).toFixed(3)})`);
          holo.addColorStop(0.25, `rgba(255, 178, 76, ${(fade * 0.32 * pulse).toFixed(3)})`);
          holo.addColorStop(0.5, `rgba(72, 229, 164, ${(fade * 0.32 * pulse).toFixed(3)})`);
          holo.addColorStop(0.75, `rgba(67, 194, 255, ${(fade * 0.32 * pulse).toFixed(3)})`);
          holo.addColorStop(1, `rgba(173, 112, 255, ${(fade * 0.32 * pulse).toFixed(3)})`);
          ctx.beginPath();
          ctx.moveTo(cx, cy - ry);
          ctx.lineTo(cx + rx, cy);
          ctx.lineTo(cx, cy + ry);
          ctx.lineTo(cx - rx, cy);
          ctx.closePath();
          ctx.strokeStyle = holo;
          ctx.lineWidth = Math.max(0.5, panelNear < 2 ? 1.2 : 0.7);
          ctx.stroke();
        }
      });
    }
    ctx.restore();
  }

  function drawSpeedStreaks() {
    const speedRatio = Math.min(1, state.speed / FREE_CRUISE_SPEED);
    const streakAlpha = 0.12 + speedRatio * 0.2;
    const streakLength = 0.22 + speedRatio * 0.52;

    ctx.save();
    speedStreaks.forEach((streak, i) => {
      const near = project(streak.laneX, streak.d, 0.025);
      const far = project(streak.laneX, Math.min(D_FAR, streak.d + streakLength), 0.025);
      const color = isLevelThree()
        ? (i % 3 === 0 ? "255, 156, 54" : i % 3 === 1 ? "54, 229, 169" : "54, 196, 208")
        : (i % 3 === 0 ? "150, 85, 255" : "0, 234, 255");

      ctx.beginPath();
      ctx.moveTo(near.x, near.y);
      ctx.lineTo(far.x, far.y);
      ctx.strokeStyle = `rgba(${color}, ${streakAlpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, near.scale * (1.2 + speedRatio * 1.8));
      ctx.shadowColor = `rgba(${color}, 0.65)`;
      ctx.shadowBlur = near.scale * 5;
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawGlowingRail(laneX, nearHalfWidth, glowColor, coreColor) {
    const pFar = project(laneX, D_FAR, 0);
    const pNear = project(laneX, 0, 0);

    const drawTaperedBand = (halfW, color, alpha) => {
      const fW = Math.max(0.4, halfW * pFar.scale * 0.7);
      const nW = Math.max(0.8, halfW);
      ctx.beginPath();
      ctx.moveTo(pFar.x - fW, pFar.y);
      ctx.lineTo(pFar.x + fW, pFar.y);
      ctx.lineTo(pNear.x + nW, pNear.y);
      ctx.lineTo(pNear.x - nW, pNear.y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.fill();
    };

    ctx.save();
    drawTaperedBand(nearHalfWidth * 3.1, glowColor, 0.14);
    drawTaperedBand(nearHalfWidth * 1.5, glowColor, 0.44);
    drawTaperedBand(nearHalfWidth * 0.48, coreColor, 0.96);
    ctx.restore();
  }

  function drawLaneLockBarrier(lock) {
    if (!isLevelThree() || !lock.active || lock.d < 0.05 || lock.d > D_FAR) return;
    const laneX = lock.lane === 0 ? -0.5 : 0.5;
    const left = project(laneX - 0.42, lock.d, 0);
    const right = project(laneX + 0.42, lock.d, 0);
    const topLeft = project(laneX - 0.42, lock.d, 1.25);
    const topRight = project(laneX + 0.42, lock.d, 1.25);
    const crown = project(laneX, lock.d, 1.48);
    const pulse = 0.72 + 0.28 * Math.sin(state.elapsed * 6.2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(topLeft.x, topLeft.y);
    ctx.quadraticCurveTo(crown.x, crown.y, topRight.x, topRight.y);
    ctx.lineTo(right.x, right.y);
    const gradient = ctx.createLinearGradient(left.x, left.y, right.x, right.y);
    gradient.addColorStop(0, "#ff6bc3");
    gradient.addColorStop(0.2, "#ffb44f");
    gradient.addColorStop(0.38, "#ffe76b");
    gradient.addColorStop(0.56, "#54e59c");
    gradient.addColorStop(0.74, "#43c8ff");
    gradient.addColorStop(1, "#9d7cff");
    ctx.strokeStyle = gradient;
    ctx.lineWidth = Math.max(2, left.scale * 6 * pulse);
    ctx.shadowColor = "#73baff";
    ctx.shadowBlur = Math.max(10, left.scale * 18);
    ctx.stroke();

    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 18; i++) {
      const phase = (state.elapsed * 1.5 + i / 18) % 1;
      const trail = project(
        laneX + Math.sin(i * 2.1 + state.elapsed * 2.3) * 0.34,
        lock.d - 0.18 - phase * 0.7,
        0.18 + phase * 1.05
      );
      const radius = Math.max(0.8, trail.scale * (1.4 + (i % 3)));
      ctx.beginPath();
      ctx.arc(trail.x, trail.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = i % 3 === 0 ? "rgba(255, 255, 255, 0.9)" : i % 3 === 1 ? "rgba(255, 180, 79, 0.82)" : "rgba(67, 194, 255, 0.82)";
      ctx.shadowColor = i % 3 === 1 ? "#ffb44f" : "#43c8ff";
      ctx.shadowBlur = radius * 3;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawRainbowRail(laneX) {
    if (!isLevelThree()) return;
    const far = project(laneX, D_FAR, 0);
    const near = project(laneX, 0, 0);
    const gradient = ctx.createLinearGradient(near.x, near.y, far.x, far.y);
    gradient.addColorStop(0, "#ff6bc3");
    gradient.addColorStop(0.16, "#ffb44f");
    gradient.addColorStop(0.34, "#ffe76b");
    gradient.addColorStop(0.52, "#54e59c");
    gradient.addColorStop(0.72, "#43c8ff");
    gradient.addColorStop(0.88, "#9d7cff");
    gradient.addColorStop(1, "#ffffff");

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(far.x, far.y);
    ctx.lineTo(near.x, near.y);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = Math.max(1.8, near.scale * 3.2);
    ctx.shadowColor = "#73baff";
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.restore();
  }

  function drawCenterDivider() {
    // Twin subtle guide strips + bright luminous dashed center rail clearly separating left & right lanes
    const pFar = project(0, D_FAR, 0);
    const pNear = project(0, 0, 0);

    ctx.save();
    // Soft continuous glow spine
    ctx.beginPath();
    ctx.moveTo(pFar.x, pFar.y);
    ctx.lineTo(pNear.x, pNear.y);
    ctx.strokeStyle = isLevelThree() ? "rgba(255, 156, 54, 0.28)" : "rgba(150, 85, 255, 0.24)";
    ctx.lineWidth = 10;
    ctx.stroke();

    // Dashed bright luminous segments moving calmly toward player
    const segPeriod = 2.0;
    for (let i = 0; i <= 10; i++) {
      const dStart = i * segPeriod - state.scrollOffset;
      const dEnd = dStart + 1.05;
      if (dEnd < 0.05 || dStart > D_FAR) continue;

      const s = Math.max(0.02, dStart);
      const e = Math.min(D_FAR, dEnd);
      const p1 = project(0, s, 0);
      const p2 = project(0, e, 0);
      const fade = Math.pow(1 - s / D_FAR, 1.05);

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = isLevelThree()
        ? `rgba(54, 229, 169, ${(fade * 0.88).toFixed(3)})`
        : `rgba(0, 234, 255, ${(fade * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, p1.scale * 7.5);
      ctx.lineCap = "round";
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = `rgba(220, 252, 255, ${(fade * 0.96).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, p1.scale * 3.0);
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawClearLaneChevrons(lane) {
    // Three gentle forward chevrons in the currently clear lane
    const phase = (state.elapsed * 0.9) % 1.0;
    const baseDepths = [1.8, 3.8, 5.8];
    const laneX = lane === 0 ? -0.5 : 0.5;

    ctx.save();
    for (let i = 0; i < baseDepths.length; i++) {
      const d = baseDepths[i] - phase * 0.5;
      const pulse = 0.22 + 0.22 * Math.sin(state.elapsed * 3.2 - i * 1.1);
      const c = project(laneX, d, 0.01);
      const tip = project(laneX, d + 0.42, 0.01);
      const w = 0.16;
      const left = project(laneX - w, d - 0.05, 0.01);
      const right = project(laneX + w, d - 0.05, 0.01);

      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.lineTo(right.x, right.y);
      ctx.strokeStyle = isLevelThree()
        ? `rgba(54, 229, 169, ${(pulse * (1 - d / 10)).toFixed(3)})`
        : `rgba(0, 234, 255, ${(pulse * (1 - d / 10)).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, c.scale * 5.0);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    ctx.restore();
  }

  function obstacleSway(obstacle) {
    return obstacle.type === "moving"
      ? Math.sin(state.elapsed * 0.65 + obstacle.d * 0.2) * 0.08
      : 0;
  }

  function drawGate(obstacle) {
    const d = obstacle.d;
    if (d < -0.15 || d > D_FAR) return;

    const laneCenter = obstacle.lane === 0 ? -0.5 : 0.5;
    const sway = obstacleSway(obstacle);
    const leftX = laneCenter - 0.4 + sway;
    const rightX = laneCenter + 0.4 + sway;
    const alpha = d < 0.2 ? Math.max(0, (d + 0.15) / 0.35) : 1;
    const bottomLeft = project(leftX, d, 0);
    const bottomRight = project(rightX, d, 0);
    const topLeft = project(leftX, d, 1.52);
    const topRight = project(rightX, d, 1.52);
    const crown = project(laneCenter + sway, d, 1.72);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(bottomLeft.x, bottomLeft.y);
    ctx.lineTo(topLeft.x, topLeft.y);
    ctx.quadraticCurveTo(crown.x, crown.y, topRight.x, topRight.y);
    ctx.lineTo(bottomRight.x, bottomRight.y);
    ctx.strokeStyle = obstacle.type === "gate"
      ? (isLevelThree() ? "rgba(54, 229, 169, 0.98)" : "rgba(255, 57, 220, 0.98)")
      : (isLevelThree() ? "rgba(255, 156, 54, 0.98)" : "rgba(0, 234, 255, 0.98)");
    ctx.lineWidth = Math.max(1.5, bottomLeft.scale * 4.2);
    ctx.shadowColor = obstacle.type === "gate"
      ? (isLevelThree() ? "rgba(54, 229, 169, 0.92)" : "rgba(255, 57, 220, 0.92)")
      : (isLevelThree() ? "rgba(255, 156, 54, 0.92)" : "rgba(0, 234, 255, 0.92)");
    ctx.shadowBlur = Math.max(8, bottomLeft.scale * 18);
    ctx.stroke();

    const leftReflectBottom = project(leftX + 0.035, d, 0.03);
    const leftReflectTop = project(leftX + 0.035, d, 1.46);
    const rightReflectBottom = project(rightX - 0.035, d, 0.03);
    const rightReflectTop = project(rightX - 0.035, d, 1.46);
    ctx.beginPath();
    ctx.moveTo(leftReflectBottom.x, leftReflectBottom.y);
    ctx.lineTo(leftReflectTop.x, leftReflectTop.y);
    ctx.moveTo(rightReflectBottom.x, rightReflectBottom.y);
    ctx.lineTo(rightReflectTop.x, rightReflectTop.y);
    ctx.strokeStyle = isLevelThree() ? "rgba(54, 196, 208, 0.92)" : "rgba(70, 166, 255, 0.9)";
    ctx.lineWidth = Math.max(0.8, bottomLeft.scale * 1.8);
    ctx.shadowColor = isLevelThree() ? "rgba(54, 196, 208, 0.85)" : "rgba(70, 166, 255, 0.85)";
    ctx.shadowBlur = Math.max(3, bottomLeft.scale * 9);
    ctx.stroke();

    if (obstacle.type === "gate") {
      const particleCount = 8;
      for (let i = 0; i < particleCount; i++) {
        const phase = (state.elapsed * 0.9 + i / particleCount) % 1;
        const side = i % 2 === 0 ? 1 : -1;
        const particleX = laneCenter + sway + side * (0.38 - phase * 0.76);
        const particleY = phase;
        const particle = project(particleX, d - 0.02, 0.18 + particleY * 1.28);
        const radius = Math.max(1.2, particle.scale * (2.2 + phase * 1.8));
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = isLevelThree()
          ? (i % 3 === 0 ? "rgba(255, 156, 54, 0.95)" : i % 3 === 1 ? "rgba(54, 229, 169, 0.95)" : "rgba(54, 196, 208, 0.95)")
          : (i % 3 === 0 ? "rgba(255, 92, 230, 0.95)" : "rgba(74, 190, 255, 0.9)");
        ctx.shadowColor = isLevelThree()
          ? (i % 3 === 0 ? "#ff9c36" : i % 3 === 1 ? "#36e5a9" : "#36c4d0")
          : (i % 3 === 0 ? "#ff45d9" : "#49bcff");
        ctx.shadowBlur = radius * 3.5;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawBoostZone(zone) {
    if (!zone.active || zone.d < 0.05 || zone.d > D_FAR) return;

    const laneX = zone.lane === 0 ? -0.5 : 0.5;
    const center = project(laneX, zone.d, 0.035);
    const left = project(laneX - 0.38, zone.d, 0.035);
    const right = project(laneX + 0.38, zone.d, 0.035);
    const width = Math.max(18, right.x - left.x);
    const pulse = 0.72 + 0.28 * Math.sin(state.elapsed * 5.5);

    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.scale(1, 0.28);
    ctx.beginPath();
    ctx.arc(0, 0, width * 0.55 * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(54, 229, 169, ${(0.9 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(2, center.scale * 6);
    ctx.shadowColor = "#36e5a9";
    ctx.shadowBlur = Math.max(12, width);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, width * 0.32 * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 156, 54, ${(0.95 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.5, center.scale * 3);
    ctx.shadowColor = "#ff9c36";
    ctx.shadowBlur = Math.max(8, width * 0.7);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 10; i++) {
      const angle = i * 1.7 + state.elapsed * 2.2;
      const spark = project(
        laneX + Math.cos(angle) * (0.24 + (i % 3) * 0.07),
        zone.d + Math.sin(angle) * 0.12,
        0.08 + (i % 4) * 0.04
      );
      const radius = Math.max(1, spark.scale * (1.8 + (i % 3)));
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255, 156, 54, 0.92)" : "rgba(54, 196, 208, 0.82)";
      ctx.shadowColor = i % 2 === 0 ? "#ff9c36" : "#36c4d0";
      ctx.shadowBlur = radius * 3;
      ctx.fill();
    }

    const trailStart = project(laneX, zone.d + 0.8, 0.02);
    const trailEnd = project(laneX, zone.d - 0.35, 0.02);
    ctx.beginPath();
    ctx.moveTo(trailStart.x, trailStart.y);
    ctx.lineTo(trailEnd.x, trailEnd.y);
    ctx.strokeStyle = `rgba(54, 196, 208, ${(0.42 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(2, center.scale * 5);
    ctx.shadowColor = "#36c4d0";
    ctx.shadowBlur = Math.max(10, width);
    ctx.stroke();
    ctx.restore();
  }

  function drawIlluminatedWarningGate(obstacle) {
    if (!isLevelThree() || obstacle.revealed || !obstacle.cuePlayed) return;

    const laneCenter = obstacle.lane === 0 ? -0.5 : 0.5;
    const d = Math.max(0.35, obstacle.d);
    const pulse = 0.72 + 0.28 * Math.sin(state.elapsed * 5.2);
    const left = project(laneCenter - 0.42, d, 0.04);
    const right = project(laneCenter + 0.42, d, 0.04);
    const ringFar = project(laneCenter, d + 0.18, 0.04);
    const ringNear = project(laneCenter, d - 0.05, 0.04);
    const radiusX = Math.max(12, (right.x - left.x) * 0.55);
    const radiusY = Math.max(5, ringNear.scale * 18);

    ctx.save();
    ctx.translate(ringNear.x, ringNear.y);
    ctx.scale(1, 0.34);
    ctx.beginPath();
    ctx.arc(0, 0, radiusX * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(54, 229, 169, ${0.72 * pulse})`;
    ctx.lineWidth = Math.max(2, ringNear.scale * 5);
    ctx.shadowColor = "#36e5a9";
    ctx.shadowBlur = Math.max(10, radiusX);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, radiusX * 0.72 * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(54, 196, 208, ${0.88 * pulse})`;
    ctx.lineWidth = Math.max(1.2, ringNear.scale * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 14; i++) {
      const angle = i * 2.399 + state.elapsed * 1.8;
      const spread = 0.32 + (i % 4) * 0.07;
      const spark = project(
        laneCenter + Math.cos(angle) * spread,
        d + Math.sin(angle) * 0.18,
        0.12 + (i % 5) * 0.05
      );
      const sparkSize = Math.max(1, spark.scale * (2.2 + (i % 3)));
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, sparkSize, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255, 156, 54, 0.9)" : "rgba(54, 196, 208, 0.72)";
      ctx.shadowColor = i % 2 === 0 ? "#ff9c36" : "#36c4d0";
      ctx.shadowBlur = sparkSize * 3;
      ctx.fill();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(ringFar.x, ringFar.y);
    ctx.lineTo(right.x, right.y);
    ctx.strokeStyle = `rgba(54, 196, 208, ${0.55 * pulse})`;
    ctx.lineWidth = Math.max(1, ringNear.scale * 2);
    ctx.shadowColor = "#36c4d0";
    ctx.shadowBlur = Math.max(5, ringNear.scale * 8);
    ctx.stroke();
  }

  function drawObstaclePreview(obstacle) {
    if (isLevelThree() && !obstacle.revealed) return;
    const previewD = Math.min(D_FAR, obstacle.d + 2.8);
    const laneCenter = obstacle.lane === 0 ? -0.5 : 0.5;
    const preview = project(laneCenter + obstacleSway(obstacle), previewD, 1.08);
    const size = Math.max(7, preview.scale * 30);
    const pulse = 0.65 + 0.35 * Math.sin(state.elapsed * 3.2 + obstacle.d);
    const accent = isLevelThree()
      ? (obstacle.type === "moving" ? "255, 156, 54" : obstacle.type === "gate" ? "54, 229, 169" : "54, 196, 208")
      : (obstacle.type === "moving" ? "0, 234, 255" : obstacle.type === "gate" ? "255, 70, 215" : "160, 104, 255");

    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.arc(preview.x, preview.y, size * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(5, 14, 40, 0.82)";
    ctx.fill();
    ctx.strokeStyle = `rgba(${accent}, 0.9)`;
    ctx.lineWidth = Math.max(1, preview.scale * 3);
    ctx.shadowColor = `rgba(${accent}, 0.9)`;
    ctx.shadowBlur = size;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.beginPath();
    if (obstacle.type === "moving") {
      ctx.moveTo(preview.x - size * 0.38, preview.y);
      ctx.lineTo(preview.x + size * 0.38, preview.y);
      ctx.moveTo(preview.x - size * 0.38, preview.y);
      ctx.lineTo(preview.x - size * 0.18, preview.y - size * 0.18);
      ctx.moveTo(preview.x - size * 0.38, preview.y);
      ctx.lineTo(preview.x - size * 0.18, preview.y + size * 0.18);
      ctx.moveTo(preview.x + size * 0.38, preview.y);
      ctx.lineTo(preview.x + size * 0.18, preview.y - size * 0.18);
      ctx.moveTo(preview.x + size * 0.38, preview.y);
      ctx.lineTo(preview.x + size * 0.18, preview.y + size * 0.18);
    } else if (obstacle.type === "gate") {
      ctx.arc(preview.x, preview.y, size * 0.28, Math.PI * 1.08, Math.PI * 1.92);
      ctx.moveTo(preview.x - size * 0.28, preview.y);
      ctx.lineTo(preview.x + size * 0.28, preview.y);
      ctx.moveTo(preview.x, preview.y - size * 0.28);
      ctx.lineTo(preview.x, preview.y + size * 0.28);
    } else {
      ctx.rect(preview.x - size * 0.24, preview.y - size * 0.25, size * 0.48, size * 0.5);
      ctx.moveTo(preview.x, preview.y - size * 0.25);
      ctx.lineTo(preview.x, preview.y + size * 0.25);
    }
    ctx.strokeStyle = `rgba(${accent}, 1)`;
    ctx.lineWidth = Math.max(1, preview.scale * 2.4);
    ctx.stroke();
    ctx.restore();
  }

  function drawObstacle(obstacle) {
    const d = obstacle.d;
    if (d < -0.15 || d > D_FAR) return;

    const laneOffset = obstacle.lane === 0 ? 0 : 1;
    const laneSway = obstacleSway(obstacle);
    const xL = -0.87 + laneOffset + laneSway;
    const xR = -0.13 + laneOffset + laneSway;
    const height = 0.72;
    const thickness = 0.48;

    const frontBL = project(xL, d, 0);
    const frontBR = project(xR, d, 0);
    const frontTL = project(xL, d, height);
    const frontTR = project(xR, d, height);

    const backBL = project(xL, d + thickness, 0);
    const backBR = project(xR, d + thickness, 0);
    const backTL = project(xL, d + thickness, height);
    const backTR = project(xR, d + thickness, height);

    const alpha = d < 0.2 ? Math.max(0, (d + 0.15) / 0.35) : 1;
    const accent = isLevelThree() ? "54, 229, 169" : "0, 234, 255";
    const alternateAccent = isLevelThree() ? "255, 156, 54" : "150, 85, 255";
    const pulse = state.phase === "paused_at_obstacle" && obstacle === currentObstacle()
      ? 0.7 + 0.3 * Math.sin(state.elapsed * 5.5)
      : 0.65 + 0.2 * Math.sin(state.elapsed * 2.8);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Ground contact shadow and cool neon floor reflection
    const shadowGrad = ctx.createRadialGradient(
      (frontBL.x + frontBR.x) * 0.5,
      frontBL.y,
      4,
      (frontBL.x + frontBR.x) * 0.5,
      frontBL.y,
      (frontBR.x - frontBL.x) * 0.85
    );
    shadowGrad.addColorStop(0, `rgba(${accent}, ${(0.36 * pulse).toFixed(3)})`);
    shadowGrad.addColorStop(0.55, "rgba(0, 0, 0, 0.55)");
    shadowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.ellipse(
      (frontBL.x + frontBR.x) * 0.5,
      frontBL.y + frontBL.scale * 10,
      (frontBR.x - frontBL.x) * 0.82,
      Math.max(5, frontBL.scale * 22),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Right side visible face (perspective shows inner side facing center divider!)
    ctx.beginPath();
    ctx.moveTo(frontBR.x, frontBR.y);
    ctx.lineTo(backBR.x, backBR.y);
    ctx.lineTo(backTR.x, backTR.y);
    ctx.lineTo(frontTR.x, frontTR.y);
    ctx.closePath();
    ctx.fillStyle = "#171a3d";
    ctx.fill();
    ctx.strokeStyle = `rgba(${accent}, 0.55)`;
    ctx.lineWidth = Math.max(1, frontBL.scale * 2.2);
    ctx.stroke();

    // Top beveled face
    ctx.beginPath();
    ctx.moveTo(frontTL.x, frontTL.y);
    ctx.lineTo(frontTR.x, frontTR.y);
    ctx.lineTo(backTR.x, backTR.y);
    ctx.lineTo(backTL.x, backTL.y);
    ctx.closePath();
    const topGrad = ctx.createLinearGradient(frontTL.x, frontTL.y, backTL.x, backTL.y);
    topGrad.addColorStop(0, "#302b67");
    topGrad.addColorStop(1, "#11172c");
    ctx.fillStyle = topGrad;
    ctx.fill();
    ctx.strokeStyle = `rgba(${alternateAccent}, ${(0.7 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, frontBL.scale * 2.4);
    ctx.stroke();

    // Main front monolithic face
    const frontW = frontBR.x - frontBL.x;
    const frontH = frontBL.y - frontTL.y;

    ctx.beginPath();
    ctx.moveTo(frontBL.x, frontBL.y);
    ctx.lineTo(frontBR.x, frontBR.y);
    ctx.lineTo(frontTR.x, frontTR.y);
    ctx.lineTo(frontTL.x, frontTL.y);
    ctx.closePath();
    const faceGrad = ctx.createLinearGradient(0, frontTL.y, 0, frontBL.y);
    faceGrad.addColorStop(0, "#20395d");
    faceGrad.addColorStop(0.55, "#191b3e");
    faceGrad.addColorStop(1, "#0b1024");
    ctx.fillStyle = faceGrad;
    ctx.fill();

    // Crisp diagonal hazard stripes clipped to the front panel
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      frontTL.x + frontW * 0.08,
      frontTL.y + frontH * 0.22,
      frontW * 0.84,
      frontH * 0.56
    );
    ctx.clip();

    ctx.fillStyle = `rgba(${accent}, 0.12)`;
    ctx.fillRect(frontTL.x, frontTL.y, frontW, frontH);

    const stripeCount = 6;
    const stripeW = frontW / (stripeCount * 1.45);
    for (let i = -2; i < stripeCount + 3; i++) {
      ctx.fillStyle = `rgba(${i % 2 === 0 ? accent : alternateAccent}, ${(0.64 * pulse).toFixed(3)})`;
      const sx = frontTL.x + i * stripeW * 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, frontBL.y);
      ctx.lineTo(sx + stripeW * 0.72, frontBL.y);
      ctx.lineTo(sx + stripeW * 0.72 + frontH * 0.38, frontTL.y);
      ctx.lineTo(sx + frontH * 0.38, frontTL.y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Glowing blue-magenta neon frame around the reflective front face
    ctx.beginPath();
    ctx.rect(frontTL.x, frontTL.y, frontW, frontH);
    ctx.shadowColor = `rgba(${accent}, 0.9)`;
    ctx.shadowBlur = Math.max(8, frontBL.scale * 22);
    ctx.strokeStyle = `rgba(${accent}, ${(0.95 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.8, frontBL.scale * 5.0);
    ctx.stroke();

    // Inner bright blue-magenta core rim
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(${alternateAccent}, 0.85)`;
    ctx.lineWidth = Math.max(0.8, frontBL.scale * 1.8);
    ctx.stroke();

    // Top bright warning bar
    ctx.fillStyle = `rgba(${alternateAccent}, ${(0.92 * pulse).toFixed(3)})`;
    ctx.shadowColor = `rgba(${alternateAccent}, 0.95)`;
    ctx.shadowBlur = Math.max(6, frontBL.scale * 14);
    ctx.fillRect(frontTL.x + frontW * 0.14, frontTL.y + frontH * 0.08, frontW * 0.72, Math.max(2, frontH * 0.075));

    if (isLevelThree()) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 12; i++) {
        const phase = (state.elapsed * 0.9 + i * 0.173) % 1;
        const sparkX = frontTL.x + frontW * (0.08 + ((i * 37) % 84) / 100);
        const sparkY = frontTL.y + frontH * (0.18 + phase * 0.64);
        const sparkSize = Math.max(0.8, frontBL.scale * (1.2 + (i % 3)));
        ctx.beginPath();
        ctx.arc(sparkX, sparkY, sparkSize, 0, Math.PI * 2);
        const sparkColor = i % 3 === 0 ? "#ffb44f" : i % 3 === 1 ? "#54e59c" : "#43c8ff";
        ctx.fillStyle = i % 3 === 0 ? "rgba(255,180,79,0.9)" : i % 3 === 1 ? "rgba(84,229,156,0.86)" : "rgba(67,200,255,0.86)";
        ctx.shadowColor = sparkColor;
        ctx.shadowBlur = sparkSize * 3.5;
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  function drawGateAndBarrier(obstacle) {
    if (obstacle.type === "moving" || obstacle.type === "gate") {
      drawGate(obstacle);
    }
    if (obstacle.type !== "gate") {
      drawObstacle(obstacle);
    }
  }

  function drawPlayerVehicle() {
    // Lane center X: left lane = -0.5, right lane = +0.5
    const laneX = -0.5 + state.lanePos;
    const hoverBob = prefersReducedMotion ? 0 : Math.sin(state.elapsed * 3.8) * 0.016;
    const center = project(laneX, D_PLAYER, 0.08 + hoverBob);
    const ground = project(laneX, D_PLAYER, 0.0);

    const w = Math.max(58, Math.min(130, trackHalfWidth * 0.44 * center.scale));
    const h = w * 0.52;

    ctx.save();

    // 1) Grounded cyan underglow + dark contact shadow
    const underGrad = ctx.createRadialGradient(ground.x, ground.y, 4, ground.x, ground.y, w * 0.95);
    underGrad.addColorStop(0, "rgba(0, 240, 255, 0.55)");
    underGrad.addColorStop(0.45, "rgba(0, 200, 255, 0.2)");
    underGrad.addColorStop(1, "rgba(0, 180, 255, 0)");
    ctx.fillStyle = underGrad;
    ctx.beginPath();
    ctx.ellipse(ground.x, ground.y + 4, w * 0.92, h * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle lateral energy trail when switching lanes
    if (state.switchFlash > 0.02) {
      const trailLen = w * 1.45 * state.switchFlash * -state.switchDir;
      const tGrad = ctx.createLinearGradient(center.x, center.y, center.x + trailLen, center.y);
      tGrad.addColorStop(0, `rgba(0, 245, 255, ${(state.switchFlash * 0.45).toFixed(3)})`);
      tGrad.addColorStop(1, "rgba(0, 245, 255, 0)");
      ctx.fillStyle = tGrad;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y - h * 0.12);
      ctx.lineTo(center.x + trailLen, center.y - h * 0.02);
      ctx.lineTo(center.x + trailLen, center.y + h * 0.24);
      ctx.lineTo(center.x, center.y + h * 0.28);
      ctx.closePath();
      ctx.fill();
    }

    if (state.boostFlash > 0.02 || state.boostTimer > 0) {
      const boostAlpha = state.boostFlash > 0 ? state.boostFlash : 0.18 + state.boostTimer * 0.12;
      [-w * 0.24, w * 0.24].forEach((tx) => {
        const trailGrad = ctx.createLinearGradient(tx, h * 0.28, tx, h * 1.32);
        trailGrad.addColorStop(0, `rgba(54, 229, 169, ${(boostAlpha * 0.95).toFixed(3)})`);
        trailGrad.addColorStop(0.45, `rgba(255, 156, 54, ${(boostAlpha * 0.65).toFixed(3)})`);
        trailGrad.addColorStop(1, "rgba(54, 196, 208, 0)");
        ctx.fillStyle = trailGrad;
        ctx.beginPath();
        ctx.moveTo(tx - w * 0.1, h * 0.26);
        ctx.lineTo(tx + w * 0.1, h * 0.26);
        ctx.lineTo(tx + w * 0.34, h * 1.25);
        ctx.lineTo(tx - w * 0.34, h * 1.25);
        ctx.closePath();
        ctx.fill();
      });
    }

    // Transform to vehicle local space with smooth banking tilt
    ctx.translate(center.x, center.y);
    ctx.rotate(state.tilt);

    // 2) Twin rear thruster plumes
    const flamePulse = prefersReducedMotion ? 1 : 0.88 + 0.24 * Math.sin(state.elapsed * 22);
    const plumeLen = (h * 0.46 + state.speed * h * 0.14) * flamePulse;
    const thrusterXs = [-w * 0.24, w * 0.24];

    thrusterXs.forEach((tx) => {
      const pGrad = ctx.createRadialGradient(tx, h * 0.28, 1, tx, h * 0.32, w * 0.22);
      pGrad.addColorStop(0, "rgba(235, 255, 255, 0.98)");
      pGrad.addColorStop(0.32, "rgba(0, 242, 255, 0.9)");
      pGrad.addColorStop(1, "rgba(0, 180, 255, 0)");
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.ellipse(tx, h * 0.3 + plumeLen * 0.18, w * 0.13, plumeLen * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    // 3) Lower chassis / dark teal skirt for 3D solidity
    ctx.beginPath();
    ctx.moveTo(-w * 0.56, h * 0.18);
    ctx.lineTo(-w * 0.36, -h * 0.12);
    ctx.lineTo(0, -h * 0.56);
    ctx.lineTo(w * 0.36, -h * 0.12);
    ctx.lineTo(w * 0.56, h * 0.18);
    ctx.lineTo(w * 0.4, h * 0.34);
    ctx.lineTo(-w * 0.4, h * 0.34);
    ctx.closePath();
    ctx.fillStyle = "#064c62";
    ctx.fill();

    // 4) Main bright cyan aerodynamic hull
    ctx.beginPath();
    ctx.moveTo(-w * 0.58, h * 0.1);
    ctx.lineTo(-w * 0.34, -h * 0.2);
    ctx.lineTo(0, -h * 0.68);
    ctx.lineTo(w * 0.34, -h * 0.2);
    ctx.lineTo(w * 0.58, h * 0.1);
    ctx.lineTo(w * 0.42, h * 0.24);
    ctx.lineTo(w * 0.18, h * 0.18);
    ctx.lineTo(-w * 0.18, h * 0.18);
    ctx.lineTo(-w * 0.42, h * 0.24);
    ctx.closePath();

    const hullGrad = ctx.createLinearGradient(0, -h * 0.68, 0, h * 0.28);
    hullGrad.addColorStop(0, "#d8ffff");
    hullGrad.addColorStop(0.28, "#29f2ff");
    hullGrad.addColorStop(0.72, "#00c8e8");
    hullGrad.addColorStop(1, "#007aa6");
    ctx.fillStyle = hullGrad;

    ctx.shadowColor = "rgba(0, 238, 255, 0.9)";
    ctx.shadowBlur = 18;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#e8ffff";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 5) Wing edge accents
    ctx.beginPath();
    ctx.moveTo(-w * 0.52, h * 0.08);
    ctx.lineTo(-w * 0.24, -h * 0.06);
    ctx.moveTo(w * 0.52, h * 0.08);
    ctx.lineTo(w * 0.24, -h * 0.06);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 6) Sleek cockpit canopy
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.48);
    ctx.lineTo(w * 0.16, -h * 0.08);
    ctx.lineTo(w * 0.11, h * 0.08);
    ctx.lineTo(-w * 0.11, h * 0.08);
    ctx.lineTo(-w * 0.16, -h * 0.08);
    ctx.closePath();
    const canopyGrad = ctx.createLinearGradient(0, -h * 0.48, 0, h * 0.1);
    canopyGrad.addColorStop(0, "#05334a");
    canopyGrad.addColorStop(0.5, "#031628");
    canopyGrad.addColorStop(1, "#084863");
    ctx.fillStyle = canopyGrad;
    ctx.fill();
    ctx.strokeStyle = "#9cfbff";
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Specular nose ridge
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.65);
    ctx.lineTo(0, -h * 0.49);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.stroke();

    // 7) Bright thruster core nozzles
    thrusterXs.forEach((tx) => {
      ctx.beginPath();
      ctx.ellipse(tx, h * 0.24, w * 0.085, h * 0.075, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#062536";
      ctx.fill();
      ctx.strokeStyle = "#8bfaff";
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(tx, h * 0.24, w * 0.05, h * 0.045, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#eaffff";
      ctx.fill();
    });

    ctx.restore();
  }

  function drawHorizonFade() {
    // Soft atmospheric cap right behind the horizon vanishing point for polish
    const grad = ctx.createLinearGradient(0, horizonY - 22, 0, horizonY + 18);
    grad.addColorStop(0, "rgba(0, 230, 255, 0)");
    grad.addColorStop(0.5, "rgba(0, 235, 255, 0.22)");
    grad.addColorStop(1, "rgba(0, 230, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(vw * 0.5 - trackHalfWidth * 0.35, horizonY - 22, trackHalfWidth * 0.7, 40);
  }

  function render() {
    drawBackground();
    drawTunnelArches();
    drawRoadSurface();
    drawSpeedStreaks();
    drawHorizonFade();

    if (isLevelThree()) {
      state.boostZones.forEach(drawBoostZone);
      state.laneLocks.forEach(drawLaneLockBarrier);
    }

    const activeObstacles = state.obstacles
      .filter((obstacle) => obstacle.active)
      .sort((a, b) => b.d - a.d);
    activeObstacles.forEach(drawIlluminatedWarningGate);
    activeObstacles.forEach(drawObstaclePreview);
    activeObstacles
      .filter((obstacle) => obstacle.d >= D_PLAYER && (!isLevelThree() || obstacle.revealed))
      .forEach(drawGateAndBarrier);
    drawPlayerVehicle();
    activeObstacles
      .filter((obstacle) => obstacle.d < D_PLAYER && (!isLevelThree() || obstacle.revealed))
      .forEach(drawGateAndBarrier);
  }

  // ---------------------------------------------------------------------------
  // Main Loop
  // ---------------------------------------------------------------------------
  let lastTime = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  syncUI();
  render();
  requestAnimationFrame(frame);
})();
