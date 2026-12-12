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
const author=id=>profiles[id]?.nick?'@'+profiles[id].nick:name(id)
const title=r=>r.title||name(r.members.find(x=>x!==me))
const icon=s=>'<i>'+esc(Array.from(s)[0]?.toUpperCase()||'?')+'</i>'
const social=!!db&&!lan
let blocked=new Set(),archived=new Set(),photo=null
const rpc=(fn,args={})=>data(db.rpc(fn,args))
const other=r=>r.members.find(x=>x!==me)
const kind=r=>({global:'Все пользователи',channel:'Канал',public_group:'Публичная группа'})[r.kind]||(r.title?'Скрытая группа':'Личный чат')
const picture=(id)=>profiles[id]?.avatar?' <img class="avatar" alt="" src="'+profiles[id].avatar+'">':icon(name(id))
const badge=r=>r.title?icon(r.kind==='global'?'✦':r.kind==='channel'?'#':title(r)):picture(other(r))
function popup(html){
 if($('#toast'))document.body.append($('#toast'))
 modal.innerHTML='<button class="close" aria-label="Закрыть">×</button>'+html
 if(!modal.open)modal.showModal()
 $('.close').onclick=()=>modal.close()
}
async function encode(file,avatar=false){
 if(!file||!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size>12000000)throw Error('Выберите JPG, PNG или WebP до 12 МБ')
 const im=await createImageBitmap(file)
 try{
 const c=document.createElement('canvas'),s=Math.min(im.width,im.height)
 for(let size=avatar?256:1280;size>=96;size=Math.floor(size*.76)){
 const k=Math.min(1,size/Math.max(im.width,im.height))
 c.width=avatar?size:Math.max(1,Math.round(im.width*k))
 c.height=avatar?size:Math.max(1,Math.round(im.height*k))
 const ctx=c.getContext('2d')
 if(avatar)ctx.drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,size,size)
 else ctx.drawImage(im,0,0,c.width,c.height)
 const value=c.toDataURL('image/webp',.79)
 if(value.startsWith('data:image/webp;')&&value.length<=(avatar?60000:260000))return value
 }
 throw Error('Не удалось сжать фото')
 }finally{im.close()}
}
async function profile(id,edit=false){
 const [p,b,r]=await Promise.all([data(db.from('profiles').select('*').eq('id',id).single()),data(db.from('birthdays').select('*').eq('person',id).maybeSingle()),rpc('rating',{target:id})])
 profiles[id]=p
 const self=id===me
 popup(`<div class="person"><div id="face">${picture(id)}</div><h2>${esc(p.display_name)}</h2><small>@${esc(p.nick)}</small></div>
 <div class="actions"><button id="like" class="${r.mine===1?'active':''}">👍 ${r.likes}</button><button id="dislike" class="${r.mine===-1?'active':''}">👎 ${r.dislikes}</button></div>
 <div id="details"></div>`)
 for(const [sel,val] of [['#like',1],['#dislike',-1]]){
 $(sel).disabled=self
 $(sel).onclick=async()=>{
 await data(r.mine===val?db.from('votes').delete().eq('person',id).eq('voter',me):db.from('votes').upsert({person:id,voter:me,score:val}))
 await profile(id)
 }
 }
 if(self&&edit){
 let avatar=p.avatar
 $('#details').innerHTML=`<form id="edit"><label>Аватар<input type="file" id="file" accept="image/jpeg,image/png,image/webp"></label><button type="button" id="removePic">Убрать аватар</button><label>Имя<input id="display" maxlength="40" required></label><label>О себе<textarea id="bio" maxlength="300"></textarea></label><label>Дата рождения<input type="date" id="dob" min="1900-01-01" max="${new Date().toISOString().slice(0,10)}"></label><label><input id="showDate" type="checkbox"> Показывать дату всем пользователям</label><button class="primary">Сохранить</button></form>`
 $('#display').value=p.display_name;$('#bio').value=p.bio||'';$('#dob').value=b?.birthday||'';$('#showDate').checked=!!b?.visible
 $('#file').onchange=async e=>{
 const form=$('#edit'),save=form.querySelector('.primary')
 save.disabled=true
 try{avatar=await encode(e.target.files[0],true);$('#face').innerHTML='<img class="avatar" src="'+avatar+'">'}finally{save.disabled=false}
 }
 $('#removePic').onclick=()=>{avatar=null;$('#face').innerHTML=icon(name(id))}
 $('#edit').onsubmit=async e=>{
 e.preventDefault()
 const values={avatar,display_name:$('#display').value.trim(),bio:$('#bio').value.trim()}
 const birth={person:id,birthday:$('#dob').value||null,visible:$('#showDate').checked}
 if(!values.display_name)return notice('Введите имя')
 await data(db.from('profiles').update(values).eq('id',id))
 await data(db.from('birthdays').upsert(birth))
 await profile(id);footer();refresh()
 }
 return
 }
 $('#details').innerHTML=`<p class="about">${esc(p.bio||'')}</p>${b?.birthday?'<p>Дата рождения · '+b.birthday.split('-').reverse().join('.')+'</p>':''}<div class="stack">${self?'<button id="editProfile">Изменить профиль</button><button id="black">Чёрный список</button>':'<button class="primary" id="dm">Написать</button><button id="block">'+(blocked.has(id)?'Разблокировать':'В чёрный список')+'</button>'}</div>`
 if(self){
 $('#editProfile').onclick=()=>profile(id,true)
 $('#black').onclick=async()=>{
 await loadPeople([...blocked])
 popup('<h2>Чёрный список</h2>'+([...blocked].map(personRow).join('')||'<p>Здесь пока никого нет</p>'))
 }
 }else{
 $('#dm').disabled=blocked.has(id)
 $('#dm').onclick=async()=>{const rid=await rpc('open_chat',{label:null,invited:[id]});modal.close();select(rid)}
 $('#block').onclick=async()=>{
 await data(blocked.has(id)?db.from('blocks').delete().eq('owner',me).eq('target',id):db.from('blocks').insert({target:id}))
 await refresh();profile(id)
 }
 }
}
function footer(){
 $('footer').innerHTML='<button class="row grow" id="account">'+picture(me)+'<span class="grow">'+esc(name(me))+'<small>@'+esc(profiles[me].nick)+'</small></span></button><button id="exit">Выйти</button>'
 $('#account').onclick=()=>profile(me);$('#exit').onclick=logout
}
async function loadPeople(ids){
 const missing=[...new Set(ids)].filter(x=>x&&!profiles[x])
 while(missing.length)for(const p of await data(db.from('profiles').select('*').in('id',missing.splice(0,60))))profiles[p.id]=p
}
function personRow(id){
 return '<button class="row" data-profile="'+id+'">'+picture(id)+'<span class="grow">'+esc(name(id))+'<small>@'+esc(profiles[id]?.nick||'')+'</small></span></button>'
}
function createSocial(){
 popup(`<h2>Создать или найти</h2><div class="stack"><select id="type"><option value="dm">Личный чат</option><option value="private">Скрытая группа</option><option value="public">Публичная группа</option><option value="channel">Канал</option></select><small id="hint"></small><input id="label" maxlength="60" placeholder="Название"><button class="primary" id="make">Создать</button><input id="nick"><div id="results"></div></div>`)
 const chosen=new Set()
 let seq=0
 async function search(){
 const n=++seq,t=$('#type').value,q=$('#nick').value.trim().toLowerCase(),out=$('#results')
 if(t==='public'||t==='channel'){
 const items=await rpc('channels',{term:q,as_group:t==='public'})
 if(n!==seq)return
 out.innerHTML=items.map(x=>`<button class="row" data-join="${x.id}"><span class="grow">${esc(x.title)}<small>Участников · ${x.subscribers}</small></span>${x.joined?'Открыть':t==='public'?'Вступить':'Подписаться'}</button>`).join('')||'Пока ничего нет'
 out.onclick=async e=>{
 const id=e.target.closest('[data-join]')?.dataset.join
 if(!id)return
 if(!items.find(x=>x.id===id).joined)await rpc('membership',{target:id,joining:true})
 modal.close();select(id)
 }
 }else{
 const people=await data(db.from('profiles').select('*').neq('id',me).like('nick',q.replace(/[^a-z0-9_]/g,'').replaceAll('_','\\_')+'%').limit(20))
 if(n!==seq)return
 out.onclick=null
 out.innerHTML=people.map(p=>{profiles[p.id]=p;return '<div class="actions">'+(t==='private'?'<input type="checkbox" value="'+p.id+'" '+(chosen.has(p.id)?'checked':'')+'>':'')+personRow(p.id)+'</div>'}).join('')||'Никого не нашли'
 }
 }
 $('#results').onchange=e=>{chosen[e.target.checked?'add':'delete'](e.target.value);$('#make').textContent='Создать · '+chosen.size}
 $('#type').onchange=()=>{
 const t=$('#type').value
 chosen.clear();$('#make').textContent='Создать'
 $('#label').hidden=$('#make').hidden=t==='dm'
 $('#hint').textContent={dm:'Нажмите на профиль, чтобы написать',private:'Только выбранные участники. Группу нельзя найти в поиске.',public:'Любой может найти группу и вступить',channel:'Писать можете только вы. Подписаться может каждый.'}[t]
 $('#nick').placeholder=['private','dm'].includes(t)?'Поиск по нику':'Поиск по названию'
 $('#nick').value='';search()
 }
 $('#type').onchange();$('#nick').oninput=search
 $('#make').onclick=async()=>{
 const t=$('#type').value,label=$('#label').value.trim()
 if(!label||t==='private'&&!chosen.size)return notice('Введите название и выберите участников для скрытой группы')
 const id=t==='private'?await rpc('open_chat',{label,invited:[...chosen]}):await rpc('create_channel',{label,as_group:t==='public'})
 modal.close();select(id)
 }
}
function removal(message){
 const dest=current,can=message?message.sender===me:true
 popup('<h2>Удалить '+(message?'сообщение':'чат')+'?</h2><div class="stack"><button id="only">Только у меня</button>'+(can?'<button class="danger" id="all">'+(rooms.find(r=>r.id===dest)?.title?'У всех':'У обоих')+'</button>':'')+'<button id="cancel">Отмена</button></div>')
 $('#cancel').onclick=()=>modal.close()
 async function remove(everyone){
 if(everyone&&!confirm('Удалить без возможности восстановления?'))return
 if(message)await data(everyone?db.from('messages').delete().eq('id',message.id):db.from('hidden_messages').insert({message:message.id}))
 else await rpc('clear_dm',{dest,for_all:everyone})
 modal.close();if(message)refresh(true);else select('')
 }
 $('#only').onclick=()=>remove(false)
 if(can)$('#all').onclick=()=>remove(true)
}
async function info(r){
 if(!r.title)return profile(other(r))
 const ids=r.members.slice(0,100)
 await loadPeople(ids)
 popup('<h2>'+esc(title(r))+'</h2><p>'+kind(r)+'</p>'+(r.kind==='global'?'<small>Общий чат всегда доступен каждому участнику SANEK.</small>':(r.kind==='channel'&&r.creator===me?'':'<button id="leave">'+(r.kind==='channel'?'Отписаться':'Выйти из группы')+'</button>')+ids.map(personRow).join('')))
 if($('#leave'))$('#leave').onclick=async()=>{
 if(!confirm('Покинуть чат? В скрытую группу вернуться самостоятельно нельзя.'))return
 await rpc('membership',{target:r.id,joining:false});modal.close();select('')
 }
}
function attach(){
 photo=null
 $('#attachment')?.remove()
}

function list(){
 const q=$('#search').value.toLowerCase()
 $('nav').innerHTML=rooms.filter(r=>!archived.has(r.id)||current===r.id).filter(r=>title(r).toLowerCase().includes(q)).map(r=>'<button class="row '+(current===r.id?'active':'')+'" data-room="'+r.id+'">'+badge(r)+'<span class="grow">'+esc(title(r))+'<small>'+kind(r)+'</small></span></button>').join('')||'<p class="empty">Чатов нет. Нажмите +</p>'
}
function select(id){
 attach();current=id;limit=60;app.classList.toggle('opened',!!id)
 $('#compose textarea').value='';$('#log').messages=[];$('#log').cache=null;$('#log').replaceChildren();refresh(true)
}
async function refresh(bottom=false){
 const v=++version
 const state=lan?await local('list'):null
 if(lan)for(const p of state.people)profiles[p.id]=p
 const next=lan?state.rooms:db?await data(db.from('rooms').select('*').order('updated_at',{ascending:false})):demo.rooms
 if(social){
 const [blocks,cleared]=await Promise.all([data(db.from('blocks').select('target')),rpc('archived')])
 if(v!==version)return
 blocked=new Set(blocks.map(x=>x.target));archived=new Set(cleared)
 await loadPeople(next.filter(r=>!r.title).map(other))
 next.sort((a,b)=>Number(b.kind==='global')-Number(a.kind==='global'))
 }
 if(v!==version)return
 rooms=next;list()
 const room=rooms.find(r=>r.id===current)
 if(room&&archived.has(room.id)&&!bottom&&$('#log').messages?.length){current='';app.classList.remove('opened');$('#log').messages=[];return refresh(true)}
 const header=$('section header')
 const writable=room&&(!social||room.title&&(room.kind!=='channel'||room.creator===me)||!room.title&&await rpc('can_send',{dest:room.id}))
 if(v!==version)return
 $('#compose').style.display=writable?'flex':'none'
 if(!room){header.innerHTML='<div class="empty">Выберите чат или создайте новый</div>';$('#log').replaceChildren();return}
 header.innerHTML='<button class="back">←</button>'+badge(room)+'<button class="grow topic"><b>'+esc(title(room))+'</b><small>'+esc(!writable?(room.title?'Только для чтения':'Переписка заблокирована'):room.title?kind(room):'@'+profiles[other(room)]?.nick)+'</small></button>'+(social&&!room.title?'<button id="clear" title="Удалить чат">Удалить чат</button>':'')
 $('.back').onclick=()=>select('')
 if(social){
 $('.topic').onclick=()=>info(room)
 if($('#clear'))$('#clear').onclick=()=>removal(null)
 }
 const keyForLog=JSON.stringify([current,room.updated_at,limit,[...blocked]])
 if(social&&!bottom&&$('#log').cache===keyForLog)return
 const rows=lan?await local('read',{room:current,limit}):db?(await data(db.from('messages').select('*').eq('room',current).order('id',{ascending:false}).limit(limit))).reverse():demo.messages.filter(m=>m.room===current)
 if(v!==version)return
 if(social)await loadPeople(rows.map(m=>m.sender))
 if(v!==version)return
 $('#log').cache=keyForLog;$('#log').messages=rows
 const log=$('#log'),stay=log.scrollHeight-log.scrollTop-log.clientHeight<75
 const html=(db&&rows.length===limit&&limit<1000?'<button id="older">Ранее</button>':'')+rows.map(m=>'<article class="'+(m.sender===me?'mine':'')+'">'+(m.sender!==me?'<b data-profile="'+m.sender+'">'+esc(author(m.sender))+'</b>':'')+(m.photo?'<img class="shot" alt="Фото" src="'+m.photo+'">':'')+esc(m.photo&&m.body==='📷'?'':m.body)+'<time>'+new Date(m.sent).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+(social||m.sender===me?' <button title="Удалить" data-delete="'+m.id+'">×</button>':'')+'</time></article>').join('')
 if(log.innerHTML!==html)log.innerHTML=html||'<div class="empty">Напишите первое сообщение</div>'
 if(bottom||stay)log.scrollTop=log.scrollHeight
}
function create(){
 if($('#toast'))document.body.append($('#toast'))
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
 if(!('bio' in profiles[me]))throw Error('Для обновления SANEK выполните upgrade.sql в Supabase')
 }else{
 for(const [id,display_name] of [['me','Саша'],['anna','Анна'],['max','Максим']])profiles[id]={id,display_name,nick:id}
 current='one'
 }
 app.innerHTML='<aside><header><strong class="grow">SANEK</strong><button class="primary" id="new" title="Новый чат">＋</button></header><input id="search" placeholder="Поиск по чатам"><nav></nav><footer>'+icon(name(me))+'<div class="grow">'+esc(name(me))+'<small>'+(db?'@'+esc(profiles[me].nick):'Демо · только на этом устройстве')+'</small></div>'+(db?'<button id="exit">Выйти</button>':'')+'</footer></aside><section><header></header><div id="log"></div><form id="compose"><textarea maxlength="4000" placeholder="Сообщение…"></textarea><button class="primary" title="Отправить">↑</button></form></section>'
 if(db)$('#exit').onclick=logout
 if(social){
 footer()
 document.addEventListener('click',e=>{
 const id=e.target.closest('[data-profile]')?.dataset.profile
 if(id)profile(id)
 if(e.target.matches('img.shot')&&!modal.open)popup('<img class="shot" src="'+e.target.src+'">')
 })
 $('#compose').insertAdjacentHTML('afterbegin','<input hidden type="file" id="upload" accept="image/png,image/jpeg,image/webp"><button type="button" id="camera" title="Прикрепить фото">📷</button>')
 $('#camera').onclick=()=>$('#upload').click()
 $('#upload').onchange=async e=>{
 const file=e.target.files[0],dest=current
 e.target.value=''
 if(!file)return
 const value=await encode(file)
 if(dest!==current)return
 attach();photo=value
 $('#compose').insertAdjacentHTML('beforebegin','<button id="attachment"><img class="avatar" src="'+photo+'"> Убрать фото ×</button>')
 $('#attachment').onclick=attach
 }
 }
 $('#new').onclick=social?createSocial:create;$('#search').oninput=list
 $('nav').onclick=e=>{const b=e.target.closest('button');if(b)select(b.dataset.room)}
 $('#log').onclick=async e=>{
 if(e.target.id==='older'){limit=Math.min(1000,limit+60);return refresh()}
 const id=e.target.dataset.delete
 if(id&&social)return removal($('#log').messages.find(m=>String(m.id)===id))
 if(id&&confirm('Удалить сообщение у всех?')){
 if(lan)await local('delete',{room:current,id});else if(db)await data(db.from('messages').delete().eq('id',id))
 else{demo.messages=demo.messages.filter(m=>m.id!=id);save()}
 refresh()
 }
 }
 const input=$('#compose textarea')
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#compose').requestSubmit()}}
 $('#compose').onsubmit=async e=>{
 e.preventDefault()
 const body=input.value.trim(),room=current
 if((!body&&!photo)||!room||input.disabled)return
 input.disabled=true
 try{
 if(lan)await local('send',{room,body});else if(db)await data(db.from('messages').insert({room,body:body||'📷',photo}))
 else{demo.messages.push({body,room,id:Date.now(),sender:me,sent:new Date()});save()}
 if(current===room){input.value='';attach()}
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


