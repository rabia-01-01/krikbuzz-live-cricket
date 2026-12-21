"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { clearAuth, getStoredUser } from "@/lib/api";
import type { AuthUser } from "@/lib/types";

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
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-bold tracking-tight text-slate-100">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-emerald-500/20 text-sm font-extrabold text-emerald-400 ring-1 ring-emerald-500/40">
            KB
          </span>
          <span>
            Krikbuzz <span className="text-emerald-400">Live</span>
          </span>
        </Link>

        <nav className="flex items-center gap-2 text-sm" aria-label="Main navigation">
          <Link
            href="/match/demo"
            className="rounded-md px-2.5 py-1.5 font-medium text-slate-200 hover:bg-stadium-card hover:text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          >
            Live Demo
          </Link>
          {user ? (
            <>
              <Link
                href="/profile"
                className="rounded-md px-2.5 py-1.5 text-slate-300 hover:bg-stadium-card hover:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                {user.name.split(" ")[0]}
              </Link>
              {user.role === "admin" && (
                <Link
                  href="/admin"
                  className="rounded-md bg-amber-500/15 px-2.5 py-1.5 font-medium text-amber-300 ring-1 ring-amber-500/30 hover:bg-amber-500/25 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  Admin
                </Link>
              )}
              <button
                type="button"
                onClick={() => clearAuth()}
                className="rounded-md px-2.5 py-1.5 text-slate-400 hover:bg-stadium-card hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-md px-2.5 py-1.5 text-slate-300 hover:bg-stadium-card hover:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-md bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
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
