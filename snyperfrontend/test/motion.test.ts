import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { notify } from '../src/components/feedback/notify.ts';
import { cssEasing, milliseconds, motionCSS, motionTokens } from '../src/lib/motion/tokens.ts';
import { useUIStore } from '../src/state/useUIStore.ts';

const toasts = () => useUIStore.getState().toasts;
afterEach(() => useUIStore.setState({ toasts: [] }));

test('CSS timings and curves come from the shared Motion tokens', () => {
  for (const [name, value] of Object.entries(motionTokens.duration)) {
    assert.ok(motionCSS.includes(`--motion-${name}: ${milliseconds(value)}ms;`));
  }
  for (const [name, value] of Object.entries(motionTokens.easing)) {
    assert.ok(motionCSS.includes(`--motion-ease-${name}: ${cssEasing(value)};`));
  }
});

test('promise notifications update the same item only after confirmation', async () => {
  const operation = Promise.withResolvers<{ count: number }>();
  const result = notify.promise(operation.promise, {
    loading: 'Saving…', success: ({ count }) => `Saved ${count} records`, error: 'Unable to save',
  });
  assert.equal(toasts()[0]?.type, 'loading');
  const id = toasts()[0]?.id;
  const concurrent = notify.info('Another update');
  assert.notEqual(id, concurrent);
  operation.resolve({ count: 2 });
  assert.deepEqual(await result, { count: 2 });
  assert.deepEqual(toasts()[0], { id, open: true, type: 'success', title: 'Saved 2 records', message: '' });
});

test('promise failures retain the rejection and display an error', async () => {
  const operation = Promise.withResolvers<void>();
  const error = new Error('Conflict');
  const result = notify.promise(operation.promise, {
    loading: 'Saving…', success: 'Saved', error: { title: 'Unable to save', description: 'Try again.' },
  });
  operation.reject(error);
  await assert.rejects(result, failure => failure === error);
  assert.equal(toasts()[0]?.type, 'danger');
  assert.equal(toasts()[0]?.message, 'Try again.');
});

test('a dismissed loading notification stays dismissed when the operation completes', async () => {
  const operation = Promise.withResolvers<void>();
  const result = notify.promise(operation.promise, {
    loading: 'Checking…', success: 'Checked', error: 'Check failed',
  });
  const [{ id }] = toasts();
  notify.dismiss(id);
  operation.resolve();
  await result;
  assert.equal(toasts()[0]?.open, false);
  assert.equal(toasts()[0]?.type, 'loading');
});
