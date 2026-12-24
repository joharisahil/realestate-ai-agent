export interface WhatsAppPropertyShare {
  title: string
  price: number
  location: string
  description: string | null
  imageUrl?: string | null
  propertyUrl?: string | null
  leadName: string
  agentName: string
  customerServiceWindowOpen: boolean
}

export type WhatsAppSendResult =
  | { success: true; messageId: string | null }
  | { success: false; error: string }

function buildMessage(property: WhatsAppPropertyShare) {
  const formattedPrice = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(property.price)
  const description = property.description?.trim()
  const body = `Hi ${property.leadName}, here is the property you requested: ${property.title}. Price: ${formattedPrice}. Location: ${property.location}.${property.propertyUrl ? `\n\nView property: ${property.propertyUrl}` : ''}${description ? `\n\n${description}` : ''}`
  const footer = `Shared by ${property.agentName}, EstateFlow`
  return `${body}\n\n${footer}`.slice(0, property.imageUrl ? 1024 : 4096)
}

function metaErrorMessage(data: any, status: number): string {
  const metaError = data?.error
  const code = Number(metaError?.code)
  if (code === 131047) {
    return 'The WhatsApp 24-hour service window has closed. An approved message template is required, but templates are not configured yet.'
  }
  if (code === 132001) {
    return 'WhatsApp requires an approved message template for this recipient, but templates are not configured yet.'
  }
  if (code === 100 || code === 131030) {
    return 'WhatsApp could not send this message. Check that the customer number is valid and can receive WhatsApp messages.'
  }
  if (typeof metaError?.message === 'string') return `WhatsApp delivery failed: ${metaError.message}`
  return `WhatsApp delivery failed (HTTP ${status}).`
}

function logMessageUrls(message: string) {
  const urls = message.match(/https?:\/\/[^\s]+/g) || []
  for (const url of urls) console.log('📱 [WhatsApp Service] URL:', url.replace(/[),.]+$/, ''))
}

/** Sends a free-form WhatsApp property share, only while the 24-hour service window is open. */
export async function sendPropertyWhatsAppMessage(
  leadPhone: string,
  property: WhatsAppPropertyShare
): Promise<WhatsAppSendResult> {
  console.log('📱 [WhatsApp Service] Called with:', { to: leadPhone, messageType: 'property' })
  const message = buildMessage(property)
  console.log('📱 [WhatsApp Service] Message:', message)
  if (property.propertyUrl) console.log('📱 [WhatsApp Service] URL:', property.propertyUrl)
  if (property.imageUrl) console.log('📱 [WhatsApp Service] URL:', property.imageUrl)

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN
  const recipient = leadPhone.replace(/\D/g, '')
  const payload = property.imageUrl
    ? {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipient,
        type: 'image',
        image: { link: property.imageUrl, caption: message },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipient,
        type: 'text',
        text: { preview_url: true, body: message },
      }

  console.log('📱 [WhatsApp Mock] Sending property message to:', leadPhone)
  console.log('📱 [WhatsApp Mock] Property URL:', property.propertyUrl)
  console.log('📱 [WhatsApp Mock] Message:', message)

  if (!phoneNumberId || !accessToken) {
    console.log('📱 [WhatsApp Mock] Payload:', JSON.stringify(payload, null, 2))
    return { success: true, messageId: null }
  }

  if (!property.customerServiceWindowOpen) {
    return {
      success: false,
      error: 'The WhatsApp 24-hour service window is not open. An approved message template is required, but templates are not configured yet.',
    }
  }

  if (recipient.length < 8 || recipient.length > 15) {
    return { success: false, error: 'The lead phone number is invalid. Use an international number with country code.' }
  }

  if (property.imageUrl) {
    try {
      const imageUrl = new URL(property.imageUrl)
      if (imageUrl.protocol !== 'https:') {
        return { success: false, error: 'The property image must have a publicly accessible HTTPS URL.' }
      }
    } catch {
      return { success: false, error: 'The property image URL is invalid.' }
    }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) return { success: false, error: metaErrorMessage(result, response.status) }

    const messageId = result?.messages?.[0]?.id
    return { success: true, messageId: typeof messageId === 'string' ? messageId : null }
  } catch (error) {
    if (controller.signal.aborted) return { success: false, error: 'WhatsApp request timed out. Please try again.' }
    console.error('WhatsApp property message request failed:', error)
    return { success: false, error: 'Could not reach WhatsApp. Please try again.' }
  } finally {
    clearTimeout(timeout)
  }
}

/** Sends a single free-form text message while the customer's service window is open. */
export async function sendWhatsAppTextMessage(
  leadPhone: string,
  message: string,
  customerServiceWindowOpen: boolean
): Promise<WhatsAppSendResult> {
  console.log('[WhatsApp Service] Called with:', { to: leadPhone, messageType: 'text' })
  console.log('[WhatsApp Service] Message:', message)
  logMessageUrls(message)

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN
  const recipient = leadPhone.replace(/\D/g, '')
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'text',
    text: { preview_url: true, body: message },
  }

  if (!phoneNumberId || !accessToken) {
    console.log('📱 [WhatsApp Mock] Sending text message to:', leadPhone)
    console.log('📱 [WhatsApp Mock] Full message payload:', JSON.stringify(payload, null, 2))
    return { success: true, messageId: null }
  }

  if (!message.trim() || message.length > 4096) {
    return { success: false, error: 'WhatsApp messages must contain text and stay within 4,096 characters.' }
  }

  if (!customerServiceWindowOpen) {
    return {
      success: false,
      error: 'The WhatsApp 24-hour service window is not open. An approved message template is required, but templates are not configured yet.',
    }
  }

  if (recipient.length < 8 || recipient.length > 15) {
    return { success: false, error: 'The lead phone number is invalid. Use an international number with country code.' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) return { success: false, error: metaErrorMessage(result, response.status) }

    const messageId = result?.messages?.[0]?.id
    return { success: true, messageId: typeof messageId === 'string' ? messageId : null }
  } catch (error) {
    if (controller.signal.aborted) return { success: false, error: 'WhatsApp request timed out. Please try again.' }
    console.error('WhatsApp text message request failed:', error)
    return { success: false, error: 'Could not reach WhatsApp. Please try again.' }
  } finally {
    clearTimeout(timeout)
  }
}

/** Sends an approved Meta template; unlike free-form text, this is valid outside the 24-hour window. */
export async function sendWhatsAppTemplateMessage(
  leadPhone: string,
  templateName: string,
  languageCode = 'en',
  components: unknown[] = []
): Promise<WhatsAppSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN
  const recipient = leadPhone.replace(/\D/g, '')
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'template',
    template: { name: templateName, language: { code: languageCode }, ...(components.length ? { components } : {}) },
  }

  console.log('[WhatsApp Service] Called with:', { to: leadPhone, messageType: 'template', templateName })
  console.log('[WhatsApp Service] Template payload:', JSON.stringify(payload, null, 2))
  if (!phoneNumberId || !accessToken) {
    console.log('[WhatsApp Mock] Template API is not configured; treating as successful mock send.')
    return { success: true, messageId: null }
  }
  if (!templateName.trim() || !/^[a-zA-Z0-9_]+$/.test(templateName)) {
    return { success: false, error: 'The selected WhatsApp template name is invalid.' }
  }
  if (recipient.length < 8 || recipient.length > 15) {
    return { success: false, error: 'The lead phone number is invalid. Use an international number with country code.' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) return { success: false, error: metaErrorMessage(result, response.status) }
    const messageId = result?.messages?.[0]?.id
    return { success: true, messageId: typeof messageId === 'string' ? messageId : null }
  } catch (error) {
    if (controller.signal.aborted) return { success: false, error: 'WhatsApp template request timed out. Please try again.' }
    console.error('WhatsApp template request failed:', error)
    return { success: false, error: 'Could not reach WhatsApp. Please try again.' }
  } finally {
    clearTimeout(timeout)
  }
}

/** Generic text-message entry point used by automated WhatsApp notifications. */
export async function sendWhatsAppMessage(
  leadPhone: string,
  message: string,
  customerServiceWindowOpen: boolean
): Promise<WhatsAppSendResult> {
  return sendWhatsAppTextMessage(leadPhone, message, customerServiceWindowOpen)
}

/** Sends the free-form response that follows a customer's inbound call. */
export async function sendInboundWelcomeWhatsApp(
  phone: string,
  officeMapUrl: string | null,
  bookingLink: string
): Promise<WhatsAppSendResult> {
  console.log('[WhatsApp Service] Called with:', { to: phone, messageType: 'inbound' })
  const officeLine = officeMapUrl ? `\n\nVisit our office: ${officeMapUrl}` : ''
  const message = `Hi! Our agents are currently busy. We will call you back shortly. If you prefer, you can schedule a specific time here: ${bookingLink}${officeLine}`
  console.log('[WhatsApp Service] Message:', message)
  logMessageUrls(message)
  console.log('📱 [WhatsApp Mock] Sending inbound welcome to:', phone)
  console.log('📱 [WhatsApp Mock] Welcome message:', message)
  console.log('📱 [WhatsApp Mock] Booking link:', bookingLink)
  return sendWhatsAppTextMessage(phone, message, true)
}

/** Sends the approved after-hours queue template configured in Meta Business Manager. */
export async function sendAfterHoursCallQueueTemplate(
  leadPhone: string,
  leadName: string,
  callTime: string
): Promise<WhatsAppSendResult> {
  console.log('[WhatsApp Service] Called with:', { to: leadPhone, messageType: 'template' })
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN
  const templateName = process.env.WHATSAPP_AFTER_HOURS_TEMPLATE_NAME
  const recipient = leadPhone.replace(/\D/g, '')
  const message = `Hi ${leadName}, we received your inquiry. Our agent will call you at ${callTime}.`
  console.log('[WhatsApp Service] Message:', message)
  logMessageUrls(message)
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'template',
    template: {
      name: templateName,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en' },
      components: [{
        type: 'body',
        parameters: [
          { type: 'text', text: leadName.slice(0, 100) },
          { type: 'text', text: callTime },
        ],
      }],
    },
  }

  console.log('📱 [WhatsApp Mock] Sending after-hours queue message to:', leadPhone)
  console.log('📱 [WhatsApp Mock] Message:', message)
  console.log('📱 [WhatsApp Mock] Template payload:', JSON.stringify(payload, null, 2))

  if (!phoneNumberId || !accessToken) {
    console.log('📱 [WhatsApp Mock] Full after-hours payload:', JSON.stringify(payload, null, 2))
    return { success: true, messageId: null }
  }
  if (!templateName) return { success: false, error: 'WHATSAPP_AFTER_HOURS_TEMPLATE_NAME is not configured.' }

  if (recipient.length < 8 || recipient.length > 15) {
    return { success: false, error: 'The lead phone number is invalid. Use an international number with country code.' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) return { success: false, error: metaErrorMessage(result, response.status) }
    const messageId = result?.messages?.[0]?.id
    return { success: true, messageId: typeof messageId === 'string' ? messageId : null }
  } catch (error) {
    if (controller.signal.aborted) return { success: false, error: 'WhatsApp request timed out. Please try again.' }
    console.error('After-hours WhatsApp template request failed:', error)
    return { success: false, error: 'Could not reach WhatsApp. Please try again.' }
  } finally {
    clearTimeout(timeout)
  }
}
