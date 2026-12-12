-- SANEK 2. Run once after schema.sql
begin;
alter table public.profiles add column bio text not null default '' check(length(bio)<=300),
 add column avatar text check(length(avatar)<=60000 and avatar ~ '^data:image/webp;base64,[a-zA-Z0-9+/]+=*$');
grant update(bio,avatar) on public.profiles to authenticated;

create table public.birthdays(
 person uuid primary key default auth.uid() references public.profiles on delete cascade,
 birthday date check(birthday between date '1900-01-01' and current_date),
 visible boolean not null default false
);
create table public.votes(
 voter uuid default auth.uid() references public.profiles on delete cascade,
 person uuid references public.profiles on delete cascade,
 score integer not null check(score in (-1,1)),
 primary key(voter,person), check(voter<>person)
);
alter table public.birthdays enable row level security;
alter table public.votes enable row level security;
revoke all on public.birthdays,public.votes from public,anon,authenticated;
grant select,insert,update on public.birthdays to authenticated;
grant select,insert,update,delete on public.votes to authenticated;
create policy birth_owner on public.birthdays for all to authenticated using(person=auth.uid()) with check(person=auth.uid());
create policy birth_public on public.birthdays for select to authenticated using(visible);
create policy vote_owner on public.votes for all to authenticated using(voter=auth.uid()) with check(voter=auth.uid());
create function public.rating(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('likes',count(*) filter(where score=1),'dislikes',count(*) filter(where score=-1),
 'mine',max(score) filter(where voter=auth.uid())) from public.votes where person=target
$$;
revoke execute on function public.rating(uuid) from public,anon;
grant execute on function public.rating(uuid) to authenticated;

alter table public.rooms add column kind text not null default 'chat' check(kind in ('chat','global','channel','public_group')),
 add column creator uuid references public.profiles on delete set null;
create unique index one_global on public.rooms(kind) where kind='global';
insert into public.rooms(kind,title,members) values('global','Общий чат','{}');
alter policy participants on public.rooms using(kind='global' or members @> array[auth.uid()]);
alter policy write_chat on public.messages with check(sender=auth.uid() and exists(
 select from public.rooms r where r.id=room and (r.kind<>'channel' or r.creator=auth.uid())));
create function public.create_channel(label text,as_group boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if auth.uid() is null or label is null then raise exception 'Введите название'; end if;
 insert into public.rooms(kind,title,members,creator) values(case when as_group then 'public_group' else 'channel' end,trim(label),array[auth.uid()],auth.uid()) returning id into result;
 return result;
end $$;
create function public.channels(term text,as_group boolean) returns table(id uuid,title text,subscribers integer,joined boolean)
 language sql stable security definer set search_path='' as $$
 select r.id,r.title,cardinality(r.members),auth.uid()=any(r.members) from public.rooms r
 where kind=case when as_group then 'public_group' else 'channel' end and strpos(lower(r.title),lower(term))>0 order by r.updated_at desc limit 50
$$;
create function public.membership(target uuid,joining boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.profiles where id=auth.uid()) then raise exception 'Нужен профиль'; end if;
 update public.rooms set members=case when joining then array_append(members,auth.uid()) else array_remove(members,auth.uid()) end,
 updated_at=clock_timestamp()
 where id=target and (
 (joining and kind in ('channel','public_group') and not auth.uid()=any(members)) or
 (not joining and auth.uid()=any(members) and ((kind='channel' and creator is distinct from auth.uid()) or (kind in ('chat','public_group') and title is not null))));
 if not found then raise exception 'Действие недоступно'; end if;
end $$;
revoke execute on function public.create_channel(text,boolean),public.channels(text,boolean),public.membership(uuid,boolean) from public,anon;
grant execute on function public.create_channel(text,boolean),public.channels(text,boolean),public.membership(uuid,boolean) to authenticated;
create table public.blocks(
 owner uuid default auth.uid() references public.profiles on delete cascade,
 target uuid references public.profiles on delete cascade,primary key(owner,target),check(owner<>target));
create table public.hidden_messages(
 owner uuid default auth.uid() references public.profiles on delete cascade,
 message bigint references public.messages on delete cascade,primary key(owner,message));
create table public.cleared(
 owner uuid references public.profiles on delete cascade,
 room uuid references public.rooms on delete cascade,
 upto bigint not null,primary key(owner,room));
alter table public.blocks enable row level security;
alter table public.hidden_messages enable row level security;
alter table public.cleared enable row level security;
revoke all on public.blocks,public.hidden_messages,public.cleared from public,anon,authenticated;
grant select on public.blocks,public.hidden_messages,public.cleared to authenticated;
grant insert,delete on public.blocks to authenticated;
grant insert on public.hidden_messages to authenticated;
create policy manage_blocks on public.blocks for all to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
create policy hide_msg on public.hidden_messages for all to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
create policy own_clear on public.cleared for select to authenticated using(owner=auth.uid());

alter table public.messages add column photo text check(length(photo)<=260000 and photo ~ '^data:image/webp;base64,[a-zA-Z0-9+/]+=*$');
grant insert(photo) on public.messages to authenticated;
create function public.can_send(dest uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.rooms r where r.id=dest and (kind='global' or auth.uid()=any(members))
 and (kind<>'channel' or creator=auth.uid())
 and (title is not null or not exists(select from public.blocks b where b.owner=any(r.members) and b.target=any(r.members))))
$$;
alter policy write_chat on public.messages with check(sender=auth.uid() and public.can_send(room));
alter policy read_chat on public.messages using(exists(select from public.rooms r where r.id=messages.room)
 and not exists(select from public.hidden_messages h where h.owner=auth.uid() and h.message=messages.id)
 and not exists(select from public.cleared c where c.owner=auth.uid() and c.room=messages.room and messages.id<=c.upto)
 and not exists(select from public.blocks b where b.owner=auth.uid() and b.target=messages.sender
 and exists(select from public.rooms r where r.id=messages.room and r.title is not null)));
create function public.clear_dm(dest uuid,for_all boolean) returns void language plpgsql security definer set search_path='' as $$
declare people uuid[]; last_id bigint;
begin
 select members into people from public.rooms where id=dest and title is null and kind='chat' and auth.uid()=any(members) for update;
 if people is null then raise exception 'Только личные чаты'; end if;
 select coalesce(max(id),0) into last_id from public.messages where room=dest;
 if for_all then delete from public.messages where room=dest; end if;
 insert into public.cleared(owner,room,upto) select x,dest,last_id from unnest(people) x where for_all or x=auth.uid()
 on conflict(owner,room) do update set upto=greatest(public.cleared.upto,excluded.upto);
 update public.rooms set updated_at=clock_timestamp() where id=dest;
end $$;
create function public.archived() returns setof uuid language sql stable set search_path='' as $$
 select c.room from public.cleared c where c.owner=auth.uid() and not exists(select from public.messages m where m.room=c.room)
$$;
revoke execute on function public.can_send(uuid),public.clear_dm(uuid,boolean),public.archived() from public,anon;
grant execute on function public.can_send(uuid),public.clear_dm(uuid,boolean),public.archived() to authenticated;

notify pgrst,'reload schema';
commit;



