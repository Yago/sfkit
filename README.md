# sfkit

A software factory for [Claude Code](https://claude.com/claude-code). It takes the GitHub issues
labeled `factory` through intake → spec → build → gate → review → approve, one pull request per
issue, and shows the jobs on a terminal dashboard.

sfkit is the factory's engine: the commands that hold each job's state and refuse illegal moves.
The agents, the orchestrating skill, the configuration and the checks belong to each project.
`sfkit init` gives you generic ones to start from.

## Install

sfkit runs on [Bun](https://bun.sh) 1.3.14 or later.

```bash
bun add -g sfkit-cli
```

`bunx sfkit-cli …` works too, installed or not.

## Set up a project

From the project's repository:

```bash
sfkit init
```

It copies the generic templates without overwriting anything the project already has:

- `factory/config.json`: concurrency, rounds, base branch, merge method, labels, reviewer routing,
  protected paths, ports, prices, and the `sfkit` version range the project accepts;
- `factory/checks.sh`: the project's checks, which the gate runs;
- `.claude/agents/`: intake, spec-writer, builder, approver and the code, security, ux and ui
  reviewers;
- `.claude/skills/factory/SKILL.md`: the `/factory` skill that orchestrates the jobs.

It also adds `factory/jobs/`, `factory/SETUP.md` and `.worktrees/` to `.gitignore`. Then it prints
a setup prompt, also written to `factory/SETUP.md`. Give it to Claude Code: the agent fills in the
`TODO(sfkit)` markers from what it finds in the project.

## Use

In Claude Code, `/factory run` builds every open issue labeled `factory`, `/factory run <n>` one
issue, and `/factory <anything>` answers a question, takes feedback on a job or files a new
feature.

In a terminal next to it:

```bash
sfkit dashboard
```

Arrows or `hjkl` move between jobs, Enter opens a job's files in a drawer, `o` opens its pull
request, Esc closes the drawer, `q` quits. The mouse works where the terminal passes it on.

The skill and the agents call the engine's commands themselves:

```text
sfkit job <command> …     the only writer of factory/jobs/<id>/job.json
sfkit gate <job-id>       run factory/checks.sh in the job's worktree
sfkit route <job-id>      risk + surfaces → the job's reviewers
```

sfkit works from the repository around the current directory. From a job's worktree, it uses the
main checkout, where `factory/` lives. It refuses to run when `factory/config.json` asks for a
version range it is outside of.

### CodeRabbit

To have CodeRabbit review each job's first review round, add the reviewer that triages its comments
to `config.json`:

```json
"first_review_reviewers": { "coderabbit": "sonnet" }
```

Its agent, `.claude/agents/reviewer-coderabbit.md`, is the project's. With a first-review reviewer
configured, the draft PR becomes ready once it first passes the gate, since CodeRabbit only
reviews ready PRs.

## Develop

```bash
bun install
bun test
bun run typecheck
bun link        # sfkit now runs this checkout
```

## License

GPL-3.0-only. sfkit is a Bun port of the zazencodes reference software factory
(software-factory-claude-code-v2).
