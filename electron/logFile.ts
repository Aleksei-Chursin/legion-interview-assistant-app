// Everything the main process logs also goes to a file, so a member can send it when something is slow or broken.
// Windows: %APPDATA%\Legion Interview Assistant\logs\main.log (Settings → Account → "Open the log").
// The log has timings, shortcut presses and errors; no transcripts, answers or login tokens are logged.
import fs from "node:fs"
import path from "node:path"
import { format } from "node:util"
import { app } from "electron"

const MAX_BYTES = 2 * 1024 * 1024
let filePath: string | null = null
let stream: fs.WriteStream | null = null

export function startLogFile(): string | null {
  if (filePath) return filePath
  try {
    const dir = app.getPath("logs")
    fs.mkdirSync(dir, { recursive: true })
    filePath = path.join(dir, "main.log")
    // Keep one older file; start fresh when the log gets big.
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > MAX_BYTES) {
      fs.renameSync(filePath, path.join(dir, "main.old.log"))
    }
    stream = fs.createWriteStream(filePath, { flags: "a" })
    stream.on("error", () => {
      stream = null
    })
    for (const level of ["log", "info", "warn", "error"] as const) {
      const original = console[level].bind(console)
      console[level] = (...args: unknown[]) => {
        original(...args)
        write(level, args)
      }
    }
    write("info", [`--- Legion Interview Assistant ${app.getVersion()} started (${process.platform} ${process.arch}) ---`])
  } catch (err) {
    filePath = null
    console.error("Couldn't open the log file:", err)
  }
  return filePath
}

function write(level: string, args: unknown[]): void {
  if (!stream) return
  try {
    const line = format(...args).replace(/\n/g, "\n    ")
    stream.write(`${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${line}\n`)
  } catch {
    /* never let logging break the app */
  }
}

export function logFilePath(): string | null {
  return filePath
}

/** The newest lines of the log, for "Copy the log". */
export function logTail(lines = 400): string {
  if (!filePath || !fs.existsSync(filePath)) return ""
  const size = fs.statSync(filePath).size
  const start = Math.max(0, size - 256 * 1024)
  const fd = fs.openSync(filePath, "r")
  try {
    const buf = Buffer.alloc(size - start)
    fs.readSync(fd, buf, 0, buf.length, start)
    return buf.toString("utf8").split("\n").slice(-lines).join("\n")
  } finally {
    fs.closeSync(fd)
  }
}
