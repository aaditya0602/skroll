/** Regenerates the demo .pptx and .docx: `node fixtures/demo/make-office-files.ts` */
import { writeFile } from "node:fs/promises";
import JSZip from "jszip";

const slides: { title: string; body: string[]; notes: string }[] = [
  {
    title: "Lecture 2: Hashing",
    body: [
      "A hash table computes where a key belongs instead of searching for it.",
      "A hash function turns a key into a slot number, for example h(k) = k mod 7.",
      "With a good hash function and spare room, a lookup takes constant time on average.",
    ],
    notes: "Open with a coat check: the ticket number tells the attendant which hook to go to, so nobody rummages through every coat.",
  },
  {
    title: "Collisions",
    body: [
      "A collision happens when two different keys hash to the same slot.",
      "If there are more keys than slots, at least two keys must share a slot.",
    ],
    notes: "Collisions are not a bug in the hash function. They are unavoidable whenever there are more possible keys than slots.",
  },
  {
    title: "Chaining",
    body: [
      "Chaining keeps a small list in each slot and appends colliding keys to that list.",
      "A lookup hashes the key and then compares only against the keys in that one list.",
    ],
    notes: "With keys 10, 22, 31, 4, 15 and 28 in 7 slots, the longest chain holds only two keys.",
  },
  {
    title: "Linear probing",
    body: [
      "Linear probing puts a colliding key in the next free slot, wrapping around at the end.",
      "A lookup follows the same path and stops at the key or at an empty slot.",
      "Deleting a key by simply emptying its slot can cut a probe path, so tables mark it as deleted instead.",
    ],
    notes: "Ask the room what goes wrong if we delete 10 and leave slot 3 empty: a later search for 31 stops too early.",
  },
  {
    title: "Load factor",
    body: [
      "The load factor is the number of keys divided by the number of slots.",
      "As the load factor grows, collisions become more common, so tables are resized and every key is rehashed.",
    ],
    notes: "If every key lands in the same slot, lookup degrades to a linear search.",
  },
];

const lecture3: [style: "Title" | "Heading1" | "Normal", text: string][] = [
  ["Title", "Lecture 3: Loss and gradients"],
  ["Heading1", "Scoring mistakes"],
  ["Normal", "A loss function turns a model's mistakes into a single number, and learning means making that number smaller."],
  ["Normal", "Adding up signed errors is useless, because positive and negative errors cancel."],
  ["Normal", "Squared loss averages the squares of the errors, so one large error counts for far more than several small ones."],
  ["Normal", "Absolute loss averages the sizes of the errors, so it is much less disturbed by a single outlier."],
  ["Normal", "For a single constant prediction, squared loss is minimised by the mean and absolute loss by the median."],
  ["Heading1", "Gradient descent"],
  ["Normal", "The gradient is the slope of the loss: it points in the direction in which the loss increases fastest."],
  ["Normal", "Gradient descent repeatedly takes a step against the gradient: new w = w minus the learning rate times the gradient."],
  ["Normal", "For the loss L(w) = (w - 3)^2 the gradient is 2(w - 3), which is zero at the minimum w = 3."],
  ["Normal", "The steps shrink by themselves near a minimum, because the slope there is close to zero."],
  ["Heading1", "The learning rate"],
  ["Normal", "The learning rate sets how far each step goes."],
  ["Normal", "If the rate is too small, progress is correct but slow."],
  ["Normal", "If the rate is too large, each step overshoots the minimum and the loss can grow without bound."],
  ["Normal", "For L(w) = (w - 3)^2 each step multiplies the distance to 3 by 1 - 2r, where r is the learning rate."],
  ["Normal", "With r = 0.25 the distance halves every step, so, as in binary search, the number of steps grows with the logarithm of the precision you want."],
];

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const CT = "application/vnd.openxmlformats-officedocument.";
const rels = (...r: [type: string, target: string][]) =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.map(([t, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}${t}" Target="${target}"/>`).join("")}</Relationships>`;
const types = (parts: [path: string, type: string][]) =>
  `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([p, t]) => `<Override PartName="/${p}" ContentType="${CT}${t}+xml"/>`).join("")}</Types>`;

async function pack(files: Record<string, string>): Promise<Uint8Array> {
  const zip = new JSZip();
  // Fixed date so regenerating gives identical bytes.
  for (const [path, body] of Object.entries(files)) zip.file(path, body, { date: new Date("2027-01-01T00:00:00Z"), createFolders: false });
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

const shape = (n: number, ph: string, y: number, h: number, paragraphs: string[]) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="Text ${n}"/><p:cNvSpPr/><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="${y}"/><a:ext cx="8229600" cy="${h}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs.map((t) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${esc(t)}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`;
const tree = (shapes: string) =>
  `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;
const CLR_MAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';

function theme(): string {
  const colors = ["dk1:000000", "lt1:FFFFFF", "dk2:1F2937", "lt2:F3F4F6", "accent1:2563EB", "accent2:DC2626", "accent3:059669", "accent4:D97706", "accent5:7C3AED", "accent6:0891B2", "hlink:1D4ED8", "folHlink:6D28D9"]
    .map((c) => c.split(":"))
    .map(([n, v]) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`)
    .join("");
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const three = (x: string) => x.repeat(3);
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  return `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Plain"><a:themeElements><a:clrScheme name="Plain">${colors}</a:clrScheme><a:fontScheme name="Plain"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${three(fill)}</a:fillStyleLst><a:lnStyleLst>${three(`<a:ln w="9525">${fill}</a:ln>`)}</a:lnStyleLst><a:effectStyleLst>${three("<a:effectStyle><a:effectLst/></a:effectStyle>")}</a:effectStyleLst><a:bgFillStyleLst>${three(fill)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

export function buildPptx(): Promise<Uint8Array> {
  const files: Record<string, string> = {
    "_rels/.rels": rels(["officeDocument", "ppt/presentation.xml"]),
    "ppt/presentation.xml": `${XML}<p:presentation ${NS_P}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${3 + i}"/>`).join("")}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": rels(
      ["slideMaster", "slideMasters/slideMaster1.xml"],
      ["notesMaster", "notesMasters/notesMaster1.xml"],
      ...slides.map((_, i): [string, string] => ["slide", `slides/slide${i + 1}.xml`]),
    ),
    "ppt/theme/theme1.xml": theme(),
    "ppt/theme/theme2.xml": theme(),
    "ppt/slideMasters/slideMaster1.xml": `${XML}<p:sldMaster ${NS_P}>${tree("")}<p:clrMap ${CLR_MAP}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels(["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]),
    "ppt/slideLayouts/slideLayout1.xml": `${XML}<p:sldLayout ${NS_P} type="obj">${tree("")}</p:sldLayout>`,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels(["slideMaster", "../slideMasters/slideMaster1.xml"]),
    "ppt/notesMasters/notesMaster1.xml": `${XML}<p:notesMaster ${NS_P}>${tree("")}<p:clrMap ${CLR_MAP}/></p:notesMaster>`,
    "ppt/notesMasters/_rels/notesMaster1.xml.rels": rels(["theme", "../theme/theme2.xml"]),
  };
  const parts: [string, string][] = [
    ["ppt/presentation.xml", "presentationml.presentation.main"],
    ["ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster"],
    ["ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout"],
    ["ppt/notesMasters/notesMaster1.xml", "presentationml.notesMaster"],
    ["ppt/theme/theme1.xml", "theme"],
    ["ppt/theme/theme2.xml", "theme"],
  ];
  slides.forEach((s, i) => {
    const n = i + 1;
    files[`ppt/slides/slide${n}.xml`] = `${XML}<p:sld ${NS_P}>${tree(shape(2, 'type="title"', 274638, 1143000, [s.title]) + shape(3, 'idx="1"', 1600200, 4525963, s.body))}</p:sld>`;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = rels(["slideLayout", "../slideLayouts/slideLayout1.xml"], ["notesSlide", `../notesSlides/notesSlide${n}.xml`]);
    files[`ppt/notesSlides/notesSlide${n}.xml`] = `${XML}<p:notes ${NS_P}>${tree(shape(2, 'type="body" idx="1"', 4343400, 4114800, [s.notes]))}</p:notes>`;
    files[`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`] = rels(["notesMaster", "../notesMasters/notesMaster1.xml"], ["slide", `../slides/slide${n}.xml`]);
    parts.push([`ppt/slides/slide${n}.xml`, "presentationml.slide"], [`ppt/notesSlides/notesSlide${n}.xml`, "presentationml.notesSlide"]);
  });
  return pack({ "[Content_Types].xml": types(parts), ...files });
}

export function buildDocx(): Promise<Uint8Array> {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const style = (id: string, name: string, size: number) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:rPr><w:sz w:val="${size}"/></w:rPr></w:style>`;
  return pack({
    "[Content_Types].xml": types([["word/document.xml", "wordprocessingml.document.main"], ["word/styles.xml", "wordprocessingml.styles"]]),
    "_rels/.rels": rels(["officeDocument", "word/document.xml"]),
    "word/_rels/document.xml.rels": rels(["styles", "styles.xml"]),
    "word/styles.xml": `${XML}<w:styles ${W}>${style("Normal", "Normal", 22)}${style("Title", "Title", 40)}${style("Heading1", "heading 1", 30)}</w:styles>`,
    "word/document.xml": `${XML}<w:document ${W}><w:body>${lecture3.map(([s, t]) => `<w:p><w:pPr><w:pStyle w:val="${s}"/></w:pPr><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`,
  });
}

if (import.meta.main) {
  await writeFile(new URL("course/lecture-2-hashing.pptx", import.meta.url), await buildPptx());
  await writeFile(new URL("course/lecture-3-loss-and-gradients.docx", import.meta.url), await buildDocx());
}
