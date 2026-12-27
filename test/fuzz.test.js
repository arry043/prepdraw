import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BankError,
  LIMITS,
  mergeTopics,
  normalizeTags,
  normalizeTopic,
  parseTopics,
  readTopicFile,
  seededRandom,
} from '../src/engine/bank.js';
import {
  createTimer,
  elapsed,
  isTimer,
  nextTickDelay,
  start,
  takeCues,
  view,
} from '../src/engine/clock.js';
import { makeRoundRecord } from '../src/engine/ballot.js';
import { csvCell, fromJSON, localStamp, toCSV, toJSON } from '../src/engine/export.js';

const SEED = Number(process.env.PREPDRAW_FUZZ_SEED) || 20261227;
const ITERATIONS = Math.max(1, Math.min(5000, Number(process.env.PREPDRAW_FUZZ_ITERATIONS) || 100));
const T0 = 1_800_000_000_000;

function randomText(random, max = 80) {
  const alphabet = [
    'a', 'Z', '0', ' ', '\t', '\n', '\r', '?', '!', '.', ',', '"', "'", '-', '=', '+', '@',
    '\u00e9', '\u2019', '\u201c', '\u200b', '\ufeff', '\u2028', '\u2029', '\u0000', '\ud800',
  ];
  let out = '';
  const length = Math.floor(random() * (max + 1));
  for (let i = 0; i < length; i += 1) out += alphabet[Math.floor(random() * alphabet.length)];
  return out;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

test('seeded topic text and file bytes keep the parser contracts', () => {
  const random = seededRandom(SEED + 1);
  for (let i = 0; i < ITERATIONS; i += 1) {
    const text = randomText(random, 500);
    const clean = normalizeTopic(text);
    assert.equal(normalizeTopic(clean), clean, `normalizeTopic is not idempotent for ${JSON.stringify(text)}`);
    const tags = Array.from({ length: Math.floor(random() * 12) }, () => randomText(random, 40));
    const normalized = normalizeTags(tags);
    assert.deepEqual(normalizeTags(normalized), normalized);
    const parsed = parseTopics(text, { tags });
    assert.ok(parsed.topics.length <= LIMITS.topicsPerImport);
    const merged = mergeTopics([], parsed.topics);
    assert.equal(new Set(merged.bank.map((topic) => topic.id)).size, merged.bank.length);
    assert.ok(merged.bank.length <= LIMITS.bankTopics);

    const bytes = Uint8Array.from({ length: Math.floor(random() * 600) }, () => Math.floor(random() * 256));
    try {
      const read = readTopicFile(bytes);
      assert.equal(typeof read.text, 'string');
      assert.doesNotThrow(() => parseTopics(read.text));
      assert.ok(Number.isInteger(read.replaced) && read.replaced >= 0);
    } catch (error) {
      assert.ok(error instanceof BankError, `unexpected file error: ${error}`);
    }
  }
});

test('seeded valid timers survive JSON and monotonic ticks', () => {
  const random = seededRandom(SEED + 2);
  for (let i = 0; i < ITERATIONS; i += 1) {
    const durationMs = 1 + Math.floor(random() * 100_000);
    const cues = Array.from({ length: Math.floor(random() * 5) }, (_, n) => ({
      id: `cue-${n}`,
      atMs: 1 + Math.floor(random() * 120_000),
      label: `Cue ${n}`,
    }));
    let timer = start(createTimer({ durationMs, cues }), T0);
    assert.equal(isTimer(JSON.parse(JSON.stringify(timer))), true);
    let now = T0;
    const fired = new Set();
    for (let tick = 0; tick < 20; tick += 1) {
      now += Math.floor(random() * 5000);
      const out = takeCues(timer, now);
      timer = out.timer;
      for (const cue of out.fired) {
        assert.equal(fired.has(cue.id), false, `cue ${cue.id} fired twice`);
        fired.add(cue.id);
        assert.ok(cue.lateMs >= 0);
      }
      assert.ok(Number.isFinite(elapsed(timer, now)) && elapsed(timer, now) >= 0);
      const current = view(timer, now);
      assert.ok(Number.isFinite(current.elapsedMs) && Number.isFinite(current.remainingMs) && Number.isFinite(current.overtimeMs));
      const delay = nextTickDelay(timer, now);
      assert.ok(Number.isFinite(delay) && delay >= 1);
      assert.equal(isTimer(JSON.parse(JSON.stringify(timer))), true);
    }
  }
});

test('seeded round records round trip through JSON and CSV', () => {
  const random = seededRandom(SEED + 3);
  const zones = ['UTC', 'America/Chicago', 'Asia/Tokyo', 'Pacific/Auckland'];
  const categories = [{ id: 'analysis', label: 'Analysis' }];
  const preset = {
    id: 'custom', name: 'Custom', draw: 3, choose: 1, prepSeconds: 60,
    speechMaxSeconds: 420, graceSeconds: 30,
  };
  for (let i = 0; i < ITERATIONS; i += 1) {
    const topic = `Topic ${i} ${randomText(random, 80)}`;
    const record = makeRoundRecord({
      id: `r${i}`,
      at: new Date(T0 + Math.floor(random() * 100_000_000)).toISOString(),
      preset,
      topic,
      drawn: [topic, randomText(random, 50)],
      prepUsedMs: Math.floor(random() * 100_000),
      speechMs: Math.floor(random() * 500_000),
      ballot: { scores: { analysis: random() < 0.25 ? null : 1 + Math.floor(random() * 5) }, notes: randomText(random, 200) },
      demo: random() < 0.5,
    });
    const parsed = fromJSON(toJSON([record], { exportedAt: new Date(T0).toISOString(), appVersion: 'fuzz' }));
    assert.equal(parsed.rejected, 0);
    assert.deepEqual(parsed.rounds, [record]);
    const zone = zones[Math.floor(random() * zones.length)];
    assert.match(localStamp(record.at, { timeZone: zone }), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    const rows = parseCsv(toCSV([record], categories, { timeZone: zone }));
    assert.equal(rows.length, 2);
    assert.equal(rows[0].length, 13);
    assert.deepEqual(rows[1].length, rows[0].length);
  }
});

test('seeded CSV text cells keep formula prefixes inert', () => {
  const random = seededRandom(SEED + 4);
  for (let i = 0; i < ITERATIONS; i += 1) {
    const original = randomText(random, 150);
    const cell = parseCsv(`${csvCell(original)}\r\n`)[0][0];
    const expected = /^[=+\-@\t\r]/.test(original) ? `'${original}` : original;
    assert.equal(cell, expected);
    assert.equal(/^[=+\-@\t\r]/.test(cell), false);
  }
});
