import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CHATBOT_ACCOUNT_GUIDANCE,
  CHATBOT_BRAND,
  CHATBOT_CLARIFICATIONS,
  CHATBOT_FALLBACK,
  CHATBOT_KNOWLEDGE,
  CHATBOT_LINKS,
  CHATBOT_UNSUPPORTED,
  CHATBOT_WELCOME,
  type ChatbotIntentId,
} from '../src/components/chatbot/landingChatbot.knowledge.ts';
import {
  CHATBOT_INPUT_LIMIT,
  matchLandingChatbot,
  selectChatbotSuggestion,
} from '../src/components/chatbot/landingChatbot.matcher.ts';

test('resolves declared aliases and substantive suggestion questions', async t => {
  for (const [intent, { question, aliases, topic }] of Object.entries(CHATBOT_KNOWLEDGE)) {
    if (!topic) continue;
    await t.test(intent, () => {
      for (const input of [question, ...aliases ?? []]) {
        assert.deepEqual(matchLandingChatbot(input).intents, [intent], input);
      }
    });
  }
});

test('normalizes Unicode and matches explicit navigation', () => {
  assert.deepEqual(matchLandingChatbot('  ＳＩＧＮ   ＩＮ！  ').intents, ['sign_in']);
  assert.deepEqual(matchLandingChatbot('Where can I find AI–Copilot?').intents, ['copilot']);
  assert.deepEqual(matchLandingChatbot('I can’t log in at all').intents, ['sign_in_help']);
  assert.deepEqual(matchLandingChatbot('What is Snyprr.ai?').intents, ['about']);
});

test('keeps contact and credential markers out of result data while giving safe guidance', () => {
  for (const marker of [
    'chat-check@example.test',
    '+1 (202) 555-0147',
    'OTP:123456',
    'my password is test-fixture',
    'passcode="sample phrase"',
  ]) {
    const actual = matchLandingChatbot(marker + '; how do I reset my password?');
    assert.equal(actual.omitVisitorMessage, true, marker);
    assert.deepEqual(actual.intents, ['password_reset'], marker);
    assert.ok(!JSON.stringify(actual).includes(marker), marker);
  }
  assert.deepEqual(matchLandingChatbot('Marker@example.test').declines, [{ reason: 'personal_information' }]);
  assert.equal(matchLandingChatbot('My password is wrong').omitVisitorMessage, false);
});

test('preserves refusal when support and advice appear with a product intent', () => {
  const actual = matchLandingChatbot('Where is AI Copilot and should I short ABCD? Also, give me your support email.');
  assert.deepEqual(actual.intents, ['copilot']);
  assert.deepEqual(actual.declines, [{ reason: 'financial_advice' }, { reason: 'support_unavailable' }]);
  assert.deepEqual(actual.context, { topic: 'copilot' });
  assert.deepEqual(matchLandingChatbot('Recomend a stock to hold next week').declines, [{ reason: 'financial_advice' }]);
});

test('never supplies a direct reset action from an unconfirmed or negated code reference', () => {
  const recovery = selectChatbotSuggestion('password_reset').context;
  for (const input of [
    'Where do I enter the reset code?',
    'I don’t have the reset code',
    'I got the email, what do I do?',
    'If I have a reset code later, where do I enter it?',
  ]) {
    assert.equal(matchLandingChatbot(input, recovery).resetCodeConfirmed, undefined, input);
  }
  assert.equal(matchLandingChatbot('I already have my reset code', recovery).resetCodeConfirmed, true);
  assert.equal(selectChatbotSuggestion('reset_code_entry').resetCodeConfirmed, true);
  assert.ok(!CHATBOT_KNOWLEDGE.reset_code_entry.links?.includes('reset_form'));
});

test('one acknowledgment preserves context, while repeated acknowledgments and topic changes clear it', () => {
  const plans = selectChatbotSuggestion('plans').context;
  const acknowledgment = matchLandingChatbot('Thanks!', plans);
  assert.deepEqual(matchLandingChatbot('How much?', acknowledgment.context).intents, ['plan_details']);
  assert.deepEqual(matchLandingChatbot('Thanks again, goodbye!', acknowledgment.context).context, {});
  assert.deepEqual(matchLandingChatbot('Thanks', acknowledgment.context).context, {});
  const changed = matchLandingChatbot('Forgot my password', acknowledgment.context);
  assert.deepEqual(matchLandingChatbot('Where do I see it?', changed.context).clarification?.options,
    ['reset_code_delivery', 'reset_code_entry']);
  assert.deepEqual(matchLandingChatbot('Tell me a joke', plans).context, {});
});

test('does not let navigation cues, false substrings or uncorroborated typos select a product topic', () => {
  for (const input of [
    'Professionalism in the classroom', 'What is sniper?', 'How do copilots train?', 'standrad', 'passwrod',
    'Where can I find the dashboarx and coopilot?', 'Please open the cooppilot', 'Premium quality rice',
    'Does Snyper offer internships?', 'Where is the dashboard in our payroll app?',
    'How many plants can I grow?', '¿Cómo funciona?', 'fintechsnyper', '🙂',
  ]) {
    assert.deepEqual(matchLandingChatbot(input), { omitVisitorMessage: false, context: {} }, input);
  }
});

test('bounds input and leaves markup-like input unclassified', () => {
  const exact = 'pricing'.padEnd(CHATBOT_INPUT_LIMIT);
  assert.deepEqual(matchLandingChatbot(exact).intents, ['plan_details']);
  assert.deepEqual(matchLandingChatbot(exact + ' '), { omitVisitorMessage: true, context: {} });
  assert.deepEqual(matchLandingChatbot('<img src="example" onerror="example">'), { omitVisitorMessage: false, context: {} });
});

test('returns deterministic, closed result data across repeated calls', () => {
  const context = selectChatbotSuggestion('plans').context;
  const expected = matchLandingChatbot('How much?', context);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.deepEqual(matchLandingChatbot('How much?', context), expected);
  }
});

test('curated content has approved actions, current source paths, and consistent branding', () => {
  const router = readFileSync(new URL('../src/app/router/Router.tsx', import.meta.url), 'utf8');
  const routes = new Set(Array.from(router.matchAll(/\bpath: '([^']+)'/gu), ([, path]) => path));
  const approvedPaths = ['/about', '/ai-copilot', '/dashboard', '/forgot-password', '/login', '/profile', '/reset-password', '/signup', '/subscriptions', '/watchlist'];
  assert.deepEqual(Object.values(CHATBOT_LINKS).map(({ to }) => to).sort(), approvedPaths);

  const replies = [CHATBOT_WELCOME, CHATBOT_FALLBACK, ...Object.values(CHATBOT_KNOWLEDGE), ...Object.values(CHATBOT_UNSUPPORTED)];
  const publicCopy = [
    ...replies.map(({ text }) => text),
    ...Object.values(CHATBOT_KNOWLEDGE).map(({ question, choice }) => question + ' ' + (choice ?? '')),
    ...Object.values(CHATBOT_LINKS).map(({ label }) => label),
    ...Object.values(CHATBOT_CLARIFICATIONS),
  ];
  assert.equal(CHATBOT_BRAND, 'Snyperr');
  for (const copy of publicCopy) assert.doesNotMatch(copy, /\b(?:snyper|snyprr|trade\s*beast)\b/iu);

  for (const route of Object.values(CHATBOT_LINKS)) assert.ok(routes.has(route.to), route.to);
  for (const reply of replies) {
    assert.ok(reply.text.trim());
    for (const suggestion of reply.suggestions ?? []) assert.ok(Object.hasOwn(CHATBOT_KNOWLEDGE, suggestion), suggestion);
    for (const link of reply.links ?? []) assert.ok(Object.hasOwn(CHATBOT_LINKS, link), link);
  }
  for (const { sources } of Object.values(CHATBOT_KNOWLEDGE)) {
    assert.ok(sources.length);
    for (const source of sources) assert.ok(existsSync(new URL('../../' + source.split('#')[0], import.meta.url)), source);
  }
  for (const [action, intent] of Object.entries(CHATBOT_ACCOUNT_GUIDANCE)) {
    assert.ok(CHATBOT_KNOWLEDGE[intent as ChatbotIntentId].links?.some(link => link === action), action);
  }
});
