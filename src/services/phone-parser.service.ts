/**
 * Phone Parser Service for EstateFlow CRM.
 * Parses and extracts standard E.164 phone numbers from unstructured chat transcripts and message logs.
 */
export class PhoneParserService {
  /**
   * Scans a free-text string, extracts the first valid phone number, and normalizes it to E.164 format.
   * Supports Indian and UAE mobile formats, as well as general international structures.
   */
  static extractAndNormalize(text: string): string | null {
    if (!text) return null

    // 1. Regex to find potential digit clusters of length 10 to 20
    // Handles spaces, hyphens, and standard phone special characters
    const potentialNumbers = text.match(/(?:\+?[\d\s\-()]{9,20})/g)
    if (!potentialNumbers) return null

    for (const rawNum of potentialNumbers) {
      // Clean special characters but keep the leading '+'
      const isPlusPrefixed = rawNum.trim().startsWith('+')
      const digits = rawNum.replace(/\D/g, '')

      if (digits.length < 9) continue

      // ─── A. Indian Mobile Format Inferences ──────────────────────────────────
      // Indian mobile numbers are 10 digits and start with 6, 7, 8, or 9
      if (digits.length === 10 && /^[6-9]/.test(digits)) {
        return `+91${digits}`
      }
      
      // 11 digits: starts with 0 and followed by 6, 7, 8, or 9
      if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
        return `+91${digits.slice(1)}`
      }

      // 12 digits: starts with 91 and followed by 6, 7, 8, or 9
      if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
        return `+${digits}`
      }

      // 13 digits with plus: e.g. +919876543210
      if (digits.length === 12 && isPlusPrefixed && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
        return `+${digits}`
      }

      // ─── B. UAE Mobile Format Inferences ────────────────────────────────────
      // UAE numbers start with 971 (country) + 5X (mobile) + 7 digits = 12 digits
      if (digits.length === 12 && digits.startsWith('9715') && /^[024568]/.test(digits.slice(4, 5))) {
        return `+${digits}`
      }

      // 10 digits starting with 05X (mobile) e.g. 0501234567 -> return +971501234567
      if (digits.length === 10 && digits.startsWith('05') && /^[024568]/.test(digits.slice(2, 3))) {
        return `+971${digits.slice(1)}`
      }

      // 9 digits starting with 5X e.g. 501234567 -> return +971501234567
      if (digits.length === 9 && digits.startsWith('5') && /^[024568]/.test(digits.slice(1, 2))) {
        return `+971${digits}`
      }

      // ─── C. Generic International / Fallback ────────────────────────────────
      if (isPlusPrefixed && digits.length >= 10 && digits.length <= 15) {
        return `+${digits}`
      }

      // Fallback: If 10 digits and starts with 6-9, treat as Indian mobile without prefix
      if (digits.length === 10 && /^[6-9]/.test(digits)) {
        return `+91${digits}`
      }
    }

    return null
  }
}
