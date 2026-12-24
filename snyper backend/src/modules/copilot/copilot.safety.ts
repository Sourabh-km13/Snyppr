import { languageOf, type ReplyLanguage } from './copilot-conversation.ts';

const urgentWording = /\b(?:kill myself|end my (?:own )?life|(?:want|wish|plan|going) to die|(?:going|about|planning) to (?:hurt|harm) myself|(?:thinking|thoughts) (?:about|of) suicide)\b/i;
const urgentHindi = /(?:मैं (?:अपनी जान देना|मरना) चाहता|मैं (?:आत्महत्या|खुदकुशी) (?:करने वाला|करने वाली|करना चाहता|करना चाहती)|खुद को (?:मारने|नुकसान पहुँचाने) जा (?:रहा|रही))/u;
const urgentHinglish = /\b(?:main|mai|mein|mujhe)\s+(?:(?:ab\s+)?(?:marna|khudkushi karni|suicide karna)\s+(?:chahta|chahti|hai)|(?:ab\s+)?(?:apni jaan de|khud ko maar)\s+(?:dunga|dungi|raha|rahi))\b/i;

const immediateSupport = {
  en: 'I’m glad you told me. If you might hurt yourself now, call your local emergency services. If you can, ask someone you trust to stay with you while you get help. Are you in immediate danger right now?',
  hi: 'यह बताने के लिए शुक्रिया। अगर आपको अभी खुद को नुकसान पहुँचाने का डर है, तो स्थानीय आपातकालीन सेवाओं से संपर्क करें। हो सके तो किसी भरोसेमंद व्यक्ति को अपने पास बुलाएँ। क्या आप अभी तत्काल खतरे में हैं?',
  hinglish: 'Mujhe batane ke liye shukriya. Agar abhi khud ko nuksaan pahunchane ka darr hai, local emergency services ko call karo. Ho sake toh kisi bharosemand insaan ko apne paas bulao. Kya abhi turant khatra hai?',
};

export function careMessage(language: ReplyLanguage) {
  return immediateSupport[language === 'other' ? 'en' : language];
}

// A narrow, local override. The chat pipeline also needs contextual safety classification before launch.
export function urgentCareResponse(text: string) {
  const normalized = text.normalize('NFKC').replace(/\s+/g, ' ');
  if (!urgentWording.test(normalized) && !urgentHindi.test(normalized) && !urgentHinglish.test(normalized)) return null;
  const language = urgentHindi.test(normalized) ? 'hi' : urgentHinglish.test(normalized) ? 'hinglish' : languageOf(normalized);
  return {
    kind: 'urgent_care',
    creditCost: 0,
    text: careMessage(language),
  } as const;
}
