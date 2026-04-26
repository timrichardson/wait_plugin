import { describe, expect, test } from "bun:test"
import type { PluginInput } from "@opencode-ai/plugin"
import plugin from "../src/server"

const sleep = () => new Promise((resolve) => setTimeout(resolve, 0))

type Calls = {
  status: number
}

type Data = Record<string, { type: "idle" | "busy" }>

const input = (toasts: unknown[], data: Data = {}, calls: Calls = { status: 0 }): PluginInput => {
  return {
    directory: "/tmp/wait-plugin-test",
    client: {
      session: {
        status: async () => {
          calls.status++
          return { data }
        },
      },
      tui: {
        showToast: async (value: unknown) => {
          toasts.push(value)
          return {
            data: true,
          }
        },
      },
    },
  } as unknown as PluginInput
}

describe("server plugin", () => {
  test("delays chat.message persistence using current session status", async () => {
    const toasts: unknown[] = []
    const calls = { status: 0 }
    const hooks = await plugin.server(input(toasts, { ses: { type: "busy" } }, calls))
    expect(calls.status).toBe(0)

    const parts = [
      {
        type: "text",
        text: "/wait hello after idle",
      },
    ]

    const run = hooks["chat.message"]?.(
      {
        sessionID: "ses",
      },
      {
        message: {},
        parts,
      } as never,
    )

    await sleep()
    expect(calls.status).toBe(1)
    expect(parts[0]?.text).toBe("hello after idle")
    expect(toasts.length).toBe(1)

    await hooks.event?.({
      event: {
        type: "session.status",
        properties: {
          sessionID: "ses",
          status: {
            type: "idle",
          },
        },
      } as never,
    })

    await expect(run).resolves.toBeUndefined()
    expect(toasts.length).toBe(2)

    await hooks.event?.({
      event: {
        type: "session.status",
        properties: {
          sessionID: "ses",
          status: {
            type: "busy",
          },
        },
      } as never,
    })
    await hooks.event?.({
      event: {
        type: "session.status",
        properties: {
          sessionID: "ses",
          status: {
            type: "idle",
          },
        },
      } as never,
    })
  })

  test("sends immediately when current status is idle", async () => {
    const toasts: unknown[] = []
    const calls = { status: 0 }
    const hooks = await plugin.server(input(toasts, {}, calls))
    const parts = [
      {
        type: "text",
        text: "/wait hello now",
      },
    ]

    await hooks["chat.message"]?.(
      {
        sessionID: "ses",
      },
      {
        message: {},
        parts,
      } as never,
    )

    expect(calls.status).toBe(1)
    expect(parts[0]?.text).toBe("hello now")
    expect(toasts.length).toBe(0)
  })
})
