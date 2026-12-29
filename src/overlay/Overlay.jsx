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

const Ic = ({ children, size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)
const IconProfit = () => <Ic><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></Ic>
const IconWallet = () => <Ic><path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></Ic>
const IconGift = () => <Ic><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></Ic>
const IconStarBig = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
const IconScale = () => <Ic><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 4-1 7-1s5 1 7 1h2"/></Ic>
const IconAvg = () => <Ic><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></Ic>

const FONT = "'Sora', 'Rubik', sans-serif"
const signed = (n) => (n >= 0 ? '+' : '-') + fmt(Math.abs(n)) + '€'

// ─── skeleton ─────────────────────────────────────────────────────────────────
function Skeleton() {
  return (
    <div style={S.root}>
      <style>{GLOBAL_CSS}</style>
      <div className="panel shimmer" style={{ flex: 1 }} />
    </div>
  )
}

// ─── slot card ────────────────────────────────────────────────────────────────
const CARD_W = 265

const SlotCard = memo(function SlotCard({ entry, index }) {
  const slot    = entry.slot
  const bet     = parseBet(entry.bet)
  const isSuper = entry.is_super
  const caller  = entry.called_by || entry.requested_by || ''

  return (
    <div className="slot-card" style={{ width: CARD_W, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{
        position: 'relative', flex: 1, minHeight: 0, borderRadius: 22, overflow: 'hidden',
        border: `2px solid ${isSuper ? '#fbbf24' : 'rgba(255,255,255,.2)'}`,
        boxShadow: isSuper ? '0 0 18px rgba(251,191,36,.45)' : 'none',
        background: '#0c0e1a',
      }}>
        <img
          src={slot?.image_url || ''}
          alt={slot?.name}
          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }}
          onError={e => { e.target.style.opacity = '.2' }}
          loading="lazy"
        />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,.85) 0%, transparent 38%, transparent 78%, rgba(0,0,0,.35) 100%)', pointerEvents: 'none' }} />
        <span style={{ position: 'absolute', top: 12, left: 14, fontSize: 20, fontWeight: 800, fontFamily: FONT, color: '#e2e8f0', textShadow: '0 1px 4px rgba(0,0,0,.8)' }}>#{index + 1}</span>
        {bet > 0 && (
          <span style={{ position: 'absolute', top: 10, right: 10, fontSize: 24, fontWeight: 800, fontFamily: FONT, background: 'rgba(0,0,0,.72)', padding: '3px 16px', borderRadius: 30 }}>{fmt(bet, bet % 1 ? 1 : 0)}€</span>
        )}
        {isSuper && (
          <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: 74, display: 'flex', alignItems: 'center', gap: 8, fontSize: 21, fontWeight: 800, fontFamily: FONT, letterSpacing: '.08em', color: '#fbbf24', background: 'rgba(251,191,36,.2)', border: '1px solid rgba(251,191,36,.8)', padding: '5px 18px', borderRadius: 12 }}>
            <IconStar />SUPER
          </span>
        )}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '0 12px 12px', fontSize: 22, fontWeight: 700, fontFamily: FONT, textAlign: 'center', lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{slot?.name}</div>
      </div>
      {caller && (
        <div style={{ textAlign: 'center', fontSize: 17, fontWeight: 700, fontFamily: FONT, color: '#94a3b8', textTransform: 'uppercase', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 20, height: '100%' }}>
        {slots.map((entry, i) => <SlotCard key={`s-${entry.id}`} entry={entry} index={i} />)}
      </div>
    )
  }

  return (
    <div style={{ overflow: 'hidden', height: '100%', display: 'flex', alignItems: 'stretch' }}>
      <div ref={trackRef} className="css-scroll-h" style={{ display: 'flex', alignItems: 'stretch', userSelect: 'none', WebkitUserSelect: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 20, paddingRight: 20 }}><Cards prefix="a" /></div>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 20, paddingRight: 20 }} aria-hidden="true"><Cards prefix="b" /></div>
      </div>
    </div>
  )
}

// ─── stat box ─────────────────────────────────────────────────────────────────
const Stat = ({ icon, label, value, color, border, bg, wide }) => (
  <div style={{ gridColumn: wide ? '1 / -1' : undefined, background: '#0c0e1a', border: `1px solid ${border}`, borderRadius: 20, padding: '0 18px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <span style={{ fontSize: 15, fontWeight: 700, color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '.08em', lineHeight: 1 }}>{label}</span>
      <div style={{ width: 32, height: 32, borderRadius: 10, background: bg, color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{icon}</div>
    </div>
    <b style={{ fontSize: wide ? 40 : 32, fontWeight: 800, color, lineHeight: 1, whiteSpace: 'nowrap' }}>{value}</b>
  </div>
)

// ─── styles globais + animações CSS ───────────────────────────────────────────
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;700;900&family=Sora:wght@400;500;600;700;800&display=swap');
  html, body { background: transparent !important; margin: 0; padding: 0; }
  html, body, * {
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: geometricPrecision;
  }
  .panel {
    border-radius: 36px;
    background: linear-gradient(180deg, #0b0d16, #070910);
    border: 1px solid rgba(255,255,255,.1);
    box-shadow: 0 4px 40px rgba(0,0,0,.6);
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
    width: 1950,
    height: 567,
    boxSizing: 'border-box',
    padding: 0,
    display: 'flex',
    overflow: 'hidden',
    fontFamily: FONT,
   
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

  const shouldScroll = slots.length >= 6

  if (loading) return <Skeleton />

  return (
    <div style={S.root} className="overlay-root">
      <style>{GLOBAL_CSS}</style>

      <div className="panel" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
      {/* STATS */}
      <div style={{ width: 450, flexShrink: 0, boxSizing: 'border-box', padding: '26px 28px', display: 'flex', flexDirection: 'column', gap: 14, borderRight: '1px solid rgba(255,255,255,.08)', background: 'rgba(255,255,255,.015)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 26, fontWeight: 800, whiteSpace: 'nowrap', textTransform: 'uppercase' }}>
          <span style={{ color: '#7c6fff', display: 'flex' }}><IconTarget /></span>
          Bonus Hunt
          <span style={{ marginLeft: 'auto', fontSize: 21, color: '#a78bfa', background: 'rgba(124,111,255,.18)', border: '1px solid rgba(124,111,255,.45)', borderRadius: 30, padding: '2px 16px' }}>{huntNo(hunt) != null ? `#${huntNo(hunt)}` : '#—'}</span>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: 'repeat(4, 1fr)', gap: 10, minHeight: 0 }}>
          <Stat wide icon={<IconProfit />} label="Profit"  value={hasProfit ? signed(profit) : '—'} color={!hasProfit ? '#fff' : profit >= 0 ? '#34d399' : '#f87171'} border={!hasProfit ? 'rgba(255,255,255,.1)' : profit >= 0 ? 'rgba(52,211,153,.3)' : 'rgba(248,113,113,.3)'} bg={!hasProfit ? 'rgba(255,255,255,.08)' : profit >= 0 ? 'rgba(52,211,153,.15)' : 'rgba(248,113,113,.15)'} />
          <Stat icon={<IconWallet />} label="Start"   value={balStart ? fmt(balStart, 0) + '€' : '—'} color="#38bdf8" border="rgba(56,189,248,.28)" bg="rgba(56,189,248,.15)" />
          <Stat icon={<IconGift />}   label="Bonus"   value={entries.length} color="#a78bfa" border="rgba(167,139,250,.28)" bg="rgba(167,139,250,.15)" />
          <Stat icon={<IconStarBig />} label="Supers" value={supers} color="#fbbf24" border="rgba(251,191,36,.28)" bg="rgba(251,191,36,.15)" />
          <Stat icon={<IconScale />}  label="Breakeven" value={be > 0 ? be.toFixed(1) + 'x' : '—'} color="#f59e0b" border="rgba(245,158,11,.28)" bg="rgba(245,158,11,.15)" />
          <Stat wide icon={<IconAvg />}    label="AVG"     value={avg > 0 ? avg.toFixed(1) + 'x' : '—'} color="#22c55e" border="rgba(34,197,94,.28)" bg="rgba(34,197,94,.15)" />
        </div>
      </div>

      {/* SLOTS */}
      <div style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '30px 30px 26px', overflow: 'hidden' }}>
        <HorizontalScroller slots={slots} shouldScroll={shouldScroll} />
      </div>
      </div>
    </div>
  )
}
