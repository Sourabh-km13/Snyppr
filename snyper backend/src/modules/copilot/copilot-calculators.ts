import { z } from 'zod';
import { AuthError } from '../auth/auth.errors.ts';

const money = z.number().finite().min(.00000001).max(1e12);
const nonnegative = z.number().finite().min(0).max(1e12);
const percent = z.number().finite().min(0).max(100);
const leverage = z.number().finite().min(1).max(200);
const side = z.enum(['long', 'short']);
const direction = (value: z.infer<typeof side>) => value === 'long' ? 1 : -1;
const number = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 10, useGrouping: false });

export const calculatorIds = ['size', 'liquidation', 'funding', 'expectancy', 'dca', 'drawdown', 'session', 'reward_risk'] as const;
export const calculatorId = z.enum(calculatorIds);
type Inputs = Record<string, number | string>;
type Result = { assumption: string; values: { label: string; value: number; unit: string }[] };
const value = (label: string, amount: number, unit = 'quote currency') => ({ label, value: amount, unit });

function invalid(message = 'Check the calculator inputs and try again.'): never {
  throw new AuthError(400, 'COPILOT_CALCULATOR_INPUT', message);
}

function read<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data);
  return parsed.success ? parsed.data : invalid();
}

export function calculate(id: z.infer<typeof calculatorId>, data: Inputs): Result {
  switch (id) {
    case 'reward_risk': {
      const { entry, stop, target } = read(z.strictObject({ entry: money, stop: money, target: money }), data);
      const risk = Math.abs(entry - stop);
      const reward = Math.abs(target - entry);
      if (risk === 0 || reward === 0 || (entry - stop) * (target - entry) <= 0) invalid('Entry must sit between stop and target.');
      return { assumption: 'Illustrative distance to stop and target before fees and slippage.',
        values: [value('Risk distance', risk), value('Reward distance', reward), value('Reward per unit of risk', reward / risk, '×')] };
    }
    case 'size': {
      const i = read(z.strictObject({ capital: money, riskPct: percent.positive(), entry: money, stop: money,
        side, leverage, feePct: percent.max(10), slippagePct: percent.max(50), lot: money }), data);
      const sign = direction(i.side);
      if (sign * (i.entry - i.stop) <= 0) invalid('The stop must be below entry for a long and above it for a short.');
      const slipped = i.stop * (1 - sign * i.slippagePct / 100);
      const perUnit = sign * (i.entry - slipped) + (i.entry + slipped) * i.feePct / 100;
      const budget = i.capital * i.riskPct / 100;
      const eligibleUnits = Math.min(budget / perUnit, i.capital / (i.entry * (1 / i.leverage + i.feePct / 100)));
      const units = Math.floor(eligibleUnits / i.lot) * i.lot;
      return { assumption: 'Linear exposure. Fee applies on entry and exit. Stop execution, fills and collateral are hypothetical.',
        values: [value('Rounded quantity', units, 'base units'), value('Initial collateral', units * i.entry / i.leverage),
          value('Modeled stop loss including costs', units * perUnit), value('Planned risk budget', budget)] };
    }
    case 'liquidation': {
      const i = read(z.strictObject({ entry: money, quantity: money, collateral: money, maintenancePct: percent.max(99),
        side, mode: z.enum(['isolated', 'cross']), otherExposure: z.enum(['none', 'present']).optional() }), data);
      if (i.mode === 'cross' && i.otherExposure !== 'none') invalid('An estimate needs a single position and no other cross-margin exposure. Check your exchange for multi-position cross margin.');
      const sign = direction(i.side);
      const maintenance = i.maintenancePct / 100;
      if (i.collateral <= i.quantity * i.entry * maintenance) invalid('The supplied collateral is at or below the modeled maintenance requirement at entry.');
      const price = (sign * i.entry - i.collateral / i.quantity) / (sign - maintenance);
      return { assumption: 'Single linear position, fixed maintenance rate, quote-currency collateral. Uses mark price and excludes fees, funding, tier changes and other exposures. Verify the actual threshold with the exchange.',
        values: price > 0 ? [value('Illustrative liquidation mark price', price, 'quote per base unit')] : [] };
    }
    case 'funding': {
      const i = read(z.strictObject({ notional: money, leverage, changePct: z.number().finite().min(-100).max(10000),
        fundingPct: z.number().finite().min(-10).max(10), intervals: z.number().int().min(0).max(365), side }), data);
      const sign = direction(i.side);
      const collateral = i.notional / i.leverage;
      const pnl = sign * i.notional * i.changePct / 100;
      const funding = -sign * i.notional * i.fundingPct / 100 * i.intervals;
      return { assumption: 'Fixed linear notional and funding rate per interval. Positive funding is paid by longs. Trading fees, liquidation and changing mark prices are excluded.',
        values: [value('Initial collateral', collateral), value('Price move P&L', pnl), value('Funding cash flow', funding),
          value('Combined change relative to collateral', 100 * (pnl + funding) / collateral, '%')] };
    }
    case 'expectancy': {
      const i = read(z.strictObject({ winPct: percent, averageWin: money, averageLoss: money, roundTripCost: nonnegative }), data);
      const p = i.winPct / 100;
      return { assumption: 'Uses your assumed or recorded outcomes. Return distributions, costs and hit rates can change.',
        values: [value('Reward per unit of loss before costs', i.averageWin / i.averageLoss, '×'),
          value('Expected outcome per trade after costs', p * i.averageWin - (1 - p) * i.averageLoss - i.roundTripCost)] };
    }
    case 'dca': {
      const i = read(z.strictObject({ firstPrice: money, firstSpend: money, addPrice: money, unplannedAdd: nonnegative, plannedAdd: nonnegative,
        adversePrice: nonnegative, feePct: percent.max(10) }), data);
      const rate = i.feePct / 100;
      const compare = (name: string, add: number) => {
        const units = i.firstSpend / i.firstPrice + add / i.addPrice;
        const spent = (i.firstSpend + add) * (1 + rate);
        return [value(`${name} outlay`, spent), value(`${name} breakeven`, spent / (units * (1 - rate)), 'quote per base unit'),
          value(`${name} P&L at the adverse price`, units * i.adversePrice * (1 - rate) - spent)];
      };
      return { assumption: 'Hypothetical spot long scenarios with specified spending schedules and the same adverse exit. Fees apply to all fills. No borrow costs or slippage.',
        values: [...compare('Planned scenario', i.plannedAdd), ...compare('Unplanned scenario', i.unplannedAdd)] };
    }
    case 'drawdown': {
      const { lossPct } = read(z.strictObject({ lossPct: percent }), data);
      return { assumption: lossPct === 100 ? 'No finite positive return can recover a fully depleted balance.' : 'Percentages use the reduced balance as the recovery base.',
        values: lossPct === 100 ? [] : [value('Gain required to return to starting balance', 100 * lossPct / (100 - lossPct), '%')] };
    }
    case 'session': {
      const i = read(z.strictObject({ start: z.iso.datetime({ offset: true }), end: z.iso.datetime({ offset: true }),
        lossLimit: money, lossRecorded: nonnegative }), data);
      const elapsed = Date.parse(i.end) - Date.parse(i.start);
      if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 86_400_000) invalid('Use explicit start and end timestamps for a session up to 24 hours.');
      return { assumption: 'Uses the offsets in your timestamps, including when a daylight-saving boundary changes the offset. This is a reflection tool. It does not place orders or enforce a limit at an exchange.',
        values: [value('Session length', elapsed / 3_600_000, 'hours'), value('Remaining to your loss limit', Math.max(0, i.lossLimit - i.lossRecorded))] };
    }
  }
}

export function calculatorMarkdown(result: Result) {
  return [result.assumption, ...result.values.map(item => `- **${item.label}** ${number.format(item.value)} ${item.unit}`)].join('\n');
}
