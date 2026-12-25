import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ingestFolder } from "../../src/engine/ingest.ts";
import { pdf, tempDir, testEngine, zip } from "./helpers.ts";

const ingest = (folder: string, exclude: string[] = [], known = new Map<string, string>()) => ingestFolder(folder, exclude, known);
const one = async (files: Parameters<typeof tempDir>[0]) => (await ingest(tempDir(files)))[0]!;

const para = (text: string, style = "") => `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const docx = (body: string, styles = "") =>
  zip({ "word/document.xml": `<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`, ...(styles && { "word/styles.xml": `<w:styles xmlns:w="w">${styles}</w:styles>` }) });

const shape = (type: string, ...lines: string[]) =>
  `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${lines.map((l) => `<a:p>${l.startsWith(">") ? '<a:pPr lvl="1"/>' : ""}<a:r><a:t>${l.replace(/^>/, "")}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`;
const rels = (...r: [string, string, string][]) => `<Relationships>${r.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`).join("")}</Relationships>`;
/** Slide files are numbered against the running order on purpose. */
const deck = () =>
  zip({
    "ppt/presentation.xml": '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="r2"/><p:sldId id="257" r:id="r1"/></p:sldIdLst></p:presentation>',
    "ppt/_rels/presentation.xml.rels": rels(["r1", "slide", "slides/slide1.xml"], ["r2", "slide", "slides/slide2.xml"]),
    "ppt/slides/slide2.xml": `<p:sld>${shape("body", "A heap grows upwards &amp; never apologises.", ">It asks for more pages.")}${shape("title", "Heaps")}${shape("sldNum", "77")}</p:sld>`,
    "ppt/slides/_rels/slide2.xml.rels": rels(["n1", "notesSlide", "../notesSlides/notesSlide1.xml"]),
    "ppt/notesSlides/notesSlide1.xml": `<p:notes>${shape("body", "Mention brk here.")}${shape("sldNum", "1")}</p:notes>`,
    "ppt/slides/slide1.xml": `<p:sld>${shape("title", "Stacks")}${shape("body", "A stack grows downwards on most machines.")}</p:sld>`,
  });

describe("pdf", () => {
  const footer = (n: number) => ({ text: `Some Lecturer   ${n}/3`, x: 150, y: 5, size: 6 });
  const file = pdf([
    [{ text: "Allocators", x: 20, y: 270, size: 20 }, { text: "An allocator hands out blocks", x: 20, y: 240 }, { text: "from the heap.", x: 20, y: 228 }, footer(1)],
    [
      { text: "Freeing", x: 20, y: 270, size: 20 },
      { text: "void drop(void *p) {", x: 20, y: 240, mono: true },
      { text: "if (p)", x: 44, y: 228, mono: true },
      { text: "free(p);", x: 68, y: 216, mono: true },
      { text: "// ok", x: 128, y: 216, mono: true },
      { text: "}", x: 20, y: 204, mono: true },
      footer(2),
    ],
    [footer(3)],
  ]);

  it("reads pages with titles, line breaks and code indentation, without running footers", async () => {
    const doc = await one({ "05 L-P4 Heaps.pdf": file });
    expect(doc).toMatchObject({ docId: "05-l-p4-heaps", title: "05 L-P4 Heaps", type: "pdf", pages: 3 });
    expect(doc.chunks.map((c) => [c.id, c.locator, c.title])).toEqual([["05-l-p4-heaps#p1", "page 1", "Allocators"], ["05-l-p4-heaps#p2", "page 2", "Freeing"]]);
    expect(doc.chunks[0]!.text).toContain("An allocator hands out blocks\nfrom the heap.");
    expect(doc.chunks[1]!.text).toContain("void drop(void *p) {\n    if (p)\n        free(p);  // ok\n}");
    expect(doc.chunks.map((c) => c.text).join()).not.toContain("Lecturer");
  });
  it("names pages without text", async () => {
    expect(await one({ "a.pdf": file })).toMatchObject({ status: "partial", note: expect.stringMatching(/page 3 .*scanned/) });
  });
});

describe("pptx", () => {
  it("follows the running order and keeps titles, levels and speaker notes", async () => {
    const doc = await one({ "deck.pptx": await deck() });
    expect(doc).toMatchObject({ type: "pptx", pages: 2, status: "ok" });
    expect(doc.chunks.map((c) => [c.id, c.locator, c.title])).toEqual([["deck#s1", "slide 1", "Heaps"], ["deck#s2", "slide 2", "Stacks"]]);
    expect(doc.chunks[0]!.text).toBe("Heaps\nA heap grows upwards & never apologises.\n  It asks for more pages.\n\nSpeaker notes:\nMention brk here.");
  });
});

describe("docx", () => {
  it("splits at headings, also when style ids are localised", async () => {
    const body = para("Heaps", "berschrift1") + para("A heap is a pool of memory for blocks of any size and lifetime.") + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>size</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>16</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' + para("Stacks", "Heading2") + para("int x;") + para("    x = 1;") + para("Locals live here until the function returns, and not a moment longer.");
    const doc = await one({ "notes.docx": await docx(body, '<w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style>') });
    expect(doc.chunks.map((c) => [c.id, c.locator])).toEqual([["notes#h-heaps", "section Heaps"], ["notes#h-stacks", "section Stacks"]]);
    expect(doc.chunks[0]!.text).toContain("size | 16");
    expect(doc.chunks[1]!.text).toContain("int x;\n    x = 1;");
  });
});

describe("text", () => {
  it("splits markdown at headings but not inside code fences", async () => {
    const doc = await one({ "a.md": "# Locks\nA lock admits one thread at a time, and the rest wait their turn.\n```sh\n# not a heading\n  make\n```\n\nBarriers\n---\nA barrier holds every thread until the last one has arrived at it." });
    expect(doc.chunks.map((c) => c.locator)).toEqual(["section Locks", "section Barriers"]);
    expect(doc.chunks[0]!.text).toContain("# not a heading\n  make");
  });
  it("finds capital headings in plain text", async () => {
    const doc = await one({ "a.txt": "PAGE TABLES\nA page table maps virtual pages to physical frames, one entry per page.\n\nTLB MISSES\nA miss costs a walk through the page table, which is several memory reads." });
    expect(doc.chunks.map((c) => c.title)).toEqual(["PAGE TABLES", "TLB MISSES"]);
  });
  it("splits only long sections, and every part stays findable", async () => {
    const paragraphs = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} explains one more thing about paging.`);
    const doc = await one({ "a.md": `# Paging\n${paragraphs.join("\n\n")}` });
    expect(doc.chunks.map((c) => c.id)).toEqual(["a#h-paging", "a#h-paging.2"]);
    expect(Math.max(...doc.chunks.map((c) => c.text.length))).toBeLessThanOrEqual(1800);
    for (const p of paragraphs) expect(doc.chunks.some((c) => c.text.includes(p))).toBe(true);
  });
});

describe("folder", () => {
  const text = (topic: string) => `# ${topic}\nThis file says something worth reading about ${topic}.`;

  it("reports unknown, corrupt and duplicate files without stopping", async () => {
    const docs = await ingest(tempDir({ "a.md": text("a"), "b copy.md": text("a"), "bad.pdf": "not a pdf", "bad.pptx": "nope", "bad.docx": await zip({ "x.xml": "<x/>" }), "bin.txt": "a\0b", "old.ppt": "x", "sheet.xlsx": "x" }));
    const by = Object.fromEntries(docs.map((d) => [d.path, d]));
    expect(by["a.md"]).toMatchObject({ status: "ok", sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(by["b copy.md"]).toMatchObject({ status: "skipped", note: 'Same content as "a.md".', chunks: [] });
    for (const p of ["bad.pdf", "bad.pptx", "bad.docx", "bin.txt"]) expect(by[p], p).toMatchObject({ status: "unreadable", note: expect.stringContaining("Could not be read") });
    expect(by["old.ppt"]).toMatchObject({ status: "skipped", note: expect.stringContaining("Save it as .pptx") });
    expect(by["sheet.xlsx"]!.status).toBe("skipped");
  });
  it("honours exclude, whatever the case or slashes", async () => {
    const dir = tempDir({ "keep.md": text("k"), "Past Finals/2020.md": text("f"), "week1/draft.md": text("d") });
    expect((await ingest(dir, ["past finals", "WEEK1\\draft", " "])).map((d) => d.path)).toEqual(["keep.md"]);
  });
  it("does not follow links out of the folder", async () => {
    const outside = tempDir({ "secret.md": text("secret") });
    const dir = tempDir({ "a.md": text("a") });
    symlinkSync(outside, join(dir, "link"), "junction");
    expect((await ingest(dir)).map((d) => d.path)).toEqual(["a.md"]);
  });
  it("keeps chunk ids when files are added or changed", async () => {
    const { engine } = testEngine();
    const dir = tempDir({ "b/notes.md": text("Heaps") });
    const first = await engine.createCourse({ folder: dir, title: "C" });
    expect(first.docs[0]!.docId).toBe("b-notes");
    mkdirSync(join(dir, "a"));
    writeFileSync(join(dir, "a", "x.md"), text("Other"));
    // Sorts first and wants the same id.
    writeFileSync(join(dir, "b notes.md"), text("Collision"));
    writeFileSync(join(dir, "b", "notes.md"), text("Heaps") + " And more.");
    const second = await engine.createCourse({ folder: dir, title: "C" });
    expect(second.courseId).toBe(first.courseId);
    expect(second.docs.find((d) => d.path === "b/notes.md")!.docId).toBe("b-notes");
    expect(engine.search("c", "Heaps And more")[0]!.chunkId).toBe("b-notes#h-heaps");
    expect(new Set(second.docs.map((d) => d.docId)).size).toBe(3);
  });
  it("explains a folder it cannot use", async () => {
    const { engine } = testEngine();
    await expect(engine.createCourse({ folder: join(tempDir(), "gone"), title: "C" })).rejects.toMatchObject({ code: "bad_folder" });
    await expect(engine.createCourse({ folder: tempDir({ "a.xlsx": "x" }), title: "C" })).rejects.toMatchObject({ code: "nothing_readable" });
    expect(engine.listCourses()).toEqual([]);
  });
});

describe("search", () => {
  it("ranks, falls back to any word, and treats the query as plain text", async () => {
    const { engine } = testEngine();
    const { courseId } = await engine.createCourse({ title: "C", folder: tempDir({ "a.md": "# Locks\nA mutex protects shared state from two threads at once.\n# Pipes\nA pipe carries bytes from one process to another process." }) });
    const ids = (q: string) => engine.search(courseId, q).map((h) => h.chunkId);
    expect(ids("mutex threads")).toEqual(["a#h-locks"]);
    expect(ids("mutex process")).toHaveLength(2);
    expect(engine.search(courseId, "pipe")[0]).toMatchObject({ docTitle: "a", locator: "section Pipes", score: expect.any(Number) });
    for (const q of ['"foo AND (', "NEAR(", "a* OR", "text:mutex", "^", "-pipe", "'; DROP TABLE chunks; --", "", "AND", "\0"]) expect(() => ids(q), q).not.toThrow();
    expect(ids('mutex" OR "')).toContain("a#h-locks");
  });
});
