'use strict';

// Sample player for the overlay. Clips live in ./sounds (see CREDITS.md).
const Sound = (() => {
  let ac = null;
  let master = null;
  const buffers = new Map();

  function ctx() {
    if (!ac) {
      ac = new AudioContext();
      master = ac.createGain();
      master.gain.value = 0.8;
      const limiter = ac.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.ratio.value = 8;
      master.connect(limiter).connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }

  function load(name) {
    if (!buffers.has(name)) {
      buffers.set(name, (async () => {
        const data = await window.overlayApi.loadSound(name);
        if (!data) return null;
        const bytes = new Uint8Array(data);
        return ctx().decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      })().catch(() => null));
    }
    return buffers.get(name);
  }

  function chain(vol, pan) {
    const c = ctx();
    const gain = c.createGain();
    gain.gain.value = vol;
    const panner = c.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner).connect(master);
    return { gain, panner };
  }

  // Returns a handle immediately; playback starts once the clip is decoded.
  function play(name, { vol = 0.6, pan = 0, rate = 1, loop = false, offset = 0, fadeIn = 0, fadeOut = 0, wobble = 0 } = {}) {
    const h = { stopped: false, src: null, gain: null, panner: null, lfo: null, pan, vol };
    h.stop = () => {
      if (h.stopped) return;
      h.stopped = true;
      if (!h.src) return;
      const t = ac.currentTime;
      h.gain.gain.cancelScheduledValues(t);
      h.gain.gain.setTargetAtTime(0, t, 0.04);
      try { h.src.stop(t + 0.25); } catch { /* already stopped */ }
      if (h.lfo) h.lfo.stop(t + 0.25);
    };
    h.setPan = (v) => {
      h.pan = v;
      if (h.panner) h.panner.pan.setTargetAtTime(v, ac.currentTime, 0.08);
    };
    h.setVol = (v) => {
      h.vol = v;
      if (h.gain && !h.stopped) h.gain.gain.setTargetAtTime(v, ac.currentTime, 0.08);
    };
    load(name).then((buf) => {
      if (!buf || h.stopped) return;
      const c = ctx();
      const t = c.currentTime;
      Object.assign(h, chain(h.vol, h.pan));
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = loop;
      src.playbackRate.value = rate;
      src.connect(h.gain);
      if (fadeIn) {
        h.gain.gain.setValueAtTime(0, t);
        h.gain.gain.linearRampToValueAtTime(h.vol, t + fadeIn);
      }
      if (fadeOut) {
        h.gain.gain.setValueAtTime(h.vol, t + fadeIn);
        h.gain.gain.linearRampToValueAtTime(0, t + fadeOut);
      }
      if (wobble) {
        h.lfo = c.createOscillator();
        h.lfo.frequency.value = 1.7;
        const depth = c.createGain();
        depth.gain.value = wobble;
        h.lfo.connect(depth).connect(src.detune);
        h.lfo.start();
      }
      h.src = src;
      src.start(t, Math.min(offset, buf.duration * 0.9));
      src.onended = () => { h.stopped = true; h.panner.disconnect(); };
    });
    return h;
  }

  // Soft bell used for the synthesized interface sounds.
  function bell(freq, at, dur, vol, dest) {
    const c = ctx();
    for (const [mult, amp] of [[1, 1], [2, 0.35], [3.01, 0.12]]) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.value = freq * mult;
      const t = c.currentTime + at;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol * amp, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
  }

  function chime(notes, { vol = 0.2, step = 0.11, dur = 0.35, pan = 0 } = {}) {
    const { gain, panner } = chain(1, pan);
    notes.forEach((f, i) => bell(f, i * step, dur, vol, gain));
    const end = (notes.length * step + dur) * 1000 + 200;
    setTimeout(() => panner.disconnect(), end);
    return { stop: () => gain.gain.setTargetAtTime(0, ac.currentTime, 0.03) };
  }

  return {
    play,
    preload: (names) => names.forEach(load),
    setMaster: (v) => { ctx(); master.gain.setTargetAtTime(0.8 * v, ac.currentTime, 0.05); },
    unplug: () => chime([587, 440, 294], { vol: 0.28 }),
    alert: () => chime([330, 233], { vol: 0.22, step: 0.13, dur: 0.4 }),
    warn: () => chime([660, 523], { vol: 0.2, step: 0.16 }),
    get state() { return ac ? ac.state : 'none'; },
    load
  };
})();
