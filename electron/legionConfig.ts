// Settings for the Legion edition.
//
// It's fine that these values are visible in the source: the access server does all the checking,
// and the AI provider keys live only on the server.

/** URL of your Legion access server (the Cloudflare Worker in /server). Change before building. */
const DEFAULT_API_URL = "https://legion-assistant.legionaries.workers.dev"

/** Public pages for members: download, help, privacy, terms (served on the Legion's own domain). */
export const LEGION_PAGES_URL = "https://the-legion.org/interview-assistant"

/** Where non-members can join. */
export const LEGION_JOIN_URL = "https://legionaries.circle.so"

/** Where members can get this app's source code (required by the AGPL-3.0 license): the public app repo. */
const DEFAULT_SOURCE_URL = "https://github.com/Aleksei-Chursin/legion-interview-assistant-app"

// Read lazily so a value in .env (loaded at startup) can override the defaults.
export const apiUrl = (): string =>
  (process.env.LEGION_API_URL || DEFAULT_API_URL).replace(/\/+$/, "")

export const sourceUrl = (): string => process.env.LEGION_SOURCE_URL || DEFAULT_SOURCE_URL
