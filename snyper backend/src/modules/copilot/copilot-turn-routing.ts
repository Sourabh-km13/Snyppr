import { symbols } from '../trade-setups/setup-terms.ts';
import { asksForEnglish, asksForHindi, languageOf, startsNewTopic, type ChatMessage, type ReplyLanguage } from './copilot-conversation.ts';
import { requestedMarket } from './copilot-market.ts';

export const shortContinuation = /^(?:matlab|aur|phir|fir|meaning|more|continue|what do you mean|मतलब|और|फिर|हाँ|जी)[?!.।\s]*$/iu;
const asksWhere = /^(?:and |then |so |phir |fir )?(?:where (?:do|can|will|would) i (?:find|see|get|open)(?: it| that| the setup)?|where is it|kaha+n? (?:milega|milegi|milta hai|dekh|ja)|कहाँ (?:मिलेगा|देखें))[?!.।\s]*$/iu;

export function replyLanguage(text: string, previous: string | undefined, fallback: ReplyLanguage = 'en'): ReplyLanguage {
  if (asksForEnglish.test(text) || asksForHindi.test(text) || /\b(?:hinglish|roman hindi)\b/iu.test(text)) return languageOf(text);
  if (/^matlab[?!.।\s]*$/iu.test(text.trim())) return 'hinglish';
  if (/^मतलब[?!.।\s]*$/u.test(text.trim())) return 'hi';
  if (/\b(?:dijiye|kijiye|samjhaiye)\b/iu.test(text) && !/\p{Script=Devanagari}/u.test(text)) return 'hinglish';
  if (shortContinuation.test(text.trim())) return previous ? languageOf(previous) : fallback;
  if (/^(?:yes|no|ok(?:ay)?|please|thanks)[.!?\s]*$/iu.test(text.trim())) return previous ? languageOf(previous) : fallback;
  if (/\b\d[\d,.]*\s+se\s+(?:long|short|entry)\b/iu.test(text)) return 'hinglish';
  if (/\b(?:ka|ki|ke)\s+(?:(?:new|long|short)\s+)?setup\s+(?:de\s*do|do|batao|dikhao)\b/iu.test(text)) return 'hinglish';
  return languageOf(text);
}

const directSetup = /\b(?:find|show|give|suggest|look for|need|want|get|looking for)\b[^.!?\n]{0,35}\b(?:(?:new|trade|trading|long|short)\s+)?setups?\b|\bsetups?\s+(?:de\s*do|do|batao|bataiye|dikhao|find)\b|\bentry\s*[,/]?\s*(?:sl|stop)\s*(?:[,/]|aur|and)?\s*(?:tp|target)\s+(?:batao|bataiye|de\s*do)\b|(?:सेटअप|सेट-अप)\s+(?:दिखाएँ|दिखाओ|बताएँ|बताइए|ढूँढें)/iu;
export const setupWithOtherTask = /\b(?:and|also|plus|aur)\s+(?:please\s+)?(?:tell|show|explain|calculat\w*|analy[sz]e|compare|review|check|what|why|how)\b/iu;
const explicitPair = /\b([a-z0-9]{2,12})\s*(?:[/:-]\s*([a-z0-9]{2,10})|(USDT|USDC|USD|EUR|INR)\b)/iu;
const derivatives = /\b(futures?|perpetuals?|perps?|options?|margin)\b/iu;
const externalVenue = /\b(coinbase|bybit|kraken|kucoin|okx|bitget)\b/iu;
const namedUnknown = /\bsetups?\s+(?:for|on|in)\s+([a-z][a-z0-9-]{1,18})\b|\b([a-z][a-z0-9-]{1,18})\s+(?:ka|ki|ke)\s+(?:new\s+)?setups?\b/iu;
const nonAsset = /^(?:a|an|the|me|us|you|today|tomorrow|this|that|crypto|beginner|beginners|trading|new|long|short|any|someone)$/iu;

type SetupMarket = { symbol?: typeof symbols[number]; requested?: string; related?: boolean };

function setupMarket(text: string): SetupMarket | undefined {
  const pair = explicitPair.exec(text);
  const quote = pair?.[2] ?? pair?.[3];
  const instrument = derivatives.exec(text)?.[1];
  const venue = externalVenue.exec(text)?.[1];
  const asset = pair?.[1]?.toUpperCase() ?? requestedMarket([{ role: 'user', content: text.replace(derivatives, '').replace(externalVenue, '') }])?.asset;
  const symbol = symbols.find(candidate => candidate === `${asset}USDT`);
  if (asset && (quote || instrument || venue)) {
    const name = (quote ? `${asset}/${quote.toUpperCase()}` : asset)
      + (instrument ? ` ${/^futures?$/i.test(instrument) ? 'Futures' : instrument}` : '') + (venue ? ` (${venue})` : '');
    const related = Boolean(instrument || venue || quote?.toUpperCase() !== 'USDT');
    return { symbol, requested: name, related };
  }
  if (symbol) return { symbol };
  const unknown = namedUnknown.exec(text);
  const name = unknown?.[1] ?? unknown?.[2];
  if (name && !nonAsset.test(name)) return { requested: name.toUpperCase() };
  return undefined;
}

export function resolveSetupMarket(text: string, history: ChatMessage[]) {
  const previous = history.filter(message => message.role === 'user').slice(-5, -1).reverse();
  const isRequest = directSetup.test(text) && !/\b(?:how (?:does|do)|what (?:is|does)|what makes|review my|my existing)\b[^.!?\n]{0,60}\bsetups?\b/iu.test(text);
  if (!isRequest && !(asksWhere.test(text.trim()) && previous[0] && directSetup.test(previous[0].content))) return undefined;
  const current = setupMarket(text);
  if (current) return current;
  if (startsNewTopic.test(text)) return {};
  for (const { content } of previous) {
    const market = setupMarket(content);
    if (market) return market;
    if (startsNewTopic.test(content) || !directSetup.test(content) && !shortContinuation.test(content.trim())) break;
  }
  return {};
}

export function fundingExplanation(language: ReplyLanguage, brief = false) {
  const definition = language === 'hi' ? 'फ़ंडिंग परपेचुअल फ़्यूचर्स में लॉन्ग और शॉर्ट रखने वाले ट्रेडरों के बीच तय समय पर होने वाला भुगतान है।'
    : language === 'hinglish' ? 'Perpetual Futures mein funding longs aur shorts ke beech tay waqt par hone wali payment hai.'
      : 'Funding is a scheduled payment between traders who hold long and short positions in a perpetual futures contract.';
  if (brief) return definition + (language === 'hi' ? ' पॉज़िटिव दर पर लॉन्ग वाले शॉर्ट वालों को देते हैं और नेगेटिव दर पर उलटा होता है।'
    : language === 'hinglish' ? ' Positive rate par longs shorts ko pay karte hain aur negative rate par ulta hota hai.'
      : ' When the rate is positive, longs pay shorts. When it’s negative, shorts pay longs.');
  return definition + (language === 'hi' ? '\n\nदर पॉज़िटिव हो तो लॉन्ग वाले शॉर्ट वालों को देते हैं। दर नेगेटिव हो तो शॉर्ट वाले लॉन्ग वालों को देते हैं। मान लीजिए फ़ंडिंग के समय आपकी ₹200 की लॉन्ग पोज़िशन खुली है और दर +0.1% है। उस बार आप ₹0.20 देंगे।\n\nफ़ंडिंग पूरी पोज़िशन की कीमत पर गिनी जाती है। उतनी ही बड़ी पोज़िशन पर कम मार्जिन लगाने से वही भुगतान आपके मार्जिन का बड़ा हिस्सा बन जाता है।'
    : language === 'hinglish' ? '\n\nRate positive ho toh longs shorts ko pay karte hain. Rate negative ho toh shorts longs ko pay karte hain. Maan lijiye funding ke waqt aapki ₹200 ki long position open hai aur rate +0.1% hai. Us baar aap ₹0.20 pay karenge.\n\nFunding poori position ki value par lagti hai. Position size same rahe aur margin kam ho, toh wahi payment margin ka bada hissa ban jaati hai.'
      : '\n\nIf the rate is positive, longs pay shorts. If it’s negative, shorts pay longs. Say you have a ₹200 long open at a funding time and the rate is +0.1%. You pay ₹0.20 that time.\n\nFunding is based on the full value of your position. For the same position, using less margin makes the same payment a bigger share of your margin.');
}

export function newsSourceLesson(text: string, previous: string | undefined, language: ReplyLanguage) {
  const sources = /\b(?:news|article|headline|announcement|rumou?r|statement|khabar)\b|खबर|घोषणा|अफ़वाह|बयान/iu;
  if (!sources.test(text) || /\b(?:latest|today|right now|aaj|abhi)\b|आज|अभी/iu.test(text)) return;
  const compares = /\b(?:announcement)\b/iu.test(text) && /\brumou?r\b/iu.test(text) || /घोषणा.*अफ़वाह|अफ़वाह.*घोषणा/u.test(text);
  const checks = /\b(?:source|link|verify|check)\b|स्रोत|पुष्टि/iu.test(text) && /\b(?:without|missing|no|nahi|nahin)\b|नहीं|बिना/iu.test(text);
  if (!compares && !(checks && (sources.test(previous ?? '') || /\b(?:statement|announcement)\b|बयान|घोषणा/iu.test(text)))) return;
  if (checks && !compares) {
    if (language === 'hinglish') return 'Article mein dekhiye ki statement kisne di, kis date par di aur kaunse words seedhe quote kiye hain. Un words ko organization ke press page ya official transcript se milaiye. Date bhi check kijiye, kyunki purana statement nayi headline mein aa sakta hai. Original statement na mile toh us claim ko unverified rakhiye, chahe aur sites ne wahi article quote kiya ho.';
    if (language === 'hi') return 'देखिए कि लेख किस संस्था या व्यक्ति का नाम देता है, तारीख क्या है और कौन से शब्द सीधे बयान से लिया गया बताता है। उन शब्दों और तारीख को संस्था की प्रेस विज्ञप्ति या आधिकारिक प्रतिलिपि से मिलाइए। मूल बयान न मिले तो उस दावे को अपुष्ट रखें, भले कई लेख वही बात दोहरा रहे हों।';
    return 'Find the named speaker, date, and exact quoted words. Look for those words in the organization’s press releases or official transcript. The date matters because an old quote can appear in a new headline. If you can’t trace it to the original statement, keep the claim unverified even if other sites repeat it.';
  }
  if (language === 'hinglish') return 'Announcement mein aap dekh sakte hain ki kis organization ne kya publish kiya aur kab. Rumour mein kisi aur ka claim hota hai jiska original source abhi clear nahi. Agar article mein link missing hai, organization ki website ya press page par statement ke exact words aur date dhundhiye. Wahan bhi na mile toh article ke claim ko unverified rakhiye. Ek hi report kai jagah copy ho jaaye toh bhi original source ki jagah nahi leti.';
  if (language === 'hi') return 'घोषणा के लिए देखें कि किस संस्था ने क्या जारी किया और कब। अफ़वाह में कोई दावा हो सकता है जिसका मूल स्रोत साफ़ न हो। अगर लेख में लिंक नहीं है, तो संस्था की वेबसाइट पर बयान के असली शब्द और तारीख ढूँढिए। वहाँ भी पुष्टि न मिले तो दावे को अपुष्ट मानिए। एक ही खबर कई जगह छपने से उसका मूल स्रोत नहीं बदलता।';
  return 'An announcement is something you can trace to the organization that issued it and the date it was published. A rumor is a claim whose source or status is still uncertain. If an article omits the link, look for the exact wording and date in the organization’s releases. If you can’t verify it there, treat the claim as unconfirmed. Multiple copies of the same report still trace back to one source.';
}

export function explainsFunding(text: string) {
  return /\b(?:explain|what (?:is|does)|how (?:does|is)|kaise|kya|matlab)\b[^.!?\n]{0,44}\bfunding\b|\bfunding\b[^.!?\n]{0,28}\b(?:kaise|kya|matlab|works?|payments? mean)\b|फ़ंडिंग[^।]{0,32}(?:क्या|कैसे)/iu.test(text)
    && !/\b(?:current|latest|live|now|calculate|kitna|today)\b[^.!?\n]{0,24}\bfunding\b|\b(?:hypothetical|how much|how (?:would|does) (?:positive|negative))\b/iu.test(text);
}

export function mixedStopExplanation(text: string, language: ReplyLanguage) {
  if (!/\b(?:explain\s+(?:what|how)|what\s+does|how\s+does)\s+(?:an?\s+)?stop(?:[ -]loss)?\s+order\b|\bstop(?:[ -]loss)?\s+order\s+(?:kya|kaise)\b/iu.test(text)) return;
  if (language === 'hi') return 'स्टॉप भाव छूने पर ऑर्डर ट्रिगर होता है। स्टॉप-मार्केट उपलब्ध भाव पर भर सकता है। स्टॉप-लिमिट तय भाव या बेहतर पर भर सकता है, और कभी-कभी खुला रह जाता है।';
  if (language === 'hinglish') return 'Stop price hit hone par order trigger hota hai. Stop-market available price par fill ho sakta hai. Stop-limit aapke limit price ya usse behtar par fill ho sakta hai, ya open reh sakta hai.';
  return 'A stop price triggers the order. A stop-market can fill at the available price, which can differ from the trigger. A stop-limit sets a price bound and can remain unfilled.';
}

export function feeCodeLesson(text: string) {
  return /\bjava\b/i.test(text) && /\b(?:crypto|exchange|trading)\b/i.test(text)
    && /\bfees?\b/i.test(text) && /\b(?:code|method|function|calculat\w*)\b/i.test(text);
}

export function explainFeeCode(language: ReplyLanguage) {
  const explanation = language === 'hi' ? 'फ़ीस = फ़िल का भाव × मात्रा × दशमलव दर। उदाहरण के लिए, 0.1% की दशमलव दर 0.001 है। हर फ़िल की फ़ीस अलग निकालें और एक्सचेंज की राउंडिंग लागू करें।'
    : language === 'hinglish' ? 'Fee ke liye fill price × quantity × decimal rate use kijiye. Misaal ke liye, 0.1% ka decimal rate 0.001 hai. Har fill ki fee alag calculate kijiye aur exchange ki rounding follow kijiye.'
      : 'Multiply fill price by quantity and the fee rate as a decimal. For example, 0.1% is 0.001. Calculate each fill separately and apply the exchange’s rounding rule.';
  return `${explanation}\n\n\`\`\`java\nstatic java.math.BigDecimal quoteFee(java.math.BigDecimal price,\n    java.math.BigDecimal quantity, java.math.BigDecimal decimalRate) {\n    return price.multiply(quantity).multiply(decimalRate);\n}\n\`\`\``;
}

export function stopProtectionAnswer(text: string, language: ReplyLanguage) {
  if (!/(?:\b(?:stop(?:[- ]?(?:loss|market|limit))?|sl)\b|स्टॉप)/iu.test(text)
    || !/(?:\b(?:never lose|lose more|maximum loss|cap(?:s|ped)? (?:my |the )?(?:loss|risk)|prevent(?:s)? liquidation|guarantee\w*|zyada loss|loss fix|liquidat\w* nahi)\b|गारंटी|ज़्यादा नुकसान|नुकसान तय)/iu.test(text)
    || /\b(?:compare|difference|calculate|where|which|should i|what price|why|kaise)\b/iu.test(text)) return;
  if (language === 'hi') return 'स्टॉप से नुकसान की सीमा तय नहीं होती। स्टॉप-मार्केट खराब भाव पर भर सकता है और स्टॉप-लिमिट अधूरा रह सकता है।';
  if (language === 'hinglish') return 'Stop se loss fix nahi hota. Stop-market ka fill worse price par ho sakta hai aur stop-limit shayad fill hi na ho.';
  return 'A stop doesn’t cap your loss. A stop-market can fill at a worse price, and a stop-limit may never fill.';
}
