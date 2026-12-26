import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@reeltorack/shared";

export const metadata: Metadata = {
  title: `Privacy Policy & Data Deletion — ${BRAND.name} for Hevy`,
  description: `Privacy Policy and Data Deletion instructions for ${BRAND.name} for Hevy.`
};

export default function PrivacyPolicyPage() {
  return (
    <main className="app-shell" style={{ paddingTop: 28, maxWidth: 720 }}>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div>
          <Link href="/" className="pill-chip" style={{ marginBottom: 14, width: "fit-content" }}>
            ← Back to {BRAND.name}
          </Link>
          <h1 style={{ fontSize: 22, fontWeight: 750 }}>
            Privacy Policy — {BRAND.name} for Hevy
          </h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 2 }}>
            Last updated: December 26, 2026
          </p>
        </div>

        <section>
          <h2 style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 6 }}>1. Overview</h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            {BRAND.name} for Hevy (&ldquo;{BRAND.name}&rdquo;) is an independent third-party
            workout routine compiler and gym-equipment adaptation companion built on the official
            Hevy Public API. {BRAND.name} is not affiliated with or endorsed by Hevy Studios.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 6 }}>
            2. Information We Process
          </h2>
          <ul
            style={{
              fontSize: 14,
              color: "var(--text-secondary)",
              paddingLeft: 20,
              display: "flex",
              flexDirection: "column",
              gap: 8
            }}
          >
            <li>
              <strong>Hevy OAuth Account Data (Optional):</strong> When you connect your Hevy
              account via OAuth 2.0, we receive your Hevy user ID, username, profile avatar URL, and
              encrypted OAuth access/refresh tokens strictly to read your exercise templates and
              create or update the custom exercises, folders, and routines you explicitly save.
            </li>
            <li>
              <strong>Workout Videos, Shared Clips &amp; Gym Equipment Photos:</strong> Workout
              links, uploaded video clips, and gym equipment scan photos (up to 6 resized images)
              are analyzed ephemerally to detect exercises and available gym hardware. Temporary
              video files and scan photos are never stored permanently and are deleted immediately
              after extraction finishes.
            </li>
            <li>
              <strong>Optional User-Provided Gemini API Keys (BYOK):</strong> If you enter a
              personal Google AI Studio key in Settings, it stays strictly on your own device
              (browser <code>sessionStorage</code>, opt-in device <code>localStorage</code>, or iOS
              / Android encrypted <code>SecureStore</code>) and is sent per request over HTTPS. We
              never persist or log user-supplied API keys on our servers.
            </li>
          </ul>
        </section>

        <section>
          <h2 style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 6 }}>
            3. Data Security &amp; Third-Party Sharing
          </h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            All network traffic is encrypted in transit over HTTPS/TLS, and Hevy OAuth credentials
            are encrypted at rest using AES-256-GCM. We never sell, rent, or share your personal
            data or workout data with advertisers or data brokers.
          </p>
        </section>

        <section id="data-deletion">
          <h2 style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 6 }}>
            4. Account Disconnect &amp; Data Deletion
          </h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            You can disconnect your Hevy account and delete stored OAuth tokens at any time in one
            tap from <strong>Settings (⚙) → Sign out</strong> inside {BRAND.name}, or by revoking{" "}
            {BRAND.name} from your Hevy account settings. To request complete deletion of any
            associated server records, email{" "}
            <a
              href="mailto:mitali.agarwal30@gmail.com"
              style={{ color: "var(--accent)", textDecoration: "underline" }}
            >
              mitali.agarwal30@gmail.com
            </a>{" "}
            with your Hevy username; requests are fulfilled within 7 days.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 6 }}>5. Contact</h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            Questions about privacy or data handling can be sent to{" "}
            <a
              href="mailto:mitali.agarwal30@gmail.com"
              style={{ color: "var(--accent)", textDecoration: "underline" }}
            >
              mitali.agarwal30@gmail.com
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
