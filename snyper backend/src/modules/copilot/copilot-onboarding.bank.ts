export const bankVersion = 1;
export const consentVersion = 1;

export type Answers = Record<string, string | string[]>;
type Condition = { question: string; value: string };
type Option = { value: string; label: string };
type Question = { id: string; label: string; when?: Condition; optional?: boolean } & (
  { kind: 'single' | 'multiple' | 'select'; options: Option[] } |
  { kind: 'text'; help: string; maxLength: number; placeholder: string }
);
type Section = { id: string; title: string; description?: string; when?: Condition; questions: Question[] };

const choice = (id: string, label: string, options: [string, string][], kind: 'single' | 'multiple' | 'select' = 'single'): Question =>
  ({ id, label, kind, options: options.map(([value, label]) => ({ value, label })) });
const yesNo = (id: string, label: string) => choice(id, label, [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Unsure']]);
const privateRanges: [string, string][] = [['under25k', 'Under ₹25,000'], ['25kto1l', '₹25,000–₹1 lakh'],
  ['1lto5l', '₹1–₹5 lakh'], ['over5l', 'Over ₹5 lakh'], ['private', 'Prefer not to say']];

export const sections: Section[] = [
  {
    id: 'eligibility', title: 'Before we start', description: 'The pilot is open to adults who live in India.', questions: [
      choice('residence', 'Where do you live?', [['IN', 'India'], ['other', 'Outside India']]),
      choice('adult', 'Are you 18 or older?', [['yes', 'Yes'], ['no', 'No']]),
    ],
  },
  {
    id: 'trading', title: 'How you trade', description: 'Pick the markets and timeframes you use. You’ll only see follow-up questions that apply.', questions: [
      choice('experience', 'How long have you traded crypto?', [['new', 'Just starting'], ['under1', 'Less than a year'], ['1to3', '1–3 years'], ['over3', 'More than 3 years']]),
      choice('instruments', 'What do you trade or want to learn about?', [['spot', 'Spot'], ['perps', 'Perpetual futures'], ['options', 'Options'], ['memes', 'Memecoins or small caps'], ['defi', 'DeFi']], 'multiple'),
      choice('timeframe', 'What’s your usual timeframe?', [['scalp', 'Scalp'], ['intraday', 'Intraday'], ['swing', 'Swing'], ['long', 'Long-term hold'], ['varied', 'It varies']]),
      { id: 'venueName', label: 'Which exchanges do you use?', kind: 'text', optional: true, maxLength: 60,
        help: 'Platform names only. Leave out account details.', placeholder: 'Example: my spot exchange…' },
    ],
  },
  {
    id: 'leverage', title: 'Perpetual futures', when: { question: 'instruments', value: 'perps' }, questions: [
      choice('leverage', 'What leverage do you usually use?', [['low', 'Up to 3×'], ['mid', 'Over 3× to 10×'], ['high', 'Over 10×'], ['varies', 'It varies'], ['unsure', 'Unsure']], 'select'),
      choice('margin', 'Which margin mode do you use?', [['isolated', 'Isolated'], ['cross', 'Cross'], ['both', 'Both'], ['unsure', 'Unsure']]),
      yesNo('liquidated', 'Have you been liquidated before?'),
    ],
  },
  {
    id: 'market-details', title: 'A little about those markets', questions: [
      { ...yesNo('spotDca', 'Do you have a written plan for buying spot over time?'), when: { question: 'instruments', value: 'spot' } },
      { ...choice('optionsExperience', 'Is the maximum loss defined before your options trades?', [['usually', 'Usually'], ['sometimes', 'Sometimes'], ['no', 'No or unsure'], ['learning', 'I’m learning']]), when: { question: 'instruments', value: 'options' } },
      { ...choice('memecoinSource', 'How do you usually find memecoins?', [['research', 'My own research'], ['community', 'Social or chat groups'], ['tracking', 'Market trackers'], ['learning', 'I’m learning']]), when: { question: 'instruments', value: 'memes' } },
      { ...choice('memecoinShare', 'Roughly how much of your trading capital goes into one memecoin?', [['low', 'Up to 1%'], ['medium', 'Over 1% to 5%'], ['high', 'Over 5%'], ['private', 'Prefer not to say']], 'select'), when: { question: 'instruments', value: 'memes' } },
      { ...choice('defiExposure', 'What kind of DeFi exposure do you have?', [['swaps', 'Swaps'], ['lending', 'Lending or borrowing'], ['liquidity', 'Liquidity positions'], ['other', 'Other or learning']], 'multiple'), when: { question: 'instruments', value: 'defi' } },
    ],
  },
  {
    id: 'risk', title: 'Risk and position size', description: 'Ranges are enough. You can keep amounts private.', questions: [
      choice('capital', 'Roughly how much capital do you trade with?', privateRanges, 'select'),
      choice('positionSize', 'What’s your usual position size as a share of that capital?', [['low', 'Up to 5%'], ['medium', 'Over 5% to 20%'], ['high', 'Over 20%'], ['unsure', 'Unsure or varies'], ['private', 'Prefer not to say']], 'select'),
      choice('stops', 'How often do you set a stop before entering?', [['always', 'Almost always'], ['sometimes', 'Sometimes'], ['rarely', 'Rarely or never'], ['learning', 'I’m learning']]),
    ],
  },
  {
    id: 'results', title: 'Results and setbacks', questions: [
      choice('monthlyResult', 'How has your latest month gone?', [['profit', 'Profit'], ['even', 'Break-even'], ['loss', 'Loss'], ['unknown', 'No trades or unsure'], ['private', 'Prefer not to say']], 'select'),
      choice('largestLoss', 'What’s the biggest loss you remember?', [...privateRanges, ['none', 'None yet']], 'select'),
      choice('majorLoss', 'Have you ever lost most of a trading account?', [['yes', 'Yes'], ['no', 'No'], ['private', 'Prefer not to say']]),
      { ...choice('lossContext', 'Looking back, what played a part?', [['size', 'Position size or leverage'], ['stops', 'Stops or exits'], ['chasing', 'Chasing losses'], ['scam', 'A scam or platform problem'], ['private', 'Prefer not to say']], 'select'), when: { question: 'majorLoss', value: 'yes' } },
      choice('scamLoss', 'Have you lost money to a scam or rug pull?', [['yes', 'Yes'], ['no', 'No'], ['private', 'Prefer not to say']]),
    ],
  },
  {
    id: 'habits', title: 'Habits under pressure', questions: [
      choice('challenges', 'Which habits would you like help with?', [['averaging', 'Adding to losing trades'], ['revenge', 'Chasing losses'], ['fomo', 'FOMO'], ['noPlan', 'Trading without a plan'], ['overtrading', 'Overtrading'], ['earlyExit', 'Exiting winners early'], ['movingStops', 'Moving stops'], ['unsure', 'Still figuring it out']], 'multiple'),
      choice('afterWin', 'What do you tend to do after a win?', [['steady', 'Follow the same plan'], ['increase', 'Size up or trade again'], ['hesitate', 'Get cautious'], ['varies', 'It varies']], 'select'),
      choice('afterLoss', 'What do you tend to do after a loss?', [['pause', 'Pause or review'], ['chase', 'Try to make it back'], ['avoid', 'Avoid the next trade'], ['varies', 'It varies']], 'select'),
    ],
  },
  {
    id: 'routine', title: 'Your routine', questions: [
      choice('journal', 'Do you keep a trade journal?', [['regularly', 'Regularly'], ['sometimes', 'Sometimes'], ['no', 'Not yet']]),
      choice('plan', 'Do you write a trade plan before a session?', [['regularly', 'Regularly'], ['sometimes', 'Sometimes'], ['no', 'Not yet']]),
      choice('screenTime', 'How much time do you spend watching markets each day?', [['under1', 'Under an hour'], ['1to3', '1–3 hours'], ['over3', 'More than 3 hours'], ['varies', 'It varies']], 'select'),
      choice('sleep', 'Do trading or open positions affect your sleep?', [['often', 'Often'], ['sometimes', 'Sometimes'], ['rarely', 'Rarely or never']]),
    ],
  },
  {
    id: 'goals', title: 'What you want to change', questions: [
      choice('goal', 'What would feel like progress?', [['discipline', 'Follow my rules'], ['risk', 'Keep losses within a limit'], ['journal', 'Review trades consistently'], ['routine', 'Trade on a healthier schedule'], ['basics', 'Understand the basics']]),
      choice('riskComfort', 'How comfortable are you with swings in your trading balance?', [['low', 'I prefer small swings'], ['medium', 'Some swings are okay'], ['high', 'I’m comfortable with larger swings'], ['unsure', 'Unsure']], 'select'),
      { id: 'goalNote', label: 'What would success look like for you?', kind: 'text', optional: true, maxLength: 120,
        help: 'Use up to 10 words. Leave out personal details and credentials.', placeholder: 'Follow my trading plan for four weeks…' },
    ],
  },
  {
    id: 'coaching', title: 'How you like to learn', questions: [
      choice('coachStyle', 'How should your mentor give feedback?', [['gentle', 'Gentle and encouraging'], ['direct', 'Direct and practical']]),
      choice('language', 'How much trading terminology should we use?', [['plain', 'Explain the basics'], ['familiar', 'I know the basics']]),
    ],
  },
];

export function matches(answers: Answers, condition?: Condition) {
  if (!condition) return true;
  const value = answers[condition.question];
  return Array.isArray(value) ? value.includes(condition.value) : value === condition.value;
}

export function reachableSections(answers: Answers) {
  return sections.filter(section => matches(answers, section.when)).map(section => ({
    ...section, questions: section.questions.filter(question => matches(answers, question.when)),
  })).filter(section => section.questions.length > 0);
}
