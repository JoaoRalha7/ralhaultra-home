import { useState, useEffect, useCallback } from 'react'
import { supabaseDash as supabase } from '../lib/supabase.js'
import { huntNo } from '../lib/huntNo.js'

// Call ranking of the active bonus hunt (OBS Browser Source 440x560).
// Points come from bonus_entries.call_points (multiplier x 10, written by the dashboard when the payment is saved).

const FONT = "'Sora', 'Rubik', sans-serif"
const fmtN = (n) => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 1 })
const RANK_COLOR = ['#fbbf24', '#cbd5e1', '#fb923c']
const AV_COLORS = ['#7c3aed', '#0e7490', '#be185d', '#b45309', '#15803d', '#1d4ed8', '#9333ea']
const avColor = (s) => AV_COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length]

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;700&family=Sora:wght@400;600;700;800&display=swap');
  html, body { background: transparent !important; margin: 0; padding: 0; }
  html, body, * { -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
  @keyframes crIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
`

const IconTrophy = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>
)

export default function CallRanking() {
  const [rows, setRows] = useState([])
  const [hunt, setHunt] = useState(null)

  const load = useCallback(async () => {
    const { data: h } = await supabase.from('bonus_hunts').select('*').eq('active', true).limit(1).maybeSingle()
    if (!h) { setHunt(null); setRows([]); return }
    setHunt(h)
    const { data } = await supabase.from('bonus_entries').select('called_by, bet, payment, call_points').eq('hunt_id', h.id).not('called_by', 'is', null)
    const by = {}
    for (const e of data || []) {
      const u = String(e.called_by).toLowerCase()
      const r = (by[u] = by[u] || { user: u, calls: 0, points: 0, best: 0 })
      r.calls++
      r.points += e.call_points || 0
      const bet = parseFloat(String(e.bet).replace(',', '.')) || 0
      const pay = parseFloat(e.payment) || 0
      if (bet && pay / bet > r.best) r.best = pay / bet
    }
    setRows(Object.values(by).sort((a, b) => b.points - a.points || b.calls - a.calls).slice(0, 5))
  }, [])

  useEffect(() => {
    load()
    const ch = supabase.channel('callrank-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bonus_entries' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bonus_hunts' }, load)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [load])

  return (
    <div style={{ width: 440, height: 560, boxSizing: 'border-box', padding: 24, display: 'flex', flexDirection: 'column', gap: 12, fontFamily: FONT, color: '#fff', borderRadius: 32, border: '1px solid rgba(255,255,255,.1)', background: 'linear-gradient(180deg,#0b0d16,#070910)', boxShadow: '0 4px 40px rgba(0,0,0,.6)', animation: 'crIn .4s ease both' }}>
      <style>{CSS}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 20, fontWeight: 800 }}>
        <span style={{ color: '#fbbf24', display: 'flex' }}><IconTrophy /></span>Ranking de calls
        {hunt && <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 800, color: '#a78bfa', background: 'rgba(124,111,255,.18)', border: '1px solid rgba(124,111,255,.45)', borderRadius: 30, padding: '4px 14px' }}>BH #{huntNo(hunt)}</span>}
      </div>
      {rows.length === 0 && (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', fontSize: 18, fontWeight: 600, color: '#64748b', textAlign: 'center' }}>Ainda sem calls neste hunt</div>
      )}
      {rows.map((r, i) => (
        <div key={r.user} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '9px 14px', borderRadius: 18, border: `1px solid ${i === 0 ? 'rgba(251,191,36,.6)' : 'rgba(255,255,255,.08)'}`, background: i === 0 ? 'rgba(251,191,36,.08)' : 'rgba(255,255,255,.025)', boxShadow: i === 0 ? '0 0 22px rgba(251,191,36,.15)' : 'none' }}>
          <div style={{ width: 24, fontSize: 22, fontWeight: 800, textAlign: 'center', color: RANK_COLOR[i] || '#94a3b8' }}>{i + 1}</div>
          <div style={{ width: 42, height: 42, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 800, background: avColor(r.user), flexShrink: 0 }}>{r.user[0].toUpperCase()}</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 18, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 190 }}>{r.user}</div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', marginTop: 2 }}>{r.calls} {r.calls === 1 ? 'call' : 'calls'}{r.best > 0 ? ` · melhor ${fmtN(r.best)}x` : ''}</div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right', fontSize: 26, fontWeight: 800, color: i === 0 ? '#fbbf24' : '#fff', lineHeight: 1 }}>
            {r.points.toLocaleString('pt-PT')}<small style={{ display: 'block', fontSize: 10, fontWeight: 700, letterSpacing: '.1em', color: '#94a3b8', marginTop: 3 }}>PONTOS</small>
          </div>
        </div>
      ))}
      <div style={{ marginTop: 'auto', textAlign: 'center', fontSize: 12, fontWeight: 600, color: '#64748b' }}>Pontos = multi x10 · !slot nome da slot</div>
    </div>
  )
}
