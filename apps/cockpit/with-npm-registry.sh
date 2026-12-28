#!/bin/sh
# Runs the given command with the optional NPM_REGISTRY replacing registry.npmjs.org
# (e.g. a pull-through cache on hosts that cannot reach it) for both Corepack and pnpm.
# Its auth token comes from the optional NPM_TOKEN. The temporary npmrc holding the
# token is removed when the command exits, so it never ends up in an image layer.
set -eu

if [ -n "${NPM_REGISTRY:-}" ]; then
  registry="${NPM_REGISTRY%/}/"
  npmrc="$(mktemp)"
  trap 'rm -f "$npmrc"' EXIT
  export COREPACK_NPM_REGISTRY="${registry%/}" NPM_CONFIG_USERCONFIG="$npmrc"
  printf 'registry=%s\n' "$registry" > "$npmrc"
  if [ -n "${NPM_TOKEN:-}" ]; then
    export COREPACK_NPM_TOKEN="$NPM_TOKEN"
    printf '//%s:_authToken=%s\n' "${registry#*://}" "$NPM_TOKEN" >> "$npmrc"
  fi
fi

"$@"
