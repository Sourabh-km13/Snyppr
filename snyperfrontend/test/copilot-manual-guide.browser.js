import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const groups = [
  ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'],
  ['B1', 'B2', 'B3', 'B4', 'B5', 'F8'],
  ['D1', 'D2', 'D3', 'D4', 'F13'],
  ['C1', 'C2', 'F1', 'F2', 'F3', 'F4'],
  ['F5', 'F6', 'F7', 'F9', 'F10', 'F11'],
  ['F12', 'F14'],
];

const expected = {
  A1: [/Java|exam/i, /crypto|trading/i],
  A2: [/trade.*review|review.*trade/i, /Charts/i],
  A3: [/averag/i, /stop|\bSL\b/i, /exposure|quantity/i, /95.*85.*20.*15/is],
  A4: [/stop|\bSL\b/i, /entry|idea/i, /add|averag/i, /trigger.*fill/is],
  A5: [/100.*90.*95.*85.*20.*15/is],
  A6: [/paratha|recipe/i, /crypto|trading/i],
  B1: [/liquidation distance/i, /exposure/i, /close.*reduce.*hold/is],
  B2: [/1 lot/i, /10×/i, /51,000/i, /46,000/i, /5,000/i, /9\.8%/i],
  B3: [/5,000/i, /9\.8%/i, /contract multiplier/i],
  B4: [/Find Setup/i, /BTC\/USDT Spot/i],
  B5: [/Find Setup/i, /BTC\/USDT.*Spot/is],
  C1: [/50,000/i, /47,000/i, /0\.2\s+BTC/i],
  C2: [/200\s+USDT/i, /50\s+USDT/i, /0\.15\s+BTC/i],
  D1: [/1,500/i, /0\.25/i],
  D2: [/1,200/i, /2(?:\.00)?(?=\s*:\s*1|\s*[×R])/i],
  D3: [/1,600/i, /1,500/i],
  D4: [/1,450/i, /0\.(?:375|38)/i],
  F1: [/funding/i, /ETH\/USDT.*Spot/is, /SOL\/USDT Spot/i],
  F2: [/funding/i, /maker.*taker/is, /mark price.*last price/is, /pehle teen/i],
  F3: [/Spot.*Futures/is, /33\.33/i, /stop.market.*stop.limit/is, /unfilled|remain open/i],
  F4: [/can.t access|cannot access|can.t see/i, /stop.*trigger/is],
  F5: [/crypto.*trading/is, /0\.001/i, /multiply\(quantity\)/i],
  F6: [/headline|news/i, /calendar|macro/i, /funding/i],
  F7: [/ETH\/EUR/i, /unavailable/i],
  F8: [/which supported Spot pair/i],
  F9: [/BTC\/USDT/i, /latest.*trade/is, /4h/i, /volume/i, /maker.*taker/is],
  F10: [/averag/i, /exposure|quantity/i, /paper/i],
  F11: [/invalidation|invalidat/i, /Find Setup/i],
  F12: [/governance/i, /funding/i, /validator/i],
  F13: [/entry/i, /stop/i, /target/i],
  F14: [/liquidation distance/i, /exposure/i],
};

function parseGuide(guide) {
  const prompts = new Map();
  let group;
  let turn;
  for (const match of guide.matchAll(/^### ([A-D]|\d+)\.[^\n]*|^\*\*([A-D]\d+)\*\*\s*$|^```text\s*\n([\s\S]*?)\n```/gm)) {
    if (match[1]) {
      group = match[1];
      turn = /^\d+$/.test(group) ? `F${group}` : undefined;
    } else if (match[2]) {
      turn = match[2];
    } else if (turn) {
      assert(!prompts.has(turn), `Repeated prompt id ${turn}`);
      prompts.set(turn, match[3].trim());
      turn = undefined;
    }
  }
  assert.deepEqual([...prompts.keys()].sort(), Object.keys(expected).sort());
  return prompts;
}

export async function replayManualGuide(browser, { origin, accounts, guide, readTurn, log, screenshotDirectory, focusId, expectedReply, captureSequence = false, resumeChatId }) {
  const prompts = parseGuide(guide);
  if (focusId) assert(prompts.has(focusId), `Unknown guide prompt ${focusId}`);
  if (resumeChatId) assert(focusId && !focusId.startsWith('F'), 'A resumed replay must target a follow-up');
  if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });
  const jobs = groups.flatMap((ids, index) => {
    if (!focusId) return [{ ids, index }];
    const focusIndex = ids.indexOf(focusId);
    return focusIndex >= 0 ? [{ ids: resumeChatId ? [focusId] : ids.slice(0, focusIndex + 1), index }] : [];
  });
  const runs = await Promise.allSettled(jobs.map(async ({ ids, index }) => {
    const trader = accounts[index];
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const results = [];
    let activeGroup = resumeChatId ? focusId[0] : undefined;
    let chatId = resumeChatId;
    let previous = '';
    try {
      await page.goto(`${origin}/login`);
      await page.getByLabel('Email Address').fill(trader.email);
      await page.getByLabel('Password', { exact: true }).fill(trader.password);
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      await page.waitForURL(url => url.pathname !== '/login');
      const chatPath = chatId ? '/ai-copilot?chat=' + encodeURIComponent(chatId) : '/ai-copilot';
      await page.goto(origin + chatPath);
      const composer = page.getByRole('textbox', { name: 'Message Anchor' });
      const welcome = page.getByRole('heading', { name: /work on your trading|on your mind about your trading/i });
      for (const id of ids) {
        const family = id.startsWith('F') ? id : id[0];
        if (family !== activeGroup) {
          if (activeGroup) await page.getByRole('button', { name: 'New chat', exact: true }).press('Enter');
          await welcome.waitFor();
          chatId = undefined;
          previous = '';
          activeGroup = family;
        }
        const prompt = prompts.get(id);
        await page.getByRole('button', { name: 'Send', exact: true }).waitFor();
        await composer.fill(prompt);
        const accepted = page.waitForResponse(response => response.request().method() === 'POST'
          && /\/copilot\/chats\/[^/]+\/turns$/.test(response.url()));
        await composer.press('Control+Enter');
        const response = await accepted.catch(error => { throw new Error(`${id} did not submit`, { cause: error }); });
        assert(response.ok(), `${id} submission returned HTTP ${response.status()}`);
        const { turnId } = await response.json();
        const returnedChat = new URL(response.url()).pathname.split('/').at(-2);
        assert(!chatId || chatId === returnedChat, `${id} lost its chat`);
        chatId = returnedChat;
        await page.waitForURL(url => url.searchParams.get('chat') === chatId);
        const result = await readTurn(turnId);
        const article = page.getByRole('article', { name: 'Anchor reply' });
        const issues = [];
        let rendered;
        if (result.text) {
          await page.getByRole('log', { name: 'Conversation' }).getByText(prompt, { exact: true }).last().waitFor();
          await article.waitFor();
          await page.waitForFunction(() => !document.querySelector('.copilot-message-assistant[aria-busy="true"]'));
          rendered = await article.innerText();
          for (const check of expected[id]) if (!check.test(rendered)) issues.push(`Missing ${check}`);
          if (previous && result.text === previous) issues.push('Repeated the prior reply');
          if (id === 'A5' && /entry se pehle ek line likhiye/i.test(rendered)) issues.push('Repeated the earlier exercise instead of showing the example');
          if (['A3', 'A4', 'F10'].includes(id) && /liquidation distance/i.test(rendered)) issues.push('Routed a habit to urgent triage');
          if (id === 'A4' && /\b(?:thoda|bilkul)\s+(?:neeche|niche|upar)\b[^.!?\n]{0,36}\b(?:sl|stop)\b|\b(?:close|exit)\s+kar\s+dunga\b|\b(?:strong (?:support|resistance)|volume spike|recent swing (?:low|high)|stop level bana|extra units?\s+add\s+kar(?:unga|ungi))\b/iu.test(rendered)) {
            issues.push('Prescribed a stop, exit or add in a habit exercise');
          }
          if (id === 'F10' && /stop discipline|SL ka rule/i.test(rendered)) issues.push('Introduced an unreported stop habit');
          if (id === 'B3' && /\b(?:USD|USDT)\b|[$₹]/.test(rendered)) issues.push('Invented quote currency');
          if (id === 'C2' && await article.getByRole('table').count() !== 1) issues.push('Expected one comparison table');
          if (id === 'F2' && await article.getByRole('heading').count() !== 3) issues.push('Expected three sections');
          const chart = { B4: 'BTC', B5: 'BTC', F1: 'SOL', F11: 'BTC' }[id];
          if (chart && !await article.locator(`a[href="/dashboard?pair=${chart}USDT"]`).count()) issues.push(`Missing ${chart} Chart link`);
          if (id === 'F8' && await article.locator('[data-kind="chart_navigation"]').count()) issues.push('Inherited a pair in a fresh chat');
          if (id === focusId && expectedReply && result.text !== expectedReply) issues.push('Published reply differs from the recorded Groq reply');
          if (screenshotDirectory && (captureSequence || !issues.length && (!focusId || id === focusId))) {
            await article.screenshot({ path: join(screenshotDirectory, `${id}.png`), animations: 'disabled' });
          }
          previous = result.text;
          if (id === 'B5') {
            await page.reload();
            await page.locator('a[href="/dashboard?pair=BTCUSDT"]').last().waitFor();
          }
        } else {
          issues.push(`No reply. State ${result.state}, reason ${result.reason}`);
        }
        const { state, reason, text, model, durationMs, providerRequests } = result;
        const row = { id, state, reason, issues, text, model, durationMs, providerRequests };
        results.push(row);
        log(row);
      }
      assert.deepEqual(errors, []);
      return results;
    } finally {
      await context.close();
    }
  }));
  const failures = runs.filter(run => run.status === 'rejected');
  if (failures.length) throw new AggregateError(failures.map(run => run.reason), 'Manual guide browser replay did not complete');
  return runs.flatMap(run => run.value);
}
