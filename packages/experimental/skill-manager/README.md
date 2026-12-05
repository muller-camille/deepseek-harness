---
description: "Add a Skills page to the Web and Desktop sidebar that lists every resolved skill and creates, edits, and deletes the user's own skills."
kind: "package-bundle"
---

# @deepseek-ai/dsh-skill-manager

English | [中文](README.zh.md)

## Summary

Enable the Skills page to add a **Skills** entry to the Web or Desktop sidebar. The page lists every skill the skill registry resolves, with where each comes from and who can invoke it, and searches them. It creates, edits, and deletes skills in the user skill folder, `$DSH_HOME/skills`, which the filesystem skill provider already reads, so a saved skill reaches new and running conversations through the existing skill catalog. Skills from projects, shared folders, and plugins stay read-only. Shipped profiles leave the bundle disabled.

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

### Install into a profile

Open **Plugins** and switch on **Skills page** under **Experimental plugins**. Alternatively, add `@deepseek-ai/dsh-skill-manager` to `dsh.profile.bundles` in the target [profile](../../boot/app-boot/README.md#profiles)'s `package.json`, or insert its row in a profile patch:

```yaml
- insert:
    - id: skill-manager
      name: '@deepseek-ai/dsh-skill-manager'
      # Optional; the default is $DSH_HOME/skills. Set it only when the filesystem skill provider reads user skills
      # from another folder.
      # config:
      #   root: ~/my-dsh-home/skills
```

The row needs the [skill registry](../../skill/skill/README.md) and a working directory, which the base bundle provides. Saved skills appear in the list and in conversations only while a [filesystem skill provider](../../skill/skill-filesystem/README.md) reads the managed root; the base bundle composes one with `$DSH_HOME/skills` as its user root, and in Web and Desktop each agent preset composes its own.

### What you get

The **Skills** sidebar entry opens the page in the main column. A Peer that may not call `skillManager/listSkills` sees neither the entry nor the page. **Your skills** lists the skills whose file is `<root>/<name>/SKILL.md` and names the root; **Other skills** lists every other resolved skill read-only with its source, such as **Project**, **Built-in**, or **Plugin**, and its file path. Each row shows the skill's name, description, a `/name` tag when people can invoke it, and a **Model** tag when the model can load it; a skill that neither can invoke is marked. The search box filters by name and source with fuzzy matching, and by description, guidance, and path with substring matching. When the registry reports that some skill sources could not be read, a notice says the list may be incomplete.

**New skill** opens a form with the name, description, when to use, instructions, and two switches: whether people can invoke the skill with `/name`, and whether the model can load it. The name takes lowercase letters, digits, and single hyphens, and a name that a listed skill already uses is refused before the save. **Edit** reads the current file and keeps the name fixed, because it names the skill's folder. A save is refused when the file changed after the form read it; **Reload** then shows the current file. **Delete** asks for confirmation and removes the skill's whole folder. A save the skill list does not show, because no filesystem provider reads the root, reports the saved path in a notice.

The list follows changes: a save or deletion here, and a file change the filesystem provider observes, update an open page.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The bundle patch inserts the row `skill-manager`. The Host entry provides the `skillManager` service and Remote; the browser entry mounts the generated Remote and, while `remote.skillManager` exists and the Peer may call `skillManager/listSkills`, registers the page into `main` under the key `skills` and its entry into `sidebar.panellist` at order 30.

`listSkills()` reads `ctx.skills.snapshot()` for `ctx.workingDirectory.defaultDirectory` in the default agent preset's scope, which is the catalog a new conversation reads, or in the global layer when no `agentPresets` service exists, and marks a skill editable when the real path of its file is `<root>/<name>/SKILL.md`. `watchSkills()` streams the list at subscription and after each `skills/change`. `readSkill(name)` returns an editable skill's fields and a revision, the SHA-256 digest of its file text. `saveSkill(draft, revision?)` creates the folder and file when the revision is absent and refuses a name the registry lists or a folder that exists; with a revision, it rewrites the file only while the file still has that revision and keeps the frontmatter keys the form does not edit. `removeSkill(name)` deletes an editable skill's folder. Writes run one at a time, and each file write is atomic.

After each write the service calls the invalidation control of an empty provider it registers with the registry, so the next catalog read rescans the providers and `skills/change` reaches every listener; then it emits `skill-manager/changed`. Refusals are `RemoteError` codes: `skill-manager/invalid` with the draft's problems, `skill-manager/name-taken`, `skill-manager/conflict`, `skill-manager/not-editable`, and `skill-manager/failed` with the operation.

| Part | Source |
|---|---|
| Bundle patch | [cordis.patch.yml](cordis.patch.yml) |
| Host service | [src/index.ts](src/index.ts) |
| Draft rules and file text | [src/draft.ts](src/draft.ts), [src/skill-file.ts](src/skill-file.ts) |
| Browser page | [src/client/](src/client/) |
| Tests | [tests/](tests/) |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Skill registry](../../skill/skill/README.md) — provider precedence, invocation controls, and the catalog's invalidation.
- [Filesystem skill provider](../../skill/skill-filesystem/README.md) — the skill file format, roots, and their priority.
- [Skill tool](../../skill/tool-skill/README.md) — how the catalog and loaded skills reach the model.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the [skill tool](../../skill/tool-skill/README.md#model-experience), which lists each model-invocable skill the registry resolves in the conversation's skill catalog and loads its instructions on request; the page itself adds no model input.

#### KV Cache effect

The page adds no model context. Creating, editing, or deleting a skill changes the registry's catalog, so running conversations append a replacement catalog as the skill tool documents, and earlier reusable tokens stay intact.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Only skills whose file is `<root>/<name>/SKILL.md` can be edited. A flat `<name>.md` file, a folder whose name differs from the skill's name, and a folder reached through a symbolic link are listed read-only.
- A skill in the managed root that a project skill of the same name overrides is not listed, so it can be neither edited nor deleted here, and its name cannot be created again.
- `root` must be the user root that the filesystem skill provider reads. Otherwise saves succeed but the list does not show them, and the page reports the saved path.
- A skill cannot be renamed; create a skill under the new name and delete the old one.
- The list resolves project skills for the Host's default working directory only; other workspaces' project skills are not shown.
- The filesystem skill provider trims the instructions, so leading and trailing blank lines are not kept.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
