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
  rose:    { icon: 'bg-blue-50 text-blue-700',    glow: 'from-transparent',    border: 'hover:border-blue-200' },
  amber:   { icon: 'bg-amber-50 text-amber-700',  glow: 'from-transparent',   border: 'hover:border-amber-200' },
  emerald: { icon: 'bg-emerald-50 text-emerald-700', glow: 'from-transparent', border: 'hover:border-emerald-200' },
  blue:    { icon: 'bg-blue-50 text-blue-700',    glow: 'from-transparent',    border: 'hover:border-blue-200' },
  purple:  { icon: 'bg-violet-50 text-violet-700', glow: 'from-transparent', border: 'hover:border-violet-200' },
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
          <p className="text-slate-500 text-xs font-semibold uppercase tracking-wider leading-none">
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
          'font-bold text-slate-900 leading-none',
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
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-red-50 text-red-700'
            )}>
              {trend.positive ? '↑' : '↓'} {Math.abs(trend.value)}%
            </span>
          )}
          {subtext && (
            <p className="text-slate-500 text-xs">{subtext}</p>
          )}
        </div>
      </div>
    </div>
  )
}
