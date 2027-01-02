import { useState, useEffect, useCallback } from 'react'
import { supabaseDash as supabase } from '../lib/supabase.js'
import { huntNo } from '../lib/huntNo.js'

// Call ranking of the active bonus hunt (OBS Browser Source 810x300, same height as the slot queue).
// Left: top 5 callers by points (bonus_entries.call_points = multiplier x 10). Right: best 3 calls by multiplier.

const FONT = "'Sora', 'Rubik', sans-serif"
const fmtN = (n) => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 1 })
const RANK_COLOR = ['#fbbf24', '#cbd5e1', '#fb923c']
const AV_COLORS = ['#7c3aed', '#0e7490', '#be185d', '#b45309', '#15803d', '#1d4ed8', '#9333ea']
const avColor = (s) => AV_COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length]

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;700&family=Sora:wght@400;600;700;800&display=swap');
  html, body { background: transparent !important; margin: 0; padding: 0; }
  html, body, * { -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
  @keyframes crIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
`

const IconTrophy = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>
)

function Cover({ src, name, gold }) {
  const [bad, setBad] = useState(!src)
  return (
    <div style={{ width: 30, height: 40, flexShrink: 0, borderRadius: 10, overflow: 'hidden', position: 'relative', border: `2px solid ${gold ? '#fbbf24' : 'rgba(255,255,255,.25)'}`, background: 'linear-gradient(135deg,#3b2a8f,#7c6fff)' }}>
      {bad
        ? <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 800, color: 'rgba(255,255,255,.35)' }}>{(name || '?')[0]}</div>
        : <img src={src} alt="" onError={() => setBad(true)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }} />}
    </div>
  )
}

const rowBase = { display: 'flex', alignItems: 'center', gap: 11, flex: 1, minHeight: 0, padding: '0 12px', borderRadius: 14, border: '1px solid rgba(255,255,255,.08)', background: 'rgba(255,255,255,.025)' }
const rowGold = { border: '1px solid rgba(251,191,36,.55)', background: 'rgba(251,191,36,.08)' }

export default function CallRanking() {
  const [rows, setRows] = useState([])
  const [best, setBest] = useState([])
  const [hunt, setHunt] = useState(null)

  const load = useCallback(async () => {
    const { data: h } = await supabase.from('bonus_hunts').select('*').eq('active', true).limit(1).maybeSingle()
    if (!h) { setHunt(null); setRows([]); setBest([]); return }
    setHunt(h)
    const { data } = await supabase.from('bonus_entries')
      .select('id, called_by, bet, payment, call_points, slot:slots(name, image_url)')
      .eq('hunt_id', h.id).not('called_by', 'is', null)
    const by = {}
    const calls = []
    for (const e of data || []) {
      const u = String(e.called_by).toLowerCase()
      const r = (by[u] = by[u] || { user: u, calls: 0, points: 0, best: 0 })
      r.calls++
      r.points += e.call_points || 0
      const bet = parseFloat(String(e.bet).replace(',', '.')) || 0
      const pay = parseFloat(e.payment) || 0
      const multi = bet ? pay / bet : 0
      if (multi > r.best) r.best = multi
      if (multi > 0) calls.push({ id: e.id, user: u, slot: e.slot?.name || '', image: e.slot?.image_url || '', multi })
    }
    setRows(Object.values(by).sort((a, b) => b.points - a.points || b.calls - a.calls).slice(0, 5))
    setBest(calls.sort((a, b) => b.multi - a.multi).slice(0, 3))
  }, [])

  useEffect(() => {
    load()
    const ch = supabase.channel('callrank-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bonus_entries' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bonus_hunts' }, load)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [load])

  const empty = (t) => <div style={{ flex: 1, display: 'grid', placeItems: 'center', fontSize: 15, fontWeight: 600, color: '#64748b', textAlign: 'center' }}>{t}</div>

  return (
    <div style={{ width: 810, height: 300, boxSizing: 'border-box', display: 'flex', fontFamily: FONT, color: '#fff', borderRadius: 27, border: '1px solid rgba(255,255,255,.1)', background: 'linear-gradient(180deg,#0b0d16,#070910)', boxShadow: '0 4px 40px rgba(0,0,0,.6)', overflow: 'hidden', animation: 'crIn .4s ease both' }}>
      <style>{CSS}</style>

      {/* TOP CALLERS */}
      <div style={{ width: 430, flexShrink: 0, boxSizing: 'border-box', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 10, borderRight: '1px solid rgba(255,255,255,.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 17, fontWeight: 800 }}>
          <span style={{ color: '#fbbf24', display: 'flex' }}><IconTrophy /></span>Ranking de calls
          {hunt && <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 800, color: '#a78bfa', background: 'rgba(124,111,255,.18)', border: '1px solid rgba(124,111,255,.45)', borderRadius: 30, padding: '3px 12px', whiteSpace: 'nowrap' }}>BH #{huntNo(hunt)}</span>}
        </div>
        {rows.length === 0 ? empty('Ainda sem calls neste hunt') : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6, minHeight: 0 }}>
            {rows.map((r, i) => (
              <div key={r.user} style={{ ...rowBase, ...(i === 0 ? rowGold : null) }}>
                <div style={{ width: 18, fontSize: 16, fontWeight: 800, textAlign: 'center', color: RANK_COLOR[i] || '#94a3b8' }}>{i + 1}</div>
                <div style={{ width: 28, height: 28, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, background: avColor(r.user), flexShrink: 0 }}>{r.user[0].toUpperCase()}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 200 }}>{r.user}</div>
                  <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', marginTop: 1, whiteSpace: 'nowrap' }}>{r.calls} {r.calls === 1 ? 'call' : 'calls'}{r.best > 0 ? ` · melhor ${fmtN(r.best)}x` : ''}</div>
                </div>
                <div style={{ marginLeft: 'auto', textAlign: 'right', fontSize: 19, fontWeight: 800, lineHeight: 1, color: i === 0 ? '#fbbf24' : '#fff' }}>
                  {r.points.toLocaleString('pt-PT')}<small style={{ display: 'block', fontSize: 8, fontWeight: 700, letterSpacing: '.1em', color: '#94a3b8', marginTop: 2 }}>PONTOS</small>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* BEST CALLS */}
      <div style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 8, background: 'rgba(255,255,255,.015)' }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: '#94a3b8' }}>Melhores calls</div>
        {best.length === 0 ? empty('Ainda sem calls pagas') : best.map((c, i) => (
          <div key={c.id} style={{ ...rowBase, padding: '0 10px' }}>
            <Cover src={c.image} name={c.slot} gold={i < 2} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.slot}</div>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', marginTop: 1 }}>@{c.user}</div>
            </div>
            <div style={{ marginLeft: 'auto', fontSize: 22, fontWeight: 800, color: '#fbbf24', whiteSpace: 'nowrap' }}>{fmtN(c.multi)}x</div>
          </div>
        ))}
      </div>
    </div>
  )
}
