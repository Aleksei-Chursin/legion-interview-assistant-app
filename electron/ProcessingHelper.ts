// ProcessingHelper.ts
import { cleanModelText, stripMarkdown } from "./textClean"
import { parseSolution } from "./solutionParse"
import {
  SOLVE_SYSTEM,
  SseReader,
  geminiEventError,
  geminiEventText,
  parsePartialSolve,
  parseSolveResponse,
  scaledSize,
  solvePrompt
} from "./solveRequest"
import fs from "node:fs"
import path from "node:path"
import { ScreenshotHelper } from "./ScreenshotHelper"
import { IProcessingHelperDeps } from "./main"
import * as axios from "axios"
import { app, BrowserWindow, dialog, nativeImage } from "electron"
import { OpenAI } from "openai"
import { configHelper } from "./ConfigHelper"
import Anthropic from '@anthropic-ai/sdk';
import { authHelper, authAwareFetch } from "./AuthHelper"
import { APP_VERSION_HEADER } from "./appVersion"
import { appVersion, inspectServerAnswer } from "./versionGate"
import { apiUrl } from "./legionConfig"

// Interface for Gemini API requests
interface GeminiMessage {
  role: string;
  parts: Array<{
    text?: string;
    inlineData?: {
      mimeType: string;
      data: string;
    }
  }>;
}

interface GeminiResponse {
  candidates: Array<{
    content: {
      parts: Array<{
        text: string;
      }>;
    };
    finishReason: string;
  }>;
}
interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: Array<{
    type: 'text' | 'image';
    text?: string;
    source?: {
      type: 'base64';
      media_type: string;
      data: string;
    };
  }>;
}
/** The Legion server's error message out of a JSON error body. */
function serverMessage(text: string): string {
  try {
    const data = JSON.parse(text)
    return data?.error?.message || data?.message || ""
  } catch {
    return ""
  }
}

/**
 * Screenshot as base64 PNG for the AI. Big screens (1440p, 4K) are scaled down first: much less to upload,
 * and the models shrink large images anyway.
 */
export function screenshotForAi(filePath: string): string {
  try {
    const img = nativeImage.createFromPath(filePath)
    if (!img.isEmpty()) {
      const { width, height } = img.getSize()
      const target = scaledSize(width, height)
      if (target) return img.resize({ ...target, quality: "best" }).toPNG().toString("base64")
    }
  } catch (err) {
    console.warn("Couldn't scale the screenshot, sending it as is:", err)
  }
  return fs.readFileSync(filePath).toString("base64")
}

export class ProcessingHelper {
  private deps: IProcessingHelperDeps
  private screenshotHelper: ScreenshotHelper
  private openaiClient: OpenAI | null = null
  private geminiApiKey: string | null = null
  private anthropicClient: Anthropic | null = null
  // Axios instance for Gemini calls through the Legion server
  private serverAxios = axios.default.create()

  // AbortControllers for API requests
  private currentProcessingAbortController: AbortController | null = null
  private currentExtraProcessingAbortController: AbortController | null = null

  constructor(deps: IProcessingHelperDeps) {
    this.deps = deps
    this.screenshotHelper = deps.getScreenshotHelper()

    // Our server needs the app version (old versions are asked to update).
    this.serverAxios.interceptors.request.use((config) => {
      config.headers.set(APP_VERSION_HEADER, appVersion());
      return config;
    });
    this.serverAxios.interceptors.response.use(
      (response) => response,
      (error) => {
        if (error?.response) {
          const data = error.response.data;
          inspectServerAnswer(error.response.status, data, error.response.headers?.["x-legion-min-app-version"]);
          authHelper.inspectResponse(
            error.response.status,
            typeof data === "string" ? data : JSON.stringify(data ?? {})
          );
        }
        return Promise.reject(error);
      }
    );
    
    // Initialize AI client based on config
    this.initializeAIClient();
    
    // Listen for config changes to re-initialize the AI client
    configHelper.on('config-updated', () => {
      this.initializeAIClient();
    });
  }
  
  /**
   * Initialize or reinitialize the AI client with current config
   */
  private initializeAIClient(): void {
    // Legion edition: every provider is reached through the Legion access server.
    // The member's session token stands in for the API key; the server swaps in the real key
    // after checking the member's subscription.
    try {
      const token = configHelper.loadConfig().sessionToken;
      if (!token) {
        this.openaiClient = null;
        this.geminiApiKey = null;
        this.anthropicClient = null;
        console.warn("Not logged in, AI clients not initialized");
        return;
      }
      const base = apiUrl();
      this.openaiClient = new OpenAI({
        apiKey: token,
        baseURL: `${base}/openai/v1`,
        timeout: 120000,
        maxRetries: 2,
        fetch: authAwareFetch as any
      });
      this.anthropicClient = new Anthropic({
        apiKey: token,
        baseURL: `${base}/anthropic`,
        timeout: 120000,
        maxRetries: 2,
        fetch: authAwareFetch as any
      });
      this.geminiApiKey = token;
      console.log("AI clients initialized via Legion server:", base);
    } catch (error) {
      console.error("Failed to initialize AI client:", error);
      this.openaiClient = null;
      this.geminiApiKey = null;
      this.anthropicClient = null;
    }
  }

  /** Prefer the Legion server's own error message (daily limit etc.) over generic ones. */
  private friendlyError(error: unknown): string {
    const fromServer = authHelper.takeRecentServerError();
    if (fromServer) return fromServer;
    if (typeof error === "string") return error;
    return (error as any)?.message || "Something went wrong. Please try again.";
  }

  private async waitForInitialization(
    mainWindow: BrowserWindow
  ): Promise<void> {
    let attempts = 0
    const maxAttempts = 50 // 5 seconds total

    while (attempts < maxAttempts) {
      const isInitialized = await mainWindow.webContents.executeJavaScript(
        "window.__IS_INITIALIZED__"
      )
      if (isInitialized) return
      await new Promise((resolve) => setTimeout(resolve, 100))
      attempts++
    }
    throw new Error("App failed to initialize after 5 seconds")
  }

  private async getCredits(): Promise<number> {
    const mainWindow = this.deps.getMainWindow()
    if (!mainWindow) return 999 // Unlimited credits in this version

    try {
      await this.waitForInitialization(mainWindow)
      return 999 // Always return sufficient credits to work
    } catch (error) {
      console.error("Error getting credits:", error)
      return 999 // Unlimited credits as fallback
    }
  }

  private async getLanguage(): Promise<string> {
    try {
      // Get language from config
      const config = configHelper.loadConfig();
      if (config.language) {
        return config.language;
      }
      
      // Fallback to window variable if config doesn't have language
      const mainWindow = this.deps.getMainWindow()
      if (mainWindow) {
        try {
          await this.waitForInitialization(mainWindow)
          const language = await mainWindow.webContents.executeJavaScript(
            "window.__LANGUAGE__"
          )

          if (
            typeof language === "string" &&
            language !== undefined &&
            language !== null
          ) {
            return language;
          }
        } catch (err) {
          console.warn("Could not get language from window", err);
        }
      }
      
      // Default fallback
      return "python";
    } catch (error) {
      console.error("Error getting language:", error)
      return "python"
    }
  }

  public async processScreenshots(): Promise<void> {
    const mainWindow = this.deps.getMainWindow()
    if (!mainWindow) return

    const config = configHelper.loadConfig();
    
    // First verify we have a valid AI client
    if (config.apiProvider === "openai" && !this.openaiClient) {
      this.initializeAIClient();
      
      if (!this.openaiClient) {
        console.error("OpenAI client not initialized");
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.API_KEY_INVALID
        );
        return;
      }
    } else if (config.apiProvider === "gemini" && !this.geminiApiKey) {
      this.initializeAIClient();
      
      if (!this.geminiApiKey) {
        console.error("Gemini API key not initialized");
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.API_KEY_INVALID
        );
        return;
      }
    } else if (config.apiProvider === "anthropic" && !this.anthropicClient) {
      // Add check for Anthropic client
      this.initializeAIClient();
      
      if (!this.anthropicClient) {
        console.error("Anthropic client not initialized");
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.API_KEY_INVALID
        );
        return;
      }
    }

    const view = this.deps.getView()
    console.log("Processing screenshots in view:", view)

    if (view === "queue") {
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_START)
      // One answer on screen at a time: the screenshot answer replaces a live answer.
      this.deps.onAnswerStart?.()
      const screenshotQueue = this.screenshotHelper.getScreenshotQueue()
      console.log("Processing main queue screenshots:", screenshotQueue)
      
      // Check if the queue is empty
      if (!screenshotQueue || screenshotQueue.length === 0) {
        console.log("No screenshots found in queue");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        return;
      }

      // Check that files actually exist
      const existingScreenshots = screenshotQueue.filter(path => fs.existsSync(path));
      if (existingScreenshots.length === 0) {
        console.log("Screenshot files don't exist on disk");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        return;
      }

      try {
        // Initialize AbortController
        this.currentProcessingAbortController = new AbortController()
        const { signal } = this.currentProcessingAbortController

        const prepStarted = Date.now();
        const screenshots = await Promise.all(
          existingScreenshots.map(async (path) => {
            try {
              return {
                path,
                data: screenshotForAi(path)
              };
            } catch (err) {
              console.error(`Error reading screenshot ${path}:`, err);
              return null;
            }
          })
        )

        // Filter out any nulls from failed screenshots
        const validScreenshots = screenshots.filter(Boolean);
        console.log(
          `[solve] ${validScreenshots.length} screenshot(s) ready to send in ${Date.now() - prepStarted} ms, ` +
            `${Math.round(validScreenshots.reduce((n, sc) => n + sc.data.length * 0.75, 0) / 1024)} KB`
        );
        
        if (validScreenshots.length === 0) {
          throw new Error("Failed to load screenshot data");
        }

        const result = await this.processScreenshotsHelper(validScreenshots, signal)

        if (!result.success) {
          console.log("Processing failed:", result.error)
          if (!configHelper.hasApiKey()) {
            // Session ended (logged out elsewhere or subscription inactive)
            mainWindow.webContents.send(
              this.deps.PROCESSING_EVENTS.API_KEY_INVALID
            )
          } else {
            mainWindow.webContents.send(
              this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
              this.friendlyError(result.error)
            )
          }
          // Reset view back to queue on error
          console.log("Resetting view to queue due to error")
          this.deps.setView("queue")
          return
        }

        // Only set view to solutions if processing succeeded
        console.log("Setting view to solutions after successful processing")
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.SOLUTION_SUCCESS,
          result.data
        )
        this.deps.setView("solutions")
      } catch (error: any) {
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
          error
        )
        console.error("Processing error:", error)
        if (axios.isCancel(error)) {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
            "Processing was canceled by the user."
          )
        } else {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
            this.friendlyError(error)
          )
        }
        // Reset view back to queue on error
        console.log("Resetting view to queue due to error")
        this.deps.setView("queue")
      } finally {
        this.currentProcessingAbortController = null
      }
    } else {
      // view == 'solutions'
      const extraScreenshotQueue =
        this.screenshotHelper.getExtraScreenshotQueue()
      console.log("Processing extra queue screenshots:", extraScreenshotQueue)
      
      // Check if the extra queue is empty
      if (!extraScreenshotQueue || extraScreenshotQueue.length === 0) {
        console.log("No extra screenshots found in queue");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        
        return;
      }

      // Check that files actually exist
      const existingExtraScreenshots = extraScreenshotQueue.filter(path => fs.existsSync(path));
      if (existingExtraScreenshots.length === 0) {
        console.log("Extra screenshot files don't exist on disk");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        return;
      }
      
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.DEBUG_START)
      this.deps.onAnswerStart?.()

      // Initialize AbortController
      this.currentExtraProcessingAbortController = new AbortController()
      const { signal } = this.currentExtraProcessingAbortController

      try {
        // Get all screenshots (both main and extra) for processing
        const allPaths = [
          ...this.screenshotHelper.getScreenshotQueue(),
          ...existingExtraScreenshots
        ];
        
        const screenshots = await Promise.all(
          allPaths.map(async (path) => {
            try {
              if (!fs.existsSync(path)) {
                console.warn(`Screenshot file does not exist: ${path}`);
                return null;
              }
              
              return {
                path,
                preview: await this.screenshotHelper.getImagePreview(path),
                data: screenshotForAi(path)
              };
            } catch (err) {
              console.error(`Error reading screenshot ${path}:`, err);
              return null;
            }
          })
        )
        
        // Filter out any nulls from failed screenshots
        const validScreenshots = screenshots.filter(Boolean);
        
        if (validScreenshots.length === 0) {
          throw new Error("Failed to load screenshot data for debugging");
        }
        
        console.log(
          "Combined screenshots for processing:",
          validScreenshots.map((s) => s.path)
        )

        const result = await this.processExtraScreenshotsHelper(
          validScreenshots,
          signal
        )

        if (result.success) {
          this.deps.setHasDebugged(true)
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_SUCCESS,
            result.data
          )
        } else {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_ERROR,
            this.friendlyError(result.error)
          )
        }
      } catch (error: any) {
        if (axios.isCancel(error)) {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_ERROR,
            "Extra processing was canceled by the user."
          )
        } else {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_ERROR,
            this.friendlyError(error)
          )
        }
      } finally {
        this.currentExtraProcessingAbortController = null
      }
    }
  }

  /**
   * Screenshots → solution in one call. Gemini answers are streamed: the problem, thoughts and code show up in the
   * solution view while the model is still writing. Other providers return the whole answer at once.
   */
  private async processScreenshotsHelper(
    screenshots: Array<{ path: string; data: string }>,
    signal: AbortSignal
  ) {
    try {
      const config = configHelper.loadConfig();
      const language = await this.getLanguage();
      const mainWindow = this.deps.getMainWindow();
      const images = screenshots.map((s) => s.data);

      mainWindow?.webContents.send("processing-status", {
        message: "Reading the problem and writing a solution...",
        progress: 20
      });

      let problemSent = false;
      const sendProblem = (statement: string) => {
        const problemInfo = {
          problem_statement: statement || "See the screenshots.",
          constraints: "",
          example_input: "",
          example_output: ""
        };
        this.deps.setProblemInfo(problemInfo);
        if (!problemSent) {
          problemSent = true;
          mainWindow?.webContents.send(this.deps.PROCESSING_EVENTS.PROBLEM_EXTRACTED, problemInfo);
        }
      };

      let lastPartial = 0;
      let firstTextAt = 0;
      const onText = (soFar: string) => {
        const now = Date.now();
        if (!firstTextAt) firstTextAt = now;
        if (now - lastPartial < 120 || !mainWindow || mainWindow.isDestroyed()) return;
        lastPartial = now;
        const p = parsePartialSolve(soFar);
        if (p.problem_statement && !problemSent) sendProblem(p.problem_statement);
        if (p.code || p.thoughts.length > 0) {
          mainWindow.webContents.send("solution-partial", {
            code: p.code,
            thoughts: p.thoughts,
            time_complexity: p.time_complexity,
            space_complexity: p.space_complexity
          });
        }
      };

      const started = Date.now();
      const reply = await this.askForSolution(config, language, images, signal, onText);
      const text = reply.text;
      const timing = {
        captureMs: this.screenshotHelper.lastCaptureMs || 0,
        aiMs: Date.now() - started,
        firstTextMs: firstTextAt ? firstTextAt - started : 0,
        provider: config.apiProvider,
        model: reply.model,
        streamed: reply.streamed,
        imageKb: Math.round(images.reduce((n, b64) => n + b64.length * 0.75, 0) / 1024)
      };
      console.log("Screenshot solution timing:", JSON.stringify(timing));
      if (!text || !text.trim()) {
        return { success: false, error: "The AI sent back an empty answer. Try again." };
      }

      const parsed = parseSolveResponse(text);
      // The final statement replaces the streamed one (same text, now complete).
      problemSent = false;
      sendProblem(parsed.problem_statement);

      const data = {
        code: parsed.code,
        thoughts: parsed.thoughts,
        time_complexity: parsed.time_complexity,
        space_complexity: parsed.space_complexity,
        timing
      };
      this.screenshotHelper.clearExtraScreenshotQueue();
      mainWindow?.webContents.send("processing-status", { message: "Solution generated successfully", progress: 100 });
      mainWindow?.webContents.send(this.deps.PROCESSING_EVENTS.SOLUTION_SUCCESS, data);
      return { success: true, data };
    } catch (error: any) {
      if (axios.isCancel(error) || error?.name === "AbortError" || error?.name === "APIUserAbortError") {
        return { success: false, error: "Processing was canceled by the user." };
      }
      const status = error?.response?.status ?? error?.status;
      if (status === 401) {
        return { success: false, error: "Your session ended. Log in again with your Legion email." };
      } else if (status === 429) {
        return { success: false, error: "The AI provider is busy or the daily limit was reached. Try again later." };
      }
      console.error("Screenshot solution error:", error);
      return { success: false, error: error?.message || "Failed to process screenshots. Please try again." };
    }
  }

  /** One request to the chosen provider (through the Legion server). Returns the model's whole answer. */
  private async askForSolution(
    config: ReturnType<typeof configHelper.loadConfig>,
    language: string,
    images: string[],
    signal: AbortSignal,
    onText: (soFar: string) => void
  ): Promise<{ text: string; model: string; streamed: boolean }> {
    const prompt = solvePrompt(language);
    const model = config.solutionModel || config.extractionModel;
    const asked = Date.now();
    console.log(`[solve] asking ${config.apiProvider} (${model || "server default model"}) with ${images.length} image(s)`);

    if (config.apiProvider === "openai") {
      if (!this.openaiClient) this.initializeAIClient();
      if (!this.openaiClient) throw new Error("You're logged out. Log in with your Legion email to continue.");
      const res = await this.openaiClient.chat.completions.create(
        {
          model: model || "gpt-4o",
          messages: [
            { role: "system", content: SOLVE_SYSTEM },
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                ...images.map((data) => ({ type: "image_url" as const, image_url: { url: `data:image/png;base64,${data}` } }))
              ]
            }
          ],
          max_tokens: 4000,
          temperature: 0.2
        },
        { signal }
      );
      console.log(`[solve] OpenAI answered in ${Date.now() - asked} ms (${res.model}, not streamed)`);
      return { text: res.choices[0]?.message?.content || "", model: res.model || model || "", streamed: false };
    }

    if (config.apiProvider === "anthropic") {
      if (!this.anthropicClient) this.initializeAIClient();
      if (!this.anthropicClient) throw new Error("You're logged out. Log in with your Legion email to continue.");
      const res = await this.anthropicClient.messages.create(
        {
          model: model || "claude-sonnet-5-5",
          max_tokens: 4000,
          temperature: 0.2,
          system: SOLVE_SYSTEM,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                ...images.map((data) => ({
                  type: "image" as const,
                  source: { type: "base64" as const, media_type: "image/png" as const, data }
                }))
              ]
            }
          ]
        },
        { signal }
      );
      const text = res.content
        .filter((c) => c.type === "text")
        .map((c) => (c as { text: string }).text)
        .join("");
      console.log(`[solve] Claude answered in ${Date.now() - asked} ms (${res.model}, not streamed)`);
      return { text, model: res.model || model || "", streamed: false };
    }

    // Gemini
    if (!this.geminiApiKey) this.initializeAIClient();
    if (!this.geminiApiKey) throw new Error("You're logged out. Log in with your Legion email to continue.");
    const body = {
      systemInstruction: { parts: [{ text: SOLVE_SYSTEM }] },
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }, ...images.map((data) => ({ inlineData: { mimeType: "image/png", data } }))]
        }
      ],
      generationConfig: { temperature: 0.2, maxOutputTokens: 4000 }
    };
    const geminiModel = model || "gemini-3.8-flash";
    try {
      return { ...(await this.streamGemini(geminiModel, body, signal, onText)), streamed: true };
    } catch (err: any) {
      // A server from before streaming answers 404 here: ask the old way, in one piece.
      if (err?.fallback !== true) throw err;
      console.warn("[solve] the server is an older version without streaming: asking again without it (redeploy the server)");
    }
    const plainStarted = Date.now();
    const response = await this.serverAxios.post(
      `${apiUrl()}/gemini/v1beta/models/${geminiModel}:generateContent`,
      body,
      { signal, headers: { "x-goog-api-key": this.geminiApiKey as string } }
    );
    console.log(
      `[solve] Gemini answered in ${Date.now() - plainStarted} ms, not streamed` +
        `${response.headers?.["x-legion-timing"] ? ` (server: ${response.headers["x-legion-timing"]})` : ""}`
    );
    const data = response.data as GeminiResponse & { modelVersion?: string };
    const text = (data.candidates?.[0]?.content?.parts || [])
      .filter((p: any) => !p.thought)
      .map((p: any) => p.text || "")
      .join("");
    return { text, model: data.modelVersion || geminiModel, streamed: false };
  }

  private async streamGemini(
    model: string,
    body: unknown,
    signal: AbortSignal,
    onText: (soFar: string) => void
  ): Promise<{ text: string; model: string }> {
    const started = Date.now();
    const res = await authAwareFetch(`${apiUrl()}/gemini/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.geminiApiKey as string },
      body: JSON.stringify(body),
      signal
    });
    console.log(
      `[solve] server responded ${res.status} after ${Date.now() - started} ms` +
        `${res.headers.get("x-legion-timing") ? ` (server: ${res.headers.get("x-legion-timing")})` : ""}`
    );
    if (res.status === 404) {
      const text = await res.text().catch(() => "");
      if (/Unknown endpoint|not_found/i.test(text)) throw Object.assign(new Error("no streaming"), { fallback: true });
      throw Object.assign(new Error(serverMessage(text) || "The AI provider didn't answer."), { status: res.status });
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      throw Object.assign(new Error(serverMessage(text) || "The AI provider didn't answer. Try again."), { status: res.status });
    }
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    const sse = new SseReader();
    let full = "";
    let usedModel = model;
    const take = (events: unknown[]) => {
      for (const ev of events) {
        const version = (ev as { modelVersion?: string })?.modelVersion;
        if (version) usedModel = version;
        const err = geminiEventError(ev);
        if (err) throw new Error(err);
        const piece = geminiEventText(ev);
        if (piece) {
          if (!full) console.log(`[solve] first words after ${Date.now() - started} ms`);
          full += piece;
          onText(full);
        }
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      take(sse.push(decoder.decode(value, { stream: true })));
    }
    take(sse.push(decoder.decode()));
    take(sse.end());
    console.log(`[solve] Gemini finished after ${Date.now() - started} ms: ${full.length} characters, ${usedModel}, streamed`);
    return { text: full, model: usedModel };
  }

  private async processExtraScreenshotsHelper(
    screenshots: Array<{ path: string; data: string }>,
    signal: AbortSignal
  ) {
    try {
      const problemInfo = this.deps.getProblemInfo();
      const language = await this.getLanguage();
      const config = configHelper.loadConfig();
      const mainWindow = this.deps.getMainWindow();

      if (!problemInfo) {
        throw new Error("No problem info available");
      }

      // Update progress status
      if (mainWindow) {
        mainWindow.webContents.send("processing-status", {
          message: "Processing debug screenshots...",
          progress: 30
        });
      }

      // Prepare the images for the API call
      const imageDataList = screenshots.map(screenshot => screenshot.data);
      
      let debugContent;
      
      if (config.apiProvider === "openai") {
        if (!this.openaiClient) {
          return {
            success: false,
            error: "You're logged out. Log in with your Legion email to continue."
          };
        }
        
        const messages = [
          {
            role: "system" as const, 
            content: `You are a coding interview assistant helping debug and improve solutions. Analyze these screenshots which include either error messages, incorrect outputs, or test cases, and provide detailed debugging help.

Your response MUST follow this exact structure with these section headers (use ### for headers):
### Issues Identified
- List each issue as a bullet point with clear explanation

### Specific Improvements and Corrections
- List specific code changes needed as bullet points

### Optimizations
- List any performance optimizations if applicable

### Explanation of Changes Needed
Here provide a clear explanation of why the changes are needed

### Key Points
- Summary bullet points of the most important takeaways

If you include code examples, use proper markdown code blocks with language specification (e.g. \`\`\`java).`
          },
          {
            role: "user" as const,
            content: [
              {
                type: "text" as const, 
                text: `I'm solving this coding problem: "${problemInfo.problem_statement}" in ${language}. I need help with debugging or improving my solution. Here are screenshots of my code, the errors or test cases. Please provide a detailed analysis with:
1. What issues you found in my code
2. Specific improvements and corrections
3. Any optimizations that would make the solution better
4. A clear explanation of the changes needed` 
              },
              ...imageDataList.map(data => ({
                type: "image_url" as const,
                image_url: { url: `data:image/png;base64,${data}` }
              }))
            ]
          }
        ];

        if (mainWindow) {
          mainWindow.webContents.send("processing-status", {
            message: "Analyzing code and generating debug feedback...",
            progress: 60
          });
        }

        const debugResponse = await this.openaiClient.chat.completions.create({
          model: config.debuggingModel || "gpt-4o",
          messages: messages,
          max_tokens: 4000,
          temperature: 0.2
        });
        
        debugContent = debugResponse.choices[0].message.content;
      } else if (config.apiProvider === "gemini")  {
        if (!this.geminiApiKey) {
          return {
            success: false,
            error: "You're logged out. Log in with your Legion email to continue."
          };
        }
        
        try {
          const debugPrompt = `
You are a coding interview assistant helping debug and improve solutions. Analyze these screenshots which include either error messages, incorrect outputs, or test cases, and provide detailed debugging help.

I'm solving this coding problem: "${problemInfo.problem_statement}" in ${language}. I need help with debugging or improving my solution.

YOUR RESPONSE MUST FOLLOW THIS EXACT STRUCTURE WITH THESE SECTION HEADERS:
### Issues Identified
- List each issue as a bullet point with clear explanation

### Specific Improvements and Corrections
- List specific code changes needed as bullet points

### Optimizations
- List any performance optimizations if applicable

### Explanation of Changes Needed
Here provide a clear explanation of why the changes are needed

### Key Points
- Summary bullet points of the most important takeaways

If you include code examples, use proper markdown code blocks with language specification (e.g. \`\`\`java).
`;

          const geminiMessages = [
            {
              role: "user",
              parts: [
                { text: debugPrompt },
                ...imageDataList.map(data => ({
                  inlineData: {
                    mimeType: "image/png",
                    data: data
                  }
                }))
              ]
            }
          ];

          if (mainWindow) {
            mainWindow.webContents.send("processing-status", {
              message: "Analyzing code and generating debug feedback with Gemini...",
              progress: 60
            });
          }

          const response = await this.serverAxios.post(
            `${apiUrl()}/gemini/v1beta/models/${config.debuggingModel || "gemini-3.8-flash"}:generateContent`,
            {
              contents: geminiMessages,
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 4000
              }
            },
            { signal, headers: { "x-goog-api-key": this.geminiApiKey as string } }
          );

          const responseData = response.data as GeminiResponse;
          
          if (!responseData.candidates || responseData.candidates.length === 0) {
            throw new Error("Empty response from Gemini API");
          }
          
          debugContent = responseData.candidates[0].content.parts[0].text;
        } catch (error) {
          console.error("Error using Gemini API for debugging:", error);
          return {
            success: false,
            error: "Failed to process debug request with Gemini API. Please try again in a moment."
          };
        }
      } else if (config.apiProvider === "anthropic") {
        if (!this.anthropicClient) {
          return {
            success: false,
            error: "You're logged out. Log in with your Legion email to continue."
          };
        }
        
        try {
          const debugPrompt = `
You are a coding interview assistant helping debug and improve solutions. Analyze these screenshots which include either error messages, incorrect outputs, or test cases, and provide detailed debugging help.

I'm solving this coding problem: "${problemInfo.problem_statement}" in ${language}. I need help with debugging or improving my solution.

YOUR RESPONSE MUST FOLLOW THIS EXACT STRUCTURE WITH THESE SECTION HEADERS:
### Issues Identified
- List each issue as a bullet point with clear explanation

### Specific Improvements and Corrections
- List specific code changes needed as bullet points

### Optimizations
- List any performance optimizations if applicable

### Explanation of Changes Needed
Here provide a clear explanation of why the changes are needed

### Key Points
- Summary bullet points of the most important takeaways

If you include code examples, use proper markdown code blocks with language specification.
`;

          const messages = [
            {
              role: "user" as const,
              content: [
                {
                  type: "text" as const,
                  text: debugPrompt
                },
                ...imageDataList.map(data => ({
                  type: "image" as const,
                  source: {
                    type: "base64" as const,
                    media_type: "image/png" as const, 
                    data: data
                  }
                }))
              ]
            }
          ];

          if (mainWindow) {
            mainWindow.webContents.send("processing-status", {
              message: "Analyzing code and generating debug feedback with Claude...",
              progress: 60
            });
          }

          const response = await this.anthropicClient.messages.create({
            model: config.debuggingModel || "claude-3-7-sonnet-20250219",
            max_tokens: 4000,
            messages: messages,
            temperature: 0.2
          });
          
          debugContent = (response.content[0] as { type: 'text', text: string }).text;
        } catch (error: any) {
          console.error("Error using Anthropic API for debugging:", error);
          
          // Add specific handling for Claude's limitations
          if (error.status === 429) {
            return {
              success: false,
              error: "Claude API rate limit exceeded. Please wait a few minutes before trying again."
            };
          } else if (error.status === 413 || (error.message && error.message.includes("token"))) {
            return {
              success: false,
              error: "Your screenshots contain too much information for Claude to process. Switch to OpenAI or Gemini in settings which can handle larger inputs."
            };
          }
          
          return {
            success: false,
            error: "Failed to process debug request with Anthropic API. Please try again in a moment."
          };
        }
      }
      
      
      if (mainWindow) {
        mainWindow.webContents.send("processing-status", {
          message: "Debug analysis complete",
          progress: 100
        });
      }

      let extractedCode = "// Debug mode - see analysis below";
      const codeMatch = debugContent.match(/```(?:[a-zA-Z]+)?([\s\S]*?)```/);
      if (codeMatch && codeMatch[1]) {
        extractedCode = codeMatch[1].trim();
      }

      // Keep the Markdown headings the debug view uses; turn LaTeX math into plain text.
      let formattedDebugContent = cleanModelText(debugContent, { markdown: false });
      
      if (!debugContent.includes('# ') && !debugContent.includes('## ')) {
        formattedDebugContent = debugContent
          .replace(/issues identified|problems found|bugs found/i, '## Issues Identified')
          .replace(/code improvements|improvements|suggested changes/i, '## Code Improvements')
          .replace(/optimizations|performance improvements/i, '## Optimizations')
          .replace(/explanation|detailed analysis/i, '## Explanation');
      }

      const bulletPoints = formattedDebugContent.match(/(?:^|\n)[ ]*(?:[-*•]|\d+\.)[ ]+([^\n]+)/g);
      const thoughts = bulletPoints 
        ? bulletPoints.map(point => stripMarkdown(point.replace(/^[ ]*(?:[-*•]|\d+\.)[ ]+/, '')).trim()).slice(0, 5)
        : ["Debug analysis based on your screenshots"];
      
      const response = {
        code: extractedCode,
        debug_analysis: formattedDebugContent,
        thoughts: thoughts,
        time_complexity: "N/A - Debug mode",
        space_complexity: "N/A - Debug mode"
      };

      return { success: true, data: response };
    } catch (error: any) {
      console.error("Debug processing error:", error);
      return { success: false, error: error.message || "Failed to process debug request" };
    }
  }

  public cancelOngoingRequests(): void {
    let wasCancelled = false

    if (this.currentProcessingAbortController) {
      this.currentProcessingAbortController.abort()
      this.currentProcessingAbortController = null
      wasCancelled = true
    }

    if (this.currentExtraProcessingAbortController) {
      this.currentExtraProcessingAbortController.abort()
      this.currentExtraProcessingAbortController = null
      wasCancelled = true
    }

    this.deps.setHasDebugged(false)

    this.deps.setProblemInfo(null)

    const mainWindow = this.deps.getMainWindow()
    if (wasCancelled && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS)
    }
  }
}
