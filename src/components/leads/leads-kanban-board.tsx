'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Draggable, DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd'
import { AlertCircle, Flame, GripVertical, MapPin, Phone, UserRound, X } from 'lucide-react'
import { formatCurrency, getInitials } from '@/lib/utils'
import { updateLeadStatus } from '@/modules/leads/actions'
import type { LeadListItem } from '@/modules/leads/queries'

const COLUMNS = [
  { id: 'new', label: 'New', statuses: ['new'], statusOnDrop: 'new', tone: 'bg-blue-500' },
  { id: 'contacted', label: 'Contacted', statuses: ['contacted'], statusOnDrop: 'contacted', tone: 'bg-violet-500' },
  { id: 'interested', label: 'Interested', statuses: ['interested'], statusOnDrop: 'interested', tone: 'bg-cyan-500' },
  { id: 'site_visit', label: 'Site Visit', statuses: ['site_visit_scheduled', 'site_visit_done'], statusOnDrop: 'site_visit_scheduled', tone: 'bg-amber-500' },
  { id: 'negotiation', label: 'Negotiation', statuses: ['negotiation'], statusOnDrop: 'negotiation', tone: 'bg-purple-500' },
  { id: 'converted', label: 'Converted', statuses: ['converted'], statusOnDrop: 'converted', tone: 'bg-emerald-500' },
  { id: 'lost', label: 'Lost', statuses: ['lost'], statusOnDrop: 'lost', tone: 'bg-slate-400' },
] as const

function PriorityBadge({ priority }: { priority: string }) {
  const style = priority === 'hot'
    ? 'bg-rose-50 text-rose-700'
    : priority === 'high'
      ? 'bg-orange-50 text-orange-700'
      : priority === 'medium'
        ? 'bg-amber-50 text-amber-700'
        : 'bg-slate-100 text-slate-600'
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold capitalize ${style}`}>
      {priority === 'hot' && <Flame className="h-3 w-3" />}{priority}
    </span>
  )
}

export default function LeadsKanbanBoard({ leads: initialLeads }: { leads: LeadListItem[] }) {
  const [leads, setLeads] = useState(initialLeads)
  const [errorToast, setErrorToast] = useState<string | null>(null)
  const router = useRouter()

  useEffect(() => setLeads(initialLeads), [initialLeads])
  useEffect(() => {
    if (!errorToast) return
    const timeout = window.setTimeout(() => setErrorToast(null), 5000)
    return () => window.clearTimeout(timeout)
  }, [errorToast])

  const handleDragEnd = async ({ source, destination, draggableId }: DropResult) => {
    if (!destination || source.droppableId === destination.droppableId) return

    const targetColumn = COLUMNS.find(column => column.id === destination.droppableId)
    const movedLead = leads.find(lead => lead.id === draggableId)
    if (!targetColumn || !movedLead) return

    const newStatus = targetColumn.statusOnDrop
    const previousLeads = leads
    setErrorToast(null)
    setLeads(current => current.map(lead => lead.id === draggableId ? { ...lead, status: newStatus } : lead))

    try {
      const result = await updateLeadStatus(draggableId, newStatus)
      if (!result.success) {
        setLeads(previousLeads)
        setErrorToast(result.error || 'Could not move this lead. Please try again.')
        return
      }
      router.refresh()
    } catch (error) {
      setLeads(previousLeads)
      setErrorToast(error instanceof Error ? error.message : 'Could not move this lead. Please try again.')
    }
  }

  return (
    <>
      <div className="overflow-x-auto pb-4">
        <DragDropContext onDragEnd={handleDragEnd}>
          <div className="flex min-h-[calc(100vh-320px)] min-w-max items-start gap-4">
            {COLUMNS.map(column => {
              const columnLeads = leads.filter(lead => (column.statuses as readonly string[]).includes(lead.status))
              return (
                <section key={column.id} className="flex w-[280px] shrink-0 flex-col rounded-xl border border-slate-200 bg-slate-50/80 xl:w-[300px]" aria-label={`${column.label}: ${columnLeads.length} leads`}>
                  <header className="flex items-center justify-between border-b border-slate-200 px-3.5 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${column.tone}`} />
                      <h2 className="truncate text-sm font-semibold text-slate-800">{column.label}</h2>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">{columnLeads.length}</span>
                    </div>
                  </header>

                  <Droppable droppableId={column.id}>
                    {(provided, snapshot) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.droppableProps}
                        className={`flex min-h-32 flex-1 flex-col gap-2.5 p-2.5 transition-colors ${snapshot.isDraggingOver ? 'bg-blue-50/80' : ''}`}
                      >
                        {columnLeads.map((lead, index) => (
                          <Draggable key={lead.id} draggableId={lead.id} index={index}>
                            {(dragProvided, dragSnapshot) => (
                              <article
                                ref={dragProvided.innerRef}
                                {...dragProvided.draggableProps}
                                className={`rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm transition-shadow ${dragSnapshot.isDragging ? 'shadow-lg ring-2 ring-blue-200' : 'hover:shadow-md'}`}
                              >
                                <div className="flex items-start gap-2">
                                  <button type="button" aria-label={`Drag ${lead.full_name}`} {...dragProvided.dragHandleProps} className="mt-0.5 shrink-0 cursor-grab text-slate-300 hover:text-slate-500 active:cursor-grabbing">
                                    <GripVertical className="h-4 w-4" />
                                  </button>
                                  <div className="min-w-0 flex-1">
                                    <Link href={`/leads/${lead.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:text-blue-700">{lead.full_name}</Link>
                                    {lead.callNotPicked && <span className="mt-1 inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">Call Not Picked</span>}
                                    <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-slate-500"><Phone className="h-3 w-3 shrink-0" />{lead.phone || 'No phone'}</p>
                                  </div>
                                  <PriorityBadge priority={lead.priority} />
                                </div>

                                <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5">
                                  <p className="truncate text-xs font-medium text-slate-700">{lead.interested_in || 'No requirement noted'}</p>
                                  {lead.location_preference && <p className="flex items-center gap-1 truncate text-[11px] text-slate-500"><MapPin className="h-3 w-3 shrink-0" />{lead.location_preference}</p>}
                                  <p className="text-xs font-semibold text-slate-800">
                                    {lead.budget_min != null || lead.budget_max != null
                                      ? `${lead.budget_min != null ? formatCurrency(lead.budget_min) : '—'} – ${lead.budget_max != null ? formatCurrency(lead.budget_max) : '—'}`
                                      : 'Budget not set'}
                                  </p>
                                </div>

                                <footer className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5">
                                  {lead.profiles?.full_name ? (
                                    <span title={`Assigned to ${lead.profiles.full_name}`} className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-100 text-[10px] font-semibold text-blue-700">{getInitials(lead.profiles.full_name)}</span>
                                  ) : <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-400"><UserRound className="h-3.5 w-3.5" /></span>}
                                  <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500">{lead.profiles?.full_name || 'Unassigned'}</span>
                                  <span className="text-[10px] text-slate-400">{lead.source}</span>
                                </footer>
                              </article>
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                        {!columnLeads.length && <p className="py-6 text-center text-xs text-slate-400">Drop a lead here</p>}
                      </div>
                    )}
                  </Droppable>
                </section>
              )
            })}
          </div>
        </DragDropContext>
      </div>

      {errorToast && (
        <div role="alert" className="fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-3 rounded-xl border border-rose-200 bg-white p-4 shadow-lg">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <p className="flex-1 text-sm text-slate-700">{errorToast}</p>
          <button type="button" aria-label="Dismiss error" onClick={() => setErrorToast(null)} className="text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>
        </div>
      )}
    </>
  )
}
