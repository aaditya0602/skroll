import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { clamp, lerp } from "../geometry.ts";
import type { Look } from "../look.ts";
import { cssFont, measure, wrap } from "../text.ts";
import { varStates } from "./Containers.tsx";
import { Chips, type SceneProps, Txt, chipRows } from "./kit.tsx";

type Code = SceneOf<"code">;
type Kind = "plain" | "word" | "string" | "number" | "comment";

const WORDS = /^(?:if|else|for|while|do|return|break|continue|switch|case|struct|typedef|static|const|void|int|char|long|short|unsigned|float|double|bool|size_t|sizeof|enum|union|class|public|private|new|delete|template|def|import|from|in|not|and|or|None|True|False|with|as|lambda|yield|try|except|catch|finally|throw|function|let|var|null|true|false|this|echo|then|fi|done|export|async|await)$/;
/** Just enough highlighting to read code by. */
export function tokenize(src: string, language: Code["language"]): { t: string; kind: Kind }[] {
  if (language === "text") return [{ t: src, kind: "plain" }];
  const comment = language === "python" || language === "bash" ? "#.*" : language === "asm" ? "[;#].*" : "\\/\\/.*|\\/\\*.*?(?:\\*\\/|$)";
  const re = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'?)|(\\b(?:0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?)\\b)|([A-Za-z_]\\w*)`, "g");
  const out: { t: string; kind: Kind }[] = [];
  let at = 0;
  for (const m of src.matchAll(re)) {
    if (m.index > at) out.push({ t: src.slice(at, m.index), kind: "plain" });
    out.push({ t: m[0], kind: m[1] ? "comment" : m[2] ? "string" : m[3] ? "number" : WORDS.test(m[0]) ? "word" : "plain" });
    at = m.index + m[0].length;
  }
  if (at < src.length) out.push({ t: src.slice(at), kind: "plain" });
  return out;
}

export function layoutCode(scene: Code, w: number, h: number, look: Look) {
  const names = [...new Set(scene.beats.flatMap((b) => Object.keys(b.vars)))];
  const chips = chipRows(look, names, (n) => scene.beats.map((b) => b.vars[n] ?? "").reduce((a, b) => (b.length > a.length ? b : a), ""), w);
  const outs = scene.beats.map((b) => b.output ?? "");
  const outLines = (s: string) => s.split("\n").flatMap((l) => wrap(l, w - 20, 12, look.mono).lines);
  const outMax = Math.max(0, ...outs.map((s) => (s ? outLines(s).length : 0)));
  const outH = outMax ? 21 + outMax * 14 : 0;
  const extra = (chips.h ? chips.h + 10 : 0) + (outH ? outH + 10 : 0);
  const gutter = measure("0".repeat(String(scene.lines.length).length), 11, look.mono) + 12;
  const longest = Math.max(...scene.lines.map((l) => l.length), 12);
  const size = clamp((w - gutter - 8) / (longest * (measure("0000000000", 10, look.mono) / 100)), 11, 16);
  const lineH = clamp((h - extra - 12) / scene.lines.length, size * 1.16, size * 1.85);
  const codeH = lineH * scene.lines.length + 12;
  const top = Math.max(0, (h - extra - codeH) * 0.4);
  return { chips, outLines, outH, gutter, size, lineH, codeH, top, chipY: top + codeH + 10, outY: top + codeH + 10 + (chips.h ? chips.h + 10 : 0) };
}

export function CodeScene({ scene, frame, look, w, h, seed }: SceneProps<Code>) {
  const g = useMemo(() => layoutCode(scene, w, h, look), [scene, w, h, look]);
  const tokens = useMemo(() => scene.lines.map((l) => tokenize(l, scene.language)), [scene]);
  const vars = useMemo(() => varStates(scene.beats), [scene]);
  const lineList = (b: number) => (scene.beats[b]?.highlight ?? []).filter((n) => n <= scene.lines.length);
  const now = lineList(frame.beat), was = lineList(frame.beat - 1);
  const k = look.move(frame.ms - 150);
  const poster = look.id === "poster", hand = look.id === "notebook";
  const colors: Record<Kind, string> = poster
    ? { plain: look.tones.neutral.text, word: look.tones.neutral.text, string: look.tones.neutral.text, number: look.tones.neutral.text, comment: look.tones.neutral.text }
    : { plain: look.ink, word: look.tones.a.edge, string: look.tones.c.edge, number: look.tones.b.edge, comment: look.muted };
  const y = (n: number) => g.top + 6 + (n - 1) * g.lineH;
  const textW = (n: number) => measure(scene.lines[n - 1]!, g.size, look.mono);
  const lit = (n: number) => (now.includes(n) ? clamp(k) : 0);
  const outAt = (b: number) => { for (let i = b; i >= 0; i--) if (scene.beats[i]?.output !== undefined) return scene.beats[i]!.output!; return ""; };
  const output = outAt(frame.beat), typed = output !== outAt(frame.beat - 1) ? Math.ceil(output.length * clamp((frame.ms - 500) / 500)) : output.length;
  const intro = (n: number) => (frame.beat ? 1 : clamp(look.appear(frame.ms - n * 45)));
  const font = cssFont(look.mono, g.size);

  return (
    <g>
      <rect x={0} y={g.top} width={w} height={g.codeH} fill={poster ? look.tones.neutral.fill : look.panel} stroke={poster ? "none" : hand ? look.tones.neutral.edge : look.rule} strokeWidth={hand ? 1.6 : 1} rx={poster ? 0 : 3} />
      {Array.from({ length: Math.max(now.length, was.length) }, (_, i) => {
        // Bars slide from the old lines to the new ones; spare bars fade.
        const to = now[Math.min(i, now.length - 1)], from = was[Math.min(i, was.length - 1)];
        const at = lerp(y(from ?? to!), y(to ?? from!), k);
        const under = lerp(textW(from ?? to!), textW(to ?? from!), k);
        const o = i < now.length ? (was.length ? 1 : clamp(k)) : clamp(1 - k);
        return (
          <g key={i} opacity={o}>
            <rect x={2} y={at} width={w - 4} height={g.lineH} fill={poster ? look.mark : hand ? look.tones.b.fill : look.tones.a.fill} />
            {look.id === "nightboard" && <rect x={0} y={at} width={3} height={g.lineH} fill={look.mark} />}
            {hand && <path d={`M${g.gutter + 2} ${at + g.lineH - 1.5}q${under / 2} -3 ${under} 0`} stroke={look.mark} strokeWidth={1.8} fill="none" strokeLinecap="round" />}
          </g>
        );
      })}
      {tokens.map((line, i) => {
        const strong = lit(i + 1) > 0.5, ty = y(i + 1) + g.lineH / 2 + g.size * 0.35;
        return (
          <g key={i} opacity={intro(i)}>
            <text x={g.gutter - 7} y={ty} textAnchor="end" fontFamily="Fira Code, monospace" fontSize={11} fill={poster ? look.tones.neutral.text : strong ? look.ink : look.muted}>{i + 1}</text>
            <text x={g.gutter} y={ty} style={{ font, whiteSpace: "pre", fontVariantLigatures: "none" }}>
              {line.map((t, j) => <tspan key={j} fill={colors[t.kind]} fontWeight={t.kind === "word" ? 700 : strong ? 650 : undefined} fontStyle={undefined} opacity={poster && t.kind === "comment" ? 0.72 : undefined}>{t.t}</tspan>)}
            </text>
          </g>
        );
      })}
      <Chips look={look} rows={g.chips.rows} frame={frame} valueAt={(n, b) => vars[b]?.[n]} seed={seed} y={g.chipY} />
      {g.outH > 0 && (
        <g transform={`translate(0 ${g.outY})`} opacity={output ? 1 : 0}>
          <rect width={w} height={g.outH} fill={poster ? look.tones.neutral.text : look.id === "nightboard" ? "#0D1720" : look.ink} rx={poster ? 0 : 3} />
          <Txt x={10} y={11} anchor="start" t={{ size: 11, lines: ["Output"] }} face={look.body} fill={hand ? "#C9D8E4" : look.muted} />
          {g.outLines(output.slice(0, typed)).map((l, i) => <Txt key={i} x={10} y={27 + i * 14} anchor="start" t={{ size: 12, lines: [l] }} face={look.mono} fill={poster ? look.mark : "#F2F7FA"} />)}
        </g>
      )}
    </g>
  );
}
