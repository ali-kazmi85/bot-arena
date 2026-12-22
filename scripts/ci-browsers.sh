#!/usr/bin/env bash
# Pulls the Docker image that holds the test browsers and their Ubuntu packages, and saves its
# name as PLAYWRIGHT_IMAGE for the workflow's next steps. The tag comes from the installed
# Playwright, so an upgrade brings its own browsers.
set -euo pipefail

version=$(node -p 'require("./apps/web/node_modules/@playwright/test/package.json").version')
image="mcr.microsoft.com/playwright:v$version-resolute"

if ! docker pull --quiet "$image"; then
  echo "::error::Could not pull $image. If that tag doesn't exist, change the Ubuntu release in scripts/ci-browsers.sh to one that Playwright $version has: https://mcr.microsoft.com/v2/playwright/tags/list"
  exit 1
fi
echo "PLAYWRIGHT_IMAGE=$image" >> "$GITHUB_ENV"
