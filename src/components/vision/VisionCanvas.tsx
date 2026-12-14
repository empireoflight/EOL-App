import { useState } from 'react'
import { Button } from '../shared/Button'
import { Input } from '../shared/Input'
import type { Vision, VisionNode } from '../../lib/types'

// Click-to-edit span/textarea, saves on blur. `draft` only ever gets
// (re)seeded from `value` at the moment editing starts (an event handler),
// not via an effect — so there's no local/server sync to fight with.
function EditableText({
  value,
  onSave,
  editable,
  placeholder,
  textClassName,
  textStyle,
}: {
  value: string
  onSave: (text: string) => void
  editable: boolean
  placeholder?: string
  textClassName?: string
  textStyle?: React.CSSProperties
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  if (editable && editing) {
    return (
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false)
          if (draft.trim() && draft !== value) onSave(draft.trim())
        }}
        rows={3}
        className="w-full resize-none rounded-lg border px-2 py-1.5 text-[13.5px]"
        style={{ borderColor: 'var(--color-eol-border-strong)', background: 'var(--color-eol-surface-light)' }}
      />
    )
  }

  return (
    <div
      onClick={() => {
        if (!editable) return
        setDraft(value)
        setEditing(true)
      }}
      className={textClassName}
      style={{ ...textStyle, cursor: editable ? 'text' : 'default' }}
    >
      {value || placeholder}
    </div>
  )
}

function EditableNodeList({
  nodes,
  kind,
  editable,
  onChange,
  addLabel,
  chip,
}: {
  nodes: VisionNode[]
  kind: VisionNode['kind']
  editable: boolean
  onChange: (nodes: VisionNode[]) => void
  addLabel: string
  chip?: boolean
}) {
  const [newText, setNewText] = useState('')
  const items = nodes.filter((n) => n.kind === kind)

  const updateText = (id: string, text: string) => onChange(nodes.map((n) => (n.id === id ? { ...n, text } : n)))
  const remove = (id: string) => onChange(nodes.filter((n) => n.id !== id))
  const add = () => {
    if (!newText.trim()) return
    onChange([...nodes, { id: crypto.randomUUID(), kind, text: newText.trim(), x: 0, y: 0 }])
    setNewText('')
  }

  if (chip) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {items.map((p) => (
          <span
            key={p.id}
            className="flex h-8 items-center gap-1.5 rounded-full py-1 pl-3 pr-2 text-[12px] font-medium"
            style={{ background: 'var(--color-eol-lavender-bg)', color: 'var(--color-eol-lavender-fg)' }}
          >
            <EditableText value={p.text} editable={editable} onSave={(t) => updateText(p.id, t)} />
            {editable && (
              <button type="button" onClick={() => remove(p.id)} aria-label="Remove" className="text-[13px] leading-none opacity-60 hover:opacity-100">
                &times;
              </button>
            )}
          </span>
        ))}
        {editable && (
          <span className="flex items-center gap-1">
            <input
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder={addLabel}
              className="w-28 rounded-full border px-2.5 py-1 text-[12px]"
              style={{ borderColor: 'var(--color-eol-border-strong)', background: 'var(--color-eol-surface-light)' }}
            />
            <Button variant="secondary" onClick={add}>
              +
            </Button>
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 && !editable && (
        <p className="m-0 text-[13px]" style={{ color: 'var(--color-eol-text-faint)' }}>
          Not generated yet.
        </p>
      )}
      {items.map((n) => (
        <div key={n.id} className="flex items-start gap-2">
          <span className="mt-2 h-1 w-1 shrink-0 rounded-full" style={{ background: 'var(--color-eol-text-faint)' }} />
          <EditableText
            value={n.text}
            editable={editable}
            onSave={(t) => updateText(n.id, t)}
            textClassName="flex-1 text-[13.5px] leading-relaxed"
            textStyle={{ color: 'var(--color-eol-text-secondary)' }}
          />
          {editable && (
            <button type="button" onClick={() => remove(n.id)} aria-label="Remove" className="shrink-0 text-[13px] opacity-50 hover:opacity-100">
              &times;
            </button>
          )}
        </div>
      ))}
      {editable && (
        <div className="mt-1 flex items-center gap-2">
          <Input value={newText} onChange={(e) => setNewText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder={addLabel} />
          <Button variant="secondary" onClick={add}>
            Add
          </Button>
        </div>
      )}
    </div>
  )
}

// The vision itself: north star, pillars, practices and signals. Editable while
// the vision is a draft; otherwise read-only, with an optional note saying why.
export function VisionCanvas({
  vision,
  editable,
  onChange,
  readOnlyNote,
}: {
  vision: Vision
  editable: boolean
  onChange: (nodes: VisionNode[]) => void
  readOnlyNote?: string
}) {
  const northStar = vision.layout.nodes.find((n) => n.kind === 'north_star')

  return (
    <>
      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-eol-accent-label)' }}>
          North Star
        </div>
        <div
          className="rounded-[18px] border p-6"
          style={{ background: 'var(--gradient-dawn)', borderColor: 'var(--color-eol-border)' }}
        >
          {northStar ? (
            <EditableText
              value={northStar.text}
              editable={editable}
              onSave={(text) => onChange(vision.layout.nodes.map((n) => (n.id === northStar.id ? { ...n, text } : n)))}
              textClassName="text-[23px] leading-[1.45]"
              textStyle={{ fontFamily: 'var(--font-display)', fontWeight: 400, color: 'var(--color-eol-north-star-text)' }}
            />
          ) : (
            <div className="text-[23px] leading-[1.45]" style={{ fontFamily: 'var(--font-display)', fontWeight: 400, color: 'var(--color-eol-north-star-text)' }}>
              No north star yet.
            </div>
          )}
        </div>
        <EditableNodeList nodes={vision.layout.nodes} kind="pillar" editable={editable} onChange={onChange} addLabel="Add a pillar" chip />
        {!editable && readOnlyNote && (
          <div
            className="mt-3 flex items-center gap-2 rounded-[12px] px-3 py-2.5 text-[12.5px] font-medium"
            style={{ background: 'var(--color-eol-lavender-bg)', color: 'var(--color-eol-lavender-fg)' }}
          >
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" className="shrink-0">
              <rect x="3" y="6.5" width="8" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
              <path d="M4.5 6.5V4.5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
            {readOnlyNote}
          </div>
        )}
      </div>

      <div>
        <h2 className="m-0 mb-3 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
          What does that mean in practice?
        </h2>
        <EditableNodeList nodes={vision.layout.nodes} kind="practice" editable={editable} onChange={onChange} addLabel="Add a practice" />
      </div>

      <div>
        <h2 className="m-0 mb-3 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
          How will we know we're becoming this?
        </h2>
        <EditableNodeList nodes={vision.layout.nodes} kind="signal" editable={editable} onChange={onChange} addLabel="Add a signal" />
      </div>
    </>
  )
}
