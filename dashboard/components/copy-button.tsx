"use client"

import { useState } from "react"
import { Check, Copy } from "lucide-react"

export function CopyButton({
  value,
  label = "Copy",
  className = "",
}: {
  value: string
  label?: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex items-center gap-1 text-xs text-slate-500 transition-colors hover:text-slate-900 ${className}`}
      aria-label={copied ? "Copied" : label}
    >
      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : label}
    </button>
  )
}
