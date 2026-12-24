/**
 * Absolute pathnames the Host registers the email-notifications routes under and the document-relative forms the
 * browser addresses; see .agents/notes/archived/architecture/2026-09-14-web-document-relative-app-routes.md.
 */

/** Owner-only route answering whether result emails are on and whether one conversation sends them (GET). */
export const EMAIL_SESSION_PATH = '/api/email-notifications.session'

/** Owner-only route switching result emails on or off for one conversation (POST). */
export const EMAIL_SUBSCRIBE_PATH = '/api/email-notifications.subscribe'

/** Owner-only route answering the latest delivery attempt (GET). */
export const EMAIL_STATUS_PATH = '/api/email-notifications.status'

/** Owner-only route sending a test email with the saved settings (POST). */
export const EMAIL_TEST_PATH = '/api/email-notifications.test'

/** Browser-relative form of {@link EMAIL_SESSION_PATH}. */
export const EMAIL_SESSION_ROUTE = EMAIL_SESSION_PATH.slice(1)

/** Browser-relative form of {@link EMAIL_SUBSCRIBE_PATH}. */
export const EMAIL_SUBSCRIBE_ROUTE = EMAIL_SUBSCRIBE_PATH.slice(1)

/** Browser-relative form of {@link EMAIL_STATUS_PATH}. */
export const EMAIL_STATUS_ROUTE = EMAIL_STATUS_PATH.slice(1)

/** Browser-relative form of {@link EMAIL_TEST_PATH}. */
export const EMAIL_TEST_ROUTE = EMAIL_TEST_PATH.slice(1)
