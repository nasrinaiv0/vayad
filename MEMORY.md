# Working memory

After [AGENTS.md](AGENTS.md), use the [engineering handoff](docs/vayad/continue.md) and [next agent handover](docs/vayad/next-agent.md) to locate the latest work and outstanding acceptance checks. Recheck the actual remote heads and review threads. Use the [publishing checklist](docs/vayad/publishing-checklist.md) for the current candidate. Templates and invoices require sign-in on every device. Keep help, policies and deletion instructions public. The owner provisions an ordinary reviewer identity. Do not add a guest or password route.

## Git workflow

- Commit all task-related changes, including code, tests, configuration and documentation, in reviewable groups. Push them to the remote branch and open or update the existing pull request for that work.
- Commit and push each verified checkpoint before time or context runs low. Before handing off, verify the remote pull request contains the intended changes. Share the PR link and exact head, with the checks that ran and their actual results.
- Keep unfinished or blocked work visible in its PR. Record missing checks, reviews and approvals with the owner responsible for the next step.

## Change records and coding agent handoffs

- Update the existing project progress record in the same checkpoint as each material change. Record the scope, affected paths or contracts, verification, unresolved findings and next action. Record the pushed head and CI or artifact links in the PR.
- Codex owns implementation across web, native apps and services under [AGENTS.md](AGENTS.md). Keep open UI and engineering work in the active completion register with its owner, status, affected screen or files, dependencies, acceptance criteria and review evidence. Update it when scope, implementation, evidence or a blocker changes. Link to backend contracts at their source.
- Update the relevant PR description when the register changes. Keep separate evidence for implementation, any review and owner approval. Preserve the current ownership and release safeguards in [AGENTS.md](AGENTS.md).

The [completion register](docs/vayad/claude-completion-record.md) and [Group Invoice Collection contract](docs/vayad/group-invoice-collection.md) are in the repository. [PR #22](https://github.com/nasrinaiv0/vayad/pull/22) and [PR #24](https://github.com/nasrinaiv0/vayad/pull/24) retain their original review history.

## Keeping this file current

- Use this file as a reference when starting future coding tasks.
- Add durable preferences and lessons as they are established.
