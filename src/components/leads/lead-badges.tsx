import { cn } from '@/lib/utils'

type Status =
  | 'new' | 'contacted' | 'interested' | 'site_visit_scheduled'
  | 'site_visit_done' | 'negotiation' | 'converted' | 'lost' | 'junk'

type Priority = 'low' | 'medium' | 'high' | 'hot'

const STATUS_CONFIG: Record<Status, { label: string; className: string }> = {
  new:                    { label: 'New',               className: 'bg-blue-500/15 text-blue-400 border-blue-500/25' },
  contacted:              { label: 'Contacted',         className: 'bg-purple-500/15 text-purple-400 border-purple-500/25' },
  interested:             { label: 'Interested',        className: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25' },
  site_visit_scheduled:   { label: 'Visit Scheduled',  className: 'bg-amber-500/15 text-amber-400 border-amber-500/25' },
  site_visit_done:        { label: 'Visit Done',        className: 'bg-orange-500/15 text-orange-400 border-orange-500/25' },
  negotiation:            { label: 'Negotiation',       className: 'bg-rose-500/15 text-rose-400 border-rose-500/25' },
  converted:              { label: 'Converted',         className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' },
  lost:                   { label: 'Lost',              className: 'bg-zinc-500/15 text-slate-500 border-zinc-500/25' },
  junk:                   { label: 'Junk',              className: 'bg-red-900/30 text-red-600 border-red-900/40' },
}

const PRIORITY_CONFIG: Record<Priority, { label: string; className: string; dot: string }> = {
  low:    { label: 'Low',    className: 'text-slate-500',   dot: 'bg-zinc-400' },
  medium: { label: 'Medium', className: 'text-amber-400',  dot: 'bg-amber-400' },
  high:   { label: 'High',   className: 'text-orange-400', dot: 'bg-orange-400' },
  hot:    { label: '🔥 Hot', className: 'text-rose-400',   dot: 'bg-rose-400' },
}

const SOURCE_EMOJI: Record<string, string> = {
  facebook:    '📘',
  instagram:   '📸',
  whatsapp:    '💬',
  website:     '🌐',
  magicbricks: '🏠',
  housing:     '🏡',
  '99acres':   '🔑',
  manual:      '✍️',
  api:         '⚙️',
  referral:    '🤝',
}

export function StatusBadge({ status }: { status: Status }) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.new
  return (
    <span
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border',
        config.className
      )}
    >
      {config.label}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const config = PRIORITY_CONFIG[priority] ?? PRIORITY_CONFIG.medium
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', config.className)}>
      <span className={cn('w-1.5 h-1.5 rounded-full', config.dot)} />
      {config.label}
    </span>
  )
}

export function SourceBadge({ source }: { source: string }) {
  const emoji = SOURCE_EMOJI[source] ?? '📋'
  const label = source.charAt(0).toUpperCase() + source.slice(1)
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
      <span>{emoji}</span>
      {label}
    </span>
  )
}

export { STATUS_CONFIG, PRIORITY_CONFIG, SOURCE_EMOJI }
export type { Status, Priority }
