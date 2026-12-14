# Working memory

## Git workflow

- Commit all task-related changes, including code, tests, configuration and documentation, in reviewable groups. Push them to the remote branch and open or update the existing pull request for that work.
- Before handing off or calling work complete, verify the remote pull request contains the pushed commits. Share the PR link and exact head, with the checks that ran and their actual results.
- Keep unfinished or blocked work visible in its PR. Record missing checks, reviews and approvals with the owner responsible for the next step.

## Change records and Claude handoffs

- Update the existing project progress record in the same checkpoint as each material change. Record the scope, affected paths or contracts, verification, unresolved findings and next action. Record the pushed head and CI or artifact links in the PR.
- Keep Claude’s remaining frontend and native UI work in the active completion register. For each open item, record the accountable owner, status, affected screen or files, dependency, acceptance criteria and review evidence. Update it whenever scope, implementation, verification or a blocker changes. Link backend handoffs rather than copying their contracts.
- Update the relevant PR description when the register changes. Keep separate evidence for implementation, independent review and owner approval. Preserve the current ownership and release safeguards in [AGENTS.md](AGENTS.md).

The current frontend completion register is tracked in [PR #22](https://github.com/nasrinaiv0/vayad/pull/22). The Group Invoice Collection backend handoff is tracked in [PR #24](https://github.com/nasrinaiv0/vayad/pull/24).

## Keeping this file current

- Use this file as a reference when starting future coding tasks.
- Add durable preferences and lessons as they are established.
