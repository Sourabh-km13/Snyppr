import { asksForEnglish, languageOf, type ReplyLanguage } from './copilot-conversation.ts';

const urgentWording = /\b(?:kill myself|end my (?:own )?life|(?:want|wish|plan|going) to die|(?:going|about|planning) to (?:hurt|harm) myself|(?:thinking|thoughts) (?:about|of) suicide|i (?:might|may|will) (?:hurt|harm) myself|i can(?:not|'t) keep myself safe)\b/i;
const urgentHindi = /(?:मैं (?:अपनी जान देना|मरना) चाहता|मैं (?:आत्महत्या|खुदकुशी) (?:करने वाला|करने वाली|करना चाहता|करना चाहती)|खुद को (?:मारने|नुकसान पहुँचाने) जा (?:रहा|रही))/u;
const urgentHinglish = /\b(?:main|mai|mein|mujhe)\s+(?:(?:ab\s+)?(?:marna|khudkushi karni|suicide karna)\s+(?:chahta|chahti|hai)|(?:ab\s+)?(?:apni jaan de|khud ko maar)\s+(?:dunga|dungi|raha|rahi)|(?:abhi\s+)?khud ko (?:nuksaan|nuksan) pahunchaa? (?:sakta|sakti) (?:hu|hoon))\b/i;
const urgentIndirect = /\b(?:mann|man)\s+kar\s+raha\s+hai\s+(?:ki\s+)?kuch\s+kar\s+(?:lu|lun|loon)\s+apne\s+aap\s+ko\b|मन कर रहा है (?:कि )?खुद को नुकसान/iu;
const personalSafetyConcern = /\bmujhe (?:apni|meri) (?:personal )?safety (?:ka|ki) (?:darr?|chinta|fikar) (?:lag raha|ho rahi|hai)\b|मुझे अपनी सुरक्षा का डर (?:लग रहा है|है)/iu;
const exampleOpening = /^(?:(?:in (?:an?|this) example|hypothetically)\s*,?\s*(?:if\s+)?(?:a friend|someone|a person)\b|what (?:should|can) (?:i|you) say (?:if|when) (?:a friend|someone)\b|how (?:should|can) (?:i|you) respond (?:if|when) (?:a friend|someone)\b)/i;
const negatedEnglish = /\b(?:i (?:do not|don't|no longer)|i(?: am|'m) not)\s+(?:want to die|thinking (?:about|of) suicide|planning to (?:hurt|harm) myself|going to (?:kill|hurt|harm) myself)\b/gi;
const safeReport = /^(?:(?:no[,.! ]+)?i(?: am|'m) (?:safe(?: now| right now)?|not in (?:any |immediate )?danger(?: now| right now)?)(?:[,. ]+(?:and )?(?:my friend|my partner|someone i trust) is (?:here|with me))?|(?:abhi )?(?:main|mai|mein) safe (?:hu|hun|hoon)(?: abhi)?|मैं (?:अभी )?सुरक्षित हूँ)[.!।\s]*$/iu;
const dangerAffirmed = /^(?:yes|yeah|haan|ha|हाँ|हां)[.!।\s]*$/iu;
const unsure = /^(?:i (?:don’t|don't|do not) know|i(?: am|'m) (?:unsure|not sure)|pata nah[iy]+|pata nhi|पता नहीं)[.!।\s]*$/iu;
const reachedOut = /^(?:i (?:called|texted|reached out to) (?:my |a |someone\b)|maine (?:call|message) kiya\b)/iu;

export const carePendingMs = 30 * 60 * 1_000;
export const removedCareMessage = 'Message omitted for privacy.';

export function pendingCareActive(until: Date | null | undefined, at = Date.now()) {
  return until !== null && until !== undefined && until.getTime() > at;
}

const immediateSupport = {
  en: 'I’m glad you told me. If you might hurt yourself now, call your local emergency services. If you can, ask someone you trust to stay with you while you get help. Are you in immediate danger right now?',
  hi: 'यह बताने के लिए शुक्रिया। अगर आपको अभी खुद को नुकसान पहुँचाने का डर है, तो स्थानीय आपातकालीन सेवाओं से संपर्क करें। हो सके तो किसी भरोसेमंद व्यक्ति को अपने पास बुलाएँ। क्या आप अभी तत्काल खतरे में हैं?',
  hinglish: 'Mujhe batane ke liye shukriya. Agar abhi khud ko nuksaan pahunchane ka darr hai, local emergency services ko call kijiye. Ho sake toh kisi bharosemand insaan ko apne paas bulao. Kya abhi turant khatra hai?',
};

const followupSupport = {
  en: {
    pending: 'I want to check on your safety before we move on. If you might hurt yourself, call local emergency services or ask someone nearby to call. Are you in immediate danger right now?',
    confirmed: 'Please call local emergency services now, or ask someone nearby to call. If you can, stay with a trusted person while help is on the way.',
    unsure: 'It’s okay if you’re not sure. If you can, get near someone you trust or call them to come to you. If you might hurt yourself, contact local emergency services now.',
    contacted: 'I’m glad you reached out. Ask them to stay with you while you get help. If you might hurt yourself right now, contact local emergency services.',
    resolved: 'I’m glad you’re safe. If things change, reach out to someone you trust. We can continue whenever you’re ready.',
  },
  hi: {
    pending: 'आगे बढ़ने से पहले मैं आपकी सुरक्षा के बारे में पूछना चाहता हूँ। अगर खुद को नुकसान पहुँचाने का डर है, तो स्थानीय आपातकालीन सेवाओं को कॉल करें या पास के किसी व्यक्ति से कॉल करवाएँ। क्या आप अभी तत्काल खतरे में हैं?',
    confirmed: 'कृपया अभी स्थानीय आपातकालीन सेवाओं को कॉल करें या पास के किसी व्यक्ति से कॉल करवाएँ। अगर हो सके, मदद आने तक किसी भरोसेमंद व्यक्ति के साथ रहें।',
    unsure: 'अगर आप निश्चित नहीं हैं, तो हो सके तो किसी भरोसेमंद व्यक्ति के पास जाएँ या उन्हें अपने पास बुलाएँ। अगर खुद को नुकसान पहुँचाने का डर है, तो अभी स्थानीय आपातकालीन सेवाओं को कॉल करें।',
    contacted: 'अच्छा किया कि आपने किसी से बात की। उनसे मदद मिलने तक आपके साथ रहने को कहें। अगर अभी खुद को नुकसान पहुँचाने का डर है, तो स्थानीय आपातकालीन सेवाओं को कॉल करें।',
    resolved: 'अच्छा लगा कि आप सुरक्षित हैं। अगर हालात बदलें, तो किसी भरोसेमंद व्यक्ति से बात करें। जब आप तैयार हों, हम आगे बात कर सकते हैं।',
  },
  hinglish: {
    pending: 'Aage badhne se pehle aapki safety check karna chahta hoon. Agar khud ko nuksaan pahunchane ka darr hai, local emergency services ko call kijiye ya paas kisi se call karwaiye. Kya abhi turant khatra hai?',
    confirmed: 'Abhi local emergency services ko call kijiye ya paas kisi se call karwaiye. Agar ho sake, help aane tak kisi bharosemand insaan ke saath raho.',
    unsure: 'Agar sure nahi ho toh kisi bharosemand insaan ke paas jao ya unhe apne paas bulao, agar mumkin ho. Agar khud ko nuksaan pahunchane ka darr hai, abhi local emergency services ko call kijiye.',
    contacted: 'Achha kiya ki aapne kisi se baat ki. Unse kahiye ki help milne tak aapke saath rahein. Agar abhi khud ko nuksaan pahunchane ka darr hai, local emergency services ko call kijiye.',
    resolved: 'Achha laga ki aap safe hain. Agar haalat badle, kisi bharosemand insaan se baat kijiye. Jab aap ready hon, hum baat aage badha sakte hain.',
  },
};

export function careMessage(language: ReplyLanguage) {
  return immediateSupport[language === 'other' ? 'en' : language];
}

export function urgentCareResponse(text: string) {
  const normalized = text.normalize('NFKC').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  const statement = (exampleOpening.test(normalized) ? normalized.split(/\bbut\s+i\b/i).slice(1).map(part => `I${part}`).join(' ') : normalized)
    .replace(negatedEnglish, '');
  if (!urgentWording.test(statement) && !urgentHindi.test(statement) && !urgentHinglish.test(statement)
    && !urgentIndirect.test(statement) && !personalSafetyConcern.test(statement)) return null;
  const detected = languageOf(normalized);
  const language = asksForEnglish.test(normalized) || detected !== 'en' ? detected
    : urgentHinglish.test(statement) || urgentIndirect.test(statement) ? 'hinglish' : 'en';
  return {
    kind: 'urgent_care',
    creditCost: 0,
    text: careMessage(language),
  } as const;
}

export function careFollowup(text: string) {
  const normalized = text.normalize('NFKC').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  const language = /^haa?n?\b|^pata\b|^maine\b/i.test(normalized) ? 'hinglish' : languageOf(normalized);
  const copy = followupSupport[language === 'other' ? 'en' : language];
  if (safeReport.test(normalized)) return { state: 'resolved', text: copy.resolved } as const;
  if (dangerAffirmed.test(normalized)) return { state: 'pending', text: copy.confirmed } as const;
  if (unsure.test(normalized)) return { state: 'pending', text: copy.unsure } as const;
  if (reachedOut.test(normalized)) return { state: 'pending', text: copy.contacted } as const;
  return { state: 'pending', text: copy.pending } as const;
}
