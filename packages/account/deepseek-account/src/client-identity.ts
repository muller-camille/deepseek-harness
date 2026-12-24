/** Client platform and version headers for DeepSeek account requests. */

/**
 * Build the platform and version headers shared by Platform and account token requests.
 * @param version - version of the caller issuing the request.
 * @returns the two client identity headers.
 */
export function clientIdentityHeaders(version: string): Record<string, string> {
  return { 'x-client-platform': 'web', 'x-client-version': version }
}
