-- =====================================================================
--  CC2S Kit École · installation Supabase (une base par client et par environnement)
--  À coller en entier dans Supabase > SQL Editor, puis « Run ».
--  Le script peut être relancé sans risque (il ne supprime pas les données).
-- =====================================================================

create extension if not exists unaccent with schema extensions;

-- ---------- Tables ----------
create table if not exists public.app_state (
  id text primary key default 'main',
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.app_state (id) values ('main') on conflict (id) do nothing;

create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  role text not null default 'attente' check (role in ('admin', 'referent', 'lecteur', 'attente')),
  teams text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.steps (
  player_id text not null,
  day date not null,
  value integer not null check (value >= 0 and value <= 1000000),
  updated_at timestamptz not null default now(),
  primary key (player_id, day)
);

create table if not exists public.pins (
  player_id text primary key,
  pin text not null check (pin ~ '^[0-9]{4}$')
);

create table if not exists public.versions (
  id text primary key,
  name text not null,
  at timestamptz not null default now(),
  state jsonb not null
);

create table if not exists public.student_sessions (
  token uuid primary key default gen_random_uuid(),
  player_id text not null,
  expires_at timestamptz not null
);

create table if not exists public.pin_failures (
  id bigserial primary key,
  player_id text not null,
  at timestamptz not null default now()
);
create index if not exists pin_failures_player_at on public.pin_failures (player_id, at);

-- ---------- Fonctions d'aide (rôles) ----------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from members where user_id = auth.uid()), 'aucun')
$$;

create or replace function public.my_teams() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select teams from members where user_id = auth.uid()), '{}'::text[])
$$;

create or replace function public.player_teams(pid text) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array(
    select jsonb_array_elements_text(coalesce(p -> 'teamIds', '[]'::jsonb))
    from app_state s, jsonb_array_elements(coalesce(s.data -> 'players', '[]'::jsonb)) p
    where s.id = 'main' and p ->> 'id' = pid
  ), '{}'::text[])
$$;

create or replace function public.can_edit_player(pid text) returns boolean
language sql stable security definer set search_path = public as $$
  select my_role() = 'admin' or (my_role() = 'referent' and player_teams(pid) && my_teams())
$$;

create or replace function public.name_key(t text) returns text
language sql stable set search_path = public, extensions as $$
  select coalesce(string_agg(w, ' ' order by w), '')
  from unnest(regexp_split_to_array(
    trim(regexp_replace(lower(unaccent(coalesce(t, ''))), '[^a-z0-9]+', ' ', 'g')), '\s+')) w
  where w <> ''
$$;

-- ---------- Nouveaux comptes : ajoutés « en attente » ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into members (user_id, email) values (new.id, new.email) on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
insert into public.members (user_id, email) select id, email from auth.users on conflict (user_id) do nothing;

-- ---------- Nettoyage : pas et codes des joueurs supprimés ----------
create or replace function public.cleanup_orphans() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids text[];
begin
  if jsonb_typeof(new.data -> 'players') = 'array' then
    ids := array(select p ->> 'id' from jsonb_array_elements(new.data -> 'players') p);
    delete from steps where not (player_id = any (ids));
    delete from pins where not (player_id = any (ids));
  end if;
  return new;
end $$;
drop trigger if exists app_state_cleanup on public.app_state;
create trigger app_state_cleanup after update on public.app_state
  for each row execute function public.cleanup_orphans();

-- ---------- Premier administrateur ----------
create or replace function public.has_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where role = 'admin')
$$;

create or replace function public.claim_admin() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  lock table members in exclusive mode;
  if exists (select 1 from members where role = 'admin') then return false; end if;
  insert into members (user_id, email, role)
    values (auth.uid(), (select email from auth.users where id = auth.uid()), 'admin')
    on conflict (user_id) do update set role = 'admin';
  return true;
end $$;

-- ---------- Restauration d'une sauvegarde (administrateur) ----------
create or replace function public.replace_all_steps(p_steps jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() <> 'admin' then raise exception 'Réservé à l’administrateur'; end if;
  delete from steps where true;
  insert into steps (player_id, day, value)
    select p.key, d.key::date, least(greatest(round((d.value #>> '{}')::numeric), 0), 1000000)::int
    from jsonb_each(coalesce(p_steps, '{}'::jsonb)) p,
         jsonb_each(case when jsonb_typeof(p.value) = 'object' then p.value else '{}'::jsonb end) d
    where jsonb_typeof(d.value) = 'number' and d.key ~ '^\d{4}-\d{2}-\d{2}$'
  on conflict (player_id, day) do update set value = excluded.value;
end $$;

-- ---------- Espace élève (nom ou dossard + code à 4 chiffres) ----------
create or replace function public.student_login(p_who text, p_pin text, p_days integer default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_who text := trim(coalesce(p_who, ''));
  v_key text := name_key(p_who);
  v_cands text[];
  v_pid text;
  v_tok uuid;
begin
  if v_who = '' or coalesce(p_pin, '') !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'reason', 'format');
  end if;
  select array_agg(p ->> 'id') into v_cands
  from app_state s, jsonb_array_elements(coalesce(s.data -> 'players', '[]'::jsonb)) p
  where s.id = 'main' and case when v_who ~ '^[0-9]+$' then (p ->> 'bib') = v_who else name_key(p ->> 'name') = v_key end;
  if v_cands is null then return jsonb_build_object('ok', false, 'reason', 'bad'); end if;
  if (select count(*) from pin_failures where player_id = any (v_cands) and at > now() - interval '10 minutes') >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select player_id into v_pid from pins where player_id = any (v_cands) and pin = p_pin limit 1;
  if v_pid is null then
    if not exists (select 1 from pins where player_id = any (v_cands)) then
      return jsonb_build_object('ok', false, 'reason', 'nopin');
    end if;
    insert into pin_failures (player_id) select x from unnest(v_cands) x;
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  delete from pin_failures where at < now() - interval '1 day' or player_id = v_pid;
  delete from student_sessions where expires_at < now();
  insert into student_sessions (player_id, expires_at)
    values (v_pid, now() + make_interval(days => least(greatest(coalesce(p_days, 1), 1), 120)))
    returning token into v_tok;
  return jsonb_build_object('ok', true, 'token', v_tok, 'player_id', v_pid);
end $$;

create or replace function public.student_data(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pid text; v_data jsonb; v_steps jsonb;
begin
  select player_id into v_pid from student_sessions where token = p_token and expires_at > now();
  if v_pid is null then return null; end if;
  select data into v_data from app_state where id = 'main';
  select coalesce(jsonb_object_agg(player_id, days), '{}'::jsonb) into v_steps
  from (select player_id, jsonb_object_agg(day::text, value) as days from steps group by player_id) x;
  return jsonb_build_object('player_id', v_pid, 'state', coalesce(v_data, '{}'::jsonb) || jsonb_build_object('steps', v_steps));
end $$;

create or replace function public.student_set_steps(p_token uuid, p_day date, p_value integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_pid text;
begin
  select player_id into v_pid from student_sessions where token = p_token and expires_at > now();
  if v_pid is null then raise exception 'session_expiree'; end if;
  if p_value is null then
    delete from steps where player_id = v_pid and day = p_day;
  else
    if p_value < 0 or p_value > 1000000 then raise exception 'valeur_invalide'; end if;
    insert into steps (player_id, day, value) values (v_pid, p_day, p_value)
      on conflict (player_id, day) do update set value = excluded.value, updated_at = now();
  end if;
  return true;
end $$;

create or replace function public.student_logout(p_token uuid) returns void
language sql security definer set search_path = public as $$
  delete from student_sessions where token = p_token
$$;

-- ---------- Droits et règles d'accès (RLS) ----------
alter table public.app_state enable row level security;
alter table public.members enable row level security;
alter table public.steps enable row level security;
alter table public.pins enable row level security;
alter table public.versions enable row level security;
alter table public.student_sessions enable row level security;
alter table public.pin_failures enable row level security;

drop policy if exists app_state_select on public.app_state;
drop policy if exists app_state_insert on public.app_state;
drop policy if exists app_state_update on public.app_state;
create policy app_state_select on public.app_state for select to authenticated using (my_role() in ('admin', 'referent', 'lecteur'));
create policy app_state_insert on public.app_state for insert to authenticated with check (my_role() = 'admin');
create policy app_state_update on public.app_state for update to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');

drop policy if exists steps_select on public.steps;
drop policy if exists steps_insert on public.steps;
drop policy if exists steps_update on public.steps;
drop policy if exists steps_delete on public.steps;
create policy steps_select on public.steps for select to authenticated using (my_role() in ('admin', 'referent', 'lecteur'));
create policy steps_insert on public.steps for insert to authenticated with check (can_edit_player(player_id));
create policy steps_update on public.steps for update to authenticated using (can_edit_player(player_id)) with check (can_edit_player(player_id));
create policy steps_delete on public.steps for delete to authenticated using (can_edit_player(player_id));

drop policy if exists pins_select on public.pins;
drop policy if exists pins_insert on public.pins;
drop policy if exists pins_update on public.pins;
drop policy if exists pins_delete on public.pins;
create policy pins_select on public.pins for select to authenticated using (can_edit_player(player_id));
create policy pins_insert on public.pins for insert to authenticated with check (can_edit_player(player_id));
create policy pins_update on public.pins for update to authenticated using (can_edit_player(player_id)) with check (can_edit_player(player_id));
create policy pins_delete on public.pins for delete to authenticated using (can_edit_player(player_id));

drop policy if exists members_select on public.members;
drop policy if exists members_update on public.members;
drop policy if exists members_delete on public.members;
create policy members_select on public.members for select to authenticated using (user_id = auth.uid() or my_role() = 'admin');
create policy members_update on public.members for update to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');
create policy members_delete on public.members for delete to authenticated using (my_role() = 'admin');

drop policy if exists versions_all on public.versions;
create policy versions_all on public.versions for all to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');

revoke all on public.app_state, public.members, public.steps, public.pins, public.versions, public.student_sessions, public.pin_failures from anon;
revoke all on public.student_sessions, public.pin_failures from authenticated;
grant select, insert, update, delete on public.app_state, public.members, public.steps, public.pins, public.versions to authenticated;

revoke execute on function public.replace_all_steps(jsonb), public.claim_admin(), public.has_admin() from public, anon;
grant execute on function public.replace_all_steps(jsonb), public.claim_admin(), public.has_admin() to authenticated;
grant execute on function public.student_login(text, text, integer), public.student_data(uuid), public.student_set_steps(uuid, date, integer), public.student_logout(uuid) to anon, authenticated;

-- ---------- Mises à jour en direct ----------
alter table public.steps replica identity full;
alter table public.pins replica identity full;
do $$
declare t text;
begin
  foreach t in array array['app_state', 'steps', 'pins', 'members'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; when undefined_object then null;
    end;
  end loop;
end $$;

-- =====================================================================
--  Version 2 : profils des joueurs (avatar, phrase, amis)
-- =====================================================================
create table if not exists public.profiles (
  player_id text primary key,
  avatar jsonb,
  status text not null default '',
  friends text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_delete on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (my_role() in ('admin', 'referent', 'lecteur'));
create policy profiles_update on public.profiles for update to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');
create policy profiles_delete on public.profiles for delete to authenticated using (my_role() = 'admin');
revoke all on public.profiles from anon;
grant select, update, delete on public.profiles to authenticated;

create or replace function public.student_save_profile(p_token uuid, p_avatar jsonb, p_status text, p_friends text[]) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_pid text; v_ids text[];
begin
  select player_id into v_pid from student_sessions where token = p_token and expires_at > now();
  if v_pid is null then raise exception 'session_expiree'; end if;
  if p_avatar is not null then
    if jsonb_typeof(p_avatar) <> 'object' or length(p_avatar::text) > 300 then raise exception 'avatar_invalide'; end if;
    if exists (select 1 from jsonb_each(p_avatar) e where e.key not in ('a', 'c', 'x', 'bg') or jsonb_typeof(e.value) <> 'string' or length(e.value #>> '{}') > 24) then raise exception 'avatar_invalide'; end if;
  end if;
  if coalesce(p_status, '') <> '' and not (p_status = any (array['Toujours motivé·e', 'Pas à pas vers la victoire', 'Champion·ne du canapé', 'Devant la télé', 'Paresseux·se assumé·e', 'Je cours après les médailles', 'Marcheur·se de l’extrême', 'En mode turbo', 'Le sport, c’est la vie', 'Je fais de mon mieux', 'Objectif 10 000 pas', 'Rien ne m’arrête', 'Je compte sur mon équipe', 'Plutôt vélo que marche'])) then raise exception 'phrase_invalide'; end if;
  select array(select p ->> 'id' from app_state s, jsonb_array_elements(coalesce(s.data -> 'players', '[]'::jsonb)) p where s.id = 'main') into v_ids;
  insert into profiles (player_id, avatar, status, friends, updated_at)
  values (v_pid, p_avatar, coalesce(p_status, ''),
    array(select distinct f from unnest(coalesce(p_friends, '{}'::text[])) f where f = any (v_ids) and f <> v_pid limit 50), now())
  on conflict (player_id) do update set avatar = excluded.avatar, status = excluded.status, friends = excluded.friends, updated_at = now();
  return true;
end $$;

create or replace function public.student_data(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pid text; v_data jsonb; v_steps jsonb; v_prof jsonb;
begin
  select player_id into v_pid from student_sessions where token = p_token and expires_at > now();
  if v_pid is null then return null; end if;
  select data into v_data from app_state where id = 'main';
  select coalesce(jsonb_object_agg(player_id, days), '{}'::jsonb) into v_steps
  from (select player_id, jsonb_object_agg(day::text, value) as days from steps group by player_id) x;
  select coalesce(jsonb_object_agg(player_id, jsonb_build_object('av', avatar, 'st', status,
    'fr', case when player_id = v_pid then to_jsonb(friends) else '[]'::jsonb end)), '{}'::jsonb) into v_prof from profiles;
  return jsonb_build_object('player_id', v_pid, 'state', coalesce(v_data, '{}'::jsonb) || jsonb_build_object('steps', v_steps, 'profiles', v_prof));
end $$;

create or replace function public.cleanup_orphans() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids text[];
begin
  if jsonb_typeof(new.data -> 'players') = 'array' then
    ids := array(select p ->> 'id' from jsonb_array_elements(new.data -> 'players') p);
    delete from steps where not (player_id = any (ids));
    delete from pins where not (player_id = any (ids));
    delete from profiles where not (player_id = any (ids));
  end if;
  return new;
end $$;

grant execute on function public.student_save_profile(uuid, jsonb, text, text[]) to anon, authenticated;
alter table public.profiles replica identity full;
do $$ begin
  begin execute 'alter publication supabase_realtime add table public.profiles';
  exception when duplicate_object then null; when undefined_object then null; end;
end $$;

-- =====================================================================
--  Version 3 : sécurité renforcée et RGPD
--  (à exécuter en entier ; ré-exécutable sans perte de données)
-- =====================================================================

-- ---------- Codes élèves : 4 à 6 chiffres (les nouveaux codes ont 6 chiffres) ----------
alter table public.pins drop constraint if exists pins_pin_check;
alter table public.pins add constraint pins_pin_check check (pin ~ '^[0-9]{4,6}$');

-- ---------- Connexion élève : verrou par élève + frein global contre les essais en masse ----------
create or replace function public.student_login(p_who text, p_pin text, p_days integer default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_who text := trim(coalesce(p_who, ''));
  v_key text := name_key(p_who);
  v_cands text[];
  v_pid text;
  v_tok uuid;
begin
  if v_who = '' or length(v_who) > 80 or coalesce(p_pin, '') !~ '^[0-9]{4,6}$' then
    return jsonb_build_object('ok', false, 'reason', 'format');
  end if;
  -- frein global : plus de 40 échecs en 5 minutes sur tout l'établissement => pause
  if (select count(*) from pin_failures where at > now() - interval '5 minutes') >= 40 then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select array_agg(p ->> 'id') into v_cands
  from app_state s, jsonb_array_elements(coalesce(s.data -> 'players', '[]'::jsonb)) p
  where s.id = 'main' and case when v_who ~ '^[0-9]+$' then (p ->> 'bib') = v_who else name_key(p ->> 'name') = v_key end;
  if v_cands is null then
    insert into pin_failures (player_id) values ('?');
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  if (select count(*) from pin_failures where player_id = any (v_cands) and at > now() - interval '15 minutes') >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select player_id into v_pid from pins where player_id = any (v_cands) and pin = p_pin limit 1;
  if v_pid is null then
    if not exists (select 1 from pins where player_id = any (v_cands)) then
      return jsonb_build_object('ok', false, 'reason', 'nopin');
    end if;
    insert into pin_failures (player_id) select x from unnest(v_cands) x;
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  delete from pin_failures where at < now() - interval '1 day' or player_id = v_pid;
  delete from student_sessions where expires_at < now();
  insert into student_sessions (player_id, expires_at)
    values (v_pid, now() + make_interval(days => least(greatest(coalesce(p_days, 1), 1), 30)))
    returning token into v_tok;
  return jsonb_build_object('ok', true, 'token', v_tok, 'player_id', v_pid);
end $$;

-- ---------- Journal d'audit (actions sensibles des encadrants) ----------
create table if not exists public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  detail jsonb
);
alter table public.audit_log enable row level security;
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated using (my_role() = 'admin');
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

create or replace function public.audit_members() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (actor, action, detail) values (auth.uid(), 'membre_' || lower(tg_op),
    jsonb_build_object('user_id', coalesce(new.user_id, old.user_id), 'email', coalesce(new.email, old.email), 'role_avant', case when tg_op <> 'INSERT' then old.role end, 'role_apres', case when tg_op <> 'DELETE' then new.role end));
  return coalesce(new, old);
end $$;
drop trigger if exists members_audit on public.members;
create trigger members_audit after insert or update or delete on public.members for each row execute function public.audit_members();

create or replace function public.audit_state() returns trigger
language plpgsql security definer set search_path = public as $$
declare n_old int; n_new int;
begin
  n_old := coalesce(jsonb_array_length(old.data -> 'players'), 0);
  n_new := coalesce(jsonb_array_length(new.data -> 'players'), 0);
  if n_new < n_old then
    insert into audit_log (actor, action, detail) values (auth.uid(), 'eleves_supprimes', jsonb_build_object('avant', n_old, 'apres', n_new));
  end if;
  return new;
end $$;
drop trigger if exists app_state_audit on public.app_state;
create trigger app_state_audit after update on public.app_state for each row execute function public.audit_state();

-- ---------- RGPD : purge de fin d'année (administrateur) ----------
create or replace function public.purge_school_year(p_keep_players boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_steps int;
begin
  if my_role() <> 'admin' then raise exception 'reserve_admin'; end if;
  select count(*) into n_steps from steps;
  delete from steps where true;
  delete from student_sessions where true;
  delete from pin_failures where true;
  delete from profiles where true;
  delete from versions where at < now() - interval '30 days';
  if not p_keep_players then
    delete from pins where true;
  end if;
  insert into audit_log (actor, action, detail) values (auth.uid(), 'purge_annuelle', jsonb_build_object('pas_supprimes', n_steps, 'garder_eleves', p_keep_players));
  return jsonb_build_object('ok', true, 'steps', n_steps);
end $$;


-- =====================================================================
--  Version 4 : CC2S Kit École
--  Rôles (développeur, gestionnaire école, professeur), accès utilisateurs
--  par identifiant et mot de passe, nettoyage des anciens connecteurs.
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;

-- ---------- Retrait des connecteurs externes (Strava) et du moteur IA ----------
drop function if exists public.connections_list();
drop function if exists public.student_connections(uuid);
drop function if exists public.import_steps(text, date, integer);
drop function if exists public.student_whoami(uuid);
drop function if exists public.hit_rate(text, integer, integer);
drop table if exists public.connections;
drop table if exists public.rate_limits;

-- ---------- Rôles ----------
--  dev      : développeur (compte cc2sdev), tout + espace développeur
--  admin    : gestionnaire de l'école, tout sauf l'espace développeur
--  prof     : professeur, tout sauf les paramétrages (côté application)
--  referent : professeur limité à ses groupes ; lecteur : consultation
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('dev', 'admin', 'prof', 'referent', 'lecteur', 'attente'));

create or replace function public.my_real_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from members where user_id = auth.uid()), 'aucun')
$$;
-- pour les données de l'école, développeur et professeur ont les mêmes droits que le gestionnaire
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select case r when 'dev' then 'admin' when 'prof' then 'admin' else r end
  from (select coalesce((select role from members where user_id = auth.uid()), 'aucun') as r) x
$$;
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select my_real_role() in ('dev', 'admin')
$$;

create or replace function public.has_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where role in ('admin', 'dev'))
$$;
create or replace function public.claim_admin() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  lock table members in exclusive mode;
  if exists (select 1 from members where role in ('admin', 'dev')) then return false; end if;
  insert into members (user_id, email, role)
    values (auth.uid(), (select email from auth.users where id = auth.uid()), 'admin')
    on conflict (user_id) do update set role = 'admin';
  return true;
end $$;

-- Les comptes encadrants ne sont gérés que par le gestionnaire ou le développeur
drop policy if exists members_select on public.members;
drop policy if exists members_update on public.members;
drop policy if exists members_delete on public.members;
create policy members_select on public.members for select to authenticated using (user_id = auth.uid() or is_manager());
create policy members_update on public.members for update to authenticated using (is_manager()) with check (is_manager());
create policy members_delete on public.members for delete to authenticated using (is_manager());
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated using (is_manager());

-- Seul le développeur donne ou retire le rôle « dev » (le SQL Editor de Supabase reste autorisé)
create or replace function public.guard_members() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and my_real_role() <> 'dev' then
    if tg_op = 'DELETE' then
      if old.role = 'dev' then raise exception 'reserve_dev'; end if;
      return old;
    end if;
    if new.role = 'dev' or old.role = 'dev' then raise exception 'reserve_dev'; end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists members_guard on public.members;
create trigger members_guard before update or delete on public.members for each row execute function public.guard_members();

create or replace function public.purge_school_year(p_keep_players boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_steps int;
begin
  if not is_manager() then raise exception 'reserve_admin'; end if;
  select count(*) into n_steps from steps;
  delete from steps where true;
  delete from student_sessions where true;
  delete from pin_failures where true;
  delete from profiles where true;
  delete from versions where at < now() - interval '30 days';
  if not p_keep_players then
    delete from pins where true;
    delete from user_logins where true;
  end if;
  insert into audit_log (actor, action, detail) values (auth.uid(), 'purge_annuelle', jsonb_build_object('pas_supprimes', n_steps, 'garder_eleves', p_keep_players));
  return jsonb_build_object('ok', true, 'steps', n_steps);
end $$;

-- ---------- Accès utilisateurs : identifiant + mot de passe ----------
--  « eleve » : sa page, ses pas, les classements ; « parent » : seulement la saisie des pas
create table if not exists public.user_logins (
  player_id text primary key,
  username text not null unique check (username ~ '^[a-z0-9.\-]{2,40}$'),
  pw_hash text not null,
  kind text not null default 'eleve' check (kind in ('eleve', 'parent')),
  must_change boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.user_logins enable row level security;   -- aucune règle : accès uniquement par les fonctions ci-dessous
alter table public.student_sessions add column if not exists kind text not null default 'pin';
alter table public.student_sessions alter column kind set default 'pin';

create or replace function public.gen_password() returns text
language plpgsql volatile set search_path = public, extensions as $$
declare a text := 'abcdefghjkmnpqrstuvwxyz23456789'; r text := ''; b bytea := gen_random_bytes(8); i int;
begin
  for i in 0..7 loop r := r || substr(a, 1 + (get_byte(b, i) % length(a)), 1); end loop;
  return r;
end $$;

create or replace function public.logins_list() returns table (player_id text, username text, kind text, must_change boolean)
language sql stable security definer set search_path = public as $$
  select l.player_id, l.username, l.kind, l.must_change from user_logins l where can_edit_player(l.player_id)
$$;

-- crée l'accès (ou remet un nouveau mot de passe) ; renvoie le mot de passe UNE seule fois
create or replace function public.login_set(p_player text, p_kind text default null, p_reset boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_name text; v_base text; v_user text; v_pw text; v_i int := 2; v_exists boolean;
begin
  if not can_edit_player(p_player) then raise exception 'non_autorise'; end if;
  select p ->> 'name' into v_name from app_state s, jsonb_array_elements(coalesce(s.data -> 'players', '[]'::jsonb)) p where s.id = 'main' and p ->> 'id' = p_player;
  if v_name is null then raise exception 'eleve_inconnu'; end if;
  select true, username into v_exists, v_user from user_logins where player_id = p_player;
  if coalesce(p_kind, '') not in ('', 'eleve', 'parent') then raise exception 'type_invalide'; end if;
  if v_exists and not p_reset then
    update user_logins set kind = coalesce(nullif(p_kind, ''), kind) where player_id = p_player;
    return jsonb_build_object('ok', true, 'username', v_user);
  end if;
  if not coalesce(v_exists, false) then
    v_base := left(regexp_replace(lower(unaccent(v_name)), '[^a-z0-9]+', '', 'g'), 30);
    if length(v_base) < 2 then v_base := 'eleve' || v_base; end if;
    v_user := v_base;
    while exists (select 1 from user_logins where username = v_user) or v_user = 'cc2sdev' loop v_user := v_base || v_i; v_i := v_i + 1; end loop;
  end if;
  v_pw := gen_password();
  insert into user_logins (player_id, username, pw_hash, kind, must_change)
    values (p_player, v_user, crypt(v_pw, gen_salt('bf', 8)), coalesce(nullif(p_kind, ''), 'eleve'), true)
    on conflict (player_id) do update set pw_hash = excluded.pw_hash, must_change = true, kind = coalesce(nullif(p_kind, ''), user_logins.kind);
  delete from student_sessions where player_id = p_player and kind <> 'pin';
  insert into audit_log (actor, action, detail) values (auth.uid(), 'acces_utilisateur', jsonb_build_object('eleve', p_player, 'identifiant', v_user));
  return jsonb_build_object('ok', true, 'username', v_user, 'password', v_pw);
end $$;

create or replace function public.login_delete(p_player text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not can_edit_player(p_player) then raise exception 'non_autorise'; end if;
  delete from user_logins where player_id = p_player;
  delete from student_sessions where player_id = p_player and kind <> 'pin';
  return true;
end $$;

create or replace function public.user_login(p_user text, p_pass text, p_days integer default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_u text := lower(trim(coalesce(p_user, ''))); r user_logins; v_tok uuid;
begin
  if v_u = '' or length(v_u) > 40 or length(coalesce(p_pass, '')) not between 4 and 72 then return jsonb_build_object('ok', false, 'reason', 'format'); end if;
  if (select count(*) from pin_failures where at > now() - interval '5 minutes') >= 40 then return jsonb_build_object('ok', false, 'reason', 'locked'); end if;
  if (select count(*) from pin_failures where player_id = 'u:' || v_u and at > now() - interval '15 minutes') >= 5 then return jsonb_build_object('ok', false, 'reason', 'locked'); end if;
  select * into r from user_logins where username = v_u;
  if r.player_id is null or r.pw_hash <> crypt(p_pass, r.pw_hash) then
    insert into pin_failures (player_id) values ('u:' || v_u);
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  delete from pin_failures where player_id = 'u:' || v_u or at < now() - interval '1 day';
  delete from student_sessions where expires_at < now();
  insert into student_sessions (player_id, expires_at, kind)
    values (r.player_id, now() + make_interval(days => least(greatest(coalesce(p_days, 1), 1), 30)), r.kind)
    returning token into v_tok;
  return jsonb_build_object('ok', true, 'token', v_tok, 'player_id', r.player_id, 'kind', r.kind, 'must_change', r.must_change);
end $$;

create or replace function public.user_change_password(p_token uuid, p_old text, p_new text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_pid text; r user_logins;
begin
  select player_id into v_pid from student_sessions where token = p_token and expires_at > now();
  if v_pid is null then return jsonb_build_object('ok', false, 'reason', 'session'); end if;
  select * into r from user_logins where player_id = v_pid;
  if r.player_id is null then return jsonb_build_object('ok', false, 'reason', 'aucun_acces'); end if;
  if length(coalesce(p_new, '')) < 8 or length(p_new) > 72 then return jsonb_build_object('ok', false, 'reason', 'court'); end if;
  if r.pw_hash <> crypt(coalesce(p_old, ''), r.pw_hash) then return jsonb_build_object('ok', false, 'reason', 'ancien'); end if;
  update user_logins set pw_hash = crypt(p_new, gen_salt('bf', 8)), must_change = false where player_id = v_pid;
  delete from student_sessions where player_id = v_pid and token <> p_token;
  return jsonb_build_object('ok', true);
end $$;

-- le type de session (élève / parent / code) est transmis à l'application
create or replace function public.student_data(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pid text; v_kind text; v_data jsonb; v_steps jsonb; v_prof jsonb; v_login boolean;
begin
  select player_id, kind into v_pid, v_kind from student_sessions where token = p_token and expires_at > now();
  if v_pid is null then return null; end if;
  select data into v_data from app_state where id = 'main';
  select coalesce(jsonb_object_agg(player_id, days), '{}'::jsonb) into v_steps
  from (select player_id, jsonb_object_agg(day::text, value) as days from steps group by player_id) x;
  select coalesce(jsonb_object_agg(player_id, jsonb_build_object('av', avatar, 'st', status,
    'fr', case when player_id = v_pid then to_jsonb(friends) else '[]'::jsonb end)), '{}'::jsonb) into v_prof from profiles;
  v_login := exists (select 1 from user_logins where player_id = v_pid);
  return jsonb_build_object('player_id', v_pid, 'kind', case when v_kind = 'parent' then 'parent' else 'eleve' end, 'login', v_login,
    'state', (coalesce(v_data, '{}'::jsonb) #- '{prog,lad}' #- '{prog,tests}' #- '{prog,quizres}' #- '{prog,mesures}' #- '{prog,defis}' #- '{prog,logins}') || jsonb_build_object('steps', v_steps, 'profiles', v_prof));
end $$;

-- les données des élèves supprimés disparaissent aussi (pas, codes, profils, accès)
create or replace function public.cleanup_orphans() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids text[];
begin
  if jsonb_typeof(new.data -> 'players') = 'array' then
    ids := array(select p ->> 'id' from jsonb_array_elements(new.data -> 'players') p);
    delete from steps where not (player_id = any (ids));
    delete from pins where not (player_id = any (ids));
    delete from profiles where not (player_id = any (ids));
    delete from user_logins where not (player_id = any (ids));
  end if;
  return new;
end $$;

-- ---------- Droits d'exécution ----------
revoke execute on function public.purge_school_year(boolean), public.logins_list(), public.login_set(text, text, boolean), public.login_delete(text), public.is_manager(), public.my_real_role() from public, anon;
grant execute on function public.purge_school_year(boolean), public.logins_list(), public.login_set(text, text, boolean), public.login_delete(text), public.is_manager(), public.my_real_role() to authenticated;
revoke execute on function public.user_login(text, text, integer), public.user_change_password(uuid, text, text) from public;
grant execute on function public.user_login(text, text, integer), public.user_change_password(uuid, text, text), public.student_login(text, text, integer) to anon, authenticated;
revoke execute on function public.gen_password(), public.guard_members(), public.audit_members(), public.audit_state(), public.cleanup_orphans(), public.handle_new_user() from public, anon, authenticated;
