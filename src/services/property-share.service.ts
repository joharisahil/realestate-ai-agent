import { createAdminClient } from '@/lib/supabase/admin'
import { EmailService } from './email.service'
import { MessageService } from './message.service'

export interface MatchedProspect {
  id: string
  full_name: string
  phone: string
  email: string | null
  budget_min: number | null
  budget_max: number | null
  location_preference: string | null
  interested_in: string | null
  score: number // 0 to 100
}

/**
 * Property Sharing and Auto-Prospect Matching Service.
 * Leverages admin database client to search database, calculate matches,
 * send transactional flyers, and log events in the lead activity feed.
 */
export class PropertyShareService {
  /**
   * Auto-Matching Engine: Finds and scores leads matching a property's specifications
   */
  static async getMatchingProspectsForProperty(
    propertyId: string,
    orgId: string
  ): Promise<MatchedProspect[]> {
    const admin = createAdminClient()

    try {
      // 1. Fetch property details
      const { data: prop, error: propErr } = await admin
        .from('properties')
        .select('*')
        .eq('id', propertyId)
        .eq('organization_id', orgId)
        .single() as { data: any; error: any }

      if (propErr || !prop) {
        console.error('❌ Property not found in matching engine:', propErr)
        return []
      }

      // 2. Fetch all active/new/qualified leads for the organization
      const { data: leads, error: leadsErr } = await admin
        .from('leads')
        .select('id, full_name, phone, email, budget_min, budget_max, location_preference, interested_in')
        .eq('organization_id', orgId)
        .not('status', 'eq', 'lost') as { data: any[] | null; error: any }

      if (leadsErr || !leads) {
        console.error('❌ Failed to fetch prospects for matching:', leadsErr)
        return []
      }

      const propPrice = Number(prop.price)
      const propLoc = prop.location.toLowerCase()
      const propBeds = prop.bedrooms

      // 3. Match and score each prospect
      const scoredProspects = leads.map((lead: any) => {
        let score = 0

        // ─── A. LOCATION COMPATIBILITY (Max 40 points) ──────────────────
        if (lead.location_preference) {
          const pref = lead.location_preference.toLowerCase()
          if (propLoc.includes(pref) || pref.includes(propLoc)) {
            score += 40 // Strong match
          } else {
            // Check individual words
            const prefWords = pref.split(/[\s,]+/).filter((w: string) => w.length > 2)
            const matchedWord = prefWords.some((w: string) => propLoc.includes(w))
            if (matchedWord) {
              score += 25 // Partial match
            } else {
              score += 5 // Low match
            }
          }
        } else {
          score += 25 // Neutral fallback
        }

        // ─── B. BUDGET COMPATIBILITY (Max 40 points) ────────────────────
        const bMin = lead.budget_min ? Number(lead.budget_min) : null
        const bMax = lead.budget_max ? Number(lead.budget_max) : null

        if (bMin !== null || bMax !== null) {
          const minVal = bMin ?? 0
          const maxVal = bMax ?? 9999999999

          if (propPrice >= minVal && propPrice <= maxVal) {
            score += 40 // Perfect budget match
          } else {
            // Scaled closeness check (within 15%)
            const isCloseMax = bMax ? propPrice <= bMax * 1.15 : true
            const isCloseMin = bMin ? propPrice >= bMin * 0.85 : true
            
            if (isCloseMax && isCloseMin) {
              score += 20 // Scaled stretch match
            } else {
              score += 5 // Budget mismatch
            }
          }
        } else {
          score += 25 // Neutral fallback
        }

        // ─── C. BEDROOMS REQUIREMENTS MATCH (Max 20 points) ──────────────
        if (lead.interested_in) {
          const interest = lead.interested_in.toLowerCase()
          if (propBeds && (interest.includes(`${propBeds}bhk`) || interest.includes(`${propBeds} bhk`) || interest.includes(`${propBeds}-bhk`))) {
            score += 20 // Exact bedrooms match
          } else if (interest.includes('bhk')) {
            score += 10 // Mild match
          } else {
            score += 5
          }
        } else {
          score += 10 // Neutral fallback
        }

        return {
          ...lead,
          score: Math.min(score, 100),
        } as MatchedProspect
      })

      // Sort by score descending and return prospects matching at least 40%
      return scoredProspects
        .filter((p) => p.score >= 40)
        .sort((a, b) => b.score - a.score)
    } catch (err) {
      console.error('Fatal matching engine exception:', err)
      return []
    }
  }

  /**
   * Shares a property brochure with a prospective lead, sends communications,
   * and logs the timeline activity event.
   */
  static async sharePropertyToLead(
    propertyId: string,
    leadId: string,
    channel: 'whatsapp' | 'sms' | 'email',
    agentId?: string
  ): Promise<boolean> {
    const admin = createAdminClient()
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

    try {
      // 1. Fetch property and lead records
      const { data: prop } = await admin
        .from('properties')
        .select('*')
        .eq('id', propertyId)
        .single() as { data: any; error: any }

      const { data: lead } = await admin
        .from('leads')
        .select('*')
        .eq('id', leadId)
        .single() as { data: any; error: any }

      if (!prop || !lead) {
        console.error('❌ Property or Lead not found in share system')
        return false
      }

      const leadFirstName = lead.full_name.split(' ')[0]
      const propPriceFormatted = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      }).format(prop.price)

      const propertyLink = `${appUrl}/properties/${prop.id}`
      let deliverySuccess = false

      // ─── A. WHATSAPP / SMS OUTBOUND CHANNELS ─────────────────────────
      if (channel === 'whatsapp' || channel === 'sms') {
        const textMessage = `Hi ${leadFirstName}! 🌟 I found a premium property listing that is a great fit for your requirements:

🏠 *${prop.title}*
📍 Location: ${prop.location}
💰 Price: ${propPriceFormatted}
📐 Specs: ${prop.bedrooms ? `${prop.bedrooms} BHK` : '—'} | ${prop.bathrooms ? `${prop.bathrooms} Bath` : '—'}

🔗 View complete photos & brochure: ${propertyLink}

Let me know if you would like to schedule a site visit!
— EstateFlow Sales Team`

        if (channel === 'whatsapp') {
          deliverySuccess = await MessageService.sendWhatsApp(lead.phone, textMessage)
        } else {
          deliverySuccess = await MessageService.sendSMS(lead.phone, textMessage)
        }
      } 
      
      // ─── B. EMAIL OUTBOUND CHANNEL (Resend Brochure) ────────────────
      else if (channel === 'email') {
        if (!lead.email) {
          console.error('❌ Lead does not have a catalogued email address')
          return false
        }

        const emailHtml = `
          <div style="font-family: 'Inter', Helvetica, Arial, sans-serif; background-color: #09090b; padding: 40px 20px; color: #f4f4f5; max-width: 600px; margin: 0 auto; border-radius: 16px; border: 1px solid #27272a;">
            <!-- Header Banner -->
            <div style="text-align: center; margin-bottom: 30px;">
              <span style="font-size: 10px; font-weight: 800; letter-spacing: 0.15em; color: #f43f5e; text-transform: uppercase; display: block; margin-bottom: 5px;">Property Recommendation</span>
              <h1 style="font-size: 20px; font-weight: 800; color: #ffffff; margin: 0;">Matched Listing for ${leadFirstName}</h1>
            </div>

            <!-- Card Frame -->
            <div style="background-color: #18181b; border: 1px solid #27272a; border-radius: 12px; padding: 24px; margin-bottom: 30px; box-shadow: 0 4px 20px rgba(0,0,0,0.4);">
              <h2 style="font-size: 16px; font-weight: 700; color: #ffffff; margin-top: 0; margin-bottom: 10px;">${prop.title}</h2>
              <p style="font-size: 13px; color: #a1a1aa; line-height: 1.5; margin-bottom: 20px;">${prop.description || 'Located in a prime residential area, featuring modern fittings, robust amenities, and structural specifications.'}</p>
              
              <!-- Info grid -->
              <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #27272a; font-size: 12px; color: #71717a;">📍 Location</td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #27272a; font-size: 12px; color: #f4f4f5; text-align: right; font-weight: 600;">${prop.location}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #27272a; font-size: 12px; color: #71717a;">💰 Price</td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #27272a; font-size: 12px; color: #f43f5e; text-align: right; font-weight: 700;">${propPriceFormatted}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #27272a; font-size: 12px; color: #71717a;">📐 Area</td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #27272a; font-size: 12px; color: #f4f4f5; text-align: right; font-weight: 600;">${prop.area_sqft ? `${prop.area_sqft} sqft` : '—'}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; font-size: 12px; color: #71717a;">🛏️ Specs</td>
                  <td style="padding: 8px 0; font-size: 12px; color: #f4f4f5; text-align: right; font-weight: 600;">${prop.bedrooms ? `${prop.bedrooms} BHK` : '—'} • ${prop.bathrooms ? `${prop.bathrooms} Bath` : '—'}</td>
                </tr>
              </table>

              <!-- Call to Action button -->
              <div style="text-align: center;">
                <a href="${propertyLink}" style="background: linear-gradient(90deg, #f43f5e 0%, #f59e0b 100%); color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 13px; font-weight: 700; display: inline-block; box-shadow: 0 4px 12px rgba(244,63,94,0.3);">
                  View Photos & Full Brochure
                </a>
              </div>
            </div>

            <!-- Footer Privacy/Legal -->
            <p style="font-size: 10px; color: #52525b; text-align: center; margin: 0; line-height: 1.5;">
              This recommendation is brought to you by your estate agents at EstateFlow CRM.<br/>
              Internal Reference ID: ${prop.id.split('-')[0].toUpperCase()}
            </p>
          </div>
        `

        deliverySuccess = await EmailService.sendEmail({
          to: lead.email,
          subject: `🎯 Property Match Recommendation: ${prop.title}`,
          html: emailHtml,
          text: `Hi ${lead.full_name}, I found a matching property listing: "${prop.title}". Price: ${propPriceFormatted}. Location: ${prop.location}. View details at: ${propertyLink}`,
        })
      }

      // 2. If delivery was logged as successful, save to Database Lead Activity log!
      if (deliverySuccess) {
        const { error: activityErr } = await admin
          .from('lead_activities')
          .insert({
            lead_id: leadId,
            organization_id: prop.organization_id,
            performed_by: agentId || null,
            type: channel === 'sms' ? 'note' : channel, // map 'sms' to 'note' to avoid constraint error
            title: `Property Shared via ${channel.toUpperCase()}`,
            body: `Shared property "${prop.title}" (${propPriceFormatted}) with prospect via ${channel.toUpperCase()}. Link shared: ${propertyLink}`,
            metadata: {
              property_id: propertyId,
              channel,
              app_link: propertyLink,
            },
          } as never)

        if (activityErr) {
          console.error('⚠️ Warning: Failed to record property share activity:', activityErr)
        }
      }

      return deliverySuccess;
    } catch (err) {
      console.error('Fatal property share service failure:', err)
      return false
    }
  }
}
