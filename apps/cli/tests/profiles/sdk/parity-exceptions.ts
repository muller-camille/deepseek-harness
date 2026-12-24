/**
 * Recorded differences between the SDK and Web standard model context. An entry with `debt` is an inconsistency
 * to fix; fixing it makes the entry stale, so the fix removes it. The entries also apply to the Team-on comparison.
 */
import type { ParityException } from './parity.ts'

const modelSelection = 'Web enables subagent model selection and discovery; SDK delegation inherits the caller model by default.'
const webSurface = 'The Web profile tells the model about the GUI that serves it; the SDK has no graphical surface.'
const harnessSource = 'Web composes harness-dev-context to name the Harness checkout that serves its GUI; SDK embedders do not run the GUI.'
const primaryRuntime = 'The Web application always ships the primary runtime and selects it for the web profile; the SDK uses it only when the caller provides DSH_PRIMARY_RUNTIME or downloads it, and otherwise points the Office skills at the user Python.'
const presetRegistry = 'Web mounts each Session agent from an agent preset selected through the registry; the SDK composes its agent rows directly, so its base row stays disabled.'
const sdkTransport = 'The SDK serves JSON-RPC over stdio instead of a Web server; the rows contribute no model context.'

/** Every accepted difference; an entry that no longer matches an observed difference fails the comparison. */
export const parityExceptions: readonly ParityException[] = [
  { kind: 'tool', key: 'list_subagent_models', side: 'web', reason: modelSelection },
  { kind: 'schema', key: 'subagent:/parameters/properties/provider', reason: modelSelection },
  { kind: 'schema', key: 'subagent:/parameters/properties/model', reason: modelSelection },
  { kind: 'schema', key: 'subagent:/parameters/properties/reasoning_effort', reason: modelSelection },
  { kind: 'config', key: 'tool-subagent:/config/modelSelection', reason: modelSelection },
  { kind: 'config', key: 'tool-subagent:/config/modelDiscovery', reason: modelSelection },
  { kind: 'section', key: 'app:web-surface', side: 'web', reason: webSurface },
  { kind: 'section', key: 'runtime-context/app:web-surface', side: 'web', reason: webSurface },
  { kind: 'section', key: 'harness:source', side: 'web', reason: harnessSource },
  { kind: 'section', key: 'runtime-context/harness:source', side: 'web', reason: harnessSource },
  { kind: 'config', key: 'tool-plugin-manager:/disabled',
    reason: 'Web gates the tool on a profile-backed Host; the SDK always boots a profile, so both expose plugin_manager.' },
  { kind: 'config', key: 'tool-plugin-market', side: 'web',
    reason: 'The Web preset declares the plugin market tools switched off; the SDK profile omits the row, so neither side exposes the tools.' },
  { kind: 'config', key: 'workspace-dependencies:/disabled', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/source', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/root', reason: primaryRuntime },
  { kind: 'config', key: 'skill-office:/config/pythonEnvironment', reason: primaryRuntime },
  { kind: 'config', key: 'hmr:/disabled',
    reason: 'The SDK disables HMR so one stdio connection never observes its server or agent dependencies replaced; plugin_manager changes report restart-required instead of applied.' },
  { kind: 'config', key: 'session-title-llm:/disabled',
    reason: 'The SDK has no title surface and skips the separate title request; the request is outside the agent context.' },
  { kind: 'config', key: 'sdk-app-startup', side: 'sdk', reason: sdkTransport },
  { kind: 'config', key: 'sdk-jsonrpc-server', side: 'sdk', reason: sdkTransport },
  { kind: 'config', key: 'agent-preset-registry:/disabled', reason: presetRegistry },
  { kind: 'config', key: 'agent-preset-registry:/config', reason: presetRegistry },
  { kind: 'config', key: 'connection:/config', reason: 'Web passes the trusted hosts of its Web server to the client connection; the SDK has no browser transport.' },
]

const graphicalContext: readonly ParityException[] = [
  { kind: 'section', key: 'app:web-surface', side: 'web', reason: webSurface },
  { kind: 'section', key: 'runtime-context/app:web-surface', side: 'web', reason: webSurface },
  { kind: 'section', key: 'harness:source', side: 'web', reason: harnessSource },
  { kind: 'section', key: 'runtime-context/harness:source', side: 'web', reason: harnessSource },
]

/**
 * Every accepted difference between an Agent of the `sdk-preset` profile and the Web Agent of the same agent
 * preset, by preset id. Both sides mount the same declaration, so only Host rows of one side can differ. A preset
 * whose persona is the complete system prompt renders no Host section. A preset the Web bundle declares needs an
 * entry here.
 */
export const presetParityExceptions: Readonly<Record<string, readonly ParityException[]>> = {
  standard: graphicalContext,
  chat: [],
  ptc: graphicalContext,
  minimal: [],
  cordis: graphicalContext,
}

const browserTransport = 'Web serves a browser client over its Web server; the row carries that transport, the client module roster, or the client runtime. The SDK serves JSON-RPC over stdio.'
const browserApi = 'The row serves the browser client: a Remote API, a GUI action, or a Session projection the GUI renders. The SDK protocol exposes none of them.'
const webOnly = 'Product telemetry and analytics of the Web application; the row is switched off outside the web profile.'

/** Web Host rows that `sdk-preset` lacks, with the reason each has no counterpart. */
function webOnlyRows(reason: string, ids: readonly string[]): ParityException[] {
  return ids.map(key => ({ kind: 'config', key, side: 'web', reason }))
}

/**
 * Every accepted difference between the Host rows of the `sdk-preset` profile and the Web composition; the agent
 * preset declarations must be equal and take no exception. Web rows of browser UI plugins are not compared.
 */
export const presetConfigParityExceptions: readonly ParityException[] = [
  { kind: 'config', key: 'sdk-app-startup', side: 'sdk', reason: sdkTransport },
  { kind: 'config', key: 'sdk-jsonrpc-server', side: 'sdk', reason: sdkTransport },
  ...webOnlyRows(browserTransport, [
    'web-startup', 'webserver', 'authentication-token', 'authentication-ldap', 'api-remotes', 'cordis-client-runner', 'client-hmr',
    'modules', 'script-realm', 'script-realm-iframe', 'locale', 'shortcuts', 'resources', 'remote-connection',
  ]),
  ...webOnlyRows(browserApi, [
    'session-controller', 'job-controller', 'terminal-controller', 'workspace-files', 'settings-controller',
    'workspace-controller', 'directory-picker', 'plugin-inventory', 'open-in-app', 'shared-texture', 'session-log-download',
    'message-feedback', 'message-quotes', 'session-stats', 'session-turn-outline', 'workspace-changes', 'deepseek-chat-import',
  ]),
  { kind: 'config', key: 'device-hub', side: 'web',
    reason: 'Device Hub tracks browser logins and presence for the Web client. The SDK has no browser login.' },
  ...webOnlyRows(webOnly, ['product-telemetry', 'product-analytics']),
  { kind: 'config', key: 'web-runtime', side: 'web', reason: webSurface },
  { kind: 'config', key: 'harness-dev-context', side: 'web', reason: harnessSource },
  { kind: 'config', key: 'session-reference', side: 'web',
    reason: 'A Session reference enters a prompt through the Web composer; the SDK protocol carries text and image blocks only.' },
  { kind: 'config', key: 'mcp-account', side: 'web',
    reason: 'Starting an MCP OAuth authorization needs the Web server; the SDK connects OAuth servers only with a saved grant.' },
  { kind: 'config', key: 'session-title-llm:/disabled',
    reason: 'The SDK has no title surface and skips the separate title request, which would add a model call to each Session; the request is outside the agent context.' },
  { kind: 'config', key: 'connection:/config', reason: 'Web passes the trusted hosts of its Web server to the client connection; the SDK has no browser transport.' },
  { kind: 'config', key: 'workspace-dependencies:/disabled', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/source', reason: primaryRuntime },
  { kind: 'config', key: 'workspace-dependencies:/config/root', reason: primaryRuntime },
  { kind: 'config', key: 'skill-office:/config/pythonEnvironment', reason: primaryRuntime },
  ...webOnlyRows(
    'Computer use is a built-in Web setting, off by default, whose rows load the native providers and window previews; the SDK reaches Computer use through the cua-mcp profile instead.',
    ['ui-cua', 'cua-runtime'],
  ),
]
