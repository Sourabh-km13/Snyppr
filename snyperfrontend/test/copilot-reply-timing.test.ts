import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copilotReplySteps } from '../src/features/ai-copilot/chat/copilot-reply-timing.ts';

test('reply playback starts with a whole phrase and gives sentences and paragraphs room', () => {
  const reply = 'Start here and set a limit.\n\nThen compare. पहले जोखिम तय करें।\n';
  const steps = copilotReplySteps(reply);
  assert.deepEqual(steps.map(({ end }, index) => reply.slice(steps[index - 1]?.end ?? 0, end)), [
    'Start here and ', 'set a limit.\n\n', 'Then compare. ', 'पहले जोखिम तय ', 'करें।\n',
  ]);
  assert.ok(steps[1]!.delayAfter > steps[2]!.delayAfter);
  assert.ok(steps[2]!.delayAfter > steps[0]!.delayAfter);
});

test('long replies keep a gradual pace and preserve every character', () => {
  const reply = `## Compare risk\n\n${'Review your plan before entering. '.repeat(100)}🧭`;
  const steps = copilotReplySteps(reply);
  assert.equal(reply.slice(0, steps[0]!.end), '## Compare risk\n\n');
  assert.equal(steps.at(-1)?.end, reply.length);
  assert.ok(steps.length >= 160);
  assert.ok(steps.every(({ delayAfter }) => delayAfter >= 130 && delayAfter <= 215));
});

test('an 80-word reply reveals gradually without an extended animation', () => {
  const steps = copilotReplySteps('Keep this short phrase easy to read gradually. '.repeat(10));
  const duration = steps.slice(0, -1).reduce((sum, step) => sum + step.delayAfter, 0);
  assert.ok(duration >= 3500 && duration <= 5500, `reveal lasts ${duration}ms`);
});

test('empty and one-word replies need no timed steps after first paint', () => {
  assert.deepEqual(copilotReplySteps('  \n'), []);
  assert.equal(copilotReplySteps('Hello.').length, 1);
});
