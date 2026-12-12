import {createClient} from '@supabase/supabase-js'
const url=import.meta.env.VITE_SUPABASE_URL
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const preview=import.meta.env.DEV&&(import.meta.env.MODE==='demo'||location.hash==='#demo')
const recovery=location.hash.includes('type=recovery')
const lan=import.meta.env.MODE==='lan'
async function local(action,p={}){
 const res=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)})
 const {data,error}=await res.json()
 if(error)throw Error(error)
 return data
}
function localLogin(){
 app.innerHTML='<form class="card"><strong>SANEK</strong><h2>Локальная сеть</h2><input required placeholder="Код сервера"><input required pattern="[a-z0-9_]{3,24}" placeholder="Ник (a–z, 0–9, _)"><input required type="password" minlength="6" placeholder="Пароль от 6 символов"><small>Новый ник создаёт аккаунт. Используйте отдельный тестовый пароль. Соединение без HTTPS.</small><button class="primary">Войти или зарегистрироваться</button></form>'
 $('form').onsubmit=async e=>{
 e.preventDefault()
 const [code,nick,password]=e.target.elements
 await local('login',{code:code.value.trim(),nick:nick.value,password:password.value})
 location.reload()
 }
}
const db=lan?true:!preview&&url&&key?createClient(url,key):null
const $=s=>document.querySelector(s), app=$('#app'), modal=$('dialog')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
let timer,me='me',current='',profiles={},rooms=[],limit=60,version=0
function notice(msg){
 let el=$('#toast')
 ;(modal.open?modal:document.body).append(el)
 el.hidden=false;el.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,4500)
}
window.onunhandledrejection=e=>notice(e.reason.message||String(e.reason))
async function data(query){const {data,error}=await query;if(error)throw error;return data}
const demo=!db&&JSON.parse(localStorage.sanek||'null')||{
 rooms:[{id:'one',members:['me','anna']},{id:'two',members:['me','anna','max'],title:'Планы на выходные'}],
 messages:['Саш, привет! Как насчёт велопрогулки? 🚲','Давай! Встречаемся у парка?','Да, в субботу в 12. Я возьму кофе ☕','Кидайте сюда идеи для маршрута!'].map((body,i)=>({body,id:i,room:i===3?'two':'one',sender:['anna','me','anna','max'][i],sent:new Date(Date.now()-(5-i)*60000)}))}
function save(){localStorage.sanek=JSON.stringify(demo)}
function auth(profile=false){
 app.innerHTML='<form class="card"><strong>SANEK</strong><h2>'+(profile?'Ваш профиль':'Войти в мессенджер')+'</h2>'+(profile?'<input required placeholder="Имя" maxlength="40"><input required placeholder="Ник без @ (a–z, 0–9, _)" pattern="[a-z0-9_]{3,24}"><button class="primary">Продолжить</button><button type="button" id="exit">Выйти</button>':'<input required type="email" placeholder="Электронная почта"><input type="password" required minlength="8" placeholder="Пароль (от 8 символов)"><button class="primary">Войти</button><button value="signup">Зарегистрироваться</button><button type="button" id="reset">Забыли пароль?</button>')+'</form>'
 if(profile)$('#exit').onclick=logout
 else $('#reset').onclick=async()=>{
 const input=$('input[type=email]')
 if(!input.reportValidity())return
 await data(db.auth.resetPasswordForEmail(input.value.trim(),{redirectTo:location.origin+location.pathname}))
 notice('Проверьте почту для восстановления пароля')
 }
 $('form').onsubmit=async e=>{
 e.preventDefault()
 let [a,b]=e.target.elements
 if(profile){
 const {error}=await db.from('profiles').insert({id:me,nick:b.value,display_name:a.value.trim()})
 if(error)return notice(error.code==='23505'?'Ник занят':error.message)
 }else{
 const result=await data(db.auth[e.submitter.value?'signUp':'signInWithPassword']({email:a.value.trim(),password:b.value,options:{emailRedirectTo:location.origin+location.pathname}}))
 if(!result.session)return notice('Проверьте почту и подтвердите регистрацию')
 }
 location.reload()
 }
}
async function logout(){if(lan)await local("logout");else await data(db.auth.signOut());location.reload()}
const name=id=>profiles[id]?.display_name||'Пользователь'
const title=r=>r.title||name(r.members.find(x=>x!==me))
const icon=s=>'<i>'+esc(Array.from(s)[0]?.toUpperCase()||'?')+'</i>'
function list(){
 const q=$('#search').value.toLowerCase()
 $('nav').innerHTML=rooms.filter(r=>title(r).toLowerCase().includes(q)).map(r=>'<button class="row '+(current===r.id?'active':'')+'" data-room="'+r.id+'">'+icon(title(r))+'<span class="grow">'+esc(title(r))+'<small>'+(r.title?'Участников · '+r.members.length:'Личный чат')+'</small></span></button>').join('')||'<p class="empty">Чатов нет. Нажмите +</p>'
}
function select(id){
 current=id;limit=60;app.classList.toggle('opened',!!id)
 $('textarea').value='';$('#log').replaceChildren();refresh(true)
}
async function refresh(bottom=false){
 const v=++version
 const state=lan?await local('list'):null
 if(lan)for(const p of state.people)profiles[p.id]=p
 const next=lan?state.rooms:db?await data(db.from('rooms').select('*').order('updated_at',{ascending:false})):demo.rooms
 const ids=[...new Set(next.flatMap(r=>r.members))].filter(id=>!profiles[id])
 if(!lan&&db&&ids.length)for(const p of await data(db.from('profiles').select('*').in('id',ids)))profiles[p.id]=p
 if(v!==version)return
 rooms=next;list()
 const room=rooms.find(r=>r.id===current)
 $('#compose').style.display=room?'flex':'none'
 if(!room){$('section header').innerHTML='<div class="empty">Выберите чат или создайте новый</div>';return}
 $('section header').innerHTML='<button class="back">←</button>'+icon(title(room))+'<div class="grow"><b>'+esc(title(room))+'</b><small>'+esc(room.title?room.members.map(name).join(', '):'@'+profiles[room.members.find(x=>x!==me)]?.nick)+'</small></div>'
 $('.back').onclick=()=>select('')
 const rows=lan?await local('read',{room:current,limit}):db?(await data(db.from('messages').select('*').eq('room',current).order('id',{ascending:false}).limit(limit))).reverse():demo.messages.filter(m=>m.room===current)
 if(v!==version)return
 const log=$('#log'),stay=log.scrollHeight-log.scrollTop-log.clientHeight<75
 const html=(db&&rows.length===limit&&limit<1000?'<button id="older">Ранее</button>':'')+rows.map(m=>'<article class="'+(m.sender===me?'mine':'')+'">'+(m.sender!==me?'<b>'+esc(name(m.sender))+'</b>':'')+esc(m.body)+'<time>'+new Date(m.sent).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+(m.sender===me?' <button title="Удалить" data-delete="'+m.id+'">×</button>':'')+'</time></article>').join('')
 if(log.innerHTML!==html)log.innerHTML=html||'<div class="empty">Напишите первое сообщение</div>'
 if(bottom||stay)log.scrollTop=log.scrollHeight
}
function create(){
 modal.innerHTML='<form><h2>Новый чат</h2><input id="label" maxlength="60" placeholder="Название для группы"><input id="nick" placeholder="Поиск по нику"><div id="results"></div><small id="count">Выберите собеседника</small><button class="primary">Открыть чат</button><button type="button" id="cancel">Отмена</button></form>'
 modal.showModal()
 $('#cancel').onclick=()=>modal.close()
 const chosen=new Set()
 async function search(){
 const q=$('#nick').value.toLowerCase().replace(/[^a-z0-9_]/g,'')
 const people=db&&!lan?(q?await data(db.from('profiles').select('*').neq('id',me).like('nick',q.replaceAll('_','\\_')+'%').limit(20)):[]):Object.values(profiles).filter(p=>p.id!==me&&p.nick.startsWith(q))
 $('#results').innerHTML=people.map(p=>'<label><input type="checkbox" value="'+p.id+'" '+(chosen.has(p.id)?'checked':'')+'> '+esc(p.display_name)+' @'+esc(p.nick)+'</label>').join('')||'Введите начало ника'
 }
 $('#nick').oninput=search;search()
 $('#results').onchange=({target:t})=>{chosen[t.checked?'add':'delete'](t.value);$('#count').textContent='Выбрано · '+chosen.size}
 $('dialog form').onsubmit=async e=>{
 e.preventDefault()
 const label=$('#label').value.trim()||null,invited=[...chosen]
 if(!chosen.size||(!label&&chosen.size>1))return notice('Выберите участников и укажите название для группы')
 let id
 if(lan)id=await local('create',{invited,label});else if(db)id=await data(db.rpc('open_chat',{invited,label}))
 else{
 id=!label&&rooms.find(r=>!r.title&&r.members.includes(invited[0]))?.id
 if(!id){id=crypto.randomUUID();demo.rooms.unshift({id,title:label,members:[me,...invited]});save()}
 }
 modal.close();select(id)
 }
}
async function start(){
 if(!db&&!preview){
 app.innerHTML='<div class="card"><strong>SANEK</strong><h2>Подключение Supabase</h2><p>'+esc(__CONFIG_ERROR__)+'</p><small>Для первой установки добавьте DATABASE_URL и запустите npm start в папке проекта.</small><button class="primary">Посмотреть демо</button></div>'
 $('button').onclick=()=>{location.hash='demo';location.reload()}
 return
 }
 if(lan){
 me=await local('session')
 if(!me)return localLogin()
 for(const p of (await local('list')).people)profiles[p.id]=p
 }else if(db){
 const {session}=await data(db.auth.getSession())
 if(!session)return auth()
 if(recovery){
 app.innerHTML='<form class="card"><strong>SANEK</strong><h2>Новый пароль</h2><input type="password" minlength="8" required placeholder="От 8 символов"><button class="primary">Сохранить</button></form>'
 $('form').onsubmit=async e=>{
 e.preventDefault()
 await data(db.auth.updateUser({password:$('input').value}))
 location.replace(location.pathname)
 }
 return
 }
 me=session.user.id
 profiles[me]=await data(db.from('profiles').select('*').eq('id',me).maybeSingle())
 if(!profiles[me])return auth(true)
 }else{
 for(const [id,display_name] of [['me','Саша'],['anna','Анна'],['max','Максим']])profiles[id]={id,display_name,nick:id}
 current='one'
 }
 app.innerHTML='<aside><header><strong class="grow">SANEK</strong><button class="primary" id="new" title="Новый чат">＋</button></header><input id="search" placeholder="Поиск по чатам"><nav></nav><footer>'+icon(name(me))+'<div class="grow">'+esc(name(me))+'<small>'+(db?'@'+esc(profiles[me].nick):'Демо · только на этом устройстве')+'</small></div>'+(db?'<button id="exit">Выйти</button>':'')+'</footer></aside><section><header></header><div id="log"></div><form id="compose"><textarea maxlength="4000" placeholder="Сообщение…"></textarea><button class="primary" title="Отправить">↑</button></form></section>'
 if(db)$('#exit').onclick=logout
 $('#new').onclick=create;$('#search').oninput=list
 $('nav').onclick=e=>{const b=e.target.closest('button');if(b)select(b.dataset.room)}
 $('#log').onclick=async e=>{
 if(e.target.id==='older'){limit=Math.min(1000,limit+60);return refresh()}
 const id=e.target.dataset.delete
 if(id&&confirm('Удалить сообщение у всех?')){
 if(lan)await local('delete',{room:current,id});else if(db)await data(db.from('messages').delete().eq('id',id))
 else{demo.messages=demo.messages.filter(m=>m.id!=id);save()}
 refresh()
 }
 }
 const input=$('textarea')
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#compose').requestSubmit()}}
 $('#compose').onsubmit=async e=>{
 e.preventDefault()
 const body=input.value.trim(),room=current
 if(!body||!room||input.disabled)return
 input.disabled=true
 try{
 if(lan)await local('send',{room,body});else if(db)await data(db.from('messages').insert({room,body}))
 else{demo.messages.push({body,room,id:Date.now(),sender:me,sent:new Date()});save()}
 if(current===room)input.value=''
 refresh(true)
 }finally{input.disabled=false;input.focus()}
 }
 await refresh(true)
 if(lan){
 setInterval(()=>{if(!document.hidden)refresh()},1500)
 }else if(db){
 db.channel('updates').on('postgres_changes',{event:'*',schema:'public',table:'rooms'},()=>refresh()).subscribe()
 setInterval(()=>{if(!document.hidden)refresh()},20000)
 }
}
modal.onclose=()=>{if($('#toast'))document.body.append($('#toast'))}
start().catch(e=>{
 app.innerHTML='<div class="card"><strong>SANEK</strong><h2>Ошибка подключения</h2><p>'+esc(e.message)+'</p><button>Повторить</button></div>'
 $('button').onclick=()=>location.reload()
})
