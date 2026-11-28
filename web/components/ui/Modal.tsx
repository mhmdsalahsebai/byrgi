"use client";

import { Plus, X } from "@phosphor-icons/react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ActionButton, Button } from "./index";
import { cn } from "./cn";

const ModalContext = createContext<{ close: () => void } | null>(null);

/** Inside a Modal: closes it (forms call this after a successful submit). Outside one: a no-op. */
export function useModal() {
  return useContext(ModalContext) ?? { close: () => {} };
}

/**
 * Dialog on the native <dialog> element: focus trap, Escape and the backdrop
 * close it. Children mount only while open, so a form inside starts fresh
 * each time.
 */
export function Modal({ open, onClose, title, description, children, size = "md", dismissible = true }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode;
  size?: "md" | "lg"; dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby="modal-title"
      onCancel={(e) => { e.preventDefault(); if (dismissible) onClose(); }}
      onClick={(e) => { if (dismissible && e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none items-center justify-center bg-transparent p-4 text-fg open:flex backdrop:bg-ink/30 backdrop:backdrop-blur-sm">
      {open && (
        <ModalContext.Provider value={{ close: onClose }}>
          <div className={cn("flex max-h-full w-full flex-col overflow-hidden rounded-card border border-border bg-surface shadow-pop", size === "lg" ? "max-w-2xl" : "max-w-lg")}>
            <div className="flex items-start justify-between gap-4 border-b border-border px-6 pt-5 pb-4">
              <div className="min-w-0">
                <h2 id="modal-title">{title}</h2>
                {description && <p className="mt-0.5 text-sm text-fg-muted">{description}</p>}
              </div>
              {dismissible && (
                <button type="button" onClick={onClose} aria-label="Close"
                  className="-mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-subtle hover:text-fg">
                  <X className="size-4.5" aria-hidden />
                </button>
              )}
            </div>
            <div className="overflow-y-auto px-6 py-5">{children}</div>
          </div>
        </ModalContext.Provider>
      )}
    </dialog>
  );
}

/**
 * A "create" icon button that opens its form in a Modal. Put it in a
 * PageHeader's or Card's actions (the right end); the label is its tooltip
 * and accessible name.
 */
export function CreateButton({ label, title, description, children, size = "md", modalSize, variant = "primary", icon }: {
  label: string; title?: ReactNode; description?: ReactNode; children: ReactNode;
  size?: "sm" | "md"; modalSize?: "md" | "lg"; variant?: "primary" | "secondary";
  /** Defaults to a plus. */
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionButton type="button" size={size} variant={variant} label={label} onClick={() => setOpen(true)}
        icon={icon ?? <Plus weight="bold" aria-hidden />} />
      <Modal open={open} onClose={() => setOpen(false)} title={title ?? label} description={description} size={modalSize}>
        {children}
      </Modal>
    </>
  );
}

/** Footer row for a form in a Modal: actions on the right, Cancel beside them. */
export function ModalActions({ children }: { children: ReactNode }) {
  const { close } = useModal();
  return (
    <div className="-mx-6 -mb-5 mt-1 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-subtle px-6 py-4">
      <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
      {children}
    </div>
  );
}
