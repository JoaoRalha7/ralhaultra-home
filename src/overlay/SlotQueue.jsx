import { useState, useEffect, useRef, memo, useCallback } from 'react'
import { supabaseDash as supabase } from '../lib/supabase.js'

// Slot request queue overlay (OBS Browser Source 810x300).
// Viewers type "!slot name" in chat -> the bot adds a row to slot_requests; the dashboard page "Fila de slots" moves it to "playing".

const FONT = "'Sora', 'Rubik', sans-serif"
const CARD_W = 190
const GAP = 14
const BASE_W = 1080 // drawn at 1080x400 and scaled down: OBS source = 810x300
const SCALE = 0.75

const fmtN = (n, d = 0) => Number(n).toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d })
const rtpLabel = (v) => {
  const n = Number(v)
  if (!n) return '—'
  return fmtN(n <= 2 ? n * 100 : n, 2) + '%'
}
const maxWinLabel = (v) => (Number(v) ? fmtN(v) + 'x' : '—')

const IconStarPlay = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor"/>
  </svg>
)

const Cover = ({ src, name, style }) => (
  <div style={{ position: 'relative', background: '#0c0e1a', overflow: 'hidden', ...style }}>
    {src
      ? <img src={src} alt={name} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }} onError={(e) => { e.target.style.opacity = '.15' }} />
      : <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 60, fontWeight: 800, color: 'rgba(255,255,255,.12)' }}>{(name || '?')[0]}</div>}
  </div>
)

const QueueCard = memo(function QueueCard({ r, index }) {
  const next = index === 0
  return (
    <div style={{ width: CARD_W, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{
        position: 'relative', flex: 1, minHeight: 0, borderRadius: 20, overflow: 'hidden',
        border: `2px solid ${next ? '#7c6fff' : 'rgba(255,255,255,.16)'}`,
        boxShadow: next ? '0 0 22px rgba(124,111,255,.5)' : 'none',
      }}>
        <Cover src={r.image_url} name={r.slot_name} style={{ position: 'absolute', inset: 0 }} />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,.88) 0%, transparent 42%, transparent 80%, rgba(0,0,0,.35) 100%)' }} />
        <span style={{ position: 'absolute', top: 10, left: 10, fontSize: 17, fontWeight: 800, background: 'rgba(0,0,0,.7)', padding: '2px 13px', borderRadius: 30 }}>#{index + 1}</span>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '0 10px 10px', fontSize: 17, fontWeight: 700, textAlign: 'center', lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{r.slot_name}</div>
      </div>
      <div style={{ textAlign: 'center', fontSize: 15, fontWeight: 700, color: next ? '#a78bfa' : '#94a3b8', textTransform: 'uppercase', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>@{r.requested_by}</div>
    </div>
  )
})

function Scroller({ items }) {
  const trackRef = useRef(null)
  const scroll = items.length >= 2
  // few cards: repeat them so each half of the loop is wider than the visible area (seamless marquee)
  const reps = Math.max(1, Math.ceil(4 / items.length))
  useEffect(() => {
    const t = trackRef.current
    if (!scroll || !t) return
    const ro = new ResizeObserver(() => {
      const w = t.scrollWidth / 2
      if (w > 0) t.style.setProperty('--sq-dur', `${w / 60}s`)
    })
    ro.observe(t)
    return () => ro.disconnect()
  }, [scroll, items.length])

  const cards = (p) => Array.from({ length: reps }, (_, k) => items.map((r, i) => <QueueCard key={`${p}-${k}-${r.id}`} r={r} index={i} />))
  if (!scroll) return <div style={{ display: 'flex', gap: GAP, height: '100%' }}>{cards('a')}</div>
  return (
    <div style={{ overflow: 'hidden', height: '100%' }}>
      <div ref={trackRef} className="sq-scroll" style={{ display: 'flex', height: '100%' }}>
        <div style={{ display: 'flex', gap: GAP, paddingRight: GAP }}>{cards('a')}</div>
        <div style={{ display: 'flex', gap: GAP, paddingRight: GAP }} aria-hidden="true">{cards('b')}</div>
      </div>
    </div>
  )
}

const Label = ({ children }) => (
  <span style={{ display: 'block', fontSize: 15, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#94a3b8' }}>{children}</span>
)

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;700&family=Sora:wght@400;600;700;800&display=swap');
  html, body { background: transparent !important; margin: 0; padding: 0; }
  html, body, * { -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
  @keyframes sqIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  @keyframes sqDot { 50% { opacity: .35; } }
  .sq-scroll { animation: sqScroll var(--sq-dur, 30s) linear infinite; will-change: transform; }
  @keyframes sqScroll { from { transform: translateX(0); } to { transform: translateX(-50%); } }
`

export default function SlotQueue() {
  const [rows, setRows] = useState([])
  const [conf, setConf] = useState({ open: true })

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([
      supabase.from('slot_requests').select('*').in('status', ['playing', 'queued']).order('created_at', { ascending: true }),
      supabase.from('slot_queue_config').select('open').eq('id', 'main').maybeSingle(),
    ])
    if (r.data) setRows(r.data)
    if (c.data) setConf(c.data)
  }, [])

  useEffect(() => {
    load()
    const poll = setInterval(load, 4000)
    const ch = supabase.channel('slotqueue-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slot_requests' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slot_queue_config' }, load)
      .subscribe()
    return () => { clearInterval(poll); supabase.removeChannel(ch) }
  }, [load])

  const playing = rows.find((r) => r.status === 'playing')
  const queue = rows.filter((r) => r.status === 'queued')

  return (
    <div style={{ width: BASE_W * SCALE, height: 400 * SCALE, overflow: 'hidden', animation: 'sqIn .4s ease both' }}>
    <div style={{ transform: `scale(${SCALE})`, transformOrigin: 'top left', width: BASE_W, height: 400, boxSizing: 'border-box', display: 'flex', fontFamily: FONT, color: '#fff', borderRadius: 36, border: '1px solid rgba(255,255,255,.1)', background: 'linear-gradient(180deg,#0b0d16,#070910)', boxShadow: '0 4px 40px rgba(0,0,0,.6)', overflow: 'hidden' }}>
      <style>{CSS}</style>

      {/* NOW PLAYING */}
      <div style={{ width: 560, flexShrink: 0, boxSizing: 'border-box', padding: 24, display: 'flex', gap: 22, alignItems: 'center', borderRight: '1px solid rgba(255,255,255,.08)', background: 'rgba(255,255,255,.015)' }}>
        <div style={{ width: 190, height: '100%', flexShrink: 0, borderRadius: 22, overflow: 'hidden', border: `2px solid ${playing ? '#7c6fff' : 'rgba(255,255,255,.14)'}`, boxShadow: playing ? '0 0 28px rgba(124,111,255,.45)' : 'none', position: 'relative' }}>
          {playing
            ? <Cover src={playing.image_url} name={playing.slot_name} style={{ position: 'absolute', inset: 0 }} />
            : <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'rgba(255,255,255,.18)' }}><IconStarPlay /></div>}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          {playing ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 15, fontWeight: 800, letterSpacing: '.14em', textTransform: 'uppercase', color: '#34d399' }}>
                <i style={{ width: 10, height: 10, borderRadius: '50%', background: '#34d399', boxShadow: '0 0 10px #34d399', animation: 'sqDot 1.4s ease-in-out infinite' }} />A jogar agora
              </div>
              <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1.1, margin: '10px 0 6px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{playing.slot_name}</div>
              {playing.provider && <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: '#a78bfa' }}>{playing.provider}</div>}
              <div style={{ marginTop: 18 }}><Label>Pedida por</Label><b style={{ fontSize: 24, fontWeight: 800 }}>@{playing.requested_by}</b></div>
              <div style={{ marginTop: 16, display: 'flex', gap: 28 }}>
                <div><Label>RTP</Label><b style={{ fontSize: 28, fontWeight: 800 }}>{rtpLabel(playing.rtp)}</b></div>
                <div><Label>Max win</Label><b style={{ fontSize: 28, fontWeight: 800, color: '#fbbf24' }}>{maxWinLabel(playing.max_win)}</b></div>
              </div>
            </>
          ) : (
            <>
              <Label>Slot Request</Label>
              <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1.15, marginTop: 8 }}>{queue.length ? 'A seguir…' : 'Sem slot a jogar'}</div>
              {queue[0] && <div style={{ marginTop: 10, fontSize: 19, color: '#94a3b8' }}>{queue[0].slot_name} · @{queue[0].requested_by}</div>}
            </>
          )}
        </div>
      </div>

      {/* QUEUE */}
      <div style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '24px 22px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          {conf.open === false
            ? <div style={{ fontSize: 20, fontWeight: 800, color: '#f87171', textTransform: 'uppercase' }}>Pedidos fechados</div>
            : <div style={{ fontSize: 19, fontWeight: 700, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Escreve <span style={{ color: '#a78bfa', fontWeight: 800 }}>!slot nome</span></div>}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 20, fontWeight: 800, color: '#a78bfa', background: 'rgba(124,111,255,.18)', border: '1px solid rgba(124,111,255,.45)', borderRadius: 30, padding: '2px 14px', whiteSpace: 'nowrap' }}>
            {queue.length}<small style={{ fontSize: 13, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase' }}>na fila</small>
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          {queue.length
            ? <Scroller items={queue} />
            : <div style={{ height: '100%', display: 'grid', placeItems: 'center', fontSize: 22, fontWeight: 600, color: '#64748b' }}>A fila está vazia</div>}
        </div>
      </div>
    </div>
    </div>
  )
}
