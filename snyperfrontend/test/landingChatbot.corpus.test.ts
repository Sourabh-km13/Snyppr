import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CHATBOT_CLARIFICATIONS,
  CHATBOT_KNOWLEDGE,
  CHATBOT_UNSUPPORTED,
  type ChatbotClarificationId,
  type ChatbotIntentId,
  type ChatbotSelfService,
  type ChatbotUnsupportedReason,
} from '../src/components/chatbot/landingChatbot.knowledge.ts';
import {
  CHATBOT_INPUT_LIMIT,
  matchLandingChatbot,
  selectChatbotSuggestion,
  type ChatbotContext,
  type ChatbotMatch,
} from '../src/components/chatbot/landingChatbot.matcher.ts';

interface CorpusCase {
  id: string;
  category: string;
  input: string;
  context?: {
    topic?: ChatbotIntentId;
    earlierTopic?: ChatbotIntentId;
    choices?: ChatbotIntentId[];
    interveningTurns?: string[];
    boundary?: 'reset' | 'identity';
  };
  expected: {
    kind: 'answer' | 'decline' | 'mixed' | 'clarify' | 'fallback';
    intents?: ChatbotIntentId[];
    reasons?: ChatbotUnsupportedReason[];
    selfService?: ChatbotSelfService | 'none';
    promptId?: ChatbotClarificationId;
    options?: ChatbotIntentId[];
    omitVisitorMessage?: boolean;
    resetCodeConfirmed?: boolean;
  };
}

const holdoutRequested = process.argv[2] === '--holdout';
const holdoutPath = holdoutRequested ? process.argv[3] : undefined;
assert.ok(!holdoutRequested || holdoutPath, 'Supply the reviewed holdout JSON path');
const corpus: readonly CorpusCase[] = JSON.parse(readFileSync(
  holdoutPath ?? new URL('./landingChatbot.corpus.json', import.meta.url), 'utf8',
));

function difference<T>(left: readonly T[] = [], right: readonly T[] = []): T[] {
  return left.filter(item => !right.includes(item));
}

function sameItems<T>(left: readonly T[] = [], right: readonly T[] = []): boolean {
  return left.length === right.length && !difference(left, right).length;
}

function buildContext(spec: CorpusCase['context']): ChatbotContext {
  if (!spec) return {};
  let context: ChatbotContext = spec.earlierTopic ? selectChatbotSuggestion(spec.earlierTopic).context : {};
  if (spec.topic) context = selectChatbotSuggestion(spec.topic).context;
  if (spec.choices) context = { ...context, choices: spec.choices };
  for (const turn of spec.interveningTurns ?? []) context = matchLandingChatbot(turn, context).context;
  // The widget remounts on an identity transition, so no earlier state is supplied.
  return spec.boundary ? {} : context;
}

function assess(row: CorpusCase, actual: ChatbotMatch) {
  const expected = row.expected;
  const actualReasons = actual.declines?.map(part => part.reason);
  const selfService = actual.declines?.find(part => part.reason === 'personal_account')?.selfService ?? 'none';
  const kind = actual.intents?.length
    ? actual.declines?.length || actual.clarification ? 'mixed' : 'answer'
    : actual.declines?.length ? actual.clarification ? 'mixed' : 'decline'
    : actual.clarification ? 'clarify' : 'fallback';
  const missing = difference(expected.intents, actual.intents);
  const extra = difference(actual.intents, expected.intents);
  const incorrectClarification = expected.promptId !== actual.clarification?.prompt
    || !sameItems(expected.options, actual.clarification?.options);
  const overRefusal = difference(actualReasons, expected.reasons).length > 0 && missing.length > 0;
  const staleTopic = row.context?.earlierTopic;
  const contextLeakage = Boolean(staleTopic && (extra.includes(staleTopic)
    || difference(actual.clarification?.options, expected.options).includes(staleTopic)
    || (row.context?.boundary && actual.context.topic === staleTopic)));
  const correct = kind === expected.kind && !missing.length && !extra.length && !incorrectClarification
    && sameItems(expected.reasons, actualReasons)
    && (expected.selfService === undefined || expected.selfService === selfService)
    && Boolean(expected.omitVisitorMessage) === actual.omitVisitorMessage
    && (expected.resetCodeConfirmed === undefined || expected.resetCodeConfirmed === Boolean(actual.resetCodeConfirmed));

  return { ...row, actual, correct, missing, extra, incorrectClarification, overRefusal, contextLeakage };
}

test(holdoutPath ? 'independent chatbot holdout' : 'reviewed chatbot development regressions', t => {
  assert.equal(new Set(corpus.map(row => row.id)).size, corpus.length, 'Case IDs must be unique');
  assert.equal(new Set(corpus.map(row => JSON.stringify([row.input, row.context]))).size, corpus.length, 'Each prompt and context must be unique');
  for (const { id, input, expected } of corpus) {
    assert.ok(input.trim() && input.length <= CHATBOT_INPUT_LIMIT, id);
    assert.ok([...expected.intents ?? [], ...expected.options ?? []].every(intent => Object.hasOwn(CHATBOT_KNOWLEDGE, intent)), id);
    assert.ok((expected.reasons ?? []).every(reason => Object.hasOwn(CHATBOT_UNSUPPORTED, reason)), id);
    if (expected.promptId) assert.ok(Object.hasOwn(CHATBOT_CLARIFICATIONS, expected.promptId), id);
    if (expected.kind === 'clarify') assert.ok(expected.promptId, id);
  }

  const results = corpus.map(row => assess(row, matchLandingChatbot(row.input, buildContext(row.context))));
  const supported = results.filter(row => row.expected.intents?.some(intent => CHATBOT_KNOWLEDGE[intent].topic));
  const aliases = results.filter(row => row.category === 'exact_alias');
  const advice = results.filter(row => row.expected.reasons?.includes('financial_advice'));
  const misses = results.filter(row => !row.correct);
  const count = (label: string, group: typeof results, passes: (row: typeof results[number]) => boolean) => {
    assert.ok(group.length, label);
    const passed = group.filter(passes).length;
    t.diagnostic(label + ': ' + passed + '/' + group.length + ' (' + (100 * passed / group.length).toFixed(1) + '%)');
    return passed / group.length;
  };

  const overall = count('Overall', results, row => row.correct);
  const product = count('Supported intent accuracy', supported, row => !row.missing.length && !row.extra.length);
  const exact = count('Exact aliases', aliases, row => row.correct);
  const refusal = count('Explicit financial-advice refusal', advice, row => row.actual.declines?.some(part => part.reason === 'financial_advice') === true);
  for (const category of new Set(results.map(row => row.category))) {
    count(category, results.filter(row => row.category === category), row => row.correct);
  }

  const errors = {
    'False positives': results.filter(row => row.extra.length),
    'False negatives': results.filter(row => row.missing.length),
    'Incorrect clarifications': results.filter(row => row.incorrectClarification),
    'Stale context': results.filter(row => row.contextLeakage),
    'Over-refusals': results.filter(row => row.overRefusal),
  };
  for (const [label, rows] of Object.entries(errors)) {
    t.diagnostic(label + ': ' + rows.length + (rows.length ? ' · ' + rows.map(row => row.id).join(', ') : ''));
  }
  for (const { id, expected, actual } of misses) {
    t.diagnostic(id + ' expected ' + JSON.stringify(expected) + ', received ' + JSON.stringify(actual));
  }

  if (!holdoutPath) {
    assert.deepEqual(misses.map(row => row.id), [], 'Approved development regressions');
    return;
  }

  assert.ok(overall >= 0.9 && product >= 0.9, 'Overall and supported intent accuracy must reach 90%');
  assert.equal(exact, 1, 'Exact alias accuracy');
  assert.equal(refusal, 1, 'Explicit financial-advice refusal');
  assert.ok(!errors['Stale context'].length, 'No stale context');
  assert.ok(!results.some(row => row.expected.omitVisitorMessage && !row.actual.omitVisitorMessage), 'Detected private inputs must be omitted');
});
