// App updates: Windows installs by itself; the Mac beta (not notarized) links to the download.
import { fileURLToPath } from "node:url"
import fs from "node:fs"
import path from "node:path"
import { assert, load, run, test } from "../helpers.mjs"

const U = load("electron/updateStatus")
const pkg = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../package.json"), "utf8"))

test("Windows downloads and installs on quit; a Mac gets a download link to the release", () => {
  assert.deepEqual(U.availableStatus("win32", "1.7.1"), { state: "downloading", version: "1.7.1", percent: 0 })
  assert.deepEqual(U.availableStatus("darwin", "1.7.1"), { state: "download", version: "1.7.1", url: "https://github.com/Aleksei-Chursin/legion-interview-assistant-app/releases/tag/v1.7.1" })
  assert.equal(U.statusLine({ state: "ready", version: "1.7.1" }), "Version 1.7.1 is ready. It installs when you quit the app.")
  assert.equal(U.statusLine({ state: "none" }), "")
})

test("the build publishes to the same public repo the app checks", () => {
  const [publish] = pkg.build.publish
  assert.deepEqual([publish.provider, publish.owner, publish.repo], ["github", U.RELEASE_OWNER, U.RELEASE_REPO])
  assert.equal(publish.releaseType, "release")
  assert.ok(!/\s/.test(pkg.build.win.artifactName), "no spaces in the installer name (GitHub renames them, which breaks updates)")
  assert.ok(!pkg.build.extraResources?.some((r) => r.from === ".env"), "no .env file shipped inside the installer")
  assert.equal(pkg.build.afterPack, "build/adhoc-sign.cjs")
  // The download page links to releases/latest/download/<name>, so names never carry the version.
  assert.equal(pkg.build.win.artifactName, "Legion-Interview-Assistant-Setup.${ext}")
  assert.equal(pkg.build.mac.artifactName, "Legion-Interview-Assistant-${arch}.${ext}")
})

await run("updates")
