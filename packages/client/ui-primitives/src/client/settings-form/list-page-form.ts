/**
 * A settings page made of one record list and the scalar fields under it, such
 * as a list of servers and the limits every server shares. The page stages both
 * through one form model and owns the credential state of the list's write-only
 * columns.
 */

import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { SettingsCredentials, type SettingsCredentialRemote } from './credentials.ts'
import {
  SettingsFormModel, type SettingsFieldSpec, type SettingsFieldState, type SettingsFormActions, type SettingsFormScope,
  type SettingsFormShell, type SettingsListActions,
} from './form-model.ts'
import type { SettingsListColumnSpec, SettingsListSecretSpec, SettingsListState } from './list-rows.ts'

/** The fields of a record-list page. */
export interface SettingsListPageSpec {
  /** The record list. */
  list: {
    /** Field name of the array inside the namespace section. */
    field: string
    /** The record keys the rows edit, in display order. */
    columns: SettingsListColumnSpec[]
    /** Write-only columns; the page stores their text through its credential store. */
    secrets?: Omit<SettingsListSecretSpec, 'credentials'>[]
  }
  /** Scalar fields under the list, in display order. */
  fields: SettingsFieldSpec[]
}

/** The page as its component renders it. */
export interface SettingsListPageState extends SettingsFormShell {
  /** The record list. */
  list: SettingsListState
  /** Scalar fields by name. */
  fields: Readonly<Record<string, SettingsFieldState>>
}

/** Every write action of a record-list page. */
export interface SettingsListPageActions extends SettingsFormActions, SettingsListActions {}

/** The face a record-list page's slot entry injects; its component reads the state through `useListPage`. */
export interface SettingsListPageInjected extends SettingsListPageActions {
  /** The page state. */
  hooks: { listPage: SnapshotStore<SettingsListPageState> }
}

/** Stages one record-list page until the reader saves it. */
export class SettingsListPageForm<T> {
  private readonly form: SettingsFormModel<T>
  private readonly credentials: SettingsCredentials | undefined
  private readonly store: SnapshotStore<SettingsListPageState>

  /**
   * @param scope - Host-backed configuration form of the plugin row.
   * @param spec - the list and the scalar fields.
   * @param credentials - the Host's credential reads and writes; required when the list has write-only columns.
   * @throws Error when the list has write-only columns and no credential store is given.
   */
  constructor(scope: SettingsFormScope<T>, spec: SettingsListPageSpec, credentials?: SettingsCredentialRemote) {
    this.credentials = credentials === undefined ? undefined : new SettingsCredentials(credentials)
    const secrets = (spec.list.secrets ?? []).map(secret => ({ ...secret, credentials: this.credentialStore(spec.list.field) }))
    this.form = new SettingsFormModel(scope, [{ ...spec.list, secrets }, ...spec.fields])
    this.store = this.form.bind(() => ({
      ...this.form.shell(),
      list: this.form.list(spec.list.field),
      fields: Object.fromEntries(spec.fields.map(field => [field.field, this.form.field(field.field)])),
    }))
  }

  /**
   * Build the registration face for the page.
   * @returns the state store and every write action.
   */
  inject(): SettingsListPageInjected {
    return { hooks: { listPage: this.store }, ...this.form.actions(), ...this.form.listActions() }
  }

  /**
   * Re-read a reference after the Host reported a change to it on another surface.
   * @param ref - the changed reference.
   */
  refreshCredential(ref: string): void {
    this.credentials?.refresh(ref)
  }

  /** Release the form's subscriptions and drop credential answers still in flight. */
  dispose(): void {
    this.form.dispose()
    this.credentials?.dispose()
  }

  private credentialStore(field: string): SettingsCredentials {
    if (this.credentials === undefined) throw /* plain-error: the constructor requires a credential store for a list with write-only columns. */ new Error(`settings list ${field} has write-only columns but the page has no credential store`)
    return this.credentials
  }
}
