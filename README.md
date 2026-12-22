<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Yago/sfkit/main/assets/logo-dark.svg">
    <img alt="sfkit" src="https://raw.githubusercontent.com/Yago/sfkit/main/assets/logo-light.svg" width="300">
  </picture>
</p>

# sfkit

A software factory for [Claude Code](https://claude.com/claude-code). It takes the GitHub issues
labeled `factory` through intake → spec → build → gate → review → approve, one pull request per
issue, and shows the jobs on a terminal dashboard.

![The sfkit dashboard: jobs in spec, build and review, one waiting on a human, and finished ones](https://raw.githubusercontent.com/Yago/sfkit/main/assets/dashboard-board.png)

sfkit is the factory's engine: the commands that hold each job's state and refuse illegal moves.
The agents, the orchestrating skill, the configuration and the checks belong to each project.
`sfkit init` gives you generic ones to start from.

sfkit is largely inspired by the
[zazencodes software factory](https://github.com/zazencodes/zazencodes-season-3/tree/main/src/software-factory-claude-code-v2)
(see [Credits](#credits)).

## How it fits together

The factory has three parts. The **engine** is what sfkit ships. The **project kit** is what
`sfkit init` seeds in a project, which owns it from then on. The **runtime state** is what the
factory writes while it works, and git ignores it.

```mermaid
flowchart TB
  subgraph GH["GitHub"]
    issues["issues labeled factory"]
    prs["pull requests"]
  end

  subgraph CC["Claude Code"]
    orch["/factory session: the orchestrator"]
    agents["agents: intake · spec-writer · builder<br/>reviewers · approver"]
  end

  subgraph KIT["Project kit: committed, owned by the project"]
    kitfiles[".claude/skills/factory<br/>.claude/agents/*.md"]
    config["factory/config.json"]
    checks["factory/checks.sh"]
  end

  subgraph ENGINE["Engine: sfkit-cli"]
    job["sfkit job"]
    gate["sfkit gate"]
    route["sfkit route"]
    dash["sfkit dashboard"]
    init["sfkit init + templates"]
  end

  subgraph RUN["Runtime state: gitignored"]
    jobs["factory/jobs/&lt;id&gt;/"]
    wt[".worktrees/&lt;id&gt;"]
  end

  issues --> orch
  kitfiles -- "instruct" --> CC
  orch -- "spawns" --> agents
  orch -- "calls" --> ENGINE
  agents -- "reports" --> jobs
  agents -- "commits" --> wt
  wt -- "pushes" --> prs
  job -- "only writer of job.json" --> jobs
  gate -- "runs" --> checks
  route -- "reads" --> config
  dash -- "reads" --> jobs
  init -. "seeds once" .-> KIT
```

Each issue becomes one job, which moves through these stages. Only `sfkit job advance` moves it,
and it refuses a move the job's files do not justify.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> intake
  intake --> needs_info: NEEDS-INFO
  needs_info --> intake: author replied
  intake --> spec: ACCEPT
  spec --> build
  build --> gate: STATUS READY
  gate --> build: FAIL
  gate --> review: PASS
  review --> build: CHANGES
  review --> approve: all reviewers pass
  approve --> merging: APPROVE
  approve --> build: CHANGES
  merging --> build: first merge conflict
  merging --> merged
  merging --> needs_human: gate, merge or second conflict
  approve --> needs_human: ESCALATE, human paths, or CHANGES in the last round
  build --> needs_human: BLOCKED
  gate --> needs_human: FAIL, last round
  review --> needs_human: CHANGES, last round
  needs_human --> build: feedback
  merged --> [*]

  state "needs-info" as needs_info
  state "needs-human" as needs_human
```

Any unfinished job can also move to `rejected`, and to `merged` as soon as its pull request is
merged on GitHub. A round is one build → gate → review pass; a job gets at most `max_rounds` of
them before it goes to `needs-human`. Two things add to that budget: a first merge conflict gives
one extra round, and feedback on a `needs-human` job starts a fresh budget.

The factory hands a job to a human only for a decision it can't make itself. The approver sends a
defect back to the builder (`CHANGES`) instead of escalating it, and escalates only a risk or a
choice it can name. Two things keep that safe. `human_paths` in `config.json` lists the paths
whose changes a human always decides on: the factory never merges a job that touches one, whatever
the approver says. And an approval can carry a **notice**: what a human should read after the
merge, posted on the PR and flagged on the dashboard, with nothing waiting on it.

Each round's `build.md` and `decision.md` move into its `round-<N>/` folder when the next round
starts, so a move is only ever justified by a file written in the job's current round.

An issue with an open GitHub "blocked by" dependency waits in the queue until its blockers are
closed. A running job whose issue was closed or lost the `factory` label shows as `drop` in
`sfkit job queue`: it still holds a slot until it is rejected.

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
  protected paths, human paths, ports, and the `sfkit` version range the project accepts;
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

![A job's drawer: its files by round, and a code review's verdict, summary and findings](https://raw.githubusercontent.com/Yago/sfkit/main/assets/dashboard-job.png)

The skill and the agents call the engine's commands themselves:

```text
sfkit job <command> …     the only writer of factory/jobs/<id>/job.json
sfkit gate <job-id>       run factory/checks.sh in the job's worktree
sfkit gate --hook         the builder's Stop hook: one nudge when checks.sh fails
sfkit route <job>         risk + surfaces → the job's reviewers
sfkit coderabbit <job-id> wait for CodeRabbit's review of the job's PR (see CodeRabbit below)
```

sfkit works from the repository around the current directory. From a job's worktree, it uses the
main checkout, where `factory/` lives. It refuses to run when `factory/config.json` asks for a
version range it is outside of.

### CodeRabbit

To have CodeRabbit review each job's first review round, add the reviewer that triages its comments
to `config.json`:

```json
"first_review_reviewers": { "coderabbit": "opus" }
```

and copy its agent from sfkit's optional templates, which `sfkit init` doesn't seed:

```bash
cp "$(dirname "$(readlink -f "$(command -v sfkit)")")/../templates/optional/.claude/agents/reviewer-coderabbit.md" .claude/agents/
```

Then replace its `TODO(sfkit)` markers, as for the rest of the kit. With a first-review reviewer
configured, the draft PR becomes ready once it first passes the gate, since CodeRabbit only
reviews ready PRs. The agent then runs `sfkit coderabbit <job-id>`, which polls the check runs of
the PR's head commit until CodeRabbit's has completed and prints
`CODERABBIT: DONE <sha> <conclusion>` (anything but `success` may mean it didn't review), or
`CODERABBIT: ABSENT <sha>` after 570 s (`--timeout <seconds>` to change it), so that a Bash call
with a 10-minute limit returns.

Only the comments of that first review round are triaged. CodeRabbit reviews every later push too,
but nobody answers those comments: they stay open on the PR. If the repository requires resolved
conversations before merging, `sfkit job merge` then fails and the job goes to `needs-human`.

## Develop

```bash
bun install
bun test
bun run typecheck
bun link        # sfkit now runs this checkout
```

`bun scripts/demo.ts` writes a made-up project with jobs at every stage and prints its folder: run
`sfkit dashboard` there to see the board without a real factory, as in the screenshots above.

## Credits

sfkit is largely inspired by
[software-factory-claude-code-v2](https://github.com/zazencodes/zazencodes-season-3/tree/main/src/software-factory-claude-code-v2)
from [zazencodes](https://github.com/zazencodes). The pipeline, the roles of the agents and the
single orchestrating session all come from there.

sfkit adds:

- a Bun port of the scripts, packaged as a CLI you install once and share across projects;
- `sfkit init` and its generic templates, so the agents, skill, config and checks belong to each
  project;
- the terminal dashboard.

## License

GPL-3.0-only. sfkit is a Bun port of the zazencodes reference software factory
([software-factory-claude-code-v2](https://github.com/zazencodes/zazencodes-season-3/tree/main/src/software-factory-claude-code-v2)),
itself under GPLv3. [NOTICE](NOTICE) holds the copyright notices.

The files `sfkit init` seeds (the agents, the factory skill, `factory/checks.sh`) are adapted from
that project and stay under GPL-3.0-only once copied into yours: keep the license comment at the
top of each. If that doesn't fit your project, zazencodes offers a commercial license for the
original factory.
