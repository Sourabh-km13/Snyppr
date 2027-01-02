import { accountDataRequest, languageOf, retiredFeatureRequest, startsNewTopic, tradeBoundary, type ChatMessage, type ReplyLanguage } from './copilot-conversation.ts';
import { financialStatementKind, userFinancialMessages } from './copilot-financial-evidence.ts';
import { mentionsMarketIdentity, requestedMarket, type MarketRequest, type SpotQuote } from './copilot-market.ts';
import type { ReplyBlock } from './copilot-reply.ts';
import { formatMarketPrice, formatPriceMove, readableDigits } from './copilot-format.ts';
import { shortContinuation } from './copilot-turn-routing.ts';

type SpotPositionInput = { entry: number; reference?: number };

const numberText = String.raw`([+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d+)(?:\.\d{1,8})?)\b(?![.,]\d|\s*%)`;
const quoteSuffix = String.raw`(?:\s*(USDT|USD|dollars?)\b|\s*\$)?`;
const entryBefore = new RegExp(String.raw`\b(?:entry(?:\s+price)?\s*(?:(?:at|is|was|of|li(?:ya)?(?:\s+at)?)\s+|[:=]\s*)?|(?:bought|entered|opened|buy|shorted|sold)\b[^!?\n]{0,44}?\bat\s+)\$?\s*${numberText}${quoteSuffix}`, 'giu');
const entryAfter = new RegExp(String.raw`(?<![\w,.\-+])\$?\s*${numberText}${quoteSuffix}\s*(?:pe|par|mein|me)\s+(?:entry|liya|li|le liya|kharida)\b`, 'giu');
const referencePrice = new RegExp(String.raw`\b(?:binance\s+(?:spot\s+)?(?:quote|price)|(?:latest|current|spot|reference)\s+(?:quote|price)|price\s+(?:now|abhi)|abhi)\s*(?:(?:is|was|at|of)\s+|[:=]\s*)?${numberText}`, 'giu');
const incompatibleMarket = /[$₹€£]|\b(?:perps?|perpetuals?|futures?|options?|margin|short|inr|usd|usdc|eur|gbp|rupees?|dollars?|bybit|okx|coinbase|kraken)\b/iu;
const positionCue = /\b(?:my|mera|meri|i have)\b[^!?\n]{0,70}\b(?:long|short|position|trade|(?<![-‑])entry)\b|\b(?:i(?:'m| am) (?:long|short)|i (?:bought|entered|opened|shorted)|(?:trade|position|long|short)\s+(?:is open|chal\w*|ch(l|al)\s*r\w*))\b|\bmaine\b[^!?\n]{0,85}\b(?:pe|par|se)\s+(?:liya|li|kharida)\b|\bmaine\b[^!?\n]{0,60}\b(?:long|short)\b[^!?\n]{0,40}\b(?:liya|li|kiya|kara|ki|lagaya|hai|h)\b|(?<![\w,.\-+])\$?\s*\d[\d,.]*\s*(?:USDT|USD|dollars?|\$)?\s+(?:se|pe|par)\s+(?:long|short)\s+(?:liya|li|kiya|kara|ki|lagaya)(?:\s+(?:hai|h|tha|thi))?\b/iu;
const closedCue = /\b(?:i\s+(?:(?:already|just)\s+)?(?:closed|exited|got stopped out)|(?:position|trade)\s+(?:was\s+)?(?:closed|exited)|(?:sl|stop)\s+(?:got\s+)?hit|booked (?:a |my )?profit|(?:profit|gain)\s+(?:nikal\s+liya|le\s+liya|book\w*\s+kar\s+liya)|(?:book|exit|close)\s+(?:kar\s+di(?:ya|a)|kiya\s+tha))\b/iu;
const reportedSale = /\bi\s+sold\b[^.!?]{0,40}\b(?:for|at)\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent)\s+(?:profit|gain)\b/iu;
const reportedBookedPercent = /\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:(?:profit\s+)?(?:nikala|nikaala|nikal liya|nikaal liya)|(?:profit|gain)\s+book\s+kiya)\b/iu;
const followupCue = /^(?:\s|[,!])*(?:bhai\s+)?(?:ab kya karu|what (?:now|should i do now)|and now|same (?:trade|position)|yes\b|haan\b|actually\b|correction\b|nahi\b|(?:(?:answer|explain|continue)\s+in|switch\s+to)\s+(?:English|Hindi|Hinglish))|\b(?:\d+(?:\.\d+)?\s*[x×](?!\w)|(?:futures|spot)\s+(?:(?:trade|position)\s+|me(?:in)?\s+)?hai)\b/iu;
const futuresCue = /\b(?:futures?|perps?|perpetuals?)\b/iu;
const unsupportedVenue = /\b(?:options?|inverse|coin[- ]?m(?:argined)?|quanto|delivery|bybit|okx|coinbase|kraken|kucoin|bitget)\b|\b[a-z0-9]{2,12}\s*[/:-]\s*(?:USDC|USD|INR|EUR|GBP|BTC|ETH)(?!\w)/iu;
const entryFrom = new RegExp(String.raw`(?<![\w,.\-+])\$?\s*${numberText}${quoteSuffix}\s+se\s+(?:long|short|liya|li|le liya|kharida|entry)\b`, 'giu');
const trailingEntry = new RegExp(String.raw`\b(?:long|short|trade|position)\s+(?:is\s+open|ch(?:al|l)\s+r(?:aha|ha)(?:\s+hai)?)\s+\$?\s*${numberText}${quoteSuffix}\s+se\b`, 'giu');
const entryCorrection = new RegExp(String.raw`\bentry(?:\s+price)?\s+\$?\s*${numberText}${quoteSuffix}\s+(?:nahi|nahin|not)\s+\$?\s*${numberText}${quoteSuffix}`, 'iu');
const compactEntry = new RegExp(String.raw`^\s*([a-z0-9]{2,14})\s+(long|short)\s+(?:at|@)\s*\$?\s*${numberText}${quoteSuffix}[.!\s]*$`, 'iu');
const hypotheticalPosition = /\b(?:what if|suppose|hypothetical|if i|imagine|agar|karne se kya|karu|karun)\b/iu;
const practicePosition = /\b(?:paper|practice|sample|hypothetical)\s+(?:trade|position)\b/iu;
const contractUnits = /\b(?:contract units|\d[\d,.]*\s+contracts?|(?:they(?:['’]re| are)|those are|units?\s+(?:are|mean))\s+contracts?)\b/iu;
const lotPattern = new RegExp(String.raw`(?<![\w,.])${numberText}\s+(?:lots?|contracts?)\b`, 'iu');
const managementRequest = /\b(?:hold(?:ing)?|exit|close|manage|reduce|book(?:ing)?(?:\s+(?:my\s+)?profit)?|what (?:should i|now)|kar[nu]a?\s+chahiye|kya\s+kar[uo]|scale out|buy back)\b/i;
const positionContextRequest = /\b(?:market\s+(?:dekh\w*|check)|(?:look at|check) the market|kis situation mein)\b[^!?\n]{0,80}\b(?:my|mera|meri|existing)\b[^!?\n]{0,35}\b(?:trade|position)\b|\b(?:my|mera|meri|existing)\b[^!?\n]{0,35}\b(?:trade|position)\b[^!?\n]{0,55}\b(?:kis situation|look(?:ing)? now|doing now|market)\b/iu;
const profitRequest = /\b(?:profit|loss|p\s*&\s*l|pnl|return)\b[^!?\n]{0,40}\b(?:calc\w*|kitn[aei]|in (?:inr|usd|usdt)|after fees)|\b(?:calc\w*|how much|kitn[aei]|net|gross|estimate)\b[^!?\n]{0,42}\b(?:profit|loss|p\s*&\s*l|pnl|returns?)\b|\b(?:what(?:['’]s| (?:is|was))|show(?: me)?)\s+(?:my|the)\s+(?:estimated\s+|unrealized\s+)?(?:profit|loss|p\s*&\s*l|pnl|return)\b/iu;
const referenceFollowup = /\b(?:you (?:already )?know|you have (?:it|the details)|give me (?:the )?details|khud (?:calculate|nikal)|iska (?:answer|result)|just calculate|use (?:it|that|what i gave))\b/iu;
const earlierPosition = /\b(?:that|same|earlier|previous|prior|pichhl?[aei]|us)\b[^!?\n]{0,35}\b(?:position|trade|long|short)\b/iu;
const confirmsOpenPosition = /\b(?:i (?:opened|entered|bought|shorted|am (?:still )?(?:long|short))|i['’]m (?:still )?(?:long|short)|(?:position|trade|short|long)\s+(?:is (?:still )?open|ch(?:al|l)\s*r(?:aha|ha|ahi)))\b/iu;
export const asksForPositionManagement = (text: string) => managementRequest.test(text);
export const asksForPositionProfit = (text: string) => profitRequest.test(text);
export const asksForPendingPosition = (text: string) => referenceFollowup.test(text);
export const updatesPosition = (text: string) => isFollowup(text) &&
  (instrumentCue.test(text) || reportedHoldingsSale(text) || reportsUnitQuantity(text) || contractUnits.test(text) || /\b(?:entry|quantity|qty|units|fees?|commission|flat|fx|rate|leverage|stop[- ]?loss)\b/i.test(text)
   || /\b\d+(?:\.\d+)?\s*[x×](?!\w)/iu.test(text));
const soldHoldings = /\b(?:sold|bech\w*)\b[^!?\n]{0,45}\b(?:my|own|holdings|wallet)|\b(?:own|my|apn[aei]|wallet|holdings)\b[^!?\n]{0,45}\b(?:sold|bech\w*)\b/iu;
const reportedHoldingsStatement = /\bi (?:already )?sold my (?:[a-z0-9-]+\s+)?holdings\b/giu;
const instrumentCue = /\b(?:spot|cash|margin|futures?|perps?|perpetuals?|borrow(?:ed|ing)?)\b/iu;
const negativeInstrument = /\b(?:not|no|nahi|nahin)\s+(?:a\s+)?(?:spot|margin|futures?|perps?)\b|\b(?:spot|margin|futures?|perps?)\s+(?:nahi|nahin)\b/giu;
const lookbackMs = 2 * 60 * 60_000;
export const asksWhetherMoveIncludesFees = /^(?:does|did)\s+(?:that|the|this)\s+(?:difference|price (?:move|change)|move|change)\s+(?:include|account for)\s+(?:my\s+|the\s+)?(?:fees|trading costs)[.!?\s]*$/i;

export function positionQuestion(text: string) {
  if (/\b(?:close|book|bech|exit|sell|scale out)\b/i.test(text) && /\b(?:half|aadha|aadhi|partial|quantity|hissa)\b|\d\s*%/i.test(text)) return 'partial';
  if (/\b(?:revers(?:e|al|es)|palat)\b/i.test(text) && /\b(?:what if|agar|kya|market)\b/i.test(text)) return 'reversal';
  if (/\bhold(?:ing)?\b/i.test(text) && /\b(?:risk|agar|what if|kya)\b/i.test(text)) return 'hold';
  return undefined;
}

export function leverageClarification(text: string, language: ReplyLanguage) {
  if (!/^\s*(?:(?:it(?:'s| is)|this (?:trade|position) is)\s+)?(?:futures|perps?|perpetuals?)\s+(?:(?:me(?:in)?\s+hai|at|with)\s+)?\d+(?:\.\d+)?\s*[x×](?:\s+leverage)?[.!\s]*$/iu.test(text)) return null;
  if (language === 'hi') return 'लीवरेज का अनुपात पोज़िशन की कुल वैल्यू और शुरुआती मार्जिन के बीच है। कुल वैल्यू के लिए फ़िल प्राइस और कॉन्ट्रैक्ट की मात्रा चाहिए। लिक्विडेशन एक्सचेंज के मार्जिन नियमों और आपके खाते पर भी निर्भर है।';
  if (language === 'hinglish') return 'Leverage se aap kam margin par badi position rakh sakte hain. Position ki poori value nikalne ke liye contract quantity aur jis price par buy ya sell hua, dono chahiye. Trade kab apne aap band ho sakta hai, woh aapke account aur exchange ke rules par bhi depend karta hai.';
  return 'Leverage relates the total position value to the initial margin. To work out the position value, you need the fill price and contract quantity. Liquidation also depends on the exchange’s margin rules and your account details.';
}

const isFollowup = (text: string) => followupCue.test(text.replace(/^please\s+/i, '')) || asksWhetherMoveIncludesFees.test(text) || shortContinuation.test(text.trim())
  || Boolean(positionQuestion(text)) || referenceFollowup.test(text) || profitRequest.test(text) || instrumentCue.test(text)
  || reportedHoldingsSale(text) || reportsUnitQuantity(text) || contractUnits.test(text)
  || managementRequest.test(text) || positionContextRequest.test(text) || /\b(?:entry|quantity|qty|size|units|fees?|commission|flat|fx|rate|leverage|stop[- ]?loss)\b/i.test(text)
  || /\b(?:price|quote)\b/i.test(text) && mentionsMarketIdentity(text);

export function reportedTradeClosed(text: string) {
  return (closedCue.test(text) || reportedSale.test(text) || reportedBookedPercent.test(text) || /\bi (?:sold|covered)\b[^!?\n]{0,75}\bat\s+\$?\d/iu.test(text))
    && !hypotheticalPosition.test(text) && !/\b(?:example|how (?:is|are|should|would|could)|should i)\b/i.test(text);
}

export type ReportedPosition = {
  market: 'spot' | 'margin' | 'futures' | 'unspecified';
  direction?: 'long' | 'short';
  entry?: number;
  entryCurrency?: 'USD' | 'USDT';
  quantity?: number;
  lots?: number;
  quantityInContracts?: boolean;
  margin?: number;
  marginCurrency?: 'USD' | 'USDT' | 'INR';
  leverage?: number;
  fee?: { amount: number; currency?: 'USD' | 'USDT' | 'INR'; basis: 'total' | 'per_side' | 'unspecified' };
  currency?: 'USD' | 'USDT' | 'INR';
  fx?: number;
  stop?: number;
  stopCurrency?: string;
  exitRule?: string;
  pair: MarketRequest | null;
  continued: boolean;
  status: 'reported_open' | 'spot_sale';
  incompatible: boolean;
  pendingCalculation: boolean;
  language: ReplyLanguage;
};

export function positionPriceComparison(position: ReportedPosition, quote: SpotQuote | null, language: ReplyLanguage): ReplyBlock | null {
  if (position.market !== 'spot' || position.direction === 'short' || !position.entry || !quote) return null;
  const title = language === 'hi' ? 'आपकी एंट्री और बाज़ार भाव' : language === 'hinglish' ? 'Aapki entry aur market price' : 'Your entry and the market price';
  return { kind: 'price_comparison', title, currency: 'USDT', entry: position.entry,
    reference: quote.price, asOf: quote.asOf, source: 'Spot market', language: language === 'other' ? 'en' : language };
}

export function positionScenario(question: NonNullable<ReturnType<typeof positionQuestion>>, position: ReportedPosition,
  text: string, language: ReplyLanguage): { text: string; blocks: ReplyBlock[] } {
  const roman = language === 'hinglish';
  const hindi = language === 'hi';
  const futures = position.market === 'futures';
  const note = hindi ? 'शैक्षिक चर्चा।' : roman ? 'Yeh educational scenario hai.' : 'Educational scenario.';
  if (question === 'partial') {
    const percent = /\b(\d{1,3}(?:\.\d+)?)\s*%/.exec(text)?.[1];
    const half = /\b(?:half|aadha|aadhi)\b/i.test(text);
    const share = percent === undefined ? (half ? 50 : null) : Number(percent);
    const copy = hindi ? 'आंशिक एग्ज़िट पर बंद हुई मात्रा का नतीजा फ़िल प्राइस और फीस पर निर्भर करता है। बाकी मात्रा पर कीमत का असर जारी रहता है।'
      : roman ? 'Jitna hissa bechoge, uska profit ya loss bechne ke price aur fees par depend karega. Bacha hua hissa price ke saath upar ya neeche ja sakta hai.'
        : 'A partial exit realizes the result on the units that fill, after costs. The remaining units still move with the market.';
    if (share === null || share < 0 || share > 100) return { text: `${copy}\n\n${note}`, blocks: [] };
    const amount = new Intl.NumberFormat(roman || hindi ? 'en-IN' : 'en-US', { maximumFractionDigits: 2 });
    return { text: `${copy}\n\n${note}`, blocks: [{ kind: 'sequence', purpose: 'exposure', title: hindi ? 'आंशिक एग्ज़िट के बाद' : roman ? 'Kitna becha, kitna bacha' : 'How much stays open', items: [
      { label: hindi ? 'बंद मात्रा' : roman ? 'Becha hua hissa' : 'Sold', value: amount.format(share) + '%',
        detail: hindi ? 'नतीजा वास्तविक फ़िल और शुल्क पर निर्भर है।' : roman ? 'Is hisse ka result bechne ke price aur fees se pata chalega.' : 'The actual fill and trading costs determine the result on this share.' },
      { label: hindi ? 'बाकी मात्रा' : roman ? 'Bacha hua hissa' : 'Still open', value: amount.format(100 - share) + '%',
        detail: hindi ? 'बाकी मात्रा पर बाज़ार का असर रहता है।' : roman ? 'Yeh hissa abhi bhi price ke saath badlega.' : 'The remaining quantity continues to move with the market.' },
    ] }] };
  }
  const copy = question === 'hold'
    ? hindi ? 'पोज़िशन खुली रहने पर पूरा बचा एक्सपोज़र कीमत की चाल के साथ बदलता है।'
      : roman ? 'Hold karoge toh jo hissa abhi khula hai, uska profit ya loss price ke saath badalta rahega.' : 'Holding keeps the remaining exposure open to both price moves.'
    : hindi ? 'पहले देखें कि यह सामान्य उतार-चढ़ाव है या जिस वजह से आपने ट्रेड लिया था वह बदल गई है।'
      : roman ? 'Price ulta chale toh dekho kya sirf thoda upar-neeche hua, ya jis wajah se trade liya tha woh badal gayi.'
        : 'On a reversal, compare what changed with the premise that justified the position. A pullback and a broken premise call for different reviews.';
  const risk = futures
    ? hindi ? 'फ़ंडिंग, मार्क प्राइस, फ़िल और एक्सचेंज के मार्जिन नियम नतीजे को बदल सकते हैं।'
      : roman ? 'Futures mein fees, funding aur account mein laga paisa bhi result par asar daalte hain. Public price se exact profit, loss ya trade kab band hoga, pata nahi chalta.'
        : 'For futures, funding, mark price, fills and venue margin rules affect the result. A public quote cannot establish your liquidation price or P&L.'
    : hindi ? 'किसी तय भाव पर ऑर्डर भरने की गारंटी नहीं है।' : roman ? 'Price tez badle toh order aapke soche hue price se alag lag sakta hai.'
      : 'A fast move can fill an exit at a different price than expected.';
  return { text: `${copy} ${risk}\n\n${note}`, blocks: [] };
}

function uniqueValue(values: number[], min = 1e-8, max = 1e12) {
  const [value] = values;
  return values.length === 1 && value !== undefined && value >= min && value <= max ? value : undefined;
}

function positionPair(text: string) {
  return requestedMarket([{ role: 'user', content: text.replace(/\b(?:futures?|perps?|perpetuals?|options?)\b/gi, ' ') }]);
}

function reportsUnitQuantity(text: string) {
  const match = /^\s*[\d,.]+\s+([a-z][a-z0-9]{1,15})[.!\s]*$/i.exec(text);
  return Boolean(match && positionPair(match[1]!));
}

const quantityPattern = new RegExp(String.raw`\b(?:quantity|qty|size|units|coins)\s*(?:(?:is|was|of|hai|h)\s+|[:=]\s*)?${numberText}`, 'iu');
const feeBefore = new RegExp(String.raw`\b(?:fees?|commission|flat(?:\s+(?:fees?|commission))?)\s*(?:(?:is|are|was|of|hai|h)\s+|[:=]\s*)?([\$₹])?\s*${numberText}(?:\s*(USD|USDT|INR|dollars?)\b|\s*([\$₹]))?`, 'iu');
const feeAfter = new RegExp(String.raw`(?<![\w,.])([\$₹])?\s*${numberText}(?:\s*(USD|USDT|INR|dollars?)\b|\s*([\$₹]))?\s+(?:flat\s+)?(?:fees?|commission)\b`, 'iu');
const conversionRate = new RegExp(String.raw`\b(?:USD\s*(?:to|/|=)\s*INR|(?:exchange|conversion|fx|USD)\s+rate|rate)\s*(?:is\s+|of\s+|[:=]\s*)?₹?\s*${numberText}|\b${numberText}\s*(?:₹|INR|rupees?)?\s*(?:(?:per|to (?:the )?)\s*(?:USD|dollar)|(?:h|hai|is)\s+(?:(?:aaj\s+ka|today's)\s+)?rate)\b`, 'iu');
const stopLevel = String.raw`([$₹€£])?\s*${numberText}(?:\s*(USDT|USD|USDC|INR|EUR|GBP|rupees?|dollars?)\b)?`;
const stopPattern = new RegExp(String.raw`\b(?:stop(?:[- ]?loss)?|sl)\s*(?:(?:at|is|was|of)\s+|[:=]\s*)?${stopLevel}`, 'iu');
const scopedStopCorrection = new RegExp(String.raw`\b(?:stop(?:[- ]?loss)?|sl)\s+(?:on|for)\s+[^.!?\n]{1,75}?\s+(?:was|is|should be|to)\s+${stopLevel}`, 'iu');
const marginAmount = new RegExp(String.raw`(?<![\w,.])([\$₹])?\s*${numberText}\s*(USD|USDT|INR|dollars?|rupees?)?\s+(?:margin|collateral)\b|\b(?:margin|collateral)\s*(?:(?:at|is|was|of)\s+|[:=]\s*)?([\$₹])?\s*${numberText}(?:\s*(USD|USDT|INR|dollars?|rupees?)\b)?`, 'iu');
const nonQuoteEntry = /\b(?:entry(?: price)?|entered|opened|bought)\b[^!?\n]{0,28}(?:[₹€£]\s*\d|\b\d[\d,.]*\s*(?:USDC|INR|EUR|GBP|rupees?)\b)|[₹€£]\s*\d[\d,.]*\s+(?:se|pe|par)\b/iu;
const compactQuantity = new RegExp(String.raw`^\s*${numberText}\s*[,;]?\s*(?:flat|fees?|commission)\b`, 'iu');
const explicitCurrency = /\b(?:in|convert\s+to|show\s+in)\s+(INR|USD|USDT|rupees?)\b|\b(INR|USD|USDT)\s+(?:me|mein)\b/iu;

function inputNumber(raw?: string, min = 1e-8, max = 1e12) {
  return raw ? uniqueValue([Number(raw.replaceAll(',', ''))], min, max) : undefined;
}

function moneyCurrency(unit?: string): 'USD' | 'USDT' | 'INR' | undefined {
  if (unit === '₹' || /^(?:inr|rupees?)$/i.test(unit ?? '')) return 'INR';
  if (unit === '$' || /^(?:usd|dollars?)$/i.test(unit ?? '')) return 'USD';
  return /^usdt$/i.test(unit ?? '') ? 'USDT' : undefined;
}

function parsedEntry(text: string) {
  const correction = entryCorrection.exec(text);
  const compact = compactEntry.exec(text);
  const matches = correction ? [correction] : compact ? [compact] : [...text.matchAll(entryBefore), ...text.matchAll(entryAfter),
    ...text.matchAll(entryFrom), ...text.matchAll(trailingEntry)];
  if (!matches.length) return undefined;
  const numberIndex = correction || compact ? 3 : 1;
  const amount = uniqueValue([...new Set(matches.map(match => Number(match[numberIndex]?.replaceAll(',', ''))))]);
  const first = matches[0]!;
  const currency = moneyCurrency(first[numberIndex + 1] ?? (first[0].includes('$') ? '$' : undefined));
  return { amount, currency: currency === 'USD' || currency === 'USDT' ? currency : undefined };
}

function parsedFee(text: string): ReportedPosition['fee'] {
  if (/\b(?:no|zero)\s+(?:trading\s+)?fees?\b/i.test(text)) return { amount: 0, basis: 'total' };
  const match = feeBefore.exec(text) ?? feeAfter.exec(text);
  const amount = inputNumber(match?.[2], 0);
  if (amount === undefined) return undefined;
  const basis = /\b(?:per (?:side|trade|execution|order|fill)|each (?:side|trade|execution|order|fill)|each)\b/i.test(text) ? 'per_side'
    : /\b(?:total|round[- ]trip|both sides|combined|all[- ]in)\b/i.test(text) ? 'total' : 'unspecified';
  return { amount, basis, currency: moneyCurrency(match?.[3] ?? match?.[1] ?? match?.[4]) };
}

function reportedHoldingsSale(text: string) {
  return soldHoldings.test(text) && !/\b(?:if|should|would|could|might|hypothetical|agar|karu|karun)\b/i.test(text)
    && !/\b(?:never|didn['’]t|haven['’]t|not)\s+(?:sell|sold)\b/i.test(text);
}

export function positionAccountDataRequest(text: string) {
  // A sale the user reports is evidence. Other account or execution requests keep their usual boundary.
  return accountDataRequest(text.replace(reportedHoldingsStatement, 'I sold holdings'));
}

function instrument(text: string) {
  const affirmed = text.replace(negativeInstrument, ' ');
  if (reportedHoldingsSale(affirmed)) return 'spot';
  return futuresCue.test(affirmed) ? 'futures' : /\b(?:margin|borrow(?:ed|ing)?)\b/i.test(affirmed) ? 'margin'
    : /\b(?:spot|cash)\b/i.test(affirmed) ? 'spot' : undefined;
}

export function resolveReportedPosition(history: ChatMessage[], now = Date.now(), source: 'reported' | 'modeled' = 'reported'): ReportedPosition | null {
  const userTurns = userFinancialMessages(history);
  const current = userTurns.at(-1);
  if (!current || practicePosition.test(current.content) || reportedTradeClosed(current.content) || tradeBoundary(current.content)
    || positionAccountDataRequest(current.content) || retiredFeatureRequest.test(current.content)) return null;
  const text = current.content;
  const followup = !startsNewTopic.test(text) && isFollowup(text);
  const anchor = (value: string) => {
    const scenario = hypotheticalPosition.exec(value);
    const base = scenario ? value.slice(0, scenario.index).trim() : value;
    const kind = financialStatementKind(base);
    if (earlierPosition.test(base) && !confirmsOpenPosition.test(base)) return false;
    const compactLotReport = futuresCue.test(base) && lotPattern.test(base) && /\b(?:long|short)\b/i.test(base)
      && Boolean(parsedEntry(base)?.amount && positionPair(base));
    return (positionCue.test(base) || compactLotReport || Boolean(compactEntry.test(base) && positionPair(base)))
      && (source === 'modeled' ? kind === 'modeled' : kind !== 'modeled' && kind !== 'planned' && !practicePosition.test(value))
      && !/\b(?:example position|if i (?:open|start)|should i (?:open|enter)|new (?:setup|trade))\b/i.test(value);
  };
  if (!anchor(text) && !followup) return null;
  const currentPair = positionPair(text);
  const previous = followup ? userTurns.slice(0, -1).reverse().find(message => {
    const age = (current.createdAt?.getTime() ?? now) - (message.createdAt?.getTime() ?? now);
    return age >= 0 && (age <= lookbackMs || shortContinuation.test(text.trim())) && anchor(message.content) && Boolean(positionPair(message.content));
  }) : undefined;
  const previousPair = previous ? positionPair(previous.content) : null;
  const followsPrevious = previous && !userTurns.slice(userTurns.indexOf(previous) + 1, -1).some(message =>
    reportedTradeClosed(message.content) || !!tradeBoundary(message.content) || startsNewTopic.test(message.content) || practicePosition.test(message.content) ||
    (!isFollowup(message.content) && !anchor(message.content)) ||
    (mentionsMarketIdentity(message.content) && positionPair(message.content)?.asset !== previousPair?.asset));
  const sameMarket = currentPair ? currentPair.asset === previousPair?.asset : !mentionsMarketIdentity(text);
  const newPosition = /\b(?:new|another|second|separate)\s+(?:long|short|position|trade)|\b(?:reopened|opened a new)\b/iu.test(text);
  const priorTurns = followsPrevious && sameMarket && !newPosition
    ? userTurns.slice(userTurns.indexOf(previous), -1).reverse().map(message => message.content) : [];
  const prior = priorTurns.at(-1) ?? '';
  if (!prior && !anchor(text)) return null;
  const turns = [text, ...priorTurns].flatMap(turn => {
    const scenario = hypotheticalPosition.exec(turn);
    if (!scenario) return [turn];
    const reported = turn.slice(0, scenario.index).trim();
    return anchor(reported) ? [reported] : [];
  });
  const pair = currentPair ?? (prior ? previousPair : null);
  const entries = turns.map(parsedEntry).filter(entry => entry !== undefined);
  const firstNumber = (read: (turn: string) => number | undefined) => turns.map(read).find(value => value !== undefined);
  const quantityWithAsset = pair ? new RegExp(String.raw`(?<![\w,.\$])${numberText}\s+${pair.asset}\b`, 'iu') : null;
  const pendingCalculation = [text, ...priorTurns].some(turn => profitRequest.test(turn));
  const market = turns.map(instrument).find(Boolean) ?? 'unspecified';
  const marginMatch = turns.map(turn => marginAmount.exec(turn)).find(Boolean);
  const margin = inputNumber(marginMatch?.[2] ?? marginMatch?.[5]);
  const marginCurrency = moneyCurrency(marginMatch?.[3] ?? marginMatch?.[1] ?? marginMatch?.[6] ?? marginMatch?.[4]);
  const direction = turns.map(turn => {
    if (!anchor(turn) && !/\b(?:direction|actually|correction|i meant|nahi)\b/i.test(turn)) return undefined;
    const withoutNegatives = turn.replace(/\b(?:not|nahi)\s+(?:a\s+)?(?:long|short)\b|\b(?:long|short)\s+nahi\b/giu, ' ');
    return /\bshort(?:ed)?\b/i.test(withoutNegatives) ? 'short' : /\b(?:long|bought|kharida)\b/i.test(withoutNegatives) ? 'long' : undefined;
  }).find(Boolean) ?? (market === 'spot' ? 'long' : undefined);
  const entryCurrency = entries.find(entry => entry.currency)?.currency ?? (marginCurrency === 'USD' && compactEntry.test(prior || text) ? 'USD' : undefined);
  const quantity = firstNumber(turn => inputNumber(quantityPattern.exec(turn)?.[1] ?? quantityWithAsset?.exec(turn)?.[1]
    ?? (pendingCalculation ? compactQuantity.exec(turn)?.[1] : undefined)));
  const isContractCount = (turn: string) => contractUnits.test(turn) || market === 'futures' && lotPattern.test(turn);
  const namedUnits = turns.find(turn => isContractCount(turn) || Boolean(quantityWithAsset?.test(turn)));
  const quantityInContracts = Boolean(namedUnits && isContractCount(namedUnits));
  const stopMatch = turns.map(turn => stopPattern.exec(turn) ?? scopedStopCorrection.exec(turn)).find(Boolean);
  const stopUnit = stopMatch?.[3] ?? stopMatch?.[1];
  return { market, direction, entry: entries[0]?.amount, entryCurrency,
    leverage: firstNumber(turn => inputNumber(/\b(\d+(?:\.\d+)?)\s*[x×](?!\w)/i.exec(turn)?.[1], 1, 200)),
    quantity: quantityInContracts ? undefined : quantity,
    lots: firstNumber(turn => inputNumber(lotPattern.exec(turn)?.[1])),
    quantityInContracts,
    margin, marginCurrency,
    fee: turns.map(parsedFee).find(Boolean),
    currency: turns.map(turn => {
      const match = explicitCurrency.exec(turn);
      return moneyCurrency(match?.[1] ?? match?.[2]);
    }).find(Boolean),
    fx: firstNumber(turn => {
      const match = conversionRate.exec(turn);
      return inputNumber(match?.[1] ?? match?.[2]);
    }),
    stop: inputNumber(stopMatch?.[2]), stopCurrency: stopUnit ? moneyCurrency(stopUnit) ?? stopUnit.toUpperCase() : undefined,
    exitRule: turns.map(turn => /\b(?:my |original )?(?:exit (?:rule|plan)|planned exit)\s*(?:is|was|:|=)\s*([^!?\n]{1,180})/i.exec(turn)?.[1]?.trim()).find(Boolean),
    pair, continued: Boolean(prior), status: reportedHoldingsSale(turns.find(turn => instrument(turn)) ?? '') ? 'spot_sale' : 'reported_open',
    incompatible: turns.some(turn => unsupportedVenue.test(turn) || nonQuoteEntry.test(turn)), pendingCalculation,
    language: turns.map(turn => languageOf(turn)).find(language => language === 'hinglish' || language === 'hi') ?? 'en' };
}

export function recallsReportedPosition(text: string) {
  return /\b(?:earlier|previous|same|that|pichhl[aei]|correction|actually|sahi)\b/iu.test(text)
    && /\b(?:position|trade|long|short|stop(?:[- ]loss)?|entry)\b/iu.test(text)
    && !/\b(?:paper|hypothetical|example|unrealized|p\s*&\s*l|pnl|current price|live)\b/iu.test(text);
}

export function recallReportedPosition(history: ChatMessage[], request: string) {
  type Scenario = { messages: ChatMessage[]; position: ReportedPosition; closed: boolean };
  const scenarioMatches = (position: ReportedPosition, text: string) => {
    const asset = positionPair(text)?.asset;
    const market = instrument(text);
    const side = /\b(?:long|short)\b/iu.exec(text)?.[0]?.toLowerCase();
    const chosenEntry = /\b(?:entry(?:\s+at|\s+of)?|from|at)\s*\$?([\d,]+(?:\.\d+)?)\s*(?:USDT|USD)?\s*(?:(?:entry|position|trade|long|short|wala)\b|[),]|$)/iu.exec(text)?.[1];
    return (!asset || asset === position.pair?.asset) && (!market || market === position.market)
      && (!side || side === position.direction) && (!chosenEntry || Number(chosenEntry.replaceAll(',', '')) === position.entry);
  };
  const scenarios: Scenario[] = [];
  let active: Scenario | undefined;
  for (const message of userFinancialMessages(history).slice(0, -1)) {
    const text = message.content;
    if (startsNewTopic.test(text)) active = undefined;
    if (reportedTradeClosed(text)) {
      const candidates = scenarios.filter(item => !item.closed && scenarioMatches(item.position, text));
      const closed = candidates.length === 1 ? candidates[0] : active && candidates.includes(active) ? active : undefined;
      if (closed) closed.closed = true;
      active = undefined;
      continue;
    }
    const isCorrection = recallsReportedPosition(text) && /\b(?:correction|actually|wrong|nahi|update|change)\b/iu.test(text);
    const reported = !isCorrection && resolveReportedPosition([message]);
    if (reported && reported.entry !== undefined && reported.pair) {
      active = { messages: [message], position: reported, closed: false };
      scenarios.push(active);
      continue;
    }
    if (isCorrection) {
      const candidates = scenarios.filter(item => !item.closed && scenarioMatches(item.position, text));
      active = candidates.length === 1 ? candidates[0] : undefined;
    }
    if (active && isFollowup(text) && scenarioMatches(active.position, text)) {
      const messages = [...active.messages, message].map(({ createdAt: _at, ...record }) => record);
      const updated = resolveReportedPosition(messages);
      if (updated) {
        active.messages.push(message);
        active.position = updated;
      }
    }
  }
  const candidates = scenarios.filter(({ closed, position }) => !closed && scenarioMatches(position, request));
  if (candidates.length !== 1) return { position: null, candidates: candidates.map(item => item.position) };
  const chosen = candidates[0]!;
  const correction = /\b(?:correction|actually|wrong|nahi|update|change)\b/iu.test(request);
  const selected = correction ? resolveReportedPosition([
    ...chosen.messages.map(({ createdAt: _at, ...message }) => message),
    { role: 'user', content: request },
  ]) : null;
  return { position: selected ?? { ...chosen.position, continued: true }, candidates: [] };
}

export function positionEvidence(position: ReportedPosition, quote: SpotQuote | null, language: ReplyLanguage): ReplyBlock | null {
  const labels = language === 'hi'
    ? ['आपकी बताई पोज़िशन', 'संदर्भ पेयर', 'मार्केट', 'दिशा', 'बताई गई एंट्री', 'बताया गया लीवरेज', 'स्पॉट भाव', 'भाव में बदलाव', 'बताए गए विवरणों से वास्तविक P&L की पुष्टि नहीं होती।']
    : ['Reported position', 'Reference pair', 'Market', 'Direction', 'Reported entry', 'Reported leverage', 'Spot price when checked', 'Price movement',
      language === 'hinglish' ? 'Details aapne diye hain. Price movement se actual P&L confirm nahi hota.' : 'Position details come from you. Price movement alone cannot establish actual P&L.'];
  const amount = new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : language === 'hinglish' ? 'en-IN' : 'en-US', { maximumSignificantDigits: 9 });
  const metrics: { label: string; value: string; movement?: 'up' | 'down' }[] = [];
  const append = (label: number, value: string) => metrics.push({ label: labels[label]!, value });
  if (position.pair) append(1, `${position.pair.asset}/USDT`);
  if (position.market !== 'unspecified') append(2, position.market === 'spot' ? 'Spot' : 'Futures');
  if (position.direction) append(3, position.direction === 'long' ? 'Long' : 'Short');
  if (position.entry !== undefined) append(4, amount.format(position.entry));
  if (position.leverage !== undefined) append(5, `${amount.format(position.leverage)}×`);
  if (quote && position.pair) {
    const at = new Intl.DateTimeFormat(amount.resolvedOptions().locale, { timeStyle: 'medium', timeZone: 'UTC' });
    append(6, `${amount.format(quote.price)} USDT (${at.format(new Date(quote.asOf))} UTC)`);
    if (position.market === 'spot' && position.direction !== 'short' && position.entry !== undefined) {
      const move = new Intl.NumberFormat(amount.resolvedOptions().locale, { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' });
      const change = quote.price / position.entry - 1;
      metrics.push({ label: labels[7]!, value: move.format(change), movement: change > 0 ? 'up' : change < 0 ? 'down' : undefined });
    }
  }
  return metrics.length ? { kind: 'metrics', purpose: 'trade_review', title: labels[0]!, metrics, description: labels[8] } : null;
}

export function positionApproaches(language: ReplyLanguage): ReplyBlock {
  if (language === 'hi') return { kind: 'comparison', title: 'पोज़िशन संभालने के दो तरीके',
    columns: ['तरीका', 'कब उपयोगी हो सकता है', 'सीमा'],
    rows: [['आंशिक एग्ज़िट', 'जब तय जोखिम बजट से एक्सपोज़र ज़्यादा हो', 'बची हुई मात्रा पर मार्केट का असर जारी रहता है'],
      ['तय एग्ज़िट नियम की समीक्षा', 'जब पहले से तय शर्त और मूल कारण की जाँच हो सके', 'स्टॉप का फ़िल तय भाव से अलग हो सकता है']] };
  if (language === 'hinglish') return { kind: 'comparison', title: 'Position manage karne ke do tareeke',
    columns: ['Tareeka', 'Kya badalta hai', 'Dhyan rahe'],
    rows: [['Kuch hissa bechna', 'Jitni quantity bechte ho, utni par aage ke price move ka asar nahi hoga.', 'Bachi quantity ab bhi market ke saath badlegi.'],
      ['Pehle wala exit rule dekhna', 'Dekhiye ki trade lene ki wajah ab bhi sahi hai.', 'Actual sell price aapke soche hue price se alag ho sakta hai.']] };
  return { kind: 'comparison', title: 'Two ways to review the exit',
    columns: ['Approach', 'When it can help', 'Trade-off'],
    rows: [['Sell part of the position', 'The amount sold stops gaining or losing as the price moves.', 'You still have the rest of the position.'],
      ['Review your original exit rule', 'Check whether the reason you bought still holds.', 'An order can fill at a different price than you expected.']] };
}

export function previousTradeReflection(language: ReplyLanguage, laterMoveReported: boolean) {
  if (!laterMoveReported) {
    if (language === 'hinglish') return 'Exit ke waqt ka note ya screenshot dekho. Usme check karo ki plan kya tha aur jab nikle tab kya badla. Reason ka record nahi mile toh journal mein wahi likho.';
    if (language === 'hi') return 'एग्ज़िट के समय का नोट या स्क्रीनशॉट देखिए। आपका प्लान क्या था और निकलते समय क्या बदला? वजह का रिकॉर्ड न मिले तो जर्नल में वही लिखिए।';
    return 'Check any note or screenshot you kept when you exited. Compare your plan with what you knew at the time. If you find no record of why you exited, leave the reason open.';
  }
  if (language === 'hi') return 'बाद की बढ़त से अकेले यह तय नहीं होता कि आपका एग्ज़िट सही था। देखें कि एग्ज़िट ने उस समय के लिखे नियम का पालन किया या वह दबाव में लिया गया फैसला था। अगर नियम ही साफ़ नहीं था, अगली समीक्षा में लिखें कि एंट्री के समय एग्ज़िट की कौन-सी शर्त तय थी।';
  if (language === 'hinglish') return 'Baad ka move dekh ke lag sakta hai ki thoda aur rukna chahiye tha. Par woh move aapko exit ke time pata nahi tha. Aap jis point par nikle, woh pehle se plan tha ya us waqt kuch dekh kar decision liya?';
  return 'The move after your exit cannot tell you whether the decision was sound. Compare what you did with the exit condition and risk you had planned at the time. If the plan was unclear, write down what information triggered the exit and what rule would have helped you decide consistently.';
}

export function reportedExitGain(text: string) {
  if (!reportedTradeClosed(text) || /\b(?:paper|simulated|hypothetical|practice)\b/iu.test(text)) return;
  const exit = /\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+(?:profit|gain)\b[^.!?]{0,24}\b(?:book\w*|nikal\s+liya|le\s+liya)|\bbooked\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent)\s+(?:profit|gain)\b/i.exec(text);
  const sold = reportedSale.exec(text);
  return inputNumber(exit?.[1] ?? exit?.[2] ?? sold?.[1] ?? reportedBookedPercent.exec(text)?.[1], 0, 10_000);
}

export function previousTradeEvidence(text: string, language: ReplyLanguage): ReplyBlock | null {
  const exitValue = reportedExitGain(text);
  const later = /\b(?:baad mein|baad me|(?:uske|iske) baad|phir|fir|later|after my exit)\b[^.!?]{0,36}?\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:pump|rally|up|upar|rose|gain)\b|\b(?:later|after my exit)\b[^.!?]{0,36}?\b(?:rose|rallied|gained)\s+(\d+(?:\.\d+)?)\s*(?:%|percent)/i.exec(text);
  const afterward = /\b(?:went|moved|rose|rallied)\s+(?:another\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent)(?:\s+up)?\s+after\s+i\s+(?:sold|exited|closed)\b/i.exec(text);
  const laterValue = later?.[1] ?? later?.[2] ?? afterward?.[1];
  if (exitValue === undefined || laterValue === undefined) return null;
  const values = [exitValue, Number(laterValue)];
  if (values.some(value => !Number.isFinite(value) || value < 0 || value > 10_000)) return null;
  const hi = language === 'hi';
  const display = (value: number) => new Intl.NumberFormat(hi ? 'hi-IN' : 'en-IN', { maximumFractionDigits: readableDigits(value) }).format(value) + '%';
  return { kind: 'metrics', purpose: 'trade_review', title: hi ? 'ट्रेड की समीक्षा' : 'Reported trade outcome',
    metrics: [{ label: hi ? 'बताया गया एग्ज़िट लाभ' : language === 'hinglish' ? 'Exit par profit' : 'Gain when you sold', value: display(values[0]!) },
      { label: hi ? 'बाद की बताई गई बढ़त' : language === 'hinglish' ? 'Exit ke baad' : 'Price rose after you sold', value: display(values[1]!) }],
    description: hi ? 'एग्ज़िट का आकलन उस समय के नियम और जानकारी से करें।'
      : language === 'hinglish' ? 'Exit ko us waqt ke plan aur information se judge karo.' : 'Assess the exit against the plan and information available at the time.' };
}

function reportedLaterMove(text: string) {
  const described = /\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(up|down)\s+after\s+(?:i|the trade)\s+(?:sold|exited|closed|covered)\b/iu.exec(text)
    ?? /\b(?:baad mein|baad me|(?:uske|iske) baad|later|after my exit)\b[^!?\n]{0,36}?\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(up|down|upar|neeche|pump|rally)\b/iu.exec(text);
  const amount = inputNumber(described?.[1], 0, 10_000);
  return amount === undefined ? undefined : (/down|neeche/i.test(described?.[2] ?? '') ? -amount : amount);
}

export function previousTradeTimeline(text: string, language: ReplyLanguage): ReplyBlock | null {
  const evidence = previousTradeEvidence(text, language);
  if (!reportedTradeClosed(text)) return null;
  const roman = language === 'hinglish';
  const hindi = language === 'hi';
  const items: Extract<ReplyBlock, { kind: 'trade_review' }>['items'] = [];
  const format = (amount: number, currency?: string) => {
    const value = new Intl.NumberFormat(roman || hindi ? 'en-IN' : 'en-US', { maximumSignificantDigits: 9 }).format(amount);
    return currency ? `${value} ${currency}` : value;
  };
  const reportedEntry = parsedEntry(text.split(/\b(?:exit(?:ed)?|closed|sold|covered)\b/i)[0] ?? '');
  const exit = new RegExp(String.raw`\b(?:exit(?:ed)?|closed|sold|covered)\b[^!?\n]{0,35}?(?:\bat|\bwas|[:=])\s*\$?\s*${numberText}${quoteSuffix}`, 'iu').exec(text);
  const exitValue = inputNumber(exit?.[1]);
  if (reportedEntry?.amount !== undefined) items.push({ label: 'Reported entry', value: format(reportedEntry.amount, reportedEntry.currency), detail: 'The starting price you shared.' });
  if (exitValue !== undefined) items.push({ label: 'Reported exit', value: format(exitValue, moneyCurrency(exit?.[2] ?? (exit?.[0].includes('$') ? '$' : undefined))),
    detail: 'The closing price you shared.' });
  if (evidence?.kind === 'metrics' && evidence.metrics.length === 2) {
    items.push({ label: 'Gain at exit', value: evidence.metrics[0]!.value, detail: 'The gain you reported on the closed trade.' },
      { label: 'Move after exit', value: evidence.metrics[1]!.value, detail: 'The separate price move you saw once the trade was closed.' });
  } else {
    const later = reportedLaterMove(text);
    if (later !== undefined) items.push({ label: 'Move after exit', value: formatPriceMove(later / 100, roman || hindi ? 'en-IN' : 'en-US'),
      detail: 'The price move you described after closing the trade.' });
  }
  if (items.length === 0) return null;
  items.push({ label: 'Decision review',
    detail: hindi ? 'एग्ज़िट के समय कौन-सा नियम और जानकारी थी?' : roman ? 'Exit ke time aapke paas kya information thi, aur kya woh aapke plan se match karti thi?'
      : 'Compare your exit with the rule and evidence you had at the time.' });
  return { kind: 'trade_review', title: 'Previous trade review', items };
}

function suppliedValues(matches: Iterable<RegExpMatchArray>) {
  return [...new Set(Array.from(matches, match => Number(match[1]?.replaceAll(',', ''))))];
}

export function spotPositionInput(text: string): SpotPositionInput | null {
  if (!/\bspot\b/i.test(text) || incompatibleMarket.test(text)) return null;
  const entries = suppliedValues([...text.matchAll(entryBefore), ...text.matchAll(entryAfter)]);
  const references = suppliedValues(text.matchAll(referencePrice));
  const [entry] = entries;
  const [reference] = references;
  const valid = (value: number | undefined): value is number => value !== undefined && value >= 1e-8 && value <= 1e12;
  if (entries.length !== 1 || !valid(entry) || references.length > 1 || (references.length > 0 && !valid(reference))) return null;
  return { entry, ...(reference !== undefined ? { reference } : {}) };
}

export function spotPositionReply(input: SpotPositionInput, request: MarketRequest, quote: SpotQuote | null, language: ReplyLanguage): string | null {
  const supplied = input.reference !== undefined;
  const reference = input.reference ?? quote?.price;
  if (!reference || !Number.isFinite(reference) || reference <= 0 || !Number.isFinite(input.entry) || input.entry <= 0) return null;
  const move = (reference - input.entry) / input.entry;
  if (!Number.isFinite(move)) return null;
  const locale = language === 'hi' || language === 'hinglish' ? 'en-IN' : 'en-US';
  const formatted = formatPriceMove(move, locale);
  const pair = request.asset + '/USDT';
  const at = quote && !supplied ? ' · ' + new Intl.DateTimeFormat(locale,
    { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(quote.asOf)) + ' UTC' : '';
  const entry = formatMarketPrice(input.entry, request.asset, locale);
  const value = formatMarketPrice(reference, request.asset, locale);
  if (language === 'hinglish') return `${pair} ka price aapki ${entry} USDT entry se ${formatted} move hua. ${supplied ? 'Aapka diya price' : 'Spot market ka price'} ${value} USDT tha${at}. Actual profit ya loss ke liye quantity, fill price aur fees bhi chahiye.`;
  if (language === 'hi') return `${pair} के भाव में ${formatted} का बदलाव है। आपकी बताई ${entry} USDT की एंट्री और ${value} USDT के संदर्भ भाव की तुलना की है (${supplied ? 'आपका दिया भाव' : 'स्पॉट बाज़ार' + at})। इससे वास्तविक P&L पता नहीं चलता।`;
  return `${pair} moved ${formatted} from your ${entry} USDT entry to ${value} USDT (${supplied ? 'your supplied price' : 'spot market' + at}). To know what you made or lost, you’d need the quantity, actual fill prices and fees.`;
}
