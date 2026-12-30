export const markets = [
  ['BTC/USD', '67,842.60', '+1.42%'],
  ['ETH/USD', '3,468.22', '+0.68%'],
  ['SOL/USD', '148.56', '−0.36%'],
  ['XRP/USD', '0.5824', '+0.94%'],
  ['GOLD', '2,332.84', '−0.21%'],
  ['SILVER', '30.12', '+0.42%'],
]

export const sessions = [
  { city: 'Tokyo', region: 'Asia', pair: 'BTC / USD', color: '#bb96ff', summary: 'Observe the early range before the next session opens.', series: [67, 65, 61, 62, 59, 64, 70, 68, 73, 71, 74, 78, 75, 79, 82, 80, 84, 85] },
  { city: 'London', region: 'Europe', pair: 'BTC / USD', color: '#c6a1ff', summary: 'Compare the London open with the range set in Asia.', series: [55, 57, 54, 58, 56, 55, 61, 59, 65, 64, 68, 66, 72, 75, 71, 75, 78, 77] },
  { city: 'New York', region: 'Americas', pair: 'BTC / USD', color: '#8fabff', summary: 'See how the market behaves through the Europe–US overlap.', series: [76, 73, 74, 68, 72, 71, 66, 67, 62, 69, 65, 71, 75, 73, 78, 76, 81, 85] },
]

export const levels = [
  { name: 'Entry zone', number: '67,210–67,300', label: 'Entry', value: 61.5, description: 'The example AI read looks for the prior range to hold before the setup becomes relevant.' },
  { name: 'Targets', number: '67,600 / 67,840', label: '67,600', value: 73, description: 'Two levels show where the AI read would reassess the move. Both are visible on the same chart.' },
  { name: 'Invalidation', number: '67,000', label: '67,000', value: 53, description: 'A close below this level would challenge the premise of the example setup.' },
]

export const chapters = [
  { name: 'AI analysis', headline: 'Understand the reasoning.', copy: 'Read the AI explanation alongside the chart. See which levels matter and what would change the analysis.' },
  { name: 'Market sessions', headline: 'See what changed this session.', copy: 'Compare trading windows and keep upcoming macro events in view as you study the chart.' },
  { name: 'Review outcomes', headline: 'Build a better review habit.', copy: 'Return to a setup after it closes. Compare what the AI highlighted with what the market did next.' },
]
