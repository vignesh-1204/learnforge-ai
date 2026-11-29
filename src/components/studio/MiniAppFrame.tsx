"use client";

import React, { useEffect, useRef, useState } from "react";

export function MiniAppFrame({
  title,
  htmlCode,
}: {
  title: string;
  htmlCode: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(420);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const msg = event.data as { type?: string; height?: unknown } | null;
      if (msg?.type === "learnforge:resize" && typeof msg.height === "number" && Number.isFinite(msg.height)) {
        setHeight(Math.max(240, Math.min(1600, Math.round(msg.height))));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <iframe
      ref={iframeRef}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={htmlCode}
      style={{ height: `${height}px` }}
      className="w-full rounded-2xl border border-[var(--border-subtle)] bg-slate-950"
    />
  );
}
