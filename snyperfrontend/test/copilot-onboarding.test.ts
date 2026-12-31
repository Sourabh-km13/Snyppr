import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CopilotSection } from '../src/api/copilot.ts';
import { activeSections, missingAnswers, nextChoices, pruneAnswers } from '../src/features/ai-copilot/onboarding/onboarding-flow.ts';
import { mentorWelcome } from '../src/features/ai-copilot/onboarding/mentor-welcome.ts';
import { postLoginDestination } from '../src/features/ai-copilot/onboarding/onboarding-entry.ts';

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

test('changing experience removes answers tied to the previous learning branch', () => {
  const approach: CopilotSection[] = [{ id: 'approach', title: 'Approach', questions: [
    { id: 'learningStyle', label: 'Learning', kind: 'single', options: [], when: { question: 'experience', value: 'new' } },
    { id: 'riskProcess', label: 'Risk', kind: 'single', options: [], when: { question: 'experience', value: 'new', not: true } },
  ] }];
  assert.equal(activeSections(approach, {}).length, 0);
  assert.deepEqual(pruneAnswers([...bank, ...approach], { experience: 'under1', learningStyle: 'example', riskProcess: 'learning' }), { riskProcess: 'learning' });
  assert.deepEqual(nextChoices(['spot'], 'unsure'), ['unsure']);
  assert.deepEqual(nextChoices(['unsure'], 'spot'), ['spot']);
});

test('the welcome offers a profile-aware starter based on the saved goal or trading habit', () => {
  assert.match(mentorWelcome({ goal: 'risk' })!.prompt, /risk checklist/);
  assert.equal(mentorWelcome({ goal: 'risk', challenges: ['fomo'] })!.label, 'Build my risk checklist');
  assert.equal(mentorWelcome({ goal: 'unsure', challenges: ['fomo'] })!.label, 'Slow down under pressure');
  assert.match(mentorWelcome({ experience: 'new' })!.prompt, /start learning/);
  assert.equal(mentorWelcome(undefined), undefined);
});

test('admin sign-in opens the admin home and customer sign-in honors a requested page', () => {
  const admin = { id: 'admin', adminAccess: true };
  const customer = { id: 'customer' };
  const calendar = '/calendar?event=12345678-0123-4567-890a-bcdef0123456';
  assert.equal(postLoginDestination(admin, calendar), '/admin');
  assert.equal(postLoginDestination(admin, '/ai-copilot'), '/admin');
  assert.equal(postLoginDestination(customer, calendar), calendar);
  assert.equal(postLoginDestination(customer, '/ai-copilot'), '/ai-copilot');
});
