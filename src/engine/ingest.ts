/** Reads a course folder into documents and citable chunks. One bad file never stops the rest. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, join, posix, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";
import type { DocReport } from "./api.ts";

export interface Chunk {
  id: string;
  /** Position in the document, used to find neighbours. */
  ord: number;
  locator: string;
  title: string;
  text: string;
}
export interface ParsedDoc extends Omit<DocReport, "chunks"> {
  sha256: string;
  chunks: Chunk[];
}
/** One page, slide or section before splitting. */
interface Page {
  key: string;
  locator: string;
  title: string;
  text: string;
}

const MAX_CHUNK = 1800;
const MAX_FILE_BYTES = 200 * 1024 * 1024;
/** Fewer visible characters than this on a page usually means a scan or a bare picture. */
const SPARSE = 25;

const READERS: Record<string, { type: DocReport["type"]; read: (data: Buffer) => Page[] | Promise<Page[]> }> = {
  ".pdf": { type: "pdf", read: readPdf },
  ".pptx": { type: "pptx", read: readPptx },
  ".docx": { type: "docx", read: readDocx },
  ".md": { type: "md", read: (data) => sections(decode(data), true) },
  ".txt": { type: "txt", read: (data) => sections(decode(data), false) },
};

export async function ingestFolder(folder: string, exclude: string[], knownIds: Map<string, string>): Promise<ParsedDoc[]> {
  const root = realpathSync(folder);
  const skip = exclude.map((e) => e.trim().replaceAll("\\", "/").toLowerCase()).filter(Boolean);
  const files = walk(root)
    .map((file) => ({ file, path: relative(root, file).split(sep).join("/") }))
    .filter(({ path }) => !skip.some((s) => path.toLowerCase().includes(s)))
    .sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));

  const ids = new Set(knownIds.values());
  const seen = new Map<string, string>();
  const docs: ParsedDoc[] = [];
  for (const { file, path } of files) {
    const ext = extname(file).toLowerCase();
    const title = basename(file, extname(file));
    let docId = knownIds.get(path);
    if (!docId) {
      docId = slug(path.slice(0, path.length - ext.length)) || "doc";
      if (docId.length > 80 || ids.has(docId)) docId = `${docId.slice(0, 73)}-${sha(path).slice(0, 6)}`;
      ids.add(docId);
    }
    const reader = READERS[ext];
    // DocReport has no "other" type, so unsupported files are listed as txt with status "skipped".
    const doc: ParsedDoc = { docId, title, path, type: reader?.type ?? "txt", pages: 0, status: "skipped", sha256: "", chunks: [] };
    docs.push(doc);
    if (!reader) {
      doc.note = `Unsupported file type ${ext || "(none)"}.${ext === ".ppt" || ext === ".doc" ? ` Save it as ${ext}x to include it.` : ""}`;
      continue;
    }
    if (statSync(file).size > MAX_FILE_BYTES) {
      doc.note = "Larger than 200 MB.";
      continue;
    }
    try {
      const data = readFileSync(file);
      doc.sha256 = sha(data);
      const pages = (await reader.read(data)).map((p) => ({ ...p, text: clean(p.text), title: clean(p.title).replace(/\s+/g, " ").trim().slice(0, 100) }));
      doc.pages = pages.length;
      const contentKey = sha(pages.map((p) => p.text.replace(/\s+/g, "")).join("\f"));
      const twin = seen.get(contentKey);
      if (twin && pages.some((p) => p.text)) {
        doc.note = `Same content as "${twin}".`;
        continue;
      }
      seen.set(contentKey, path);
      doc.chunks = chunk(docId, pages);
      const sparse = pages.filter((p) => p.text.replace(/\s/g, "").length < SPARSE);
      doc.status = sparse.length || !pages.length ? "partial" : "ok";
      if (!pages.length) doc.note = "No text found.";
      else if (sparse.length) doc.note = `Almost no text on ${listed(sparse.map((p) => p.locator))} (likely scanned or image-only).`;
    } catch (e) {
      doc.status = "unreadable";
      doc.note = `Could not be read: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200);
    }
  }
  return docs;
}

export const sha = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
export const slug = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Symlinks and junctions are not followed, so nothing outside the folder is reachable. */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") || e.name.startsWith("~$") || e.name === "node_modules" || e.isSymbolicLink()) return [];
    const full = join(dir, e.name);
    return e.isDirectory() ? walk(full) : e.isFile() ? [full] : [];
  });
}

/** "pages 3, 4, 5" from ["page 3", "page 4", "page 5"]. */
function listed(locators: string[]): string {
  const [kind] = locators[0]!.split(" ");
  const names = locators.map((l) => l.slice(kind!.length + 1));
  return `${kind}${names.length > 1 ? "s" : ""} ${names.slice(0, 20).join(", ")}${names.length > 20 ? ` and ${names.length - 20} more` : ""}`;
}

function clean(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC"))
    .replace(/\u00A0/g, " ")
    .replace(/[\u0000-\u0008\u000B-\u001F\u00AD\u200B\uFEFF]/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+|\s+$/g, "");
}

function chunk(docId: string, pages: Page[]): Chunk[] {
  const out: Chunk[] = [];
  for (const p of pages) {
    const parts = split(p.text);
    parts.forEach((text, i) => {
      const part = i ? `.${i + 1}` : "";
      out.push({ id: `${docId}#${p.key}${part}`, ord: out.length, locator: p.locator + (parts.length > 1 ? ` (part ${i + 1})` : ""), title: p.title, text });
    });
  }
  return out;
}

/** Cuts at the last blank line, else the last line break, else the last space before the limit. */
function split(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_CHUNK) {
    const head = rest.slice(0, MAX_CHUNK);
    const at = [head.lastIndexOf("\n\n"), head.lastIndexOf("\n"), head.lastIndexOf(" ")].find((i) => i > MAX_CHUNK / 3) ?? MAX_CHUNK;
    parts.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).replace(/^ ?\n*/, "");
  }
  if (rest.trim()) parts.push(rest);
  return parts;
}

// ---------------------------------------------------------------- pdf

interface Segment { str: string; x: number; end: number; mono: boolean }
interface Line { segs: Segment[]; y: number; h: number; mono: boolean; text: string }

async function readPdf(data: Buffer): Promise<Page[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const assets = pathToFileURL(dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"))).href;
  const task = getDocument({ data: new Uint8Array(data), verbosity: 0, useSystemFonts: true, cMapUrl: `${assets}/cmaps/`, standardFontDataUrl: `${assets}/standard_fonts/` });
  try {
    const pdf = await task.promise;
    const pages: { lines: Line[]; bottom: number; height: number }[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items, styles } = await page.getTextContent();
      const [, bottom = 0, , top = 0] = page.view;
      pages.push({ lines: pdfLines(items.filter((i) => "str" in i), styles), bottom, height: top - bottom });
      page.cleanup();
    }
    // Running headers and footers: same text (page numbers aside) in the page margin of most pages.
    const isMargin = (l: Line, p: (typeof pages)[number]) => Math.abs((l.y - p.bottom) / p.height - 0.5) > 0.42;
    const key = (l: Line) => l.text.replace(/\d+/g, "#").replace(/\s+/g, "");
    const count = new Map<string, number>();
    for (const p of pages) for (const k of new Set(p.lines.filter((l) => isMargin(l, p)).map(key))) count.set(k, (count.get(k) ?? 0) + 1);
    const repeated = Math.max(3, pages.length / 2);
    return pages.map((p, i) => {
      const lines = p.lines.filter((l) => !(isMargin(l, p) && count.get(key(l))! >= repeated));
      return { key: `p${i + 1}`, locator: `page ${i + 1}`, title: pdfTitle(lines), text: joinLines(lines) };
    });
  } finally {
    await task.destroy();
  }
}

/** The first run of lines in the largest size on the page, or just the first line when all are equal. */
function pdfTitle(lines: Line[]): string {
  const biggest = Math.max(0, ...lines.map((l) => l.h));
  const isBig = (l: Line) => l.h > biggest * 0.95;
  const start = lines.findIndex(isBig);
  if (start < 0 || lines.every(isBig)) return lines[0]?.text ?? "";
  const length = lines.slice(start, start + 3).findIndex((l) => !isBig(l));
  return lines.slice(start, length < 0 ? start + 3 : start + length).map((l) => l.text).join(" ");
}

/** Keeps the drawing order of the file, which follows columns better than sorting by position. */
function pdfLines(items: { str: string; transform: number[]; width: number; height: number; fontName: string; hasEOL: boolean }[], styles: Record<string, { fontFamily: string }>): Line[] {
  const lines: Line[] = [];
  let line: Line | undefined;
  for (const item of items) {
    const [x, y] = [item.transform[4]!, item.transform[5]!];
    if (item.str) {
      const last = line?.segs.at(-1);
      if (!line || !last || Math.abs(y - line.y) > 0.5 * (line.h || item.height) || x < last.end - Math.max(line.h, 4)) {
        line = { segs: [], y, h: 0, mono: true, text: "" };
        lines.push(line);
      }
      const mono = styles[item.fontName]?.fontFamily === "monospace";
      line.segs.push({ str: item.str, x, end: x + item.width, mono });
      if (item.str.trim()) {
        line.h = Math.max(line.h, item.height);
        line.mono &&= mono;
      }
    }
    if (item.hasEOL) line = undefined;
  }
  const kept = lines.filter((l) => l.segs.some((s) => s.str.trim()));
  for (let i = 0; i < kept.length; ) {
    // A run of monospaced lines going down the page is one code block with a shared left edge.
    let end = i + 1;
    if (kept[i]!.mono) while (end < kept.length && kept[end]!.mono && kept[end]!.y < kept[end - 1]!.y) end++;
    const block = kept.slice(i, end);
    const left = Math.min(...block.map((l) => l.segs[0]!.x));
    for (const l of block) l.text = l.mono ? codeText(l, left) : proseText(l);
    i = end;
  }
  return kept;
}

function codeText(line: Line, left: number): string {
  const segs = line.segs.filter((s) => s.str.trim());
  const charWidth = (segs[0]!.end - segs[0]!.x) / segs[0]!.str.length || 1;
  return segs.reduce((text, s) => text.padEnd(Math.round((s.x - left) / charWidth)) + s.str, "");
}

function proseText(line: Line): string {
  let text = "";
  let end = line.segs[0]!.x;
  for (const s of line.segs) {
    const gap = s.x - end;
    if (text && gap > line.h * 0.15 && !/\s$/.test(text) && !/^\s/.test(s.str)) text += gap > line.h * 2 ? "   " : " ";
    text += s.str;
    end = s.end;
  }
  return text.trim();
}

function joinLines(lines: Line[]): string {
  return lines.reduce((text, l, i) => {
    const prev = lines[i - 1];
    if (!prev) return l.text;
    const drop = prev.y - l.y;
    return text + (drop < 0 || drop > 2 * Math.max(prev.h, l.h) ? "\n\n" : "\n") + l.text;
  }, "");
}

// ---------------------------------------------------------------- office xml

type Xml = Record<string, unknown>;
const xml = new XMLParser({ preserveOrder: true, ignoreAttributes: false, trimValues: false, parseTagValue: false, htmlEntities: true });
const tagOf = (n: Xml) => Object.keys(n).find((k) => k !== ":@") ?? "";
const local = (n: Xml) => tagOf(n).split(":").pop()!;
const kids = (n: Xml) => (Array.isArray(n[tagOf(n)]) ? (n[tagOf(n)] as Xml[]) : []);
const attr = (n: Xml | undefined, name: string) => (n?.[":@"] as Record<string, string> | undefined)?.[`@_${name}`];
const all = (nodes: Xml[], name: string): Xml[] => nodes.flatMap((n) => (local(n) === name ? [n] : all(kids(n), name)));

/** Properties, deleted text, field codes and the duplicate drawing kept for old Office versions. */
const SILENT = new Set(["pPr", "rPr", "delText", "instrText", "Fallback"]);

function textOf(nodes: Xml[], skip: (n: Xml) => boolean = () => false): string {
  return nodes
    .map((n) => {
      const tag = local(n);
      if (SILENT.has(tag) || skip(n)) return "";
      if (tag === "t") return kids(n).map((k) => String(k["#text"] ?? "")).join("");
      if (tag === "tab") return "\t";
      if (tag === "br" || tag === "cr") return "\n";
      const inner = textOf(kids(n), skip);
      if (tag === "p") return "  ".repeat(Number(attr(kids(n).find((k) => local(k) === "pPr"), "lvl") ?? 0)) + inner + "\n";
      if (tag === "tc") return inner.trim().replace(/\n+/g, " ") + " | ";
      if (tag === "tr") return inner.replace(/ \| $/, "") + "\n";
      return inner;
    })
    .join("");
}

async function openZip(data: Buffer) {
  const zip = await JSZip.loadAsync(data);
  return async (path: string): Promise<Xml[] | undefined> => {
    const text = await zip.file(path)?.async("string");
    return text === undefined ? undefined : (xml.parse(text) as Xml[]);
  };
}

async function readPptx(data: Buffer): Promise<Page[]> {
  const part = await openZip(data);
  const deck = await part("ppt/presentation.xml");
  if (!deck) throw new Error("not a PowerPoint file");
  const relations = async (path: string) => all((await part(posix.join(posix.dirname(path), "_rels", `${posix.basename(path)}.rels`))) ?? [], "Relationship");
  const target = (from: string, rel: Xml | undefined) => {
    const t = attr(rel, "Target") ?? "";
    return t.startsWith("/") ? t.slice(1) : posix.join(posix.dirname(from), t);
  };
  const placeholder = (n: Xml) => (local(n) === "sp" ? attr(all(kids(n), "ph")[0], "type") : undefined) ?? "";
  const isTitle = (n: Xml) => /^(title|ctrTitle)$/.test(placeholder(n));
  const isChrome = (n: Xml) => /^(sldNum|dt|ftr|hdr|sldImg)$/.test(placeholder(n));

  const deckRels = await relations("ppt/presentation.xml");
  const pages: Page[] = [];
  for (const [i, ref] of all(deck, "sldId").entries()) {
    const path = target("ppt/presentation.xml", deckRels.find((r) => attr(r, "Id") === attr(ref, "r:id")));
    const slide = (await part(path)) ?? [];
    const title = textOf(all(slide, "sp").filter(isTitle)).trim();
    const body = textOf(slide, (n) => isTitle(n) || isChrome(n));
    const notesRel = (await relations(path)).find((r) => attr(r, "Type")?.endsWith("/notesSlide"));
    const notes = notesRel ? textOf((await part(target(path, notesRel))) ?? [], isChrome).trim() : "";
    const text = [title, body, notes && `Speaker notes:\n${notes}`].filter(Boolean).join("\n");
    pages.push({ key: `s${i + 1}`, locator: `slide ${i + 1}`, title: title || body.trim().split("\n")[0]!, text });
  }
  return pages;
}

async function readDocx(data: Buffer): Promise<Page[]> {
  const part = await openZip(data);
  const doc = await part("word/document.xml");
  if (!doc) throw new Error("not a Word file");
  // Style ids are localised ("berschrift1"); the built-in names are not.
  const headingStyles = new Set(
    all((await part("word/styles.xml")) ?? [], "style")
      .filter((s) => /^(heading \d|title)$/i.test(attr(kids(s).find((k) => local(k) === "name"), "w:val") ?? ""))
      .map((s) => attr(s, "w:styleId")),
  );
  const isHeading = (p: Xml) => {
    const style = attr(all(kids(p).filter((k) => local(k) === "pPr"), "pStyle")[0], "w:val");
    return style !== undefined && (headingStyles.has(style) || /^(Heading\d|Title)$/i.test(style));
  };
  const body = all(doc, "body").flatMap(kids);
  return toSections(body.map((n) => ({ text: textOf([n]).replace(/\n$/, ""), heading: local(n) === "p" && isHeading(n) })));
}

// ---------------------------------------------------------------- plain text

function decode(data: Buffer): string {
  const utf16 = data[0] === 0xff && data[1] === 0xfe;
  const text = new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(data);
  if (text.includes("\0")) throw new Error("binary data in a text file");
  return text;
}

/** Markdown uses # headings. Both formats use underlined headings; plain text also uses ALL-CAPS lines. */
function sections(text: string, markdown: boolean): Page[] {
  const lines = text.split(/\r\n?|\n/);
  let fenced = false;
  return toSections(
    lines.map((line, i) => {
      if (markdown && /^\s*(```|~~~)/.test(line)) fenced = !fenced;
      const underlined = /^(={3,}|-{3,})\s*$/.test(lines[i + 1] ?? "") && /^\S.{0,79}$/.test(line) && !/^([-=>|#]|---)/.test(line) && !lines[i - 1]?.trim();
      const marked = markdown ? /^#{1,6}\s+\S/.test(line) : /^[A-Z0-9][A-Z0-9 .,:&()/-]{3,59}$/.test(line) && /[A-Z]{3}/.test(line);
      return { text: line, heading: !fenced && (underlined || marked) };
    }),
  );
}

function toSections(blocks: { text: string; heading: boolean }[]): Page[] {
  const pages: Page[] = [];
  const used = new Map<string, number>();
  for (const { text, heading } of blocks) {
    if (heading && text.trim()) {
      const title = text.replace(/^#+\s*|\s*#*\s*$/g, "").trim();
      const base = slug(title).slice(0, 30).replace(/-$/, "") || "section";
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      pages.push({ key: `h-${base}${n > 1 ? `~${n}` : ""}`, locator: `section ${title.slice(0, 60)}`, title, text });
    } else if (pages.length) pages.at(-1)!.text += `\n${text}`;
    else if (text.trim()) pages.push({ key: "h", locator: "section Start", title: text.trim().split("\n")[0]!, text });
  }
  // A bare heading above a subheading is structure, not a scan: fold it into what follows.
  return pages.reduceRight<Page[]>((out, p) => {
    if (out[0] && p.text.replace(/\s/g, "").length < 80 && !p.text.trim().includes("\n")) out[0] = { ...out[0], text: `${p.text}\n${out[0].text}` };
    else out.unshift(p);
    return out;
  }, []);
}
