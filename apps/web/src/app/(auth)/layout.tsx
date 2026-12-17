"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { PageTransition } from "@/components/layout/page-transition";
import { ChromeOrb } from "@/components/visual/chrome-orb";

export default function AuthLayout({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();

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
          <ChromeOrb size={420} />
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
          <ChromeOrb size={64} className="mb-8 lg:hidden" />
          <PageTransition>{children}</PageTransition>
        </div>
      </main>
    </div>
  );
}
