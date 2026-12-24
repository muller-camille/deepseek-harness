---
kind: upgrade-guide
description: "The Electron Desktop application and the packages, profile name, and APIs that only it used are removed; run DSH through the Web UI."
---

# Run DSH through the Web UI instead of the Desktop application

## Change

The repository no longer contains the Electron Desktop application (`@deepseek-ai/dsh-desktop`), its private Host bundle (`@deepseek-ai/dsh-desktop-host`), or its release publisher. These packages served only Desktop and are removed too: `@deepseek-ai/dsh-host-authentication-desktop`, `@deepseek-ai/dsh-shared-texture`, `@deepseek-ai/dsh-frame-forwarding`, `@deepseek-ai/dsh-app-cast`, `@deepseek-ai/dsh-client-ui-office-frame-forwarding`, `@deepseek-ai/dsh-office-frame-forwarding-bundle`, and `@deepseek-ai/dsh-remote-config`. The root Desktop scripts and the `make desktop` and `make dev-desktop` targets are gone. `dsh web` and the portable Linux release are the supported ways to run the product.

The CLI no longer reserves the `desktop` profile name. `runCli()` drops the `manageDesktopProfile` option, and `@deepseek-ai/dsh` no longer exports `./profile-boot`. These package APIs are removed or narrowed:

- `@deepseek-ai/dsh-plugin-manager/diagnostic`, `DESKTOP_ONLY_BUNDLES`, and the Desktop argument of `listedInPlugins()`.
- The `desktopPlatform` and `embeddedPageDist` options and `getPlatformSession()` of `@deepseek-ai/dsh-deepseek-account`. `startSignIn(client, callbackOrigin)` takes no login source and always reports `web`.
- `desktop:*` shortcut profiles, the shortcut service's `runtime`, recording, and `closeWindow` members, and the `secondCode` field of `ShortcutGesture`; `ShortcutRegistry` takes only the platform.
- The Computer use `blockPreview` setting, the `cuaAccess/previewAvailable` method, and the `cuaCompanionLauncher` service.
- `FileActions.save()` and Save as; `FileActions.download()` requests a browser download.
- The `dshDesktop`, `__DSH_LOCALE__`, `__DSH_HOST_PATHS__`, and `__DSH_DIRECTORY_PICKER__` page bridges, `dsh-app://` media URLs, and macOS and Windows window-chrome styling.
- Desktop onboarding and update rows in the account and General settings plugins, and the `titlebar` sidebar analytics position.

In `@deepseek-ai/dsh-web-app`, the `desktop-product-telemetry` row is renamed `product-telemetry`, the `workspace-dependencies` row is removed, and `skill-office` always selects `pythonEnvironment: user`. The primary runtime no longer builds a `win-arm64` target.

This affects Desktop users, profiles and patches that name the removed packages or rows, plugins that call the removed APIs, and scripts that call the removed commands.

## Migration

1. Start the product with `dsh web` (from a checkout, `pnpm run dev:web` or `make web`), or extract the portable Linux release and run its `dsh web`.
2. Remove `@deepseek-ai/dsh-desktop-host` and the removed packages from the `dsh.profile.bundles` list of each profile `package.json` under `$DSH_HOME/profiles/`, and delete `cordis.patch.yml` rows that name them. A profile named `desktop` now boots like any other profile.
3. In profile patches and overlays, retarget rows with `id: desktop-product-telemetry` to `id: product-telemetry`, and delete rows that target `workspace-dependencies`.
4. In plugin code, call `startSignIn(client, callbackOrigin)`, `new ShortcutRegistry(platform)`, and `fileActions.download(source)`; drop `desktop:*` shortcut defaults, `secondCode` in `ShortcutGesture` values, and reads of the removed page bridges.
5. Replace calls to removed root scripts and Make targets with `pnpm run start:web`, `pnpm run dev:web`, `make web`, or `make dev-web`.
6. Confirm the migration with `dsh --profile web --dump-config`: it prints the composed tree without a missing-package error or an unmatched-target warning.
