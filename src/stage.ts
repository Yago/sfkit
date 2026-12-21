// The stages a job moves through, and which moves exist at all. The engine (src/job.ts) checks
// that a job's files justify a move; the dashboard only reads these sets.

export type Stage =
  | "intake"
  | "needs-info"
  | "spec"
  | "build"
  | "gate"
  | "review"
  | "approve"
  | "merging"
  | "needs-human"
  | "merged"
  | "rejected"

export const TRANSITIONS: Partial<Record<Stage, Stage[]>> = {
  intake: ["needs-info", "rejected", "spec"],
  "needs-info": ["intake", "rejected"],
  spec: ["build", "rejected"],
  build: ["gate", "needs-human", "rejected"],
  gate: ["review", "build", "needs-human", "rejected"],
  review: ["approve", "build", "needs-human", "rejected"],
  approve: ["merging", "build", "needs-human", "rejected"],
  merging: ["build", "needs-human", "rejected"],
  "needs-human": ["build", "rejected"],
}

/** Finished jobs. */
export const TERMINAL: ReadonlySet<string> = new Set<Stage>([
  "merged",
  "rejected",
])

/** Jobs parked until a person acts: the issue's author, or the factory's user. */
export const WAITING: ReadonlySet<string> = new Set<Stage>([
  "needs-info",
  "needs-human",
])

/** Whether a job in this stage holds a concurrency slot: neither finished nor waiting. */
export function holdsSlot(stage: string): boolean {
  return !TERMINAL.has(stage) && !WAITING.has(stage)
}
