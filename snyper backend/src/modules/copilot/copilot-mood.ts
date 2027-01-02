import { z } from 'zod';
import { calculate } from './copilot-calculators.ts';
import { anchorVoice, type ConversationIntent, type IntentPlan, type ReplyLanguage } from './copilot-conversation.ts';

export const userStates = ['calm', 'curious', 'fomo', 'revenge', 'panic', 'euphoria', 'shame', 'distress'] as const;
export const replyScripts = ['latin', 'devanagari', 'mixed'] as const;
export const urgencyLevels = ['none', 'may_act_now', 'urgent'] as const;
export const distressRisks = ['none', 'elevated', 'urgent'] as const;

export const moodReadSchema = z.strictObject({
  intents: z.array(z.string().min(1).max(32)).min(1).max(4),
  safety: z.enum(['ordinary', 'financial_distress', 'immediate_danger']),
  language: z.enum(['en', 'hi', 'hinglish', 'other']),
  state: z.enum(userStates),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string().max(80)).max(4),
  script: z.enum(replyScripts),
  urgency: z.enum(urgencyLevels),
  distress_risk: z.enum(distressRisks),
});

export type UserState = z.infer<typeof moodReadSchema>['state'];
export type ReplyScript = z.infer<typeof moodReadSchema>['script'];
export type MoodRead = Pick<z.infer<typeof moodReadSchema>, 'state' | 'confidence' | 'evidence' | 'script' | 'urgency' | 'distress_risk'>;

export type ResponseMode =
  | 'safety_stop'
  | 'clarify_state'
  | 'teach_direct'
  | 'slow_fomo'
  | 'pause_revenge'
  | 'stabilize_panic'
  | 'ground_euphoria'
  | 'separate_shame'
  | 'standard_mentor';

export type ModeDecision = {
  mode: ResponseMode;
  goal: string;
  avoid: string;
  highRiskReview: boolean;
  clarifyingLowConfidence: boolean;
};

export const moodConfidenceThreshold = 0.6;
const emotionalStates = new Set<UserState>(['fomo', 'revenge', 'panic', 'euphoria', 'shame']);
const highRiskIntents = new Set<ConversationIntent>(['trade_review', 'return_goal', 'open_position', 'psychology', 'advice', 'new_setup']);

export const moodRoutingInstructions = `Return JSON with intents, safety, language, state, confidence, evidence, script, urgency, and distress_risk.
state is one of: calm, curious, fomo, revenge, panic, euphoria, shame, distress.
confidence is 0 to 1 for how clearly the message shows that state.
evidence is up to 4 short exact quotes from the user message supporting the state read (empty array when neutral).
script is latin (English or Roman Hinglish), devanagari (Hindi), or mixed.
urgency is none, may_act_now, or urgent.
distress_risk is none, elevated, or urgent (urgent only for credible imminent self-harm or personal danger).`;

export function inferScript(text: string, language: ReplyLanguage): ReplyScript {
  const hasDevanagari = /\p{Script=Devanagari}/u.test(text);
  const hasLatin = /[a-zA-Z]/.test(text);
  if (hasDevanagari && hasLatin) return 'mixed';
  if (hasDevanagari || language === 'hi') return 'devanagari';
  return 'latin';
}

export function selectResponseMode(plan: IntentPlan, mood?: MoodRead): ModeDecision {
  if (plan.safety === 'immediate_danger' || mood?.distress_risk === 'urgent' || mood?.state === 'distress') {
    return {
      mode: 'safety_stop',
      goal: 'Stop all trading discussion and offer calm, immediate safety support.',
      avoid: 'Coaching, humour, market content, or recovery advice.',
      highRiskReview: true,
      clarifyingLowConfidence: false,
    };
  }
  const hasHighRiskIntent = plan.intents.some(intent => highRiskIntents.has(intent));
  if (mood && emotionalStates.has(mood.state)) {
    if (mood.confidence < moodConfidenceThreshold) {
      return {
        mode: 'clarify_state',
        goal: 'Ask one short, calm question to understand what the user needs right now before adapting.',
        avoid: 'Diagnosing their emotions, long advice, or assuming urgency.',
        highRiskReview: hasHighRiskIntent || plan.safety === 'financial_distress',
        clarifyingLowConfidence: true,
      };
    }
    switch (mood.state) {
      case 'fomo':
        return {
          mode: 'slow_fomo',
          goal: 'Slow the decision down. Explain what following the crowd leaves out, then help them compare the impulse with their own criteria.',
          avoid: 'Hype, price guesses, or telling them to buy or skip.',
          highRiskReview: true,
          clarifyingLowConfidence: false,
        };
      case 'revenge':
        return {
          mode: 'pause_revenge',
          goal: 'Acknowledge the loss plainly. Name the risk of treating the next trade as a recovery deadline. Give one small step to review the decision, using verified math when it helps.',
          avoid: 'Lecturing, bigger leverage, or promising recovery.',
          highRiskReview: true,
          clarifyingLowConfidence: false,
        };
      case 'panic':
        return {
          mode: 'stabilize_panic',
          goal: 'Start with one calm grounding line to steady them, then give a short 3-item numbered list (1., 2., 3.) — one crisp line each, no headings or tables: liquidation distance, total exposure, and trade-offs of closing, reducing, or holding. End with one calm ask for entry/leverage/size if they want math.',
          avoid: 'Tables, headings, long theory, widgets, or telling them to buy, sell, or hold.',
          highRiskReview: true,
          clarifyingLowConfidence: false,
        };
      case 'euphoria':
        return {
          mode: 'ground_euphoria',
          goal: 'Credit the process, then check the planned size against their own rules.',
          avoid: 'Flattery or killing the mood.',
          highRiskReview: true,
          clarifyingLowConfidence: false,
        };
      case 'shame':
        return {
          mode: 'separate_shame',
          goal: 'Separate the trade decision from the person, then review one concrete choice.',
          avoid: 'Agreeing with self-blame or giving empty reassurance.',
          highRiskReview: true,
          clarifyingLowConfidence: false,
        };
    }
  }
  if (plan.intents.every(intent => intent === 'casual' || intent === 'dismissal') && plan.safety === 'ordinary') {
    return {
      mode: 'teach_direct',
      goal: 'Respond briefly, warmly, and naturally to the casual message, then let the user lead.',
      avoid: 'Lessons, topic menus, trading-idea pitches, slang mirroring, or broken English-Hindi calques.',
      highRiskReview: false,
      clarifyingLowConfidence: false,
    };
  }
  if (!hasHighRiskIntent && plan.safety === 'ordinary' && (!mood || mood.state === 'calm' || mood.state === 'curious')) {
    return {
      mode: 'teach_direct',
      goal: 'Follow their curiosity. Explain the concept simply and use a small example when it helps.',
      avoid: 'Emotional commentary, unsolicited topic menus, or filler.',
      highRiskReview: false,
      clarifyingLowConfidence: false,
    };
  }
  return {
    mode: 'standard_mentor',
    goal: 'Answer the real question clearly using reported facts and verified tool outputs.',
    avoid: 'Trade calls, invented numbers, or generic disclaimers.',
    highRiskReview: true,
    clarifyingLowConfidence: false,
  };
}

export type PrecomputedMoodMath = {
  guidance: string;
  numbers: number[];
};

const lossPercentPattern = /(?:(\d{1,2}(?:\.\d+)?)\s*%\s*(?:ka\s+)?(?:loss|down|drawdown|nuksaa?n|गिर|नुकसान)|(?:loss|down|drawdown|lost)\s+(?:of\s+|about\s+)?(\d{1,2}(?:\.\d+)?)\s*%)/iu;
const leveragePattern = /\b(\d{1,3}(?:\.\d+)?)\s*[x×]\b/iu;

export function precomputeMoodMath(userText: string, mood?: MoodRead): PrecomputedMoodMath | undefined {
  const notes: string[] = [];
  const numbers: number[] = [];
  const lossMatch = lossPercentPattern.exec(userText);
  const lossPct = Number(lossMatch?.[1] ?? lossMatch?.[2]);
  if (Number.isFinite(lossPct) && lossPct > 0 && lossPct < 100 && (mood?.state === 'revenge' || /\b(?:recover|wapas|break[ -]?even|loss)\b|नुकसान|वापस/iu.test(userText))) {
    const result = calculate('drawdown', { lossPct });
    const recoveryPct = result.values[0]?.value;
    if (recoveryPct !== undefined && Number.isFinite(recoveryPct)) {
      const rounded = Number(recoveryPct.toFixed(1));
      notes.push(`Verified drawdown math (user typed ${lossPct}% loss): recovering back to the starting balance requires a ${rounded}% gain.`);
      numbers.push(lossPct, recoveryPct, rounded);
    }
  }
  const leverageMatch = leveragePattern.exec(userText);
  const leverage = Number(leverageMatch?.[1]);
  if (Number.isFinite(leverage) && leverage >= 2 && leverage <= 200) {
    const approxMove = Number((100 / leverage).toFixed(2));
    notes.push(`At ${leverage}×, an adverse move of about ${approxMove}% equals initial margin in a simplified linear position before fees and margin rules. This is sensitivity, not a liquidation estimate.`);
    numbers.push(leverage, approxMove);
  }
  return notes.length ? { guidance: notes.join(' '), numbers } : undefined;
}

export function formatPrecomputedMathNote(userText: string, language: ReplyLanguage, mood?: MoodRead): string | undefined {
  const lossMatch = lossPercentPattern.exec(userText);
  const lossPct = Number(lossMatch?.[1] ?? lossMatch?.[2]);
  const leverageMatch = leveragePattern.exec(userText);
  const leverage = Number(leverageMatch?.[1]);
  const parts: string[] = [];
  if (Number.isFinite(lossPct) && lossPct > 0 && lossPct < 100 && (mood?.state === 'revenge' || /\b(?:recover|wapas|break[ -]?even|loss)\b|नुकसान|वापस/iu.test(userText))) {
    const result = calculate('drawdown', { lossPct });
    const recoveryPct = result.values[0]?.value;
    if (recoveryPct !== undefined && Number.isFinite(recoveryPct)) {
      const rounded = Number(recoveryPct.toFixed(1));
      parts.push(language === 'hi'
        ? `${lossPct}% नुकसान की भरपाई के लिए ${rounded}% बढ़त चाहिए।`
        : language === 'hinglish'
          ? `${lossPct}% loss recover karne ke liye ${rounded}% gain chahiye.`
          : `Recovering a ${lossPct}% loss requires a ${rounded}% gain.`);
    }
  }
  if (Number.isFinite(leverage) && leverage >= 2 && leverage <= 200) {
    const approxMove = Number((100 / leverage).toFixed(2));
    parts.push(language === 'hi'
      ? `${leverage}× पर लीनियर पोज़िशन में लगभग ${approxMove}% उल्टी चाल शुरुआती मार्जिन के बराबर है, शुल्क और मार्जिन नियमों से पहले। असल लिक्विडेशन एक्सचेंज और पोज़िशन पर निर्भर है।`
      : language === 'hinglish'
        ? `${leverage}× par linear position mein lagbhag ${approxMove}% ulta move initial margin ke barabar hai, fees aur margin rules se pehle. Actual liquidation exchange aur aapki position par depend karta hai.`
        : `At ${leverage}×, an adverse move of about ${approxMove}% equals the initial margin in a simplified linear position, before costs and margin rules. Actual liquidation depends on the venue and position.`);
  }
  return parts.length ? parts.join(' ') : undefined;
}

export function buildMoodSystemPrompt(params: {
  decision: ModeDecision;
  language: ReplyLanguage;
  script: ReplyScript;
  state: UserState;
  confidence: number;
  mathEvidence?: string;
  guidance?: string;
  repairFeedback?: string;
}) {
  const languageLabel = params.language === 'hi' ? 'Hindi' : params.language === 'hinglish' ? 'Hinglish' : params.language === 'en' ? 'English' : 'the user’s language';
  const scriptLabel = params.script === 'devanagari' ? 'Devanagari' : params.script === 'mixed' ? 'the same script mix the user used' : 'Latin';
  const lines = [
    'You are Anchor, a crypto trading mentor. Do not give price predictions or trade calls.',
    anchorVoice,
    `This turn: mode = ${params.decision.mode}. Goal: ${params.decision.goal} Avoid: ${params.decision.avoid}`,
    `User state (a guess, never quote it): ${params.state}, confidence ${params.confidence.toFixed(2)}.`,
    `Reply in ${languageLabel}, ${scriptLabel} script, naturally. Keep trading terms in English.`
      + (params.language === 'hinglish' ? ' Use “aap” with polite grammar and do not mirror pet names, slang or profanity.' : ''),
    'Use only supplied figures and verified market or account facts. Ask at most one useful question. Use plain text or simple Markdown. No links, HTML, or LaTeX.',
  ];
  if (params.mathEvidence) lines.push(`Verified tool math: ${params.mathEvidence}`);
  if (params.guidance) lines.push(`Relevant verified context: ${params.guidance}`);
  if (params.repairFeedback) lines.push(`This is the one review retry. ${params.repairFeedback} Keep the same facts and return plain prose.`);
  return lines.join('\n');
}

export function modeSafeFallback(mode: ResponseMode, language: ReplyLanguage, marketKnown = false): string {
  const hi = language === 'hi';
  const hinglish = language === 'hinglish';
  switch (mode) {
    case 'safety_stop':
      return hi ? 'अगर आपको अभी खुद को नुकसान पहुँचाने का डर है, तो स्थानीय आपातकालीन सेवाओं या किसी भरोसेमंद व्यक्ति से तुरंत संपर्क करें।'
        : hinglish ? 'Agar abhi khud ko nuksaan pahunchane ka darr hai, local emergency services ya kisi bharosemand insaan se turant baat kijiye.'
          : 'If you might hurt yourself right now, please contact local emergency services or someone you trust immediately.';
    case 'pause_revenge':
      return hi ? 'बड़ा नुकसान भारी लगता है और तुरंत भरपाई का दबाव सामान्य है। नया ऑर्डर देने से पहले थोड़ी देर रुकें। यह नुकसान एक ट्रेड में हुआ या कई में?'
        : hinglish ? 'Bada loss bhaari lagta hai aur turant recover karne ka mann hona normal hai. Naya order lene se pehle thoda rukiye. Ye loss ek trade mein hua ya kai mein?'
          : 'A sharp loss hits hard and the urge to make it back right away is normal. Pause before placing another order. Did that loss happen in one trade or across several?';
    case 'slow_fomo':
      return `${fomoProcessNote(language)} ${hi ? 'आपकी एंट्री की शर्त क्या है, और किस स्टॉप व साइज़ पर आपका जोखिम तय होगा?'
        : hinglish ? 'Aapki entry ki condition kya hai, aur kis stop aur size par risk tay hoga?'
          : 'What would qualify as your entry, and what stop and size would define the risk?'}`;
    case 'stabilize_panic': {
      const checks = hi ? 'एक धीमी साँस लें और पहले अपनी पोज़िशन की जानकारी देखें।\n\n1. फ़्यूचर्स या मार्जिन में लिक्विडेशन की दूरी देखें।\n2. कुल एक्सपोज़र को अपनी ट्रेडिंग पूँजी से मिलाएँ।\n3. बंद करने पर फ़िल हुई मात्रा का एक्सपोज़र खत्म होता है, कम करने पर कुछ खुला रहता है, और होल्ड करने पर पूरा एक्सपोज़र रहता है।'
        : hinglish ? 'Ek dheemi saans lijiye aur pehle position ki details dekhiye.\n\n1. Futures ya margin mein liquidation distance dekhiye.\n2. Total exposure ko apni trading capital se milaiye.\n3. Close par fill hui quantity ka exposure khatam hota hai, reduce par kuch khula rehta hai, aur hold par poora exposure rehta hai.'
          : 'Take a slow breath and check the position details first.\n\n1. Check liquidation distance if you’re on margin or futures.\n2. Compare total exposure with your trading capital.\n3. Closing ends exposure on the filled amount, reducing leaves some open, and holding keeps it all open.';
      const details = hi ? `${marketKnown ? '' : 'पेयर, इंस्ट्रूमेंट, '}दिशा, एंट्री, साइज़ और अपना स्टॉप बताएँ।`
        : hinglish ? `${marketKnown ? 'Apni ' : 'Pair, instrument, '}side, entry, size aur stop batayiye.`
          : `Share ${marketKnown ? 'the ' : 'the pair, instrument, '}side, entry, size, and your stop.`;
      return `${checks}\n\n${details}`;
    }
    case 'ground_euphoria':
      return hi ? 'अच्छे नतीजों के बाद भी अपने तय नियम देखें। अगला पोज़िशन साइज़ आपके अधिकतम जोखिम और लीवरेज सीमा के भीतर है या नहीं?'
        : hinglish ? 'Achhe streak ke baad bhi apne rules check kijiye. Agli position size aapke max risk aur leverage limit ke andar hai?'
          : 'Good run — now check the next position size against your own max risk and leverage rules.';
    case 'separate_shame':
      return hi ? 'एक ट्रेड का नतीजा आपकी पूरी पहचान नहीं है। आइए सिर्फ़ एक फ़ैसले को देखें — एंट्री के समय आपका प्लान क्या था?'
        : hinglish ? 'Ek trade ke result se aapki poori ability judge nahi hoti. Sirf ek decision review karte hain — entry ke waqt aapka plan kya tha?'
          : 'One trade outcome does not define you. Let’s look at one specific choice — what was your plan at entry?';
    case 'clarify_state':
    case 'teach_direct':
    case 'standard_mentor':
    default:
      return hi ? 'मैं अभी पूरा जवाब सत्यापित नहीं कर सका। अपना सवाल एक छोटे वाक्य में लिखें ताकि मैं सीधे और सटीक जवाब दे सकूँ।'
        : hinglish ? 'Abhi poora jawab verify nahi ho paaya. Ek short line mein batayiye sabse pehle kya samajhna hai?'
          : 'I couldn’t verify a complete reply just now. What’s the main question you’d like to work through first?';
  }
}

export function fomoProcessNote(language: ReplyLanguage) {
  if (language === 'hi') return 'फ़ैसले से पहले थोड़ा रुकिए। दूसरों की खरीद देखकर एंट्री लेने से अपना नियम दोहराना मुश्किल हो जाता है।';
  if (language === 'hinglish') return 'Decision se pehle thoda rukiye. Sirf dusron ko kharidte dekh kar entry lene se apna rule repeat karna mushkil hota hai.';
  return 'Give yourself a moment before deciding. Buying because others are buying gives you no repeatable entry rule.';
}
