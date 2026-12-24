/** Shell chrome and General-nav dictionaries; feature rows own their copy. */

/** The settings namespace key union. */
export type SettingsKey = keyof typeof en

/** English dictionary and key-set source of truth. */
export const en = {
  'trigger': 'Settings',
  'shortcut.open': 'Open settings',
  'title': 'Settings',
  'close': 'Close',
  'openDocument': 'Open configuration file',
  'openDocument.error': 'Could not open configuration file',
  'general.nav': 'General',
  'general.group.general': 'Preferences',
  'general.group.display': 'Chat experience',
  'general.group.interaction': 'Interaction and shortcuts',
  'general.group.notifications': 'Notifications',
  'general.group.data': 'Data management',
  'general.group.updates': 'Version and updates',
  'general.currentVersion': 'Current version: {version}',
  'developerTools.title': 'Show coding view',
  'developerTools.error': 'Could not save. Please try again.',
  'developerTools.description': 'Shows trajectory, code diffs, and all Agent presets',
  'connection.error': 'Disconnected',
  'connection.connecting': 'Reconnecting',
  'connection.connected': 'Connected',
  'connection.reconnect': 'Disconnected, reconnect now',
  'connection.restart': 'Reconnecting, reconnect now',
  'hostRelease.title': 'Service version changed',
  'hostRelease.description': 'The service version changed. This page paused live updates; reload to load the new version.',
  'hostRelease.service': 'Service',
  'hostRelease.page': 'Page',
  'hostRelease.unknown': 'Unknown',
  'hostRelease.reload': 'Reload to load the new version',
  'hostRelease.later': 'Not now',
} satisfies Record<string, string>
