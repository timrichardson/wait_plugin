import type { PluginModule, PluginOptions } from "@opencode-ai/plugin"
import { WaitError, WaitQueue, waiting, type Notice, type StatusInput, type WaitPart } from "./core.js"

type Toast = {
  title?: string
  message: string
  variant: "info" | "success" | "warning" | "error"
  duration?: number
}

const num = (value: unknown, fallback: number) => {
  if (typeof value !== "number") return fallback
  if (!Number.isFinite(value)) return fallback
  return value
}

const toast = (notice: Notice): Toast | undefined => {
  if (notice.type === "queued") {
    const size = notice.size === 1 ? "1 waiting message" : `${notice.size ?? 0} waiting messages`
    return {
      title: "Wait",
      message: `Held waiting message #${notice.id} until this session is idle (${size}).`,
      variant: "info",
      duration: 3500,
    }
  }

  if (notice.type === "released") {
    return {
      title: "Wait",
      message: `Released waiting message #${notice.id}.`,
      variant: "success",
      duration: 2500,
    }
  }

  if (notice.type === "empty") {
    return {
      title: "Wait",
      message: "Usage: /wait <message>",
      variant: "error",
      duration: 4500,
    }
  }

  if (notice.type === "paused") {
    return {
      title: "Wait",
      message: "The wait queue paused because a released prompt did not start a turn.",
      variant: "warning",
      duration: 6000,
    }
  }
}

const enabled = (options: PluginOptions | undefined) => options?.enabled !== false

const requested = (parts: WaitPart[]) => {
  return parts.some((part) => part.type === "text" && typeof part.text === "string" && !part.synthetic && waiting(part.text))
}

const plugin: PluginModule & { id: string } = {
  id: "wait.plugin",
  server: async (input, options) => {
    if (!enabled(options)) return {}

    const queue = new WaitQueue({
      timeout: num(options?.releaseTimeout, 15_000),
      notice: (notice) => {
        const body = toast(notice)
        if (!body) return
        void input.client.tui
          .showToast({
            body,
            query: {
              directory: input.directory,
            },
          })
          .catch(() => {})
      },
    })

    const refresh = async (sessionID: string) => {
      const result = await input.client.session
        .status({
          query: {
            directory: input.directory,
          },
        })
        .catch(() => undefined)
      const data = result?.data
      if (!data || typeof data !== "object") return
      const status = (data as Record<string, StatusInput | undefined>)[sessionID]
      queue.status(sessionID, status ?? { type: "idle" })
    }

    return {
      event: async ({ event }) => {
        if (event.type !== "session.status") return
        queue.status(event.properties.sessionID, event.properties.status)
      },
      "chat.message": async (input, output) => {
        try {
          if (requested(output.parts)) await refresh(input.sessionID)
          await queue.message(input.sessionID, output.parts)
        } catch (error) {
          if (error instanceof WaitError) throw error
          throw error
        }
      },
    }
  },
}

export default plugin
