#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Cloud Run Direct Standalone Deployment — ReelToRack for Hevy
# Uses Cloud Run's --no-build --base-image=nodejs22 --run-upload (~20s deploy,
# Always-Free $0/mo resource bounds).
# Targets project gen-lang-client-0724125144 & service reeltorack-hevy.
# ============================================================================

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-gen-lang-client-0724125144}"
REGION="${CLOUD_RUN_REGION:-us-central1}"
SERVICE_NAME="reeltorack-hevy"
FIRESTORE_PREFIX="rtr_"
SECRETS_ENV_YAML="${SECRETS_ENV_YAML:-/Users/Javeshg/Documents/Antigravity/secrets/reeltorack-hevy/cloudrun-env.yaml}"
BUNDLE_DIR="/tmp/rtr-standalone-bundle"

if [[ "$SERVICE_NAME" != "reeltorack-hevy" ]]; then
  echo "ERROR: Unexpected target service $SERVICE_NAME (expected reeltorack-hevy)" >&2
  exit 1
fi

echo "==> Building Next.js 15 standalone bundle..."
pnpm build:web

echo "==> Packaging flattened symlink-free standalone runtime into ${BUNDLE_DIR}..."
rm -rf "$BUNDLE_DIR"
mkdir -p "$BUNDLE_DIR"
cp -RL apps/web/.next/standalone/. "$BUNDLE_DIR/"
mkdir -p "$BUNDLE_DIR/apps/web/.next/static" "$BUNDLE_DIR/apps/web/public"
cp -RL apps/web/.next/static/. "$BUNDLE_DIR/apps/web/.next/static/"
cp -RL apps/web/public/. "$BUNDLE_DIR/apps/web/public/"
printf "# Keep node_modules for --no-build upload\n.git\n" > "$BUNDLE_DIR/.gcloudignore"

node -e '
const fs = require("node:fs");
const path = require("node:path");
const rootNm = process.argv[1] + "/node_modules";
const pnpmDir = path.join(rootNm, ".pnpm");
if (fs.existsSync(pnpmDir)) {
  for (const entry of fs.readdirSync(pnpmDir)) {
    const innerNm = path.join(pnpmDir, entry, "node_modules");
    if (!fs.existsSync(innerNm)) continue;
    for (const pkg of fs.readdirSync(innerNm)) {
      if (pkg.startsWith(".")) continue;
      if (pkg.startsWith("@")) {
        const scopeSrc = path.join(innerNm, pkg);
        const scopeDst = path.join(rootNm, pkg);
        fs.mkdirSync(scopeDst, { recursive: true });
        for (const sub of fs.readdirSync(scopeSrc)) {
          if (sub.startsWith("swc-darwin")) continue;
          const dst = path.join(scopeDst, sub);
          if (!fs.existsSync(dst)) fs.cpSync(path.join(scopeSrc, sub), dst, { recursive: true, dereference: true });
        }
      } else {
        const dst = path.join(rootNm, pkg);
        if (!fs.existsSync(dst)) fs.cpSync(path.join(innerNm, pkg), dst, { recursive: true, dereference: true });
      }
    }
  }
  fs.rmSync(pnpmDir, { recursive: true, force: true });
}
' "$BUNDLE_DIR"

echo "==> Deploying ${SERVICE_NAME} to ${PROJECT_ID} (${REGION}) with Cost-Shield limits..."
if [[ -f "$SECRETS_ENV_YAML" ]]; then
  gcloud alpha run deploy "$SERVICE_NAME" \
    --project="$PROJECT_ID" \
    --region="$REGION" \
    --source="$BUNDLE_DIR" \
    --no-build \
    --base-image=nodejs22 \
    --run-upload \
    --command=node \
    --args=apps/web/server.js \
    --allow-unauthenticated \
    --min-instances=0 \
    --max-instances=2 \
    --cpu=1 \
    --memory=512Mi \
    --concurrency=40 \
    --timeout=120s \
    --cpu-throttling \
    --port=8080 \
    --env-vars-file="$SECRETS_ENV_YAML" \
    --quiet
else
  gcloud alpha run deploy "$SERVICE_NAME" \
    --project="$PROJECT_ID" \
    --region="$REGION" \
    --source="$BUNDLE_DIR" \
    --no-build \
    --base-image=nodejs22 \
    --run-upload \
    --command=node \
    --args=apps/web/server.js \
    --allow-unauthenticated \
    --min-instances=0 \
    --max-instances=2 \
    --cpu=1 \
    --memory=512Mi \
    --concurrency=40 \
    --timeout=120s \
    --cpu-throttling \
    --port=8080 \
    --set-env-vars="NODE_ENV=production,HOSTNAME=0.0.0.0,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},FIRESTORE_PREFIX=${FIRESTORE_PREFIX},USE_FIRESTORE_REST=true,MAX_DAILY_SERVER_GEMINI_CALLS=150,MAX_DAILY_USER_EXTRACTIONS=3" \
    --quiet
fi

rm -rf "$BUNDLE_DIR"

LIVE_URL="$(gcloud run services describe "$SERVICE_NAME" --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)' --quiet)"
echo "Live Cloud Run URL:      $LIVE_URL"
echo "Hevy OAuth Callback URL: ${LIVE_URL}/api/hevy/oauth/callback"
echo "Hevy App Webhook URL:    ${LIVE_URL}/api/hevy/webhook"
