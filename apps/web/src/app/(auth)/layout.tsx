"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { PageTransition } from "@/components/layout/page-transition";
import { CrystalOrb } from "@/components/visual/crystal/crystal-orb";
import { CrystalTile } from "@/components/visual/crystal/crystal-tile";

const DESKTOP = "(min-width: 1024px)";

/** Mounts a single orb for the current layout, so a hidden one never holds a WebGL context. */
function useIsDesktop(): boolean | null {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const media = window.matchMedia(DESKTOP);
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return desktop;
}

export default function AuthLayout({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const isDesktop = useIsDesktop();

  useEffect(() => {
    if (!isLoading && user) {
      router.replace("/documents");
    }
  }, [user, isLoading, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent" />
      </div>
    );
  }

  if (user) return null;

  return (
    <div className="flex min-h-dvh">
      <aside className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-neutral-950 p-10 lg:flex">
        <span className="text-lg font-semibold tracking-tight text-white">Velox</span>
        <div className="flex flex-1 items-center justify-center">
          {isDesktop && <CrystalOrb size={440} />}
        </div>
        <div>
          <p className="text-2xl font-semibold tracking-tight text-white">
            Ask your documents anything.
          </p>
          <p className="mt-2 text-sm text-neutral-400">
            Retrieval-augmented answers with page-level citations.
          </p>
        </div>
      </aside>

      <main className="flex flex-1 items-center justify-center bg-white px-4 py-12">
        <div className="w-full max-w-sm">
          {isDesktop === false && <CrystalTile size={80} className="mb-8" />}
          <PageTransition>{children}</PageTransition>
        </div>
      </main>
    </div>
  );
}
