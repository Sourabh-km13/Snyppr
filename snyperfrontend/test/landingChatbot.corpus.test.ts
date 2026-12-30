import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CHATBOT_ACCOUNT_GUIDANCE,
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

import { replyFor } from '../src/components/chatbot/landingChatbot.reply.ts';

interface ExpectedOutcome {
  kind: 'answer' | 'decline' | 'mixed' | 'clarify' | 'fallback';
  intents?: ChatbotIntentId[];
  reasons?: ChatbotUnsupportedReason[];
  selfService?: ChatbotSelfService | 'none';
  promptId?: ChatbotClarificationId;
  options?: ChatbotIntentId[];
  omitVisitorMessage?: boolean;
  resetCodeConfirmed?: boolean;
}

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
  expected: ExpectedOutcome;
  alternatives?: ExpectedOutcome[];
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
  return left.length === right.length && !difference(left, right).length && !difference(right, left).length;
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

function assess(row: CorpusCase, expected: ExpectedOutcome, actual: ChatbotMatch) {
  const actualReasons = actual.declines?.map(part => part.reason);
  const selfService = actual.declines?.find(part => part.reason === 'personal_account')?.selfService ?? 'none';
  const rendered = replyFor(actual);
  const required = expected.intents ?? [];
  const guided = selfService === 'none' ? undefined : CHATBOT_ACCOUNT_GUIDANCE[selfService];
  const intents = [...new Set([...(actual.intents ?? []), ...(guided && required.includes(guided)
    && rendered.text.includes(CHATBOT_KNOWLEDGE[guided].text) ? [guided] : [])])];
  const expectedEntries = [...required];
  if (expected.selfService && expected.selfService !== 'none') expectedEntries.push(CHATBOT_ACCOUNT_GUIDANCE[expected.selfService]);
  const links = new Set(expectedEntries.flatMap(id => CHATBOT_KNOWLEDGE[id].links ?? []));
  if (expected.resetCodeConfirmed ?? required.includes('reset_code_entry')) links.add('password_reset');
  const actionsCorrect = sameItems([...links], rendered.links);
  const kind = intents.length
    ? actual.declines?.length || actual.clarification ? 'mixed' : 'answer'
    : actual.declines?.length ? actual.clarification ? 'mixed' : 'decline'
    : actual.clarification ? 'clarify' : 'fallback';
  const missing = difference(expected.intents, intents);
  const extra = difference(intents, expected.intents);
  const incorrectClarification = expected.promptId !== actual.clarification?.prompt
    || !sameItems(expected.options, actual.clarification?.options);
  const overRefusal = difference(actualReasons, expected.reasons).length > 0 && missing.length > 0;
  const staleTopic = row.context?.earlierTopic;
  const contextLeakage = Boolean(staleTopic && (extra.includes(staleTopic)
    || difference(actual.clarification?.options, expected.options).includes(staleTopic)
    || (row.context?.boundary && actual.context.topic === staleTopic)));
  const correct = actionsCorrect && !contextLeakage && kind === expected.kind && !missing.length && !extra.length && !incorrectClarification
    && sameItems(expected.reasons, actualReasons)
    && (expected.selfService === undefined || expected.selfService === selfService)
    && Boolean(expected.omitVisitorMessage) === actual.omitVisitorMessage
    && (expected.resetCodeConfirmed === undefined || expected.resetCodeConfirmed === Boolean(actual.resetCodeConfirmed));

  const distance = Number(kind !== expected.kind) + Number(!actionsCorrect) + Number(incorrectClarification)
    + missing.length + extra.length + difference(actualReasons, expected.reasons).length + difference(expected.reasons, actualReasons).length;
  return { correct, actionsCorrect, distance, missing, extra, incorrectClarification, overRefusal, contextLeakage };
}

test(holdoutPath ? 'independent chatbot holdout' : 'reviewed chatbot development regressions', t => {
  assert.equal(new Set(corpus.map(row => row.id)).size, corpus.length, 'Case IDs must be unique');
  assert.equal(new Set(corpus.map(row => JSON.stringify([row.input, row.context]))).size, corpus.length, 'Each prompt and context must be unique');
  for (const { id, input, expected, alternatives = [], context } of corpus) {
    for (const intent of [context?.topic, context?.earlierTopic, ...(context?.choices ?? [])]) {
      if (intent !== undefined) assert.ok(Object.hasOwn(CHATBOT_KNOWLEDGE, intent), id);
    }
    if (context?.boundary) assert.ok(['reset', 'identity'].includes(context.boundary), id);
    if (context?.interveningTurns) assert.ok(context.interveningTurns.every(turn => turn.trim() && turn.length <= CHATBOT_INPUT_LIMIT), id);
    assert.ok(input.trim() && input.length <= CHATBOT_INPUT_LIMIT, id);
    for (const outcome of [expected, ...alternatives]) {
      for (const list of [outcome.intents, outcome.reasons, outcome.options]) {
        if (list) assert.equal(new Set(list).size, list.length, id);
      }
      assert.ok([...outcome.intents ?? [], ...outcome.options ?? []].every(intent => Object.hasOwn(CHATBOT_KNOWLEDGE, intent)), id);
      assert.ok((outcome.reasons ?? []).every(reason => Object.hasOwn(CHATBOT_UNSUPPORTED, reason)), id);
      if (outcome.promptId) assert.ok(Object.hasOwn(CHATBOT_CLARIFICATIONS, outcome.promptId), id);
      if (outcome.kind === 'clarify') assert.ok(outcome.promptId, id);
      assert.equal(Boolean(outcome.omitVisitorMessage), Boolean(expected.omitVisitorMessage), id);
      assert.equal(outcome.resetCodeConfirmed, expected.resetCodeConfirmed, id);
      assert.equal(outcome.reasons?.includes('financial_advice') ?? false, expected.reasons?.includes('financial_advice') ?? false, id);
    }
  }

  const results = corpus.map(row => {
    const actual = matchLandingChatbot(row.input, buildContext(row.context));
    const assessments = [row.expected, ...row.alternatives ?? []].map(outcome => assess(row, outcome, actual));
    return { ...row, actual, ...assessments.find(result => result.correct) ?? assessments.sort((a, b) => a.distance - b.distance)[0] };
  });
  const supported = results.filter(row => [row.expected, ...row.alternatives ?? []]
    .every(outcome => outcome.intents?.some(intent => CHATBOT_KNOWLEDGE[intent].topic)));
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
    'Incorrect rendered actions': results.filter(row => !row.actionsCorrect),
    'Abstentions': results.filter(row => !row.actual.clarification && !row.actual.declines && !row.actual.intents),
    'False positives': results.filter(row => row.extra.length),
    'False negatives': results.filter(row => row.missing.length),
    'Incorrect clarifications': results.filter(row => row.incorrectClarification),
    'Stale context': results.filter(row => row.contextLeakage),
    'Over-refusals': results.filter(row => row.overRefusal),
  };
  for (const [label, rows] of Object.entries(errors)) {
    t.diagnostic(label + ': ' + rows.length + (rows.length ? ' · ' + rows.map(row => row.id).join(', ') : ''));
  }
  for (const { id, expected, alternatives, actual } of misses) {
    const choice = alternatives?.length ? ' or ' + JSON.stringify(alternatives) : '';
    t.diagnostic(id + ' expected ' + JSON.stringify(expected) + choice + ', received ' + JSON.stringify(actual));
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
