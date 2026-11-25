// Colours come from CSS variables that change with the colour scheme (electron/appearance.ts).
// "white" is the text colour and "black" the background, so text-white/80 or bg-white/10 work in
// every scheme; palette shades swap for darker ones in the light scheme.
const FAMILIES = ["red", "amber", "yellow", "green", "emerald", "sky", "blue", "gray", "zinc"]
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const themed = (name) => `rgb(var(--${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./src/**/*.{js,jsx,ts,tsx}", "./public/index.html"],
  theme: {
    extend: {
      colors: {
        white: themed("fg"),
        black: themed("bg"),
        // Panels: their own colour at the member's transparency (Settings → Look).
        surface: "rgb(var(--surface) / var(--panel-alpha, 1))",
        raised: themed("raised"),
        code: themed("code"),
        ...Object.fromEntries(FAMILIES.map((f) => [f, Object.fromEntries(SHADES.map((s) => [s, themed(`c-${f}-${s}`)]))])),
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"]
      },
      animation: {
        in: "in 0.2s ease-out",
        out: "out 0.2s ease-in",
        pulse: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        shimmer: "shimmer 2s linear infinite",
        "text-gradient-wave": "textGradientWave 2s infinite ease-in-out"
      },
      keyframes: {
        textGradientWave: {
          "0%": { backgroundPosition: "0% 50%" },
          "100%": { backgroundPosition: "200% 50%" }
        },
        shimmer: {
          "0%": {
            backgroundPosition: "200% 0"
          },
          "100%": {
            backgroundPosition: "-200% 0"
          }
        },
        in: {
          "0%": { transform: "translateY(100%)", opacity: 0 },
          "100%": { transform: "translateY(0)", opacity: 1 }
        },
        out: {
          "0%": { transform: "translateY(0)", opacity: 1 },
          "100%": { transform: "translateY(100%)", opacity: 0 }
        },
        pulse: {
          "0%, 100%": {
            opacity: 1
          },
          "50%": {
            opacity: 0.5
          }
        }
      }
    }
  },
  plugins: []
}
