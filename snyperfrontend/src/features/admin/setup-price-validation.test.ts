import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSetupPrices } from './setup-price-validation.ts';

const long = { entryLow: '100', entryHigh: '102', stop: '98', targetOne: '105', targetTwo: '110' };
const short = { entryLow: '100', entryHigh: '102', stop: '104', targetOne: '98', targetTwo: '95' };

test('long stops must be below the entry zone and targets must rise', () => {
  assert.deepEqual(validateSetupPrices(long, 'LONG'), {});
  for (const stop of ['100', '101', '103']) {
    assert.match(validateSetupPrices({ ...long, stop }, 'LONG').stop!, /below the entry low/);
  }
  assert.match(validateSetupPrices({ ...long, targetOne: '102' }, 'LONG').targetOne!, /above the entry high/);
  for (const targetTwo of ['104', '105']) {
    assert.match(validateSetupPrices({ ...long, targetTwo }, 'LONG').targetTwo!, /higher than TP1/);
  }
});

test('short stops must be above the entry zone and targets must fall', () => {
  assert.deepEqual(validateSetupPrices(short, 'SHORT'), {});
  for (const stop of ['99', '101', '102']) {
    assert.match(validateSetupPrices({ ...short, stop }, 'SHORT').stop!, /above the entry high/);
  }
  assert.match(validateSetupPrices({ ...short, targetOne: '100' }, 'SHORT').targetOne!, /below the entry low/);
  for (const targetTwo of ['98', '99']) {
    assert.match(validateSetupPrices({ ...short, targetTwo }, 'SHORT').targetTwo!, /lower than TP1/);
  }
});

test('price checks use exact decimals and allow identical bounds for one entry price', () => {
  assert.deepEqual(validateSetupPrices({ ...long, entryHigh: ' 100.00 ' }, 'LONG'), {});
  assert.match(validateSetupPrices({ ...long, entryHigh: '99' }, 'LONG').entryHigh!, /at least the entry low/);
  for (const stop of ['0', '-1', '1e1', '0.100000001']) {
    assert.match(validateSetupPrices({ ...long, stop }, 'LONG').stop!, /positive decimal price/);
  }
  assert.match(validateSetupPrices({ ...long, stop: '' }, 'LONG').stop!, /Enter a price/);
  assert.deepEqual(validateSetupPrices({
    stop: '999999999999.12345676',
    entryLow: '999999999999.12345677',
    entryHigh: '999999999999.12345678',
    targetOne: '999999999999.12345679',
    targetTwo: '999999999999.12345680',
  }, 'LONG'), {});
});
