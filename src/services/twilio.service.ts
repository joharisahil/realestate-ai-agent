/**
 * Twilio TwiML Voice Service for EstateFlow CRM.
 * Generates XML structures to control active voice calls dynamically.
 */
export class TwilioService {
  /**
   * Generates TwiML telling the agent to press 1 to connect to the lead.
   */
  static generateAgentPromptTwiML(leadName: string, leadId: string): string {
    const nextUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001'}/api/webhooks/twilio/voice?action=confirm&lead_id=${leadId}`
    
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather numDigits="1" action="${nextUrl}" method="POST" timeout="10">
    <Say voice="alice">Hello, you have a new hot property lead, ${leadName}. Press 1 to connect instantly, or any other key to decline.</Say>
  </Gather>
  <Say voice="alice">We did not receive any input. Rescheduling the response. Goodbye.</Say>
  <Hangup />
</Response>`
  }

  /**
   * Generates TwiML that bridges the active agent call to the lead's number.
   * Enables automatic call recording for compliance and quality tracking.
   */
  static generateDialLeadTwiML(leadPhone: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="alice">Connecting you to your lead now. Please wait.</Say>
  <Dial record="record-from-answer-dual" timeLimit="3600">
    <Number>${leadPhone}</Number>
  </Dial>
</Response>`
  }

  /**
   * Generates TwiML for declining the call.
   */
  static generateRejectTwiML(): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="alice">Call declined by agent. Goodbye.</Say>
  <Hangup />
</Response>`
  }
}
