import { useEffect, useRef, type ReactNode } from "react";
import { t } from "./adapter";

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} onCancel={close}>
    <header><h2>{title}</h2><button aria-label={t("cancel")} onClick={close}>×</button></header>{children}
  </dialog>;
}
