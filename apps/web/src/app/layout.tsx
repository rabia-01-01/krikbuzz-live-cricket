import type { Metadata } from "next";
import { Navbar } from "@/components/ui/Navbar";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: "Krikbuzz Live — Real-Time Cricket Match Centre",
  description:
    "Mobile-first real-time cricket match centre with replay-safe ball feed, next-over predictions, moderated chat, and grounded AI.",
  manifest: "/manifest.json"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stadium-bg text-slate-100">
        <Navbar />
        <main className="mx-auto w-full max-w-5xl px-4 py-5">{children}</main>
      </body>
    </html>
  );
}
