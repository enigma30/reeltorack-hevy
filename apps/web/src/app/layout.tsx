import type { Metadata, Viewport } from "next";
import { BRAND } from "@reeltorack/shared";
import "./globals.css";

export const metadata: Metadata = {
  title: `${BRAND.name} for Hevy — Video & Reel to Gym-Adapted Hevy Routine`,
  description: BRAND.tagline,
  manifest: "/manifest.webmanifest"
};

export const viewport: Viewport = {
  themeColor: "#090b10",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
