// Shared bits for the app's unit tests: a tiny runner, a fake "electron" module,
// a scriptable fetch and a fake realtime socket. No Electron or network needed.
import { fileURLToPath } from "node:url"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import Module from "node:module"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

export { assert }

// ---------- fake electron (main-process modules import it at load time) ----------
export const userData = fs.mkdtempSync(path.join(os.tmpdir(), "legion-test-"))
process.env.LEGION_API_URL = "http://legion.test"

const fakeElectron = {
  app: { getPath: () => userData, getVersion: () => "0.0.0-test", isPackaged: false, on() {}, quit() {} },
  ipcMain: { handle() {}, on() {} },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() },
}
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === "electron") return fakeElectron
  return originalLoad.call(this, request, parent, isMain)
}

const require = createRequire(import.meta.url)
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../test-dist")
/** Loads a compiled module, e.g. load("electron/live/chat"). */
export const load = (p) => require(path.join(DIST, `${p}.js`))

// ---------- runner ----------
const tests = []
export const test = (name, fn) => tests.push({ name, fn })

export async function run(title) {
  console.log(title)
  let failed = 0
  for (const t of tests) {
    try {
      await t.fn()
      console.log("  ✓", t.name)
    } catch (e) {
      failed++
      console.log("  ✗", t.name, "\n    ", e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n     ") : e)
    }
  }
  console.log(`  ${tests.length - failed}/${tests.length} passed\n`)
  if (failed) process.exitCode = 1
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Waits until fn() is truthy (polls every 5 ms). */
export async function until(fn, ms = 2000, what = "condition") {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = fn()
    if (v) return v
    await sleep(5)
  }
  throw new Error(`timed out waiting for ${what}`)
}

// ---------- scriptable fetch ----------
const enc = new TextEncoder()

export function sseResponse(events, { status = 200, delayMs = 0 } = {}) {
  const body = new ReadableStream({
    async start(controller) {
      for (const e of events) {
        if (delayMs) await sleep(delayMs)
        controller.enqueue(enc.encode(`data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`))
      }
      controller.close()
    },
  })
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } })
}

export const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } })

/**
 * fetch that answers from handlers: (req) => Response | undefined. Records every request
 * as { url, path, method, headers, body (parsed JSON) }.
 */
export function scriptedFetch(handler) {
  const calls = []
  const fn = async (url, init = {}) => {
    const u = new URL(url)
    let body = null
    try {
      body = init.body ? JSON.parse(init.body) : null
    } catch {
      body = init.body
    }
    const req = { url: String(url), path: u.pathname, method: init.method || "GET", headers: init.headers || {}, body, signal: init.signal }
    calls.push(req)
    if (init.signal?.aborted) throw new DOMException("aborted", "AbortError")
    const res = await handler(req)
    if (!res) return jsonResponse({ error: { message: `no handler for ${req.path}` } }, 404)
    return res
  }
  fn.calls = calls
  return fn
}

// ---------- fake realtime socket ----------
export class FakeSocket {
  constructor(url, headers) {
    this.url = url
    this.headers = headers
    this.readyState = 0
    this.sent = []
    this.handlers = {}
  }
  on(ev, cb) {
    this.handlers[ev] = cb
  }
  send(m) {
    this.sent.push(JSON.parse(m))
  }
  close() {
    this.readyState = 3
    this.handlers.close?.(1000, "")
  }
  open() {
    this.readyState = 1
    this.handlers.open?.()
  }
  server(msg) {
    this.handlers.message?.(Buffer.from(JSON.stringify(msg)))
  }
}

/** Plays a finished transcript line through a socket, the way OpenAI sends it. */
let item = 0
export function say(socket, text) {
  const id = `item_${++item}`
  socket.server({ type: "input_audio_buffer.committed", item_id: id })
  socket.server({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript: text })
  return id
}
