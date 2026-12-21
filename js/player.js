// Plays a timeline with Web Audio: melody tone, metronome and count-in.
//
// The audio clock is the master clock. A short timer schedules sounds slightly
// ahead of it, and the page reads `beat` to move the highlight and the scroll.
// Everything is always scheduled; the switches only open or close each channel,
// so they take effect straight away.

import { countInClicks, eventIndexAt } from './timeline.js';

const TICK_MS = 25;
const LOOKAHEAD = 0.12;        // seconds
const LOOKAHEAD_HIDDEN = 1.5;  // background tabs only get a timer about once a second

export class Player {
  constructor({ onEnd } = {}) {
    this.onEnd = onEnd;
    this.timeline = null;
    this.bpm = 100;
    this.speed = 1;
    this.on = { tone: true, metronome: false, countIn: true };
    this.volume = 1;
    this.playing = false;
    this.voices = new Set();
  }

  load(timeline, bpm) {
    this.pause();
    this.timeline = timeline;
    this.bpm = bpm;
  }

  setSwitch(name, value) {
    this.on[name] = value;
    this.#applySwitches();
  }

  /** 0 to 1. Squared, because loudness is not heard linearly. */
  setVolume(volume) {
    this.volume = volume;
    this.master?.gain.setTargetAtTime(this.#level(), this.ctx.currentTime, 0.02);
  }

  setSpeed(speed) {
    if (this.playing) {
      // Change tempo from the point already scheduled, so nothing overlaps.
      const beat = Math.max(this.scheduledTo, this.beat);
      this.anchorTime = this.#timeOf(beat);
      this.anchorBeat = beat;
    }
    this.speed = speed;
  }

  /** Current position in beats. Negative or before the start note during the count-in. */
  get beat() {
    const now = this.ctx.currentTime - (this.ctx.outputLatency || 0);
    return Math.max(this.firstBeat, this.anchorBeat + (now - this.anchorTime) * this.#rate);
  }

  play(eventIndex = 0) {
    if (!this.timeline?.events.length) return;
    this.pause();
    this.#ensureAudio();

    const event = this.timeline.events[eventIndex];
    const countIn = this.on.countIn ? countInClicks(this.timeline, event) : { lead: 0, clicks: [] };

    this.queue = [
      ...countIn.clicks.map(c => ({ kind: 'count', ...c })),
      ...this.timeline.clicks.filter(c => c.beat >= event.start).map(c => ({ kind: 'metronome', ...c })),
      ...this.timeline.events.slice(eventIndex).filter((e, i) => e.type === 'note' && (!e.tied || i === 0))
        .map(e => ({ kind: 'tone', beat: e.start, midi: e.midi, beats: e.sound })),
    ].sort((a, b) => a.beat - b.beat);

    this.startIndex = eventIndex;
    this.firstBeat = event.start - countIn.lead;
    this.anchorBeat = this.firstBeat;
    this.anchorTime = this.ctx.currentTime + 0.1;
    this.scheduledTo = this.firstBeat;
    this.playing = true;
    this.timer = setInterval(() => this.#tick(), TICK_MS);
    this.#tick();
  }

  /** Stops the sound and returns the event index to resume from. */
  pause() {
    if (!this.playing) return 0;
    // Pausing during the count-in resumes from the note it was leading into.
    const index = Math.max(eventIndexAt(this.timeline, this.beat), this.startIndex);
    this.playing = false;
    clearInterval(this.timer);
    const now = this.ctx.currentTime;
    for (const { osc, gain } of this.voices) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, 0.01);
      osc.stop(now + 0.06);
    }
    this.voices.clear();
    return index;
  }

  #level() { return this.volume ** 2 * 1.35; }

  get #rate() { return (this.bpm * this.speed) / 60; }

  #timeOf(beat) { return this.anchorTime + (beat - this.anchorBeat) / this.#rate; }

  #tick() {
    const horizon = this.ctx.currentTime + (document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD);
    const until = this.anchorBeat + (horizon - this.anchorTime) * this.#rate;
    while (this.queue.length && this.queue[0].beat < until) {
      const item = this.queue.shift();
      const time = Math.max(this.#timeOf(item.beat), this.ctx.currentTime);
      if (item.kind === 'tone') this.#tone(time, item.midi, item.beats / this.#rate);
      else this.#click(time, item.accent, this.bus[item.kind]);
    }
    this.scheduledTo = Math.max(this.scheduledTo, until);
    if (this.beat >= this.timeline.total) {
      this.pause();
      this.onEnd?.();
    }
  }

  #ensureAudio() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.#level();
      this.master.connect(this.ctx.destination);
      this.bus = {};
      for (const name of ['tone', 'metronome', 'count']) {
        this.bus[name] = this.ctx.createGain();
        this.bus[name].connect(this.master);
      }
      // A soft, nearly pure tone, close to an ocarina's.
      this.wave = this.ctx.createPeriodicWave(new Float32Array(4), new Float32Array([0, 1, 0.08, 0.05]));
      this.#applySwitches();
    }
    this.ctx.resume();
  }

  #applySwitches() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.bus.tone.gain.setTargetAtTime(this.on.tone ? 1 : 0, now, 0.01);
    this.bus.metronome.gain.setTargetAtTime(this.on.metronome ? 1 : 0, now, 0.01);
  }

  #tone(time, midi, seconds) {
    const { osc, gain } = this.#voice(this.bus.tone);
    osc.setPeriodicWave(this.wave);
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    // A tiny gap at the end keeps repeated notes apart.
    const end = time + seconds * 0.94;
    const attack = Math.min(0.025, seconds / 4);
    const release = Math.min(0.05, seconds / 4);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.22, time + attack);
    gain.gain.setValueAtTime(0.22, end - release);
    gain.gain.linearRampToValueAtTime(0, end);
    osc.start(time);
    osc.stop(end + 0.01);
  }

  #click(time, accent, bus) {
    const { osc, gain } = this.#voice(bus);
    osc.type = 'triangle';
    osc.frequency.value = accent ? 1760 : 1175;
    gain.gain.setValueAtTime(accent ? 0.5 : 0.32, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    osc.start(time);
    osc.stop(time + 0.06);
  }

  #voice(bus) {
    const voice = { osc: this.ctx.createOscillator(), gain: this.ctx.createGain() };
    voice.osc.connect(voice.gain).connect(bus);
    voice.osc.onended = () => { this.voices.delete(voice); voice.gain.disconnect(); };
    this.voices.add(voice);
    return voice;
  }
}
