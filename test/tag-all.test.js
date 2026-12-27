// A tag literally named all must never be mixed up with the built-in All topics choice. The Topics filter lists
// them as two options with different values, the Draw from list gives the tag a value of its own, a deal from the
// tag deals only those topics, and All topics still deals the whole bank. Runs in headless Chrome; skipped when
// Chrome is missing or PREPDRAW_SKIP_BROWSER=1.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { click, pageErrors, wait } from '../tools/e2e/app.js';
import { addTopics, listed, openRoom, skip } from './helpers/room.js';

// Invented questions, one list per tag. The tag all is the one that could be confused with the All topics choice.
const TAGGED_ALL = [
  'Should the town library open later on Sundays?',
  'Should the city paint its crosswalks yellow?',
  'Should the school day start an hour later?',
];
const TAGGED_MINE = ['Should the harbor add more ferry rides?', 'Should the museum open one evening free?'];
const TAGGED_INFORMATIVE = [
  'Should the river path get more lights?',
  'Should the zoo extend its hours in summer?',
  'Should the airport add a quiet room?',
  'Should the stadium ban single use cups?',
  'Should the bridge toll rise at rush hour?',
];

/** Adds one pasted list carrying one tag; total is the size the bank then has. */
async function addTagged(page, tag, lines, total) {
  await page.evaluate(`document.getElementById('t-tags').value = ${JSON.stringify(tag)}`);
  await addTopics(page, lines, total);
}

/** The options of a select as [value, text] pairs, in order. */
const options = (page, id) => page.evaluate(`[...document.getElementById(${JSON.stringify(id)}).options].map((o) => [o.value, o.text])`);

/** Picks one option of a select and fires the change event, as a person would. */
const choose = (page, id, value) =>
  page.evaluate(`(() => { const e = document.getElementById(${JSON.stringify(id)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('change')); })()`);

/** Sets one Custom number field and fires the change event. */
const setCustom = (page, id, value) =>
  page.evaluate(`(() => { const e = document.getElementById(${JSON.stringify(id)}); e.value = ${JSON.stringify(String(value))}; e.dispatchEvent(new Event('change')); })()`);

/** The texts of the cards on the table (the prep screen's topic line shares the class, so scope to the table). */
const cardTexts = (page) => page.evaluate(`[...document.querySelectorAll('#table .card-text')].map((e) => e.textContent)`);

const sorted = (list) => [...list].sort();

test('the Topics filter lists a tag named all next to All topics, as two different choices', { skip, timeout: 90000 }, async () => {
  const { chrome, page } = await openRoom();
  try {
    await addTagged(page, 'all', TAGGED_ALL, 3);
    await addTagged(page, 'mine', TAGGED_MINE, 5);
    // All topics keeps the empty value; the tag all keeps its own name, and the filter labels carry the plain count.
    assert.deepEqual(await options(page, 't-filter'), [
      ['', 'All topics, 5'],
      ['all', 'Tagged all, 3'],
      ['mine', 'Tagged mine, 2'],
    ]);
    await choose(page, 't-filter', 'all');
    assert.deepEqual(await listed(page), TAGGED_ALL);
    await choose(page, 't-filter', '');
    assert.deepEqual(await listed(page), [...TAGGED_ALL, ...TAGGED_MINE]);
    assert.deepEqual(await pageErrors(page), []);
  } finally {
    await chrome.close();
  }
});

test('the Draw from list gives a tag named all a value of its own, next to All topics', { skip, timeout: 90000 }, async () => {
  const { chrome, page } = await openRoom();
  try {
    // Five informative topics fill the default format's draw, so its automatic choice names the format tag and the
    // All topics choice stays in the list beside it.
    await addTagged(page, 'informative', TAGGED_INFORMATIVE, 5);
    await addTagged(page, 'all', TAGGED_ALL, 8);
    await addTagged(page, 'mine', TAGGED_MINE, 10);
    await page.evaluate(`location.hash = '#round'`);
    await wait(page, `!document.getElementById('view-round').hidden`);
    await wait(page, `[...document.getElementById('draw-from').options].some((o) => o.value === 'tag:all')`);
    const opts = await options(page, 'draw-from');
    assert.deepEqual(opts, [
      ['auto', 'Matched to the format: informative, 5 topics'],
      ['all', 'All topics, 10'],
      ['tag:all', 'Tagged all, 3 topics'],
      ['informative', 'Tagged informative, 5 topics'],
      ['mine', 'Tagged mine, 2 topics'],
    ]);
    assert.equal(new Set(opts.map(([value]) => value)).size, opts.length, 'no two choices share one value');
    // The two values select different options: All topics is not the tag, and the tag is not All topics.
    await choose(page, 'draw-from', 'all');
    assert.equal(await page.evaluate(`document.getElementById('draw-from').selectedOptions[0].text`), 'All topics, 10');
    await choose(page, 'draw-from', 'tag:all');
    assert.equal(await page.evaluate(`document.getElementById('draw-from').selectedOptions[0].text`), 'Tagged all, 3 topics');
    // All topics, picked by its own value, deals from the whole bank and not from the three topics tagged all.
    await choose(page, 'draw-from', 'all');
    await click(page, '#deal');
    await wait(page, `document.querySelectorAll('.card:not(:disabled)').length === 5`, 20000);
    assert.deepEqual(await pageErrors(page), []);
  } finally {
    await chrome.close();
  }
});

test('a deal from the tag named all deals only those topics, and All topics still deals the whole bank', { skip, timeout: 180000 }, async () => {
  const { chrome, page } = await openRoom();
  try {
    await addTagged(page, 'all', TAGGED_ALL, 3);
    await addTagged(page, 'mine', TAGGED_MINE, 5);
    await page.evaluate(`location.hash = '#round'`);
    await wait(page, `!document.getElementById('view-round').hidden`);
    await click(page, '#format-custom');
    await wait(page, `!document.getElementById('custom-numbers').hidden`);
    // With Custom numbers the automatic choice means all topics, so the list shows it once; the tag keeps its value.
    assert.deepEqual(await options(page, 'draw-from'), [
      ['auto', 'All topics, 5'],
      ['tag:all', 'Tagged all, 3 topics'],
      ['mine', 'Tagged mine, 2 topics'],
    ]);
    await setCustom(page, 'c-draw', 3);
    await choose(page, 'draw-from', 'tag:all');
    await click(page, '#deal');
    await wait(page, `document.querySelectorAll('.card:not(:disabled)').length === 3`, 20000);
    assert.deepEqual(sorted(await cardTexts(page)), sorted(TAGGED_ALL));
    // Asking for more cards than the tag holds refuses the deal instead of drawing from all topics behind the back.
    await click(page, '#change-format');
    await wait(page, `!document.getElementById('screen-setup').hidden`);
    await setCustom(page, 'c-draw', 5);
    await click(page, '#deal');
    await wait(page, `!document.getElementById('deal-problem').hidden`);
    assert.match(await page.evaluate(`document.getElementById('deal-problem').textContent`), /deals 5 cards, but only 3 topics match/);
    assert.equal(await page.evaluate(`document.getElementById('screen-setup').hidden`), false);
    // All topics still deals the whole bank: five cards dealt from five topics.
    await choose(page, 'draw-from', 'auto');
    await click(page, '#deal');
    await wait(page, `document.querySelectorAll('.card:not(:disabled)').length === 5`, 20000);
    assert.deepEqual(sorted(await cardTexts(page)), sorted([...TAGGED_ALL, ...TAGGED_MINE]));
    assert.deepEqual(await pageErrors(page), []);
  } finally {
    await chrome.close();
  }
});
