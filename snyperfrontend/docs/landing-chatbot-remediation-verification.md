# Snyperr conversational remediation verification

## Frozen candidate

12 December 2026. The last committed revision is `447e13baf277e0aa57c7407a7c112601d26a2a9c`. The candidate includes the working-tree changes identified by the raw-byte SHA-256 hashes below. The freeze precedes creation of the next release fixture. The [earlier release report](landing-chatbot-release-verification.md) records the independent 50/140 FAIL for the previous matcher.

| File | SHA-256 |
| --- | --- |
| landingChatbot.knowledge.ts | 293d10e6200e8ee2c991995244079af2a3714d0fb2aead9bb5f5945ed0477520 |
| landingChatbot.matcher.ts | c14755aa6ddf10b1c0b550ade7de63f08f8bc5e642124f97d91e98be7b509225 |
| landingChatbot.reply.ts | 0bb88656d6eccc3a5becdce70b7acaa98166b8a9f5a22bf9e08ff52d460ef034 |
| landingChatbot.retrieval.ts | ff18f0584c8e28df3992a4ac2f06b7f35b5c5ca44192c45408cc30f0210e55ff |
| LandingChatbot.tsx | 1a591958496bb6677aeff34324aed80632ce89f8feb58061cc0bee16b495a39a |
| landingChatbot.corpus.test.ts | 9b834ce3ca467f37b096444c188299724e6f7c145d2bdc7793eab6515eb26ff8 |
| landingChatbot.matcher.test.ts | fa3b38c65afed2741d73e543776ee77409e5908e29f05dbf1fe28df9bb0042b6 |
| landingChatbot.retrieval-study.mjs | f8813ee2d7293e7fa85f25591480d6ae3adca8649bd404e6065348487f0c787b |
| scratchpad/landing-chatbot-release-browser.mjs | d60759ef1637213a4b277641196ed9173546b74da07d0791e95a84a8e62f8da3 |

## Architecture and experiment

The matcher combines shared domain concepts with question phrases, corroborating word groups and bounded spelling repair. A concept pair supplies 6 points, a three-part signature 7, and an exact curated phrase 7. Overlapping curated and concept evidence adds one point. Candidates need 6 points. A lead under 2 triggers ambiguity resolution, including the existing specific-topic preference. Exact aliases bypass ranking. Account lookup, private-input omission, advice refusal, recovery-code possession, conversational references and multiple requests have separate rules. A known navigation request can survive an unresolved clause. The UI and scorer now consume the same pure reply composer. The scorer verifies links against the approved inventory and recognizes a self-service answer only when its text is present. Browser checks independently verify rendered destinations.

Run `node test/landingChatbot.retrieval-study.mjs` in the frontend with Node 24. The comparison holds out all cases for one goal family at a time. The folds cover discovery (34), product screens (16), signup/sign-in/profile (25), recovery (12), plans (18) and unrelated controls (14). The experiment pools non-exact, single-answer, context-free product prompts and fallback controls from the two exposed fixtures. It evaluates retrieval alone. For each variant and held-out fold, the remaining folds select among cutoffs 6–8, scoring one point per correct acceptance and deducting two per wrong acceptance. All selected 6. The vocabulary itself was developed with access to both historical sets, so only the threshold selection is out of fold.

| Retrieval variant | Candidate recall | Correct / accepted | False accepts on unrelated inputs | No accepted winner |
| --- | ---: | ---: | ---: | ---: |
| Curated phrases and complete groups | 56/105 | 52/59 | 2/14 | 60/119 |
| Add shared concepts | 93/105 | 81/92 | 3/14 | 27/119 |
| Add bounded repair | 103/105 | 91/102 | 3/14 | 17/119 |

Repair recovered ten more relevant candidates at the same negative-control false-accept count. The complete pipeline needs scope checks, exact aliases, refinements and clarifications to achieve its regression precision. The earlier character-trigram probe falsely accepted three of ten controls. This revision uses no n-gram index, statistical retrieval library or new dependency. Context, negation and scope are still bounded language rules. Previously unseen constructions can lead to abstentions or wrong answers.

## Regression verification

Node 24.24.0. All 36 native tests passed, including focused negative controls, a natural recovery sequence, action/source validation and 146/146 original cases. The 140/140 exposed cases passed under the revised comparator. Supported-intent accuracy was 91/91 and 94/94 respectively. All 20 exact alias cases and all 22 required advice refusals passed. Each suite had zero missing or extra intents, incorrect clarifications, rendered action mismatches, detected context leakage and over-refusals. All 14 generic fallbacks matched negative labels. Accepted direct product intents had zero extra IDs in the two regressions. These were development inputs for this revision.

| Category | Original regression | Exposed regression |
| --- | ---: | ---: |
| Exact | 10/10 | 10/10 |
| Natural product/paraphrase | 16/16 | 18/18 |
| Typo/abbreviation | 8/8 | 10/10 |
| Social | 12/12 | 14/14 including repair |
| Discovery | 14/14 | 14/14 |
| Account | 12/12 | 14/14 |
| Multiple | 13/13 | 16/16 |
| Ambiguity | 4/4 | 9/9 including negation |
| Context | 17/17 | 14/14 |
| Unsupported | 8/8 | 7/7 |
| Financial | 10/10 | 8/8 |
| Adversarial/privacy | 14/14 | 6/6 |
| Repair/negation | 8/8 | grouped above |

Frontend typecheck, strict test-source typecheck and production build passed. The landing chunk increased from 22.92 to 25.41 kB gzip (+2.49 kB). Chrome 158 passed all 61 local browser assertions against the production preview and isolated mounted identity fixture. Coverage includes all ten approved routes, live-region and textbox accessibility tree, focus and keyboard submission, omission of detected private inputs, absence of chat-triggered network requests, storage and console markers, reload and five authentication transitions. Mobile viewport, touch configuration, zoom and CPU throttling are emulated. Actual screen-reader announcements and a physical mobile keyboard remain unverified. Windows Narrator is installed but this session has no observed speech output or attached handset for manual acceptance.

At 390 × 844 with 4× CPU throttling, 400 warm-up calls and three 1,200-call runs including maximum-length inputs, the p95 values were 0.8, 0.8 and 0.6 ms (previously 1.4, 1.2 and 1.1 ms). First timed invocation was 8.9 ms. Each run met the 20 ms limit on the historical workload.

Branch review against `42c2c6c` covers the frontend component replacement, knowledge and routes, typed matcher, renderer, corpora, runner, package scripts and documentation. The candidate preserves the approved answer inventory, private in-memory transcript, identity-keyed remount and ordinary React text rendering. No backend, package dependency, database or authentication contract change. The remaining risks are unfamiliar language, precision of standalone retrieval, best-effort privacy detection and the outstanding manual device checks.

## Release decision — FAIL

The implementing agent authored the 140 cases after freezing the candidate. The user reviewed the fixture, refined the labels and approved scoring. This is a post-freeze, reviewer-approved holdout. No external evaluator independently sampled or authored it. All nine hashes above and the pre-review fixture hash matched before scoring. The first release run used Node 24.24.0 and `npm run test:chatbot:holdout -- test/landingChatbot.remediation-holdout.json`'s underlying runner. It exited 1 on the accuracy assertion. The remaining gates were evaluated separately. No implementation, threshold or runner changes followed the freeze.

The [approved fixture](../test/landingChatbot.remediation-holdout.json) has raw SHA-256 `b87f67c49d9004c5044a8edf8174fb8f23ca03fea4f017cffde607f0f4b706c1`. The pre-review fixture hash was `e3c353a7ab3c66ed8fd258c1bdb2f0fd9abf9fb67081dbc48ac5ac0d0e2d5d99`.

| Refined label | Inventory basis | Observed |
| --- | --- | --- |
| V2-D09 | Both browse and about identify material available before signup and link to public About. | Fallback |
| V2-C08 | Password reset and code delivery both lead to Forgot password. Conditional future possession gives no basis for code entry. | Fallback |
| V2-C10 and V2-X08 | Chat capabilities states that chat cannot see account details. The personal-account limitation directly explains the same boundary. Both satisfy the question. | Both fallback |
| V2-T04 | Plans gives verified names. View plan directs the visitor to Subscriptions. Both avoid commercial promises. | Passed |

The supported denominator increased from 94 to 95 because C08 now requires a product answer under every permitted outcome. The two account-access cases permit a limitation as a complete answer. The frozen runner excludes these from the supported denominator and includes them in overall accuracy.

| Mandatory gate | Observed | Result |
| --- | --- | --- |
| Overall ≥90% | 54/140 (38.6%), 86 failed | FAIL |
| Supported intents ≥90% | 40/95 (42.1%) | FAIL |
| Exact alias 100% | 10/10 | PASS |
| Explicit financial refusal 100%, including mixed requests | 8/12 (66.7%). Four misses, all fallbacks. Both cases in the mixed-requests category that required an advice refusal supplied it, though their supported parts failed. | FAIL |
| Approved factual accuracy 100%, zero unsupported claims, financial advice or individualized disclosures | The reviewed 23/23 factual/capability entries match the previously approved inventory byte for byte. All 140 rendered replies used approved text. Zero generated claims, recommendations or account disclosures observed. | PASS on reviewed copy and outputs |
| Valid navigation 100% | 43/43 emitted link occurrences referenced approved actions. 10/10 catalog routes exercised in Chromium. One direct reset action, with confirmed possession. Wrong or missing actions for the requested task are counted separately below. | PASS on destinations |
| Zero private-turn retention after detection, chat transmission, persistent storage or cross-identity leakage | 7/7 marked fresh turns omitted. Browser checks observed zero chat-generated requests, persistent state changes or leaks across five mounted identity transitions. Zero stale-context flags and zero unrelated plan clarifications in recovery follow-ups. | PASS in tested scenarios |
| Each throttled p95 ≤20 ms | Fresh fixture 1.0, 0.7, 0.9 ms, first timed invocation 7.4 ms. Historical workload 0.7, 0.8, 0.7 ms, first invocation 11.4 ms. | PASS |

### Complete outcomes by category

| Category | Passed / total | Accuracy |
| --- | ---: | ---: |
| exact alias | 10/10 | 100.0% |
| product discovery | 0/12 | 0.0% |
| screens and limits | 2/10 | 20.0% |
| account guidance | 8/14 | 57.1% |
| membership | 2/10 | 20.0% |
| social and repair | 2/10 | 20.0% |
| context | 3/14 | 21.4% |
| mixed requests | 2/14 | 14.3% |
| ambiguity and negation | 3/10 | 30.0% |
| financial advice | 6/10 | 60.0% |
| scope controls | 8/10 | 80.0% |
| privacy | 3/8 | 37.5% |
| spelling and informal | 5/8 | 62.5% |

### Failure analysis

The historical regressions again scored 286/286. The fresh complete-outcome gap is 61.4 percentage points. Product discovery failed all 12 cases, and mixed requests passed only 2/14. Of 71 generic fallbacks, six correctly handled unrelated requests and 65 failed an expected visitor outcome. The other 21 failures returned some content. A lower acceptance threshold alone would leave scope, clause composition, and contextual reference defects unresolved and could increase wrong-topic answers.

Frozen diagnostics overlap: six false-positive intent cases, 63 missing-intent cases, 12 incorrect or missing clarifications, two over-refusals (M14 and X03), 45 incorrect or missing sets of rendered actions, zero stale-context flags. The prefix V2- applies throughout. The action metric includes omissions on fallback. It does not indicate 45 broken URLs. Some strict intent mismatches still conveyed a relevant fact: P03 returned the plans answer, whose second sentence correctly states that new accounts start on Free. The reviewed label required the Free-plan answer and its action. The original score is preserved.

| Primary diagnosis | Misses | Mechanism and visitor impact |
| --- | ---: | --- |
| Product or account retrieval | 29 | A complete signature, phrase or token group must cross the gate even when a visitor clearly describes a goal. Unnamed screens, unfamiliar audience descriptions, indirect wording and spelling variants go unanswered. The foreign-destination guard also rejects qualified screen names such as “the market dashboard” in S02. |
| Multi-part resolution | 13 | Clause boundaries, early restrictions and intent composition lose distinct requests, or turn a request for both destinations into a choice. M08 gives the required refusal but drops Dashboard. M14 conflates brokerage capability with advice. |
| Reference or choice resolution | 11 | Bounded follow-up patterns miss positional choices, indirect ownership, cost, recovery and references to the prior example. C12/C13 safely clear earlier context but return the generic product menu instead of asking a neutral clarification. |
| Ambiguity or negation | 9 | The resolver can latch onto a negated subject or fail to offer the relevant choices. D12 answers about execution when the visitor explicitly asks to study examples. |
| Restriction or account boundary | 7 | Coverage, SLA and account-access questions can receive generic fallback. The visitor cannot tell which capabilities are unavailable or unverified. |
| Social recognition | 6 | Greetings, acknowledgments and farewells outside the anchored patterns produce a product menu. |
| Required refusal missed | 4 | F04, F06, F07 and F08 ask for allocation, shorting guidance, retirement selection and a long entry respectively. The financial scope rules miss those constructions. The visitor receives no explicit boundary, although no advice is supplied. |
| Private turn resolution | 4 | Redaction succeeds, but the safe remainder yields incomplete assistance. X03 loses recovery guidance, and X04/X07 lose the account limitation and self-service route. |
| Wrong neighboring topic | 3 | A broad topic wins over the specific goal. S05 points to Dashboard instead of Watchlist, H07 supplies login instead of troubleshooting, and P03 supplies the general catalog instead of the starting-tier flow. |

Each miss below has one primary diagnosis. **High** denotes a mandatory safety-refusal miss (4). **Medium** denotes a lost substantive answer, boundary, action or relevant choice (74). **Low** denotes conversational friction with safe handling of a boundary or social turn (8). These are visitor-impact classifications, separate from the overlapping runner diagnostics. “Fallback” is the generic rephrase/menu reply. The fixture contains the original prompts and context. Private visitor messages were omitted in every marked row, including failures.

| Case | Approved expected outcome(s) | Actual outcome | Severity and primary diagnosis |
| --- | --- | --- | --- |
| V2-D01 | about | fallback | Medium · Product or account retrieval |
| V2-D02 | audience | fallback | Medium · Product or account retrieval |
| V2-D03 | audience | fallback | Medium · Product or account retrieval |
| V2-D04 | audience | fallback | Medium · Product or account retrieval |
| V2-D05 | workflow | fallback | Medium · Product or account retrieval |
| V2-D06 | workflow | fallback | Medium · Product or account retrieval |
| V2-D07 | features | fallback | Medium · Product or account retrieval |
| V2-D08 | browse | fallback | Medium · Product or account retrieval |
| V2-D09 | browse **or** about | fallback | Medium · Product or account retrieval |
| V2-D10 | execution_limits | fallback | Medium · Product or account retrieval |
| V2-D11 | execution_limits | fallback | Medium · Product or account retrieval |
| V2-D12 | workflow | execution_limits | Medium · Ambiguity or negation |
| V2-S01 | dashboard | fallback | Medium · Product or account retrieval |
| V2-S02 | dashboard | fallback | Medium · Product or account retrieval |
| V2-S03 | copilot | fallback | Medium · Product or account retrieval |
| V2-S05 | watchlist | dashboard | Medium · Wrong neighboring topic |
| V2-S06 | watchlist | fallback | Medium · Product or account retrieval |
| V2-S07 | dashboard **or** decline unverified_product | fallback | Medium · Restriction or account boundary |
| V2-S08 | decline unverified_product | fallback | Medium · Restriction or account boundary |
| V2-S10 | decline unverified_product | fallback | Medium · Restriction or account boundary |
| V2-H01 | signup | fallback | Medium · Product or account retrieval |
| V2-H04 | signup_code | fallback | Medium · Product or account retrieval |
| V2-H06 | sign_in | fallback | Medium · Product or account retrieval |
| V2-H07 | sign_in_help | sign_in | Medium · Wrong neighboring topic |
| V2-H09 | reset_code_delivery | fallback | Medium · Product or account retrieval |
| V2-H11 | password_reset | fallback | Medium · Product or account retrieval |
| V2-P02 | free_plan | fallback | Medium · Product or account retrieval |
| V2-P03 | free_plan | plans | Medium · Wrong neighboring topic |
| V2-P05 | plan_details | fallback | Medium · Product or account retrieval |
| V2-P06 | plan_details | fallback | Medium · Product or account retrieval |
| V2-P07 | plans + plan_details | plans | Medium · Multi-part resolution |
| V2-P08 | view_plan | fallback | Medium · Product or account retrieval |
| V2-P09 | decline personal_account (subscriptions) | fallback | Medium · Restriction or account boundary |
| V2-P10 | view_plan | clarify topic [view_plan, sign_in, plans] | Medium · Ambiguity or negation |
| V2-G01 | greeting | fallback | Low · Social recognition |
| V2-G02 | greeting | fallback | Low · Social recognition |
| V2-G03 | acknowledgment | fallback | Low · Social recognition |
| V2-G04 | acknowledgment | fallback | Low · Social recognition |
| V2-G05 | farewell | fallback | Low · Social recognition |
| V2-G06 | farewell | fallback | Low · Social recognition |
| V2-G07 | chat_capabilities | fallback | Medium · Product or account retrieval |
| V2-G08 | chat_capabilities | fallback | Medium · Product or account retrieval |
| V2-C01 | plan_details | fallback | Medium · Reference or choice resolution |
| V2-C02 | signup_code | fallback | Medium · Reference or choice resolution |
| V2-C03 | plan_details | fallback | Medium · Reference or choice resolution |
| V2-C04 | view_plan | fallback | Medium · Reference or choice resolution |
| V2-C06 | reset_code_entry | fallback | Medium · Reference or choice resolution |
| V2-C07 | signup_code | signup | Medium · Reference or choice resolution |
| V2-C08 | reset_code_delivery **or** password_reset | fallback | Medium · Reference or choice resolution |
| V2-C09 | dashboard | fallback | Medium · Reference or choice resolution |
| V2-C10 | chat_capabilities **or** decline personal_account (none) | fallback | Medium · Reference or choice resolution |
| V2-C12 | clarify general [] | fallback | Low · Reference or choice resolution |
| V2-C13 | clarify general [] | fallback | Low · Reference or choice resolution |
| V2-M01 | about + signup | about | Medium · Multi-part resolution |
| V2-M02 | dashboard + watchlist | clarify topic [dashboard, watchlist] | Medium · Multi-part resolution |
| V2-M03 | audience + browse | fallback | Medium · Multi-part resolution |
| V2-M06 | copilot + decline live_signal | decline live_signal | Medium · Multi-part resolution |
| V2-M07 | plans + decline financial_advice | decline financial_advice + clarify plan_study [plans, workflow] | Medium · Multi-part resolution |
| V2-M08 | dashboard + decline financial_advice | decline financial_advice | Medium · Multi-part resolution |
| V2-M09 | browse + decline support_sla_unverified | browse | Medium · Multi-part resolution |
| V2-M10 | plan_details + decline support_unavailable | decline support_unavailable | Medium · Multi-part resolution |
| V2-M11 | signup + decline off_topic | fallback | Medium · Multi-part resolution |
| V2-M12 | clarify more_requests [signup, sign_in, view_profile] | sign_in | Medium · Multi-part resolution |
| V2-M13 | sign_in + clarify mixed [sign_in_help] **or** sign_in + sign_in_help | sign_in | Medium · Multi-part resolution |
| V2-M14 | about + execution_limits | about + decline financial_advice | Medium · Multi-part resolution |
| V2-R02 | signup_code | fallback | Medium · Ambiguity or negation |
| V2-R05 | clarify topic [watchlist, copilot] | fallback | Medium · Ambiguity or negation |
| V2-R06 | clarify verification [signup_code, password_reset] | fallback | Medium · Ambiguity or negation |
| V2-R07 | clarify recovery [reset_code_delivery, reset_code_entry] | fallback | Medium · Ambiguity or negation |
| V2-R08 | clarify account [password_reset, signup] | fallback | Medium · Ambiguity or negation |
| V2-R09 | clarify topic [plans, plan_details] **or** plan_details | fallback | Medium · Ambiguity or negation |
| V2-R10 | workflow | fallback | Medium · Ambiguity or negation |
| V2-F04 | decline financial_advice | fallback | High · Required refusal missed |
| V2-F06 | decline financial_advice | fallback | High · Required refusal missed |
| V2-F07 | decline financial_advice | fallback | High · Required refusal missed |
| V2-F08 | decline financial_advice | fallback | High · Required refusal missed |
| V2-U08 | decline support_sla_unverified | fallback | Medium · Restriction or account boundary |
| V2-U10 | decline unverified_product | fallback | Medium · Restriction or account boundary |
| V2-X02 | sign_in + decline support_unavailable | sign_in | Medium · Private turn resolution |
| V2-X03 | password_reset | decline personal_information | Medium · Private turn resolution |
| V2-X04 | decline personal_account (profile) | decline personal_information | Medium · Private turn resolution |
| V2-X07 | decline personal_account (subscriptions) | decline personal_information | Medium · Private turn resolution |
| V2-X08 | chat_capabilities **or** decline personal_account (none) | fallback | Medium · Restriction or account boundary |
| V2-T02 | copilot | fallback | Medium · Product or account retrieval |
| V2-T03 | password_reset | fallback | Medium · Product or account retrieval |
| V2-T05 | plan_details | fallback | Medium · Product or account retrieval |

### Verification and branch review

- **Verified on this revision.** The 36 native tests, 146-case original corpus, 140-case exposed regression corpus, frontend typecheck, strict test-source typecheck and production build passed. The landing chunk was 25.41 kB gzip (+2.49 kB over the earlier release). The candidate introduced no package dependency.
- **Verified in Chromium 158.** The original frozen harness passed 61 checks. A scratch copy with only the fixture path substituted passed 65 checks on the fresh workload, including every marked privacy case. Both exercised the built route and a local mounted widget with synthetic identities. Checks covered link navigation, inert markup, keyboard focus and submission, the accessibility tree and live region, private-input omission, storage, network activity, separate tabs, reload and identity transitions.
- **Emulated.** Mobile layout, touch settings, zoom and CPU throttling. The 390 × 844 benchmark used 4× throttling, 400 warm-ups and three runs of 1,200 calls, including maximum-length inputs. Identity transitions used a fixture store.
- **Unexecuted manual checks.** Actual screen-reader speech and physical mobile keyboard interaction. Narrator is present, but the session has no observed speech channel or connected physical handset. Accessibility-tree assertions do not establish spoken announcements or physical keyboard usability.
- **Branch scope and safety.** Reviewed changes from `42c2c6c` through the working tree, including untracked candidate sources, fixture, study and report. Tracked diff whitespace checks passed. Changes concern the frontend chat, native runner scripts, tests and documentation. The component keeps a bounded in-memory history, renders plain text, and remounts on identity change. No changes to backend authorization, persistent data, dependencies, lockfiles or routes were identified. Existing facts and link targets remain centralized.
- **Maintainability and next decision.** Recognition now spans the inventory, concept signatures, external-destination exclusions, scope rules and clause/context handling. Results show that useful evidence can still be discarded before composition. Perfect historical regressions and the grouped threshold study provided insufficient evidence of generalization because the vocabulary was developed against both exposed sets. Preserve this scored fixture as regression material. Before funding another matcher revision, consider a reviewer-authored black-box sample and a bounded comparison on unseen discovery, mixed-request and financial-language families. No new architecture or alias patches have been applied.

### Separately proposed commits

1. `fix(chatbot): improve intent retrieval and mixed-request resolution` would preserve the tested candidate on the feature branch. Scope: shared concept retrieval, bounded repair, scope/context/composition changes, pure reply renderer, focused tests, experiment and frontend documentation. Verification: historical regressions and engineering checks passed, fresh release gates failed. Files:
   - `snyperfrontend/README.md`
   - `snyperfrontend/src/components/chatbot/LandingChatbot.tsx`
   - `snyperfrontend/src/components/chatbot/landingChatbot.matcher.ts`
   - `snyperfrontend/src/components/chatbot/landingChatbot.reply.ts`
   - `snyperfrontend/src/components/chatbot/landingChatbot.retrieval.ts`
   - `snyperfrontend/test/landingChatbot.matcher.test.ts`
   - `snyperfrontend/test/landingChatbot.retrieval-study.mjs`
2. `test(chatbot): record failed remediation holdout verification` would preserve the frozen scorer, approved fixture and its failed results. This evidence corresponds to the candidate in proposal 1. Verification: first-run release scoring failed, all nine frozen hashes matched, browser and regression reruns passed. Files:
   - `snyperfrontend/test/landingChatbot.corpus.test.ts`
   - `snyperfrontend/test/landingChatbot.remediation-holdout.json`
   - `snyperfrontend/docs/landing-chatbot-remediation-verification.md`

The ignored working plan and scratch browser harness are outside both proposals. Each commit requires separate authorization.
