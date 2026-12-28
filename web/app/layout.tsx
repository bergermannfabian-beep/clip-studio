import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PlanOffer } from "../components/PlanOffer";
import { UpdateWatcher } from "../components/UpdateWatcher";

export const metadata: Metadata = { title: "Clip Studio", description: "Findet starke Momente und rendert sie als Shorts." };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="de">
      <body>
        <header className="flex h-14 items-center gap-4 overflow-x-auto border-b sm:gap-6 border-line px-4 sm:px-6">
          <Link href="/" aria-label="Clip Studio" className="flex shrink-0 items-center gap-2.5 font-bold [font-stretch:118%]">
            <svg width="16" height="26" viewBox="0 0 16 26" aria-hidden><rect width="16" height="9.6" rx="2.5" fill="#FF8A70" /><rect y="11.4" width="16" height="14.6" rx="2.5" fill="#5CE1D0" /></svg>
            <span className="hidden whitespace-nowrap sm:inline">Clip Studio</span>
          </Link>
          <nav className="flex gap-5 text-sm text-mute">
            <Link href="/" className="hover:text-text">Projekte</Link>
            <Link href="/top" className="whitespace-nowrap hover:text-text">Top-Clips</Link>
            <Link href="/downloads" className="hover:text-text">Downloads</Link>
            <Link href="/planer" className="hover:text-text">Planer</Link>
            <Link href="/kanaele" className="hover:text-text">Kanäle</Link>
            <Link href="/style" className="hover:text-text">Styles</Link>
          </nav>
        </header>
        <UpdateWatcher />
        {children}
        <PlanOffer />
      </body>
    </html>
  );
}
