import { useState, useEffect, useRef } from 'react'
import { supabaseDash as supabase } from '../lib/supabase.js'

// "Call pagou" alert (OBS Browser Source 960x110).
// Shows when a bonus entry that was requested via !slot gets its payment (the dashboard writes bonus_entries.call_points).
// Bar: slot cover, @viewer + slot name, "picked by @x" (if someone picked it in Pick & Win), multiplier and points.

const FONT = "'Sora', 'Rubik', sans-serif"
const SHOW_MS = 7000

const fmtN = (n) => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 1 })

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;700&family=Sora:wght@400;600;700;800&display=swap');
  html, body { background: transparent !important; margin: 0; padding: 0; }
  html, body, * { -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
  @keyframes cpIn  { from { opacity: 0; transform: translateY(16px) scale(.98); } to { opacity: 1; transform: none; } }
  @keyframes cpOut { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(-10px); } }
`

const IconPick = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4l14 7-6 2-2 6L5 4z" /></svg>
)

function Cover({ src, name, big }) {
  const [bad, setBad] = useState(!src)
  return (
    <div style={{ height: 64, width: 50, flexShrink: 0, borderRadius: 14, overflow: 'hidden', position: 'relative', border: `2px solid ${big ? '#fbbf24' : 'rgba(255,255,255,.25)'}`, boxShadow: big ? '0 0 14px rgba(251,191,36,.35)' : 'none', background: 'linear-gradient(135deg,#3b2a8f,#7c6fff)' }}>
      {bad
        ? <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 24, fontWeight: 800, color: 'rgba(255,255,255,.35)' }}>{(name || '?')[0]}</div>
        : <img src={src} alt="" onError={() => setBad(true)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }} />}
    </div>
  )
}

function Bar({ a, leaving }) {
  const big = a.multi >= 50
  return (
    <div style={{ animation: `${leaving ? 'cpOut .35s ease both' : 'cpIn .45s ease both'}` }}>
      <div style={{ width: 940, height: 88, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 18, padding: '0 32px 0 14px', borderRadius: 44, border: '1px solid rgba(255,255,255,.1)', background: 'linear-gradient(180deg,#0b0d16,#070910)', boxShadow: '0 4px 40px rgba(0,0,0,.6)', fontFamily: FONT, color: '#fff' }}>
        <Cover src={a.image} name={a.slot} big={big} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.15, whiteSpace: 'nowrap' }}>@{a.user}</div>
          <div style={{ fontSize: 16, fontWeight: 600, color: '#a78bfa', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 420 }}>{a.slot}</div>
        </div>
        {a.picker && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', fontSize: 16, fontWeight: 600, color: '#94a3b8', whiteSpace: 'nowrap' }}>
            <span style={{ color: '#34d399', display: 'flex' }}><IconPick /></span>picked by <b style={{ color: '#34d399', fontWeight: 700 }}>@{a.picker}</b>
          </div>
        )}
        <div style={{ marginLeft: a.picker ? 0 : 'auto', minWidth: 120, textAlign: 'right', fontSize: 38, fontWeight: 800, color: '#fbbf24' }}>{fmtN(a.multi)}x</div>
        <div style={{ width: 1, height: 42, background: 'rgba(255,255,255,.12)' }} />
        <div style={{ fontSize: 20, fontWeight: 800, color: '#34d399', background: 'rgba(52,211,153,.14)', border: '1px solid rgba(52,211,153,.5)', borderRadius: 30, padding: '5px 18px', whiteSpace: 'nowrap' }}>+{a.points} pts</div>
      </div>
    </div>
  )
}

export default function CallPaid() {
  const [current, setCurrent] = useState(null)
  const [leaving, setLeaving] = useState(false)
  const queue = useRef([])
  const seen = useRef(new Set())
  const busy = useRef(false)

  const pump = () => {
    if (busy.current) return
    const next = queue.current.shift()
    if (!next) return
    busy.current = true
    setLeaving(false); setCurrent(next)
    setTimeout(() => setLeaving(true), SHOW_MS - 350)
    setTimeout(() => { setCurrent(null); busy.current = false; pump() }, SHOW_MS)
  }

  useEffect(() => {
    let alive = true
    let testTimer = null
    const enrich = async (row) => {
      const [{ data: slot }, { data: pk }] = await Promise.all([
        supabase.from('slots').select('name, image_url').eq('id', row.slot_id).maybeSingle(),
        supabase.from('picks').select('twitch_username').eq('entry_id', row.id).limit(1),
      ])
      const bet = parseFloat(String(row.bet).replace(',', '.')) || 0
      const pay = parseFloat(row.payment) || 0
      return { id: row.id, user: row.called_by, slot: slot?.name || '', image: slot?.image_url || '', picker: pk?.[0]?.twitch_username || '', multi: bet ? pay / bet : 0, points: row.call_points }
    }
    const onRow = async (row) => {
      if (!alive || !row || row.call_points == null || !row.called_by || seen.current.has(row.id)) return
      seen.current.add(row.id)
      const a = await enrich(row)
      if (!alive) return
      queue.current.push(a); pump()
    }
    ;(async () => {
      // everything already paid counts as seen, so only new payments show up
      const { data } = await supabase.from('bonus_entries').select('id').not('call_points', 'is', null).order('paid_at', { ascending: false }).limit(500)
      ;(data || []).forEach(r => seen.current.add(r.id))
    })()
    // ?test in the URL shows a sample alert (to place the source in OBS)
    if (new URLSearchParams(window.location.search).has('test')) {
      const demo = () => { queue.current.push({ id: 'test', user: 'cez1kaa', slot: 'Eternal Duel', image: '', picker: 'maria_p', multi: 100, points: 1000 }); pump() }
      demo()
      testTimer = setInterval(demo, SHOW_MS + 2000)
    }
    const ch = supabase.channel('callpaid-rt')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bonus_entries' }, (p) => onRow(p.new))
      .subscribe()
    return () => { alive = false; clearInterval(testTimer); supabase.removeChannel(ch) }
  }, [])

  return (
    <div style={{ width: 960, height: 110, padding: '11px 10px', boxSizing: 'border-box', overflow: 'hidden' }}>
      <style>{CSS}</style>
      {current && <Bar a={current} leaving={leaving} />}
    </div>
  )
}
