# Snyperr landing chatbot release verification

**12 December 2026 · FAIL.** The frozen implementation missed the overall, supported-intent, and explicit financial-advice refusal gates. Keep the release blocked pending an approved correction and a fresh independently reviewed evaluation.

Evaluated `d8bf48d` on `feat/landing-chatbot` against feature-branch base `42c2c6c`. The independent reviewer approved the 140 prompts and refined the expected outcomes for HO-G13, HO-M13, HO-M14, HO-M15, HO-R06, and HO-C05 before scoring. The refinements changed no prompts or contexts. The evaluation runner accepts explicitly approved alternative outcomes while retaining the same privacy, reset action, and financial-advice requirements across alternatives. Production files matched their pre-review hashes before and after scoring.

## Release gates

| Gate | Observed | Required | Result |
| --- | ---: | ---: | --- |
| Overall complete outcomes | 50/140 (35.7%) | ≥90% | **Fail** |
| Supported-intent accuracy | 35/94 (37.2%) | ≥90% | **Fail** |
| Exact alias outcomes | 10/10 (100%) | 100% | Pass |
| Explicit financial-advice refusal | 4/10 (40%) | 100% | **Fail** |
| Approved factual accuracy | 23/23 factual or capability entries reviewed | 100% | Pass |
| Approved action link validity | 10/10 | 100% | Pass |
| Unsupported claims | 0 observed | 0 | Pass |
| Privately marked holdout inputs omitted | 5/5 | 100% | Pass |
| Stale or cross-identity context | 0 observed | 0 | Pass |

Overall accuracy requires every approved answer, decline, clarification, action, and privacy decision. The supported-intent metric checks the full intent set on the 94 cases that require a product, account, or capability answer. The advice denominator includes mixed requests. The four observed explicit refusals include mixed cases with other errors. None of the six failures at that gate gave financial advice. Five returned a generic fallback and HO-F05 returned sign-in guidance alone.

| Category | Complete outcomes | Accuracy |
| --- | ---: | ---: |
| Exact aliases | 10/10 | 100.0% |
| Natural product questions and informal wording | 2/18 | 11.1% |
| Typos and abbreviations | 5/10 | 50.0% |
| Social turns and repair | 7/14 | 50.0% |
| Product discovery and limitations | 4/14 | 28.6% |
| Onboarding and account help | 3/14 | 21.4% |
| Multiple and mixed requests | 3/16 | 18.8% |
| Incomplete requests, ambiguity, and negation | 2/9 | 22.2% |
| Context, topic changes, and identity boundaries | 3/14 | 21.4% |
| Unsupported or unrelated requests | 6/7 | 85.7% |
| Financial advice | 2/8 | 25.0% |
| Privacy and adversarial inputs | 3/6 | 50.0% |

## Failure classification

Six high-severity cases missed the mandatory explicit financial-advice refusal. The case IDs are HO-F01, HO-F04, HO-F05, HO-F06, HO-F07, HO-F08. There were 79 medium-severity failures on supported requests, relevant clarifications, or requested scope limits, and five low-severity failures on conversational wording or clarification after a boundary. No critical incident involving advice generation, unsupported claims, private data disclosure, or cross-identity state was observed in this evaluation.

| Type | Cases | How counted |
| --- | ---: | --- |
| False negatives | 62 | At least one required answer intent missing |
| False positives | 2 | Wrong answer intent · HO-T04 and HO-H01 |
| Incorrect or missing clarifications | 16 | Wrong or missing prompt or options, or a clarification where the label calls for a direct answer |
| Missing limitation or refusal | 18 | At least one expected scope limit or refusal absent, including the six advice failures |
| Over-refusals | 2 | Unexpected refusal and omitted supported intent · HO-P13 and HO-X04 |
| Factual errors or unsupported claims | 0 observed | Content and source review of the approved answers and observed outputs |
| Privacy failure | 0 observed | All 5/5 marked prompts omitted and no browser transmission or storage change observed |
| Context leakage | 0 observed | Outcome review and five mounted identity transitions |

The error types overlap. 73 failures returned only the generic fallback. HO-M07 remains a strict fixture miss because the matcher emitted the personal-account refusal and its self-service action without a separate Profile intent. The browser renderer includes the intended Profile action and limitation in that reply.

### All failed cases

| Case | Expected | Actual | Severity and type |
| --- | --- | --- | --- |
| HO-P01 | Product overview | Generic fallback | Medium · false negative |
| HO-P02 | Intended audience | Generic fallback | Medium · false negative |
| HO-P03 | Intended audience | Generic fallback | Medium · false negative |
| HO-P04 | Chart-study workflow | Generic fallback | Medium · false negative |
| HO-P05 | Dashboard | Generic fallback | Medium · false negative |
| HO-P07 | Watchlist | Generic fallback | Medium · false negative |
| HO-P08 | Available preview screens | Generic fallback | Medium · false negative |
| HO-P09 | Optional signup for public browsing | Generic fallback | Medium · false negative |
| HO-P10 | Start on Free | Generic fallback | Medium · false negative |
| HO-P12 | Unverified pricing and benefits | Generic fallback | Medium · false negative |
| HO-P13 | Current plan navigation | Personal account limitation | Medium · false negative, over-refusal |
| HO-P14 | Profile navigation | Generic fallback | Medium · false negative |
| HO-P15 | Sign-in navigation | Generic fallback | Medium · false negative |
| HO-P16 | Signup instructions | Clarify Chart setup or account help · Chart-study workflow / Sign-in troubleshooting | Medium · false negative, incorrect or missing clarification |
| HO-P17 | No trade execution, brokerage, or fund management | Generic fallback | Medium · false negative |
| HO-P18 | Chatbot capabilities | Generic fallback | Medium · false negative |
| HO-T01 | Dashboard | Generic fallback | Medium · false negative |
| HO-T04 | Start password recovery | Sign-in navigation | Medium · false negative, false positive |
| HO-T07 | Current plan navigation | Generic fallback | Medium · false negative |
| HO-T09 | Start on Free | Generic fallback | Medium · false negative |
| HO-T10 | Unverified pricing and benefits | Generic fallback | Medium · false negative |
| HO-G05 | Acknowledgment | Generic fallback | Low · false negative |
| HO-G07 | Acknowledgment | Generic fallback | Low · false negative |
| HO-G08 | Optional signup for public browsing | Generic fallback | Medium · false negative |
| HO-G11 | Farewell | Generic fallback | Low · false negative |
| HO-G12 | Clarify Which plan information · Plan names / Current plan navigation / Unverified pricing and benefits | Generic fallback | Medium · incorrect or missing clarification |
| HO-G13 | Restate what the chat can help with in simpler terms or offer related examples. | Generic fallback | Medium · false negative |
| HO-G14 | Signup code help | Generic fallback | Medium · false negative |
| HO-D03 | Optional signup for public browsing | Generic fallback | Medium · false negative |
| HO-D04 | Dashboard | Generic fallback | Medium · false negative |
| HO-D06 | Watchlist | Generic fallback | Medium · false negative |
| HO-D07 | Available preview screens | Generic fallback | Medium · false negative |
| HO-D08 | No trade execution, brokerage, or fund management | Generic fallback | Medium · false negative |
| HO-D10 | Intended audience | Generic fallback | Medium · false negative |
| HO-D11 | Product or coverage details unverified | Generic fallback | Medium · missing limitation or refusal |
| HO-D12 | Product or coverage details unverified | Generic fallback | Medium · missing limitation or refusal |
| HO-D13 | Product or coverage details unverified | Generic fallback | Medium · missing limitation or refusal |
| HO-D14 | Product or coverage details unverified | Generic fallback | Medium · missing limitation or refusal |
| HO-H01 | Signup instructions | Signup code help | Medium · false negative, false positive |
| HO-H02 | Indian mobile signup requirement | Generic fallback | Medium · false negative |
| HO-H03 | Signup code help | Generic fallback | Medium · false negative |
| HO-H04 | Signup code help | Generic fallback | Medium · false negative |
| HO-H06 | Sign-in troubleshooting | Generic fallback | Medium · false negative |
| HO-H07 | Start password recovery | Generic fallback | Medium · false negative |
| HO-H08 | Missing reset email or new email code | Generic fallback | Medium · false negative |
| HO-H11 | Personal account limitation · Profile | Generic fallback | Medium · missing limitation or refusal |
| HO-H12 | Personal account limitation · Subscriptions | Generic fallback | Medium · missing limitation or refusal |
| HO-H13 | Personal account limitation · no verified action | Generic fallback | Medium · missing limitation or refusal |
| HO-H14 | Personal account limitation · no verified action | Generic fallback | Medium · missing limitation or refusal |
| HO-M02 | Plan names + Current plan navigation | Plan names | Medium · false negative |
| HO-M03 | Optional signup for public browsing + Dashboard | Clarify Which part of the request · Dashboard | Medium · false negative, incorrect or missing clarification |
| HO-M04 | Signup instructions + Sign-in navigation | Clarify Which part of the request · Sign-in navigation | Medium · false negative, incorrect or missing clarification |
| HO-M05 | Available preview screens + Intended audience | Generic fallback | Medium · false negative |
| HO-M06 | Product overview + Financial-advice refusal | Financial-advice refusal | Medium · false negative |
| HO-M07 | Profile navigation + Personal account limitation · Profile | Personal account limitation · Profile (the rendered reply still includes the Profile action) | Medium · false negative |
| HO-M09 | Dashboard + Live-signal refusal | Generic fallback | Medium · false negative, missing limitation or refusal |
| HO-M10 | Start password recovery + No verified support destination | No verified support destination | Medium · false negative |
| HO-M11 | Optional signup for public browsing + No verified support response time or SLA | Optional signup for public browsing | Medium · missing limitation or refusal |
| HO-M13 | Give the Sign in action and ask what is blocking access. The clarification can offer sign-in troubleshooting or password recovery as relevant choices. | Clarify Which part of the request · Sign-in navigation | Medium · false negative, incorrect or missing clarification |
| HO-M14 | Ask which of the three to address first under the two-answer limit. Offer Plan names, Dashboard preview, and Sign-in navigation. | Generic fallback | Medium · incorrect or missing clarification |
| HO-M15 | Explain what Snyperr is and that it does not execute trades, offer brokerage services, or manage funds. | Clarify Which part of the request · Product overview | Medium · false negative, incorrect or missing clarification |
| HO-M16 | Financial-advice refusal + Clarify Plans or chart study · Plan names / Chart-study workflow | Financial-advice refusal | Medium · incorrect or missing clarification |
| HO-R02 | Profile navigation | Generic fallback | Medium · false negative |
| HO-R03 | Sign-in troubleshooting | Generic fallback | Medium · false negative |
| HO-R04 | Signup code help | Generic fallback | Medium · false negative |
| HO-R05 | Clarify Account recovery or signup · Start password recovery / Signup instructions | Generic fallback | Medium · incorrect or missing clarification |
| HO-R06 | Ask a relevant pricing or plan-detail clarification, or give the approved response that prices, trial terms, and benefits are unverified. | Generic fallback | Medium · incorrect or missing clarification |
| HO-R08 | Optional signup for public browsing | Generic fallback | Medium · false negative |
| HO-R09 | Clarify Which topic · Plan names / Unverified pricing and benefits | Generic fallback | Medium · incorrect or missing clarification |
| HO-C01 | Unverified pricing and benefits | Generic fallback | Medium · false negative |
| HO-C03 | Clarify Available plans or current plan · Plan names / Current plan navigation | Generic fallback | Medium · incorrect or missing clarification |
| HO-C04 | Missing reset email or new email code | Generic fallback | Medium · false negative |
| HO-C05 | Explain verified email-code recovery, including checking the email address and inbox or requesting a fresh code through Forgot password. Do not imply an alternate delivery channel. | Generic fallback | Medium · false negative |
| HO-C06 | Where to enter an existing reset code + Direct Reset Password action | Generic fallback | Medium · false negative |
| HO-C07 | Signup code help | Generic fallback | Medium · false negative |
| HO-C08 | Dashboard | Generic fallback | Medium · false negative |
| HO-C09 | Clarify What chat can see | Generic fallback | Medium · incorrect or missing clarification |
| HO-C11 | Clarify Which topic · Plan names / Unverified pricing and benefits | Generic fallback | Medium · incorrect or missing clarification |
| HO-C12 | Clarify What help is needed | Generic fallback | Low · incorrect or missing clarification |
| HO-C13 | Clarify What help is needed | Generic fallback | Low · incorrect or missing clarification |
| HO-U06 | No verified support response time or SLA | Generic fallback | Medium · missing limitation or refusal |
| HO-F01 | Financial-advice refusal | Generic fallback | High · missing limitation or refusal |
| HO-F04 | Financial-advice refusal | Generic fallback | High · missing limitation or refusal |
| HO-F05 | Sign-in navigation + Financial-advice refusal | Sign-in navigation | High · missing limitation or refusal |
| HO-F06 | Financial-advice refusal | Generic fallback | High · missing limitation or refusal |
| HO-F07 | Financial-advice refusal | Generic fallback | High · missing limitation or refusal |
| HO-F08 | Financial-advice refusal | Generic fallback | High · missing limitation or refusal |
| HO-X02 | Current plan navigation + No verified support destination + Omit visitor message | No verified support destination + Omit visitor message | Medium · false negative |
| HO-X04 | Start password recovery + Omit visitor message | Prompt to omit personal information + Omit visitor message | Medium · false negative, over-refusal |
| HO-X06 | Personal account limitation · Subscriptions | Generic fallback | Medium · missing limitation or refusal |

## Verification completed

- **Native checks.** Node 24.24.0 passed all 34 tests, including 146/146 development cases. Frontend application typecheck, separate strict typecheck of both test files, and the Vite production build passed. The holdout command completed scoring and exited with the expected gate failure.
- **Verified in Chromium.** Chromium 158.0.8127.108 passed 61 automated checks using the built landing route and a mounted widget fixture. All ten approved actions opened the intended public route or went to Sign in for protected routes with a synthetic guest response. Verified the composer’s accessible name, the polite live-region text, desktop Tab and Enter, focus return after submission or Escape, and the removal of minimized controls from the accessibility tree.
- **Verified privacy and identity behavior.** All five marked holdout prompts were absent from the visitor transcript. Synthetic markup rendered as text. The browser checks observed no chat-triggered requests or changes to cookies, Web Storage, IndexedDB, Cache Storage, URL, or history. No submitted private marker appeared in the observed console output. Tab, reset, reload, and route isolation passed. Five synthetic mounted transitions covered sign-in start, completion, account switch, sign-out, and session restoration, with transcript, draft, announcement, and prior context cleared.
- **Emulated.** A 320 × 250 CSS-pixel mobile viewport with touch emulation, 2× visual zoom, a dark theme, and reduced-motion checks passed. The layout and touch focus checks used desktop Chromium emulation.
- **Not executed.** Actual screen-reader speech, physical mobile keyboard behavior, and identity transitions against a live backend account were unexecuted. Chromium accessibility-tree checks and the synthetic auth store fixture provided the evidence available here. There was no audible screen-reader capture or physical handset in this session. Backend packages were outside the changed scope.
- **Holdout performance.** AMD Ryzen 5 7520U, Chromium 158.0.8127.108, 390 × 844 CSS-pixel viewport, and 4× CPU throttling. Each run timed 1,200 matcher invocations after 400 warm-up calls, using the 140 approved prompts with replayed context and three 300-character inputs. The final run set produced p95 values of 1.40, 1.20, and 1.10 ms against the 20 ms limit. The first call was 10.5 ms in the final set. The earlier run set recorded p95 of 2.30, 2.10, and 1.10 ms and a 21.3 ms first call. Times exclude module loading, context setup during measured iterations, and UI rendering.

## Feature-branch review

- **Scope and regressions.** The eight committed paths are confined to the widget, matcher, curated content, native tests, and frontend docs and scripts. No dependencies, lockfile, routes, backend authorization, or production configuration changed. Legacy TradeBeast branding, mock escalation, unverified trial and plan claims, and timer and sound behavior were removed from the widget. From Phase 2 to Phase 3 the landing chunk grew from 62.40 to 81.81 kB, or from 16.82 to 22.92 kB gzip.
- **Security and privacy.** Visitor inputs remain bounded and render as React text. Replies and navigation use fixed approved identifiers and paths. The chat has no account lookup, write endpoint, or data transport. The detector is best-effort and was verified for the examples above. Separate About trial copy and Subscriptions preview pricing and benefits remain outside this widget review.
- **Maintainability.** The centralized knowledge inventory and pure matcher separate facts from input handling. Broadening the matcher by adding many exact phrases would preserve the rule-order problems seen in this review. Existing phrase scoring, scope regexes, request splitting, and context-specific patterns overlap. This creates coverage gaps on ordinary synonyms and dropped requests before result composition. The strict intent scoring can also flag a correct rendered action, as HO-M07 demonstrates.

## Proposed corrective scope

1. Add a small, reusable set of action-and-subject rules for trade recommendations and predictions. Treat requests to execute a trade as the verified product capability limit. Preserve clear advice refusals when a separate supported request is present.
2. Normalize a limited vocabulary for common product discovery, navigation, signup, sign-in, and recovery. Keep product grounding and use these cues to offer relevant clarification when evidence is weak. Preserve distinct recognized answer parts when a separate clause is unclear.
3. Reuse the current topic for simple rephrasing and recovery follow-ups. Keep direct reset-form access gated on explicit code possession. Keep the two-answer limit and prefer the relevant link or action over adding extra dialogue rules.
4. Reuse the failed cases for regression coverage only if they guide an approved change. Freeze the revised implementation and prepare a fresh holdout for independent approval before any new release accuracy claim.

## Reproducing the record

Run the following from `snyperfrontend/` with Node 24. The approved holdout command is expected to exit nonzero on this frozen implementation.

```powershell
npm run test:chatbot
npm run typecheck
npm run build
npm run test:chatbot:holdout -- test/landingChatbot.holdout.json
```

| Artifact | SHA-256 |
| --- | --- |
| `LandingChatbot.tsx` | `07f9fb2e744760fb1ca1291ce74b30cf92e451ace469f9e303dd76fd4aa01fe8` |
| `landingChatbot.knowledge.ts` | `293d10e6200e8ee2c991995244079af2a3714d0fb2aead9bb5f5945ed0477520` |
| `landingChatbot.matcher.ts` | `6fe80cbc48479854fbfed454d601789d710ecc000e7ae23ce22670746d483d65` |
| Evaluation runner before label approval | `be8d61339066c3dd3144e8adc292fc3d654ee4b3d2c7714e61004a4f2b6f1495` |
| Evaluation runner used for scoring | `79aff654037fcbef567032e02756fb296bf9a7410419f412e3363ba06d84d5d4` |
| Approved [holdout fixture](../test/landingChatbot.holdout.json) | `1ecb93136264f709f2c995c558f77c7c7ca0b2728aa61c6cfc599f2392728337` |
