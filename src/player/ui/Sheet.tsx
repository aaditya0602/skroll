import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { Icon } from "../icons.tsx";

/** Bottom sheet on the native modal dialog: focus stays inside, Escape closes, focus returns on close. */
export function Sheet({ title, onClose, children, style, theme, tall }: { title: string; onClose(): void; children: ReactNode; style?: CSSProperties; theme?: string; tall?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!, opener = document.activeElement as HTMLElement | null;
    // Sit over the phone stage, also when it is centred on a desktop.
    const stage = document.querySelector(".phone")?.getBoundingClientRect();
    if (stage) {
      d.style.setProperty("--sheet-x", `${stage.left}px`);
      d.style.setProperty("--sheet-w", `${stage.width}px`);
      d.style.setProperty("--sheet-b", `${Math.max(0, window.innerHeight - stage.bottom)}px`);
      d.style.setProperty("--sheet-h", `${stage.height}px`);
    }
    d.showModal();
    return () => opener?.focus?.({ preventScroll: true });
  }, []);
  return (
    <dialog ref={ref} className={`sheet${tall ? " tall" : ""}`} data-theme={theme} style={style} aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }} onKeyDown={(e) => e.stopPropagation()}>
      <div className="sheet-in">
        <header><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
        <div className="sheet-body" tabIndex={0} role="group" aria-label={`${title}, content`}>{children}</div>
      </div>
    </dialog>
  );
}
