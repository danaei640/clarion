import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamCoalescer } from './streamCoalescer';

test('StreamCoalescer batches multiple visible chunks into a single animation frame', () => {
  const flushes: string[] = [];
  const queue: Array<() => void> = [];
  let scheduleCount = 0;

  const coalescer = new StreamCoalescer({
    onFlush: (text) => flushes.push(text),
    scheduleFrame: (cb) => {
      scheduleCount += 1;
      queue.push(cb);
      return scheduleCount;
    },
    cancelFrame: () => {
      queue.length = 0;
    },
  });

  coalescer.reset(true);
  coalescer.push('Hello ');
  coalescer.push('world');
  coalescer.push('!');

  assert.equal(scheduleCount, 1);
  assert.equal(flushes.length, 0);

  queue.shift()?.();
  assert.deepEqual(flushes, ['Hello world!']);
});

test('StreamCoalescer performs zero renders while hidden and flushes immediately when reopened', () => {
  const flushes: string[] = [];
  let scheduleCount = 0;
  let cancelCount = 0;

  const coalescer = new StreamCoalescer({
    onFlush: (text) => flushes.push(text),
    scheduleFrame: () => {
      scheduleCount += 1;
      return scheduleCount;
    },
    cancelFrame: () => {
      cancelCount += 1;
    },
  });

  coalescer.reset(true);
  coalescer.push('Step 1. ');
  assert.equal(scheduleCount, 1);

  // User hides overlay while generation continues in background
  coalescer.setVisible(false);
  assert.equal(cancelCount, 1);

  coalescer.push('Step 2. ');
  coalescer.push('Step 3.');
  assert.equal(scheduleCount, 1, 'must not schedule frames while hidden');
  assert.equal(flushes.length, 0, 'must not trigger React renders while hidden');
  assert.equal(coalescer.getText(), 'Step 1. Step 2. Step 3.');

  // User reopens overlay — immediate single flush with full accumulated state
  coalescer.setVisible(true);
  assert.deepEqual(flushes, ['Step 1. Step 2. Step 3.']);
});

test('StreamCoalescer flushes final output on finish() even if stream completes while hidden', () => {
  const flushes: string[] = [];
  const coalescer = new StreamCoalescer({
    onFlush: (text) => flushes.push(text),
    scheduleFrame: () => 1,
    cancelFrame: () => {},
  });

  coalescer.reset(false);
  coalescer.push('Final ');
  coalescer.push('prompt.');
  assert.equal(flushes.length, 0);

  const result = coalescer.finish();
  assert.equal(result, 'Final prompt.');
  assert.deepEqual(flushes, ['Final prompt.']);
});
