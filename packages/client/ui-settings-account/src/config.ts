/** Shared account settings schema used by the Host plugin and Client tests. */
import { type ContactConfig, ContactConfigFields } from './contact-config.ts'
import z from '@deepseek-ai/schemastery'

/** Public contact options. */
export type Config = ContactConfig

/** Configuration projected through the account plugin's shared form. */
export const Config = z.object({
  contactFormUrl: ContactConfigFields.contactFormUrl,
  contactSource: ContactConfigFields.contactSource,
})
