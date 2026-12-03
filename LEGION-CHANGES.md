# Legion edition — changes from the original

This is a modified version of **Interview Coder – Unlocked Edition**
(https://github.com/j4wg/interview-coder-withoupaywall-opensource), licensed under
**AGPL-3.0-or-later**. These modifications are under the same license. Members who receive
the app can get this source code from the link shown in the app ("Source code (AGPL-3.0)").

Modified November 2026 for the Legion community:

- **Login instead of API keys.** Members log in with the email they pay for the Legion with and a
  6-digit code sent to that email. No personal OpenAI / Gemini / Anthropic key is needed.
  - New: `electron/AuthHelper.ts`, `electron/legionConfig.ts`, `src/components/LoginScreen.tsx`,
    `src/types/legion.ts`
  - Removed: `src/components/WelcomeScreen.tsx` (API-key onboarding)
- **AI calls go through the Legion access server.** `electron/ProcessingHelper.ts` now points the
  OpenAI and Anthropic SDKs and the Gemini requests at the server, using the member's session token.
  The server checks the membership and uses its own provider keys.
- **Access can end.** If the server reports the session or subscription is no longer valid, the app
  forgets the token and returns to the login screen (`electron/main.ts`, `src/App.tsx`).
- **Settings** (`src/components/Settings/SettingsDialog.tsx`) show the account, today's usage, and the
  providers/models the server offers, instead of an API-key form.
- `electron/ConfigHelper.ts` stores a session token instead of an API key; model lists come from the server.
- `electron/ipcHandlers.ts`, `electron/preload.ts`, type declarations: login IPC; the session token is
  never exposed to the renderer.
- Rebranded to "Legion Interview Assistant" (`package.json`, `index.html`, manifest); own app ID,
  protocol and data folder; auto-update disabled until releases are published to our own repo.

- **Live mode** (added November 2026): real-time transcription of the interview and streamed answer
  suggestions, like Cluely.
  - New: `electron/live/` (speech detection, realtime transcription client, transcript, answer stream, IPC),
    `src/lib/live/` (audio capture, 24 kHz PCM AudioWorklet), `src/components/Live/LivePanel.tsx`,
    `test/live/`, `tsconfig.test.json`
  - Changed: `electron/main.ts` (live wiring; window size includes the live panel), `electron/shortcuts.ts`
    (Cmd/Ctrl+Shift+L, Cmd/Ctrl+Shift+Enter), `electron/preload.ts`, `electron/ConfigHelper.ts` (live settings),
    `src/_pages/SubscribedApp.tsx`, Settings, types
  - `package.json`: Electron 29 → 45 (needed for macOS system audio, and 29 is out of support), `ws` dependency,
    macOS microphone/audio-capture usage descriptions; `build/entitlements.mac.plist`: audio-input entitlement

- **Assist features** (added November 2026): screen context, typed questions with slash commands, recap /
  questions to ask / clarifying questions, smart answers with web sources, prep packs (resume + job description),
  debriefs with delivery metrics and interview history, answer styles per interview stage, thumbs-up/down,
  native-language summary line and simple English.
  - New: `electron/live/{assistClient,chat,context,screenContext,screenCapture,regionPicker,triggers}.ts`,
    `electron/prep/` (Word text extraction, keyword search, prep packs), `electron/sessions/` (metrics,
    anonymising, saved interviews, Markdown export), `electron/secureStore.ts` (files encrypted with the system
    keychain), `electron/configRules.ts` (checks settings sent by the renderer),
    `src/components/Live/{AnswerCard,ActionResult,ChatBox,ModeChip,PrepDialog,HistoryDialog,liveFormat}.tsx`,
    `src/components/Settings/LiveSettings.tsx`, `test/` (unit tests, browser tests with a fake electronAPI)
  - Changed: `electron/live/liveHelper.ts` (rewritten), `electron/live/liveIpc.ts`, `electron/live/transcriptStore.ts`
    and `realtimeTranscriber.ts` (speech timings), `electron/main.ts`, `electron/shortcuts.ts` (Cmd/Ctrl+Shift+D,
    Cmd/Ctrl+Shift+K), `electron/preload.ts`, `electron/ipcHandlers.ts`, `electron/ConfigHelper.ts`,
    `electron/AuthHelper.ts`, `src/components/Live/LivePanel.tsx`, Settings, types
  - `package.json`: `jszip` dependency; `playwright` and `esbuild` dev dependencies; `npm test` and `npm run test:ui`

- **Login window and links** (November 2026): the login screen can be dragged like a normal window and has a
  quit button; links ("Join the Legion", sources) open in the browser through the main process, only for
  http(s)/mailto links, and nothing opens inside the app; a clear message when the server address is wrong
  (`electron/preload.ts`, `electron/ipcHandlers.ts`, `electron/main.ts`, `electron/configRules.ts`,
  `electron/AuthHelper.ts`, `src/components/LoginScreen.tsx`, `src/index.css`).

- **Version cutoff** (November 2026): every request to the server carries the app's version
  (`x-legion-app-version`). When the server's minimum version (admin console → "Oldest app version allowed") is
  newer than this app, the window shows a "Please update the app" screen instead of anything else: Windows starts
  downloading the update at once and offers "Restart and update", Macs link to the download. The app checks
  `/v1/app/version` at start and every hour, and any "update_required" answer from the server counts too
  (`electron/appVersion.ts`, `electron/versionGate.ts`, `electron/autoUpdater.ts`, `electron/ProcessingHelper.ts`,
  `electron/main.ts`, `electron/preload.ts`, `src/components/Update/UpdateRequiredScreen.tsx`, `src/App.tsx`).

- **Ready for the closed beta** (November 2026, version 1.7.0): Settings → Account shows the member's Legion level and
  this month's AI allowance (`src/components/Settings/SettingsPanel.tsx`). Updates come from the public app repo's GitHub
  Releases: Windows downloads them in the background and installs on quit (or "Restart now"); the Mac beta isn't
  notarized, so it shows a Download link instead (`electron/autoUpdater.ts`, `electron/updateStatus.ts`,
  `src/components/Settings/UpdateLine.tsx`). The old update pop-up over the overlay is removed. Before the first
  Listen, a one-time note says what is sent where and that the other people on the call may need to be told
  (`src/components/Live/LivePanel.tsx`). Help, privacy and terms links in Settings. Release builds: installer names
  without spaces or version (`Legion-Interview-Assistant-Setup.exe`, so the server's /download links always get the newest), no `.env` inside the installer, ad-hoc signed Mac app (`build/adhoc-sign.cjs`,
  `.github/workflows/release.yml`).

- **Colour schemes and transparency** (November 2026, version 1.6.2): Settings → Look has four schemes (match the
  computer, dark, light, high contrast) and a transparency slider. Transparency now fades only the panel
  backgrounds, never the text, starts at 5% (almost solid) and stops at 35%, the most that still keeps text at
  WCAG's 4.5:1 contrast over a white page or a black terminal. The fade shortcuts change the same setting. Colours
  come from CSS variables: `white`/`black` in class names mean text/background, and palette shades switch to
  their darker mirror in the light scheme so accents stay readable. Faint hint text is raised to a readable minimum
  per scheme, and code uses a matching highlight style (`electron/appearance.ts`, `electron/appearanceHelper.ts`,
  `electron/ConfigHelper.ts`, `electron/shortcuts.ts`, `electron/main.ts`, `src/lib/appearance.ts`,
  `src/components/Settings/AppearanceSettings.tsx`, `src/components/shared/CodeBlock.tsx`, `tailwind.config.js`).
  Also fixed: pressing Enter in the ask box while typing a /command fast could crash it
  (`src/components/Live/ChatBox.tsx`).

- **One answer on screen** (November 2026, version 1.6.1): "Answer that" and smart answers replace a screenshot
  answer on screen instead of showing above it (the problem stays known to live answers); a new screenshot answer
  replaces the live answer; no automatic live answer pops up over a screenshot answer; "Start over" also clears
  the live answer, while live mode keeps listening and keeps the transcript (`electron/live/liveHelper.ts`,
  `electron/main.ts`, `electron/ProcessingHelper.ts`).

- **Live transcription on Gemini** (November 2026, version 1.6.0): live mode works with only a Gemini key on the
  server. The server hands the app a short-lived Gemini token and the app streams speech to Gemini Live
  (`electron/live/geminiTranscriber.ts`); words show up while they're spoken and are replaced by the final line at
  each pause. Gemini ends a connection after about 10 minutes, so the app reconnects on its own and keeps the text it
  already has. The app uses whichever transcription the server offers (`electron/live/transcriber.ts`), so OpenAI
  servers keep working as before. `electron/live/transcriptStore.ts` gained in-progress lines.

- **Diagnostics and fixes** (November 2026, version 1.5.0): a log file (`electron/logFile.ts`; Settings → Account →
  "Copy the log" / "Open the log file") with each step of a screenshot answer timed (capture, preparing images,
  server response, first words, done, model, streamed or not), every shortcut registration and press; the window
  grows to fit open menus (`src/lib/measure.ts`), so the gear menu is never cut off; the key recorder treats AltGr
  as Ctrl+Alt (on Czech, German or Polish keyboards it saved Ctrl+P for Ctrl+Alt+P), and such saved keys go back to
  their defaults once; the unused subscribe page with old ⌘ hints is gone.

- **Live mode like Cluely, faster screenshots** (November 2026, version 1.4.0): one solid bar on top with Listen and
  "Answer that" (answers the conversation while listening; otherwise what's on screen), a one-line live transcript
  under it with the full transcript on request, and both sides heard by default (call audio and microphone; older
  settings are switched once). Screenshots use Electron's own screen capture instead of starting a script or
  PowerShell each time, and the hide is one frame instead of 700 ms. The solution shows how long the screenshot and
  the answer took and which model answered. Shortcut notes say exactly what a key does in editors and browsers,
  which character it types on which keyboard, and which program probably owns a taken key
  (`electron/shortcutNotes.ts`). Text size on Ctrl + / Ctrl − / Ctrl+0. The translation-line setting is a
  dropdown with "Off".

- **Settings window** (November 2026, version 1.3.0): Settings open in their own window (hidden from screen
  sharing, above the overlay) with tabs; every shortcut has a short explanation and is recorded by clicking its key;
  the gear menu only holds Settings, the code language, Quit and Log out, and is drawn above the answer; text size
  on Ctrl+Alt + / − (kept across restarts, the window grows with it); the login screen can be minimized
  (`src/components/Settings/SettingsPanel.tsx`, `src/_pages/SettingsWindow.tsx`, `src/components/shared/GearMenu.tsx`,
  `electron/main.ts`).

- **Shortcuts, faster screenshots, solid Settings** (November 2026, version 1.2.0): new default shortcuts on
  Ctrl+Alt (Control+Option on a Mac) that leave coding keys alone (Ctrl+arrows, Ctrl+Enter, Ctrl+H, Ctrl+[ ]...)
  and avoid Ctrl+Alt letters that type characters on European keyboards (AltGr); scrolling and moving the window
  are separate shortcuts; every shortcut can be changed, turned off or reset in Settings, with warnings for keys
  used while coding and a note when another app already owns a key (`electron/shortcutConfig.ts`,
  `electron/shortcuts.ts`, `src/lib/shortcutKeys.ts`, `src/lib/useShortcuts.ts`,
  `src/components/Settings/ShortcutSettings.tsx`, `src/components/shared/ShortcutChips.tsx`). Screenshot solving
  is one AI call instead of two, streamed with Gemini so the problem, thoughts and code show up while they're
  written; big screenshots are scaled down before upload; "Solve" takes a screenshot first when there's none
  (`electron/solveRequest.ts`, `electron/ProcessingHelper.ts`, `src/_pages/Solutions.tsx`). Settings and the gear
  menu are solid instead of see-through (`src/components/ui/dialog.tsx`, `src/index.css`).

- **Overlay, audio and solution text** (November 2026): long answers scroll inside the window (mouse wheel, or
  the scroll shortcuts); no resize border; the
  arrow cursor stays everywhere; the version is shown in Settings and on the login screen; interview language
  setting (English by default) sent to the server for transcription; microphone picker and a sound check for
  call audio and microphone; the audio worklet loads from a data: URL (a blob: URL fails on the packaged app's
  file:// page); Markdown and LaTeX in model answers turned into plain text (`electron/textClean.ts`,
  `electron/solutionParse.ts`).

- **Overlay look** (December 2026): the live overlay is restyled as rounded tiles in a translucent frame. The top bar
  has Answer, Smart and Chat with their keys beside them, a drag handle, a button to show only the bar, a ⋮ menu
  (Prep, History, Settings, Quit) and a red End button while listening; the transcript bar shows the newest words as
  small chips next to a sound-level meter; answers show the question, the answer in larger text, a copy button and
  a footer with the time and thumbs up/down (`src/components/Live/`, `test/ui/run.mjs`).

The access server itself is a separate program and is not part of this repository.
