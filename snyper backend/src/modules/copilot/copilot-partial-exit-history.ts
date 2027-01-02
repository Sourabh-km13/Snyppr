import { calculate } from './copilot-calculators.ts';
import { type ChatMessage, type ReplyLanguage } from './copilot-conversation.ts';
import { financialStatementKind, priorFinancialMessages } from './copilot-financial-evidence.ts';
import { identityOf, matchesIdentity, normalizeCurrency, quoteUnitPattern, readPrices, scenarioQuantity } from './copilot-reward-risk.ts';
import type { ReplyBlock } from './copilot-reply.ts';
import type { ReportedPosition } from './copilot-position.ts';

type Price = { value: number; currency?: string };
type ExitFill = { quantity: number; price: Price };
type Trade = {
  identity: NonNullable<ReturnType<typeof identityOf>> & { asset: string; side: 'long' | 'short' };
  entry: Price;
  quantity?: number;
  stop?: Price;
  fills: ExitFill[];
  fee?: number;
  unresolvedFill?: boolean;
};

const remaining = /\b(?:remaining|rest|remainder|ba+a?ki|bachi|bache)\b|बाकी|बची/iu;
const wantsResult = /\b(?:total|overall|combined|net|profit|loss|p\s*&\s*l|pnl|break even)\b|लाभ|नुकसान|कुल/iu;
const sellingAction = /\b(?:fill\w*|close\w*|sold|sell|buy back|book\w*|exit\w*|(?:stop|sl)(?:[- ]loss)?)\b|स्टॉप|बेच|निकास/iu;
const advice = /\b(?:recommend\w*|should i|tell me where|karna chahiye|hold or|signals?|setup)\b/iu;
const alternate = /\b(?:or|ya|versus|vs)\b|या/iu;
const conditional = /\b(?:if|would|could|suppose|imagine|hypothetical|maybe|agar|karu|karun)\b|अगर|यदि|मान लो/iu;
const correction = /\b(?:correction|actually|typo|corrected|sorry|nahi|nahin|instead)\b|सुधार|नहीं/iu;
const historicalClose = /\b(?:closed the rest|sold the rest|closed (?:the|my) (?:whole|entire) position|fully exited|rest (?:has )?filled|the (?:position|trade) is closed|nothing (?:is )?left|ba+a?ki sab book kar liya)\b/iu;
const changedTrade = /\b(?:i added|averaged (?:up|down)|i reopened|new position|new trade|pyramid(?:ed)?|added to (?:my|the) (?:position|long|short))\b/iu;
const otherTradingMechanics = /\b(?:inverse|quanto|coin[- ]margined|contracts?|options?)\b/iu;
const stopCue = /\b(?:SL|stop(?:[ -]loss)?)\b|स्टॉप/iu;
const number = String.raw`(?:\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\d,.]\d|[\d%])`;
const price = String.raw`(?<prefix>${quoteUnitPattern})?\s*(?<price>${number})\s*(?<suffix>${quoteUnitPattern})?(?!\w)`;
const quantity = String.raw`(?<quantity>${number})(?:\s+(?<asset>[a-z0-9]{2,15}))?`;
const englishFill = new RegExp(String.raw`\b(?:i\s+(?:already\s+)?(?:closed|sold|exited|booked|bought back)\s+${quantity}\s+(?:at|@)|${quantity.replace('quantity', 'filledQuantity').replace('asset', 'filledAsset')}\s+(?:were\s+)?(?:filled|closed|sold)\s+at)\s*${price}`, 'iu');
const romanFill = new RegExp(String.raw`(?<![\d.,−-])${quantity}\s+(?:at\s+)?${price}\s+(?:pe|par)\s+(?:book|close|exit)\s+(?:kar\s+li(?:ye|ya|ya tha|e)|ki(?:ya|ye))\b`, 'iu');
const priceAfterMarker = new RegExp(String.raw`(?:\bat\s+|@\s*)${price}`, 'iu');
const priceBeforeMarker = new RegExp(String.raw`(?<![\d.,−-])${price}\s+(?:pe|par)(?=\s|[,.!?]|$)`, 'iu');
const remainderQuantity = new RegExp(String.raw`^\s*(${number})(?=\s|[!?]|$)`, 'u');
const knownFee = /\b(\d+(?:\.\d+)?)\s*%\s+(?:(?:trading )?fees?\s+)?(?:per side|each side|on both sides|on entry and exit|dono (?:side|pe|par))\b|\bfees?\s+(?:is\s+|of\s+)?(\d+(?:\.\d+)?)\s*%\s+(?:per side|each side|on both sides)\b/giu;
const finalExitCorrection = new RegExp(String.raw`\b(?:final|last|second)\s+(?:modeled\s+)?(?:exit|fill)(?:\s+price)?(?:\s+for\s+(?:the\s+)?[a-z0-9]{2,15}(?:\s+(?:spot|futures?))?(?:\s+(?:long|short))?)?\s*(?:(?:now|is|was|to|at|should be)\s+|[:=]\s*)+${price}`, 'iu');
const modeledOpening = new RegExp(String.raw`\b(?<side>long|short)\s+${quantity}\s+(?:at|@)\s*${price}`, 'iu');
const firstLeg = new RegExp(String.raw`\b(?:exit|close|sell|cover)\s+(?<share>half|\d+(?:\.\d+)?\s*%)\s+at\s*${price}`, 'iu');
const secondLeg = new RegExp(String.raw`\b(?:and|then)\s+(?:exit\s+|close\s+|sell\s+|cover\s+)?(?<share>half|the rest|the remainder|\d+(?:\.\d+)?\s*%)\s+at\s*${price}`, 'iu');
const feeMention = /\b(?:fees?|commission)\b/iu;
const isModeledCorrection = (text: string) => correction.test(text) && wantsResult.test(text) && finalExitCorrection.test(text);

export function isPartialExitHistoryRequest(text: string) {
  return (remaining.test(text) && wantsResult.test(text) && sellingAction.test(text) || isModeledCorrection(text))
    && !advice.test(text) && !otherTradingMechanics.test(text);
}

const amount = (raw?: string) => Number(raw?.replaceAll(',', ''));
const validAmount = (value: number) => Number.isFinite(value) && value > 0 && value <= 1e12;

const modeledAmounts = new RegExp(String.raw`(?<![\d.,])${quantity}\s+(?:(?:at|@)\s*)?${price}`, 'iu');
const remainderMarker = /\b(?:and (?:the )?(?:remaining|rest|remainder)|aur (?:ba+a?ki|bachi|bache))\b|और बाकी/iu;

export function hypotheticalSpotSplit(text: string, position: ReportedPosition | null, language: ReplyLanguage) {
  if (!position || position.market !== 'spot' || position.status !== 'reported_open' || position.direction !== 'long'
    || position.incompatible || position.quantityInContracts || !position.pair || !position.entry || !position.quantity
    || !conditional.test(text) || !/\bgross\b|सकल/iu.test(text) || !sellingAction.test(text)
    || alternate.test(text) || advice.test(text) || /\b(?:not|nahi|after fees|net|including|actual fills?)\b|नहीं/iu.test(text)) return;
  const [first, rest, ...others] = text.split(remainderMarker);
  if (!first || !rest || others.length) return;
  const firstMatch = modeledAmounts.exec(first);
  const firstQuantity = amount(firstMatch?.groups?.quantity);
  if (!validAmount(firstQuantity) || firstQuantity >= position.quantity
    || firstMatch?.groups?.asset?.toUpperCase() !== position.pair.asset) return;
  const firstExit = quotedPrice(firstMatch);
  const finalExit = quotedPrice(priceAfterMarker.exec(rest) ?? priceBeforeMarker.exec(rest));
  if (!firstExit || !finalExit) return;
  const namedCurrencies = [...text.matchAll(/[$₹]|\b(?:USD[TC]?|INR|EUR|GBP)\b/giu)].map(match => normalizeCurrency(match[0]));
  const currencies = new Set([position.entryCurrency, firstExit.currency, finalExit.currency, ...namedCurrencies].filter(Boolean));
  if (currencies.size !== 1) return;
  const unit = [...currencies][0];
  const remainderQuantity = Number((position.quantity - firstQuantity).toPrecision(14));
  const statedRemainder = remainderQuantityAtExit(rest);
  if (statedRemainder !== undefined && statedRemainder !== remainderQuantity) return;
  const gross = (quantity: number, exit: number) => calculate('fee_pnl', { entry: position.entry!, exit, quantity, side: 'long', feePct: 0 }).values[0]!.value;
  const firstPnl = gross(firstQuantity, firstExit.value);
  const lastPnl = gross(remainderQuantity, finalExit.value);
  const format = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumSignificantDigits: 12 });
  const signed = (value: number) => (value > 0 ? '+' : '') + format.format(value) + ' ' + unit;
  const total = signed(firstPnl + lastPnl);
  const firstLeg = format.format(firstQuantity) + ' ' + position.pair.asset + ' @ ' + format.format(firstExit.value) + ' → ' + signed(firstPnl);
  const lastLeg = format.format(remainderQuantity) + ' ' + position.pair.asset + ' @ ' + format.format(finalExit.value) + ' → ' + signed(lastPnl);
  if (language === 'hinglish') return `Dono fills diye gaye prices par maan kar gross **${total}** hai.\n\n${firstLeg}\n\n${lastLeg}\n\nActual fill price ya quantity alag hui toh gross badlega. Fees net result ko badalengi.`;
  if (language === 'hi') return `दिए हुए भावों पर दोनों फ़िल मानें तो सकल नतीजा **${total}** है।\n\n${firstLeg}\n\n${lastLeg}\n\nअसली फ़िल की मात्रा या भाव बदलने पर सकल नतीजा बदलेगा। शुल्क शुद्ध नतीजे को बदलेंगे।`;
  return `If both legs fill as specified, gross P&L is **${total}**.\n\n${firstLeg}\n\n${lastLeg}\n\nDifferent fill prices or quantities would change the gross result. Fees would change the net result.`;
}

function remainderQuantityAtExit(text: string) {
  const stated = remainderQuantity.exec(text)?.[1];
  return stated === undefined ? undefined : amount(stated);
}

function quotedPrice(match?: RegExpExecArray | null): Price | undefined {
  const { prefix, price: raw, suffix } = match?.groups ?? {};
  const value = amount(raw);
  const first = normalizeCurrency(prefix);
  const second = normalizeCurrency(suffix);
  if (!validAmount(value) || first && second && first !== second) return;
  return { value, currency: first ?? second };
}

function splitExit(text: string) {
  const match = remaining.exec(text);
  return match ? [text.slice(0, match.index), text.slice(match.index + match[0].length)] as const : [text, ''] as const;
}

function reportedFill(text: string) {
  const [closed] = splitExit(text);
  const match = englishFill.exec(closed) ?? romanFill.exec(closed);
  if (!match) return;
  const earlier = closed.slice(0, match.index).split(/(?<!\d)[.!?]|[.!?](?!\d)|\n/u).at(-1) ?? '';
  if (conditional.test(earlier) || alternate.test(closed) || otherTradingMechanics.test(closed)) return;
  const filled = amount(match?.groups?.quantity ?? match?.groups?.filledQuantity);
  const price = quotedPrice(match);
  if (validAmount(filled) && price) return { quantity: filled, price };
}

function feeBasis(text: string) {
  const rates = [...text.matchAll(knownFee)].map(match => Number(match[1] ?? match[2]));
  const rate = rates[0];
  return rate !== undefined && rate >= 0 && rate <= 10 && rates.every(value => value === rate) ? rate : undefined;
}

function modeledExitReply(text: string, history: ChatMessage[], language: ReplyLanguage) {
  const revised = quotedPrice(finalExitCorrection.exec(text));
  if (!revised || alternate.test(text)) return;
  const identity = identityOf(text);
  if (!identity) return;
  const scenarios = history.flatMap(({ content }) => {
    if (financialStatementKind(content) !== 'modeled' || alternate.test(content) || otherTradingMechanics.test(content)) return [];
    const selected = identityOf(content);
    if (!selected || !matchesIdentity({ identity: selected }, identity)) return [];
    const opening = modeledOpening.exec(content);
    const first = firstLeg.exec(content);
    const second = secondLeg.exec(content);
    const entry = quotedPrice(opening);
    const firstExit = quotedPrice(first);
    const originalFinal = quotedPrice(second);
    const units = amount(opening?.groups?.quantity);
    const side = opening?.groups?.side?.toLowerCase();
    const share = (text?: string) => text?.toLowerCase() === 'half' ? 50 : Number(text?.replace('%', ''));
    const firstPct = share(first?.groups?.share);
    const finalShare = second?.groups?.share;
    const lastPct = /^the (?:rest|remainder)$/iu.test(finalShare ?? '') ? 100 - firstPct : share(finalShare);
    const fee = feeBasis(content);
    if (!entry || !firstExit || !originalFinal || !validAmount(units) || (side !== 'long' && side !== 'short')
      || firstPct <= 0 || lastPct <= 0 || firstPct + lastPct !== 100 || fee === undefined && feeMention.test(content)) return [];
    return [{ entry, firstExit, originalFinal, units, side, firstPct, fee }];
  });
  const copy = (en: string, roman: string, hi: string) => language === 'hinglish' ? roman : language === 'hi' ? hi : en;
  if (scenarios.length !== 1) return scenarios.length > 1 ? { text: copy('Which paper trade should I update? Give me its original entry or coin.',
    'Kaunsa paper trade update karun? Coin ya original entry bata do.', 'कौन सा पेपर ट्रेड बदलूँ? कॉइन या शुरुआती एंट्री बताइए।') } : undefined;
  const { entry, firstExit, originalFinal, units, side, firstPct, fee } = scenarios[0]!;
  const currencies = new Set([entry.currency, firstExit.currency, originalFinal.currency, revised.currency].filter(Boolean));
  if (currencies.size > 1) return { text: copy('What is the corrected exit price in the same currency as the original example?',
    'Original example ki currency mein corrected exit price kya tha?', 'मूल उदाहरण की मुद्रा में सही निकास भाव क्या था?') };
  const rate = feeBasis(text);
  if (feeMention.test(text) && /\d\s*%/u.test(text) && rate === undefined) return { text: copy('What fee applies to each side?',
    'Entry aur exit par kitni fee lagti hai?', 'एंट्री और निकास पर कितना शुल्क लगता है?') };
  const knownRate = rate ?? fee;
  const result = calculate('partial_exit', { entry: entry.value, quantity: units, firstExit: firstExit.value,
    firstPct, finalExit: revised.value, side, feePct: knownRate ?? 0 });
  const format = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumSignificantDigits: 12 });
  const unit = [...currencies][0];
  const withUnit = (value: number) => [format.format(value), unit].filter(Boolean).join(' ');
  const gross = withUnit(result.values[5]!.value);
  const net = withUnit(result.values[4]!.value);
  const fees = withUnit(result.values[3]!.value);
  const exit = withUnit(revised.value);
  const costs = knownRate === undefined ? copy('Fees were unspecified, so only the gross result is available.',
    'Fees nahi di thi, isliye yeh gross result hai.', 'शुल्क नहीं बताया गया था, इसलिए यह सकल नतीजा है।')
    : copy(`Fees on entry and both exits total ${fees}. Funding and slippage are excluded.`,
      `Entry aur dono exits ki fee ${fees} hai. Funding aur slippage isme nahi hain.`,
      `एंट्री और दोनों निकास का कुल शुल्क ${fees} है। फ़ंडिंग और स्लिपेज शामिल नहीं हैं।`);
  return { text: copy(
    `With the final paper exit corrected to ${exit}, the result is **${gross} gross${knownRate === undefined ? '' : ` and ${net} after fees`}**. ${costs}`,
    `Paper trade ka last exit ${exit} maan kar **${gross} gross${knownRate === undefined ? '' : ` aur fees ke baad ${net}`}**. ${costs}`,
    `पेपर ट्रेड का अंतिम निकास ${exit} मानने पर **${gross} सकल${knownRate === undefined ? '' : ` और शुल्क के बाद ${net}`}**। ${costs}`,
  ) };
}

function tradesFrom(history: ChatMessage[], probe: string) {
  const trades: Trade[] = [];
  for (const { content } of history) {
    const identity = identityOf(content);
    if (!identity || financialStatementKind(content) === 'modeled' || otherTradingMechanics.test(content)) continue;
    const filled = reportedFill(content);
    const { prices, ambiguous } = readPrices(content);
    // Complete trade descriptions establish distinct scenarios. Incomplete corrections must not seed a second trade.
    if (identity.asset && (identity.side === 'long' || identity.side === 'short') && prices.entry && !ambiguous && !filled
      && !correction.test(content) && financialStatementKind(content) === 'reported') {
      trades.push({ identity: { ...identity, asset: identity.asset, side: identity.side }, entry: prices.entry,
        stop: prices.stop, quantity: scenarioQuantity(content, identity), fee: feeBasis(content), fills: [] });
      continue;
    }
    const candidates = trades.filter(trade => matchesIdentity(trade, identity));
    if (!candidates.length) continue;
    if (candidates.length > 1 && !filled && !historicalClose.test(content) && !changedTrade.test(content) && !prices.entry) continue;
    if (candidates.length !== 1) {
      for (const trade of candidates) trade.unresolvedFill = true;
      continue;
    }
    const trade = candidates[0]!;
    const [reported] = splitExit(content);
    if (filled && !correction.test(reported)) {
      // Repeating the same fill can be a recap. Require clarification before adding it again.
      if (trade.fills.some(fill => fill.quantity === filled.quantity && fill.price.value === filled.price.value)) trade.unresolvedFill = true;
      else trade.fills.push(filled);
    } else if (correction.test(reported) && (filled || /\b(?:fill|exit|booked|closed)\b/iu.test(reported))
      || (historicalClose.test(reported) || changedTrade.test(reported)) && !conditional.test(reported)) {
      trade.unresolvedFill = true;
    } else if (prices.entry && !ambiguous && correction.test(content) && !trade.fills.length) {
      trade.entry = { ...prices.entry, currency: prices.entry.currency ?? trade.entry.currency };
    }
    if (filled || isPartialExitHistoryRequest(content)) trade.fee = feeBasis(content) ?? trade.fee;
  }
  const identity = identityOf(probe);
  return identity ? trades.filter(trade => matchesIdentity(trade, identity)) : [];
}

export async function partialExitHistoryReply(text: string, history: ChatMessage[], language: ReplyLanguage,
  readHistory?: () => Promise<ChatMessage[]>): Promise<{ text: string; block?: ReplyBlock } | undefined> {
  if (!isPartialExitHistoryRequest(text)) return;
  const prior = await priorFinancialMessages(history, readHistory);
  if (isModeledCorrection(text)) return modeledExitReply(text, prior, language);
  const candidates = tradesFrom(prior, text);
  const say = (english: string, roman: string, hindi: string) => language === 'hinglish' ? roman : language === 'hi' ? hindi : english;
  const reply = (text: string, block?: ReplyBlock) => ({ text, block });
  if (candidates.length > 1) return reply(say('Which trade are we using? Give me the coin and original entry so I can keep the fills separate.',
    'Kaunsa trade? Coin aur original entry bata do, taaki kisi aur trade ka fill isme na jodein.', 'कौन सा ट्रेड? कॉइन और शुरुआती एंट्री बताइए ताकि दोनों के फ़िल अलग रहें।'));
  const trade = candidates[0];
  if (!trade) {
    if (!reportedFill(text)) return;
    return reply(say('What was the original entry, side, and quantity for this trade?',
      'Is trade ki original entry, side aur quantity kya thi?', 'इस ट्रेड की शुरुआती एंट्री, दिशा और मात्रा क्या थी?'));
  }
  const filled = reportedFill(text);
  const [reported, remainder] = splitExit(text);
  const repeated = filled && trade.fills.some(fill => fill.quantity === filled.quantity && fill.price.value === filled.price.value);
  const fills = filled && !repeated ? [...trade.fills, filled] : trade.fills;
  if ((repeated || trade.unresolvedFill || !fills.length || !filled && sellingAction.test(reported) && !conditional.test(reported))) {
    return reply(say('Which fills have already happened? Give me their quantities and fill prices so I can separate them from the remaining exit.',
      'Kaunse fills ho chuke hain? Unki quantity aur price bata do, phir baaki exit ka hisaab alag karte hain.',
      'कौन से फ़िल हो चुके हैं? उनकी मात्रा और भाव बताइए ताकि बाकी निकास का हिसाब अलग रहे।'));
  }
  if (!trade.quantity) return reply(say('What was the original quantity?', 'Original quantity kitni thi?', 'शुरुआती मात्रा कितनी थी?'));
  const closed = fills.reduce((quantity, fill) => quantity + fill.quantity, 0);
  const left = Number((trade.quantity - closed).toPrecision(14));
  const stated = remainderQuantity.exec(remainder)?.[1];
  if (left <= 0 || stated !== undefined && left !== amount(stated) || alternate.test(remainder)) return reply(say(
    'The quantities do not identify a single remaining amount. What is still left after the reported fills?',
    'Di hui quantities se baaki amount clear nahi hai. Fills ke baad kitni quantity bachi?', 'दी हुई मात्राओं से बची मात्रा स्पष्ट नहीं है। फ़िल के बाद कितनी मात्रा बची?'));
  const explicitExit = priceAfterMarker.exec(remainder) ?? priceBeforeMarker.exec(remainder);
  const stop = readPrices(remainder);
  const exit = stopCue.test(remainder) && !stop.ambiguous ? stop.prices.stop ?? trade.stop : quotedPrice(explicitExit);
  if (!exit || !validAmount(exit.value)) return reply(say('What price should I use for the remaining exit?',
    'Baaki quantity kis price par exit maanun?', 'बाकी मात्रा किस भाव पर निकलती मानूँ?'));
  const currencies = new Set([trade.entry.currency, exit.currency, ...fills.map(fill => fill.price.currency)].filter(Boolean));
  if (currencies.size > 1) return reply(say('Give the entry and fills in the same quote currency so I can combine them.',
    'Entry aur fills ek hi currency me bata do, tab total nikal sakta hoon.', 'कुल निकालने के लिए एंट्री और फ़िल एक ही मुद्रा में बताइए।'));
  const fee = feeBasis(text) ?? trade.fee;
  const pnl = (fill: ExitFill) => calculate('fee_pnl', { entry: trade.entry.value, exit: fill.price.value, quantity: fill.quantity,
    side: trade.identity.side, feePct: fee ?? 0 }).values[fee === undefined ? 0 : 2]!.value;
  const realized = fills.reduce((total, fill) => total + pnl(fill), 0);
  const projected = pnl({ quantity: left, price: exit });
  const combined = realized + projected;
  const format = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumSignificantDigits: 12 });
  const unit = [...currencies][0];
  const signed = (value: number) => `${value < 0 ? '−' : value > 0 ? '+' : ''}${format.format(Math.abs(value))}${unit ? ` ${unit}` : ''}`;
  const costs = fee === undefined ? say('Before fees, funding and slippage.', 'Fees, funding aur slippage ke pehle.', 'शुल्क, फ़ंडिंग और स्लिपेज से पहले।')
    : say(`Includes ${format.format(fee)}% fees on entry and exit. Funding and slippage are excluded.`,
      `Entry aur exit par ${format.format(fee)}% fee shamil hai. Funding aur slippage alag hain.`,
      `एंट्री और निकास पर ${format.format(fee)}% शुल्क शामिल है। फ़ंडिंग और स्लिपेज अलग हैं।`);
  const units = unit ? '' : say(' Amounts use the same currency as the prices you gave.',
    ' Amounts usi currency mein hain jisme prices diye hain.', ' रकम उसी मुद्रा में है जिसमें आपने भाव दिए हैं।');
  const asset = trade.identity.asset;
  const already = `${format.format(closed)} ${asset}`;
  const rest = `${format.format(left)} ${asset}`;
  const at = format.format(exit.value);
  const bookedAt = fills.length === 1 ? format.format(fills[0]!.price.value) : undefined;
  const prose = say(
    `The ${already} you reported closing${bookedAt ? ` at ${bookedAt}` : ''} come to **${signed(realized)}**. If the other ${rest} fill at ${at}, that adds **${signed(projected)}**, for **${signed(combined)}** overall.`,
    `${already}${bookedAt ? ` ${bookedAt} pe` : ''} book karne ka result **${signed(realized)}** hai. Baaki ${rest} agar ${at} par fill hote hain, unka **${signed(projected)}**. Dono mila kar **${signed(combined)}**.`,
    `आपके बताए ${already}${bookedAt ? ` के ${bookedAt} पर` : ''} बंद होने से **${signed(realized)}** का नतीजा है। अगर बाकी ${rest} का फ़िल ${at} पर हो, तो उसका **${signed(projected)}** और कुल **${signed(combined)}** होगा।`,
  );
  return reply(`${prose}\n\n${costs}${units}`, {
    kind: 'sequence', purpose: 'exposure', title: say('Partial exit breakdown', 'Partial exit ka hisaab', 'आंशिक निकास का हिसाब'),
    items: [
      { label: say('Reported fill', 'Book ho chuka', 'बताया गया फ़िल'), value: signed(realized),
        detail: `${already}${bookedAt ? ` @ ${bookedAt}` : ''}` },
      { label: say('If the rest fills', 'Agar baaki fill ho', 'अगर बाकी फ़िल हो'), value: signed(projected), detail: `${rest} @ ${at}` },
      { label: say('Combined if that happens', 'Tab total', 'तब कुल'), value: signed(combined), detail: costs },
    ],
  });
}
