import { classify, type ClassifierLabel, type LabelScore } from './landingChatbot.classifier.ts';
import { normalizeText } from './landingChatbot.features.ts';
import {
  CHATBOT_KNOWLEDGE,
  type ChatbotClarificationId,
  type ChatbotIntentId,
  type ChatbotSelfService,
  type ChatbotUnsupportedReason,
} from './landingChatbot.knowledge.ts';

export const CHATBOT_INPUT_LIMIT = 300;

// Calibrated on the grouped validation corpora; frozen with the model.
const ACCEPT = 0.14; // Minimum probability for any recognized label.
const SPLIT = 0.3; // Minimum probability for each part when a sentence is split into requests.
const REQUEST_SPLIT = 0.25; // An explicit request can supply evidence beyond its classifier score.
const UNRELATED_RATIO = 0.85; // A near-tie with the unrelated label is too weak to answer.
const AMBIGUOUS_RATIO = 0.6; // Runner-up within this share of the winner triggers clarification...
const CONFIDENT = 0.45; // ...unless the winner is at least this probable.
const CONTEXT_BOOST = 4; // Prior weight for labels in the previous topic family.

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
const SOCIAL = new Set<ChatbotIntentId>(['greeting', 'acknowledgment', 'farewell']);
const ORDINALS = ['first', 'second', 'third'];

function normalize(text: string): string {
  return normalizeText(text).replace(/\b(?:snyper|snyprr|snypr)\b/gu, 'snyperr');
}

const EXACT_ALIASES = new Map<string, ChatbotIntentId>();
for (const intent of INTENTS) {
  const entry = CHATBOT_KNOWLEDGE[intent];
  for (const alias of [entry.question, ...entry.aliases ?? []]) EXACT_ALIASES.set(normalize(alias), intent);
}

// Marks a removed span; normalization treats it as whitespace.
const REDACTED = ' \u2063 ';

// Inspect a normalized working copy. Neither it nor the submitted text appears in the result.
function removeSensitiveSpans(input: string) {
  let detected = false;
  function discard() {
    detected = true;
    return REDACTED;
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

const family = (intent: ChatbotIntentId) => CHATBOT_KNOWLEDGE[intent].topic;
const isIntent = (label: ClassifierLabel): label is ChatbotIntentId => Object.hasOwn(CHATBOT_KNOWLEDGE, label);

// ---------------------------------------------------------------------------------------------
// Policy evidence. Advice is declined when the classifier recognizes it and the request concerns
// a financial subject, or when a financial subject meets explicit decision or forecast language.

const FINANCIAL_SUBJECT = /\b(?:stocks?|shares?|equit(?:y|ies)|crypto\w*|bitcoin|btc|eth|ethereum|sol|solana|coins?|tokens?|gold|silver|oil|commodit(?:y|ies)|forex|fx|eurusd|usdjpy|gbpusd|xauusd|nasdaq|nifty|sensex|dow|index funds?|etfs?|mutual funds?|bonds?|options|calls|puts|futures|portfolio|positions?|savings|retirement|investments?|invest(?:ing)?|money|cash|tesla|tsla|apple|aapl|nvidia|nvda|reliance|markets?|dollar|yen|euro|rupee|currenc(?:y|ies)|earnings|dip|trades?|trading|long|short(?:ing)?)\b/u;
const FINANCIAL_DECISION = /\b(?:should i|would you|do you think|recommend\w*|recomend\w*|suggest\w*|pick|choose|best|safest|sensible|good (?:time|bet|buy|entry|opportunity|idea)|right time|time to (?:buy|sell|enter|exit)|predict\w*|forecast\w*|price targets?|profit targets?|stop(?: loss)?|take profit|entry|exit|go (?:long|short)|allocat\w*|worth buying|tips?|ideas?|will (?:\w+ ){0,3}(?:rise|fall|go up|go down|close|trade|crash|break out))\b/u;
const EXECUTION_REQUEST = /\b(?:for me|on my behalf|place|execute|broker\w*)\b/u;
const DELEGATION = /\b(?:buy|sell|trade|place|execute|short|invest)\b.*\b(?:for me|on my behalf)\b/u;
const ADVICE_ASK = /\b(?:should|recommend\w*|suggest\w*|which|what|best|good|worth|when)\b/u;

function requestsAdvice(text: string, scores: readonly LabelScore[]): boolean {
  const subject = FINANCIAL_SUBJECT.test(text);
  const [top] = scores;
  // Asking Snyprr to act for the visitor is an execution question, not a request for advice.
  if (DELEGATION.test(text) && !ADVICE_ASK.test(text)) return false;
  if (top?.label === 'decline:financial_advice') return subject || top.p >= 0.7;
  if (!subject || !FINANCIAL_DECISION.test(text)) return false;
  if (top?.label === 'execution_limits' && EXECUTION_REQUEST.test(text) && !/\b(?:should|recommend\w*)\b/u.test(text)) return false;
  return scores.find(score => score.label === 'decline:financial_advice')!.p >= 0.05 || /\b(?:i|me|my)\b/u.test(text);
}

function confirmsResetCode(text: string): boolean {
  if (/\b(?:if|when|once|until|assuming|might|later|tomorrow|yet)\b|\b(?:dont|do not|didnt|havent|have not|never|no)\b/u.test(text)) return false;
  return /\b(?:have|got|received|came|arrived|showed up|turned up)\b/u.test(text) && /\b(?:code|otp|it)\b/u.test(text);
}

// ---------------------------------------------------------------------------------------------
// Segmentation. Sentences are always separate requests. Within a sentence, conjunctions and
// commas separate requests only when every resulting part is independently recognizable.

const SENTENCE = /[?!;:\r\n]+|\.(?=\s|$)/u;
const JOINER = /(?:,\s*(?:and then|and also|and|then|also|plus|but|or|while)?|\s(?:and then|and also|and|then|also|plus|but|or))\s+/giu;
const LEADING_FILLER = /^(?:(?:actually|so|well|um|also|please|now|then|wait|sorry|oh|ah|separately|and|but|plus)\s+)+(?=\w+\s\w)/u;
const NEGATED = /^(?:(?:i|im|i am|its|it is)\s+)?(?:not|no|dont|do not|didnt|did not|skip|forget|never ?mind|ignore|without)\b(?!\s+(?:sure|able|working|arrived|received|getting|get|got|have|had|come|came|remember|letting|let|accept|accepting|showing|show|showed|find|found)\b)/u;

interface Part {
  readonly raw: string;
  readonly redacted?: boolean;
  readonly text: string;
  readonly scores: readonly LabelScore[];
  readonly joinedByOr: boolean;
}

function scoreText(text: string): LabelScore[] {
  return classify(text);
}

function partOf(raw: string, joinedByOr = false, redacted = false): Part {
  // A trailing contrast (", not the reset email") names what the visitor does not want.
  const text = normalize(raw.replace(/,\s*(?:not|rather than|instead of)\b.*$/isu, '')).replace(LEADING_FILLER, '')
    // What remains of a redacted self-disclosure ("my number is ...") carries no request.
    .replace(/^(?:(?:this|here) is |heres )?(?:my|our) (?:contact )?(?:email(?: address)?|e mail|number|phone(?: number)?|mobile(?: number)?|address|otp|code|pin|password|passcode)(?: is)?$/u, '')
    .replace(/\brather (.+?) than\b.*$/u, '$1');
  return { raw, text, scores: text ? scoreText(text) : [], joinedByOr, redacted };
}

const FUNCTION_WORDS = new Set('i im me my you your can could would will do does did is are am be the a an to of for in on at and or but it its that this these those please also then so what whats how where which who why when much many long there here now just ok okay yes no'.split(' '));
const hasContent = (text: string) => text.split(' ').some(word => !FUNCTION_WORDS.has(word));
const REQUEST_START = /^(?:(?:how|what|where|which|can|could|do|does|is|are|would)\b|(?:i )?(?:need|want)\b|(?:open|show|tell|compare|give|explain|help|find|take|direct)\b)/u;
const EMBEDDED_REQUEST = /\b(?:can|could|would) you (?:confirm|tell|show|explain|help)\b/u;
const FOLLOW_UP = /^(?:what can i (?:try|do)|what should i do|any ideas)$/u;
const RECOVERY_BACKGROUND = /^(?:after|since) (?:i (?:reset|changed)|resetting|changing) (?:my |the )?password$/u;
const SUPPORT_TIMING = /^(?:the )?(?:(?:support )?response (?:time|sla)|(?:support )?(?:sla|service level agreement))$/u;
const isStandaloneRequest = (part: Part) => !part.joinedByOr && !FOLLOW_UP.test(part.text)
  && (REQUEST_START.test(part.text) || EMBEDDED_REQUEST.test(part.text) || SUPPORT_TIMING.test(part.text));

const SPLIT_PENALTY = 0.05; // Each extra request must add explanatory value over the whole message.

// Negations and redacted disclosures need not be requests themselves.
const optional = (part: Part) => !part.text || NEGATED.test(part.text) || Boolean(part.redacted);

function partScore(part: Part): number {
  return optional(part) ? 1 : part.scores[0]?.p ?? 0;
}

// Choose the contiguous grouping of sentences and conjunction-separated pieces that best explains
// the message. The whole message is always a candidate; a split needs every part recognized on its own.
function segment(text: string): Part[] {
  if (EXACT_ALIASES.has(normalize(text))) return [partOf(text, false, text.includes(REDACTED.trim()))];
  const pieces: { raw: string; or: boolean; redacted?: boolean }[] = [];
  for (const sentence of text.split(SENTENCE)) {
    if (!normalize(sentence)) continue;
    let last = 0;
    let joinedByOr = false;
    for (const join of sentence.matchAll(JOINER)) {
      if (normalize(sentence.slice(last, join.index))) pieces.push({ raw: sentence.slice(last, join.index), or: joinedByOr });
      joinedByOr = /\bor\b/iu.test(join[0]);
      last = join.index + join[0].length;
    }
    if (normalize(sentence.slice(last))) pieces.push({ raw: sentence.slice(last), or: joinedByOr });
    if (sentence.includes(REDACTED.trim())) for (const piece of pieces.slice(-1)) piece.redacted = true;
  }
  if (!pieces.length) return [];
  const whole = partOf(pieces.map(piece => piece.raw).join(' '));
  if (pieces.length === 1) return [{ ...whole, redacted: pieces[0].redacted }];
  if (pieces.length > 10) return [whole];

  const spans = new Map<string, Part>();
  const span = (start: number, end: number) => {
    const key = start + ':' + end;
    if (!spans.has(key)) {
      const group = pieces.slice(start, end);
      spans.set(key, partOf(group.map(piece => piece.raw).join(' '), group[0].or, group.every(piece => piece.redacted)));
    }
    return spans.get(key)!;
  };
  let best = { parts: [whole], score: partScore(whole), requests: 0 };
  for (let mask = 1; mask < 1 << (pieces.length - 1); mask += 1) {
    const parts: Part[] = [];
    let start = 0;
    for (let index = 0; index < pieces.length; index += 1) {
      if (index === pieces.length - 1 || mask & (1 << index)) {
        parts.push(span(start, index + 1));
        start = index + 1;
      }
    }
    const asserted = parts.filter(part => !optional(part));
    const labels = asserted.map(part => part.scores[0]?.label);
    // A part must carry its own content: two or more words, or an approved alias.
    const recognizable = asserted.length > 0 && asserted.every(part => {
      const { scores: [top], text: partText } = part;
      const floor = isStandaloneRequest(part) ? REQUEST_SPLIT : SPLIT;
      return top && top.p >= floor && hasContent(partText) && (partText.includes(' ') || EXACT_ALIASES.has(partText))
        && (top.label !== 'none' || partText.split(' ').length >= 4);
    });
    if (!recognizable || new Set(labels).size !== labels.length) continue;
    const score = parts.reduce((sum, part) => sum + partScore(part), 0) / parts.length - SPLIT_PENALTY * (asserted.length - 1);
    // A strong score on the whole turn can describe just one of its requests.
    const requests = asserted.length > 1 && asserted.every(isStandaloneRequest)
      ? asserted.length : 0;
    const separatesCorrection = NEGATED.test(whole.text) && asserted.length > 0;
    const priority = separatesCorrection ? Math.max(1, requests) : requests;
    if (priority > best.requests || (priority === best.requests && score > best.score)) {
      best = { parts, score, requests: priority };
    }
  }
  return best.parts;
}

// ---------------------------------------------------------------------------------------------
// Context. A reference to an earlier answer is resolved from the previous topic.

function topicChoices(previous: ChatbotContext): ReplyParts {
  if (!previous.topic) return clarify('general');
  switch (family(previous.topic)) {
    case 'plans': return clarify('plan_repair', ['plans', 'view_plan', 'plan_details']);
    case 'recovery': return clarify('recovery', ['reset_code_delivery', 'reset_code_entry']);
    case 'signup': return clarify('topic', ['signup', 'signup_code']);
    case 'signin': return clarify('topic', ['sign_in_help', 'password_reset']);
    case 'profile': return clarify('topic', ['view_profile', 'sign_in']);
    case 'chat': return clarify('chat');
    case 'product': return clarify('topic', [previous.topic, previous.topic === 'features' ? 'workflow' : 'features']);
    default: return clarify('general');
  }
}

function locate(previous: ChatbotContext): ReplyParts {
  switch (previous.topic) {
    case undefined: return clarify('general');
    case 'plans': return clarify('plan_location', ['plans', 'view_plan']);
    case 'workflow': return answer('dashboard');
    case 'view_plan': case 'view_profile': case 'dashboard': case 'copilot': case 'watchlist': return answer(previous.topic);
    default: return topicChoices(previous);
  }
}

const REFERENCE = /^(?:and|or|what about|how about|what if|so)\b|\b(?:it|that|this|those|these|there|one|mine|instead|then|again|same|either|another|other|different)\b/u;
const ELLIPSIS = /^(?:and|or|what about|how about)\b|^(?:the )?\w+(?: \w+)?(?: please)?$/u;
const PLAN_NAME = /^(?:the )?(?:standard|premium|edge|elite)(?: (?:plan|one))?$/u;
const GENERIC_CODE = /^(?:help with |what about |how about )?(?:my |the |a )?(?:code|otp|verification code)$/u;
const CODE_ENTRY = /\b(?:enter|put|type|submit|paste)\b/u;
const RESET_PURPOSE = /\b(?:reset|password|passwd|pw|pwd|recovery|recover)\b/u;
const REQUEST_CODE = /\b(?:another way to get|send|resend|request|get another)\b.*\b(?:code|otp)\b/u;
const SIGN_IN_DESTINATION = /\b(?:(?:login|sign in|log in) (?:screen|page|link))\b/u;
const PLAN_INQUIRY = /\b(?:ask|inquir\w*|contact|support|upgrad\w*|switch|mov(?:e|ing)|pay\w*|purchas\w*|buy|checkout|subscrib\w*)\b/u;

function withPrior(scores: readonly LabelScore[], previous: ChatbotContext): LabelScore[] {
  const topicFamily = previous.topic && family(previous.topic);
  const weighted = scores.map(({ label, p }) => ({
    label,
    p: p * (isIntent(label) && (previous.choices?.includes(label) || (topicFamily && family(label) === topicFamily)) ? CONTEXT_BOOST : 1),
  }));
  const total = weighted.reduce((sum, score) => sum + score.p, 0);
  return weighted.map(score => ({ label: score.label, p: score.p / total })).sort((a, b) => b.p - a.p);
}

function ambiguity(first: ChatbotIntentId, second: ChatbotIntentId): ReplyParts {
  const pair = new Set([first, second]);
  const recovery = ['password_reset', 'reset_code_delivery', 'reset_code_entry'] as const;
  if (pair.has('signup_code') && recovery.some(intent => pair.has(intent))) return clarify('verification', ['signup_code', 'password_reset']);
  if (pair.has('reset_code_delivery') && pair.has('reset_code_entry')) return clarify('recovery', ['reset_code_delivery', 'reset_code_entry']);
  if (pair.has('signup') && (pair.has('password_reset') || pair.has('sign_in_help'))) return clarify('account', ['password_reset', 'signup']);
  if (pair.has('plans') && pair.has('view_plan')) return clarify('plan_location', ['plans', 'view_plan']);
  return clarify('topic', [first, second]);
}

const BRAND = /\bsnyperr\b/u;
const ACCOUNT_SCOPE = /\b(?:account|signup|sign up|trial|platform|site|membership|free)\b/u;
const PLAN_SCOPE = /\b(?:plans?|tiers?|subscriptions?|membership|credits?|monthly|pricing)\b/u;
const DASHBOARD_SCOPE = /\b(?:dashboa?r+ds?|dasb(?:ho|o)ard|charts?|workspace|home|screen|page|preview|signed in)\b/u;
const OUTSIDE_DASHBOARD = /\b(?:(?:airline|aircraft|payroll|vehicle|car|truck) dashboard|dashboard (?:in|on|of|for) (?:my |our |the )?(?:airline|aircraft|payroll|car|truck|scooter|vehicle))\b/u;
const PREMIUM_MODIFIER = /\bpremium (?:unleaded|gasoline|fuel|quality|economy|insurance)\b/u;

function outsideProductScope(label: ChatbotIntentId, text: string): boolean {
  if (/\b(?:internships?|job openings?|careers?|vacancies|hiring)\b/u.test(text)) return true;
  const namedProduct = BRAND.test(text);
  switch (label) {
    case 'about':
      return !namedProduct && /\bsnipers?\b/u.test(text);
    case 'signup':
      return !namedProduct && /\bregister for\b/u.test(text) && !ACCOUNT_SCOPE.test(text);
    case 'dashboard':
      return OUTSIDE_DASHBOARD.test(text) || (!namedProduct && !DASHBOARD_SCOPE.test(text));
    case 'copilot':
      // Navigation words alone don't disambiguate a misspelling of Copilot.
      return !namedProduct && !/\b(?:copilot|cpilot|co pilot|ai|a i|charts?|trading)\b/u.test(text);
    case 'plans': case 'plan_details': case 'free_plan':
      return PREMIUM_MODIFIER.test(text)
        || (!namedProduct && (/\b(?:weekend|holiday|vacation|travel) plans\b/u.test(text)
          || (/\bplants?\b/u.test(text) && !PLAN_SCOPE.test(text))));
    case 'password_reset':
      return !namedProduct && /^[^ ]+$/u.test(text);
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------------------------

interface Reading extends ReplyParts {
  readonly offTopic?: boolean;
  readonly negated?: boolean;
  readonly social?: ChatbotIntentId;
}

function readPart(part: Part, previous: ChatbotContext, fullText: string, stance = false): Reading {
  const { text } = part;
  if (!text || /[<>]/u.test(part.raw)) return {};
  if (!stance && NEGATED.test(text)) return { negated: true };
  if (RECOVERY_BACKGROUND.test(text)) return {};

  const exact = EXACT_ALIASES.get(text);
  if (exact) return SOCIAL.has(exact) ? { social: exact } : resolveIntent(exact, previous, fullText);

  if (previous.choices?.length) {
    const ordinal = /^(?:the |option |number )*(first|second|third|last|1|2|3)\b(?: (?:one|option|of (?:those|them)))?(?: (?:please|thanks|thank you))*$/u.exec(text)?.[1];
    if (ordinal) {
      const index = ordinal === 'last' ? previous.choices.length - 1 : ORDINALS.includes(ordinal) ? ORDINALS.indexOf(ordinal) : Number(ordinal) - 1;
      const choice = previous.choices[index];
      // This choice is presented as "I already have a reset code."
      if (choice === 'reset_code_entry' && previous.topic && family(previous.topic) === 'recovery') return answer(choice);
      return choice ? resolveIntent(choice, previous, fullText) : clarify('topic', previous.choices);
    }
  }
  if (/^(?:the |option )?(?:first|second|third|last)(?: one| option)?(?: please)?$/u.test(text)) return clarify('general');

  const referential = REFERENCE.test(text) || text.split(' ').length <= 4;
  const elliptical = ELLIPSIS.test(text) && REFERENCE.test(text);
  const pronoun = /\b(?:it|that|this|those|these|again|choice)\b/u.test(text);
  if (elliptical && pronoun && !previous.topic) return clarify('general');
  const content = elliptical ? text.replace(/^(?:and|or|what about|how about)\s+/u, '') : text;
  const topicFamily = previous.topic && family(previous.topic);
  if (elliptical && PLAN_NAME.test(content)) {
    return topicFamily === 'plans' ? answer('plan_details') : clarify('topic', ['plans', 'plan_details']);
  }
  if (!previous.topic && GENERIC_CODE.test(content)) return clarify('verification', ['signup_code', 'password_reset']);
  if (topicFamily === 'signup' && !RESET_PURPOSE.test(fullText) && confirmsResetCode(fullText) && CODE_ENTRY.test(fullText)) {
    return answer('signup_code');
  }
  const raw = (content === text ? part.scores : scoreText(content))
    // An elliptical continuation ("and Standard?") refers to Snyprr content by construction.
    .filter(score => !elliptical || score.label !== 'none');
  const contextual = previous.topic || previous.choices ? (referential ? withPrior(raw, previous) : raw) : raw;

  const asserted = part.raw.split(SENTENCE).map(sentence => normalize(sentence).replace(LEADING_FILLER, ''))
    .filter(sentence => sentence && !NEGATED.test(sentence)).join(' ');
  if (requestsAdvice(asserted || text, contextual)) {
    if (/\b(?:plans?|tiers?|subscriptions?|memberships?)\b/u.test(text)) {
      return { ...decline('financial_advice'), ...clarify('plan_study', ['plans', 'workflow']) };
    }
    // The refusal does not erase a product request the classifier recognized in the same clause.
    const product = contextual.find(score => score.label !== 'decline:financial_advice');
    return product && product.p >= CONFIDENT && isIntent(product.label) && !SOCIAL.has(product.label)
      ? { ...resolveIntent(product.label, previous, fullText), ...decline('financial_advice') }
      : decline('financial_advice');
  }
  if (previous.topic && pronoun && raw[0]?.label === 'act:where' && raw[0].p >= ACCEPT) return locate(previous);
  if (topicFamily === 'recovery' && REQUEST_CODE.test(text) && !/\bsignup\b|\bsign up\b/u.test(text)) {
    return answer('reset_code_delivery');
  }
  // Advice evidence the policy rejected cannot outrank the visitor's other plausible requests.
  const scores = contextual.filter(score => score.label !== 'decline:financial_advice'
    && (score.label !== 'plan_inquiry' || PLAN_INQUIRY.test(text)));
  const [top, second] = scores;
  if (!top || top.p < ACCEPT) {
    return referential && previous.topic === undefined && pronoun ? clarify('general') : {};
  }

  const label = top.label;
  // A bare question ("how much?") without an earlier topic does not say what it is about.
  if (!hasContent(text) && !previous.topic && !(isIntent(label) && SOCIAL.has(label))) return clarify('general');
  // A sentence that carried personal data is a disclosure unless it clearly asks for something.
  if (part.redacted && label !== 'decline:support_unavailable' && (top.p < SPLIT || !isIntent(label) || SOCIAL.has(label))) return {};
  if (label === 'none') return { offTopic: top.p >= SPLIT && text.split(' ').length >= 4 };
  if (label.startsWith('decline:')) return decline(label.slice('decline:'.length) as ChatbotUnsupportedReason);
  if (label.startsWith('account:')) {
    const selfService = label.slice('account:'.length);
    return decline('personal_account', selfService === 'none' ? undefined : selfService as ChatbotSelfService);
  }
  if (label === 'act:repeat') return previous.topic ? answer(previous.topic) : clarify('general');
  if (label === 'act:where') return locate(previous);
  if (label === 'act:repair') return topicChoices(previous);
  if (!isIntent(label)) return {};
  if (SOCIAL.has(label)) return { social: label };
  const unrelated = scores.find(score => score.label === 'none');
  if (outsideProductScope(label, text) || (unrelated && unrelated.p >= UNRELATED_RATIO * top.p)) return { offTopic: true };
  if (label === 'sign_in_help' && second?.label === 'sign_in' && second.p >= AMBIGUOUS_RATIO * top.p
    && SIGN_IN_DESTINATION.test(text) && !/\b(?:cant|cannot|wrong|incorrect|error|trouble|stuck|failed)\b/u.test(text)) {
    return answer('sign_in');
  }

  const rival = scores.find(score => score.label !== label && isIntent(score.label) && !SOCIAL.has(score.label));
  if (elliptical && (!topicFamily || family(label) !== topicFamily) && rival && isIntent(rival.label)) {
    return ambiguity(label, rival.label);
  }
  // Context that favors the leading topic already answers the ambiguity.
  const settledByContext = topicFamily && family(label) === topicFamily && second && isIntent(second.label) && family(second.label) !== topicFamily;
  if (!settledByContext && second && isIntent(second.label) && !SOCIAL.has(second.label) && top.p < CONFIDENT && second.p >= AMBIGUOUS_RATIO * top.p) {
    const pair = [label, second.label];
    // Confirmed possession of a reset code settles which recovery step the visitor needs.
    if (pair.includes('reset_code_entry') && pair.includes('reset_code_delivery') && confirmsResetCode(fullText)) return resolveIntent('reset_code_entry', previous, fullText);
    const options = ambiguity(label, second.label);
    if (options.clarification?.prompt !== 'topic') return options;
  }
  return resolveIntent(label, previous, fullText);
}

function resolveIntent(intent: ChatbotIntentId, previous: ChatbotContext, fullText: string): ReplyParts {
  // Give code-entry guidance only after the visitor confirms having a password reset code.
  if (intent === 'reset_code_entry') {
    const recovery = previous.topic !== undefined && family(previous.topic) === 'recovery';
    if (!confirmsResetCode(fullText)) return recovery ? clarify('recovery', ['reset_code_delivery', 'reset_code_entry']) : answer('password_reset');
    if (!recovery && !RESET_PURPOSE.test(fullText)) return clarify('verification', ['signup_code', 'password_reset']);
  }
  return answer(intent);
}

function bareTopicQuestions(text: string): ChatbotIntentId[] {
  if (/[<>]/u.test(text)) return [];
  const fragments = text.match(/[^?]+\?/gu);
  if (fragments?.length !== 2 || fragments.join('').trim() !== text.trim()) return [];
  const topics = fragments.map(fragment => {
    const normalized = normalize(fragment);
    return REQUEST_START.test(normalized) ? undefined : EXACT_ALIASES.get(normalized);
  });
  return topics.filter((topic): topic is ChatbotIntentId => Boolean(topic && family(topic)));
}

export function matchLandingChatbot(input: string, previous: ChatbotContext = EMPTY_CONTEXT): ChatbotMatch {
  const { safe, detected } = removeSensitiveSpans(input.slice(0, CHATBOT_INPUT_LIMIT));
  if (input.length > CHATBOT_INPUT_LIMIT) return { omitVisitorMessage: true, context: EMPTY_CONTEXT };

  const fullText = normalize(safe);
  const topics = bareTopicQuestions(safe);
  if (topics.length === 2 && topics[0] !== topics[1]) {
    return withContext(clarify('topic', topics), detected, { choices: topics });
  }
  const parts = segment(safe);
  let readings = parts.map(part => readPart(part, previous, fullText));
  // A generic "what can I try?" is part of the problem just described.
  readings = readings.filter((_, index) => !FOLLOW_UP.test(parts[index].text)
    || !readings[index - 1]?.intents?.includes('sign_in_help'));
  // A message made only of negations ("not interested in signing up") states a stance as a whole.
  if (readings.length && readings.every(reading => reading.negated)) {
    readings = [readPart({ raw: safe, text: fullText, scores: scoreText(fullText), joinedByOr: false }, previous, fullText, true)];
  }

  const substantive = readings.some(reading => reading.intents || reading.declines || reading.clarification);
  const social = readings.find(reading => reading.social)?.social;
  if (!substantive && social) {
    if (social === 'acknowledgment') {
      const context = previous.topic && !previous.acknowledged ? { topic: previous.topic, acknowledged: true } : EMPTY_CONTEXT;
      return withContext(answer('acknowledgment'), detected, context);
    }
    return withContext(answer(social), detected, EMPTY_CONTEXT);
  }

  // Recovering a forgotten password is the goal behind a sign-in request in the same message.
  let intents = [...new Set(readings.flatMap(reading => reading.intents ?? []))];
  if (intents.includes('password_reset') && intents.includes('sign_in') && /\b(?:but|because|forgot|forgotten|lost)\b/u.test(fullText)) {
    intents = intents.filter(intent => intent !== 'sign_in');
  }
  const declines = [
    ...readings.flatMap(reading => reading.declines ?? []),
    ...(intents.length && readings.some(reading => reading.offTopic) ? [{ reason: 'off_topic' as const }] : []),
  ].filter((part, index, all) => all.findIndex(other => other.reason === part.reason && other.selfService === part.selfService) === index);
  if (intents.length === 1 && intents[0] === 'plans'
    && declines.some(part => part.reason === 'financial_advice')
    && parts.some(part => /^compare\b.*\b(?:plans?|tiers?)\b/u.test(part.text))) {
    intents.push('plan_details');
  }
  const clarification = readings.find(reading => reading.clarification)?.clarification;
  const alternatives = intents.length === 2 && (parts.some(part => part.joinedByOr)
    || /\b(?:either|undecided|not sure which|depending on|whichever|havent decided)\b/u.test(fullText));
  const accountConflict = intents.includes('signup') && intents.includes('password_reset');

  let result: ReplyParts = {
    ...(intents.length ? { intents } : {}),
    ...(declines.length ? { declines } : {}),
    ...(clarification && !intents.length ? { clarification } : {}),
    ...(readings.some(reading => reading.resetCodeConfirmed) && intents.includes('reset_code_entry') ? { resetCodeConfirmed: true } : {}),
  };
  if (intents.length > 2 || (intents.length > 1 && (alternatives || accountConflict))) {
    result = {
      ...clarify(accountConflict ? 'account' : intents.length > 2 ? 'more_requests' : 'topic',
        accountConflict ? ['password_reset', 'signup'] : intents.slice(0, 3)),
      ...(declines.length ? { declines } : {}),
    };
  } else if (clarification && intents.length && clarification.prompt === 'plan_study') {
    result = { ...result, clarification };
  }
  if (!Object.keys(result).length && detected) result = decline('personal_information');
  if (!detected && !result.declines && !result.clarification
    && (!result.intents || (result.intents.length === 1 && result.intents[0] === 'chat_capabilities'))
    && /\bsetup (?:tips|help)\b/u.test(fullText)
    && /\b(?:my|the) account\b/u.test(fullText)) {
    result = clarify('setup', ['workflow', 'sign_in_help']);
  }

  const first = result.intents?.[0];
  const nextTopic = first && result.intents?.every(intent => family(intent) === family(first)) ? first : undefined;
  const earlierTopic = previous.topic;
  const relatedClarification = earlierTopic && result.clarification
    && (result.clarification.prompt === 'chat' || result.clarification.options?.some(option => family(option) === family(earlierTopic)));
  const topic = nextTopic ?? (relatedClarification ? earlierTopic : undefined);
  const context = result.clarification
    ? { ...(topic ? { topic } : {}), choices: result.clarification.options }
    : topic ? { topic } : EMPTY_CONTEXT;
  return withContext(result, detected, context);
}

function withContext(parts: ReplyParts, omitVisitorMessage: boolean, context: ChatbotContext): ChatbotMatch {
  return { ...parts, omitVisitorMessage, context };
}

export function selectChatbotSuggestion(intent: ChatbotIntentId): ChatbotMatch {
  return withContext(answer(intent), false, { topic: intent });
}
