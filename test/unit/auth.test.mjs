// Login errors and which links the app may open.
import { assert, load, run, test } from "../helpers.mjs"

const { authHelper, serverErrorMessage } = load("electron/AuthHelper")
const { isSafeExternalUrl } = load("electron/configRules")
const { apiUrl } = load("electron/legionConfig")
const { fitHeight } = load("electron/windowFit")

async function withFetch(fake, fn) {
  const real = globalThis.fetch
  globalThis.fetch = fake
  try {
    return await fn()
  } finally {
    globalThis.fetch = real
  }
}

test("login: the server's own error messages are shown as they are", async () => {
  const r = await withFetch(
    async () => new Response(JSON.stringify({ error: { message: "Couldn't send the email. Try again in a minute." } }), { status: 502 }),
    () => authHelper.requestCode("me@example.com")
  )
  assert.deepEqual(r, { ok: false, error: "Couldn't send the email. Try again in a minute." })
})

test("login: a page that isn't the Legion server says the address is wrong (and which one)", async () => {
  const r = await withFetch(
    async () => new Response("<html>There is nothing here yet</html>", { status: 404, headers: { "content-type": "text/html" } }),
    () => authHelper.requestCode("me@example.com")
  )
  assert.equal(r.ok, false)
  assert.match(r.error, /Can't find the Legion server at http:\/\/legion\.test \(error 404\)/)
  assert.equal(serverErrorMessage(500, {}), `Can't find the Legion server at ${apiUrl()} (error 500). The server address in the app is probably wrong.`)
})

test("login: no connection gives the network message; success passes the server's text", async () => {
  const offline = await withFetch(async () => { throw new TypeError("fetch failed") }, () => authHelper.requestCode("me@example.com"))
  assert.match(offline.error, /Can't reach the Legion server/)
  const sent = await withFetch(
    async (url, init) => {
      assert.equal(String(url), "http://legion.test/auth/request-code")
      assert.deepEqual(JSON.parse(init.body), { email: "me@example.com" })
      return new Response(JSON.stringify({ ok: true, message: "A code is on its way." }), { status: 200 })
    },
    () => authHelper.requestCode("me@example.com")
  )
  assert.deepEqual(sent, { ok: true, message: "A code is on its way." })
})

test("links: only web and email links go to the browser", () => {
  for (const ok of ["https://legionaries.circle.so", "http://example.com/x?y=1", "mailto:hi@example.com"]) assert.ok(isSafeExternalUrl(ok), ok)
  for (const bad of ["file:///C:/Windows/System32/calc.exe", "javascript:alert(1)", "legion-assistant://x", "ms-settings:privacy", "not a url", "", null, 42, `https://x.com/${"a".repeat(3000)}`]) {
    assert.ok(!isSafeExternalUrl(bad), String(bad).slice(0, 40))
  }
})

test("window: as tall as the content, but never past the bottom of the screen", () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 }
  assert.equal(fitHeight(600, 50, area), 600, "short content: window fits it")
  assert.equal(fitHeight(3000, 50, area), 982, "long solution: stops 8 px above the taskbar, the rest scrolls")
  assert.equal(fitHeight(3000, 900, area), 320, "moved far down: still a usable minimum")
  assert.equal(fitHeight(3000, -400, area), 1432, "moved up past the top: may extend above the screen")
  assert.equal(fitHeight(3000, 1200, { x: 0, y: 1080, width: 1920, height: 1040 }), 912, "second monitor below: measured on that monitor")
  assert.equal(fitHeight(599.4, 50, area), 600)
})

await run("login, links and window size")
