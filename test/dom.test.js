import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusAfterUndo } from '../src/ui/dom.js';

test('Undo can focus restored audio without scrolling the ballot for a click or tap', () => {
  const undo = {};
  const doc = { body: {}, activeElement: undo, getElementById: (id) => id === 'toast-undo' ? undo : null };
  const scrolls = [];
  const audio = { ownerDocument: doc, focus: (options) => scrolls.push(!options?.preventScroll) };
  focusAfterUndo(audio, { detail: 1, pointerType: 'mouse' });
  doc.activeElement = doc.body;
  focusAfterUndo(audio, { detail: 1, pointerType: 'touch' });
  focusAfterUndo(audio, { detail: 0 }); // Keyboard activation brings the player into view.
  doc.activeElement = { id: 'b-notes' };
  focusAfterUndo(audio, { detail: 0 }); // Already typing while the audio was being restored.
  assert.deepEqual(scrolls, [false, false, true]);
});
