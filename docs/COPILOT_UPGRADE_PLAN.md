# Co-Pilot upgrade plan

Extend the existing single LangGraph, queued turns, credit holds, owner-scoped history, paired backend/frontend presentation schema, and shadcn-based chat. Use deterministic routing for clear cases and the existing Groq classifier for ambiguous requests. Keep public market access, tool inputs, navigation, and credit decisions server-controlled. Preserve the existing migration and in-progress worktree changes.

| Phase | Work and acceptance |
| --- | --- |
| Discovery | Trace composer to authenticated turn creation, hold, worker, bounded context, graph, reviewed terminal event, persistence, and renderer. Run the existing corpus before editing. |
| Routing and safety | Verify greetings bypass model/tools, scope and injection requests are fenced, and recent position clarification keeps its topic. Closed trades, changed assets, and stale threads must never imply active exposure. |
| Market and risk | Separate user reports, Binance Spot observations, and modeled results. Use completed candles, explicit timeframes, and venue-compatible price comparisons. Verify downside, partial exits, fees, break-even, leverage, empty results, and invalid inputs. |
| Onboarding and memory | Make experience select the applicable questions. Use a versioned allowlist of confirmed answers with intent-specific projection. Preserve legacy draft/profile editing and owner isolation. |
| Generative UI | Extend the validated registry and use native tables and shared form controls. Verify useful position, review, coaching, market, and calculator blocks. Keep ordinary conversation in prose and invalid blocks recoverable. |
| Runtime and security | Measure calls, token fields and latency without logging chat content. Verify cancellation, blocked setup access, usage rules, and safe reviewed publication. |
| Verification | Run both package checks and disposable database suites. Exercise the real route in both themes and reduced-motion modes at representative widths. Assess staged multi-turn quality and document unverified live behavior. |

Dependencies are the existing LangChain/Groq and Binance adapters, Node 24, local test PostgreSQL, and a dedicated non-production Groq key for live evaluation. No new runtime dependency is required. Existing documentation requires moderation before user-visible generation. Keep draft text server-side and progressively reveal the approved text, with typed blocks appearing only on the completed reply.

Design scope is the existing product surface. Match its layout and density, use short state feedback, keep shell actions on existing brand tokens, and reserve semantic data colors for tables. The marketing layout rules in the taste skill do not apply to this chat interface.

## Phase 2 product quality

| Requirement | Baseline status | Phase 2 acceptance |
| --- | --- | --- |
| Single graph, ownership, moderation, setup isolation | Fully implemented in the application | Exercise the authenticated chat and verify the graph cannot return protected setup data. |
| Real multi-turn evaluations and quality rubric | Partially implemented | Run the supplied A–H sequences through the real app where possible. Record evidence, latency, and representative before and after responses. |
| Informal position and risk follow-ups | Partially implemented | Carry corrected, recent facts across English and Hinglish turns. Compute expectancy and break-even reward without model arithmetic. |
| Experience-based personalization | Implemented with limited live verification | Compare responses for confirmed beginner, intermediate, and advanced profiles. Verify updates and isolation. |
| Analytical UI | Partially implemented | Add trustworthy candle and position comparisons, trade chronology, and practical psychology processes only when their inputs are present. |
| Public futures market context | Missing | Verify public Binance USDⓈ-M endpoints locally, validate symbol, units and freshness, and exercise unavailable data. |
| Browser coverage and production performance | Partially implemented | Repeat real Chromium flows in both themes and representative sizes. Capture screenshots and test readable output and recovery. Production and device verification require separate access. |
| Parallel integration stability | Partially implemented | Isolate the consultation race and Telegram cooldown assumptions, retain the checked invariants, and rerun in parallel. |

The latest worktree already contains Phase 1 changes. Phase 2 extends those contracts without adding another graph, replacing the UI stack, or moving ownership checks.

Phase 2 verification runs the A–H conversations and the three profile comparisons through authenticated Chrome sessions connected to the local API and a disposable database. Test the public market paths separately, so their freshness and unavailable-data behavior can be checked without simulating a trade or accessing exchange accounts. Use the ordinary parallel database suite twice, exercise an interrupted event stream and a cancelled turn, and capture only rendered results from synthetic accounts.

## Reply readability and product refinement

| Work | Acceptance |
| --- | --- |
| Capture the baseline | Inspect the saved price chart, timeline, calculator and timeframe screenshots. Run new real conversations and retain the rendered replies. |
| Numeric presentation | Use chart market precision for prices when available. Distinguish returns, indicator scores, quantities and currency. Keep small nonzero values visible, use compact volume, and preserve underlying numbers for calculation and exact detail. |
| Conversation | Answer plainly before using technical terms. Check profitable and losing positions, exit follow-ups, psychology, incomplete inputs and profiles. Keep published setup access and reviewed reply publication within existing boundaries. |
| Reply design | Lead with a meaningful figure or conclusion. Use a proportional graphic for a supported partial exit, a chronology for past trades, and a prominent calculator outcome. Keep supporting readings available by keyboard. |
| Verification | Replay the same new conversations after refinements. Compare screenshots in both themes across mobile, tablet, and desktop, exercise keyboard and reduced motion, and run the affected package tests and builds. |
