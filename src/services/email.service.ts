import { Resend } from 'resend'

export interface SendEmailOptions {
  to: string
  subject: string
  html: string
  text?: string
}

/**
 * Transactional Email Dispatcher Service utilizing Resend.
 * Supports a strict EMAIL_DRY_RUN mode for development environments.
 */
export class EmailService {
  private static resend: Resend | null = null

  /**
   * Safe getter for Resend client instance
   */
  private static getResendInstance(): Resend | null {
    const apiKey = process.env.RESEND_API_KEY
    const isDryRun = process.env.EMAIL_DRY_RUN === 'true'

    if (isDryRun || !apiKey || apiKey.startsWith('re_xxx') || apiKey === 'your-resend-api-key') {
      return null
    }

    if (!this.resend) {
      this.resend = new Resend(apiKey)
    }
    return this.resend
  }

  /**
   * Sends a transactional email
   */
  static async sendEmail(options: SendEmailOptions): Promise<boolean> {
    const fromEmail = process.env.EMAIL_FROM || 'noreply@estateflow.crm'
    const resendClient = this.getResendInstance()

    if (!resendClient) {
      // ─── DEV MODE DRY-RUN ───────────────────────────────────────────
      console.log('\n✉️  ─── EMAIL DEV DRY-RUN LOG ────────────────────────────────')
      console.log(`   From:    ${fromEmail}`)
      console.log(`   To:      ${options.to}`)
      console.log(`   Subject: ${options.subject}`)
      console.log(`   Text:    ${options.text || '—'}`)
      console.log('   HTML Body:')
      console.log(`   ${options.html.replace(/\n/g, '\n   ')}`)
      console.log('───────────────────────────────────────────────────────────────────\n')
      return true
    }

    try {
      const { data, error } = await resendClient.emails.send({
        from: fromEmail,
        to: options.to,
        subject: options.subject,
        html: options.html,
        text: options.text || '',
      })

      if (error) {
        console.error('❌ Resend email dispatch failed:', error)
        return false
      }

      console.log(`✅ Email dispatched successfully via Resend. Message ID: ${data?.id}`)
      return true
    } catch (err) {
      console.error('❌ Resend fatal dispatch error:', err)
      return false
    }
  }
}
