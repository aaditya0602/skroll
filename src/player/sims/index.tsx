import type { Sim } from "../../schema/index.ts";
import { AddressSim } from "./Address.tsx";
import { DescentSim } from "./Descent.tsx";
import { HeapSim } from "./Heap.tsx";
import { LockSim } from "./Lock.tsx";
import { SearchSim } from "./Search.tsx";

export function SimPanel({ sim }: { sim: Sim }) {
  return (
    <div className="sim">
      <p className="lead">{sim.prompt}</p>
      {sim.engine === "address-translation" ? <AddressSim sim={sim} />
        : sim.engine === "free-list" ? <HeapSim sim={sim} />
        : sim.engine === "lock-interleaving" ? <LockSim sim={sim} />
        : sim.engine === "binary-search" ? <SearchSim sim={sim} />
        : <DescentSim sim={sim} />}
    </div>
  );
}
