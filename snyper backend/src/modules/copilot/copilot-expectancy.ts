import { calculate } from './copilot-calculators.ts';
import { readableDigits } from './copilot-format.ts';
import type { ChatMessage, ReplyLanguage } from './copilot-conversation.ts';
import type { ReplyBlock } from './copilot-reply.ts';

const winRate = /\b(\d{1,3}(?:\.\d+)?)\s*%\s*(?:win\s*rate|accuracy)\b|\b(?:i|we)\s+win\s+(\d{1,3}(?:\.\d+)?)\s*%\s+of\s+(?:(?:my|our|the)\s+)?trades?\b/i;
const costQuestion = /\bbreak[ -]?even\b/i;
const currency = /\b(?:usdt|usd|dollars?|inr|rupees?)\b|[$₹]/gi;
const numeric = String.raw`\s*(?:is|was|at|:|=|of)?\s*(?:USD\s*|USDT\s*|INR\s*|[$₹]\s*)?(\d+(?:\.\d+)?)(?![\d,.])\b`;
const averageWin = new RegExp(String.raw`\b(?:avg\.?|average)\s+(?:win|profit)${numeric}`, 'i');
const averageLoss = new RegExp(String.raw`\b(?:(?:avg\.?|average)\s+)?loss${numeric}`, 'i');
const fees = new RegExp(String.raw`\b(?:fees?|commission|round[ -]trip cost)${numeric}`, 'i');
const revision = /\b(?:actually|correction|update|nahi|instead)\b/i;
const directRate = /^(?:bhai\s+)?\d{1,3}(?:\.\d+)?\s*%\s*(?:win\s*rate|accuracy)\s+hai\s+(?:fir|phir)\s+bhi\s+loss\s+me(?:in)?\s+h(?:u|oon)[.!?\s]*$/i;
const directNumbers = /^(?:avg\.?|average)\s+win\s+\d+(?:\.\d+)?\s*(?:dollars?|usd|usdt|rupees?|inr)?\s*(?:hai\s*|,\s*)?(?:(?:avg\.?|average)\s+)?loss\s+\d+(?:\.\d+)?\s*(?:dollars?|usd|usdt|rupees?|inr)?\s*(?:aur\s+|and\s+|,\s*)fees?\s+\d+(?:\.\d+)?\s*(?:dollars?|usd|usdt|rupees?|inr)?[.!?\s]*$/i;
const directBreakEven = /^(?:kitna reward hona chahiye break[ -]?even ke liye|what average win (?:would|will) (?:put me at|i need to) break[ -]?even)[.!?\s]*$/i;
const describedWinRate = /^(?:i|we)\s+win\s+\d+(?:\.\d+)?\s*%\s+of\s+(?:(?:my|our|the)\s+)?trades?\b[^!?]{0,110}\b(?:not making money|losing money|still (?:lose|in a loss))\b/i;
export const isDirectExpectancyTurn = (text: string) => directRate.test(text) || directNumbers.test(text) || directBreakEven.test(text) || describedWinRate.test(text);

function firstNumber(pattern: RegExp, text: string) {
  const match = pattern.exec(text);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

export function expectancyReply(history: ChatMessage[], language: ReplyLanguage): { text: string; blocks: ReplyBlock[] } | null {
  const turns = history.filter(message => message.role === 'user').slice(-6);
  const latest = turns.at(-1);
  if (!latest) return null;
  const text = latest.content;
  if (/[?!]\s*\p{L}|\b(?:setup|signals?|leverage|long|short|crypto|nifty)\b/iu.test(text)) return null;
  if (!winRate.test(text) && !averageWin.test(text)
    && !/^(?:aur\s+)?(?:kitna\s+reward|what\s+(?:average\s+)?win|break[ -]?even|how much\s+.*(?:win|reward))/i.test(text)
    && !(revision.test(text) && (averageLoss.test(text) || fees.test(text)))) return null;
  let data: { winPct?: number; averageWin?: number; averageLoss?: number; roundTripCost?: number } = {};
  const units = new Set<string>();
  for (const message of turns) {
    if (latest.createdAt && message.createdAt && +latest.createdAt - +message.createdAt > 2 * 60 * 60_000) continue;
    const line = message.content;
    const rateMatch = winRate.exec(line);
    const rate = rateMatch ? Number(rateMatch[1] ?? rateMatch[2]) : undefined;
    const win = firstNumber(averageWin, line);
    const loss = firstNumber(averageLoss, line);
    const fee = firstNumber(fees, line);
    const clarification = win !== undefined || rate !== undefined || costQuestion.test(line) || (revision.test(line) && (loss !== undefined || fee !== undefined));
    if (!clarification) {
      data = {};
      units.clear();
      continue;
    }
    if (rate !== undefined) data.winPct = rate;
    if (win !== undefined) data.averageWin = win;
    if (loss !== undefined) data.averageLoss = loss;
    if (fee !== undefined) data.roundTripCost = fee;
    if (win !== undefined || loss !== undefined || fee !== undefined) {
      for (const match of line.matchAll(currency)) units.add(/^usdt$/i.test(match[0]) ? 'USDT' : /^(?:inr|rupees?|₹)$/i.test(match[0]) ? 'INR' : 'USD');
    }
  }
  if (data.winPct === undefined || data.winPct > 100 || units.size > 1) return null;
  const roman = language === 'hinglish';
  const hindi = language === 'hi';
  if (data.averageWin === undefined || data.averageLoss === undefined || data.roundTripCost === undefined) {
    return { text: hindi ? 'जीत की दर के साथ औसत जीत, औसत नुकसान और हर ट्रेड की कुल लागत भी ज़रूरी हैं। तीनों रकम एक ही मुद्रा में बताइए।'
    : roman ? 'Win rate sirf batata hai kitni baar jeete. Chhoti wins ke baad bhi bade losses aur fees se net result negative ho sakta hai. Average win, average loss aur ek trade ki total fees batao.'
      : 'Winning often helps, but the size of each win and loss matters too. How much do you win on average, lose on average, and pay in total fees per trade?',
    blocks: [] };
  }
  const inputs = { winPct: data.winPct, averageWin: data.averageWin, averageLoss: data.averageLoss, roundTripCost: data.roundTripCost };
  const tool: ReplyBlock = { kind: 'calculator', calculator: 'expectancy', title: hindi ? 'ट्रेडिंग एक्सपेक्टेंसी' : 'Explore trading expectancy',
    expectancyInputs: inputs };
  let result;
  try { result = calculate('expectancy', inputs); }
  catch { return null; }
  const [unit] = units;
  const display = (value: number) => {
    const amount = new Intl.NumberFormat(roman || hindi ? 'en-IN' : 'en-US', {
      maximumFractionDigits: readableDigits(value), minimumFractionDigits: unit === 'USD' || unit === 'INR' ? 2 : 0,
      ...(unit === 'USD' || unit === 'INR' ? { style: 'currency' as const, currency: unit, currencyDisplay: 'narrowSymbol' as const } : {}),
    });
    return `**${amount.format(value)}${unit === 'USDT' ? ' USDT' : ''}**`;
  };
  const net = result.values[1]!.value;
  const target = result.values[2]?.value;
  if (costQuestion.test(text)) {
    if (target === undefined) return { text: roman ? 'Agar win rate zero hai, koi bhi average win break-even nahi bana sakti.' : hindi
      ? 'शून्य जीत दर पर किसी औसत जीत से ब्रेक-ईवन संभव नहीं है।' : 'At a zero win rate, no average win can bring this sample to break-even.', blocks: [] };
    return { text: hindi ? `ब्रेक-ईवन के लिए औसत जीत लगभग ${display(target)} चाहिए। इसमें आपके बताए औसत नुकसान और प्रति ट्रेड की कुल फीस शामिल हैं।`
      : roman ? `Break-even ke liye average win lagbhag ${display(target)} honi chahiye. Isme tumhara average loss aur entry-exit ki total fee dono shamil hain.`
        : `You need an average win of about ${display(target)} to break even at that win rate, given your average loss and round-trip fee.`, blocks: [] };
  }
  return { text: hindi ? `आपके आँकड़ों से फीस के बाद प्रति ट्रेड औसत नतीजा ${display(net)} है। जीत और नुकसान को उनकी आवृत्ति से भार देकर कुल फीस घटाई गई है।`
    : roman ? `Tumhare diye numbers par fees ke baad har trade ka average result ${display(net)} hai. Jeet aur loss kitni baar hote hain, dono ko gin kar phir fees ghatai hain.`
      : `With these numbers, your average result after fees is ${display(net)} per trade. The calculation counts how often you win and lose, then subtracts the fees.`, blocks: [tool] };
}
