import { describe, expect, test } from "bun:test"
import { WaitError, WaitQueue, strip, waiting, type Notice, type WaitPart } from "../src/core"

const sleep = () => new Promise((resolve) => setTimeout(resolve, 0))

const part = (text: string): WaitPart[] => [
  {
    type: "text",
    text,
  },
]

describe("wait command parsing", () => {
  test("matches only /wait", () => {
    expect(waiting("/wait hello")).toBe(true)
    expect(waiting("/wait")).toBe(true)
    expect(waiting("/waiting hello")).toBe(false)
    expect(waiting("hello /wait")).toBe(false)
  })

  test("strips the command prefix", () => {
    expect(strip("/wait hello")).toBe("hello")
    expect(strip("/wait   hello")).toBe("hello")
    expect(strip("/wait\nhello")).toBe("hello")
  })
})

describe("WaitQueue", () => {
  test("sends immediately when the session is already idle", async () => {
    const queue = new WaitQueue()
    const parts = part("/wait send now")

    await expect(queue.message("ses", parts)).resolves.toBe("sent")

    expect(parts[0]?.text).toBe("send now")
    expect(queue.info("ses")).toEqual({
      size: 0,
      active: undefined,
      phase: "idle",
      paused: false,
    })
  })

  test("holds a busy-session prompt until idle", async () => {
    const queue = new WaitQueue()
    queue.status("ses", "busy")

    const parts = part("/wait first")
    const run = queue.message("ses", parts)
    await sleep()

    expect(queue.info("ses").size).toBe(1)

    queue.status("ses", "idle")
    await expect(run).resolves.toBe("queued")

    expect(parts[0]?.text).toBe("first")
    expect(queue.info("ses")).toMatchObject({
      size: 0,
      active: 1,
      phase: "released",
    })
  })

  test("releases one waiting message per assistant turn", async () => {
    const queue = new WaitQueue()
    queue.status("ses", "busy")

    const first = part("/wait first")
    const second = part("/wait second")
    const one = queue.message("ses", first)
    const two = queue.message("ses", second)
    await sleep()

    expect(queue.info("ses")).toMatchObject({ size: 2, phase: "idle" })

    queue.status("ses", "idle")
    await expect(one).resolves.toBe("queued")
    expect(queue.info("ses")).toMatchObject({ size: 1, active: 1, phase: "released" })

    queue.status("ses", "idle")
    await sleep()
    expect(queue.info("ses")).toMatchObject({ size: 1, active: 1, phase: "released" })

    queue.status("ses", "busy")
    expect(queue.info("ses")).toMatchObject({ size: 1, active: 1, phase: "running" })

    queue.status("ses", "idle")
    await expect(two).resolves.toBe("queued")
    expect(queue.info("ses")).toMatchObject({ size: 0, active: 2, phase: "released" })
    expect(first[0]?.text).toBe("first")
    expect(second[0]?.text).toBe("second")
  })

  test("rejects empty wait commands", async () => {
    const notices: Notice[] = []
    const queue = new WaitQueue({ notice: (notice) => notices.push(notice) })

    await expect(queue.message("ses", part("/wait   "))).rejects.toBeInstanceOf(WaitError)
    expect(notices).toEqual([{ type: "empty", sessionID: "ses" }])
  })

  test("pauses if released prompt never becomes busy", async () => {
    const notices: Notice[] = []
    const queue = new WaitQueue({ timeout: 1, notice: (notice) => notices.push(notice) })
    queue.status("ses", "busy")

    const one = queue.message("ses", part("/wait first"))
    const two = queue.message("ses", part("/wait second")).catch((error) => error)

    queue.status("ses", "idle")
    await one
    await new Promise((resolve) => setTimeout(resolve, 5))

    expect(queue.info("ses")).toMatchObject({
      size: 0,
      active: 1,
      phase: "released",
      paused: true,
    })
    expect(notices.some((notice) => notice.type === "paused")).toBe(true)
    await expect(two).resolves.toBeInstanceOf(WaitError)

    queue.status("ses", "idle")
    await sleep()
    expect(queue.info("ses").active).toBe(1)
  })
})
