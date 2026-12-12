begin;
create table public.profiles (
 id uuid primary key references auth.users on delete cascade,
 nick text unique not null check(nick ~ '^[a-z0-9_]{3,24}$'),
 display_name text not null check(length(trim(display_name)) between 1 and 40)
);
create table public.rooms (
 id uuid primary key default gen_random_uuid(),
 title text check(length(trim(title)) between 1 and 60),
 members uuid[] not null,
 updated_at timestamptz not null default now()
);
create unique index private_pair on public.rooms(members) where title is null;
create index room_members on public.rooms using gin(members);
create table public.messages (
 id bigint generated always as identity primary key,
 room uuid not null references public.rooms on delete cascade,
 sender uuid not null default auth.uid() references public.profiles on delete cascade,
 body text not null check(length(trim(body)) between 1 and 4000),
 sent timestamptz not null default now()
);
create index history on public.messages(room,id desc);
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.messages enable row level security;
revoke all on public.profiles,public.rooms,public.messages from anon,authenticated,public;
grant select on public.profiles,public.rooms,public.messages to authenticated;
grant insert(id,nick,display_name),update(display_name) on public.profiles to authenticated;
grant insert(room,body),delete on public.messages to authenticated;
create policy directory on public.profiles for select to authenticated using(true);
create policy register on public.profiles for insert to authenticated with check(id=auth.uid());
create policy rename on public.profiles for update to authenticated using(id=auth.uid());
create policy participants on public.rooms for select to authenticated using(members @> array[auth.uid()]);
create policy read_chat on public.messages for select to authenticated using(exists(select from public.rooms r where r.id=room));
create policy write_chat on public.messages for insert to authenticated with check(sender=auth.uid() and exists(select from public.rooms r where r.id=room));
create policy remove_own on public.messages for delete to authenticated using(sender=auth.uid());
create function public.open_chat(invited uuid[],label text) returns uuid language plpgsql security definer set search_path='' as $$
declare people uuid[]; result uuid;
begin
 select array_agg(distinct x order by x) into people from unnest(invited || array[auth.uid()]) x;
 if auth.uid() is null or cardinality(people) not between 2 and 50
 or (label is null and cardinality(people)<>2)
 or (select count(*) from public.profiles where id=any(people))<>cardinality(people)
 then raise exception 'Проверьте участников'; end if;
 insert into public.rooms(members,title) values(people,label)
 on conflict(members) where title is null do nothing returning id into result;
 if result is null then select id into result from public.rooms where members=people and title is null; end if;
 return result;
end $$;
revoke execute on function public.open_chat(uuid[],text) from public,anon;
grant execute on function public.open_chat(uuid[],text) to authenticated;
create function public.bump_room() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.rooms set updated_at=clock_timestamp() where id=coalesce(new.room,old.room);
 return null;
end $$;
create trigger bump after insert or delete on public.messages for each row execute function public.bump_room();
alter publication supabase_realtime add table public.rooms;
commit;
