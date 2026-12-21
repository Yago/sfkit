// Map intake's risk and surfaces to the job's agent set.
// Bun port of the reference factory/bin/route (Python).
import { join } from "node:path"
import {
  type Config,
  type Intake,
  findRepo,
  Refused,
  type Reviewers,
  exitWith,
  loadConfig,
  quoteOrNone,
  readJob,
  realRunner,
  sfkit,
} from "./common.ts"

export const USAGE = `Map intake's risk and surfaces to the job's agent set.

Usage: route <job>

<job> is a job id (004-dark-mode) or an issue number (12).

Reads \`risk\` and \`surfaces\` from intake.md (through job.json), looks them up in
config.json's \`routing\` and \`surface_reviewers\` tables, and records the result
in job.json with \`job agents\`, plus \`first_review_reviewers\`, which every job
gets for its first review round only. Prints the agent set.`

/** The reviewers (name → model) for an intake's risk and surfaces. */
export function routeReviewers(
  intake: Pick<Intake, "risk" | "surfaces">,
  config: Pick<
    Config,
    "routing" | "surface_reviewers" | "first_review_reviewers"
  >
): Reviewers {
  const risk =
    intake.risk !== null && Object.hasOwn(config.routing, intake.risk)
      ? config.routing[intake.risk]
      : undefined
  if (!risk) {
    throw new Refused(
      `risk ${quoteOrNone(intake.risk)} isn't in config.json routing (${Object.keys(config.routing).join(", ")})`
    )
  }
  const reviewers = { ...risk }
  for (const surface of intake.surfaces) {
    const extra = Object.hasOwn(config.surface_reviewers, surface)
      ? config.surface_reviewers[surface]
      : undefined
    if (!extra) {
      throw new Refused(
        `surface '${surface}' isn't in config.json surface_reviewers (${Object.keys(config.surface_reviewers).join(", ")})`
      )
    }
    Object.assign(reviewers, extra)
  }
  return { ...reviewers, ...config.first_review_reviewers }
}

export function cli(argv: string[]) {
  const die: (msg: string) => never = (msg) => exitWith("route", msg, 1)
  if (argv.length !== 1) die("usage: route <job>")
  const factory = join(findRepo(), "factory")
  let res = realRunner(sfkit("job", "sync", argv[0]!))
  if (res.code !== 0) die(res.stderr.trim())
  // `job sync` takes an issue number too, and answers `<job-id>: …`.
  const jobId = res.stdout.split(":", 1)[0]!.trim()
  const job = readJob<{ intake: Intake | null }>(factory, jobId)
  if (!job.intake) die(`${jobId} has no intake.md`)
  let reviewers: Reviewers = {}
  try {
    reviewers = routeReviewers(job.intake, loadConfig(factory))
  } catch (e) {
    die((e as Error).message)
  }
  res = realRunner(sfkit("job", "agents", jobId, JSON.stringify({ reviewers })))
  if (res.code !== 0) die(res.stderr.trim())
  console.log(
    `${jobId}: reviewers ` +
      Object.entries(reviewers)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")
  )
}
