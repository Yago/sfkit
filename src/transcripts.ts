// What the engine reads from Claude Code's subagent transcripts: the prompt that ties a
// transcript to its job, and the tokens the job's agents worked.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

/** The prompt in a transcript's first line, or "" when it has none (a forked agent starts with a context reference). */
export function promptText(line: string): string {
  let content: unknown
  try {
    content = JSON.parse(line)?.message?.content
  } catch {
    return ""
  }
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .filter((b: unknown) => b && typeof b === "object")
    .map((b: { text?: string }) => b.text ?? "")
    .join(" ")
}

type Usage = Record<string, number | undefined>

/** The token usage of each assistant message in a transcript, once per message id. */
function usageByMessage(lines: string[]): Map<string, Usage> {
  const usage = new Map<string, Usage>()
  for (const line of lines) {
    if (!line.trim()) continue
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue // a line still being written
    }
    const msg = entry.message
    if (
      entry.type === "assistant" &&
      msg &&
      typeof msg === "object" &&
      msg.usage
    )
      usage.set(msg.id, msg.usage)
  }
  return usage
}

/**
 * Tokens worked by every subagent whose prompt names this job's folder:
 * input, output and cache writes, all models together. Cache reads are left
 * out: they run to tens of millions a job and would drown the figure.
 *
 * Claude Code writes each subagent's messages, with model and token usage, to
 * <config>/projects/<project>/<session>/subagents/agent-<id>.jsonl. Every
 * factory prompt starts with `Job folder: <path>`, which ties a transcript to
 * its job across sessions.
 */
export function jobTokens(transcripts: string, jobDir: string): number {
  const needle = `Job folder: ${jobDir}/`
  let total = 0
  if (!existsSync(transcripts)) return 0
  for (const session of readdirSync(transcripts)) {
    const sub = join(transcripts, session, "subagents")
    if (!existsSync(sub) || !statSync(sub).isDirectory()) continue
    for (const name of readdirSync(sub)) {
      if (!/^agent-.*\.jsonl$/.test(name)) continue
      const lines = readFileSync(join(sub, name), "utf8").split("\n")
      if (!lines[0] || !promptText(lines[0]).includes(needle)) continue
      for (const usage of usageByMessage(lines.slice(1)).values())
        total +=
          (usage.input_tokens ?? 0) +
          (usage.output_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0)
    }
  }
  return total
}
