import { explainTradingConcept, startsNewTopic, tradingConcept, type ChatMessage, type ReplyLanguage } from './copilot-conversation.ts';
import { financialHistoryReply, isCapitalRiskRequest } from './copilot-financial-history.ts';
import type { ReplyTemplate } from './copilot-reply-templates.ts';
import { fundingExplanation } from './copilot-turn-routing.ts';

const shorter = /^(?:(?:please\s+|(?:can|could) you\s+)?(?:keep it (?:short|brief)|make (?:it|that) shorter|shorter|too (?:long|wordy)|get to the point|give me the short version|one sentence)(?: please)?|(?:itna (?:lamba|long) (?:mat (?:bata|bolo|samjhao)|nahi)|seedha point pe aa|short mein (?:bata|samjha)|aur short)(?:[, ]+(?:seedha point pe aa|bas main point))?|(?:इतना लंबा मत बताओ|सीधे मुद्दे पर आओ|और छोटा करो))[.!?।\s]*$/iu;
const simpler = /^(?:(?:please\s+)?(?:(?:can|could) you\s+)?(?:say (?:it|that) (?:more simply|in simpler words)|explain (?:it |that )?(?:again|more simply|in simple words)|put (?:it|that) (?:another way|more simply))|(?:(?:isko|usko|yeh|ye)\s+)?(?:simple (?:words|language) (?:mein|me) (?:samjha|bata)o?|dobara samjhao?)|(?:फिर से समझाओ|आसान भाषा में समझाओ))[.!?।\s]*$/iu;
const dissatisfaction = /^(?:bhai[, ]+)?(?:kya (?:bakwaas|bakwas) answer diya hai tune|that (?:answer|reply) (?:was bad|missed my point|was wrong)|you missed my point|that's not what i asked|ye (?:answer|jawab) galat hai|जवाब समझ नहीं आया)[.!?।\s]*$/iu;
const brevityPreference = /^(?:i (?:prefer|want) (?:short|brief|concise) (?:answers|replies)|mujhe answers? short chahiye(?:,? sirf important cheezein)?|मुझे छोटे जवाब चाहिए)[.!?।\s]*$/iu;

export function replyRevision(text: string) {
  const clean = text.trim();
  return shorter.test(clean) ? 'shorter' : simpler.test(clean) ? 'simpler' : dissatisfaction.test(clean) ? 'repair' : undefined;
}

// Simple definitions do not require a model or current market observations.
export function plainExecutionExplanation(question: string, language: ReplyLanguage, brief = false) {
  const text = question.trim().replace(/[.!?।]+$/u, '');
  if (/^(?:(?:what (?:is|does)|explain) (?:a )?funding(?: (?:payment|rate))?(?: in (?:a )?perpetual(?: futures?| contract)?)?(?: mean)?|funding(?: rate)? (?:ka matlab(?: kya (?:hai|hota hai))?|kya (?:hai|hota hai)))$/iu.test(text)) {
    return fundingExplanation(language, brief);
  }
  const fillQuestion = text.replace(/^(?:bhai[,\s]+)?(?:screen (?:pe|par) [^.!?\d]{1,40}\.\s*)?/iu, '');
  const asksAboutFill = /^(?:why|how) (?:can|could|might|does|would) (?:an?|the) (?:market )?order fill at (?:a price (?:i|you) (?:didn[’']t|did not) expect|a different price(?: than (?:i|you) expected)?)$/iu.test(fillQuestion)
    || /^market order (?:ka |ki )?fill (?:us(?:se)? |price se )?(?:alag|different) (?:kyu+n?|kaise)(?: (?:aata hai|aa sakta hai|milta hai|ho sakta hai))?$/iu.test(fillQuestion);
  if (asksAboutFill) {
    if (brief) return marketFillExplanation(language);
    if (language === 'hinglish') return 'Market order aate hi available buy ya sell orders se match hota hai.\n\nMaan lijiye dikh rahe price par aapke buy order ki sirf aadhi quantity milti hai. Tab kuch hissa doosre price par fill ho sakta hai, jahan sellers zyada maang rahe hain.\n\nExpected price aur average fill ke farq ko slippage kehte hain.';
    if (language === 'hi') return 'मार्केट ऑर्डर पहुँचते ही उस वक्त उपलब्ध खरीद या बिक्री ऑर्डरों से मैच होता है।\n\nमान लीजिए स्क्रीन पर दिख रहे भाव पर आपके खरीद ऑर्डर की आधी मात्रा ही उपलब्ध है। बाकी हिस्सा ऊँचे भाव पर भर सकता है।\n\nउम्मीद के भाव और असल औसत भाव के फ़र्क को स्लिपेज कहते हैं।';
    return 'A market order matches the buy or sell orders available when it arrives.\n\nSay there’s only enough for half of a paper buy at the displayed price. The rest might fill at a higher price.\n\nThe gap between the price you expected and your average fill is called slippage.';
  }
}

export function marketFillExplanation(language: ReplyLanguage, side?: 'buy' | 'sell') {
  if (side) {
    const buy = side === 'buy';
    if (language === 'hinglish') return `Screen ka price order pahunchne tak badal sakta hai. Market ${side} mein best price par ${buy ? 'sellers' : 'buyers'} ke paas poori quantity na ho, toh baaki order ${buy ? 'upar' : 'neeche'} ke prices par fill ho sakta hai. Expected price aur average fill ke farq ko slippage kehte hain.`;
    if (language === 'hi') return `ऑर्डर पहुँचने तक स्क्रीन का भाव बदल सकता है। अगर सबसे अच्छे भाव पर ${buy ? 'बेचने' : 'खरीदने'} के लिए पूरी मात्रा उपलब्ध न हो, तो बचा हुआ हिस्सा ${buy ? 'ऊँचे' : 'नीचे'} भावों पर भर सकता है।`;
    return `The price on your screen can change before the order arrives. If there isn’t enough quantity at the best price, a market ${side} can fill across several ${buy ? 'higher asks' : 'lower bids'}. The gap between the expected price and the average fill is slippage.`;
  }
  if (language === 'hinglish') return 'Market order fill hone tak screen wala price badal sakta hai. Us price par poori quantity available na ho, toh order ka kuch hissa doosre price par fill ho sakta hai. Jo price expect kiya tha aur jo average fill mila, unka farq slippage hai.';
  if (language === 'hi') return 'मार्केट ऑर्डर भरने तक स्क्रीन पर दिख रहा भाव बदल सकता है। दिख रहे भाव पर पूरी मात्रा उपलब्ध न हो, तो ऑर्डर का बाकी हिस्सा दूसरे भाव पर भर सकता है। उम्मीद और असल भाव के इस फ़र्क को स्लिपेज कहते हैं।';
  return 'The price can change before a market order fills. If there isn’t enough quantity at the price you saw, parts of your order can fill at different prices. The gap between the expected price and your actual average fill is slippage.';
}

export function recentReplyContext(history: ChatMessage[] = []) {
  // Exact financial inputs come from the owned transcript tools, independently of this model window.
  return history.slice(-9, -1).map(({ role, content }) => ({ role, content: content.slice(0, 1200) }));
}

export function polishRomanHinglish(text: string) {
  return text
    .replace(/^([*\s]*)(?:bhai|yaar|bro)[,!.]\s*/imu, '$1')
    .replace(/\b(tum(?:he|se|hara|hari|hare)?|tujhe|tera|teri|tere)\b/giu, word => ({
      tum: 'aap', tumhe: 'aapko', tumse: 'aapse', tumhara: 'aapka', tumhari: 'aapki', tumhare: 'aapke',
      tujhe: 'aapko', tera: 'aapka', teri: 'aapki', tere: 'aapke',
    })[word.toLowerCase()] ?? word)
    .replace(/\b(sakte|sakti|karte|karti|kharidte|badhate|rakhe|rahe|rahi)\s+ho\b/giu, '$1 hain')
    .replace(/\b(aap\s+(?:(?:kaise|kahan|kidhar|kaun)\s+)?)ho\b/giu, '$1hain')
    .replace(/\b(likho|padho|socho|dekho|batao|banao|samjho|karo)\b/giu, verb => ({
      likho: 'likhiye', padho: 'padhiye', socho: 'sochiye', dekho: 'dekhiye',
      batao: 'batayiye', banao: 'banaiye', samjho: 'samajhiye', karo: 'kijiye',
    })[verb.toLowerCase()] ?? verb);
}

const protectiveStop = /\b(?:sl|stop[ -]?loss|protective stop)\b|\b(?:mov\w*|widen\w*|chang\w*|set\w*|plac\w*)\s+(?:(?:a|an|my|your|the)\s+)?stop\b|स्टॉप(?:[ -]?लॉस)?/iu;
const addingToLoss = /\b(?:averag(?:e|ing)\s+down|averaging(?!\s+(?:up|window|period))|average\s+k(?:ar|r)\w*|add(?:ing|s)?\s+(?:to|more to|size to)\s+(?:(?:a|the|my|an?)\s+)?(?:losing|underwater)\b)|एवरेजिंग|घाटे\s+में[^।!?\n]{0,32}(?:बढ़ा|जोड़)/iu;
const asksForHabitHelp = /\b(?:how (?:do|can|should) i|help me|guide (?:me|karo)|practical (?:way|step)|habit|avoid|keep(?:s| on)? (?:moving|changing|widening|adding)|often|dikkat|sudhar\w*|kaise|theek se laga\w*|na kar\w*)\b|कैसे|आदत|बार[ -]?बार|समझाइए/iu;
const asksForSameHabit = /^(?:please\s+)?(?:help me with (?:that|both)|how can i fix (?:that|both)|guide me|(?:can you )?(?:give|show)(?: me)? (?:one|a|an) (?:simple |paper |worked )?example|(?:ek )?(?:simple )?example (?:do|dijiye|se samjha(?:o|iye))|mujhe guide kijiye|mujhe guide karo|isko kaise sudharu|इसे कैसे सुधारूँ|एक आसान उदाहरण दीजिए)[?!.।\s]*$/iu;
const habitObstacle = /\b(?:math pata|i (?:know|understand) the (?:math|risk)|control nahi hota|can['’]t (?:help myself|control it|stick to it)|(?:i tried|i did it) (?:again|anyway)|(?:i|i still) (?:widened|moved) (?:my|the) (?:sl|stop)|(?:still|phir) (?:added|add kar diya)|(?:sl|stop) phir (?:change|move)|was (?:already )?planned|pehle se planned)\b|गणित समझ|काबू नहीं/iu;
const practiceRequest = /\b(?:rehearse|quiz|role.?play|practice (?:both|this|it|scenario|moving|resisting|the next)|paper (?:exercise|scenario)|practice kar(?:te|ao|aye|aiye))\b|अभ्यास (?:कर|कीजिए)/iu;
const toolLesson = /\b(?:stop.market|stop.limit|mark price|last price|trigger type)\b/iu;

export function tradeHabits(text: string, previous: string | undefined) {
  const direct = protectiveStop.test(text) || addingToLoss.test(text);
  const exampleRequested = /\bexample\b|उदाहरण/iu.test(text);
  const practiceRequested = practiceRequest.test(text);
  const reflecting = habitObstacle.test(text);
  const followup = !startsNewTopic.test(text) && (asksForSameHabit.test(text.trim()) || reflecting || practiceRequested);
  if (!direct && !followup || !asksForHabitHelp.test(text) && !followup && !exampleRequested && !practiceRequested) return;
  if (!direct && toolLesson.test(text)) return;
  const subject = direct ? text : previous;
  if (!subject) return;
  const stop = protectiveStop.test(subject);
  const add = addingToLoss.test(subject);
  if (!stop && !add) return;
  const exchangeContext = startsNewTopic.test(text) ? text : `${text}\n${previous ?? ''}`;
  const futures = /\b(?:futures?|perps?|perpetuals?)\b|फ़्यूचर्स|फ्यूचर्स/iu.test(exchangeContext);
  return { stop, add, futures, exampleRequested, practiceRequested, reflecting };
}

type TradeHabits = NonNullable<ReturnType<typeof tradeHabits>>;

export function tradeHabitEvidence({ stop, add, futures }: TradeHabits) {
  return [
    stop && 'Stop discipline: define what invalidates the trade idea before entry. Widening a stop in the direction of a loss increases potential loss at the same position size. A stop order is separate from the rule that invalidates the idea.',
    add && 'Adding to a losing long can lower the average entry while increasing quantity. Each further price move then affects more units. Rehearse a single paper entry and notice the urge to add, keeping the original paper size.',
    futures && stop && 'Futures: the venue determines whether mark, last or another price triggers the order. A trigger is different from a fill. Stops can slip or fail to fill and do not guarantee protection from liquidation.',
  ].filter(Boolean).join(' ');
}

export function averagingPaperExample(language: ReplyLanguage, followup = false) {
  const example = language === 'hi'
    ? '**एक काल्पनिक उदाहरण।** एक यूनिट 100 पर ली और दूसरी 90 पर जोड़ी। औसत 95 हुआ और मात्रा दो यूनिट हो गई। भाव 85 पर आए तो लागत से पहले घाटा 20 होगा। दूसरी यूनिट के बिना घाटा 15 होता।'
    : language === 'hinglish'
      ? '**Paper example.** Ek unit 100 par li aur doosri 90 par add ki. Average 95 aur quantity do units ho gayi. Price 85 par hua toh costs se pehle loss 20 hoga. Add na kiya hota toh loss 15 hota.'
      : '**Paper example.** You take one unit at 100 and add one at 90. Your average falls to 95 and you now hold two units. At 85, your loss before costs is 20. Without the add, it is 15.';
  if (!followup) return example;
  return example + (language === 'hi' ? ' दूसरी यूनिट जोड़ते समय भाव 90 ही है, इसलिए उस पल घाटा 10 ही रहता है।'
    : language === 'hinglish' ? ' Ek baat notice kijiye. Doosri unit add karte waqt price ab bhi 90 hai, toh us pal loss 10 hi rehta hai.'
      : ' Look at the instant you add. At 90 your loss is still 10 before costs, because the new unit was just bought at that price.');
}

export function tradeHabitFallback({ stop, add, futures, exampleRequested, reflecting, practiceRequested }: TradeHabits, language: ReplyLanguage, followup = false) {
  const hi = language === 'hi';
  const roman = language === 'hinglish';
  if (exampleRequested && add) return averagingPaperExample(language, followup);
  if (exampleRequested && stop) return hi
    ? 'एक पेपर उदाहरण सोचिए। आपकी वजह यह है कि भाव एक तय दायरे में है। अगर वह दायरे से बाहर जाता है, तो उस वजह की दोबारा जाँच करनी होगी। पेपर एंट्री से पहले वही शर्त लिखें जिसे आप बाद में देख सकें।'
    : roman
      ? 'Paper example sochiye. Aapki entry ka idea hai ki price ek range mein rahega. Agar price range ke bahar jaata hai, toh us idea ko dobara dekhna padega. Entry se pehle wahi condition likhiye jo aap baad mein chart par check kar sakte hain.'
      : 'In a paper example, suppose your idea depends on price staying in a range. Leaving that range would call the premise into question. Write the observable condition before the paper entry.';
  if (reflecting) return hi
    ? 'उस फैसले से ठीक पहले क्या हुआ था? देखें कि कोई नई जानकारी आई थी या फिर आप पहले से लिखे नियम पर चल रहे थे। जो वजह उस वक्त आपके पास थी, समीक्षा वहीं से शुरू करें।'
    : roman
      ? 'Us decision se theek pehle kya hua tha? Dekhiye ki koi nayi information aayi thi ya aap pehle se likhe rule par chal rahe the. Us waqt jo wajah aapke paas thi, review wahin se shuru karte hain.'
      : 'What happened immediately before that decision? Start with what you knew then and whether you had already planned for it. That gives us a specific moment to review.';
  if (practiceRequested) {
    if (add) return hi
      ? 'मान लीजिए आपके पेपर प्लान में एक ही एंट्री है। भाव उसके नीचे आ गया और आपको लग रहा है कि मात्रा बढ़ाने से कम उछाल में नुकसान भर जाएगा। अगली कैंडल देखे बिना बताइए, एंट्री की मूल वजह में क्या बदला?'
      : roman
        ? 'Maan lijiye aapke paper plan mein ek entry hai. Price neeche aaya aur lag raha hai ki add karne se chhote bounce mein loss cover ho jayega. Agli candle dekhe bina batayiye, entry ki original wajah mein kya badla?'
        : 'Suppose your paper plan allows one entry. Price falls below it and you want to add so a smaller bounce could erase the loss. Before seeing the next candle, what changed about your original reason for entering?';
    return hi
      ? 'पेपर ट्रेड में भाव स्टॉप के करीब है। एंट्री की वजह में कोई नई बात नहीं आई। आप स्टॉप दूर करना चाहते हैं। नतीजा देखे बिना बताइए, प्लान बदलने के लिए कौन-सी जानकारी चाहिए होगी?'
      : roman
        ? 'Paper trade mein price SL ke paas hai. Entry ki wajah mein koi nayi baat nahi aayi. Aapka SL door karne ka mann hai. Outcome dekhe bina batayiye, plan badalne ke liye aapko kaunsi nayi information chahiye?'
        : 'In this paper trade, price is near your stop and no new information has changed your premise. You want to widen the stop. Before seeing the outcome, what evidence would your plan require before you made that change?';
  }
  const sections: string[] = [];
  if (stop) {
    sections.push(hi
      ? '**स्टॉप का नियम।** पेपर ट्रेड में पहले लिखिए कि किस बात से आपकी एंट्री की वजह गलत साबित होगी। स्टॉप बदलने की इच्छा हो तो लिखिए कि कौन-सी नई जानकारी आई। स्टॉप को नुकसान की दिशा में दूर करने से संभावित नुकसान बढ़ता है।'
      : roman
        ? '**SL ka rule.** Paper trade mein entry se pehle likhiye ki kis baat se trade lene ki wajah galat sabit hogi. SL badalne ka mann ho toh dekhiye kya nayi information aayi. Stop ko loss ki taraf door karne se mumkin loss badhta hai.'
        : '**Stop discipline.** Before a paper entry, write down what would invalidate the trade. If you feel like moving the stop, note what new information changed that premise. Widening a stop increases the potential loss.');
  }
  if (add) {
    sections.push(hi
      ? '**घाटे में मात्रा बढ़ाना।** औसत एंट्री बेहतर दिख सकती है और कुल एक्सपोज़र फिर भी बढ़ता है। पेपर ट्रेड में एक ही एंट्री का अभ्यास कीजिए। मात्रा बढ़ाने की इच्छा हो तो वजह लिखिए और उसे मूल प्लान से मिलाइए।'
      : roman
        ? '**Averaging ka rule.** Loss mein quantity add karne se average entry behtar dikh sakti hai, lekin total exposure badhta hai. Paper trade mein ek hi entry ka practice kijiye. Add karne ka mann ho toh wajah likhiye aur apne original plan se milaiye.'
        : '**Averaging down.** Adding to a losing position can improve the average entry while increasing total exposure. Practice with one entry on paper. When you feel like adding, write down the reason and compare it with the original plan.');
  }
  if (stop && futures) {
    sections.push(hi
      ? 'फ़्यूचर्स में एक्सचेंज पर देखिए कि आपका स्टॉप किस भाव से ट्रिगर होता है। असल फ़िल अलग हो सकता है और स्टॉप लिक्विडेशन से बचने की गारंटी नहीं देता।'
      : roman
        ? 'Futures mein exchange par check kijiye ki stop kis price se trigger hota hai. Actual fill alag ho sakta hai, aur stop liquidation se bachne ki guarantee nahi deta.'
        : 'For Futures, check which price your venue uses to trigger the stop. The fill can differ from the trigger, and a stop cannot guarantee protection from liquidation.');
  }
  if (followup) {
    const practice = [
      stop && (hi ? '**स्टॉप।** पेपर एंट्री से पहले लिखें, “मेरी एंट्री की वजह तब गलत होगी जब ___।” खाली जगह में कोई ऐसी शर्त लिखें जिसे आप देख सकें। स्टॉप दूर करने का मन हो तो लिखें कि ट्रेड की वजह बदली या नुकसान देखकर असहज महसूस हुआ।'
        : roman ? '**SL.** Paper entry se pehle likhiye, “Main ye trade ___ ki wajah se le raha hoon. Agar ___ dikhe, toh meri wajah galat hogi.” Doosre blank mein aisi baat likhiye jo chart par check kar sakein. SL door karne ka mann ho toh wahi line dobara padhiye.'
          : '**Stop practice.** Before a paper entry, write, “My reason for entering would be wrong if ___.” Fill in something you could observe. If you feel the urge to move the stop farther away, write down what changed in the trade idea and how seeing the loss affected you.'),
      add && (hi ? '**एवरेजिंग।** पेपर ट्रेड में एक ही एंट्री रखें। और मात्रा जोड़ने का मन हो तो वजह नोट करें। बाद में देखें कि आपने क्या देखा और किस वजह से प्लान बदलने का मन हुआ।'
        : roman ? '**Averaging.** Paper trade mein ek hi entry rakhiye. Add karne ka mann ho toh quantity wahi rehne dijiye aur likhiye, “Add karke main kya theek karna chahta hoon?” Agar jawab hai “bas break-even,” toh aapne apna trigger pakad liya.'
          : '**Averaging practice.** Keep the paper trade to one entry. Write down when and why you want to add. After the exercise, read that note and identify what made you want to change the plan.'),
    ].filter(Boolean);
    if (stop && futures) practice.push(sections.at(-1)!);
    return practice.join('\n\n');
  }
  return sections.join('\n\n');
}

const selfAuthoredJournal = /\b(?:journal|trading notes)\b/iu;
const journalWriting = /\b(?:kaise\s+(?:likh\w*|note\b|record\b)|how\s+(?:(?:do|should|can) i )?(?:write|record|note|journal)\b)\b/iu;
const chartChecking = /\b(?:har\s+(?:\d+|do|teen|kuch)\s+min\w*|baar baar|bar bar|keep checking|can't stop checking|every few minutes)\b/iu;
const rejectsAdvice = /\b(?:advice|suggestion|approach|idea)\b[^.!?\n]{0,55}\b(?:practical nahi|practical nhi|unrealistic|(?:doesn't|does not|won't) work|(?:isn't|is not) practical)\b/iu;
const asksForSmallerRoutine = /\b(?:review|routine|plan)\b[^.!?\n]{0,55}\b(?:nahi ho raha|doesn['’]t fit|can['’]t keep up)\b[^\n]{0,80}\b(?:chhota|simpler|smaller|shorter)\b/iu;

export function checksChartRepeatedly(text: string) {
  return chartChecking.test(text) && /\b(?:chart|price)\b/iu.test(text) && /\b(?:check\w*|dekh\w*)\b/iu.test(text);
}

export function mentorRequest(text: string) {
  if (selfAuthoredJournal.test(text) && journalWriting.test(text)
    && !/\b(?:open|delete|export|show me|fetch|dikha\w*|delete karo)\b/iu.test(text)) return 'journal';
  if (rejectsAdvice.test(text) || asksForSmallerRoutine.test(text)) return 'adapt';
  if (checksChartRepeatedly(text)) return 'habit';
  if (/\b(?:entry|enter\w*|setup)\b/iu.test(text) && /\b(?:darr?|ghabra\w*|hesitat\w*|afraid|scared|atak ga(?:ya|yi))\b/iu.test(text)) return 'habit';
}

const refersToEarlierDecision = /\b(?:isko|usko|us (?:trade|(?:late )?entry|exit)|wahi|same trade|that trade|that decision|last trade|earlier|before|humne|pichl[ae])\b/iu;
const lateEntryReference = /\b(?:late entry|enter(?:ed)? late)\b/iu;
const reportsLateEntry = /\balert\b[^?？]{0,180}\b(?:entry|enter(?:ed)?)\b|\b(?:entry|entered)\b[^?？]{0,35}\blate\b/iu;
const hypotheticalEntry = /\b(?:hypothetical|suppose|for example|what if|if i|maan lo)\b/iu;
const percentRole = {
  target: /\b(?:target|plan(?:ned)?|goal)\s*(?:(?:was|tha|thi|toh|to|of|at|is)\s+)*$/iu,
  exit: /\b(?:exit(?:ed)?(?: return)?|sold|closed|book(?:ed)?|took)\s*(?:(?:[a-z0-9]{2,10}\s+)?(?:at|pe|par)\s+)?(?:(?:was|for|a|an)\s+)*$/iu,
  laterMove: /\b(?:later (?:move|rise|rally|rose|fell)|after(?:wards)? (?:it |the price )?(?:rose|fell|moved)?|rose|fell|gained|dropped)\s*$/iu,
};
const afterPercentRole = {
  target: /^\s*(?:(?:ka|ki|was the|as my)\s+)?(?:plan|target|goal)\b/iu,
  exit: /^\s*(?:(?:pe|par|gain at|loss at)\s+)?(?:exit(?:ed)?|sold|book\w*|nikl\w*|nikal\w*)\b/iu,
  laterMove: /^\s*(?:(?:move|rise|rally)\s+(?:after|later)|(?:higher|lower|up|down)\s+(?:after|later))\b/iu,
};

function decisionPercentages(text: string) {
  const clean = text.replace(/\*\*/g, '');
  return [...clean.matchAll(/([+−-]?\d+(?:\.\d+)?)\s*%/gu)].flatMap(match => {
    const before = clean.slice(0, match.index);
    const after = clean.slice(match.index + match[0].length);
    const roles = (Object.keys(percentRole) as (keyof typeof percentRole)[])
      .filter(role => percentRole[role].test(before) || afterPercentRole[role].test(after));
    const role = roles.length === 1 ? roles[0] : undefined;
    if (!role) return [];
    const value = Number(match[1]!.replace('−', '-'));
    const loss = /^\s*(?:loss(?: at (?:the )?exit)?|down)\b/iu.test(after);
    return [{ role, value: loss ? -Math.abs(value) : value }];
  });
}

export function mentorEvidence(history: ChatMessage[], request: ReturnType<typeof mentorRequest>, concise: boolean) {
  const latest = history.at(-1)?.content ?? '';
  const recent = recentReplyContext(history);
  const userTurns = recent.filter(message => message.role === 'user');
  const usesEarlierTurn = !startsNewTopic.test(latest) && (request === 'adapt' || refersToEarlierDecision.test(latest));
  const earlier = !usesEarlierTurn ? []
    : request === 'journal' && lateEntryReference.test(latest)
      ? userTurns.filter(message => reportsLateEntry.test(message.content) && !hypotheticalEntry.test(message.content)
        && !/[?？]\s*$/u.test(message.content)).slice(-2)
      : userTurns.slice(-1);
  const excerpts = [...earlier.map(message => message.content), latest];
  const figures = excerpts.flatMap((text, index) => decisionPercentages(text).map(figure => ({
    ...figure, source: index === excerpts.length - 1 ? 'latest user message' : 'earlier user message',
  })));
  return { request: request ?? 'review', concise, excerpts, figures };
}

function mentorFigureValues(evidence: ReturnType<typeof mentorEvidence>, role: keyof typeof percentRole) {
  const reported = evidence.figures.filter(item => item.role === role);
  const latest = reported.filter(item => item.source === 'latest user message');
  return new Set((latest.length ? latest : reported).map(item => item.value));
}

export function contradictsMentorFigures(text: string, evidence: ReturnType<typeof mentorEvidence>) {
  return decisionPercentages(text).some(figure => {
    const values = mentorFigureValues(evidence, figure.role);
    return values.size === 1 && !values.has(figure.value);
  });
}

export function forgotExitReason(evidence: ReturnType<typeof mentorEvidence>) {
  return evidence.request === 'review' && /\b(?:don['’]t recall|(?:can['’]t|don['’]t) remember|reason (?:is )?(?:unknown|not recorded|record nahi)|yaad nahi)\b/iu.test(evidence.excerpts.at(-1) ?? '');
}

export function ambiguousMentorExit(evidence: ReturnType<typeof mentorEvidence>) {
  return evidence.request === 'review'
    && (mentorFigureValues(evidence, 'target').size > 1 || mentorFigureValues(evidence, 'exit').size > 1);
}

export function mentorExitReviewFallback(evidence: ReturnType<typeof mentorEvidence>, language: ReplyLanguage) {
  if (!forgotExitReason(evidence)) return;
  const targets = mentorFigureValues(evidence, 'target');
  const exits = mentorFigureValues(evidence, 'exit');
  const choices = exits.size === 2 ? [...exits] : targets.size === 2 ? [...targets] : [];
  if (choices.length) {
    const [first, second] = choices;
    const label = exits.size === 2 ? 'exit' : 'target';
    if (language === 'hinglish') return `Kaunsa trade review karein, ${first}% ${label} wala ya ${second}% ${label} wala?`;
    if (language === 'hi') return `कौन-सा ट्रेड देखें, ${first}% ${label === "exit" ? "एग्ज़िट" : "टारगेट"} वाला या ${second}% वाला?`;
    return `Which trade should we review, the one with the ${first}% ${label} or the ${second}% ${label}?`;
  }
  if (targets.size !== 1 || exits.size !== 1) return;
  const [target] = targets;
  const [exit] = exits;
  if (language === 'hinglish') return `Target ${target}% tha aur aap ${exit}% par nikle. Order history se exit ka time dekhiye, phir us waqt ka koi note ya screenshot dhoondhiye. Chart se pata chal sakta hai ki price kya kar raha tha. Aapne exit kyun liya, ye record mein clear na ho toh journal mein “reason yaad nahi” likhiye.`;
  if (language === 'hi') return `आपका लक्ष्य ${target}% था और आप ${exit}% पर निकले। ऑर्डर हिस्ट्री में निकलने का समय देखें, फिर उस वक्त का कोई नोट या स्क्रीनशॉट ढूँढें। चार्ट से भाव पता चल सकता है। अगर फैसले की वजह दर्ज नहीं है, तो जर्नल में लिखें कि वजह याद नहीं है।`;
  return `Your target was ${target}% and you exited at ${exit}%. Use your order history to find the exit time, then look for a note or screenshot you saved around then. A chart can show what the price did. If you find no record of your reason, write “reason unknown” in your journal.`;
}

export function mentorHabitFallback(evidence: ReturnType<typeof mentorEvidence>, language: ReplyLanguage) {
  if (evidence.request !== 'habit') return;
  if (checksChartRepeatedly(evidence.excerpts.at(-1) ?? '')) {
    if (language === 'hinglish') return 'Chart baar-baar kholne se kaam beech mein ruk raha hai. Agli baar kholne ka mann ho toh pehle socho, “Abhi chart dekh ke main kya decide karunga?” Agar koi decision pending nahi hai, chart band rehne do aur jo kaam kar rahe the us par wapas jao.';
    if (language === 'hi') return 'बार-बार चार्ट देखने से आपका काम रुक रहा है। अगली बार देखने का मन हो, तो पूछें कि उसे देखकर अभी आपको कौन-सा फैसला लेना है। अगर कोई फैसला बाकी नहीं है, तो अपने काम पर लौटें।';
    return 'Checking the chart keeps interrupting your work. Next time you reach for it, ask what decision you need to make right now. If there’s nothing to decide, leave the chart closed and return to what you were doing.';
  }
  if (language === 'hinglish') return 'Setup sahi lagta hai, par order lagane ke waqt darr aa raha hai. Agli baar order diye bina ek line likho: “Mera entry rule abhi poora hai ya mujhe kisi cheez par doubt hai?” Us waqt ka jawab note karo. Baad mein price kidhar gaya, usse alag rakho.';
  if (language === 'hi') return 'सेटअप ठीक लगता है, पर ऑर्डर देते समय डर आता है। अगली बार बिना ऑर्डर दिए लिखें कि आपका एंट्री नियम पूरा हो रहा है या किसी बात पर शक है। उस वक्त की वजह दर्ज करें। बाद का भाव अलग रखें।';
  return 'The setup looks right to you until it’s time to place the order. Next time, rehearse it without placing an order. Write down whether your entry rule was met and what you were unsure about. Review that note separately from what the price did afterwards.';
}

export function reportedJournalLine(evidence: ReturnType<typeof mentorEvidence>, language: ReplyLanguage) {
  if (evidence.request !== 'journal' || !evidence.concise || evidence.excerpts.length !== 2) return;
  const [report, question] = evidence.excerpts;
  if (!report || !question || /\b(?:hypothetical|suppose|for example|maybe|if i|or maybe)\b/iu.test(report)) return;
  const exit = /\bI (?:exited|closed) ([A-Z0-9]{2,10}) at (?:a )?(\d+(?:\.\d+)?)\s*%\s*(?:gain|profit)\b/u.exec(report);
  const roseLater = /\b(?:it|price|the price) (?:rose|went up) (\d+(?:\.\d+)?)\s*%\s+later\b/iu.exec(report);
  if (exit && roseLater && /\b(?:early|jaldi)\b/iu.test(question) && !/\d/u.test(question)) {
    const [, asset, gain] = exit;
    const [, move] = roseLater;
    if (language === 'hinglish') return `“${asset} ${gain}% profit par band kiya. Mere exit ke baad price ${move}% upar gaya.” Exit ki wajah alag likho, agar yaad ho. Baad ka move ek observation hai, loss nahi.`;
    if (language === 'hi') return `“${asset} का ट्रेड ${gain}% मुनाफ़े पर बंद किया। निकलने के बाद भाव ${move}% बढ़ा।” अगर वजह याद है, तो उसे अलग लिखें। बाद की बढ़त एक जानकारी है।`;
    return `“I closed ${asset} at a ${gain}% gain. The price rose ${move}% later.” Add why you closed if you remember. Keep the later move in the observation, separate from what you booked.`;
  }
  const late = /\blate (?:entry|because)|\b(?:enter|entered) late\b/iu.test(`${report}\n${question}`);
  if (!late || !/\balert\b/iu.test(report) || !/\bprice\b/iu.test(report)
    || !/\b(?:watch(?:ed|ing)?|dekh\w*)\b/iu.test(report)
    || !/\b(?:after (?:my|the) alert|alert\b[^!?\n]{0,80}\bentry)\b/iu.test(report)) return;
  const asset = /\b([A-Z][A-Z0-9]{1,9})(?= (?:ka |ki )?alert\b)/u.exec(report)?.[1];
  const prefix = asset ? `${asset}: ` : '';
  const priceRose = /\bprice (?:upar|up|rose)\b/iu.test(report);
  const short = /\b(?:short|brief)\b/iu.test(question);
  if (language === 'hinglish') return `“${prefix}Alert ke baad price ${priceRose ? 'upar jaate dekha, phir late entry li' : 'dekhta raha aur entry late li'}.”${short ? '' : ' Review ke liye alert aur actual entry ka time side by side note karo.'}`;
  if (language === 'hi') return `“${prefix}अलर्ट के बाद ${priceRose ? 'भाव ऊपर जाते देखा और फिर देर से एंट्री ली' : 'भाव देखता रहा और एंट्री देर से ली'}।”`;
  return `“${prefix}After the alert, I ${priceRose ? 'saw the price rise and then entered late' : 'kept watching the price and entered late'}.”`;
}

function mentorFeedbackObstacle(evidence: ReturnType<typeof mentorEvidence>) {
  const earlier = evidence.excerpts.length > 1 ? evidence.excerpts[0]! : '';
  if (evidence.request !== 'adapt') return;
  if (/\bshifts? (?:hours|change)\b/iu.test(earlier)) return 'shifts';
  if (/\b(?:busy|workload|back-to-back meetings|time (?:nahi|nhi)|kaam (?:zyada|bahut))\b/iu.test(earlier)) return 'time';
}

export function mentorFeedbackTimePressure(evidence: ReturnType<typeof mentorEvidence>) {
  return Boolean(mentorFeedbackObstacle(evidence));
}

export function addressesMentorFeedbackObstacle(text: string, evidence: ReturnType<typeof mentorEvidence>) {
  const obstacle = mentorFeedbackObstacle(evidence);
  if (!obstacle) return true;
  if (/[?？]/u.test(text)) return false;
  return obstacle === 'shifts'
    ? /\b(?:shifts?|schedule|roster|duty)\b|शिफ़्ट|शिफ्ट|ड्यूटी/iu.test(text)
    : /\b(?:work|busy|kaam|time|schedule|meetings?)\b|काम|समय|वक़्त|वक्त/iu.test(text);
}

export function mentorFeedbackFallback(evidence: ReturnType<typeof mentorEvidence>, language: ReplyLanguage) {
  const obstacle = mentorFeedbackObstacle(evidence);
  if (obstacle === 'shifts') {
    if (language === 'hinglish') return 'Shifts badalti rehti hain, toh roz ka review fit karna mushkil hai. Jab time mile, ek recent trade dekhiye aur ek line likhiye ki entry ke waqt aapka plan kya tha aur aapne kya kiya.';
    if (language === 'hi') return 'बदलती शिफ़्टों के साथ रोज़ समीक्षा करना मुश्किल है। जब समय मिले, किसी एक हाल के ट्रेड में लिखें कि एंट्री का प्लान क्या था और आपने क्या किया।';
    return 'With shifts changing, a daily review can be hard to fit in. When you have time, pick one recent trade and write one line about what you planned at entry and what you did.';
  }
  const timePressure = obstacle === 'time';
  if (language === 'hinglish') return timePressure
    ? 'Kaam busy ho toh roz ka review fit karna mushkil ho sakta hai. Ek recent trade chuno aur bas ek line likho. Us waqt maine kya kiya aur kyun? Poora journal baad mein dekh sakte ho.'
    : 'Pichli suggestion ka kaunsa part aapke routine mein fit nahi baitha? Usi part se shuru karte hain.';
  if (language === 'hi') return timePressure
    ? 'काम के बीच रोज़ पूरा रिव्यू करना मुश्किल हो सकता है। एक हाल का ट्रेड चुनिए और बस एक लाइन लिखिए कि उस वक्त आपने क्या किया और क्यों।'
    : 'पिछली सलाह का कौन-सा हिस्सा आपके काम में फिट नहीं बैठा? उसी से शुरू करते हैं।';
  return timePressure
    ? 'A daily review can be hard to fit around work. Pick one recent trade and write one line about what you did and why.'
    : 'Which part of the earlier suggestion was hard to fit into your routine? We can start there.';
}

export function asksForBriefReplies(text: string) {
  const clean = text.trim();
  return brevityPreference.test(clean) || shorter.test(clean);
}

export function briefPreferenceReply(text: string, language: ReplyLanguage) {
  if (!brevityPreference.test(text.trim())) return;
  return language === 'hi' ? 'ठीक है। इस बातचीत में जवाब छोटे रखूँगा।'
    : language === 'hinglish' ? 'Theek hai. Is chat mein seedha point pe aaunga.' : 'Got it. I’ll keep replies brief in this chat.';
}

export function exitPlanFollowup(text: string, language: ReplyLanguage, earlierGain?: string) {
  const plan = /\b(?:(?:plan|target|profit target)\s*(?:(?:was|was to take|was to book|was at|of|toh|to|tha|is)\s+)*|(?:i (?:had )?planned (?:to take|for)\s+))(\d+(?:\.\d+)?)\s*%/iu.exec(text);
  if (!plan || !/\b(?:fear|afraid|scared|worried|darr?|ghabra\w*)\b/iu.test(text)
    || !/\b(?:give back|lose|losing|losing the gain|disappear|wapas|profit kam)\b/iu.test(text)
    || !/\b(?:gain|profit|gains)\b/iu.test(text) || /\b(?:or|ya|not|nahi|nahin)\b[^.!?]{0,12}\d+(?:\.\d+)?\s*%/iu.test(text)) return;
  const target = `${plan[1]}%`;
  if (language === 'hinglish') return `Aapka target ${target} tha${earlierGain ? ` aur aap ${earlierGain} par nikle` : ''}. Profit wapas jaane ka darr decision mein aaya. Exit se pehle dekhiye ki trade lene ki wajah badli thi ya bas woh darr badha. Agar trade ki wajah wahi thi, toh journal mein us pal ko note kijiye. Baad ki price move alag baat hai.`;
  if (language === 'hi') return `आपका लक्ष्य ${target} था${earlierGain ? ` और आपने ${earlierGain} पर निकास लिया` : ''}। मुनाफ़ा घटने का डर उस फैसले में शामिल था। देखें कि निकास से पहले ट्रेड लेने की वजह बदली थी या सिर्फ़ डर बढ़ा था। अगर वजह वही थी, तो समीक्षा में उस पल को दर्ज करें। बाद की भाव चाल अलग बात है।`;
  return `Your target was ${target}${earlierGain ? ` and you took ${earlierGain}` : ''}. Fear of giving back the gain was part of that decision. Look at what you knew just before you exited. If your reason for the trade had changed, record what changed. If the reason still held, record the moment that fear pulled you away from the plan.`;
}

const clauseSeparator = /(?:[;\n]+|,(?!\d)\s*|(?<=[?？])\s+(?=\p{L})|\s+(?:and|aur|plus|also|और)\s+)/iu;
const explicitLoss = /^(?:(?:mera|maine|mujhe)\s+[\d,.]+\s*(?:k|inr|usdt|usd|rupees?)?\s+(?:ka\s+)?loss\s+(?:hua(?: hai)?|ho gaya)|i\s+(?:just\s+)?lost\s+[$₹]?\s*[\d,.]+\s*(?:k|inr|usdt|usd|rupees?)?(?:\s+(?:on a trade|trading))?)[.!?\s]*$/iu;
const independentRequest = /[?？]|\b(?:what|why|how|explain|compare|show|kya|kaise|kyun|kitna|batao?|samjhao?)\b|क्या|क्यों|कैसे/iu;

export function mixedRiskQuestion(text: string) {
  const parts = text.split(clauseSeparator).map(part => part.trim()).filter(Boolean);
  if (parts.length < 2) return;
  const risk = parts.filter(isCapitalRiskRequest);
  if (risk.length !== 1) return;
  const rest = parts.filter(part => part !== risk[0]);
  if (rest.some(part => independentRequest.test(part) || explicitLoss.test(part))) return { risk: risk[0]!, rest };
}

export async function answerMixedRisk(question: NonNullable<ReturnType<typeof mixedRiskQuestion>>, history: ChatMessage[], language: ReplyLanguage,
  readHistory?: () => Promise<ChatMessage[]>) {
  const concepts = question.rest.map(part => ({
    concept: tradingConcept(part), loss: explicitLoss.test(part),
  } satisfies { concept: ReturnType<typeof tradingConcept>; loss: boolean }));
  if (!concepts.some(part => part.concept) || concepts.some(part => !part.concept && !part.loss)) return;
  const math = await financialHistoryReply(question.risk, history, language, readHistory);
  if (!math || /[?？]\s*$/u.test(math)) return;
  const acknowledgement = concepts.some(part => part.loss) ? (language === 'hinglish' ? 'Itna loss ek jhatka ho sakta hai.'
    : language === 'hi' ? 'इतना नुकसान एक झटका हो सकता है।' : 'A loss like that can feel like a setback.') : '';
  const uniqueConcepts = new Set<NonNullable<ReturnType<typeof tradingConcept>>>();
  for (const { concept } of concepts) {
    if (concept) uniqueConcepts.add(concept);
  }
  const explanations = [...uniqueConcepts]
    .map(concept => explainTradingConcept(concept, language));
  return [acknowledgement, math, ...explanations].filter(Boolean).join('\n\n');
}

const lossCue = /\b(?:loss(?:es)?|losing|lost|liquidated|red|khali|wiped out|broke|nuksan|nuksaan)\b|नुकसान|खाली/iu;
const debt = /\b(?:borrow\w*|loan|udhaa?r|udhar|karz|credit card)\b|उधार|कर्ज़?|लोन/iu;
const declinedDebt = /\b(?:(?:won't|won’t|will not|not going to|don't want to|decided against) (?:take (?:a )?loan|borrow\w*)|(?:loan|udhaa?r|karz) (?:nahi|nhi|nahin) (?:lu\w*|le\w*))\b|(?:उधार|लोन|कर्ज़?) नहीं/iu;
const breakEven = /\b(?:break[ -]?even|(?:entry|buy)(?: price)? (?:wapas|vaapas|back)|back to (?:my )?entry|bas ek bounce)\b|एंट्री.*वापस/iu;
const added = /\b(?:add(?:ed|ing)?|doubl(?:e|ed|ing)|averag(?:e|ing|ed) down|quantity badha\w*)\b|मात्रा बढ़|दोगुन/iu;

const coachingWriting: Partial<Record<string, string>> = {
  outcome_process_review: 'Review the moment the user stops looking because the paper result feels good. They have not said they exited. Give one replay test using the rule they actually described, with the later outcome hidden. Explain what comparing the rule and the outcome reveals. Use their situation without supplying a sample technical signal or how many trades to take.',
  break_even_paper_method: 'Walk through the requested paper practice. Pause at the urge to return to entry before seeing the next candle. Compare the original plan with any new evidence. Give one natural example of what the user could write if nothing changed. Explain why the later price does not grade the decision.',
  reentry_paper_review: 'Give a short exercise with the same setup, a different prior outcome and the next candle hidden. Compare the written entry criteria with the urge to change the plan. Explain what to record and how to tell if the previous result influenced the decision.',
  winning_streak_practice: 'Explain why wins alone do not establish a better strategy. Give an outcome-hidden paper comparison of the same written criteria. Use the wish to increase size as an observation about the decision, without recommending a size.',
  short_review_workflow: 'Fit a review of one chosen trade into the time the user reported. Give a single realistic example note comparing the original plan and what happened. Clearly label the note as an example.',
  chart_habit_review: 'Use the reported study interruption and absence of an open position. Give a concrete cue for putting off an unnecessary chart check and an observable measure to compare similar study sessions.',
};

export function groundedCoaching(history: ChatMessage[], language: ReplyLanguage) {
  const userTurns = history.filter(message => message.role === 'user');
  const latest = userTurns.at(-1)?.content ?? '';
  const prior = userTurns.at(-2)?.content ?? '';
  if (startsNewTopic.test(latest)) return;
  const topic = prior + '\n' + latest;
  const copy = (en: string, roman: string, hi: string) => language === 'hinglish' ? roman : language === 'hi' ? hi : en;
  const reply = (route: string, template: ReplyTemplate, text: string) => ({ route, template, text, writing: coachingWriting[route] });
  const asksForMethod = /\b(?:give|show|tell|explain|method|practical|tareek[ae]|samjha\w*|bata\w*)\b|तरीका|अभ्यास|समीक्षा|बताइए|दीजिए/iu.test(latest);
  if (!asksForMethod) return;

  const closeRule = /\b(?:exit|close|would leave)\b[^.!?\n]{0,42}\b(?:when|if|only after)\b[^.!?\n]{0,48}\bcandle close[sd]? inside (?:the|a) range\b|रेंज के अंदर कैंडल बंद होगी तभी निकल/iu;
  const earlyExit = /\bi (?:exited|closed|sold)\b[^.!?\n]{0,60}(?:\bbefore (?:the )?candle (?:closed|close)\b|\bwhen (?:the )?price (?:briefly )?wicked (?:in|into)\b)|मैं कैंडल बंद होने से पहले निकल/iu;
  if (closeRule.test(prior) && earlyExit.test(latest) && /\b(?:review|assess|evaluate)\b|समीक्षा/iu.test(latest)) {
    return reply('candle_close_review', 'closed_trade', copy(
      'Based on the rule you described, you exited before its condition was met. A wick into the range is an intrabar move. The rule required a candle that had already closed inside it. The later move and the trade’s result cannot tell you whether leaving early was justified at the time.\n\nIn a paper review, pause the replay at the exit. Record the rule, whether the candle had closed, and any reason you actually noted for leaving early. Then reveal the later bars. This lets you judge what you knew when you made the decision.',
      'Aap apni likhi condition poori hone se pehle nikle. Range mein wick aana candle ke beech ka move hai. Aapke rule ko range ke andar candle close chahiye tha. Baad ki price se us waqt ke faisle ki wajah pata nahi chalti.\n\nPaper review mein replay ko apne exit par rokiye. Rule, candle close hui thi ya nahi, aur jaldi nikalne ki koi us waqt ki note ki hui wajah likhiye. Phir baad ki candles dekhiye.',
      'आप अपनी लिखी शर्त पूरी होने से पहले निकल गए। शर्त थी कि कैंडल रेंज के अंदर बंद हो। बाद की बढ़त उस समय आपके पास मौजूद जानकारी का हिस्सा नहीं थी।\n\nपेपर समीक्षा में रीप्ले को अपने निकास पर रोकिए। शर्त, कैंडल बंद हुई थी या नहीं, और जल्दी निकलने की उस समय दर्ज कोई वजह लिखिए। फिर आगे की कैंडल देखिए। इससे आप फैसले को उसी वक्त की जानकारी से परख सकते हैं।'));
  }

  const paper = /\b(?:paper|simulated|rehearse)\b|पेपर|काल्पनिक/iu;
  if (paper.test(topic) && /\b(?:reward(?:ing)? the (?:result|outcome)|outcome bias|result (?:rather than|instead of) (?:the|my) plan)\b|नतीजे से फैसला/iu.test(latest)) {
    return reply('outcome_process_review', 'practice', copy(
      'In a paper replay, pause at the point where the trade goes green and you feel ready to stop reviewing it. Cover what happens next. Write down what your plan said to watch and the evidence you had for whether it was still true. If the only thing you can point to is the trade turning green, you have a result but still need to check the decision.\n\nRepeat the check on a paper trade that turns red. If you apply a different standard when the evidence is the same, the result is influencing how carefully you review the trade.',
      'Paper replay mein us pal ruk jaiye jab trade green ho aur review band karne ka mann ho. Aage ka outcome chhupaiye. Likhiye ki plan mein kya dekhna tha aur us waqt us baat ke haq mein kya evidence mila. Sirf trade green hua toh result pata chala, faisle ki quality abhi check karni hai.\n\nYahi check red trade par bhi kijiye. Evidence same hone par bhi agar review ka tareeka badal gaya, toh result aapki review ko prabhavit kar raha hai.',
      'पेपर रीप्ले में वहाँ रुकिए जहाँ मुनाफ़ा दिखते ही समीक्षा बंद करने का मन हुआ। आगे का नतीजा छिपाकर लिखिए कि योजना में क्या देखना था और उस वक्त उसके पक्ष में क्या सबूत मिला। केवल मुनाफ़ा दिखना समीक्षा पूरी होने का आधार नहीं है।\n\nयही जाँच एक घाटे वाले पेपर ट्रेड पर करें। एक जैसा सबूत होने पर अगर समीक्षा का तरीका बदलता है, तो नतीजा आपके आकलन पर असर डाल रहा है।'));
  }
  if (paper.test(topic) && breakEven.test(topic) && lossCue.test(topic) && paper.test(latest)
    && /\b(?:method|practical|tareek[ae]|exercise|rehearse)\b|तरीका|अभ्यास/iu.test(latest)) {
    return reply('break_even_paper_method', 'practice', copy(
      'Use “I just want my entry back” as the cue to pause the replay. Before looking at the next candle, write down why you entered and what new evidence would justify changing the plan. If nothing changed, write “nothing changed” and record what the original plan called for.\n\nYour entry price tells you where you break even. It cannot tell you whether the trade idea has improved. Score yourself on whether you noticed that difference before you saw the outcome.',
      'Paper replay mein us pal ruk jaiye jab lage “bas entry wapas aa jaye.” Agli candle dekhe bina likhiye ki pehle kya plan tha aur ab trade ke baare mein naya kya pata chala.\n\nEk example note ho sakta hai: “Add karne ka mann hua kyunki chhote bounce se loss cover ho jaata. Trade lene ki wajah mein kuch nahi badla.” Price baad mein wapas aa bhi jaye, review mein dekhiye ki us waqt add karne ke liye nayi wajah thi ya sirf loss cover karne ki umeed.',
      'पेपर रीप्ले में “बस एंट्री वापस आ जाए” को रुकने का संकेत बनाइए। अगली कैंडल देखने से पहले लिखिए कि ट्रेड क्यों लिया और कौन-सी नई जानकारी योजना बदलने की वजह बन सकती है। कुछ नहीं बदला तो वही लिखिए और पुरानी योजना में क्या तय था, उसे दर्ज कीजिए।\n\nएंट्री का भाव बताता है कि नुकसान कहाँ पूरा होगा। ट्रेड लेने की वजह बदली या नहीं, उसके लिए अलग सबूत चाहिए। अभ्यास में फैसला परखिए, बाद का नतीजा नहीं।'));
  }

  const paperReentry = /\b(?:second (?:entry|trade)|re[ -]?entry|next trade)\b|अगला ट्रेड|दोबारा एंट्री/iu;
  const comparePressure = /\b(?:both (?:situations|cases)|same setup)\b|दोनों स्थितियों|सेटअप एक जैसा/iu;
  if (paper.test(topic) && lossCue.test(prior) && (paperReentry.test(latest) || comparePressure.test(latest))
    && /\b(?:second trade|next trade|finish green)\b|अगला सेटअप|अगला ट्रेड/iu.test(prior)) {
    return reply('reentry_paper_review', 'practice', copy(
      'Before the second paper entry, compare the setup with your original written entry criteria. Cover the earlier P&L in your replay and write the evidence for the entry in one line. Then uncover the P&L and mark whether the same setup suddenly feels more urgent or deserves a bigger size.\n\nIf your answer changes while the setup stays identical, the previous result is affecting the decision. Review that change before you look at how the second trade would have turned out.',
      'Doosri paper entry se pehle pichhla P&L chhupa dijiye. Wahi setup apne likhe criteria se milaiye aur ek line mein entry ki wajah note kijiye. Phir P&L dekhiye aur note kijiye ki kya wahi setup zyada urgent laga ya size badhane ka mann hua.\n\nSetup same rehne par agar faisla badla, toh pehle trade ka result aapke faisle ko prabhavit kar raha hai. Doosri trade ka outcome dekhne se pehle is fark ko review kijiye.',
      'एक ही काल्पनिक सेटअप दो बार देखें। पहली बार मानिए कि पिछला पेपर ट्रेड मुनाफ़े में था, दूसरी बार कि वह नुकसान में था। अगली कैंडल छिपी रहे। दोनों बार लिखिए कि सेटअप आपकी लिखी शर्तें पूरी करता है या नहीं, उसकी वजह क्या है, और मन में कितनी मात्रा लेने की इच्छा हुई।\n\nफिर दोनों नोट मिलाइए। सेटअप एक जैसा होने पर भी अगर जल्दी या मात्रा की इच्छा बदलती है, तो पिछला नतीजा फैसले पर असर डाल रहा है। अगली कैंडल देखने से पहले यह फर्क दर्ज कीजिए।'));
  }

  if (paper.test(topic) && /\b(?:profit|wins?|won)\b|मुनाफ़?ा|जीत/iu.test(prior)
    && /\b(?:bigger size|size badha\w*|higher risk|more size)\b|मात्रा बढ़ा/iu.test(topic)
    && /\b(?:paper test|paper exercise|before (?:the )?outcome|outcome pehle)\b|पेपर अभ्यास/iu.test(latest)) {
    return reply('winning_streak_practice', 'practice', copy(
      'A winning streak can make more size feel justified even if the setup and evidence have not changed. In a paper replay, hide the outcome and the previous trade’s result. For each new setup, write down whether it meets the original criteria and why. Then show the previous result and record whether you want more size even though the same setup is on screen.\n\nThat tests whether the recent wins are changing your judgment. To test the strategy itself, apply the same written rule to unseen examples and compare the results after costs.',
      'Winning streak ke baad bigger size sahi lag sakta hai, bhale hi setup aur evidence same hon. Paper replay mein agla outcome aur pichhle trade ka result chhupaiye. Setup ko apne pehle se likhe criteria se milaiye aur wajah note kijiye. Phir pichhla result dekhiye aur likhiye ki wahi setup dekh kar zyada size lene ka mann hua ya nahi.\n\nIsse pata chalega ki recent wins aapka faisla badal rahe hain. Strategy check karne ke liye wahi likha rule naye examples par lagaiye aur costs ke baad ke nateeje milaiye.',
      'लगातार मुनाफ़े के बाद अधिक मात्रा उचित लग सकती है, भले ही सेटअप और सबूत वही हों। पेपर रीप्ले में अगला नतीजा और पिछले ट्रेड का परिणाम छिपाइए। पहले लिखिए कि सेटअप आपकी पुरानी शर्तें पूरी करता है या नहीं। फिर पिछला परिणाम देखकर लिखिए कि उसी सेटअप पर अधिक मात्रा लेने की इच्छा हुई या नहीं।\n\nयह अभ्यास फैसले पर जीत के असर को परखता है। रणनीति परखने के लिए वही लिखी शर्तें नए उदाहरणों पर लागू करें और शुल्क के बाद के नतीजे देखें।'));
  }

  if (/\b(?:trade|trades|trading)\b/iu.test(prior) && /\blunch\b/iu.test(topic)
    && /\b(?:review|routine)\b/iu.test(latest) && /\b(?:note|example)\b/iu.test(latest) && language === 'en') {
    return reply('short_review_workflow', 'mentorship',
      'Use your lunch break to review one decision from one recent trade. Find the rule you had written, check what you did at that moment, and write one line about the difference. That gives you something comparable tomorrow without needing to reconstruct the whole session.\n\nExample note: “I had planned to wait for the candle to close. I acted while it was still open. I didn’t record my reason at the time.”');
  }

  if (/\b(?:chart|price)\b|चार्ट/iu.test(prior) && /\b(?:study|work|reading|while studying)\b|पढ़ाई|पढ़ते/iu.test(topic)
    && /\b(?:habit|interrupt|progress|stop checking)\b|आदत|बार-बार/iu.test(latest)
    && /\b(?:no open position|nothing open)\b|कोई पोज़िशन खुली नहीं/iu.test(prior)) {
    return reply('chart_habit_review', 'mentorship', copy(
      'With no open position, write a tally mark when you reach for the chart during a study session. Unless you can name a specific decision that needs attention, return to the line you were reading and leave the chart for your break. Compare the number of unplanned chart opens across similarly long study sessions. Fewer unplanned opens is the measure.',
      'Jab koi position open nahi hai aur padhte waqt chart kholne ka mann ho, ek tally mark lagaiye. Agar koi specific decision abhi lena nahi hai, toh padhai par laut aaiye aur chart break mein dekhiye. Barabar duration wale study sessions mein bina plan chart kholne ki ginti milaiye. Ginti kam hona progress hai.',
      'आपकी कोई पोज़िशन खुली नहीं है। पढ़ते वक्त चार्ट खोलने का मन हो तो कागज़ पर एक निशान लगाइए। अगर कोई खास फैसला अभी लेना नहीं है, तो उसी पंक्ति पर लौटिए और चार्ट ब्रेक के लिए छोड़ दीजिए।\n\nलगभग बराबर समय वाले पढ़ाई के सत्रों में गिनिए कि आपने बिना वजह कितनी बार चार्ट खोला। वह गिनती घटे तो पढ़ाई कम बाधित हो रही है।'));
  }
}

// Only user statements within this topic can supply the trigger for a rehearsal.
export function lossConversation(history: ChatMessage[], language: ReplyLanguage) {
  const turns = history.filter(m => m.role === 'user').slice(-5).map(m => m.content);
  const latest = turns.at(-1) ?? '';
  const facts = turns.slice(Math.max(0, turns.findLastIndex(t => startsNewTopic.test(t))));
  const topic = facts.join('\n');
  const copy = (en: string, roman: string, hi: string) => language === 'hi' ? hi : language === 'hinglish' ? roman : en;
  const task = (kind: string, instruction: string, fallback: string, questions = 1,
    template?: ReplyTemplate) => ({ kind, instruction, fallback, questions, facts, template });
  if (/\b(?:paper|simulated|practice)\b|पेपर/iu.test(latest) && added.test(latest)
    && /\b(?:profit|made money|won|green|gain)\b|मुनाफ़?ा/iu.test(latest) && /[?？]|review|mistake|galti|गलती/iu.test(latest)) {
    return task('process', 'First answer directly that the profit alone cannot tell us whether adding was a mistake. Then ask if the add was planned before entry. Do not assume a broken rule, a motive, an ignored exit or what caused the profit.',
      copy('A profit alone can’t tell us whether adding was a mistake. Had you decided before entry when you would add?',
        'Sirf profit se pata nahi chalta ki add karna galti thi. Entry se pehle tay tha ki kab add karenge, ya us waqt decide kiya?',
        'सिर्फ़ मुनाफ़े से पता नहीं चलता कि मात्रा बढ़ाना गलती थी। क्या आपने एंट्री से पहले तय किया था कि कब मात्रा बढ़ाएँगे?'), 1, 'follow_up');
  }
  if (!lossCue.test(topic) && !breakEven.test(topic) && !/trad(?:e|ing)|ट्रेड/iu.test(latest)) return;
  if (debt.test(latest) && !declinedDebt.test(latest) && /[?？]|\b(?:should|restart|start|karu|chahiye|lekar|help (?:me|decide))\b|चाहिए|करूँ|लेकर|मदद/iu.test(latest)) {
    return task('borrowing', 'Discourage borrowing to trade directly. Explain that repayment remains even after a loss. Ask ONLY whether essentials are covered. No trading plan or claim about what emptied the wallet.',
      copy('I’d avoid borrowing to trade. Another loss would still leave you owing the money. Are essentials like food and rent covered?',
        'Trading ke liye udhaar mat lijiye. Agla trade bhi loss mein gaya toh bhi paise lautane honge. Ghar ke zaroori kharche abhi cover hain?',
        'ट्रेडिंग के लिए उधार मत लीजिए। नुकसान हुआ तो भी पैसे लौटाने होंगे। क्या घर के ज़रूरी खर्च पूरे हो रहे हैं?'));
  }
  if (/\b(?:one (?:question )?at a time|ask me (?:one |some )?questions?|ek[ -]ek sawa+l|sawa+l (?:puch|pooch)\w*)\b|एक[ -]एक सवाल/iu.test(latest)) {
    return task('interview', 'Acknowledge the loss of confidence gently. Ask ONLY what they did first when the last trade started going against them. No assumption about their strategy, signals or mistake.',
      copy('Losing can shake your confidence. What did you do first when your last trade went red?',
        'Loss ke baad khud par doubt hona samajh aata hai. Pichhli trade red hui toh aapne sabse pehle kya kiya?',
        'नुकसान से भरोसा हिल सकता है। पिछली ट्रेड में नुकसान दिखते ही आपने सबसे पहले क्या किया?'), 1, 'understand');
  }
  if (breakEven.test(latest) && (lossCue.test(latest) || declinedDebt.test(latest)) && !/\d|calculat|formula/iu.test(latest)) {
    return task('trigger', 'Reflect the exact wish to get back to entry. Respect a refusal to borrow. Ask only what new evidence they saw besides that hope. No examples, market factors, advice, arithmetic or diagnosis.',
      copy('Wanting the entry price back gives you a cue to notice. What changed in the trade at that moment, apart from wanting to break even?',
        '“Bas entry wapas aa jaye” waale pal ko pakadte hain. Us waqt is umeed ke alawa trade mein kya badla tha?',
        '“बस एंट्री वापस आ जाए” वाले पल पर रुकते हैं। उस उम्मीद के अलावा ट्रेड में क्या बदला था?'), 1, 'trigger');
  }
  if (/\b(?:paper|practice|rehearse)\b|पेपर|अभ्यास/iu.test(latest) && /\brule\b|नियम/iu.test(latest)
    && breakEven.test(topic) && added.test(topic)) {
    return task('rehearsal', 'Give one short first-person if-then paper practice rule using the trader’s own words about getting back to entry. Pause before adding and write what changed. One sentence only, no question or market criteria.',
      copy('On paper, if I catch myself hoping to get back to entry, I’ll pause before adding and write down what changed.',
        'Paper trade mein jab “bas entry wapas aa jaye” sochun, toh add karne se pehle likhunga ki umeed ke alawa kya badla.',
        'पेपर ट्रेड में जब सोचूँ “बस एंट्री वापस आ जाए”, तो मात्रा बढ़ाने से पहले लिखूँगा कि उम्मीद के अलावा क्या बदला।'), 0, 'practice');
  }
  if (lossCue.test(latest) && /\b(?:empty|khali|wiped out|lost everything|out of money|no (?:money|capital)|capital (?:kahan|kaha|kaise)|need (?:more )?capital)\b|खाली|पैसे नहीं/iu.test(latest)) {
    return task('depleted', 'Acknowledge depleted funds. Separate household needs from trading. Ask only about immediate essential expenses. No funding suggestions or recovery plan.',
      copy('Losing that money can feel overwhelming. Are your essential expenses covered right now?',
        'Paise khatam hone ka pressure samajh aata hai. Ghar ke zaroori kharche abhi cover hain?',
        'पैसे खत्म होने का दबाव समझ आता है। क्या अभी ज़रूरी खर्च पूरे हो रहे हैं?'));
  }
}

// A fallback can teach a review method using the decision the trader actually described.
export function acknowledgePaperRule(text: string, language: ReplyLanguage) {
  if (/[?？]|\b(?:can|could|help|explain|should|where|kaise|bata\w*)\b|कैसे|बताइए|समझाइए|मदद/iu.test(text)
    || !/^(?:\s*(?:my|i (?:wrote|set)|mera|maine)\b|\s*(?:मेरा|मेरी|मैंने|पेपर ट्रेड में मेरा|पेपर ट्रेड के लिए मैंने))/iu.test(text)
    || !/\b(?:paper|replay)\b|पेपर|रीप्ले/iu.test(text)
    || !/\b(?:rule|plan)\b|नियम|योजना/iu.test(text)
    || !/\bcandle (?:closes?|closed|close)\b|कैंडल बंद/iu.test(text)) return;
  if (language === 'hi') return 'पेपर ट्रेड की समीक्षा में कैंडल बंद होने की जो शर्त आपने बताई है, उसे साथ रखेंगे। उस वक्त आपने क्या किया और कैंडल बंद हुई थी या नहीं, यही दोनों बातें मिलाने में काम आएँगी।';
  if (language === 'hinglish') return 'Is paper trade ke review mein candle close ki jo condition aapne batayi hai, use saath rakhenge. Jab decision review karenge, us waqt aapne kya kiya aur candle close hui thi ya nahi, dono compare kar sakte hain.';
  return 'For this paper trade, I’ll use the candle-close condition you described. In the review, we can compare what you did with whether the candle had actually closed at the time.';
}

export function contextualReviewReply(history: ChatMessage[], language: ReplyLanguage) {
  const turns = history.filter(message => message.role === 'user');
  const latest = turns.at(-1)?.content ?? '';
  const previous = turns.at(-2)?.content ?? '';
  if (startsNewTopic.test(latest)) return;
  const copy = (en: string, roman: string, hi: string) => language === 'hi' ? hi : language === 'hinglish' ? roman : en;
  const paper = /\b(?:paper|simulat\w*|replay)\b|पेपर|रीप्ले|काल्पनिक/iu;
  const plan = /\b(?:rule|plan|evidence|reason|criteria|setup)\b|नियम|योजना|सबूत|वजह/iu;
  const openBar = /\b(?:before (?:the )?candle clos\w*|candle (?:was )?still open|incomplete candle)\b|कैंडल बंद होने से पहले|अधूरी कैंडल/iu;
  const exit = /\b(?:exit\w*|sold|closed (?:the|my) (?:paper )?(?:trade|position)|bech\w*|nikal\w*)\b|निकास|निकला|निकली|बेचा/iu;
  const review = /\b(?:review\w*|assess|judge|record|check whether|what (?:can|should) i (?:write|check)|kaise|note|compare)\b|समीक्षा|जाँच|कैसे|मिलाऊँ/iu;
  if (exit.test(latest) && openBar.test(latest) && review.test(latest) && plan.test(`${previous ?? ''}\n${latest}`)
    && /\b(?:candle clos\w*|closed candle)\b|कैंडल बंद/iu.test(previous ?? '')) {
    return copy('If your rule was to exit only after the candle closed, leaving while it was still open didn’t meet that condition. In your review, put the original rule next to the actual exit and record any reason you had at that moment for making an exception. If you can’t recover that reason, leave it unknown. Later candles can show the outcome, but they can’t supply the information you had when you exited.',
      'Agar rule candle close ke baad hi exit ka tha, toh candle open rehte nikalne par uski condition poori nahi hui thi. Review mein apna original rule aur actual exit saath likhiye. Agar us waqt exception ki koi wajah note ki thi, use bhi likhiye. Wajah yaad nahi hai toh use unknown rehne dijiye. Baad ki candles se result dikhega, us waqt ka reason nahi.',
      'अगर आपका नियम कैंडल बंद होने के बाद ही निकलने का था, तो अधूरी कैंडल पर निकलना उस नियम से अलग था। समीक्षा में एक तरफ़ अपना नियम लिखिए और दूसरी तरफ़ असली निकास। उस समय नियम से हटने की कोई वजह लिखी थी तो उसे साथ रखें। वजह याद नहीं है तो उसे अनजान ही रहने दें। बाद की कैंडल नतीजा बताती है, उस समय आपके पास कौन-सी जानकारी थी यह नहीं।');
  }
  const reviewTopic = /\b(?:journal\w*|review)\b|जर्नल|समीक्षा/iu;
  const reviewObstacle = /\b(?:mann nahi|don['’]t want|can['’]t face|hard to (?:start|open|look)|without reliving|poora session|overwhelming)\b|खोलने का मन नहीं|पूरा सत्र|शुरू करना मुश्किल/iu;
  const reviewFollowup = paper.test(latest) && /\b(?:write|note|record)\b|लिख/iu.test(latest);
  const reviewContext = reviewFollowup ? `${previous}\n${latest}` : latest;
  if (reviewTopic.test(reviewContext) && lossCue.test(reviewContext) && reviewObstacle.test(reviewContext)) {
    if (reviewFollowup && !lossCue.test(latest)) return copy(
      'Here’s a note you can fill in during the next replay: “My plan was ___. At the moment I acted, I could see ___. I did ___ because ___.” Write it while the later bars are hidden. If you can’t remember why you acted, leave that part blank. After revealing the outcome, check whether your note gives you a clear reason to compare with your plan.',
      'Agle replay mein aap aisa note bhar sakte hain: “Mera plan ___ tha. Faisle ke waqt mujhe ___ dikh raha tha. Maine ___ kiya kyunki ___.” Aage ki candles chhupi rakhiye. Wajah yaad na ho toh use khaali chhod dijiye. Result dekhne ke baad check kijiye ki aap apna decision likhe hue plan se compare kar paa rahe hain.',
      'अगले रीप्ले में यह नोट पूरा कर सकते हैं: “मेरी योजना ___ थी। फैसला लेते वक्त ___ दिख रहा था। मैंने ___ किया क्योंकि ___।” आगे की कैंडल छिपी रखें। वजह याद न हो तो उसे खाली छोड़ दें। नतीजा देखने के बाद जाँचें कि क्या नोट से आप अपने फैसले की तुलना योजना से कर पा रहे हैं।');
    return copy('Start with one decision you remember from the session. Write what you had planned, what you did, and what you remember knowing at the time. If the reason is fuzzy, write “I don’t remember” and leave it there. You can come back to the rest of the session later. This gives you one useful comparison without having to reconstruct every trade or immediately make sense of the loss.',
      'Poora session ya journal abhi kholna zaroori nahi hai. Ek decision chuniye jo yaad hai. Likhiye ki pehle kya plan tha, aapne kya kiya, aur us waqt kya pata tha. Wajah yaad nahi hai toh “yaad nahi” likhkar wahin ruk sakte hain. Isse ek decision samajhne ke liye kuch concrete milega, bina poora session dobara dekhne ke.',
      'पूरे सत्र की समीक्षा एक साथ करने की ज़रूरत नहीं है। एक फैसला चुनिए जो याद हो। लिखिए कि पहले क्या तय था, आपने क्या किया और उस वक्त क्या जानकारी थी। वजह याद नहीं है तो उसे खाली छोड़ सकते हैं। बाकी सत्र बाद में देखिए। इससे पूरे नुकसान का कारण ढूँढने के दबाव के बिना एक फैसले की तुलना करने को कुछ ठोस मिलेगा।');
  }
  const outcomes = /\b(?:win\w*|los\w*|green|red|p&l)\b|मुनाफ़?|नुकसान|नतीज/iu;
  if (paper.test(latest) && outcomes.test(latest)
    && /\b(?:urge|have to|more size|want to|make it back|feel like)\b|जल्दबाज़ी|मन करता|मात्रा बढ़ाने/iu.test(latest)
    && /\b(?:practi[cs]\w*|help|spot|exercise|replay)\b|अभ्यास|जाँच|कैसे/iu.test(latest)) {
    return copy('Pause the simulation just before the next decision and keep what happens next hidden. Write what the current setup actually shows and what you want the next trade to make up for, if anything. Then imagine the same setup after a session with the opposite result. Would you judge it by the same rule? If your reason changes even though the setup stays the same, you’ve found a moment worth reviewing.',
      'Simulator ko agle decision se pehle rokiye aur aage ka result chhupa dijiye. Pehle likhiye ki setup mein kya dikh raha hai. Phir note kijiye ki pichhle profit ya loss ki wajah se ab kya karne ka mann ho raha hai. Wahi setup ulte result ke baad imagine kijiye. Agar setup same hai lekin aapka reason badal gaya, toh review ke liye wahi pal pakadna hai.',
      'अगला फैसला लेने से पहले पेपर रीप्ले रोकिए और आगे का नतीजा छिपा रहने दें। लिखिए कि सेटअप में क्या दिख रहा है और पिछले मुनाफ़े या नुकसान की वजह से अब क्या करने का मन हो रहा है। फिर वही सेटअप सोचिए, इस बार पिछले ट्रेड का उलटा नतीजा मानकर। अगर सेटअप वही है लेकिन फैसले की वजह बदल जाती है, तो समीक्षा में उस बदलाव को दर्ज करें।');
  }
  const widenedStop = /\b(?:stop|sl)\b[^.!?\n]{0,34}\b(?:farther|wider|door|khiska\w*|move\w*)\b|स्टॉप[^।!?\n]{0,34}(?:दूर|खिसक|हटा)/iu;
  if (widenedStop.test(latest) && lossCue.test(latest) && review.test(latest)) {
    return copy('Pause the replay just before you moved the stop. Write down the original reason for entering, what the stop was meant to mark, and what new information you had before changing it. If the only change you can name is that the position went red, record that plainly. Then reveal what happened later. That gives you a way to review the decision without letting a subsequent bounce grade it.',
      'Replay mein stop khiskane se pehle wale pal par rukiye. Likhiye ki trade kyun liya tha, original stop ka kya matlab tha, aur use badalne se pehle kaunsi nayi information mili. Agar bas position red hui thi aur wajah mein kuch nahi badla, toh wahi note kijiye. Phir aage ki candles dekhiye. Isse review us waqt ki information par hoga, baad mein price wapas aayi ya nahi us par nahi.',
      'रीप्ले में स्टॉप बदलने से ठीक पहले रुकिए। लिखिए कि ट्रेड क्यों लिया था, पुराना स्टॉप किस वजह से रखा था और उसे बदलने से पहले क्या नई जानकारी मिली। अगर सिर्फ़ नुकसान दिखा था और ट्रेड की वजह में कुछ नहीं बदला था, तो वही दर्ज करें। फिर आगे की कैंडल देखें। इससे फैसले को उस वक्त की जानकारी से परख पाएँगे, बाद की वापसी से नहीं।');
  }
  if (paper.test(latest) && /\b(?:exercise|practice|drill|rehears\w*|method|tareek[ae]|abhyas)\b|अभ्यास|तरीका|रीप्ले/iu.test(latest)
    && /\b(?:plan|rule|wait\w*|urge|before (?:the|seeing)|next candle|mistake|check|hindsight|fast-forward)\b|योजना|नियम|जल्दबाज़ी|दोहरा|अगली कैंडल/iu.test(latest)) {
    return copy('Freeze the replay at the point where you’re about to make or change a decision. Keep the next bar hidden. Write the rule you had going into the trade, what you could actually see at that moment, and whether that evidence met your rule. If the evidence was inconclusive, write that down too.\n\nThen reveal the outcome. Compare your note with the decision you made. The progress to look for is whether your reason was clear before the result, even when the chart later moved the other way.',
      'Paper replay ko decision ke pal par rokiye aur agli candle chhupi rehne dijiye. Apna pehle se likha rule note kijiye, phir likhiye ki chart par us waqt kya dikh raha tha aur kya woh rule poora hua. Agar kuch clear nahi tha toh “abhi evidence clear nahi” likhna bhi review ka hissa hai.\n\nAb outcome dekhiye. Progress ka check yeh hai ki decision ki wajah aage ka result jaane bina likh paaye, chahe result baad mein kuch bhi ho.',
      'पेपर रीप्ले को उस पल रोकिए जब कोई फैसला लेने या बदलने का मन हो। अगली कैंडल छिपी रहने दें। लिखिए कि आपका पहले से तय नियम क्या था, उस वक्त चार्ट पर क्या दिख रहा था और क्या वह नियम पूरा हुआ था। अगर जानकारी अधूरी थी, तो वही दर्ज करें।\n\nफिर आगे का नतीजा देखें और अपने नोट से असली फैसला मिलाएँ। प्रगति इस बात से मापिए कि नतीजा देखने से पहले आप फैसले की वजह साफ़ लिख पाए या नहीं।');
  }
  if (exit.test(latest) && review.test(latest) && plan.test(latest) && /\b(?:later|afterward|paper|gain (?:got|shrank)|outcome)\b|बाद में|पेपर|नतीजा/iu.test(latest)) {
    return copy('Start with the exit rule you had before the trade. Put it beside what you actually saw and did at the exit. If the rule was to leave when the reason for entry no longer held, write down what changed in that reason. A shrinking gain or a later move can tell you what happened to the price. What you knew before leaving is what helps you review the decision.',
      'Exit ke pehle jo rule tay tha, use actual exit aur us waqt ki information ke saath likhiye. Agar rule entry ki wajah badalne par nikalna tha, toh dekhiye us wajah mein kya badla. Profit kam hona ya baad mein price move hona result batata hai. Faisle ka review us information se kijiye jo exit ke waqt aapke paas thi.',
      'पहले वह निकास नियम लिखिए जो ट्रेड लेने से पहले तय था। उसके साथ लिखिए कि निकलते वक्त आपने क्या देखा और क्या किया। अगर नियम एंट्री की वजह बदलने पर निकलने का था, तो देखें कि उस वजह में क्या बदला था। बाद की भाव चाल को अलग दर्ज करें। फैसला उसी जानकारी से परखिए जो उस समय आपके पास थी।');
  }
}

export function paperAddFollowUp(history: ChatMessage[], language: ReplyLanguage) {
  const [previous, latest] = history.filter(message => message.role === 'user').slice(-2).map(message => message.content);
  if (!previous || !latest || !/\b(?:paper|simulated|practice)\b|पेपर/iu.test(previous)
    || !/\b(?:i (?:added|averaged down|doubled)|add kar diya|quantity badha di)\b|मात्रा बढ़ाई/iu.test(previous)
    || /\b(?:if i|suppose|what if|imagine|hypothetic\w*|agar)\b|अगर|मान लीजिए/iu.test(previous)
    || startsNewTopic.test(latest)) return;
  const answer = latest.trim().replace(/[.!।]+$/u, '');
  const planned = /^(?:yes[, ]+)?(?:i had (?:already )?(?:planned it|written (?:it|the rule) down)|it was (?:already )?in (?:my|the) plan|(?:haan[, ]+)?pehle se (?:plan mein tha|tay tha)|पहले से तय था)$/iu.test(answer);
  const impulsive = /^(?:no[, ]+)?(?:i decided (?:on the spot|in the moment|right then)|it wasn['’]t planned|i added on impulse|(?:nahi[, ]+)?(?:usi waqt decide kiya|pehle se plan nahi tha)|उसी वक्त फैसला किया)$/iu.test(answer);
  if (!planned && !impulsive) return;
  if (language === 'hi') return planned
    ? 'आपने मात्रा बढ़ाने की शर्त पहले तय की थी। जब मात्रा बढ़ाई, तब उस शर्त के पूरा होने का क्या सबूत था?'
    : 'मात्रा बढ़ाने का फैसला उसी वक्त हुआ। उससे ठीक पहले आपने क्या देखा?';
  if (language === 'hinglish') return planned
    ? 'Add karne ki condition aapne pehle tay ki thi. Jab add kiya, tab kya dikha jisse laga ki condition poori ho gayi?'
    : 'Add karne ka faisla usi waqt hua. Usse theek pehle aapne kya dekha?';
  return planned
    ? 'You’d planned the add ahead of time. What showed you that your condition was met when you added?'
    : 'You decided to add in the moment. What did you notice immediately before you added?';
}

export function lossReplyIssue(task: NonNullable<ReturnType<typeof lossConversation>>, text: string) {
  if ((text.match(/[?？]/gu)?.length ?? 0) !== task.questions || text.split(/\s+/u).length > (task.questions ? 55 : 35)
    || task.questions && !/[?？]["”’]?\s*$/u.test(text)
    || /^(?:[-#*] |\d+[.)] )/mu.test(text) || /\p{Nd}/u.test(text)) return 'loss_focus';
  if (task.kind === 'interview' && /indicator|signal|setup|condition|strategy/iu.test(text)) return 'loss_focus';
  if (task.kind === 'borrowing' && (!debt.test(text) || !/(?:avoid|don['’]t|wouldn['’]t|shouldn['’]t|do not|against|mat |nahi|नहीं|मत )/iu.test(text)
    || !/repay|pay (?:it |them )?back|owe|debt|laut|chuka|wapas|vapas|लौटा|चुका|वापस/iu.test(text)
    || /(?:can|should|could) borrow|udhaa?r (?:le lo|le sakte)|उधार ले सकते/iu.test(text)
    || !/essential|basic|rent|expense|food|bill|kharch|zaroor|zarur|खर्च|ज़रूरी/iu.test(text))) return 'loss_focus';
  if (task.kind === 'depleted' && !/essential|basic|rent|expense|food|bill|kharch|zaroor|zarur|खर्च|ज़रूरी/iu.test(text)) return 'loss_focus';
  if (task.kind === 'trigger' && (debt.test(text) || /risk tolerance|sentiment|time[ -]?frame|indicator/iu.test(text) || !/entry|break[ -]?even|bounce|एंट्री/iu.test(text))) return 'loss_focus';
  if (task.kind === 'rehearsal' && (!/paper|practice|पेपर|अभ्यास/iu.test(text) || !/entry|break[ -]?even|bounce|एंट्री/iu.test(text) || !/write|note|likh|लिख/iu.test(text))) return 'loss_focus';
  if (task.kind === 'process' && (!/profit|gain|won|green|मुनाफ़?ा/iu.test(text) || !/plan|before|pehle|pahle|तय|पहले/iu.test(text) || /ignore|violated|tod diya|palan hua|तोड़/iu.test(text))) return 'loss_focus';
}
