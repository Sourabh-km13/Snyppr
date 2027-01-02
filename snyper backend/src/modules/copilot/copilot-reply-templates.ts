import { compareStopOrders, startsNewTopic, type ChatMessage, type ConversationIntent, type ReplyLanguage } from './copilot-conversation.ts';
import { markAndLastPriceLesson } from './copilot-question-plan.ts';

export type ReplyFormat = 'natural' | 'brief' | 'one_line' | 'one_question' | 'number_only' | 'breakdown' | 'comparison' | 'detailed';

const formats: Array<[Exclude<ReplyFormat, 'natural'>, RegExp]> = [
  ['number_only', /\b(?:just the number|number only|only the number|sirf number)\b|सिर्फ़? (?:संख्या|नंबर)/iu],
  ['one_line', /\b(?:one (?:line|sentence)|single (?:line|sentence)|ek (?:hi )?line)\b|एक (?:ही )?(?:लाइन|वाक्य)/iu],
  ['one_question', /\b(?:one (?:question )?at a time|only one question|ek[ -]ek sawa+l)\b|एक[ -]एक सवाल/iu],
  ['breakdown', /\b(?:show (?:the )?(?:two parts|work(?:ing)?)|break(?: it)? down|breakdown|dono hiss[eo])\b|दोनों हिस्से/iu],
  ['comparison', /\b(?:compare|comparison|side by side|in a table|as a table)\b|तुलना|टेबल में/iu],
  ['detailed', /\b(?:in detail|detailed explanation|deep dive|step by step|elaborate|detail mein|detail me)\b|विस्तार से/iu],
  ['brief', /\b(?:keep (?:it|the answer) (?:brief|short)|briefly|no lecture|lecture mat|short mein)\b|संक्षेप में/iu],
];

export function replyFormat(text: string, prefersBrevity = false): ReplyFormat {
  return formats.find(([, pattern]) => pattern.test(text))?.[0] ?? (prefersBrevity ? 'brief' : 'natural');
}

export const prefersProse = (format: ReplyFormat) =>
  format === 'one_line' || format === 'one_question' || format === 'number_only' || format === 'brief';

const templates = {
  proposed_trade: 'Start with the verified downside and reward at the supplied levels. Compare independent full exits unless an allocation is given. Surface the main assumption or missing fact. For plan quality, ask at most one question about invalidation.',
  open_trade: 'Start with what changed since the reported entry and what the stated plan covers. Compare only the consequences of the user’s scenarios. Keep a reported level, an assumed fill and a live observation distinct. Leave the action to the trader.',
  closed_trade: 'Review what the trader knew before acting, what they did, and what happened afterward. Use one meaningful decision criterion. An outcome alone cannot grade the decision. Ask for a detail only when it would change the review.',
  learning: 'For a short concept question, use three brief paragraphs unless the user asks for a different format. Define the concept in plain language and explain new terms. Give one worked hypothetical example addressed to the reader, using small rupee amounts where useful. Finish with a practical takeaway that adds something new. Skip greetings and recaps. Offer a check question only when the user invites practice.',
  mentorship: 'Give the useful assessment or method first. Explain why it fits the situation the trader described. If asked for practice, walk through one paper example or a check they can use. Ask only when the missing fact would change the answer you can give.',
  understand: 'Briefly acknowledge the situation and use one thing the trader disclosed. Ask one question about a specific moment.',
  trigger: 'Reflect the trader’s stated cue. Ask one question that distinguishes new information from wanting a different outcome.',
  practice: 'Continue the paper exercise at its current step. If the cue is known and the user requests a rule, offer one first-person if–then rule. In a rehearsal, ask for the reasoning before giving an outcome.',
  follow_up: 'Review the reported attempt. Compare what happened with the trader’s stated rule using one useful question or observation. Do not infer a motive or grade the decision from the outcome.',
} as const;

export type ReplyTemplate = keyof typeof templates;
export type ReplyTemplateVariant = 'dynamic' | 'plain';

export function plannedTemplate(intents: readonly ConversationIntent[]): ReplyTemplate | undefined {
  if (intents.includes('open_position')) return 'open_trade';
  if (intents.includes('trade_review')) return 'closed_trade';
  if (intents.includes('psychology')) return 'mentorship';
  if (intents.some(intent => intent === 'coaching' || intent === 'investing' || intent === 'strategy')) return 'learning';
}

export function selectedTemplate(id: ReplyTemplate, format: ReplyFormat, variant: ReplyTemplateVariant) {
  return { version: 2 as const, id, format, variant };
}

export function templateInstruction(template: ReturnType<typeof selectedTemplate>) {
  return template.variant === 'plain'
    ? 'Answer directly in short, natural prose. Use the supplied facts and keep useful detail.'
    : templates[template.id];
}

export function formatInstruction(format: ReplyFormat) {
  const instructions: Record<ReplyFormat, string> = {
    natural: '',
    brief: 'Keep the answer brief and preserve the essential point.',
    one_line: 'Use one short line of prose. Keep any essential safety or accuracy caveat in that line.',
    one_question: 'Ask at most one question this turn. Avoid a lesson or additional steps when the user is asking to be guided.',
    number_only: 'For a single verified result, return just the number and its units. Ask for the essential input if the result is undefined.',
    breakdown: 'Show the requested working or separate parts.',
    comparison: 'Use parallel phrasing for the outcomes being compared. The app supplies any verified card.',
    detailed: 'Give the depth the user requested, including relevant assumptions or exceptions.',
  };
  return instructions[format];
}

const stopMarket = /\bstop[ -]market\b|स्टॉप[ -]?मार्केट/iu;
const stopLimit = /\bstop[ -]limit\b|स्टॉप[ -]?लिमिट/iu;
const markPrice = /\bmark price\b|मार्क प्राइस/iu;
const lastPrice = /\b(?:last (?:trade )?price|last traded price)\b|आखिरी ट्रेड (?:के|का) भाव|लास्ट प्राइस/iu;

export function orderAndMarginLesson(text: string, language: ReplyLanguage) {
  const copy = (en: string, roman: string, hi: string) => language === 'hinglish' ? roman : language === 'hi' ? hi : en;
  const order = /\b(?:limit (?:buy|sell|order)|resting order)\b|लिमिट ऑर्डर/iu;
  const fill = /\b(?:fill\w*|match\w*|execute\w*)\b|फ़?िल|मैच/iu;
  const correction = /\b(?:how|why|what|if|explain|kaise|kyun?|kya|bata\w*|samjha\w*)\b|क्या|क्यों|कैसे|कैसा|समझाइए|बताइए/iu;
  if (/\b(?:buy wall|bid wall)\b|खरीद की बड़ी बोली/iu.test(text) && /\b(?:guarantee|infer|predict|next candle)\b|गारंटी|अगली कैंडल/iu.test(text)) {
    return copy('A buy wall shows a large quantity of visible buy orders at a price when you look. Those orders can be cancelled, moved, or filled by incoming sellers. It tells you about displayed liquidity at that moment. It cannot establish what the next candle will do or why the orders were placed.',
      'Buy wall ka matlab hai us waqt ek price par zyada buy orders dikh rahe hain. Woh orders cancel ho sakte hain, doosre price par move ho sakte hain, ya sellers unhe fill kar sakte hain. Isse abhi ki visible liquidity dikhti hai. Agli candle ya orders lagane ki wajah ka pata isse nahi chalta.',
      'खरीद की बड़ी बोली दिखने का मतलब है कि उस वक्त एक भाव पर खरीद की काफ़ी मात्रा दिख रही है। वे ऑर्डर हट सकते हैं, दूसरे भाव पर लग सकते हैं या बिकवाली में भर सकते हैं। इससे उस वक्त की दिख रही लिक्विडिटी का पता चलता है। अगली कैंडल कैसी होगी या वे ऑर्डर क्यों लगाए गए, यह इससे तय नहीं होता।');
  }
  if (!correction.test(text)) return;
  if (/\b(?:last (?:trade )?price)\b|लास्ट प्राइस|आखिरी ट्रेड का भाव/iu.test(text)
    && /\bmarket sell\b|मार्केट (?:सेल|बेच)/iu.test(text) && fill.test(text)) {
    return copy('Last price is where the previous trade happened. A market sell matches buy orders still available when it arrives. Imagine the last trade used up the buyers at the higher price. Your order would reach the next bids down. Even if some buyers remain at the higher price, there might be enough for only part of your order. The average of those fills can come out below the last price.',
      'Last price par pichhla trade hua tha. Market sell aapka order pahunchne ke waqt jo buy orders available hain unse match hota hai. Maan lijiye pichhle trade ne upar wale buyers ki quantity khatam kar di. Aapka order neeche ki bids tak jayega. Upar kuch quantity bachi ho toh thoda hissa wahaan aur baaki neeche fill ho sakta hai. Isliye average fill last price se kam aa sakta hai.',
      'लास्ट प्राइस पर पिछला ट्रेड हुआ था। आपका मार्केट सेल उस वक्त मौजूद खरीद बोलियों से मैच होता है जब ऑर्डर पहुँचता है। मान लीजिए पिछले ट्रेड में ऊँचे भाव पर खरीद की सारी मात्रा भर गई। तब आपका ऑर्डर नीचे की बोलियों पर जाएगा। अगर ऊँचे भाव पर थोड़ी मात्रा बची है, तो कुछ हिस्सा वहाँ और बाकी नीचे भर सकता है। इस वजह से औसत फ़िल लास्ट प्राइस से कम आ सकता है।');
  }
  if (/\b(?:tight|narrow) spread\b|कम स्प्रेड/iu.test(text) && /\b(?:sell|bids?)\b|बेच/iu.test(text) && fill.test(text)) {
    return copy(
      'A tight spread only tells you that the best bid and best ask are close. It says nothing about how much buyers are offering at the best bid. If there’s only a small bid there, a market sell can fill part of the order at that price and the rest against lower bids. The average can be worse than the quote suggested.\n\nIn replay, compare your order size with the quantity at the best bid and the next bid levels. That shows whether the order would have to reach further down the book.',
      'Tight spread ka matlab hai best bid aur best ask paas hain. Best bid par kitni quantity mil sakti hai, woh alag baat hai. Agar us price par buyers kam quantity le rahe hain, toh market sell ka kuch hissa wahaan aur baaki lower bids par fill ho sakta hai. Average sell price screen ki quote se neeche aa sakti hai.\n\nReplay mein apni order quantity ko best bid aur uske neeche ke bid levels par available quantity se milaiye. Isse pata chalega order ko kitna neeche tak jaana padta.',
      'कम स्प्रेड का मतलब है कि सबसे अच्छी खरीद और बिक्री बोलियाँ पास हैं। इससे सबसे अच्छी खरीद बोली पर उपलब्ध मात्रा पता नहीं चलती। अगर वहाँ कम मात्रा है, तो मार्केट सेल का कुछ हिस्सा वहाँ और बचा हिस्सा नीचे की बोलियों पर भर सकता है। औसत फ़िल पहले दिखे भाव से नीचे जा सकता है।\n\nरीप्ले में अपने ऑर्डर की मात्रा को सबसे अच्छी खरीद बोली और उसके नीचे की बोलियों की मात्रा से मिलाइए। इससे पता चलेगा कि ऑर्डर बुक में कितना नीचे जाना पड़ता।');
  }
  if (order.test(text) && /\btaker\b|टेकर/iu.test(text) && /\b(?:fees?|charg\w*)\b|फ़?ीस|शुल्क/iu.test(text)) {
    return copy(
      'A limit order can take liquidity. The limit sets the worst price you accept. If your buy limit can immediately match a sell order already on the book, that fill takes liquidity and can incur a taker fee. A quantity that rests and later fills can be treated differently.\n\nCheck the maker or taker label for each fill in the exchange’s trade history. The order type by itself doesn’t tell you the fee.',
      'Limit order mein limit sirf woh price tay karti hai jisse kharab fill aap accept nahi karenge. Agar buy limit lagate hi book par maujood sell order se match ho, toh aap liquidity le rahe hain. Us fill par taker fee lag sakti hai. Jo quantity book par ruk kar baad mein fill ho, uska fee treatment alag ho sakta hai.\n\nExchange ki trade history mein har fill ka maker ya taker label dekhiye. Sirf “limit” dekhkar fee ka pata nahi chalta.',
      'लिमिट ऑर्डर वह सबसे खराब भाव तय करता है जिस पर आप फ़िल स्वीकार करेंगे। मान लीजिए आपका खरीद ऑर्डर लगते ही बुक में मौजूद बिक्री ऑर्डर से मैच हो गया। उस फ़िल में आपने मौजूद लिक्विडिटी ली, इसलिए टेकर शुल्क लग सकता है। बची मात्रा बुक में रुककर बाद में भरे, तो उस फ़िल पर अलग शुल्क लग सकता है।\n\nएक्सचेंज की ट्रेड हिस्ट्री में हर फ़िल का मेकर या टेकर लेबल और लगा हुआ शुल्क देखिए। सिर्फ़ “लिमिट” से शुल्क तय नहीं होता।');
  }
  if (order.test(text) && fill.test(text) && /\bcancel\w*\b|रद्द/iu.test(text)
    && /\b(?:while|during|timing|as (?:it|the)|before|in flight|simultaneous\w*|just as)\b|उसी वक्त|पहले|बीच/iu.test(text)) {
    return copy(
      'A fill can still happen before the exchange processes your cancellation. Say part of your limit order fills, then the cancel goes through. You keep that fill and the exchange removes the unfilled remainder. If the rest fills first, there’s nothing left to cancel. Even an order that still shows as open on your screen can fill in that gap.\n\nCheck the exchange’s confirmed order status and the total filled quantity or individual fills. An order can show “Cancelled” and still have an earlier partial fill.',
      'Cancel exchange tak process hone se pehle order fill ho sakta hai. Maan lijiye limit order ka kuch hissa match hua, phir cancel process hua. Jo fill ho gaya woh rahega, aur sirf baaki quantity cancel hogi. Agar baaki hissa pehle fill ho gaya, toh cancel karne ke liye kuch nahi bachega. Screen par “Open” dikhte waqt bhi ye ho sakta hai.\n\nExchange ka confirmed order status aur total filled quantity check kijiye. “Cancelled” dikhe tab bhi pehle ka partial fill ho sakta hai.',
      'एक्सचेंज रद्द करने का अनुरोध पूरा करे, उससे पहले ऑर्डर फ़िल हो सकता है। मान लीजिए कुछ मात्रा मैच हुई और फिर ऑर्डर रद्द हुआ। जो मात्रा पहले फ़िल हुई, वह बनी रहती है। सिर्फ़ बाकी मात्रा रद्द होती है। अगर पूरी मात्रा पहले फ़िल हो जाए, तो रद्द करने को कुछ नहीं बचेगा। स्क्रीन पर ऑर्डर खुला दिखते समय भी ऐसा हो सकता है।\n\nएक्सचेंज की पुष्टि किया हुआ स्टेटस और कुल फ़िल मात्रा देखिए। “Cancelled” के साथ पहले का आंशिक फ़िल भी हो सकता है।');
  }
  if (order.test(text) && fill.test(text) && /\b(?:(?:same|its|touch\w*) (?:the )?(?:price|limit)|usi price|us[ei] price|price (?:tak|pe|par))\b|उसी भाव|भाव छुआ/iu.test(text)
    && /\b(?:last trade|print|traded|touch\w*|queue)\b|आखिरी ट्रेड|छुआ|कतार/iu.test(text)) {
    return copy(
      'A trade at your limit price shows that some orders matched at that price. It does not show that the available size reached your order. On a venue that uses price-time priority, orders already waiting at that price can fill ahead of yours. If a small sell order matches the buy orders ahead of you, the last trade can print at your price while your order stays unfilled.\n\nCheck the filled quantity on your own order. The chart records where trades happened. Your fill history shows whether you were part of them.',
      'Usi price par last trade hua, iska matlab wahan kuch orders match hue. Zaroori nahi ki fill aapke order tak pahuncha. Jo exchange price-time priority use karta hai, wahan same price par pehle se lage orders pehle match ho sakte hain. Agar seller ki quantity unhi orders mein poori ho gayi, chart par aapka price dikh sakta hai aur aapka buy order phir bhi unfilled reh sakta hai.\n\nApne order ki filled quantity dekhiye. Chart se trade ka price pata chalta hai, aapka fill order history mein dikhega.',
      'आपके लिमिट भाव पर ट्रेड होने का मतलब है कि उस भाव पर कुछ ऑर्डर मैच हुए। हो सकता है उपलब्ध मात्रा आपके ऑर्डर तक पहुँची ही न हो। जिस एक्सचेंज में भाव के बाद समय के आधार पर प्राथमिकता मिलती है, वहाँ उसी भाव पर पहले से मौजूद ऑर्डर पहले भर सकते हैं। अगर बेचने की पूरी मात्रा उन्हीं में लग गई, तो चार्ट पर आपका भाव दिखेगा और आपका ऑर्डर खुला रह सकता है।\n\nअपने ऑर्डर की कुल फ़िल मात्रा देखिए। उसी से पता चलेगा कि आपका ऑर्डर कितना भरा।');
  }
  const futures = /\b(?:futures?|perps?|perpetuals?)\b|फ़?्यूचर्स/iu;
  if (futures.test(text) && /\b(?:same|equal) (?:position |trade )?(?:size|exposure|quantity)|बराबर आकार|एक जैसी मात्रा/iu.test(text)
    && /\b(?:different|less|more) (?:initial )?margin|मार्जिन अलग/iu.test(text)) {
    return copy(
      'For two linear futures positions in the same contract, with the same size and direction, an equal price move produces the same gross P&L in quote currency. The position with less margin shows a larger percentage gain or loss on that margin. For example, the same paper loss would use up a larger share of the smaller amount set aside.\n\nGross P&L also leaves out fees and funding. Liquidation depends on how the venue measures available collateral and maintenance margin, including whether the positions use isolated or cross margin.',
      'Same linear Futures contract mein dono positions ki size aur direction same ho, toh price ka same move dono mein utna hi gross profit ya loss dega. Jisme kam margin laga hai, usme wahi result margin ke percentage mein bada dikhega. Maan lijiye paper trade mein dono ka loss barabar hai. Chhote margin ka zyada hissa us loss mein chala jayega.\n\nGross P&L mein fees aur funding shamil nahi hain. Liquidation ke liye exchange ke collateral aur maintenance margin ke rules dekhne padte hain, khaaskar isolated aur cross margin ka farak.',
      'अगर दोनों पोज़िशन एक ही लीनियर फ़्यूचर्स कॉन्ट्रैक्ट में हैं और उनकी मात्रा व दिशा बराबर हैं, तो भाव में बराबर बदलाव से दोनों का सकल लाभ या नुकसान समान होगा। कम मार्जिन वाली पोज़िशन पर वही रकम मार्जिन के बड़े प्रतिशत के बराबर होगी। पेपर उदाहरण में दोनों का नुकसान बराबर हो सकता है, पर छोटे मार्जिन का ज़्यादा हिस्सा उसमें चला जाएगा।\n\nसकल नतीजे में शुल्क और फ़ंडिंग अलग हैं। लिक्विडेशन इस पर भी निर्भर करता है कि एक्सचेंज कोलैटरल और मेंटेनेंस मार्जिन कैसे गिनता है, और मार्जिन आइसोलेटेड है या क्रॉस।');
  }
}

export function positionAccountingLesson(text: string, language: ReplyLanguage) {
  const copy = (en: string, roman: string, hi: string) => language === 'hinglish' ? roman : language === 'hi' ? hi : en;
  const explains = /[?？]|\b(?:show|explain|difference|meaning|matlab|alag|kaise|kya|samjha\w*|bata\w*)\b|क्या|अंतर|समझाइए|बताइए|फ़र्क/iu;
  if (!explains.test(text)) return;
  if (/\b(?:equity)\b|इक्विटी/iu.test(text) && /\b(?:available|free) (?:balance|margin)\b|उपलब्ध बैलेंस|उपलब्ध मार्जिन/iu.test(text)) {
    return copy('Equity is the account’s total value under the venue’s rules, which can include open gains or losses. Available balance is what remains free after the venue accounts for things like used margin or funds tied up in orders. You can have positive equity with much less available to use. The exact labels and calculation depend on the exchange.',
      'Equity account ki total value hai. Exchange ke rules ke hisaab se ismein open position ka profit ya loss aa sakta hai. Available balance woh hissa hai jo margin aur orders mein atke funds ke baad free hai. Isliye equity zyada ho sakti hai, lekin use karne ke liye available amount kam ho. Exact calculation exchange par depend karti hai.',
      'इक्विटी खाते की कुल कीमत है। एक्सचेंज के नियमों के हिसाब से उसमें खुली पोज़िशन का लाभ या नुकसान भी शामिल हो सकता है। उपलब्ध बैलेंस वह हिस्सा है जो मार्जिन और खुले ऑर्डरों में लगी रकम के बाद बचता है। इसलिए खाते की इक्विटी ज़्यादा हो सकती है, जबकि इस्तेमाल के लिए रकम कम बची हो। सही हिसाब एक्सचेंज के नियमों पर निर्भर करता है।');
  }
  const open = /\bunrealized\b|\bopen (?:profit|loss|p\s*&\s*l)\b|खुली पोज़िशन का (?:लाभ|नुकसान)|अवास्तविक लाभ/iu.test(text);
  const booked = /\b(?:booked|realized)\b|बुक किया|दर्ज लाभ/iu.test(text);
  if (!open) return;
  if (booked && /\bfunding\b|फ़ंडिंग/iu.test(text)) return copy(
    'On the portion you closed, use the actual fill to calculate booked P&L. On the portion still open, the displayed P&L is an estimate that moves with the venue’s reference price. Keep funding payments or credits in a separate column, along with trading fees. For a net result, check whether your exchange has already included them in the reported figure so you don’t count them twice.',
    'Jo hissa close ho gaya, uska booked P&L actual fill se nikaliye. Jo quantity open hai, uska P&L reference price ke saath badalta rahega. Review note mein funding ke payment ya credit ko alag rakhiye. Trading fees bhi alag dekhiye. Net result nikalte waqt check kijiye ki exchange ne ye costs reported number mein pehle se jodi hain ya nahi.',
    'जितनी मात्रा बंद हुई, उसका दर्ज लाभ या नुकसान असली फ़िल से निकालिए। बची मात्रा खुली है, इसलिए उसका अनुमान एक्सचेंज के संदर्भ भाव के साथ बदलेगा। समीक्षा में फ़ंडिंग का भुगतान या क्रेडिट अलग दर्ज करें और ट्रेडिंग शुल्क भी अलग देखें। कुल नतीजा निकालते समय जाँचिए कि एक्सचेंज ने ये लागतें पहले से शामिल तो नहीं कीं।');
  return copy('Unrealized P&L is the gain or loss on a position that is still open. For example, a paper long can show a profit when its reference price rises. That amount can change until it closes. Realized P&L uses the actual fill on the part that closed. Fees and funding can affect the net result.',
    'Unrealized P&L khuli position ka profit ya loss hai. Maan lijiye paper long ka reference price upar gaya aur screen profit dikha rahi hai. Position khuli hai toh woh amount badal sakta hai. Jo hissa actual fill par close hua, uska result realized P&L hai. Fees aur funding net amount ko badal sakti hain.',
    'खुली पोज़िशन का लाभ या नुकसान अभी अनुमान है। जैसे किसी पेपर लॉन्ग का संदर्भ भाव बढ़े तो स्क्रीन पर मुनाफ़ा दिख सकता है। पोज़िशन खुली रहने तक यह रकम बदल सकती है। जिस हिस्से का फ़िल होकर निकास पूरा हुआ, उसका नतीजा दर्ज हो जाता है। शुल्क और फ़ंडिंग से शुद्ध नतीजा बदल सकता है।');
}

export function mechanicsFollowup(text: string, prior: string | undefined, language: ReplyLanguage, format: ReplyFormat) {
  const copy = (en: string, roman: string, hi: string) => language === 'hinglish' ? roman : language === 'hi' ? hi : en;
  const liquidation = /\bliquidat\w*\b|लिक्विडेशन/iu.test(text);
  const stop = /\bstop\b|स्टॉप/iu.test(text);
  if (liquidation && stop && markPrice.test(text) && lastPrice.test(text)
    && /\b(?:which (?:comes|happens|can happen) first|order (?:can|could)|sequence|pehle)\b|किस क्रम|क्रम किस|पहले/iu.test(text)
    && !/\d|\b(?:my liquidation price|calculate|venue rules|isolated|cross margin)\b|गणना/iu.test(text)) {
    return copy(
      'Either can happen first. If the mark price reaches the liquidation threshold while the last trade is still away from your stop trigger, liquidation can begin first. If the last trade hits the stop trigger first, the exchange submits the stop order.\n\nTriggering a stop is separate from filling it. Liquidation can still start before the stop fills. The venue’s trigger and execution rules determine the actual sequence.',
      'Dono mein se koi bhi pehle ho sakta hai. Mark price liquidation ki had tak pahunch gaya par last trade price abhi stop tak nahi aaya, toh liquidation pehle shuru ho sakta hai. Agar last trade price pehle stop tak aaya, toh stop order trigger hoga.\n\nTrigger ka matlab fill ho gaya, yeh nahi hai. Stop fill hone se pehle bhi liquidation shuru ho sakta hai. Actual kram exchange ki execution rules par depend karta hai.',
      'दोनों में से कोई भी पहले हो सकता है। अगर मार्क प्राइस लिक्विडेशन की सीमा तक पहुँच जाए और आखिरी ट्रेड का भाव अभी स्टॉप तक न पहुँचा हो, तो लिक्विडेशन पहले शुरू हो सकता है। अगर आखिरी ट्रेड का भाव पहले स्टॉप तक पहुँचे, तो स्टॉप ऑर्डर पहले सक्रिय होगा।\n\nस्टॉप सक्रिय होना और उसका भरना अलग बातें हैं। स्टॉप पहले सक्रिय हो जाए, तब भी उसके भरने से पहले लिक्विडेशन शुरू हो सकता है। असली क्रम एक्सचेंज और ऑर्डर के नियमों पर निर्भर करेगा।');
  }
  if (/^(?:sirf ek line mein[: ,]+)?funding negative ho toh kaun pay karta hai[?.!\s]*$/iu.test(text.trim())
    || /^(?:in one (?:line|sentence)[,: ]+)?who pays (?:if|when) (?:the )?funding(?: rate)? is negative[?.!\s]*$/iu.test(text.trim())
    || /^(?:एक वाक्य में बताइए[, ]+)?फ़?ंडिंग (?:रेट )?नेगेटिव हो तो कौन भुगतान करता है[?।\s]*$/u.test(text.trim())) {
    return copy('When the funding rate is negative, shorts pay longs.',
      'Funding rate negative ho toh shorts longs ko pay karte hain.',
      'फ़ंडिंग दर नेगेटिव हो तो शॉर्ट वाले लॉन्ग वालों को भुगतान करते हैं।');
  }
  if (/\bfunding\b|फ़ंडिंग/iu.test(text) && /\b(?:gross|net|profit(?:able)?|pnl|p&l|gained on price|paid funding)\b|सकल|शुद्ध|मुनाफ़?ा/iu.test(text)
    && /\b(?:example|hypothetical|why|how|samjha\w*|kaise)\b|उदाहरण|कैसे/iu.test(text)
    && !/\d|\b(?:my realized|what did i pay|how much|rate right now|today's rate)\b|कितना|अभी का रेट/iu.test(text)) {
    return copy(
      'Imagine a paper long that gains from the price move. If it remains open when positive funding is applied, the long pays funding. The price gain is still positive, but the funding payment reduces the net result.\n\nTrading fees are a separate cost on execution. Funding is a payment between holders of opposite sides at the venue’s funding time. If the position receives funding instead, that payment adds to the net result.',
      'Maan lijiye paper trade mein aapki long position ka price aapke favour mein gaya. Position positive funding ke waqt open thi, isliye long side ne funding pay ki. Price move se gross profit hua, lekin funding ka paisa gaya toh net profit kam raha.\n\nEntry aur exit ki trading fees alag hain. Funding exchange ke funding time par open position par lagti hai. Agar aap funding receive karein, toh woh net result mein judti hai.',
      'मान लीजिए किसी पेपर लॉन्ग में भाव आपके पक्ष में चला। पॉज़िटिव फ़ंडिंग लगने के समय पोज़िशन खुली थी, इसलिए लॉन्ग पक्ष ने फ़ंडिंग दी। भाव की चाल से सकल मुनाफ़ा हुआ, लेकिन फ़ंडिंग चुकाने के बाद शुद्ध मुनाफ़ा कम रहा।\n\nट्रेडिंग शुल्क अलग खर्च है। फ़ंडिंग एक्सचेंज के फ़ंडिंग समय पर खुली पोज़िशन पर लागू होती है। फ़ंडिंग मिलने पर शुद्ध नतीजा बढ़ता है।');
  }
  if (markPrice.test(text) && lastPrice.test(text) && /\b(?:difference|vs\.?|compare|farak)\b|फर्क|फ़र्क|अंतर/iu.test(text)
    && !/\d|\b(?:current|live|today|liquidation price|calculate|news|which should i use)\b|अभी|निकालिए/iu.test(text)) {
    return markAndLastPriceLesson(language, prefersProse(format));
  }
  if (stopMarket.test(text) && stopLimit.test(text) && /\b(?:compare|difference|far[aqk])\b|तुलना|फर्क|फ़र्क|अंतर/iu.test(text)
    && !/\d|\b(?:my stop|my order|which|recommend|sell now|mark price|last price)\b|मेरा ऑर्डर|कौन सा/iu.test(text)) {
    if (!prefersProse(format)) return compareStopOrders(language);
    return copy('A stop-market submits a market order that can fill at a worse price, while a stop-limit submits a limit order that may not fill.',
      'Stop-market trigger par market order bhejta hai jo worse price par fill ho sakta hai, jabki stop-limit ka order unfilled reh sakta hai.',
      'स्टॉप-मार्केट उपलब्ध भाव पर भर सकता है, जबकि स्टॉप-लिमिट में भाव की सीमा रहती है और पूरा ऑर्डर बिना फ़िल हुए रह सकता है।');
  }
  if (prior && stopLimit.test(prior) && !stopMarket.test(prior) && !startsNewTopic.test(text)
    && /^(?:in one (?:line|sentence)[,: ]+)?can it trigger and still leave (?:the|my) (?:whole|entire) position open[?!.\s]*$/iu.test(text.trim())) {
    return copy('Yes, a stop-limit can trigger and fill zero units if no available trade meets its limit, leaving the whole position open.',
      'Haan, stop-limit trigger hone ke baad bhi poora position open reh sakta hai agar limit par ya usse behtar price par ek bhi unit fill na ho.',
      'हाँ, अगर तय सीमा या उससे बेहतर भाव पर एक भी यूनिट फ़िल न हो, तो स्टॉप-लिमिट ट्रिगर होने के बाद भी पूरी पोज़िशन खुली रह सकती है।');
  }
}

export function bookDepthLesson(history: ChatMessage[], language: ReplyLanguage) {
  const prompt = history.at(-1)?.content ?? '';
  const previous = history.filter(message => message.role === 'user').at(-2)?.content ?? '';
  const context = startsNewTopic.test(prompt) ? prompt : prompt + '\n' + previous;
  if (!/\b(?:shallow|thin) (?:book|depth)|\bdepth\b/iu.test(prompt)
    || !/\b(?:market[ -]buy|market order)\b/iu.test(context)
    || !/\b(?:walk me through|how|kaise|worked example)\b/iu.test(prompt)
    || /\b(?:current price|live quote|funding|futures|should i buy|should i sell|liquidation)\b/iu.test(prompt)) return;
  if (/\bspread\b/iu.test(prompt) && /\blimit order\b/iu.test(prompt)) {
    if (language !== 'en') return;
    return 'Spread and depth affect different parts of the fill. Spread is the gap between the best bid and ask. A wide spread puts the best ask farther above the bid, but says nothing about how the ask compares with the last trade. Depth is the quantity at each price. If you use up the cheapest offers, additional fills at higher asks pull the average up.\n\nImagine the cheapest seller has only part of the quantity you want. A second seller asks more. If both portions fill, your average lies between those prices. A buy limit puts a ceiling on each fill. If only the first seller meets the limit, the rest can stay unfilled.';
  }
  if (/\b(?:check|kaise|worked example)\b/iu.test(prompt) && /\border book\b/iu.test(prompt)
    && /\b(?:actual|my|mera|displayed|last price)\b/iu.test(context)) {
    if (language === 'hinglish') return 'Us fill ko check karne ke liye order pahunchne ke waqt ka order book aur apne fills saath dekhiye. Best ask se shuru karke dekhiye ki order ki quantity ke liye kitne ask levels chahiye the.\n\nPaper example mein sabse saste seller ke paas aadhi quantity hai. Doosra seller zyada price maangta hai. Dono hisse fill hue toh average dono prices ke beech aayega. Isi se thin depth ka asar samajh aata hai. Agar us waqt ki book saved nahi hai, aaj ki book se purane fill ki wajah confirm nahi kar sakte.';
    if (language === 'en') return 'Compare your fills with the ask-side depth recorded when the order arrived. Start at the best ask and add the available quantity level by level. If the cheapest offer held only part of your quantity and later fills were at higher asks, depth could explain part of the difference. Without that snapshot, the current book cannot establish why an earlier fill differed from the last trade.';
  }
}

export function stopLossLesson(text: string, language: ReplyLanguage, format: ReplyFormat, variant: ReplyTemplateVariant) {
  const [question, ...rest] = text.trim().split(/[?？।]/u);
  if (!/^(?:what (?:is|does) (?:a )?stop[ -]loss(?: mean)?|(?:explain|define) (?:a )?stop[ -]loss|stop[ -]loss (?:kya (?:hai|hota hai)|ka matlab(?: kya hai)?)|स्टॉप[ -]?लॉस क्या (?:है|होता है))[.!?\s]*$/iu.test(question!)) return;
  const example = /^(?:(?:please )?(?:show|give|use|include|explain with) (?:me )?(?:a |an |one )?(?:simple )?(?:worked |numerical |paper )?example(?: please)?|(?:ek )?(?:simple )?(?:worked |numerical |paper )?example(?: se samjha(?:o|iye)?| dijiye)?|(?:एक )?(?:सरल )?उदाहरण(?: दीजिए| से समझाइए)?)[.!\s]*$/iu;
  const detail = rest.join(' ').trim();
  const formatOnly = /^(?:please )?(?:one line(?: please)?|one sentence(?: please)?|keep it (?:short|brief)|briefly|in detail|detail mein|एक लाइन में|विस्तार से)[.!\s]*$/iu;
  if (detail && !example.test(detail) && !formatOnly.test(detail)) return;
  const copy = language === 'hi' ? {
    definition: 'स्टॉप-लॉस नुकसान सीमित करने में मदद करता है। तय भाव पर पहुँचने पर यह ट्रेड से बाहर निकलने का ऑर्डर सक्रिय करता है।',
    example: 'मान लीजिए किसी पेपर ट्रेड में आपने ₹100 पर खरीदा और ₹95 पर स्टॉप-मार्केट लगाया। भाव ₹95 तक गिरने पर मार्केट सेल ऑर्डर भेजा जाता है। तेज़ गिरावट में ऑर्डर ₹94 पर भर सकता है।',
    takeaway: 'उस स्थिति में शुल्क से पहले हर यूनिट पर ₹6 का नुकसान होगा। **₹95 ऑर्डर सक्रिय होने का भाव है। इस उदाहरण में ₹94 असली बिक्री का भाव है।**',
    brief: 'स्टॉप-लॉस तय भाव पर निकास का ऑर्डर सक्रिय करके नुकसान सीमित करने में मदद करता है, लेकिन स्टॉप-मार्केट खराब भाव पर भर सकता है।',
    detail: 'स्टॉप-लिमिट अलग तरह से काम करता है। यह स्वीकार्य भाव की सीमा तय करता है और उस सीमा पर या उससे बेहतर भाव न मिले तो अधूरा रह सकता है।',
  } : language === 'hinglish' ? {
    definition: 'Stop-loss aapka loss limit karne mein madad karta hai. Price aapke tay kiye level tak aaye toh exit order trigger hota hai.',
    example: 'Maan lijiye paper trade mein aapne ₹100 par kharida aur ₹95 par stop-market lagaya. Price ₹95 tak gire toh market sell order jaata hai. Tez girawat mein order ₹94 par fill ho sakta hai.',
    takeaway: 'Is example mein fees se pehle har unit par ₹6 ka loss hoga. **₹95 trigger price hai. ₹94 actual sell price hai.**',
    brief: 'Stop-loss tay price par exit order trigger karke loss limit karne mein madad karta hai, lekin stop-market ka fill worse price par ho sakta hai.',
    detail: 'Stop-limit mein acceptable price ki limit hoti hai. Us price par ya usse behtar price na mile toh order unfilled reh sakta hai.',
  } : {
    definition: 'A stop-loss helps limit your losses. It triggers an exit order when the price reaches a level you’ve chosen.',
    example: 'In a paper trade, say you buy at ₹100 and set a **stop-market** at ₹95. If the price falls to ₹95, it triggers a market sell order. If the price is falling quickly, it might fill at ₹94.',
    takeaway: 'In that case, you’d lose ₹6 per unit before fees. **₹95 is where the sell order triggers. ₹94 is where it actually sells in this example.**',
    brief: 'A stop-loss helps limit losses by triggering an exit order at a set price, though a stop-market can fill at a worse price.',
    detail: 'A stop-limit sets the worst price you’ll accept. It can stay unfilled if the market moves past that limit.',
  };
  if (prefersProse(format) && !example.test(detail)) return copy.brief;
  const parts = [copy.definition, copy.example, copy.takeaway];
  if (format === 'detailed') parts.push(copy.detail);
  return parts.join(prefersProse(format) || variant === 'plain' ? ' ' : '\n\n');
}
