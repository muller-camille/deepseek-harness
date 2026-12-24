---
kind: upgrade-guide
description: "The Electron Desktop application, its private Host, and the Desktop authentication package are no longer part of the repository."
---

# Run DSH through the Web UI instead of the Desktop application

## Change

The repository no longer contains the Electron Desktop application (`@deepseek-ai/dsh-desktop`), its private Host bundle (`@deepseek-ai/dsh-desktop-host`), its release publisher, or the `@deepseek-ai/dsh-host-authentication-desktop` plugin. The root `build:desktop`, `dev:desktop`, `start:desktop`, `prepare:desktop`, `package:desktop*`, `upload:*`, `purge:latest`, and `verify-installer-locales` scripts and the `make desktop` and `make dev-desktop` targets are gone. `dsh web` and the portable Linux release are the supported ways to run the product. This affects Desktop users, profiles that list `@deepseek-ai/dsh-desktop-host` or mount `@deepseek-ai/dsh-host-authentication-desktop`, and scripts that call the removed commands.

## Migration

1. Start the product with `dsh web` (from a checkout, `pnpm run dev:web` or `make web`), or extract the portable Linux release and run its `dsh web`.
2. Remove `@deepseek-ai/dsh-desktop-host` from the `dsh.profile.bundles` list of any profile `package.json` under `$DSH_HOME/profiles/`, and delete any `cordis.patch.yml` row that names `@deepseek-ai/dsh-host-authentication-desktop`. The CLI still refuses to boot the reserved `desktop` profile, so copy any plugins you need into another profile with `dsh plugin --profile <name> add <package>`.
3. Replace calls to the removed root scripts and Make targets with `pnpm run start:web`, `pnpm run dev:web`, `make web`, or `make dev-web`.
4. Confirm the migration with `dsh --profile web --dump-config`: it prints the composed tree without a missing-package error.
