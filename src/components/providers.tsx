"use client";

import React, { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { syncOfflineReviewQueue } from "@/lib/offline/indexeddb";

export type ThemeChoice = "system" | "light" | "dark";

interface ThemeContextValue {
  theme: ThemeChoice;
  setTheme: (next: ThemeChoice) => void;
  online: boolean;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "system",
  setTheme: () => undefined,
  online: true,
});

export function useTheme() {
  return useContext(ThemeContext);
}

const THEME_CHANGE_EVENT = "learnforge-theme-change";

function subscribeTheme(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(THEME_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(THEME_CHANGE_EVENT, callback);
  };
}

function getThemeSnapshot(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem("color-scheme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Ignore storage access restriction
  }
  return "system";
}

function getServerThemeSnapshot(): ThemeChoice {
  return "system";
}

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 20_000,
            retry: 1,
          },
        },
      })
  );

  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const online = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );

  const applyThemeMeta = useCallback((choice: ThemeChoice) => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const content = choice === "system" ? "light dark" : choice;
    if (meta) meta.setAttribute("content", content);
  }, []);

  const setTheme = useCallback(
    (next: ThemeChoice) => {
      try {
        if (next === "system") {
          window.localStorage.removeItem("color-scheme");
        } else {
          window.localStorage.setItem("color-scheme", next);
        }
      } catch {
        // Non-fatal
      }
      applyThemeMeta(next);
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    },
    [applyThemeMeta]
  );

  useEffect(() => {
    applyThemeMeta(theme);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    const handleOnline = () => {
      syncOfflineReviewQueue().catch(() => undefined);
    };
    window.addEventListener("online", handleOnline);
    if (navigator.onLine) {
      syncOfflineReviewQueue().catch(() => undefined);
    }

    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, [theme, applyThemeMeta]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, online }}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ThemeContext.Provider>
  );
}
