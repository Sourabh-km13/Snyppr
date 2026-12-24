const books = {
  zone: { title: 'Trading in the Zone', author: 'Mark Douglas', url: 'https://www.penguinrandomhouse.com/books/350665/trading-in-the-zone-by-mark-douglas/9781440625411/' },
  disciplined: { title: 'The Disciplined Trader', author: 'Mark Douglas', url: 'https://www.penguinrandomhouse.com/books/350665/trading-in-the-zone-by-mark-douglas/9781440625411/' },
  wizards: { title: 'Market Wizards', author: 'Jack D. Schwager', url: 'https://www.wiley.com/en-gb/shop/general-finance-investments/market-wizards-interviews-with-top-traders-updated-p-9781118273050' },
  reminiscences: { title: 'Reminiscences of a Stock Operator', author: 'Edwin Lefèvre', url: 'https://www.wiley.com/en-us/reminiscences-of-a-stock-operator-p-9781118161111' },
  system: { title: 'Trade Your Way to Financial Freedom', author: 'Van K. Tharp', url: 'https://www.mheducation.com/highered/mhp/product/trade-your-way-financial-freedom.html' },
  mental: { title: 'The Mental Game of Trading', author: 'Jared Tendler', url: 'https://jaredtendler.com/books/the-mental-game-of-trading/' },
};

type Principle = {
  id: string; tags: string[]; concept: string; applies: string; mistake: string; example: string;
  level?: 'beginner' | 'advanced'; book?: keyof typeof books;
};

// These are original teaching notes. Each scenario is invented for education.
export const principles: Principle[] = [
  { id: 'diversification', tags: ['investing', 'diversification', 'asset allocation', 'portfolio', 'rebalancing', 'time horizon', 'correlation'],
    concept: 'Diversification spreads exposure across holdings whose risks differ. Asset allocation sets the broad mix.',
    applies: 'Several holdings depend on the same theme or market and may move together.',
    mistake: 'Counting tickers as though unrelated risks were guaranteed.', example: 'Compare an illustrative sector-only portfolio with one spread across sectors and asset types. Review time horizon, fees and downside, without assuming any future return.' },
  { id: 'business-fundamentals', tags: ['financial statements', 'valuation', 'cash flow', 'balance sheet', 'income statement', 'earnings'],
    concept: 'Profit measures accounting results, cash flow tracks cash movements and the balance sheet shows assets and obligations at a date.',
    applies: 'You are comparing companies or interpreting a valuation multiple.', mistake: 'Treating a low multiple or one quarter of growth as enough evidence.',
    example: 'Compare two hypothetical companies with the same profit and different debt, operating cash flow and growth assumptions.' },
  { id: 'market-structure', tags: ['market structure', 'support', 'resistance', 'breakout', 'false breakout', 'volume', 'higher high', 'trend', 'candle', 'moving average', 'chart'],
    concept: 'Use a stated timeframe and distinguish the completed observation from a scenario that still needs confirmation.',
    applies: 'You want to learn whether price is trending or moving within a range.', mistake: 'Treating a past level or an indicator as a price prediction.',
    example: 'Mark the prior range and note a break that fails to hold. Returning inside the range is the key observation regardless of volume. Volume adds context, and neither a particular volume nor a number of bars guarantees confirmation.' },
  { id: 'process-diagnosis', tags: ['overtrade', 'overtrading', 'revenge trade', 'loss mey', 'loss mein', 'loss recover', 'loss streak', 'profit jaldi', 'profit hold', 'stop loss'],
    concept: 'Test whether the issue is a repeatable strategy, risk sizing, execution, or normal variance before assigning it to psychology.',
    applies: 'The user describes recurring losses, early exits or loss-chasing.', mistake: 'Reading several losses as proof of a behavior problem, or assuming a profitable trade was executed well.',
    example: 'Review a small set of paper trades and mark whether each entry, stop and exit followed the plan before comparing outcomes.' },
  { id: 'process-outcome', tags: ['probability', 'outcome bias', 'losing streak', 'bad trade', 'good trade', 'luck'],
    book: 'zone', concept: 'Score the actions you controlled before looking at the return.',
    applies: 'A result makes you doubt or overrate a repeatable process.',
    mistake: 'Treating one win as evidence that breaking a rule works.',
    example: 'Tag rule-following separately from the result in a paper-trading journal.' },
  { id: 'follow-stop', tags: ['stop loss', 'moving my stop', 'moving stop', 'stick to my stop', 'discipline', 'invalidated'],
    book: 'disciplined', concept: 'Decide what invalidates a hypothetical idea while you are calm.',
    applies: 'You tend to rewrite the original plan as the price moves.',
    mistake: 'Moving the exit rule to avoid recording a loss.',
    example: 'Write one invalidation condition, then check afterward whether the exit matched it. A stop order can slip or fail to fill as expected.' },
  { id: 'method-fit', tags: ['strategy', 'routine', 'trading rules', 'review my trading day', 'checklist', 'consistency'],
    book: 'wizards', concept: 'A repeatable method needs conditions you can describe, observe and review.',
    applies: 'You borrow a method that assumes more screen time or liquidity than you have.',
    mistake: 'Taking an interviewee’s historical success as a claim about a crypto setup.',
    example: 'Review the same paper-trading checklist across different times of day in a 24-hour market.' },
  { id: 'unplanned-adds', tags: ['averaged down', 'averaging down', 'size up', 'doubling down', 'planned dca', 'add to losers'],
    book: 'reminiscences', concept: 'Adding to a losing exposure changes the amount at risk even when average entry improves.',
    applies: 'A lower price makes an unplanned addition feel like a repair.',
    mistake: 'Calling a reaction dollar-cost averaging after the order.',
    example: 'In a simulator compare a dated schedule and fixed budget against an impulsive addition, with the same adverse price scenario.' },
  { id: 'risk-budget', tags: ['position size', 'size a trade', 'expectancy', 'risk budget', 'lot size', 'risk reward'],
    book: 'system', concept: 'Separate the trade idea from the sizing rule and evaluate outcomes in risk units.',
    applies: 'Positions share a notional value but have different loss distances or fees.',
    mistake: 'Treating an expected value from a small set of outcomes as a return promise.',
    example: 'Compare two hypothetical trades with equal planned losses after costs, then record their actual results separately.' },
  { id: 'tilt', tags: ['revenge trading', 'tilt', 'fomo', 'chasing', 'overtrading', 'impulse', 'get it back', 'emotions'],
    book: 'mental', concept: 'Identify the trigger and the first action that signals you are leaving your plan.',
    applies: 'A missed move, a loss or several wins starts changing your behavior.',
    mistake: 'Writing “be disciplined” without an observable condition.',
    example: 'In a journal, record the trigger and a pause condition you can recognize before opening another order.' },
  { id: 'spot-costs', tags: ['spot', 'spread', 'slippage', 'liquidity', 'limit order', 'market order'],
    level: 'beginner', concept: 'An execution price can differ from the displayed price. Spread, fees and slippage are separate costs.',
    applies: 'An order consumes available liquidity or trades during a thin session.',
    mistake: 'Using the chart’s last price as a guaranteed fill.',
    example: 'Compare a hypothetical expected fill with a less favorable scenario and include fees on both sides.' },
  { id: 'perp-margin', tags: ['leverage', 'liquidation', 'isolated', 'cross margin', 'funding', 'perpetual', 'perps', 'mark price'],
    concept: 'Leverage changes collateral requirements for a fixed exposure. Exposure, price change and costs determine loss.',
    applies: 'A linear perpetual uses mark price, maintenance requirements and periodic funding.',
    mistake: 'Assuming a stop executes before liquidation or that cross margin exposes only position collateral.',
    example: 'Keep a hypothetical notional fixed while changing leverage, then compare collateral and adverse P&L separately.' },
  { id: 'option-risk', tags: ['option', 'options', 'premium', 'implied volatility', 'theta', 'gamma', 'expiry'],
    level: 'advanced', concept: 'Option premium depends on time and volatility as well as the underlying price.',
    applies: 'The underlying moves in your expected direction and your option still loses value.',
    mistake: 'Using a linear perpetual calculator to model a crypto option.',
    example: 'Compare sketches of the same hypothetical option payoff at expiry and its value before expiry.' },
  { id: 'meme-liquidity', tags: ['meme', 'memecoin', 'honeypot', 'rug pull', 'concentrated holders', 'token'],
    concept: 'A quoted price says little about what can be sold without moving it.',
    applies: 'A token has thin liquidity or ownership concentrated in a few wallets.',
    mistake: 'Assuming a chart stop protects against a drained pool or a blocked sale.',
    example: 'In a hypothetical pool, compare the displayed quote with the price impact of a larger exit.' },
  { id: 'defi-risk', tags: ['defi', 'bridge', 'smart contract', 'impermanent loss', 'stablecoin', 'yield', 'oracle', 'custody'],
    level: 'advanced', concept: 'A yield figure does not account for failures in the assets, contracts or intermediaries you depend on.',
    applies: 'Liquidity positions, lending, bridges or wrapped assets introduce different dependency chains.',
    mistake: 'Assuming several positions diversify risk when they depend on the same collateral or oracle.',
    example: 'List what has to keep working for a hypothetical position to be withdrawn.' },
  { id: 'session-rules', tags: ['24 7', 'session', 'daily loss', 'sleep', 'loss limit', 'reset', 'time zone'],
    concept: 'A trading session can be a review boundary you define in a market that continues while you rest.',
    applies: 'Your daily rule otherwise resets after a loss or switches time zones.',
    mistake: 'Treating an app reminder or session limit as an exchange-enforced safety control.',
    example: 'Record one time zone and a weekly review time, then keep the window stable through a losing day.' },
];

function normalize(input: string) {
  return ` ${input.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;
}

export function retrievePrinciples(input: string, experience?: string | string[]) {
  const query = normalize(input);
  return principles.map(note => ({ note, matches: note.tags.reduce((score, tag) =>
    score + (query.includes(normalize(tag)) ? (tag.includes(' ') ? 3 : 1) : 0), 0) }))
    .filter(result => result.matches > 0)
    .sort((a, b) => b.matches - a.matches || Number(b.note.level === experience) - Number(a.note.level === experience))
    .slice(0, 2).map(({ note }) => withSource(note));
}

function withSource(note: Principle) {
  return { ...note, source: note.book ? books[note.book] : undefined };
}

export function principlesById(ids: string[]) {
  return ids.flatMap(id => {
    const note = principles.find(item => item.id === id);
    return note ? [withSource(note)] : [];
  });
}
