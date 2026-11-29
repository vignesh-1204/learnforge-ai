"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AudioLines,
  CalendarDays,
  CheckSquare,
  FileCheck2,
  Gamepad2,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  PlaySquare,
  Settings,
  Sparkles,
  Sun,
  Theater,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useTheme } from "@/components/providers";
import { LearnForgeLogo } from "@/components/ui/Logo";
import { clearAllOfflineUserData } from "@/lib/offline/indexeddb";

const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/tutor", label: "Nova AI Tutor", icon: MessageSquare },
      { href: "/lecture-studio", label: "Live Lecture", icon: Mic },
      { href: "/planner", label: "Planner & Insights", icon: CalendarDays },
    ],
  },
  {
    label: "Recall & Exams",
    items: [
      { href: "/flashcards", label: "Flashcards (FSRS)", icon: Layers },
      { href: "/quizzes", label: "Quizzes & Exams", icon: CheckSquare },
      { href: "/grader", label: "Assignment Grader", icon: FileCheck2 },
      { href: "/arcade", label: "Learning Arcade", icon: Gamepad2 },
    ],
  },
  {
    label: "Studios",
    items: [
      { href: "/roleplay", label: "Roleplay Lab", icon: Theater },
      { href: "/audio", label: "Audio Recaps", icon: AudioLines },
      { href: "/explainer", label: "Visual Explainer", icon: PlaySquare },
      { href: "/mini-apps", label: "Mini-App Builder", icon: Sparkles },
    ],
  },
];

export function AppShell({
  userName,
  userEmail,
  children,
}: {
  userName?: string;
  userEmail?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme, online } = useTheme();
  const drawerRef = useRef<HTMLDialogElement>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await clearAllOfflineUserData();
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  const toggleQuickTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  const renderNavContent = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-1">
          <Link href="/dashboard" onClick={onNavigate}>
            <LearnForgeLogo />
          </Link>
        </div>

        <nav aria-label="Primary Workspace Navigation" className="space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href ||
                    (item.href !== "/dashboard" && pathname?.startsWith(item.href));
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        className={`flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                          active
                            ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-ink)]"
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex items-center justify-between rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-ink)]">
            {online ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                Online Sync Active
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-[var(--amber)]" aria-hidden="true" />
                Offline Mode
              </>
            )}
          </span>
          <button
            type="button"
            onClick={toggleQuickTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)]"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <Link
          href="/settings"
          onClick={onNavigate}
          className={`flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium ${
            pathname === "/settings"
              ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-ink)]"
          }`}
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
          <span>Settings & AI Router</span>
        </Link>

        {userName && (
          <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--text-ink)]">{userName}</p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">{userEmail}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label="Log out"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Desktop persistent sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:block">
        <div className="sticky top-0 h-dvh overflow-y-auto">{renderNavContent()}</div>
      </aside>

      {/* Mobile navigation drawer using native modal <dialog> */}
      <dialog
        ref={drawerRef}
        aria-label="Mobile Navigation Menu"
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0 text-[var(--text-ink)]"
        onClick={(e) => {
          if (e.target === drawerRef.current) drawerRef.current?.close();
        }}
      >
        <div className="flex items-center justify-end border-b border-[var(--border-subtle)] px-4 py-2">
          <button
            type="button"
            onClick={() => drawerRef.current?.close()}
            aria-label="Close navigation menu"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) {
              drawerRef.current?.close();
            }
          }}
        >
          {renderNavContent()}
        </div>
      </dialog>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur lg:hidden">
          <button
            type="button"
            onClick={() => drawerRef.current?.showModal()}
            aria-label="Open menu"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-ink)]"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link href="/dashboard">
            <LearnForgeLogo />
          </Link>
          <Link
            href="/settings"
            aria-label="Settings"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[var(--text-muted)]"
          >
            <GraduationCap className="h-5 w-5" />
          </Link>
        </header>

        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 overflow-x-clip p-4 md:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl min-w-0">{children}</div>
        </main>
      </div>
    </div>
  );
}
