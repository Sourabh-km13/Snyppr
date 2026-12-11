# Working on Snyper

These instructions apply across the repository. Start with the root README for setup. For work under `snyper backend/`, also follow its `AGENTS.md`. Use `snyper backend/docs/AUTH.md` for authentication, session, role, and entitlement decisions.

Read the relevant project and package documentation before implementing changes. If documentation and implementation conflict, identify the discrepancy rather than silently choosing one.

## Engineering principles

- Follow existing architecture, naming conventions, module boundaries, and implementation patterns. Inspect existing implementations before introducing new ones.
- Prefer reusing existing utilities, services, components, and abstractions over creating parallel implementations.
- Keep changes focused on the requested behavior. Avoid unrelated refactoring, speculative abstractions, and premature optimization.
- Explain the need and get human approval before adding runtime dependencies, adopting frameworks, changing the architecture, or breaking a contract. Document routine development-tooling changes in the handoff.
- Resolve minor implementation details using established repository conventions. Escalate ambiguous requirements and consequential product, security, or architectural decisions before implementation.
- Update affected documentation alongside changes to behavior, architecture, configuration, or contracts.

## Coordinating changes

- Check `git status --short` before editing. Preserve other contributors' edits. When work overlaps, coordinate on the affected files and merge order.
- Do not revert, overwrite, or delete unfamiliar changes. Do not use destructive Git operations without explicit approval.
- For an API change, trace the backend route to its callers in `snyperfrontend/src/`. Update response types, client handling, relevant tests, and contract documentation together. If the changes ship separately, keep the API compatible until callers have migrated.
- Before generating a Drizzle migration, check for other pending schema changes and agree on their order if they overlap. Preserve committed migrations. Review and commit new SQL, snapshots, and journal changes together.
- Before modifying shared interfaces, utilities, database schemas, or authentication infrastructure, identify affected consumers and potential conflicts with concurrent work.
- Keep changes independently reviewable. Do not combine unrelated features, fixes, or refactoring into a single change.
- Keep personal notes in the ignored root `scratchpad/` directory. Put decisions that teammates need in tracked package or project documentation.
- Do not commit, push, merge, or open pull requests unless explicitly requested.

## Security and correctness

- Treat authentication, authorization, session management, roles, and entitlements as security-critical boundaries.
- Enforce authorization on the backend. Do not rely on frontend visibility or client-side checks as security controls.
- Never weaken authentication, authorization, validation, or security controls to make a feature work or a test pass.
- Never hardcode or expose credentials, tokens, secrets, or sensitive user data in source code, logs, documentation, or commits.
- Do not suppress errors or introduce silent fallbacks that conceal incorrect behavior.
- Preserve existing test intent. Do not remove, skip, or weaken tests merely to make verification pass.
- Add or update relevant tests when changing behavior, fixing bugs, or introducing new functionality.
- Do not interact with production services or modify persistent production data without explicit authorization.

## Verifying a change

Run checks from each affected package directory. Check both packages when a change spans them. Exercise the affected flow in the browser when user-facing behavior changes.

| Package           | Checks                                                                                                                                                                            |
| :---------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snyperfrontend/` | Run `npm run typecheck` and `npm run build`. |
| `snyper backend/` | Use Node 24. Run `npm run typecheck`, `npm test`, and `npm run build`. For database-backed behavior, run `npm run test:integration` against the disposable test database service. |

- Investigate verification failures rather than bypassing them.
- Distinguish pre-existing failures from failures introduced by the current change.
- If a required check cannot be executed, report the reason and the resulting verification gap.
- Never claim that a check passed unless it was actually executed successfully.
- Review the final diff for unintended changes, exposed secrets, unnecessary files, and inconsistencies.

## Handoff

Summarize the behavior change, checks run and their results, and any verification gaps or coordination needed before merge.
