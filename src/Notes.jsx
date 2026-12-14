import { useEffect, useRef, useState } from 'react'

// A to-do / notes list for the studio, kept in this browser's localStorage.
// Opened from a floating button in the bottom-left corner.
const NOTES_KEY = 'chibi-studio-notes'
const FILTERS = ['all', 'open', 'done']

function loadNotes() {
  try {
    const saved = JSON.parse(localStorage.getItem(NOTES_KEY))
    if (!Array.isArray(saved)) return []
    return saved.filter((n) => n && typeof n.text === 'string').map((n) => ({ id: n.id || crypto.randomUUID(), text: n.text, done: !!n.done, at: n.at || Date.now() }))
  } catch {
    return []
  }
}

export default function Notes() {
  const [notes, setNotes] = useState(loadNotes)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState(null) // { id, text }
  const inputRef = useRef(null)

  useEffect(() => {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes))
  }, [notes])

  // Escape closes the modal (or cancels an edit first); focus the input on open.
  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (editing) setEditing(null)
      else setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, editing])

  const remaining = notes.filter((n) => !n.done).length
  const shown = notes.filter((n) => (filter === 'open' ? !n.done : filter === 'done' ? n.done : true))

  const add = (e) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    setNotes((list) => [{ id: crypto.randomUUID(), text, done: false, at: Date.now() }, ...list])
    setDraft('')
  }
  const update = (id, patch) => setNotes((list) => list.map((n) => (n.id === id ? { ...n, ...patch } : n)))
  const remove = (id) => setNotes((list) => list.filter((n) => n.id !== id))
  const saveEdit = () => {
    if (!editing) return
    const text = editing.text.trim()
    if (text) update(editing.id, { text })
    else remove(editing.id)
    setEditing(null)
  }

  return (
    <>
      <button className="notes-fab" onClick={() => setOpen(true)} title="Notes & to-dos">
        <span aria-hidden>☑</span> To-do
        {remaining > 0 && <span className="notes-badge">{remaining}</span>}
      </button>

      {open && (
        <div className="notes-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="notes-modal" role="dialog" aria-modal="true" aria-labelledby="notes-title">
            <header>
              <h2 id="notes-title">Notes</h2>
              <span className="notes-count">{remaining} open · {notes.length - remaining} done</span>
              <button className="notes-close" onClick={() => setOpen(false)} title="Close (Esc)">×</button>
            </header>

            <form className="notes-add" onSubmit={add}>
              <input ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a note or to-do…" maxLength={500} />
              <button type="submit" disabled={!draft.trim()}>Add</button>
            </form>

            <div className="notes-filters">
              {FILTERS.map((f) => (
                <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                  {f}
                </button>
              ))}
              <span className="spacer" />
              <button className="notes-clear" disabled={notes.every((n) => !n.done)} onClick={() => setNotes((list) => list.filter((n) => !n.done))}>
                Clear done
              </button>
            </div>

            <ul className="notes-list">
              {shown.length === 0 && <li className="notes-empty">{notes.length ? 'Nothing here.' : 'No notes yet.'}</li>}
              {shown.map((n) => (
                <li key={n.id} className={n.done ? 'done' : ''}>
                  <input type="checkbox" checked={n.done} onChange={(e) => update(n.id, { done: e.target.checked })} aria-label="Done" />
                  {editing?.id === n.id ? (
                    <input
                      className="notes-edit"
                      autoFocus
                      value={editing.text}
                      maxLength={500}
                      onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                      onBlur={saveEdit}
                      onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                    />
                  ) : (
                    <span className="notes-text" onDoubleClick={() => setEditing({ id: n.id, text: n.text })} title="Double-click to edit">
                      {n.text}
                    </span>
                  )}
                  <button className="notes-del" onClick={() => remove(n.id)} title="Delete">×</button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  )
}
