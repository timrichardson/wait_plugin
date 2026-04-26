#!/usr/bin/env bun
import { rm } from "node:fs/promises"
import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin"

await rm("dist", { recursive: true, force: true })

const result = await Bun.build({
  entrypoints: ["./src/server.ts", "./src/tui.tsx"],
  outdir: "./dist",
  target: "bun",
  format: "esm",
  external: ["@opencode-ai/plugin", "@opencode-ai/plugin/tui", "@opentui/core", "@opentui/solid"],
  plugins: [createSolidTransformPlugin()],
})

if (result.success) process.exit(0)

for (const log of result.logs) {
  console.error(log)
}

process.exit(1)
