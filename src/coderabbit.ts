// Wait until CodeRabbit has reviewed a job's PR head, or give up after a timeout.
import { existsSync } from "node:fs"
import { join } from "node:path"
import {
  Refused,
  type Runner,
  ensure,
  exitWith,
  findRepo,
  quoteOrNone,
  readJob,
  realRunner,
} from "./common.ts"

export const USAGE = `Wait for CodeRabbit's review of a job's PR.

Usage: sfkit coderabbit <job-id> [--timeout <seconds>]

Polls the check runs of the PR's head commit until CodeRabbit's check has
completed, then prints \`CODERABBIT: DONE <sha> <conclusion>\`, with the check's
conclusion (success, neutral, skipped, failure…): only \`success\` says for sure
that CodeRabbit reviewed the commit. After the timeout (default 570 s, so a
Bash call with a 10-minute limit returns) it prints \`CODERABBIT: ABSENT <sha>\`.
Both exit 0; any other failure exits 1.`

/** The GitHub App that runs CodeRabbit's check. */
export const CODERABBIT_APP = "coderabbitai"

export interface WaitOptions {
  pr: number
  run: Runner
  cwd: string
  timeoutMs: number
  intervalMs: number
  now: () => number
  sleep: (ms: number) => Promise<void>
}

function gh(o: WaitOptions, args: string[]): string {
  const res = o.run(["gh", ...args], { cwd: o.cwd })
  if (res.code !== 0)
    throw new Refused(`gh ${args.join(" ")}: ${res.stderr.trim()}`)
  return res.stdout
}

/** The conclusion of CodeRabbit's completed check run on sha, or null while there is none. */
export function coderabbitConclusion(
  o: WaitOptions,
  sha: string
): string | null {
  const runs: {
    app?: { slug?: string }
    status?: string
    conclusion?: string | null
  }[] = JSON.parse(
    gh(o, [
      "api",
      `repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`,
      "--jq",
      ".check_runs",
    ])
  )
  const done = runs.find(
    (r) => r.app?.slug === CODERABBIT_APP && r.status === "completed"
  )
  return done ? (done.conclusion ?? "unknown") : null
}

/**
 * The PR head's sha and the conclusion of CodeRabbit's check on it, or null when the check
 * didn't complete before the timeout.
 */
export async function waitForCodeRabbit(
  o: WaitOptions
): Promise<{ sha: string; conclusion: string | null }> {
  const sha = gh(o, [
    "pr",
    "view",
    String(o.pr),
    "--json",
    "headRefOid",
    "--jq",
    ".headRefOid",
  ]).trim()
  ensure(sha, `PR #${o.pr} has no head commit`)
  const deadline = o.now() + o.timeoutMs
  for (;;) {
    const conclusion = coderabbitConclusion(o, sha)
    if (conclusion !== null) return { sha, conclusion }
    if (o.now() >= deadline) return { sha, conclusion: null }
    await o.sleep(Math.min(o.intervalMs, Math.max(0, deadline - o.now())))
  }
}

export async function cli(argv: string[]) {
  const die: (msg: string) => never = (msg) =>
    exitWith("sfkit coderabbit", msg, 1)
  if (argv[0] === "-h" || argv[0] === "--help") return console.log(USAGE)
  const [jobId, flag, value] = argv
  if (
    !jobId ||
    jobId.startsWith("-") ||
    argv.length > 3 ||
    (flag !== undefined && flag !== "--timeout")
  )
    die(`bad arguments: ${argv.join(" ")}\n\n${USAGE}`)
  const seconds = flag === undefined ? 570 : Number(value)
  if (value === "" || !(seconds >= 0))
    die(`--timeout wants seconds, got ${quoteOrNone(value ?? null)}`)
  try {
    const repo = findRepo()
    const factory = join(repo, "factory")
    if (!existsSync(join(factory, "jobs", jobId, "job.json")))
      die(`no job ${jobId}`)
    const job = readJob<{ pr: number | null }>(factory, jobId)
    if (!job.pr) die(`${jobId} has no PR yet`)
    const { sha, conclusion } = await waitForCodeRabbit({
      pr: job.pr,
      run: realRunner,
      cwd: repo,
      timeoutMs: seconds * 1000,
      intervalMs: 20_000,
      now: Date.now,
      sleep: (ms) => Bun.sleep(ms),
    })
    console.log(
      conclusion === null
        ? `CODERABBIT: ABSENT ${sha}`
        : `CODERABBIT: DONE ${sha} ${conclusion}`
    )
  } catch (e) {
    die((e as Error).message)
  }
}
