import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Switchy",
  description: "Stream a phone camera live to a laptop browser",
};

export const viewport: Viewport = { themeColor: "#15161C" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable}`}
      // Browser extensions add attributes here before React loads; ignore just those.
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
