import type { ReplyLanguage } from './copilot-conversation.ts';
import type { FuturesObservation } from './copilot-futures.ts';
import type { MarketSnapshot, SpotQuote } from './copilot-market.ts';
import { asksForPositionManagement, positionQuestion, type ReportedPosition } from './copilot-position.ts';
import type { ReplyBlock } from './copilot-reply.ts';

type Insight = Extract<ReplyBlock, { kind: 'position_insight' }>;
type Pnl = Extract<ReplyBlock, { kind: 'position_pnl' }>;
type Reference = NonNullable<Insight['reference']>;

export function positionMarketReference(spot: SpotQuote | null, futures: FuturesObservation | null): Reference | undefined {
  if (futures?.mark) return { price: futures.mark.markPrice, source: 'Binance Futures mark', asOf: new Date(futures.mark.time).toISOString() };
  return spot ? { ...spot, source: 'Binance Spot' } : undefined;
}

function positionCurrency(position: ReportedPosition): Pnl['currency'] {
  if (position.currency === 'INR') return position.fx !== undefined ? 'INR' : position.entryCurrency ?? 'USDT';
  return position.currency ?? position.entryCurrency ?? 'USDT';
}

export function positionSizeConflict(position: ReportedPosition) {
  const { market, quantity, entry, margin, marginCurrency, leverage, incompatible } = position;
  if (market !== 'futures' || incompatible || !quantity || !entry || !margin || !leverage || marginCurrency === 'INR') return null;
  const marginExposure = margin * leverage;
  const quantityExposure = quantity * entry;
  // Buffer for rounded margin and approximate USD/USDT equivalence. These inputs imply the same entry notional only in a simple linear model.
  return Math.abs(marginExposure - quantityExposure) > Math.max(marginExposure, quantityExposure) * 0.05
    ? { marginExposure, quantityExposure } : null;
}

export function shortTargetQuestion(text: string, position: ReportedPosition, language: ReplyLanguage) {
  const relative = /\b(?:above|higher than)\s+(?:the\s+)?entry\b|\bentry\s+(?:se\s+)?[^!?\n]{0,20}\b(?:upar|above)\b/iu;
  if (position.direction !== 'short' || !relative.test(text) || !/\b(?:target|take[- ]?profit)\b/iu.test(text)) return null;
  if (language === 'hinglish') return 'Short mein underlying price entry ke upar jaaye toh woh position ke against move hai. Kya tumhara matlab entry se neeche ka price tha, ya margin par leveraged return? Agar position long thi, direction confirm kar do.';
  if (language === 'hi') return 'शॉर्ट में एंट्री से ऊपर का भाव पोज़िशन के ख़िलाफ़ जाता है। क्या आपका मतलब एंट्री से नीचे का भाव था, या मार्जिन पर लीवरेज वाला रिटर्न? अगर पोज़िशन लॉन्ग थी, तो दिशा स्पष्ट करें।';
  return 'A price above entry moves against a conventional short. Did you mean a price below entry, a leveraged return on margin, or that the position was actually long?';
}

export function estimatePositionPnl(position: ReportedPosition, reference?: Reference): Pnl | undefined {
  if (!reference || position.incompatible || positionSizeConflict(position) || position.entry === undefined
    || position.quantity === undefined || !position.direction || position.status === 'spot_sale') return undefined;
  const { quantity, entry, direction, fee, fx } = position;
  const asset = position.pair?.asset ?? 'Asset';
  const currency = positionCurrency(position);
  const multiplier = currency === 'INR' ? fx! : 1;
  const perUnit = (reference.price - entry) * (direction === 'short' ? -1 : 1) * multiplier;
  const gross = perUnit * quantity;
  const feeCurrency = fee?.currency ?? position.entryCurrency ?? 'USDT';
  const feeRate = feeCurrency === 'INR' ? currency === 'INR' ? 1 : fx !== undefined ? 1 / fx : undefined : multiplier;
  const fees = fee !== undefined && feeRate !== undefined ? fee.amount * (fee.basis === 'per_side' ? 2 : 1) * feeRate : undefined;
  const net = fees === undefined ? undefined : gross - fees;
  const conditional = position.market === 'unspecified' || (position.market === 'spot' && direction === 'short');
  const assumptions: string[] = [];
  if (conditional) assumptions.push(direction === 'short'
    ? 'Models a short using the public Spot price as a proxy for the buyback. Confirm the instrument before interpreting this estimate.'
    : 'Models a long using the public Spot price. Confirm the instrument before interpreting this estimate.');
  else if (position.market === 'futures') assumptions.push('Uses the public Binance USDT perpetual mark price and a linear contract. Your fill and funding can change the result.');
  else if (position.market === 'margin') assumptions.push('Uses the public Spot price as an execution reference. Borrow interest is excluded.');
  if (position.entryCurrency === 'USD' || currency !== 'USDT' || feeCurrency === 'USD') {
    assumptions.push('Uses 1 USDT ≈ 1 USD. Actual stablecoin and conversion rates can differ.');
  }
  if (fee?.basis === 'unspecified' && fees !== undefined) {
    const format = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { maximumSignificantDigits: 9 });
    assumptions.push(`Treats the flat fee as the total. If charged on each side, the estimated net would be ${format.format(gross - 2 * fees)} ${currency}.`);
  } else if (fee?.basis === 'per_side' && fees !== undefined) assumptions.push('Applies the reported fee twice, once at entry and once at exit.');
  if (fees === undefined) assumptions.push(fee ? 'A conversion rate is needed to subtract the reported fee.' : 'Fees are unknown, so this shows the gross estimate.');
  if (position.currency === 'INR' && fx === undefined) assumptions.push('An INR-per-USD rate is needed to show the estimate in INR.');
  if (position.margin !== undefined && position.market === 'futures') assumptions.push('The reported margin is separate from P&L. Quantity already measures the exposure.');
  assumptions.push('Uses a public reference price. Actual fills, costs and realized P&L can differ.');
  return { kind: 'position_pnl', title: 'Estimated P&L', asset, quantity, perUnit, gross, fees, net, currency,
    rate: currency === 'INR' ? fx : undefined, conditional, assumptions: assumptions.slice(0, 6) };
}

function marketContext(snapshot: MarketSnapshot, position: ReportedPosition, advanced: boolean): Extract<ReplyBlock, { kind: 'position_market' }> {
  const items: Extract<ReplyBlock, { kind: 'position_market' }>['items'] = [];
  const trend = snapshot.structure;
  const opposite = position.direction && (position.direction === 'short' && trend === 'rising' || position.direction === 'long' && trend === 'falling');
  if (trend) items.push({ label: position.market === 'futures' ? 'Underlying Spot trend' : 'Market trend',
    meaning: trend === 'mixed' ? 'Recent highs and lows show mixed direction.' :
      `Recent highs and lows have moved ${trend === 'rising' ? 'higher' : 'lower'}.${opposite ? ' A continuation would work against the reported position.' : ''}`,
    detail: 'Compares the highs and lows of two groups of seven closed candles.' });
  if (snapshot.simpleRsi !== undefined) items.push({ label: 'Momentum',
    meaning: snapshot.simpleRsi > 55 ? 'Recent gains have outweighed recent losses.' : snapshot.simpleRsi < 45 ? 'Recent losses have outweighed recent gains.' : 'Recent gains and losses have been relatively balanced.',
    detail: `14-period RSI: ${snapshot.simpleRsi.toFixed(1)}. RSI summarizes the balance of gains and losses and can stay elevated or depressed in a trend.` });
  if (snapshot.averageTrueRange !== undefined && (advanced || items.length < 2)) items.push({ label: 'Typical range',
    meaning: 'Recent candle ranges show how far the price has tended to move over one period.',
    detail: `14-period average true range: ${new Intl.NumberFormat('en', { maximumSignificantDigits: 6 }).format(snapshot.averageTrueRange)} USDT.` });
  if (!items.length) items.push({ label: 'Market context', meaning: 'There are too few consecutive closed candles to characterize the trend or momentum.' });
  return { kind: 'position_market', title: 'Market context', timeframe: snapshot.interval, asOf: snapshot.asOf, items };
}

function management(position: ReportedPosition, conditional: boolean): Extract<ReplyBlock, { kind: 'position_management' }> {
  const reducing = position.direction === 'short' ? 'Buying back or reducing part of the short' : 'Closing part of the position';
  return { kind: 'position_management', title: 'What each choice changes', direction: position.direction,
    scenarios: [
      { label: 'Close', exposure: 0, detail: position.direction === 'short'
        ? 'A buyback or reduce-only close ends exposure on the quantity filled. The fill and fees determine the realized result.'
        : 'Closing the full quantity ends its exposure to price moves. The fill and fees determine the realized result.' },
      { label: 'Reduce', exposure: 50, detail: `${reducing} lowers how much future price moves affect your result. The example leaves half open.` },
      { label: 'Hold', exposure: 100, detail: 'Keeping the full position leaves both upside and giveback risk. Compare the current evidence with your original reason and exit rule.' },
    ],
    note: conditional ? 'These scenarios apply if the position is a borrowed short. A completed Spot sale has no short exposure to reduce.'
      : 'Educational scenarios. Actual fills can differ from the market reference.' };
}

export function positionReply(position: ReportedPosition, text: string, language: ReplyLanguage, evidence: {
  reference?: Reference; snapshot?: MarketSnapshot | null; advanced?: boolean;
}): { text: string; blocks: ReplyBlock[] } {
  const { reference, snapshot, advanced = false } = evidence;
  const asset = position.pair?.asset ?? 'Asset';
  if (position.status === 'spot_sale') {
    return {
      text: language === 'hinglish' ? `Apne ${asset} holdings bechna Spot sale hai. Realized profit ke liye original buy cost, sell fill aur fees chahiye.`
        : language === 'hi' ? 'अपनी होल्डिंग बेचने पर वास्तविक लाभ के लिए खरीद लागत, बिक्री भाव और शुल्क चाहिए।'
        : 'Selling coins you held is a Spot sale. To estimate the realized result, use their original purchase cost, your sale fill and fees.',
      blocks: [{ kind: 'trade_review', title: 'Spot sale', items: [
        { label: 'Purchase and sale prices', detail: 'Use what you originally paid and the price at which your sell order filled.' },
        { label: 'Realized result', detail: 'Subtract the original cost and trading fees from the sale proceeds for the quantity you sold.' },
      ] }],
    };
  }
  const short = position.direction === 'short';
  const conflict = position.market === 'spot' && short;
  const sizeConflict = positionSizeConflict(position);
  const move = reference && position.entry !== undefined && position.direction
    ? Math.sign((reference.price - position.entry) * (short ? -1 : 1)) : undefined;
  const pnl = estimatePositionPnl(position, reference);
  const part = positionQuestion(text) === 'partial';
  const managing = asksForPositionManagement(text) && !part;
  const missing = [
    !position.pair ? 'Trading pair' : undefined,
    position.entry === undefined ? 'Entry price' : undefined,
    conflict ? 'Spot sale or borrowed short?' : position.market === 'unspecified' ? 'Instrument' : undefined,
    position.quantityInContracts ? 'Asset quantity per contract' : position.quantity === undefined ? 'Position size' : undefined,
    position.currency === 'INR' && position.fx === undefined ? 'INR per USD' : undefined,
  ].filter(entry => entry !== undefined);
  const sourceNote = conflict ? 'Reported as Spot and Short. The public Spot quote is a price reference while the instrument is unresolved.'
    : position.incompatible ? 'This venue, contract or quote pair is outside the supported market references.'
    : position.market === 'unspecified' && reference ? 'Public Spot comparison. Confirm the instrument before using it to estimate an exit.'
    : !reference ? 'A compatible current market price could not be verified.' : undefined;
  const approximation = reference && position.entryCurrency === 'USD' ? 'This comparison uses 1 USDT ≈ 1 USD.' : undefined;
  const insight: Insight = { kind: 'position_insight', title: 'Position insight', asset,
    instrument: conflict || position.market === 'unspecified' ? undefined : position.market, direction: position.direction,
    entry: position.entry, entryCurrency: position.entryCurrency, reference,
    movement: conflict || move === undefined ? undefined : move > 0 ? 'favourable' : move < 0 ? 'unfavourable' : 'flat',
    quantity: position.quantity, leverage: position.leverage, stop: position.stop, missing,
    note: [sourceNote, approximation].filter(Boolean).join(' ') || undefined,
  };
  const target = shortTargetQuestion(text, position, language);
  if (target) return { text: target, blocks: [{ ...insight, note: undefined }] };
  if (sizeConflict) {
    const unit = position.entryCurrency ?? position.marginCurrency ?? 'USDT';
    const quote = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumSignificantDigits: 8 });
    const money = (value: number) => unit === 'USD' ? `$${quote.format(value)}` : `${quote.format(value)} ${unit}`;
    const margin = `${money(position.margin!)} × ${quote.format(position.leverage!)} = ${money(sizeConflict.marginExposure)}`;
    const quantity = `${quote.format(position.quantity!)} ${asset} × ${money(position.entry!)} = ${money(sizeConflict.quantityExposure)}`;
    return {
      text: language === 'hinglish' ? `Ek detail match nahi kar rahi. Ek hi entry aur linear Futures maan ke, margin se exposure lagbhag ${margin} banta hai. Agar quantity actual ${asset} hai, toh ${quantity} banta hai. Kya yeh ${asset} ki quantity hai ya contract units?`
        : language === 'hi' ? `एक एंट्री और लीनियर फ़्यूचर्स मानें तो मार्जिन से ${margin} का एक्सपोज़र बनता है। बताई गई मात्रा से ${quantity} बनता है। आपने ${asset} की मात्रा बताई है या कॉन्ट्रैक्ट की संख्या?`
        : `The size and margin imply different exposure. For a single-entry linear Futures position, margin implies about ${margin}. If the size is in coins, it implies ${quantity}. Is that the ${asset} quantity or the number of contracts?`,
      blocks: [{ ...insight, quantity: undefined, missing: ['Confirm asset quantity or contract units'],
        note: 'Reported margin, leverage and size imply different entry exposure. Resolve the units before estimating P&L.' }],
    };
  }
  if (position.quantityInContracts && /\b(?:contract|pnl|profit|loss|calculate)\w*\b/iu.test(text)) {
    return { text: language === 'hinglish' ? `Contract count se ${asset} quantity nikalne ke liye har contract mein kitna ${asset} hai, woh chahiye. Tumhare exchange ka contract multiplier kya hai?`
      : language === 'hi' ? `कुल ${asset} मात्रा निकालने के लिए प्रति कॉन्ट्रैक्ट ${asset} की मात्रा चाहिए। आपके कॉन्ट्रैक्ट का मल्टिप्लायर क्या है?`
        : `To convert the contract count to ${asset}, I need the amount of ${asset} per contract. What contract multiplier does your venue list?`, blocks: [insight] };
  }
  const scenario = managing;
  const calculation = position.pendingCalculation || part;
  const blocks: ReplyBlock[] = [];
  if (!calculation || !pnl || conflict || scenario || /\bentry\b/i.test(text) && position.continued) blocks.push(insight);
  if (pnl && calculation) blocks.push(blocks.length ? pnl : { ...pnl, reference });
  if (snapshot && !part && blocks.length < 3) blocks.push(marketContext(snapshot, position, advanced));
  if (scenario && (position.direction || position.entry) && blocks.length < 4) blocks.push(management(position, conflict));
  if (part && !conflict && blocks.length < 4) {
    const percentText = /\b(\d{1,3}(?:\.\d+)?)\s*%/.exec(text)?.[1];
    const percent = percentText ? Number(percentText) : 50;
    blocks.push({ kind: 'partial_exit', title: 'Partial exit explorer', asset, direction: position.direction, quantity: position.quantity,
      gross: pnl?.gross, net: position.fee?.basis === 'per_side' || position.fee?.basis === 'unspecified' ? undefined : pnl?.net,
      currency: pnl?.currency ?? positionCurrency(position), quoteCurrency: 'USDT',
      sensitivity: position.quantity === undefined || !position.direction ? undefined : position.quantity * (short ? -1 : 1),
      initialPercent: percent >= 0 && percent <= 100 ? percent : 50,
      note: 'Estimates use the same reference price for each unit. Where shown, allocated fees are proportional to the amount closed. Actual execution fees can differ.' });
  }
  const roman = language === 'hinglish';
  const hindi = language === 'hi';
  const lines: string[] = [];
  if (position.continued && position.entry !== undefined && /\b(?:entry\b[^.!?]{0,40}\b(?:nahi|nahin|not)|(?:sorry|actually|correction|correct entry|entry galat)\b[^.!?]{0,55}\bentry\b|correct entry)\b/iu.test(text)) {
    const number = new Intl.NumberFormat(language === 'hinglish' || hindi ? 'en-IN' : 'en-US', { maximumSignificantDigits: 9 }).format(position.entry);
    const entry = position.entryCurrency === 'USD' ? `$${number}` : position.entryCurrency ? `${number} ${position.entryCurrency}` : number;
    lines.push(roman ? `Samajh gaya. ${asset} ki corrected entry ${entry} hai.`
      : hindi ? `${asset} की सही एंट्री ${entry} है।` : `I’ll use ${entry} as the corrected ${asset} entry.`);
  }
  if (conflict) {
    lines.push(roman ? `Spot mein tumne apne ${asset} holdings sell kiye the ya margin se ${asset} borrow karke short kiya tha?`
      : hindi ? `क्या आपने अपनी ${asset} होल्डिंग बेची थी या मार्जिन पर ${asset} उधार लेकर शॉर्ट किया था?`
      : `Did you sell ${asset} you already owned on Spot, or borrow ${asset} on margin to open a short?`);
    if (pnl && calculation) lines.push(roman ? 'Agar ye borrowed short tha, estimate neeche hai. Spot holdings bechi thi toh original buy cost se profit nikalta hai.'
      : hindi ? 'अगर यह उधार लेकर किया गया शॉर्ट था, तो नीचे उसका अनुमान है।' : 'The estimate applies if this was a borrowed short. A sale of holdings would use your original purchase cost.');
  } else if (part) {
    lines.push(roman ? 'Jitna close karoge, utna exposure kam hoga. Baaki quantity ka result market ke saath badalta rahega.'
      : hindi ? 'जितनी मात्रा बंद होगी, उतना जोखिम कम होगा। बाकी मात्रा पर भाव बदलने का असर रहेगा।'
      : 'A partial exit reduces how much future price moves affect the result. Use the explorer to see what stays open.');
  } else if (calculation && pnl) {
    lines.push(roman ? 'Tumhari entry aur recent market reference se yeh estimate bana hai. Fill price aur fees se final result badal sakta hai.'
      : hindi ? 'यह अनुमान आपकी एंट्री और हाल के बाज़ार भाव पर आधारित है। वास्तविक भाव और शुल्क से नतीजा बदल सकता है।'
      : 'Here’s the estimate using your entry and the latest public market reference. Your fill and costs determine the realized result.');
  } else if (move !== undefined) {
    const relation = move === 0 ? 'at' : (move > 0) === short ? 'below' : 'above';
    lines.push(roman ? `${asset} ka market price tumhari entry ${relation === 'at' ? 'ke barabar' : relation === 'below' ? 'se neeche' : 'se upar'} hai.${move === 0 ? '' : ` Ye move tumhari ${short ? 'short' : 'long'} ke ${move > 0 ? 'favour mein' : 'against'} gaya hai.`}`
      : hindi ? `${asset} का बाज़ार भाव आपकी एंट्री ${relation === 'at' ? 'के बराबर' : relation === 'below' ? 'से नीचे' : 'से ऊपर'} है।`
      : `${asset} is ${relation} your reported entry${move === 0 ? '.' : `, a ${move > 0 ? 'favourable' : 'unfavourable'} move for the ${short ? 'short' : 'long'} you described.`}`);
  } else {
    lines.push(position.market === 'futures' && !reference ? roman ? 'Futures ka current mark price verify nahi hua. Tumhari entry aur baaki details neeche hain.'
      : hindi ? 'फ़्यूचर्स मार्क प्राइस सत्यापित नहीं हो सका। आपने जो जानकारी दी है, वह नीचे है।'
      : 'The current Futures mark price couldn’t be verified. Your reported position details are below.'
      : roman ? 'Tumhari position ki details neeche hain. Estimate ke liye compatible market reference aur entry chahiye.'
      : hindi ? 'आपकी बताई पोज़िशन नीचे है। अनुमान के लिए एंट्री और उसी बाज़ार का भाव चाहिए।'
      : 'The card shows the details you shared. An estimate needs your entry and a compatible market reference.');
  }
  if (scenario && !conflict) {
    const plan = position.exitRule || position.stop !== undefined;
    lines.push(roman ? plan ? 'Abhi ka market apne original exit rule ke saath compare karo. Neeche har option ka exposure diya hai.'
      : 'Hold karne par market move se open profit badh bhi sakta hai aur kam bhi ho sakta hai. Neeche dekho close ya reduce karne par kitna exposure bachega.'
      : hindi ? 'पूरा एग्ज़िट, आंशिक एग्ज़िट और होल्ड करने से आगे का जोखिम अलग रहता है।'
      : plan ? 'Compare the market with the exit rule you reported. Each choice changes how much future movement affects this position.'
      : 'Holding leaves the full position exposed to gains and losses. Compare that giveback risk with the exposure after a full or partial close.');
  }
  if (!conflict) {
    if (position.market === 'unspecified' && !part) lines.push(roman ? 'Ek cheez confirm karo, ye Spot, margin ya Futures hai?'
      : hindi ? 'यह स्पॉट, मार्जिन या फ्यूचर्स है?' : 'Is this Spot, margin, or Futures?');
    else if (calculation && position.entry === undefined && !part) lines.push(roman ? `${asset} ki entry kis price par thi?`
      : hindi ? 'आपकी एंट्री किस भाव पर हुई थी?' : `What was your ${asset} entry price?`);
    else if (calculation && position.quantity === undefined && !part) lines.push(roman ? `Kitne ${asset} ki position hai?`
      : hindi ? 'पोज़िशन में कितनी मात्रा है?' : `How many units of ${asset} are in the position?`);
    else if (calculation && position.currency === 'INR' && position.fx === undefined) lines.push(roman ? 'INR conversion ke liye 1 USD ka kaunsa rate use karun?'
      : hindi ? 'रुपयों में बदलने के लिए 1 USD का कौन-सा भाव लें?' : 'What INR-per-USD conversion rate should I use?');
  }
  return { text: lines.join('\n\n'), blocks };
}
