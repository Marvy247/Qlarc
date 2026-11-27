import Link from "next/link"
import { Logo } from "@/components/Logo"

const LINKS = [
  { href: "/dashboard", label: "Desk" },
  { href: "/console", label: "Console" },
  { href: "/verify", label: "Verifier" },
  { href: "/docs", label: "Docs" },
] as const

export function SiteHeader({
  active,
}: {
  active?: "dashboard" | "console" | "verify" | "docs"
}) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <Logo size={30} />
          <span className="text-lg font-semibold tracking-tight text-slate-900">Qlarc</span>
        </Link>
        <nav className="flex items-center gap-5 text-sm">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={
                active === link.href.slice(1)
                  ? "font-medium text-slate-900"
                  : "text-slate-600 transition-colors hover:text-slate-900"
              }
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  )
}
