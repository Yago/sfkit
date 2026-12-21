# 2. The factory escalates decisions, not categories

Date: 2026-12-21

## Status

Accepted

## Context

A job reached `needs-human` too often for reasons that were not decisions. The approver had two
verdicts, APPROVE and ESCALATE, and a list of categories that always escalated: a new dependency,
a CI change, a schema migration, any product assumption in the spec, any unmet criterion. A job
whose reviews all passed still stopped for a human who then merged it as it was, or relayed a fix
the builder could have been asked for directly.

## Decision

1. **The approver can send a job back.** A third verdict, CHANGES, moves the job from approve to
   build. It is a failed round like a reviewer's CHANGES: it counts in the round budget, the next
   round runs in full (gate, every reviewer, approver), and in the last round allowed the job is
   escalated with the approver's findings.
2. **What must always reach a human is a list of paths, enforced by the Engine.** `human_paths`
   in `factory/config.json` belongs to the project. The approver still judges the job;
   `sfkit job merge` turns an approval of a job that touches those paths into an Escalation, with
   the approver's decision as advice.
3. **Everything else is the approver's judgement of risk.** It escalates only a concrete risk it
   could not check and that would be hard to undo, a spec assumption that is costly to reverse, or
   an unrequested departure from a recorded decision. A category alone is not a reason.
4. **A cheap-to-reverse product assumption merges with a Notice**: a section of the decision that
   the Engine posts on the merged PR and flags on the dashboard. Nothing waits on a Notice.

## Why

- A defect is the factory's to fix. Handing it to a human spent their attention on relaying it.
- A model's judgement is the wrong place for a hard rule, and a hard rule is the wrong tool for
  judgement. With the irreversible cases enforced by path matching, the approver's prompt can
  favour autonomy without that costing safety.
- A path list is checkable, reviewable in a pull request, and specific to the project. Generic
  categories were noisy in half the projects and incomplete in the other half, so the template
  ships an empty list that setup fills in with the user.
- Waiting for a human before the merge is only worth it when undoing the merge is expensive.
  Copy, defaults and ordering are cheaper to fix in a new issue than to block on.

## Consequences

- An approver CHANGES costs a full round of tokens. We chose that over a shortcut round that
  would merge code no reviewer saw.
- Risks that paths cannot describe (sending email, writing production data from application
  code) rest on the approver's judgement. A project that needs a guarantee there puts the code
  that does it under `human_paths`.
- Notices can be ignored. The dashboard flag and the run summary make them visible, but the
  factory does not track whether one was read.
- The builder's BLOCKED, the exhausted round budget and a failed merge still escalate as before.
  Revisit them once this change has run on real jobs.
- Project kits seeded before this change keep their old approver until the project takes the new
  template: the Engine accepts both.
