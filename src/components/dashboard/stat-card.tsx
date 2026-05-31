import { cn } from '@/lib/utils'
import type { LucideIcon } from 'lucide-react'

interface StatCardProps {
  label: string
  value: number | string
  subtext?: string
  icon?: LucideIcon
  iconColor?: string
  trend?: { value: number; positive: boolean }
  accent?: 'rose' | 'amber' | 'emerald' | 'blue' | 'purple'
  size?: 'sm' | 'md' | 'lg'
}

const ACCENT_MAP = {
  rose:    { icon: 'bg-rose-500/15 text-rose-400',    glow: 'from-rose-500/8',    border: 'hover:border-rose-500/30' },
  amber:   { icon: 'bg-amber-500/15 text-amber-400',  glow: 'from-amber-500/8',   border: 'hover:border-amber-500/30' },
  emerald: { icon: 'bg-emerald-500/15 text-emerald-400', glow: 'from-emerald-500/8', border: 'hover:border-emerald-500/30' },
  blue:    { icon: 'bg-blue-500/15 text-blue-400',    glow: 'from-blue-500/8',    border: 'hover:border-blue-500/30' },
  purple:  { icon: 'bg-purple-500/15 text-purple-400', glow: 'from-purple-500/8', border: 'hover:border-purple-500/30' },
}

export default function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = 'rose',
  trend,
  size = 'md',
}: StatCardProps) {
  const colors = ACCENT_MAP[accent]

  return (
    <div className={cn(
      'stat-card transition-all duration-200',
      colors.border,
      size === 'lg' && 'p-5',
      size === 'sm' && 'p-3'
    )}>
      {/* Background glow */}
      <div className={cn(
        'absolute inset-0 rounded-2xl bg-gradient-to-br to-transparent pointer-events-none',
        colors.glow
      )} />

      {/* Content */}
      <div className="relative">
        {/* Top row: label + icon */}
        <div className="flex items-start justify-between mb-2">
          <p className="text-zinc-500 text-xs font-semibold uppercase tracking-wider leading-none">
            {label}
          </p>
          {Icon && (
            <div className={cn('w-8 h-8 rounded-xl flex items-center justify-center', colors.icon)}>
              <Icon className="w-4 h-4" />
            </div>
          )}
        </div>

        {/* Value */}
        <p className={cn(
          'font-bold text-white leading-none',
          size === 'lg' ? 'text-4xl' : size === 'sm' ? 'text-xl' : 'text-3xl'
        )}>
          {value}
        </p>

        {/* Trend + subtext */}
        <div className="flex items-center gap-2 mt-2">
          {trend && (
            <span className={cn(
              'text-[11px] font-semibold rounded-full px-1.5 py-0.5',
              trend.positive
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-red-500/15 text-red-400'
            )}>
              {trend.positive ? '↑' : '↓'} {Math.abs(trend.value)}%
            </span>
          )}
          {subtext && (
            <p className="text-zinc-500 text-xs">{subtext}</p>
          )}
        </div>
      </div>
    </div>
  )
}
