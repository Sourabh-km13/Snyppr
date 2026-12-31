type CalculatorValues = Record<string, string | number>;
export type CalculatorField = {
  key: string;
  label: string;
  help?: string;
} & (
  | { kind: 'number'; unit?: string; min: number; max: number; whole?: true }
  | { kind: 'choice'; options: Readonly<Record<string, string>> }
  | { kind: 'time' }
);

type Calculator = {
  title: string;
  description: string;
  fields: readonly CalculatorField[];
  example: CalculatorValues;
  primary?: string;
};

const numberField = (key: string, label: string, min: number, max: number, unit?: string, help?: string, whole?: true): CalculatorField =>
  ({ kind: 'number', key, label, min, max, unit, help, whole });
const money = (key: string, label: string, help?: string, min = 1e-8) => numberField(key, label, min, 1e12, undefined, help);
const choice = (key: string, label: string, options: Readonly<Record<string, string>>, help?: string): CalculatorField =>
  ({ kind: 'choice', key, label, options, help });

const entry = money('entry', 'Entry price');
const stop = money('stop', 'Stop price', 'Your planned exit price if the trade goes against you.');
const quantity = money('quantity', 'Quantity', 'How many coins or asset units are in the position.');
const collateral = money('collateral', 'Collateral', 'The money set aside to support the position.');
const side = choice('side', 'Direction', { long: 'Long', short: 'Short' }, 'Long gains as price rises. Short gains as it falls.');
const leverage = numberField('leverage', 'Leverage', 1, 200, '×', 'Use 1 for an unleveraged position.');
const fee = numberField('feePct', 'Fee per side', 0, 10, '%', 'Enter the rate for one fill, for example 0.1 for 0.1%.');
const priceChange = numberField('changePct', 'Price change', -100, 10000, '%', 'Use a minus sign for a fall in the asset price.');

export const calculatorForms = {
  drawdown: {
    title: 'Drawdown recovery',
    description: 'See how much a balance needs to grow after a loss to get back to where it started.',
    fields: [numberField('lossPct', 'Drawdown (%)', 0, 100, '%', 'Enter the loss as a positive number. A fall from 100 to 75 is a 25% drawdown.')],
    example: { lossPct: 25 },
  },
  reward_risk: {
    title: 'Reward-to-risk',
    description: 'Compare how far your planned target and stop are from your entry.',
    fields: [entry, stop, money('target', 'Target price', 'The price where your plan would take profit.')],
    example: { entry: 100, stop: 95, target: 110 },
    primary: 'Reward per unit of risk',
  },
  fee_pnl: {
    title: 'Profit or loss after fees',
    description: 'See what remains after fees when you close a position at a price you choose.',
    fields: [entry, money('exit', 'Exit price'), quantity, side, fee],
    example: { entry: 100, exit: 112, quantity: 2, side: 'long', feePct: 0.1 },
    primary: 'Modeled net P&L',
  },
  break_even: {
    title: 'Break-even after fees',
    description: 'Find the exit price that would cover your entry and trading fees.',
    fields: [entry, side, fee],
    example: { entry: 100, side: 'long', feePct: 0.1 },
  },
  size: {
    title: 'Position size',
    description: 'Estimate how many units fit the loss you planned for if your stop fills.',
    fields: [money('capital', 'Available capital', 'The amount available to fund the trade.'),
      numberField('riskPct', 'Risk budget', Number.MIN_VALUE, 100, '%', 'The most you plan to lose, as a share of your capital.'),
      entry, stop, side, leverage, fee,
      numberField('slippagePct', 'Stop slippage', 0, 50, '%', 'How much worse the actual exit price could be than your stop.'),
      money('lot', 'Order size step', 'The smallest size increment your exchange accepts.')],
    example: { capital: 1000, riskPct: 1, entry: 100, stop: 95, side: 'long', leverage: 1, feePct: 0.1, slippagePct: 0.2, lot: 0.01 },
    primary: 'Rounded quantity',
  },
  expectancy: {
    title: 'Average result per trade',
    description: 'Combine your win rate, average win, average loss and fees to estimate the result per trade over time.',
    fields: [numberField('winPct', 'Win rate (%)', 0, 100, '%', 'If 6 of 10 trades win, enter 60.'),
      money('averageWin', 'Average win', 'Typical profit on a winning trade before fees.'),
      money('averageLoss', 'Average loss', 'Typical loss before fees. Enter it as a positive number.'),
      money('roundTripCost', 'Total fees per trade', 'Add the entry and exit costs together.', 0)],
    example: { winPct: 60, averageWin: 20, averageLoss: 30, roundTripCost: 2 },
    primary: 'Expected outcome per trade after costs',
  },
  partial_exit: {
    title: 'Partial exit',
    description: 'Compare closing part of a position first and closing the rest at a second price.',
    fields: [entry, quantity, money('firstExit', 'First exit price'),
      numberField('firstPct', 'Share closed first', 0, 100, '%'), money('finalExit', 'Final exit price'), side, fee],
    example: { entry: 100, quantity: 2, firstExit: 110, firstPct: 50, finalExit: 105, side: 'long', feePct: 0.1 },
    primary: 'Modeled net P&L',
  },
  dca: {
    title: 'Compare adding to a position',
    description: 'Compare two amounts you could add to a spot purchase and see how each would change break-even and losses.',
    fields: [money('firstPrice', 'First buy price'), money('firstSpend', 'Amount spent first'), money('addPrice', 'Second buy price'),
      money('plannedAdd', 'Planned additional spend', 'Use 0 to compare against leaving the position unchanged.', 0),
      money('unplannedAdd', 'Alternative additional spend', undefined, 0),
      money('adversePrice', 'Price if it falls further', undefined, 0), fee],
    example: { firstPrice: 100, firstSpend: 200, addPrice: 85, plannedAdd: 50, unplannedAdd: 150, adversePrice: 70, feePct: 0.1 },
  },
  session: {
    title: 'Trading session and loss limit',
    description: 'Check how long a session lasted and how much room remains under the loss limit you set.',
    fields: [{ key: 'start', label: 'Session start', kind: 'time' }, { key: 'end', label: 'Session end', kind: 'time' },
      money('lossLimit', 'Planned loss limit'), money('lossRecorded', 'Loss recorded', 'Enter the amount lost as a positive number.', 0)],
    example: { start: '2026-01-15T09:00:00+05:30', end: '2026-01-15T11:00:00+05:30', lossLimit: 50, lossRecorded: 30 },
    primary: 'Remaining to your loss limit',
  },
  exposure: {
    title: 'Leverage and exposure',
    description: 'See how leverage changes the size of your position and the effect of a price move.',
    fields: [collateral, leverage, priceChange, side],
    example: { collateral: 100, leverage: 3, changePct: 4, side: 'long' },
    primary: 'Initial notional',
  },
  funding: {
    title: 'Futures funding',
    description: 'Estimate how a futures position might gain or lose from price moves and periodic funding payments.',
    fields: [money('notional', 'Full position value', 'The total value of the position before dividing by leverage.'), leverage,
      priceChange, numberField('fundingPct', 'Funding rate per payment', -10, 10, '%', 'Use the signed rate shown by the exchange.'),
      numberField('intervals', 'Number of funding payments', 0, 365, undefined, undefined, true), side],
    example: { notional: 1000, leverage: 5, changePct: 2, fundingPct: 0.01, intervals: 3, side: 'long' },
    primary: 'Funding cash flow',
  },
  liquidation: {
    title: 'Liquidation estimate',
    description: 'Model the price where one leveraged position could be closed by the exchange for insufficient collateral.',
    fields: [entry, quantity, collateral, numberField('maintenancePct', 'Maintenance margin', 0, 99, '%', 'The minimum margin rate for this position on your exchange.'),
      side, choice('mode', 'Margin mode', { isolated: 'Isolated', cross: 'Cross' }, 'Check this setting in your exchange position details.'),
      choice('otherExposure', 'Other positions sharing this margin', { none: 'None', present: 'One or more positions' })],
    example: { entry: 100, quantity: 10, collateral: 200, maintenancePct: 0.5, side: 'long', mode: 'isolated' },
  },
} satisfies Record<string, Calculator>;

export type CalculatorId = keyof typeof calculatorForms;
export type CalculatorDefinition = Calculator;
export const calculatorGroups = [
  { label: 'Start here', ids: ['drawdown', 'reward_risk', 'fee_pnl', 'break_even'] },
  { label: 'Plan and review', ids: ['size', 'expectancy', 'partial_exit', 'dca', 'session'] },
  { label: 'Leverage and futures', ids: ['exposure', 'funding', 'liquidation'] },
] as const satisfies readonly { label: string; ids: readonly CalculatorId[] }[];

export function parseCalculatorNumber(input: string) {
  const normalized = input.trim().replace('−', '-').replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return undefined;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : undefined;
}

const offsetTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const localTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/;

export function parseCalculatorTimestamp(input: string, explicitOffset: boolean) {
  const format = explicitOffset ? offsetTime : localTime;
  if (!format.test(input)) return undefined;
  const timestamp = new Date(input);
  if (!Number.isFinite(timestamp.getTime())) return undefined;
  const wallClock = new Date(`${input.replace(/(?:Z|[+-]\d{2}:\d{2})$/, '')}Z`);
  if (wallClock.toISOString().slice(0, 10) !== input.slice(0, 10)) return undefined;
  // A skipped daylight-saving hour is normalized forward by Date.
  if (!explicitOffset && toLocalCalculatorTime(timestamp.toISOString()).slice(0, 16) !== input.slice(0, 16)) return undefined;
  return timestamp.toISOString();
}

export function toLocalCalculatorTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const clock = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return clock.toISOString().slice(0, 23);
}

export function calculatorFieldValue(field: CalculatorField, input: string, explicitOffset: boolean):
  { value: string | number } | { error: string } {
  if (field.kind === 'choice') return Object.hasOwn(field.options, input) ? { value: input } : { error: 'Choose an option.' };
  if (field.kind === 'time') {
    const value = parseCalculatorTimestamp(input, explicitOffset);
    return value === undefined ? { error: explicitOffset ? 'Enter a date, time and UTC offset.' : 'Enter a valid date and local time.' } : { value };
  }
  const value = parseCalculatorNumber(input);
  if (value === undefined) return { error: 'Enter a number, such as 12.5.' };
  if (field.whole && !Number.isInteger(value)) return { error: 'Enter a whole number.' };
  if (value < field.min && field.min > 0 && field.min <= 1e-8) {
    return { error: value <= 0 ? 'Enter a number greater than 0.' : 'This value is below the supported precision.' };
  }
  if (value < field.min || value > field.max) {
    const format = new Intl.NumberFormat();
    return { error: `Enter a value from ${format.format(field.min)} to ${format.format(field.max)}.` };
  }
  return { value };
}

export function calculatorScenarioError(id: CalculatorId, values: CalculatorValues): { key: string; error: string } | undefined {
  const entry = Number(values.entry);
  const stop = Number(values.stop);
  if (id === 'reward_risk' && (entry - stop) * (Number(values.target) - entry) <= 0) {
    return { key: stop === entry ? 'stop' : 'target', error: 'Entry must be between the stop and the target.' };
  }
  if (id === 'size' && (values.side === 'long' ? stop >= entry : stop <= entry)) {
    return { key: 'stop', error: values.side === 'long' ? 'Use a stop below entry for a long.' : 'Use a stop above entry for a short.' };
  }
  if (id === 'liquidation') {
    if (values.mode === 'cross' && values.otherExposure !== 'none') {
      return { key: 'otherExposure', error: 'This estimate covers one position. Check the price on your exchange if positions share margin.' };
    }
    if (Number(values.collateral) <= Number(values.quantity) * entry * Number(values.maintenancePct) / 100) {
      return { key: 'collateral', error: 'Collateral must exceed the modeled maintenance margin at entry.' };
    }
  }
  if (id === 'session') {
    const length = Date.parse(String(values.end)) - Date.parse(String(values.start));
    if (!(length > 0 && length <= 86_400_000)) return { key: 'end', error: 'End after the start time, within 24 hours.' };
  }
}
