// sfkit init: seed a project's kit from the generic templates, never over an existing file, then
// hand over to an agent with a prompt (printed, and written to factory/SETUP.md) that adapts it.
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { dirname, join, sep as pathSep } from "node:path"
import pkg from "../package.json" with { type: "json" }
import {
  Refused,
  exitWith,
  filesUnder,
  findRepo,
  realRunner,
  type Runner,
} from "./common.ts"

export const TEMPLATES = join(import.meta.dir, "../templates")
const IGNORED = ["factory/jobs/", "factory/SETUP.md", ".worktrees/"]

/** The branch PRs target: origin's default branch, else the current one, else main. */
export function baseBranch(repo: string, run: Runner = realRunner): string {
  const head = run(
    ["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
    { cwd: repo }
  )
  if (head.code === 0 && head.stdout.trim())
    return head.stdout.trim().replace(/^origin\//, "")
  const current = run(["git", "branch", "--show-current"], { cwd: repo })
  return (current.code === 0 && current.stdout.trim()) || "main"
}

export interface InitResult {
  created: string[]
  skipped: string[]
  ignored: string[]
  base: string
  prompt: string
}

export function init(opts: {
  repo: string
  version?: string
  templates?: string
  run?: Runner
}): InitResult {
  const { repo } = opts
  const version = opts.version ?? pkg.version
  const templates = opts.templates ?? TEMPLATES
  const base = baseBranch(repo, opts.run)
  const created: string[] = []
  const skipped: string[] = []

  for (const file of filesUnder(templates)) {
    // optional/ holds opt-in kit files (the README says how to add each); init never seeds them.
    if (file.startsWith(`optional${pathSep}`)) continue
    const target = join(repo, file)
    if (existsSync(target)) {
      skipped.push(file)
      continue
    }
    let text = readFileSync(join(templates, file), "utf8")
    if (file === join("factory", "config.json")) {
      const config = JSON.parse(text)
      config.sfkit = `^${version}`
      config.base_branch = base
      text = JSON.stringify(config, null, 2) + "\n"
    }
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text)
    if (file.endsWith(".sh")) chmodSync(target, 0o755)
    created.push(file)
  }

  const gitignore = join(repo, ".gitignore")
  const present = existsSync(gitignore)
    ? readFileSync(gitignore, "utf8")
        .split("\n")
        .map((l) => l.trim())
    : []
  const ignored = IGNORED.filter((l) => !present.includes(l))
  if (ignored.length) {
    const text = existsSync(gitignore) ? readFileSync(gitignore, "utf8") : ""
    const sep = !text ? "" : text.endsWith("\n") ? "\n" : "\n\n"
    appendFileSync(gitignore, `${sep}# sfkit\n${ignored.join("\n")}\n`)
  }

  const prompt = setupPrompt({ created, skipped, base, version, templates })
  mkdirSync(join(repo, "factory"), { recursive: true })
  writeFileSync(join(repo, "factory", "SETUP.md"), prompt)
  return { created, skipped, ignored, base, prompt }
}

const list = (items: string[]) =>
  items.length ? items.map((f) => `- \`${f}\``).join("\n") : "- (none)"

/** The prompt an agent follows to adapt the freshly seeded project kit to the project. */
export function setupPrompt(o: {
  created: string[]
  skipped: string[]
  base: string
  version: string
  templates: string
}): string {
  return `# Set up the software factory (sfkit ${o.version})

\`sfkit init\` seeded this repository's project kit from generic templates. Adapt it to this
project, so \`/factory run\` can build its GitHub issues. Don't build any feature
and don't commit unless the user asks.

Created:

${list(o.created)}

Skipped, because they already existed (left untouched):

${list(o.skipped)}

For each skipped file, compare it with its template under \`${o.templates}/\`
and tell the user what differs in a way that matters. Never overwrite it.

Keep the license comment (\`SPDX-License-Identifier\`) at the top of each seeded
file: these files stay under GPL-3.0-only.

## Steps

1. **Read the project**: \`AGENTS.md\` or \`CLAUDE.md\`, the README, the package
   manifest, the CI workflows, and the docs folders (ADRs, glossary).
2. **\`factory/checks.sh\`**: replace the placeholder with the commands CI runs
   (install, lint, typecheck, tests, build). Keep it fast, deterministic and
   non-interactive, with nothing that rewrites files. Run it once: it must pass
   on \`${o.base}\`.
3. **\`factory/config.json\`**:
   - \`base_branch\` was detected as \`${o.base}\`; check it.
   - \`merge_method\` must be one the repository allows
     (\`gh repo view --json mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed\`).
   - \`surface_reviewers\`: drop \`ui\` (\`ux\` and \`ui\` reviewers) if the project
     has no user interface; add the project's own surfaces if it has any, each
     with its \`.claude/agents/reviewer-<name>.md\`.
   - \`human_paths\`: the paths whose changes a human must always decide on,
     because a bad merge there is hard to undo (production data migrations,
     deploy and release workflows, auth or payment code, security rules). A job
     that touches one is never merged by the factory. Same patterns as
     \`protected_paths\`. Propose a short list from what you read, and ask the
     user before writing it: every entry costs them a manual review, so leave
     out what the checks and the reviewers already cover. An empty list is a
     valid answer.
   - \`ports.base\`: the builder and the UI reviewers run dev servers on
     \`base + 10n\`, \`+1\`, \`+2\`; keep that range clear of the dev server's
     default port.
   - Keep \`"sfkit": "^${o.version}"\`.
4. **Every \`TODO(sfkit)\` marker** in \`.claude/agents/\` and
   \`.claude/skills/factory/SKILL.md\`: replace it with the project's facts
   (language, commit convention, users, attack surface, visual identity,
   changes that always need a human). Ask the user when the code doesn't say.
   At the end, \`grep -rn "TODO(sfkit)" factory .claude\` prints nothing.
5. **\`AGENTS.md\` or \`CLAUDE.md\`**: the agents start the dev server "from
   AGENTS.md" on a given port, so it must say how. Add a short section on the
   factory: \`/factory run\`, \`sfkit dashboard\`, and that \`factory/\`,
   \`.claude/agents/\` and \`.claude/skills/factory/\` are protected paths no
   job may change.
6. **GitHub labels**: the three labels in \`config.json\` \`labels\` must exist.
   Check with \`gh label list\` and ask the user before creating the missing ones.
7. **Tools**: \`gh\` must be signed in (\`gh auth status\`). The builder and the
   UI reviewers look at pages with the \`agent-browser\` CLI; say so if it is
   missing.

Finish with what you changed and what the user still has to decide.
`
}

export function cli(argv: string[]) {
  if (argv.length) exitWith("init", "usage: sfkit init", 2)
  try {
    const r = init({ repo: findRepo() })
    console.error(
      `sfkit init: created ${r.created.length} files, skipped ${r.skipped.length} that already existed` +
        (r.ignored.length
          ? `, added ${r.ignored.join(" ")} to .gitignore`
          : "") +
        ".\nThe setup prompt below is also in factory/SETUP.md: give it to Claude Code.\n"
    )
    console.log(r.prompt)
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    exitWith("init", e.message, 1)
  }
}
