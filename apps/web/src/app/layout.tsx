import type { Metadata, Viewport } from "next";
import { BRAND } from "@reeltorack/shared";
import "./globals.css";

export const metadata: Metadata = {
  title: `${BRAND.name} for Hevy — Video & Reel to Gym-Adapted Hevy Routine`,
  description: BRAND.tagline,
  manifest: "/manifest.webmanifest"
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#121214" }
  ],
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
