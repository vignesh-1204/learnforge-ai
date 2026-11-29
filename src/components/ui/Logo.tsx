import React from "react";

export function LearnForgeLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        aria-hidden="true"
        className="h-8 w-8 shrink-0"
        viewBox="0 0 64 64"
        fill="none"
      >
        <rect width="64" height="64" rx="16" fill="#0F172A" />
        <path
          d="M18 44V20L32 13L46 20V44L32 51L18 44Z"
          stroke="#6366F1"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path
          d="M32 13V51"
          stroke="#6366F1"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M18 20L32 27L46 20"
          stroke="#10B981"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="27" r="3.6" fill="#FBBF24" />
      </svg>
      {!compact && (
        <span className="text-[17px] font-bold tracking-tight text-[var(--text-ink)]">
          LearnForge <span className="text-[var(--accent)]">AI</span>
        </span>
      )}
    </span>
  );
}
