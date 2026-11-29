import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LearnForge AI",
    short_name: "LearnForge",
    description:
      "Citation-locked AI study workspace with FSRS spaced repetition, live lecture notes, and interactive learning studios.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#090D16",
    theme_color: "#4338CA",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
