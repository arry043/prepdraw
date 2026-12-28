// The sound cues in Node (src/ui/sound.js): they stay silent and the page keeps working when Web Audio is
// missing, fails to start, or never leaves the suspended state, and a working context plays the cue tones.

import { test } from 'node:test';
import assert from 'node:assert/strict';

// sound.js keeps its AudioContext in module state, so each case imports a fresh copy of the module.
let fresh = 0;
function freshSound() {
  fresh += 1;
  return import(`../src/ui/sound.js?case=${fresh}`);
}

async function withAudioContext(ctor, fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = ctor === undefined ? {} : { AudioContext: ctor };
  try {
    return await fn();
  } finally {
    if (had) Object.defineProperty(globalThis, 'window', had);
    else delete globalThis.window;
  }
}

function workingContext(played) {
  return class {
    state = 'running';
    currentTime = 0;
    destination = {};
    resume() { return Promise.resolve(); }
    createOscillator() {
      const osc = {
        type: '',
        frequency: { value: 0 },
        connect() {},
        start(at) { this.startedAt = at; },
        stop(at) { this.stoppedAt = at; played.push(this); },
      };
      return osc;
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
  };
}

test('no AudioContext at all: unlock and tone stay silent', async () => {
  await withAudioContext(undefined, async () => {
    const { unlock, tone } = await freshSound();
    assert.doesNotThrow(() => unlock());
    assert.doesNotThrow(() => tone('cue'));
    assert.doesNotThrow(() => tone('end'));
  });
});

test('a constructor that throws does not leave the module broken', async () => {
  const played = [];
  await withAudioContext(class { constructor() { throw new Error('no audio'); } }, async () => {
    const { unlock, tone } = await freshSound();
    assert.doesNotThrow(() => unlock());
    assert.doesNotThrow(() => tone('cue'));
    globalThis.window.AudioContext = workingContext(played);
    unlock();
    tone('cue');
    assert.equal(played.length, 1, 'a later unlock with a working constructor still unlocks');
    assert.equal(played[0].frequency.value, 659.25);
  });
});

test('a suspended context whose resume rejects stays silent', async () => {
  let oscillators = 0;
  const Suspended = class {
    state = 'suspended';
    currentTime = 0;
    destination = {};
    resume() { return Promise.reject(new Error('not allowed yet')); }
    createOscillator() { oscillators += 1; throw new Error('should not be called'); }
    createGain() { throw new Error('should not be called'); }
  };
  await withAudioContext(Suspended, async () => {
    const { unlock, tone } = await freshSound();
    assert.doesNotThrow(() => unlock());
    assert.doesNotThrow(() => tone('cue'));
    assert.doesNotThrow(() => tone('end'));
    assert.equal(oscillators, 0);
  });
});

test('a working context plays the cue and end tones and stops them', async () => {
  const played = [];
  await withAudioContext(workingContext(played), async () => {
    const { unlock, tone } = await freshSound();
    unlock();
    tone('cue');
    tone('end');
    assert.deepEqual(played.map((osc) => osc.frequency.value), [659.25, 523.25]);
    assert.deepEqual(played.map((osc) => osc.type), ['sine', 'sine']);
    assert.deepEqual(played.map((osc) => osc.startedAt), [0, 0]);
    assert.deepEqual(played.map((osc) => osc.stoppedAt), [0.65, 1.25]);
  });
});
