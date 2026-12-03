/**
 * Absolute pathname the Host registers the progress route under and the document-relative form the browser
 * addresses; see .agents/notes/implemented/architecture/2026-09-14-web-document-relative-app-routes.md.
 */

/** Absolute registration path of the running compaction progress route; `?session=<id>` names the Session. */
export const COMPACTION_PROGRESS_PATH = '/api/compaction.progress'

/** Browser-relative form of {@link COMPACTION_PROGRESS_PATH}. */
export const COMPACTION_PROGRESS_ROUTE = COMPACTION_PROGRESS_PATH.slice(1)
