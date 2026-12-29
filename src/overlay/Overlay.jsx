import { useState, useEffect, useRef, memo, useCallback } from 'react'
import { supabaseDash as supabase } from '../lib/supabase.js'
import { huntNo } from '../lib/huntNo.js'

// ─── utils ───────────────────────────────────────────────────────────────────
function parseBet(val) {
  if (!val) return 0
  return parseFloat(String(val).replace(',', '.')) || 0
}
function fmt(n, decimals = 2) {
  return n.toLocaleString('pt-PT', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

// ─── icons ───────────────────────────────────────────────────────────────────
const IconTarget = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>
  </svg>
)
const IconStar = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
  </svg>
)

const FONT = "'Montserrat', 'Rubik', sans-serif"
const signed = (n) => (n >= 0 ? '+' : '-') + fmt(Math.abs(n)) + '€'

// ─── skeleton ─────────────────────────────────────────────────────────────────
function Skeleton() {
  return (
    <div style={S.root}>
      <style>{GLOBAL_CSS}</style>
      <div className="panel shimmer" style={{ width: 340, flexShrink: 0 }} />
      <div className="panel shimmer" style={{ flex: 1 }} />
    </div>
  )
}

// ─── slot card ────────────────────────────────────────────────────────────────
const CARD_W = 176

const SlotCard = memo(function SlotCard({ entry, index }) {
  const slot    = entry.slot
  const bet     = parseBet(entry.bet)
  const isSuper = entry.is_super
  const caller  = entry.called_by || entry.requested_by || ''

  return (
    <div className="slot-card" style={{ width: CARD_W, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{
        position: 'relative', flex: 1, minHeight: 0, borderRadius: 16, overflow: 'hidden',
        border: `1.5px solid ${isSuper ? '#fbbf24' : 'rgba(255,255,255,.2)'}`,
        boxShadow: isSuper ? '0 0 18px rgba(251,191,36,.45)' : 'none',
        background: '#0b1a2e',
      }}>
        <img
          src={slot?.image_url || ''}
          alt={slot?.name}
          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }}
          onError={e => { e.target.style.opacity = '.2' }}
          loading="lazy"
        />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,.85) 0%, transparent 38%, transparent 78%, rgba(0,0,0,.35) 100%)', pointerEvents: 'none' }} />
        <span style={{ position: 'absolute', top: 8, left: 8, fontSize: 14, fontWeight: 900, fontStyle: 'italic', fontFamily: FONT, color: '#e2e8f0', textShadow: '0 1px 4px rgba(0,0,0,.8)' }}>#{index + 1}</span>
        {bet > 0 && (
          <span style={{ position: 'absolute', top: 8, right: 8, fontSize: 15, fontWeight: 900, fontStyle: 'italic', fontFamily: FONT, background: 'rgba(0,0,0,.72)', padding: '1px 10px', borderRadius: 20 }}>{fmt(bet, bet % 1 ? 1 : 0)}€</span>
        )}
        {isSuper && (
          <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: 52, display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, fontWeight: 900, fontStyle: 'italic', fontFamily: FONT, letterSpacing: '.08em', color: '#fbbf24', background: 'rgba(251,191,36,.2)', border: '1px solid rgba(251,191,36,.8)', padding: '3px 12px', borderRadius: 10 }}>
            <IconStar />SUPER
          </span>
        )}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '0 8px 7px', fontSize: 14, fontWeight: 800, fontStyle: 'italic', fontFamily: FONT, textAlign: 'center', lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{slot?.name}</div>
      </div>
      {caller && (
        <div style={{ textAlign: 'center', fontSize: 13, fontWeight: 800, fontStyle: 'italic', fontFamily: FONT, color: '#bcd4ea', textTransform: 'uppercase', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {String(caller).startsWith('@') ? caller : '@' + caller}
        </div>
      )}
    </div>
  )
})

// ─── horizontal scroll (CSS, GPU) ─────────────────────────────────────────────
function HorizontalScroller({ slots, shouldScroll }) {
  const trackRef = useRef(null)

  useEffect(() => {
    const track = trackRef.current
    if (!shouldScroll || !track) return
    const observer = new ResizeObserver(() => {
      const singleW = track.scrollWidth / 2
      if (singleW > 0) track.style.setProperty('--h-scroll-dur', `${singleW / 70}s`)
    })
    observer.observe(track)
    return () => observer.disconnect()
  }, [shouldScroll, slots.length])

  const Cards = ({ prefix }) =>
    slots.map((entry, i) => <SlotCard key={`${prefix}-${entry.id}`} entry={entry} index={i} />)

  if (!shouldScroll) {
    return (
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 16, height: '100%' }}>
        {slots.map((entry, i) => <SlotCard key={`s-${entry.id}`} entry={entry} index={i} />)}
      </div>
    )
  }

  return (
    <div style={{ overflow: 'hidden', height: '100%', display: 'flex', alignItems: 'stretch' }}>
      <div ref={trackRef} className="css-scroll-h" style={{ display: 'flex', alignItems: 'stretch', userSelect: 'none', WebkitUserSelect: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 16, paddingRight: 16 }}><Cards prefix="a" /></div>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 16, paddingRight: 16 }} aria-hidden="true"><Cards prefix="b" /></div>
      </div>
    </div>
  )
}

// ─── stat ─────────────────────────────────────────────────────────────────────
const Stat = ({ label, value, color }) => (
  <div style={{ borderTop: '1px solid rgba(130,200,255,.2)', paddingTop: 8, minWidth: 0 }}>
    <span style={{ display: 'block', fontSize: 14, fontWeight: 800, fontStyle: 'italic', letterSpacing: '.1em', textTransform: 'uppercase', color: '#7dd3fc' }}>{label}</span>
    <b style={{ display: 'block', fontSize: 28, fontWeight: 900, fontStyle: 'italic', color: color || '#fff', lineHeight: 1.15 }}>{value}</b>
  </div>
)

// ─── styles globais + animações CSS ───────────────────────────────────────────
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@1,800;1,900&family=Rubik:wght@400;600;700;900&display=swap');
  html, body { background: transparent !important; margin: 0; padding: 0; }
  html, body, * {
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: geometricPrecision;
  }
  .panel {
    border-radius: 26px;
    background: linear-gradient(180deg, rgba(14,36,62,.96), rgba(9,25,46,.96));
    border: 1px solid rgba(130,200,255,.22);
    box-shadow: 0 10px 30px rgba(0,0,0,.35);
  }
  .slot-card { transition: transform .2s ease; }

  @keyframes shimmer { 0% { background-position: -400px 0; } 100% { background-position: 400px 0; } }
  .shimmer {
    background-image: linear-gradient(90deg, rgba(255,255,255,.04) 25%, rgba(255,255,255,.09) 50%, rgba(255,255,255,.04) 75%);
    background-size: 800px 100%; animation: shimmer 1.6s infinite linear;
  }

  @keyframes fadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
  .overlay-root { animation: fadeIn .4s ease both; }

  .css-scroll-h { animation: scrollHorizontal var(--h-scroll-dur, 30s) linear infinite; will-change: transform; }
  @keyframes scrollHorizontal { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
`

const S = {
  root: {
    width: 1920,
    height: 400,
    boxSizing: 'border-box',
    padding: 22,
    display: 'flex',
    gap: 20,
    overflow: 'hidden',
    fontFamily: FONT,
    fontStyle: 'italic',
    color: '#fff',
  },
}

// ─── main ─────────────────────────────────────────────────────────────────────
export default function Overlay() {
  const [entries, setEntries] = useState([])
  const [hunt,    setHunt]    = useState(null)
  const [loading, setLoading] = useState(true)

  const loadData = useCallback(async () => {
    const { data: h } = await supabase
      .from('bonus_hunts').select('*').eq('active', true).limit(1).single()
    if (!h) { setLoading(false); return }
    setHunt(h)
    const { data } = await supabase
      .from('bonus_entries')
      .select('*, slot:slots(*)')
      .eq('hunt_id', h.id)
      .order('created_at', { ascending: true })
    if (data) setEntries(data)
    setLoading(false)
  }, [])

  useEffect(() => {
    loadData()
    const ch = supabase.channel('overlay-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bonus_entries' }, loadData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bonus_hunts'   }, loadData)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [loadData])

  const slots     = entries.filter(e => e.slot)
  const supers    = entries.filter(e => e.is_super).length
  const opened    = entries.filter(e => e.opened && e.payment != null && parseBet(e.bet) > 0)
  const totalBet  = entries.reduce((a, e) => a + parseBet(e.bet), 0)
  const totalPay  = opened.reduce((a, e) => a + parseBet(e.payment), 0)
  const avg       = opened.length ? opened.reduce((a, e) => a + parseBet(e.payment) / parseBet(e.bet), 0) / opened.length : 0
  const balStart  = parseFloat(hunt?.balance_start) || 0
  const balEnd    = parseFloat(hunt?.balance_end)
  const hasBalEnd = !isNaN(balEnd) && hunt?.balance_end != null
  const target    = hasBalEnd ? Math.max(0, balStart - balEnd) : balStart
  const be        = totalBet > 0 ? target / totalBet : 0
  const profit    = hasBalEnd ? balEnd + totalPay - balStart : totalPay - balStart
  const hasProfit = balStart > 0 && opened.length > 0

  const shouldScroll = slots.length >= 8

  if (loading) return <Skeleton />

  return (
    <div style={S.root} className="overlay-root">
      <style>{GLOBAL_CSS}</style>

      {/* STATS */}
      <div className="panel" style={{ width: 340, flexShrink: 0, boxSizing: 'border-box', padding: '22px 26px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 24, fontWeight: 900, textTransform: 'uppercase' }}>
          <span style={{ color: '#38d0f5', display: 'flex' }}><IconTarget /></span>
          Bonus Hunt
          <span style={{ marginLeft: 'auto', fontSize: 19, color: '#38d0f5', border: '1.5px solid rgba(56,208,245,.6)', borderRadius: 30, padding: '1px 13px' }}>{huntNo(hunt) != null ? `#${huntNo(hunt)}` : '#—'}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14 }}>
          <div style={{ flex: '1 1 auto', minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: '#7dd3fc' }}>Profit</span>
            <b style={{ display: 'block', fontSize: 29, fontWeight: 900, lineHeight: 1.1, marginTop: 3, whiteSpace: 'nowrap', color: !hasProfit ? '#fff' : profit >= 0 ? '#34d399' : '#f87171' }}>{hasProfit ? signed(profit) : '—'}</b>
          </div>
          <div style={{ flex: '0 0 auto', minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: '#7dd3fc' }}>Start</span>
            <b style={{ display: 'block', fontSize: 29, fontWeight: 900, lineHeight: 1.1, marginTop: 3, whiteSpace: 'nowrap' }}>{balStart ? fmt(balStart, 0) + '€' : '—'}</b>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '9px 14px', marginTop: 6 }}>
          <Stat label="Bonus" value={entries.length} color="#38d0f5" />
          <Stat label="Super" value={supers} color="#fbbf24" />
          <Stat label="BE"    value={be > 0 ? be.toFixed(1) + 'x' : '—'} />
          <Stat label="AVG"   value={avg > 0 ? avg.toFixed(1) + 'x' : '—'} color="#34d399" />
        </div>
      </div>

      {/* SLOTS */}
      <div className="panel" style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '20px 24px 16px', overflow: 'hidden' }}>
        <HorizontalScroller slots={slots} shouldScroll={shouldScroll} />
      </div>
    </div>
  )
}
