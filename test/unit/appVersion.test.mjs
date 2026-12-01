// The version cutoff: the app sends its version, and the server's minimum decides whether it must update.
import { assert, load, run, test } from "../helpers.mjs"

const V = load("electron/appVersion")

test("versions compare by number, not as text", () => {
  assert.equal(V.compareVersions("1.10.0", "1.9.9"), 1)
  assert.equal(V.compareVersions("1.8.0", "1.8.0"), 0)
  assert.equal(V.compareVersions("1.7.0", "1.8.0"), -1)
})

test("GET /v1/app/version: too old only below the minimum", () => {
  assert.equal(V.checkMinVersion("1.8.0", { min_version: null }), null)
  assert.equal(V.checkMinVersion("1.8.0", { min_version: "1.8.0" }), null)
  assert.equal(V.checkMinVersion("1.8.0", { min_version: "garbage" }), null)
  assert.equal(V.checkMinVersion("1.8.0", {}), null)
  const r = V.checkMinVersion("1.7.0", { min_version: "1.8.0" })
  assert.equal(r.minVersion, "1.8.0")
  assert.match(r.message, /\(1\.7\.0\) is no longer supported.*1\.8\.0 or newer/)
})

test("only a 426 update_required answer counts", () => {
  const body = { legion_code: "update_required", error: { message: "Update please" } }
  assert.equal(V.updateRequiredFrom("1.7.0", 401, body), null)
  assert.equal(V.updateRequiredFrom("1.7.0", 426, { legion_code: "other" }), null)
  assert.equal(V.updateRequiredFrom("1.7.0", 426, body, "1.9.0").minVersion, "1.9.0")
  assert.deepEqual(V.updateRequiredFrom("1.7.0", 426, body, null), { minVersion: "", message: "Update please" })
})

test("the version header goes only to our server, and keeps the other headers", () => {
  assert.equal(V.isServerUrl("https://srv.test/v1/me", "https://srv.test"), true)
  assert.equal(V.isServerUrl("https://api.openai.com/v1", "https://srv.test"), false)
  assert.equal(V.isServerUrl("not a url", "https://srv.test"), false)
  const plain = V.withVersionHeader({ method: "POST", headers: { authorization: "Bearer t" } }, "1.8.0")
  assert.deepEqual(plain, { method: "POST", headers: { authorization: "Bearer t", "x-legion-app-version": "1.8.0" } })
  assert.deepEqual(V.withVersionHeader({ headers: new Headers({ a: "1" }) }, "1.8.0").headers, { a: "1", "x-legion-app-version": "1.8.0" })
  assert.deepEqual(V.withVersionHeader({ headers: [["b", "2"]] }, "1.8.0").headers, { b: "2", "x-legion-app-version": "1.8.0" })
  assert.deepEqual(V.withVersionHeader(undefined, "1.8.0"), { headers: { "x-legion-app-version": "1.8.0" } })
})

await run("app version")
