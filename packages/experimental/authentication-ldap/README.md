---
description: "Sign in to the Web UI with directory accounts through LDAP instead of the token link, with the allowed users editable on the Plugins page."
kind: "package-bundle"
---

# @deepseek-ai/dsh-authentication-ldap

English | [中文](README.zh.md)

## Summary

Let people sign in to the `dsh web` UI with their directory account instead of the token link. A browser without a session that opens the application is sent to a sign-in page; a listed user's password is checked against your LDAP server by searching with a service account and binding as the found entry. The directory settings and the list of allowed users are edited on the Plugins page and apply at once. This published experimental package activates only when explicitly mounted.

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

The `dsh` installation ships this package as an optional bundle that shipped profiles leave off. Its [`cordis.patch.yml`](cordis.patch.yml) inserts the `authentication-ldap` entry.

### 1. Configure the directory

Add the entry's settings to `$DSH_HOME/profiles/<profile>/cordis.patch.yml`, where `<profile>` is `web` for `dsh web`. Settings in this file can later be edited on the Plugins page; settings given with `--patch` cannot.

```yaml
- id: authentication-ldap
  config:
    url: ldap://ldap.corp.example:389
    bindDn: cn=dsh-reader,ou=services,dc=corp,dc=example
    baseDn: ou=people,dc=corp,dc=example
    userFilter: (&(objectClass=inetOrgPerson)(uid={username}))
    allowedUsers: [alice, bob]
```

Store the service account's password under the reference `LDAP_BIND_PASSWORD` in the credential store, `$DSH_HOME/.credentials.yaml` by default, or set it in the environment that starts dsh. For Active Directory, use `userFilter: (sAMAccountName={username})`.

### 2. Switch it on and test

Switch on **LDAP sign-in** on the Plugins page. The server now prints `dsh web (LDAP sign-in): <address>/login` beside the token link, and opening the application root without a session shows the sign-in page. Sign in with a listed account in a private window to check the settings.

### 3. Remove the token link

While the token plugin stays on, the printed token link still signs a browser in. Once LDAP sign-in works, turn the token link off by adding this entry to the same file and restarting dsh:

```yaml
- id: authentication-token
  disabled: true
```

The server then prints only the LDAP address, and token links, including `/connect` for API clients, stop working. If the directory settings are wrong at that point, nobody can sign in; start dsh once with a patch file that re-enables the token row, `dsh web --patch restore.yml` with `- id: authentication-token` and `disabled: false`, to repair them.

### Allowed users and online editing

Every allowed user signs in as the owner, with the same access the token link grants, including running commands through the agent and seeing every conversation. List only people who may operate this server.

On the Plugins page, open **LDAP sign-in** and its row to edit the directory URL, the service account, the search base, the user filter, the allowed users, the timeout, and StartTLS. A save applies to the next sign-in. Removing a user refuses that user's next request and closes their open connections; their browser returns to the sign-in page. Usernames are compared without regard to case.

The sidebar shows **Sign out** with the signed-in username; signing out clears the session cookie on that browser.

### Security notes

- With an `ldap://` URL and `startTls` off, passwords cross the network unencrypted. Prefer `ldaps://`, or turn on `startTls`; an internal certificate authority is trusted through the `NODE_EXTRA_CA_CERTS` environment variable.
- A username not in `allowedUsers` is refused before the directory is contacted, so failed attempts against unlisted accounts do not count toward the directory's lockout policy.
- A failed sign-in answers after `failureDelayMs`. Lockout after repeated failures is left to the directory.
- The session cookie is `HttpOnly` and `SameSite=Strict`, is signed with a secret kept in the credential store, and lasts `cookieMaxAgeDays`. A password change in the directory does not end an existing session; removing the user does.

### Configuration

| Field | Default | Editable online | Meaning |
|---|---|---|---|
| `url` | required | yes | `ldap://host[:port]` or `ldaps://host[:port]` |
| `startTls` | `false` | yes | Upgrade an `ldap://` connection with StartTLS before any password is sent |
| `bindDn` | required | yes | Distinguished name of the read-only service account |
| `bindPasswordEnv` | `LDAP_BIND_PASSWORD` | yes | Credential reference holding the service account's password |
| `baseDn` | required | yes | Search base for user entries |
| `userFilter` | `(uid={username})` | yes | Filter in parentheses with `{username}` placeholders; the username is escaped |
| `allowedUsers` | `[]` | yes | Usernames that may sign in |
| `timeoutMs` | `10000` | yes | Budget for connecting and for each directory operation |
| `failureDelayMs` | `1000` | no | Delay before answering a failed sign-in |
| `cookieMaxAgeDays` | `30` | no | Absolute session lifetime in days |

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` loads the session signing secret from the credential store, creating it on first use, and registers one ConnectionAuthentication provider, two anonymous Web server routes, the owner-only `GET /api/ldap.session` route, a `webserver/request` listener, and the `webserver/entry-url` contribution.

| Route | Behavior |
|---|---|
| `GET /login` | The sign-in page in the browser's language, or a redirect to `./` for a browser whose session names an allowed user |
| `POST /login` | Reads an `application/x-www-form-urlencoded` body of at most 8 KiB and checks the user; success sets the cookie and redirects to `./` |
| `POST /logout` | Clears the cookie and redirects to `login?signed-out` |
| `GET /api/ldap.session` | `{ username }`, or `{ username: null }` for a browser signed in another way |

The `webserver/request` listener redirects a bare `GET /` or `HEAD /`, without a query, to `login` when `connection.admit` answers 401, so a request carrying the token link's query still reaches the token plugin. Both sign-in routes are `anonymous`, so the Connection request-source policy checks their Host and Origin; the sign-in page sends `Referrer-Policy: same-origin` because `no-referrer` makes browsers post the form with `Origin: null`, which that policy refuses.

A sign-in normalizes the username to trimmed lower case and checks it against `allowedUsers` first. It then resolves the service-account reference and runs `verifyCredentials` with ldapts over a fresh connection: optional StartTLS, a simple bind as `bindDn`, a subtree search under `baseDn` with the filter whose `{username}` placeholders hold the RFC 4515-escaped username and a size limit of 2, and a simple bind as the single entry found. An empty password is refused before any connection, because a simple bind with an empty password is an unauthenticated bind. No entry, more than one entry, or a wrong password is a rejection; a refused service account, a missing reference value, or any connection or protocol failure is reported as unavailable, logged, and answered with 503.

The session cookie, `dsh-ldap-<sha256 of the authority>`, carries the username, the request authority, and the issue and expiry instants, signed with HMAC-SHA-256. The provider returns one owner Peer per allowed user. A `settings/document-updated` event, and any request from a removed user, disposes the Peers of users no longer listed, which ends their Remote streams.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, routes, provider, redirect, and Peers |
| [`src/directory.ts`](src/directory.ts) | Filter escaping and the search-then-bind check |
| [`src/session.ts`](src/session.ts) | Signed session cookies |
| [`src/login-page.ts`](src/login-page.ts) | The localized sign-in page |
| [`src/form.ts`](src/form.ts) | Bounded form body reading |
| [`src/client/`](src/client/) | Sidebar sign-out action and the Plugins page form |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Token authentication](../../host/authentication-token/README.md) — the token link this plugin can replace.
- [Client connection](../../client/connection/README.md) — ConnectionAuthentication and the request-source policy.
- [Settings](../../settings/settings/README.md) — volatile fields and the forms that edit them.
- [Public deployments](../../../docs/user/guide/public-deployments.md) — serving the Web UI on a network address.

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
- A password change or a disabled account in the directory does not end an existing session until it expires or the user is removed from `allowedUsers`.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/fake-ldap.ts` answers binds, equality searches, and StartTLS refusals over real TCP with ldapts' BER codec, so the unit and Loader composition specs run without a directory server. `tests/openldap.e2e.ts` runs against a real server when `DSH_LDAP_E2E_URL` is set; it expects `cn=dsh,ou=services,dc=corp,dc=test` with password `service-secret` and `uid=alice,ou=people,dc=corp,dc=test` with password `alice-pass`, such as `slapd` from Alpine's `openldap` and `openldap-back-mdb` packages loaded with those entries.

</details>
