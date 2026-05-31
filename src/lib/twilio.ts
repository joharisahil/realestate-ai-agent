import twilio from 'twilio'

export interface MockTwilioClient {
  calls: {
    create: (options: {
      to: string
      from: string
      url: string
      statusCallback?: string
      statusCallbackEvent?: string[]
      statusCallbackMethod?: string
    }) => Promise<{ sid: string; status: string }>
  }
}

/**
 * Loads the Twilio client based on configuration.
 * Bypasses live API requests and yields mock logs if TWILIO_DRY_RUN is set to true.
 */
export function getTwilioClient(): twilio.Twilio | MockTwilioClient {
  const isDryRun = process.env.TWILIO_DRY_RUN === 'true'

  if (isDryRun) {
    console.log('🔌 Twilio client operating in DRY-RUN mode.')
    return {
      calls: {
        create: async (options: Parameters<MockTwilioClient['calls']['create']>[0]) => {
          const mockSid = `CA${Math.random().toString(36).substring(2, 17).toUpperCase()}`
          console.log(`📞 [Twilio Dry-Run Call Triggered]`)
          console.log(`   - To: ${options.to}`)
          console.log(`   - From: ${options.from}`)
          console.log(`   - URL: ${options.url}`)
          console.log(`   - Status Callback: ${options.statusCallback}`)
          console.log(`   - Mock SID generated: ${mockSid}`)
          
          return {
            sid: mockSid,
            status: 'queued',
          }
        },
      },
    }
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN

  if (!accountSid || !authToken) {
    throw new Error('Twilio credentials (TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN) are missing in environment variables.')
  }

  return twilio(accountSid, authToken)
}
