"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { motion } from "motion/react";
import { useAuth } from "@/lib/auth-context";
import { PageTransition } from "@/components/layout/page-transition";

export default function AppLayout({ children }: { children: ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/login");
    }
  }, [user, isLoading, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent" />
      </div>
    );
  }

  if (!user) return null;

  const isDocuments = pathname.startsWith("/documents");

  async function handleLogout() {
    await logout();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-dvh">
      <aside className="flex w-16 shrink-0 flex-col items-center border-r border-neutral-200 bg-white py-5">
        <Link
          href="/documents"
          aria-label="Velox home"
          className="flex h-10 w-10 items-center justify-center rounded-lg bg-neutral-950 text-lg font-semibold tracking-tight text-white"
        >
          V
        </Link>

        <nav className="mt-8 flex flex-1 flex-col items-center gap-2">
          <Link
            href="/documents"
            title="Documents"
            aria-label="Documents"
            aria-current={isDocuments ? "page" : undefined}
            className={`relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-150 ${
              isDocuments
                ? "bg-neutral-100 text-neutral-950"
                : "text-neutral-400 hover:bg-neutral-50 hover:text-neutral-950"
            }`}
          >
            {isDocuments && (
              <motion.span
                layoutId="sidebar-indicator"
                className="absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-neutral-950"
                transition={{ type: "spring", stiffness: 300, damping: 25 }}
              />
            )}
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
              <path
                d="M11 1H5a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V7l-6-6z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M11 1v6h6"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
        </nav>

        <button
          onClick={handleLogout}
          title="Logout"
          aria-label="Logout"
          className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-neutral-400 transition-colors duration-150 hover:bg-neutral-50 hover:text-neutral-950"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
            <path
              d="M7 17H4a2 2 0 01-2-2V5a2 2 0 012-2h3M13 14l4-4-4-4M17 10H7"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <PageTransition>{children}</PageTransition>
      </main>
    </div>
  );
}
