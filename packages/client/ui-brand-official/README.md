---
description: "Harness sidebar branding and the empty blank-home mark."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-official

English | [中文](README.zh.md)

## Summary

This package gives an `official` client build the Harness identity: the plain name "Harness" in the expanded sidebar and an H monogram in the collapsed rail. In every build profile it leaves the blank home's headline without a mark. The shipped Web and Desktop compositions load it by default. It adds no model requests.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The shipped Web and Desktop compositions already mount this plugin. It needs no installation or enablement, and its row takes no configuration.

### Choosing the profile

`DSH_CLIENT_BUILD_PROFILE` selects the sidebar branding. An `official` build shows the name "Harness" beside no mark in the expanded sidebar, and the H monogram alone in the collapsed rail, where the mark is the only brand content before the toggle's hover icon. Any other value leaves the shell fallbacks, the fish mark and the local-build label, in place. In every profile the blank home shows its headline without a mark, because this package occupies `conversation.hero.brand.mark` with an empty mark. The `official` build also titles the browser tab "Harness" through `DSH_CLIENT_TITLE`, outside this package.

### Replacing the brand

A deployment with its own identity leaves this package out and composes another package that occupies the sidebar slots and the hero-mark slot. Occupying a slot is the only composition route; the name and monogram are not configurable.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The two sidebar occupants install as one declaration-aware registration set: nested `ctx.slots.inject()` calls wait on the sidebar declaration, so the set works whether this row activates before or after the declarer, withdraws both occupants when the declaration collapses, and leaves no partial brand mix during HMR. The mark reads the sidebar's `placement` prop and draws the monogram only for `rail`; for `identity` it renders nothing, and the sidebar hides the empty mark seat so the name keeps its position. The name renders the `brand.name` string of this package's locale namespace, the same in every shipped language. The hero-mark occupant renders nothing, and the hero hides its empty mark seat so the headline stays centered. The browser half is [`src/client/index.ts`](src/client/index.ts); the node half is an empty Loader seat.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the brand surface is not enough. They move from the slots this package occupies to the shell that renders them.

- [ui-sidebar](../ui-sidebar/README.md) — declares `sidebar.brand.mark` and `sidebar.brand.name` and renders their fallbacks.
- [ui-conversation](../ui-conversation/README.md) — declares `conversation.hero.brand.mark` in the hero.
- [Web client architecture](../../../docs/subsystems/web-client.md) — how browser plugin rows load and register slots.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package contributes browser presentation only; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define how brand presentation is supplied. They are current package constraints, not a brand-design comparison or a task backlog.

- **One occupant set** — alternative presentation belongs in another Cordis package occupying the same slots.
- **Local builds keep the fish** — the sidebar's local-build fallbacks still draw the fish mark, so a `local` build shows it beside its version badge.
- **The browser title is independent** — `DSH_CLIENT_TITLE` selects title text at build time rather than through a UI slot.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
