/** Text forms the result-email settings accept, shared by the Host schema and the Settings section. */

/** A mailbox address without a display name. */
export const ADDRESS_PATTERN = /^[^\s@<>()[\]",;:\\]+@[^\s@<>()[\]",;:\\]+$/u

/** A host name, an IPv4 address, or an IPv6 address without brackets; a scheme, a path, or a port is refused. */
export const HOST_PATTERN = /^(?:[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.?|[0-9A-Fa-f]*:[0-9A-Fa-f:.]*:[0-9A-Fa-f.]*)$/u

/** An `http:` or `https:` origin with an optional path, without a query or a fragment. */
export const LINK_BASE_URL_PATTERN = /^https?:\/\/[^\s/?#]+(?:\/[^\s?#]*)?$/u

/** Names a credential reference can take. */
export const CREDENTIAL_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/u

/** How the connection to the SMTP server is protected. */
export type SmtpSecurity = 'starttls' | 'tls' | 'none'

/** Every {@link SmtpSecurity} mode, in the order Settings offers them. */
export const SMTP_SECURITY: readonly SmtpSecurity[] = ['starttls', 'tls', 'none']
