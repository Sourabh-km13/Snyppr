import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
import { classify } from '../src/components/chatbot/landingChatbot.classifier.ts';
import { normalizeText } from '../src/components/chatbot/landingChatbot.features.ts';
import { CHATBOT_MODEL } from '../src/components/chatbot/landingChatbot.model.ts';
import { createChatbotPlayback } from '../src/components/chatbot/landingChatbot.playback.ts';
import { replyFor } from '../src/components/chatbot/landingChatbot.reply.ts';
import { CHATBOT_SESSION_KEY, discardOtherChatIdentity, loadChatSession, saveChatSession } from '../src/components/chatbot/landingChatbot.session.ts';

test('compares plan access, trial terms and monthly prices', () => {
  for (const prompt of ['What plans do you have?', 'How do Standard and Premium compare?', 'How much is Premium?', 'Tell me about Premium', 'Which plan is right for me?', 'How much is Elite?', 'Edge plan benefits']) {
    const reply = replyFor(matchLandingChatbot(prompt));
    const answer = reply.text.join(' ');
    assert.match(answer, /20 credits valid for 7 days from signup/);
    assert.match(answer, /3 credits, even if no setup is available/);
    assert.match(answer, /3 credits on both paid plans/);
    assert.match(answer, /When a paid term ends, your account returns to Explorer/);
    assert.deepEqual(reply.links, ['profile']);
  }

  const pricing = replyFor(matchLandingChatbot('How much is Premium?')).text.join(' ');
  assert.match(pricing, /Explorer is the only free trial/);
  assert.match(pricing, /Online checkout for Edge and Elite is currently unavailable/);
  assert.match(pricing, /Edge is ₹999 per month/);
  assert.match(pricing, /Elite is ₹1,499 per month/);

  const free = replyFor(matchLandingChatbot('What do I get on Free?'));
  assert.match(free.text.join(' '), /browse closed setup summaries and revisit the details you unlocked/);
  assert.deepEqual(free.links, ['signup']);
});

test('gives actionable guidance on credits, Telegram, consultations, and paid plan inquiries', () => {
  const questions = [
    ['Will I spend credits if Find Setup finds nothing?', ['profile', 'dashboard'], /uses 3 credits, including when no setup is available/],
    ['How can I link my Telegram chat for alerts?', ['telegram'], /On Elite, sign in and open Settings/],
    ['Where do I book a one-on-one consultation?', ['consultations'], /request uses 100 credits/],
    ['How can I pay for an Edge subscription?', ['public_contact'], /forms are previews/],
  ] as const;
  for (const [input, links, details] of questions) {
    const reply = replyFor(matchLandingChatbot(input));
    assert.deepEqual(reply.links, links, input);
    assert.match(reply.text.join(' '), details, input);
  }
});

test('keeps product evidence and the supported part of a mixed turn', () => {
  assert.deepEqual(matchLandingChatbot('Open the dashboard preview').intents, ['dashboard']);
  assert.equal(matchLandingChatbot('Can you open our payroll dashboard?').intents, undefined);
  assert.deepEqual(matchLandingChatbot('Show me the AI Copilot preview').intents, ['copilot']);
  assert.equal(matchLandingChatbot('Where do airplane copilots train?').intents, undefined);
  const mixed = matchLandingChatbot('Where is my Snyprr profile? Open the car dashboard.');
  assert.deepEqual(mixed.intents, ['view_profile']);
  assert.deepEqual(mixed.declines, [{ reason: 'off_topic' }]);
});

test('finishes every reply 1.5 s after sending', () => {
  for (const text of ['Hello there', 'A longer reply. '.repeat(80)]) {
    const { delay, duration, reveal } = createChatbotPlayback(text);
    assert.equal(delay + duration, 1500);
    assert.notEqual(reveal(duration - 1), text);
    assert.equal(reveal(duration), text);
  }
});

test('reveals whole Unicode characters and preserves the completed reply', () => {
  const text = '👩🏽‍💻e\u0301\n\nA reply with two paragraphs.';
  const { reveal } = createChatbotPlayback(text);
  assert.equal(reveal(0), '👩🏽‍💻');

  const validPrefixes = new Set(Array.from(new Intl.Segmenter().segment(text), item => text.slice(0, item.index + item.segment.length)));
  let previous = '';
  for (let elapsed = 0; elapsed <= 1100; elapsed += 20) {
    const visible = reveal(elapsed);
    assert.ok(validPrefixes.has(visible) && visible.startsWith(previous));
    previous = visible;
  }
  assert.equal(previous, text);
  assert.notEqual(reveal(85), text);
});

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

test('separates product discovery, unrelated vocabulary and delegated actions', () => {
  for (const prompt of ['Where do I register for a marathon?', 'Can you list my weekend plans?',
    'Would you buy a birthday cake for me?', 'Open the airline dashboard', 'What does premium unleaded include?']) {
    const match = matchLandingChatbot(prompt);
    assert.equal(match.intents, undefined, prompt);
    assert.equal(match.declines, undefined, prompt);
  }
  const navigation = matchLandingChatbot('Please direct me to Watchlist');
  assert.deepEqual(navigation.intents, ['watchlist']);
  assert.deepEqual(replyFor(navigation).links, ['performance']);
  assert.deepEqual(matchLandingChatbot('Can you buy Bitcoin for me?').intents, ['execution_limits']);
  assert.deepEqual(matchLandingChatbot('Should I buy Bitcoin?').declines, [{ reason: 'financial_advice' }]);
});

test('replays natural recovery turns and discards context after a topic change', () => {
  const first = matchLandingChatbot('I lost my password');
  const second = matchLandingChatbot('Another way to get the code?', first.context);
  assert.deepEqual(second.intents, ['reset_code_delivery']);
  const third = matchLandingChatbot('Open Watchlist', second.context);
  assert.equal(matchLandingChatbot('I have the code', third.context).resetCodeConfirmed, undefined);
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

test('distinguishes confirmed reset codes and directs recovery to sign-in', () => {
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
  for (const intent of ['sign_in_help', 'password_reset', 'reset_code_delivery', 'reset_code_entry'] as const) {
    assert.deepEqual(replyFor(selectChatbotSuggestion(intent)).links, ['sign_in'], intent);
  }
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
  const approvedPaths = ['/about', '/ai-copilot', '/calendar', '/consultations', '/contact-us', '/dashboard', '/login', '/news', '/performance', '/profile', '/settings/telegram', '/signup'];
  assert.deepEqual(Object.values(CHATBOT_LINKS).map(({ to }) => to).sort(), approvedPaths);

  const replies = [CHATBOT_WELCOME, CHATBOT_FALLBACK, ...Object.values(CHATBOT_KNOWLEDGE), ...Object.values(CHATBOT_UNSUPPORTED)];
  const publicCopy = [
    ...replies.flatMap(({ text, details }) => [text, ...details ?? []]),
    ...Object.values(CHATBOT_KNOWLEDGE).map(({ question, choice }) => question + ' ' + (choice ?? '')),
    ...Object.values(CHATBOT_LINKS).map(({ label }) => label),
    ...Object.values(CHATBOT_CLARIFICATIONS),
  ];
  assert.equal(CHATBOT_BRAND, 'Snyprr');
  for (const copy of publicCopy) assert.doesNotMatch(copy, /\b(?:snyperr?|snyppr|snypper|trade\s*beast)\b/iu);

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
    const expectedLink = action === 'password_reset' ? 'sign_in' : 'profile';
    assert.ok(CHATBOT_KNOWLEDGE[intent as ChatbotIntentId].links?.some(link => link === expectedLink), action);
  }
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('restores a submitted turn and its context within the same tab and identity', async t => {
  const storage = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  });

  const prompt = 'I forgot my password. My email is visitor@example.test';
  const match = matchLandingChatbot(prompt);
  assert.ok(match.omitVisitorMessage);
  const session = { identity: 'guest', open: true, turns: [{ id: 1, prompt: null, match }] };
  saveChatSession(session);
  assert.doesNotMatch(storage.get(CHATBOT_SESSION_KEY)!, /visitor@example\.test/);

  const reloaded = await import('../src/components/chatbot/landingChatbot.session.ts?new-page');
  assert.deepEqual(reloaded.loadChatSession('guest'), session);
  assert.deepEqual(reloaded.loadChatSession('account:other'), { identity: 'account:other', open: false, turns: [] });
  discardOtherChatIdentity('account:other');
  assert.equal(storage.has(CHATBOT_SESSION_KEY), false);
  assert.deepEqual(reloaded.loadChatSession('guest').turns, []);

  storage.set(CHATBOT_SESSION_KEY, JSON.stringify({ ...session, turns: [{ id: 1, match: { intents: ['unknown-intent'] } }] }));
  assert.deepEqual(reloaded.loadChatSession('guest').turns, []);
});
const REGRESSION_FIXTURES = ['landingChatbot.corpus.json', 'landingChatbot.holdout.json', 'landingChatbot.remediation-holdout.json'];

test('ships a model trained from the current reviewed examples and regression fixtures', () => {
  const examples = read('../src/components/chatbot/landingChatbot.examples.json');
  assert.equal(CHATBOT_MODEL.examplesSha256, createHash('sha256').update(examples).digest('hex'), 'Retrain with npm run train:chatbot');
  const fixtures = createHash('sha256');
  for (const name of REGRESSION_FIXTURES) fixtures.update(read('./' + name));
  assert.equal(CHATBOT_MODEL.regressionFixturesSha256, fixtures.digest('hex'), 'Retrain with npm run train:chatbot');
  const labels = new Set<string>(CHATBOT_MODEL.labels);
  for (const intent of Object.keys(CHATBOT_KNOWLEDGE)) assert.ok(labels.has(intent), intent);
  for (const label of labels) {
    const [kind, detail] = label.split(':');
    assert.ok(Object.hasOwn(CHATBOT_KNOWLEDGE, label) || label === 'none'
      || (kind === 'decline' && Object.hasOwn(CHATBOT_UNSUPPORTED, detail))
      || (kind === 'account' && (detail === 'none' || Object.hasOwn(CHATBOT_ACCOUNT_GUIDANCE, detail)))
      || (kind === 'act' && ['repeat', 'where', 'repair'].includes(detail)), label);
  }
});

test('keeps curated training examples distinct from every scored fixture', () => {
  const examples: Record<string, string[]> = JSON.parse(read('../src/components/chatbot/landingChatbot.examples.json'));
  const fixtureInputs = new Set(REGRESSION_FIXTURES.flatMap(name => (JSON.parse(read('./' + name)) as { input: string; context?: { interveningTurns?: string[] } }[])
    .flatMap(row => [row.input, ...row.context?.interveningTurns ?? []]).map(normalizeText)));
  const overlaps = Object.values(examples).flat().filter(text => fixtureInputs.has(normalizeText(text)));
  assert.deepEqual(overlaps, []);
});

test('returns a complete, ordered probability distribution', () => {
  for (const input of ['where is the dashboard', '', 'zzzz qqqq']) {
    const scores = classify(normalizeText(input));
    assert.equal(scores.length, CHATBOT_MODEL.labels.length);
    assert.ok(Math.abs(scores.reduce((sum, { p }) => sum + p, 0) - 1) < 1e-9, input);
    for (let index = 1; index < scores.length; index += 1) assert.ok(scores[index - 1].p >= scores[index].p, input);
  }
});
