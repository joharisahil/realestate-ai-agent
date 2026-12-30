/** Normalize Indian mobile numbers to +91XXXXXXXXXX without altering other countries. */
export function normalizeIndiaPhone(input: string): string {
  const trimmed = input.trim()
  const cleaned = trimmed.replace(/[\s\-()]/g, '')
  const digits = cleaned.replace(/\D/g, '')

  if (/^[6-9]\d{9}$/.test(digits) && !cleaned.startsWith('+')) return `+91${digits}`
  if (/^91[6-9]\d{9}$/.test(digits) && !cleaned.startsWith('+')) return `+${digits}`
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) return cleaned
  return cleaned
}

/** Input value paired with a fixed +91 UI prefix; strips only a complete Indian mobile prefix. */
export function indiaPhoneInputValue(input: string): string {
  const cleaned = input.trim().replace(/[\s\-()]/g, '')
  if (/^\+?91[6-9]\d{9}$/.test(cleaned)) return cleaned.replace(/^\+?91/, '')
  return cleaned
}
