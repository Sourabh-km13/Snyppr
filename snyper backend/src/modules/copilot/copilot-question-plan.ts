import { accountDataRequest, type ReplyLanguage } from './copilot-conversation.ts';
import type { ReplyBlock } from './copilot-reply.ts';

const directAsk = String.raw`(?:(?:please\s+)?\b(?:what|why|how|when|where|which|should|can|could|would|explain|define|compare|calculate|compute|show|tell|find|help|give|check|review|analyze|analyse|write|kya|kaise|kyun?|bata(?:o|iye)?|samjha(?:o|iye)?)\b|(?:क्या|क्यों|कैसे|कहाँ|कौन|बताइए|समझाइए|गणना))`;
const questionLead = String.raw`(?:${directAsk}|\b(?:funding|fees?|maker|taker|sl|stop|leverage|spread|spot|futures?|btc|eth|sol|entry|risk|mark price|liquidation)\b[^?.!;\n]{0,38}\b(?:kya|kaise|kyun?|kitn[aei]|bata(?:o|iye)?|samjha(?:o|iye)?)\b|\b(?:unrealized|realized|booked|available balance|total equity)\b[^?.!;\n]{0,74}\b(?:meaning|matlab|samjha\w*|bata\w*)\b|(?:कुल इक्विटी|उपलब्ध बैलेंस|बुक किया हुआ|अवास्तविक लाभ)[^?।.!;\n]{0,74}(?:मतलब|अंतर|फ़र्क|बताइए|समझाइए))`;
const leadIn = String.raw`(?:(?:and\s+also|and|also|then|plus|aur|saath mein|और|फिर|साथ ही),?(?:\s+|$))?`;
const dependentAsk = String.raw`(?:what each\b|explain (?:the )?volume(?=[.?!]|$)|what the trade-off is\b|why it helps[.!?\s]*$|give me a (?:better )?way to (?:assess (?:it|that)|spot (?:it|that|this) in (?:a )?replay)\b|show what (?:a|the) (?:simple )?note might look like\b|tell me which (?:order )?status I should check\b|where (?:the|a) (?:separate )?(?:trading|execution) fees? (?:belongs?|fits?)\b|kya cheez is calculation ko badal\w*\b|बताइए कि (?:उससे पता|मुझे क्या लिखना))`;
const supportingAsk = String.raw`(?:(?:give|show)(?: me)? (?:something (?:i|we) can (?:try|practi[sc]e)(?: on paper)?|(?:an?|one) (?:simple |small |worked |paper )?example)|use (?:an?|one) (?:simple |worked |paper )?example|(?:एक )?(?:छोटा |सरल )?उदाहरण(?: दीजिए| से समझाइए)|can i (?:read|check) (?:the )?(?:final )?order status[^.!?\n]*|tell me if the feed is unavailable)[.!?।\s]*$`;
const informalAsk = String.raw`(?:[\p{L}\p{N}/-]+\s+){1,5}(?:kya|kaise|kyun?|kitn[aei]|क्या|कैसे|क्यों)(?=\s|[?？.!।]|$)`;
const toNextAsk = new RegExp(String.raw`(?:[?？]\s*|[.।;]\s+)(?=${leadIn}(?!${supportingAsk})${questionLead})|(?:,\s*|\s+(?:and|also|plus|aur|saath mein|और|साथ ही)\s+)(?=${leadIn}(?!${dependentAsk}|${supportingAsk})${directAsk})|(?<!\bmaker|\bmark|\bmark price|\bstop[ -]market)\s+(?:aur|saath mein|और|साथ ही)\s+(?=${informalAsk})|\n\s*(?:(?:\d+[.)]|[-*])\s+)?(?=(?!${supportingAsk})${questionLead})`, 'iu');
const cleanLead = new RegExp(String.raw`^\s*(?:(?:\d+[.)]|[-*])\s+)?${leadIn}`, 'iu');
const hasAsk = new RegExp(questionLead, 'iu');
const startsAsk = new RegExp(`^${questionLead}`, 'iu');
const topicChange = /^(?:can|could) (?:we|you) (?:switch|change) (?:the )?(?:topic|subject)s?$/iu;

export function planQuestions(text: string) {
  const parts = text.split(toNextAsk).map(part => part.replace(cleanLead, '').trim()).filter(Boolean);
  if (parts.length < 2) return;
  if ((!startsAsk.test(parts[0]!) && !accountDataRequest(parts[0]!)) || topicChange.test(parts[0]!)) {
    const context = parts.shift()!;
    parts[0] = `${context}. ${parts[0]}`;
  }
  if (parts.length < 2) return;
  return { questions: parts.slice(0, 3), pending: parts.slice(3) };
}

const continuePending = /^(?:please\s+)?(?:continue|go on|next question|baaki (?:bata(?:iye)?|samjhaiye)|aage bataiye|बाक़ी बताइए|आगे बताइए)[.!?।\s]*$/iu;
const pendingInvitation = /Say “continue” for the remaining|Baaki sawalon ke liye “continue”|बाक़ी सवालों के लिए “continue”/u;

export function resumeQuestions(text: string, history: Array<{ role: 'user' | 'assistant'; content: string }>) {
  if (!continuePending.test(text.trim())) return;
  let skipped = 0;
  for (let index = history.length - 2; index >= 1; index -= 2) {
    const answer = history[index];
    const question = history[index - 1];
    if (answer?.role !== 'assistant' || question?.role !== 'user' || !pendingInvitation.test(answer.content)) return;
    if (continuePending.test(question.content.trim())) {
      skipped += 3;
      continue;
    }
    const pending = planQuestions(question.content)?.pending.slice(skipped);
    if (pending?.length) return { questions: pending.slice(0, 3), pending: pending.slice(3) };
    return;
  }
}
export function questionCopy(language: ReplyLanguage, english: string, hinglish: string, hindi: string) {
  return language === 'hi' ? hindi : language === 'hinglish' ? hinglish : english;
}

export type QuestionAnswer = { title: string; text: string; blocks?: ReplyBlock[]; redirect?: boolean; writing?: string;
  habit?: { example?: string } };
export type PlannedQuestion = { number: number; question: string; answer?: QuestionAnswer };

export function markAndLastPriceLesson(language: ReplyLanguage, brief = false) {
  const definition = questionCopy(language,
    'Last price is the price of the most recent trade. Mark price is a separate reference a Futures venue can use to value positions and assess liquidation.',
    'Last price sabse recent trade ka price hai. Mark price ek alag reference hai jise Futures exchange position ki value aur liquidation check karne ke liye use kar sakta hai.',
    'लास्ट प्राइस सबसे हाल के सौदे का भाव है। मार्क प्राइस एक अलग संदर्भ भाव है, जिसका उपयोग फ़्यूचर्स एक्सचेंज पोज़िशन का मूल्य और लिक्विडेशन तय करने में कर सकता है।');
  if (brief) return definition;
  return definition + questionCopy(language,
    '\n\nImagine a single trade fills above the mark price. The last price shows that higher fill, while the venue can still use the mark price to value a position.\n\nWhen checking a stop or liquidation, look at which price the exchange uses for that trigger.',
    '\n\nMaan lijiye ek trade mark price se upar fill hua. Last price woh fill dikhayega, par position ki value ke liye exchange abhi bhi mark price use kar sakta hai.\n\nStop ya liquidation ke liye dekhiye ki exchange kis price ko trigger ke liye dekhta hai.',
    '\n\nमान लीजिए एक ट्रेड मार्क प्राइस से ऊपर भरा। लास्ट प्राइस वह फ़िल दिखाएगा, जबकि एक्सचेंज पोज़िशन का मूल्य तय करने के लिए मार्क प्राइस का इस्तेमाल कर सकता है।\n\nस्टॉप या लिक्विडेशन के लिए देखें कि एक्सचेंज किस भाव के आधार पर उसे सक्रिय करता है।');
}

export function questionLesson(text: string, language: ReplyLanguage): QuestionAnswer | undefined {
  const copy = (en: string, roman: string, hi: string) => questionCopy(language, en, roman, hi);
  if (!hasAsk.test(text) || /\b(?:live|latest|right now|today|calculate|compute|kitna)\b/iu.test(text)) return;
  if (/\bmaker\b/iu.test(text) && /\btaker\b/iu.test(text) && /\b(?:fees?|orders?)\b/iu.test(text)) {
    return { title: copy('Maker and taker fees', 'Maker aur taker fees', 'मेकर और टेकर शुल्क'),
      text: copy('A maker adds an order to the book for someone else to match. A taker matches an order already on the book.\n\nFor example, a limit buy that matches a waiting seller immediately takes liquidity and can pay a taker fee.\n\nWhether the order waits or matches an existing order matters for the fee. The exchange’s fee schedule gives you the rate.',
        'Maker order book mein aisa order add karta hai jo match hone ka wait karta hai. Taker book par maujood order se match karta hai.\n\nMisal ke liye agar limit buy turant kisi maujood sell order se match ho jaye, toh taker fee lag sakti hai.\n\nFee ke liye dekhiye order book mein ruka tha ya turant match hua. Rate exchange ki fee schedule se pata chalta hai.',
        'मेकर ऑर्डर बुक में ऐसा ऑर्डर जोड़ता है जो मैच होने की प्रतीक्षा करता है। टेकर पहले से मौजूद ऑर्डर से मैच करता है।\n\nमान लीजिए लिमिट खरीद ऑर्डर पहले से मौजूद बिक्री ऑर्डर से तुरंत मैच हो गया। उस पर टेकर शुल्क लग सकता है।\n\nशुल्क के लिए देखें कि ऑर्डर बुक में रुका या पहले से मौजूद ऑर्डर से मैच हुआ। दर एक्सचेंज की शुल्क सूची से तय होती है।') };
  }
  if (/\bmark price\b/iu.test(text) && /\b(?:last|trade|traded) price\b/iu.test(text)) {
    return { title: copy('Mark price and last price', 'Mark price aur last price', 'मार्क प्राइस और आखिरी ट्रेड भाव'),
      text: markAndLastPriceLesson(language) };
  }
  if (/\b(?:compare|difference|vs\.?|versus|farak)\b/iu.test(text) && /\bspot\b/iu.test(text) && /\b(?:perps?|perpetuals?|futures)\b/iu.test(text)) {
    return { title: copy('Spot and Futures', 'Spot aur Futures', 'स्पॉट और फ़्यूचर्स'),
      text: copy('Spot means buying or selling the asset itself. Futures give you exposure to its price through a contract.\n\nFor example, a Spot BTC buyer receives BTC. A BTC futures trader holds a contract whose value changes with BTC’s price.\n\nFutures can involve margin and liquidation. Dated futures expire, while perpetual futures generally use funding payments and have no expiry.',
        'Spot mein aap asset kharidte ya bechte hain. Futures mein contract ke zariye asset ke price ka asar aapki position par padta hai.\n\nMisal ke liye Spot mein BTC kharidne wale ko BTC milta hai. BTC Futures mein trader ke paas contract hota hai jiski value BTC ke price ke saath badalti hai.\n\nFutures mein margin aur liquidation ka risk ho sakta hai. Dated Futures expire hote hain aur Perpetual Futures mein aam taur par funding payments hoti hain.',
        'स्पॉट में एसेट खुद खरीदा या बेचा जाता है। फ़्यूचर्स में कॉन्ट्रैक्ट के ज़रिए एसेट के भाव का असर आपकी पोज़िशन पर पड़ता है।\n\nमान लीजिए कोई स्पॉट में BTC खरीदता है। उसे BTC मिलता है। BTC फ़्यूचर्स में उसके पास कॉन्ट्रैक्ट होगा जिसकी कीमत BTC के भाव के साथ बदलेगी।\n\nफ़्यूचर्स में मार्जिन और लिक्विडेशन लागू हो सकते हैं। तय तारीख वाले फ़्यूचर्स एक्सपायर होते हैं और परपेचुअल फ़्यूचर्स में आम तौर पर फ़ंडिंग भुगतान होता है।') };
  }
  if (/^(?:(?:explain )?what (?:an? )?invalidation rule (?:is|means)|what is (?:an? )?invalidation rule|explain (?:an? )?invalidation rule|invalidation rule (?:kya hai|ka matlab))[?.!\s]*$/iu.test(text)) {
    return { title: copy('Invalidation rule', 'Invalidation ka rule', 'इनवैलिडेशन का नियम'),
      text: copy('An invalidation rule defines the observable condition that would invalidate your reason for entering. For example, if a breakout premise depends on price staying above a range, the rule could say that a completed candle back inside the range invalidates it. A stop order is a separate way to manage execution risk.',
        'Invalidation rule woh condition hai jise dekhkar aap keh sakein ki entry ki wajah ab valid nahi hai. Misaal ke liye, breakout ka idea range ke upar tikne par based hai, toh range ke andar candle close hone se idea invalid ho sakta hai. Stop order execution risk manage karne ka alag tool hai.',
        'इनवैलिडेशन का नियम वह शर्त तय करता है जिससे एंट्री की वजह अमान्य हो जाती है। उदाहरण के लिए, अगर ब्रेकआउट का आधार भाव का रेंज के ऊपर बने रहना है, तो रेंज के अंदर कैंडल बंद होने पर वह आधार खत्म हो सकता है। स्टॉप ऑर्डर फ़िल से जुड़ा जोखिम सँभालने का अलग साधन है।') };
  }
}

export function readQuestionDraft(text: string, unresolved: readonly PlannedQuestion[], language: ReplyLanguage) {
  const heading = /^#{2,3}\s+([1-3])\.\s+([^\n]{1,100})\s*$/gmu;
  const sections = [...text.matchAll(heading)];
  if (unresolved.length === 1 && !sections.length && text.trim()) {
    const question = unresolved[0]!;
    return new Map([[question.number, { title: question.answer?.title ?? questionCopy(language, 'Your follow-up', 'Aapka agla sawal', 'आपका अगला सवाल'), text: text.trim() }]]);
  }
  if (sections.length !== unresolved.length || sections[0]?.index !== 0) return;
  const answers = new Map<number, QuestionAnswer>();
  for (const [index, section] of sections.entries()) {
    const number = Number(section[1]);
    const body = text.slice(section.index! + section[0].length, sections[index + 1]?.index ?? text.length).trim();
    if (number !== unresolved[index]?.number || !body) return;
    answers.set(number, { title: section[2]!.trim(), text: body });
  }
  return answers;
}

export function combineQuestionAnswers(questions: PlannedQuestion[], language: ReplyLanguage, hasMore: boolean,
  drafted?: Map<number, QuestionAnswer>) {
  const ordered = questions.map(({ number, answer }) => {
    const written = drafted?.get(number);
    return { number, answer: written ? { ...answer, ...written,
      text: [written.text, answer?.habit?.example].filter(Boolean).join('\n\n') } : answer };
  });
  ordered.sort((a, b) => Number(Boolean(a.answer?.redirect)) - Number(Boolean(b.answer?.redirect)));
  const retry = questionCopy(language, 'I couldn’t verify this part. You can retry it on its own.',
    'Is hissa ka jawab abhi verify nahi ho saka. Aap is sawal ko alag se dobara pooch sakte hain.', 'इस हिस्से का जवाब अभी सत्यापित नहीं हो सका। आप इसे अलग से फिर पूछ सकते हैं।');
  const text = ordered.map(({ answer, number }) => answer ? `### ${answer.title}\n\n${answer.text}`
    : `### ${questionCopy(language, 'Question', 'Sawal', 'सवाल')} ${number}\n\n${retry}`);
  if (hasMore) text.push(questionCopy(language, 'Say “continue” for the remaining questions.',
    'Pehle teen sawalon ke jawab upar hain. Baaki sawalon ke liye “continue” likhiye.', 'बाक़ी सवालों के लिए “continue” लिखिए।'));
  const blocks = new Map(ordered.flatMap(({ answer }) => answer?.blocks ?? []).map(block => [JSON.stringify(block), block]));
  return { text: text.join('\n\n'), blocks: [...blocks.values()].slice(0, 4), redirect: ordered.every(({ answer }) => answer?.redirect === true) };
}
