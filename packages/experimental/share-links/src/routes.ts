/**
 * Absolute pathnames the Host registers share-links routes under and the document-relative forms the browser
 * addresses; see .agents/notes/implemented/architecture/2026-09-14-web-document-relative-app-routes.md.
 */

/** Absolute registration path of the owner's link listing. */
export const SHARE_LIST_PATH = '/api/share.list'

/** Absolute registration path that creates or returns a link. */
export const SHARE_CREATE_PATH = '/api/share.create'

/** Absolute registration path that revokes a link. */
export const SHARE_REVOKE_PATH = '/api/share.revoke'

/** Browser-relative form of {@link SHARE_LIST_PATH}. */
export const SHARE_LIST_ROUTE = SHARE_LIST_PATH.slice(1)

/** Browser-relative form of {@link SHARE_CREATE_PATH}. */
export const SHARE_CREATE_ROUTE = SHARE_CREATE_PATH.slice(1)

/** Browser-relative form of {@link SHARE_REVOKE_PATH}. */
export const SHARE_REVOKE_ROUTE = SHARE_REVOKE_PATH.slice(1)

/** Absolute prefix of the public pages; `/share/<id>/` serves one link. */
export const SHARE_PAGE_PREFIX = '/share'
