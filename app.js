import { createClient } from '@supabase/supabase-js'
import { icon as I, logo, texture, night } from './visual.js'

const mobile57=navigator.userAgent.includes('SanekAndroid/2')
const desktop57=navigator.userAgent.includes('SanekWindows/2')&&window.chrome?.webview
const demo = import.meta.env.DEV && import.meta.env.MODE === 'demo'
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const recovering = location.hash.includes('type=recovery')
const db = !demo && url && key ? createClient(url, key) : null
const $ = (s, root = document) => root.querySelector(s)
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s))
const app = $('#app'),
  modal = $('#modal'),
  toast = $('#toast')
const E = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const uid = () => crypto.randomUUID()
const actions = {}
const act = (op, id = '') => `data-do="${op}" data-id="${E(id)}"`
const btn = (op, ico, title, id = '', cls = '') =>
  `<button type="button" class="icon ${cls}" ${act(op, id)} title="${E(title)}" aria-label="${E(title)}">${I(ico)}</button>`
const row = (op, ico, label, id = '', cls = '') =>
  `<button type="button" class="choice ${cls}" ${act(op, id)}>${I(ico, 19)}<span>${E(label)}</span></button>`
const primary = (op, label, id = '') =>
  `<button type="button" class="primary" ${act(op, id)}>${E(label)}</button>`
const empty = (text) => `<p class="empty">${E(text)}</p>`
const icons = ['❤️', '👍', '🔥', '😂', '😮', '😢', '👏', '👎']
const onMobile = () => matchMedia('(max-width:760px)').matches
const savedTheme = localStorage.getItem('sanek-theme')
document.documentElement.dataset.theme = savedTheme === 'light' ? 'light' : 'dark'
texture()
let me,
  book,
  current = '',
  profiles = new Map(),
  rooms = [],
  messages = [],
  tab = 'all',
  filter = '',
  lastUpdate = '',
  seq = 0
let reply = null,
  edit = null,
  upload = null,
  sending = false,
  recording,
  requestId,
  more = false,
  later = false
let syncTimer,
  toastTimer,
  markTimer,
  network = true,
  first = true,
  searchTerm = '',
  forcedChat = null
const blobs = new Map(),
  drafts = new Map(),
  typingTimers = new Map()
const room = () => rooms.find((r) => r.id === current)
const P = (id) => profiles.get(id)
const name = (id) => P(id)?.display_name || 'Удалённый профиль'
const nick = (id) => (P(id)?.nick ? '@' + P(id).nick : name(id))
const title = (r) => r.title || name(r.peer)
const kind = (r) =>
  ({ global: 'Общий чат SANEK', public_group: 'Публичная группа', channel: 'Канал', saved: 'Ваши заметки' })[
    r.kind
  ] || (r.title ? 'Скрытая группа' : 'Личный чат')
const typeIcon = (r) =>
  ({ global: 'Globe2', public_group: 'Users', channel: 'Megaphone', saved: 'Bookmark' })[r.kind] ||
  (r.title ? 'LockKeyhole' : 'UserRound')
const canPin = (r) => r && (!r.title || r.creator === me)
const time = (d) => new Date(d).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()
const shortDate = (d) =>
  sameDay(d, Date.now()) ? time(d) : new Date(d).toLocaleDateString('ru', { day: 'numeric', month: 'short' })
const day = (d) =>
  sameDay(d, Date.now())
    ? 'Сегодня'
    : sameDay(d, Date.now() - 86400000)
      ? 'Вчера'
      : new Date(d).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })
const initials = (s) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join('')
    .toUpperCase()
const color = (s) => Array.from(s || '?').reduce((n, c) => n + c.charCodeAt(0), 0) % 8
const safePhoto = (src) => /^data:image\/webp;base64,[\w+/]+=*$/.test(src || '')
function avatar(id, label = name(id), ico = '') {
  const picture = P(id)?.avatar
  return `<span class="ava tone${color(label)}">${safePhoto(picture) ? `<img src="${picture}" alt="">` : ico ? I(ico, 23) : E(initials(label))}</span>`
}
const badge = (r) => (r.title ? avatar(r.id, r.title, typeIcon(r)) : avatar(r.peer))
const person = (id) =>
  `<button class="user" ${act('profile', id)}>${avatar(id)}<span class="grow"><b>${E(name(id))}</b><small>${E(nick(id))}</small></span></button>`
function info(msg) {
  ;(modal.open ? modal : document.body).append(toast)
  toast.hidden = false
  toast.textContent = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.hidden = true), 4200)
}
function message(e) {
  const s = String(e?.message || e)
  if (/Failed to fetch|NetworkError|Load failed/.test(s))
    return 'Нет связи с сервером. Проверьте подключение.'
  if (/Invalid login/.test(s)) return 'Неверная почта или пароль'
  if (/not confirmed/.test(s)) return 'Подтвердите адрес по ссылке из письма'
  if (/already registered/i.test(s)) return 'Проверьте почту или воспользуйтесь восстановлением пароля.'
  if (/rate limit/.test(s)) return 'Слишком много попыток. Попробуйте позже.'
  if (/duplicate key/.test(s)) return 'Этот ник уже занят'
  if (/could not find the function|schema cache/i.test(s))
    return 'База ещё не обновлена. Владельцу нужно выполнить v3.sql в Supabase.'
  if (demo || /^[А-ЯЁ]/.test(s)) return s.slice(0, 180)
  return 'Не удалось выполнить действие. Повторите попытку.'
}
function fail(e) {
  if (e?.name !== 'AbortError') info(message(e))
}
window.addEventListener('unhandledrejection', (e) => {
  e.preventDefault()
  fail(e.reason)
})
async function data(req) {
  const { error, data } = await req
  if (error) throw error
  return data
}
async function rpc(fn, args = {}) {
  if (!demo) return data(db.rpc(fn, args))
  const res = await fetch('/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ who: me, fn, args }),
  })
  const { data: result, error } = await res.json()
  if (error) throw Error(error)
  return result
}
const command = (op, opt = {}) => rpc('chat_action', { op, ...opt })
async function people(ids) {
  const pending = [...new Set(ids.filter((id) => id && !P(id)))]
  while (pending.length)
    for (const p of await rpc('directory_v3', { ids: pending.splice(0, 60) })) profiles.set(p.id, p)
}
const cache = (users) => users.forEach((p) => profiles.set(p.id, p))
function popup(label, content, cls = '') {
  document.body.append(toast)
  modal.className = cls
  modal.innerHTML = `<header><h2 class="grow">${E(label)}</h2>${btn('close', 'X', 'Закрыть')}</header><div class="sheet">${content}</div>`
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
actions.close = () => modal.close()
modal.addEventListener('close', () => {
  if (!modal.open) modal.replaceChildren()
  document.body.append(toast)
})
modal.addEventListener('click', (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close()
  }
})
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-do]')
  if (!el || el.disabled || el.dataset.busy) return
  const fn = actions[el.dataset.do]
  if (!fn) return
  el.dataset.busy = '1'
  try {
    await fn(el.dataset.id, el, e)
  } catch (err) {
    fail(err)
  } finally {
    delete el.dataset.busy
  }
})
function busy(form, on) {
  for (const el of form.elements) el.disabled = on
  form.classList.toggle('busy', on)
}
function auth(mode = 'login') {
  const details = {
    login: ['С возвращением', 'Войдите, чтобы продолжить общение', 'Войти'],
    signup: ['Регистрация', 'Укажите почту и придумайте пароль', 'Создать аккаунт'],
    forgot: ['Забыли пароль?', 'Отправим ссылку для восстановления', 'Получить ссылку'],
    recovery: ['Новый пароль', 'Используйте не менее восьми символов', 'Обновить пароль'],
    profile: ['Как вас зовут?', 'По нику вас смогут найти в SANEK', 'Начать общение'],
  }[mode]
  const field = (ico, id, label, type, attr) =>
    `<label class="field">${label}<span>${I(ico, 19)}<input name="${id}" type="${type}" required ${attr}>${type === 'password' ? btn('reveal', 'Eye', 'Показать пароль') : ''}</span></label>`
  app.innerHTML = `<div class="gate"><div class="welcome"><div class="land">${night()}${logo}<div class="slogan">Оставайтесь<br>на связи<span>.</span></div></div>
 <form id="auth" class="stack"><div class="miniBrand">${logo}</div>
 <div><h1>${details[0]}</h1><p>${details[1]}</p></div>
 ${mode === 'profile' ? field('UserRound', 'label', 'Имя', 'text', 'autocomplete="name" maxlength="40" placeholder="Ваше имя"') + field('AtSign', 'nick', 'Ник', 'text', 'pattern="[a-z0-9_]{3,24}" title="От 3 до 24 символов: a-z, 0-9, _" placeholder="ваш_ник латиницей"') : (mode !== 'recovery' ? field('Mail', 'email', 'Электронная почта', 'email', 'autocomplete="email" placeholder="name@example.com"') : '') + (mode !== 'forgot' ? field('KeyRound', 'password', 'Пароль', 'password', 'minlength="8" placeholder="От 8 символов" autocomplete="' + (mode === 'login' ? 'current' : 'new') + '-password"') : '')}
 ${mode === 'login' ? '<button type="button" class="link forgot" data-do="auth" data-id="forgot">Забыли пароль?</button>' : ''}
 <div id="authMsg" hidden role="alert"></div>
 <button class="primary">${details[2]} ${I('ArrowRight', 19)}</button>
 ${mode === 'profile' || mode === 'recovery' ? '<button type="button" class="link" data-do="logout">Выйти</button>' : `<div class="switch">${mode === 'login' ? 'Нет аккаунта? ' : ''}<button type="button" class="link" ${act('auth', mode === 'login' ? 'signup' : 'login')}>${mode === 'login' ? 'Зарегистрироваться' : 'Вернуться ко входу'}</button></div>`}
 </form></div></div>`
  $('#auth').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.target,
      field = Object.fromEntries(new FormData(form)),
      out = $('#authMsg')
    busy(form, true)
    out.hidden = true
    const redirectTo = location.origin + location.pathname
    try {
      if (mode === 'profile') {
        if (!field.label.trim()) throw Error('Введите имя')
        await data(db.from('profiles').insert({ id: me, display_name: field.label.trim(), nick: field.nick }))
      } else if (mode === 'recovery') {
        await data(db.auth.updateUser({ password: field.password }))
      } else if (mode === 'forgot') {
        await data(db.auth.resetPasswordForEmail(field.email, { redirectTo }))
        out.hidden = false
        out.textContent = 'Проверьте почту. Письмо может попасть в спам.'
        return
      } else {
        const result = await data(
          db.auth[mode === 'signup' ? 'signUp' : 'signInWithPassword']({
            ...field,
            options: { emailRedirectTo: redirectTo },
          }),
        )
        if (!result.session) {
          out.hidden = false
          out.textContent = 'Подтвердите регистрацию по ссылке в письме.'
          return
        }
      }
      location.replace(redirectTo)
    } catch (err) {
      out.hidden = false
      out.textContent = message(err)
    } finally {
      busy(form, false)
    }
  }
}
actions.auth = auth
actions.reveal = (_, b) => {
  const p = b.previousElementSibling
  p.type = p.type === 'password' ? 'text' : 'password'
  b.innerHTML = I(p.type === 'password' ? 'Eye' : 'EyeOff', 19)
  b.title = b.ariaLabel = p.type === 'password' ? 'Показать пароль' : 'Скрыть пароль'
}
let signingOut = false
function endLocalSession() {window.sanek57=null;
  signingOut = true
  clearTimeout(markTimer)
  clearTimeout(syncTimer)
  seq++
  if (recording) stopRecording(false)
  drafts.clear()
  for (const ref of blobs.values()) URL.revokeObjectURL(ref)
  blobs.clear()
  profiles.clear()
  rooms = []
  messages = []
  modal.close()
  app.replaceChildren()
  try {
    sessionStorage.removeItem('sanek-invite')
    sessionStorage.removeItem('drafts-' + me)
  } catch {}
  location.replace(location.pathname)
}
actions.logout = async () => {if(mobile57&&!demo){await rpc('bind57',{remove_device:true}).catch(()=>{});window.sanek57=null}
  if (!demo && navigator.serviceWorker) {
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription()
      if (sub) {
        await sub.unsubscribe()
        await rpc('push5', { sub: sub.toJSON(), enabled: false })
      }
    } catch {}
  }
  if (!demo) await data(db.auth.signOut({ scope: 'local' }))
  if (!signingOut) endLocalSession()
}
window.addEventListener('pageshow', (e) => {
  if (!demo && e.persisted) location.reload()
})
actions.retry = () => location.reload()
function bootError(text) {
  app.innerHTML = `<div class="gate"><div class="setup stack">${logo}<h2>Не удалось открыть чаты</h2><p>${E(text)}</p>${primary('retry', 'Обновить страницу')}${db ? row('logout', 'LogOut', 'Выйти из аккаунта') : ''}</div></div>`
}
async function start() {
  const invite = new URL(location.href).searchParams.get('chat')
  if (invite && /^[a-f0-9-]{36}$/.test(invite)) sessionStorage.setItem('sanek-invite', invite)
  if (demo)
    me =
      '00000000-0000-4000-8000-00000000000' +
      (Number(new URLSearchParams(location.search).get('as')) === 2 ? 2 : 1)
  else {
    if (!db) return bootError(__CONFIG_ERROR__)
    const { session } = await data(db.auth.getSession())
    if (!session) return auth()
    me = session.user.id
    if (recovering) return auth('recovery')
    db.auth.onAuthStateChange((event, next) => {
      if (!signingOut && (event === 'SIGNED_OUT' || (next?.user?.id && next.user.id !== me)))
        endLocalSession()
    })
  }
  const own = await rpc('person_card', { target: me })
  if (!own) return auth('profile')
  profiles.set(me, own)
  if (!(await gate5())) return
  await init4()
  if(mobile57&&!demo){
   const bind=()=>rpc('bind57').then(device=>{window.sanek57={device,key}}).catch(()=>{window.sanek57=null})
   bind();setInterval(bind,3600000)
  }
  if(desktop57)window.wake57=()=>{poll5();if(!inFlight)schedule()}
  document.addEventListener('pointerdown',unlock52)
 document.addEventListener('keydown',unlock52)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll5()})
 window.addEventListener('online',poll5)
 update55();setInterval(update55,15000);document.addEventListener('visibilitychange',update55);beat52();setInterval(beat52,15000);document.addEventListener('visibilitychange',beat52);poll5();setInterval(poll5,2500)
  book = await rpc('notebook')
  shell()
  await refresh(true)
  await followLink()
  const token = sessionStorage.getItem('invite4')
  if (token) {
    sessionStorage.removeItem('invite4')
    const u = new URL(location.href)
    u.searchParams.delete('invite')
    history.replaceState(null, '', u.href)
    actions.invite4(token)
  }
  if (!demo) {
    db.channel('sanek-v3')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activity' }, (e) => {
        if (e.new?.person !== me) schedule()
      })
      .subscribe((s) => {
        if (s === 'SUBSCRIBED') schedule()
      })
  }
  setInterval(
    () => {
      if (!document.hidden && !inFlight) schedule()
    },
    demo ? 2500 : 19000,
  )
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      schedule()
      mark()
    }
  })
  window.addEventListener('focus', () => mark())
  window.addEventListener('online', () => schedule())
  window.addEventListener('offline', () => connection(false))
}

async function hydrate(batch) {
  const missing = []
  const old = new Map(messages.filter((m) => m.photo).map((m) => [m.id, m.photo]))
  for (const m of batch)
    if (m.has_photo) {
      if (old.has(m.id)) m.photo = old.get(m.id)
      else missing.push(m)
    }
  await Promise.all([
    people(batch.flatMap((m) => [m.sender, m.quote_author])),
    (async () => {
      while (missing.length) {
        const subset = missing.splice(0, 16)
        const images = await rpc('photos', { ids: subset.map((m) => m.id) })
        for (const m of subset) m.photo = images[m.id]
      }
    })(),
  ])
}
function shell() {
  app.innerHTML = `<aside>
 <header>${logo}<span class="grow"></span>${btn('history55','Phone','История звонков')}${btn('stories4', 'Globe2', 'Истории')}${btn('folders4', 'Bookmark', 'Папки')}${btn('create', 'SquarePen', 'Новый чат', '', 'accent')}</header>
 <label class="find">${I('Search', 19)}<input id="filter" type="search" autocomplete="off" placeholder="Поиск чатов" aria-label="Поиск чатов"></label>
 <div id="tabs"></div><nav></nav>
 <footer></footer></aside>
 <section class="thread"><header id="head"></header>
 <div id="pin"></div>
 <div id="scroll"><div id="history"></div></div>
 ${btn('bottom', 'ArrowDown', 'К последним сообщениям', '', 'down')}
 <div id="writing"><div id="buffer"></div><form id="composer">
 <input hidden id="upload" type="file">
 ${btn('attach', 'Paperclip', 'Прикрепить файл или фото')}
 <textarea rows="1" id="input" placeholder="Сообщение" maxlength="4000" aria-label="Сообщение"></textarea>
 ${btn('emoji', 'Smile', 'Эмодзи')}
 <button id="submit" class="icon accent" title="Записать голосовое" aria-label="Записать голосовое">${I('Mic')}</button>
 </form></div><div id="locked" hidden></div></section>`
  try {
    for (const [id, draft] of JSON.parse(sessionStorage.getItem('drafts-' + me) || '[]'))
      drafts.set(id, draft)
  } catch {}
  window.addEventListener('pagehide', () => {
    if (!signingOut)
      sessionStorage.setItem('drafts-' + me, JSON.stringify([...drafts].filter((x) => x[1]).slice(-60)))
  })
  account()
  $('#filter').oninput = (e) => {
    filter = e.target.value.trim().toLowerCase()
    renderList()
  }
  window.addEventListener('resize', () => {
    if (current) {
      app.classList.add('opened')
      sizeInput()
    }
  })
  $('#scroll').onscroll = () => {
    updateDown()
    mark()
  }
  bindInput()
  window.addEventListener('keydown', (e) => {
    if (modal.open) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      $('#filter').focus()
    }
    if (e.key === 'Escape') {
      if (edit || reply || upload || recording) actions.cancel()
      else if (current) select('')
    }
  })
}
function account() {
  $('footer').innerHTML =
    `<button class="user grow" ${act('profile', me)}>${avatar(me)}<span class="grow"><b>${E(name(me))}</b><small id="status">${demo ? 'Локальная демоверсия' : E(nick(me))}</small></span></button>${btn('saved', 'Bookmark', 'Избранное')}${btn('settings', 'Settings2', 'Настройки')}`
}
function connection(ok) {
  if (network === ok) return
  network = ok
  account()
  if (!ok) $('#status').textContent = 'Нет связи · повторяем…'
}
const tabs = { all: 'Все', personal: 'Личные', groups: 'Группы', channels: 'Каналы', unread: 'Новые' }
function matchesTab(r) {
  return (
    tab === 'all' ||
    (tab === 'personal' && (!r.title || r.kind === 'saved')) ||
    (tab === 'groups' && ['global', 'public_group', 'chat'].includes(r.kind) && r.title) ||
    (tab === 'channels' && r.kind === 'channel') ||
    (tab === 'unread' && r.unread)
  )
}
const isTyping = (r) => new Date(r.typing_until).getTime() > Date.now()
const typing = () => '<em class="typing">печатает<span>•••</span></em>'
function renderList() {
  const unread = rooms.reduce((sum, r) => sum + (!r.muted ? r.unread : 0), 0)
  if(!call5?.ring) document.title = (unread ? '(' + unread + ') ' : '') + 'SANEK · Сообщения'
  $('#tabs').innerHTML = Object.entries(tabs)
    .map(
      ([id, t]) =>
        `<button class="${tab === id ? 'active' : ''}" ${act('tab', id)}>${folder4 && id === 'all' ? E(folder4) + ' ×' : t}</button>`,
    )
    .join('')
  const folderRooms4 = folder4
    ? new Set(
        local4('folders')
          .filter((x) => x[1] === folder4)
          .map((x) => x[0]),
      )
    : null
  const result = rooms.filter(
    (r) =>
      (!folderRooms4 || folderRooms4.has(r.id)) &&
      matchesTab(r) &&
      [title(r), r.peer ? nick(r.peer) : ''].some((x) => x.toLowerCase().includes(filter)),
  )
  const html =
    result
      .map((r) => {
        const draft = drafts.get(r.id)
        const prefix =
          r.sender === me ? 'Вы: ' : r.title && r.sender ? name(r.sender).split(' ')[0] + ': ' : ''
        const preview = isTyping(r)
          ? typing()
          : draft && current !== r.id
            ? '<em>Черновик: </em>' + E(draft)
            : r.snippet
              ? E(prefix + preview4(r.snippet))
              : E(kind(r))
        return `<button class="conversation ${current === r.id ? 'active' : ''}" ${act('select', r.id)}>
 ${r.peer?`<span class="contact55">${badge(r)}${online55.has(r.peer)?'<i aria-label="В сети" title="В сети"></i>':''}</span>`:badge(r)}<span class="grow"><span class="line"><b class="grow">${E(title(r))}</b>${r.muted ? I('BellOff', 14) : ''}<time>${r.sent ? shortDate(r.sent) : ''}</time></span>
 <span class="line"><span class="grow excerpt">${preview}</span>${r.unread ? `<span class="count ${r.muted ? 'muted' : ''}">${r.unread > 99 ? '99+' : r.unread}</span>` : r.pinned || r.kind === 'global' ? I('Pin', 15) : ''}</span>
 </span></button>`
      })
      .join('') || empty(tab === 'unread' ? 'Все сообщения прочитаны' : 'Здесь пока нет чатов')
  const extra =
    filter || (!result.length && tab !== 'unread') ? row('create', 'Search', 'Найти людей и сообщества') : ''
  const nav = $('nav')
  if (nav.last !== html + extra) {
    nav.innerHTML = nav.last = html + extra
  }
}
actions.tab = (id) => {
  folder4 = ''
  tab = id
  renderList()
}
actions.saved = () => select(book)
function renderHead() {
  const r = room(),
    head = $('#head'),
    pin = $('#pin')
  if (!r) {
    head.innerHTML = ''
    pin.innerHTML = ''
    $('#writing').hidden = true
    $('#locked').hidden = true
    $('#history').innerHTML =
      `<div class="blank">${I('MessagesSquare', 36)}<b>Выберите чат</b><span>или начните новую беседу</span>${primary('create', 'Новый чат')}</div>`
    return
  }
  const sub = r.peer
    ? nick(r.peer)
    : r.kind === 'global'
      ? 'Для всех пользователей'
      : r.kind === 'saved'
        ? 'Видно только вам'
        : kind(r) + ' · ' + r.amount
  head.innerHTML = `${btn('back', 'ChevronLeft', 'Назад', '', 'back')}<button class="user grow" ${act('info', r.id)}>${badge(r)}<span class="grow"><b>${E(title(r))}</b><small>${isTyping(r) ? typing() : (r.peer&&status52(r.peer))||E(sub)}</small></span></button>${r.peer&&r.writable?btn('call5','Phone','Аудиозвонок','audio','dial54')+btn('call5','Video','Видеозвонок','video','dial54'):btn('lookup','Search','Поиск сообщений')}${btn('roomMenu', 'EllipsisVertical', 'Меню чата')}`
  pin.innerHTML = r.pin_text
    ? `<button class="pinned" ${act('jump', r.pinned_id)}>${I('Pin', 18)}<span class="grow"><em>Закреплённое сообщение</em><small>${E(preview4(r.pin_text))}</small></span>${I('ChevronDown', 17)}</button>`
    : ''
  $('#writing').hidden = !r.writable
  if (r.writable) sizeInput()
  $('#locked').hidden = r.writable
  $('#locked').textContent =
    r.kind === 'channel' ? 'Только автор канала может публиковать сообщения' : 'Отправка сообщений ограничена'
}
function schedule() {
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => refresh().catch(() => connection(false)), 230)
}
let inFlight = false,
  queued = false
let nextHandlesCheck = 0
async function syncHandles(list) {
  if (Date.now() < nextHandlesCheck) return
  nextHandlesCheck = Date.now() + (demo ? 2000 : 15000)
  const ids = [...new Set([me, ...list.map((r) => r.peer), ...messages.map((m) => m.sender)].filter(Boolean))]
  const seen = new Map(ids.map((id) => [id, P(id)?.nick]))
  let changed = false
  while (ids.length) {
    const handles = await rpc('current_handles', { ids: ids.splice(0, 200) })
    for (const [id, value] of Object.entries(handles)) {
      const entry = P(id)
      if (entry && entry.nick === seen.get(id) && entry.nick !== value) {
        entry.nick = value
        if (id === me) account()
        changed = true
      }
    }
  }
  if (changed && current) paint()
}
async function refresh(force = false) {
  if (inFlight && !force) {
    queued = true
    return
  }
  const run = ++seq
  inFlight = true
  try {
    const list = await rpc('inbox')
    if (run !== seq) return
    if (forcedChat && !list.some((r) => r.id === forcedChat.id)) list.splice(1, 0, forcedChat)
    else if (forcedChat) forcedChat = null
    await people(list.flatMap((r) => [r.sender, r.peer]))
    if (run !== seq) return
    if (!first)
      await syncHandles(list).catch(() => {
        nextHandlesCheck = Date.now() + 15000
      })
    if (run !== seq) return
    const prev = current
    if (first) {
      first = false
      if (!onMobile()) resetChat(list.find((r) => r.kind === 'global')?.id || book)
    } else if (current && !list.some((r) => r.id === current)) {
      resetChat('')
    }
    notifyChats(list)
    rooms = list
    connection(true)
    for (const r of rooms) {
      if (isTyping(r)) {
        clearTimeout(typingTimers.get(r.id))
        typingTimers.set(
          r.id,
          setTimeout(
            () => {
              renderList()
              renderHead()
            },
            new Date(r.typing_until) - Date.now() + 25,
          ),
        )
      }
    }
    renderList()
    renderHead()
    const r = room()
    if (!r) return
    const version = [r.id, r.updated_at, r.receipt].join('/')
    if (force || prev !== current || version !== lastUpdate) {
      if (later && !force && messages.length) {
        const pivot = messages[Math.floor(messages.length / 2)].id
        const around = await rpc('timeline', { dest: r.id, focus: pivot })
        await hydrate(around)
        if (run !== seq || r.id !== current) return
        messages = around
        more = around.filter((m) => m.id <= pivot).length === 36
        later = r.latest !== around.at(-1)?.id
        lastUpdate = version
        paint()
      } else if (!later || force) {
        const batch = await rpc('timeline', { dest: r.id })
        await hydrate(batch)
        if (run !== seq || r.id !== current) return
        const follow = force || nearBottom() || !messages.length
        const old = messages,
          begin = batch[0]?.id
        const older =
          begin && batch.length === 36 && old.some((m) => m.id === begin)
            ? old.filter((m) => m.id < begin)
            : []
        messages = [...older, ...batch]
        more = batch.length === 36 && (!older.length || more)
        later = false
        lastUpdate = version
        paint(follow)
      } else updateDown()
    }
    mark()
  } finally {
    if (run === seq) {
      inFlight = false
      if (queued) {
        queued = false
        schedule()
      }
    }
  }
}
function resetChat(id) {
  stopRecording(false)
  if (current && !edit) drafts.set(current, $('#input').value)
  if (forcedChat?.id !== id) forcedChat = null
  current = id
  topic5 = ''
  wallpaper5(id)
  messages = []
  reply = edit = upload = requestId = null
  more = later = false
  lastUpdate = ''
  app.classList.toggle('opened', !!id)
  $('#input').value = drafts.get(id) || ''
  $('#history').innerHTML = ''
  for (const v of blobs.values()) URL.revokeObjectURL(v)
  blobs.clear()
  buffer()
  sizeInput()
  updateDown()
}
async function select(id) {
 const peer=rooms.find(x=>x.id===id)?.peer||forcedChat?.peer;if(peer)check52(peer)
  modal.close()
  if (id !== current) resetChat(id)
  else if (id) app.classList.add('opened')
  renderList()
  renderHead()
  await refresh(true)
  if (id && !onMobile() && room()?.writable) $('#input').focus()
}
actions.select = select
actions.back = () => select('')
const nearBottom = () => {
  const el = $('#scroll')
  return el.scrollHeight - el.scrollTop - el.clientHeight < 80
}
function updateDown() {
  $('.down').hidden = !current || (!later && nearBottom())
}
function mark() {
  const r = room(),
    end = messages.at(-1)?.id
  if (
    !r ||
    !r.unread ||
    !end ||
    later ||
    document.hidden ||
    !document.hasFocus() ||
    !nearBottom() ||
    modal.open
  )
    return
  clearTimeout(markTimer)
  markTimer = setTimeout(async () => {
    if (r.id !== current || !nearBottom() || document.hidden || modal.open || later) return
    await rpc('pulse', { dest: r.id, last_seen: end })
    if (room()?.latest === end) {
      room().unread = 0
      room().seen = end
      renderList()
    }
  }, 350)
}
// Parse the exact destination, then show its canonical host before leaving SANEK.
function webAddress(text) {
  if (
    !/^https?:\/\//i.test(text) ||
    /[\u0000-\u0020\\\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(text)
  )
    return null
  try {
    const u = new URL(text)
    if (!u.hostname || u.username || u.password || !['https:', 'http:'].includes(u.protocol)) return null
    return u
  } catch {
    return null
  }
}
actions.openLink = (value) => {
  const u = webAddress(value)
  if (!u) return info('Не удалось проверить адрес')
  if (u.origin === location.origin && u.pathname === location.pathname) {
    if (u.searchParams.has('invite')) return actions.invite4(u.searchParams.get('invite'))
    if (u.searchParams.has('chat')) {
      const id = u.searchParams.get('chat')
      if (rooms.some((x) => x.id === id)) return select(id)
      sessionStorage.setItem('sanek-invite', id)
      return followLink()
    }
  }
  const weak = u.protocol !== 'https:'
  popup(
    'Переход по ссылке',
    `<p>Вы покидаете SANEK. Проверьте адрес сайта.</p>
     <p><b dir="ltr">${E(u.host)}</b></p>
     ${weak ? '<p class="danger">Соединение без HTTPS. Не вводите личные данные.</p>' : ''}
     <p class="about" dir="ltr">${E(u.href)}</p>
     <a class="choice" href="${E(u.href)}" target="_blank" rel="noopener noreferrer nofollow">${I('Link')} Открыть сайт</a>
     ${primary('close', 'Отмена')}`,
  )
}
function safeFileName(raw) {
  // Retain a simple name on all platforms. Other formats are saved for manual review.
  const text =
    String(raw || 'file')
      .normalize('NFKC')
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>:"/\\|?*]/gu, '_')
      .trim()
      .replace(/^\.+|[. ]+$/g, '')
      .slice(0, 140) || 'file'
  const name = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(text) ? '_' + text : text
  return /\.(txt|pdf|png|jpe?g|gif|webp|bmp|mp[34]|mov|m4a|ogg|wav|webm|flac|docx|xlsx|pptx|odt|ods|zip|7z|download)$/i.test(
    name,
  )
    ? name
    : name + '.download'
}
function rich(text) {
  return String(text)
    .split(/(\|\|[^\n]+?\|\||https?:\/\/[^\s<>"'«»]+|@[a-z0-9_]{3,24})/gi)
    .map((s, i) => {
      if (i % 2 === 0) return fmt4(s)
      if (s.startsWith('||'))
        return '<button class="fog4" ' + act('reveal4') + '>' + E(s.slice(2, -2)) + '</button>'
      if (s.startsWith('@')) return `<button class="mention" ${act('mention', s.slice(1))}>${E(s)}</button>`
      const address = webAddress(s)
      if (!address) return E(s)
      return `<button dir="ltr" class="mention outbound" ${act('openLink', address.href)}>${E(address.href)}</button>`
    })
    .join('')
}
const fileSize = (n) => (n > 1048575 ? (n / 1048576).toFixed(1) + ' МБ' : Math.ceil(n / 1024) + ' КБ')
function attachment(m) {
  if (!m.filename) return ''
  if (m.format?.startsWith('video/'))
    return blobs.has(m.id)
      ? '<video class="circle4" playsinline controls src="' + blobs.get(m.id) + '"></video>'
      : R4('getFile', 'Видеокружок · ' + fileSize(m.bytes), m.id, 'Download')
  if (m.format !== 'file' && blobs.has(m.id))
    return `<audio controls preload="metadata" src="${blobs.get(m.id)}"></audio>`
  return `<button class="file" ${act('getFile', m.id)}>${I(m.format === 'file' ? 'FileText' : 'AudioLines', 27)}<span class="grow"><b>${m.format === 'file' ? E(safeFileName(m.filename)) : 'Голосовое сообщение'}</b><small>${fileSize(m.bytes)}</small></span>${I('Download', 18)}</button>`
}
const findMsg = (id) => messages.find((x) => x.id === Number(id))
function bubble(m, prev, r) {
  const mine = m.sender === me,
    group = r.title && r.kind !== 'saved',
    show = group && !mine
  const grouped =
    prev &&
    prev.sender === m.sender &&
    new Date(m.sent) - new Date(prev.sent) < 240000 &&
    sameDay(prev.sent, m.sent)
  const checks = mine && r.peer ? I(r.receipt >= m.id ? 'CheckCheck' : 'Check', 16) : ''
  const author =
    show && !grouped
      ? `<button class="by hue${color(name(m.sender))}" ${act('profile', m.sender)}>${E(name(m.sender))} <small>${E(nick(m.sender))}${mark4(m.sender)}${badge5(m.sender)}</small></button>`
      : ''
  const quote = m.parent
    ? `<button class="quote" ${act('jump', m.parent)} ${m.quote ? '' : 'disabled'}><b>${m.quote ? E(name(m.quote_author)) : 'Сообщение недоступно'}</b><small>${E(preview4(m.quote))}</small></button>`
    : ''
  const img = safePhoto(m.photo)
    ? `<button class="shot ${m.body.startsWith('||📷||') ? 'fog4' : m.body === '🎨' ? 'sticker4' : ''}" ${act('photo', m.id)}><img alt="Фото" src="${m.photo}"></button>`
    : ''
  const text =
    (img && m.body === '📷') || (m.filename && (m.body === m.filename || m.body === 'Голосовое сообщение'))
      ? ''
      : (m.vanish ? '⏳ ' : '') +
        (/^S4[.][a-zA-Z0-9+/]{16}[.][a-zA-Z0-9+/]+=*$/.test(m.body) && r.peer
          ? R4('secret4', 'Прочитать с ключом', m.id, 'LockKeyhole')
          : rich(m.body.replace(/^\|\|📷\|\| /, '')))
  const reacts = (m.reactions || [])
    .map(
      (x) =>
        `<button class="reaction ${x.mine ? 'on' : ''}" ${act('react', m.id + ':' + x.emoji)}>${E(x.emoji)} ${x.n}</button>`,
    )
    .join('')
  return `<div class="msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}" data-mid="${m.id}">
 ${show ? `<div class="avSlot">${grouped ? '' : `<button ${act('profile', m.sender)}>${avatar(m.sender)}</button>`}</div>` : ''}
 <article>${m.official5 ? '<strong>📢 ' + E(title(r)) + '</strong>' : ''}${author}${m.copied ? '<small class="fwd">' + I('Forward', 14) + ' Переслано</small>' : ''}${quote}${img}${attachment(m)}<div class="body">${m.call55?callLabel55(m):text}${poll(m)}<time title="${E(new Date(m.sent).toLocaleString('ru'))}">${m.edited ? 'изм. ' : ''}${time(m.sent)} ${checks}</time></div>${reacts ? '<div class="reactions">' + reacts + '</div>' : ''}</article>
 <div class="tools">${btn('msgMenu', 'Ellipsis', 'Действия', m.id)}${r.writable ? btn('reply', 'Reply', 'Ответить', m.id, 'quick') : ''}</div></div>`
}
function paint(follow = false) {
  const r = room()
  if (!r) return
  const log = $('#history'),
    scroll = $('#scroll')
  const anchor = $$('.msg', log).find(
    (el) => el.getBoundingClientRect().bottom >= scroll.getBoundingClientRect().top,
  )
  const offset = anchor?.getBoundingClientRect().top
  const playing = $$('audio,video', log).map((a) => [a.src, a.currentTime, !a.paused])
  let html = more ? `<button class="pager" ${act('older')}>Показать предыдущие</button>` : ''
  if (topic5) html += R4('topic5', '#' + topic5 + ' · Показать все темы', '', 'X')
  let hasSep = false
  messages.forEach((m, i) => {
    if (topic5 && !m.body.startsWith('#' + topic5 + ' ')) return
    const prev = topic5 ? null : messages[i - 1]
    if (!prev || !sameDay(prev.sent, m.sent)) html += `<div class="day">${day(m.sent)}</div>`
    if (!hasSep && r.unread && m.id > r.seen && m.sender !== me) {
      html += '<div class="divider">Новые сообщения</div>'
      hasSep = true
    }
    html += bubble(m, prev, r)
  })
  if (later) html += `<button class="pager" ${act('newer')}>Показать следующие</button>`
  log.innerHTML =
    html ||
    `<div class="blank">${badge(r)}<b>${E(title(r))}</b><span>${r.kind === 'saved' ? 'Отправляйте сюда заметки и важные сообщения' : r.writable ? 'Напишите первое сообщение' : 'Публикаций пока нет'}</span></div>`
  for (const el of $$('[data-percent]', log)) el.style.setProperty('--pct', Number(el.dataset.percent) + '%')
  for (const a of $$('audio,video', log)) {
    const prev = playing.find((p) => p[0] === a.src)
    if (prev) {
      a.currentTime = prev[1]
      if (prev[2]) a.play().catch(() => {})
    }
  }
  if (follow) scroll.scrollTop = scroll.scrollHeight
  else if (anchor) {
    const next = $('[data-mid="' + anchor.dataset.mid + '"]')
    if (next) scroll.scrollTop += next.getBoundingClientRect().top - offset
  }
  updateDown()
  mark()
}
async function page(direction) {
  const dest = current,
    edge = direction === 'older' ? messages[0] : messages.at(-1)
  if (!edge) return
  const batch = await rpc('timeline', { dest, [direction]: edge.id })
  await hydrate(batch)
  if (dest !== current) return
  const add = batch.filter((m) => !findMsg(m.id))
  if (direction === 'older') {
    messages.unshift(...add)
    more = batch.length === 36
  } else {
    messages.push(...add)
    later = batch.length === 36 && room().latest !== messages.at(-1)?.id
  }
  paint()
}
actions.older = () => page('older')
actions.newer = () => page('newer')
actions.bottom = async () => {
  if (later) await refresh(true)
  $('#scroll').scrollTop = $('#scroll').scrollHeight
  mark()
}
actions.jump = async (id) => {
  const dest = current
  if (!findMsg(id)) {
    const batch = await rpc('timeline', { dest, focus: Number(id) })
    await hydrate(batch)
    if (dest !== current) return
    if (!batch.some((m) => m.id === Number(id))) return info('Этого сообщения уже нет')
    messages = batch
    more = batch.filter((m) => m.id <= Number(id)).length === 36
    later = room().latest !== batch.at(-1)?.id
    paint()
  }
  modal.close()
  const el = $('[data-mid="' + Number(id) + '"]')
  el?.scrollIntoView({ block: 'center' })
  el?.animate([{ background: 'var(--select)' }, { background: 'transparent' }], { duration: 1600 })
}

let lastTyping = 0,
  voiceSeq = 0
const input = () => $('#input')
function sizeInput() {
  const el = input()
  el.style.height = 'auto'
  el.style.height = Math.min(152, Math.max(onMobile() ? 40 : 42, el.scrollHeight)) + 'px'
  const send = upload || edit || el.value.trim()
  const b = $('#submit')
  b.innerHTML = I(recording ? 'StopCircle' : send ? (edit ? 'Check' : 'SendHorizontal') : 'Mic')
  b.classList.toggle('record', !!recording)
  b.title = b.ariaLabel = recording ? 'Остановить запись' : send ? 'Отправить' : 'Записать голосовое'
}
function buffer() {
  const label = edit ? 'Изменить сообщение' : reply ? 'Ответ для ' + name(reply.sender) : ''
  $('#buffer').innerHTML =
    `${edit || reply ? `<div class="tray">${I(edit ? 'Pencil' : 'Reply', 18)}<span class="grow"><em>${E(label)}</em><small>${E((edit || reply).body)}</small></span>${btn('cancel', 'X', 'Отменить')}</div>` : ''}
 ${upload || recording ? `<div class="tray">${upload?.image ? `<img src="${upload.image}" alt="">` : I(recording ? 'Mic' : 'Paperclip', 18)}<b class="grow" id="fileName">${E(upload?.label || 'Идёт запись…')}</b>${btn('dropFile', 'X', 'Убрать вложение')}</div>` : ''}`.trim()
  sizeInput()
}
actions.dropFile = () => {
  stopRecording(false)
  upload = null
  requestId = null
  buffer()
}
actions.cancel = () => {
  if (edit) input().value = drafts.get(current) || ''
  edit = reply = requestId = null
  actions.dropFile()
  input().focus()
}
actions.reply = (id) => {
  if (!room()?.writable) return
  modal.close()
  if (edit) actions.cancel()
  reply = findMsg(id)
  requestId = null
  buffer()
  input().focus()
}
actions.edit = (id) => {
  modal.close()
  actions.cancel()
  drafts.set(current, input().value)
  edit = findMsg(id)
  input().value = edit.body
  buffer()
  input().focus()
}
function changed() {
  requestId = null
  sizeInput()
  if (edit) return
  drafts.set(current, input().value)
  if (room()?.peer && Date.now() - lastTyping > 2800 && input().value.trim()) {
    lastTyping = Date.now()
    rpc('pulse', { dest: current, writing: true }).catch(() => {})
  }
}
function bindInput() {
  input().oninput = changed
  input().onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !onMobile()) {
      e.preventDefault()
      if (input().value.trim() || upload) $('#composer').requestSubmit()
    } else if (e.key === 'ArrowUp' && !input().value && !edit && !reply && !upload) {
      const m = messages.findLast((x) => x.sender === me && !x.choices && !x.call55)
      if (m) actions.edit(m.id)
    }
  }
  $('#composer').onsubmit = async (e) => {
    e.preventDefault()
    if (sending || !room()?.writable) return
    if (recording) return stopRecording(true)
    const txt = input().value.trim(),
      dest = current
    if (!txt && !upload && !edit) return record()
    if (edit && !txt) return info('Введите текст')
    const isEdit = edit
    sending = true
    busy(e.target, true)
    try {
      if (edit) await command('edit', { mid: edit.id, val: txt })
      else {
        requestId ??= uid()
        await rpc('send_post', {
          dest,
          txt: (topic5 ? '#' + topic5 + ' ' : '') + (upload?.hidden ? '||📷|| ' : '') + (txt || upload.label),
          request_id: requestId,
          reply: reply?.id ?? null,
          image_data: upload?.image ?? null,
          attachment: upload?.file ?? null,
        })
      }
      if (dest === current) {
        input().value = isEdit ? drafts.get(dest) || '' : ''
        if (!isEdit) drafts.delete(dest)
        reply = edit = upload = requestId = null
        buffer()
      } else if (!isEdit) drafts.delete(dest)
      if (room()?.peer) rpc('pulse', { dest, writing: false }).catch(() => {})
      await refresh(true)
    } catch (err) {
      fail(err)
    } finally {
      sending = false
      busy($('#composer'), false)
      if (!onMobile()) input().focus()
    }
  }
  $('#upload').onchange = (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (f) chooseFile(f)
  }
  input().onpaste = (e) => {
    const file = e.clipboardData.files[0]
    if (file) {
      e.preventDefault()
      chooseFile(file)
    }
  }
  $('.thread').ondragover = (e) => {
    e.preventDefault()
    if (room()?.writable) $('#composer').classList.add('over')
  }
  $('.thread').ondragleave = () => $('#composer').classList.remove('over')
  $('.thread').ondrop = (e) => {
    e.preventDefault()
    $('#composer').classList.remove('over')
    if (e.dataTransfer.files[0]) chooseFile(e.dataTransfer.files[0])
  }
  $('#history').onclick=e=>{
    if(!matchMedia('(hover:none)').matches||e.target.closest('button,a,audio,video')||getSelection().toString())return
    const id=e.target.closest('.msg article')?.closest('.msg')?.dataset.mid
    if(id)actions.msgMenu(id)
  }
  $('#history').oncontextmenu = (e) => {
    const id = e.target.closest('.msg')?.dataset.mid
    if (id && !getSelection().toString()) {
      e.preventDefault()
      actions.msgMenu(id)
    }
  }
  $('#history').ondblclick = (e) => {
    const id = e.target.closest('.msg')?.dataset.mid
    if (id && !e.target.closest('button,a,audio,video') && !getSelection().toString())
      actions.react(id + ':❤️')
  }
}

async function encode(file, avatar = false) {
  if (!file || !/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 12000000)
    throw Error('Выберите JPG, PNG или WebP до 12 МБ')
  const im = await createImageBitmap(file)
  try {
    const c = document.createElement('canvas'),
      s = Math.min(im.width, im.height)
    for (let size = avatar ? 256 : 1280; size >= 96; size = Math.floor(size * 0.76)) {
      const k = Math.min(1, size / Math.max(im.width, im.height))
      c.width = avatar ? size : Math.max(1, Math.round(im.width * k))
      c.height = avatar ? size : Math.max(1, Math.round(im.height * k))
      const ctx = c.getContext('2d')
      if (avatar) ctx.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, size, size)
      else ctx.drawImage(im, 0, 0, c.width, c.height)
      const value = c.toDataURL('image/webp', 0.79)
      if (safePhoto(value) && value.length <= (avatar ? 60000 : 260000)) return value
    }
    throw Error('Не удалось сжать фото')
  } finally {
    im.close()
  }
}
async function chooseFile(file, voice) {
  if (!room()?.writable || edit || recording || sending) return
  const dest = current
  let result
  if (!voice && /^image\/(jpeg|png|webp)$/i.test(file.type))
    result = { label: '📷', image: await encode(file) }
  else {
    if (!file.size || file.size > 2097152) return info('Файл должен быть от 1 байта до 2 МБ')
    const data = await new Promise((ok, no) => {
      const f = new FileReader()
      f.onload = () => ok(f.result.split(',')[1])
      f.onerror = () => no(f.error)
      f.readAsDataURL(file)
    })
    const label = voice?.startsWith?.('video/')
      ? 'Видеокружок'
      : voice
        ? 'Голосовое сообщение'
        : safeFileName(file.name)
    result = {
      label,
      file: { name: voice ? 'voice.' + voice.split('/')[1] : label, type: voice || 'file', data },
    }
  }
  if (dest !== current || edit) return
  upload = result
  requestId = null
  buffer()
}
async function record(video = false) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
    return info('Для записи нужен браузер с микрофоном и HTTPS')
  const token = ++voiceSeq,
    dest = current
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: video ? { width: 320, height: 320, facingMode: 'user' } : false,
    })
    if (token !== voiceSeq || dest !== current) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    const mimeType = (
      video ? ['video/webm', 'video/mp4'] : ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
    ).find((x) => MediaRecorder.isTypeSupported(x))
    if (!mimeType) throw Error('Нет подходящего формата записи')
    const recorder = new MediaRecorder(stream, {
      mimeType,
      audioBitsPerSecond: 48000,
      videoBitsPerSecond: 400000,
    })
    const chunks = [],
      started = Date.now()
    const rec = { recorder, stream, keep: true }
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
    recorder.onstop = () => {
      clearInterval(rec.clock)
      stream.getTracks().forEach((t) => t.stop())
      if (recording === rec) {
        recording = null
        buffer()
      }
      if (rec.keep && dest === current && token === voiceSeq)
        chooseFile(new Blob(chunks, { type: mimeType }), mimeType.split(';')[0])
    }
    recorder.start(500)
    recording = rec
    buffer()
    rec.clock = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000)
      if ($('#fileName'))
        $('#fileName').textContent =
          'Запись · ' +
          Math.floor(seconds / 60) +
          ':' +
          String(seconds % 60).padStart(2, '0') +
          (video ? ' / 0:20' : ' / 2:00')
      if (seconds >= (video ? 20 : 120)) stopRecording(true)
    }, 500)
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop())
    info('Запись недоступна. Проверьте разрешение на микрофон.')
  }
}
function stopRecording(keep) {
  if (!keep) voiceSeq++
  const r = recording
  if (!r) return
  recording = null
  r.keep = keep
  clearInterval(r.clock)
  if (r.recorder.state !== 'inactive') r.recorder.stop()
  r.stream.getTracks().forEach((t) => t.stop())
  buffer()
}
window.addEventListener('pagehide', () => stopRecording(false))
actions.getFile = async (id) => {
  const dest = current,
    m = findMsg(id),
    bytes = await rpc('get_file', { mid: Number(id) })
  if (!bytes || dest !== current) return info('Файл недоступен')
  const audio = ['video/webm', 'video/mp4', 'audio/webm', 'audio/ogg', 'audio/mp4'].includes(m.format)
  const blob = new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], {
    type: audio ? m.format : 'application/octet-stream',
  })
  const ref = URL.createObjectURL(blob)
  if (audio) {
    blobs.set(m.id, ref)
    paint()
    const el = $('[data-mid="' + m.id + '"] :is(audio,video)')
    await el?.play().catch(() => info('Этот браузер не воспроизводит формат записи'))
  } else {
    const a = document.createElement('a')
    a.download = safeFileName(m.filename)
    a.href = ref
    a.click()
    setTimeout(() => URL.revokeObjectURL(ref), 30000)
  }
}
actions.photo = (id) => {
  const m = findMsg(id)
  if (!safePhoto(m?.photo)) return
  popup(
    'Фотография',
    `<img class="full" src="${m.photo}" alt="Фото"><a class="choice" href="${m.photo}" download="SANEK-${m.id}.webp">${I('Download')} Скачать</a>`,
    'viewer',
  )
}
actions.emoji = () =>
  popup(
    'Эмодзи',
    `<div class="emoji">${[...icons, ...'😀 😁 😍 😘 🥰 😎 🤩 🤔 😅 😭 😌 🥹 🙃 😇 🤗 😴 🤯 🫡 👋 ✌️ 🤝 🙌 🫶 💜 💙 ✨ 💯 🌸 🌙 🎉 ⚡️ 🎵 🚀 ☕ 🍕 🐱 🐶 🌈 🌊 🏔️'.split(' ')].map((e) => `<button ${act('insert', e)}>${e}</button>`).join('')}</div>`,
  )
actions.insert = (s) => {
  modal.close()
  const el = input()
  el.focus()
  if (el.value.length + s.length > 4000) return
  el.setRangeText(s, el.selectionStart, el.selectionEnd, 'end')
  changed()
}
actions.msgMenu = (id) => {
  const m = findMsg(id),
    r = room()
  if (!m || !r) return
  popup(
    'Сообщение',
    `<div class="palette">${icons.map((x) => `<button ${act('react', id + ':' + x)}>${x}</button>`).join('')}</div>
 ${r.writable ? row('reply', 'Reply', 'Ответить', id) : ''}
 ${r.kind === 'channel' ? R4('comments4', 'Комментарии', id) : ''}
 ${m.format?.startsWith('audio/') ? R4('speech4', 'Расшифровать · эксперимент', id, 'AudioLines') : ''}
 ${m.sender !== me ? R4('report4', 'Пожаловаться', '#' + id, 'ShieldBan') : ''}
 ${row('forward', 'Forward', 'Переслать', id)}
 ${r.kind === 'saved' ? '' : row('keep', 'Bookmark', 'Сохранить в избранное', id)}
 ${row('copy', 'Copy', 'Копировать текст', id)}
 ${m.sender === me && m.choices && !m.ended ? row('votePoll', 'Check', 'Завершить опрос', id + ':-1') : ''}
 ${m.sender === me && r.writable && !m.choices && !m.call55 ? row('edit', 'Pencil', 'Изменить', id) : ''}
 ${canPin(r) ? row('pinMsg', r.pinned_id === m.id ? 'PinOff' : 'Pin', r.pinned_id === m.id ? 'Открепить' : 'Закрепить в чате', id) : ''}
 ${row('remove', 'Trash2', 'Удалить…', id, 'danger')}`,
  )
}
actions.react = async (val) => {
  const [mid, symbol] = val.split(':')
  modal.close()
  await rpc('react', { mid: Number(mid), symbol })
  await updateAt(mid)
}
async function updateAt(id) {
  if (!later && messages.length <= 36) return refresh()
  const dest = current
  const part = await rpc('timeline', { dest, focus: Number(id) })
  if (current !== dest) return
  await hydrate(part)
  if (current !== dest) return
  const next = part.find((m) => m.id === Number(id))
  messages = messages.flatMap((m) => (m.id === Number(id) ? (next ? [next] : []) : m))
  paint()
}
actions.copy = async (id) => {
  await navigator.clipboard.writeText(findMsg(id).body)
  modal.close()
  info('Текст скопирован')
}
actions.forward = (id) => {
  popup('Переслать в…', `<input type="search" id="to" placeholder="Поиск чатов"><div id="options"></div>`)
  const render = () => {
    $('#options').innerHTML =
      rooms
        .filter((r) => r.writable && title(r).toLowerCase().includes($('#to').value.toLowerCase()))
        .map(
          (r) =>
            `<button class="user" ${act('relay', id + ':' + r.id)}>${badge(r)}<b class="grow">${E(title(r))}</b></button>`,
        )
        .join('') || empty('Нет доступных чатов')
  }
  render()
  $('#to').oninput = render
}
actions.keep = (id) => actions.relay(id + ':' + book)
actions.relay = async (val) => {
  const [mid, dest] = val.split(':')
  await rpc('send_post', { dest, txt: '', request_id: uid(), source_id: Number(mid) })
  modal.close()
  info(dest === book ? 'Сохранено в избранном' : 'Сообщение переслано')
  await refresh()
}
actions.pinMsg = async (id) => {
  await rpc('manage_room', { dest: current, action: 'pin', arg: room().pinned_id === Number(id) ? null : id })
  modal.close()
  await refresh()
}
actions.remove = (id) => {
  const m = id ? findMsg(id) : null
  popup(
    m ? 'Удалить сообщение?' : 'Удалить переписку?',
    `<p>${m ? 'При удалении только у себя остальные по-прежнему увидят сообщение.' : 'Новые сообщения появятся в отдельной истории.'}</p>${row('hide', 'Trash2', 'Только у меня', id)}${!m || m.sender === me ? row('erase', 'Trash2', room().title ? 'Удалить у всех' : 'Удалить у обоих', id, 'danger') : ''}`,
  )
}
const deleting = async (id, both) => {
  if (both && !confirm('Удалить без возможности восстановления?')) return
  if (!id) {
    await rpc('clear_dm', { dest: current, for_all: both })
    modal.close()
    return select('')
  }
  await command(both ? 'delete' : 'hide', { mid: Number(id) })
  modal.close()
  messages = messages.filter((m) => m.id !== Number(id))
  for (const m of messages) if (m.parent === Number(id)) m.quote = null
  if (id == edit?.id || id == reply?.id) actions.cancel()
  paint()
  lastUpdate = ''
  await refresh()
}
actions.erase = (id) => deleting(id, true)
actions.hide = (id) => deleting(id, false)

actions.roomMenu = () => {
  const r = room()
  popup(
    title(r),
    row('info', 'Info', r.peer ? 'Профиль' : 'Информация', r.id) +
      (r.peer && r.writable
        ? R4('call5', 'Показать экран', 'screen', 'Eye')
        : '') +
      (r.title && !['global', 'saved'].includes(r.kind)
        ? (r.kind !== 'channel' ? R4('live5', 'Голосовая комната · до 5', 'voice', 'Mic') : '') +
          (r.creator === me
            ? R4('live5', 'Эфир экрана · до 4 зрителей', 'host', 'Eye')
            : R4('live5', 'Смотреть эфир', 'watch', 'Eye')) +
          R4('topics5', 'Темы чата', '', 'MessagesSquare') +
          (r.creator === me ? R4('official5', 'От имени сообщества', '', 'Megaphone') : '')
        : '') +
      R4('wall5', 'Обои чата', '', 'Palette') +
      R4('save5', 'Сохранить текст офлайн', '', 'Bookmark') +
      R4('folder4', 'В папку', '', 'Bookmark') +
      (r.title && r.kind !== 'saved' ? R4('panel4', 'Управление и @ник', r.id) : '') +
      row('lookup', 'Search', 'Поиск сообщений') +
      row('lookup', 'Paperclip', 'Медиа и файлы', 'media') +
      (r.kind === 'global'
        ? ''
        : row('pref', r.pinned ? 'PinOff' : 'Pin', r.pinned ? 'Открепить чат' : 'Закрепить чат', 'pin')) +
      row(
        'pref',
        r.muted ? 'Bell' : 'BellOff',
        r.muted ? 'Включить уведомления' : 'Отключить уведомления',
        'mute',
      ) +
      (r.pin_text && canPin(r) ? row('pinMsg', 'PinOff', 'Открепить сообщение', r.pinned_id) : '') +
      (r.peer ? row('remove', 'Trash2', 'Удалить чат…', '', 'danger') : ''),
  )
}
actions.pref = async (op) => {
  await command(op, { dest: current, val: String(!(op === 'pin' ? room().pinned : room().muted)) })
  modal.close()
  await refresh()
}
actions.lookup = (mode) => {
  const dest = current,
    media = mode === 'media'
  popup(
    media ? 'Вложения' : 'Поиск по переписке',
    `<input type="search" id="query" placeholder="${media ? 'По подписи или имени файла' : 'Введите текст'}"><div id="found"></div>`,
  )
  let gen = 0
  const out = $('#found')
  async function run(before_id = null) {
    const term = $('#query')?.value.trim()
    if (term === undefined) return
    const n = ++gen
    if (!term && !media) {
      out.innerHTML = empty('Поиск по всей доступной истории чата')
      return
    }
    const hits = await rpc('matches', { dest, term, media, before_id })
    await people(hits.map((x) => x.sender))
    if (n !== gen) return
    if (!before_id) out.innerHTML = ''
    $('#further', out)?.remove()
    out.insertAdjacentHTML(
      'beforeend',
      hits
        .map(
          (m) =>
            `<button class="user" ${act('jump', m.id)}>${avatar(m.sender)}<span class="grow"><b>${E(name(m.sender))}</b><small>${E(m.body)}</small></span><time>${shortDate(m.sent)}</time></button>`,
        )
        .join('') || empty('Больше ничего нет'),
    )
    if (hits.length === 40) {
      out.insertAdjacentHTML('beforeend', '<button id="further" class="secondary">Показать ещё</button>')
      $('#further', out).onclick = () => run(hits.at(-1).id)
    }
  }
  let timer
  $('#query').oninput = () => {
    clearTimeout(timer)
    gen++
    timer = setTimeout(() => run(), 250)
  }
  $('#query').focus()
  run()
}

const sections51=()=>[
 ['UserRound','Профиль','Имя, фото, музыка и UID'],
 ['MessagesSquare','Чаты и оформление','Тема, избранное и истории'],
 ['LockKeyhole','Безопасность','Устройства и чёрный список'],
 ['Bell','Разрешения и уведомления','Камера, микрофон и оповещения'],
 ['Orbit','Центр SANEK',site4.manager?'Управление сайтом и поддержка':'Поддержка и установка']
]
actions.settings=()=>popup('Настройки',person(me)+sections51().map(([icon,label,hint],i)=>
 `<button type="button" class="choice section51" ${act('section51',i)}>${I(icon,20)}<span class="grow">${label}<small>${hint}</small></span>${I('ChevronRight',16)}</button>`).join(''),'prefs51')
actions.section51=id=>{
 const light=document.documentElement.dataset.theme==='light'
 const menu=[
 ()=>row('editProfile','Pencil','Изменить профиль')+row('gallery5','Music2','Фото, музыка и их видимость',me)+row('uid41','Copy','Скопировать мой UID')+(demo?row('alternate','Users','Демо · Сменить аккаунт'):row('logout','LogOut','Выйти на этом устройстве','','danger')),
 ()=>row('theme',light?'Moon':'Sun',light?'Тёмная тема':'Светлая тема')+row('pattern','Palette',document.documentElement.classList.contains('plain')?'Вернуть узор чата':'Убрать узор чата')+row('saved','Bookmark','Избранное')+row('history55','Phone','История звонков')+row('queue4','Calendar','Отложенные')+row('stories4','Globe2','Истории')+row('discover5','Megaphone','Рекомендации каналов')+row('archive5','Download','Офлайн-копия'),
 ()=>row('privacy52','Eye','Видимость статуса в сети')+row('sessions4','LockKeyhole','Устройства и сеансы')+row('black','ShieldBan','Чёрный список')+'<p class="hint">Обычные сообщения хранятся на сервере без сквозного шифрования.</p>',
 ()=>`<div id="permissions51">${['Камера','Микрофон','Уведомления'].map((t,i)=>`<button type="button" class="choice" ${act("perm55",i)}>${I(['Camera','Mic','Bell'][i],19)}<span class="grow">${t}</span><small>Проверка…</small>${I("ChevronRight",15)}</button>`).join('')}</div>`+(mobile57?row('enable57','Bell','Включить фоновую связь Android'):'')+row('quiet52','Music2',localStorage.getItem('quiet52')==='1'?'Включить звук звонка':'Выключить звук звонка')+row('alerts',alerts?'BellOff':'Bell',alerts?'Выключить оповещения вкладки':'Включить оповещения вкладки')+(vapid5?row('push5','Bell','Push личных сообщений'):'')+row('section51','RefreshCw','Обновить статусы','3')+'<p class="hint">Выбери устройство и нажми «Запросить доступ повторно». При проверке камера или микрофон включатся на мгновение без записи. Для показа экрана выбери окно при запуске демонстрации.</p>',
 ()=> (site4.manager?row('panel4','ShieldBan','Администрирование'):'')+(site4.role==='owner'?row('options5','Settings2','Настройки сайта')+row('badge5','Palette','Название и цвет роли'):'')+row('help5','MessageCircle','Поддержка и апелляции')+row('install5','Download','Установить SANEK')+'<p class="hint">SANEK · 5.7</p>'
 ]
 popup(sections51()[id][1],row('settings','ArrowLeft','Все настройки')+menu[id](),'prefs51')
 if(+id===3)readPermissions51()
}
async function readPermissions51(){
 const nodes=$$('#permissions51 small')
 await Promise.all(['camera','microphone','notifications'].map(async(name,i)=>{
 let state
 try{state=i===2?window.Notification?.permission:(await navigator.permissions.query({name})).state}catch{}
 nodes[i].textContent=({granted:'Разрешено',denied:'Заблокировано',prompt:'По запросу',default:'По запросу'})[state]||'Нет данных'
 nodes[i].dataset.state=state||''
 }))
}
window.addEventListener('focus',()=>{if(modal.open&&$('#permissions51'))readPermissions51()})


actions.alternate = () => location.assign('?as=' + (me.endsWith('1') ? 2 : 1))
actions.theme = () => {
  const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
  document.documentElement.dataset.theme = t
  localStorage.setItem('sanek-theme', t)
  actions.section51('1')
}
document.documentElement.classList.toggle('plain', localStorage.getItem('plain') === '1')
actions.pattern = () => {
  localStorage.setItem('plain', document.documentElement.classList.toggle('plain') ? '1' : '0')
  actions.section51('1')
}
actions.profile = async (id) => {
  const p = await rpc('person_card', { target: id })
  if (!p) return info('Профиль удалён')
  profiles.set(id, p)
  if(id!==me)check52(id)
 const r = p.rating,
    self = id === me
  popup(
    self ? 'Мой профиль' : 'Профиль',
    `<div class="identity">${avatar(id)}<h2>${E(p.display_name)}${mark4(id)}${badge5(id)}</h2><small>${E(nick(id))}</small>${self?'':`<small id="seen52" data-person="${E(id)}">${status52(id)}</small>`}</div>
 ${R4('gallery5', 'ID, фотографии и музыка', id, 'Music2')}${self ? '' : R4('report4', 'Пожаловаться', id, 'ShieldBan')}<div class="vote">${[1, -1].map((v, i) => `<button class="${r.mine === v ? 'selected' : ''}" ${act('vote', id + ':' + (r.mine === v ? 0 : v))} ${self ? 'disabled' : ''}>${I(i ? 'ThumbsDown' : 'ThumbsUp', 19)} ${i ? r.dislikes : r.likes}</button>`).join('')}</div>
 ${p.bio ? `<p class="about">${E(p.bio)}</p>` : ''}
 ${p.birth ? `<p class="birth">${I('Calendar', 17)} ${p.birth.split('-').reverse().join('.')} ${!p.visible ? '· только вы' : ''}</p>` : ''}
 ${self ? primary('editProfile', 'Изменить профиль') + row('black', 'ShieldBan', 'Чёрный список') : (p.blocked ? '' : primary('dm', 'Написать', id)) + row(p.blocked ? 'unblock' : 'block', 'Ban', p.blocked ? 'Разблокировать' : 'В чёрный список', id, p.blocked ? '' : 'danger')}`,
  )
}
actions.vote = async (value) => {
  const [target, val] = value.split(':')
  await command('vote', { target, val })
  await actions.profile(target)
}
actions.black = async () => {
  const ids = await command('blocks')
  await people(ids)
  popup('Чёрный список', ids.map(person).join('') || empty('Здесь пока никого нет'))
}
for (const op of ['block', 'unblock'])
  actions[op] = async (target) => {
    await command(op, { target })
    messages = []
    lastUpdate = ''
    await refresh(true)
    await actions.profile(target)
  }
actions.dm = async (id) => {
  const rid = await rpc('open_chat', { label: null, invited: [id] })
  if (!rooms.find((x) => x.id === rid))
    forcedChat = { id: rid, title: null, peer: id, kind: 'chat', unread: 0, writable: true }
  await select(rid)
}
actions.editProfile = async () => {
  const p = await rpc('person_card', { target: me })
  let picture = p.avatar
  popup(
    'Изменить профиль',
    `<form class="stack" id="editForm">
 <div class="face"><label id="photoPick" title="Выбрать фото"><span id="preview">${avatar(me)}</span><input id="pic" type="file" accept="image/png,image/jpeg,image/webp" hidden><span>${I('Camera', 17)}</span></label>
 <button type="button" class="link" id="noPic">Убрать фото</button></div>
 <label>Имя<input name="label" required maxlength="40" value="${E(p.display_name)}"></label>
 <label>Ник <span id="nickPreview" class="link">@${E(p.nick)}</span>
   <input id="handle" name="handle" value="${E(p.nick)}" required maxlength="25" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="handleHint handleStatus">
   </label>
   <small id="handleHint">3–24 символа: латинские буквы, цифры и _. После смены старый ник станет свободным.</small>
   <small id="handleStatus" aria-live="polite" hidden></small>
   <label>О себе<textarea name="about" rows="3" maxlength="300" placeholder="Несколько слов о вас">${E(p.bio)}</textarea></label>
 <label>Дата рождения<input type="date" name="dob" value="${E(p.birth)}" min="1900-01-01" max="${new Date().toISOString().slice(0, 10)}"></label>
 <label class="inline"><input name="visible" type="checkbox" ${p.visible ? 'checked' : ''}>Показывать дату в профиле</label>
 <button class="primary">Сохранить</button></form>`,
  )
  const handle = $('#handle'),
    status = $('#handleStatus'),
    preview = $('#nickPreview')
  const normalized = () => handle.value.trim().replace(/^@/, '').toLowerCase()
  const valid = (value) => /^[a-z0-9_]{3,24}$/.test(value)
  let checkTimer,
    generation = 0
  function report(text, ok = false) {
    status.hidden = !text
    status.textContent = text
    status.classList.toggle('danger', !ok)
  }
  handle.oninput = () => {
    clearTimeout(checkTimer)
    const n = ++generation,
      value = normalized()
    preview.textContent = '@' + value
    if (!valid(value)) return report('Проверьте длину и символы ника.')
    if (value === p.nick) return report('')
    report('Проверяем…', true)
    checkTimer = setTimeout(async () => {
      if (!handle.isConnected) return
      try {
        const users = await rpc('directory_v3', { term: value })
        if (n !== generation) return
        const occupied = users.some((u) => u.nick === value && u.id !== me)
        report(occupied ? 'Этот ник уже занят' : '@' + value + ' свободен', !occupied)
      } catch {
        if (n === generation) report('Проверим ник при сохранении.', true)
      }
    }, 320)
  }
  $('#pic').onchange = async (e) => {
    const form = $('#editForm')
    busy(form, true)
    try {
      picture = await encode(e.target.files[0], true)
      $('#preview', form).innerHTML = `<span class="ava"><img alt="" src="${picture}"></span>`
    } finally {
      busy(form, false)
    }
  }
  $('#noPic').onclick = () => {
    picture = null
    $('#pic').value = ''
    $('#preview').innerHTML = avatar('', p.display_name)
  }
  $('#editForm').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.target,
      f = Object.fromEntries(new FormData(form))
    if (!f.label.trim()) return info('Введите имя')
    busy(form, true)
    try {
      const new_nick = normalized()
      if (!valid(new_nick)) return report('Проверьте длину и символы ника.')
      clearTimeout(checkTimer)
      generation++
      await rpc('edit_profile_v32', {
        previous_nick: p.nick,
        new_nick,
        label: f.label.trim(),
        about: f.about.trim(),
        image_data: picture,
        dob: f.dob || null,
        show_birth: !!f.visible,
      })
      await actions.profile(me)
      account()
      renderList()
      renderHead()
      paint()
      if (new_nick !== p.nick) info('Ник изменён на @' + new_nick)
    } catch (err) {
      const reason = message(err)
      if (/ник/i.test(reason)) report(reason)
      else fail(err)
    } finally {
      busy(form, false)
    }
  }
}
actions.info = async (id) => {
  const r = rooms.find((x) => x.id === id)
  if (!r) return
  if (r.peer) return actions.profile(r.peer)
  const isOwner = r.creator === me && r.kind !== 'saved',
    priv = r.kind === 'chat'
  const members = r.kind === 'global' || r.kind === 'saved' ? [] : await command('members', { dest: id })
  const tools = isOwner
    ? row('rename', 'Pencil', 'Переименовать') +
      (priv ? row('invite', 'UserPlus', 'Добавить участника') : '') +
      row('eraseRoom', 'Trash2', 'Удалить для всех…', '', 'danger')
    : members.length
      ? row('leave', 'LogOut', r.kind === 'channel' ? 'Отписаться' : 'Выйти из группы', '', 'danger')
      : ''
  popup(
    'Информация',
    `<div class="identity">${badge(r)}<h2>${E(title(r))}</h2><small>${E(kind(r))}</small></div>
 ${r.kind === 'global' ? '<p>Это общий чат всех пользователей SANEK. Выйти из него нельзя.</p>' : ''}
 ${['public_group', 'channel'].includes(r.kind) ? row('share', 'Link', 'Скопировать ссылку', r.id) : ''}${row('lookup', 'Paperclip', 'Медиа и файлы', 'media')}${tools}
 <div id="members"></div>`,
  )
  const out = $('#members')
  if (members.length) out.innerHTML = '<h3>Участники · ' + members.length + '</h3>'
  const batch = async () => {
    const ids = members.splice(0, 40)
    await people(ids)
    $('#morePeople', out)?.remove()
    out.insertAdjacentHTML(
      'beforeend',
      ids
        .map(
          (x) =>
            `<div class="line">${person(x)}${x === r.creator ? I('Star', 17) : isOwner && priv ? btn('kick', 'X', 'Исключить', x) : ''}</div>`,
        )
        .join(''),
    )
    if (members.length) {
      out.insertAdjacentHTML('beforeend', '<button id="morePeople" class="secondary">Ещё</button>')
      $('#morePeople', out).onclick = batch
    }
  }
  await batch()
}
async function manage(action, arg) {
  const dest = current
  await rpc('manage_room', { dest, action, arg })
  modal.close()
  if (action === 'erase') return select('')
  await refresh(true)
  await actions.info(dest)
}
actions.kick = (id) => {
  if (confirm('Убрать участника из группы?')) return manage('remove', id)
}
actions.invite = () => actions.create('invite')
actions.add = (id) => manage('invite', id)
actions.rename = () => {
  popup(
    'Название',
    `<form class="stack"><input maxlength="60" required value="${E(room().title)}"><button class="primary">Сохранить</button></form>`,
  )
  $('form', modal).onsubmit = (e) => {
    e.preventDefault()
    manage('rename', $('input', modal).value.trim())
  }
}
actions.eraseRoom = () => {
  const r = room()
  popup(
    'Удалить для всех?',
    `<p>История и вложения будут удалены безвозвратно. Введите название для подтверждения: <b>${E(r.title)}</b></p><form class="stack"><input required autocomplete="off"><button class="secondary danger">Удалить навсегда</button></form>`,
  )
  $('form', modal).onsubmit = (e) => {
    e.preventDefault()
    if ($('input', modal).value === r.title) manage('erase', r.title)
    else info('Название не совпадает')
  }
}
actions.leave = async () => {
  if (!confirm('Покинуть чат? Для повторного входа в скрытую группу потребуется приглашение.')) return
  await rpc('membership', { target: current, joining: false })
  await select('')
}
actions.create = async (mode = '') => {
  const invite = mode === 'invite'
  popup(
    invite ? 'Добавить участников' : 'Новая беседа',
    `<div class="stack">
 ${
   invite
     ? ''
     : `<div class="kinds">${[
         ['dm', 'MessageCircle', 'Личные'],
         ['private', 'LockKeyhole', 'Скрытая'],
         ['public', 'Users', 'Группы'],
         ['channel', 'Megaphone', 'Каналы'],
       ]
         .map(([id, i, t]) => `<button data-kind="${id}">${I(i)}${t}</button>`)
         .join('')}</div>`
 }
 <small id="hint"></small>
 <form id="maker" class="stack" hidden><input id="label" required maxlength="60" placeholder="Название"><button class="primary">Создать</button></form>
 <input id="term" placeholder="Поиск по нику или имени" type="search" autocomplete="off">
 <div id="results"></div></div>`,
  )
  const chosen = new Set(),
    out = $('#results'),
    term = $('#term'),
    maker = $('#maker')
  let type = invite ? 'invite' : tab === 'channels' ? 'channel' : tab === 'groups' ? 'public' : 'dm',
    n = 0,
    timer
  const existing = invite ? await command('members', { dest: current }) : []
  async function search() {
    const gen = ++n,
      q = term.value.trim().replace(/^@/, '')
    if (type === 'public' || type === 'channel') {
      const items = await rpc('channels', { term: q, as_group: type === 'public' })
      if (gen !== n) return
      out.innerHTML =
        items
          .map(
            (x) =>
              `<button class="user" ${act(x.joined ? 'select' : 'join', x.id)}>${avatar(x.id, x.title, type === 'public' ? 'Users' : 'Megaphone')}<span class="grow"><b>${E(x.title)}</b><small>Участников · ${x.subscribers}</small></span><em>${x.joined ? 'Открыть' : type === 'public' ? 'Вступить' : 'Подписаться'}</em></button>`,
          )
          .join('') || empty('По вашему запросу ничего нет')
    } else {
      const result = (await rpc('directory_v3', { term: q })).filter(
        (p) => p.id !== me && !existing.includes(p.id),
      )
      if (gen !== n) return
      cache(result)
      out.innerHTML =
        result
          .map(
            (p) =>
              `<div class="line">${type === 'private' ? `<input type="checkbox" aria-label="Выбрать ${E(p.nick)}" value="${p.id}" ${chosen.has(p.id) ? 'checked' : ''}>` : ''}${person(p.id)}${invite ? btn('add', 'Plus', 'Добавить', p.id) : type === 'dm' ? btn('dm', 'MessageCircle', 'Написать', p.id) : ''}</div>`,
          )
          .join('') || empty('Пользователи не найдены')
    }
  }
  const set = (t) => {
    type = t
    chosen.clear()
    $$('[data-kind]', modal).forEach((b) => b.classList.toggle('selected', b.dataset.kind === type))
    maker.hidden = invite || type === 'dm'
    $('button', maker).textContent = type === 'channel' ? 'Создать канал' : 'Создать группу'
    $('#hint').textContent = {
      dm: 'Найдите собеседника по имени или @нику.',
      private: 'Скрытая группа видна только приглашённым. Отметьте участников.',
      public: 'Публичную группу можно найти по названию и вступить без приглашения.',
      channel: 'Писать может только автор канала. Подписаться может каждый.',
      invite: 'Нажмите плюс рядом с участником.',
    }[type]
    term.placeholder = ['channel', 'public'].includes(type) ? 'Поиск по названию' : 'Поиск по нику или имени'
    term.value = filter
    search()
  }
  $$('[data-kind]', modal).forEach((b) => (b.onclick = () => set(b.dataset.kind)))
  out.onchange = (e) => {
    chosen[e.target.checked ? 'add' : 'delete'](e.target.value)
    $('button', maker).textContent = 'Создать группу · ' + chosen.size
  }
  term.oninput = () => {
    clearTimeout(timer)
    timer = setTimeout(search, 180)
  }
  maker.onsubmit = async (e) => {
    e.preventDefault()
    const label = $('#label').value.trim()
    if (!label || (type === 'private' && !chosen.size)) return info('Укажите название и участников')
    busy(maker, true)
    try {
      const id =
        type === 'private'
          ? await rpc('open_chat', { label, invited: [...chosen] })
          : await rpc('create_channel', { label, as_group: type === 'public' })
      await select(id)
    } finally {
      busy(maker, false)
    }
  }
  set(type)
}
actions.join = async (target) => {
  await rpc('membership', { target, joining: true })
  await select(target)
}

function poll(m) {
  if (!m.choices) return ''
  const total = (m.totals || []).reduce((a, b) => a + b.n, 0)
  return `<div class="poll"><small>${m.ended ? 'Опрос завершён' : 'Открытый опрос · один вариант'}</small>
 ${m.choices
   .map((choice, i) => {
     const votes = m.totals?.find((x) => x.choice === i + 1)
     const percent = total ? Math.round(((votes?.n || 0) * 100) / total) : 0
     return `<button ${act('votePoll', m.id + ':' + (votes?.mine ? 0 : i + 1))} ${m.ended ? 'disabled' : ''} data-percent="${percent}">
 ${votes?.mine ? I('Check', 17) : ''}<span>${E(choice)}</span><b>${percent}%</b></button>`
   })
   .join('')}<small>Голосов: ${total}</small></div>`
}
actions.votePoll = async (value) => {
  const [mid, pick] = value.split(':')
  if (pick === '-1' && !confirm('Завершить опрос? Возобновить его будет нельзя.')) return
  await rpc('poll_vote', { mid: Number(mid), pick: Number(pick) })
  modal.close()
  await updateAt(mid)
}
actions.poll = () => {
  const dest = current,
    request_id = uid()
  popup(
    'Создать опрос',
    `<form class="stack" id="pollForm">
 <label>Вопрос<input name="question" placeholder="Например, когда встречаемся?" maxlength="220" required></label>
 <div class="stack" id="variants"></div>
 <button type="button" class="link" id="addOption">+ Добавить вариант</button>
 <small>Открытое голосование. Можно выбрать один ответ и изменить его до завершения опроса. Голоса доступны участникам чата.</small>
 <button class="primary">Опубликовать</button></form>`,
  )
  const add = () => {
    const i = $$('#variants input').length + 1
    $('#variants').insertAdjacentHTML(
      'beforeend',
      `<input placeholder="Вариант ${i}" maxlength="90" ${i < 3 ? 'required' : ''}>`,
    )
    if (i === 8) $('#addOption').hidden = true
  }
  add()
  add()
  $('#addOption').onclick = add
  $('#pollForm').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.target,
      options = $$('#variants input')
        .map((x) => x.value.trim())
        .filter(Boolean)
    busy(form, true)
    try {
      await rpc('publish_poll', { dest, request_id, question: form.elements.question.value.trim(), options })
      modal.close()
      await refresh(true)
    } finally {
      busy(form, false)
    }
  }
}
actions.pick = () => {
  modal.close()
  $('#upload').click()
}
actions.attach = () => {
  if (edit || recording) return info('Сначала завершите текущее действие')
  const r = room()
  popup(
    'Вложение',
    R4('album5', 'Несколько фото и рисунки', '', 'Image') +
      row('pick', 'Paperclip', 'Фото или файл') +
      (upload?.image ? R4('blur4', 'Переключить спойлер фото', '', 'Info') : '') +
      R4('video4', 'Видеокружок · до 20 секунд', '', 'Globe2') +
      R4('stickers4', 'Стикеры', '', 'ThumbsUp') +
      R4('timed4', 'Отложить текст', 'schedule', 'Calendar') +
      R4('timed4', 'Исчезающий текст', 'vanish', 'Trash2') +
      (r.peer ? R4('secret4', 'Зашифрованный текст', '', 'LockKeyhole') : '') +
      R4('format4', 'Форматирование', '', 'Pencil') +
      (r.title && r.kind !== 'saved' ? row('poll', 'CheckCheck', 'Создать опрос') : '') +
      '<p class="hint">Фото JPG, PNG и WebP до 12 МБ сжимаются перед отправкой. Другие файлы до 2 МБ.</p>',
  )
}
actions.share = async (id) => {
  const link = new URL(location.pathname, location.origin)
  link.searchParams.set('chat', id)
  await navigator.clipboard.writeText(link.href)
  info('Ссылка скопирована')
}
async function followLink() {
  const link = new URL(location.href)
  const id = link.searchParams.get('chat') || sessionStorage.getItem('sanek-invite')
  if (!id || !/^[a-f0-9-]{36}$/.test(id)) return
  link.searchParams.delete('chat')
  history.replaceState(null, '', link.href)
  sessionStorage.removeItem('sanek-invite')
  const r = await rpc('community', { target: id })
  if (!r) return info('Ссылка недоступна')
  if (r.joined) return select(id)
  popup(
    'Приглашение',
    `<div class="identity">${badge(r)}<h2>${E(r.title)}</h2><small>${kind(r)} · ${r.amount}</small></div>${primary('join', r.kind === 'channel' ? 'Подписаться' : 'Вступить в группу', id)}`,
  )
}
let alerts = localStorage.getItem('sanek-notify') === '1'
actions.alerts = async () => {
  if (!alerts) {
    if (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted')
      return info('Уведомления недоступны. Проверьте разрешения браузера.')
  }
  alerts = !alerts
  localStorage.setItem('sanek-notify', alerts ? '1' : '0')
  actions.section51('3')
}
function notifyChats(next) {
  if(desktop57&&!document.hasFocus()&&rooms.length&&next.some(r=>r.unread&&!r.muted&&r.sender!==me&&r.latest>(rooms.find(x=>x.id===r.id)?.latest||0)))window.chrome.webview.postMessage('message')
  if(desktop57)return
  if (
    !alerts ||
    !document.hidden ||
    !rooms.length ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  )
    return
  for (const r of next) {
    const old = rooms.find((x) => x.id === r.id)
    if (!r.unread || r.muted || r.sender === me || r.latest <= (old?.latest || 0)) continue
    try {
      const alert = new Notification('SANEK · ' + title(r), { body: 'Новое сообщение', tag: 'sanek-' + r.id })
      alert.onclick = () => {
        window.focus()
        modal.close()
        select(r.id)
        alert.close()
      }
    } catch {}
  }
}

let verified4 = [],
  site4 = {},
  folder4 = ''
const ctl4 = (op, args = {}) => rpc('control4', { op, ...args })
const ext4 = (op, args = {}) => rpc('extra4', { op, ...args })
const R4 = (op, label, id = '', icon = 'Users') => row(op, icon, label, id)
const mark4 = (id) =>
  verified4.includes(id) ? '<span style="color:#57baff" title="Подтверждён"> ✓</span>' : ''
const code4 = (s) => '<p class="about" style="overflow-wrap:anywhere;user-select:all">' + E(s) + '</p>'
const invite4 = new URL(location.href).searchParams.get('invite')
if (invite4) sessionStorage.setItem('invite4', invite4)
async function init4() {
  site4 = await ctl4('status')
  verified4 = await ctl4('verified')
  let sessions5 = demo ? [] : await ext4('sessions').catch(() => [])
  const tick = async () => {
    if (!demo) {
      const recent = await ext4('sessions').catch(() => null)
      if (recent) {
        if (recent.some((s) => !sessions5.some((t) => t.created === s.created)))
          info('Новый вход в аккаунт. Проверьте раздел «Устройства»')
        sessions5 = recent
      }
    }
    try {
      await rpc('tick4')
      const fresh = await hub('config')
      if (!site4.manager && Date.parse(fresh.paused) > Date.now()) location.reload()
      config5 = fresh
      verified4 = await ctl4('verified')
    } catch {}
  }
  setInterval(() => {
    if (messages.some((m) => m.vanish && Date.parse(m.vanish) <= Date.now())) {
      messages = messages.filter((m) => !m.vanish || Date.parse(m.vanish) > Date.now())
      paint()
      schedule()
    }
  }, 1000)
  tick()
  setInterval(tick, 30000)
}
actions.mention = async (tag) => {
  const x = await ctl4('resolve', { val: tag })
  if (!x) return info('Ник не найден или чат закрыт')
  if (x.person) {
    if (x.person === me) return actions.profile(me)
    await people([x.person])
    return actions.dm(x.person)
  }
  if (x.joined) return select(x.dest)
  return actions.join(x.dest)
}
actions.invite4 = (target) =>
  popup('Приглашение', primary('redeem4', 'Вступить или отправить заявку', target))
actions.redeem4 = async (target) => {
  const dest = await ctl4('redeem', { target })
  modal.close()
  if (dest) return select(dest)
  info('Заявка отправлена')
}
actions.report4 = async (key) => {
  const m = key.startsWith('#') ? findMsg(key.slice(1)) : null
  const reason = prompt('Что произошло? От 2 до 450 символов')?.trim()
  if (!reason || reason.length < 2) return
  await ctl4('report', {
    target: m?.sender || (!key.startsWith('#') && key) || null,
    dest: m || !key ? current : null,
    val: (m ? 'Сообщение №' + m.id + ' · ' : '') + reason.slice(0, 450),
  })
  modal.close()
  info('Жалоба отправлена модераторам')
}

let adminTab = 'home',
  adminQuery = '',
  adminRequest = 0
const roleNames = { owner: 'Владелец', admin: 'Администратор', mod: 'Модератор', user: 'Пользователь' }
actions.uid41 = async () => {
  try {
    await navigator.clipboard.writeText(me)
    info('UID скопирован')
  } catch {
    popup('Мой UID', code4(me))
  }
}
actions.admin41 = async (tab) => {
  const request = ++adminRequest
  const [s, d, verified] = await Promise.all([ctl4('status'), ctl4('dashboard'), ctl4('verified')])
  if (request !== adminRequest || !s.manager) return
  site4 = s
  verified4 = verified
  adminTab = tab || 'home'
  const flags = d.flags || [],
    rules = d.rules || []
  const tabs = {
    home: 'Обзор',
    users: 'Люди',
    flags: 'Жалобы · ' + flags.length + (flags.length === 50 ? '+' : ''),
    rules: 'Ограничения · ' + rules.length,
  }
  const button = (op, label, id = '', cls = '') =>
    `<button class="adbtn ${cls}" ${act(op, id)}>${E(label)}</button>`
  const manage = (x) => (x && x !== me ? button('manage4', 'Управлять', ':' + x) : '')
  const report = (x) =>
    `<article><div><small>№ ${E(x.id)} · ${E([x.nick ? '@' + x.nick : '', x.title || x.dest].filter(Boolean).join(' · ') || 'Жалоба')}</small><p>${E(x.detail)}</p></div><footer>${manage(x.target)}${button('close4', 'Закрыть жалобу', x.id)}</footer></article>`
  const card = (label, value, ico) =>
    `<div><small>${I(ico, 16)}${label}</small><strong>${Number(value).toLocaleString('ru')}</strong></div>`
  let body = ''
  if (adminTab === 'home') {
    body =
      R4('center5', 'Сайт и поддержка', '', 'Settings2') +
      `<section class="adstats">${card('Пользователи', d.users, 'Users')}${card('Онлайн ≈', d.online, 'Globe2')}${card('Новые за сутки', d.fresh, 'UserPlus')}${card('Сообщения', d.posts, 'MessageCircle')}${card('За сутки', d.today, 'Send')}${card('Чаты', d.rooms, 'MessagesSquare')}</section>
 <div class="adline"><b>Последние жалобы</b>${button('admin41', 'Все жалобы', 'flags')}</div>${flags.slice(0, 3).map(report).join('') || empty('Открытых жалоб нет')}`
  } else if (adminTab === 'flags') body = flags.map(report).join('') || empty('Все жалобы обработаны')
  else if (adminTab === 'rules')
    body =
      rules
        .map(
          (x) =>
            `<article><div><b>@${E(x.nick)}</b> · ${x.kind === 'ban' ? 'Блокировка' : 'Запрет писать'}<p>${E(x.reason)}</p></div>${manage(x.id)}</article>`,
        )
        .join('') || empty('Активных ограничений нет')
  else
    body = `<input type="search" id="adquery" placeholder="Имя или @ник" aria-label="Поиск пользователей" maxlength="60" value="${E(adminQuery)}"><div id="adpeople"></div>`
  popup(
    'Администрирование',
    `<div class="adline"><small>${roleNames[s.role]} · ${E(nick(me))}</small>${btn('admin41', 'RefreshCw', 'Обновить', adminTab)}</div><div class="adtabs">${Object.entries(
      tabs,
    )
      .map(([k, t]) => button('admin41', t, k, k === adminTab ? 'chosen' : ''))
      .join('')}</div>${body}`,
    'admin41',
  )
  if (adminTab !== 'users') return
  const field = $('#adquery'),
    results = $('#adpeople')
  let timer,
    revision = 0
  async function search() {
    const n = ++revision
    adminQuery = field.value
    results.innerHTML = empty('Поиск…')
    try {
      const list = await rpc('directory_v3', { term: adminQuery.trim().replace(/^@/, '') })
      if (n !== revision || !field.isConnected) return
      results.innerHTML =
        list
          .map((p) => {
            profiles.set(p.id, p)
            const rule = rules.find((x) => x.id === p.id)
            return `<article>${avatar(p.id)}<div><b>${E(p.display_name)}${mark4(p.id)}</b><small>@${E(p.nick)}${p.id === me ? ' · Вы' : rule?.kind === 'ban' ? ' · Бан' : rule ? ' · Мут' : ''}</small></div>${manage(p.id)}</article>`
          })
          .join('') || empty('Пользователь не найден')
      if (list.length === 60) results.innerHTML += empty('Показаны первые 60. Уточните запрос.')
    } catch (err) {
      if (n === revision) results.innerHTML = empty('Не удалось загрузить список. Повторите поиск.')
    }
  }
  field.oninput = () => {
    revision++
    clearTimeout(timer)
    timer = setTimeout(search, 260)
  }
  field.focus()
  await search()
}

actions.panel4 = async (id) => {
  if (!id) {
    adminQuery = ''
    return actions.admin41('home')
  }
  const dest = id || null,
    s = await ctl4('status', { dest }),
    r = rooms.find((x) => x.id === dest)
  let html = s.handle ? code4('@' + s.handle) : ''
  if (s.owner)
    html +=
      R4('owners5', 'Владельцы', dest) +
      R4('handle4', 'Изменить @ник', dest, 'Pencil') +
      R4('slow4', 'Медленный режим · ' + s.slow + ' с', dest, 'Calendar')
  if (s.manager) {
    const d = await ctl4('dashboard', { dest })
    html += `<p class="hint">Участников ${d.users} · Сообщений ${d.posts} · За сутки ${d.today}${dest ? '' : ' · Чатов ' + d.rooms + ' · Онлайн ≈ ' + d.online + ' · Новых за сутки ' + d.fresh}</p>`
    if (dest)
      html +=
        code4(
          'Читателей за всё время · ' +
            d.readers +
            ' · Реакций · ' +
            d.reactions +
            ' · Комментариев · ' +
            d.comments,
        ) + R4('link4', 'Создать приглашение', id, 'Link')
    if (s.owner && r?.kind === 'channel') html += R4('bot4', 'Бот для публикаций', id, 'Megaphone')
    html += R4('manage4', 'Управление по @нику', id, 'ShieldBan')
    for (const x of d.pending || [])
      html +=
        code4('Заявка @' + x.nick) +
        R4('decide4', 'Принять', id + ':' + x.id + ':yes', 'Check') +
        R4('decide4', 'Отклонить', id + ':' + x.id + ':no', 'X')
    for (const x of d.rules || [])
      html +=
        code4('@' + x.nick + ' · ' + x.kind + ' · ' + x.reason) + R4('manage4', 'Управлять', id + ':' + x.id)
    for (const x of d.flags || [])
      html +=
        code4([x.nick ? '@' + x.nick : '', x.title || x.dest, x.detail].filter(Boolean).join(' · ')) +
        (x.nick ? R4('manage4', 'Управлять @' + x.nick, ':' + x.target) : '') +
        R4('close4', 'Закрыть жалобу', x.id, 'Check')
  }
  if (dest) html += R4('report4', 'Пожаловаться на чат', '', 'ShieldBan')
  popup(r ? title(r) : 'Администрирование', html)
}
actions.close4 = async (mid) => {
  await ctl4('close', { mid: Number(mid) })
  await actions.admin41('flags')
}
actions.decide4 = async (key) => {
  const [dest, target, val] = key.split(':')
  await ctl4('decide', { dest, target, val })
  await actions.panel4(dest)
}
actions.manage4 = async (key) => {
  let [id, target] = key.split(':'),
    dest = id || null
  if (!target) {
    const val = prompt('Ник пользователя')?.trim().replace(/^@/, '')
    if (!val) return
    target = (await ctl4('resolve', { val }))?.person
  }
  if (!target || target === me) return info('Выберите другого пользователя')
  const s = await ctl4('status', { dest })
  await people([target])
  const list = {
    mute: 'Запретить писать',
    ban: 'Заблокировать',
    clear: dest ? 'Снять ограничения или права в группе' : 'Снять ограничения',
  }
  if (s.owner) list.admin = 'Назначить администратором группы'
  if (!dest && ['owner', 'admin'].includes(s.role))
    list.verify = verified4.includes(target) ? 'Снять галочку' : 'Выдать галочку'
  if (!dest && s.role === 'owner')
    Object.assign(list, {
      admin: 'Администратор сайта',
      mod: 'Модератор сайта',
      user: 'Обычный пользователь',
    })
  popup(
    nick(target) + ' · ' + (dest ? 'чат' : 'весь сайт'),
    (dest ? '' : R4('admin41', 'Назад к панели', adminTab, 'ArrowLeft')) +
      Object.entries(list)
        .map(([op, label]) => R4('rule4', label, [id, target, op].join(':'), 'ShieldBan'))
        .join(''),
  )
}
actions.rule4 = async (key) => {
  const [id, target, op] = key.split(':'),
    dest = id || null
  let val = '',
    extra = 0
  if (['ban', 'mute'].includes(op)) {
    val = prompt('Причина')?.trim()
    if (!val) return
    const n = prompt('Срок в минутах, 0 — бессрочно', '60')
    if (!n?.trim()) return
    extra = Number(n)
    if (!Number.isInteger(extra) || extra < 0) return info('Проверьте срок')
  }
  if (!dest && ['admin', 'mod', 'user'].includes(op)) {
    if (!confirm('Сменить роль ' + nick(target) + ' на ' + op + '?')) return
    await ctl4('role', { target, val: op })
  } else await ctl4(op, { dest, target, val, extra })
  verified4 = await ctl4('verified')
  if (id) await actions.panel4(id)
  else await actions.admin41(adminTab)
  info('Сохранено')
}
actions.handle4 = async (dest) => {
  const val = prompt(
    '3–24 символа · a–z, 0–9 и _ · пусто для удаления',
    (await ctl4('status', { dest })).handle || '',
  )
  if (val === null) return
  await ctl4('handle', { dest, val: val.trim().replace(/^@/, '') })
  await actions.panel4(dest)
}
actions.slow4 = async (dest) => {
  const n = prompt('Пауза между сообщениями в секундах от 0 до 3600', '10')
  if (!n) return
  await ctl4('slow', { dest, extra: Number(n) })
  await actions.panel4(dest)
}
actions.link4 = async (dest) => {
  const n = prompt('Число использований от 1 до 500', '10')
  if (!n) return
  const h = Number(prompt('Срок ссылки в часах от 1 до 168', '24'))
  if (!Number.isInteger(h) || h < 1 || h > 168) return info('Проверь срок')
  const token = await ctl4('link', {
    dest,
    mid: h,
    extra: Number(n),
    val: confirm('Принимать по заявкам? Отмена — свободный вход по ссылке.') ? 'ask' : 'instant',
  })
  popup('Приглашение · ' + h + ' ч', code4(location.origin + location.pathname + '?invite=' + token))
}
actions.bot4 = (id) =>
  popup(
    'Бот канала',
    R4('token4', 'Выпустить новый токен', id, 'Link') + R4('token4', 'Отключить', id + ':off', 'X'),
  )
actions.token4 = async (key) => {
  if (!confirm('Предыдущий токен перестанет работать. Продолжить?')) return
  const [dest, off] = key.split(':'),
    secret = await ext4(off ? 'revoke' : 'bot', { dest })
  if (off) {
    modal.close()
    return info('Бот отключён')
  }
  popup(
    'Секрет бота',
    '<p>Храни токен только на сервере бота. POST на /rest/v1/rpc/bot_post4 в Supabase с заголовками apikey (публичный ключ) и Content-Type application/json.</p>' +
      code4(JSON.stringify({ secret, content: 'Привет' })),
  )
}
actions.sessions4 = async () => {
  const sessions = await ext4('sessions')
  popup(
    'Устройства',
    sessions
      .map((x) => code4(new Date(x.created).toLocaleString() + ' · ' + (x.device || 'Браузер')))
      .join('') + (!demo ? primary('others4', 'Выйти на остальных устройствах') : 'Демо без авторизации'),
  )
}
actions.others4 = async () => {
  if (!confirm('Завершить остальные сеансы?')) return
  const { error } = await db.auth.signOut({ scope: 'others' })
  if (error) throw error
  modal.close()
  info('Обновление остальных сессий отключено')
}
actions.comments4 = async (key) => {
  const [id, dest = current] = key.split(':')
  const list = await ext4('comments', { dest, mid: Number(id) })
  popup(
    'Комментарии',
    `<input id="comment4" maxlength="800" placeholder="Написать комментарий">${primary('comment4', 'Отправить', id + ':' + dest)}` +
      list.map((x) => code4('@' + x.nick + ' · ' + time(x.created) + ' · ' + x.body)).join(''),
  )
}
actions.comment4 = async (key) => {
  const [id, dest] = key.split(':')
  await ext4('comment', { dest, mid: Number(id), val: $('#comment4').value })
  await actions.comments4(key)
}

const local4 = (k) => JSON.parse(localStorage.getItem('sanek4-' + me + k) || '[]')
const save4 = (k, x) => localStorage.setItem('sanek4-' + me + k, JSON.stringify(x))
actions.folders4 = () => {
  const items = [...new Set(local4('folders').map((x) => x[1]))]
  popup(
    folder4 ? 'Папка · ' + folder4 : 'Папки на устройстве',
    R4('filter4', 'Все чаты') +
      items.map((x) => R4('filter4', x, x)).join('') +
      '<p class="hint">Чтобы добавить чат, выбери «В папку» в меню чата.</p>',
  )
}
actions.filter4 = (id) => {
  folder4 = id
  tab = 'all'
  modal.close()
  renderList()
}
actions.folder4 = () => {
  const list = local4('folders'),
    n = prompt('Имя папки · пусто для удаления из папки', list.find((x) => x[0] === current)?.[1] || '')
  if (n === null) return
  save4('folders', [
    ...list.filter((x) => x[0] !== current),
    ...(n.trim() ? [[current, n.trim().slice(0, 30)]] : []),
  ])
  actions.filter4('')
  info('Сохранено на этом устройстве')
}
actions.stories4 = async () => {
  const list = await ext4('stories')
  popup(
    'Истории · 24 часа',
    R4('story4', 'Опубликовать для всех', '', 'SquarePen') +
      list
        .map(
          (x) =>
            `<article class="story4"><b>@${E(x.nick)}</b> · ${time(x.created)}${x.person === me ? btn('delstory4', 'Trash2', 'Удалить', x.id) : ''}${safePhoto(x.photo) ? `<img src="${x.photo}" alt="История">` : ''}${code4(x.body)}</article>`,
        )
        .join(''),
  )
}
actions.story4 = () =>
  popup(
    'Новая история',
    '<textarea id="story4" maxlength="300" placeholder="Текст истории"></textarea><input type="file" id="picture4" accept="image/jpeg,image/png,image/webp">' +
      primary('poststory4', 'Опубликовать на 24 часа'),
  )
actions.poststory4 = async () => {
  const f = $('#picture4').files[0]
  await ext4('story', { val: $('#story4').value, pic: f ? await encode(f) : null })
  await actions.stories4()
}
actions.delstory4 = async (val) => {
  await ext4('deleteStory', { val })
  if (modal.open) await actions.stories4()
}
actions.queue4 = async () => {
  const list = await ext4('queue')
  popup(
    'Отложенные',
    list
      .map(
        (x) =>
          code4(new Date(x.at_time).toLocaleString() + ' · ' + x.body) + R4('cancel4', 'Отменить', x.id, 'X'),
      )
      .join('') || empty('Нет запланированных сообщений'),
  )
}
actions.cancel4 = async (val) => {
  await ext4('cancel', { val })
  if (modal.open) await actions.queue4()
}
actions.timed4 = (op) =>
  popup(
    op === 'schedule' ? 'Отправить позднее' : 'Удалить в указанное время',
    `<textarea id="timed4" maxlength="4000" placeholder="Текст сообщения">${E(input().value)}</textarea><input type="datetime-local" id="when4"><p class="hint">Местное время · ${op === 'schedule' ? 'до 90 дней' : 'до 7 дней'}</p>${primary('sendtime4', op === 'schedule' ? 'Запланировать' : 'Отправить', op + ':' + current)}`,
  )
actions.sendtime4 = async (key) => {
  const [op, dest] = key.split(':'),
    val = $('#timed4').value.trim(),
    d = new Date($('#when4').value)
  if (!val || !Number.isFinite(+d)) return info('Укажи текст и время')
  await ext4(op, { dest, val, at_time: d.toISOString() })
  if (dest === current && input().value.trim() === val) {
    input().value = ''
    input().dispatchEvent(new Event('input', { bubbles: true }))
  }
  modal.close()
  info(op === 'schedule' ? 'Запланировано' : 'Отправлено')
  await refresh(true)
}
actions.stickers4 = () => {
  const packs = local4('stickers')
  popup(
    'Стикеры на устройстве',
    '<input id="pack4" placeholder="Название набора" maxlength="24"><input type="file" id="sticker4" accept="image/png,image/webp,image/jpeg">' +
      R4('addstick4', 'Добавить в набор', '', 'SquarePen') +
      [...new Set(packs.map((x) => x[0]))]
        .map(
          (n) =>
            code4(n) +
            packs
              .map(([name, src], i) =>
                n === name && safePhoto(src)
                  ? `<button ${act('stick4', i)}><img width="72" alt="Отправить" src="${src}"></button>${btn('delstick4', 'X', 'Удалить', i)}`
                  : '',
              )
              .join(''),
        )
        .join(''),
  )
}
actions.addstick4 = async () => {
  const n = $('#pack4').value.trim() || 'Мои'
  const image = await encode($('#sticker4').files[0], true)
  save4('stickers', [[n, image], ...local4('stickers')])
  actions.stickers4()
}
actions.delstick4 = (i) => {
  save4(
    'stickers',
    local4('stickers').filter((_, j) => j !== +i),
  )
  actions.stickers4()
}
actions.stick4 = async (i) => {
  await rpc('send_post', {
    dest: current,
    request_id: uid(),
    txt: '🎨',
    image_data: local4('stickers')[i][1],
  })
  modal.close()
  await refresh(true)
}
actions.video4 = () => {
  modal.close()
  return record(true)
}
actions.reveal4 = (_, el) => el.classList.toggle('uncovered4')
actions.blur4 = () => {
  if (!upload?.image) return info('Сначала прикрепи фотографию')
  upload.hidden = !upload.hidden
  modal.close()
  info(upload.hidden ? 'Фото под спойлером' : 'Фото открыто')
}
actions.format4 = () =>
  popup('Оформление текста', code4('**жирный**   _курсив_   ~~зачёркнутый~~   `код`   ||спойлер||'))
const preview4 = (s) =>
  s?.startsWith('S4.') ? '🔒 Зашифрованный текст' : s?.replace(/\|\|.*?(?:\|\||$)/gs, '[Спойлер]')
const fmt4 = (s) =>
  E(s).replace(/\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|`([^`\n]+)`|_([^_\n]+)_/g, (_, b, t, c, i) =>
    b
      ? '<strong>' + b + '</strong>'
      : t
        ? '<s>' + t + '</s>'
        : c
          ? '<code>' + c + '</code>'
          : '<em>' + i + '</em>',
  )
actions.speech4 = async (id) => {
  const S = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!S || !HTMLMediaElement.prototype.captureStream)
    return info('Распознавание аудиодорожки недоступно в браузере')
  if (
    !confirm('Браузер может отправить голосовое сообщение сервису распознавания. Разрешить для этой записи?')
  )
    return
  const m = findMsg(id)
  if (!blobs.has(m.id)) await actions.getFile(id)
  const audio = $('[data-mid="' + m.id + '"] audio')
  if (!audio) return info('Запись недоступна')
  audio.pause()
  audio.currentTime = 0
  const recognition = new S()
  recognition.lang = 'ru-RU'
  recognition.continuous = true
  let result = ''
  recognition.onresult = (e) => {
    result = Array.from(e.results, (x) => x[0].transcript).join(' ')
  }
  recognition.onerror = (e) => info('Распознавание недоступно · ' + e.error)
  recognition.onend = () => {
    if (result) popup('Расшифровка', code4(result))
  }
  const track = audio.captureStream().getAudioTracks()[0]
  if (!track) return info('Нет аудиодорожки')
  recognition.start(track)
  audio.onended = () => recognition.stop()
  modal.close()
  await audio.play()
}
const base4 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const unbase4 = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0))
actions.secret4 = (id) => {
  popup(
    'Шифрование текста',
    '<p>Передай общий ключ собеседнику лично. Ключ не сохраняется. Никогда не отправляй его в чат. Вложения и обычные сообщения не шифруются этим режимом.</p><input type="password" id="pass4" autocomplete="off" placeholder="Общий ключ">' +
      (id
        ? ''
        : R4('gen4', 'Создать ключ', '', 'LockKeyhole') +
          '<textarea id="secret4" maxlength="2200" placeholder="Секретное сообщение"></textarea>') +
      primary('crypt4', id ? 'Прочитать' : 'Зашифровать и отправить', id),
  )
}
actions.gen4 = () => {
  const i = $('#pass4')
  i.type = 'text'
  i.value = base4(crypto.getRandomValues(new Uint8Array(32)))
  i.select()
}
actions.crypt4 = async (id) => {
  const dest = current,
    raw = $('#pass4').value.trim(),
    body = id ? findMsg(id)?.body : $('#secret4').value
  if (!body || !room()?.peer || !/^[\w+/]{43}=$/.test(raw)) return info('Проверь ключ и текст')
  const key = await crypto.subtle.importKey('raw', unbase4(raw), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const params = {
    name: 'AES-GCM',
    additionalData: new TextEncoder().encode(dest),
    iv: id ? unbase4(body.split('.')[1]) : crypto.getRandomValues(new Uint8Array(12)),
  }
  if (id) {
    try {
      const plain = await crypto.subtle.decrypt(params, key, unbase4(body.split('.')[2]))
      return popup('Личное сообщение', code4(new TextDecoder().decode(plain)))
    } catch {
      return info('Не удалось расшифровать')
    }
  }
  if (new TextEncoder().encode(body).length > 2950) return info('Сократи текст до 2950 байт')
  const cipher = await crypto.subtle.encrypt(params, key, new TextEncoder().encode(body))
  await rpc('send_post', { dest, request_id: uid(), txt: 'S4.' + base4(params.iv) + '.' + base4(cipher) })
  modal.close()
  await refresh(true)
}

let topic5 = ''
actions.topics5 = () =>
  popup(
    'Темы в загруженных сообщениях',
    R4('topic5', 'Все темы') +
      R4('topic5', 'Новая тема', '+') +
      [...new Set(messages.map((m) => m.body.match(/^#([а-яёa-z0-9_]{1,32}) /i)?.[1]).filter(Boolean))]
        .map((t) => R4('topic5', '#' + t, t))
        .join(''),
  )
actions.topic5 = (v) => {
  if (v === '+') v = prompt('Имя темы без пробелов')
  if (v === null) return
  if (v && !/^[а-яёa-z0-9_]{1,32}$/i.test(v)) return info('До 32 букв, цифр или _')
  topic5 = v
  modal.close()
  paint()
}
actions.official5 = async () => {
  const dest = current,
    val = prompt('Текст публикации от имени сообщества. Автор остаётся виден.')
  if (!val) return
  await hub('official', { dest, val })
  modal.close()
  await refresh(true)
}
actions.privacy5 = async (val) => {
  await hub('privacy', { val })
  await actions.gallery5(me)
}
let config5 = {},
  install5
const hub = (op, args = {}) => rpc('hub5', { op, ...args })
const pick5 = async () => {
  const val = prompt('Введите @ник')?.trim().replace(/^@/, '')
  if (!val) return
  const id = (await ctl4('resolve', { val }))?.person
  if (!id) throw Error('Пользователь не найден')
  return id
}
const badge5 = (id) => {
  const b = config5.badges?.[id]
  return b ? `<b class="tone${Number(b[1])}"> · ${E(b[0])}</b>` : ''
}
actions.center5 = () => actions.section51('4')
actions.options5 = async () => {
  const val = prompt('Объявление при входе', config5.notice || '')
  if (val === null) return
  const n = prompt('Пауза сайта в минутах от 1 до 1440. 0 — открыть сайт', '0')
  if (!n?.trim()) return
  if (!Number.isInteger(+n) || +n < 0 || +n > 1440) return info('Проверьте время')
  await hub('options', { num: +n, val })
  location.reload()
}
actions.badge5 = async () => {
  const target = await pick5()
  if (!target) return
  const val = prompt('Отображаемая роль до 24 символов. Пусто — удалить. Права меняются в админке.')
  if (val === null) return
  const n = prompt('0 обычный · 1 сиреневый · 2 зелёный · 3 розовый · 4 голубой', '1')
  if (!n) return
  await hub('badge', { target, val, num: +n })
  config5 = await hub('config')
  modal.close()
  paint()
}
actions.owners5 = (id) =>
  popup(
    'Владение группой',
    R4('owner5', 'Добавить совладельца', id + ':co') +
      R4('owner5', 'Отозвать права совладельца', id + ':unco') +
      R4('owner5', 'Передать владение', id + ':transfer') +
      '<p>Совладелец управляет модерацией, приглашениями, ником и медленным режимом.</p>',
  )
actions.owner5 = async (key) => {
  const [dest, op] = key.split(':'),
    target = await pick5()
  if (!target) return
  await people([target])
  if (
    !confirm(
      (op === 'transfer' ? 'Передать владение и потерять права создателя? ' : 'Изменить права? ') +
        nick(target),
    )
  )
    return
  await hub(op, { dest, target })
  modal.close()
  await refresh(true)
  info('Сохранено')
}
actions.help5 = async () => {
  const rows = await hub('help')
  popup(
    'Поддержка',
    primary('ticket5', 'Новое обращение или апелляция') +
      rows
        .map(
          (x) =>
            code4('#' + x.id + ' @' + x.nick + ' · ' + x.body) +
            (x.answer
              ? code4('Ответ · ' + x.answer)
              : site4.manager
                ? R4('ticket5', 'Ответить', x.id)
                : empty('Ожидает ответа')),
        )
        .join(''),
  )
}
actions.ticket5 = async (id) => {
  const val = prompt(id ? 'Ответ поддержки' : 'Опишите проблему или причину апелляции. Не указывайте пароли.')
  if (!val) return
  await hub(id ? 'answer' : 'ask', { num: +id, val })
  await actions.help5()
}
actions.discover5 = async () =>
  popup(
    'Популярные каналы',
    (await hub('discover'))
      .map((x) => R4('join', x.title + ' · ' + x.amount + ' · Подписаться', x.id, 'Megaphone'))
      .join('') || empty('Новых каналов пока нет'),
  )
actions.gallery5 = async (target) => {
  const c = await hub('card', { target })
  if (!c) return
  popup(
    'Профиль № ' + c.number,
    (c.song
      ? code4('♫ ' + c.song) + (webAddress(c.song) ? R4('openLink', 'Открыть трек', c.song, 'Link') : '')
      : '') +
      (target === me
        ? R4('privacy5', c.hidden?.[0] ? 'Показать музыку всем' : 'Скрыть музыку', 'song') +
          R4('privacy5', c.hidden?.[1] ? 'Показать фото всем' : 'Скрыть фото', 'pics') +
          R4('song5', 'Музыка · название или ссылка') +
          '<input type="file" id="pic5" accept="image/jpeg,image/png,image/webp">' +
          primary('add5', 'Добавить фото · последние пять')
        : '') +
      (c.pics || [])
        .map((src, i) =>
          safePhoto(src)
            ? `<img class="gallery5" alt="Фото профиля" src="${src}">${target === me ? R4('remove5', 'Удалить', i + 1, 'Trash2') : ''}`
            : '',
        )
        .join(''),
  )
}
actions.song5 = async () => {
  const val = prompt('Название или HTTPS-ссылка на песню. Пусто — удалить')
  if (val === null) return
  await hub('song', { val })
  await actions.gallery5(me)
}
actions.add5 = async () => {
  await hub('pic', { val: await encode($('#pic5').files[0], true) })
  await actions.gallery5(me)
}
actions.remove5 = async (n) => {
  await hub('removePic', { num: +n })
  await actions.gallery5(me)
}
const wallpaper5 = (id) => {
  const t = $('.thread')
  if (t) t.dataset.wall = localStorage.getItem('wall5' + me + id) || ''
}
actions.wall5 = () =>
  popup(
    'Оформление чата',
    ['Системное', 'Северное сияние', 'Закат', 'Океан'].map((x, i) => R4('theme5', x, i, 'Palette')).join(''),
  )
actions.theme5 = (n) => {
  localStorage.setItem('wall5' + me + current, n)
  wallpaper5(current)
  modal.close()
}
actions.album5 = () =>
  popup(
    'Фото',
    '<input id="files5" type="file" multiple accept="image/jpeg,image/png,image/webp"><p>До 8 фото подряд. Можно нарисовать пометки на первом снимке.</p>' +
      R4('draw5', 'Рисовать на первом фото', '', 'Pencil') +
      '<div id="canvas5"></div>' +
      primary('send5', 'Отправить фотографии', current),
  )
actions.draw5 = async () => {
  const f = $('#files5').files[0],
    im = new Image()
  im.src = await encode(f)
  await im.decode()
  const c = document.createElement('canvas')
  c.width = im.width
  c.height = im.height
  c.className = 'gallery5'
  $('#canvas5').replaceChildren(c)
  const ctx = c.getContext('2d')
  ctx.drawImage(im, 0, 0)
  ctx.strokeStyle = '#ff365b'
  ctx.lineWidth = Math.max(3, c.width / 120)
  ctx.lineCap = 'round'
  c.onpointerdown = (e) => {
    c.setPointerCapture(e.pointerId)
    ctx.beginPath()
    ctx.moveTo((e.offsetX * c.width) / c.clientWidth, (e.offsetY * c.height) / c.clientHeight)
  }
  c.onpointermove = (e) => {
    if (c.hasPointerCapture(e.pointerId)) {
      ctx.lineTo((e.offsetX * c.width) / c.clientWidth, (e.offsetY * c.height) / c.clientHeight)
      ctx.stroke()
    }
  }
  $('#files5').onchange = () => c.remove()
}
actions.send5 = async (dest) => {
  const files = [...$('#files5').files],
    c = $('#canvas5 canvas')
  if (!files.length || files.length > 8) return info('Выберите 1–8 фото')
  if (c) files[0] = await new Promise((ok) => c.toBlob(ok, 'image/png'))
  const pics = await Promise.all(files.map((f) => encode(f)))
  modal.close()
  for (const image_data of pics) await rpc('send_post', { dest, txt: '📷', request_id: uid(), image_data })
  await refresh(true)
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install5 = e
})
const vapid5 = ''
actions.push5 = async () => {
  if (!vapid5) return info('Владелец ещё не подключил сервер уведомлений')
  const reg = await navigator.serviceWorker?.getRegistration()
  if (!reg?.pushManager) return info('Push недоступен в этом браузере')
  const old = await reg.pushManager.getSubscription()
  if (old) {
    if (confirm('Отключить push на устройстве?')) {
      await rpc('push5', { sub: old.toJSON(), enabled: false })
      await old.unsubscribe()
      info('Отключено')
    }
    return
  }
  if ((await Notification.requestPermission()) !== 'granted') return
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: unbase4(vapid5.replaceAll('-', '+').replaceAll('_', '/')),
  })
  try {
    await rpc('push5', { sub: sub.toJSON(), enabled: true })
    info('Push включены')
  } catch (e) {
    await sub.unsubscribe()
    throw e
  }
}
actions.install5 = async () => {
  if (install5) {
    await install5.prompt()
    install5 = null
  } else
    popup(
      'Установка',
      '<p>Открой меню Chrome или Edge и выбери установку приложения. В Safari на iPhone нажми «Поделиться» → «На экран Домой».</p>',
    )
}
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('./sw.js').catch(() => {})
actions.archive5 = () =>
  popup(
    'Офлайн-копия',
    R4('read5', 'Открыть копию') +
      R4('erase5', 'Удалить копию', '', 'Trash2') +
      '<p>Хранится один снимок текста на устройстве. Удалённые позже сообщения останутся в копии.</p>',
  )
actions.erase5 = () => {
  localStorage.removeItem('offline5')
  modal.close()
}
async function archiveKey5(salt) {
  const pass = prompt('Пароль копии от 10 символов. Не используй пароль аккаунта.')
  if (!pass || pass.length < 10) throw Error('Нужен пароль от 10 символов')
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    k,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
actions.save5 = async () => {
  if (!confirm('Сохранить текст загруженных сообщений на устройстве? Предыдущая копия будет заменена.'))
    return
  const text = messages
    .filter((m) => !m.vanish)
    .map((m) => name(m.sender) + ' · ' + time(m.sent) + '\n' + m.body)
    .join('\n\n')
    .slice(-40000)
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    k = await archiveKey5(salt)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text))
  localStorage.setItem('offline5', JSON.stringify([[...salt], [...iv], [...new Uint8Array(encrypted)]]))
  modal.close()
  info('Копия сохранена')
}
actions.read5 = async () => {
  const raw = localStorage.getItem('offline5')
  if (!raw) return info('Нет копии')
  const [salt, iv, bytes] = JSON.parse(raw),
    k = await archiveKey5(new Uint8Array(salt))
  try {
    popup(
      'Офлайн',
      `<pre class="archive5">${E(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(iv) }, k, new Uint8Array(bytes))))}</pre>`,
    )
  } catch {
    info('Неверный пароль или повреждённая копия')
  }
}
async function gate5() {
  try {
    site4 = await ctl4('status')
  } catch (err) {
    app.innerHTML =
      '<div class="boot">' +
      code4(message(err)) +
      primary('help5', 'Поддержка и апелляция') +
      R4('logout', 'Выйти') +
      '</div>'
    return false
  }
  config5 = await hub('config')
  if (!site4.manager && Date.parse(config5.paused) > Date.now()) {
    const countdown = () => {
      const left = Math.ceil((Date.parse(config5.paused) - Date.now()) / 1000)
      if (left <= 0) return location.reload()
      app.innerHTML =
        '<div class="boot">Технические работы' +
        code4(config5.notice) +
        code4(Math.floor(left / 60) + ' мин ' + (left % 60) + ' с') +
        R4('logout', 'Выйти') +
        '</div>'
    }
    countdown()
    setInterval(countdown, 1000)
    return false
  }
  if (config5.notice) info(config5.notice)
  return true
}

let call5,
  polling5 = false
const signal5 = (c, data) =>
  rpc('rtc5', { dest: c.room, target: c.sender, val: JSON.stringify({ ...data, key: c.key }) })



let online55=new Set()
async function update55(){
 if(document.hidden)return
 try{online55=new Set(await rpc('online55'))}catch{online55.clear()}
 if($('nav'))renderList()
}
function duration55(seconds){
 const t=Math.floor(seconds)
 return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].slice(t>=3600?0:1).map(n=>String(n).padStart(2,'0')).join(':')
}
function callLabel55(m){
 const c=m.call55,mine=m.sender===me
 const kind={video:'Видеозвонок',audio:'Аудиозвонок',screen:'Показ экрана'}[c.mode]
 const state=c.state==='missed'?(mine?'Без ответа':'Пропущенный звонок'):c.state==='declined'?'Отклонён':c.state==='failed'?'Нет соединения':duration55(c.seconds)
 return `<span class="log55 ${!mine&&c.state==='missed'?'lost55':''}">${I(c.mode==='video'?'Video':c.mode==='screen'?'Eye':'Phone',17)} ${kind} · ${state}</span><small>${mine?'Исходящий':'Входящий'} · ${new Date(c.started).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</small>`
}
actions.history55=async older=>{
 const rows=await rpc('history55',{older:older?Number(older):null})
 const peer=m=>m.sender===me?m.call55.callee:m.sender
 await people(rows.map(peer))
 popup('История звонков',(older?R4('history55','К последним звонкам','','ArrowLeft'):'')+(rows.map(m=>`<button class="choice logrow55" ${act('select',m.room)}>${avatar(peer(m))}<span class="grow"><b>${E(name(peer(m)))}</b>${callLabel55(m)}</span></button>`).join('')||empty('Звонков пока нет'))+(rows.length===50?R4('history55','Ранее',rows.at(-1).id,'ChevronDown'):''))
}

const labels56=['Камера','Микрофон','Уведомления']
function accessText56(error,label){
 if(!error)return 'Если системное окно не появляется, измени доступ в браузере.'
 if(error.name==='NotFoundError')return 'Устройство не найдено. Проверь подключение.'
 if(['NotReadableError','AbortError'].includes(error.name))return 'Устройство занято. Закрой другие звонки и попробуй снова.'
 if(error.name==='TypeError')return 'Доступ недоступен. Открой HTTPS-ссылку на SANEK в обычном браузере.'
 return label+' · доступ не получен. Если браузер сохранил запрет, сначала сними его вручную.'
}
function steps56(label){
 return `<p class="hint">Открой настройки сайта рядом с адресом. В разделе «Разрешения» выбери «${E(label)}» и установи «Разрешить» или «Спрашивать». Вернись сюда и повтори запрос.</p><details><summary>Если на телефоне всё ещё не работает</summary><p class="hint">Проверь разрешения самого браузера в настройках устройства. Если открыл ссылку внутри другого приложения, открой её в Chrome или Safari.</p></details>`
}
actions.perm55=id=>{
 const label=labels56[+id]
 popup(label,`<p id="result56" role="status">${+id===2?'Браузер может запросить разрешение показывать уведомления.':'Устройство включится на мгновение для проверки. Запись не ведётся.'}</p>`+primary('request56','Запросить доступ повторно',id)+steps56(label)+row('section51','ArrowLeft','Назад к разрешениям','3'))
}
actions.request56=async(id,el)=>{
 const out=$('#result56'),i=+id
 el.disabled=true
 out.textContent='Проверяем доступ…'
 try{
 if(i===2){
 if(!window.Notification?.requestPermission){out.textContent='Этот браузер не поддерживает запрос уведомлений.';return}
 const state=await Notification.requestPermission()
 out.textContent=state==='granted'?'Уведомления разрешены. Оповещения вкладки включаются отдельно.':state==='denied'?'Уведомления заблокированы. Измени разрешение для сайта.':'Разрешение не выдано. Можно повторить запрос.'
 }else{
 const stream=await navigator.mediaDevices.getUserMedia({video:i===0,audio:i===1})
 stream.getTracks().forEach(t=>t.stop())
 out.textContent=labels56[i]+' · доступ получен. Проверка завершена.'
 }
 }catch(e){out.textContent=accessText56(e,labels56[i])}
 finally{el.disabled=false}
}
function retry56(c,error){
 if(c.retry)return
 const dialog=c.retry=document.createElement('dialog')
 dialog.className='prefs51'
 const label=c.video?'Камера и микрофон':'Микрофон'
 dialog.innerHTML=`<header><h2 class="grow">${label}</h2></header><div class="sheet"><p>${E(accessText56(error,label))}</p>${primary('again56',c.offer?'Повторить и ответить':'Повторить звонок')}${c.video&&!c.offer?row('audio56','Phone','Позвонить без камеры'):''}${steps56(label)}${row('hang5','X','Отменить','','danger')}</div>`
 dialog.oncancel=e=>{e.preventDefault();stop5()}
 document.body.append(dialog);dialog.showModal()
}
actions.again56=async()=>{
 const c=call5
 if(!c?.retry)return
 c.retry.close();c.retry.remove();c.retry=null
 if(!c.offer){clearTimeout(c.timer);c.timer=setTimeout(()=>{if(call5===c){stop5();info('Нет ответа')}},60000)}
 await connect5(c,!!c.offer)
}
actions.audio56=()=>{if(!call5?.retry||call5.offer)return;call5.video=false;$('#call5 b').textContent=nick(call5.sender)+' · Аудио';return actions.again56()}


const presence52=new Map()
function status52(id){
 const p=presence52.get(id)
 if(!p)return ''
 const t=new Date(p.seen),now=new Date(),y=new Date();y.setDate(y.getDate()-1)
 const date=sameDay(t,now)?'сегодня':sameDay(t,y)?'вчера':t.toLocaleDateString('ru')
 return p.online&&Date.now()-p.received<45000?'<span class="online52">В сети</span>':'Был(а) в сети · '+date+' в '+time(t)
}
async function check52(id,heartbeat=false){
 try{
 const p=await rpc('active52',{target:id||null,heartbeat})
 if(!id)return
 if(p)presence52.set(id,{...p,received:Date.now()});else presence52.delete(id)
 if(room()?.peer===id)renderHead()
 const profile=$('#seen52')
 if(profile?.dataset.person===id)profile.innerHTML=status52(id)
 }catch{if(id)presence52.delete(id)}
}
function beat52(){
 if(document.hidden&&!call5&&!live5)return
 const id=room()?.peer,other=$('#seen52')?.dataset.person
 check52(id,true)
 if(other&&other!==id)check52(other)
}
actions.privacy52=async()=>{
 const p=await rpc('active52',{target:me,heartbeat:true})
 if(!p)return
 if(!confirm(p.hidden?'Показывать другим статус и время последнего посещения?':'Скрыть статус и время последнего посещения от всех?'))return
 await rpc('active52',{target:me,hide:!p.hidden});info(p.hidden?'Статус открыт':'Статус скрыт')
}


let bell52
function unlock52(){
 try{
 if(!window.AudioContext)return
 bell52??=new AudioContext()
 if(bell52.state==='suspended')bell52.resume().catch(()=>{})
 }catch{}
}
function chime52(){
 if(bell52?.state!=='running')return
 for(const [offset,hz] of [[0,523],[.23,659],[.46,784]]){
 const o=bell52.createOscillator(),g=bell52.createGain(),t=bell52.currentTime+offset
 o.frequency.value=hz
 g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.09,t+.025);g.gain.exponentialRampToValueAtTime(.0001,t+.36)
 o.connect(g).connect(bell52.destination);o.start(t);o.stop(t+.37)
 }
}
function silence52(c){
 if(!c.ring)return
 clearInterval(c.repeat)
 c.notice?.close()
 c.ring.close();c.ring.remove();c.ring=null
 document.title=c.previousTitle
}
function ring52(c){
 const el=c.ring=document.createElement('dialog')
 el.className='ring52';el.setAttribute('aria-label','Входящий звонок')
 el.innerHTML=`<small>${c.screen?'Демонстрация экрана':c.video?'Входящий видеозвонок':'Входящий аудиозвонок'}</small><div class="identity">${avatar(c.sender)}<h2></h2><span></span></div><div class="buttons52"><button ${act('hang5')}>${I('X',20)}Отклонить</button><button ${act('answer5')}>${I('Check',20)}Принять</button></div>`
 function identify(){
 $('h2',el).textContent=P(c.sender)?name(c.sender):'Пользователь SANEK'
 $('h2 + span',el).textContent=P(c.sender)?nick(c.sender):''
 }
 identify()
 if(!P(c.sender))people([c.sender]).then(()=>{identify();$('.ava',el).outerHTML=avatar(c.sender)}).catch(()=>{})
 el.oncancel=e=>{e.preventDefault();stop5()}
 document.body.append(el);el.showModal()
 if(desktop57)window.chrome.webview.postMessage('call')
 c.previousTitle=document.title
 const notify=()=>{
 document.title='☎ Входящий звонок · SANEK'
 if(!desktop57&&alerts&&window.Notification?.permission==='granted'&&!c.notice&&(document.hidden||!document.hasFocus())){
 try{c.notice=new Notification('SANEK · Входящий звонок',{body:$('h2',el).textContent,tag:'sanek-call'})
 c.notice.onclick=()=>{window.focus();c.notice.close()}}catch{}
 }
 if(localStorage.getItem('quiet52')!=='1')chime52()
 }
 notify();c.repeat=setInterval(notify,2600)
}
actions.enable57=()=>{if(window.sanek57)window.ask57=true;else info('Проверьте вход и обновление базы SANEK 5.7')}
actions.quiet52=()=>{localStorage.setItem('quiet52',localStorage.getItem('quiet52')==='1'?'0':'1');actions.section51('3')}


function stop5(notify = true,declined=false) {
  const c = call5
  if (!c) return
  call5 = null
  silence52(c)
  if(c.retry){c.retry.close();c.retry.remove()}
  clearTimeout(c.timer);clearInterval(c.clock55);clearInterval(c.ping55)
  c.pc?.close()
  c.stream?.getTracks().forEach((t) => t.stop())
  $('#call5')?.remove()
  if (notify) signal5(c,{end:true,declined}).then(()=>schedule()).catch(()=>info('Не удалось передать завершение вызова'));else schedule()
}
actions.hang5 = () => stop5(true,!!call5?.ring)
actions.mini57=(_,el)=>{const compact=$('#call5').classList.toggle('mini57');el.innerHTML=I(compact?'ChevronRight':'ChevronDown');el.title=compact?'Развернуть звонок':'Свернуть звонок';el.setAttribute('aria-label',el.title)}
function dock5(c, incoming) {
  const el = document.createElement('div')
  el.id = 'call5'
  el.className='stage57'
  el.setAttribute('role','region')
  el.setAttribute('aria-label','Звонок')
  el.innerHTML='<header>'+btn('mini57','ChevronDown','Свернуть звонок')+'<b>'+E(c.screen?'Демонстрация экрана':c.video?'Видеозвонок':'Аудиозвонок')+'</b></header><div class="person57">'+avatar(c.sender)+'<h2>'+E(name(c.sender))+'</h2><small>Соединение…</small></div><video autoplay playsinline controls hidden></video><div class="switch54"><button class="hang57" '+act('hang5')+' aria-label="Завершить звонок">'+I('Phone',26)+'</button></div>'
  document.body.append(el)
  if(incoming){el.hidden=true;ring52(c)}
  c.timer = setTimeout(() => {
    if (call5 === c){const msg=c.ring?'Пропущенный звонок':c.delivered?'Нет ответа':'Подключение не подтверждено';stop5();info(msg)}
  }, 60000)
}
function callError53(err,stage,screen){
 const s=message(err)
 if(stage==='media'){
 if(screen)return 'Не удалось показать экран. Проверьте поддержку демонстрации в браузере и разрешите доступ к окну.'
 if(['NotAllowedError','SecurityError'].includes(err.name))return 'Нет доступа к микрофону. Разрешите его для сайта и для браузера в настройках телефона.'
 if(['NotFoundError','DevicesNotFoundError'].includes(err.name))return 'Микрофон не найден. Проверьте подключение устройства.'
 if(['NotReadableError','AbortError'].includes(err.name))return 'Микрофон занят или недоступен. Закройте другие звонки и повторите.'
 return 'Не удалось включить микрофон. Откройте сайт напрямую в Chrome или Safari.'
 }
 if(stage==='signal'){
 if(err.code==='42501')return 'Сервер не разрешил вызов. Проверьте права функции rtc5 в Supabase.'
 return 'Вызов не доставлен. '+(s.startsWith('Не удалось выполнить')?'Ошибка сервера '+(err.code||'rtc5'):s)
 }
 return 'Не удалось установить WebRTC-соединение. Проверьте сеть и обновите браузер.'
}
async function connect5(c, answer) {
 let stage='media'
 try {
 if(!window.RTCPeerConnection){stage='webrtc';throw Error('WebRTC')}

    const stream = await (c.screen && !answer
      ? navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      : c.screen
        ? Promise.resolve(new MediaStream())
        : navigator.mediaDevices.getUserMedia({video:c.video?{facingMode:'user',width:{ideal:640},height:{ideal:480}}:false,audio:{noiseSuppression:true,echoCancellation:true}}))
    if (c !== call5) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    stage='webrtc'
    c.stream = stream
    if(c.video){
      const preview=document.createElement('video')
      preview.className='self54';preview.autoplay=true;preview.muted=true;preview.playsInline=true;preview.srcObject=stream
      $('#call5').append(preview)
    }
    if(!c.screen)$('#call5 .switch54').insertAdjacentHTML('afterbegin',btn('track54','Mic','Выключить микрофон','audio')+(c.video?btn('track54','Video','Выключить камеру','video'):''))
    const pc = (c.pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }))
    for (const t of stream.getTracks()) {
      pc.addTrack(t, stream)
      t.onended = () => {
        if (c === call5) stop5()
      }
    }
    pc.ontrack = (e) => {
      if (c !== call5) return
      const v = $('#call5 video:not(.self54)')
      v.hidden = false
      if(c.video||c.screen)$('#call5').classList.add('watch57')
      if(!c.video&&!c.screen)v.className='sound54'
      v.srcObject = e.streams[0]
      v.play().then(()=>{if(!c.video&&!c.screen)v.hidden=true}).catch(()=>info('Нажмите воспроизведение'))
    }
    pc.onconnectionstatechange = () => {
      if (c !== call5) return
      if (pc.connectionState === 'connected') {
        clearTimeout(c.timer)
        if(!c.clock55){
 const since=Date.now()
 const ping=()=>signal5(c,{connected:true}).catch(()=>{})
 ping();c.ping55=setInterval(ping,20000)
 const show=()=>{if(call5===c)$('#call5 small').textContent='Подключено · '+duration55((Date.now()-since)/1000)}
 show();c.clock55=setInterval(show,1000)}
      }
      if (['failed', 'closed'].includes(pc.connectionState)){stop5();info('Соединение прервано. Проверьте сеть. Для некоторых сетей нужен TURN-сервер.')}
    }
    if (answer) await pc.setRemoteDescription(c.offer)
    await pc.setLocalDescription(answer ? await pc.createAnswer() : await pc.createOffer())
    await new Promise((ok) => {
      if (pc.iceGatheringState === 'complete') return ok()
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') ok()
      }
      setTimeout(ok, 6000)
    })
    stage='signal'
    if (call5 === c){await signal5(c, { desc: pc.localDescription, screen: c.screen,video:c.video })
    if(!answer&&call5===c&&!c.delivered&&!c.answered)$('#call5 small').textContent='Ожидаем доставки…'}
  } catch (err) {
    if(c===call5){if(stage==='media'&&!c.screen)return retry56(c,err);stop5(answer||stage==='signal');info(callError53(err,stage,c.screen))}
  }
}
actions.track54=(kind,el)=>{
 const track=call5?.stream?.getTracks().find(t=>t.kind===kind)
 if(!track)return
 track.enabled=!track.enabled
 el.classList.toggle('muted54',!track.enabled)
 el.title=(track.enabled?'Выключить ':'Включить ')+(kind==='audio'?'микрофон':'камеру')
 el.setAttribute('aria-label',el.title)
 el.setAttribute('aria-pressed',String(!track.enabled))
}
actions.call5 = async (mode) => {
  if (call5 || live5) return info('Завершите текущий вызов')
  const c = (call5 = { key: uid(), sender: room().peer, room: current, screen: mode === 'screen',video:mode==='video' })
  modal.close()
  dock5(c, false)
  await connect5(c, false)
}
actions.answer5 = async () => {
  if (!call5?.ring) return
 silence52(call5);modal.close()
 $('#call5').hidden=false
 $('#call5 small').textContent='Соединение…'
 
  await connect5(call5, true)
}
async function poll5() {
  if (polling5 || (mobile57&&document.hidden&&!call5)) return
  polling5 = true
  try {
    for (const x of await rpc('rtc5')) {
      let d
 try{d=JSON.parse(x.data)}catch{continue}
 if(!d?.key)continue
 if (!live5 && !call5 && d.desc?.type === 'offer') {
        const c = (call5 = { sender: x.sender, room: x.room, key: d.key, screen: !!d.screen, video:!d.screen&&d.video===true, offer: d.desc })
        dock5(c,true)
        signal5(c,{ringing:true}).catch(()=>{})
      } else if (call5?.sender === x.sender && call5.key === d.key) {
        if(d.ringing&&!call5.answered&&!call5.offer){call5.delivered=true;$('#call5 small').textContent='У собеседника идёт звонок'}
        else if (d.end){const missed=!!call5.ring;stop5(false);if(missed)info('Пропущенный звонок · '+nick(x.sender))}
        else if (d.desc?.type === 'answer' && call5.pc?.signalingState === 'have-local-offer')
          {call5.answered=true;$('#call5 small').textContent='Соединение…';await call5.pc.setRemoteDescription(d.desc)}
      }
    }
  } catch(err) {
    if(call5)info(callError53(err,'signal',false))
  } finally {
    polling5 = false
  }
}
window.addEventListener('pagehide', () => stop5())

let live5
actions.leave5 = () => {
  const l = live5
  if (!l) return
  live5 = null
  clearInterval(l.timer)
  l.stream.getTracks().forEach((t) => t.stop())
  for (const pc of l.map.values()) pc.close()
  $('#call5')?.remove()
  rpc('live5', { dest: l.dest, op: 'exit' }).catch(() => {})
}
async function livePeer(l, id, offer) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
  l.map.set(id, pc)
  for (const t of l.stream.getTracks()) pc.addTrack(t, l.stream)
  pc.ontrack = (e) => {
    if (l !== live5) return
    const el = document.createElement(l.mode === 'voice' ? 'audio' : 'video')
    el.autoplay = true
    el.playsInline = true
    el.controls = true
    el.srcObject = e.streams[0]
    el.id = 'media' + id
    $('#media' + id)?.remove()
    $('#call5').append(el)
  }
  if (offer) await pc.setRemoteDescription(offer)
  await pc.setLocalDescription(offer ? await pc.createAnswer() : await pc.createOffer())
  await new Promise((ok) => {
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') ok()
    }
    setTimeout(ok, 4500)
  })
  if (l === live5 && pc === l.map.get(id))
    await rpc('live5', { op: 'signal', dest: l.dest, target: id, val: JSON.stringify(pc.localDescription) })
}
async function syncLive(l) {
  if (l.busy || l !== live5) return
  l.busy = true
  try {
    const dest = l.dest,
      peers = await rpc('live5', { op: l.mode, dest })
    if (l !== live5) return
    $('#liveNames').textContent = peers.map((p) => '@' + p.nick).join(' · ') || 'Ждём участников'
    for (const [id, pc] of l.map)
      if (!peers.some((p) => p.id === id)) {
        pc.close()
        l.map.delete(id)
        $('#media' + id)?.remove()
      }
    for (const p of peers)
      if (!l.map.has(p.id) && (l.mode === 'host' || (l.mode === 'voice' && me < p.id)))
        livePeer(l, p.id).catch(() => info('Не удалось подключить участника'))
    const rows = await rpc('live5', { op: 'get', dest })
    if (l !== live5) return
    for (const x of rows) {
      const id = x.sender,
        peer = peers.find((p) => p.id === id)
      if (!peer) continue
      const d = JSON.parse(x.data),
        pc = l.map.get(id)
      if (
        d.type === 'offer' &&
        ((l.mode === 'watch' && peer.mode === 'host') || (l.mode === 'voice' && id < me))
      ) {
        pc?.close()
        livePeer(l, id, d).catch(() => info('Ошибка подключения'))
      }
      if (d.type === 'answer' && pc?.signalingState === 'have-local-offer') await pc.setRemoteDescription(d)
    }
  } catch (e) {
    if (l === live5) {
      actions.leave5()
      fail(e)
    }
  } finally {
    l.busy = false
  }
}
actions.live5 = async (mode) => {
  if (call5 || live5) return info('Завершите текущий сеанс')
  const dest = current
  modal.close()
  let stream
  try{stream =
    mode === 'voice'
      ? await navigator.mediaDevices.getUserMedia({
          audio: { noiseSuppression: true, echoCancellation: true },
        })
      : mode === 'host'
        ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        : new MediaStream()
  }catch(err){
    if(mode!=='voice')throw err
    return popup('Голосовая комната',code4(accessText56(err,'Микрофон'))+primary('live5','Попробовать снова','voice')+steps56('Микрофон'))
  }
  if (call5 || live5 || dest !== current) {
    stream.getTracks().forEach((t) => t.stop())
    return
  }
  const l = (live5 = { mode, dest, stream, map: new Map() })
  stream.getTracks().forEach(
    (t) =>
      (t.onended = () => {
        if (l === live5) actions.leave5()
      }),
  )
  const el = document.createElement('div')
  el.id = 'call5'
  el.innerHTML =
    '<b>' +
    E(title(room())) +
    ' · ' +
    (mode === 'voice' ? 'Голосовая комната' : 'Эфир') +
    '</b><small id="liveNames"></small>' +
    R4('leave5', 'Завершить', '', 'X')
  document.body.append(el)
  l.timer = setInterval(() => syncLive(l), 3000)
  await syncLive(l)
}
window.addEventListener('pagehide', actions.leave5)

if (!navigator.onLine && localStorage.getItem('offline5'))
  app.innerHTML = '<div class="boot">SANEK · Офлайн' + primary('read5', 'Открыть копию') + '</div>'
else start().catch((e) => bootError(message(e)))



