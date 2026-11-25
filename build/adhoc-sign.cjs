// electron-builder afterPack hook. Mac builds made without an Apple certificate (the closed beta) get
// an ad-hoc signature. Without any signature, Apple Silicon Macs call a downloaded app "damaged" and
// won't open it; with one, macOS says it's from an unidentified developer, and Privacy & Security >
// "Open Anyway" opens it. Only runs when LEGION_ADHOC_SIGN=1 (the release workflow sets it).
const { execFileSync } = require("node:child_process")
const path = require("node:path")

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== "darwin" || process.env.LEGION_ADHOC_SIGN !== "1") return
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  console.log(`  • ad-hoc signing ${app}`)
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" })
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" })
}
