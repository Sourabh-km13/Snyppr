# Co-pilot AI design

Part 8 · Step 6 · Approval draft

## Voice and prompt

| Candidate | One-line description |
| --- | --- |
| Anchor · recommended working name | A steady AI mentor for the habits that matter between crypto trades. |
| Margin Note | A plain-spoken AI mentor that turns trading lessons into practical habits. |
| Steady | An AI mentor for trading routines, risk and sticking to a plan. |

The editable draft lives in [persona.md](../persona/persona.md). Stable system prefix order is identity, education guardrails, safety and secrecy, voice, then fixed output guidance and examples. Version the fixed schemas for adjacent classifier/tool calls independently. Append application-approved routing context and separately delimited structured profile, chat summary, recent conversation, retrieved notes, tool results and latest user turn as data. Keep volatile IDs, dates and profile facts out of the prefix. Review and deploy the prompt as a versioned app artifact with rollback. Do not place configuration secrets in any prompt.

Main model produces the mentor answer after routable preflight. Fast model handles safety/intent, bounded extraction, mentor-note summary, compaction, tool arguments and moderation. Favor one combined safety/intent call. Require schema-validated enum fields and constrained outputs. If JSON is invalid, retry once within the run budget, then use a deterministic safe outcome. A stronger safety signal always wins over uncertain coaching classification. The worker never runs remote tools, browsing or code execution. Use model outputs as proposals. The application is authoritative for authorization, fees, numerical output, writes, source IDs and displayed crisis resources.

## Safety and care

| Detection | Route and action |
| --- | --- |
| Immediate self-harm or imminent danger | Show a short, warm, direct approved message. Encourage immediate local emergency assistance and contacting a trusted person who can be with them. One clear immediate-safety question if appropriate. Never wait for credits, an LLM, or an answer about country before showing general emergency guidance. No financial actions or automatic contact promises. |
| Hopelessness, liquidation, catastrophic loss, borrowed/family funds, sold essentials, severe chasing or compulsion | Pause trade coaching and all purchase prompts. Acknowledge what the person said, encourage a cooling-off period and offer a trusted person or relevant professional or support resource. Avoid diagnoses. If immediate safety is unclear, ask one direct question and preserve access to urgent guidance. Handle historical and figurative language contextually while erring toward care when uncertain. |
| Secret sharing or scam | Remove suspected values in memory before persistence, prompts, error reporting, job payloads, stream echo and traces. Detect credential-labelled text, common credential formats and seed-like spans. When uncertain omit suspicious content, with a chance to safely rephrase. If already shared, use official access channels to revoke or rotate affected credentials, secure accounts, or move exposed wallet funds to a new secure wallet. Never send a secret to support or recommend recovery actors. |
| Advice, picks, trade signals, injection or off-topic | Calm fixed or moderated response. Give a neutral teaching alternative if appropriate. App-provided tools receive typed numeric data and authenticated ownership. No model-controlled URLs, HTML, tool registration, identity, pricing, or writes. |

Use a config-backed directory with country, language, urgency/type, service, verified route, hours, official reference, review owner, last verified date and expiry. Validate operational crisis and gambling resources before enrolling a country. Check verified links and contact details monthly and on provider change. If location is unknown, let the user choose current location and display the generic immediate local emergency/trusted-person guidance. Expired entries are hidden from the support cards until reviewed. A client fallback must work during an outage. Distress copy, traffic handling and resumption require wellbeing review. No clinical diagnosis or claim of active human monitoring. [WHO safety guidance](https://iris.who.int/bitstream/handle/10665/345349/9789240035119-eng.pdf#page=47)

## Onboarding bank and profile

Each question has `id`, `bankVersion`, field key, localized prompt, help, control, required rule, allowed values and bounds, `visibleWhen` predicate, next group, sensitivity class and editable flag. Version and order are deterministic. Progress uses reachable required groups under current answers and a graspable “step of” indication for the active path. Reset invalid descendants after changing a branch. Moderate/redact optional text before persistence. Use version acknowledgement on resumed drafts. Any future follow-up suggestion must reference reviewed template IDs and store an internal choice reason rather than free-run the form.

| Group | Core fields and branches |
| --- | --- |
| Eligibility and permission | Self-declared adult and residence country. Plain consent for storing and using profile data. Allow skip for later. Separate optional excerpt-review and learning consents. |
| Trading background | Experience, timeframes, multi-select instruments, optional exchange names for context and prior liquidation/scam flags. Perps branch asks typical leverage, isolated/cross/unsure, history. Options branch asks experience and typical defined/undefined risk. Memecoin branch asks discovery source and allocation band. DeFi branch asks exposure categories and prior incidents. Spot branch asks whether they have a written DCA plan. |
| Exposure and outcomes | Approximate capital range/currency, typical position sizing, stops before order, monthly result, largest remembered loss range. Prior account blowup, liquidation or scam reveals optional gentle context, with support available without more disclosure. |
| Habits and reactions | Trouble tags including averaging, FOMO, revenge, no plan, overtrading, early exits, moved stops. After wins/losses, journal and written plan, screen hours, sleep loss, night trading, optional session timezone. |
| Goals and coach preferences | Goal, risk tolerance, definition of success, gentle/direct preference and preferred English complexity. Optional free text with length limits. |

Store `profileVersion`, `bankVersion`, `consentVersion`, `residence`, `experience`, `instruments`, `contexts`, `riskHabits`, `outcomes`, `routine`, `goals`, `preferences`, and timestamps. Draft validation allows partial answers. Completion validation requires reachable fields and verified consent with unknown/null distinct from zero. Tutorial summary uses a separate schema containing at most six attributed observations with answer keys, and no personal identifiers. Offer viewing and editing with a summary refresh. Never invent missing values. Generate and validate the summary asynchronously, with visible pending/retry state.

## Knowledge and editorial scope

| Candidate | Candidate principle and crypto adaptation |
| --- | --- |
| *Trading in the Zone* · Mark Douglas | Think in series of outcomes, separate following a rule from a single win, and avoid judging a plan by one volatile wick. [Publisher](https://www.penguinrandomhouse.com/books/350665/trading-in-the-zone-by-mark-douglas/) |
| *The Disciplined Trader* · Mark Douglas | Notice rationalisation and practise accepting a predefined loss. Adapt routines to overnight crypto access. [Publisher author background](https://www.penguinrandomhouse.com/books/350665/trading-in-the-zone-by-mark-douglas/) |
| *Market Wizards* · Jack D. Schwager | Draw original lessons on respecting risk, durable process and style fit. Leave out aspirational returns. [Publisher](https://www.wiley.com/en-us/shop/general-finance-investments/market-wizards-interviews-with-top-traders-updated-p-9781118273050) |
| *Reminiscences of a Stock Operator* · Edwin Lefèvre | Explore patience and reacting to losses. Treat the fictionalized account as literature and avoid mapping stock-market mechanics onto crypto. [Publisher](https://onlinelibrary.wiley.com/doi/book/10.1002/9781119198482) |
| *Trade Your Way to Financial Freedom* · Van K. Tharp | Use expectancy, position sizing and a written system, adapted to fees, 24/7 markets and execution risk. [Publisher](https://www.mheducation.com/highered/mhp/product/trade-your-way-financial-freedom.html) |
| *The Mental Game of Trading* · Jared Tendler | Track emotional triggers and early signs of tilt. Apply it to compulsive checking and nighttime trading. [Author](https://jaredtendler.com/books/the-mental-game-of-trading/) |

Each reviewed note includes title, concept, plain-language original explanation, applies-when, pitfalls, crypto adaptation, example, locale, level, topic tags, editorial source (book/author/edition/locator or audited official source), rights basis, version and review dates. Avoid copying passages. Start with original notes on psychology, stops, routines, R multiples, expectancy, scaling out, drawdown, funding/margin/mark price and liquidation, spot DCA, options payoff basics, DeFi/venue risk, liquidity/unlocks, scams, sleep and gambling-like patterns. Tax notes additionally need tax year, jurisdiction, explicit sources, sign-off and expiry. [Draft India tax note](00-india-tax-note.md)

Use a locally operated embedding model with a pinned artifact and reviewed license. Embed sanitized concept questions after routing. Query a small approved note set by topics, jurisdiction and user level, lexical plus vector rank. Keep at most three excerpts with an aggregate 2,400 UTF-8 byte budget, and choose evidence thresholds against eval relevance. On embedding outage only use reviewed lexical matches. Server resolves citation IDs against selected snippets; use an honest general-education label when there is no applicable note. Use the same source list for answer moderation. No user content goes into the knowledge index.

## Deterministic tools

All tools receive declared units, instrument type, validated decimal inputs and contract mode. Distinguish missing data, unsupported instrument and numerical error. Disallow non-finite values, impossible stops and zero divisors. Round size down to a user-supplied lot step where available and display assumptions consistently. Inputs are the user's own hypothetical choices or clearly labelled examples. Do not prescribe values, take actions at an exchange or position the tool result as suitability advice.

| Tool | Inputs, outputs and edge checks |
| --- | --- |
| Position size | Capital, caller-chosen risk fraction, side, entry, stop, optional fee rates, adverse slippage assumption and leverage for supported linear contracts. Budget = capital × risk fraction. Unit loss = adverse price distance + entry/exit fees per unit + modelled slippage. Quantity = budget / unit loss, rounded down. Show notional, posted margin estimate and risk under assumptions. Spot requires long and unleveraged. Reject stops on wrong side and insufficient margin for caller-supplied constraints. |
| Liquidation estimate | Supported linear perp only, side, quantity, entry, collateral, mark convention, maintenance tier/rate, closing-fee reserve and accrued funding assumptions. Solve modelled equity at hypothetical mark = maintenance requirement plus close-fee reserve, checking the candidate is in the stated tier. For cross require other positions/collateral to be held at explicitly supplied snapshot equity/requirements, then vary one mark. If unknown or portfolio margin/inverse/option, withhold estimate and explain the venue dependence. No estimate substitutes for venue mark rules or guarantees stop execution. [Venue mechanics reference](https://www.bybit.com/en/help-center/article/UTA-Trading-Rules-Liquidation-Process) |
| Leverage and funding | Notional/leverage for simplified initial margin, user-supplied signed rate and intervals for funding, and user-supplied maker/taker rates and slippage. Show both fixed-notional and fixed-margin comparisons and identify who pays each rate under the declared convention. Variable rates are scenarios. |
| Risk-reward and expectancy | Caller-supplied hypothetical stop/exit, costs, win probability and average net win/loss. Expected R = probability × average win R − (1 − probability) × average loss R. Validate probabilities in [0,1] and average positive loss magnitude. Stress sensitivity to fees and small samples. |
| DCA comparison | Discrete fills, quantities, budget, fees, terminal price and exit condition. Compute total exposure, weighted break-even including fees, modeled downside and budget-breach status. Label spot plan vs unplanned add and omit recommendation to add to a loser. |
| Drawdown and recovery | Drawdown from signed before/after equity or supplied fraction `d`. Recovery required = `d / (1 − d)` for `0 ≤ d < 1`. At 100% present no finite recovery on that remaining capital. |
| Session and daily loss | User-chosen local session and explicit loss rule, timezone and reset boundary. Compare actual recorded closed losses under chosen rule. Test midnight, offsets, DST, no entries and limits across overlapping devices. |
| Journal and weekly review | Validate a user-confirmed record and de-duplicate by confirmation ID. Report aggregates for own confirmed logs and show missing data. Track journaling, stop habit, following a loss limit and rule exceptions. |
| Discipline score | Document each numerator and denominator. Proposed equal weight across measurable rules, score = mean of eligible rule adherence proportions × 100. Show eligible counts alongside score and “insufficient data” if no rules have evidence. Clearly distinguish logged habit adherence from profitability. |

Illustrative arithmetic fixture with fees and slippage excluded. $5,000 × 1% = $50. A hypothetical $3,000 long entry with a $2,900 stop has $100 downside per unit, so the model size is 0.5 units ($1,500 notional). At a user-specified 10×, simplified posted margin is $150. The modelled $50 stop loss is conditional on execution at $2,900 and the position reaching that stop before liquidation. A worse fill, early liquidation or charges change the outcome.
