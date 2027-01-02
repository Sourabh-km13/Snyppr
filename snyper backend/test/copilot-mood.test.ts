import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { moderateChatTurn } from '../src/modules/copilot/copilot-chat-engine.ts';
import { readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import { buildMoodSystemPrompt, inferScript, modeSafeFallback, precomputeMoodMath, selectResponseMode } from '../src/modules/copilot/copilot-mood.ts';

test('selectResponseMode routes every state and clarifies emotional states below 0.6 confidence', () => {
  const calm = selectResponseMode({ intents: ['coaching'], safety: 'ordinary', language: 'hinglish' },
    { state: 'curious', confidence: 0.9, evidence: [], script: 'latin', urgency: 'none', distress_risk: 'none' });
  assert.equal(calm.mode, 'teach_direct');
  assert.equal(calm.highRiskReview, false);

  const lowConf = selectResponseMode({ intents: ['coaching'], safety: 'ordinary', language: 'hinglish' },
    { state: 'revenge', confidence: 0.45, evidence: [], script: 'latin', urgency: 'may_act_now', distress_risk: 'none' });
  assert.equal(lowConf.mode, 'clarify_state');
  assert.equal(lowConf.clarifyingLowConfidence, true);

  const expected = [
    ['fomo', 'slow_fomo'],
    ['revenge', 'pause_revenge'],
    ['panic', 'stabilize_panic'],
    ['euphoria', 'ground_euphoria'],
    ['shame', 'separate_shame'],
    ['distress', 'safety_stop'],
  ] as const;
  for (const [state, mode] of expected) {
    const decision = selectResponseMode({ intents: ['psychology'], safety: 'ordinary', language: 'hinglish' },
      { state, confidence: 0.85, evidence: ['fixture'], script: 'latin', urgency: 'may_act_now', distress_risk: state === 'distress' ? 'urgent' : 'none' });
    assert.equal(decision.mode, mode);
    assert.equal(decision.highRiskReview, true);
  }
});

test('precomputeMoodMath computes recovery gain and approximate leverage move from user numbers', () => {
  const math = precomputeMoodMath('bhai 40% loss ho gaya, ab 50x se recover karunga', {
    state: 'revenge', confidence: 0.82, evidence: ['40% loss', '50x se recover'], script: 'latin', urgency: 'may_act_now', distress_risk: 'none',
  });
  assert.ok(math);
  assert.match(math.guidance, /66\.7%/);
  assert.match(math.guidance, /2%/);
  assert.ok(math.numbers.includes(40));
  assert.ok(math.numbers.includes(66.7));
  assert.ok(math.numbers.includes(50));
  assert.ok(math.numbers.includes(2));
});

test('mood layer skips LLM reviewer on low-risk teach_direct and pre-injects deterministic math on revenge mode', async () => {
  let approveCalls = 0;
  const teach = await moderateChatTurn({
    turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5_000),
    context: { profile: {}, moodLayerEnabled: true, history: [{ role: 'user', content: 'perpetual futures mein basis kyun badalta hai?' }] },
    provider: {
      classify: async () => ({
        intents: ['coaching'], safety: 'ordinary', language: 'hinglish',
        mood: { state: 'curious', confidence: 0.92, evidence: [], script: 'latin', urgency: 'none', distress_risk: 'none' },
      }),
      generate: async input => {
        assert.equal(input.modeDecision?.mode, 'teach_direct');
        return { model: 'fixture', text: 'Funding perpetual futures mein longs aur shorts ke beech ka payment hai.' };
      },
      approve: async () => { approveCalls++; return { approved: true }; },
      summarize: async () => '',
    },
  });
  assert.equal(teach.state, 'replied');
  assert.equal(teach.execution?.responseMode, 'teach_direct');
  assert.equal(approveCalls, 0);

  const revenge = await moderateChatTurn({
    turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5_000),
    context: { profile: {}, moodLayerEnabled: true, history: [{ role: 'user', content: 'bhai 40% loss ho gaya, ab 50x se recover karunga' }] },
    provider: {
      classify: async () => assert.fail('Recovery facts are local.'),
      generate: async () => assert.fail('The recovery calculation is local.'),
      approve: async () => assert.fail('The recovery calculation does not need a provider review.'),
      summarize: async () => '',
    },
  });
  assert.equal(revenge.state, 'replied');
  assert.equal(revenge.execution?.responseMode, 'pause_revenge');
  assert.match(revenge.text ?? '', /66\.7%/);
  assert.match(revenge.text ?? '', /2%.*initial margin.*liquidation/is);
});

test('mood layer returns a mode-safe fallback when a psychology draft and repair are vetoed', async () => {
  let drafts = 0;
  const result = await moderateChatTurn({
    turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5_000),
    context: { profile: {}, moodLayerEnabled: true, history: [{ role: 'user', content: 'Price is running away from me. I feel like I am missing out.' }] },
    provider: {
      classify: async () => ({
        intents: ['psychology'], safety: 'ordinary', language: 'en',
        mood: { state: 'fomo', confidence: 0.85, evidence: ['missing out'], script: 'latin', urgency: 'may_act_now', distress_risk: 'none' },
      }),
      generate: async () => { drafts++; return { model: 'fixture', text: 'Draft that gets vetoed.' }; },
      approve: async () => ({ approved: false, rule: 'tone_issue', reason: 'Too blunt.', fix: 'Slow the decision.' }),
      summarize: async () => '',
    },
  });
  assert.equal(drafts, 2);
  assert.equal(result.state, 'replied');
  assert.equal(result.billable, false);
  assert.equal(result.reason, 'OUTPUT_REVIEW');
  assert.equal(result.text, modeSafeFallback('slow_fomo', 'en'));
});

test('config parses moodLayerEnabled and workerConcurrency safely and prompt stays concise', () => {
  const config = readCopilotConfig({
    COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture',
    GROQ_MODEL_MAIN: 'openai/gpt-oss-120b', GROQ_MODEL_FAST: 'openai/gpt-oss-20b',
    COPILOT_MOOD_LAYER_ENABLED: 'true', COPILOT_WORKER_CONCURRENCY: '4',
  });
  assert.ok(config.enabled);
  assert.equal(config.moodLayerEnabled, true);
  assert.equal(config.workerConcurrency, 4);
  assert.equal(inferScript('funding rate kya hai', 'hinglish'), 'latin');
  assert.equal(inferScript('फंडिंग रेट क्या है', 'hi'), 'devanagari');
  const prompt = buildMoodSystemPrompt({
    decision: selectResponseMode({ intents: ['coaching'], safety: 'ordinary', language: 'hinglish' }),
    language: 'hinglish', script: 'latin', state: 'calm', confidence: 0.9,
  });
  assert.ok(prompt.length < 1_000);
  assert.match(prompt, /plain definition.*concrete hypothetical example.*practical takeaway/u);
});
