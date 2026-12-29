import { useState, useEffect, useCallback, useRef } from 'react'
import { supabaseDash as supabase } from '../lib/supabase.js'
import styles from './DashGiveaway.module.css'
import q from './DashSlotQueue.module.css'

const OVERLAY_URL = `${typeof window !== 'undefined' ? window.location.origin : 'https://jralha.com'}/overlay/slotqueue`
const rtpLabel = (v) => { const n = Number(v); if (!n) return '—'; return (n <= 2 ? n * 100 : n).toFixed(2).replace('.', ',') + '%' }
const winLabel = (v) => (Number(v) ? Number(v).toLocaleString('pt-PT') + 'x' : '—')

const ACCESS = [['everyone', 'Todos'], ['sub', 'Subs'], ['vip', 'VIPs'], ['mod', 'Mods']]

export default function DashSlotQueue() {
  const [rows, setRows] = useState([])
  const [conf, setConf] = useState({ open: true, max_per_user: 2, access: 'everyone', max_queue: 30 })
  const [err, setErr] = useState('')
  const [term, setTerm] = useState('')
  const [hits, setHits] = useState([])
  const [who, setWho] = useState('')
  const [copied, setCopied] = useState(false)
  const timer = useRef(null)

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([
      supabase.from('slot_requests').select('*').in('status', ['playing', 'queued']).order('created_at', { ascending: true }),
      supabase.from('slot_queue_config').select('*').eq('id', 'main').maybeSingle(),
    ])
    if (r.error) { setErr(/slot_requests/.test(r.error.message) ? 'Falta correr supabase/slot_queue.sql no projeto da dashboard.' : r.error.message); return }
    setErr('')
    if (r.data) setRows(r.data)
    if (c.data) setConf(c.data)
  }, [])

  useEffect(() => {
    load()
    const poll = setInterval(load, 4000)
    const ch = supabase.channel('dash-slotqueue')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slot_requests' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slot_queue_config' }, load)
      .subscribe()
    return () => { clearInterval(poll); supabase.removeChannel(ch) }
  }, [load])

  const playing = rows.find((r) => r.status === 'playing')
  const queue = rows.filter((r) => r.status === 'queued')

  const saveConf = async (patch) => {
    setConf((c) => ({ ...c, ...patch }))
    const { error } = await supabase.from('slot_queue_config').upsert({ id: 'main', ...conf, ...patch }, { onConflict: 'id' })
    if (error) setErr(error.message)
  }

  const finishCurrent = async () => {
    if (!playing) return
    await supabase.from('slot_requests').update({ status: 'done', finished_at: new Date().toISOString() }).eq('id', playing.id)
  }
  const play = async (r) => {
    await finishCurrent()
    await supabase.from('slot_requests').update({ status: 'playing', started_at: new Date().toISOString() }).eq('id', r.id)
    load()
  }
  const finish = async () => { await finishCurrent(); load() }
  const remove = async (r) => { await supabase.from('slot_requests').delete().eq('id', r.id); load() }
  const clearQueue = async () => {
    await supabase.from('slot_requests').delete().eq('status', 'queued')
    load()
  }
  const clearDone = async () => { await supabase.from('slot_requests').delete().in('status', ['done', 'skipped']); load() }

  // manual add
  useEffect(() => {
    clearTimeout(timer.current)
    const t = term.trim()
    if (t.length < 2) { setHits([]); return }
    timer.current = setTimeout(async () => {
      let qy = supabase.from('slots').select('id,name,provider,image_url,rtp,max_win')
      for (const w of t.split(/\s+/)) qy = qy.ilike('name', `%${w}%`)
      const { data } = await qy.order('name').limit(8)
      setHits(data || [])
    }, 250)
    return () => clearTimeout(timer.current)
  }, [term])

  const add = async (s) => {
    const { error } = await supabase.from('slot_requests').insert({
      slot_name: s.name, provider: s.provider ?? null, image_url: s.image_url ?? null, rtp: s.rtp ?? null, max_win: s.max_win ?? null,
      requested_by: (who.trim().replace(/^@/, '') || 'jralha_').toLowerCase(),
    })
    if (error) { setErr(error.message); return }
    setTerm(''); setHits([]); load()
  }

  const copyUrl = async () => {
    try { await navigator.clipboard.writeText(OVERLAY_URL); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* ignore */ }
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <h1 className={styles.title}>Fila de slots</h1>
          <p className={styles.sub}>Os viewers escrevem <b>!slot nome da slot</b> no chat e entram na fila.</p>
        </div>
        <span className={styles.live}><i />{queue.length} NA FILA</span>
      </div>

      {err && <p className={styles.warn}>{err}</p>}

      <div className={styles.cols}>
        {/* CONFIG */}
        <div className={styles.panel}>
          <div className={styles.panelTitle}>Configuração</div>
          <button type="button" className={conf.open ? styles.danger : styles.primary} onClick={() => saveConf({ open: !conf.open })}>
            {conf.open ? 'Fechar pedidos' : 'Abrir pedidos'}
          </button>
          <p className={styles.hint}>{conf.open ? 'Pedidos abertos.' : 'Pedidos fechados: só mods e tu conseguem adicionar.'}</p>
          <div className={styles.fld}>
            <span>Pedidos por pessoa em simultâneo</span>
            <div className={styles.chips}>
              {[1, 2, 3, 5].map((n) => <button key={n} type="button" className={conf.max_per_user === n ? styles.on : ''} onClick={() => saveConf({ max_per_user: n })}>{n}</button>)}
            </div>
          </div>
          <div className={styles.fld}>
            <span>Quem pode pedir</span>
            <div className={styles.chips}>
              {ACCESS.map(([k, l]) => <button key={k} type="button" className={conf.access === k ? styles.on : ''} onClick={() => saveConf({ access: k })}>{l}</button>)}
            </div>
          </div>
          <div className={styles.fld}>
            <span>Tamanho máximo da fila</span>
            <div className={styles.chips}>
              {[10, 20, 30, 50].map((n) => <button key={n} type="button" className={conf.max_queue === n ? styles.on : ''} onClick={() => saveConf({ max_queue: n })}>{n}</button>)}
            </div>
          </div>
          <div className={styles.fld}>
            <span>Overlay (OBS 1125x300)</span>
            <div className={q.url}>
              <input readOnly value={OVERLAY_URL} onFocus={(e) => e.target.select()} />
              <button type="button" className={styles.ghost} onClick={copyUrl}>{copied ? 'Copiado' : 'Copiar'}</button>
            </div>
          </div>
          <p className={styles.hint}>Quando escreves o bónus no Bonus Hunt, o pedido desse slot passa a feito e o próximo começa a jogar.</p>
          <p className={styles.hint}>Mods e o streamer ignoram o limite por pessoa e podem pedir com os pedidos fechados.</p>
        </div>

        <div className={styles.stack}>
          {/* NOW PLAYING */}
          <div className={styles.panel}>
            <div className={styles.panelTitle}>A jogar agora</div>
            {playing ? (
              <div className={q.nowRow}>
                {playing.image_url ? <img className={q.thumbBig} src={playing.image_url} alt="" /> : <div className={q.thumbBig} />}
                <div className={q.nowInfo}>
                  <h3>{playing.slot_name}</h3>
                  <small>{playing.provider || '—'} · pedida por @{playing.requested_by}</small>
                  <div className={q.meta}><span>RTP <b>{rtpLabel(playing.rtp)}</b></span><span>Max win <b>{winLabel(playing.max_win)}</b></span></div>
                  <div className={styles.two} style={{ marginTop: 6 }}>
                    <button type="button" className={styles.primary} onClick={finish}>Terminar</button>
                    <button type="button" className={styles.reroll} disabled={!queue.length} onClick={() => queue[0] && play(queue[0])}>Terminar e próxima</button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <p className={styles.empty}>Nenhum slot a jogar.</p>
                <button type="button" className={styles.primary} disabled={!queue.length} onClick={() => queue[0] && play(queue[0])}>Jogar a próxima</button>
              </>
            )}
          </div>

          {/* QUEUE */}
          <div className={styles.panel}>
            <div className={styles.panelTitle}>Fila<span className={styles.count}>{queue.length}</span></div>
            {queue.length === 0 ? (
              <p className={styles.empty}>A fila está vazia.</p>
            ) : (
              <div className={q.rows}>
                {queue.map((r, i) => (
                  <div key={r.id} className={`${q.qrow} ${i === 0 ? q.first : ''}`}>
                    <span className={q.qn}>#{i + 1}</span>
                    {r.image_url ? <img className={q.thumb} src={r.image_url} alt="" /> : <div className={q.thumb} />}
                    <div className={q.qtxt}><b>{r.slot_name}</b><small>@{r.requested_by}{r.provider ? ` · ${r.provider}` : ''}</small></div>
                    <div className={q.acts}>
                      <button type="button" className={`${q.mini} ${q.go}`} onClick={() => play(r)}>Jogar</button>
                      <button type="button" className={`${q.mini} ${q.bad}`} onClick={() => remove(r)}>Remover</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.two}>
              <button type="button" className={styles.ghost} disabled={!queue.length} onClick={clearQueue}>Limpar fila</button>
              <button type="button" className={styles.ghost} onClick={clearDone}>Limpar histórico</button>
            </div>
          </div>

          {/* MANUAL ADD */}
          <div className={styles.panel}>
            <div className={styles.panelTitle}>Adicionar manualmente</div>
            <div className={styles.two}>
              <label className={styles.fld}><span>Slot</span><input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Procurar slot…" /></label>
              <label className={styles.fld}><span>Pedida por (opcional)</span><input value={who} onChange={(e) => setWho(e.target.value)} placeholder="jralha_" /></label>
            </div>
            {hits.length > 0 && (
              <div className={q.hits}>
                {hits.map((s) => (
                  <button key={s.id} type="button" className={q.hit} onClick={() => add(s)}>
                    {s.image_url ? <img className={q.thumb} style={{ width: 28, height: 36 }} src={s.image_url} alt="" /> : null}
                    {s.name}<small>{s.provider || ''}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
