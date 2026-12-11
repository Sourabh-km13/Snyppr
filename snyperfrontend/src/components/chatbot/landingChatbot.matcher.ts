import {
  CHATBOT_KNOWLEDGE,
  type ChatbotEvidence,
  type ChatbotIntentId,
  type ChatbotUnsupportedReason,
} from './landingChatbot.knowledge.ts';

export const CHATBOT_INPUT_LIMIT = 300;

export type ChatbotMatch =
  | { readonly kind: 'answer'; readonly intent: ChatbotIntentId }
  | { readonly kind: 'clarify'; readonly options: readonly ChatbotIntentId[] }
  | { readonly kind: 'unsupported'; readonly reason: ChatbotUnsupportedReason }
  | { readonly kind: 'fallback' };

export type ChatbotContext = ChatbotIntentId | null;

const MIN_SCORE = 4;
const MIN_LEAD = 2;
const PHRASE_SCORE = 5;
const TOKEN_GROUP_SCORE = 4;
const INTENTS = Object.keys(CHATBOT_KNOWLEDGE) as ChatbotIntentId[];

function normalize(input: string): string[] {
  const tokens = input.normalize('NFKC').toLowerCase().replace(/['’]/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  return tokens.map(token => token === 'snyper' || token === 'snyprr' ? 'snyperr' : token);
}

const EXACT_ALIASES = new Map<string, ChatbotIntentId>();
for (const intent of INTENTS) {
  const { question, aliases } = CHATBOT_KNOWLEDGE[intent];
  for (const alias of [question, ...aliases]) {
    EXACT_ALIASES.set(normalize(alias).join(' '), intent);
  }
}

const CONTEXTUAL_QUESTIONS = new Map<string, ChatbotIntentId>([
  ['what about premium', 'plan_details'],
  ['what about standard', 'plan_details'],
  ['and premium', 'plan_details'],
  ['and standard', 'plan_details'],
  ['how much', 'plan_details'],
  ['what about free', 'free_plan'],
  ['what about the free plan', 'free_plan'],
  ['and free', 'free_plan'],
  ['and the free plan', 'free_plan'],
  ['where can i see it', 'view_plan'],
]);

const MARKET_WORDS = new Set([
  'aapl', 'bitcoin', 'btc', 'commodities', 'crypto', 'eth', 'ethereum', 'eurusd', 'forex', 'gold',
  'investment', 'market', 'money', 'nasdaq', 'nvda', 'options', 'portfolio', 'savings', 'shares',
  'silver', 'sol', 'stock', 'stocks', 'trade', 'trades', 'tsla', 'usdjpy', 'xauusd',
]);

const ADVICE_PATTERNS = [
  /\b(?:financial|investment|trading) advice\b/u,
  /\b(?:trade recommendations?|stock picks?|price predictions?|price targets?|entry and exit points)\b/u,
  /\b(?:what should i trade|what should i invest in|which trades? should i take)\b/u,
  /\b(?:entry|stop loss|take profit)\b.*\b(?:target|stop loss|take profit)\b/u,
];
const ACCOUNT_LOOKUP_PATTERNS = [
  /\b(?:which plan am i on|what plan am i on|what plan do i have|what subscription do i have)\b/u,
  /\b(?:whats|what is) my (?:current )?(?:plan|subscription|email|password|balance|otp)\b/u,
  /\b(?:check|look up|tell me|show me) my (?:balance|email|password|account status|billing history|payment|otp)\b/u,
  /^(?:(?:please|can you|could you|would you) )?(?:check|look up|tell me|show me) my (?:current )?(?:plan|subscription)\b/u,
  /\bam i (?:on premium|on standard|subscribed|suspended)\b/u,
];

const CORRECTABLE_WORDS = [
  'copilot', 'dashboard', 'password', 'premium', 'recommend', 'signals', 'standard', 'subscription',
];
const CURATED_TYPOS = new Map([
  ['snypr', 'snyperr'],
  ['subscrptions', 'subscriptions'],
]);

function scopeRestriction(text: string, tokens: ReadonlySet<string>): ChatbotUnsupportedReason | undefined {
  const namesMarket = [...tokens].some(token => MARKET_WORDS.has(token));
  const requestsTrade = /\b(?:buy|sell|short|long|invest|enter|exit|trade)\b/u.test(text);
  const asksForDecision = /\b(?:should|recommend|suggest|which|when|good buy|best time|tell me|what to|how do i|how should i)\b/u.test(text);

  const asksAboutBuying = /\b(?:should i|would you) (?:buy|sell|short|long)\b/u.test(text);
  const namesPlan = /\b(?:snyperr|(?:free|standard|premium) plan|subscriptions?)\b/u.test(text);
  const asksForMarketAdvice = namesMarket && (
    /\b(?:recommend|suggest|pick|predict|forecast|price outlook)\b/u.test(text)
    || (requestsTrade && (asksForDecision || /^(?:please )?(?:buy|sell|short|long)\b/u.test(text)))
  );

  if (ADVICE_PATTERNS.some(pattern => pattern.test(text)) || asksForMarketAdvice || (asksAboutBuying && !namesPlan)) {
    return 'financial_advice';
  }

  if (/\b(?:live signals?|trading signals?|buy signals?|sell signals?|signals? (?:for|today|now)|signals? right now)\b/u.test(text)) {
    return 'live_signal';
  }

  if (ACCOUNT_LOOKUP_PATTERNS.some(pattern => pattern.test(text))) {
    return 'personal_account';
  }

  if (/^(?:help desk|support|customer support|contact us)$/u.test(text)
    || /\b(?:contact support|support email|email support|support number|support phone|speak to (?:a )?human|open a support ticket|customer service)\b/u.test(text)) {
    return 'support_unavailable';
  }

  return undefined;
}

function isOneEditAway(input: string, expected: string): boolean {
  const lengthDifference = input.length - expected.length;
  if (Math.abs(lengthDifference) > 1 || input === expected) return false;

  let firstDifference = 0;
  while (firstDifference < Math.min(input.length, expected.length)
    && input[firstDifference] === expected[firstDifference]) {
    firstDifference += 1;
  }

  const inputTail = input.slice(firstDifference);
  const expectedTail = expected.slice(firstDifference);
  if (lengthDifference === 1) return inputTail.slice(1) === expectedTail;
  if (lengthDifference === -1) return inputTail === expectedTail.slice(1);
  return inputTail.slice(1) === expectedTail.slice(1)
    || (inputTail[0] === expectedTail[1]
      && inputTail[1] === expectedTail[0]
      && inputTail.slice(2) === expectedTail.slice(2));
}

function correctOneToken(tokens: readonly string[]): string[] | undefined {
  let corrected: string[] | undefined;

  for (const [index, token] of tokens.entries()) {
    if (CORRECTABLE_WORDS.includes(token) || !/^[a-z]{5,13}$/u.test(token)) continue;

    const curated = CURATED_TYPOS.get(token);
    const candidates = curated ? [curated] : CORRECTABLE_WORDS.filter(word => isOneEditAway(token, word));
    if (candidates.length === 0) continue;
    if (candidates.length > 1 || corrected) return undefined;

    corrected = [...tokens];
    corrected[index] = candidates[0];
  }

  return corrected;
}

function scoreEvidence(text: string, tokens: ReadonlySet<string>, evidence: ChatbotEvidence): number {
  if (evidence.phrases.some(phrase => text.includes(` ${phrase} `))) return PHRASE_SCORE;
  if (evidence.tokenGroups.some(group => group.every(token => tokens.has(token)))) return TOKEN_GROUP_SCORE;
  return 0;
}

export function matchLandingChatbot(input: string, previous: ChatbotContext = null): ChatbotMatch {
  if (input.length > CHATBOT_INPUT_LIMIT) return { kind: 'fallback' };

  const hasEmail = /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/iu.test(input);
  const hasPhone = input.match(/\d[\d(). -]{8,}\d/gu)?.some(part => part.replace(/\D/gu, '').length >= 10);
  if (hasEmail || hasPhone) return { kind: 'unsupported', reason: 'personal_information' };

  const tokens = normalize(input);
  if (tokens.length === 0) return { kind: 'fallback' };

  const text = tokens.join(' ');
  const tokenSet = new Set(tokens);
  const restriction = scopeRestriction(text, tokenSet);
  if (restriction) return { kind: 'unsupported', reason: restriction };

  const exactIntent = EXACT_ALIASES.get(text);
  if (exactIntent) return { kind: 'answer', intent: exactIntent };

  const followUp = CONTEXTUAL_QUESTIONS.get(text);
  if (followUp) {
    if (previous && CHATBOT_KNOWLEDGE[previous].followUps?.includes(followUp)) {
      return { kind: 'answer', intent: followUp };
    }
    return { kind: 'clarify', options: ['plans', followUp] };
  }

  const correctedTokens = correctOneToken(tokens);
  const correctedText = correctedTokens?.join(' ');
  const correctedTokenSet = correctedTokens ? new Set(correctedTokens) : undefined;
  if (correctedText && correctedTokenSet) {
    const correctedRestriction = scopeRestriction(correctedText, correctedTokenSet);
    if (correctedRestriction) return { kind: 'unsupported', reason: correctedRestriction };
  }

  const directTopics = new Set<ChatbotIntentId>();
  for (const clause of input.split(/[?!;\n]+|\b(?:and also|and then|and|also)\b/iu)) {
    const intent = EXACT_ALIASES.get(normalize(clause).join(' '));
    if (intent) directTopics.add(intent);
  }

  if (directTopics.size > 1) return { kind: 'clarify', options: [...directTopics].sort().slice(0, 3) };

  // Give one vote per intent. Several overlapping phrases should not magnify weak evidence.
  const ranked = INTENTS
    .map(intent => {
      const evidence = CHATBOT_KNOWLEDGE[intent];
      const rawScore = scoreEvidence(` ${text} `, tokenSet, evidence);
      const typoScore = correctedText && correctedTokenSet
        ? scoreEvidence(` ${correctedText} `, correctedTokenSet, evidence)
        : 0;
      return { intent, score: Math.max(rawScore, typoScore) };
    })
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((left, right) => right.score - left.score || left.intent.localeCompare(right.intent, 'en'));

  const best = ranked[0];
  if (!best) return { kind: 'fallback' };

  const close = ranked.filter(({ score }) => best.score - score < MIN_LEAD);
  if (close.length > 1) return { kind: 'clarify', options: close.slice(0, 3).map(({ intent }) => intent) };

  if (/\b(?:dont want to|do not want to|not looking to|not interested in)\b/u.test(text)) {
    return { kind: 'fallback' };
  }

  return { kind: 'answer', intent: best.intent };
}
