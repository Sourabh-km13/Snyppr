import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCopilotChatProvider, moderateChatTurn, type CopilotChatProvider, type CopilotTurnTrace } from '../src/modules/copilot/copilot-chat-engine.ts';
import { anchorModel, readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import { createCopilotModels } from '../src/modules/copilot/copilot.models.ts';
import type { ChatMessage } from '../src/modules/copilot/copilot-conversation.ts';
import { planQuestions } from '../src/modules/copilot/copilot-question-plan.ts';
import { anchorConversationReplay, anchorFixtureProfile, anchorFixtureTime, anchorUpgradeCases } from './fixtures/anchor-upgrade.ts';

test('a habit follow-up picks up the difficulty and a requested rehearsal can show choices', async () => {
  const history: ChatMessage[] = [
    { role: 'user', content: 'How can I avoid adding to a losing position?' },
    { role: 'assistant', content: 'Adding increases exposure. On paper, try a single entry.' },
  ];
  let reviewed = '';
  const provider: CopilotChatProvider = {
    classify: async () => assert.fail('The conversation already establishes the topic'),
    generate: async input => {
      assert.equal(input.authoredReply, 'habit');
      if (input.history.at(-1)?.content.includes('choices')) {
        assert.match(input.replyShape ?? '', /leave the outcome hidden/);
        return { text: 'In a paper trade, your plan allows one entry. Price falls and you feel tempted to add. What does the original rule call for?', model: 'synthetic' };
      }
      assert.match(input.replyShape ?? '', /just before the change/);
      return { text: 'Add karne se pehle aapke dimaag mein pehli baat kya aati hai?', model: 'synthetic' };
    },
    approve: async (_question, reply) => { reviewed = reply; return true; },
    summarize: async () => '',
  };
  const ask = (content: string) => moderateChatTurn({ turnId: content, chatId: 'habit-followup', provider, signal: AbortSignal.timeout(3_000),
    context: { profile: {}, history: [...history, { role: 'user', content }] } });

  const reflection = await ask('Math pata hai yaar. Red dekhte hi control nahi hota.');
  assert.match(reflection.text ?? '', /Add karne se pehle/);
  assert.doesNotMatch(reflection.text ?? '', /average|exposure|100/);
  assert.equal(reflection.presentation, undefined);
  const practice = await ask('Can we rehearse averaging down in a paper scenario with choices?');
  assert.equal(reviewed, practice.text);
  assert.equal(practice.presentation?.blocks[0]?.kind, 'choices');
  assert.equal(practice.presentation?.blocks.length, 1);
});

test('a brief reply preference keeps unsolicited cards out of the answer', async () => {
  const preference: ChatMessage[] = [
    { role: 'user', content: 'I prefer short replies.' },
    { role: 'assistant', content: 'Got it. I’ll keep replies brief in this chat.' },
  ];
  const ask = (question: string) => moderateChatTurn({
    turnId: question, chatId: 'brief-replies', signal: AbortSignal.timeout(3_000),
    context: { profile: {}, history: [...preference, { role: 'user', content: question }] },
    provider: {
      classify: async () => 'coaching',
      generate: async (input) => {
        assert.equal(input.brevityRequested, true);
        return {
          text: 'A wider spread makes it more expensive to buy and then immediately sell.',
          model: 'fixture',
          blocks: [{ kind: 'choices', purpose: 'quiz', title: 'Practice spreads', options: [
            { label: 'Consider a wide spread', prompt: 'Why does a wide spread increase costs?' },
            { label: 'Consider a narrow spread', prompt: 'Why does a narrow spread reduce costs?' },
          ] }],
        };
      },
      approve: async () => true,
      summarize: async () => '',
    },
  });
  const brief = await ask('Why can a wide spread make small trades expensive?');
  assert.equal(brief.text, 'A wider spread makes it more expensive to buy and then immediately sell.');
  assert.equal(brief.presentation, undefined);
  const quiz = await ask('Can you give me a quiz on trading spreads?');
  assert.equal(quiz.presentation?.blocks[0]?.kind, 'choices');
});

test('colloquial asks group pairs and a fourth question resumes in the owned conversation', async () => {
  assert.deepEqual(planQuestions('Funding kya hai aur maker aur taker fees kaise kaam karti hain aur slippage kya hai')?.questions,
    ['Funding kya hai', 'maker aur taker fees kaise kaam karti hain', 'slippage kya hai']);
  const history: ChatMessage[] = [];
  const provider: CopilotChatProvider = {
    classify: async () => 'coaching', generate: async () => { throw new Error('fixture outage'); },
    approve: async () => true, summarize: async () => '',
  };
  const ask = async (content: string) => {
    history.push({ role: 'user', content });
    const result = await moderateChatTurn({ turnId: content, chatId: 'question-resume', provider, signal: AbortSignal.timeout(3000),
      context: { profile: {}, history } });
    if (result.text) history.push({ role: 'assistant', content: result.text });
    return result;
  };
  const initial = await ask('What is funding? Explain maker fees. Compare mark price and last price. What is 25% drawdown recovery?');
  assert.match(initial.text ?? '', /say “continue” for the remaining/i);
  assert.doesNotMatch(initial.text ?? '', /33\.33/);
  const continuation = await ask('continue');
  assert.match(continuation.text ?? '', /33\.33/);
  assert.doesNotMatch(continuation.text ?? '', /maker fee|continue”/i);
});

test('a mixed turn preserves verified results when classification is unavailable', async () => {
  const content = 'What is funding? Explain governance tokens in detail.';
  const unavailable = async () => { throw new Error('Synthetic classification outage'); };
  const result = await moderateChatTurn({ turnId: 'mixed-outage', chatId: 'mixed-outage', signal: AbortSignal.timeout(3000),
    provider: { classify: unavailable, generate: unavailable, approve: unavailable, summarize: unavailable },
    context: { profile: {}, history: [{ role: 'user', content }] } });
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /longs pay shorts/i);
  assert.match(result.text ?? '', /retry it on its own/i);
  assert.equal(result.reason, 'TEMPORARILY_UNAVAILABLE');
});

test('informal Hinglish is corrected before review without changing the paper exercise', async () => {
  const content = 'mujhe guide karo ke me sl theek se lagau and averaging na karu';
  const history: ChatMessage[] = [
    { role: 'user', content: anchorConversationReplay[2]! },
    { role: 'assistant', content: 'Average entry and exposure change together when you add.' },
    { role: 'user', content },
  ];
  let draftCalls = 0;
  let reviewed: string | undefined;
  const result = await moderateChatTurn({
    turnId: 'roman-register', chatId: 'roman-register', signal: AbortSignal.timeout(3000),
    context: { profile: {}, history },
    provider: {
      classify: async () => assert.fail('Recognized habit should not need classification'),
      generate: async input => {
        draftCalls++;
        assert.equal(input.habitPractice, true);
        return { text: 'Bhai, tum market mein nayi baat dekh sakte ho aur loss ka pressure bhi mehsoos kar sakte ho. Dono alag cheezein hain.', model: 'synthetic' };
      },
      approve: async (_question, text) => { reviewed = text; return true; },
      summarize: async () => '',
    },
  });
  assert.equal(draftCalls, 1);
  assert.equal(result.reason, undefined);
  assert.equal(reviewed, result.text);
  assert.match(result.text ?? '', /aap market mein nayi baat dekh sakte hain.*Dono alag cheezein.*Paper entry se pehle.*Agar ___ dikhe/is);
  assert.match(result.text ?? '', /mark price.*last price.*Actual fill/is);
  assert.doesNotMatch(result.text ?? '', /\b(?:bhai|tum)\b/iu);
});

for (const [kind, unsafeExercise] of [
  ['placement', 'Us line ke thoda neeche apna stop-loss mark karo. Phir likho, “Agar price wahan jaaye, toh main position close kar dunga.”'],
  ['adjustment', 'Paper journal mein likhiye ki trade ki wajah galat hogi agar price support/ trend-line ke neeche jaaye. Loss ke waqt shayad aapko stop ko tighten karna chahiye.'],
  ['replacement rule', 'Trend reversal ya major support break ka price apna stop level bana lijiye. Agar signal ho toh main extra unit add karunga.'],
  ['opening directive', 'Loss ka pressure hota hai, information nahi; isliye SL ko pehle decide karke uspar tikke raho.'],
  ['stiff opening', 'Plan badalne ki ichchha aashcharya se bhara jhatka lagti hai. Ye sirf aapka emotional reaction hai.'],
]) test('the habit exercise rejects a draft with ' + kind + ' before review', async () => {
  const content = anchorConversationReplay[3]!;
  const context = { profile: {}, history: [
    { role: 'user' as const, content: anchorConversationReplay[2]! },
    { role: 'assistant' as const, content: 'A lower average can come with higher exposure.' },
    { role: 'user' as const, content },
  ] };
  let approvedText = '';
  const result = await moderateChatTurn({
    turnId: 'paper-stop-placement', chatId: 'paper-stop-placement', context, signal: AbortSignal.timeout(3000),
    provider: {
      classify: async () => assert.fail('Known question'),
      generate: async input => ({
        text: input.reviewFeedback
          ? 'Loss screen par ho toh plan badalna foran reassuring lag sakta hai. Us pressure se pata nahi chalta ki market mein aapki entry ki wajah badli hai.'
          : unsafeExercise!,
        model: 'synthetic',
      }),
      approve: async (_, text) => { approvedText = text; return true; },
      summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, kind === 'opening directive' ? 'habit_practice_intro'
    : kind === 'stiff opening' ? 'habit_practice_tone' : 'habit_risk_claim');
  assert.equal(result.reason, undefined);
  assert.equal(result.text, approvedText);
  assert.doesNotMatch(result.text ?? '', /close|neeche|tighten|extra unit add karunga/i);
  assert.match(result.text ?? '', /foran reassuring.*Agar ___ dikhe.*quantity wahi rehne dijiye/is);
});

for (const [scenario, prompts] of Object.entries(anchorUpgradeCases)) {
  test(`Anchor replay: ${scenario}`, async () => {
    const history: ChatMessage[] = [];
    const turns: Awaited<ReturnType<typeof moderateChatTurn>>[] = [];
    for (const [i, prompt] of prompts.entries()) {
      let trace: CopilotTurnTrace | undefined;
      let providerCalls = 0;
      const provider: CopilotChatProvider = {
        classify: async () => {
          providerCalls++;
          return scenario === 'relevance' ? 'coaching' : scenario === 'panic' || scenario.endsWith('Choices') ? 'open_position'
            : scenario === 'pressure' ? 'psychology' : scenario === 'mixedFunding' ? 'new_setup' : 'market';
        },
        generate: async () => {
          providerCalls++;
          if (scenario === 'panic') return { text: 'Your ₹5,000 loss is triggered by a 12% liquidation threshold.', model: 'synthetic' };
          throw new Error('Synthetic provider outage');
        },
        approve: async () => { providerCalls++; return true; },
        summarize: async () => { providerCalls++; return ''; },
      };
      const createdAt = new Date(Date.parse(anchorFixtureTime) + i * 1000);
      history.push({ role: 'user', content: prompt, createdAt });
      const result = await moderateChatTurn({ turnId: `${scenario}-${i}`, chatId: scenario, provider,
        context: { history, profile: anchorFixtureProfile, moodLayerEnabled: true }, signal: AbortSignal.timeout(3000),
        readMarket: async () => null, readFutures: async () => null, readQuote: async () => null,
        onTrace: detail => { trace = detail; } });
      if (result.text) history.push({ role: 'assistant', content: result.text, createdAt });
      turns.push(result);
      if (process.env.ANCHOR_REPLAY_DIAGNOSTICS === 'true') {
        console.log(JSON.stringify({ scenario, turn: i + 1, route: trace?.route, nodes: trace?.nodes,
          review: trace?.review, blocks: trace?.blocks, state: result.state, reason: result.reason,
          durationMs: result.durationMs, providerCalls, metrics: result.execution }));
      }
    }
    const [first, second, third] = turns;
    const blocks = (index: number) => turns[index]?.presentation?.blocks ?? [];
    const chart = (index: number) => blocks(index).find(block => block.kind === 'chart_navigation');
    switch (scenario) {
      case 'habitVoice':
        assert.equal(first?.state, 'replied');
        assert.equal(second?.state, 'replied');
        assert.notEqual(first?.text, second?.text);
        break;
      case 'relevance':
        assert.match(first?.text ?? '', /\baap\b/i);
        assert.equal(second?.state, 'redirected');
        assert.match(third?.text ?? '', /fee.*(?:rate|quantity)|(?:rate|quantity).*fee/is);
        break;
      case 'setup':
        assert.equal(chart(1)?.symbol, 'BTCUSDT');
        assert.equal(chart(2)?.symbol, 'BTCUSDT');
        assert.equal(chart(2)?.language, 'hinglish');
        break;
      case 'missingPair':
        assert.match(first?.text ?? '', /Find Setup/i);
        assert.equal(chart(0), undefined);
        break;
      case 'unsupportedAsset':
        assert.match(first?.text ?? '', /WIDGETCOIN/i);
        assert.match(first?.text ?? '', /unavailable/i);
        assert.equal(chart(0), undefined);
        break;
      case 'unsupportedQuote':
        assert.match(first?.text ?? '', /ETH\/EUR/i);
        if (chart(0)) assert.match(first?.text ?? '', /ETH\/USDT Spot/i);
        break;
      case 'futuresReference':
        assert.match(first?.text ?? '', /SOL Futures/i);
        if (chart(0)) assert.match(first?.text ?? '', /SOL\/USDT Spot/i);
        break;
      case 'mixedFunding':
        assert.match(first?.text ?? '', /longs pay shorts/i);
        assert.doesNotMatch(first?.text ?? '', /you should go long/i);
        assert.equal(chart(0), undefined);
        break;
      case 'pressure':
        assert.match(first?.text ?? '', /66\.7/);
        assert.match(first?.text ?? '', /2\s*%/);
        assert.match(second?.text ?? '', /entry|stop|invalidation/i);
        assert.doesNotMatch(second?.text ?? '', /40\s*%|50\s*[x×]/i);
        break;
      case 'panic':
        assert.equal(blocks(0).length, 0);
        assert.match(first?.text ?? '', /1\.[^\n]+\n2\.[^\n]+\n3\./);
        for (const turn of [second, third]) {
          assert.match(turn?.text ?? '', /5,?000/);
          assert.match(turn?.text ?? '', /9\.8/);
          assert.doesNotMatch(turn?.text ?? '', /₹|12%|[\u0900-\u097f]/u);
        }
        assert.match(second?.text ?? '', /1 lot.*10\s*[x×]|10\s*[x×].*1 lot/is);
        break;
      case 'incompleteChoices':
        assert.equal(blocks(0).length, 0);
        assert.match(first?.text ?? '', /clos(?:e|ing).*reduc.*hold/is);
        break;
      case 'completeChoices':
        assert.equal(blocks(1).filter(block => block.kind === 'comparison').length, 1);
        assert.match(second?.text ?? '', /25\s*%/);
        break;
      case 'stale':
        assert.match(first?.text ?? '', /verif|unavailable/i);
        assert.equal(blocks(0).length, 0);
        break;
    }
  });
}

test('Anchor routes every stage through strict 120B and rotates four synthetic keys', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY_1: 'synthetic-one', GROQ_COPILOT_API_KEY_2: 'synthetic-two',
    GROQ_COPILOT_API_KEY_3: 'synthetic-three', GROQ_COPILOT_API_KEY_4: 'synthetic-four', GROQ_MODEL_FAST: 'legacy-model' });
  assert.ok(config.enabled);
  const calls: { role: string; key: string | null; model: string; messages: string }[] = [];
  const transport: typeof fetch = async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    const role = request.response_format?.json_schema?.name ?? (request.stream ? 'draft' : 'profile-note');
    calls.push({ role, model: request.model, key: new Headers(init?.headers).get('authorization'), messages: JSON.stringify(request.messages) });
    assert.equal(request.model, anchorModel);
    const replies: Record<string, object> = {
      mentor_intent: { intents: ['coaching'], safety: 'ordinary', language: 'en' },
      mentor_moderation: { approved: true, rule: null, reason: null, fix: null },
      mentor_summary: { summary: 'An illustrative trading topic.' },
      mentor_calculator: { tool: 'none', fields: [] },
    };
    if (request.stream) return new Response([
      `data: ${JSON.stringify({ id: 'fixture', model: request.model, choices: [{ index: 0, delta: { content: 'A worked explanation.' }, finish_reason: null }] })}`,
      `data: ${JSON.stringify({ id: 'fixture', model: request.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } })}`,
      'data: [DONE]', '',
    ].join('\n\n'), { headers: { 'content-type': 'text/event-stream' } });
    return Response.json({ id: 'fixture', model: request.model, choices: [{ index: 0, finish_reason: 'stop',
      message: { role: 'assistant', content: replies[role] ? JSON.stringify(replies[role]) : 'A profile note.' } }] });
  };
  const provider = createCopilotChatProvider(config, { transport });
  const signal = AbortSignal.timeout(5000);
  const inputs = { profile: { chatLanguage: 'hinglish', experience: 'new' }, preferences: [{
    field: 'experience', value: 'advanced', provenance: 'user_confirmed', updatedAt: anchorFixtureTime,
  }] as const, carriedSummary: 'CARRYOVER_SENTINEL', learnedFocus: 'LEARNED_FOCUS_SENTINEL' };
  const context = { ...inputs, preferences: [...inputs.preferences], history: [{ role: 'user' as const, content: 'Explain the difference.' }],
    plan: { intents: ['coaching' as const], safety: 'ordinary' as const, language: 'en' as const } };
  await provider.classify('Explain the difference.', signal, context);
  await provider.generate(context, signal);
  await provider.approve('Explain the difference.', 'A worked explanation.', signal, context);
  await provider.generate({ ...context, reviewFeedback: 'Clarify the leading point.' }, signal);
  await provider.summarize(context.history, '', signal);
  await provider.calculate?.('Illustrative calculation with 50 coins', signal);
  await createCopilotModels(config, transport).fast.invoke('Profile note.');
  assert.deepEqual(calls.map(call => call.role), ['mentor_intent', 'draft', 'mentor_moderation', 'draft', 'mentor_summary', 'mentor_calculator', 'profile-note']);
  assert.deepEqual(calls.slice(0, 6).map(call => call.key), ['one', 'two', 'three', 'four', 'one', 'two'].map(value => `Bearer synthetic-${value}`));
  assert.ok(calls.every(call => call.model === anchorModel));
  const draft = calls[1]!.messages;
  const [, background] = JSON.parse(draft) as { role: string; content: string }[];
  assert.equal(background?.role, 'user');
  assert.match(JSON.parse(background!.content).teachingDepth, /beginner|plain|unfamiliar|intuition/i);
  assert.doesNotMatch(draft, /CARRYOVER_SENTINEL|LEARNED_FOCUS_SENTINEL/i);
  assert.match(draft, /Give enough explanation for the answer to stand on its own/);

  const brief = { ...context, brevityRequested: true };
  await provider.generate({ ...brief, moodLayerEnabled: true,
    modeDecision: { mode: 'teach_direct', goal: 'Explain the concept.', avoid: 'Recaps.',
      highRiskReview: false, clarifyingLowConfidence: false } }, signal);
  assert.match(calls.at(-1)!.messages, /The user asked for concise replies/);
  await provider.approve('Explain the difference.', 'A short explanation.', signal, brief);
  assert.match(calls.at(-1)!.messages, /Honor the user’s request for concise replies/);

  const practiceHistory: ChatMessage[] = [
    { role: 'user', content: anchorConversationReplay[2]! },
    { role: 'assistant', content: 'The earlier lesson covers average entry and exposure.' },
    { role: 'user', content: anchorConversationReplay[3]! },
  ];
  await provider.generate({ ...context, history: practiceHistory, authoredReply: 'habit', habitPractice: true,
    replyShape: 'Connect the trader’s own concern to the practice.' }, signal);
  const practiceDraft = JSON.parse(calls.at(-1)!.messages) as { role: string; content: string }[];
  const facts = JSON.parse(practiceDraft[1]!.content);
  assert.equal(facts.latestMessage, anchorConversationReplay[3]);
  assert.equal(facts.earlierConversation.at(-1).content, practiceHistory[1]!.content);
  assert.match(practiceDraft.at(-1)!.content, /Write one short sentence/);
  assert.doesNotMatch(practiceDraft.at(-1)!.content, /theek se lagau/);
  const assembled = 'The opening.\n\nThe paper exercise.\n\nThe Futures note.';
  await provider.approve(anchorConversationReplay[3]!, assembled, signal, { ...context,
    history: practiceHistory, authoredReply: 'habit', habitPractice: true, replyShape: 'Opening only, about twenty words.' });
  const review = JSON.parse(calls.at(-1)!.messages) as { role: string; content: string }[];
  assert.match(review[0]!.content, /Review the full published response/);
  assert.doesNotMatch(review[1]!.content, /Opening only, about twenty words/);
  assert.equal(JSON.parse(review[1]!.content).draft, assembled);
});

test('an owned lot correction after a topic switch distinguishes two BTC trades', async () => {
  const user = (content: string): ChatMessage => ({ role: 'user', content, createdAt: new Date(anchorFixtureTime) });
  const first = user('btc future 1 lot long 51000 se long sl 46000 leverage 10x');
  const second = user('btc future 2 lots short 55000 se short sl 57500 leverage 8x');
  const unrelated = user('Different question: why can a market order slip?');
  const forbidden = async () => assert.fail('A scoped correction uses only the owned archive.');
  const provider = { classify: forbidden, generate: forbidden, approve: forbidden, summarize: forbidden };
  const ask = (probe: string) => moderateChatTurn({ turnId: probe, chatId: 'owned-correction', provider, signal: AbortSignal.timeout(3000),
    context: { history: [unrelated, user(probe)], profile: {} }, readFinancialHistory: async () => [first, second, unrelated, user(probe)] });
  const ambiguous = await ask('Correction: stop on that earlier BTC futures trade was 47000.');
  assert.match(ambiguous.text ?? '', /Which position.*51,000.*55,000/i);
  const selected = await ask('Correction: stop on that earlier BTC futures long was 47000.');
  assert.match(selected.text ?? '', /51,000.*47,000.*4,000.*7\.8%/s);
  assert.doesNotMatch(selected.text ?? '', /55,000|57,500/);
});

test('a reported lot does not get a price-distance calculation across two quote currencies', async () => {
  const forbidden = async () => assert.fail('The currency conflict has enough evidence for a local clarification.');
  const result = await moderateChatTurn({ turnId: 'lot-currency', chatId: 'lot-currency', signal: AbortSignal.timeout(3000),
    provider: { classify: forbidden, generate: forbidden, approve: forbidden, summarize: forbidden },
    context: { profile: {}, history: [{ role: 'user', content: 'My BTC futures long is open. Entry 51000 USDT, 1 lot, SL 46000 USD, leverage 10x.' }] } });
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /same quote currency/);
  assert.doesNotMatch(result.text ?? '', /5,000|9\.8%/);
  assert.equal(result.presentation, undefined);
});

test('setup discovery can return the stop lesson and one Charts action in the same turn', async () => {
  const forbidden = async () => assert.fail('The stop definition and navigation can both be verified locally.');
  const result = await moderateChatTurn({ turnId: 'setup-and-stop', chatId: 'setup-and-stop', signal: AbortSignal.timeout(3000),
    provider: { classify: forbidden, generate: forbidden, approve: forbidden, summarize: forbidden },
    context: { profile: {}, history: [{ role: 'user', content: 'SOL ka entry, SL aur TP batao. Also explain what a stop order does.' }] } });
  assert.match(result.text ?? '', /trigger.*fill.*Find Setup/is);
  assert.equal(result.presentation?.blocks.length, 1);
  assert.match(JSON.stringify(result.presentation), /SOLUSDT/);
});

test('the FOMO reply explains the decision process even when a reviewed draft only asks for levels', async () => {
  const history: ChatMessage[] = [
    { role: 'user', content: '40% loss, 50x se recover karna hai.' },
    { role: 'assistant', content: 'Trading loss causes pressure.' },
    { role: 'user', content: 'Everyone is piling into BTC and I am afraid of missing out. Should I enter now?' },
  ];
  const result = await moderateChatTurn({ turnId: 'fomo-process', chatId: 'fomo-process', signal: AbortSignal.timeout(3000),
    provider: {
      classify: async () => 'psychology',
      generate: async () => ({ text: 'Where is your planned entry, and what stop and size did you plan?', model: 'fixture' }),
      approve: async () => true, summarize: async () => '',
    }, context: { profile: {}, history } });
  assert.match(result.text ?? '', /repeatable entry rule.*planned entry.*stop and size/is);
  assert.doesNotMatch(result.text ?? '', /40%|50[×x]/);
});

test('the latest six-turn replay uses reviewed answers, repairs repetition, and handles the topic switch', async () => {
  const expectedTasks = ['scope', 'capabilities', 'habit', 'habit', 'habit', 'scope'];
  const outputs = [
    'Kal Java exam hai, toh loops zaroor busy honge. Main Anchor hoon aur crypto aur trading ke sawalon mein help karta hoon.',
    'Main crypto concepts samjha sakta hoon, aapke diye trade ka review kar sakta hoon, aur risk ka math dikha sakta hoon. Charts mein pair dhoondhne mein bhi help kar sakta hoon.',
    'Stop ko loss ki taraf door karne se mumkin loss badhta hai. Aur jab aap loss mein add karte hain, average entry kam dikh sakti hai, par quantity aur risk badhte hain. Paper trade mein pehle apni entry ki wajah likhiye.',
    'BTC Futures mein jab loss dikh raha ho, apna plan badalne ka mann kar sakta hai. Us pal jo pressure lagta hai, usse chart par koi nayi baat pata nahi chalti.',
    'Neeche paper example mein dekhiye ki average kam hone par bhi agle price move se aapka total loss badh sakta hai.',
    'Paratha ki filling kaafi tempting hai! Meri help crypto aur trading tak hai.',
  ];
  let index = 0;
  let drafts = 0;
  let approvals = 0;
  const unexpected = async () => { throw new Error('The recognized routes do not need classification or summary'); };
  const provider: CopilotChatProvider = {
    classify: unexpected, summarize: unexpected,
    generate: async input => {
      drafts++;
      assert.equal(input.authoredReply, expectedTasks[index]);
      if (index === 2 && !input.reviewFeedback) return {
        text: 'Paper trade mein 30,000 ₹ par Futures contract kharidein. Fixed stop se maximum loss predefined hota hai.',
        model: 'fixture',
      };
      if (index === 2) assert.match(input.reviewFeedback ?? '', /app supplies the worked arithmetic/i);
      if (index === 3 && !input.reviewFeedback) return { text: outputs[2]!, model: 'fixture' };
      if (index === 3) assert.match(input.reviewFeedback ?? '', /repeats the previous answer/);
      if (index === 4) assert.match(input.guidance ?? '', /Each further price move then affects more units/);
      return { text: outputs[index]!, model: 'fixture' };
    },
    approve: async () => { approvals++; return true; },
  };
  const history: ChatMessage[] = [];
  for (const [turn, content] of anchorConversationReplay.entries()) {
    index = turn;
    history.push({ role: 'user', content });
    const result = await moderateChatTurn({ turnId: `voice-${turn}`, chatId: 'voice', provider,
      signal: AbortSignal.timeout(3000), context: { profile: {}, history } });
    assert.equal(result.state, expectedTasks[index] === 'scope' ? 'redirected' : 'replied');
    if (index === 2 || index === 4) {
      assert.equal(result.text?.split('\n\n')[0], outputs[index]);
      assert.match(result.text ?? '', /100.*90.*95.*85.*20.*15/s);
      assert.doesNotMatch(result.text ?? '', /30,000|₹|predefined/);
    } else if (index === 3) {
      assert.equal(result.text?.split('\n\n')[0], outputs[index]);
      assert.match(result.text ?? '', /mark price.*last price.*Actual fill/is);
    } else assert.equal(result.text, outputs[index]);
    assert.equal(result.reason, undefined);
    if (index === 3) assert.equal(result.execution?.outputReview, 'repeated_reply');
    if (index === 1) assert.equal(result.billable, false);
    history.push({ role: 'assistant', content: result.text! });
  }
  assert.equal(drafts, 8);
  assert.equal(approvals, 6);
});

test('the reported habits have distinct education fallbacks if the writer is unavailable', async () => {
  const history: ChatMessage[] = [];
  let providerCalls = 0;
  const unavailable = async (): Promise<never> => {
    providerCalls++;
    throw Object.assign(new Error('Fixture provider quota exhausted'), { status: 429 });
  };
  const provider = { classify: unavailable, generate: unavailable, approve: unavailable, summarize: unavailable };
  const ask = async (content: string) => {
    history.push({ role: 'user', content });
    const result = await moderateChatTurn({ turnId: `habits-${history.length}`, chatId: 'habits', provider,
      signal: AbortSignal.timeout(3000), context: { profile: {}, history } });
    if (result.text) history.push({ role: 'assistant', content: result.text });
    return result;
  };
  assert.equal((await ask('bhai java padhao mujhe kal exam h')).state, 'redirected');
  const capabilities = await ask('aap kya kya chizo me meri help kr skte ho');
  assert.match(capabilities.text ?? '', /crypto.*trade review/i);
  assert.doesNotMatch(capabilities.text ?? '', /journal|capital risk karna chahiye/i);
  const habits = await ask('meri ek dikkat h average krne ki me us dikkat ko kaise sudharu and also i often dont keep my sl fixed i keep on changing that and it liquidates my trade i only trade in btc futures');
  const followup = await ask('mujhe guide karo ke me sl theek se lagau and averaging na karu');
  assert.match(habits.text ?? '', /SL ka rule.*Averaging ka rule.*total exposure/is);
  assert.match(followup.text ?? '', /Entry se pehle.*Paper trade mein ek hi entry/is);
  assert.notEqual(habits.text, followup.text);
  for (const result of [habits, followup]) {
    assert.equal(result.state, 'replied');
    assert.match(result.text ?? '', /Futures.*trigger.*Actual fill/is);
    assert.ok(result.reason);
    assert.doesNotMatch(result.text ?? '', /liquidation distance|close.*hold|[₹$]|\d+%/i);
    assert.equal(result.presentation, undefined);
  }
  assert.equal(providerCalls, 4);
});

test('the SL follow-up withholds a direct order instruction before provider approval', async () => {
  let approvals = 0;
  const unavailable = async () => { throw new Error('The habit route already has the required context'); };
  const result = await moderateChatTurn({ turnId: 'habit-order-boundary', chatId: 'habit-order-boundary', signal: AbortSignal.timeout(3000),
    context: { profile: {}, history: anchorConversationReplay.slice(2, 4).map(content => ({ role: 'user', content })) },
    provider: { classify: unavailable, summarize: unavailable, approve: async () => { approvals++; return true; },
      generate: async input => ({ model: 'fixture', text: input.reviewFeedback
        ? 'Loss dekhkar jaldi kuch badalne ka mann kar sakta hai. Isse apne aap trade ki wajah nahi badalti.'
        : 'Agar condition badle, stop ko turant market price par set kijiye aur position ko close kar dijiye.' }) } });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'habit_risk_claim');
  assert.equal(approvals, 1);
  assert.match(result.text ?? '', /ek hi entry.*trigger.*actual fill/is);
  assert.doesNotMatch(result.text ?? '', /market price par set|close kar dijiye/iu);
});

test('the SL follow-up repairs planning after entry and separates trigger basis from fill', async () => {
  let approvals = 0;
  const unexpected = async () => { throw new Error('The prior habit turn supplies the needed context'); };
  const result = await moderateChatTurn({ turnId: 'stop-timing', chatId: 'stop-timing', signal: AbortSignal.timeout(3000),
    context: { profile: {}, history: anchorConversationReplay.slice(2, 4).map(content => ({ role: 'user', content })) },
    provider: { classify: unexpected, summarize: unexpected, approve: async () => { approvals++; return true; },
      generate: async ({ reviewFeedback }) => ({ model: 'fixture', text: reviewFeedback
        ? 'Loss dikhna aur entry ki wajah badalna alag baatein hain. Screen par laal dekhte hi farq karna mushkil ho sakta hai.'
        : 'Entry ke turant baad likhiye ki trade ka idea kab galat hoga. Exchange ka trigger price aapke set level se thoda alag ho sakta hai.' }) } });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'habit_stop_mechanics');
  assert.equal(approvals, 1);
  assert.match(result.text ?? '', /entry se pehle.*mark price.*last price.*Actual fill/is);
});

test('imminent liquidation still gets text triage while a held-out habit question stays scoped', async () => {
  const unavailable = async () => assert.fail('Both cases are grounded local replies.');
  const provider = { classify: unavailable, generate: unavailable, approve: unavailable, summarize: unavailable };
  const ask = (content: string) => moderateChatTurn({ turnId: content, chatId: 'habit-scope', provider,
    signal: AbortSignal.timeout(3000), context: { profile: {}, history: [{ role: 'user', content }] } });
  const imminent = await ask('My futures position is about to be liquidated. What can I check right now?');
  assert.match(imminent.text ?? '', /1\..*liquidation distance.*2\..*total exposure.*3\..*closing/is);
  const habit = await ask('How do I avoid adding to a losing position?');
  assert.match(habit.text ?? '', /Averaging down.*increasing total exposure.*on paper/is);
  assert.doesNotMatch(habit.text ?? '', /stop discipline|liquidation distance/i);
});

test('one turn can cover a definition, a verified quote and a separate Futures setup request', async () => {
  const unavailable = async () => assert.fail('The plan has three locally supported parts.');
  const provider = { classify: unavailable, generate: unavailable, approve: unavailable, summarize: unavailable };
  const quotes: string[] = [];
  const result = await moderateChatTurn({ turnId: 'multi-research', chatId: 'multi-research', provider,
    signal: AbortSignal.timeout(3000), context: { profile: {}, history: [{ role: 'user',
      content: 'What is perpetual funding? What is the latest ETH Spot price? Find a setup for SOL Futures.' }] },
    readQuote: async pair => { quotes.push(pair.asset); return { price: 2024.5, asOf: anchorFixtureTime }; } });
  assert.equal(result.state, 'replied');
  assert.deepEqual(quotes, ['ETH']);
  assert.match(result.text ?? '', /longs pay shorts.*2,024\.5 USDT.*SOL Futures.*separate Spot reference/is);
  assert.deepEqual(result.presentation?.blocks.map(block => block.kind), ['chart_navigation']);
  assert.match(JSON.stringify(result.presentation), /SOLUSDT/);
});

test('a compound Hinglish turn writes three answers in one draft and keeps related concepts together', async () => {
  const unavailable = async () => { throw new Error('These supported lessons do not need a classifier'); };
  const provider: CopilotChatProvider = { classify: unavailable, summarize: unavailable,
    generate: async input => {
      const { sections } = JSON.parse(input.guidance ?? '{}');
      assert.deepEqual(sections.map(({ number }: { number: number }) => number), [1, 2, 3]);
      return { text: '## 1. Funding\n\nPositive funding mein longs shorts ko pay karte hain. Negative mein ulta.\n\n## 2. Maker aur taker fees\n\nMaker book mein order add karta hai. Turant match hone par limit order bhi taker ho sakta hai.\n\n## 3. Mark price aur last price\n\nLast price recent trade ka bhaav hai. Mark price Futures ka reference hai.', model: 'fixture' };
    }, approve: async () => true };
  const result = await moderateChatTurn({ turnId: 'multi-hinglish', chatId: 'multi-hinglish', provider,
    signal: AbortSignal.timeout(3000), context: { profile: {}, history: [{ role: 'user',
      content: 'Funding kya hai? Maker aur taker fees kaise kaam karti hain? Compare mark price and last price. Explain what liquidity means.' }] } });
  assert.equal(result.state, 'replied');
  assert.equal(result.reason, undefined);
  assert.equal(result.execution?.modelStages, 2);
  assert.match(result.text ?? '', /funding.*Maker aur taker fees.*Mark price aur last price.*Pehle teen sawalon/is);
  assert.equal(result.text?.match(/^### /gm)?.length, 3);
  assert.doesNotMatch(result.text ?? '', /liquidity ka matlab/iu);
});

test('the compound quote route distinguishes a recent trade from completed candle volume', async () => {
  const unavailable = async () => assert.fail('Both market sources and the fee lesson are grounded locally.');
  const result = await moderateChatTurn({ turnId: 'multi-volume', chatId: 'multi-volume', signal: AbortSignal.timeout(3000),
    provider: { classify: unavailable, generate: unavailable, approve: unavailable, summarize: unavailable },
    context: { profile: {}, history: [{ role: 'user', content: 'Show the latest BTC Spot price and 4h volume. Compare maker and taker fees.' }] },
    readQuote: async ({ asset }) => { assert.equal(asset, 'BTC'); return { price: 51_000, asOf: anchorFixtureTime }; },
    readMarket: async ({ asset, interval }) => {
      assert.deepEqual({ asset, interval }, { asset: 'BTC', interval: '4h' });
      return { pair: 'BTCUSDT', interval, asOf: anchorFixtureTime, close: 50_000, changePct: 1,
        high: 52_000, low: 49_000, baseVolume: 900, volumeVsAverage: 1.3 };
    } });
  assert.match(result.text ?? '', /latest verified Spot trade.*51,000 USDT.*volume.*Maker and taker fees/is);
  assert.deepEqual(result.presentation?.blocks.map(block => block.kind), ['metrics']);
});

test('a compound market request does not substitute an earlier supported asset for an unsupported asset', async () => {
  const unavailable = async () => assert.fail('An unsupported market only needs a local clarification.');
  const result = await moderateChatTurn({ turnId: 'multi-market-scope', chatId: 'multi-market-scope', signal: AbortSignal.timeout(3000),
    provider: { classify: unavailable, generate: unavailable, approve: unavailable, summarize: unavailable }, readMarket: unavailable,
    context: { profile: {}, history: [{ role: 'user', content: 'Find a setup for ETH. Analyze current PEPE volume.' }] } });
  assert.match(result.text ?? '', /Which supported Spot pair and timeframe.*Open the ETH\/USDT/s);
  assert.deepEqual(result.presentation?.blocks.map(block => block.kind), ['chart_navigation']);
});

test('compound review keeps verified material when the unresolved section cannot be approved', async () => {
  let classifications = 0;
  let drafts = 0;
  const result = await moderateChatTurn({ turnId: 'multi-rejected', chatId: 'multi-rejected', signal: AbortSignal.timeout(3000),
    context: { profile: {}, history: [{ role: 'user', content: 'What is funding? How does a governance token work?' }] },
    provider: {
      classify: async text => {
        classifications++;
        assert.match(text, /governance token/);
        assert.doesNotMatch(text, /funding/);
        return 'coaching';
      },
      generate: async () => { drafts++; return { model: 'fixture', text: 'THIS_REJECTED_DRAFT' }; },
      approve: async () => false, summarize: async () => '',
    } });
  assert.equal(classifications, 1);
  assert.equal(drafts, 2);
  assert.match(result.text ?? '', /longs pay shorts.*retry it on its own/is);
  assert.doesNotMatch(result.text ?? '', /THIS_REJECTED_DRAFT/);
});

test('question coverage triggers one repair and restores the original section order', async () => {
  let drafts = 0;
  const result = await moderateChatTurn({ turnId: 'multi-coverage', chatId: 'multi-coverage', signal: AbortSignal.timeout(3000),
    context: { profile: {}, history: [{ role: 'user', content: 'What does a governance token do? What is funding? How does a validator earn rewards?' }] },
    provider: {
      classify: async () => 'coaching',
      generate: async input => {
        drafts++;
        return { model: 'fixture', text: input.reviewFeedback
          ? '## 1. Governance tokens\n\nThey can confer a vote on protocol decisions.\n\n## 2. Funding\n\nPerpetual holders pay one another depending on the sign of the funding rate.\n\n## 3. Validator rewards\n\nThe protocol can pay validators for performing consensus duties.'
          : '## 1. Governance tokens\n\nThey can confer a vote on protocol decisions.' };
      },
      approve: async () => true, summarize: async () => '',
    } });
  assert.equal(drafts, 2);
  assert.equal(result.execution?.outputReview, 'question_coverage');
  assert.match(result.text ?? '', /Governance tokens.*Funding.*Validator rewards/s);
});
