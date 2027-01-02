import type { ChatMessage, ReplyLanguage } from './copilot-conversation.ts';
import { identityOf, readPrices } from './copilot-reward-risk.ts';
import { financialStatementKind, priorFinancialMessages } from './copilot-financial-evidence.ts';

const capitalLabel = /\b(?:trading capital|capital)\b|ट्रेडिंग पूँजी|ट्रेडिंग पूंजी|पूँजी|पूंजी/iu;
const disclosure = /\b(?:my|mera|meri|mere|apna)\b[^.!?]{0,35}\bcapital\b|मेरी\s+(?:(?:बताई|बतायी|मौजूदा|शुरुआती)\s+)?(?:ट्रेडिंग\s+)?पू[ँं]जी/iu;
const riskLabel = /\brisk(?: per trade| tolerance| limit| budget)?\b|जोखिम/iu;
const previous = /\b(?:original|initial|earlier|previous|first|starting|pehl[aei]|pichl[aei])\b|पिछल|पहले|शुरुआती/iu;
const current = /\b(?:current|latest|now|ab|aaj|updated)\b|अब|मौजूदा/iu;
const compare = /\b(?:compare|changed|difference|dropped|decline|change|down|kam|farak|faraq)\b|अंतर|कितनी कम/iu;
const question = /\?|\b(?:what|how much|tell me|recall|remind|compare|calculate|kitn[aeiou]|kya|batao?|nikaal)\b|कितना|कितनी|बताइए|क्या/iu;
const hypothetical = /\b(?:suppose|imagine|hypothetical|paper|practice|example|demo|pretend|if|agar|maan lo|man lo)\b|काल्पनिक|मान लो|अगर/iu;
const uncertain = /\b(?:maybe|might be|one of|whether|probably|around|about|approximately|roughly|ya phir|shayad|lagbhag)\b|लगभग|शायद/iu;
const revision = /\b(?:ab|now|actually|changed|updated|remaining|revis\w+|correct\w+|sorry|instead|reh gaya|bach gaya|aage se)\b|अब|सुधार/iu;
const denominations = 'INR|USD|USDT|USDC|EUR|GBP|JPY|BTC|ETH|rupees?|dollars?|euros?';
const amountToken = String.raw`(?<prefix>[₹$€£¥]|(?:${denominations})\s+)?\s*(?<number>(?:\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(?<scale>crores?|lakhs?|lacs?|haza[ar]+|thousand|k\b)?\s*(?<suffix>[₹$€£¥]|\b(?:${denominations})\b)?(?![\w.,]\d|[\w%])`;
const units: Record<string, string> = { '₹': 'INR', rupee: 'INR', rupees: 'INR', '$': 'USD', dollar: 'USD', dollars: 'USD',
  '€': 'EUR', euro: 'EUR', euros: 'EUR', '£': 'GBP', '¥': 'JPY' };
const currency = (unit?: string) => unit && (units[unit.trim().toLowerCase()] ?? unit.trim().toUpperCase());
type Capital = { value: number; currency?: string };
type Entry = { asset: string; market?: string; side?: string; price: { value: number; currency?: string } };

const percentage = String.raw`(?<![\d.,+−-])(\d+(?:\.\d+)?)\s*(?:%|percent\b|प्रतिशत)`;
const riskPercent = new RegExp(String.raw`${percentage}\s*(?:ka\s+|ke\s+|of\s+)?(?:${riskLabel.source})|(?:${riskLabel.source})\s*(?:(?:of|is|at|hai)\s+|[:=]\s*)?${percentage}`, 'giu');
const directPct = /\b(?:what is|calculate|how much is)\s+(\d+(?:\.\d+)?)\s*(?:%|percent\b)\s+of\b/iu;
const entryLabel = /(?<![\p{L}\p{N}-])entry(?: price)?\b|एंट्री/iu;
const entryReference = /\b(?:my|mine|i (?:gave|said|shared|reported)|earlier|prior|previous|stated|reported|was|thi|pichl\w*|batay\w*)\b|पिछली|बताई|क्या थी/iu;
const stopReference = /\b(?:its|that(?: trade| one)?(?:'s)?|for that trade|uska|iska|uske|iske)\b[^.!?]{0,45}\b(?:stop(?:[ -]loss)?|sl)\b|उसका\s+स्टॉप/iu;
const calculateStop = /\b(?:calculat\w*|compute|work out|nikaal|hisa[ab]+)\b|हिसाब/iu;
const referenceStop = (text: string) => stopReference.test(text) && calculateStop.test(text);
const advice = /\b(?:should i|where (?:should|to)|recommend\w*|suggest\w*|best|ideal|entry now|signal|setup|chahiye|set karu)\b|लगाना चाहिए/iu;
const otherTask = /\b(?:and|also|aur|plus)\s+(?:why|how|explain|show|what|give|tell|check|kya|batao?|samjha\w*)\b|\?\s*\p{L}/iu;

function percentages(text: string) {
  return [...text.matchAll(riskPercent)].map(item => Number(item[1] ?? item[2]));
}

const capitalAmount = new RegExp(String.raw`(?:${capitalLabel.source})\s*(?:(?:is|was|of|at|to|now|hai|है|का)\s+|[:=]\s*)*${amountToken}`, 'giu');
const amountOfCapital = new RegExp(String.raw`(?<![\p{L}\p{N}.,−-])${amountToken}\s+(?:of\s+)?(?:${capitalLabel.source})`, 'giu');

function readCapital(text: string): Capital[] {
  const figures = [...text.matchAll(capitalAmount), ...text.matchAll(amountOfCapital)];
  return figures.flatMap(match => {
    const tail = text.slice(match.index! + match[0].length);
    if (/^\s*(?:[,\.]\d|%|percent\b|प्रतिशत|or\s+\d|ya\s+\d|से\s+\d|[-–]\s*\d|nahi\b|nahin\b|not\b|नहीं)/iu.test(tail)) return [];
    const { prefix, suffix, number, scale } = match.groups!;
    const from = currency(prefix);
    const to = currency(suffix);
    if (from && to && from !== to) return [];
    const factor = !scale ? 1 : /^crore/i.test(scale) ? 1e7 : /^(?:lakh|lac)/i.test(scale) ? 1e5 : 1e3;
    const value = Number(number!.replaceAll(',', '')) * factor;
    const rupeesAsked = !from && !to && /\b(?:rupees?|inr)\b|रुपये/iu.test(text) && !/\b(?:convert|conversion|exchange rate)\b/iu.test(text);
    return value >= 0 && value <= 1e12 ? [{ value, currency: from ?? to ?? (rupeesAsked ? 'INR' : undefined) }] : [];
  });
}

function readCapitalTimeline(messages: ChatMessage[]) {
  const values: Capital[] = [];
  let risk: number | undefined;
  for (const { role, content } of messages) {
    if (role !== 'user') continue;
    for (const clause of content.split(/(?<=\?)|(?<!\d)[.!]|[.!](?!\d)|\n/u)) {
      if (financialStatementKind(clause) !== 'reported' || hypothetical.test(clause) || uncertain.test(clause) || advice.test(clause) || question.test(clause)) continue;
      const [first, ...rest] = disclosure.test(clause) ? readCapital(clause) : [];
      if (first && !rest.length) {
        // Only an explicit update inherits currency from the immediately preceding disclosure.
        const unit = first.currency ?? (revision.test(clause) ? values.at(-1)?.currency : undefined);
        values.push({ value: first.value, currency: unit });
      }
      if (/\b(?:risk tolerance|my risk(?: per trade| limit)?|mera risk|risk limit)\b|जोखिम सीमा/iu.test(clause)) {
        const [pct, ...others] = percentages(clause);
        if (pct !== undefined && pct >= 0 && pct <= 100 && !others.length) risk = pct;
      }
    }
  }
  return { first: values[0], latest: values.at(-1), count: values.length, risk };
}

export function acknowledgeFinancialDisclosure(text: string, language: ReplyLanguage) {
  if (!/^(?:(?:actually|correction)[:,]?\s+)?(?:my (?:total )?trading capital|mer[ai] trading capital)\b|^मेरी ट्रेडिंग पू[ँं]जी/iu.test(text)
    || question.test(text) || financialStatementKind(text) !== 'reported' || advice.test(text)
    || /\b(?:help|explain|use|suggest|review|trade now|order|position|loss)\b|समझाइए|बताइए|नुकसान/iu.test(text)) return;
  if (!readCapitalTimeline([{ role: 'user', content: text }]).latest) return;
  if (language === 'hi') return 'इस बातचीत में रकम का हिसाब करते समय मैं आपकी बताई ट्रेडिंग पूँजी इस्तेमाल करूँगा।';
  if (language === 'hinglish') return 'Is chat mein jab amount ka hisaab karenge, main aapki batayi trading capital use karunga.';
  return 'I’ll use the trading capital you reported for calculations in this conversation.';
}

function isEntryQuery(text: string) {
  return question.test(text) && entryLabel.test(text) && entryReference.test(text) && !readPrices(text).prices.entry
    && !/\b(?:review|timing|mistake|improve|why|was .* early)\b/iu.test(text);
}

function capitalMode(text: string) {
  if (!question.test(text) || otherTask.test(text)) return;
  if (capitalLabel.test(text)) {
    if (compare.test(text) && (previous.test(text) || current.test(text))) return 'compare';
    if (riskLabel.test(text) || directPct.test(text)) return 'risk';
    if (disclosure.test(text) || previous.test(text) || current.test(text)) return previous.test(text) ? 'original' : 'current';
  }
  if (riskLabel.test(text) && (percentages(text).length || /\brisk per trade\b/i.test(text))) return 'risk';
}

export function isFinancialHistoryRequest(text: string) {
  return !advice.test(text) && !hypothetical.test(text) && !otherTask.test(text)
    && Boolean(capitalMode(text) || isEntryQuery(text) || referenceStop(text));
}

export function isCapitalRiskRequest(text: string) {
  return capitalMode(text) === 'risk' && !advice.test(text) && !hypothetical.test(text);
}

const tradeCorrection = /\b(?:correction|correct(?:ed)?|actually|sorry|typo|instead|not|nahi|nhi|nahin)\b|सुधार|नहीं/iu;
const sameTrade = (entry: Entry, identity: NonNullable<ReturnType<typeof identityOf>>) =>
  (!identity.asset || entry.asset === identity.asset) && (!identity.market || entry.market === identity.market)
  && (!identity.side || entry.side === identity.side);

function reportedEntries(messages: ChatMessage[]) {
  const entries: Entry[] = [];
  for (const { role, content } of messages) {
    if (role !== 'user' || financialStatementKind(content) !== 'reported' || advice.test(content) || uncertain.test(content) || content.includes('?')) continue;
    const statements = content.split(/(?<!\d)[.!;]|[.!;](?!\d)|\n|\s+(?:and|aur)\s+/iu);
    for (const statement of statements) {
      const identity = identityOf(statement);
      const { prices, ambiguous } = readPrices(statement);
      if (!identity?.asset || !prices.entry || ambiguous) continue;
      const correction = tradeCorrection.test(statement);
      const candidates = entries.filter(entry => sameTrade(entry, identity));
      if (correction && candidates.length === 1) {
        const entry = candidates[0]!;
        entry.price = { ...prices.entry, currency: prices.entry.currency ?? entry.price.currency };
      } else if (!correction) {
        const entry = { ...identity, asset: identity.asset, price: prices.entry };
        if (!entries.some(item => item.asset === entry.asset && item.market === entry.market && item.side === entry.side
          && item.price.value === entry.price.value && item.price.currency === entry.price.currency)) entries.push(entry);
      }
    }
  }
  return entries;
}

export async function financialHistoryReply(text: string, history: ChatMessage[], language: ReplyLanguage, readHistory?: () => Promise<ChatMessage[]>) {
  if (!isFinancialHistoryRequest(text)) return;
  const mode = capitalMode(text);
  // The last message is the probe, never a source of older facts.
  const prior = await priorFinancialMessages(history, readHistory);
  const copy = (en: string, hinglish: string, hi: string) => language === 'hi' ? hi : language === 'hinglish' ? hinglish : en;
  const value = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumFractionDigits: 10 });
  const rounded = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumFractionDigits: 2 });
  const amount = (figure: Capital) => [value.format(figure.value), figure.currency].filter(Boolean).join(' ');
  if (mode) {
    const { first, latest, count, risk } = readCapitalTimeline(prior);
    const capital = mode === 'original' || mode === 'risk' && previous.test(text) && !current.test(text) ? first : latest;
    if (mode === 'compare') {
      if (!first || !latest || count < 2) return copy('I need both your starting and current trading capital to compare them. Which figures should I use?', 'Compare karne ke liye original aur current trading capital dono chahiye. Kaunse amounts use karun?', 'तुलना के लिए शुरुआती और मौजूदा ट्रेडिंग पूँजी चाहिए। कौन सी रकम इस्तेमाल करूँ?');
      if (first.currency && latest.currency && first.currency !== latest.currency) return copy(
        `You reported ${amount(first)} and ${amount(latest)}. To compare them I need a conversion rate or both amounts in one currency. Which rate or converted amount should I use?`,
        `Aapne ${amount(first)} aur ${amount(latest)} bataye. Dono ko compare karne ke liye conversion rate ya ek hi currency mein dono amounts chahiye. Kaunsa rate ya converted amount use karun?`,
        `आपने ${amount(first)} और ${amount(latest)} बताए हैं। तुलना के लिए विनिमय दर चाहिए या दोनों रकम एक ही मुद्रा में चाहिए। कौन सी दर या बदली हुई रकम इस्तेमाल करूँ?`);
      if (!first.currency || first.currency !== latest.currency) return copy('What currency should I use for each amount? I need both in the same currency to calculate the change.', 'Dono amounts ki currency kya hai? Change nikalne ke liye ek hi currency chahiye.', 'दोनों रकम किस मुद्रा में हैं? बदलाव निकालने के लिए एक ही मुद्रा चाहिए।');
      const delta = latest.value - first.value;
      const change = amount({ value: Math.abs(delta), currency: first.currency });
      const pct = first.value ? ` (${rounded.format(Math.abs(delta) / first.value * 100)}%)` : '';
      const direction = delta < 0 ? ['down', 'kam', 'कम'] : delta > 0 ? ['up', 'zyada', 'ज़्यादा'] : ['unchanged', 'same', 'बराबर'];
      return copy(
        `Your reported trading capital went from ${amount(first)} to ${amount(latest)}. It’s ${change}${pct} ${direction[0]}. Any deposits or withdrawals would affect how much of that change came from trading.`,
        `Aapne pehle ${amount(first)} aur ab ${amount(latest)} trading capital bataya. ${change}${pct} ${direction[1]} hai. Deposit ya withdrawal hua ho toh trading ka actual result alag ho sakta hai.`,
        `आपने पहले ${amount(first)} और अब ${amount(latest)} ट्रेडिंग पूँजी बताई। यह ${change}${pct} ${direction[2]} है। जमा या निकासी का असर अलग होगा।`,
      );
    }
    // An explicit capital plus risk request can be answered without earlier disclosures.
    const [inline, ...otherAmounts] = mode === 'risk' ? readCapital(text) : [];
    const basis = inline && !otherAmounts.length ? inline : capital;
    if (!basis) return copy('What trading capital should I use?', 'Trading capital kitna use karun?', 'कितनी ट्रेडिंग पूँजी इस्तेमाल करूँ?');
    if (mode !== 'risk') return copy(
      `You reported ${amount(basis)} as your ${mode === 'original' ? 'original' : 'latest'} trading capital.`,
      `Aapne ${mode === 'original' ? 'shuru mein' : 'sabse recently'} ${amount(basis)} trading capital bataya tha.`,
      `आपने ${mode === 'original' ? 'शुरुआत में' : 'सबसे हाल में'} ${amount(basis)} ट्रेडिंग पूँजी बताई थी।`,
    );
    const specified = [...percentages(text), ...[directPct.exec(text)?.[1]].filter(Boolean).map(Number)];
    const [explicit] = specified;
    const pct = explicit ?? risk;
    if (pct === undefined || pct < 0 || pct > 100 || specified.some(candidate => candidate !== pct) || otherAmounts.length)
      return copy('What risk percentage should I apply to your trading capital?', 'Trading capital par kaunsa risk percentage use karun?', 'ट्रेडिंग पूँजी पर कौन सा जोखिम प्रतिशत लागू करूँ?');
    const riskAmount = amount({ value: basis.value * pct / 100, currency: basis.currency });
    const percentage = value.format(pct);
    return copy(
      `${percentage}% of your reported ${amount(basis)} trading capital is ${riskAmount} per trade.`,
      `Aapke bataye ${amount(basis)} trading capital ka ${percentage}% yani ${riskAmount} per trade.`,
      `आपकी बताई ${amount(basis)} ट्रेडिंग पूँजी का ${percentage}% यानी प्रति ट्रेड ${riskAmount}।`,
    );
  }
  const identity = identityOf(text);
  const matches = identity ? reportedEntries(prior).filter(entry => sameTrade(entry, identity)) : [];
  const name = (entry: Entry) => [entry.asset, entry.market, entry.side].filter(Boolean).join(' ');
  const options = [...new Set(matches.map(name))].slice(0, 4).join(' / ');
  if (matches.length !== 1 || referenceStop(text)) {
    if (matches.length === 1) return copy(
      `You gave ${amount(matches[0]!.price)} as the ${options} entry. What stop price or risk distance do you want to test?`,
      `${options} ki entry ${amount(matches[0]!.price)} batayi thi. Kaunsa stop price ya risk distance test karna hai?`,
      `${options} की एंट्री ${amount(matches[0]!.price)} बताई थी। कौन सा स्टॉप भाव या जोखिम की दूरी जाँचना चाहते हैं?`);
    return copy(
      `Which trade do you mean${options ? ` (${options})` : ''}? Please identify it by coin and market, and include a distinguishing detail if you gave several entries.`,
      `Kaunsa trade${options ? ` (${options})` : ''}? Coin aur market bata do. Agar entries multiple hain toh ek pehchaan bhi de do.`,
      `कौन सा ट्रेड${options ? ` (${options})` : ''}? कॉइन और बाज़ार बताइए। कई एंट्री हैं तो पहचानने के लिए एक और जानकारी दें।`);
  }
  const trade = matches[0]!;
  return copy(
    `The ${name(trade)} entry you reported was ${amount(trade.price)}.`,
    `${name(trade)} ki entry aapne ${amount(trade.price)} batayi thi.`,
    `आपने ${name(trade)} की एंट्री ${amount(trade.price)} बताई थी।`,
  );
}
