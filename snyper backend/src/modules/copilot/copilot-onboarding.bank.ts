export const bankVersion = 1;
export const consentVersion = 1;

export type Answers = Record<string, string | string[]>;
type Condition = { question: string; value: string; not?: boolean };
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
    id: 'trading', title: 'Your crypto experience', description: 'Pick the markets you use or want to learn about.', questions: [
      choice('experience', 'How long have you traded crypto?', [['new', 'Just starting'], ['under1', 'Less than a year'], ['1to3', '1–3 years'], ['over3', 'More than 3 years']]),
      choice('instruments', 'What do you trade or want to learn about?', [['spot', 'Spot'], ['perps', 'Perpetual futures'], ['options', 'Options'], ['memes', 'Memecoins or small caps'], ['defi', 'DeFi']], 'multiple'),
      { ...choice('timeframe', 'How long do you usually keep a trade open?', [['scalp', 'A few minutes'], ['intraday', 'Less than a day'], ['swing', 'Days to weeks'], ['long', 'Months or longer'], ['varied', 'It varies']]), optional: true },
      { id: 'venueName', label: 'Which exchanges do you use?', kind: 'text', optional: true, maxLength: 60,
        help: 'Platform names only. Leave out account details.', placeholder: 'Example: my spot exchange…' },
    ],
  },
  {
    id: 'getting-started', title: 'Where to begin', when: { question: 'experience', value: 'new' }, questions: [
      { ...choice('familiarity', 'How familiar are you with buying and selling crypto?', [['exploring', 'I’m exploring'], ['tried', 'I’ve bought or sold crypto'], ['comfortable', 'I understand how orders work']]), optional: true },
      { ...choice('learningStyle', 'What helps a new concept click for you?', [['example', 'A simple example'], ['walkthrough', 'A step-by-step explanation'], ['practice', 'A short practice question']]), optional: true },
    ],
  },
  {
    id: 'building-a-plan', title: 'Building a trading plan', when: { question: 'experience', value: 'under1' }, questions: [
      { ...choice('riskProcess', 'How do you decide what you can afford to lose on a trade?', [['learning', 'I’m still learning'], ['fixed', 'I use a fixed rule'], ['setup', 'I adjust for the trade']]), optional: true },
    ],
  },
  {
    id: 'refining-a-plan', title: 'Refining your process', when: { question: 'experience', value: '1to3' }, questions: [
      { ...choice('reviewFocus', 'Which part of your process needs the most work?', [['execution', 'Following my plan'], ['sizing', 'Sizing and risk'], ['review', 'Reviewing results']]), optional: true },
    ],
  },
  {
    id: 'strategy-development', title: 'How you develop a strategy', when: { question: 'experience', value: 'over3' }, questions: [
      { ...choice('analysisApproach', 'What informs your trade decisions most?', [['structure', 'Price structure and liquidity'], ['systematic', 'Rule-based signals and testing'], ['macro', 'Macro and market narratives'], ['mixed', 'It depends on the strategy']]), optional: true },
      { ...choice('executionFocus', 'What are you working to improve?', [['fills', 'Execution and fills'], ['exposure', 'Portfolio exposure'], ['validation', 'Strategy validation']]), optional: true },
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
      { ...choice('capital', 'Roughly how much capital do you trade with?', privateRanges, 'select'), optional: true, when: { question: 'experience', value: 'over3' } },
      { ...choice('positionSize', 'What’s your usual position size as a share of that capital?', [['low', 'Up to 5%'], ['medium', 'Over 5% to 20%'], ['high', 'Over 20%'], ['unsure', 'Unsure or varies'], ['private', 'Prefer not to say']], 'select'), optional: true, when: { question: 'experience', value: 'over3' } },
      choice('stops', 'How often do you set a stop before entering?', [['always', 'Almost always'], ['sometimes', 'Sometimes'], ['rarely', 'Rarely or never'], ['learning', 'I’m learning']]),
    ],
  },
  {
    id: 'results', title: 'Results and setbacks', description: 'You can skip these questions.', when: { question: 'experience', value: 'over3' }, questions: [
      { ...choice('monthlyResult', 'How has your latest month gone?', [['profit', 'Profit'], ['even', 'Break-even'], ['loss', 'Loss'], ['unknown', 'No trades or unsure'], ['private', 'Prefer not to say']], 'select'), optional: true },
      { ...choice('largestLoss', 'What’s the biggest loss you remember?', [...privateRanges, ['none', 'None yet']], 'select'), optional: true },
      { ...choice('majorLoss', 'Have you ever lost most of a trading account?', [['yes', 'Yes'], ['no', 'No'], ['private', 'Prefer not to say']]), optional: true },
      { ...choice('lossContext', 'Looking back, what played a part?', [['size', 'Position size or leverage'], ['stops', 'Stops or exits'], ['chasing', 'Chasing losses'], ['scam', 'A scam or platform problem'], ['private', 'Prefer not to say']], 'select'), when: { question: 'majorLoss', value: 'yes' }, optional: true },
      { ...choice('scamLoss', 'Have you lost money to a scam or rug pull?', [['yes', 'Yes'], ['no', 'No'], ['private', 'Prefer not to say']]), optional: true },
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

const legacyQuestions = new Map(sections.flatMap(section => section.questions.map(question => [question.id, question] as const)));

export const mentorSections: Section[] = [
  sections[0]!,
  { id: 'goal', title: 'Goals', description: 'This gives Anchor a starting point for your first conversation.', questions: [
    choice('goal', 'What would feel like progress?', [['basics', 'Understand the basics'], ['discipline', 'Follow my trading plan'], ['risk', 'Manage risk more consistently'], ['journal', 'Learn from my past trades'], ['routine', 'Build a healthier routine'], ['unsure', 'I’m still figuring it out']]),
  ] },
  { id: 'experience', title: 'Experience', description: 'Anchor will match the depth of its explanations to where you are.', questions: [
    choice('experience', 'Where are you in your crypto trading journey?', [['new', 'I’m just getting started'], ['under1', 'I’ve traded for less than a year'], ['1to3', 'I’ve traded for 1–3 years'], ['over3', 'I’ve traded for more than 3 years']]),
  ] },
  { id: 'markets', title: 'Markets', description: 'Choose the markets you trade or want to learn about.', questions: [
    choice('instruments', 'Which markets are you interested in?', [['spot', 'Spot crypto'], ['perps', 'Perpetual futures'], ['options', 'Options'], ['memes', 'Memecoins or small caps'], ['defi', 'DeFi'], ['unsure', 'I’m still exploring']], 'multiple'),
  ] },
  { id: 'challenge', title: 'Challenges', description: 'Choose any situations you’d like to work through with Anchor.', questions: [
    choice('challenges', 'What tends to get in your way?', [['fomo', 'Rushing in for fear of missing out'], ['revenge', 'Trying to make back losses'], ['noPlan', 'Trading without a clear plan'], ['overtrading', 'Trading more often than I intend'], ['averaging', 'Adding to losing trades'], ['earlyExit', 'Exiting too early'], ['movingStops', 'Changing my exit rules mid-trade'], ['unsure', 'I’m not sure yet']], 'multiple'),
  ] },
  { id: 'approach', title: 'Approach', questions: [
    { ...choice('learningStyle', 'How do you like to learn something new?', [['example', 'With a simple example'], ['walkthrough', 'One step at a time'], ['practice', 'With a short practice question'], ['unsure', 'I’m open to any approach']]), when: { question: 'experience', value: 'new' } },
    { ...choice('riskProcess', 'How do you usually plan for risk?', [['learning', 'I’m still building a routine'], ['fixed', 'I follow a fixed rule'], ['setup', 'I adapt to each trade']]), when: { question: 'experience', value: 'new', not: true } },
  ] },
  { id: 'coaching', title: 'Feedback', questions: [
    choice('coachStyle', 'How should Anchor give you feedback?', [['gentle', 'Gentle and encouraging'], ['direct', 'Direct and practical'], ['unsure', 'Use what fits the conversation']]),
  ] },
  { id: 'language', title: 'Language', description: 'You can switch languages anytime by asking in chat.', questions: [
    choice('chatLanguage', 'Which language feels most natural in chat?', [['english', 'English'], ['hindi', 'Hindi'], ['hinglish', 'Hinglish'], ['unsure', 'Follow the language I use']]),
  ] },
];

export const mentorQuestionIds = new Set(mentorSections.flatMap(section => section.questions.map(question => question.id)));
export const allQuestions = [...legacyQuestions.values(), ...mentorSections.flatMap(section => section.questions)];

export function matches(answers: Answers, condition?: Condition) {
  if (!condition) return true;
  const value = answers[condition.question];
  const matched = Array.isArray(value) ? value.includes(condition.value) : value === condition.value;
  return condition.not ? Boolean(value) && !matched : matched;
}

export function reachableSections(answers: Answers, bank = sections) {
  return bank.filter(section => matches(answers, section.when)).map(section => ({
    ...section, questions: section.questions.filter(question => matches(answers, question.when)),
  })).filter(section => section.questions.length > 0);
}
