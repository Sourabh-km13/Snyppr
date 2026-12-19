import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CopilotSection } from '../src/api/copilot.ts';
import { activeSections, missingAnswers, pruneAnswers } from '../src/features/ai-copilot/onboarding/onboarding-flow.ts';

const bank: CopilotSection[] = [
  { id: 'markets', title: 'Markets', questions: [{ id: 'instruments', label: 'Instruments', kind: 'multiple', options: [] }] },
  { id: 'perps', title: 'Perpetual futures', when: { question: 'instruments', value: 'perps' },
    questions: [{ id: 'leverage', label: 'Leverage', kind: 'single', options: [] }] },
  { id: 'habits', title: 'Habits', questions: [
    { id: 'goal', label: 'Goal', kind: 'single', options: [] },
    { id: 'loss', label: 'Loss context', kind: 'single', options: [], when: { question: 'goal', value: 'loss' } },
  ] },
];

test('progress follows reachable sections and clears answers from removed branches', () => {
  assert.deepEqual(activeSections(bank, { instruments: ['perps'] }).map(step => step.id), ['markets', 'perps', 'habits']);
  const answers = pruneAnswers(bank, { instruments: ['spot'], leverage: 'low', goal: 'risk', loss: 'past' });
  assert.deepEqual(answers, { instruments: ['spot'], goal: 'risk' });
  const habits = activeSections(bank, answers).at(-1)!;
  assert.deepEqual(habits.questions.map(question => question.id), ['goal']);
  assert.deepEqual(missingAnswers(habits, {}), ['goal']);
  assert.deepEqual(missingAnswers(habits, answers), []);
});
