import { useState } from "react";
import type { Sim } from "../../schema/index.ts";
import { hex, translate } from "./logic.ts";
import { Goals, Say } from "./ui.tsx";

export function AddressSim({ sim }: { sim: Extract<Sim, { engine: "address-translation" }> }) {
  const bits = 4 + sim.pageBits, size = 1 << sim.pageBits;
  const [va, setVa] = useState((sim.pageTable[0]!.vpn << sim.pageBits) | (size >> 1) | 1);
  const [did, setDid] = useState({ offset: false, page: false, fault: false });
  const [say, setSay] = useState("Tap any bit to flip it. The first four bits pick the page. The rest are the offset.");
  const now = translate(sim, va);

  const flip = (bit: number) => {
    const next = va ^ (1 << bit), to = translate(sim, next);
    setVa(next);
    const inOffset = bit < sim.pageBits;
    setDid((d) => ({ offset: d.offset || (inOffset && to.pa !== null), page: d.page || (!inOffset && to.pa !== null), fault: d.fault || to.pa === null }));
    setSay(to.pa === null
      ? `Page ${to.vpn} ${to.entry ? "has its valid bit off" : "has no entry"}. The CPU raises a page fault and the operating system takes over.`
      : inOffset ? `Only the offset changed, so it is still page ${to.vpn} in frame ${to.entry!.pfn}. Both addresses moved by the same amount.`
      : `Now it is page ${to.vpn}. The table sends it to frame ${to.entry!.pfn}, and the offset ${to.offset} is copied as it is.`);
  };
  const row = (value: number, label: string, tap: boolean, top: string) => (
    <div className="bits" role="group" aria-label={label}>
      {Array.from({ length: bits }, (_, i) => bits - 1 - i).map((b) => {
        const on = (value >> b) & 1, cls = `bit ${b >= sim.pageBits ? top : "off"}`;
        return tap ? <button key={b} className={cls} aria-pressed={!!on} aria-label={`${b >= sim.pageBits ? "Page" : "Offset"} bit ${b >= sim.pageBits ? b - sim.pageBits : b}, now ${on}`} onClick={() => flip(b)}>{on}</button> : <span key={b} className={cls}>{on}</span>;
      })}
    </div>
  );

  return (
    <>
      <div className="line"><b>Virtual address</b><code>{hex(va, bits)}</code></div>
      {row(va, "Virtual address bits", true, "vpn")}
      <div className="split" style={{ gridTemplateColumns: `4fr ${sim.pageBits}fr` }}><span>page {now.vpn}</span><span>offset {now.offset}</span></div>
      <table className="ptable">
        <thead><tr><th>Page</th><th>Valid</th><th>Frame</th></tr></thead>
        <tbody>{[...sim.pageTable].sort((a, b) => a.vpn - b.vpn).map((e) => <tr key={e.vpn} className={e.vpn === now.vpn ? (e.valid ? "hit" : "miss") : ""}><td>{e.vpn}</td><td>{e.valid ? 1 : 0}</td><td>{e.valid ? e.pfn : "none"}</td></tr>)}
          {!now.entry && <tr className="miss"><td>{now.vpn}</td><td>0</td><td>no entry</td></tr>}</tbody>
      </table>
      <div className="line"><b>Physical address</b><code>{now.pa === null ? "page fault" : hex(now.pa, bits)}</code></div>
      {now.pa === null ? <div className="fault">No physical address</div> : row(now.pa, "Physical address bits", false, "pfn")}
      <Say tone={now.pa === null ? "bad" : undefined}>{say}</Say>
      <Goals goals={[[did.offset, "Move within one page"], [did.page, "Reach a different frame"], [did.fault, "Cause a page fault"]]} />
      <p className="hint">Pages here are {size} bytes, so the offset has {sim.pageBits} bits.</p>
    </>
  );
}
