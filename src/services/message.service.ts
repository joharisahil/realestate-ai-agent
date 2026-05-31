import twilio from 'twilio'

/**
 * Realtime Message Dispatcher Service (SMS & WhatsApp Sandbox) utilizing Twilio.
 * Supports a strict TWILIO_DRY_RUN mode for sandbox development environments.
 */
export class MessageService {
  private static twilioClient: any = null

  /**
   * Safe getter for Twilio API client
   */
  private static getTwilioInstance() {
    const sid = process.env.TWILIO_ACCOUNT_SID
    const token = process.env.TWILIO_AUTH_TOKEN
    const isDryRun = process.env.TWILIO_DRY_RUN === 'true'

    if (isDryRun || !sid || !token || sid.startsWith('ACxxx') || sid === 'your-twilio-sid') {
      return null
    }

    if (!this.twilioClient) {
      this.twilioClient = twilio(sid, token)
    }
    return this.twilioClient
  }

  /**
   * Sends an SMS message via Twilio
   */
  static async sendSMS(to: string, body: string): Promise<boolean> {
    const fromNumber = process.env.TWILIO_PHONE_NUMBER || '+15017122661'
    const client = this.getTwilioInstance()

    if (!client) {
      // ─── DEV MODE DRY-RUN ───────────────────────────────────────────
      console.log('\n💬  ─── SMS DEV DRY-RUN LOG ──────────────────────────────────')
      console.log(`   From: ${fromNumber}`)
      console.log(`   To:   ${to}`)
      console.log(`   Body: ${body}`)
      console.log('───────────────────────────────────────────────────────────────────\n')
      return true
    }

    try {
      const message = await client.messages.create({
        body,
        from: fromNumber,
        to,
      })
      console.log(`✅ SMS dispatched successfully via Twilio. SID: ${message.sid}`)
      return true
    } catch (err) {
      console.error('❌ Twilio SMS dispatch error:', err)
      return false
    }
  }

  /**
   * Sends a WhatsApp message via Twilio WhatsApp Sandbox API
   */
  static async sendWhatsApp(to: string, body: string): Promise<boolean> {
    // Default Twilio WhatsApp sandbox sender number
    const fromWhatsApp = process.env.TWILIO_WHATSAPP_NUMBER || 'whatsapp:+14155238886'
    const client = this.getTwilioInstance()

    // Normalize recipient string to include 'whatsapp:' prefix
    const formattedTo = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`

    if (!client) {
      // ─── DEV MODE DRY-RUN ───────────────────────────────────────────
      console.log('\n🟢  ─── WHATSAPP DEV DRY-RUN LOG ──────────────────────────────')
      console.log(`   From: ${fromWhatsApp}`)
      console.log(`   To:   ${formattedTo}`)
      console.log(`   Body: ${body}`)
      console.log('───────────────────────────────────────────────────────────────────\n')
      return true
    }

    try {
      const message = await client.messages.create({
        body,
        from: fromWhatsApp,
        to: formattedTo,
      })
      console.log(`✅ WhatsApp message dispatched successfully via Twilio. SID: ${message.sid}`)
      return true
    } catch (err) {
      console.error('❌ Twilio WhatsApp dispatch error:', err)
      return false
    }
  }
}
