"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";

interface ViewerSheetProps {
  onClose: () => void;
  children: ReactNode;
}

/** Full-height bottom sheet. A native modal dialog keeps focus inside and closes on Escape. */
export function ViewerSheet({ onClose, children }: ViewerSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <motion.dialog
      ref={ref}
      aria-label="Document"
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-white backdrop:bg-black/20"
    >
      {children}
    </motion.dialog>
  );
}
