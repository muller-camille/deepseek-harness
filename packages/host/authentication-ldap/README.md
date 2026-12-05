---
description: "Sign in to the Web UI with directory accounts through LDAP instead of the token link; built into Web profiles and switched on in Settings."
kind: "package-reference"
---

# @deepseek-ai/dsh-host-authentication-ldap

English | [中文](README.zh.md)

## Summary

Let people sign in to the `dsh web` UI with their directory account instead of the token link. Every Web profile includes LDAP sign-in switched off; while it is off, Web access works exactly as without it. Switch it on in Settings → LDAP sign-in after entering the directory settings: a browser without a session is then sent to a sign-in page, and a listed user's password is checked by searching with a service account and binding as the found entry. Settings changes apply without a restart.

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

The [Web bundle](../../bundle/web-app/README.md) inserts the `authentication-ldap` row in every profile except `desktop`, with no settings, so LDAP sign-in is present but off. While `enabled` is false, the plugin admits no browser, does not redirect the application root, sends `/login` to the application, and adds no startup address; the token link works as before.

### 1. Configure the directory

Open Settings → **LDAP sign-in** and fill in the directory URL, the service account's distinguished name, the search base, the user filter, and the allowed users. Type the service account's password in **Service account password**: it is saved in the credential store under the name in **Password credential name**, `LDAP_BIND_PASSWORD` by default, and never appears in the profile files. For Active Directory, use the user filter `(sAMAccountName={username})`.

The same settings can be written to the row in `$DSH_HOME/profiles/<profile>/cordis.patch.yml`, where `<profile>` is `web` for `dsh web`. Settings in this file stay editable in Settings; settings given with `--patch` do not. Address the shipped row by its id; an `- insert` with the same id replaces the shipped row.

```yaml
- id: authentication-ldap
  config:
    enabled: true
    url: ldap://ldap.corp.example:389
    bindDn: cn=dsh-reader,ou=services,dc=corp,dc=example
    baseDn: ou=people,dc=corp,dc=example
    userFilter: (&(objectClass=inetOrgPerson)(uid={username}))
    allowedUsers: [alice, bob]
```

### 2. Switch it on and test

Turn on **Enable LDAP sign-in** and save. Saving refuses to switch sign-in on while the URL, the service account, or the search base is empty, and the Host refuses such a write from any other surface; a profile file that sets `enabled: true` without them fails to load the row. From then on, opening the application root without a session shows the sign-in page, and a restarted server prints `dsh web (LDAP sign-in): <address>/login` beside the token link. Sign in with a listed account in a private window to check the settings.

### 3. Remove the token link

While the token plugin stays on, the printed token link still signs a browser in. Once LDAP sign-in works, turn the token link off by adding this entry to the same file and restarting dsh:

```yaml
- id: authentication-token
  disabled: true
```

The server then prints only the LDAP address, and token links, including `/connect` for API clients, stop working. If LDAP sign-in is then switched off or its settings are wrong, nobody can sign in; start dsh once with a patch file that re-enables the token row, `dsh web --patch restore.yml` with `- id: authentication-token` and `disabled: false`, to repair them.

### Allowed users and online editing

Every allowed user signs in as the owner, with the same access the token link grants, including running commands through the agent and seeing every conversation. List only people who may operate this server.

A save applies to the next request. Removing a user refuses that user's next request and closes their open connections; switching sign-in off does the same for every LDAP user. Their browser returns to the sign-in page, or to the application while sign-in is off. Usernames are compared without regard to case.

The sidebar shows **Sign out** with the signed-in username; signing out clears the session cookie on that browser.

To remove LDAP sign-in from a profile entirely, including its Settings section, add `- id: authentication-ldap` with `disabled: true` to the profile's `cordis.patch.yml`.

### Security notes

- With an `ldap://` URL and `startTls` off, passwords cross the network unencrypted. Prefer `ldaps://`, or turn on `startTls`; an internal certificate authority is trusted through the `NODE_EXTRA_CA_CERTS` environment variable.
- A username not in `allowedUsers` is refused before the directory is contacted, so failed attempts against unlisted accounts do not count toward the directory's lockout policy.
- A failed sign-in answers after `failureDelayMs`. Lockout after repeated failures is left to the directory.
- The session cookie is `HttpOnly` and `SameSite=Strict`, is signed with a secret kept in the credential store, and lasts `cookieMaxAgeDays`. The secret is created the first time sign-in is switched on. A password change in the directory does not end an existing session; removing the user or switching sign-in off does.

### Configuration

| Field | Default | In Settings | Meaning |
|---|---|---|---|
| `enabled` | `false` | yes | Whether LDAP sign-in governs Web access |
| `url` | required while enabled | yes | `ldap://host[:port]` or `ldaps://host[:port]` |
| `startTls` | `false` | yes | Upgrade an `ldap://` connection with StartTLS before any password is sent |
| `bindDn` | required while enabled | yes | Distinguished name of the read-only service account |
| `bindPasswordEnv` | `LDAP_BIND_PASSWORD` | yes | Credential reference holding the service account's password |
| `baseDn` | required while enabled | yes | Search base for user entries |
| `userFilter` | `(uid={username})` | yes | Filter in parentheses with `{username}` placeholders; the username is escaped |
| `allowedUsers` | `[]` | yes | Usernames that may sign in |
| `timeoutMs` | `10000` | yes | Budget for connecting and for each directory operation |
| `failureDelayMs` | `1000` | no | Delay before answering a failed sign-in |
| `cookieMaxAgeDays` | `30` | no | Absolute session lifetime in days |

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-host-authentication-ldap) is the exhaustive source for every accepted field.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` registers one ConnectionAuthentication provider, two anonymous Web server routes, the owner-only `GET /api/ldap.session` route, a `webserver/request` listener, and the `webserver/entry-url` contribution. Each reads the volatile policy per request; sign-in is on only while `enabled` is true and `url`, `bindDn`, and `baseDn` are set. The session signing secret is loaded from the credential store, and created there on first use, when the row starts with sign-in on or when sign-in is switched on; a failed load is logged and retried by the next sign-in, which answers 503 while it keeps failing.

| Route | While on | While off |
|---|---|---|
| `GET /login` | The sign-in page in the browser's language, or a redirect to `./` for a browser whose session names an allowed user | Redirect to `./` |
| `POST /login` | Reads an `application/x-www-form-urlencoded` body of at most 8 KiB and checks the user; success sets the cookie and redirects to `./` | Redirect to `./` without reading the body |
| `POST /logout` | Clears the cookie and redirects to `login?signed-out` | Same |
| `GET /api/ldap.session` | `{ username }`, or `{ username: null }` for a browser signed in another way | `{ username: null }` |

While on, the `webserver/request` listener redirects a bare `GET /` or `HEAD /`, without a query, to `login` when `connection.admit` answers 401, so a request carrying the token link's query still reaches the token plugin. Both sign-in routes are `anonymous`, so the Connection request-source policy checks their Host and Origin; the sign-in page sends `Referrer-Policy: same-origin` because `no-referrer` makes browsers post the form with `Origin: null`, which that policy refuses.

A sign-in captures the policy when the request arrives. It normalizes the username to trimmed lower case and checks it against `allowedUsers` first. It then resolves the service-account reference and runs `verifyCredentials` with ldapts over a fresh connection: optional StartTLS, a simple bind as `bindDn`, a subtree search under `baseDn` with the filter whose `{username}` placeholders hold the RFC 4515-escaped username and a size limit of 2, and a simple bind as the single entry found. An empty password is refused before any connection, because a simple bind with an empty password is an unauthenticated bind. No entry, more than one entry, or a wrong password is a rejection; a refused service account, a missing reference value, or any connection or protocol failure is reported as unavailable, logged, and answered with 503.

The session cookie, `dsh-ldap-<sha256 of the authority>`, carries the username, the request authority, and the issue and expiry instants, signed with HMAC-SHA-256. The provider returns one owner Peer per allowed user. A `loader/volatile-update` event, and any request from a removed user, disposes the Peers of users the policy no longer admits, all of them while sign-in is off, which ends their Remote streams.

`Config` wraps the schema's Standard Schema validation, which Cordis runs at activation, for each volatile update, and before the configuration editor persists a Settings write, so `enabled: true` without the three directory fields is refused before it reaches the profile file. The wrapper is not enumerable, so the form schema the Host serves omits it, and the Settings section repeats the rule to mark the empty fields.

The browser half registers the sidebar sign-out action, and, while the Host serves the row's settings and the credentials Remote, the `ldap-sign-in` Settings section after Remote connection. The section stages the row's volatile fields through its configuration form and writes the password through `credentials.set` after the section is saved, under the reference the saved section names; `credentials/reference-updated` re-reads whether a password is stored.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: routes, provider, redirect, and Peers |
| [`src/config.ts`](src/config.ts) | `Config`, the enabling requirement, and the active directory settings |
| [`src/directory.ts`](src/directory.ts) | Filter escaping and the search-then-bind check |
| [`src/session.ts`](src/session.ts) | Signed session cookies |
| [`src/login-page.ts`](src/login-page.ts) | The localized sign-in page |
| [`src/form.ts`](src/form.ts) | Bounded form body reading |
| [`src/client/`](src/client/) | Sidebar sign-out action and the Settings section |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Token authentication](../authentication-token/README.md) — the token link this plugin can replace.
- [Client connection](../../client/connection/README.md) — ConnectionAuthentication and the request-source policy.
- [Settings](../../settings/settings/README.md) — volatile fields and the forms that edit them.
- [Public deployments](../../../docs/user/guide/public-deployments.md) — serving the Web UI on a network address.
- [Upgrade guide](../../../docs/upgrade-guide/v0.2.3-alpha.3/ldap-sign-in-built-in/guide.md) — moving from the optional bundle.

-----

<a id="model-experience"></a>
## Model Experience

### LDAP sign-in

#### What the model sees

Nothing. Sign-in happens in the browser and on the Web server; the `authentication-ldap` plugin registers no tool or system-prompt section and writes no Session event, and a signed-in user's requests reach the agent as the owner's, as with the token link.

#### Token effect

Zero. No model request changes.

#### KV Cache effect

None. The request prefix does not change.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Every allowed user acts as the single owner: conversations, settings, and plugins are shared, and nothing records which user started a turn beyond the server log of sign-ins.
- Access is a list of usernames; LDAP group membership is not consulted.
- With the token plugin turned off, API clients that exchange the token through `/connect` cannot connect.
- Only simple binds are supported; SASL and Kerberos are not.
- A password change or a disabled account in the directory does not end an existing session until it expires, the user is removed from `allowedUsers`, or sign-in is switched off.
- The printed startup address reflects the policy at startup; switching sign-in on in Settings shows the sign-in address after the next restart.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/fake-ldap.ts` answers binds, equality searches, and StartTLS refusals over real TCP with ldapts' BER codec, so the unit and Loader composition specs run without a directory server. `tests/openldap.e2e.ts` runs against a real server when `DSH_LDAP_E2E_URL` is set; it expects `cn=dsh,ou=services,dc=corp,dc=test` with password `service-secret` and `uid=alice,ou=people,dc=corp,dc=test` with password `alice-pass`, such as `slapd` from Alpine's `openldap` and `openldap-back-mdb` packages loaded with those entries. The Web bundle's `ldap-composition` spec boots the shipped row beside the token row in a Web and a Desktop profile.

</details>
