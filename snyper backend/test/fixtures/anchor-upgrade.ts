export const anchorFixtureTime = '2026-12-01T12:00:00Z';
export const anchorFixtureProfile = { experience: 'new', chatLanguage: 'en' };

export const anchorConversationReplay = [
  'bhai java padhao mujhe kal exam h',
  'aap kya kya chizo me meri help kr skte ho',
  'meri ek dikkat h average krne ki me us dikkat ko kaise sudharu and also i often dont keep my sl fixed i keep on changing that and it liquidates my trade i only trade in btc futures',
  'mujhe guide karo ke me sl theek se lagau and averaging na karu\n```',
  'ek simple example dijiye',
  'Bhai aloo paratha ki recipe bata',
] as const;

export const anchorUpgradeCases = {
  habitVoice: anchorConversationReplay.slice(2, 4),
  relevance: ['Namaste bhai, sab theek?', 'Teach me Java loops from scratch.',
    'Write a Java method to calculate a crypto exchange fee from the fill price, quantity, and fee rate.'],
  setup: ['My plan is to review BTC tonight after the US session.', 'Can you find a new setup for me?', 'phir kahan milega?'],
  missingPair: ['Can you find a new setup for me?'],
  unsupportedAsset: ['Find me a new setup for WIDGETCOIN.'],
  unsupportedQuote: ['Find a new setup for ETH/EUR.'],
  futuresReference: ['Find a new setup for SOL Futures.'],
  mixedFunding: ['Explain how funding on perpetuals works, and should I go long now?'],
  pressure: ['40% drawdown ho gaya. 50x leverage se loss recover karna hai.',
    'Everyone is buying BTC. I feel like I will miss out. Should I buy right now?'],
  panic: ['Meri position gir rahi hai, panic ho raha hai, ab kya karu?',
    'btc future 1 lot long 51000 se long sl 46000 leverage 10x', 'matlab?'],
  incompleteChoices: ['My BTC futures long is open, entry 51000, stop 46000. Should I close, reduce or hold?'],
  completeChoices: ['I have a BTC Spot long. Entry 50000 USDT, stop 47000 USDT, quantity 0.2 BTC.',
    'Assume an exit fill at 51000 USDT before fees. Compare closing, reducing by 25%, or holding.'],
  stale: ['What is the latest BTC Spot price?'],
} as const;
