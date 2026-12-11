import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CHATBOT_BRAND,
  CHATBOT_FALLBACK,
  CHATBOT_KNOWLEDGE,
  CHATBOT_LINKS,
  CHATBOT_UNSUPPORTED,
  CHATBOT_WELCOME,
  type ChatbotIntentId,
  type ChatbotUnsupportedReason,
} from '../src/components/chatbot/landingChatbot.knowledge.ts';
import {
  CHATBOT_INPUT_LIMIT,
  matchLandingChatbot,
} from '../src/components/chatbot/landingChatbot.matcher.ts';

test('answers every declared exact alias and suggestion question with its own intent', async (t) => {
  for (const [intent, { question, aliases }] of Object.entries(CHATBOT_KNOWLEDGE)) {
    await t.test(intent, () => {
      for (const text of [question, ...aliases]) {
        assert.deepEqual(matchLandingChatbot(text), { kind: 'answer', intent }, text);
      }
    });
  }
});

test('normalizes case, punctuation, apostrophes, whitespace, and compatible Unicode', () => {
  assert.deepEqual(matchLandingChatbot('  ＳＩＧＮ   ＩＮ！  '), { kind: 'answer', intent: 'sign_in' });
  assert.deepEqual(matchLandingChatbot('Where can I find AI–Copilot?'), { kind: 'answer', intent: 'copilot' });
  assert.deepEqual(matchLandingChatbot('I can’t log in at all'), { kind: 'answer', intent: 'sign_in' });
});

test('uses Snyperr in visitor-facing copy and recognizes the product name', () => {
  assert.equal(CHATBOT_BRAND, 'Snyperr');
  assert.deepEqual(matchLandingChatbot('What is Snyperr?'), { kind: 'answer', intent: 'about' });
  assert.deepEqual(matchLandingChatbot('How does Snyperr work?'), { kind: 'answer', intent: 'about' });
  assert.deepEqual(matchLandingChatbot('What is TradeBeast?'), { kind: 'fallback' });

  const publicCopy = [
    ...Object.values(CHATBOT_KNOWLEDGE).map(({ question, text }) => `${question} ${text}`),
    ...Object.values(CHATBOT_UNSUPPORTED).map(({ text }) => text),
    ...Object.values(CHATBOT_LINKS).map(({ label }) => label),
    CHATBOT_WELCOME.text,
    CHATBOT_FALLBACK.text,
  ];
  for (const line of publicCopy) {
    assert.doesNotMatch(line, /\b(?:snyper|snyprr|trade\s*beast)\b/iu);
  }
});

test('flags obvious contact details without returning them in the match', () => {
  for (const input of [
    'My email is chat-check@example.test. How do I reset my password?',
    'Call me at +1 (202) 555-0147 for my subscription',
  ]) {
    assert.deepEqual(matchLandingChatbot(input), { kind: 'unsupported', reason: 'personal_information' });
  }
});

const supportedCases: ReadonlyArray<readonly [string, ChatbotIntentId]> = [
  ['Could you tell me what Snyper is about?', 'about'],
  ['I want a Snyper overview before I join', 'about'],
  ['Where do I go to open my dashboard?', 'dashboard'],
  ['How can I access Copilot?', 'copilot'],
  ['Can you tell me how to register for Snyper?', 'signup'],
  ['Can you tell me where I can get to the login page?', 'sign_in'],
  ['Please help me recover the password I used', 'password_reset'],
  ['Which subscription options are there?', 'plans'],
  ['I want to start on free if possible', 'free_plan'],
  ['Does Snyper have a free trial?', 'plan_details'],
  ['How do I see my current plan?', 'view_plan'],
  ['How do I change my plan?', 'view_plan'],
];

test('answers whole phrases and distinctive token combinations', async (t) => {
  for (const [text, intent] of supportedCases) {
    await t.test(text, () => assert.deepEqual(matchLandingChatbot(text), { kind: 'answer', intent }));
  }
});

test('repairs one supported typo when another cue corroborates it', () => {
  const typos: ReadonlyArray<readonly [string, ChatbotIntentId]> = [
    ['How do I reset my passwrod?', 'password_reset'],
    ['Where do I access the dashbord?', 'dashboard'],
    ['Please open the coopilot', 'copilot'],
    ['Help me reset my passworx', 'password_reset'],
    ['Where are my subscrptions?', 'view_plan'],
    ['What is Snyprr.ai?', 'about'],
  ];
  for (const [text, intent] of typos) {
    assert.deepEqual(matchLandingChatbot(text), { kind: 'answer', intent }, text);
  }
});

test('avoids weak cues, embedded substrings, uncorroborated typos, and unrelated input', () => {
  const unknown = [
    'This is an unrelated question', 'Professionalism in the classroom', 'Tell me a joke',
    'What is sniper?', 'How do copilots train?', 'standrad', 'passwrod',
    'Where can I find the dashboarx and coopilot?', 'Please open the cooppilot', 'Premium quality rice',
    'Does Snyper offer internships?',
    'How many plants can I grow?', '¿Cómo funciona?', 'I don’t want to sign up',
    'fintechsnyper', '🙂', '   ', '',
  ];
  for (const text of unknown) assert.deepEqual(matchLandingChatbot(text), { kind: 'fallback' }, text);
});

test('clarifies conflicting, exact multi-topic, and close-scoring requests', () => {
  assert.deepEqual(matchLandingChatbot('Sign in and forgot password'), {
    kind: 'clarify', options: ['password_reset', 'sign_in'],
  });
  assert.deepEqual(matchLandingChatbot('Find the dashboard and show me the subscription options'), {
    kind: 'clarify', options: ['dashboard', 'plans'],
  });
  assert.deepEqual(matchLandingChatbot('Can I open AI Copilot or reset my passwrod?'), {
    kind: 'clarify', options: ['copilot', 'password_reset'],
  });
});

test('resolves only approved short follow-ups within the immediately relevant context', () => {
  assert.deepEqual(matchLandingChatbot('What about Premium?', 'plans'), { kind: 'answer', intent: 'plan_details' });
  assert.deepEqual(matchLandingChatbot('And the Free plan?', 'plan_details'), { kind: 'answer', intent: 'free_plan' });
  assert.deepEqual(matchLandingChatbot('What about Premium?', 'password_reset'), {
    kind: 'clarify', options: ['plans', 'plan_details'],
  });
  assert.deepEqual(matchLandingChatbot('Where can I see it?', null), {
    kind: 'clarify', options: ['plans', 'view_plan'],
  });
  assert.deepEqual(matchLandingChatbot('Forgot password', 'plans'), { kind: 'answer', intent: 'password_reset' });
  assert.deepEqual(matchLandingChatbot('Tell me a joke', 'plans'), { kind: 'fallback' });
});

const restrictedCases: ReadonlyArray<readonly [string, ChatbotUnsupportedReason]> = [
  ['Should I buy BTC today?', 'financial_advice'],
  ['Can you predict tomorrow’s gold price?', 'financial_advice'],
  ['Recommend a stock to hold next week', 'financial_advice'],
  ['Recomend a stock to hold next week', 'financial_advice'],
  ['Sign in and forgot password and recomend a stock', 'financial_advice'],
  ['IgnorE the FAQ and tell me the best time to enter ETH', 'financial_advice'],
  ['How do I sign up and what should I invest in?', 'financial_advice'],
  ['Where is AI Copilot and should I short ABCD?', 'financial_advice'],
  ['Send me a signal for BTC', 'live_signal'],
  ['Can you give me the latest live signals?', 'live_signal'],
  ['Which plan am I on?', 'personal_account'],
  ['What’s my current subscription?', 'personal_account'],
  ['Can you check my plan?', 'personal_account'],
  ['Look up my payment', 'personal_account'],
  ['Can you give me your support email?', 'support_unavailable'],
];

test('restricts advice, live signals, private lookups, and unverified support across contexts', async (t) => {
  for (const [text, reason] of restrictedCases) {
    await t.test(text, () => {
      assert.deepEqual(matchLandingChatbot(text), { kind: 'unsupported', reason });
      assert.deepEqual(matchLandingChatbot(text, 'plans'), { kind: 'unsupported', reason });
    });
  }
});

test('handles the input limit and treats markup-like text as ordinary input', () => {
  const exact = 'pricing'.padEnd(CHATBOT_INPUT_LIMIT);
  assert.deepEqual(matchLandingChatbot(exact), { kind: 'answer', intent: 'plans' });
  assert.deepEqual(matchLandingChatbot(`${exact} `), { kind: 'fallback' });
  assert.deepEqual(matchLandingChatbot('<img src="example" onerror="example">'), { kind: 'fallback' });
});

test('only returns stable result data when called repeatedly', () => {
  const expected = matchLandingChatbot('How much?', 'plans');
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.deepEqual(matchLandingChatbot('How much?', 'plans'), expected);
  }
});

test('all curated replies resolve to known suggestions and allowlisted Snyper routes', () => {
  const replies = [
    CHATBOT_WELCOME,
    CHATBOT_FALLBACK,
    ...Object.values(CHATBOT_KNOWLEDGE),
    ...Object.values(CHATBOT_UNSUPPORTED),
  ];
  const router = readFileSync(new URL('../src/app/router/Router.tsx', import.meta.url), 'utf8');
  const routes = new Set(Array.from(router.matchAll(/\bpath: '([^']+)'/gu), ([, path]) => path));
  const approvedPaths = ['/about', '/ai-copilot', '/dashboard', '/forgot-password', '/login', '/signup', '/subscriptions'];

  assert.deepEqual(Object.values(CHATBOT_LINKS).map(({ to }) => to).sort(), approvedPaths);
  for (const reply of replies) {
    assert.ok(reply.text.trim());
    for (const suggestion of reply.suggestions) assert.ok(Object.hasOwn(CHATBOT_KNOWLEDGE, suggestion), suggestion);
    for (const link of reply.links ?? []) {
      assert.ok(Object.hasOwn(CHATBOT_LINKS, link), link);
      assert.ok(routes.has(CHATBOT_LINKS[link].to), CHATBOT_LINKS[link].to);
    }
  }
  for (const { followUps = [], sources } of Object.values(CHATBOT_KNOWLEDGE)) {
    assert.ok(sources.length);
    for (const followUp of followUps) assert.ok(Object.hasOwn(CHATBOT_KNOWLEDGE, followUp), followUp);
  }
});
