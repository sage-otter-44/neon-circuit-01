// audio.js — every sound in NEON CIRCUIT is synthesised with WebAudio: no audio
// files, no network. An engine hum that follows speed, plus beeps and chimes for
// the countdown, gates and the finish. Silent until the first user gesture.

export function makeAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext ?? window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Engine: a sawtooth plus a sub sine, through a low-pass that opens with speed.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'sine';
      engineOsc2.frequency.value = 28;
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
      started = true;
      return true;
    } catch {
      return false;
    }
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  /** Call on any key press / click: creates the context on the user's gesture. */
  function unlock() {
    if (ensure()) resume();
  }

  /** Engine hum follows speed (0..1) and throttle (0..1). Call every frame. */
  function engine(speed01, throttle) {
    if (!ctx || !started) return;
    const t = ctx.currentTime;
    const freq = 52 + speed01 * 210 + throttle * 26;
    engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
    engineOsc2.frequency.setTargetAtTime(freq * 0.5, t, 0.06);
    engineFilter.frequency.setTargetAtTime(380 + speed01 * 1600, t, 0.08);
    const target = muted ? 0 : 0.05 + speed01 * 0.075 + throttle * 0.03;
    engineGain.gain.setTargetAtTime(target, t, 0.09);
  }

  function beep(freq, dur, type, vol, when = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type ?? 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol ?? 0.16, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function countdown(final) {
    beep(final ? 880 : 440, final ? 0.5 : 0.22, 'square', 0.18);
  }

  function gate() {
    beep(660, 0.12, 'sine', 0.14);
    beep(990, 0.16, 'sine', 0.12, 0.07);
  }

  function finish() {
    // A short rising arpeggio: C5 E5 G5 C6.
    [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.34, 'triangle', 0.2, i * 0.13));
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.5;
    return muted;
  }

  return { unlock, engine, countdown, gate, finish, toggleMute, isMuted: () => muted };
}
