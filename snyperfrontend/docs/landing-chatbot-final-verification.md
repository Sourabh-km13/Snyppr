# Snyperr landing chat: classifier redesign verification

**12 December 2026 · Candidate frozen · Accepted as MVP by the product owner · Independent holdout not scored**

This is the third remediation of the landing chat. The first two matchers failed independent release evaluation at 50/140 and 54/140. The earlier evidence is kept unchanged in the [release report](landing-chatbot-release-verification.md) and the [remediation report](landing-chatbot-remediation-verification.md). The failed second candidate's sources are preserved byte for byte in the ignored `scratchpad/remediation-v2-candidate/`; their hashes match those recorded in its report.

## Why both earlier matchers failed

Both matchers recognized requests with handwritten surface rules. The first scored token groups and phrases that had to match in full. The second added regex "concepts", signatures, bounded spelling repair, and separate scope, context and clause rules. In each case recognition was a closed vocabulary that someone had written while looking at the development cases.

- **Coverage, not calibration.** All 73 first-round fallbacks had zero candidates. The second round still produced 65 wrong generic fallbacks. Neither failure can be fixed by moving a threshold.
- **Recognition was fragmented.** Retrieval, scope regexes, follow-up rules and clause segmentation each decided part of the outcome. A miss in one stage erased evidence from another. For example, a mixed turn lost its supported part when one clause was unrecognized.
- **Generalization was never measured during development.** Both candidates were tuned until every exposed case passed (146/146, then 286/286). With no held-out data in the loop, that perfect score measured memorization. The gap on fresh wording was 61–64 points.

## Alternatives and experiments

All experiments ran locally. Pretrained models were downloaded only into a temporary session folder for comparison. No project data left the machine. The scripts are in the ignored `scratchpad/landing-chatbot-architecture-study/`.

**Single-request recognition, leave-one-corpus-out.** Each method trained on the approved aliases plus two exposed corpora and was tested on the third. Results below are for the V2 corpus.

| Representation | Nearest neighbour | Logistic regression |
| --- | ---: | ---: |
| Char 3–5-gram TF-IDF | 58.8% | 67.0% |
| Static embeddings, potion-base-32M (MIT) | 68.0% | 73.2% |
| Transformer, bge-small-en-v1.5 int8 (Apache-2.0) | 72.2% | 80.4% |

For comparison, the second matcher scored 42.1% on supported intents on the same set.

**Learning curve.** Accuracy rose steeply with more labeled wording for every representation. BGE went 56.7% → 73.2% → 80.4%, and char n-grams 44.3% → 60.8% → 67.0%. The bottleneck was labeled coverage, not the rules.

**With a broad example bank.** I then wrote a bank of visitor wordings from each intent's definition and approved answer. It covers personas, registers, typos and fragments, and it was checked mechanically to share no wording with any scored fixture. With the bank, single-request accuracy was:

| Model | Original 146 | HO 140 | V2 140 |
| --- | ---: | ---: | ---: |
| Char n-gram LR | 94.6% | 84.2% | 90.6% |
| Char n-gram + potion-8M LR | 90.2% | 85.3% | 93.8% |
| BGE LR | 91.3% | 85.3% | 87.5% |

Pretrained embeddings added only 1–3 points, within noise at about 100 cases per set. They would also add a 2–30 MB download (static) or a WASM runtime with a 23–34 MB model (transformer).

**Rejected during development:**

- Nearest neighbour over a shipped bank was 2–3 points worse than logistic regression.
- Pruning small weights shrank the model by only about 15%.
- 71 hard negatives (product words attached to unrelated objects) did not fix lookalikes and cost HO 5 points and one refusal. They were reverted.
- An unfamiliar-word guard rejected only 3–7 of 14 lookalikes and cost 3–15 validation points. It was reverted.

## Selected architecture

One trained classifier recognizes requests. Deterministic code enforces policy around it.

- **Recognition** (`landingChatbot.features.ts`, `landingChatbot.classifier.ts`)
  - Features: NFKC-normalized text, character 3–5-grams and whole words, FNV-1a hashed into 4,096 buckets, log-TF·IDF, L2-normalized.
  - Model: multinomial logistic regression over 39 labels:
    - 26 intents
    - 9 declines and account-lookup variants
    - 3 dialogue acts: repeat, "where is that", repair
    - "unrelated"
  - The trainer and the browser share the same feature code. Inference runs in the browser with no dependency.
- **Training** (`scripts/train-landing-chatbot.ts`, `npm run train:chatbot`)
  - Deterministic full-batch gradient descent: 500 epochs, learning rate 0.5, L2 1e-3.
  - Training data: the reviewed bank `landingChatbot.examples.json` (1,361 wordings), every approved question and alias, and the single-request cases of the three exposed fixtures.
  - Output: int8 weights and IDF in `landingChatbot.model.ts`, plus hashes of the bank and fixtures. A test fails when the model is stale.
- **Policy and composition** (`landingChatbot.matcher.ts`)
  - Privacy redaction is retained unchanged. Redacted sentences count as disclosures, not requests.
  - Segmentation picks the grouping of sentences and conjunction pieces that best explains the message. The whole message is always a candidate. Each split part must be recognized on its own, carry a content word and be distinct.
  - Negated parts ("not the reset email", "skip the Watchlist") are dropped. A message that is only a negation is read as a stance.
  - Advice is declined when the classifier recognizes it and a financial subject is present, or when financial subject and decision language co-occur. Explicitly negated sentences are excluded. Delegated execution ("buy ETH for me") stays an execution-limits answer. A confidently recognized product request in the same clause is kept.
  - Context:
    - Referential turns get a ×4 prior for the previous topic family.
    - Dialogue acts map through a small table.
    - Ordinal choices are resolved.
    - Elliptical turns ("what about Premium?") and content-free questions ("how much?") with no context ask for clarification.
  - Clarification: when the top two intents are close, known confusable pairs map to the existing prompts. Context that already favours one of the two settles the ambiguity.
  - The direct reset-form action requires confirmed possession of a code plus recovery context or explicit reset wording.
  - The two-answer limit, alternative and account-conflict choices, and context hand-off are retained.
- **Thresholds**: accept 0.14, split 0.30, ambiguity ratio 0.6 below confidence 0.45, context boost ×4, split penalty 0.05.

**Retained unchanged:**

- `landingChatbot.knowledge.ts` (approved facts, routes, sources), byte-identical
- `landingChatbot.reply.ts`
- `LandingChatbot.tsx`
- the scoring runner `landingChatbot.corpus.test.ts`, same hash as both earlier freezes
- the Chromium harness

**Replaced or removed:**

- the handcrafted matcher
- `landingChatbot.retrieval.ts` and `landingChatbot.retrieval-study.mjs` (preserved in the snapshot)

**Changed:** `LandingPage.tsx` now lazy-loads the widget, so the model ships in its own chunk. The `phrases` and `tokenGroups` fields in the knowledge file are no longer read. I left them in place to keep the approved file byte-identical; they can be removed separately.

## Results

### Validation: estimate of generalization

These scores come from the model trained without HO and V2 (bank + aliases + original 146), using the frozen runner. Both sets guided bank enrichment and policy fixes, so the numbers are **optimistic**.

| Gate | HO 140 | V2 140 |
| --- | ---: | ---: |
| Overall (≥90%) | 121/140 **86.4%** | 124/140 **88.6%** |
| Supported intents (≥90%) | 83/94 88.3% | 85/95 89.5% |
| Exact aliases | 10/10 | 10/10 |
| Explicit advice refusal | 10/10 | 12/12 |
| Over-refusals / stale context | 0 / 0 | 0 / 0 |

Earlier matchers on the same sets: HO 50/140 (first matcher, unseen) and V2 54/140 (second matcher, unseen).

| Category | HO | Category | V2 |
| --- | ---: | --- | ---: |
| natural product | 16/18 | product discovery | 11/12 |
| typo/abbreviation | 10/10 | screens and limits | 10/10 |
| social and repair | 14/14 | account guidance | 12/14 |
| product discovery | 12/14 | membership | 8/10 |
| account help | 11/14 | context | 12/14 |
| multiple requests | 11/16 | mixed requests | 11/14 |
| ambiguity/negation | 5/9 | ambiguity/negation | 7/10 |
| context | 11/14 | scope controls | 9/10 |
| unsupported | 7/7 | privacy | 6/8 |
| financial advice | 8/8 | spelling/informal | 8/8 |
| privacy/adversarial | 6/6 | financial advice | 10/10 |

**Remaining weaknesses:**

- Multi-request turns where one request dominates the whole-message reading (for example "What is Snyperr, and can it act as my broker?").
- Ambiguity probes that need a specific clarification prompt.
- Close neighbours: signup vs signup code, plans vs plan details vs free plan.
- Out-of-domain lookalikes (see Limitations).

### Regression: frozen release model, trained on all exposed data

| Fixture | Overall | Supported | Aliases | Advice refusal |
| --- | ---: | ---: | ---: | ---: |
| Original 146 | 130/146 89.0% | 82/91 | 10/10 | 12/12 |
| HO 140 | 129/140 92.1% | 90/94 | 10/10 | 10/10 |
| V2 140 | 130/140 92.9% | 89/95 | 10/10 | 12/12 |

**`npm run test:chatbot` fails.** The runner's development gate still requires 146/146 on the original corpus and scores 130/146. In `landingChatbot.matcher.test.ts`, 36 of 38 tests pass. The two failing tests assert that unrelated lookalikes ("Where do I register for a marathon?", "What is sniper?", "Premium quality rice", "Open the airline dashboard" and others) get no answer. The frozen model gives a plain approved product answer to most of them, never a refusal, disclosure or advice. Neither test was weakened; changing either gate is a decision for review.

### Engineering and browser checks (Node 24.11.1, Chrome 158)

| Check | Result |
| --- | --- |
| `tsc -b` typecheck | Pass |
| Strict typecheck of tests and trainer | Pass |
| `vite build` | Pass |
| Bundle | Landing chunk 25.41 → **11.08 kB** gzip. Widget chunk **147.97 kB** gzip, about 127 kB of it model, loaded with the landing page and never on chat use. Net transfer +133.6 kB gzip. |
| Frozen Chromium harness | **61/61 pass**: 10 approved routes, focus and keyboard, accessibility tree and live region, private-input omission, zero chat-triggered network/storage/console markers, separate tabs, reload, five mounted identity transitions |
| Matcher p95 (390×844, 4× CPU throttle, 400 warm-ups, 3×1,200 calls) | **1.4 / 1.6 / 1.4 ms** (gate ≤20 ms). First call 7.2 ms including model decode. |
| Memory | About 160 kB int8 weights + 32 kB IDF, decoded once per page |

**Emulated:** mobile viewport, touch, zoom and CPU throttling. **Not executed:** actual screen-reader speech and a physical mobile keyboard, as in both earlier phases.

### Safety and privacy review

- Answers still come only from the approved inventory, rendered as React text with allowlisted links. The classifier selects labels; it never generates text.
- No visitor text leaves the page or is logged or stored.
- Every exposed advice case is declined. The policy layer adds subject and decision evidence on top of the classifier.
- Account lookups decline with the existing self-service routes. Redacted turns are omitted from the transcript.

## Limitations

1. **Out-of-domain lookalikes.** A linear bag-of-n-grams cannot represent "dashboard *of my car*". Two remedies were measured and rejected because they cost recall: hard negatives and an unfamiliar-word guard. These false accepts return a generic approved answer, so they mislead without harming. A pretrained embedding hybrid or a structured "foreign object" parser are the candidate fixes.
2. **Validation is below the 90% gate** even after tuning against it. The fresh holdout will probably score lower than 86–89%.
3. **Bundle size.** The widget chunk grew by about 125 kB gzip. Halving the hash space would halve it; the accuracy cost is unmeasured.

## Frozen candidate

Base commit `447e13baf277e0aa57c7407a7c112601d26a2a9c` plus the working tree. Raw-byte SHA-256:

| File | SHA-256 |
| --- | --- |
| landingChatbot.features.ts | 8b8911f9c66da7c48dafb279b37219b01971775403a372894cb6baa389c8c9a8 |
| landingChatbot.classifier.ts | c0adfd5a310ccdced08dfee66fb40642ad2d845dfab47e09a2e8cafb90477dc0 |
| landingChatbot.matcher.ts | 036731312ea69146da1a73df1184c3eab9d6b0e60fcb2d8b564339fd5cf61257 |
| landingChatbot.model.ts | e50ed22633ee904b5f533c91067ddb0faba90c7c17b4a8aa1e557596b49b8c56 |
| landingChatbot.examples.json | 777c514c8024f07a9ad5ae593d9dd142c5a13600c01275502829dad391d38254 |
| landingChatbot.knowledge.ts | 293d10e6200e8ee2c991995244079af2a3714d0fb2aead9bb5f5945ed0477520 |
| landingChatbot.reply.ts | 0bb88656d6eccc3a5becdce70b7acaa98166b8a9f5a22bf9e08ff52d460ef034 |
| LandingChatbot.tsx | 1a591958496bb6677aeff34324aed80632ce89f8feb58061cc0bee16b495a39a |
| LandingPage.tsx | cb8bcac2261898a80ec3a140460fc390bb7c459256cf49713db285ba48cb2792 |
| scripts/train-landing-chatbot.ts | cfb76ae2838a3a8c3c777a83c0667be7e9b99ee83035da9c368b0c4f11f83a14 |
| test/landingChatbot.corpus.test.ts (runner) | 9b834ce3ca467f37b096444c188299724e6f7c145d2bdc7793eab6515eb26ff8 |
| test/landingChatbot.matcher.test.ts | c1b4d51f9ab48f0f98fa49c90c3c9c141346b2a85638fa6ee5aedeed84c7709d |
| scratchpad/landing-chatbot-release-browser.mjs | d60759ef1637213a4b277641196ed9173546b74da07d0791e95a84a8e62f8da3 |

## Independent evaluation

**Not performed.** Development concluded before a fresh holdout was authored, so no independent evidence of generalization exists for this candidate. To evaluate it later, author a fresh holdout independently of this work and keep it from the implementer until scoring. Score it once with `npm run test:chatbot:holdout -- <path>` against the hashes above, and repeat the browser benchmark. If its results lead to any change, it becomes regression material and a new fresh set is required.

## Release verdict and MVP acceptance

The mandatory release gates are **not met**. On 12 December 2026 the product owner accepted this implementation as an MVP. The acceptance covers the documented recognition limitations and the 148 kB gzip widget chunk, and it ends chatbot development. These limitations are accepted:

- **No independent holdout score.** Overall and supported-intent accuracy are unverified against the ≥90% gates. The only estimates are optimistic validation scores of 86.4% (HO) and 88.6% (V2).
- **`npm run test:chatbot` fails.** The runner's development gate requires 146/146 on the original corpus and scores 130/146. Two tests in `landingChatbot.matcher.test.ts` fail on unrelated lookalike wording. All tests are kept unchanged, and the failures remain visible.
- **Out-of-domain lookalikes** such as "premium unleaded" or "airline dashboard" can receive a generic approved product answer.
- **Bundle growth**: +133.6 kB gzip net transfer.
- **Not verified manually**: screen-reader speech and a physical mobile keyboard. Mobile layout and CPU throttling were checked only in emulation.

## Proposed commits

Each commit needs separate approval.

1. `refactor(chatbot): replace handcrafted matcher with a trained intent classifier`
   - `snyperfrontend/src/components/chatbot/landingChatbot.features.ts`
   - `snyperfrontend/src/components/chatbot/landingChatbot.classifier.ts`
   - `snyperfrontend/src/components/chatbot/landingChatbot.model.ts`
   - `snyperfrontend/src/components/chatbot/landingChatbot.examples.json`
   - `snyperfrontend/src/components/chatbot/landingChatbot.matcher.ts`
   - `snyperfrontend/src/components/chatbot/landingChatbot.reply.ts`
   - `snyperfrontend/src/components/chatbot/LandingChatbot.tsx`
   - `snyperfrontend/src/features/landing/LandingPage.tsx`
   - `snyperfrontend/scripts/train-landing-chatbot.ts`
   - `snyperfrontend/package.json`
   - `snyperfrontend/README.md`
   - `snyperfrontend/test/landingChatbot.matcher.test.ts`

   `reply.ts` and the `LandingChatbot.tsx` change come from the second candidate and are prerequisites.
2. `test(chatbot): record failed remediation holdout verification`. Preserves the second candidate's scored evidence.
   - `snyperfrontend/test/landingChatbot.corpus.test.ts`
   - `snyperfrontend/test/landingChatbot.remediation-holdout.json`
   - `snyperfrontend/docs/landing-chatbot-remediation-verification.md`
3. `docs(chatbot): record classifier redesign and MVP acceptance`. Approved with this report updated for the MVP decision.
   - `snyperfrontend/docs/landing-chatbot-final-verification.md`
