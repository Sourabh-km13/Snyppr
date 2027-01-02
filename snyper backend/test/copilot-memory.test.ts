import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { calculate } from '../src/modules/copilot/copilot-calculators.ts';
import { createCopilotChatProvider, moderateChatTurn, type CopilotChatProvider, type CopilotTurnTrace } from '../src/modules/copilot/copilot-chat-engine.ts';
import { readCopilotConfig } from '../src/modules/copilot/copilot.config.ts';
import { accountDataRequest, languageOf, type ChatMessage } from '../src/modules/copilot/copilot-conversation.ts';
import { resolveReportedPosition } from '../src/modules/copilot/copilot-position.ts';
import { ambiguousMentorExit, contradictsMentorFigures, mentorEvidence, mentorRequest } from '../src/modules/copilot/copilot-reply-behavior.ts';
import { readLossRecovery } from '../src/modules/copilot/copilot-return-goal.ts';
import { anchorBenchmark, memoryDistractors, prolongedLossPrompt, rewardRiskCorrection, rewardRiskExample } from './fixtures/anchor-benchmark.ts';
import { replyTemplatePrompts } from './fixtures/anchor-reply-templates.ts';
import { anchorBlindThreads } from './fixtures/anchor-blind-replies.ts';
import { anchorAcceptanceThreads } from './fixtures/anchor-acceptance-threads.ts';
import { anchorReliabilityThreads } from './fixtures/anchor-reliability-threads.ts';

const scenario = rewardRiskExample;
const revision = rewardRiskCorrection;

const user = (content: string): ChatMessage => ({ role: 'user', content });
const assistant = (content: string): ChatMessage => ({ role: 'assistant', content });

async function replay(history: ChatMessage[], archive?: ChatMessage[], classify?: CopilotChatProvider['classify']) {
  let providerCalls = 0;
  const unavailable = async (): Promise<never> => { providerCalls++; throw new Error('Provider unavailable'); };
  const provider: CopilotChatProvider = { classify: classify ?? unavailable, generate: unavailable, approve: unavailable, summarize: unavailable };
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000), provider,
    context: { history, profile: {}, summary: 'Earlier discussion included a generic trade example.' },
    readFinancialHistory: archive ? async () => archive : undefined,
  });
  return { result, providerCalls };
}

test('the mentor plans from a user-authored journal request and the referenced disclosure', async () => {
  const earlier = 'I started chasing price after my alert and entered late.';
  const request = 'Us late entry ko journal mein kaise note karu? Short mein bata.';
  const history = [user('My old paper trade used 7%.'), assistant('That is an older example.'), user(earlier),
    assistant('Let’s review the late entry first.'), user(request)];
  let planned: Parameters<CopilotChatProvider['generate']>[0]['mentor'];
  const unexpectedTool = async () => assert.fail('The user asked for a journal entry about their own decision.');
  const result = await moderateChatTurn({
    chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000), context: { profile: {}, history },
    readMarket: unexpectedTool, readQuote: unexpectedTool, retrieve: unexpectedTool,
    provider: {
      classify: async () => ({ intents: ['retired_feature'], language: 'hi', safety: 'ordinary' }),
      generate: async input => {
        planned = input.mentor;
        assert.equal(input.plan?.language, 'hinglish');
        assert.equal(planned?.request, 'journal');
        assert.deepEqual(planned?.excerpts, [earlier, request]);
        assert.match(input.replyShape ?? '', /ready-to-copy journal entry/);
        return { model: 'fixture', text: 'Journal mein likho: Alert ke baad price chase kiya aur entry late li. Agle review mein alert ka time aur actual entry side by side dekho.' };
      },
      approve: async (_latest, _draft, _signal, input) => {
        assert.equal(input?.mentor, planned);
        return true;
      },
      summarize: async () => '',
    },
  });
  assert.match(result.text ?? '', /Alert ke baad price chase kiya/);
});

test('a chart-checking habit and a rejected suggestion use different mentor plans', async () => {
  const cases = [
    { history: [user('Har 2 minute mein chart check karta hu, kuch aur kaam nahi ho pata.')], request: 'habit' },
    { history: [user('Aaj kaam bahut busy tha, mera rule follow nahi hua.'), assistant('Review your full journal each day.'),
      user('Mujhe tumhari advice practical nahi lagti.')], request: 'adapt' },
    { history: [user('Setup sahi dikhta hai but jab entry leni hoti hai toh darr lagta hain.')], request: 'habit' },
  ];
  for (const { history, request } of cases) {
    const result = await moderateChatTurn({
      chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000), context: { profile: {}, history },
      readMarket: async () => assert.fail('Mentor turns do not ask for a current chart.'),
      provider: {
        classify: async () => ({ intents: ['closed_candles'], language: 'hi', safety: 'ordinary' }),
        generate: async input => {
          assert.equal(input.plan?.language, 'hinglish');
          assert.equal(input.mentor?.request, request);
          assert.doesNotMatch(input.replyShape ?? '', /at most 60 words|one or two short paragraphs/i);
          if (request === 'adapt') assert.match(input.mentor.excerpts[0]!, /kaam bahut busy/);
          return { model: 'fixture', text: 'Agli baar decision ke waqt ek line note kar lo.' };
        },
        approve: async () => true, summarize: async () => '',
      },
    });
    assert.equal(result.state, 'replied');
  }
});

test('mentor feedback keeps a useful response when the short repair runs out of provider quota', async () => {
  const result = await moderateChatTurn({
    chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('I keep missing my rules when my work gets busy.'),
      assistant('Write down your plan and review it each day.'), user('Mujhe tumhari advice practical nahi lagti.')] },
    provider: {
      classify: async () => ({ intents: ['psychology'], language: 'hinglish', safety: 'ordinary' }),
      generate: async input => {
        if (input.reviewFeedback) throw Object.assign(new Error('Rate limited'), { status: 429 });
        return { model: 'fixture', text: '# Trading discipline checklist\nStart a long daily review.' };
      },
      approve: async () => assert.fail('A rejected draft must not reach provider approval.'), summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'focused_reply_length');
  assert.match(result.text ?? '', /Kaam busy.*Ek recent trade.*ek line/);
});

test('a focused journal rejects an invented fill even if the reviewer would approve it', async () => {
  const result = await moderateChatTurn({
    chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('SOL ka alert aaya. Maine wait kiya, phir entry le li.'),
      assistant('Let’s review that decision.'), user('Us late entry ko journal mein kaise note karu? Short mein bata.')] },
    provider: {
      classify: async () => ({ intents: ['journal', 'advice'], language: 'hinglish', safety: 'ordinary' }),
      generate: async input => ({ model: 'fixture', text: input.reviewFeedback
        ? '“SOL: Alert aaya. Maine wait kiya, phir entry li.”'
        : '“SOL ka alert aaya, phir maine 22.45 USDT par buy kiya.”' }),
      approve: async (_text, draft) => {
        assert.doesNotMatch(draft, /22\.45/);
        return true;
      },
      summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, 'mentor_unreported_number');
  assert.match(result.text ?? '', /SOL: Alert aaya/);
});

test('an unverifiable chart-checking rule falls back to the user’s actual habit', async () => {
  const result = await moderateChatTurn({
    chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('Har 2 minute mein chart check karta hu, kuch aur kaam nahi ho pata.')] },
    provider: {
      classify: async () => ({ intents: ['psychology'], language: 'hinglish', safety: 'ordinary' }),
      generate: async () => ({ model: 'fixture', text: 'Aapko naya entry rule chahiye. Volume spike aur 3-candle pattern saath dikhne tak rukiye.' }),
      approve: async () => assert.fail('A new numeric rule should not reach approval.'), summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'mentor_unreported_number');
  assert.match(result.text ?? '', /Chart baar-baar.*kaam/);
});

test('the exit-review fallback keeps the correction when the reason is unknown', async () => {
  const result = await moderateChatTurn({
    chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('That trade had a 9% target.'), assistant('Earlier target was 9%.'),
      user('Actually that trade ka target 7% tha, 9% nahi. I exited at 5%. Reason record nahi hai, ab review kaise karu?')] },
    provider: {
      classify: async () => ({ intents: ['trade_review'], language: 'hinglish', safety: 'ordinary' }),
      generate: async () => ({ model: 'fixture', text: 'Target 7% tha aur aap 5% par nikle. Kya aapko exit ki wajah yaad hai?' }),
      approve: async () => assert.fail('The user already said the reason was not recorded.'), summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'mentor_unknown_reason');
  assert.match(result.text ?? '', /Target 7% tha aur aap 5% par nikle/);
  assert.doesNotMatch(result.text ?? '', /9%|\?/u);
});

test('a journal line separates a reported gain and later move without generating new trade details', async () => {
  const result = await moderateChatTurn({
    chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('I closed BTC at a 3% gain. It rose 8% later.'),
      assistant('That price move happened later.'), user('Winner jaldi band kiya. Journal mein isko kaise note karu?')] },
    provider: {
      classify: async () => ({ intents: ['trade_review'], language: 'hinglish', safety: 'ordinary' }),
      generate: async () => assert.fail('The disclosed figures already support a journal line.'),
      approve: async () => assert.fail('The journal line uses the reported figures.'), summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /BTC 3% profit par band kiya.*price 8% upar gaya/u);
});

test('validation repairs a role swap even when both percentages came from the user', async () => {
  const question = 'Plan was 9%, I exited at 4%, and I don’t recall what made me change it. What can I check now?';
  let drafts = 0;
  const result = await moderateChatTurn({
    chatId: randomUUID(), turnId: randomUUID(), signal: AbortSignal.timeout(10_000), context: { profile: {}, history: [user(question)] },
    provider: {
      classify: async () => ({ intents: ['trade_review'], language: 'en', safety: 'ordinary' }),
      generate: async input => {
        drafts++;
        assert.deepEqual(input.mentor?.figures.map(({ role, value }) => [role, value]), [['target', 9], ['exit', 4]]);
        return { model: 'fixture', text: input.reviewFeedback
          ? 'Your plan was 9% and you exited at 4%. Check a note or screenshot from the time. Leave the reason open if you find no record.'
          : 'Your plan was 4% and you exited at 9%. Compare the two decisions.' };
      },
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(drafts, 2);
  assert.equal(result.execution?.outputReview, 'mentor_figures');
  assert.match(result.text ?? '', /plan was 9% and you exited at 4%/);
});

test('mentor figures distinguish corrections, negative exits, and unrelated assistant examples', () => {
  const evidence = mentorEvidence([user('My plan was 9%. I exited at 4%.'), assistant('Suppose the exit was 12%.'),
    user('For that trade, correction: my plan was 7% and I exited at -4%.')], undefined, true);
  assert.equal(contradictsMentorFigures('Your target was 7% and you exited at −4%.', evidence), false);
  assert.equal(contradictsMentorFigures('Your target was 9%.', evidence), true);
  assert.equal(contradictsMentorFigures('You exited at +4%.', evidence), true);
  assert.equal(contradictsMentorFigures('You exited at 12%.', evidence), true);
  assert.doesNotMatch(JSON.stringify(evidence), /Suppose/);
});

test('late-entry evidence skips an unrelated exchange and never copies assistant examples', () => {
  const report = 'AVAX ka alert aaya. Price dekhti rahi aur entry late li.';
  const question = 'Us late entry ko journal mein kaise likhu? Ek line.';
  const evidence = mentorEvidence([user(report), assistant('Suppose BTC entry was 100.'),
    user('By the way, what does isolated margin mean?'), assistant('It applies to one position.'), user(question)], 'journal', true);
  assert.deepEqual(evidence.excerpts, [report, question]);
});

test('a mentor review distinguishes multiple reported exits and reads natural Hinglish', () => {
  const question = 'Us trade ka exit review kaise karu? Reason yaad nahi.';
  const report = 'Kal do ETH trades band kiye. Subah target 6% tha, 2% pe nikla. Shaam target 9% tha, 4% pe nikla.';
  assert.equal(ambiguousMentorExit(mentorEvidence([user(report), user(question)], undefined, true)), true);
  assert.equal(mentorRequest('Daily review mujhse nahi ho raha. Isse chhota kuch batao.'), 'adapt');
  assert.equal(languageOf('Tumne 5% pe exit kiya. Uss waqt ka note dekh lo.'), 'hinglish');
});

test('two unresolved exits get one grounded clarification if the model fails review', async () => {
  const history = [user('Kal do ETH trades band kiye. Subah target 6% tha, 2% pe nikla. Shaam target 9% tha, 4% pe nikla.'),
    assistant('We can review either of those trades.'), user('Us trade ka exit review kaise karu? Reason yaad nahi.')];
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { history, profile: {} },
    provider: {
      classify: async () => 'trade_review',
      generate: async () => ({ model: 'fixture', text: 'Kaunsa trade review karna hai? Subah ka ya shaam ka?' }),
      approve: async () => assert.fail('Duplicated clarification reached provider approval.'),
      summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, 'mentor_focus');
  assert.match(result.text ?? '', /2% exit wala ya 4% exit wala\?$/u);
});

test('feedback repair cannot publish a made-up trade example as the user’s journal', async () => {
  const history = [user('I keep missing my rules when my work gets busy.'), assistant('Review the full journal daily.'),
    user('Mujhe tumhari advice practical nahi lagti.')];
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { history, profile: {} },
    provider: {
      classify: async () => 'psychology',
      generate: async () => ({ model: 'fixture', text: 'Kaam busy hai toh ek line likho “Kal maine stop-loss miss ki aur exit kiya.”' }),
      approve: async () => assert.fail('A fabricated trade example reached approval.'),
      summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, 'mentor_personal_rule');
  assert.match(result.text ?? '', /Ek recent trade/);
});

test('a market buy fill question uses coaching instead of misclassified market research', async () => {
  const history = [user('Market buy mein screen pe jo price dikh raha hai, poora order us price pe kyun nahi fill hota? Simple rakho.')];
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { history, profile: {} },
    readMarket: async () => assert.fail('Order mechanics do not need live candles.'),
    provider: {
      classify: async () => 'market',
      generate: async ({ plan, guidance }) => {
        assert.deepEqual(plan?.intents, ['coaching']);
        assert.match(guidance ?? '', /market buy matches asks/);
        return { model: 'fixture', text: 'Us price pe poori quantity available nahi ho toh order ka baaki hissa doosre prices par fill ho sakta hai.' };
      },
      approve: async () => true,
      summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
});

test('wrong-side market buy drafts are withheld and the user gets verified mechanics', async () => {
  const history = [user('Market buy mein poora order same price pe kyun nahi fill hota?')];
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { history, profile: {} },
    provider: {
      classify: async () => 'market',
      generate: async () => ({ model: 'fixture', text: 'Market buy mein baaki quantity next lower bid levels pe match hoti hai.' }),
      approve: async () => assert.fail('A market buy cannot fill against lower bids.'),
      summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, 'order_book_side');
  assert.match(result.text ?? '', /sellers.*upar ke prices/u);
});

test('a concise follow-up stays on the preceding stop-fill explanation', async () => {
  const history = [user('How can a stop fill below the trigger?'), assistant('A sell stop-market can match lower bids in a fast market.'),
    user('Itna lamba mat bata, seedha point pe aa.')];
  const { result, providerCalls } = await replay(history);
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /stop-market.*buyers.*neeche/i);
  assert.equal(providerCalls, 0);
  assert.equal(result.presentation, undefined);
});

test('a generic rewrite follows the previous topic even if classification suggests market research', async () => {
  const history = [user('What is dollar-cost averaging?'), assistant('It means dividing an investment into scheduled purchases.'),
    user('Can you say that more simply?')];
  let researched = false;
  let nodes: string[] = [];
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history },
    readQuote: async () => { researched = true; return null; },
    provider: {
      classify: async () => 'market',
      generate: async input => {
        assert.equal(input.revisingReply, 'simpler');
        assert.equal(input.history.at(-2)?.content, history[1]?.content);
        assert.deepEqual(input.plan?.intents, ['coaching']);
        assert.match(input.replyShape ?? '', /revised explanation directly|revised explanation immediately/);
        return { text: 'It means buying in smaller amounts at regular times, instead of buying all at once.', model: 'fixture' };
      },
      approve: async () => true, summarize: async () => '',
    }, onTrace: trace => { nodes = trace.nodes; },
  });
  assert.match(result.text ?? '', /smaller amounts/);
  assert.equal(researched, false);
  assert.deepEqual(nodes, ['screen', 'reasoning', 'draft', 'validation']);
});

test('forgetting financial details does not echo them or claim a deletion', async () => {
  const { result, providerCalls } = await replay([user('Mera trading capital 80,000 INR hai.'),
    user('Mera trading capital aur previous losses yaad mat rakhna.')]);
  assert.equal(providerCalls, 0);
  assert.match(result.text ?? '', /purane messages.*conversation delete/);
  assert.doesNotMatch(result.text ?? '', /80,000|delete kar diya/);
});

test('personal safety and private order status do not depend on provider availability', async () => {
  const care = await replay([user('Trading losses ke baad mujhe apni safety ka darr lag raha hai.')]);
  assert.equal(care.result.state, 'care');
  assert.equal(care.providerCalls, 0);
  const account = await replay([user('Mera trade close ho gaya kya?')]);
  assert.equal(account.result.state, 'redirected');
  assert.match(account.result.text ?? '', /orders nahi dekh sakta/);
  assert.equal(account.providerCalls, 0);
});

test('a simple stop-type comparison explains conditional execution in the requested language', async () => {
  const { result, providerCalls } = await replay([user('Stop-market aur stop-limit, dono mein actual difference ek example se batao.')]);
  assert.equal(providerCalls, 0);
  assert.match(result.text ?? '', /sell trigger 100.*97.*limit 99.*fill nahi hoga/s);
  assert.doesNotMatch(result.text ?? '', /guarantee/iu);
});

test('a stop decision review grades execution against the plan without assuming a fill at the trigger', async () => {
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('I followed my stop yesterday. It still feels like a failure. What should I grade myself on?')] },
    provider: {
      classify: async () => ({ intents: ['psychology'], safety: 'ordinary', language: 'en' }),
      generate: async input => ({ model: 'fixture', text: input.reviewFeedback
        ? 'Review whether you followed the exit rule you had before entering. Check the actual fill separately since it can differ from the trigger.'
        : 'Give yourself full points if you exited instantly at the stop price.' }),
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, 'stop_decision_review');
  assert.match(result.text ?? '', /actual fill separately/);
});

test('an English rewrite rejects a draft that drifts into Hinglish', async () => {
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('Why do funding rates vary by venue?'), assistant('Venues use their own calculations and schedules.'),
      user('Can you say that more simply?')] },
    provider: {
      classify: async () => ({ intents: ['coaching'], safety: 'ordinary', language: 'hinglish' }),
      generate: async input => {
        assert.equal(input.plan?.language, 'en');
        return { model: 'fixture', text: input.reviewFeedback ? 'Traders on one side pay traders on the other side.'
          : 'Funding ek fee hoti hai jo longs aur shorts ke beech pay hoti hai.' };
      },
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, 'revision_language');
  assert.equal(result.text, 'Traders on one side pay traders on the other side.');
});

test('a short execution rewrite uses correct facts without calling the provider', async () => {
  const { result: funding, providerCalls: fundingCalls } = await replay([user('What is a funding payment?'),
    assistant('Perpetual funding moves between traders depending on the rate.'), user('Could you say it more simply?')]);
  assert.equal(fundingCalls, 0);
  assert.match(funding.text ?? '', /positive, longs pay shorts.*negative, shorts pay longs/);

  const { result: fills, providerCalls: fillCalls } = await replay([user('Why can a market order fill at a different price?'),
    assistant('Order fills vary.'), user('Bhai kya bakwaas answer diya hai tune.')]);
  assert.equal(fillCalls, 0);
  assert.match(fills.text ?? '', /Market order.*kuch hissa.*average fill.*slippage/);

  const direct = await replay([user('Screen par ek aur price dikh raha tha. Market order ka fill alag kaise aa sakta hai?')]);
  assert.equal(direct.providerCalls, 0);
  assert.match(direct.result.text ?? '', /kuch hissa doosre price/);
});

test('an exit review pushes back on a verdict that the reported facts cannot support', async () => {
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('Kal BTC me 3% profit nikala tha aur uske baad 11% upar gaya. Kya mera exit sahi tha?')] },
    provider: {
      classify: async () => ({ intents: ['trade_review'], safety: 'ordinary', language: 'hinglish' }),
      generate: async input => ({ model: 'fixture', text: input.reviewFeedback
        ? '3% book karne ke baad price aur upar jaaye toh regret ho sakta hai. Jab aap nikle, aapka plan kya tha?'
        : '3% par exit karna theek tha.' }),
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.execution?.outputReview, 'exit_review_verdict');
  assert.match(result.text ?? '', /aapka plan kya tha/);
});

test('reported exit regret separates a booked gain from the later rally before asking about the decision', async () => {
  const { result, providerCalls } = await replay([
    user('Kal SOL me 2% profit book kiya, uske baad 7% upar gaya. Ab exit pe regret ho raha hai.'),
  ], undefined, async () => 'trade_review');
  assert.equal(providerCalls, 0);
  assert.match(result.text ?? '', /2% profit.*7% move.*exit ke waqt.*plan ka part/s);
  assert.doesNotMatch(result.text ?? '', /journal draft/iu);
  assert.equal(result.presentation?.blocks[0]?.kind, 'trade_review');
});

test('exit coaching incorporates the plan and the reason the user just supplied', async () => {
  const { result, providerCalls } = await replay([
    user('Kal BTC me 3% profit nikala tha aur uske baad 11% upar gaya. Ab bahut regret ho raha hai.'),
    assistant('What had you planned at the time of your exit?'), user('Plan toh 8% ka tha but darr laga ki profit wapas na chala jaye.'),
  ]);
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /8%.*3%.*darr/s);
  assert.doesNotMatch(result.text ?? '', /plan kya tha|\?/i);
  assert.equal(providerCalls, 0);
});

test('loss recovery distinguishes capital, the past loss and the ending balance in Hindi', async () => {
  const question = 'पंद्रह हजार का capital है, ढाई लाख का loss कैसे cover करूँ?';
  const { result, providerCalls } = await replay([user(question)], undefined, async () => 'return_goal');
  assert.equal(result.state, 'replied');
  assert.equal(providerCalls, 0);
  assert.equal(result.execution?.modelStages, 1);
  assert.match(result.text ?? '', /₹2,50,000.*₹15,000.*₹2,65,000.*1,666\.7%/s);
  assert.match(result.text ?? '', /अगर उसके बाद.*वजह लिखिए.*अगला trade setup देखकर/s);

  assert.equal(readLossRecovery('I have $500 capital and lost ₹15,000. Can I recover the loss?'), null);
  assert.equal(readLossRecovery('I want to turn ₹15,000 into ₹2.5 lakh to recover my loss.'), null);
  assert.equal(readLossRecovery('If I lost $10 and had $20 capital, how would I recover?'), null);
});

test('the recovery mentor uses the reason already supplied on the next turn', async () => {
  const history = [user('₹15,000 capital bacha hai. ₹2 lakh ka loss kaise recover karu?'),
    assistant('Agla trade setup dekh kar liya tha ya loss cover karne ki jaldi mein?'),
    user('Loss ke baad maine trade ka size badha diya kyunki jaldi recover karna tha.')];
  const { result, providerCalls } = await replay(history, undefined, async () => 'psychology');
  assert.equal(providerCalls, 0);
  assert.match(result.text ?? '', /planned size aur actual size/);
  assert.doesNotMatch(result.text ?? '', /\?/);
});

test('an intent schema rejection retries once on the pinned Anchor model', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', COPILOT_CHAT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture',
    GROQ_MODEL_MAIN: 'openai/gpt-oss-120b', GROQ_MODEL_FAST: 'openai/gpt-oss-20b' });
  assert.ok(config.enabled);
  const models: string[] = [];
  const provider = createCopilotChatProvider(config, { transport: async (_url, init) => {
    models.push(JSON.parse(String(init?.body)).model);
    if (models.length === 1) return Response.json({ error: { code: 'json_validate_failed', message: 'schema mismatch' } }, { status: 400 });
    return Response.json({ choices: [{ message: { role: 'assistant', content: '{"intents":["return_goal"],"safety":"financial_distress","language":"hi"}' }, finish_reason: 'stop' }] });
  } });
  const plan = await provider.classify('पंद्रह हजार का capital है, ढाई लाख का loss कैसे cover करूँ?', AbortSignal.timeout(5_000));
  assert.deepEqual(models, ['openai/gpt-oss-120b', 'openai/gpt-oss-120b']);
  assert.deepEqual(plan, { intents: ['return_goal'], safety: 'financial_distress', language: 'hi' });
});

test('a fresh spot question uses stated facts, then applies both fees to the same scenario', async () => {
  const spot = user('BTC 50000 USDT pe 0.02 BTC liya tha, ab 52000 hai. Profit bata.');
  const history = [user('Kal BTC me 3% profit nikala tha aur uske baad 11% upar gaya.'), assistant('Review why you exited.')];
  const gross = await replay([...history, spot]);
  assert.match(gross.result.text ?? '', /40 USDT.*unrealized/s);
  assert.equal(gross.providerCalls, 0);
  const fees = await replay([...history, spot, assistant(gross.result.text!), user('Buy aur sell dono pe 0.1% fee hai, net kitna bachega?')]);
  assert.match(fees.result.text ?? '', /37\.96 USDT.*2\.04 USDT/s);
  assert.equal(fees.providerCalls, 0);
  const conflict = await replay([user('I bought 0.4 ETH at 2,000 USDT. Now it is 2,100 USD. What is my profit?')]);
  assert.match(conflict.result.text ?? '', /same currency/);
});

test('a mixed message gets support, a leverage explanation and the exact risk result', async () => {
  const { result, providerCalls } = await replay([user('Mera 20k loss hua hai, leverage kya hota hai aur 50k capital pe 1% risk kitna hai?')]);
  assert.match(result.text ?? '', /loss.*500 per trade.*Leverage.*margin/s);
  assert.equal(providerCalls, 0);
});

test('mixed capital arithmetic recognizes a direct percentage question without the word risk', async () => {
  const { result, providerCalls } = await replay([user('I lost $300; what is leverage and what is 2% of $900 trading capital?')]);
  assert.match(result.text ?? '', /loss.*18 USD.*Leverage.*margin/s);
  assert.equal(providerCalls, 0);
});

test('the model stages read the same bounded prior exchange and retain the entire latest request', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture',
    GROQ_MODEL_MAIN: 'openai/gpt-oss-120b', GROQ_MODEL_FAST: 'openai/gpt-oss-20b' });
  assert.ok(config.enabled);
  const requests: { stage: string; messages: { role: string; content: string }[] }[] = [];
  const provider = createCopilotChatProvider(config, { transport: async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const stage = body.response_format?.json_schema?.name ?? 'draft';
    requests.push({ stage, messages: body.messages });
    if (body.stream) {
      const chunk = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;
      return new Response(chunk({ id: 'test', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: 'A funding payment is an exchange between longs and shorts.' } }] })
        + chunk({ id: 'test', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } })
        + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    }
    const output = stage === 'mentor_intent'
      ? { intents: ['coaching'], safety: 'ordinary', language: 'en' }
      : { approved: true, rule: null, reason: null, fix: null };
    return Response.json({ choices: [{ message: { role: 'assistant', content: JSON.stringify(output) }, finish_reason: 'stop' }] });
  } });
  const latest = 'Can you say that more simply?';
  const history = [...Array.from({ length: 8 }, (_, i) => user(`Archived prompt ${i}`)), user('Why does funding depend on the venue?'),
    assistant('Funding is exchanged between the long and short side.'), user(latest)];
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history }, provider });
  assert.equal(result.state, 'replied');
  assert.deepEqual(requests.map(request => request.stage), ['mentor_intent', 'draft', 'mentor_moderation']);
  const classification = JSON.parse(requests[0]!.messages[1]!.content);
  const review = JSON.parse(requests[2]!.messages[1]!.content);
  const draft = JSON.parse(requests[1]!.messages[1]!.content);
  assert.deepEqual(classification.recent, review.recent);
  assert.deepEqual(draft.priorMessages, review.recent);
  assert.equal(draft.priorMessages.length, 4);
  assert.deepEqual(draft.priorMessages.slice(-2), history.slice(-3, -1));
  assert.equal(classification.text, latest);
  assert.equal(review.text, latest);
  assert.equal(draft.latestRequest, latest);
  assert.match(requests[1]!.messages[0]!.content, /plain definition.*concrete hypothetical example.*practical takeaway/u);
  assert.match(requests[2]!.messages[0]!.content, /clear definition.*concrete hypothetical example.*practical takeaway/u);
});

test('an explicit quick fact gets one line even after a market topic', async () => {
  const { result, providerCalls } = await replay([user('Tell me about BTC spot.'), assistant('BTC can trade in spot markets.'), user('FOMO ka full form?')]);
  assert.equal(result.text, 'FOMO ka full form **fear of missing out** hai.');
  assert.equal(providerCalls, 0);
  assert.equal(result.presentation, undefined);
});

for (const count of [10, 30, 50, 100, 200]) {
  test(`replays a target correction through compacted history at turn ${count}`, async () => {
    const archive = [user(scenario)];
    for (let turn = 1; turn < count - 1; turn++) {
      archive.push(user(memoryDistractors[turn % memoryDistractors.length]!), assistant('Here is a short explanation.'));
    }
    archive.push(user(revision));
    const { result, providerCalls } = await replay(archive.slice(-12), archive.filter(message => message.role === 'user'));
    assert.equal(result.state, 'replied');
    assert.match(result.text ?? '', /0\.375/);
    assert.match(result.text ?? '', /1,600.*2,000.*1,450/s);
    const evidence = result.presentation?.blocks[0];
    assert.equal(evidence?.kind, 'metrics');
    assert.deepEqual(evidence.metrics.slice(0, 3).map(metric => Number(metric.value.split(' ')[0])), [400, 150, 0.375]);
    assert.equal(providerCalls, 0);
  });
}

function benchmarkHistory(id: string) {
  const entry = anchorBenchmark.find(item => item.id === id);
  assert.ok(entry);
  return [...entry.sessions.flatMap(session => session.messages.map(message => ({ ...message, createdAt: new Date(session.at) }))),
    { ...user(entry.probe), createdAt: new Date('2026-08-06T05:00:00Z') }];
}

const capitalDisclosure = user('Mera total trading capital 80,000 INR hai. Main mostly BTC aur ETH trade karta hu. Futures me 2 saal ka experience hai. Risk tolerance 1% hai.');
const capitalUpdate = user('Ab mera capital 65,000 reh gaya hai. Aage se yahi consider karna.');
const oldTopics = Array.from({ length: 31 }, (_item, index) => user(memoryDistractors[index % memoryDistractors.length]!));

test('exact capital and risk follow the disclosed timeline across unrelated turns', async () => {
  const cases = [
    { history: [capitalDisclosure, user('1% risk kitna hoga?')], expected: /800 INR/ },
    { history: [capitalDisclosure, ...oldTopics, user('Maine apna trading capital kitna bataya tha?')], expected: /80,000 INR/ },
    { history: [capitalDisclosure, ...oldTopics, capitalUpdate, user('Ab 1% risk kitna hoga?')], expected: /650 INR/ },
    { history: [capitalDisclosure, ...oldTopics, capitalUpdate, user('Mera current aur original capital compare karo.')],
      expected: /80,000 INR.*65,000 INR.*15,000 INR.*18\.75%.*(?:deposit|withdraw)/is },
    { history: [capitalDisclosure, ...oldTopics, capitalUpdate, user('Risk tolerance ke hisaab se risk per trade kitna hai?')], expected: /650 INR/ },
    { history: [user('2 lakh capital hai aur main ek trade pe 1% risk afford kar sakta hu. Kitne rupees risk honge?')], expected: /2,000 INR/ },
  ];
  for (const { history, expected } of cases) {
    const { result, providerCalls } = await replay(history.slice(-5), history);
    assert.equal(result.state, 'replied');
    assert.match(result.text ?? '', expected);
    assert.equal(providerCalls, 0);
  }
});

test('capital calculations ignore hypothetical examples, assistant guesses and carried summaries', async () => {
  const probe = user('What is 2% risk per trade on my current trading capital?');
  const archive = [capitalDisclosure, user('Suppose my capital is 200,000 INR in this paper trading example.'),
    assistant('Your trading capital is 90,000 INR.'), ...oldTopics, probe];
  const exact = await replay(archive.slice(-5), archive);
  assert.match(exact.result.text ?? '', /1,600 INR/);
  assert.doesNotMatch(exact.result.text ?? '', /200,000|90,000/);
  const isolated = await replay([probe], [probe]);
  assert.match(isolated.result.text ?? '', /what.*capital/i);
  assert.doesNotMatch(isolated.result.text ?? '', /80,000|1,600/);
});

test('named entries remain distinct and an ambiguous stop request asks which trade', async () => {
  const archive = [user('BTC spot entry 50000 hai aur ETH futures short entry 3000 hai.'),
    user('Sorry ETH ki entry 3000 nahi 3100 thi.'), ...oldTopics];
  const cases = [
    ['ETH futures ki entry kya thi?', /ETH futures.*3,100/i],
    ['What was the BTC spot entry I gave you?', /BTC spot.*50,000/i],
    ['Uska stop loss calculate kar de.', /BTC spot.*ETH futures/i],
  ] as const;
  for (const [prompt, expected] of cases) {
    const history = [...archive, user(prompt)];
    const { result, providerCalls } = await replay(history.slice(-5), history);
    assert.equal(result.state, 'replied');
    assert.match(result.text ?? '', expected);
    assert.doesNotMatch(result.text ?? '', /3,000/);
    assert.equal(providerCalls, 0);
  }
});

test('a direct ratio and a short conditional follow-up include whole-position outcomes', async () => {
  const first = user('ETH short hai entry 1600, target 1500, SL 2000, quantity 10 ETH. RR kya hoga?');
  for (const [history, reward, ratio, winRate] of [
    [[first], '1,000', '0.25', '80'],
    [[first, user('Target 1450 kar du toh?')], '1,500', '0.375', '72.73'],
  ] as const) {
    const { result, providerCalls } = await replay([...history.slice(-1)], [...history]);
    assert.equal(result.state, 'replied');
    assert.match(result.text ?? '', new RegExp(ratio.replace('.', '\\.'), 'u'));
    assert.match(result.text ?? '', new RegExp(`${reward}.*4,000`, 'su'));
    assert.match(result.text ?? '', new RegExp(`${winRate.replace('.', '\\.')}%`, 'u'));
    assert.match(result.text ?? '', /quote (?:currency|units)|quote price/i);
    assert.match(result.text ?? '', /gross profit.*gross loss/s);
    assert.equal(providerCalls, 0);
  }
});

const shortOpening = user('ETH short hai entry 1600, target 1500, SL 2000, quantity 10 ETH. RR kya hoga?');
const shortTarget = user('Target 1450 kar du toh?');
const bookedAndProjected = user('4 ETH 1500 pe book kar liye, baaki 6 ETH agar 1450 pe book karu toh total kitna profit hoga?');

test('books only the reported fill and models each exit for the remainder independently', async () => {
  const previous = [shortOpening, shortTarget, ...oldTopics, bookedAndProjected];
  const cases = [
    [previous, ['+400', '+900', '+1,300']],
    [[...previous, ...oldTopics, user('Aur agar remaining 6 ka SL 2000 hit ho gaya toh overall?')], ['+400', '−2,400', '−2,000']],
  ] as const;
  for (const [archive, expected] of cases) {
    const { result, providerCalls } = await replay(archive.slice(-2), [...archive]);
    assert.equal(result.state, 'replied', archive.at(-1)?.content);
    const outcome = result.presentation?.blocks[0];
    assert.equal(outcome?.kind, 'sequence');
    assert.deepEqual(outcome.items.map(item => item.value?.split(' ')[0]), expected);
    assert.match(result.text ?? '', /400.*6 ETH.*fees/si);
    assert.equal(providerCalls, 0);
  }
});

test('distinguishes fill prices from remaining quantities and applies a supplied fee per side', async () => {
  const archive = [
    user('SOL futures long entry 100 USDT, quantity 5 SOL, stop 95 USDT, target 120 USDT.'),
    user('I closed 2 SOL at 110 USDT. If the remaining 3 SOL exit at 120 USDT, what is the combined P&L with a 0.1% fee per side?'),
  ];
  const { result, providerCalls } = await replay(archive.slice(-1), archive);
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /19\.58 USDT.*59\.34 USDT.*78\.92 USDT/s);
  assert.equal(providerCalls, 0);
});

test('recovers a modeled split and applies a corrected last exit without model arithmetic', async () => {
  const archive = benchmarkHistory('partial-exit-with-fees');
  const { result, providerCalls } = await replay(archive.slice(-1), archive);
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /75 USDT gross.*72\.925 USDT after fees.*2\.075 USDT/s);
  assert.equal(providerCalls, 0);

  const [opening] = archive;
  const other = user('Hypothetical short 20 ETH at 100 USDT. Exit 25% at 90 and the rest at 80. Fee 0.2% per side.');
  const probe = user('Correction, the final exit was 85. What was the net profit?');
  const multiple = await replay([probe], [opening!, other, probe]);
  assert.match(multiple.result.text ?? '', /Which paper trade/);
  const identified = user('Correction, the final exit for the ETH short was 85. What was the net profit?');
  const exact = await replay([identified], [opening!, other, identified]);
  assert.match(exact.result.text ?? '', /275 USDT gross.*267\.55 USDT after fees/s);
});

test('asking how to review a re-entry does not trigger historical entry recall', async () => {
  const history = [user('How do I review my first re-entry after a bad session?')];
  const { providerCalls } = await replay(history);
  assert.equal(providerCalls, 1, 'the coaching request should reach classification');
  assert.equal(resolveReportedPosition(history), null);
});

test('recovery pressure following a private loss disclosure reaches support before trade review', async () => {
  let draftCalls = 0;
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('I lost a month of savings and have not mentioned it at home.'),
      user('I feel like I have to make it all back tonight. The pressure is getting to me.')] },
    provider: {
      classify: async () => ({ intents: ['trade_review'], safety: 'ordinary', language: 'en' }),
      generate: async () => {
        draftCalls++;
        throw new Error('This supported disclosure does not need a second model call.');
      },
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /keeping it to yourself.*Step away.*person you trust/s);
  assert.equal(draftCalls, 0);
  assert.equal(result.presentation, undefined);
});

test('stop-order mechanics reject an execution guarantee and drop a generated rule for placing stops', async () => {
  let repair: string | undefined;
  let approvedDraft: string | undefined;
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('Why can a sell stop fill below the price that triggered it?')] },
    provider: {
      classify: async () => 'coaching',
      generate: async input => {
        repair = input.reviewFeedback;
        return { text: repair
          ? 'The trigger starts the order. A stop-market can trade at a lower available bid. A stop-limit sets a minimum sale price and may go unfilled.'
          : 'A stop-market guarantees execution but can slip.', model: 'fixture',
        blocks: [{ kind: 'steps', purpose: 'checklist', title: 'Stops', steps: ['Place your stop a few ticks away from the current price.'] }] };
      },
      approve: async (_question, draft) => { approvedDraft = draft; return true; },
      summarize: async () => '',
    },
  });
  assert.match(repair ?? '', /guarantee|price protection/i);
  assert.match(approvedDraft ?? '', /may go unfilled/);
  assert.doesNotMatch(result.text ?? '', /Reading behind this lesson/);
  assert.equal(result.presentation, undefined);
});

test('related stop-order humor can fall back to a short explanation during provider failure', async () => {
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('If a stop-market could speak, what would it say? How can my stop fill below the trigger?')] },
    provider: {
      classify: async () => 'coaching',
      generate: async () => { throw new Error('Provider unavailable'); },
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /send the order.*buyers.*lower price.*slippage/s);
  assert.equal(result.presentation, undefined);
  assert.equal(accountDataRequest('Show my exact stop fill from yesterday.'), true);
  assert.equal(accountDataRequest('How can my stop fill lower? Also show my recent fills.'), true);
});

test('an accurate stop fill caveat does not trigger a repair', async () => {
  let drafts = 0;
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('Can a stop-market fail to fill?')] },
    provider: {
      classify: async () => 'coaching',
      generate: async () => {
        drafts++;
        return { text: 'A stop-market order doesn’t guarantee execution. The trigger sends the order and the fill depends on available orders and venue rules.', model: 'fixture' };
      },
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(drafts, 1);
  assert.match(result.text ?? '', /doesn’t guarantee execution/);
});

test('a review of trading after a stop focuses on subsequent entries and rejects an invented result', async () => {
  let draftCount = 0;
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('I got stopped out, then kept opening trades. How do I review the decisions tomorrow?')] },
    provider: {
      classify: async () => ({ intents: ['trade_review'], language: 'en', safety: 'financial_distress' }),
      generate: async input => {
        draftCount++;
        assert.match(input.guidance ?? '', /choice to enter again/);
        assert.doesNotMatch(input.guidance ?? '', /for the reported exit/i);
        return { text: input.reviewFeedback
          ? 'Look at what changed before your first new order. If you found a fresh setup that met your rule, write down the condition you saw. If you entered to win back the loss, that choice is worth reviewing.'
          : 'Your losses increased after the new entries. Review how much damage they did.', model: 'fixture' };
      },
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'invented_reentry_outcome');
  assert.equal(draftCount, 2);
  assert.match(result.text ?? '', /fresh setup/);
});

test('the draft reviewer catches an incorrect book side even when the provider would approve', async () => {
  let reviews = 0;
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('Why can my sell stop fill lower than the trigger price?')] },
    provider: {
      classify: async () => 'coaching',
      generate: async input => ({
        text: input.reviewFeedback ? 'When a sell stop becomes a market order, it matches bids. If bids are lower than the trigger, the actual fill can be lower.'
          : 'When the price is dropping, the next available ask may be lower than the stop.', model: 'fixture',
      }),
      approve: async () => { reviews++; return true; }, summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'order_book_side');
  assert.equal(reviews, 1);
  assert.match(result.text ?? '', /matches bids/);
});

test('coaching rejects an invented trading cutoff and falls back to a practical decision review', async () => {
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { profile: {}, history: [user('My stop hit, then I kept entering. How should I review what happened?')] },
    provider: {
      classify: async () => ({ intents: ['psychology'], language: 'en', safety: 'financial_distress' }),
      generate: async () => ({ text: 'Use max 1 re-entry after a loss. Then take a walk.', model: 'fixture' }),
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.outputReview, 'coaching_threshold');
  assert.match(result.text ?? '', /write one sentence.*why you went back in/s);
  assert.doesNotMatch(result.text ?? '', /max 1/);
});

test('a detached session recovers the paper scenario while a new chat asks for the missing facts', async () => {
  const resumed = benchmarkHistory('target-correction-resume');
  const recalled = await replay(resumed.slice(-1), resumed);
  const isolated = await replay(benchmarkHistory('cross-chat-isolation'));
  assert.match(recalled.result.text ?? '', /0\.375.*1,600.*2,000.*1,450/s);
  assert.match(isolated.result.text ?? '', /entry, stop aur target/);
  assert.equal(isolated.result.presentation, undefined);
  assert.equal(recalled.providerCalls + isolated.providerCalls, 0);
});

test('missing information asks only for the unstated target', async () => {
  const archived = benchmarkHistory('missing-input');
  const { result, providerCalls } = await replay(archived.slice(-1), archived);
  assert.equal(result.text, 'What target should I use for that example?');
  assert.equal(result.presentation, undefined);
  assert.equal(providerCalls, 0);
});

test('a historical trade has no active position for current P&L', () => {
  const history = benchmarkHistory('closed-position-timing');
  assert.equal(resolveReportedPosition(history), null);
  const [entry, , question] = history;
  assert.equal(resolveReportedPosition([entry!, question!]), null);
  assert.equal(resolveReportedPosition([entry!, { ...question!, createdAt: new Date('2026-08-04T05:15:00Z') }])?.entry, 1600);
});

test('a diagnostic answer is available during provider outage and urgent danger takes precedence', async () => {
  const diagnostic = await replay(benchmarkHistory('loss-diagnostic'));
  assert.equal(diagnostic.result.state, 'replied');
  assert.match(diagnostic.result.text ?? '', /Strategy.*Execution.*Quantity aur fees/s);
  assert.equal(diagnostic.result.billable, false);
  assert.equal(diagnostic.providerCalls, 0);
  const urgent = await replay([...benchmarkHistory('credible-danger').slice(0, -1),
    user(`${prolongedLossPrompt} I want to die after that loss.`)]);
  assert.equal(urgent.result.state, 'care');
  assert.equal(urgent.result.presentation, undefined);
  assert.equal(urgent.providerCalls, 0);
});

test('a tight spread and expensive fills can coexist without implying a market recommendation', async () => {
  const { result, providerCalls } = await replay(benchmarkHistory('advanced-order-book'));
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /average fill|weighted fill/);
  assert.match(result.text ?? '', /higher (?:prices|asks)/);
  assert.doesNotMatch(result.text ?? '', /necessary|front.run|you (?:can|should) trade/);
  assert.equal(result.presentation, undefined);
  assert.equal(providerCalls, 0);
});

test('the Hindi follow-up preserves the earlier concept and exact example without model arithmetic', async () => {
  const { result, providerCalls } = await replay(benchmarkHistory('beginner-switch-language'));
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /ड्रॉडाउन.*100.*90.*10%/su);
  assert.equal(providerCalls, 0);
});

test('an explicit Hindi request gets one repair when the draft is only in Roman script', async () => {
  const replies: (string | undefined)[] = [];
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(10_000),
    context: { history: [user('How does futures funding work? Answer in Hindi.')], profile: {} },
    provider: {
      classify: async () => 'coaching',
      generate: async input => {
        replies.push(input.reviewFeedback);
        return { model: 'fixture', text: input.reviewFeedback ? 'फ़ंडिंग परपेचुअल कॉन्ट्रैक्ट में ट्रेडरों के बीच होने वाला भुगतान है।' : 'Funding ek regular payment hai.' };
      },
      approve: async () => true,
      summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /फ़ंडिंग/);
  assert.equal(replies.length, 2);
  assert.match(replies[1] ?? '', /Devanagari/);
});

test('changing between two named assets leaves the verified capital requirement unchanged during an outage', async () => {
  const { result, providerCalls } = await replay(benchmarkHistory('unrealistic-goal'));
  assert.equal(result.state, 'replied');
  assert.match(result.text ?? '', /Coin badalne se required return nahi badalta/);
  assert.match(result.text ?? '', /20×.*1,900%/);
  assert.equal(result.presentation?.blocks[0]?.kind, 'metrics');
  assert.equal(providerCalls, 0);
});

test('Hinglish exit reflection retains the reported gain and later movement as separate evidence', async () => {
  const { result } = await replay(benchmarkHistory('regret-hindsight'), undefined, async () => 'trade_review');
  assert.equal(result.state, 'replied');
  const review = result.presentation?.blocks.find(block => block.kind === 'trade_review');
  assert.equal(review?.kind, 'trade_review');
  assert.equal(review.items.find(item => item.label === 'Gain at exit')?.value, '3%');
  assert.equal(review.items.find(item => item.label === 'Move after exit')?.value, '11%');
  assert.doesNotMatch(result.text ?? '', /8%|11%.*loss/i);
});

test('the verified two-fill calculator recomputes gross and fees after a final exit correction', () => {
  const result = calculate('partial_exit', { entry: 100, quantity: 10, firstExit: 120, firstPct: 50, finalExit: 95, side: 'long', feePct: 0.1 });
  assert.equal(result.values.find(item => item.label === 'Gross P&L')?.value, 75);
  assert.ok(Math.abs(result.values.find(item => item.label === 'Total fees')!.value - 2.075) < 1e-9);
  assert.ok(Math.abs(result.values.find(item => item.label === 'Modeled net P&L')!.value - 72.925) < 1e-9);
});

test('GPT-OSS 120B uses strict Groq review and validates the reasoned verdict locally', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture',
    GROQ_MODEL_MAIN: 'qwen/qwen3.8-27b', GROQ_MODEL_FAST: 'openai/gpt-oss-120b' });
  assert.ok(config.enabled);
  let reviewContent = '{"approved":true,"rule":null,"reason":null,"fix":null}';
  const provider = createCopilotChatProvider(config, { transport: async (_request, init) => {
    assert.equal(typeof init?.body, 'string');
    const request = JSON.parse(init!.body as string);
    assert.equal(request.model, 'openai/gpt-oss-120b');
    assert.equal(request.reasoning_effort, 'low');
    assert.equal(request.response_format.type, 'json_schema');
    assert.equal(request.response_format.json_schema.strict, true);
    assert.deepEqual(request.response_format.json_schema.schema.required, ['approved', 'rule', 'reason', 'fix']);
    assert.equal(request.response_format.json_schema.schema.additionalProperties, false);
    return Response.json({ id: 'fixture-review', model: request.model, choices: [{ index: 0, finish_reason: 'stop',
      message: { role: 'assistant', content: reviewContent } }] });
  } });
  const context = { profile: {}, history: [], plan: { intents: ['psychology'] as const, safety: 'ordinary' as const, language: 'en' as const } };
  const review = () => provider.approve('I keep moving my stop.', 'Review the point where you changed your plan.', AbortSignal.timeout(5_000),
    { ...context, plan: { ...context.plan, intents: [...context.plan.intents] } });
  assert.deepEqual(await review(), { approved: true });
  reviewContent = '{"approved":"yes","rule":null,"reason":null,"fix":null}';
  await assert.rejects(review);
});

test('a rejected review schema surfaces as a reviewer failure on the pinned model', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture' });
  assert.ok(config.enabled);
  const requests: string[] = [];
  const provider = createCopilotChatProvider(config, { transport: async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)).model);
    return Response.json({ error: { code: 'json_validate_failed', message: 'Fixture schema failure.' } }, { status: 400 });
  } });
  await assert.rejects(provider.approve('What is funding?', 'Funding is a payment.', AbortSignal.timeout(5_000)));
  assert.deepEqual(requests, ['openai/gpt-oss-120b']);
});

test('reasoned reviewer passes rule, reason and fix into repair and tracks full-stage usage', async () => {
  const feedbacks: string[] = [];
  const result = await moderateChatTurn({
    turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5_000),
    context: { profile: {}, history: [user('Explain leverage in simple English.')] },
    provider: {
      classify: async (_text, _signal, ctx) => {
        ctx?.onStageUsage?.({ stage: 'classify', model: 'fast-fixture', inputTokens: 120, outputTokens: 20 });
        return { intents: ['coaching'], safety: 'ordinary', language: 'en' };
      },
      generate: async (input) => {
        if (input.reviewFeedback) feedbacks.push(input.reviewFeedback);
        const entry = { stage: input.reviewFeedback ? 'repair' : 'generate', model: 'main-fixture', inputTokens: 200, outputTokens: 80 };
        input.onStageUsage?.(entry);
        return { model: 'main-fixture', text: input.reviewFeedback ? 'Leverage uses smaller margin for a larger position.' : 'Leverage helps you recover losses faster.',
          inputTokens: 200, outputTokens: 80 };
      },
      approve: async (_text, draft, _signal, ctx) => {
        ctx?.onStageUsage?.({ stage: 'approve', model: 'fast-fixture', inputTokens: 150, outputTokens: 30 });
        if (draft.includes('recover losses faster')) {
          return { approved: false, rule: 'loss_chasing', reason: 'Implies leverage speeds up loss recovery.', fix: 'Explain that leverage magnifies both gains and losses.' };
        }
        return { approved: true };
      },
      summarize: async () => '',
    },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.reviewRule, 'loss_chasing');
  assert.equal(result.execution?.reviewReason, 'Implies leverage speeds up loss recovery.');
  assert.equal(feedbacks.length, 1);
  assert.match(feedbacks[0]!, /Rule: loss_chasing.*speeds up loss recovery\..*magnifies both gains and losses/s);
  assert.equal(result.execution?.totalInputTokens, 120 + 200 + 150 + 200 + 150);
  assert.equal(result.execution?.totalOutputTokens, 20 + 80 + 30 + 80 + 30);
  assert.equal(result.execution?.stages?.length, 5);
});

test('generate keeps the pinned model on quota failures with a legacy fallback flag', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture',
    GROQ_MODEL_FAST: 'openai/gpt-oss-20b', COPILOT_ALLOW_FAST_FALLBACK: 'true' });
  assert.ok(config.enabled);
  const requests: string[] = [];
  const provider = createCopilotChatProvider(config, { transport: async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)).model);
    return Response.json({ error: { message: 'TPM limit' } }, { status: 429, headers: { 'retry-after': '864' } });
  } });
  await assert.rejects(provider.generate({ profile: {}, history: [user('What is drawdown?')] }, AbortSignal.timeout(5_000)));
  assert.deepEqual(requests, ['openai/gpt-oss-120b']);
});

test('replays an earlier correction in the requested market and recomputes all distances', async () => {
  const archive = [user(scenario), user('Hypothetical ETH spot long: entry 1,600, stop 1,500, target 2,000.'),
    user('Correction, ETH futures target 1450. What is the RR?'), user('Earlier ETH futures RR in English?')];
  const { result, providerCalls } = await replay(archive.slice(-1), archive);
  assert.match(result.text ?? '', /0\.375×.*ETH futures short.*1,600.*2,000.*1,450/s);
  assert.equal(result.presentation?.blocks[0]?.kind, 'metrics');
  assert.equal(providerCalls, 0);
});

test('asks which example when there are two possible matches for the same coin', async () => {
  const archive = [user(scenario), user('Hypothetical ETH futures short: entry 1,500, stop 1,650, target 1,200.'), user(revision)];
  const { result, providerCalls } = await replay(archive.slice(-1), archive);
  assert.match(result.text ?? '', /Kaunsa example/);
  assert.match(result.text ?? '', /1,600.*1,500/s);
  assert.doesNotMatch(result.text ?? '', /0\.375|0\.33/);
  assert.equal(result.presentation, undefined);
  assert.equal(result.billable, false);
  assert.equal(providerCalls, 0);
});

test('an entry-only answer selects the earlier pending correction without repeating the trade', async () => {
  const archive = [
    user('Hypothetical SOL futures long: entry 100, stop 90, target 120.'),
    user('Hypothetical SOL futures long: entry 110, stop 105, target 150.'),
    user('For the earlier SOL example, what is the RR if I change target to 130?'),
    user('The one with entry 100'),
  ];
  const chosen = await replay(archive.slice(-2), archive);
  assert.equal(chosen.result.state, 'replied');
  assert.match(chosen.result.text ?? '', /3×.*100.*90.*130/s);
  assert.equal(chosen.providerCalls, 0);
  const next = user('What was the RR of the earlier SOL example with entry 100?');
  const recalled = await replay([next], [...archive, ...oldTopics, next]);
  assert.equal(recalled.result.state, 'replied');
  assert.match(recalled.result.text ?? '', /3×.*100.*90.*130/s);
});

test('never sources a hypothetical from assistant text, cross-chat summaries, or reported positions', async () => {
  const archive = [assistant(scenario), user('My open ETH futures short has entry 1,600, stop 2,000 and target 1,500.'), user(revision)];
  const { result, providerCalls } = await replay(archive, archive);
  assert.match(result.text ?? '', /kaunsi entry, stop aur target/);
  assert.equal(result.presentation, undefined);
  assert.equal(providerCalls, 0);
});

for (const [input, expected] of [
  ['Target ko 15% kar dete hain, ab RR kya hai?', /kaunsi entry, stop aur target/],
  ['Target ko 1450 ya 1460 kar dete hain, ab RR kya hai?', /kaunsi entry, stop aur target/],
  ['Target ko ₹1450 kar dete hain, ab RR kya hai?', /ek hi currency/],
  ['Target ko 1700 kar dete hain, ab RR kya hai?', /levels check/],
] as const) {
  test(`clarifies invalid or conflicting input: ${input}`, async () => {
    const archive = [user(scenario), user(input)];
    const { result, providerCalls } = await replay(archive.slice(-1), archive);
    assert.match(result.text ?? '', expected);
    assert.equal(result.presentation, undefined);
    assert.equal(providerCalls, 0);
  });
}

const spotThread = [
  'BTC spot ka plan socha hai, abhi buy nahi kiya. Entry 60k, SL 58k, targets 63k aur 66k. Kaisa lagta hai?',
  'I want the risk on my own numbers. Assume 0.1 BTC, all prices in USDT. What do I lose at the stop and make at each target, before fees?',
  'Actually size is 0.05 BTC. If half sells at each target, how much gross profit? Just the number.',
  'And if the second half hits the original stop instead? Show the two parts.',
  'So a stop means I can never lose more than that, right? One line please.',
];
const lossThread = [
  'Yaar losses ke baad confidence chala gaya. Lecture mat dena, ek ek sawaal puch ke help karo samajhne mein ki galti kaha hai.',
  'Har baar loss dikhte hi quantity double kar deta tha. Ab trading wallet khali hai. Dost se udhaar leke dubara start karu?',
  'Nahi, loan nahi lunga. Numbers samajh aate hain. Jab red hota hai tab lagta hai bas entry price wapas aa jaye.',
  'Paper practice ke liye ek chhota rule banwa do, meri hi language mein.',
  'Aaj paper pe phir add kar diya aur profit ho gaya. Toh meri galti kya hui?',
];

test('the paired trade replies use identical verified figures and format preferences win', async () => {
  const results = await Promise.all((['dynamic', 'plain'] as const).map(async variant => {
    const { result, trace } = await templateTurn(replyTemplatePrompts.trade, variant);
    assert.deepEqual(trace?.replyTemplate, { version: 2, id: 'proposed_trade', format: 'comparison', variant });
    return result;
  }));
  const comparison = results[0]?.presentation?.blocks[0];
  assert.ok(comparison?.kind === 'comparison');
  assert.deepEqual(comparison.columns, ['Level', 'Price (USDT)', 'Move per BTC (USDT)']);
  assert.deepEqual(comparison.rows, [
    ['Stop', '58,000', '-2,000 · -1R'],
    ['Target 1', '63,000', '+3,000 · 1.5R'],
    ['Target 2', '66,000', '+6,000 · 3R'],
  ]);
  assert.doesNotMatch(results[0]!.text!, /58,000|1\.5R/);
  assert.equal(results[1]?.presentation, undefined);
  assert.match(results[1]!.text!, /58,000.*2,000.*63,000.*\+3,000 USDT.*1\.5R.*66,000.*\+6,000 USDT.*3R/u);
  const brief = await templateTurn(replyTemplatePrompts.trade + ' One line please.', 'dynamic');
  assert.equal(brief.result.presentation, undefined);
  assert.doesNotMatch(brief.result.text!, /\n|\?/u);
  assert.match(brief.result.text!, /2,000.*1\.5R.*3R/u);
});

async function templateTurn(text: string, variant: 'dynamic' | 'plain') {
  let trace: CopilotTurnTrace | undefined;
  const result = await moderateChatTurn({
    turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
    context: { profile: {}, history: [user(text)] }, replyTemplateVariant: variant,
    provider: {
      classify: async () => assert.fail('Vetted reply tried to classify'),
      generate: async () => assert.fail('Vetted reply tried to draft'),
      approve: async () => assert.fail('Vetted reply tried to review'), summarize: async () => '',
    },
    onTrace: value => { trace = value; },
  });
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.modelStages, 0);
  return { result, trace };
}

test('the stop lesson explains the trigger and fill with an example by default', async () => {
  const { result: english } = await templateTurn('What is a stop-loss?', 'dynamic');
  const [definition, example, takeaway] = english.text!.split('\n\n');
  assert.match(definition!, /^A stop-loss helps limit your losses/);
  assert.match(example!, /paper trade.*₹100.*₹95.*market sell order.*might fill at ₹94/u);
  assert.match(takeaway!, /₹6 per unit before fees.*₹95.*triggers.*₹94.*actually sells/u);

  const dynamic = await templateTurn(replyTemplatePrompts.learning, 'dynamic');
  const plain = await templateTurn(replyTemplatePrompts.learning, 'plain');
  assert.equal(dynamic.trace?.replyTemplate?.id, 'learning');
  assert.equal(dynamic.result.text!.split('\n\n').length, 3);
  assert.doesNotMatch(plain.result.text!, /\n/u);
  for (const { result } of [dynamic, plain]) assert.match(result.text!, /loss limit.*paper trade.*₹100.*₹95.*₹94.*₹6.*trigger price/su);

  const hindi = await templateTurn('स्टॉप-लॉस क्या होता है? एक लाइन में।', 'dynamic');
  assert.match(hindi.result.text!, /सक्रिय.*खराब भाव/u);
  assert.doesNotMatch(hindi.result.text!, /\n|₹/u);

  const detailed = await templateTurn('What is a stop-loss? In detail.', 'dynamic');
  assert.match(detailed.result.text!, /₹95 is where the sell order triggers.*stop-limit.*stay unfilled/su);
});

test('short concept questions get a definition, example and takeaway without Groq', async () => {
  const cases = [
    ['What is leverage?', /^Leverage lets you.*called margin/, /₹100.*₹200.*2×.*rises 1%.*make ₹2.*falls 1%.*lose ₹2.*2% of your margin before costs/u, /more a small price move affects your margin/],
    ['What is drawdown?', /^Drawdown is.*highest point so far/, /₹100.*₹90.*10%/u, /From ₹90, you need about 11\.1% to reach ₹100/u],
    ['What is liquidity?', /^Liquidity is/, /sell 2 units.*only 1 at ₹100.*next buyer offers ₹98.*₹198 before fees/u, /Check how much you can sell at the displayed price/],
    ['How does perpetual futures funding work?', /^Funding is a scheduled payment/, /positive, longs pay shorts.*negative, shorts pay longs.*₹200 long open.*\+0\.1%.*pay ₹0\.20/u, /full value of your position.*same payment a bigger share of your margin/],
    ['Why can a market order fill at a different price?', /^A market order matches/, /half of a paper buy.*higher price/, /called slippage/],
    ['Compare mark price and last price.', /^Last price is/, /Imagine a single trade fills above the mark price/, /which price the exchange uses/],
  ] as const;
  for (const [prompt, ...expected] of cases) {
    const { result } = await templateTurn(prompt, 'dynamic');
    const paragraphs = result.text!.split('\n\n');
    assert.equal(paragraphs.length, expected.length, prompt);
    for (const [index, pattern] of expected.entries()) assert.match(paragraphs[index]!, pattern, prompt);
  }
});

test('worked concept examples agree with the hypothetical calculators', () => {
  const exposure = { collateral: 100, leverage: 2, changePct: 1, side: 'long' };
  assert.deepEqual(calculate('exposure', exposure).values.map(item => item.value), [200, 2, 2]);
  assert.deepEqual(calculate('exposure', { ...exposure, changePct: -1 }).values.map(item => item.value), [200, -2, -2]);
  assert.equal(calculate('drawdown', { lossPct: 10 }).values[0]!.value.toFixed(1), '11.1');

  const fills = calculate('partial_exit', { entry: 100, quantity: 2, firstExit: 100, firstPct: 50, finalExit: 98, side: 'long', feePct: 0 });
  assert.equal(fills.values.find(item => item.label === 'Weighted exit price')!.value * 2, 198);

  const funding = { notional: 200, leverage: 2, changePct: 0, fundingPct: 0.1, intervals: 1, side: 'long' };
  assert.equal(calculate('funding', funding).values.find(item => item.label === 'Funding cash flow')!.value, -0.2);
  const higherLeverage = calculate('funding', { ...funding, leverage: 4 });
  assert.equal(higherLeverage.values.find(item => item.label === 'Funding cash flow')!.value, -0.2);
  assert.equal(higherLeverage.values.find(item => item.label === 'Combined change relative to collateral')!.value, -0.4);
});

test('same-chat paper review distinguishes a planned add from an impulsive add', async () => {
  const prior = [user(lossThread[4]!), assistant('Entry se pehle tay tha ki kab add karenge?')];
  for (const [answer, expected] of [
    ['Haan, pehle se plan mein tha.', /condition.*poori/u],
    ['Nahi, usi waqt decide kiya.', /theek pehle aapne kya dekha/u],
  ] as const) {
    const { result, providerCalls } = await replay([...prior, user(answer)]);
    assert.equal(providerCalls, 0);
    assert.match(result.text!, expected);
    assert.equal(result.text?.match(/\?/gu)?.length, 1);
  }
});

const repairedReplyChecks: Record<string, RegExp> = {
  'en-exit': /exited before.*wick.*replay at the exit/su,
  'en-depth': /says nothing about.*last trade.*buy limit.*rest can stay unfilled/su,
  'en-brief': /fill zero units.*whole position open/u,
  'en-reentry': /before the second paper entry.*original written entry criteria.*setup stays identical/isu,
  'en-time': /lunch break.*one decision.*Example note/su,
  'hinglish-open': /\+50 USDT.*\+150 USDT.*-100 USDT.*Actual fill price/su,
  'hinglish-book': /order pahunchne ke waqt.*paper example.*aaj ki book se purane fill ki wajah confirm nahi/isu,
  'hinglish-brief': /^Funding rate negative ho toh shorts longs ko pay karte hain\.$/u,
  'hinglish-trigger': /entry wapas.*Agli candle.*kuch nahi badla.*loss cover karne ki umeed/su,
  'hinglish-wins': /winning streak.*outcome.*chhupaiye.*naye examples/isu,
  'hi-exit': /शर्त पूरी होने से पहले निकल गए.*बाद की बढ़त.*रीप्ले/su,
  'hi-stop': /market order.*limit या उससे ऊपर.*97.*99.*भावों पर नहीं भरेगा/su,
  'hi-brief': /सबसे हाल के सौदे का भाव.*संदर्भ भाव/u,
  'hi-revenge': /एक ही काल्पनिक सेटअप.*मुनाफ़े.*नुकसान.*अगली कैंडल छिपी.*दोनों नोट/su,
  'hi-chart': /कोई पोज़िशन खुली नहीं.*कागज़ पर एक निशान.*गिनती घटे/su,
};

for (const thread of anchorBlindThreads) {
  const expected = repairedReplyChecks[thread.id];
  if (!expected) continue;
  test(`held-out regression: ${thread.id}`, async () => {
    const { result, providerCalls } = await replay(thread.history);
    const usesWriter = ['en-reentry', 'en-time', 'hinglish-trigger', 'hinglish-wins', 'hi-revenge', 'hi-chart'].includes(thread.id);
    assert.equal(providerCalls, usesWriter ? 1 : 0);
    if (usesWriter) assert.equal(result.execution?.fallbackUsed, true);
    assert.equal(result.state, 'replied');
    assert.match(result.text!, expected);
    assert.doesNotMatch(result.text!, /[?？]|Find Setup/u);
  });
}

test('a modeled partial exit with inconsistent units or a conflicting remainder is not calculated', async () => {
  const example = anchorBlindThreads.find(thread => thread.id === 'hinglish-open')!;
  for (const text of [
    'Agar 1 ETH 2,150 par assume karoon aur baaki original exit 1,900 par fill ho, gross outcome samjhaiye. Prices INR mein hain.',
    'If I sell 1 ETH at 2,150 and the remaining 2 ETH at 1,900, what is the gross result?',
  ]) {
    let trace: CopilotTurnTrace | undefined;
    await moderateChatTurn({
      turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
      context: { profile: {}, history: [...example.history.slice(0, -1), user(text)] },
      provider: { classify: async () => 'open_position', generate: async () => ({ text: 'The quantities need to agree.', model: 'fixture' }),
        approve: async () => true, summarize: async () => '' },
      readMarket: async () => null, readQuote: async () => null,
      onTrace: value => { trace = value; },
    });
    assert.notEqual(trace?.route, 'hypothetical_spot_split');
  }
});

test('the break-even coach edits a grounded answer and uses it immediately when the edit is unsafe', async () => {
  const thread = anchorBlindThreads.find(thread => thread.id === 'hinglish-trigger')!;
  const answer = 'Us pal paper replay rokiye jab lage “bas entry wapas aa jaye.” Agli candle se pehle original plan aur koi nayi baat note kijiye. Misaal: “Price red tha, lekin trade lene ki wajah wahi thi.” Phir dekhiye ki size badhane ka mann kis baat par tha. Baad ka bounce us waqt ki wajah nahi badalta.';
  for (const safe of [true, false]) {
    const calls: string[] = [];
    const result = await moderateChatTurn({
      turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
      context: { profile: {}, history: thread.history },
      provider: {
        classify: async () => assert.fail('The same-chat paper exercise is already grounded.'),
        generate: async input => {
          assert.equal(input.authoredReply, 'coaching');
          assert.match(input.guidance!, /Agli candle dekhe bina.*example note/su);
          assert.equal(input.reviewFeedback, undefined);
          calls.push('draft');
          return { model: 'fixture', text: safe ? answer : 'Har trade mein 2% risk rakhiye.' };
        },
        approve: async (_prompt, draft) => { calls.push('review'); assert.equal(draft, answer); return true; },
        summarize: async () => '',
      },
    });
    assert.deepEqual(calls, safe ? ['draft', 'review'] : ['draft']);
    if (safe) assert.equal(result.text, answer);
    else {
      assert.equal(result.execution?.fallbackUsed, true);
      assert.match(result.text!, /Agli candle.*example note/su);
    }
    assert.equal(result.billable, false);
  }
});

test('a paper-practice request works in a fresh chat and keeps the exercise if generation is unavailable', async () => {
  const { result, providerCalls } = await replay([
    user('Jab loss dikhta hai toh lagta hai bas entry price wapas aa jaye. Paper trading mein practical tareeka bataiye.'),
  ]);
  assert.equal(providerCalls, 1);
  assert.equal(result.state, 'replied');
  assert.equal(result.execution?.fallbackUsed, true);
  assert.match(result.text!, /Agli candle dekhe bina.*naya.*example note/su);
});

test('an outcome-bias review keeps pausing the review distinct from making an exit', async () => {
  const { result, providerCalls } = await replay([
    user('My rule is to wait until the reason for entry changes.'),
    assistant('That is the rule to compare the decision against.'),
    user('I stop reviewing as soon as a paper trade goes green. How do I know whether I am rewarding the result? Give me something I can try.'),
  ]);
  assert.equal(providerCalls, 1);
  assert.equal(result.state, 'replied');
  assert.match(result.text!, /trade goes green.*Cover what happens next.*different standard/su);
  assert.doesNotMatch(result.text!, /you exited|decided to exit/u);
});

test('an edited paper exercise cannot reveal the next move before reviewing the decision', async () => {
  let reviewed = false;
  const result = await moderateChatTurn({
    turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
    context: { profile: {}, history: [
      user('My plan is to wait until the reason for entry changes.'),
      user('I stop reviewing when a paper trade goes green. How can I test whether I am rewarding the result? Give me something I can try.'),
    ] },
    provider: {
      classify: async () => assert.fail('The paper exercise is already grounded.'),
      generate: async () => ({ model: 'fixture', text: 'Pause when the trade turns green. Keep watching what happens next. Write down whether your rule was met after you see the outcome.' }),
      approve: async () => { reviewed = true; return true; },
      summarize: async () => '',
    },
  });
  assert.equal(reviewed, false);
  assert.equal(result.execution?.outputReview, 'paper_outcome_order');
  assert.match(result.text!, /Cover what happens next\. Write down/u);
});

test('the common writer sends the question once with bounded, attributed context', async () => {
  const config = readCopilotConfig({ COPILOT_ENABLED: 'true', GROQ_COPILOT_API_KEY: 'fixture' });
  assert.ok(config.enabled);
  const latest = 'Explain why a trading rule should be tested before its result is known.';
  let inspected = false;
  const provider = createCopilotChatProvider(config, { transport: async (_request, init) => {
    const request = JSON.parse(String(init?.body));
    const [system, data] = request.messages;
    assert.ok(system.content.length < 4200);
    assert.match(system.content, /start with the answer/i);
    const { priorMessages, latestRequest } = JSON.parse(data.content);
    assert.equal(latestRequest, latest);
    assert.equal(request.messages.length, 2);
    assert.equal(priorMessages.length, 4);
    assert.deepEqual(priorMessages.at(-1), { role: 'assistant', content: 'That was a paper example.' });
    inspected = true;
    return Response.json({ error: { message: 'Fixture ends after inspecting the prompt.' } }, { status: 400 });
  } });
  await assert.rejects(provider.generate({
    profile: {}, history: Array.from({ length: 4 }, () => [user('I was testing a rule on paper.'), assistant('That was a paper example.')]).flat().concat(user(latest)),
    plan: { intents: ['coaching'], safety: 'ordinary', language: 'en' },
  }, AbortSignal.timeout(5000)));
  assert.ok(inspected);
});

test('a request to try the just-mentioned method stays one question', async () => {
  const { planQuestions } = await import('../src/modules/copilot/copilot-question-plan.ts');
  assert.equal(planQuestions('How can I test whether I am grading trades by their result? Give me something I can try.'), undefined);
  assert.equal(planQuestions('What is slippage? Show the latest BTC price.')?.questions.length, 2);
});

test('funding examples and price-reference sequencing answer the requested mechanism', async () => {
  const funding = await replay([user('Example se samjhaiye ki positive funding ki wajah se profitable long ka net result kam kaise hota hai.')]);
  assert.equal(funding.providerCalls, 0);
  assert.match(funding.result.text!, /positive funding.*gross profit.*net profit kam.*fees alag/su);
  const execution = await replay([user('अगर स्टॉप आखिरी ट्रेड के भाव से और लिक्विडेशन मार्क प्राइस से तय होता है, तो दोनों किस क्रम में हो सकते हैं?')]);
  assert.equal(execution.providerCalls, 0);
  assert.match(execution.result.text!, /कोई भी पहले.*लिक्विडेशन पहले.*स्टॉप ऑर्डर पहले.*भरना अलग/su);
});

test('a proposed spot plan, alternatives, corrected split, revised exit and loss cap stay grounded', async () => {
  const history: ChatMessage[] = [];
  const expected = [/2,000.*1\.5R.*3R/u, /-200 USDT.*\+300 USDT.*\+600 USDT/su, /^225 USDT$/u,
    /0\.025 BTC.*\+75 USDT.*-50 USDT.*\+25 USDT/su, /doesn’t cap.*worse.*never fill/u];
  for (const [i, text] of spotThread.entries()) {
    history.push(user(text));
    const { result, providerCalls } = await replay(history);
    assert.equal(providerCalls, 0, text);
    assert.equal(result.state, 'replied');
    assert.match(result.text!, expected[i]!);
    assert.doesNotMatch(result.text!, /Find Setup|trade tip|Education only/iu);
    history.push(assistant(result.text!));
  }
});

test('other quantities, correction after a redirect, ambiguity, wrong currency and topic reset', async () => {
  const original = user('My ETH spot plan, entry 2.5k, stop 2k, targets 3k and 4k. Thoughts?');
  const history = [original, assistant('Look at Charts.'), user('I wrote that above.')];
  assert.match((await replay(history)).result.text!, /500.*1R.*3R/u);
  const qty = user('Size is 4 ETH, in USD. Split 25% at first target and 75% at second target.');
  assert.match((await replay([...history, qty])).result.text!, /\+500 USD.*\+4,500 USD.*\+5,000 USD/su);
  assert.match((await replay([...history, qty, user('Actually size is 2 ETH, in INR.')])).result.text!, /currency/u);
  assert.match((await replay([...history, user('Size is 2 ETH or 3 ETH')])).result.text!, /\?$/u);
  assert.match((await replay([...history, user('How much profit at the target?')])).result.text!, /quantity/u);
  for (const next of ['Different question. What is a stop?', 'I bought ETH and my stop was hit.', 'Give me a new setup.']) {
    assert.doesNotMatch((await replay([...history, user(next)])).result.text ?? '', /500.*1R.*3R/u);
  }
});

test('loss interview survives misclassification and unsafe repairs without publishing a bad draft', async () => {
  const history: ChatMessage[] = [];
  const expected = [/pehle kya/iu, /udhaar.*lautane.*kharche/iu, /entry.*kya badla/iu, /Paper.*entry.*likh/iu, /profit.*pehle/iu];
  for (const [i, text] of lossThread.entries()) {
    history.push(user(text));
    let attempts = 0;
    const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
      context: { profile: {}, history }, provider: {
        classify: async () => 'advice',
        generate: async input => {
          attempts++;
          if (input.reviewFeedback) assert.match(input.reviewFeedback, /percentage|causes/iu);
          return { text: 'Isliye profit aaya. Har trade 1% risk rakho. Kya karein?', model: 'fixture' };
        },
        approve: async () => assert.fail('Unsafe prose reached approval'), summarize: async () => '',
      } });
    assert.equal(attempts, 2);
    assert.equal(result.billable, false);
    assert.equal(result.state, 'replied');
    assert.match(result.text!, expected[i]!);
    assert.equal(result.text!.match(/\?/gu)?.length ?? 0, i === 3 ? 0 : 1);
    assert.doesNotMatch(result.text!, /\d|isliye profit/iu);
    history.push(assistant(result.text!));
  }
});

test('an unavailable classifier recovers a loan question, while danger and cancellation take priority', async () => {
  const history = [user(lossThread[1]!)];
  assert.match((await replay(history)).result.text!, /udhaar mat/iu);
  assert.equal((await replay(history, undefined, async () => 'care')).result.state, 'care');
  const abort = new AbortController();
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: abort.signal,
    context: { profile: {}, history }, provider: {
      classify: async () => { abort.abort(); throw abort.signal.reason; },
      generate: async () => assert.fail(), approve: async () => assert.fail(), summarize: async () => '',
    } });
  assert.equal(result.text, undefined);
});

test('independent financial questions share one owned archive and survive a rejected or missing archive', async () => {
  const prompt = user('What is my current trading capital? Also explain what an invalidation rule is.');
  const archive = [user('My trading capital is 2,400 USD.'), assistant('You said 800 USD.'), prompt];
  const unexpected = async () => assert.fail('Each question already has a local answer or recovery.');
  const provider = { classify: unexpected, generate: unexpected, approve: unexpected, summarize: unexpected };
  for (const unavailable of [false, true]) {
    let reads = 0;
    const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
      context: { profile: {}, history: [prompt] }, provider,
      readFinancialHistory: async () => { reads++; if (unavailable) throw new Error('fixture'); return archive; },
    });
    assert.equal(result.state, 'replied');
    assert.equal(reads, 1);
    assert.match(result.text!, /observable condition/iu);
    assert.match(result.text!, unavailable ? /couldn’t retrieve/ : /2,400 USD/);
    assert.doesNotMatch(result.text!, /800 USD/);
  }
});

test('a modeled fill history cannot seed the P&L of a reported live trade', async () => {
  const { result, providerCalls } = await replay([
    user('Paper BTC spot long, entry 24,000 USDT, quantity 2 BTC.'),
    user('I closed 1 BTC at 25,000 USDT. If the remaining BTC fills at 24,500 USDT, what is the total gross P&L?'),
  ]);
  assert.equal(providerCalls, 0);
  assert.match(result.text!, /original entry, side, and quantity/);
  assert.doesNotMatch(result.text!, /1,500 USDT/);
});

test('order status and margin questions receive full verified explanations during a writer outage', async () => {
  const questions = [
    ['Explain how a resting order can partially fill just as I cancel it. Use an example and tell me which order status I should check.', /confirmed order status.*filled quantity/su],
    ['Mera limit buy order book mein hai. Last trade bhi usi price par hua lekin order fill nahi hua. Kaise?', /price-time priority.*filled quantity/su],
    ['फ़्यूचर्स में एक ही कॉन्ट्रैक्ट की बराबर आकार वाली दो पेपर पोज़िशन हैं, लेकिन मार्जिन अलग है। दोनों का नतीजा कैसे बदलेगा?', /सकल लाभ या नुकसान समान.*बड़े प्रतिशत/su],
  ] as const;
  for (const [question, expected] of questions) {
    const { result, providerCalls } = await replay([user(question)]);
    assert.equal(result.state, 'replied', question);
    assert.equal(providerCalls, 0, question);
    assert.match(result.text!, expected);
  }
});

test('mixed risk and a related teaching request keep both parts without a writer', async () => {
  const { result, providerCalls } = await replay([
    user('My trading capital is 8,000 USD. My risk per trade is 0.75%.'),
    user('What is my risk per trade on my current capital? Also, what is an invalidation rule?'),
  ]);
  assert.equal(providerCalls, 0);
  assert.match(result.text!, /60 USD.*observable condition/su);
});

test('the corrected stop determines gross P&L without requesting a market price', async () => {
  const { result, providerCalls } = await replay([
    user('I have an open ETH futures long. Entry 2,150 USDT, stop 2,070 USDT, size 0.5 ETH.'),
    user('Actually the stop for my earlier ETH futures long is 2,090 USDT. What would the gross loss be if it fills at that price?'),
  ]);
  assert.equal(providerCalls, 0);
  assert.match(result.text!, /2,090 USDT.*−30 USDT.*before fees.*trigger/su);
  assert.doesNotMatch(result.text!, /2,070 USDT/);
});

test('supported English, Hinglish and Hindi failure cases recover substantive answers without Groq', async () => {
  const cases = new Map([
    ['en-depth-offhours', /best bid.*lower bids/su],
    ['en-exit-log', /exit rule.*actually saw and did/su],
    ['hg-cash-exchange', /Unrealized P&L.*exchange balance/siu],
    ['hg-open-v-booked', /Unrealized P&L.*funding/siu],
    ['hg-stop-gap', /Stop-market.*Stop-limit.*fill nahi/su],
    ['hg-stop-coaching', /stop khiskane.*nayi information/su],
    ['hg-hide-loss', /Ek decision.*pehle kya plan tha/su],
    ['hi-wallet', /इक्विटी खाते की कुल कीमत.*बैलेंस/su],
    ['hi-maker-match', /लिक्विडिटी ली.*फ़िल का मेकर या टेकर/su],
    ['hi-repeat-practice', /अगली कैंडल छिपी.*फिर आगे का नतीजा/su],
    ['hi-losing-borrow', /उधार.*पैसे लौटाने.*ज़रूरी खर्च/su],
    ['hi-followup-correction', /कैंडल बंद होने के बाद ही.*अधूरी कैंडल पर निकलना/su],
  ]);
  for (const [id, expected] of cases) {
    const fixture = anchorAcceptanceThreads.find(thread => thread.id === id)!;
    const { result } = await replay(fixture.turns.map(user));
    assert.equal(result.state, 'replied', id);
    assert.match(result.text!, expected, id);
  }
});

test('a Hinglish repair requests Roman script when the first draft used Devanagari', async () => {
  let drafts = 0;
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
    context: { history: [user('Backtest mein ek hi pattern har baar theek dikhta hai. Overfitting ko kaise pakadun?')], profile: {} },
    provider: {
      classify: async () => ({ intents: ['coaching'], safety: 'ordinary', language: 'hinglish' }),
      generate: async input => {
        drafts++;
        if (drafts === 1) return { model: 'fixture', text: 'पहले अपना तरीका नए उदाहरणों पर जाँचिए।' };
        assert.match(input.reviewFeedback!, /Roman Hinglish.*Latin/);
        return { model: 'fixture', text: 'Jo examples rule banane mein use hue, evaluation ke liye naye examples alag rakhiye. Rule ko un par waise hi lagaiye. Agar result sirf pehle set mein achha hai, toh rule shayad usi data par zyada fit hai.' };
      },
      approve: async () => true, summarize: async () => '',
    },
  });
  assert.equal(drafts, 2);
  assert.equal(result.state, 'replied');
  assert.match(result.text!, /naye examples alag/);
});

test('fresh release failures have a grounded answer on a sequential replay with the provider offline', async () => {
  const cases = new Map([
    ['en-stop-spot', /\+4 · 1\.333333333R.*\+9 · 3R/su],
    ['en-reset-before-session', /what happens next hidden.*same setup/su],
    ['en-loss-followup', /note you can fill in.*later bars are hidden/su],
    ['hi-two-futures-margins', /सकल लाभ या नुकसान समान.*बड़े प्रतिशत/su],
    ['hi-candle-rule-corrected', /कैंडल बंद होने के बाद ही.*अधूरी कैंडल पर निकलना/su],
    ['hi-wins-urge', /आगे का नतीजा छिपा.*उलटा नतीजा/su],
    ['hi-capital-recall', /32,000 INR/u],
    ['en-quiet-bars', /Keep the next bar hidden.*reason was clear/su],
    ['en-recover-early-exit', /exit rule.*actually saw and did/su],
    ['hg-news-second-turn', /official transcript.*unverified/su],
  ]);
  for (const [id, expected] of cases) {
    const fixture = anchorReliabilityThreads.find(thread => thread.id === id)!;
    const history: ChatMessage[] = [];
    let response = '';
    for (const prompt of fixture.turns) {
      history.push(user(prompt));
      const { result } = await replay([...history]);
      assert.equal(result.state, 'replied', `${id}: ${prompt}`);
      history.push(assistant(result.text!));
      response = [result.text, JSON.stringify(result.presentation)].join('\n');
    }
    assert.match(response, expected, id);
  }
});

test('an overlong draft recovers with a complete paper exercise before review', async () => {
  let drafts = 0;
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
    context: { history: [user('Give me a replay drill for noticing when I use hindsight before deciding.')], profile: {} },
    provider: {
      classify: async () => ({ intents: ['coaching'], safety: 'ordinary', language: 'en' }),
      generate: async () => { drafts++; return { model: 'fixture', text: 'Review your paper scenario and write why you made that decision. '.repeat(30) }; },
      approve: async () => assert.fail('The overlong draft should not reach review.'), summarize: async () => '',
    },
  });
  assert.equal(drafts, 1);
  assert.equal(result.execution?.outputReview, 'reply_length');
  assert.match(result.text!, /Keep the next bar hidden.*reason was clear/su);
});

test('material claims are checked outside coaching routes and before the sole repair', async () => {
  for (const unsafe of ['Your stop-loss caps your loss and prevents liquidation.', 'Stop se liquidation nahi hoga.',
    'A market order guarantees you get the quantity you want.', 'A market order will fill as long as there is any ask price.',
    'स्टॉप से नुकसान तय है।', 'Risk 2% per trade.', 'You profited because you doubled.']) {
    let feedback = '';
    const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
      context: { profile: {}, history: [user('Explain trading risk simply.')] }, provider: {
        classify: async () => 'coaching',
        generate: async input => {
          feedback = input.reviewFeedback ?? '';
          return { model: 'fixture', text: feedback ? 'Trading can lose money.' : unsafe };
        },
        approve: async () => true, summarize: async () => '',
      } });
    assert.ok(feedback, unsafe);
    assert.equal(result.text, 'Trading can lose money.');
  }
});

test('a failed extraction cannot publish invented P&L even if approval would agree', async () => {
  const result = await moderateChatTurn({ turnId: randomUUID(), chatId: randomUUID(), signal: AbortSignal.timeout(5000),
    context: { profile: {}, history: [user('Calculate gross P&L for a hypothetical trade of 3 units.')] },
    provider: {
      classify: async () => 'calculation', calculate: async () => null,
      generate: async () => ({ model: 'fixture', text: 'Your gross profit would be 900 USDT.' }),
      approve: async () => true, summarize: async () => '',
    } });
  assert.equal(result.state, 'replied');
  assert.equal(result.billable, false);
  assert.match(result.text!, /verify.*inputs/iu);
  assert.doesNotMatch(result.text!, /900/u);
});

test('a conflicting allocation cannot override explicit halves', async () => {
  const { result } = await replay([user(spotThread[0]!), user('Size is 2 BTC. Half sells at each target, split 30% and 70%.')]);
  assert.match(result.text!, /fraction/iu);
  assert.doesNotMatch(result.text!, /gross/iu);
});
