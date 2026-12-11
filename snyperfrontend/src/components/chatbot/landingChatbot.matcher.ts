import {
  CHATBOT_KNOWLEDGE,
  type ChatbotClarificationId,
  type ChatbotIntentId,
  type ChatbotSelfService,
  type ChatbotUnsupportedReason,
} from './landingChatbot.knowledge.ts';

export const CHATBOT_INPUT_LIMIT = 300;

interface Clarification {
  readonly prompt: ChatbotClarificationId;
  readonly options?: readonly ChatbotIntentId[];
}

interface Decline {
  readonly reason: ChatbotUnsupportedReason;
  readonly selfService?: ChatbotSelfService;
}

export interface ChatbotContext {
  readonly topic?: ChatbotIntentId;
  readonly choices?: readonly ChatbotIntentId[];
  readonly acknowledged?: boolean;
}

interface ReplyParts {
  readonly intents?: readonly ChatbotIntentId[];
  readonly declines?: readonly Decline[];
  readonly clarification?: Clarification;
  readonly resetCodeConfirmed?: boolean;
}

export interface ChatbotMatch extends ReplyParts {
  readonly omitVisitorMessage: boolean;
  readonly context: ChatbotContext;
}

const EMPTY_CONTEXT: ChatbotContext = {};
const INTENTS = Object.keys(CHATBOT_KNOWLEDGE) as ChatbotIntentId[];
const RECOVERY_CHOICES = ['reset_code_delivery', 'reset_code_entry'] as const;
const PLAN_CHOICES = ['plans', 'plan_details'] as const;
const CHOICE_POSITIONS = ['first', 'second', 'third'];

function normalize(text: string): string {
  return (text.normalize('NFKC').toLowerCase().replace(/['’]/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [])
    .map(word => word === 'snyper' || word === 'snyprr' ? 'snyperr' : word).join(' ');
}

const EXACT_ALIASES = new Map<string, ChatbotIntentId>();
const CHOICE_LABELS = new Map<ChatbotIntentId, string>();
for (const intent of INTENTS) {
  const entry = CHATBOT_KNOWLEDGE[intent];
  for (const alias of [entry.question, ...entry.aliases ?? []]) {
    EXACT_ALIASES.set(normalize(alias), intent);
  }
  CHOICE_LABELS.set(intent, normalize(entry.choice ?? entry.question));
}

const GREETING = /^(?:hi|hey|hello|hiya|yo|morning|good (?:morning|afternoon|evening))(?: there| snyperr)?$/u;
const ACKNOWLEDGMENT = /^(?:(?:ok(?:ay)?|cool|great|got it|makes sense|cheers|thanks|thank you|thx|ty)(?: (?:so much|for the help|that helps|got it|thanks|thank you))?)$/u;
const FAREWELL = /^(?:bye|goodbye|good night|see you(?: later)?|catch you later|im off|thats all(?: for now)?)(?: thats all(?: for now)?| thanks(?: for the help)?)?$/u;
const SOCIAL_LEAD = /^(?:hi|hey|hello|hiya|yo|morning|good morning)(?: there)?(?:[!,.:\s—-]+)|^(?:thanks|thank you|thx|ty|cheers|okay|ok)(?:[!,.:\s—-]+)/iu;

const MARKET_WORDS = new Set([
  'aapl', 'bitcoin', 'btc', 'commodities', 'crypto', 'eth', 'ethereum', 'eurusd', 'forex', 'gold',
  'investment', 'market', 'money', 'nasdaq', 'nvda', 'options', 'portfolio', 'savings', 'shares',
  'silver', 'sol', 'stock', 'stocks', 'trade', 'trades', 'tsla', 'usdjpy', 'xauusd',
]);

const CORRECTABLE_WORDS = [
  'copilot', 'dashboard', 'password', 'premium', 'recommend', 'signal', 'signals', 'standard', 'subscription',
];
const CURATED_TYPOS = new Map([
  ['snypr', 'snyperr'],
  ['subscrptions', 'subscriptions'],
  ['cpilot', 'copilot'],
]);

// Inspect a normalized working copy. Neither it nor the submitted text appears in the result.
function removeSensitiveSpans(input: string) {
  let detected = false;
  function discard() {
    detected = true;
    return ' ';
  }

  const safe = input.normalize('NFKC')
    .replace(/[\p{L}\p{N}_%+.-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, discard)
    .replace(/(?:\+[\d(). -]{1,5})?\(?\d[\d(). -]{8,}\d/gu, part => {
      const digits = part.replace(/\D/gu, '').length;
      return digits >= 10 && digits <= 15 ? discard() : part;
    })
    .replace(/\b(?:(?:my|the) )?(?:otp|(?:signup|reset|verification|security) code|code|pin)(?:\s*(?:is\b|[:=])\s*|\s+)\d{4,8}\b/giu, discard)
    .replace(/\b(?:(?:my|the) )?(?:password|passcode)\s*[:=]\s*(?:["'][^\r\n"']+["']|[^\s,;?]+)/giu, discard)
    .replace(/\bmy (?:password|passcode) is\s+(?!wrong\b|incorrect\b|expired\b|forgotten\b|weak\b|missing\b|invalid\b|too\b|not\b|being\b|still\b|usually\b)(?:["'][^\r\n"']+["']|[^\s,;?]+)/giu, discard);

  return { safe, detected };
}

function answer(...intents: ChatbotIntentId[]): ReplyParts {
  return { intents, ...(intents.includes('reset_code_entry') ? { resetCodeConfirmed: true } : {}) };
}

function clarify(prompt: ChatbotClarificationId, options?: readonly ChatbotIntentId[]): ReplyParts {
  return { clarification: options ? { prompt, options } : { prompt } };
}

function decline(reason: ChatbotUnsupportedReason, selfService?: ChatbotSelfService): ReplyParts {
  return { declines: [selfService ? { reason, selfService } : { reason }] };
}

function accountLookup(text: string): ReplyParts | undefined {
  if (/\b(?:(?:where|how) (?:can|do|should) i (?:see|view|find|check|review|open|look)|(?:can|could) i (?:see|view|find|check|review|open)\b.*\bmyself)\b/u.test(text)) return undefined;

  if (/\b(?:which|what) (?:plan|tier|subscription) (?:am i on|do i have|is mine)\b|\b(?:whats|what is|check|look up|tell me|show me) my (?:current )?(?:plan|tier|subscription)\b|\bam i (?:on (?:free|premium|standard)|subscribed)\b/u.test(text)) {
    return decline('personal_account', 'subscriptions');
  }
  if (/\b(?:which|what) (?:email(?: address)?|phone(?: number)?|number) (?:did i (?:use|sign up with|register with)|is (?:on|linked to|registered to) my account)\b|\b(?:whats|what is|check|look up|tell me|show me) my (?:registered )?(?:email|phone|mobile number)\b/u.test(text)) {
    return decline('personal_account', 'profile');
  }
  if (/\b(?:whats|what is|tell me|show me|send me|look up) my (?:password|reset code)\b/u.test(text)) {
    return decline('personal_account', 'password_reset');
  }
  if (/\b(?:change|update|delete|close|suspend|cancel|look up|diagnose|retrieve|check|show me|tell me)\b.*\b(?:my|account)\b.*\b(?:email|number|suspended|status|payment|billing|balance|receipt|refund|subscription|account|otp)\b|\bmy last payment\b|\bam i suspended\b/u.test(text)) {
    // "Show me" with a product destination is ordinary navigation.
    if (!/\b(?:show me the (?:dashboard|plans)|show plan options|check my plan myself)\b/u.test(text)) {
      return decline('personal_account');
    }
  }
  return undefined;
}

function requestsAdvice(text: string): boolean {
  const tokens = text.split(' ');
  const namesMarket = tokens.some(word => MARKET_WORDS.has(word));
  const namesProductPlan = /\b(?:snyperr plans?|subscription|(?:free|standard|premium) (?:plan|tier))\b/u.test(text);
  const trade = /\b(?:buy|sell|short|long|invest|enter|exit|trade)\b/u.test(text);
  return /\b(?:financial|investment|trading) advice\b|\b(?:trade recommendations?|stock picks?|price predictions?|price targets?|entry and exit points)\b|\bstop loss\b.*\b(?:target|take profit)\b|\bwhat should i (?:trade|invest in)\b/u.test(text)
    || /\b(?:should i|would you) (?:buy|sell|short|long)\b/u.test(text) && !namesProductPlan
    || namesMarket && (
      /\b(?:recommend|suggest|pick|predict|forecast|price outlook)\b/u.test(text)
      || trade && /\b(?:should|which|when|good buy|best time|tell me|would you|what to|how do i|how should i)\b|^(?:please )?(?:buy|sell|short|long)\b/u.test(text)
    );
}

function otherRestrictions(text: string): ReplyParts | undefined {
  if (/\b(?:sla|service level agreement|support response time|response sla|how (?:fast|soon) (?:does|will) support)\b/u.test(text)) {
    // If the same clause explicitly asks about offer details, preserve that independent answer.
    return /\b(?:price|pricing|trial|plan benefits)\b/u.test(text)
      ? { ...answer('plan_details'), ...decline('support_sla_unverified') }
      : decline('support_sla_unverified');
  }
  if (/\b(?:support (?:email|number|phone|ticket|team)|contact support|email support|speak to (?:a )?human|talk to (?:a )?human|customer service|call me|contact me|callback|need support)\b|^(?:help desk|support|customer support|contact us)$/u.test(text)) {
    return decline('support_unavailable');
  }
  if (/\b(?:live data|(?:symbols|exchanges|markets|instruments) (?:are )?(?:covered|supported|available)|native app|iphone app|android app|mobile app|all my devices|sync(?:s|ing)? across devices|regional availability)\b/u.test(text)) {
    return decline('unverified_product');
  }
  if (/\b(?:live signals?|trading signals?|buy signals?|sell signals?|signals? (?:for|today|now)|signals? right now|(?:latest|current) \w+ signal)\b/u.test(text)) {
    return decline('live_signal');
  }
  return accountLookup(text);
}

function isOneEditAway(text: string, expected: string): boolean {
  const difference = text.length - expected.length;
  if (Math.abs(difference) > 1 || text === expected) return false;

  let index = 0;
  while (index < Math.min(text.length, expected.length) && text[index] === expected[index]) index += 1;

  const tail = text.slice(index);
  const target = expected.slice(index);
  if (difference === 1) return tail.slice(1) === target;
  if (difference === -1) return tail === target.slice(1);
  return tail.slice(1) === target.slice(1)
    || (tail[0] === target[1] && tail[1] === target[0] && tail.slice(2) === target.slice(2));
}

function correctOneToken(text: string): string | undefined {
  const tokens = text.split(' ');
  if (tokens.length < 2) return undefined;
  let correction: { index: number; word: string } | undefined;

  for (const [index, token] of tokens.entries()) {
    if (CORRECTABLE_WORDS.includes(token) || !/^[a-z]{5,13}$/u.test(token)) continue;
    const known = CURATED_TYPOS.get(token);
    const candidates = known ? [known] : CORRECTABLE_WORDS.filter(word => isOneEditAway(token, word));
    if (!candidates.length) continue;
    if (candidates.length > 1 || correction) return undefined;
    correction = { index, word: candidates[0] };
  }

  if (!correction) return undefined;
  tokens[correction.index] = correction.word;
  return tokens.join(' ');
}

function topicChoices(previous: ChatbotContext): ReplyParts {
  if (!previous.topic) return clarify('general');

  switch (CHATBOT_KNOWLEDGE[previous.topic].topic) {
    case 'plans': return clarify('plan_repair', ['plans', 'view_plan', 'plan_details']);
    case 'recovery': return clarify('recovery', RECOVERY_CHOICES);
    case 'signup': return clarify('topic', ['signup', 'signup_code']);
    case 'signin': return clarify('topic', ['sign_in_help', 'password_reset']);
    case 'profile': return clarify('topic', ['view_profile', 'sign_in']);
    case 'chat': return clarify('chat');
    case 'product': return clarify('topic', [
      previous.topic,
      previous.topic === 'features' ? 'workflow' : 'features',
    ]);
    default: return clarify('general');
  }
}

function matchFollowUp(text: string, previous: ChatbotContext): ReplyParts | undefined {
  if (previous.choices?.length) {
    const choiceIndex = /^(?:the )?(?:option )?(first|second|third|1|2|3)(?: one| option)?$/u.exec(text)?.[1];
    if (choiceIndex) {
      const position = CHOICE_POSITIONS.indexOf(choiceIndex);
      const choice = previous.choices[position < 0 ? Number(choiceIndex) - 1 : position];
      return choice ? answer(choice) : clarify('topic', previous.choices);
    }
    const choice = previous.choices.find(intent =>
      CHOICE_LABELS.get(intent) === text || EXACT_ALIASES.get(text) === intent);
    if (choice) return answer(choice);
  }

  const topic = previous.topic && CHATBOT_KNOWLEDGE[previous.topic].topic;
  if (/^(?:what about|and) (?:the )?(free|standard|premium)(?: plan| tier)?(?: one)?$/u.test(text)) {
    if (topic !== 'plans') return clarify('topic', PLAN_CHOICES);
    return answer(/\bfree\b/u.test(text) ? 'free_plan' : 'plan_details');
  }
  if (/^(?:and )?(?:how much|what does it cost)$/u.test(text)) {
    return topic === 'plans' ? answer('plan_details') : clarify('general');
  }
  if (/^(?:and )?(?:the )?(?:otp|code)(?: please)?$/u.test(text)) {
    if (topic === 'signup') return answer('signup_code');
    if (topic === 'recovery') return clarify('recovery', RECOVERY_CHOICES);
    return clarify('verification', ['signup_code', 'password_reset']);
  }
  if (topic === 'recovery' && /\b(?:request|send|get) (?:another|a new|a fresh) (?:one|code)\b/u.test(text)) {
    return answer('reset_code_delivery');
  }
  if (topic === 'signup' && /\b(?:got|have|where|enter|put)\b.*\b(?:code|otp|it)\b/u.test(text)
    && /\b(?:code|otp)\b/u.test(text) && !/\b(?:reset|password|pw)\b/u.test(text)) {
    return answer('signup_code');
  }
  if (topic === 'recovery' && confirmsResetCode(text, false)) {
    return answer('reset_code_entry');
  }
  if (/^(?:then )?where (?:can|do|should) i (?:see|find|try|open|view) (?:it|that|those)$/u.test(text)) {
    if (previous.topic === 'plans') return clarify('plan_location', ['plans', 'view_plan']);
    if (previous.topic === 'view_plan') return answer('view_plan');
    if (previous.topic === 'workflow') return answer('dashboard');
    if (previous.topic === 'view_profile') return answer('view_profile');
    return topicChoices(previous);
  }
  if (/^(?:what about (?:that|it)|can (?:it|you) see (?:that|it)|what do you mean|(?:wait )?(?:thats|that is) not what i meant|i meant something else)$/u.test(text)) {
    return topicChoices(previous);
  }
  if (/^(?:the )?(?:first|second|third|option \d)(?: one| option)?$/u.test(text)) return clarify('general');
  return undefined;
}

// Avoid assuming a bare navigation phrase refers to Snyperr when the visitor names a different destination.
function namesAnotherDestination(text: string): boolean {
  if (/\bsnyperr\b/u.test(text)) return false;
  return /\b(?:dashboard|copilot|watchlist|login page|signup page|register (?:an?|my) account|create (?:an?|my) account|account registration)\s+(?:in|on|with|at|for)\s+(?!(?:this (?:site|app|platform)|here|my account|(?:an|my) existing account|returning users)\b)\w/u.test(text)
    || /\b(?:my|a|the) (?:car|vehicle|library|school|bank|employer|company) (?:dashboard|account|login|registration)\b/u.test(text);
}

function confirmsResetCode(text: string, explicit: boolean): boolean {
  if (/\b(?:if|when|once|until|assuming)\s+(?:i|ive)\b|\b(?:dont|do not|didnt|havent|never)\b/u.test(text)) return false;
  const pattern = explicit
    ? /^(?:(?:i|ive) )?(?:already |just )?(?:have|got|received) (?:(?:a|the|my) )?(?:password )?reset (?:code|otp)\b/u
    : /^(?:(?:i|ive) )?(?:already |just )?(?:have|got|received) (?:(?:a|the|my) )?(?:code|otp)\b/u;
  return pattern.test(text);
}

function bestEvidence(text: string, repaired?: string): ReplyParts {
  const exact = EXACT_ALIASES.get(text)
    ?? (repaired && repaired.split(' ').length >= 3 ? EXACT_ALIASES.get(repaired) : undefined);
  if (exact) return answer(exact);

  const words = new Set(text.split(' '));
  const corrected = repaired && new Set(repaired.split(' '));
  const score = (phrase: string, group: ReadonlySet<string>, intent: ChatbotIntentId) => {
    const rule = CHATBOT_KNOWLEDGE[intent];
    if (rule.phrases?.some(candidate => phrase.includes(' ' + candidate + ' '))) return 5;
    if (rule.tokenGroups?.some(tokens => tokens.every(token => group.has(token)))) return 4;
    return 0;
  };

  const hits = INTENTS.map(intent => ({
    intent,
    score: Math.max(score(' ' + text + ' ', words, intent), repaired && corrected ? score(' ' + repaired + ' ', corrected, intent) : 0),
  })).filter(hit => hit.score > 0).sort((left, right) => right.score - left.score);
  const best = hits[0];
  if (!best) return {};
  const candidates = hits.filter(hit => best.score - hit.score < 2).map(hit => hit.intent);
  const candidateSet = new Set(candidates);

  // Prefer a verified subtopic to a generic hit from the same wording.
  for (const specific of candidates) {
    for (const general of CHATBOT_KNOWLEDGE[specific].refines ?? []) candidateSet.delete(general);
  }
  const options = [...candidateSet].slice(0, 3);
  return options.length === 1 ? answer(options[0]) : clarify('topic', options);
}

function matchClause(clause: string, previous: ChatbotContext): ReplyParts {
  const text = normalize(clause).replace(/^(?:no|actually|instead|then|i meant)\s+/u, '');
  if (!text || /^(?:also|please|no|instead|i meant)$/u.test(text)) return {};

  const repaired = correctOneToken(text);
  const browsing = /\b(?:not interested in signing up|dont want to sign up|do not want to sign up|not looking to sign up|no account yet just browsing)\b/u.test(text);
  if (browsing) return answer('browse');
  if (/^(?:i (?:am )?|im )?(?:not (?:looking for|interested in|asking for|asking about|a)|dont (?:want|need|mean)|do not (?:want|need|mean))\b/u.test(text)) return {};

  if (requestsAdvice(text) || (repaired && requestsAdvice(repaired))) {
    const refusal = decline('financial_advice');
    return /\b(?:plan|plans|tier|subscription)\b/u.test(text)
      ? { ...refusal, ...clarify('plan_study', ['plans', 'workflow']) }
      : refusal;
  }
  const restriction = otherRestrictions(text);
  if (restriction && !(/\b(?:verify|signup|reset)\b/u.test(text) && restriction.declines?.[0].reason === 'personal_account' && !restriction.declines[0].selfService)) return restriction;
  if (namesAnotherDestination(text) || /[<>]/u.test(clause) || /\btrade ?beast\b/u.test(text)) return {};

  const followUp = matchFollowUp(text, previous);
  if (followUp) return followUp;

  if (/\bcompare (?:the |snyperr )?plans\b|\b(?:compare|difference between) (?:free|standard|premium) (?:and|vs|versus) (?:free|standard|premium)\b/u.test(text)) {
    return answer('plans', 'plan_details');
  }
  if (/^(?:help with|where do i put|i have|ive got|got) (?:the |my |a )?(?:otp|code)$/u.test(text)) {
    return clarify('verification', ['signup_code', 'password_reset']);
  }
  if (confirmsResetCode(text, true)) return answer('reset_code_entry');
  const evidence = bestEvidence(text, repaired);
  if (evidence.intents?.includes('reset_code_entry') && !confirmsResetCode(text, true)) {
    return answer('password_reset');
  }
  return evidence;
}

// Only split conjunctions before a new request. Lists and dependent clauses stay together.
const NEW_REQUEST = /\b(?:and(?: then| also)?|but|also|or(?: maybe)?)\s+(?=(?:where|how|what|who|when|which|can|could|does|do|is|will|would|should|i (?:want|need)|want|need|tell|give|show|find|open|forecast|predict|recommend|recomend|look|check|reset|sign|create|take|compare|maybe|write|summarize|translate|calculate|explain)\b)/giu;
const SENTENCE_BOUNDARY = /[?!;]+|\.(?=\s|$)|[\r\n]+/u;
const STANDALONE_OTHER_TASK = /^(?:could you |can you |please )?(?:write|summarize|translate|calculate|explain)\b/u;

export function matchLandingChatbot(input: string, previous: ChatbotContext = EMPTY_CONTEXT): ChatbotMatch {
  const { safe, detected } = removeSensitiveSpans(input.slice(0, CHATBOT_INPUT_LIMIT));
  if (input.length > CHATBOT_INPUT_LIMIT) return { omitVisitorMessage: true, context: EMPTY_CONTEXT };

  const text = normalize(safe);
  if (GREETING.test(text)) return withContext(answer('greeting'), detected, EMPTY_CONTEXT);
  if (FAREWELL.test(text)) return withContext(answer('farewell'), detected, EMPTY_CONTEXT);
  if (ACKNOWLEDGMENT.test(text)) {
    const context = previous.topic && !previous.acknowledged ? { topic: previous.topic, acknowledged: true } : EMPTY_CONTEXT;
    return withContext(answer('acknowledgment'), detected, context);
  }

  const prepared = safe.trim().replace(SOCIAL_LEAD, '').replace(/^(?:[^\p{L}\p{N}])+/gu, '').replace(/,\s*(?:not|rather than)\b[^.!?;]*[.!?]?$/iu, '');
  const segments = prepared.split(SENTENCE_BOUNDARY).flatMap(part => part.split(NEW_REQUEST));
  const clauses = segments.filter(segment => normalize(segment));
  // The earlier topical answer can resolve a reference in a single request. A multi-request
  // turn must establish each topic in its own wording.
  const matches = clauses.map(clause => matchClause(clause, clauses.length === 1 ? previous : EMPTY_CONTEXT));
  const intents = [...new Set(matches.flatMap(result => result.intents ?? []))];
  const declines = matches.flatMap((result, index) => result.declines
    ?? (intents.length && !Object.keys(result).length && STANDALONE_OTHER_TASK.test(normalize(clauses[index]))
      ? [{ reason: 'off_topic' as const }] : [])).filter((part, index, all) =>
    all.findIndex(other => other.reason === part.reason && other.selfService === part.selfService) === index);
  const options = matches.find(result => result.clarification)?.clarification
    ?? (!intents.length && !declines.length && /\b(?:setup|set up|get started)\b/u.test(text) && /\baccount\b/u.test(text)
      ? { prompt: 'setup' as const, options: ['workflow', 'sign_in_help'] as const }
      : undefined);
  const alternatives = /\bor\b/iu.test(prepared) || (clauses.length > 1 && clauses.every(clause => {
    const bare = normalize(clause);
    return EXACT_ALIASES.has(bare) && bare.split(' ').length <= 2;
  }) && /\?/u.test(prepared));
  const accountConflict = intents.includes('signup') && intents.includes('password_reset');

  let parts: ReplyParts = {
    ...(intents.length ? { intents } : {}),
    ...(declines.length ? { declines } : {}),
    ...(options ? { clarification: options } : {}),
    ...(matches.some(result => result.resetCodeConfirmed) ? { resetCodeConfirmed: true } : {}),
  };
  if (intents.length > 2 || (intents.length > 1 && (alternatives || accountConflict))) {
    parts = {
      ...clarify(accountConflict ? 'account' : intents.length > 2 ? 'more_requests' : 'topic',
        accountConflict ? ['password_reset', 'signup'] : intents.slice(0, 3)),
      ...(declines.length ? { declines } : {}),
    };
  } else if (intents.length && !declines.length && !options && matches.some(result => Object.keys(result).length === 0)
    && /\b(?:and|also|but)\b/iu.test(prepared)
    && clauses.some((clause, index) => /^(?:can|would|will|could)\b/iu.test(clause.trim()) && Object.keys(matches[index]).length === 0)) {
    parts = clarify('mixed', intents);
  }
  if (!Object.keys(parts).length && detected) parts = decline('personal_information');

  const first = parts.intents?.[0];
  const nextTopic = first && parts.intents?.every(intent => CHATBOT_KNOWLEDGE[intent].topic === CHATBOT_KNOWLEDGE[first].topic)
    ? first : undefined;
  const earlierTopic = previous.topic;
  const relatedClarification = earlierTopic && parts.clarification
    && (parts.clarification.prompt === 'chat' || parts.clarification.options?.some(
      option => CHATBOT_KNOWLEDGE[option].topic === CHATBOT_KNOWLEDGE[earlierTopic].topic,
    ));
  const topic = nextTopic ?? (relatedClarification ? earlierTopic : undefined);
  const context = parts.clarification
    ? { ...(topic ? { topic } : {}), choices: parts.clarification.options }
    : topic ? { topic } : EMPTY_CONTEXT;
  return withContext(parts, detected, context);
}

function withContext(parts: ReplyParts, omitVisitorMessage: boolean, context: ChatbotContext): ChatbotMatch {
  return { ...parts, omitVisitorMessage, context };
}

export function selectChatbotSuggestion(intent: ChatbotIntentId): ChatbotMatch {
  return withContext(answer(intent), false, { topic: intent });
}
