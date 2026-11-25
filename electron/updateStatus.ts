// What Settings shows about app updates. Plain logic, so it can be tested without Electron.
//
// New versions are published as GitHub Releases of the public app repo.
// - Windows: the update downloads in the background and installs when the app quits (or on "Restart now").
// - Mac: the beta builds aren't notarized, and macOS only lets an app replace itself with a build signed
//   by the same Apple developer. So the Mac app says a new version is out and links to the download.

export const RELEASE_OWNER = "Aleksei-Chursin"
export const RELEASE_REPO = "legion-interview-assistant-app"

export type UpdateStatus =
  | { state: "none" }
  | { state: "downloading"; version: string; percent: number }
  | { state: "ready"; version: string }
  | { state: "download"; version: string; url: string }
  | { state: "error"; message: string }

export const releasePage = (version: string) => `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/tag/v${version}`
export const latestReleasePage = () => `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest`

/** Whether this platform can install updates by itself. */
export function installsItself(platform: string): boolean {
  return platform === "win32"
}

/** The status after "a newer version exists". */
export function availableStatus(platform: string, version: string): UpdateStatus {
  return installsItself(platform) ? { state: "downloading", version, percent: 0 } : { state: "download", version, url: releasePage(version) }
}

/** One short line for Settings. */
export function statusLine(s: UpdateStatus): string {
  switch (s.state) {
    case "downloading":
      return `Downloading version ${s.version}${s.percent ? ` (${Math.round(s.percent)}%)` : ""}...`
    case "ready":
      return `Version ${s.version} is ready. It installs when you quit the app.`
    case "download":
      return `Version ${s.version} is out.`
    case "error":
      return s.message
    default:
      return ""
  }
}
