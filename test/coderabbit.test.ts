import { describe, expect, test } from "bun:test"
import { type WaitOptions, waitForCodeRabbit } from "../src/coderabbit.ts"
import { FakeRunner } from "./helpers.ts"

const SHA = "abc1234"

/** Wait options on a fake clock: every sleep advances it. */
function options(fake: FakeRunner, timeoutMs = 60_000): WaitOptions {
  let t = 0
  return {
    pr: 42,
    run: fake.runner,
    cwd: "/repo",
    timeoutMs,
    intervalMs: 20_000,
    now: () => t,
    sleep: async (ms) => {
      t += ms
    },
  }
}

const checks = (
  ...runs: { slug: string; status: string; conclusion?: string }[]
) =>
  JSON.stringify(
    runs.map((r) => ({
      app: { slug: r.slug },
      status: r.status,
      conclusion: r.conclusion ?? null,
    }))
  )

describe("waitForCodeRabbit", () => {
  test("returns once CodeRabbit's check on the head commit has completed", async () => {
    const fake = new FakeRunner().on("gh pr view 42", { stdout: `${SHA}\n` })
    let polls = 0
    fake.on(
      `gh api repos/{owner}/{repo}/commits/${SHA}/check-runs?per_page=100`,
      () => {
        polls += 1
        return {
          stdout:
            polls < 3
              ? checks(
                  { slug: "coderabbitai", status: "in_progress" },
                  { slug: "vercel", status: "completed" }
                )
              : checks({
                  slug: "coderabbitai",
                  status: "completed",
                  conclusion: "success",
                }),
        }
      }
    )
    expect(await waitForCodeRabbit(options(fake))).toEqual({
      sha: SHA,
      conclusion: "success",
    })
    expect(polls).toBe(3)
  })

  test("gives up after the timeout, checking one last time at the deadline", async () => {
    const fake = new FakeRunner()
      .on("gh pr view 42", { stdout: `${SHA}\n` })
      .on("gh api", { stdout: checks({ slug: "vercel", status: "completed" }) })
    expect(await waitForCodeRabbit(options(fake, 50_000))).toEqual({
      sha: SHA,
      conclusion: null,
    })
    // t = 0, 20 s, 40 s, then 50 s at the deadline.
    expect(fake.called("gh api")).toHaveLength(4)
  })

  test("reports a check that completed without reviewing, by its conclusion", async () => {
    const fake = new FakeRunner()
      .on("gh pr view 42", { stdout: `${SHA}\n` })
      .on("gh api", {
        stdout: checks({
          slug: "coderabbitai",
          status: "completed",
          conclusion: "skipped",
        }),
      })
    expect(await waitForCodeRabbit(options(fake))).toEqual({
      sha: SHA,
      conclusion: "skipped",
    })
  })

  test("refuses when gh fails", async () => {
    const fake = new FakeRunner().on("gh pr view 42", {
      code: 1,
      stderr: "no PR\n",
    })
    await expect(waitForCodeRabbit(options(fake))).rejects.toThrow("no PR")
  })
})
