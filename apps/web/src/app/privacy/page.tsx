import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@reeltorack/shared";

export const metadata: Metadata = {
  title: `Privacy Policy & Data Deletion — ${BRAND.name} for Hevy`,
  description: `Privacy Policy and Data Deletion instructions for ${BRAND.name} for Hevy.`
};

export default function PrivacyPolicyPage() {
  return (
    <main className="app-shell" style={{ paddingTop: 32, maxWidth: 780 }}>
      <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div>
          <Link href="/" className="btn btn-sm" style={{ marginBottom: 14 }}>
            ← Back to {BRAND.name}
          </Link>
          <h1 className="section-title" style={{ fontSize: 24 }}>
            Privacy Policy — {BRAND.name} for Hevy
          </h1>
          <p className="section-sub">Last updated: December 23, 2026</p>
        </div>

        <section>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>1. Overview</h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            {BRAND.name} for Hevy (&ldquo;{BRAND.name}&rdquo;) is an independent third-party
            workout routine compiler and equipment-adaptation companion built on the official Hevy
            Public API. {BRAND.name} is not affiliated with or endorsed by Hevy Studios.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
            2. Information We Process
          </h2>
          <ul
            style={{
              fontSize: 14,
              color: "var(--text-secondary)",
              paddingLeft: 20,
              display: "flex",
              flexDirection: "column",
              gap: 6
            }}
          >
            <li>
              <strong>Hevy OAuth Account Data (Optional):</strong> When you connect your Hevy
              account via OAuth 2.0, we receive your Hevy user ID, username, profile avatar URL, and
              encrypted OAuth access/refresh tokens strictly to read your exercise templates,
              manage routines/folders you explicitly save, and process post-workout progression
              updates.
            </li>
            <li>
              <strong>Workout URLs, Camera Scans &amp; Gym Profiles:</strong> Video links, uploaded
              workout clips, and gym camera frames are processed ephemerally via the Google Gemini
              API to extract exercises and gym equipment availability. Uploaded video files are
              deleted immediately after extraction.
            </li>
            <li>
              <strong>Optional User-Provided API Keys:</strong> If you enter a personal Google AI
              Studio key, it is stored solely in your own browser&apos;s{" "}
              <code>sessionStorage</code> and never persisted on our servers.
            </li>
          </ul>
        </section>

        <section>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
            3. Data Security &amp; Third-Party Sharing
          </h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            All network traffic is encrypted in transit over HTTPS/TLS, and Hevy OAuth credentials
            are encrypted at rest using AES-256-GCM. We never sell, rent, or share your personal
            data or workout data with advertisers or data brokers.
          </p>
        </section>

        <section id="data-deletion">
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
            4. Account Disconnect &amp; Data Deletion
          </h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            You can disconnect your Hevy account and delete stored OAuth tokens at any time in one
            click using the <strong>Sign out</strong> button in the top bar of the {BRAND.name} app
            (which immediately revokes local session cookies and deletes server-stored tokens), or
            by revoking {BRAND.name} from your Hevy account settings. To request complete deletion
            of any associated server records, email{" "}
            <a
              href="mailto:mitali.agarwal30@gmail.com"
              style={{ color: "var(--accent-brand)", textDecoration: "underline" }}
            >
              mitali.agarwal30@gmail.com
            </a>{" "}
            with your Hevy username; requests are fulfilled within 7 days.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>5. Contact</h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            Questions about privacy or data handling can be sent to{" "}
            <a
              href="mailto:mitali.agarwal30@gmail.com"
              style={{ color: "var(--accent-brand)", textDecoration: "underline" }}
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
