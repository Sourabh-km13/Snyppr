import { calculate } from './copilot-calculators.ts';
import type { ReplyLanguage } from './copilot-conversation.ts';
import { identityOf, normalizeCurrency, quoteUnitPattern } from './copilot-reward-risk.ts';

const amount = String.raw`(?:\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\w]|[.,]\d)`;
const unit = `(?:${quoteUnitPattern})(?![a-z])`;
const boughtAt = new RegExp(String.raw`\b(?:i\s+)?(?:bought|purchased)\s+(?<quantity>${amount})\s+(?<coin>[a-z0-9]{2,14})\s+(?:at|for)\s+(?<prefix>${unit})?\s*(?<entry>${amount})(?:\s*(?<suffix>${unit}))?\b`, 'giu');
const boughtOn = new RegExp(String.raw`(?<![\p{L}\p{N}.,−-])(?<prefix>${unit})?\s*(?<entry>${amount})(?:\s*(?<suffix>${unit}))?\s+(?:pe|par)\s+(?<quantity>${amount})\s+(?<coin>[a-z0-9]{2,14})\s+(?:liya|li|kharida)(?:\s+tha)?\b`, 'giu');
const markedAt = new RegExp(String.raw`\b(?:(?:now|ab(?:hi)?)\s+(?:(?:it(?:'s| is)|price (?:is|hai)|at)\s+)?|(?:current|reference|mark)\s+price\s*(?:is|at|:)?\s*)(?<prefix>${unit})?\s*(?<price>${amount})(?:\s*(?<suffix>${unit}))?`, 'giu');
const asksResult = /\b(?:profit|loss|pnl|p\s*&\s*l|gain|return|net)\s+(?:bata\w*|kitn[aei]|nikaal\w*)\b|\b(?:how much (?:is (?:the|my)|am i)|what(?:'s| is) (?:my|the)|calculate (?:my|the)|(?:gross|net)\s+(?:profit|loss|pnl))\b/iu;
const incompatible = /\b(?:futures?|perps?|perpetuals?|margin|leverage|leveraged|shorts?|inverse|quanto|options?|contracts?|or|versus|vs|ya)\b/iu;
const feesAsked = /\b(?:net|after fees|fee[- ]adjusted)\b/iu;

function sameFee(text: string) {
  if (!/\b(?:both sides|per side|each side|(?:entry\s+(?:and|aur)\s+exit|buy\s+(?:and|aur)\s+sell)\b[^.!?]{0,32}\b(?:both|dono)|dono\s+(?:pe|par))\b/iu.test(text)) return;
  const amounts = [...text.matchAll(/(?<![\d.,+−-])(\d+(?:\.\d+)?)\s*%/gu)].map(match => Number(match[1]));
  const fee = amounts[0];
  if (fee !== undefined && fee <= 10 && amounts.every(value => value === fee)) return fee;
}

export function suppliedSpotResult(text: string, previous: string | undefined, language: ReplyLanguage) {
  if (!asksResult.test(text) || incompatible.test(text)) return;
  const fee = sameFee(text);
  const purchases = (text: string) => [...text.matchAll(boughtAt), ...text.matchAll(boughtOn)];
  const current = purchases(text);
  // Only resume an adjacent explicit purchase when the next turn supplies both-side fees.
  const followup = !current.length && fee !== undefined && feesAsked.test(text) && previous && asksResult.test(previous)
    && !incompatible.test(previous) && !identityOf(text)?.asset;
  const basis = current.length ? text : followup ? previous : undefined;
  const [purchase, ...others] = current.length ? current : basis ? purchases(basis) : [];
  const opening = purchase?.groups;
  if (!basis || !opening || identityOf(basis)?.asset !== opening.coin?.toUpperCase()) return;
  const marks = [...basis.matchAll(markedAt)];
  const mark = marks[0]?.groups;
  if (!mark || marks.length !== 1 || (marks[0]!.index ?? 0) <= (purchase?.index ?? 0)) return;
  const parse = (raw?: string) => Number(raw?.replaceAll(',', ''));
  const [entry, exit, quantity] = [parse(opening.entry), parse(mark.price), parse(opening.quantity)];
  if (![entry, exit, quantity].every(value => Number.isFinite(value) && value! >= 1e-8 && value! <= 1e12)) return;
  const copy = (en: string, roman: string, hi: string) => language === 'hi' ? hi : language === 'hinglish' ? roman : en;
  if (others.length) return copy('Which purchase should I use, or should I combine them? The entry and quantity both affect the result.',
    'Kaunsi buy ka hisaab chahiye, ya dono mila kar? Entry aur quantity dono se result badlega.', 'किस खरीद का हिसाब चाहिए, या इन्हें जोड़कर बताऊँ? एंट्री और मात्रा दोनों से नतीजा बदलता है।');
  const units = [...new Set([opening.prefix, opening.suffix, mark.prefix, mark.suffix].map(normalizeCurrency).filter(Boolean))];
  if (units.length > 1) return copy('Which currency should I use for both prices? I need them in the same currency to calculate the result.',
    'Dono prices ki currency confirm kar do. Hisaab ke liye dono ek hi currency mein chahiye.', 'दोनों भावों की मुद्रा बताइए। हिसाब के लिए दोनों एक ही मुद्रा में होने चाहिए।');
  if (feesAsked.test(text) && fee === undefined) return copy('What fee applies to each fill? I can calculate net P&L once I have the entry and exit fees.',
    'Entry aur exit par kitni fee lagi? Net P&L ke liye dono fees chahiye.', 'खरीद और बिक्री पर कितना शुल्क लगता है? नेट नतीजे के लिए दोनों शुल्क चाहिए।');
  const result = calculate('fee_pnl', { entry, exit, quantity, side: 'long', feePct: fee ?? 0 });
  const [gross, costs, net] = result.values.map(metric => metric.value) as [number, number, number];
  const nf = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'en-IN', { maximumSignificantDigits: 12 });
  const money = (value: number) => `${nf.format(value)}${units.length ? ` ${units[0]}` : ''}`;
  const formula = `(${nf.format(exit!)} − ${nf.format(entry!)}) × ${nf.format(quantity!)}`;
  if (fee !== undefined) return copy(
    `At the supplied exit price, the modeled net P&L is **${money(net)}**. Gross P&L is ${money(gross)} and the two fees total ${money(costs)} at ${nf.format(fee)}% per side. If you still hold it, this estimates the result of selling at that price.`,
    `Diye hue exit price par fees ke baad modeled P&L **${money(net)}** hai. Gross ${money(gross)} hai, aur dono taraf ${nf.format(fee)}% fee mila kar ${money(costs)} hai. Agar abhi hold kar rahe hain, toh ye us price par bechne ka estimate hai.`,
    `बताए हुए बिक्री भाव पर शुल्क के बाद अनुमानित नतीजा **${money(net)}** है। सकल नतीजा ${money(gross)} है और दोनों तरफ़ ${nf.format(fee)}% से कुल शुल्क ${money(costs)} है। अगर अभी होल्ड कर रहे हैं, तो यह उस भाव पर बेचने का अनुमान है।`);
  return copy(
    `At the price you gave, gross P&L is **${money(gross)}**. That’s ${formula}. If you still hold it, the result is unrealized. Fees are excluded.`,
    `Aapke diye price par gross P&L **${money(gross)}** hai. Hisaab hai ${formula}. Agar abhi hold kar rahe hain, toh ye unrealized hai. Fees alag hain.`,
    `आपके बताए भाव पर सकल नतीजा **${money(gross)}** है। हिसाब है ${formula}। अगर अभी होल्ड कर रहे हैं, तो यह अवास्तविक लाभ या नुकसान है। शुल्क शामिल नहीं हैं।`);
}
