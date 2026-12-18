import type { ReactNode } from "react";

export function ViewerMessage({ children }: { children: ReactNode }) {
  return <p className="m-auto text-sm text-neutral-500">{children}</p>;
}

export function SheetSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading document"
      className="skeleton mx-auto aspect-[1/1.414] w-full max-w-[794px]"
    />
  );
}
