-- SANEK 3.1. Run this file only, on top of schema.sql + upgrade.sql.
begin;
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
   where m.id=source_id and (r.kind='global' or uid=any(r.members))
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
 m.choices,m.ended,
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
 order by p.nick limit 60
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
 if tg_table_name='rooms' then
  if new.kind<>'saved' then perform sanek_private.consume(uid,'rooms',60,6); end if;
 elsif tg_table_name='messages' then
  if new.sender<>uid or not public.can_send(new.room) then raise exception 'Нет доступа к отправке'; end if;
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
notify pgrst,'reload schema';
commit;

