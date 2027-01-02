import { calculate } from './copilot-calculators.ts';
import { startsNewTopic, type ChatMessage, type ReplyLanguage } from './copilot-conversation.ts';
import { priorFinancialMessages } from './copilot-financial-evidence.ts';
import { mentionsMarketIdentity, requestedMarket } from './copilot-market.ts';
import type { ReplyBlock } from './copilot-reply.ts';
import type { ReplyFormat, ReplyTemplateVariant } from './copilot-reply-templates.ts';

const fields = ['entry', 'stop', 'target'] as const;
type Field = typeof fields[number];
type Price = { value: number; currency?: string };
type Prices = Partial<Record<Field, Price>>;
type Identity = { asset?: string; market?: string; side?: string };
type Scenario = { prices: Prices; identity: Identity; quantity?: number; ambiguous?: boolean };

const labels = { entry: 'entry(?: price)?|एंट्री', stop: 'stop(?:[ -]loss)?|sl|स्टॉप(?: लॉस)?', target: 'target|take profit|tp|लक्ष्य' };
export const quoteUnitPattern = String.raw`\$|₹|USD[TC]?|INR|EUR|GBP`;
const currency = quoteUnitPattern;
const price = String.raw`([+-]?\d(?:[\d,.]*\d)?)`;
const positiveNumber = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/u;
const entrySelection = new RegExp(String.raw`^\s*(?:the (?:one|trade|example) (?:with|at)\s+)?(?:(?:entry(?: price)?|एंट्री)\s*(?:at\s+)?[:=]?\s*)?${price}(?:\s+(?:wala|wali|entry(?: price)?|वाला|वाली))?\s*[.!?]?\s*$`, 'iu');
const namedEntry = /\b(?:with|whose|using|for the|for an)\s+(?:the\s+)?entry\b/iu;
const question = /\b(?:rr|r:r|risk[ -](?:to[ -])?reward|reward[ -](?:to[ -])?risk)\b|जोखिम[ -]?(?:इनाम|लाभ)/iu;
const example = /\b(?:hypothetical|paper (?:trade|position)|practice (?:trade|position)|imagine|suppose|what if|if i|agar)\b|काल्पनिक|मान लो/iu;
const reference = /\b(?:same|that|earlier|previous|back to|above|recalculate|ab|uska|iska|pichl[aei])\b|वही|पिछल|अब/iu;
const change = /\b(?:change|update|revise|correction|actually|make|instead|now|set|move|kar (?:do|du|dete|de)|kr\s*d[ou]|nahi|nahin)\b|बदल|कर दो/iu;
const conditionalTarget = /\b(?:if|agar|what if|toh|then|would)\b|अगर|तो/iu;
const advice = /\b(?:should i|recommend|hold or|signal|prediction|karna chahiye|setup)\b/iu;
const multiple = /\b(?:compare|versus|vs|respectively)\b|\?\s*\p{L}|\b(?:and|also|aur|plus)\s+(?:explain|show|tell|give|check|what|why|how|batao?|samjha(?:o)?)\b/iu;
const openPosition = /\b(?:actual|my open|currently open|still open|in my account|live trade|i (?:already )?(?:closed|exited)|position (?:is|was) closed)\b/iu;
const declaredExample = /^\s*(?:hypothetical|paper)\s+(?:[a-z0-9]{2,12}\s+)?(?:spot|futures?|perpetuals?|margin)\s+(?:long|short)\s*:/iu;
export const normalizeCurrency = (unit?: string) => unit === '$' ? 'USD' : unit === '₹' ? 'INR' : unit?.toUpperCase();

export function readPrices(text: string) {
  const prices: Prices = {};
  let ambiguous = false;
  for (const field of fields) {
    const label = String.raw`(?<![\p{L}\p{N}_])(?:${labels[field]})(?![\p{L}\p{N}_])`;
    const amount = String.raw`(${currency})?\s*${price}(?:\s*(${currency}))?(?:\s*(%|percent\b))?(?!\w|[.,]\d)`;
    const pattern = new RegExp(String.raw`${label}\s*(?:(?:ko|to|at|is|was|of|पर)\s+|[:=@]\s*)?${amount}`, 'giu');
    const matches = [...text.matchAll(pattern)];
    if (!matches.length) continue;
    const read = (match: RegExpMatchArray): Price | undefined => {
      const [, prefix, number, suffix, percent] = match;
      if (!number || percent || !positiveNumber.test(number)) return;
      const units = [normalizeCurrency(prefix), normalizeCurrency(suffix)].filter(Boolean);
      if (new Set(units).size > 1) return;
      return { value: Number(number.replaceAll(',', '')), currency: units[0] };
    };
    const first = matches[0]!;
    const correction = matches.length === 1
      ? new RegExp(String.raw`^\s*(?:not\b|nahi\b|nahin\b|नहीं)\s*${amount}`, 'iu').exec(text.slice(first.index! + first[0].length)) : null;
    const values = (correction ? [correction] : matches).map(read);
    const value = values[0];
    if (!value || values.some(item => !item || item.value !== value.value || item.currency !== value.currency)
      || /^\s*(?:or|ya|या)\s*[$₹]?\s*\d/iu.test(text.slice(first.index! + first[0].length))) ambiguous = true;
    else prices[field] = value;
  }
  return { prices, ambiguous };
}

export function identityOf(text: string): Identity | null {
  const instruments = [...text.matchAll(/\b(?:spot|margin|futures?|perps?|perpetuals?)\b|स्पॉट|मार्जिन|फ़?्यूचर्स/giu)]
    .map(match => /^(?:spot|स्पॉट)$/iu.test(match[0]) ? 'spot' : /^(?:margin|मार्जिन)$/iu.test(match[0]) ? 'margin' : 'futures');
  const directions = [...text.matchAll(/\b(long|short)\b/gi)].map(match => match[0].toLowerCase());
  // A named asset can identify a user-supplied scenario without enabling market data for that asset.
  const namedTickers = [...text.matchAll(/\b([a-z][a-z0-9]{1,9})\s+(?=(?:spot|margin|futures?)\b|स्पॉट|मार्जिन|फ़?्यूचर्स)/giu)]
    .map(match => match[1]!)
    .filter(ticker => ticker === ticker.toUpperCase() && !/^(?:USD[TC]?|INR|EUR|GBP|MY|THE|SL|TP)$/u.test(ticker));
  const explicit = [...new Set(namedTickers)];
  const marketAsset = requestedMarket([{ role: 'user', content: text.replace(/\b(?:futures?|perps?|perpetuals?)\b/gi, ' ') }])?.asset;
  if (explicit.length > 1 || (explicit[0] && marketAsset && explicit[0] !== marketAsset)) return null;
  const asset = marketAsset ?? explicit[0];
  if ((mentionsMarketIdentity(text) && !asset) || new Set(instruments).size > 1 || new Set(directions).size > 1) return null;
  return { asset, market: instruments[0], side: directions[0] };
}

const complete = (prices: Prices): prices is Record<Field, Price> => fields.every(field => !!prices[field]);

export function matchesIdentity(scenario: { identity: Identity }, identity: Identity) {
  return (!identity.asset || scenario.identity.asset === identity.asset)
    && (!identity.market || scenario.identity.market === identity.market)
    && (!identity.side || scenario.identity.side === identity.side);
}

export function scenarioQuantity(text: string, identity: Identity) {
  if (!identity.asset) return;
  const quantity = new RegExp(String.raw`\b(?:quantity|qty)\s*(?:(?:is|of)\s+|[:=]\s*)?${price}\s+${identity.asset}\b`, 'giu');
  const values = [...text.matchAll(quantity)].map(match => {
    const raw = match[1]!;
    return positiveNumber.test(raw) ? Number(raw.replaceAll(',', '')) : NaN;
  });
  const value = values[0];
  if (value !== undefined && value > 0 && value <= 1e12 && values.every(item => item === value)
    && !/\b(?:contracts?|inverse|quanto|options?|or|ya)\b/iu.test(text)) return value;
}

function applyChanges(scenario: Scenario, changes: Prices) {
  for (const field of fields) {
    const revised = changes[field];
    if (revised) scenario.prices[field] = { value: revised.value, currency: revised.currency ?? scenario.prices[field]?.currency };
  }
}

function calculateScenario(scenario: Scenario, recalled: boolean) {
  const { prices, identity } = scenario;
  if (!complete(prices)) return { state: 'clarify', reason: 'inputs', missing: fields.filter(field => !prices[field]) } as const;
  const units = new Set(fields.map(field => prices[field].currency).filter(Boolean));
  if (units.size > 1) return { state: 'clarify', reason: 'currency' } as const;
  const { entry, stop, target } = prices;
  if (identity.side === 'short' && !(target.value < entry.value && entry.value < stop.value)
    || identity.side === 'long' && !(stop.value < entry.value && entry.value < target.value)) {
    return { state: 'clarify', reason: 'levels' } as const;
  }
  try {
    return { state: 'calculated', result: calculate('reward_risk', { entry: entry.value, stop: stop.value, target: target.value }),
      recalled, prices, identity, quantity: scenario.quantity, currency: [...units][0] } as const;
  } catch {
    return { state: 'clarify', reason: 'levels' } as const;
  }
}

const isRewardRiskRequest = (text: string) => question.test(text) && !advice.test(text) && !multiple.test(text);
type RewardRiskReply = (Extract<ReturnType<typeof calculateScenario>, { state: 'calculated' }> & { declared?: true }) | {
  state: 'clarify';
  reason: 'inputs' | 'scenario' | 'levels' | 'currency';
  missing?: readonly Field[];
  entryOptions?: readonly (number | undefined)[];
};
const isConditionalTarget = (text: string) => conditionalTarget.test(text) && change.test(text)
  && /\b(?:target|tp)\b|लक्ष्य/iu.test(text) && text.length < 125 && !/\b(?:entry|stop|sell|buy|hold|exit|leverage|price now)\b/iu.test(text);

export function isRewardRiskContinuation(text: string) {
  return (isRewardRiskRequest(text) && (reference.test(text) || change.test(text))
    || isConditionalTarget(text) && !advice.test(text) && !multiple.test(text))
    && !startsNewTopic.test(text) && !openPosition.test(text);
}

export function isRewardRiskSelection(text: string, previous?: string) {
  return Boolean(previous && isRewardRiskContinuation(previous) && entrySelection.test(text));
}

export function currentRewardRisk(text: string): RewardRiskReply | undefined {
  const declared = declaredExample.test(text);
  if ((!question.test(text) && !declared) || advice.test(text)) return;
  const current = readPrices(text);
  if (current.ambiguous) return { state: 'clarify', reason: 'inputs' } as const;
  if (!complete(current.prices)) return;
  const identity = identityOf(text);
  if (!identity) return { state: 'clarify', reason: 'scenario' };
  const calculated = calculateScenario({ ...current, identity, quantity: scenarioQuantity(text, identity) }, false);
  return declared && calculated.state === 'calculated' ? { ...calculated, declared: true } : calculated;
}

export async function recallRewardRisk(text: string, history: ChatMessage[],
  readHistory?: () => Promise<ChatMessage[]>): Promise<RewardRiskReply | undefined> {
  const previous = history.filter(message => message.role === 'user').at(-2)?.content;
  if (!isRewardRiskContinuation(text) && !isRewardRiskSelection(text, previous)) return;
  const scenarios: Scenario[] = [];
  const messages = await priorFinancialMessages(history, readHistory);
  let pending: { candidates: Scenario[]; changes: Prices } | undefined;
  const select = (content: string) => {
    if (!pending) return [];
    const raw = entrySelection.exec(content)?.[1];
    if (!raw || !positiveNumber.test(raw)) return [];
    const entry = Number(raw.replaceAll(',', ''));
    return pending.candidates.filter(scenario => !scenario.ambiguous && scenario.prices.entry?.value === entry);
  };
  for (const { content } of messages) {
    if (pending) {
      const [choice, ...others] = select(content);
      if (choice && !others.length) applyChanges(choice, pending.changes);
      pending = undefined;
      if (choice) continue;
    }
    if (advice.test(content) || multiple.test(content) || openPosition.test(content)) continue;
    const saved = readPrices(content);
    if (!Object.keys(saved.prices).length && !saved.ambiguous) continue;
    const historicalIdentity = identityOf(content);
    if (!historicalIdentity) continue;
    const revisesExample = change.test(content) && (reference.test(content) || question.test(content) || isConditionalTarget(content))
      && !startsNewTopic.test(content);
    if (example.test(content) && (!revisesExample || saved.prices.entry)
      || complete(saved.prices) && historicalIdentity.side && isRewardRiskRequest(content)) {
      scenarios.push({ ...saved, identity: historicalIdentity, quantity: scenarioQuantity(content, historicalIdentity) });
    } else if (revisesExample) {
      const candidates = scenarios.filter(scenario => matchesIdentity(scenario, historicalIdentity));
      if (candidates.length > 1 && !saved.ambiguous && isRewardRiskContinuation(content)) {
        pending = { candidates, changes: saved.prices };
        continue;
      }
      if (candidates.length !== 1 || saved.ambiguous) {
        for (const candidate of candidates) candidate.ambiguous = true;
        continue;
      }
      applyChanges(candidates[0]!, saved.prices);
    }
  }
  const current = readPrices(text);
  const identity = identityOf(text);
  if (current.ambiguous) return { state: 'clarify', reason: 'inputs' } as const;
  if (!identity) return { state: 'clarify', reason: 'scenario' } as const;
  if (pending && isRewardRiskSelection(text, previous)) {
    const [chosen, ...others] = select(text);
    if (!chosen || others.length) return { state: 'clarify', reason: 'scenario', entryOptions: pending.candidates.map(item => item.prices.entry?.value) } as const;
    applyChanges(chosen, pending.changes);
    return calculateScenario(chosen, true);
  }
  const requestedEntry = namedEntry.test(text) ? current.prices.entry : undefined;
  const candidates = scenarios.filter(scenario => matchesIdentity(scenario, identity)
    && (!requestedEntry || scenario.prices.entry?.value === requestedEntry.value
      && (!requestedEntry.currency || scenario.prices.entry.currency === requestedEntry.currency)));
  if (!candidates.length) return isRewardRiskRequest(text) ? { state: 'clarify', reason: 'inputs' } as const : undefined;
  if (candidates.length > 1 || candidates[0]!.ambiguous) return { state: 'clarify', reason: 'scenario', entryOptions: candidates.map(item => item.prices.entry?.value) } as const;
  const [scenario] = candidates;
  applyChanges(scenario!, current.prices);
  return calculateScenario(scenario!, true);
}

export function rewardRiskClarification(reason: 'inputs' | 'scenario' | 'levels' | 'currency', language: ReplyLanguage,
  missing?: readonly Field[], entryOptions?: readonly (number | undefined)[]) {
  if (reason === 'scenario' && entryOptions?.length === 2) {
    const [first, second] = entryOptions;
    if (first !== undefined && second !== undefined && first !== second) {
      const format = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumSignificantDigits: 15 });
      const a = format.format(first);
      const b = format.format(second);
      return language === 'hinglish' ? `Kaunsa example, ${a} entry wala ya ${b} entry wala?`
        : language === 'hi' ? `कौन सा उदाहरण, ${a} की एंट्री वाला या ${b} की एंट्री वाला?`
          : `Which example do you mean, the one with entry ${a} or ${b}?`;
    }
  }
  if (reason === 'inputs' && missing?.length === 1) {
    const field = missing[0]!;
    const hindi = { entry: 'एंट्री', stop: 'स्टॉप', target: 'लक्ष्य' };
    return language === 'hi' ? `इस उदाहरण में ${hindi[field]} क्या है?` : language === 'hinglish' ? `Is example mein ${field} kya hai?`
      : `What ${field} should I use for that example?`;
  }
  const copy = {
    inputs: ['What entry, stop and target should I use for this calculation?', 'Is calculation ke liye kaunsi entry, stop aur target use karun?', 'इस हिसाब के लिए कौन सी एंट्री, स्टॉप और लक्ष्य इस्तेमाल करूँ?'],
    scenario: ['Which example do you mean? Please identify it by asset and market type, or give its entry, stop and target.', 'Kaunsa example? Coin aur market type batao, ya entry, stop aur target likh do.', 'कौन सा उदाहरण? कॉइन और बाज़ार बताइए, या उसकी एंट्री, स्टॉप और लक्ष्य लिखिए।'],
    levels: ['Check the levels for this example. A long needs stop < entry < target, and a short needs target < entry < stop. All prices must be positive.', 'Example ke levels check karo. Long mein stop < entry < target aur short mein target < entry < stop. Teeno price positive hone chahiye.', 'इस उदाहरण के भाव जाँचें। लॉन्ग में स्टॉप < एंट्री < लक्ष्य और शॉर्ट में लक्ष्य < एंट्री < स्टॉप होना चाहिए। तीनों भाव शून्य से ऊपर होने चाहिए।'],
    currency: ['Please give the entry, stop and target in the same currency so I can compare the distances.', 'Entry, stop aur target ek hi currency mein batao, taaki distance compare kar sakun.', 'दूरी की तुलना करने के लिए एंट्री, स्टॉप और लक्ष्य एक ही मुद्रा में बताइए।'],
  };
  return copy[reason][language === 'hi' ? 2 : language === 'hinglish' ? 1 : 0]!;
}

const proposed = /\b(?:proposed|plan(?:ned|ning)?|thinking (?:about|of|to)|considering|not (?:yet )?(?:bought|entered|in)|haven['’]t (?:bought|entered)|buy nahi kiya|soch\w*|hypothetical|paper)\b|योजना|सोच रहा|नहीं खरीदा/iu;
const alreadyTraded = /\b(?:i (?:already )?(?:bought|entered|sold|closed|exited)|my open|still open|currently holding|buy kar liya|le liya|exit kiya|booked|filled at)\b|खरीद लिया/iu;
const targetLabel = /\b(?:targets?|take profit|tp[123]?)\b|लक्ष्य/iu;
const planFollowup = /\b(?:risk|profit|loss|lose|make|stop|sl|targets?|entry|exits?|half|rest|remaining|qty|quantity|size|split|gross|above|already (?:said|told|gave)|pehle bataya|upar|p&l|recalculate|actually|correction)\b|नुकसान|लक्ष्य|आधा|ऊपर/iu;
const equalSplit = /\b(?:half (?:sells? |sold )?(?:at |on )?(?:each|both|the first|first)|equal(?:ly)? (?:split|at|between)|split (?:it )?(?:equally|evenly)|50\s*[/:-]\s*50)\b|आधा आधा/iu;
const stopRemainder = /\b(?:second half|other half|rest|remainder|remaining|balance|last half)\b[^?!.]{0,42}\b(?:stop|sl)\b|बाकी.*स्टॉप/iu;
const quantityLabel = /\b(?:qty|quantity|size|units?)\s*(?:is|of|to|[:=])?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?![\w%]|[,.]\d)/iu;

export function proposedTradeReply(history: ChatMessage[], language: ReplyLanguage, formatRequest: ReplyFormat,
  variant: ReplyTemplateVariant): { text: string; verified: boolean; comparisonBlock?: ReplyBlock } | undefined {
  // Rebuild from user inputs only. A new plan, actual fill or unrelated turn ends the previous scenario.
  const turns = history.filter(m => m.role === 'user').map(m => m.content);
  const latest = turns.at(-1) ?? '';
  const start = turns.findLastIndex(t => proposed.test(t) && targetLabel.test(t) && /\b(?:entry|buy|sl|stop)\b|एंट्री/iu.test(t));
  if (start < 0 || /\b(?:why|explain|what is|how does|difference|guarantee|which|should i|news|today's price|live price|signal|new setup|chart|funding|indicator|liquidation|should i (?:buy|sell|enter)|buy karu)\b/iu.test(latest)) return;
  const inputs = turns.slice(start);
  const initial = inputs[0]!;
  const identity = identityOf(initial);
  if (!identity || !identity.asset && !identity.market || (identity.market ?? 'spot') !== 'spot' || identity.side === 'short'
    || inputs.some(t => alreadyTraded.test(t) || /\b(?:margin|leverag\w*|futures?|options?|contracts?|inverse)\b/iu.test(t))
    || inputs.slice(1).some(t => startsNewTopic.test(t) || !planFollowup.test(t) && !/\d\s*(?:btc|eth|sol)\b/iu.test(t))) return;
  const copy = (en: string, roman: string, hi: string) => language === 'hi' ? hi : language === 'hinglish' ? roman : en;
  const assetLabel = identity.asset ?? copy('unit', 'unit', 'इकाई');
  const clarify = (text: string) => ({ text, verified: false });
  const levels = () => clarify(copy('What are the entry, stop and targets for one proposed spot trade?',
    'Ek spot plan ke liye entry, stop aur targets alag se bata sakte hain?', 'एक स्पॉट योजना की एंट्री, स्टॉप और लक्ष्य क्या हैं?'));
  const size = () => clarify(copy(identity.asset ? `What quantity of ${identity.asset} should I use?` : 'What position quantity should I use?',
    `${identity.asset ? identity.asset + ' ki' : 'Position ki'} kitni quantity maanun?`,
    `${identity.asset ? identity.asset + ' की' : 'पोज़िशन की'} कितनी मात्रा मानूँ?`));
  const split = () => clarify(copy('What fraction of the position exits at each target?',
    'Har target par kitna hissa nikalna hai?', 'हर लक्ष्य पर कितना हिस्सा निकलता है?'));
  const units = new Set<string>();
  let entry: number | undefined, stop: number | undefined, originalStop: number | undefined;
  let targets: number[] = [];
  let quantity: number | undefined, firstPct: number | undefined;
  const valid = (n: number) => n >= 1e-8 && n <= 1e12;
  for (const raw of inputs) {
    const next = identityOf(raw);
    if (!next || next.asset && next.asset !== identity.asset || next.side === 'short') return levels();
    if (/\b(?:not|nahi|no longer) (?:my |a |the )?(?:plan|entry|stop|target|size|spot)\b/iu.test(raw)) return levels();
    const t = raw.replace(/(?<![\w.,])(\d+(?:\.\d+)?)\s*k\b/giu, (_, n) => String(Number(n) * 1000))
      .replace(/\b(?:buy|buying)\s+(?:at|@)\s*/iu, 'entry ')
      .replace(/\btargets\b/iu, 'target')
      .replace(/\btp1\s*[:=]?\s*/iu, 'target ')
      .replace(/(?:,?\s*(?:and|aur)?\s*)\btp[23]\s*[:=]?\s*/giu, ' and ');
    for (const m of t.matchAll(/[$₹]|\b(?:USD[TC]?|INR|EUR|GBP)\b/giu)) units.add(normalizeCurrency(m[0])!);
    if (/\b[a-z]+usdt\b/iu.test(t)) units.add('USDT');
    if (units.size > 1) return clarify(copy('Which single quote currency applies to all the prices?',
      'Saare prices kis ek currency mein hain?', 'सभी भाव किस एक मुद्रा में हैं?'));
    const read = readPrices(t);
    for (const price of Object.values(read.prices)) if (price.currency) units.add(price.currency);
    if (units.size > 1) return levels();
    if (read.ambiguous || /\b(?:or|ya|not|nahi)\s*[$₹]?\s*\d/iu.test(t)) return levels();
    if (read.prices.entry) entry = read.prices.entry.value;
    if (read.prices.stop) {
      stop = read.prices.stop.value;
      originalStop ??= stop;
    }
    if (read.prices.target) {
      const suffix = t.slice(t.search(targetLabel));
      const more = [...suffix.matchAll(/(?:,\s+|\s+(?:and|aur|और|&|\/)\s+)(?:[$₹]\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)(?![\w%]|[.,]\d)/giu)];
      if (more.some(m => !positiveNumber.test(m[1]!)) || /\d\s+(?:to|or|ya)\s+\d|\d\s*[-–]\s*\d/iu.test(suffix)) return levels();
      targets = [read.prices.target.value, ...more.map(m => Number(m[1]!.replaceAll(',', '')))];
      if (targets.length > 3 || new Set(targets).size !== targets.length || /\d\s*\/\s*\d/u.test(suffix)) return levels();
    } else if (targetLabel.test(t) && /(?:target|tp)\s*[:=]?\s*[$₹]?\d/iu.test(t)) return levels();
    const assetAmounts = identity.asset ? [...t.matchAll(new RegExp('(?<![\\w.,])([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))\\s*' + identity.asset + '\\b', 'giu'))] : [];
    const quantities = [...t.matchAll(new RegExp(quantityLabel, 'giu'))];
    if (quantities.length > 1 || /\b(?:size|qty|quantity)\s*(?:is|of|to|[:=])?\s*[\d.]+\s*(?:%|usd[tc]?|inr|eur|gbp)\b/iu.test(t)) return size();
    const amount = quantities[0]?.[1] ?? assetAmounts[0]?.[1];
    if (amount !== undefined) {
      quantity = Number(amount);
      if (!valid(quantity) || assetAmounts.some(m => Number(m[1]) !== quantity)) return size();
    } else if (/\b(?:quantity|size|qty)\s*(?:is|:|=|to|of)?\s*[+-]?\d/iu.test(t)) return size();
    const shares = [...t.matchAll(/(\d+(?:\.\d+)?)\s*%/gu)].map(m => Number(m[1]));
    const weights = /\b(\d+)\s*\/\s*(\d+)\b/u.exec(t);
    if (weights && /split|targets?|exit/iu.test(t)) {
      if (Number(weights[1]) + Number(weights[2]) !== 100 || Number(weights[1]) <= 0 || Number(weights[2]) <= 0) return split();
      firstPct = Number(weights[1]);
    } else if (equalSplit.test(t)) {
      if (shares.some(n => n !== 50)) return split();
      firstPct = 50;
    } else if (shares.length && /\b(?:split|at (?:the )?first|first target)\b/iu.test(t)) {
      if (shares.length > 2 || shares.length === 2 && shares[0]! + shares[1]! !== 100 || !shares[0] || shares[0] >= 100) return split();
      firstPct = shares[0];
    } else if (shares.length || /\b(?:split|partial|half)\b/iu.test(t) && !stopRemainder.test(t)) return split();
    if (/\b(?:net|after fees|including fees|fee rate|slippage of)\b/iu.test(t)) return clarify(copy(
      'This plan calculation supports gross fills only. Would you like the before-fee amounts?', 'Is plan mein sirf gross fills verify kar sakta hoon. Fee se pehle ka hisaab chahiye?', 'इस योजना में केवल सकल नतीजे जाँच सकता हूँ। शुल्क से पहले का हिसाब चाहिए?'));
  }
  if (!entry || !stop || !targets.length || ![entry, stop, ...targets].every(valid)
    || stop >= entry || targets.some(n => n <= entry)) return levels();
  const format = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumSignificantDigits: 10 });
  const unit = [...units][0] ?? copy('price units', 'price units', 'मूल्य इकाई');
  const fmt = (n: number) => format.format(n);
  const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n);
  const money = (n: number) => signed(n) + ' ' + unit;
  const quotedColumn = (label: string) => `${label} (${unit})`;
  const verified = (text: string, comparisonBlock?: ReplyBlock) => ({ text, verified: true, comparisonBlock });
  const levelLabel = (index: number) => index === 0 ? copy('Stop', 'Stop', 'स्टॉप') : copy('Target', 'Target', 'लक्ष्य') + ' ' + index;
  const comparison = (columns: string[], rows: string[][]): ReplyBlock => ({
    kind: 'comparison', title: copy('Proposed spot trade', 'Spot plan ka comparison', 'प्रस्तावित स्पॉट ट्रेड'),
    columns: [copy('Level', 'Level', 'स्तर'), quotedColumn(copy('Price', 'Price', 'भाव')), ...columns], rows,
  });
  const showComparison = variant === 'dynamic' && formatRequest === 'comparison';
  if (!quantity) {
    if (firstPct || stopRemainder.test(latest) || /\b(?:how much|how many|amount|profit|lose|gross|kitna)\b/iu.test(latest)) return size();
    const rewards = targets.map(target => fmt(calculate('reward_risk', { entry, stop, target }).values[2]!.value) + 'R');
    const ratios = rewards.join(' / ');
    const risk = fmt(entry - stop);
    if (showComparison && targets.length > 1) {
      const prices = [stop, ...targets];
      const rows = prices.map((price, index) => [
        levelLabel(index), fmt(price), signed(price - entry) + ' · ' + (index ? rewards[index - 1]! : '-1R'),
      ]);
      return verified(copy(
        'Each row assumes a full fill at that level, before fees and slippage.',
        'Har row mein us level par poori quantity fill maani hai, fees aur slippage se pehle.',
        'हर पंक्ति में उस भाव पर पूरी मात्रा का फ़िल माना गया है। शुल्क और स्लिपेज शामिल नहीं हैं।'),
      comparison([quotedColumn(copy('Move per ' + assetLabel, 'Har ' + assetLabel + ' par move', 'प्रति ' + assetLabel + ' बदलाव'))], rows));
    }
    if (formatRequest === 'comparison' && targets.length > 1) {
      const exits = targets.map((price, index) => `${fmt(price)} (${money(price - entry)}, ${rewards[index]})`).join(', ');
      return verified(copy(
        `Assuming full fills before fees and slippage, the stop at ${fmt(stop)} is −${risk} per ${assetLabel} (−1R). The separate targets are ${exits}.`,
        `Fees aur slippage se pehle poori quantity fill maan kar, ${fmt(stop)} ka stop har ${assetLabel} par −${risk} (−1R) hai. Alag targets hain ${exits}.`,
        `शुल्क और स्लिपेज से पहले पूरी मात्रा भरने पर ${fmt(stop)} का स्टॉप प्रति ${assetLabel} −${risk} (−1R) है। अलग-अलग लक्ष्य हैं ${exits}।`));
    }
    if (formatRequest === 'one_line' || formatRequest === 'number_only' || formatRequest === 'brief') {
      return verified(copy(
        `The stop is ${risk} below entry and the separate targets offer ${ratios} before costs.`,
        `Stop entry se ${risk} neeche hai aur alag targets ${ratios} dete hain, costs se pehle.`,
        `स्टॉप एंट्री से ${risk} नीचे है और अलग-अलग लक्ष्य खर्च से पहले ${ratios} देते हैं।`));
    }
    if (targets.length === 1) {
      const upside = fmt(targets[0]! - entry);
      return verified(copy(
        `At your entry, a fill at the stop would lose ${risk} ${unit} per unit. A fill at the target would gain ${upside} ${unit} per unit. That’s ${ratios} of modeled reward for 1R of planned risk, before fees or slippage. The actual fill can differ from the stated price.`,
        `Is entry se stop par fill ho toh har unit par ${risk} ${unit} ka loss hoga. Target par fill ho toh har unit par ${upside} ${unit} ka profit. Yaani 1R planned risk ke liye ${ratios} modeled reward, fees aur slippage se pehle. Actual fill in prices se alag ho sakta hai.`,
        `अगर स्टॉप पर फ़िल हो तो प्रति इकाई ${risk} ${unit} का नुकसान होगा। लक्ष्य पर फ़िल हो तो प्रति इकाई ${upside} ${unit} का लाभ होगा। यानी तय 1R जोखिम के मुकाबले ${ratios} संभावित लाभ, शुल्क और स्लिपेज से पहले। असली फ़िल का भाव इन भावों से अलग हो सकता है।`));
    }
    return verified(copy(
      'On your proposed spot plan, the stop is ' + risk + ' below entry. The targets offer ' + ratios + ' before costs. What would invalidate the idea at ' + fmt(stop) + '?',
      'Entry se stop tak ' + risk + ' ka gap hai. Is risk ke muqable targets ka reward ' + ratios + ' hai, fees aur slippage se pehle. Aapne ' + fmt(stop) + ' ko stop kyun chuna?',
      'इस स्पॉट योजना में एंट्री से स्टॉप की दूरी ' + risk + ' है। खर्च से पहले लक्ष्य ' + ratios + ' हैं। ' + fmt(stop) + ' पर आपकी धारणा क्यों बदलेगी?'));
  }
  const gross = (exit: number, qty: number) => calculate('fee_pnl', { entry, exit, quantity: qty, side: 'long', feePct: 0 }).values[0]!.value;
  const atStop = stopRemainder.test(latest);
  if (atStop && !firstPct) return split();
  if (firstPct && !/\b(?:whole|full|entire|separately|all at each)\b/iu.test(latest)) {
    if (targets.length !== 2) return split();
    const finalExit = atStop ? /original/iu.test(latest) ? originalStop! : stop : targets[1]!;
    const result = calculate('partial_exit', { entry, quantity, firstExit: targets[0]!, firstPct, finalExit, side: 'long', feePct: 0 });
    const a = result.values[0]!.value, b = result.values[1]!.value;
    if (!valid(a) || !valid(b)) return size();
    const total = result.values[5]!.value;
    if (formatRequest === 'number_only') return verified(fmt(total) + ' ' + unit);
    if (formatRequest === 'one_line' || formatRequest === 'brief' || variant === 'plain') return verified(copy(
      `Gross ${money(total)}: ${money(gross(targets[0]!, a))} at ${fmt(targets[0]!)} and ${money(gross(finalExit, b))} at ${fmt(finalExit)}.`,
      `Gross ${money(total)}: ${fmt(targets[0]!)} par ${money(gross(targets[0]!, a))} aur ${fmt(finalExit)} par ${money(gross(finalExit, b))}.`,
      `कुल सकल ${money(total)}: ${fmt(targets[0]!)} पर ${money(gross(targets[0]!, a))} और ${fmt(finalExit)} पर ${money(gross(finalExit, b))}।`));
    return verified(fmt(a) + ' ' + assetLabel + ' @ ' + fmt(targets[0]!) + ' → ' + money(gross(targets[0]!, a))
      + '\n\n' + fmt(b) + ' ' + assetLabel + ' @ ' + fmt(finalExit) + ' → ' + money(gross(finalExit, b))
      + '\n\n**' + copy('Gross total', 'Gross total', 'कुल सकल परिणाम') + ' ' + money(total) + '**');
  }
  const label = copy('Assuming a full fill at each price separately, before costs', 'Har price par alag se poori quantity fill ho, costs se pehle', 'हर भाव पर अलग से पूरी मात्रा भरे तो खर्च से पहले');
  const heading = label + ' (' + fmt(quantity) + ' ' + assetLabel + ')';
  const rows = [stop, ...targets].map((price, index) => [levelLabel(index), fmt(price), gross(price, quantity)] as const);
  if (showComparison && targets.length > 1) {
    const cells = rows.map(([level, price, pnl]) => [level, price, signed(pnl)]);
    return verified(heading + '.', comparison([quotedColumn(copy('Gross P&L', 'Gross P&L', 'सकल लाभ या हानि'))], cells));
  }
  if (formatRequest === 'one_line' || formatRequest === 'brief' || formatRequest === 'number_only' || variant === 'plain') {
    return verified(heading + ': ' + rows.map(([level, , pnl]) => level + ' ' + money(pnl)).join(', ') + '.');
  }
  return verified(heading + '\n\n' + rows.map(([level, price, pnl]) => level + ' @ ' + price + ' → **' + money(pnl) + '**').join('\n\n'));
}
