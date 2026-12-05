'use client'

import { useMemo, useState } from 'react'
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd'
import { GripVertical, Loader2, Save } from 'lucide-react'
import {
  saveGlobalRoutingOrderAction,
  savePropertyRoutingOrderAction,
  type PropertyRoutingRule,
  type RoutingAgent,
  type RoutingProperty,
} from '@/modules/routing/actions'

function reorder<T>(items: T[], startIndex: number, endIndex: number) {
  const next = [...items]
  const [moved] = next.splice(startIndex, 1)
  next.splice(endIndex, 0, moved)
  return next
}

function AgentList({ agents, droppableId }: { agents: RoutingAgent[]; droppableId: string }) {
  return <Droppable droppableId={droppableId}>
    {(provided) => <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-2">
      {agents.map((agent, index) => <Draggable key={agent.id} draggableId={agent.id} index={index}>
        {(dragProvided, snapshot) => <div ref={dragProvided.innerRef} {...dragProvided.draggableProps} className={`flex items-center gap-3 rounded-lg border bg-white px-3 py-3 ${snapshot.isDragging ? 'border-blue-300 shadow-md' : 'border-slate-200'}`}>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-blue-700">{index + 1}</span>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-900">{agent.full_name}</p><p className="truncate text-xs text-slate-500">{agent.email}</p></div>
          <GripVertical {...dragProvided.dragHandleProps} aria-label={`Reorder ${agent.full_name}`} className="h-4 w-4 shrink-0 cursor-grab text-slate-400 active:cursor-grabbing" />
        </div>}
      </Draggable>)}
      {provided.placeholder}
      {agents.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">No active agents found.</p>}
    </div>}
  </Droppable>
}

export default function RoutingManager({
  agents: initialAgents,
  properties,
  propertyRules,
}: {
  agents: RoutingAgent[]
  properties: RoutingProperty[]
  propertyRules: PropertyRoutingRule[]
}) {
  const [agents, setAgents] = useState(initialAgents)
  const [selectedPropertyId, setSelectedPropertyId] = useState('')
  const [propertyAgents, setPropertyAgents] = useState<RoutingAgent[]>([])
  const [saving, setSaving] = useState<'global' | 'property' | null>(null)
  const [feedback, setFeedback] = useState('')

  const rulesByProperty = useMemo(() => {
    const grouped = new Map<string, PropertyRoutingRule[]>()
    propertyRules.forEach((rule) => grouped.set(rule.property_id, [...(grouped.get(rule.property_id) || []), rule]))
    return grouped
  }, [propertyRules])

  function selectProperty(propertyId: string) {
    setSelectedPropertyId(propertyId)
    setFeedback('')
    const rules = [...(rulesByProperty.get(propertyId) || [])].sort((a, b) => a.priority - b.priority)
    const orderedIds = rules.map((rule) => rule.agent_id)
    setPropertyAgents([
      ...orderedIds.map((id) => agents.find((agent) => agent.id === id)).filter((agent): agent is RoutingAgent => Boolean(agent)),
      ...agents.filter((agent) => !orderedIds.includes(agent.id)),
    ])
  }

  function handleDragEnd(result: DropResult) {
    if (!result.destination) return
    if (result.source.droppableId === 'global') {
      setAgents((current) => reorder(current, result.source.index, result.destination!.index))
    } else {
      setPropertyAgents((current) => reorder(current, result.source.index, result.destination!.index))
    }
  }

  async function saveGlobal() {
    setSaving('global'); setFeedback('')
    const result = await saveGlobalRoutingOrderAction(agents.map((agent) => agent.id))
    setFeedback(result.success ? result.message || 'Priority saved.' : result.error)
    if (result.success) setAgents((current) => current.map((agent, index) => ({ ...agent, routing_priority: index + 1 })))
    setSaving(null)
  }

  async function saveProperty() {
    if (!selectedPropertyId) return
    setSaving('property'); setFeedback('')
    const result = await savePropertyRoutingOrderAction(selectedPropertyId, propertyAgents.map((agent) => agent.id))
    setFeedback(result.success ? result.message || 'Property priority saved.' : result.error)
    setSaving(null)
  }

  return <DragDropContext onDragEnd={handleDragEnd}>
    <div className="grid gap-6 xl:grid-cols-2">
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><h2 className="text-base font-semibold text-slate-900">Global Agent Priority</h2><p className="mt-1 text-sm text-slate-500">Automated calls try available agents from top to bottom. Manual lead assignment remains unchanged.</p></div>
        <AgentList agents={agents} droppableId="global" />
        <button type="button" onClick={saveGlobal} disabled={saving !== null || agents.length === 0} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {saving === 'global' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save Global Order
        </button>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><h2 className="text-base font-semibold text-slate-900">Property-Specific Routing</h2><p className="mt-1 text-sm text-slate-500">Set an override order for a property. If no override exists, global priority is used.</p></div>
        <label className="block text-sm font-medium text-slate-700">Property<select value={selectedPropertyId} onChange={(event) => selectProperty(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          <option value="">Select a property</option>{properties.map((property) => <option key={property.id} value={property.id}>{property.title} · {property.location}</option>)}
        </select></label>
        {selectedPropertyId ? <>
          <AgentList agents={propertyAgents} droppableId="property" />
          <button type="button" onClick={saveProperty} disabled={saving !== null || propertyAgents.length === 0} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
            {saving === 'property' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save Property Order
          </button>
        </> : <p className="rounded-lg border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">Select a property to configure its call order.</p>}
      </section>
    </div>
    {feedback && <p role="status" className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700">{feedback}</p>}
  </DragDropContext>
}
