// ConfigHelper.ts
// Legion edition: no personal API keys. The app stores a session token from the
// Legion access server; the server holds the AI provider keys and decides which models are allowed.
import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import { EventEmitter } from "events"
import { repairAltGrOverrides } from "./shortcutConfig"
import { DEFAULT_TRANSPARENCY, cleanThemeChoice, cleanTransparency, type ThemeChoice } from "./appearance"

export type APIProvider = "openai" | "gemini" | "anthropic"

export interface Config {
  /** Session token issued by the Legion access server after email-code login. */
  sessionToken: string;
  /** Email the member logged in with (display only). */
  accountEmail: string;
  apiProvider: APIProvider;
  extractionModel: string;
  solutionModel: string;
  debuggingModel: string;
  language: string;
  /** Old whole-window fade (faded the text too). Kept at 1; see `transparency`. */
  opacity: number;
  /** Colour scheme: follow the computer, dark, light or high contrast. */
  theme: ThemeChoice;
  /** How see-through the panels are (0 = solid). Text always stays solid. */
  transparency: number;
  /** Live mode: also transcribe the member's own microphone. */
  liveUseMic: boolean;
  /** The one-time note before the first Listen (what is sent where; telling the other side) was accepted. */
  liveNoticeSeen: boolean;
  /** Live mode: suggest an answer automatically when the interviewer asks a question. */
  liveAutoAnswer: boolean;
  /** Live mode: short background the answers can use (stack, years, projects). */
  liveProfile: string;
  /** Member's own language for the one-line summary under answers ("" = off). */
  liveNativeLanguage: string;
  /** Simpler English in answers. */
  livePlainEnglish: boolean;
  /** Screenshots as context: smart (when changed or mentioned), always, never. */
  liveScreen: "smart" | "always" | "never";
  /** Part of the screen to watch, as fractions of the display; null = whole screen. */
  liveRegion: { x: number; y: number; width: number; height: number } | null;
  /** "auto" or a playbook id to pin. */
  livePinnedMode: string;
  /** Interview history: days to keep (0 = forever, -1 = don't save). */
  historyRetentionDays: number;
  /** Write a debrief automatically when live mode stops. */
  autoDebrief: boolean;
  /** Prep pack used in live answers ("" = none). */
  activePrepPack: string;
  /** Language the interview is held in, for transcription ("en" by default, "auto" = detect). */
  liveInterviewLanguage: string;
  /** Microphone to use ("" = the system default). */
  liveMicDeviceId: string;
  /** Keyboard shortcuts the member changed (action id -> key combo, "" = off). Missing = the default. */
  shortcuts: Record<string, string>;
  /** Overlay text size (Chromium zoom level, 0 = normal). */
  zoomLevel: number;
  /** Settings format version, for one-time changes to saved settings. */
  configVersion: number;
}

export class ConfigHelper extends EventEmitter {
  private configPath: string;
  private defaultConfig: Config = {
    sessionToken: "",
    accountEmail: "",
    apiProvider: "openai",
    // Empty = "use the server's default model for this provider"
    extractionModel: "",
    solutionModel: "",
    debuggingModel: "",
    language: "python",
    opacity: 1.0,
    theme: "system",
    transparency: DEFAULT_TRANSPARENCY,
    // Live mode hears both sides by default: the interviewer (call audio) and you (microphone).
    liveUseMic: true,
    liveNoticeSeen: false,
    liveAutoAnswer: true,
    liveProfile: "",
    liveNativeLanguage: "",
    livePlainEnglish: false,
    liveScreen: "smart",
    liveRegion: null,
    livePinnedMode: "auto",
    historyRetentionDays: 90,
    autoDebrief: true,
    activePrepPack: "",
    liveInterviewLanguage: "en",
    liveMicDeviceId: "",
    shortcuts: {},
    zoomLevel: 0,
    configVersion: 4
  };

  constructor() {
    super();
    try {
      this.configPath = path.join(app.getPath('userData'), 'config.json');
      console.log('Config path:', this.configPath);
    } catch (err) {
      console.warn('Could not access user data path, using fallback');
      this.configPath = path.join(process.cwd(), 'config.json');
    }
    this.ensureConfigExists();
  }

  private ensureConfigExists(): void {
    try {
      if (!fs.existsSync(this.configPath)) {
        this.saveConfig(this.defaultConfig);
      }
    } catch (err) {
      console.error("Error ensuring config exists:", err);
    }
  }

  public loadConfig(): Config {
    try {
      if (fs.existsSync(this.configPath)) {
        const config = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
        if (config.apiProvider !== "openai" && config.apiProvider !== "gemini" && config.apiProvider !== "anthropic") {
          config.apiProvider = this.defaultConfig.apiProvider;
        }
        // Drop any personal API key left over from the open-source version.
        delete config.apiKey;
        // Version 2: the microphone is transcribed too (earlier versions saved "off" as the default).
        if (!(Number(config.configVersion) >= 2)) {
          config.liveUseMic = true;
          config.configVersion = 2;
          this.saveConfig({ ...this.defaultConfig, ...config });
        }
        // Version 3: drop shortcuts that were recorded without their Alt on AltGr keyboards.
        if (!(Number(config.configVersion) >= 3)) {
          const { repaired, dropped } = repairAltGrOverrides(config.shortcuts);
          if (dropped.length) console.log("Shortcuts recorded without Alt, back to defaults:", dropped.join(", "));
          config.shortcuts = repaired;
          config.configVersion = 3;
          this.saveConfig({ ...this.defaultConfig, ...config });
        }
        // Version 4: the fade shortcuts now change the panel background only, never the text.
        // The old whole-window fade goes back to solid and the panels start almost solid.
        if (!(Number(config.configVersion) >= 4)) {
          config.opacity = 1;
          config.theme = "system";
          config.transparency = DEFAULT_TRANSPARENCY;
          config.configVersion = 4;
          this.saveConfig({ ...this.defaultConfig, ...config });
        }
        if (cleanThemeChoice(config.theme) === null) config.theme = this.defaultConfig.theme;
        const transparency = cleanTransparency(config.transparency);
        config.transparency = transparency === null ? DEFAULT_TRANSPARENCY : transparency;
        return { ...this.defaultConfig, ...config };
      }
      this.saveConfig(this.defaultConfig);
      return this.defaultConfig;
    } catch (err) {
      console.error("Error loading config:", err);
      return this.defaultConfig;
    }
  }

  public saveConfig(config: Config): void {
    try {
      const configDir = path.dirname(this.configPath);
      if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir, { recursive: true });
      }
      fs.writeFileSync(this.configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    } catch (err) {
      console.error("Error saving config:", err);
    }
  }

  public updateConfig(updates: Partial<Config>): Config {
    try {
      const currentConfig = this.loadConfig();

      // Switching provider without picking models -> let the server use its defaults.
      if (updates.apiProvider && updates.apiProvider !== currentConfig.apiProvider) {
        if (updates.extractionModel === undefined) updates.extractionModel = "";
        if (updates.solutionModel === undefined) updates.solutionModel = "";
        if (updates.debuggingModel === undefined) updates.debuggingModel = "";
      }

      const newConfig = { ...currentConfig, ...updates };
      this.saveConfig(newConfig);

      // Opacity-only changes don't need the AI client re-initialized.
      if (updates.sessionToken !== undefined || updates.apiProvider !== undefined ||
          updates.extractionModel !== undefined || updates.solutionModel !== undefined ||
          updates.debuggingModel !== undefined || updates.language !== undefined) {
        this.emit('config-updated', newConfig);
      }
      return newConfig;
    } catch (error) {
      console.error('Error updating config:', error);
      return this.defaultConfig;
    }
  }

  /** True when the member is logged in (kept under the old name so existing checks keep working). */
  public hasApiKey(): boolean {
    const token = this.loadConfig().sessionToken;
    return !!token && token.trim().length > 0;
  }

  /** Colour scheme and panel transparency, as saved. */
  public getLook(): { theme: ThemeChoice; transparency: number } {
    const { theme, transparency } = this.loadConfig();
    return { theme, transparency };
  }

  /** Saves the parts that are valid; ignores the rest. */
  public setLook(patch: { theme?: unknown; transparency?: unknown }): { theme: ThemeChoice; transparency: number } {
    const updates: Partial<Config> = {};
    const theme = cleanThemeChoice(patch?.theme);
    if (theme) updates.theme = theme;
    const transparency = cleanTransparency(patch?.transparency);
    if (transparency !== null) updates.transparency = transparency;
    if (Object.keys(updates).length) this.updateConfig(updates);
    return this.getLook();
  }

  public getLanguage(): string {
    return this.loadConfig().language || "python";
  }

  public setLanguage(language: string): void {
    this.updateConfig({ language });
  }
}

export const configHelper = new ConfigHelper();
