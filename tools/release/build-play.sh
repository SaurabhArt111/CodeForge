#!/bin/sh
# Builds the file for Google Play. Result: release/CodeForge-<version>-play.aab
set -e
cd "$(dirname "$0")/../.."
[ -f "$HOME/codeforge-keys/keystore.properties" ] || [ -f keystore.properties ] || [ -n "$CF_KEYSTORE_FILE" ] || sh tools/release/make-keystore.sh
if command -v node >/dev/null; then node tools/release/check-play.mjs; else echo "Node.js is not installed, so the checks are skipped."; fi
sh ./gradlew :app:releasePlay
echo "Done. Upload the .aab file from $(pwd)/release in Play Console."
