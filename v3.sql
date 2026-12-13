-- SANEK 5. Run this file only, on top of schema.sql + upgrade.sql.
begin;
alter table public.messages add column if not exists official5 boolean default false;
alter table public.messages add column if not exists vanish timestamptz;
do $$ begin
 if to_regclass('public.cleared') is null then raise exception 'Сначала выполните upgrade.sql (SANEK 2)'; end if;
end $$;

alter table public.rooms drop constraint if exists rooms_kind_check;
alter table public.rooms add constraint rooms_kind_check check(kind in ('chat','global','channel','public_group','saved'));
create unique index if not exists own_notes on public.rooms(creator) where kind='saved';
alter table public.rooms add column if not exists pinned_id bigint;
alter table public.messages add column if not exists parent bigint,
 add column if not exists edited timestamptz,
 add column if not exists copied boolean not null default false,
 add column if not exists nonce uuid;
create unique index if not exists dedup on public.messages(sender,nonce);
create index if not exists messages_sender on public.messages(sender);
create index if not exists blocks_target on public.blocks(target);
create table if not exists public.attachments(
 message bigint primary key references public.messages on delete cascade,
 filename text not null check(length(filename) between 1 and 150),
 format text not null check(format in ('file','audio/webm','audio/mp4','audio/ogg')),
 payload bytea not null check(octet_length(payload) between 1 and 2097152),
 bytes integer generated always as (octet_length(payload)) stored
);
create table if not exists public.reactions(
 message bigint references public.messages on delete cascade,
 person uuid references public.profiles on delete cascade,
 emoji text not null check(emoji in ('❤️','👍','🔥','😂','😮','😢','👏','👎')),
 primary key(message,person)
);
create table if not exists public.preferences(
 person uuid references public.profiles on delete cascade,
 room uuid references public.rooms on delete cascade,
 pinned boolean not null default false, muted boolean not null default false,
 primary key(person,room)
);
create table if not exists public.activity(
 person uuid references public.profiles on delete cascade,
 room uuid references public.rooms on delete cascade,
 seen bigint not null default 0,
 typing_until timestamptz, primary key(person,room)
);
create index if not exists activity_room on public.activity(room,typing_until);
alter table public.attachments enable row level security;
alter table public.reactions enable row level security;
alter table public.preferences enable row level security;
alter table public.activity enable row level security;
revoke all on public.attachments,public.reactions,public.preferences,public.activity from public,anon,authenticated;
grant select on public.attachments,public.reactions,public.preferences,public.activity to authenticated;
grant insert,update on public.preferences to authenticated;
grant insert,delete,update on public.reactions to authenticated;

drop policy if exists file_visibility on public.attachments;
create policy file_visibility on public.attachments for select to authenticated using(exists(select from public.messages where id=message));
drop policy if exists emoji_visibility on public.reactions;
create policy emoji_visibility on public.reactions for select to authenticated using(exists(select from public.messages where id=message));
drop policy if exists emoji_change on public.reactions;
create policy emoji_change on public.reactions for all to authenticated
 using(person=auth.uid() and exists(select from public.messages where id=message))
 with check(person=auth.uid() and exists(select from public.messages where id=message));
drop policy if exists prefs on public.preferences;
create policy prefs on public.preferences for all to authenticated using(person=auth.uid()) with check(person=auth.uid() and exists(select from public.rooms where id=room));
drop policy if exists visible_activity on public.activity;
create policy visible_activity on public.activity for select to authenticated using(
 person=auth.uid() or exists(select from public.rooms r where r.id=room and r.title is null and public.can_send(r.id)));
do $$ begin
 if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='activity')
 then alter publication supabase_realtime add table public.activity; end if;
end $$;

-- Only an owner can operate the notebook. Never add other people to it.
create or replace function public.notebook() returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 select id into result from public.rooms where creator=auth.uid() and kind='saved';
 if result is null then
  insert into public.rooms(kind,creator,title,members) values ('saved',auth.uid(),'Избранное',array[auth.uid()])
  on conflict(creator) where kind='saved' do update set title=excluded.title returning id into result;
 end if;
 return result;
end $$;

create or replace function public.open_chat(invited uuid[],label text) returns uuid language plpgsql security definer set search_path='' as $$
declare people uuid[]; result uuid;
begin
 select array_agg(distinct x order by x) into people from unnest(invited || array[auth.uid()]) x;
 if auth.uid() is null or cardinality(people) not between 2 and 50
 or (label is null and cardinality(people)<>2)
 or (select count(*) from public.profiles where id=any(people))<>cardinality(people)
 then raise exception 'Проверьте участников'; end if;
 if exists(select from public.blocks where (owner=auth.uid() and target=any(people)) or (target=auth.uid() and owner=any(people)))
 then raise exception 'Переписка недоступна'; end if;
 insert into public.rooms(members,title,creator) values(people,label,case when label is not null then auth.uid() end)
 on conflict(members) where title is null do nothing returning id into result;
 if result is null then select id into result from public.rooms where members=people and title is null; end if;
 return result;
end $$;

create or replace function public.manage_room(dest uuid,action text,arg text default null)
 returns void language plpgsql security definer set search_path='' as $$
declare r public.rooms; uid uuid:=auth.uid();
begin
 select * into r from public.rooms where id=dest and uid=any(members) for update;
 if not found or r.kind in ('global','saved') then raise exception 'Недоступно'; end if;
 if action='pin' and (r.creator=uid or r.title is null) then
  if arg is not null and not exists(select from public.messages m where m.room=dest and m.id=arg::bigint) then raise exception 'Нет сообщения'; end if;
  update public.rooms set pinned_id=arg::bigint,updated_at=now() where id=dest;
 elsif r.creator is distinct from uid or r.title is null then raise exception 'Только для владельца';
 elsif action='rename' and length(trim(arg)) between 1 and 60 then
  update public.rooms set title=trim(arg),updated_at=now() where id=dest;
 elsif action='invite' and r.kind='chat' and not arg::uuid=any(r.members) and cardinality(r.members)<100
 and exists(select from public.profiles where id=arg::uuid)
 and not exists(select from public.blocks where owner=arg::uuid and target=uid) then
  update public.rooms set members=array_append(members,arg::uuid),updated_at=now() where id=dest;
 elsif action='remove' and r.kind='chat' and arg::uuid<>uid then
  update public.rooms set members=array_remove(members,arg::uuid),updated_at=now() where id=dest;
 elsif action='erase' and arg=r.title then delete from public.rooms where id=dest;
 else raise exception 'Действие недоступно'; end if;
end $$;
create or replace function public.membership(target uuid,joining boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.profiles where id=auth.uid()) then raise exception 'Нужен профиль'; end if;
 update public.rooms set members=case when joining then array_append(members,auth.uid()) else array_remove(members,auth.uid()) end,
 updated_at=clock_timestamp()
 where id=target and (
 (joining and kind in ('channel','public_group') and not auth.uid()=any(members)) or
 (not joining and auth.uid()=any(members) and creator is distinct from auth.uid() and kind in ('channel','chat','public_group') and title is not null));
 if not found then raise exception 'Действие недоступно'; end if;
end $$;

-- Single choice polls. A vote can only refer to an existing visible poll.
alter table public.messages add column if not exists choices text[];
alter table public.messages add column if not exists ended boolean not null default false;
create table if not exists public.ballots(
 message bigint references public.messages on delete cascade,
 person uuid references public.profiles on delete cascade,
 choice integer not null check(choice between 1 and 8),
 primary key(message,person)
);
alter table public.ballots enable row level security;
revoke all on public.ballots from public,anon,authenticated;
grant select on public.ballots to authenticated;
drop policy if exists voting on public.ballots;
create policy voting on public.ballots for select to authenticated using(exists(select from public.messages where id=message));

create or replace function public.publish_poll(dest uuid,question text,options text[],request_id uuid)
 returns bigint language plpgsql security definer set search_path='' as $$
declare mid bigint;
begin
 if auth.uid() is null or not public.can_send(dest) or not exists(select from public.rooms where id=dest and title is not null and kind<>'saved') then raise exception 'Недоступно'; end if;
 if question is null or length(trim(question)) not between 1 and 220 or options is null or array_ndims(options)<>1 or cardinality(options) not between 2 and 8
 or (select count(distinct lower(trim(x))) from unnest(options) x where length(trim(x)) between 1 and 90)<>cardinality(options)
 then raise exception 'Нужно от двух до восьми разных вариантов'; end if;
 insert into public.messages(room,sender,body,choices,nonce) values(dest,auth.uid(),trim(question),options,request_id)
 on conflict(sender,nonce) do nothing returning id into mid;
 return mid;
end $$;

create or replace function public.poll_vote(mid bigint,pick integer)
 returns void language plpgsql security definer set search_path='' as $$
declare m public.messages;
begin
 select mm.* into m from public.messages mm join public.rooms r on mm.room=r.id
 where mm.id=mid and mm.choices is not null and not mm.ended
 and (r.kind='global' or auth.uid()=any(r.members))
 and not exists(select from public.hidden_messages where owner=auth.uid() and message=mid)
 and not exists(select from public.blocks where owner=auth.uid() and target=mm.sender)
 for update of mm;
 if not found or auth.uid() is null then raise exception 'Опрос недоступен'; end if;
 if pick=-1 and m.sender=auth.uid() then update public.messages set ended=true where id=mid;
 elsif pick=0 then delete from public.ballots where message=mid and person=auth.uid();
 elsif pick between 1 and cardinality(m.choices) then
 insert into public.ballots(message,person,choice) values(mid,auth.uid(),pick) on conflict(message,person) do update set choice=excluded.choice;
 else raise exception 'Недоступно'; end if;
 update public.rooms set updated_at=clock_timestamp() where id=m.room;
end $$;
create or replace function public.community(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',id,'title',title,'kind',kind,'amount',cardinality(members),'joined',auth.uid()=any(members))
 from public.rooms where id=target and kind in ('public_group','channel')
$$;

-- Only the sender may change text. Attachment, room and sender cannot be reassigned.
create or replace function public.stamp_edit() returns trigger language plpgsql set search_path='' as $$
begin new.edited=clock_timestamp(); return new; end $$;
drop trigger if exists stamp on public.messages;
create trigger stamp before update of body on public.messages for each row execute function public.stamp_edit();
grant update(body) on public.messages to authenticated;
drop policy if exists edit_own on public.messages;
create policy edit_own on public.messages for update to authenticated using(sender=auth.uid() and choices is null and public.can_send(room)) with check(sender=auth.uid() and public.can_send(room));
drop trigger if exists notify_edit on public.messages;
create trigger notify_edit after update of body on public.messages for each row execute function public.bump_room();
create or replace function public.bump_reaction() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.rooms set updated_at=clock_timestamp() where id=(select room from public.messages where id=coalesce(new.message,old.message));
 return null;
end $$;
drop trigger if exists notify_reaction on public.reactions;
create trigger notify_reaction after insert or update or delete on public.reactions for each row execute function public.bump_reaction();
revoke update on public.reactions from authenticated;
grant update(emoji) on public.reactions to authenticated;
create or replace function public.react(mid bigint,symbol text) returns void language plpgsql set search_path='' as $$
begin
 delete from public.reactions where person=auth.uid() and message=mid and emoji=symbol;
 if not found then
 insert into public.reactions(message,person,emoji) values(mid,auth.uid(),symbol)
 on conflict(message,person) do update set emoji=excluded.emoji;
 end if;
end $$;

-- All media is subject to the same visibility rules as the parent message.
create or replace function public.send_post(dest uuid, txt text, request_id uuid, reply bigint default null,
 image_data text default null, attachment jsonb default null, source_id bigint default null)
 returns bigint language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); result bigint; orig public.messages; item public.attachments; buf bytea; fname text; fmt text;
begin
 if uid is null or not public.can_send(dest) then raise exception 'Отправка недоступна'; end if;
 if image_data is not null and length(image_data)>260000 then raise exception 'Слишком большое фото'; end if;
 if request_id is null then raise exception 'Укажите ключ отправки'; end if;
 perform pg_advisory_xact_lock(hashtext(uid::text));
 select id into result from public.messages where sender=uid and nonce=request_id;
 if found then return result; end if;
 if reply is not null and not exists(select from public.messages where id=reply and room=dest) then raise exception 'Сообщение удалено'; end if;
 if source_id is not null then
  select m.* into orig from public.messages m join public.rooms r on r.id=m.room
   where m.id=source_id and (m.vanish is null or m.vanish>now()) and public.allowed4(m.room,false) and (r.kind='global' or uid=any(r.members))
   and not exists(select from public.hidden_messages where owner=uid and message=m.id)
   and not exists(select from public.cleared where owner=uid and room=m.room and upto>=m.id)
   and not exists(select from public.blocks where owner=uid and target=m.sender and r.title is not null);
  if not found then raise exception 'Нельзя переслать это сообщение'; end if;
  txt=orig.body;image_data=orig.photo;
  if orig.choices is not null then txt=txt||E'\n• '||array_to_string(orig.choices,E'\n• '); end if;
  select * into item from public.attachments where message=source_id;
  buf=item.payload; fname=item.filename; fmt=item.format;
 elsif attachment is not null then
  if length(attachment->>'data')>2796204 then raise exception 'Лимит файла 2 МБ'; end if;
  buf=decode(attachment->>'data','base64');fname=attachment->>'name';fmt=attachment->>'type';
 end if;
 if buf is not null and (select coalesce(sum(a.bytes),0) from public.attachments a join public.messages m on a.message=m.id where m.sender=uid)+octet_length(buf)>33554432
 then raise exception 'Лимит файлов 32 МБ на пользователя. Удалите старые вложения.'; end if;
 insert into public.messages(room,sender,body,photo,parent,nonce,copied)
 values(dest,uid,txt,image_data,reply,request_id,source_id is not null) returning id into result;
 if buf is not null then insert into public.attachments(message,filename,format,payload) values(result,fname,fmt,buf); end if;
 return result;
end $$;
create or replace function public.get_file(mid bigint) returns text language sql stable set search_path='' as $$
 select encode(payload,'base64') from public.attachments where message=mid
$$;

create or replace function public.pulse(dest uuid,last_seen bigint default null,writing boolean default false)
 returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); r public.rooms;
begin
 select * into r from public.rooms where id=dest and (kind='global' or uid=any(members));
 if not found or uid is null then raise exception 'Нет доступа'; end if;
 if last_seen is not null and not exists(select from public.messages where room=dest and id=last_seen) then return; end if;
 insert into public.activity(person,room,seen,typing_until)
 values(uid,dest,coalesce(last_seen,0),case when writing and r.title is null and public.can_send(dest) then now()+interval '5 seconds' end)
 on conflict(person,room) do update set seen=greatest(public.activity.seen,excluded.seen),typing_until=case when last_seen is not null and not writing then public.activity.typing_until else excluded.typing_until end;
end $$;

create or replace function public.inbox() returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(t) order by (t.kind='global') desc,t.pinned desc,t.latest desc nulls last,t.updated_at desc),'[]'::jsonb) from (
 select r.id,r.title,r.kind,r.creator,r.updated_at,r.pinned_id,cardinality(r.members) as amount,
 case when r.title is null then (array_remove(r.members,auth.uid()))[1] end peer,
 coalesce(p.pinned,false) pinned,coalesce(p.muted,false) muted,
 coalesce(a.seen,0) seen,coalesce(other.seen,0) receipt,other.typing_until,
 l.id latest,l.sender,l.sent,left(l.body,110) snippet,
 (select count(*) from (select 1 from public.messages m where m.room=r.id and m.id>coalesce(a.seen,0) and m.sender<>auth.uid() limit 100) z) unread,
 case when r.pinned_id is not null then (select left(mm.body,100) from public.messages mm where mm.id=r.pinned_id and mm.room=r.id) end pin_text,
 public.can_send(r.id) writable
 from public.rooms r
 left join public.preferences p on p.room=r.id and p.person=auth.uid()
 left join public.activity a on a.room=r.id and a.person=auth.uid()
 left join public.activity other on r.title is null and other.room=r.id and other.person<>auth.uid()
 left join lateral (select * from public.messages m where m.room=r.id order by m.id desc limit 1) l on true
 where l.id is not null or not exists(select from public.cleared c where c.room=r.id and c.owner=auth.uid())
 ) t
$$;
create or replace function public.photos(ids bigint[]) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(t.id,t.photo),'{}'::jsonb) from (select id,photo from public.messages where photo is not null and id=any(ids) limit 16) t
$$;
create or replace function public.timeline(dest uuid,older bigint default null,newer bigint default null,focus bigint default null)
 returns jsonb language sql stable set search_path='' as $$
 with batch as (
 (select m.* from public.messages m where m.room=dest and newer is null and (older is null or id<older) and (focus is null or id<=focus)
 order by m.id desc limit 36)
 union all
 (select m.* from public.messages m where m.room=dest and m.id>coalesce(focus,newer) order by m.id limit 36)
 )
 select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]'::jsonb) from (
 select m.id,m.body,m.sender,m.sent,(m.photo is not null) has_photo,m.edited,m.copied,m.parent,m.nonce,
 m.choices,m.ended,m.vanish,m.official5,
 case when m.choices is not null then (select jsonb_agg(to_jsonb(totals)) from
 (select b.choice,count(*) n,bool_or(b.person=auth.uid()) mine from public.ballots b where b.message=m.id group by b.choice) totals) end totals,
 a.filename,a.bytes,a.format,q.sender quote_author,left(q.body,150) quote,
 (select jsonb_agg(to_jsonb(s)) from (select emoji,count(*) n,bool_or(person=auth.uid()) mine from public.reactions where message=m.id group by emoji order by min(person::text)) s) reactions
 from batch m left join public.messages q on q.id=m.parent and q.room=m.room
 left join public.attachments a on a.message=m.id) t
$$;
create or replace function public.matches(dest uuid,term text,media boolean default false,before_id bigint default null)
 returns table(id bigint,sender uuid,body text,sent timestamptz) language sql stable set search_path='' as $$
 select m.id,m.sender,left(m.body,160),m.sent from public.messages m
 where m.room=dest and (before_id is null or m.id<before_id)
 and (not media or m.photo is not null or exists(select from public.attachments where message=m.id))
 and (strpos(lower(m.body),lower(term))>0 or exists(select from public.attachments a where a.message=m.id and strpos(lower(a.filename),lower(term))>0)) order by m.id desc limit 40
$$;
create or replace function public.directory_v3(ids uuid[] default null,term text default null)
 returns table(id uuid,nick text,display_name text,avatar text) language sql stable set search_path='' as $$
 select p.id,p.nick,p.display_name,p.avatar from public.profiles p where p.id=any(ids)
 or (term is not null and (strpos(p.nick,lower(term))>0 or strpos(lower(p.display_name),lower(term))>0))
 order by (p.nick=lower(term)) desc nulls last,p.nick limit 60
$$;
create or replace function public.person_card(target uuid) returns jsonb language sql stable set search_path='' as $$
 select to_jsonb(p)||jsonb_build_object('birth',b.birthday,'visible',b.visible,'rating',public.rating(p.id),
 'blocked',exists(select from public.blocks where owner=auth.uid() and blocks.target=p.id))
 from public.profiles p left join public.birthdays b on p.id=b.person where p.id=person_card.target
$$;
create or replace function public.save_profile(label text,about text,image_data text,dob date,show_birth boolean)
 returns void language plpgsql set search_path='' as $$
begin
 update public.profiles set display_name=trim(label),bio=about,avatar=image_data where id=auth.uid();
 insert into public.birthdays(person,birthday,visible) values(auth.uid(),dob,show_birth)
 on conflict(person) do update set birthday=excluded.birthday,visible=excluded.visible;
end $$;

-- Central actions use caller rights. All reads and writes pass through row policies.
create or replace function public.chat_action(op text,dest uuid default null,mid bigint default null,target uuid default null,val text default null)
 returns jsonb language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 case op
 when 'members' then return (select to_jsonb(members) from public.rooms where id=dest);
 when 'blocks' then return (select coalesce(jsonb_agg(b.target),'[]'::jsonb) from public.blocks b where owner=uid);
 when 'block' then insert into public.blocks(owner,target) values(uid,chat_action.target) on conflict do nothing;
 when 'unblock' then delete from public.blocks b where b.owner=uid and b.target=chat_action.target;
 when 'vote' then
  delete from public.votes where voter=uid and person=target;
  if val<>'0' then insert into public.votes(voter,person,score) values(uid,target,val::integer); end if;
 when 'edit' then
  update public.messages set body=trim(val) where id=mid and sender=uid;
  if not found then raise exception 'Нельзя изменить сообщение'; end if;
 when 'delete' then
  delete from public.messages where id=mid and sender=uid;
  if not found then raise exception 'Удаление недоступно'; end if;
 when 'hide' then insert into public.hidden_messages(owner,message) select uid,id from public.messages where id=mid on conflict do nothing;
 when 'mute' then
  insert into public.preferences(person,room,muted) values(uid,dest,val::boolean)
  on conflict(person,room) do update set muted=excluded.muted;
 when 'pin' then
  insert into public.preferences(person,room,pinned) values(uid,dest,val::boolean)
  on conflict(person,room) do update set pinned=excluded.pinned;
 else raise exception 'Неизвестная команда';
 end case;
 return 'true'::jsonb;
end $$;
-- SANEK 3.1. Counters stay outside the API schema and are updated atomically.
create schema if not exists sanek_private;
revoke all on schema sanek_private from public,anon,authenticated;
create table if not exists sanek_private.usage_windows (
 actor uuid not null references public.profiles(id) on delete cascade,
 scope text not null,
 started timestamptz not null,
 total integer not null,
 primary key(actor,scope)
);
alter table sanek_private.usage_windows enable row level security;
revoke all on sanek_private.usage_windows from public,anon,authenticated;
create or replace function sanek_private.consume(actor_id uuid, category text, seconds integer, ceiling integer)
returns void language plpgsql security definer set search_path='' as $$
declare stamp timestamptz:=clock_timestamp(); window_size interval:=make_interval(secs=>seconds);
begin
 insert into sanek_private.usage_windows as w(actor,scope,started,total)
 values(actor_id,category,stamp,1)
 on conflict (actor,scope) do update set
 started=case when w.started+window_size<=stamp then stamp else w.started end,
 total=case when w.started+window_size<=stamp then 1 else w.total+1 end
 where w.started+window_size<=stamp or w.total<ceiling;
 if not found then raise exception 'Слишком часто. Повторите через несколько секунд.' using errcode='P0001'; end if;
end $$;
revoke all on function sanek_private.consume(uuid,text,integer,integer) from public,anon,authenticated;

create or replace function sanek_private.guard_changes() returns trigger
 language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 -- Trusted administrative imports have no Auth identity. Client writes additionally require RLS.
 if uid is null then return new; end if;
 if tg_table_name='messages' and current_setting('sanek.queued',true)='yes' then uid:=new.sender; end if;
 if tg_table_name='rooms' then
  if new.kind<>'saved' then perform sanek_private.consume(uid,'rooms',60,6); end if;
 elsif tg_table_name='messages' then
  if new.sender<>uid or (auth.uid()=uid and not public.can_send(new.room)) then raise exception 'Нет доступа к отправке'; end if;
  if tg_op='INSERT' then
   perform sanek_private.consume(uid,'posts',10,18);
   perform sanek_private.consume(uid,'minute',60,80);
   if new.photo is not null then
    perform sanek_private.consume(uid,'pictures',60,12);
    if coalesce((select sum(octet_length(photo)) from public.messages where sender=uid and photo is not null),0)
       +octet_length(new.photo)>33554432 then raise exception 'Лимит фото 32 МБ. Удалите старые фотографии.'; end if;
   end if;
  else perform sanek_private.consume(uid,'edits',10,16); end if;
 elsif tg_table_name='reactions' then
  perform sanek_private.consume(uid,'react',10,30);
 elsif tg_table_name='ballots' then
  perform sanek_private.consume(uid,'poll',10,20);
 end if;
 return new;
end $$;
revoke all on function sanek_private.guard_changes() from public,anon,authenticated;
drop trigger if exists sanek_posts on public.messages;
create trigger sanek_posts after insert or update of body on public.messages for each row execute function sanek_private.guard_changes();
drop trigger if exists sanek_rooms on public.rooms;
create trigger sanek_rooms after insert on public.rooms for each row execute function sanek_private.guard_changes();
drop trigger if exists sanek_reactions on public.reactions;
create trigger sanek_reactions after insert or update on public.reactions for each row execute function sanek_private.guard_changes();
drop trigger if exists sanek_ballots on public.ballots;
create trigger sanek_ballots after insert or update on public.ballots for each row execute function sanek_private.guard_changes();

-- An authenticated session needs a completed profile to see the global room.
alter policy participants on public.rooms using(
 (kind='global' and exists(select from public.profiles where id=auth.uid()))
 or members @> array[auth.uid()]);
revoke all on function public.stamp_edit(),public.bump_reaction(),public.bump_room() from public,anon,authenticated;

-- Limit grants to the exact API signatures installed by this application.
do $$ declare fn regprocedure;
begin
 foreach fn in array array[
 'public.publish_poll(uuid,text,text[],uuid)'::regprocedure,
 'public.poll_vote(bigint,integer)'::regprocedure,
 'public.community(uuid)'::regprocedure,
 'public.notebook()'::regprocedure,
 'public.manage_room(uuid,text,text)'::regprocedure,
 'public.react(bigint,text)'::regprocedure,
 'public.send_post(uuid,text,uuid,bigint,text,jsonb,bigint)'::regprocedure,
 'public.get_file(bigint)'::regprocedure,
 'public.pulse(uuid,bigint,boolean)'::regprocedure,
 'public.inbox()'::regprocedure,
 'public.photos(bigint[])'::regprocedure,
 'public.timeline(uuid,bigint,bigint,bigint)'::regprocedure,
 'public.matches(uuid,text,boolean,bigint)'::regprocedure,
 'public.directory_v3(uuid[],text)'::regprocedure,
 'public.person_card(uuid)'::regprocedure,
 'public.save_profile(text,text,text,date,boolean)'::regprocedure,
 'public.chat_action(text,uuid,bigint,uuid,text)'::regprocedure
 ] loop
 execute format('revoke all on function %s from public,anon',fn);
 execute format('grant execute on function %s to authenticated',fn);
 end loop;
end $$;
-- SANEK 3.2: handles are unique. Account ownership and message IDs never change.
create or replace function public.edit_profile_v32(
    label text, about text, image_data text, dob date, show_birth boolean,
    previous_nick text, new_nick text
) returns void language plpgsql security definer set search_path='' as $$
declare
    uid uuid := auth.uid();
    handle text := lower(regexp_replace(trim(new_nick),'^@',''));
    present text;
begin
    if uid is null then raise exception 'Войдите заново'; end if;
    if handle is null or handle !~ '^[a-z0-9_]{3,24}$' then
        raise exception 'Ник должен содержать от 3 до 24 символов: a–z, 0–9 или _';
    end if;
    select nick into present from public.profiles where id=uid for update;
    if not found or present is distinct from previous_nick then
        raise exception 'Профиль изменился. Откройте его заново.';
    end if;
    if present<>handle then
        begin
            update public.profiles set nick=handle where id=uid;
        exception when unique_violation then
            raise exception 'Этот ник уже занят';
        end;
    end if;
    perform public.save_profile(label,about,image_data,dob,show_birth);
end $$;
create or replace function public.current_handles(ids uuid[]) returns jsonb
language sql stable security invoker set search_path='' as $$
    select coalesce(jsonb_object_agg(id,nick),'{}'::jsonb) from public.profiles where id=any(ids)
$$;
revoke all on function public.edit_profile_v32(text,text,text,date,boolean,text,text),public.current_handles(uuid[]) from public,anon;
grant execute on function public.edit_profile_v32(text,text,text,date,boolean,text,text),public.current_handles(uuid[]) to authenticated;




-- SANEK 4
alter table public.profiles add column if not exists joined4 timestamptz;
alter table public.profiles alter column joined4 set default now();
create table if not exists sanek_private.presence(person uuid primary key references public.profiles on delete cascade, seen timestamptz);
create table if not exists sanek_private.staff(person uuid primary key references public.profiles on delete cascade,role text not null check(role in ('owner','admin','mod','user')),verified boolean default false);
create table if not exists sanek_private.sanctions(person uuid references public.profiles on delete cascade, scope uuid,kind text check(kind in ('ban','mute','admin')),until_at timestamptz not null,reason text,primary key(person,scope));
create table if not exists sanek_private.flags(id bigint generated always as identity primary key,author uuid, target uuid,dest uuid,detail text,created timestamptz default now(),done boolean default false);
create table if not exists sanek_private.links(token uuid primary key default gen_random_uuid(),dest uuid references public.rooms on delete cascade,expires timestamptz,remaining int,approval boolean);
create table if not exists sanek_private.requests(dest uuid references public.rooms on delete cascade,person uuid references public.profiles on delete cascade,primary key(dest,person));
alter table public.rooms add column if not exists handle text unique check(handle ~ '^[a-z0-9_]{3,24}$'),add column if not exists slow int default 0;
alter table public.messages add column if not exists vanish timestamptz;
create table if not exists sanek_private.stories(id uuid primary key default gen_random_uuid(),person uuid references public.profiles on delete cascade,body text,photo text,created timestamptz default now());
create table if not exists sanek_private.comments(id bigint generated always as identity primary key,person uuid references public.profiles on delete cascade,mid bigint references public.messages on delete cascade,body text,created timestamptz default now());
create table if not exists sanek_private.queue(id uuid primary key default gen_random_uuid(),person uuid references public.profiles on delete cascade,dest uuid references public.rooms on delete cascade,body text,at_time timestamptz);
revoke all on all tables in schema sanek_private from anon,authenticated,public;

create or replace function public.allowed4(dest uuid,writing boolean) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not exists(select from sanek_private.sanctions s where s.person=auth.uid() and s.scope in ('00000000-0000-0000-0000-000000000000'::uuid,dest) and s.until_at>now() and (s.kind='ban' or writing and s.kind='mute'))
$$;
drop policy if exists allowed_rooms on public.rooms;
create policy allowed_rooms on public.rooms as restrictive for select to authenticated using(public.allowed4(id,false));
drop policy if exists live_messages on public.messages;
create policy live_messages on public.messages as restrictive for select to authenticated using(public.allowed4(room,false) and (vanish is null or vanish>now()));
create or replace function sanek_private.check4() returns trigger language plpgsql security definer set search_path='' as $$
declare delay int; boss uuid;
begin
 if tg_table_name='messages' then
 if not exists(select from public.rooms r where r.id=new.room and (r.kind='global' or new.sender=any(r.members)) and (r.kind<>'channel' or r.creator=new.sender)) or exists(select from sanek_private.sanctions s where s.person=new.sender and s.scope in ('00000000-0000-0000-0000-000000000000'::uuid,new.room) and s.kind in ('mute','ban') and s.until_at>now()) then raise exception 'Отправка ограничена'; end if;
 select slow,creator into delay,boss from public.rooms where id=new.room;
 if tg_op='INSERT' and delay>0 and boss is distinct from new.sender then
 perform pg_advisory_xact_lock(hashtext(new.sender::text));
 if exists(select from public.messages where room=new.room and sender=new.sender and sent>clock_timestamp()-make_interval(secs=>delay)) then raise exception 'Включён медленный режим. Подождите.'; end if;
 end if;
 elsif tg_table_name='rooms' then
 if new.handle is not null then
 perform pg_advisory_xact_lock(hashtext(new.handle));
 if exists(select from public.profiles where nick=new.handle) then raise exception 'Ник уже занят';end if;
 end if;
 if exists(select from sanek_private.sanctions s where s.scope=new.id and s.person=any(new.members) and s.kind='ban' and s.until_at>now() and (tg_op='INSERT' or not s.person=any(old.members))) then raise exception 'Доступ ограничен';end if;
 else
 perform pg_advisory_xact_lock(hashtext(new.nick));
 if exists(select from public.rooms where handle=new.nick) then raise exception 'Ник уже занят';end if;
 end if;
 return new;
end $$;
drop trigger if exists check4 on public.messages;
create trigger check4 before insert or update of body on public.messages for each row execute function sanek_private.check4();
drop trigger if exists check4 on public.rooms;
create trigger check4 before insert or update of members,handle on public.rooms for each row execute function sanek_private.check4();
drop trigger if exists check4 on public.profiles;
create trigger check4 before insert or update of nick on public.profiles for each row execute function sanek_private.check4();

alter table public.profiles add column if not exists number5 bigint generated always as identity;
create unique index if not exists number5 on public.profiles(number5);
create table if not exists sanek_private.cards5(person uuid primary key references public.profiles on delete cascade, song text, pics text[] default '{}', badge text, color int default 0);
alter table sanek_private.cards5 add column if not exists hide_song boolean default false,add column if not exists hide_pics boolean default false;
create table if not exists sanek_private.help5(id bigint generated always as identity primary key, person uuid, body text,answer text,created timestamptz default now());
create table if not exists sanek_private.options5(id int primary key,paused timestamptz,notice text);
insert into sanek_private.options5 values(1,null,'') on conflict do nothing;
create table if not exists sanek_private.peers5(dest uuid references public.rooms on delete cascade,person uuid references public.profiles on delete cascade,primary key(dest,person));
revoke all on all tables in schema sanek_private from anon,authenticated,public;
create or replace function public.hub5(op text,dest uuid default null,target uuid default null,val text default '',num bigint default 0) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); boss boolean; staff boolean; r public.rooms; blocked boolean; result jsonb;
begin
if u is null or not exists(select from public.profiles where id=u) then raise exception 'Войдите';end if;
select exists(select from sanek_private.staff where person=u and role='owner'),exists(select from sanek_private.staff where person=u and role<>'user') into boss,staff;
blocked:=not public.allowed4(null,false);
if op='help' then return coalesce((select jsonb_agg(to_jsonb(t)) from (select h.*,p.nick from sanek_private.help5 h join public.profiles p on p.id=h.person where h.person=u or staff and not blocked order by (h.answer is null) desc,h.id desc limit 60)t),'[]');
elsif op='ask' and length(trim(val)) between 3 and 1000 then perform sanek_private.consume(u,'ticket',3600,4);insert into sanek_private.help5(person,body) values(u,val);return 'true';
elsif blocked then raise exception 'Нет доступа';end if;
if op='config' then return (select to_jsonb(o)||jsonb_build_object('badges',(select jsonb_object_agg(person,jsonb_build_array(badge,color)) from sanek_private.cards5 where badge is not null)) from sanek_private.options5 o);
elsif op='options' and boss and num between 0 and 1440 then update sanek_private.options5 set notice=left(val,200),paused=case when num>0 then now()+make_interval(mins=>num::int) end;
elsif op='answer' and staff and length(trim(val)) between 1 and 1000 then update sanek_private.help5 set answer=val where id=num and answer is null;
elsif op='badge' and boss and num between 0 and 4 then insert into sanek_private.cards5(person,badge,color) values(target,nullif(left(trim(val),24),''),num) on conflict(person) do update set badge=excluded.badge,color=excluded.color;
elsif op='card' then return (select jsonb_build_object('number',p.number5,'song',case when u=target or not c.hide_song then c.song end,'pics',case when u=target or not c.hide_pics then c.pics end,'hidden',case when u=target then jsonb_build_array(c.hide_song,c.hide_pics) end) from public.profiles p left join sanek_private.cards5 c on c.person=p.id where p.id=target);
elsif op='privacy' and val in ('pics','song') then
 insert into sanek_private.cards5(person) values(u) on conflict do nothing;
 update sanek_private.cards5 set hide_pics=case when val='pics' then not hide_pics else hide_pics end,hide_song=case when val='song' then not hide_song else hide_song end where person=u;
elsif op='official' and length(trim(val)) between 1 and 4000 and public.can_send(dest) and exists(select from public.rooms where id=dest and creator=u and title is not null and kind not in ('global','saved')) then
 insert into public.messages(room,sender,body,official5) values(dest,u,val,true);
elsif op='song' and public.allowed4(null,true) then insert into sanek_private.cards5(person,song) values(u,left(val,300)) on conflict(person) do update set song=excluded.song;
elsif op='pic' and public.allowed4(null,true) and length(val)<=60000 and val ~ '^data:image/webp;base64,[a-zA-Z0-9+/]+=*$' then insert into sanek_private.cards5 as c(person,pics) values(u,array[val]) on conflict(person) do update set pics=array_prepend(val,c.pics[1:4]);
elsif op='removePic' then update sanek_private.cards5 set pics=array_remove(pics,pics[num::int]) where person=u;
elsif op='discover' then return coalesce((select jsonb_agg(to_jsonb(t)) from (select id,title,handle,cardinality(members) amount from public.rooms where kind='channel' and not u=any(members) and public.allowed4(id,false) order by cardinality(members) desc,updated_at desc limit 30)t),'[]');
else
select * into r from public.rooms where id=dest and creator=u and title is not null and kind not in ('global','saved') and public.allowed4(id,true) for update;
if not found or target=u or not coalesce(target=any(r.members),false) then raise exception 'Нужен другой участник и права создателя';end if;
if op='transfer' then update public.rooms set creator=target where id=dest;delete from sanek_private.peers5 p where p.dest=r.id and person=target;
elsif op='co' then insert into sanek_private.peers5 values(dest,target) on conflict do nothing;
elsif op='unco' then delete from sanek_private.peers5 p where p.dest=r.id and person=target;
else raise exception 'Недоступно';end if;
end if;return 'true';end $$;
revoke all on function public.hub5(text,uuid,uuid,text,bigint) from public,anon;
grant execute on function public.hub5(text,uuid,uuid,text,bigint) to authenticated;


create or replace function public.control4(op text,dest uuid default null,target uuid default null,val text default '',extra int default 0,mid bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); z uuid:='00000000-0000-0000-0000-000000000000'; sc uuid:=coalesce(dest,z); r public.rooms; role4 text; tr text; boss boolean; manager boolean; member boolean; k uuid; l sanek_private.links; result jsonb;
begin
 if u is null or not exists(select from public.profiles where id=u) then raise exception 'Нужен профиль';end if;
 if not public.allowed4(null,false) then raise exception 'Аккаунт заблокирован · %',(select reason from sanek_private.sanctions where person=u and scope=z);end if;
 select coalesce((select role from sanek_private.staff where person=u),'user') into role4;
 select coalesce((select role from sanek_private.staff where person=target),'user') into tr;
 select * into r from public.rooms where id=dest;
 member:=coalesce((r.kind='global' or u=any(r.members)) and public.allowed4(dest,false),false);
 boss:=coalesce((r.creator=u or exists(select from sanek_private.peers5 p where p.dest=r.id and p.person=u)) and r.title is not null and r.kind not in ('global','saved') and member,false);
 manager:=case when dest is null then role4 in ('owner','admin','mod') else boss or (member and exists(select from sanek_private.sanctions where person=u and scope=dest and kind='admin' and until_at>now())) end;
 if op='status' then return jsonb_build_object('role',role4,'manager',manager,'owner',boss,'handle',case when member then r.handle end,'slow',case when member then r.slow end);
 elsif op='verified' then return coalesce((select jsonb_agg(person) from sanek_private.staff where verified),'[]');
 elsif op='resolve' then
 select id into k from public.profiles where nick=lower(val);if found then return jsonb_build_object('person',k);end if;
 select * into r from public.rooms where handle=lower(val) and (kind in ('channel','public_group') or u=any(members)) and public.allowed4(id,false);
 if found then return jsonb_build_object('dest',r.id,'joined',u=any(r.members));end if;return null;
 elsif op='report' and (target is not null or member) and length(trim(val)) between 2 and 500 then
 perform sanek_private.consume(u,'report',60,4);
 insert into sanek_private.flags(author,target,dest,detail) values(u,target,dest,left(val,500));return 'true';
 elsif op='dashboard' and manager then
 return jsonb_build_object('users',case when dest is null then (select count(*) from public.profiles) else cardinality(r.members) end,
 'online',case when dest is null then (select count(*) from sanek_private.presence where seen>now()-interval '2 minutes') end,
 'fresh',case when dest is null then (select count(*) from public.profiles where joined4>now()-interval '1 day') end,
 'posts',(select count(*) from public.messages m where dest is null or m.room=dest),
 'comments',(select count(*) from sanek_private.comments c join public.messages m on c.mid=m.id where m.room=dest),
 'readers',(select count(*) from public.activity a where a.room=dest and a.seen>0),
 'reactions',(select count(*) from public.reactions a join public.messages m on a.message=m.id where m.room=dest),
 'today',(select count(*) from public.messages m where (dest is null or m.room=dest) and m.sent>now()-interval '1 day'),
 'rooms',(select count(*) from public.rooms where dest is null),
 'flags',(select jsonb_agg(to_jsonb(f)) from (select a.id,a.target,a.detail,a.dest,p.nick,t.title from sanek_private.flags a left join public.profiles p on p.id=a.target left join public.rooms t on t.id=a.dest where not a.done and control4.dest is null order by a.id desc limit 50) f),
 'pending',(select jsonb_agg(jsonb_build_object('id',p.id,'nick',p.nick)) from sanek_private.requests q join public.profiles p on p.id=q.person where q.dest=control4.dest),
 'rules',(select jsonb_agg(jsonb_build_object('id',p.id,'nick',p.nick,'kind',s.kind,'reason',s.reason)) from sanek_private.sanctions s join public.profiles p on p.id=s.person where s.scope=sc and s.until_at>now()));
 elsif op='close' and dest is null and manager then update sanek_private.flags set done=true where id=mid;
 elsif op='role' and dest is null and role4='owner' and target<>u and tr<>'owner' and val in ('admin','mod','user') then
 insert into sanek_private.staff(person,role) values(target,val) on conflict(person) do update set role=excluded.role;
 elsif op='verify' and role4 in ('admin','owner') and dest is null then
 insert into sanek_private.staff(person,role,verified) values(target,'user',true) on conflict(person) do update set verified=not sanek_private.staff.verified;
 elsif op in ('mute','ban','admin','clear') and manager and target<>u and target is distinct from r.creator and (dest is not null or tr='user' or role4='owner' and tr<>'owner' or role4='admin' and tr='mod') then
 if op='admin' and (not boss or not target=any(r.members) or exists(select from sanek_private.sanctions where scope=sc and person=target and kind='ban' and until_at>now())) or (not boss and exists(select from sanek_private.sanctions where person=target and scope=sc and kind='admin')) then raise exception 'Недостаточно прав'; end if;
 if op='clear' then delete from sanek_private.sanctions where person=target and scope=sc;
 else
 insert into sanek_private.sanctions values(target,sc,op,case when extra>0 then now()+make_interval(mins=>extra) else 'infinity'::timestamptz end,left(val,200))
 on conflict(person,scope) do update set kind=excluded.kind,until_at=excluded.until_at,reason=excluded.reason;
 end if;
 elsif op='handle' and boss then update public.rooms set handle=nullif(lower(trim(val)),'') where id=dest;
 elsif op='slow' and boss and extra between 0 and 3600 then update public.rooms set slow=extra where id=dest;
 elsif op='link' and manager and dest is not null and extra between 1 and 500 then
 insert into sanek_private.links(dest,expires,remaining,approval) values(dest,now()+make_interval(hours=>greatest(1,least(168,coalesce(mid,24)))::int),extra,val='ask') returning token into k;return to_jsonb(k);
 elsif op='redeem' then
 select * into l from sanek_private.links where token=target and remaining>0 and expires>now() for update;
 if not found or not public.allowed4(l.dest,false) then raise exception 'Приглашение недоступно';end if;
 if not exists(select from public.rooms where id=l.dest and u=any(members)) then
 if l.approval then insert into sanek_private.requests values(l.dest,u) on conflict do nothing; if not found then return 'null';end if;
 else update public.rooms set members=array_append(members,u),updated_at=now() where id=l.dest;end if;
 update sanek_private.links set remaining=remaining-1 where token=target;
 if l.approval then return 'null';end if;
 end if;return to_jsonb(l.dest);
 elsif op='decide' and manager and dest is not null then
 delete from sanek_private.requests q where q.dest=control4.dest and person=target;
 if found and val='yes' then update public.rooms set members=array_append(members,target),updated_at=now() where id=dest and not target=any(members);end if;
 else raise exception 'Недостаточно прав';end if;
 return 'true';
end $$;

create table if not exists sanek_private.bots(token uuid primary key default gen_random_uuid(),person uuid references public.profiles on delete cascade,dest uuid unique references public.rooms on delete cascade);
revoke all on sanek_private.bots from public,anon,authenticated;
create or replace function public.bot_post4(secret uuid,content text) returns void language plpgsql security definer set search_path='' as $$
declare b sanek_private.bots;
begin
 select x.* into b from sanek_private.bots x join public.rooms r on r.id=x.dest where x.token=secret and x.person=r.creator and r.kind='channel';
 if not found or length(trim(content)) not between 1 and 3500 then raise exception 'Недоступно';end if;
 perform sanek_private.consume(b.person,'bot',60,10);
 insert into public.messages(room,sender,body) values(b.dest,b.person,'🤖 Бот · '||content);
end $$;
revoke all on function public.bot_post4(uuid,text) from public;
grant execute on function public.bot_post4(uuid,text) to anon,authenticated;

create or replace function public.tick4() returns void language plpgsql security definer set search_path='' as $$
declare job sanek_private.queue;
begin
 if auth.uid() is not null and exists(select from public.profiles where id=auth.uid()) and public.allowed4(null,false) then
 insert into sanek_private.presence values(auth.uid(),now()) on conflict(person) do update set seen=now();
 end if;
 delete from public.messages where vanish<=now();
 delete from sanek_private.stories where created<=now()-interval '24 hours';
 delete from sanek_private.links where expires<=now() or remaining<=0;
 for job in select * from sanek_private.queue where at_time<=now() order by at_time limit 40 for update skip locked loop
 begin
 if exists(select from public.rooms r where r.id=job.dest and (r.kind='global' or job.person=any(r.members)) and
 (r.title is not null or not exists(select from public.blocks b where b.owner=any(r.members) and b.target=any(r.members)))) then
 perform set_config('sanek.queued','yes',true);
 insert into public.messages(sender,room,body) values(job.person,job.dest,job.body);
 perform set_config('sanek.queued','no',true);
 end if;
 delete from sanek_private.queue where id=job.id;
 exception when others then
 if job.at_time<now()-interval '24 hours' then delete from sanek_private.queue where id=job.id; end if;
 end;
 end loop;
end $$;
create index if not exists expiring4 on public.messages(vanish) where vanish is not null;
create or replace function public.extra4(op text,dest uuid default null,val text default '',pic text default null,mid bigint default null,at_time timestamptz default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();r public.rooms;k uuid;outp jsonb;
begin
 if not public.allowed4(dest,false) or not exists(select from public.profiles where id=u) then raise exception 'Нет доступа'; end if;
 if op='stories' then
 return (select coalesce(jsonb_agg(to_jsonb(t)),'[]') from (select s.id,s.person,s.created,s.body,s.photo,p.nick from sanek_private.stories s join public.profiles p on p.id=s.person where s.created>now()-interval '24 hours' and not exists(select from public.blocks b where (b.owner=u and b.target=s.person) or (b.owner=s.person and b.target=u)) order by created desc limit 30)t);
 elsif op='deleteStory' then delete from sanek_private.stories where person=u and id=val::uuid;return 'true';
 elsif op='story' and public.allowed4(null,true) and length(val)<=300 and (pic is not null or trim(val)<>'') and (pic is null or length(pic)<=260000 and pic ~ '^data:image/webp;base64,[a-zA-Z0-9+/]+=*$') then
 perform sanek_private.consume(u,'story',86400,12);
 insert into sanek_private.stories(person,body,photo) values(u,val,pic);return 'true';
 elsif op='sessions' then
 if to_regclass('auth.sessions') is not null then
 execute 'select jsonb_agg(jsonb_build_object(''device'',left(user_agent,150),''created'',created_at) order by created_at desc) from auth.sessions where user_id=$1' into outp using u;
 end if;return coalesce(outp,'[]');
 elsif op='queue' then return (select coalesce(jsonb_agg(to_jsonb(q) order by q.at_time),'[]') from sanek_private.queue q where person=u);
 elsif op='cancel' then delete from sanek_private.queue where person=u and id=val::uuid;return 'true';
 end if;
 select * into r from public.rooms where id=dest and (kind='global' or u=any(members));
 if not found then raise exception 'Нет доступа';end if;
 if op in ('bot','revoke') and r.kind='channel' and r.creator=u then
 delete from sanek_private.bots b where b.dest=extra4.dest;
 if op='bot' then insert into sanek_private.bots(person,dest) values(u,dest) returning token into k;return to_jsonb(k);end if;
 elsif op='schedule' and public.can_send(dest) and public.allowed4(dest,true) and length(trim(val)) between 1 and 4000 and at_time between now() and now()+interval '90 days' then
 perform sanek_private.consume(u,'queue',3600,20);
 insert into sanek_private.queue(person,dest,body,at_time) values(u,dest,val,at_time);
 elsif op='vanish' and public.can_send(dest) and public.allowed4(dest,true) and at_time between now()+interval '5 seconds' and now()+interval '7 days' then
 insert into public.messages(sender,room,body,vanish) values(u,dest,val,at_time);
 elsif r.kind='channel' and exists(select from public.messages where id=mid and room=dest and (vanish is null or vanish>now())) then
 if op='comment' and public.allowed4(dest,true) and length(trim(val)) between 1 and 800 then
 perform sanek_private.consume(u,'comment',60,15);
 insert into sanek_private.comments(person,mid,body) values(u,mid,val);update public.rooms set updated_at=now() where id=dest;
 end if;
 return (select coalesce(jsonb_agg(to_jsonb(t)),'[]') from (select c.body,c.created,p.nick from sanek_private.comments c join public.profiles p on p.id=c.person where c.mid=extra4.mid and not exists(select from public.blocks b where b.owner=u and b.target=c.person) order by c.created desc limit 100)t);
 else raise exception 'Проверьте параметры';end if;
 return 'true';
end $$;
revoke all on function public.control4(text,uuid,uuid,text,integer,bigint),public.extra4(text,uuid,text,text,bigint,timestamptz),public.tick4(),public.allowed4(uuid,boolean) from public,anon;
grant execute on function public.control4(text,uuid,uuid,text,integer,bigint),public.extra4(text,uuid,text,text,bigint,timestamptz),public.tick4(),public.allowed4(uuid,boolean) to authenticated;

alter table public.attachments drop constraint if exists attachments_format_check;
alter table public.attachments add constraint attachments_format_check check(format in ('file','audio/webm','audio/mp4','audio/ogg','video/webm','video/mp4'));
do $$ begin
 if exists(select from pg_extension where extname='pg_cron') then
 perform cron.schedule('sanek-tick4','* * * * *','select public.tick4()');
 end if;
end $$;
create or replace function public.can_send(dest uuid) returns boolean language sql stable security definer set search_path='' as $fn$
 select public.allowed4(dest,true) and exists(select from public.rooms r where r.id=dest and (kind='global' or auth.uid()=any(members))
 and (kind<>'channel' or creator=auth.uid())
 and (title is not null or not exists(select from public.blocks b where b.owner=any(r.members) and b.target=any(r.members))))
$fn$;
create table if not exists sanek_private.rtc5(id bigint generated always as identity,room uuid,sender uuid,recipient uuid,data text,created timestamptz default now());
revoke all on sanek_private.rtc5 from public,anon,authenticated;
create index if not exists rtc_recipient5 on sanek_private.rtc5(recipient,created);
create or replace function public.rtc5(dest uuid default null,target uuid default null,val text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();result jsonb;
begin
if u is null or not public.allowed4(null,true) then return '[]';end if;
if target is not null then
if length(val)>50000 or not exists(select from public.rooms r where r.id=dest and r.title is null and u=any(r.members) and target=any(r.members) and u<>target and public.can_send(dest)) then raise exception 'Недоступно';end if;
perform sanek_private.consume(u,'rtc',60,90);
delete from sanek_private.rtc5 where created<now()-interval '2 minutes';
insert into sanek_private.rtc5(room,sender,recipient,data) values(dest,u,target,val);
return 'true';
end if;
with delivered as (delete from sanek_private.rtc5 where recipient=u and exists(select from public.rooms r where r.id=room and r.title is null) returning *) select jsonb_agg(to_jsonb(d) order by d.id) into result from delivered d where d.created>now()-interval '60 seconds' and public.can_send(d.room);
return coalesce(result,'[]');end $$;
revoke all on function public.rtc5(uuid,uuid,text) from public,anon;
grant execute on function public.rtc5(uuid,uuid,text) to authenticated;


revoke insert on public.messages from authenticated;
grant insert(room,body,photo) on public.messages to authenticated;
create table if not exists sanek_private.live5(room uuid references public.rooms on delete cascade,person uuid references public.profiles on delete cascade,mode text,seen timestamptz,primary key(room,person));
revoke all on sanek_private.live5 from public,anon,authenticated;
create or replace function public.live5(dest uuid,op text,target uuid default null,val text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();r public.rooms; host boolean; result jsonb;
begin
select * into r from public.rooms where id=dest and title is not null and kind not in ('global','saved') and u=any(members) and public.allowed4(dest,true);
if not found then raise exception 'Нет доступа';end if;
host:=coalesce(u=r.creator,false);
if op='exit' then delete from sanek_private.live5 where room=dest and person=u;return 'true';end if;
delete from sanek_private.rtc5 where created<now()-interval '2 minutes';
if op in ('voice','host','watch') then
perform pg_advisory_xact_lock(hashtext(dest::text));
delete from sanek_private.live5 where room=dest and seen<now()-interval '25 seconds';
if op='host' and not host or op='voice' and r.kind='channel' or exists(select from sanek_private.live5 where room=dest and (mode='voice')<>(op='voice')) then raise exception 'Режим недоступен';end if;
if op='watch' and not exists(select from sanek_private.live5 where room=dest and mode='host' and person=r.creator) then raise exception 'Нет эфира';end if;
if (select count(*) from sanek_private.live5 where room=dest and person<>u)>=5 then raise exception 'Все 5 мест заняты';end if;
insert into sanek_private.live5 values(dest,u,op,now()) on conflict(room,person) do update set seen=now(),mode=excluded.mode;
return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'nick',p.nick,'mode',l.mode)) from sanek_private.live5 l join public.profiles p on p.id=l.person where l.room=dest and l.person<>u and l.person=any(r.members) and not exists(select from public.blocks b where (b.owner=u and b.target=l.person) or (b.owner=l.person and b.target=u))),'[]');
end if;
if op='signal' and target=any(r.members) and length(val)<50000 and not exists(select from public.blocks b where (b.owner=u and b.target=live5.target) or (b.owner=live5.target and b.target=u)) and exists(select from sanek_private.live5 a join sanek_private.live5 b on b.room=a.room where a.room=dest and a.person=u and b.person=target and least(a.seen,b.seen)>now()-interval '25 seconds' and (a.mode='voice' and b.mode='voice' or a.mode='host' and u=r.creator or b.mode='host' and target=r.creator)) then
perform sanek_private.consume(u,'live',60,40);
insert into sanek_private.rtc5 values(default,dest,u,target,val,now());return 'true';
elsif op='get' then
with q as (delete from sanek_private.rtc5 where room=dest and recipient=u returning *) select jsonb_agg(to_jsonb(q) order by q.id) into result from q where q.created>now()-interval '20 seconds';
return coalesce(result,'[]');end if;
raise exception 'Нет подключения';end $$;
revoke all on function public.live5(uuid,text,uuid,text) from public,anon;
grant execute on function public.live5(uuid,text,uuid,text) to authenticated;


create table if not exists sanek_private.push5(endpoint text primary key,person uuid references public.profiles on delete cascade,subscription jsonb);
create table if not exists sanek_private.jobs5(mid bigint primary key references public.messages on delete cascade,created timestamptz default now());
revoke all on sanek_private.push5,sanek_private.jobs5 from public,anon,authenticated;
create or replace function public.push5(sub jsonb,enabled boolean) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();e text:=sub->>'endpoint';
begin
if u is null or length(sub::text)>4096 or e not like 'https://%' then raise exception 'Недоступно';end if;
perform sanek_private.consume(u,'push',60,8);
if enabled and public.allowed4(null,false) then
insert into sanek_private.push5 as p values(e,u,sub) on conflict(endpoint) do update set subscription=excluded.subscription where p.person=u;
if not found then raise exception 'Отпишитесь в предыдущем аккаунте';end if;
else delete from sanek_private.push5 where endpoint=e and person=u;end if;
end $$;
revoke all on function public.push5(jsonb,boolean) from public,anon;
grant execute on function public.push5(jsonb,boolean) to authenticated;
create or replace function sanek_private.enqueue5() returns trigger language plpgsql security definer set search_path='' as $$
begin
if exists(select from public.rooms r join sanek_private.push5 p on p.person=any(r.members) where r.id=new.room and r.title is null and p.person<>new.sender) then
insert into sanek_private.jobs5(mid) values(new.id);end if;return new;
end $$;
drop trigger if exists enqueue5 on public.messages;
create trigger enqueue5 after insert on public.messages for each row execute function sanek_private.enqueue5();


create table if not exists sanek_private.active52(person uuid primary key references public.profiles on delete cascade,seen timestamptz not null default now(),hidden boolean not null default false);
revoke all on sanek_private.active52 from public,anon,authenticated;
create or replace function public.active52(target uuid default null,heartbeat boolean default false,hide boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();result jsonb;
begin
if u is null or not public.allowed4(null,false) or not exists(select from public.profiles where id=u) then return null;end if;
if heartbeat or hide is not null then
insert into sanek_private.active52 as a(person,hidden) values(u,coalesce(hide,false))
on conflict(person) do update set seen=now(),hidden=coalesce(hide,a.hidden);
end if;
if target is null then return null;end if;
if exists(select from public.blocks b where (b.owner=u and b.target=active52.target) or (b.owner=active52.target and b.target=u)) then return null;end if;
select jsonb_build_object('seen',a.seen,'online',a.seen>now()-interval '45 seconds','hidden',a.hidden) into result from sanek_private.active52 a where a.person=target and (not a.hidden or u=target);
return result;
end $$;
revoke all on function public.active52(uuid,boolean,boolean) from public,anon;
grant execute on function public.active52(uuid,boolean,boolean) to authenticated;
alter table public.messages add column if not exists call55 jsonb;
create index if not exists calls_by_room55 on public.messages(room,sent desc) where call55 is not null;
create table if not exists sanek_private.calls55(
 token uuid primary key, room uuid references public.rooms on delete cascade, caller uuid references public.profiles on delete cascade,
 callee uuid references public.profiles on delete cascade, mode text, started timestamptz default now(),answered boolean default false, connected timestamptz, lastbeat timestamptz default now());
revoke all on sanek_private.calls55 from public,anon,authenticated;
create or replace function public.online55() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(a.person),'[]') from sanek_private.active52 a
 where public.allowed4(null,false) and a.person<>auth.uid() and not a.hidden and a.seen>now()-interval '45 seconds'
 and exists(select from public.rooms r where r.title is null and r.members @> array[auth.uid(),a.person])
 and not exists(select from public.blocks b where (b.owner=auth.uid() and b.target=a.person) or (b.owner=a.person and b.target=auth.uid()))
$$;
create or replace function sanek_private.finish55(k uuid,declined boolean,expired boolean) returns void language plpgsql security definer set search_path='' as $$
declare c sanek_private.calls55;secs int;state text;label text;prev text:=current_setting('sanek.queued',true);
begin
delete from sanek_private.calls55 where token=k returning * into c;
if not found then return;end if;
delete from sanek_private.rtc5 s where s.room=c.room and strpos(s.data,k::text)>0;
if exists(select from public.blocks b where b.owner in (c.caller,c.callee) and b.target in (c.caller,c.callee)) then return;end if;
secs:=greatest(0,floor(extract(epoch from ((case when expired then c.lastbeat else now() end)-c.connected)))::int);
state:=case when c.connected is not null then 'done' when declined then 'declined' when c.answered then 'failed' else 'missed' end;
label:=case c.mode when 'video' then 'Видеозвонок' when 'screen' then 'Показ экрана' else 'Аудиозвонок' end;
perform set_config('sanek.queued','yes',true);
insert into public.messages(room,sender,body,call55) values(c.room,c.caller,
label||' · '||case state when 'missed' then 'Без ответа' when 'declined' then 'Отклонён' when 'failed' then 'Нет соединения' else (secs/60)::text||':'||lpad((secs%60)::text,2,'0') end,
jsonb_build_object('mode',c.mode,'state',state,'started',c.started,'seconds',secs,'callee',c.callee));
perform set_config('sanek.queued',coalesce(prev,'no'),true);
end $$;
create or replace function sanek_private.track55() returns trigger language plpgsql security definer set search_path='' as $$
declare d jsonb;k uuid;c sanek_private.calls55;
begin
if not exists(select from public.rooms where id=new.room and title is null) then return new;end if;
begin d:=new.data::jsonb;k:=(d->>'key')::uuid;exception when others then return null;end;
if k is null then return null;end if;
if d#>>'{desc,type}'='offer' then
 perform sanek_private.consume(new.sender,'calls',60,10);
 insert into sanek_private.calls55(token,room,caller,callee,mode) values(k,new.room,new.sender,new.recipient,case when d->>'screen'='true' then 'screen' when d->>'video'='true' then 'video' else 'audio' end) on conflict do nothing;
 if not found then return null;end if;
 return new;
end if;
select * into c from sanek_private.calls55 where token=k and room=new.room and caller in (new.sender,new.recipient) and callee in (new.sender,new.recipient) for update;
if not found then return null;end if;
if d->>'end'='true' then
 perform sanek_private.finish55(k,new.sender=c.callee and d->>'declined'='true',false);
elsif d#>>'{desc,type}'='answer' and new.sender=c.callee then
 update sanek_private.calls55 set answered=true,lastbeat=now() where token=k;
elsif d->>'connected'='true' then
 update sanek_private.calls55 set connected=coalesce(connected,now()),lastbeat=now() where token=k and answered;
 return null;
end if;
return new;
end $$;
revoke all on function sanek_private.finish55(uuid,boolean,boolean),sanek_private.track55() from public,anon,authenticated;
drop trigger if exists track55 on sanek_private.rtc5;
create trigger track55 before insert on sanek_private.rtc5 for each row execute function sanek_private.track55();
create or replace function public.history55(older bigint default null) returns jsonb language sql stable set search_path='' as $$
select coalesce(jsonb_agg(to_jsonb(t) order by t.id desc),'[]') from (
select id,room,sender,call55 from public.messages where call55 is not null and (older is null or id<older) order by id desc limit 50)t
$$;
revoke all on function public.history55(bigint),public.online55() from public,anon;
grant execute on function public.history55(bigint),public.online55() to authenticated;
create or replace function sanek_private.keep55() returns trigger language plpgsql set search_path='' as $$
begin if old.call55 is not null then raise exception 'Нельзя редактировать запись звонка'; end if;return new;end $$;
drop trigger if exists keep55 on public.messages;
create trigger keep55 before update of body on public.messages for each row execute function sanek_private.keep55();


create or replace function public.timeline(dest uuid,older bigint default null,newer bigint default null,focus bigint default null)
 returns jsonb language sql stable set search_path='' as $$
 with batch as (
 (select m.* from public.messages m where m.room=dest and newer is null and (older is null or id<older) and (focus is null or id<=focus)
 order by m.id desc limit 36)
 union all
 (select m.* from public.messages m where m.room=dest and m.id>coalesce(focus,newer) order by m.id limit 36)
 )
 select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]'::jsonb) from (
 select m.id,m.body,m.sender,m.sent,(m.photo is not null) has_photo,m.edited,m.copied,m.parent,m.nonce,
 m.choices,m.ended,m.vanish,m.official5,m.call55,
 case when m.choices is not null then (select jsonb_agg(to_jsonb(totals)) from
 (select b.choice,count(*) n,bool_or(b.person=auth.uid()) mine from public.ballots b where b.message=m.id group by b.choice) totals) end totals,
 a.filename,a.bytes,a.format,q.sender quote_author,left(q.body,150) quote,
 (select jsonb_agg(to_jsonb(s)) from (select emoji,count(*) n,bool_or(person=auth.uid()) mine from public.reactions where message=m.id group by emoji order by min(person::text)) s) reactions
 from batch m left join public.messages q on q.id=m.parent and q.room=m.room
 left join public.attachments a on a.message=m.id) t
$$;
create or replace function public.tick4() returns void language plpgsql security definer set search_path='' as $$
declare job sanek_private.queue; expired55 uuid;
begin
 if auth.uid() is not null and exists(select from public.profiles where id=auth.uid()) and public.allowed4(null,false) then
 insert into sanek_private.presence values(auth.uid(),now()) on conflict(person) do update set seen=now();
 end if;
 for expired55 in select token from sanek_private.calls55 where lastbeat<now()-interval '75 seconds' limit 40 for update skip locked loop
 begin perform sanek_private.finish55(expired55,false,true);
 exception when others then delete from sanek_private.calls55 where token=expired55;end;
 end loop;
 delete from public.messages where vanish<=now();
 delete from sanek_private.stories where created<=now()-interval '24 hours';
 delete from sanek_private.links where expires<=now() or remaining<=0;
 for job in select * from sanek_private.queue where at_time<=now() order by at_time limit 40 for update skip locked loop
 begin
 if exists(select from public.rooms r where r.id=job.dest and (r.kind='global' or job.person=any(r.members)) and
 (r.title is not null or not exists(select from public.blocks b where b.owner=any(r.members) and b.target=any(r.members)))) then
 perform set_config('sanek.queued','yes',true);
 insert into public.messages(sender,room,body) values(job.person,job.dest,job.body);
 perform set_config('sanek.queued','no',true);
 end if;
 delete from sanek_private.queue where id=job.id;
 exception when others then
 if job.at_time<now()-interval '24 hours' then delete from sanek_private.queue where id=job.id; end if;
 end;
 end loop;
end $$;


create table if not exists sanek_private.listeners57(
 token uuid primary key default gen_random_uuid(),person uuid not null references public.profiles on delete cascade,
 session_key text not null,expires timestamptz not null,unique(person,session_key));
revoke all on sanek_private.listeners57 from public,anon,authenticated;
create index if not exists calls57 on sanek_private.calls55(callee,started);
create or replace function public.bind57(remove_device boolean default false) returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();s text:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';k uuid;
begin
if u is null or s is null then raise exception 'Войдите заново';end if;
delete from sanek_private.listeners57 where expires<now() or (remove_device and person=u and session_key=s);
if remove_device then return null;end if;
if not public.allowed4(null,false) then raise exception 'Недоступно';end if;
insert into sanek_private.listeners57(person,session_key,expires) values(u,s,now()+interval '30 days')
on conflict(person,session_key) do update set expires=excluded.expires returning token into k;
return k;end $$;
create or replace function public.incoming57(device uuid,after_id bigint default 0) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid;s text;valid boolean;k uuid;m bigint;
begin
select person,session_key into u,s from sanek_private.listeners57 where token=device and expires>now();
if u is null then return null;end if;
execute 'select exists(select from auth.sessions where user_id=$1 and id=$2)' into valid using u,s::uuid;
if not valid or exists(select from sanek_private.sanctions where person=u and scope='00000000-0000-0000-0000-000000000000' and kind='ban' and until_at>now()) then return null;end if;
select c.token into k from sanek_private.calls55 c where c.callee=u and not c.answered and c.started>now()-interval '55 seconds' and not exists(select from public.blocks b where b.owner=u and b.target=c.caller or b.owner=c.caller and b.target=u) order by c.started desc limit 1;
select max(x.id) into m from public.rooms r join lateral(select id from public.messages where room=r.id and id>after_id and sender<>u and call55 is null and (vanish is null or vanish>now()) order by id desc limit 1)x on true
where r.members @> array[u] and r.kind<>'saved' and not exists(select from public.preferences where room=r.id and person=u and muted)
and not exists(select from sanek_private.sanctions where person=u and scope=r.id and kind='ban' and until_at>now())
and not exists(select from public.activity where room=r.id and person=u and seen>=x.id)
and (r.title is not null or not exists(select from public.blocks b where b.owner=any(r.members) and b.target=any(r.members)));
return jsonb_build_object('call',k,'latest',coalesce(m,after_id));
end $$;
revoke all on function public.bind57(boolean),public.incoming57(uuid,bigint) from public,anon,authenticated;
grant execute on function public.bind57(boolean) to authenticated;
grant execute on function public.incoming57(uuid,bigint) to anon,authenticated;



notify pgrst,'reload schema';
commit;
