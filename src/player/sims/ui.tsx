import type { ReactNode } from "react";
import { Icon } from "../icons.tsx";

/** What just happened and why. Announced politely, always in the same place. */
export const Say = ({ children, tone }: { children: ReactNode; tone?: "good" | "bad" }) => <div className={`say${tone ? ` ${tone}` : ""}`} role="status">{children}</div>;

export const Goals = ({ goals }: { goals: [done: boolean, text: string][] }) => (
  <ul className="goals" aria-label="Things to try">{goals.map(([done, text]) => <li key={text} className={done ? "done" : ""}><span aria-hidden="true">{done && <Icon name="check" size={16} />}</span>{text}<span className="sr">{done ? ", done" : ""}</span></li>)}</ul>
);
