# Agent Note: A `public` route policy for anonymous shared reads

Status: implemented

English | [中文](2026-11-30-public-read-route-policy.zh.md)

## Problem

[Read-only share links](../../../../packages/experimental/share-links/README.md) serve a conversation, file, or folder at `/share/<id>/` to people who hold no Web UI credential. The [browser-trust boundary](2026-07-28-api-browser-trust-boundary.md) applies its Origin and `Sec-Fetch-Site` checks to anonymous routes as well as authenticated ones. Two legitimate share reads fail those checks: a link clicked on another site's page sends `Sec-Fetch-Site: cross-site` over HTTPS and loopback, and every request from a shared page that runs in a CSP sandbox without `allow-same-origin` carries `Origin: null`. Module scripts, fonts, and `fetch` calls of a shared website, and the conversation page's live polling, are such requests. Serving shared pages with the Web UI's own origin instead would let shared scripts read the owner's cookie and call `/api`.

## Decision

`WebAuthPolicy` has a fourth value, `public`. The Web server treats it like `anonymous`: no credential is required, and without an authorization decision it admits the request. Connection's `webserver/authorize` listener applies the full request-source policy to `public` requests other than GET and HEAD. For `public` GET and HEAD requests it applies only the Host check, which defends against DNS rebinding; `isTrustedApiRequest` takes `markers: 'ignore'` for that case.

The share-links plugin registers its `/share` prefix route as `public` and serves every response with `Content-Security-Policy: sandbox` without `allow-same-origin`. Shared documents therefore run with an opaque origin: they cannot read the Web UI's cookies or storage, and their requests to `/api` carry `Origin: null`, which `/api`'s `required` policy still refuses. Share responses carry `Access-Control-Allow-Origin: *`, so a sandboxed shared page can read its own share's files.

## Alternatives considered

- **Keep `anonymous` and serve shares from the Web UI origin.** Shared HTML and the transcript renderer would then run with access to the owner's cookie and `/api`; one rendering or sanitizer gap would hand the viewer the owner's session.
- **A second listener for shares.** A separate port gives shares their own origin, but it adds a bind address, TLS material, Host trust, and firewall configuration for every deployment that shares links.
- **A share-specific authorization listener ahead of Connection.** The plugin would have to reimplement the Host check without access to Connection's `trustedHosts`, and two listeners would decide one request's source policy.
- **Relax the marker checks for all anonymous routes.** Anonymous POST routes such as pairing depend on the cross-site check against request forgery.

## Consequences

A `public` route's GET and HEAD responses are readable by any page that knows the URL, which is acceptable only for content meant for anyone holding the link; such routes carry their own unguessable capability, as share ids do, and must not cause side effects on GET. Shared websites work with module scripts, fetched data, and links opened from other sites, while their scripts stay outside the Web UI's origin. Connection's source policy now has one documented exception, keyed to the route policy rather than to request paths.
