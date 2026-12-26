"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { clearAuth, getStoredUser } from "@/lib/api";
import type { AuthUser } from "@/lib/types";
import { PwaControls } from "./PwaControls";

export function Navbar() {
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    const sync = () => setUser(getStoredUser());
    sync();
    window.addEventListener("krikbuzz-auth-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("krikbuzz-auth-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-stadium-border/80 bg-stadium-bg/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:px-4">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-bold tracking-tight text-slate-100 sm:gap-2 sm:text-base"
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-500/20 text-xs font-extrabold text-emerald-400 ring-1 ring-emerald-500/40 sm:text-sm">
            KB
          </span>
          <span>
            Krikbuzz <span className="text-emerald-400">Live</span>
          </span>
        </Link>

        <nav
          className="flex min-w-0 items-center gap-1 text-xs sm:gap-2 sm:text-sm"
          aria-label="Main navigation"
        >
          <PwaControls />
          <Link
            href="/match/demo"
            className="shrink-0 whitespace-nowrap rounded-md px-2 py-1.5 font-medium text-slate-200 hover:bg-stadium-card hover:text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:px-2.5"
          >
            Live Demo
          </Link>
          {user ? (
            <>
              <Link
                href="/profile"
                className="max-w-[72px] truncate rounded-md px-2 py-1.5 text-slate-300 hover:bg-stadium-card hover:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:max-w-none sm:px-2.5"
              >
                {user.name.split(" ")[0]}
              </Link>
              {user.role === "admin" && (
                <Link
                  href="/admin"
                  className="shrink-0 whitespace-nowrap rounded-md bg-amber-500/15 px-2 py-1.5 font-medium text-amber-300 ring-1 ring-amber-500/30 hover:bg-amber-500/25 focus:outline-none focus:ring-2 focus:ring-amber-400 sm:px-2.5"
                >
                  Admin
                </Link>
              )}
              <button
                type="button"
                onClick={() => clearAuth()}
                className="shrink-0 whitespace-nowrap rounded-md px-2 py-1.5 text-slate-400 hover:bg-stadium-card hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:px-2.5"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="shrink-0 whitespace-nowrap rounded-md px-2 py-1.5 text-slate-300 hover:bg-stadium-card hover:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:px-2.5"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="shrink-0 whitespace-nowrap rounded-md bg-emerald-600 px-2.5 py-1.5 font-medium text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:px-3"
              >
                Sign up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
