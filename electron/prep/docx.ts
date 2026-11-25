// Plain text out of a .docx (a zip of XML) without a heavy dependency.
import JSZip from "jszip"

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** WordprocessingML (word/document.xml) → text: one line per paragraph, table rows as "a | b". */
export function documentXmlToText(xml: string): string {
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<\/w:p>|<w:tc\b[^>]*>|<\/w:tc>|<\/w:tr>/g
  const lines: string[] = []
  let para = ""
  let cell: string[] | null = null
  let row: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    const tok = m[0]
    if (m[1] !== undefined) para += decodeXml(m[1])
    else if (tok === "<w:tab/>") para += "\t"
    else if (tok === "<w:br/>") para += "\n"
    else if (tok === "</w:p>") {
      if (cell) cell.push(para.trim())
      else lines.push(para)
      para = ""
    } else if (tok.startsWith("<w:tc")) cell = []
    else if (tok === "</w:tc>") {
      row.push((cell || []).filter(Boolean).join(" "))
      cell = null
    } else if (tok === "</w:tr>") {
      lines.push(row.join(" | "))
      row = []
    }
  }
  if (para) lines.push(para)
  return lines
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export async function extractDocxText(data: Uint8Array | ArrayBuffer | Buffer): Promise<string> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(data)
  } catch {
    throw new Error("This doesn't look like a Word (.docx) file.")
  }
  const doc = zip.file("word/document.xml")
  if (!doc) throw new Error("This Word file has no document text.")
  return documentXmlToText(await doc.async("string"))
}
