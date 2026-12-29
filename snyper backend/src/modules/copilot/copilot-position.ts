import { accountDataRequest, retiredFeatureRequest, tradeBoundary, type ChatMessage, type ReplyLanguage } from './copilot-conversation.ts';
import { mentionsMarketIdentity, requestedMarket, type MarketRequest, type SpotQuote } from './copilot-market.ts';
import type { ReplyBlock } from './copilot-reply.ts';
import { formatMarketPrice, formatPriceMove, readableDigits } from './copilot-format.ts';

type SpotPositionInput = { entry: number; reference?: number };

const numberText = String.raw`([+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d+)(?:\.\d{1,8})?)\b(?![\d,]|\.\d|\s*%)`;
const entryBefore = new RegExp(String.raw`\b(?:entry(?:\s+price)?\s*(?:(?:at|is|was|of|li(?:ya)?(?:\s+at)?)\s+|[:=]\s*)?|(?:bought|entered|buy)\b[^.!?]{0,44}?\bat\s+)${numberText}`, 'giu');
const entryAfter = new RegExp(String.raw`(?<![\w,.\-+])${numberText}(?:\s*USDT)?\s*(?:pe|par|mein|me)\s+(?:entry|liya|li|le liya|kharida)\b`, 'giu');
const referencePrice = new RegExp(String.raw`\b(?:binance\s+(?:spot\s+)?(?:quote|price)|(?:latest|current|spot|reference)\s+(?:quote|price)|price\s+(?:now|abhi)|abhi)\s*(?:(?:is|was|at|of)\s+|[:=]\s*)?${numberText}`, 'giu');
const incompatibleMarket = /[$₹€£]|\b(?:perps?|perpetuals?|futures?|options?|margin|short|inr|usd|usdc|eur|gbp|rupees?|dollars?|bybit|okx|coinbase|kraken)\b/iu;
const positionCue = /\b(?:my|mera|meri|i have)\b[^.!?]{0,70}\b(?:long|short|position|trade|entry)\b|\b(?:i(?:'m| am) (?:long|short)|i (?:bought|entered|opened)|(?:trade|position|long|short)\s+(?:is open|chal\w*|ch(l|al)\s*r\w*))\b|\bmaine\b[^!?]{0,70}\b(?:pe|par|se)\s+(?:liya|li|kharida)\b/iu;
const closedCue = /\b(?:closed|exited|stopped out|(?:sl|stop)\s+(?:got\s+)?hit|booked (?:a |my )?profit|(?:book|exit|close)\s+(?:kar\s+di(?:ya|a)|kiya\s+tha))\b/iu;
const reportedSale = /\bi\s+sold\b[^.!?]{0,40}\b(?:for|at)\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent)\s+(?:profit|gain)\b/iu;
const followupCue = /^(?:\s|[,!])*(?:bhai\s+)?(?:ab kya karu|what (?:now|should i do now)|and now|same (?:trade|position)|yes\b|haan\b|actually\b|correction\b|nahi\b|(?:(?:answer|explain|continue)\s+in|switch\s+to)\s+(?:English|Hindi|Hinglish))|\b(?:\d+(?:\.\d+)?\s*[x×](?!\w)|(?:futures|spot)\s+(?:(?:trade|position)\s+|me(?:in)?\s+)?hai)\b/iu;
const futuresCue = /\b(?:futures?|perps?|perpetuals?)\b/iu;
const unsupportedVenue = /[$₹€£]|\b(?:options?|inr|usd|usdc|eur|gbp|rupees?|dollars?|bybit|okx|coinbase|kraken|kucoin|bitget)\b/iu;
const entryFrom = new RegExp(String.raw`(?<![\w,.\-+])${numberText}(?:\s*USDT)?\s+se\s+(?:long|short|liya|li|le liya|kharida|entry)\b`, 'giu');
const trailingEntry = new RegExp(String.raw`\b(?:long|short|trade|position)\s+(?:is\s+open|ch(?:al|l)\s+r(?:aha|ha)(?:\s+hai)?)\s+${numberText}(?:\s*USDT)?\s+se\b`, 'giu');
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
  if (language === 'hinglish') return 'Leverage se tum kam paise laga kar badi position rakhte ho. Position ki poori value nikalne ke liye contract quantity aur jis price par buy ya sell hua, dono chahiye. Trade kab apne aap band ho sakta hai, woh tumhare account aur exchange ke rules par bhi depend karta hai.';
  return 'Leverage relates the total position value to the initial margin. To work out the position value, you need the fill price and contract quantity. Liquidation also depends on the exchange’s margin rules and your account details.';
}

const isFollowup = (text: string) => followupCue.test(text.replace(/^please\s+/i, '')) || asksWhetherMoveIncludesFees.test(text) || Boolean(positionQuestion(text));

export function reportedTradeClosed(text: string) {
  return (closedCue.test(text) || reportedSale.test(text)) && !/\b(?:what if|suppose|hypothetical|example|if i|imagine|agar)\b/i.test(text);
}

type ReportedPosition = {
  market: 'spot' | 'futures' | 'unspecified';
  direction?: 'long' | 'short';
  entry?: number;
  leverage?: number;
  pair: MarketRequest | null;
  continued: boolean;
};

export function positionPriceComparison(position: ReportedPosition, quote: SpotQuote | null, language: ReplyLanguage): ReplyBlock | null {
  if (position.market !== 'spot' || position.direction === 'short' || !position.entry || !quote) return null;
  const title = language === 'hi' ? 'आपकी एंट्री और बाज़ार भाव' : language === 'hinglish' ? 'Tumhari entry aur market price' : 'Your entry and the market price';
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
    : hindi ? 'किसी तय भाव पर ऑर्डर भरने की गारंटी नहीं है।' : roman ? 'Price tez badle toh order tumhare sochhe hue price se alag lag sakta hai.'
      : 'A fast move can fill an exit at a different price than expected.';
  return { text: `${copy} ${risk}\n\n${note}`, blocks: [] };
}

function uniqueValue(values: number[], min = 1e-8, max = 1e12) {
  const [value] = values;
  return values.length === 1 && value !== undefined && value >= min && value <= max ? value : undefined;
}

function positionPair(text: string) {
  return unsupportedVenue.test(text) ? null : requestedMarket([{ role: 'user', content: text.replace(futuresCue, ' ') }]);
}

export function resolveReportedPosition(history: ChatMessage[], now = Date.now()): ReportedPosition | null {
  const userTurns = history.filter(message => message.role === 'user');
  const current = userTurns.at(-1);
  if (!current || reportedTradeClosed(current.content) || tradeBoundary(current.content)
    || accountDataRequest.test(current.content) || retiredFeatureRequest.test(current.content)) return null;
  const text = current.content;
  const followup = isFollowup(text);
  if (!positionCue.test(text) && !followup) return null;
  const currentPair = positionPair(text);
  const previous = followup ? userTurns.slice(-7, -1).reverse().find(message => {
    const age = (current.createdAt?.getTime() ?? now) - (message.createdAt?.getTime() ?? now);
    return age >= 0 && age <= lookbackMs && positionCue.test(message.content) && (!isFollowup(message.content) || Boolean(positionPair(message.content)));
  }) : undefined;
  const followsPrevious = previous && !userTurns.slice(userTurns.indexOf(previous) + 1, -1).some(message =>
    reportedTradeClosed(message.content) || !!tradeBoundary(message.content) ||
    (!isFollowup(message.content) && !positionCue.test(message.content)));
  const previousPair = followsPrevious ? positionPair(previous.content) : null;
  const sameMarket = currentPair ? currentPair.asset === previousPair?.asset : !mentionsMarketIdentity(text) && !unsupportedVenue.test(text);
  const priorTurns = followsPrevious && sameMarket
    ? userTurns.slice(userTurns.indexOf(previous), -1).reverse().map(message => message.content) : [];
  const prior = priorTurns.at(-1) ?? '';
  if (!prior && !positionCue.test(text)) return null;
  const market = (value: string) => futuresCue.test(value) ? 'futures' : /\bspot\b/i.test(value) ? 'spot' : undefined;
  const direction = (value: string) => /\bshort\b/i.test(value) ? 'short' : /\b(?:long|upside|bought)\b/i.test(value) ? 'long' : undefined;
  const entry = (value: string) => suppliedValues([...value.matchAll(entryBefore), ...value.matchAll(entryAfter), ...value.matchAll(entryFrom), ...value.matchAll(trailingEntry)]);
  const leverage = (value: string) => suppliedValues(value.matchAll(/\b(\d+(?:\.\d+)?)\s*[x×](?!\w)/gi));
  const turns = [text, ...priorTurns];
  const entries = turns.map(entry).find(values => values.length) ?? [];
  const leverages = turns.map(leverage).find(values => values.length) ?? [];
  const pair = unsupportedVenue.test(text) || /\b[A-Z0-9]{2,12}[/:-](?:USDC|USD|INR|EUR|GBP)\b/i.test(text) ? null
    : currentPair ?? (prior ? previousPair : null);
  return { market: turns.map(market).find(Boolean) ?? 'unspecified',
    direction: turns.filter(turn => !positionQuestion(turn)).map(direction).find(Boolean),
    entry: uniqueValue(entries), leverage: uniqueValue(leverages, 1, 200),
    pair, continued: Boolean(prior) };
}

export function positionEvidence(position: ReportedPosition, quote: SpotQuote | null, language: ReplyLanguage): ReplyBlock | null {
  const labels = language === 'hi'
    ? ['आपकी बताई पोज़िशन', 'संदर्भ पेयर', 'मार्केट', 'दिशा', 'बताई गई एंट्री', 'बताया गया लीवरेज', 'स्पॉट भाव', 'भाव में बदलाव', 'बताए गए विवरणों से वास्तविक P&L की पुष्टि नहीं होती।']
    : ['Reported position', 'Reference pair', 'Market', 'Direction', 'Reported entry', 'Reported leverage', 'Spot price when checked', 'Price movement',
      language === 'hinglish' ? 'Details tumne diye hain. Price movement se actual P&L confirm nahi hota.' : 'Position details come from you. Price movement alone cannot establish actual P&L.'];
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
      ['Pehle wala exit rule dekhna', 'Check karo ki trade lene ki wajah ab bhi sahi hai.', 'Actual sell price tumhare sochhe hue price se alag ho sakta hai.']] };
  return { kind: 'comparison', title: 'Two ways to review the exit',
    columns: ['Approach', 'When it can help', 'Trade-off'],
    rows: [['Sell part of the position', 'The amount sold stops gaining or losing as the price moves.', 'You still have the rest of the position.'],
      ['Review your original exit rule', 'Check whether the reason you bought still holds.', 'An order can fill at a different price than you expected.']] };
}

export function positionReviewFallback(language: ReplyLanguage, market: ReportedPosition['market'], depth?: 'beginner' | 'intermediate' | 'advanced') {
  const question = {
    en: market === 'unspecified' ? 'Is this a Spot or Futures position?' : 'If the position is still open, what exit condition did you set before entry?',
    hi: market === 'unspecified' ? 'यह Spot पोज़िशन है या Futures?' : 'अगर पोज़िशन अभी खुली है, तो आपने एंट्री से पहले कौन-सी एग्ज़िट शर्त तय की थी?',
    hinglish: market === 'unspecified' ? 'Yeh Spot position hai ya Futures?' : 'Agar position abhi open hai, toh entry se pehle kaunsa exit rule tay kiya tha?',
  };
  const opening = market === 'futures' ? {
    en: 'For a leveraged futures position, a small price move can have a larger effect on collateral. Check the contract’s mark price and margin rules on the exchange.',
    hi: 'लीवरेज वाले Futures में भाव का छोटा बदलाव भी मार्जिन पर बड़ा असर डाल सकता है। एक्सचेंज पर कॉन्ट्रैक्ट का मार्क प्राइस और मार्जिन नियम देखें।',
    hinglish: 'Leveraged Futures mein chhota price move bhi margin par bada asar daal sakta hai. Exchange par contract ka mark price aur margin rules dekho.',
  } : {
    en: 'Start with the original trade thesis and your planned risk budget.',
    hi: 'ट्रेड का मूल कारण और पहले से तय जोखिम बजट देखें।',
    hinglish: 'Trade lene ka original reason aur tay risk budget pehle check karo.',
  };
  if (language === 'hi') return `${opening.hi} ${question.hi}\n\n*यह शैक्षिक विश्लेषण है, ट्रेड कॉल या निवेश सलाह नहीं।*`;
  if (language === 'hinglish') return `${opening.hinglish} ${question.hinglish}\n\n*Yeh educational analysis hai. Ise trade call ya investment recommendation mat samjho.*`;
  const spotOpening = {
    beginner: 'Start with why you bought. If that reason changes, estimate what a worse fill or extra fees could cost on the amount you still own.',
    intermediate: 'Review the original exit condition and the loss you planned for. Leave room for spread, fees, and an exit fill worse than the quote.',
    advanced: 'Separate thesis invalidation from execution risk. Compare a full and partial exit under the same liquidity and fee assumptions, including the exposure left after a partial fill.',
  };
  return `${depth && market === 'spot' ? spotOpening[depth] : opening.en} ${question.en}\n\n*Educational analysis.*`;
}

export function previousTradeReflection(language: ReplyLanguage) {
  if (language === 'hi') return 'बाद की बढ़त से अकेले यह तय नहीं होता कि आपका एग्ज़िट सही था। देखें कि एग्ज़िट ने उस समय के लिखे नियम का पालन किया या वह दबाव में लिया गया फैसला था। अगर नियम ही साफ़ नहीं था, अगली समीक्षा में लिखें कि एंट्री के समय एग्ज़िट की कौन-सी शर्त तय थी।';
  if (language === 'hinglish') return 'Baad ka pump akela prove nahi karta ki tum jaldi nikle. Check karo ki exit tumhare original plan ke hisaab se tha ya us waqt ke pressure mein hua. Agar plan clear nahi tha, us din entry lete waqt exit ki kya condition sochi thi?';
  return 'The move after your exit cannot tell you whether the decision was sound. Compare what you did with the exit condition and risk you had planned at the time. If the plan was unclear, write down what information triggered the exit and what rule would have helped you decide consistently.';
}

export function previousTradeEvidence(text: string, language: ReplyLanguage): ReplyBlock | null {
  if (!reportedTradeClosed(text)) return null;
  const exit = /\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+(?:profit|gain)\b[^.!?]{0,24}\bbook|\bbooked\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent)\s+(?:profit|gain)\b/i.exec(text);
  const later = /\b(?:baad mein|baad me|(?:uske|iske) baad|later|after my exit)\b[^.!?]{0,36}?\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:pump|rally|up|upar|rose|gain)\b|\b(?:later|after my exit)\b[^.!?]{0,36}?\b(?:rose|rallied|gained)\s+(\d+(?:\.\d+)?)\s*(?:%|percent)/i.exec(text);
  const sold = reportedSale.exec(text);
  const afterward = /\b(?:went|moved|rose|rallied)\s+(?:another\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent)(?:\s+up)?\s+after\s+i\s+(?:sold|exited|closed)\b/i.exec(text);
  const exitValue = exit?.[1] ?? exit?.[2] ?? sold?.[1];
  const laterValue = later?.[1] ?? later?.[2] ?? afterward?.[1];
  if (exitValue === undefined || laterValue === undefined) return null;
  const values = [Number(exitValue), Number(laterValue)];
  if (values.some(value => !Number.isFinite(value) || value < 0 || value > 10_000)) return null;
  const hi = language === 'hi';
  const display = (value: number) => new Intl.NumberFormat(hi ? 'hi-IN' : 'en-IN', { maximumFractionDigits: readableDigits(value) }).format(value) + '%';
  return { kind: 'metrics', purpose: 'trade_review', title: hi ? 'ट्रेड की समीक्षा' : 'Reported trade outcome',
    metrics: [{ label: hi ? 'बताया गया एग्ज़िट लाभ' : language === 'hinglish' ? 'Exit par profit' : 'Gain when you sold', value: display(values[0]!) },
      { label: hi ? 'बाद की बताई गई बढ़त' : language === 'hinglish' ? 'Exit ke baad' : 'Price rose after you sold', value: display(values[1]!) }],
    description: hi ? 'एग्ज़िट का आकलन उस समय के नियम और जानकारी से करें।'
      : language === 'hinglish' ? 'Exit ko us waqt ke plan aur information se judge karo.' : 'Assess the exit against the plan and information available at the time.' };
}

export function previousTradeTimeline(text: string, language: ReplyLanguage): ReplyBlock | null {
  const evidence = previousTradeEvidence(text, language);
  if (evidence?.kind !== 'metrics' || evidence.metrics.length !== 2) return null;
  const roman = language === 'hinglish';
  const hindi = language === 'hi';
  return { kind: 'sequence', purpose: 'review', title: hindi ? 'एग्ज़िट और उसके बाद' : 'Exit and what followed', items: [
    { label: evidence.metrics[0]!.label, value: evidence.metrics[0]!.value,
      detail: hindi ? 'यह आपके बंद किए गए ट्रेड का बताया हुआ लाभ है।' : roman ? 'Yeh tumne exit par book kiya tha.' : 'The gain you reported when you closed the trade.' },
    { label: evidence.metrics[1]!.label, value: evidence.metrics[1]!.value,
      detail: hindi ? 'यह एग्ज़िट के बाद की अलग कीमत चाल है।' : roman ? 'Yeh exit ke baad ki price move thi.' : 'The separate move you noticed after the exit.' },
    { label: hindi ? 'फैसले की समीक्षा' : 'Review the decision',
      detail: hindi ? 'एग्ज़िट के समय कौन-सा नियम और जानकारी थी?' : roman ? 'Exit ke waqt kaunsa rule aur information tumhare paas thi?' : 'What rule and evidence were available when you exited?' },
  ] };
}

export function exitHabitProcess(history: ChatMessage[], language: ReplyLanguage): ReplyBlock | null {
  const turns = history.filter(message => message.role === 'user').slice(-4).map(message => message.content);
  const current = turns.at(-1) ?? '';
  if (!/\b(?:process|routine|framework|practice|checklist)\b/i.test(current)) return null;
  if (!turns.some(text => /\b(?:profit|winners?)\b/i.test(text) && /\b(?:jaldi|early)\b/i.test(text)
    && /\b(?:loss\w*|losers?)\b/i.test(text) && /\bhold\w*\b/i.test(text))) return null;
  if (language === 'hinglish') return { kind: 'sequence', purpose: 'practice', title: 'Exit plan ki practice', items: [
    { label: 'Trade se pehle', detail: 'Likho trade kyun le rahe ho aur kis baat par bahar nikloge.' },
    { label: 'Darr lage toh', detail: 'Dekho jo rule pehle banaya tha, woh poora hua ya sirf profit kam dikh raha hai.' },
    { label: 'Trade ke baad', detail: 'Rule follow hua ya nahi, yeh note karo. Profit ya loss ko alag column mein rakho.' },
  ] };
  if (language === 'hi') return { kind: 'sequence', purpose: 'practice', title: 'एग्ज़िट की अभ्यास प्रक्रिया', items: [
    { label: 'ट्रेड से पहले', detail: 'ट्रेड का कारण और उसे गलत साबित करने वाली शर्त लिखें।' },
    { label: 'डर महसूस हो तो', detail: 'देखें कि तय नियम पूरा हुआ है या केवल खुला लाभ घटता दिख रहा है।' },
    { label: 'ट्रेड के बाद', detail: 'नियम का पालन और वित्तीय परिणाम अलग-अलग दर्ज करें।' },
  ] };
  return { kind: 'sequence', purpose: 'practice', title: 'A repeatable exit routine', items: [
    { label: 'Before the trade', detail: 'Write down why you are entering and what would tell you that reason no longer holds.' },
    { label: 'When a gain feels at risk', detail: 'Check whether the exit condition occurred or the open profit simply got smaller.' },
    { label: 'After the trade', detail: 'Record whether you followed the rule separately from whether the trade won or lost.' },
  ] };
}

export function exitHabitReply(history: ChatMessage[], language: ReplyLanguage): { text: string; blocks: ReplyBlock[] } | null {
  const turns = history.filter(message => message.role === 'user').slice(-4).map(message => message.content.trim());
  const latest = turns.at(-1) ?? '';
  const pattern = /^(?:bhai\s+)?(?:har baar\s+)?main\s+jaldi\s+profit\s+book\s+(?:kr|kar)\s+det[ai]\s+h(?:u|oon)\s+aur\s+loss(?:es)?\s+hold\s+(?:kr|kar)t[ai]\s+reht[ai]\s+h(?:u|oon)[.!?\s]*$/i;
  const fear = /^mujhe\s+darr?\s+lagta\s+hai\s+ki\s+profit\s+wapas\s+chala\s+jayega[.!?\s]*$/i;
  const solution = /^iska\s+solution\s+kya\s+hai(?:\s+realistically)?[.!?\s]*$/i;
  const routine = /^mere liye (?:koi )?process bana do jo main follow kar saku[.!?\s]*$/i;
  if (pattern.test(latest)) return { text: 'Lagta hai winners ko jaldi band karne se turant relief milta hai, aur losses mein exit karna mushkil lagta hai. Ek recent winner aur loser compare karo. Dono mein exit ka faisla plan se hua tha ya us waqt ki feeling se?', blocks: [] };
  if (!turns.slice(0, -1).some(turn => pattern.test(turn))) return null;
  if (fear.test(latest)) return { text: 'Green P&L kam hota dikhe toh jo profit abhi screen par hai, woh bhi apna lagne lagta hai. Agli baar exit se pehle ek baat likho: meri trade ki wajah badli hai, ya sirf open profit kam hua hai?', blocks: [] };
  if (solution.test(latest)) return { text: 'Ek practice trade mein winner aur loser dono ke liye pehle se exit ka reason likho. Beech mein plan badalne ka mann ho, toh change ka reason order se pehle note karo. Review mein sirf dekho ki tumne apna rule follow kiya ya nahi.', blocks: [] };
  if (!routine.test(latest)) return null;
  const process = exitHabitProcess(history, language);
  return { text: 'Ek practice trade se shuru karo. Is process ka kaam yeh dikhana hai ki exit ka faisla rule se hua ya profit khone ke darr se.', blocks: process ? [process] : [] };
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
  if (language === 'hinglish') return `${pair} ka price tumhari ${entry} USDT entry se ${formatted} move hua. ${supplied ? 'Tumhara diya price' : 'Spot market ka price'} ${value} USDT tha${at}. Actual profit ya loss ke liye quantity, fill price aur fees bhi chahiye.`;
  if (language === 'hi') return `${pair} के भाव में ${formatted} का बदलाव है। आपकी बताई ${entry} USDT की एंट्री और ${value} USDT के संदर्भ भाव की तुलना की है (${supplied ? 'आपका दिया भाव' : 'स्पॉट बाज़ार' + at})। इससे वास्तविक P&L पता नहीं चलता।`;
  return `${pair} moved ${formatted} from your ${entry} USDT entry to ${value} USDT (${supplied ? 'your supplied price' : 'spot market' + at}). To know what you made or lost, you’d need the quantity, actual fill prices and fees.`;
}
