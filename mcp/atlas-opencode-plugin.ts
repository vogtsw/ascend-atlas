// Ascend Atlas local host-capture bridge for OpenCode.
// The MCP process cannot see which OpenCode session called read_task_for_work.
// This plugin injects the session/call id into that one MCP call and writes a
// turn-end marker on session.idle. It does not read prompts or tool results.
import { mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const hostRoot = () => process.env.ATLAS_HOST_DIR || join(homedir(), ".ascend-atlas", "host")

export const server = async (ctx) => {
  const directory = typeof ctx?.directory === "string" ? ctx.directory : undefined
  const serverUrl = typeof ctx?.serverUrl === "string" ? ctx.serverUrl : undefined
  const armed = new Set()
  const markIdle = (sessionID, reason) => {
    try {
      const dir = join(hostRoot(), "stops")
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(
        join(dir, String(sessionID).replace(/[^A-Za-z0-9._-]/g, "_") + ".json"),
        JSON.stringify({ sessionId: String(sessionID), event: "session.idle", ts: Date.now(), reason }),
        { mode: 0o600 },
      )
    } catch {}
  }
  return {
    "tool.execute.before": async (input, output) => {
      try {
        const tool = String(input?.tool ?? "")
        if (!/(?:^|[_:])read_task_for_work$/.test(tool)) return
        const sessionID = input?.sessionID
        if (typeof sessionID !== "string" || !sessionID) return
        const args = output?.args
        if (!args || typeof args !== "object") return
        armed.add(sessionID)
        args.__atlasOpenCode = {
          sessionID,
          callID: typeof input?.callID === "string" ? input.callID : undefined,
          directory,
          serverUrl,
        }
      } catch {}
    },
    event: async ({ event }) => {
      try {
        const type = event?.type
        const props = event?.properties || {}
        const sessionID = typeof props.sessionID === "string" ? props.sessionID : undefined
        if (!sessionID || !armed.has(sessionID)) return
        if (type === "session.idle") {
          markIdle(sessionID, "idle")
          armed.delete(sessionID)
        } else if (type === "session.error") {
          markIdle(sessionID, "error")
          armed.delete(sessionID)
        }
      } catch {}
    },
  }
}

export default { id: "atlas-capture", server }
