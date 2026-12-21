// The dashboard's model: read the jobs and sort them onto the board, name the project and pick
// the board's colors. Pure, so it is tested without a terminal; src/dashboard-tui.tsx only draws
// what these functions return.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  type Verdict,
  elapsed as elapsedBetween,
  filesUnder,
  firstLine,
  formatTokens,
  verdictOf,
} from "./common.ts"
import { holdsSlot } from "./stage.ts"

export type { Verdict }

/**
 * A job as the board reads it from job.json: whatever is there, since the board must still draw
 * a job an older or newer engine wrote. That is why `stage` is a string here: `board` reports
 * the ones it doesn't know.
 */
export interface Job {
  id: string
  title: string
  stage: string
  round: number
  issue: number
  issue_url?: string
  pr?: number
  pr_url?: string
  intake?: { risk?: string }
  agents?: { reviewers?: Record<string, string> }
  /** The current round's reviewers and their verdicts, once the round reached review. */
  reviews?: Record<string, string>
  tokens?: number
  started: string
  ended?: string
  /** Whether the job merged with a Notice for a human to read. */
  notice?: boolean
  /** The first line of every .md file in the job's folder. */
  files: Record<string, string>
}

/**
 * Each job's job.json, plus `files`: the first line of every .md file in its
 * folder. First lines carry the verdicts, so the board needs nothing else.
 */
export function jobs(root: string): Job[] {
  const dir = join(root, "jobs")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((id) => existsSync(join(dir, id, "job.json")))
    .sort()
    .map((id) => {
      const d = join(dir, id)
      const files = Object.fromEntries(
        filesUnder(d)
          .filter((f) => f.endsWith(".md"))
          .map((f) => [f, firstLine(join(d, f)) ?? ""])
      )
      return { ...JSON.parse(readFileSync(join(d, "job.json"), "utf8")), files }
    })
}

// ---- Board ---------------------------------------------------------------

export interface Column {
  label: string
  who: string
  stages: string[]
  tone?: "human" | "merged"
}

export const COLUMNS: Column[] = [
  { label: "Intake", who: "intake · opus", stages: ["intake", "needs-info"] },
  { label: "Spec", who: "spec-writer · opus", stages: ["spec"] },
  { label: "Build", who: "builder · gate", stages: ["build", "gate"] },
  { label: "Review", who: "routed reviewers", stages: ["review"] },
  { label: "Approve", who: "approver · merge", stages: ["approve", "merging"] },
  { label: "Needs human", who: "you", stages: ["needs-human"], tone: "human" },
  {
    label: "Done",
    who: "merged · rejected",
    stages: ["merged", "rejected"],
    tone: "merged",
  },
]
const STAGES = new Set(COLUMNS.flatMap((c) => c.stages))
/** A reviewer's chip label, when its name is too long for a card. */
const CHIP_LABEL: Record<string, string> = { security: "sec" }

/** A verdict chip: `waiting` when its step is running now. */
export interface Chip {
  label: string
  verdict: Verdict
  waiting: boolean
}

/**
 * The reviewers of a job's round n. First-review-only reviewers sit out later rounds: the
 * current round's reviewers are the keys of `reviews`, and a past round's each left a file.
 */
function roundReviewers(job: Job, n: number): string[] {
  const routed = Object.keys(job.agents?.reviewers ?? {})
  if (n !== job.round)
    return routed.filter((r) => `round-${n}/review-${r}.md` in job.files)
  const current = Object.keys(job.reviews ?? {})
  return current.length ? current : routed
}

/** A round's chips, from its files' first lines: the gate, then each of the round's reviewers once it passed. */
export function roundChips(job: Job, n: number): Chip[] {
  const dir = `round-${n}/`
  const current = n === job.round
  const gate = verdictOf(job.files[`${dir}checks.md`], "gate")
  const chips: Chip[] = [
    { label: "gate", verdict: gate, waiting: current && job.stage === "gate" },
  ]
  if (gate !== "PASS") return chips
  for (const r of roundReviewers(job, n)) {
    chips.push({
      label: CHIP_LABEL[r] ?? r,
      verdict: verdictOf(job.files[`${dir}review-${r}.md`], "review"),
      waiting: current && job.stage === "review",
    })
  }
  return chips
}

export function elapsed(job: Job, now = new Date()): string {
  return elapsedBetween(
    new Date(job.started),
    job.ended ? new Date(job.ended) : now
  )
}

/** What a card shows next to its number: its stage when it waits on someone. */
export function flag(
  job: Job
): { text: string; tone: "human" | "wait" } | null {
  if (job.stage === "needs-human") return { text: "your call", tone: "human" }
  if (job.stage === "needs-info") return { text: "asked author", tone: "wait" }
  if (job.stage === "rejected") return { text: "rejected", tone: "wait" }
  if (job.stage === "merged" && job.notice)
    return { text: "notice", tone: "wait" }
  return null
}

/** The board: each column's jobs, newest first, and the jobs no column takes. */
export function board(all: Job[]): {
  columns: { column: Column; jobs: Job[] }[]
  problems: string[]
} {
  const problems: string[] = []
  const columns = COLUMNS.map((column) => ({ column, jobs: [] as Job[] }))
  for (const job of all) {
    const col = columns.find((c) => c.column.stages.includes(job.stage))
    if (!STAGES.has(job.stage) || !col)
      problems.push(`Job ${job.id} has unknown stage "${job.stage}"`)
    else col.jobs.unshift(job)
  }
  return { columns, problems }
}

export function totals(all: Job[]): string {
  const running = all.filter((j) => holdsSlot(j.stage)).length
  const tokens = all.reduce((sum, j) => sum + (Number(j.tokens) || 0), 0)
  return `${running} running · ${formatTokens(tokens)} tok`
}

/** How many board columns fit a terminal this wide: all 7, 4 that wrap, or a single list. */
export function boardColumns(width: number): 7 | 4 | 1 {
  return width >= 140 ? 7 : width >= 90 ? 4 : 1
}

// ---- Drawer --------------------------------------------------------------

/** The job's own files, in the order its steps write them. */
const JOB_FILE_ORDER = [
  "issue.md",
  "intake.md",
  "spec.md",
  "build.md",
  "decision.md",
  "rejection.md",
]

/** Where a round's file comes in its round: build, gate, reviews (by name), merge gate, decision. */
function roundStep(name: string): number {
  if (name === "build") return 0
  if (name === "checks") return 1
  if (name.startsWith("review-")) return 2
  if (name === "merge-checks") return 3
  if (name === "decision") return 4
  return 5
}

function fileRank(path: string): [number, number, string] {
  if (JOB_FILE_ORDER.includes(path))
    return [0, JOB_FILE_ORDER.indexOf(path), path]
  const round = path.match(/^round-(\d+)\/(.+)\.md$/)
  if (round) return [2, Number(round[1]) * 10 + roundStep(round[2]!), path]
  return [1, 0, path] // intake-<k>.md, feedback-<k>.md, conflict.md
}

/** A job's files in the order its steps write them: job files, extra notes, then each round. */
export function sortFiles(files: string[]): string[] {
  return [...files].sort((a, b) => {
    const [x, y] = [fileRank(a), fileRank(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2])
  })
}

/** A file's name in the drawer's list, and the group it sits under. */
export function fileLabel(path: string): { group: string; name: string } {
  const round = path.match(/^round-(\d+)\/(.+)$/)
  if (!round) return { group: "Job", name: path }
  return {
    group: `Round ${round[1]}`,
    name: `R${round[1]} ${round[2]!.replace(/^review-|\.md$/g, "")}`,
  }
}

export type Tone = "good" | "warn" | "stop"

/** The tone of a file's first line, when that line is a verdict. */
export function tone(first: string | undefined): Tone | null {
  if (first === undefined) return null
  if (
    /^(VERDICT:\s*PASS|GATE:\s*PASS|APPROVE|STATUS:\s*READY|DECISION:\s*ACCEPT)$/.test(
      first
    )
  )
    return "good"
  if (/^(VERDICT:\s*CHANGES|DECISION:\s*NEEDS-INFO)$/.test(first)) return "warn"
  if (
    /^(ESCALATE|REJECTED|STATUS:\s*BLOCKED|GATE:\s*FAIL|DECISION:\s*REJECT)$/.test(
      first
    )
  )
    return "stop"
  return null
}

/**
 * A job file cut into what the drawer shows: its verdict line and KEY: value header when the
 * first line is a verdict, its `## Summary` section, then the rest of its Markdown.
 */
export function documentParts(src: string): {
  verdict: { text: string; tone: Tone } | null
  head: string | null
  summary: string | null
  body: string
} {
  let lines = src.replace(/\r/g, "").split("\n")
  let summary: string | null = null
  const start = lines.findIndex((l) => /^##\s+Summary\s*$/.test(l))
  if (start !== -1) {
    let end = start + 1
    while (end < lines.length && !/^#{1,2}\s/.test(lines[end]!)) end++
    summary = lines
      .slice(start + 1, end)
      .join("\n")
      .trim()
    lines = [...lines.slice(0, start), ...lines.slice(end)]
  }
  const first = (lines[0] ?? "").trim()
  const t = tone(first)
  let verdict = null
  let head = null
  if (t) {
    verdict = { text: first, tone: t }
    let i = 1
    while (i < lines.length && /^[A-Z-]+:\s/.test(lines[i]!)) i++
    if (i > 1) head = lines.slice(1, i).join("\n")
    lines = lines.slice(i)
  }
  return { verdict, head, summary, body: lines.join("\n").trim() }
}

/** The link `o` opens for a job: its PR, else its issue. */
export function primaryUrl(job: Job): string | undefined {
  return job.pr_url ?? job.issue_url
}

/**
 * The repository's name in a git remote URL: `sfkit` from `git@github.com:Yago/sfkit.git`,
 * `https://github.com/Yago/sfkit` or `ssh://git@host/Yago/sfkit.git`. Null when there is none.
 */
export function repoName(url: string): string | null {
  const lastSegment = url.trim().replace(/\/+$/, "").split(/[/:]/).pop()
  return lastSegment?.replace(/\.git$/, "") || null
}

/** The board's colors. `bg` is undefined when the board lets the terminal's own background show. */
export interface Theme {
  bg: string | undefined
  panel: string
  card: string
  line: string
  text: string
  muted: string
  faint: string
  active: string
  pass: string
  changes: string
  human: string
  merged: string
}

/** The background the board paints when the terminal doesn't say what its own is. */
export const FALLBACK_BG = "#0c0d15"

const DARK = {
  text: "#e4e5ea",
  muted: "#868ba0",
  faint: "#5b6075",
  active: "#8be9fd",
  pass: "#50fa7b",
  changes: "#ffb86c",
  human: "#ff5555",
  merged: "#bd93f9",
}

/** Darker tones of the same hues, readable on a light background. */
const LIGHT = {
  text: "#1f2330",
  muted: "#5c6275",
  faint: "#737a8c",
  active: "#0e7490",
  pass: "#15803d",
  changes: "#c2410c",
  human: "#c62828",
  merged: "#7c3aed",
}

/** How far panels, cards and lines sit from the background, in that order. */
const SURFACES = {
  dark: [0.03, 0.05, 0.1],
  light: [0.04, 0.07, 0.14],
} as const

type Rgb = readonly [number, number, number]

/** A `#rrggbb` color's channels, or null when it isn't one. */
function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** `color` moved `amount` (0–1) of the way to the gray whose every channel is `channel`. */
function shade(color: Rgb, channel: 0 | 255, amount: number): string {
  const hex = color.map((c) =>
    Math.round(c + (channel - c) * amount)
      .toString(16)
      .padStart(2, "0")
  )
  return `#${hex.join("")}`
}

/**
 * Whether a background is light. Rec. 709 weights on the raw sRGB channels, not linearized: that is
 * enough to tell a light terminal from a dark one, though a mid-gray may land on either side.
 */
function isLight([r, g, b]: Rgb): boolean {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5
}

/**
 * The board's colors for a terminal whose background is `detected`, a hex color, or null when the
 * terminal didn't answer. A detected background shows through, and the board picks its dark or
 * light palette by it; otherwise the board paints FALLBACK_BG with the dark one. Panels, cards and
 * lines are the background moved a little towards white on a dark one, towards black on a light one.
 */
export function theme(detected: string | null | undefined): Theme {
  const terminalBg = detected ? parseHex(detected) : null
  const base = terminalBg ?? parseHex(FALLBACK_BG)!
  const light = isLight(base)
  const towards = light ? 0 : 255
  const [panel, card, line] = SURFACES[light ? "light" : "dark"]
  return {
    bg: terminalBg ? undefined : FALLBACK_BG,
    panel: shade(base, towards, panel),
    card: shade(base, towards, card),
    line: shade(base, towards, line),
    ...(light ? LIGHT : DARK),
  }
}
