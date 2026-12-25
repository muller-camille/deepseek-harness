# Run the portable Linux release

The portable Linux release runs DeepSeek Harness on x86_64 Linux hosts with glibc 2.28 or newer, including Red Hat Enterprise Linux 8.10, without installing Node.js or any system package. One archive carries the `dsh` command, the Web UI, the search and command-sandbox helpers, and this guide. It never contacts DeepSeek-operated services: models come only from model servers you add.

## 1. Download and extract

Download `dsh-<version>-linux-x64-local.tar.gz` and `dsh-<version>-linux-x64-local.tar.gz.sha256` from the release page, then verify and extract the archive in a directory you own. No root access is required. Each change merged into `master` publishes a pre-release tagged `portable-linux-v<version>-<commit>`; the newest one carries the latest changes.

```sh
sha256sum -c dsh-<version>-linux-x64-local.tar.gz.sha256
tar -xzf dsh-<version>-linux-x64-local.tar.gz
dsh-<version>-linux-x64-local/dsh --version
```

Start every command through the `dsh` launcher at the top of the extracted directory. To run it by name, link it into a directory on your `PATH`, for example `ln -s "$PWD/dsh-<version>-linux-x64-local/dsh" ~/.local/bin/dsh`.

## 2. Start the Web UI

Change to the project directory the agent should work in, then start the Web UI. Without the link, run the launcher by its full path.

```sh
cd ~/my-project
dsh web --no-open
```

The command prints a URL such as `http://127.0.0.1:3080/?token=...`. Open the complete URL; the token authenticates the browser. The server accepts connections from this host only.

To use the Web UI from another computer, forward the port over SSH from that computer, then open the printed URL there:

```sh
ssh -L 3080:127.0.0.1:3080 user@rhel-host
```

[Publish the Web UI behind a reverse proxy](./public-deployments.md) covers binding another address.

## 3. Configure a model and a workspace

Open **Settings → Models**, select **Add model provider → Custom model API**, and add your model server, as [Use only your own model server](#use-only-your-own-model-server) shows. Then select **Choose workspace** and add your project directory. On hosts without the desktop `xdg-user-dir` tool, the Web UI reports that it cannot create a default workspace; choosing a workspace resolves it. The [Web UI guide](./index.md) continues from here.

## Other modes

The launcher runs every CLI mode. For example, this command runs one task and prints the final answer:

```sh
dsh --profile headless "Summarize this repository"
```

The [CLI reference](../../../apps/cli/README.md) lists the modes.

## Use only your own model server

The launcher adds the overlay in `libexec/local-only/` for the profile it starts, which disables the DeepSeek model routes and their model listing, DeepSeek account sign-in, DeepSeek web search and fetch, the request extensions that only official DeepSeek requests carry, and the feedback upload to DeepSeek's OpenTelemetry collector. Models then come only from providers you add, and `web_search` reports that no search provider is available.

Optional plugins whose purpose is an outside service stay listed in **Plugins** and are off by default; keep them off on a host that must not reach the outside: **Read aloud** and **Voice input** (DeepSeek speech APIs), **Machine translation of reasoning** (Bing or Google), **LiveShare Session Sharing**, **Custom plugin indexes**, **Change requests & worktrees** (GitHub or GitLab), the **Claude Code** and **Codex** subagents, **Connectors**, and the Feishu, WeCom, DingTalk, Tencent Meeting, Tencent Docs, Notion, and Linear plugins.

Add your server in **Settings → Models → Add model provider → Custom model API**, or in `~/.dsh/profiles/web/cordis.patch.yml`. `apiKeyEnv` names the environment variable that holds the key, never the key itself:

```yaml
- id: llm-pi-ai
  config:
    providers:
      my-server:
        apiKeyEnv: MY_SERVER_API_KEY
        api: openai-completions
        baseURL: http://model-host:8080/v1
        models:
          - id: my-model
            contextWindow: 32768
```

Start the Web UI with that variable set, for example `MY_SERVER_API_KEY=... dsh web --no-open`, then choose the model in the composer's model picker. [Configure models](./providers.md) covers the protocol, reasoning, and request-compatibility settings that self-hosted servers often need.

## Long conversations on a slow model server

When a conversation nears the model's context window, dsh compacts it: it asks the same model to summarize the older history, then continues with the summary. On a model served from CPUs a summary can take many minutes, because the server reads the whole conversation before it sends anything. The chat shows a **Compacting context for 4m10s…** row while it runs, so a slow compaction does not look stuck.

Three settings in the provider entry from the previous section keep compaction working on such a server:

```yaml
- id: llm-pi-ai
  config:
    providers:
      my-server:
        apiKeyEnv: MY_SERVER_API_KEY
        api: openai-completions
        baseURL: http://model-host:8080/v1
        streamIdleTimeoutMs: 3600000
        timeoutMs: 7200000
        models:
          - id: my-model
            contextWindow: 131072
```

- `contextWindow` must equal the context size the server was started with, such as llama.cpp's `-c` or the `n_ctx` that `GET /props` reports. A model entry without it uses the provider's `defaultContextWindow`, 1,000,000 tokens unless set, so compaction starts too late and the summary request itself exceeds the server's context.
- `streamIdleTimeoutMs` is how long a request may stay silent, five minutes by default; reading 100,000 tokens on CPUs can take longer.
- `timeoutMs` bounds the whole request, including a long summary written at CPU speed.

## Connect to your wiki, Oracle, and Kibana

Three experimental plugins give the agent read-only access to systems on your network. Each is off by default. Switch it on in **Plugins**, then open its row's settings page: the wiki and Oracle rows hold a list of wikis or databases, and every setting applies when you save. The settings can also go in `~/.dsh/profiles/web/cordis.patch.yml`:

| Plugin | Tools | Settings |
|---|---|---|
| **Local wiki (MediaWiki)** | `wiki_search`, `wiki_read` | `wikis`: an `id` and the `apiUrl` of the wiki's `api.php` for each wiki |
| **Oracle database (read-only)** | `oracle_schema`, `oracle_query` | `databases`: an `id`, `connectString`, `user`, and `passwordEnv`, the credential that holds the password, for each database |
| **Kibana logs and dashboards** | `kibana_data_views`, `kibana_fields`, `kibana_search`, `kibana_saved_objects`, `kibana_saved_object` | `url`, plus `username` and `passwordEnv`, or `apiKeyEnv` |

```yaml
- id: mediawiki
  config:
    wikis:
      - id: it
        apiUrl: http://wiki.intranet/w/api.php
- id: oracle-db
  config:
    databases:
      - id: reports
        connectString: dbhost:1521/ORCLPDB1
        user: report_reader
        passwordEnv: ORACLE_REPORTS_PASSWORD
- id: kibana
  config:
    url: http://kibana.intranet:5601
    username: dsh_reader
    passwordEnv: KIBANA_PASSWORD
```

Store the Oracle passwords on the settings page, or start `dsh` with the password variables set, for example `ORACLE_REPORTS_PASSWORD=... KIBANA_PASSWORD=... dsh web --no-open`, and list the three hosts in `no_proxy` when the host uses an HTTP proxy. Use database and Kibana accounts that can only read. The [MediaWiki](../../../packages/experimental/mediawiki/README.md), [Oracle](../../../packages/experimental/oracle-db/README.md), and [Kibana](../../../packages/experimental/kibana/README.md) references describe every setting and limit.

## Share read-only links

The **Read-only share links** plugin, off by default, gives a conversation, a file, or a folder a link that anyone who can reach your `dsh web` server can open without signing in. Switch it on in **Plugins**, then choose **Share read-only link** from a conversation's **More actions** menu or from the context menu of a file or folder in **Workspace files**. A conversation page shows new messages as they arrive; a folder with an `index.html`, such as a generated chart or website, opens as a site. **Stop sharing** in the same dialog revokes the link.

The link uses the address you opened dsh at, so a link copied over an SSH tunnel from `http://127.0.0.1:3080` works only on that machine. To share with colleagues, start the Web UI on an address they can reach, for example `dsh web --no-open --host 192.0.2.10`, and copy links from `http://192.0.2.10:3080`. The pages come from your dsh server only; nothing is uploaded anywhere. The [share links reference](../../../packages/experimental/share-links/README.md) describes what each page shows and its limits.

## Sign in with LDAP instead of the token link

The Web UI includes **LDAP sign-in**, off by default, which replaces the printed token link with a sign-in page that checks usernames and passwords against your directory. Open **Settings → LDAP sign-in**, enter the directory URL, the service account and its password, the search base, and the allowed users, then turn on **Enable LDAP sign-in** and save. The change applies without a restart.

Open the Web UI address in a private window, sign in with a listed account, then turn the token link off with `- id: authentication-token` and `disabled: true` in `~/.dsh/profiles/web/cordis.patch.yml` and restart dsh. Removing a user or switching sign-in off signs those users out at once. Every allowed user has full owner access, and with `ldap://` passwords cross the network unencrypted. The [LDAP sign-in reference](../../../packages/host/authentication-ldap/README.md) covers profile-file settings, Active Directory filters, StartTLS, and recovery.

## Get an email when a turn ends

The Web UI includes **Email results**, off by default, which emails the answer or the error each time a turn ends in a conversation you choose, with the files the agent delivered attached up to 7 MiB per email. Open **Settings → Email results**, enter your SMTP server, its port and connection security, the account and password if the server needs a sign-in, the sender, and optionally default recipients, then save and choose **Send test email**. Turn on **Enable result emails** and save, then choose **Email me the result** in a conversation's menu and enter the addresses for that conversation; **Change email recipients** and **Stop emailing results** in the same menu change or stop it. A turn you stop sends nothing. Harness connects only to the SMTP server you entered, and a failed email never affects the conversation. The [Email results reference](../../../packages/host/email-notifications/README.md) lists every setting, which turn endings send an email, and how files are attached.

## Browse with your own Chrome

The agent can open, read, and operate pages in the Chrome on your computer, with your signed-in sessions, through the bundled browser extension. The extension connects through the Web UI tab, so nothing listens on your computer.

1. In the Web UI, open **Plugins** and switch on **Browser use (your Chrome)**.
2. Copy the archive's `browser-extension` directory to the computer that opens the Web UI. In Chrome, open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked**, and choose that directory.
3. In the extension's options, add the Web UI address, then add each site the agent may use.

Keep the Web UI tab open while the agent browses; it works in a tab group named "DSH agent". The [browser bridge reference](../../../packages/experimental/browser-use-extension-bridge/README.md) describes the tools and their limits.

## Command sandbox

The agent runs shell commands in a sandbox that limits writes to the workspace. On Linux the sandbox uses bubblewrap or Landlock. The RHEL 8 kernel has no Landlock and server installations usually lack bubblewrap, so the archive includes a static bubblewrap build at `libexec/sandbox/bwrap`. The launcher appends that directory to `PATH`, so a `bwrap` already installed on the host takes precedence.

bubblewrap requires unprivileged user namespaces, which RHEL 8 enables by default. A hardened host that sets `user.max_user_namespaces` to `0` makes shell commands fail with a sandbox-unavailable error. Ask an administrator to raise the limit, or select the **Full access** permission mode to run commands without confinement.

## Files and data

| Path | Contents |
|---|---|
| `dsh` | Launcher |
| `libexec/dsh` | Executable containing Node.js and the application |
| `libexec/dsh-rg` | ripgrep for the search tools |
| `libexec/sandbox/bwrap` | Static bubblewrap for the command sandbox |
| `libexec/linux-x64/downloads.json` | Locked sources of optional runtime downloads |
| `libexec/local-only/` | Local-only archive only: the overlay the launcher adds for each profile, and `default.yml` for custom profiles |
| `browser-extension/` | Chrome extension for browsing with your own Chrome |
| `licenses/` | Licenses of bundled components outside `THIRD_PARTY_NOTICES.md` |

Sessions, settings, and credentials live in `~/.dsh`, or in `$DSH_HOME` when it is set. The executable extracts its native modules to `~/.cache/pkg` on first use; set `PKG_NATIVE_CACHE_PATH` to another directory when the home directory is mounted `noexec`. To uninstall, delete the extracted directory, then delete `~/.dsh` and `~/.cache/pkg` if their data is no longer needed.

Requests to the official DeepSeek API include the session log by default, and explicit feedback uploads the session through OpenTelemetry. The [CLI reference](../../../apps/cli/reference/README.md) describes both uploads and how to turn them off; `DSH_TELEMETRY_DISABLED=1` turns off the OpenTelemetry upload. The local-only archive performs neither upload.

## Limitations

- Only x86_64 hosts are supported. The host needs glibc 2.28 and the libstdc++ of GCC 8 or newer.
- Installing plugins that the release does not bundle requires `pnpm` on `PATH`.
- Office conversion tools report LibreOffice Kit as unavailable; Office skills use the host's Python.
- Voice Input, an experimental plugin, requires glibc 2.32 and does not work on RHEL 8.
