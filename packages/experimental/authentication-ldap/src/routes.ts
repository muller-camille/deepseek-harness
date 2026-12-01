/** Absolute pathnames of the sign-in routes and the browser-relative form of the session route. */

/** Sign-in page (GET) and form submission (POST). */
export const LOGIN_PATH = '/login'

/** Sign-out submission (POST). */
export const LOGOUT_PATH = '/logout'

/** Owner-only route answering the signed-in username. */
export const SESSION_PATH = '/api/ldap.session'

/** Browser-relative form of {@link SESSION_PATH}. */
export const SESSION_ROUTE = SESSION_PATH.slice(1)

/** Browser-relative form of {@link LOGOUT_PATH}. */
export const LOGOUT_ROUTE = LOGOUT_PATH.slice(1)
