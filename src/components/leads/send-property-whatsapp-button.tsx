'use client'

import { useState } from 'react'
import { Loader2, MessageCircle, Send } from 'lucide-react'
import { sendPropertyToLead } from '@/modules/leads/actions'
import { usePendingActionsGuard } from '@/components/leads/pending-actions-resolver'

export default function SendPropertyWhatsAppButton({ leadId, propertyId }: { leadId: string; propertyId: string }) {
  const [isSending, setIsSending] = useState(false)
  const [feedback, setFeedback] = useState<{ success: boolean; text: string } | null>(null)
  const guard = usePendingActionsGuard()

  const handleSend = async () => {
    guard(async () => {
      setIsSending(true)
      setFeedback(null)
      try {
        const result = await sendPropertyToLead(leadId, propertyId)
        setFeedback(result.success
          ? { success: true, text: result.message || 'Property shared on WhatsApp.' }
          : { success: false, text: result.error })
      } catch (error) {
        setFeedback({ success: false, text: error instanceof Error ? error.message : 'Could not send the property.' })
      } finally {
        setIsSending(false)
      }
    })
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleSend}
        disabled={isSending}
        className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageCircle className="h-3.5 w-3.5" />}
        {isSending ? 'Sending…' : 'Send via WhatsApp'}
        {!isSending && <Send className="h-3 w-3" />}
      </button>
      {feedback && (
        <p role="status" className={`text-xs ${feedback.success ? 'text-emerald-700' : 'text-rose-700'}`}>
          {feedback.text}
        </p>
      )}
    </div>
  )
}
