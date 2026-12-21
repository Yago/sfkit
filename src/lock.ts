// One lock per job folder, so two engine commands never change the same job at once.
import { linkSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { randomUUID } from "node:crypto"
import { join } from "node:path"

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** Create `path` holding `content`, in one step; false when it already exists. */
function publish(path: string, content: string): boolean {
  const tmp = `${path}.${process.pid}`
  writeFileSync(tmp, content)
  try {
    linkSync(tmp, path)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e
    return false
  } finally {
    rmSync(tmp, { force: true })
  }
}

/**
 * Remove a lock whose owner died. True when it is worth trying to lock again.
 *
 * Every lock carries a token that is never reused. Only the process that
 * creates `.lock.reclaim-<token>-<level>` may remove that lock, so two
 * reclaimers can't both take it, and a late one can't remove the next
 * owner's lock: it checks the token first, and no one else removes a lock
 * with that token. A reclaimer that died holding a level hands over to the
 * next one. Markers stay behind; they are tiny and only follow a crash.
 *
 * `seen` is the owner the caller already read from the lock, when it has one.
 */
export function reclaimStaleLock(path: string, seen?: string): boolean {
  let owner = seen
  if (owner === undefined) {
    try {
      owner = readFileSync(path, "utf8").trim()
    } catch {
      return true // released meanwhile
    }
  }
  const [pid, token = "none"] = owner.split(" ")
  if (Number(pid) && pidAlive(Number(pid))) return false
  for (let level = 1; ; level++) {
    const marker = `${path}.reclaim-${token}-${level}`
    if (!publish(marker, String(process.pid))) {
      const holder = Number(readFileSync(marker, "utf8").trim())
      if (holder && pidAlive(holder)) return false
      continue
    }
    let current: string | null = null
    try {
      current = readFileSync(path, "utf8").trim()
    } catch {
      // released meanwhile
    }
    if (current === owner) rmSync(path, { force: true })
    return true
  }
}

/** The job locks this process holds. */
export class JobLocks {
  private held = new Set<string>()

  /**
   * Hold the lock of the job in `dir` until this process exits (or `release`).
   *
   * The lock is published with its owner in one step (a hard link to a file
   * that already holds `<pid> <token>`), so no one ever sees an ownerless
   * lock. A process only ever waits on one job's lock at a time, so two
   * commands can't deadlock.
   */
  hold(dir: string) {
    if (this.held.has(dir)) return
    const path = join(dir, ".lock")
    while (!publish(path, `${process.pid} ${randomUUID()}`))
      if (!reclaimStaleLock(path)) Bun.sleepSync(50)
    if (this.held.size === 0) process.once("exit", () => this.release())
    this.held.add(dir)
  }

  release() {
    for (const dir of this.held) rmSync(join(dir, ".lock"), { force: true })
    this.held.clear()
  }
}
