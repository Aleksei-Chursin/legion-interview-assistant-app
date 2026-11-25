// Highlighted code in the colours of the current scheme (Settings → Look).
import React from "react"
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter"
import { a11yDark, dracula, oneLight } from "react-syntax-highlighter/dist/esm/styles/prism"
import { useAppearance } from "../../lib/appearance"

// a11yDark is built to meet WCAG AA contrast; oneLight is the light counterpart of the default.
const STYLES = { dark: dracula, light: oneLight, contrast: a11yDark }

export function CodeBlock({ code, language }: { code: string; language: string }) {
  const { resolved } = useAppearance()
  return (
    <SyntaxHighlighter
      showLineNumbers
      language={language === "golang" ? "go" : language}
      style={STYLES[resolved]}
      customStyle={{
        maxWidth: "100%",
        margin: 0,
        padding: "1rem",
        whiteSpace: "pre-wrap",
        wordBreak: "break-all",
        backgroundColor: resolved === "contrast" ? "rgb(var(--code))" : "rgb(var(--code) / 0.5)"
      }}
      wrapLongLines={true}
    >
      {code}
    </SyntaxHighlighter>
  )
}
