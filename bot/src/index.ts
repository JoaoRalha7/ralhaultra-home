import { RefreshingAuthProvider } from '@twurple/auth'
import { ChatClient } from '@twurple/chat'
import { ApiClient } from '@twurple/api'
import { createClient } from '@supabase/supabase-js'

const env = (k: string): string => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing env var ${k}`)
  return v
}

const CHANNEL = env('TWITCH_CHANNEL').toLowerCase()
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_KEY'), { auth: { persistSession: false } })
// Dashboard project (slots, bonus hunts, slot queue). Public anon key, same one the site uses; env vars override it.
const sbd = createClient(
  process.env.DASH_SUPABASE_URL || 'https://vsqxaxaxdvvwrvjookbm.supabase.co',
  process.env.DASH_SUPABASE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZzcXhheGF4ZHZ2d3J2am9va2JtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTMzNjk2NTgsImV4cCI6MjA2ODk0NTY1OH0.Tv-ZvRqFVByq4TtFke31P0yn3gAf6F2h3ucVpzwLeug',
  { auth: { persistSession: false } },
)

// ---- config (read from economy_config, cached 60s) ----
let cfgCache: Record<string, any> = {}
let cfgAt = 0
async function cfg(key: string, fallback: any): Promise<any> {
  if (Date.now() - cfgAt > 60_000) {
    const { data } = await sb.from('economy_config').select('key,value')
    if (data) cfgCache = Object.fromEntries(data.map((r) => [r.key, r.value]))
    cfgAt = Date.now()
  }
  return cfgCache[key] ?? fallback
}

const fmt = (n: number) => Math.floor(n).toLocaleString('pt-PT')

async function main() {
  const auth = new RefreshingAuthProvider({ clientId: env('TWITCH_CLIENT_ID'), clientSecret: env('TWITCH_CLIENT_SECRET') })
  const botId = await auth.addUserForToken(
    { accessToken: env('BOT_ACCESS_TOKEN'), refreshToken: env('BOT_REFRESH_TOKEN'), expiresIn: 0, obtainmentTimestamp: 0 },
    ['chat'],
  )
  // Optional: the broadcaster's own token (scope channel:read:subscriptions) lets the bot know every sub, even lurkers.
  let bcAuthId: string | null = null
  if (process.env.BROADCASTER_ACCESS_TOKEN && process.env.BROADCASTER_REFRESH_TOKEN) {
    bcAuthId = await auth.addUserForToken({ accessToken: env('BROADCASTER_ACCESS_TOKEN'), refreshToken: env('BROADCASTER_REFRESH_TOKEN'), expiresIn: 0, obtainmentTimestamp: 0 })
  }
  const api = new ApiClient({ authProvider: auth })
  const chat = new ChatClient({ authProvider: auth, channels: [CHANNEL] })

  const broadcaster = await api.users.getUserByName(CHANNEL)
  if (!broadcaster) throw new Error(`Channel ${CHANNEL} not found`)

  // ---- helpers ----
  const getChatters = async () =>
    (await api.asUser(botId, (c) => c.chat.getChattersPaginated(broadcaster.id).getAll())).filter((c) => c.userId !== botId)
  let isLive = false
  const checkLive = async () => { try { isLive = !!(await api.streams.getStreamByUserName(CHANNEL)) } catch { /* keep last value */ } }
  await checkLive()
  setInterval(checkLive, 60_000)

  // ---- custom commands + timers (edited in the dashboard, tab "Bot") ----
  type CustomCmd = { name: string; response: string; enabled: boolean; global_cooldown: number; user_cooldown: number; access: string }
  type CustomTimer = { id: number; name: string; message: string; enabled: boolean; interval_online: number; interval_offline: number; min_lines: number }
  let customCmds = new Map<string, CustomCmd>()
  let customTimers: CustomTimer[] = []
  const loadCustom = async () => {
    const [c, t] = await Promise.all([sb.from('bot_commands').select('*').eq('enabled', true), sb.from('bot_timers').select('*').eq('enabled', true)])
    if (!c.error && c.data) customCmds = new Map((c.data as CustomCmd[]).map((x) => [x.name.toLowerCase(), x]))
    if (!t.error && t.data) customTimers = t.data as CustomTimer[]
  }
  await loadCustom()
  setInterval(loadCustom, 30_000)
  const lastGlobal = new Map<string, number>()
  const lastUser = new Map<string, number>()

  // timers: post when enough minutes AND chat lines have passed (the lines rule keeps it quiet in an empty chat)
  const timerLast = new Map<number, number>()
  const timerLines = new Map<number, number>()
  setInterval(async () => {
    for (const t of customTimers) {
      const mins = isLive ? t.interval_online : t.interval_offline
      if (!(mins > 0)) continue
      if (!timerLast.has(t.id)) { timerLast.set(t.id, Date.now()); continue }
      if (Date.now() - (timerLast.get(t.id) ?? 0) < mins * 60_000) continue
      if ((timerLines.get(t.id) ?? 0) < t.min_lines) continue
      timerLast.set(t.id, Date.now())
      timerLines.set(t.id, 0)
      try { await chat.say(CHANNEL, t.message) } catch (e) { console.error('timer failed', (e as Error).message) }
    }
  }, 15_000)

  // ---- commands ----
  const BUILTIN = new Set(['points', 'pontos', 'watchtime', 'level', 'nivel', 'addpoints', 'addpontos', 'top', 'slot', 'fila'])
  const cooldown = new Map<string, number>()
  // chat activity: a "real" message is not a command and has at least 4 characters.
  // lastMsg decides who earns watch points; pendingChat is what VIP counts (max 1 message per minute per person).
  const lastMsg = new Map<string, number>()
  const lastCounted = new Map<string, number>()
  const pendingChat = new Map<string, { id: string; n: number }>()
  chat.onMessage(async (channel, user, text, msg) => {
    if (msg.userInfo.userId === botId) return
    for (const t of customTimers) timerLines.set(t.id, (timerLines.get(t.id) ?? 0) + 1)
    if (isLive && !text.startsWith('!') && text.trim().length >= 4) {
      const who = user.toLowerCase()
      const nowMs = Date.now()
      lastMsg.set(who, nowMs)
      if (nowMs - (lastCounted.get(who) ?? 0) >= 60_000) {
        lastCounted.set(who, nowMs)
        const p = pendingChat.get(who)
        if (p) p.n += 1; else pendingChat.set(who, { id: msg.userInfo.userId, n: 1 })
      }
    }
    if (!text.startsWith('!')) return
    const cmd = text.slice(1).split(/\s+/)[0].toLowerCase()
    const name = user.toLowerCase()

    if (!BUILTIN.has(cmd)) {
      const c = customCmds.get(cmd)
      if (!c) return
      const ui = msg.userInfo
      const allowed = c.access === 'everyone' || ui.isBroadcaster
        || (c.access === 'sub' && (ui.isSubscriber || ui.isMod || ui.isVip))
        || (c.access === 'vip' && (ui.isVip || ui.isMod))
        || (c.access === 'mod' && ui.isMod)
      if (!allowed) return
      const now = Date.now()
      if (now - (lastGlobal.get(cmd) ?? 0) < c.global_cooldown * 1000) return
      if (now - (lastUser.get(`${cmd}:${name}`) ?? 0) < c.user_cooldown * 1000) return
      lastGlobal.set(cmd, now); lastUser.set(`${cmd}:${name}`, now)
      const args = text.trim().split(/\s+/).slice(1).join(' ')
      const touser = (args.split(/\s+/)[0] || user).replace(/^@/, '')
      await chat.say(channel, c.response.replace(/\{user\}/gi, user).replace(/\{touser\}/gi, touser).replace(/\{args\}/gi, args).slice(0, 480))
      return
    }

    const key = `${user}:${cmd}`
    if (Date.now() - (cooldown.get(key) ?? 0) < 5000) return
    cooldown.set(key, Date.now())

    if (cmd === 'points' || cmd === 'pontos') {
      const { data } = await sb.from('point_balances').select('balance').eq('username', name).maybeSingle()
      await chat.say(channel, `@${user} tens ${fmt(Number(data?.balance ?? 0))} pontos.`)
    } else if (cmd === 'watchtime') {
      const { data } = await sb.from('point_balances').select('watch_minutes').eq('username', name).maybeSingle()
      const m = Number(data?.watch_minutes ?? 0)
      await chat.say(channel, `@${user} já viste ${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m de stream.`)
    } else if (cmd === 'level' || cmd === 'nivel') {
      await sb.rpc('refresh_vip_user', { p_user: name })
      const [{ data: me }, { data: lv }] = await Promise.all([
        sb.from('point_balances').select('level,wagered_total,watch_minutes,vip_watch_base,chat_messages').eq('username', name).maybeSingle(),
        sb.from('vip_levels').select('*').order('level'),
      ])
      const levels = lv ?? []
      const cur = levels.find((l) => l.level === (me?.level ?? 0))
      const next = levels.find((l) => l.level === (me?.level ?? 0) + 1)
      const hrs = Math.floor(Math.max(0, Number(me?.watch_minutes ?? 0) - Number(me?.vip_watch_base ?? 0)) / 60)
      let msg = `@${user} nível ${cur?.name ?? 'Member'} | ${fmt(Number(me?.wagered_total ?? 0))} apostados | ${hrs}h de stream | ${fmt(Number(me?.chat_messages ?? 0))} mensagens`
      if (next) msg += ` | próximo: ${next.name} (${fmt(Number(next.min_wagered))} apostados, ${next.min_watch_hours}h e ${fmt(Number(next.min_chat_messages ?? 0))} mensagens)`
      await chat.say(channel, msg)
    } else if (cmd === 'addpoints' || cmd === 'addpontos') {
      // mods and broadcaster only:  !addpoints all 500 [motivo]   |   !addpoints nome 500 [motivo]  (negative takes away)
      if (!msg.userInfo.isBroadcaster && !msg.userInfo.isMod) return
      const [, who, amt, ...rest] = text.trim().split(/\s+/)
      const n = Math.trunc(Number(amt))
      if (!who || !Number.isFinite(n) || n === 0 || Math.abs(n) > 1_000_000) {
        await chat.say(channel, `@${user} uso: !addpoints all|nome quantia [motivo]`)
        return
      }
      const note = rest.join(' ').slice(0, 50)
      if (who.toLowerCase() === 'all') {
        // only the people in the chat right now (the dashboard tab "Pontos" is the one that reaches every member)
        const here = (await getChatters()).map((c) => c.userName.toLowerCase())
        const { data, error } = await sb.rpc('admin_add_points_users', { p_users: here, p_delta: n, p_reason: note ? 'chat:' + note : 'chat' })
        await chat.say(channel, error ? `@${user} erro: ${error.message}` : `${n > 0 ? 'Foram dados' : 'Foram retirados'} ${fmt(Math.abs(n))} pontos a ${fmt(Number(data ?? 0))} pessoas no chat!`)
      } else {
        const target = who.replace(/^@/, '').toLowerCase()
        const { data, error } = await sb.rpc('add_points', { p_username: target, p_delta: n, p_reason: note ? 'chat:' + note : 'chat' })
        await chat.say(channel, error ? `@${user} erro: ${error.message}` : `${target}: ${n > 0 ? '+' : ''}${fmt(n)} pontos (saldo ${fmt(Number(data ?? 0))}).`)
      }
    } else if (cmd === 'top') {
      const { data } = await sb.from('point_balances').select('username,balance').gt('balance', 0).order('balance', { ascending: false }).limit(5)
      const line = (data ?? []).map((r, i) => `${i + 1}. ${r.username} (${fmt(Number(r.balance))})`).join(' | ')
      await chat.say(channel, `Top pontos: ${line}`)
    } else if (cmd === 'slot') {
      // !slot <name>  -> adds the slot to the request queue (config: dashboard, page "Fila de slots")
      const q = text.trim().split(/\s+/).slice(1).join(' ').replace(/\s+/g, ' ').trim()
      const ui = msg.userInfo
      const isStaff = ui.isBroadcaster || ui.isMod
      const { data: c } = await sbd.from('slot_queue_config').select('*').eq('id', 'main').maybeSingle()
      const conf = { open: c?.open ?? true, max_per_user: c?.max_per_user ?? 2, access: c?.access ?? 'everyone', max_queue: c?.max_queue ?? 30 }
      if (!conf.open && !isStaff) { await chat.say(channel, `@${user} os pedidos de slots estão fechados.`); return }
      const allowed = isStaff || conf.access === 'everyone'
        || (conf.access === 'sub' && (ui.isSubscriber || ui.isVip))
        || (conf.access === 'vip' && ui.isVip)
      if (!allowed) { await chat.say(channel, `@${user} os pedidos são só para ${conf.access === 'sub' ? 'subs' : conf.access === 'vip' ? 'VIPs' : 'mods'}.`); return }
      if (q.length < 2) { await chat.say(channel, `@${user} uso: !slot nome da slot`); return }
      // apostrophes are dropped (Gronk's Gems == gronks gems), other symbols become spaces, accents are removed
      const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2018\u2019\u02bc\u2032`\u00b4]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
      const nq = norm(q)
      const words = nq.split(' ').filter(Boolean)
      let query = sbd.from('slots').select('id,name,provider,image_url,rtp,max_win')
      // DB side: only the first 3 letters of each word (an apostrophe in the name must not break the match); exact filtering below
      for (const w of words) query = query.ilike('name', `%${w.slice(0, 3)}%`)
      const { data: found, error: slotErr } = await query.limit(80)
      if (slotErr) { await chat.say(channel, `@${user} erro a procurar a slot.`); return }
      const hits = (found ?? []).map((r) => ({ ...r, n: norm(String(r.name)) })).filter((r) => words.every((w) => r.n.includes(w)))
      let pick = hits.find((r) => r.n === nq)
      if (!pick) {
        const starts = hits.filter((r) => r.n.startsWith(nq))
        if (starts.length === 1) pick = starts[0]
        else if (hits.length === 1) pick = hits[0]
        else if (hits.length > 1) {
          const names = hits.sort((a, b) => a.n.length - b.n.length).slice(0, 4).map((r) => r.name).join(' | ')
          await chat.say(channel, `@${user} qual delas? ${names}`.slice(0, 480))
          return
        }
      }
      if (!pick) { await chat.say(channel, `@${user} não encontrei "${q}". Tenta outro nome.`.slice(0, 480)); return }
      const { data: waiting } = await sbd.from('slot_requests').select('id,slot_name,requested_by,status').in('status', ['queued', 'playing']).order('created_at')
      const all = waiting ?? []
      const w = all.filter((r) => r.status === 'queued')
      if (w.length >= conf.max_queue) { await chat.say(channel, `@${user} a fila está cheia (${conf.max_queue}).`); return }
      if (all.some((r) => norm(String(r.slot_name)) === norm(String(pick!.name)))) { await chat.say(channel, `@${user} ${pick.name} já está na fila.`); return }
      if (!isStaff && all.filter((r) => r.requested_by === name).length >= conf.max_per_user) {
        await chat.say(channel, `@${user} já tens ${conf.max_per_user === 1 ? 'um pedido' : conf.max_per_user + ' pedidos'} na fila.`)
        return
      }
      const { error: insErr } = await sbd.from('slot_requests').insert({
        slot_name: pick.name, provider: pick.provider ?? null, image_url: pick.image_url ?? null,
        rtp: pick.rtp ?? null, max_win: pick.max_win ?? null, requested_by: name,
      })
      if (insErr) { console.error('slot request failed', insErr.message); await chat.say(channel, `@${user} erro a adicionar o pedido.`); return }
      await chat.say(channel, `@${user} ${pick.name} entrou na fila (#${w.length + 1}).`)
    } else if (cmd === 'fila') {
      const { data: w } = await sbd.from('slot_requests').select('slot_name,requested_by,status').in('status', ['playing', 'queued']).order('created_at')
      const rows = w ?? []
      const playing = rows.find((r) => r.status === 'playing')
      const next = rows.filter((r) => r.status === 'queued')
      if (!playing && next.length === 0) { await chat.say(channel, `@${user} a fila de slots está vazia. Pede com !slot nome da slot`); return }
      const line = next.slice(0, 5).map((r, i) => `${i + 1}. ${r.slot_name} (${r.requested_by})`).join(' | ')
      await chat.say(channel, `${playing ? `A jogar: ${playing.slot_name} | ` : ''}Fila (${next.length}): ${line || '-'}`.slice(0, 480))
    }
  })

  // ---- who may earn, and at what tier ----
  const subTier = new Map<string, number>() // twitch id -> 1..3
  const refreshSubs = async () => {
    if (!bcAuthId) return
    try {
      const subs = await api.asUser(bcAuthId, (c) => c.subscriptions.getSubscriptionsPaginated(broadcaster.id).getAll())
      subTier.clear()
      for (const x of subs) subTier.set(x.userId, Math.min(3, Math.max(1, Math.floor(Number(x.tier) / 1000) || 1)))
      console.log(`subs refreshed: ${subTier.size}`)
    } catch (e) { console.error('subs refresh failed (keeping previous list)', (e as Error).message) }
  }
  await refreshSubs()
  setInterval(refreshSubs, 5 * 60_000)

  const createdAt = new Map<string, number>() // account age never changes
  const followCache = new Map<string, { ok: boolean; at: number }>()
  let followWarned = false
  const isEligible = async (ids: string[]): Promise<Set<string>> => {
    const minDays = Number(await cfg('min_account_age_days', 7))
    const needFollow = (await cfg('require_follow', true)) === true
    const ok = new Set<string>()
    const unknown = ids.filter((id) => !createdAt.has(id))
    for (let i = 0; i < unknown.length; i += 100) {
      try { for (const u of await api.users.getUsersByIds(unknown.slice(i, i + 100))) createdAt.set(u.id, u.creationDate.getTime()) } catch (e) { console.error('users lookup failed', (e as Error).message) }
    }
    for (const id of ids) {
      const born = createdAt.get(id)
      if (born !== undefined && Date.now() - born < minDays * 86_400_000) continue // too young
      if (needFollow && id !== broadcaster.id) {
        const c = followCache.get(id)
        let follows = c && Date.now() - c.at < (c.ok ? 6 * 3600_000 : 10 * 60_000) ? c.ok : undefined
        if (follows === undefined) {
          try {
            const r = await api.asUser(botId, (x) => x.channels.getChannelFollowers(broadcaster.id, id))
            follows = r.data.length > 0
            followCache.set(id, { ok: follows, at: Date.now() })
          } catch (e) {
            if (!followWarned) { followWarned = true; console.error('follow check unavailable (bot token needs moderator:read:followers); allowing everyone', (e as Error).message) }
            follows = true
          }
        }
        if (!follows) continue
      }
      ok.add(id)
    }
    return ok
  }

  // ---- watchtime tick: every minute while live ----
  let ticking = false
  const session = new Map<string, { min: number; gone: number }>() // minutes watched in a row this stream
  setInterval(async () => {
    if (ticking) return
    ticking = true
    try {
      const stream = await api.streams.getStreamByUserName(CHANNEL)
      if (!stream) { session.clear(); lastMsg.clear(); pendingChat.clear(); return }
      const chatters = await getChatters()
      const eligible = await isEligible(chatters.map((c) => c.userId))
      // active = wrote in chat in the last N minutes (setting chat_active_minutes, 0 = off)
      const activeMs = Number(await cfg('chat_active_minutes', 20)) * 60_000
      const nowMs = Date.now()
      const present = new Set(chatters.map((c) => c.userName.toLowerCase()))
      for (const [n, v] of session) { if (!present.has(n)) { if (++v.gone > 5) session.delete(n) } }
      const rows = chatters.map((c) => {
        const n = c.userName.toLowerCase()
        const v = session.get(n) ?? { min: 0, gone: 0 }
        v.min += 1; v.gone = 0; session.set(n, v)
        const active = activeMs <= 0 || nowMs - (lastMsg.get(n) ?? 0) <= activeMs || c.userId === broadcaster.id
        return { username: c.userName, twitch_id: c.userId, sub_tier: subTier.get(c.userId) ?? 0, eligible: eligible.has(c.userId) && active, session_min: v.min }
      })
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await sb.rpc('watch_tick', { p_rows: rows.slice(i, i + 500) })
        if (error) console.error('watch_tick failed', error.message)
      }
      if (pendingChat.size) {
        const batch = [...pendingChat.entries()].map(([username, v]) => ({ username, twitch_id: v.id, n: v.n }))
        pendingChat.clear()
        for (let i = 0; i < batch.length; i += 500) {
          const { error } = await sb.rpc('chat_tick', { p_rows: batch.slice(i, i + 500) })
          if (error) console.error('chat_tick failed', error.message)
        }
      }
      console.log(`tick: ${rows.length} viewers, ${eligible.size} eligible, ${rows.filter((r) => r.eligible).length} paid, ${rows.filter((r) => r.sub_tier > 0).length} subs`)
    } catch (e) {
      console.error('tick error', e)
    } finally {
      ticking = false
    }
  }, 60_000)

  chat.onConnect(() => console.log(`connected to #${CHANNEL}`))
  chat.connect()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
