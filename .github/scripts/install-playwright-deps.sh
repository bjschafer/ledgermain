#!/usr/bin/env bash
# Install the system libraries Playwright's browsers need, with a time limit.
#
# Usage: install-playwright-deps.sh <path to the playwright CLI> <browser>...
#
# This takes under a minute, except when the runner's preferred Ubuntu mirror
# slows to a crawl: packages keep trickling in, so apt's own timeouts never
# fire, and the step has taken over 20 minutes. Retries skip that mirror.
set -euo pipefail

cli=$(realpath "$1")
shift
attempts=3

for ((attempt = 1; attempt <= attempts; attempt++)); do
  # `timeout` has to be root too, or it can't stop the apt that Playwright starts.
  if sudo env "PATH=$PATH" timeout --kill-after=15s 3m "$cli" install-deps "$@"; then
    exit 0
  fi
  echo "::warning::Installing browser libraries failed or took over 3 minutes (attempt $attempt of $attempts)"
  # Finish any package that was interrupted half-installed; apt refuses to run otherwise.
  sudo dpkg --configure -a
  if [[ -f /etc/apt/apt-mirrors.txt ]]; then
    sudo sed -i '/azure\.archive\.ubuntu\.com/d' /etc/apt/apt-mirrors.txt
  fi
done

echo "::error::Could not install the browser libraries after $attempts attempts"
exit 1
