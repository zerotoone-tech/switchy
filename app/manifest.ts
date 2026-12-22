import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Switchy",
    short_name: "Switchy",
    description: "Stream a phone camera live to a laptop browser",
    start_url: "/",
    display: "standalone",
    background_color: "#15161C",
    theme_color: "#15161C",
    icons: [
      { src: "/brand/switchy-app-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/switchy-app-icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/switchy-app-icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
