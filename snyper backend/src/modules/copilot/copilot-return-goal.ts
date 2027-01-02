import { startsNewTopic, type ChatMessage, type ReplyLanguage } from './copilot-conversation.ts';
import type { ReplyBlock } from './copilot-reply.ts';

const amount = /(?<![\w.,−-])(?:([₹$€£¥]|(?:INR|USD|EUR|GBP|JPY|USDT|USDC)\s+))?\s*((?:\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(haza[ar]+|thousand|lakhs?|lacs?|crores?|k\b)?\s*([₹$€£¥]|\b(?:inr|rupees?|usd|dollars?|eur|euros?|gbp|jpy|usdt|usdc)\b)?(?![.,]\d)/giu;
const growth = /\b(?:turn|grow|make|double|reach|convert|ban(?:a\w*|ega)|pahunch\w*)\b/iu;
const interval = /\b(\d{1,3}|an?|one|two|three|four|five|six|ek|do|teen|char|chaar|paanch|chhe)[ -]+(hours?|ghant[ea]|days?|dino?|weeks?|haft[ea]|months?|mahin[ea]|years?|saal)\b/iu;
const relativeDeadline = /\b(?:by\s+(?:today|tomorrow|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:the\s+)?end\s+of\s+(?:this|next)\s+(?:week|month|year))|tomorrow)\b/iu;
const counts: Record<string, number> = { a: 1, an: 1, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, six: 6, chhe: 6 };
const refersBack = (text: string) => text.length < 200 && /\b(?:ke hisa[ab]+ se|ki baat karein|ki jagah|ke badle|what about|same (?:goal|target|for|with)|instead|is it possible with|what if (?:i (?:used|use|start)|we use))\b/iu.test(text);
const startingCapital = /\b(?:start(?:ing)? with|starting (?:capital|amount)(?: is| was| to)?|initial (?:capital|amount)(?: is| was| to)?)\s*[:=]?\s*$/iu;
const capitalRevision = /\b(?:start(?:ing)? with|starting (?:capital|amount)|initial (?:capital|amount))\b/iu;
type GoalCurrency = 'USD' | 'INR';

function currency(unit: string | undefined): GoalCurrency | undefined {
  const value = unit?.trim() ?? '';
  if (/^(?:\$|usd|dollars?)$/i.test(value)) return 'USD';
  if (/^(?:₹|inr|rupees?)$/i.test(value)) return 'INR';
}

function readAmounts(text: string) {
  return [...text.matchAll(amount)].flatMap(match => {
    const [, prefix, raw, scale, suffix] = match;
    const parsed = Number(raw?.replaceAll(',', ''));
    const factor = !scale ? 1 : /^crore/i.test(scale) ? 1e7 : /^(?:lakh|lac)/i.test(scale) ? 1e5 : 1e3;
    const prefixCurrency = currency(prefix);
    const suffixCurrency = currency(suffix);
    if ((prefix && !prefixCurrency) || (suffix && !suffixCurrency)
      || (prefixCurrency && suffixCurrency && prefixCurrency !== suffixCurrency)) return [];
    const unit: GoalCurrency | undefined = prefixCurrency ?? suffixCurrency ?? (scale && /^(?:haz|la[kc]|crore)/i.test(scale) ? 'INR' : undefined);
    const percent = /^\s*(?:%|percent\b)/iu.test(text.slice(match.index! + match[0].length));
    const negative = /[−-]\s*(?:₹|\$)?\s*$/u.test(text.slice(0, match.index));
    return !percent && !negative && Number.isFinite(parsed) && parsed > 0 && parsed * factor <= 1e12 ? [{ value: parsed * factor, unit, match }] : [];
  });
}

function readHorizon(text: string) {
  const duration = interval.exec(text);
  if (!duration) return relativeDeadline.exec(text)?.[0];
  const count = duration[1]!.toLowerCase();
  const unit = duration[2]!.toLowerCase();
  const length = counts[count] ?? Number(count);
  const period = /^(?:hour|ghant)/.test(unit) ? 'hour' : /^(?:day|din)/.test(unit) ? 'day'
    : /^(?:week|haft)/.test(unit) ? 'week' : /^(?:month|mahin)/.test(unit) ? 'month' : 'year';
  return length > 0 ? `${length} ${period}${length === 1 ? '' : 's'}` : undefined;
}

function calculateGoal(start: number, target: number, currency: GoalCurrency, horizon?: string) {
  const multiplier = target / start;
  return { start, target, currency, multiplier, requiredReturn: (multiplier - 1) * 100, horizon };
}

export function readReturnGoal(text: string) {
  if (!growth.test(text)) return null;
  const values = readAmounts(text);
  for (const [index, first] of values.entries()) {
    const second = values[index + 1];
    if (!second) continue;
    const connector = text.slice(first.match.index! + first.match[0].length, second.match.index!);
    const back = /^\s*from\s*$/iu.test(connector);
    const front = /^\s*(?:to|into|se|→)\s*$/iu.test(connector);
    const timed = /^\s*ko(?:\s+(?:me|mein))?\s*$/iu.test(connector.replace(interval, '').replace(/\s+/g, ' '));
    if (!back && !front && !timed) continue;
    const [start, target] = back ? [second, first] : [first, second];
    if (target.value <= start.value || (!start.unit && !target.unit)
      || start.unit && target.unit && start.unit !== target.unit) continue;
    return calculateGoal(start.value, target.value, start.unit ?? target.unit!, readHorizon(text));
  }
  return null;
}

const hindiMoneyWords: Record<string, string> = { एक: '1', दो: '2', तीन: '3', चार: '4', पाँच: '5', पांच: '5', दस: '10', पंद्रह: '15', पन्द्रह: '15', बीस: '20', पच्चीस: '25', पचास: '50', डेढ़: '1.5', ढाई: '2.5' };

export function asksToRecoverLoss(text: string) {
  return /\b(?:loss(?:es)?|lost)\b|नुकसान|घाटा/iu.test(text)
    && /\b(?:recover\w*|cover(?:\s*up)?|make (?:it|the money|my money) back|loss\s+wapas)\b|भरपाई|वापस (?:लान|पान)/iu.test(text);
}

export function readLossRecovery(text: string) {
  if (!asksToRecoverLoss(text) || /\b(?:if i (?:lose|lost)|what if|hypothetical|suppose|imagine|agar)\b|अगर मैं.*(?:खो|हार) जाऊं/iu.test(text)) return null;
  const normalized = text.replace(/[०-९]/gu, digit => String(digit.charCodeAt(0) - 0x0966))
    .replace(/(एक|दो|तीन|चार|पाँच|पांच|दस|पंद्रह|पन्द्रह|बीस|पच्चीस|पचास|डेढ़|ढाई)(?=\s+(?:ह[जज़ज़]+ार|लाख|करोड़))/gu, word => hindiMoneyWords[word]!)
    .replace(/ह[जज़ज़]+ार/gu, ' hazaar ').replace(/लाख/gu, ' lakh ').replace(/करोड़/gu, ' crore ')
    .replace(/रुपये|रुपए/gu, ' INR ');
  const amounts = readAmounts(normalized);
  if (amounts.length !== 2) return null;
  const [first, second] = amounts;
  const roles = amounts.map(({ match }, index) => {
    const previous = index === 1 ? first!.match.index! + first!.match[0].length : 0;
    const next = index === 0 ? second!.match.index! : normalized.length;
    const before = normalized.slice(previous, match.index!).trimEnd();
    const after = normalized.slice(match.index! + match[0].length, next).trimStart();
    const capital = /(?:\b(?:remaining |current |trading )?capital\b|पू[ँं]जी)\s*(?:is|है)?\s*[:=]?$/iu.test(before)
      || /^(?:(?:of|ka|की|का)\s+)?(?:\b(?:capital|left|remaining)\b|पू[ँं]जी|बचे)/iu.test(after);
    const loss = /(?:\b(?:lost|loss(?:es)?)\b|नुकसान|घाटा)\s*(?:of|is|था|है)?\s*[:=]?$/iu.test(before)
      || /^(?:(?:ka|ke|का|के)\s+)?(?:\b(?:trading )?loss\b|नुकसान|घाटा)/iu.test(after);
    return capital === loss ? undefined : capital ? 'capital' : 'loss';
  });
  const start = amounts[roles.indexOf('capital')];
  const loss = amounts[roles.indexOf('loss')];
  if (!start || !loss || (!start.unit && !loss.unit) || (start.unit && loss.unit && start.unit !== loss.unit)) return null;
  return { ...calculateGoal(start.value, start.value + loss.value, start.unit ?? loss.unit!), loss: loss.value };
}

export function lossRecoveryCoaching(goal: NonNullable<ReturnType<typeof readLossRecovery>>, language: ReplyLanguage) {
  const locale = goal.currency === 'INR' ? 'en-IN' : 'en-US';
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: goal.currency, minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const [capital, loss, balance] = [goal.start, goal.loss, goal.target].map(value => money.format(value));
  const gain = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(goal.requiredReturn) + '%';
  if (language === 'hi') return `${loss} का loss है और अभी ${capital} capital है। उसी capital से पूरा loss cover करने के लिए, costs से पहले balance ${balance} तक ले जाना होगा। यानी करीब **${gain} gain**। इसे अगले trades का target बनाने से बाकी capital भी जोखिम में पड़ सकता है।\n\nपहले जो capital बचा है, उसे बचाने पर ध्यान दीजिए। पहला loss वाला trade देखिए। अगर उसके बाद दोबारा trade लिया था, दोनों की entry की वजह लिखिए।\n\n**अगला trade setup देखकर लिया था या पिछला loss cover करने की जल्दी में?**`;
  if (language === 'hinglish') return `${loss} ka loss hai aur ab ${capital} capital hai. Isi capital se poora loss cover karne ke liye, costs se pehle balance ${balance} tak le jaana hoga. Yaani lagbhag **${gain} gain**. Ise next trades ka target banaoge, toh bacha hua capital bhi risk mein aa sakta hai.\n\nPehle jo capital bacha hai, use bachane pe focus karo. Pehle loss wala trade dekho. Agar uske baad dobara trade liya tha, dono entries ki wajah likho.\n\n**Agla trade setup dekh kar liya tha, ya pichhla loss cover karne ki jaldi mein?**`;
  return `You’re down ${loss} and have ${capital} left. Making back the full loss from that capital would mean reaching ${balance}, a gain of about **${gain}** before costs. Making that the goal for your next trades can put the remaining capital at risk.\n\nStart with the first losing trade you can review. If you traded again afterwards, write down why you took each trade.\n\n**Did the next trade meet your usual setup, or did getting the money back make it feel urgent?**`;
}

export function lossRecoverySizeReview(text: string, language: ReplyLanguage) {
  const change = /\b(?:i (?:increased|raised|upped) (?:the |my )?size|i sized up|(?:maine|main ne)\b[^.!?\n]{0,30}\bsize badha(?:ya| diya))\b|मैंने[^।!?\n]{0,32}\bsize\s+बढ़ा/iu;
  const reason = /\b(?:because|kyunki|taaki)\b[^.!?\n]{0,45}\b(?:recover|cover|make it back|win it back)\b|(?:क्योंकि|ताकि)[^।!?\n]{0,45}\b(?:recover|cover)\b/iu;
  if (!change.test(text) || !reason.test(text) || /[?？]|\b(?:didn['’]t|not|nahi|never|might|maybe)\b|नहीं|शायद/iu.test(text)) return;
  if (language === 'hi') return 'आपने वजह बता दी। Loss जल्दी वापस लाने के लिए आपने trade का size बढ़ाया। अपने notes में दो चीज़ें साथ लिखिए। Plan में कितना size था और आपने कितना लिया? अगर setup वही था, तो बदलाव recovery के दबाव में हुआ। अगला order देने से पहले उसी पल को review कीजिए।';
  if (language === 'hinglish') return 'Aapne reason bataya. Loss jaldi recover karne ke liye size badhaya. Journal mein planned size aur actual size side by side likhiye. Agar setup mein kuch naya nahi tha, toh size badhane ka reason plan nahi, recovery ka pressure tha. Agla order dene se pehle us moment ko review kijiye.';
  return 'You identified what changed: you took a bigger position because you wanted the loss back quickly. Write down the planned size next to the size you actually took. If the setup hadn’t changed, that difference shows where the recovery pressure overrode your plan. Review that decision before placing another order.';
}

export type ReturnGoal = NonNullable<ReturnType<typeof readReturnGoal>>;

function applyGoalFollowup(goal: ReturnGoal, text: string) {
  const horizon = readHorizon(text);
  const withoutDeadline = text.replace(interval, '').replace(relativeDeadline, '');
  if (horizon && readHorizon(withoutDeadline)) return null;
  const amounts = readAmounts(withoutDeadline);
  const capital = amounts.find(({ match }) => startingCapital.test(withoutDeadline.slice(0, match.index)));
  if (capital && (amounts.length !== 1 || (capital.unit && capital.unit !== goal.currency) || capital.value >= goal.target)) return null;
  if (!capital && (amounts.length || capitalRevision.test(text))) return null;
  if (!capital && !horizon) return goal;
  return calculateGoal(capital?.value ?? goal.start, goal.target, goal.currency, horizon ?? goal.horizon);
}

export function returnGoalContext(history: ChatMessage[]) {
  const turns = history.filter(message => message.role === 'user');
  const latest = turns.at(-1)?.content ?? '';
  const current = readReturnGoal(latest);
  let prior: ReturnGoal | null = null;
  if (!current && !startsNewTopic.test(latest)) {
    for (const { content } of turns.slice(-5, -1)) {
      prior = readReturnGoal(content) ?? (prior && refersBack(content) && !startsNewTopic.test(content) ? applyGoalFollowup(prior, content) : null);
    }
  }
  const followup = Boolean(prior && refersBack(latest));
  const revised = prior && followup ? applyGoalFollowup(prior, latest) : prior;
  return { current, prior: revised, assetFollowup: followup,
    unresolvedRevision: Boolean(prior && followup && !revised && (capitalRevision.test(latest) || readHorizon(latest))),
    revisedCapital: Boolean(revised && prior && revised.start !== prior.start),
    revisedHorizon: Boolean(revised && prior && revised.horizon !== prior.horizon) };
}

export function returnGoalEvidence(goal: ReturnGoal): { block: Extract<ReplyBlock, { kind: 'metrics' }>; math: string } {
  const number = new Intl.NumberFormat(goal.currency === 'INR' ? 'en-IN' : 'en-US', { maximumSignificantDigits: 8 });
  const money = new Intl.NumberFormat(goal.currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: goal.currency, minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const multiple = `${number.format(goal.multiplier)}×`;
  const required = `${number.format(goal.requiredReturn)}%`;
  return {
    math: `${money.format(goal.start)} → ${money.format(goal.target)} requires ${multiple} capital, a ${required} total return before costs${goal.horizon ? ` ${/^\d/.test(goal.horizon) ? 'in ' : ''}${goal.horizon}` : ''}.`,
    block: { kind: 'metrics', purpose: 'return_goal', title: 'Goal reality check', description: 'Required growth before trading costs.',
      metrics: [{ label: 'Starting capital', value: money.format(goal.start) }, { label: 'Target capital', value: money.format(goal.target) },
        { label: 'Capital multiple', value: multiple }, { label: 'Required return', value: required },
        ...(goal.horizon ? [{ label: 'Time limit', value: goal.horizon }] : [])] },
  };
}
