-- =====================================================================
--  CC2S Kit École · base de DÉFIS (une base par challenge CC2S ou
--  par regroupement d'écoles pour les défis inter-écoles)
--  Contient : les défis, les écoles inscrites, les scores par élève
--  (prénom + initiale, ou numéro de dossard si l'école choisit les pseudonymes).
--  Les écoles n'ont pas de compte : elles s'inscrivent avec le code du
--  défi et reçoivent un jeton secret, conservé dans leur propre base.
--  Toutes les écritures passent par des fonctions contrôlées.
--  À lancer dans Supabase › SQL Editor (relançable sans risque).
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists(select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

create table if not exists public.defis (
  id          uuid primary key default gen_random_uuid(),
  nom         text not null check (char_length(nom) between 1 and 80),
  type        text not null default 'cc2s' check (type in ('cc2s', 'inter')),
  mesure      text not null default 'pas' check (mesure in ('pas', 'minutes', 'points', 'km')),
  unite       text check (char_length(unite) <= 20),
  description text check (char_length(description) <= 300),
  debut       date,
  fin         date,
  code_hash   text not null,
  autorises   text[],                   -- identifiants des écoles autorisées (null = toutes)
  ouvert      boolean not null default true,
  created_at  timestamptz not null default now()
);
create table if not exists public.ecoles (
  id         uuid primary key default gen_random_uuid(),
  defi_id    uuid not null references public.defis(id) on delete cascade,
  client     text not null check (client ~ '^[A-Za-z0-9_-]{1,40}$'),
  nom        text not null check (char_length(nom) between 1 and 80),
  token_hash text not null,
  created_at timestamptz not null default now(),
  unique (defi_id, client)
);
create table if not exists public.resultats (
  id        bigint generated always as identity primary key,
  ecole_id  uuid not null references public.ecoles(id) on delete cascade,
  eleve     text not null check (char_length(eleve) between 1 and 40),
  equipe    text check (char_length(equipe) <= 60),
  valeur    numeric not null check (valeur >= 0 and valeur <= 10000000),
  at        timestamptz not null default now()
);
create index if not exists resultats_ecole on public.resultats(ecole_id);
create index if not exists ecoles_token on public.ecoles(token_hash);
create table if not exists public.essais (           -- limitation des essais de code
  cle text primary key, n int not null default 0, depuis timestamptz not null default now()
);
alter table public.defis enable row level security;
alter table public.ecoles enable row level security;
alter table public.resultats enable row level security;
alter table public.essais enable row level security;
revoke all on public.defis, public.ecoles, public.resultats, public.essais from anon, authenticated;
-- les administrateurs lisent tout directement ; le reste passe par les fonctions
drop policy if exists d_admin on public.defis;     create policy d_admin on public.defis     for select to authenticated using (public.is_admin());
drop policy if exists e_admin on public.ecoles;    create policy e_admin on public.ecoles    for select to authenticated using (public.is_admin());
drop policy if exists r_admin on public.resultats; create policy r_admin on public.resultats for select to authenticated using (public.is_admin());
grant select on public.defis, public.ecoles, public.resultats to authenticated;

-- Liste des défis ouverts pour une école (sans le code)
create or replace function public.defis_list(p_client text)
returns table(id uuid, nom text, type text, mesure text, unite text, description text, debut date, fin date)
language sql stable security definer set search_path = public, extensions as $$
  select d.id, d.nom, d.type, d.mesure, d.unite, d.description, d.debut, d.fin
  from public.defis d
  where d.ouvert and (d.autorises is null or p_client = any(d.autorises))
  order by d.debut nulls last, d.nom;
$$;

-- Inscription d'une école : code du défi → jeton secret (renvoyé une seule fois)
create or replace function public.defi_register(p_defi uuid, p_code text, p_client text, p_nom text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare d public.defis; k text := 'reg:' || coalesce(p_client, '?'); e public.essais; tok uuid := gen_random_uuid();
begin
  if p_client !~ '^[A-Za-z0-9_-]{1,40}$' or char_length(coalesce(p_nom, '')) not between 1 and 80 then return jsonb_build_object('ok', false, 'reason', 'parametres'); end if;
  select * into e from public.essais where cle = k;
  if found and e.n >= 5 and e.depuis > now() - interval '15 minutes' then return jsonb_build_object('ok', false, 'reason', 'locked'); end if;
  select * into d from public.defis where id = p_defi and ouvert;
  if not found or d.code_hash <> crypt(coalesce(p_code, ''), d.code_hash) then
    insert into public.essais(cle, n, depuis) values (k, 1, now())
      on conflict (cle) do update set n = case when public.essais.depuis < now() - interval '15 minutes' then 1 else public.essais.n + 1 end,
                                      depuis = case when public.essais.depuis < now() - interval '15 minutes' then now() else public.essais.depuis end;
    return jsonb_build_object('ok', false, 'reason', 'code');
  end if;
  if d.autorises is not null and not (p_client = any(d.autorises)) then return jsonb_build_object('ok', false, 'reason', 'non_autorise'); end if;
  delete from public.essais where cle = k;
  insert into public.ecoles(defi_id, client, nom, token_hash) values (p_defi, p_client, p_nom, encode(digest(tok::text, 'sha256'), 'hex'))
    on conflict (defi_id, client) do update set nom = excluded.nom, token_hash = excluded.token_hash;
  -- le jeton aléatoire (122 bits) est stocké sous forme d'empreinte SHA-256 : jamais en clair
  return jsonb_build_object('ok', true, 'token', tok);
end $$;

-- Envoi des scores : remplace tous les scores de l'école pour ce défi
create or replace function public.defi_submit(p_token uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare ec public.ecoles; d public.defis; n int;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then return jsonb_build_object('ok', false, 'reason', 'trop_de_lignes'); end if;
  select e.* into ec from public.ecoles e where e.token_hash = encode(digest(p_token::text, 'sha256'), 'hex');
  if not found then return jsonb_build_object('ok', false, 'reason', 'jeton'); end if;
  select * into d from public.defis where id = ec.defi_id;
  if not d.ouvert then return jsonb_build_object('ok', false, 'reason', 'ferme'); end if;
  delete from public.resultats where ecole_id = ec.id;
  insert into public.resultats(ecole_id, eleve, equipe, valeur)
    select ec.id, left(trim(r->>'eleve'), 40), left(r->>'equipe', 60), least(greatest(coalesce((r->>'valeur')::numeric, 0), 0), 10000000)
    from jsonb_array_elements(p_rows) r where char_length(trim(coalesce(r->>'eleve', ''))) > 0;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'n', n);
end $$;

-- Résultats publics d'un défi (pour toutes les écoles inscrites)
create or replace function public.defi_results(p_defi uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'defi', (select jsonb_build_object('nom', nom, 'mesure', mesure, 'debut', debut, 'fin', fin) from public.defis where id = p_defi),
    'ecoles', coalesce((select jsonb_agg(jsonb_build_object('nom', e.nom, 'n', x.n, 'total', x.total, 'moyenne', x.moy) order by x.total desc)
        from public.ecoles e join lateral (select count(*) n, coalesce(sum(valeur), 0) total, coalesce(round(avg(valeur), 1), 0) moy from public.resultats r where r.ecole_id = e.id) x on true
        where e.defi_id = p_defi), '[]'::jsonb),
    'eleves', coalesce((select jsonb_agg(t) from (select r.eleve, r.equipe, r.valeur, e.nom ecole from public.resultats r join public.ecoles e on e.id = r.ecole_id
        where e.defi_id = p_defi order by r.valeur desc limit 20) t), '[]'::jsonb));
$$;

-- Administration : créer / modifier un défi (administrateurs uniquement)
create or replace function public.defi_save(p_id uuid, p_nom text, p_type text, p_mesure text, p_unite text, p_description text,
  p_debut date, p_fin date, p_code text, p_autorises text[], p_ouvert boolean)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v uuid;
begin
  if not public.is_admin() then raise exception 'Réservé aux administrateurs'; end if;
  if p_id is null then
    if char_length(coalesce(p_code, '')) < 4 then raise exception 'Code trop court'; end if;
    insert into public.defis(nom, type, mesure, unite, description, debut, fin, code_hash, autorises, ouvert)
      values (p_nom, p_type, p_mesure, p_unite, p_description, p_debut, p_fin, crypt(p_code, gen_salt('bf')), p_autorises, coalesce(p_ouvert, true)) returning id into v;
  else
    update public.defis set nom = p_nom, type = p_type, mesure = p_mesure, unite = p_unite, description = p_description, debut = p_debut, fin = p_fin,
      autorises = p_autorises, ouvert = coalesce(p_ouvert, ouvert),
      code_hash = case when char_length(coalesce(p_code, '')) >= 4 then crypt(p_code, gen_salt('bf')) else code_hash end
      where id = p_id returning id into v;
  end if;
  return v;
end $$;

revoke all on function public.defis_list(text), public.defi_register(uuid, text, text, text), public.defi_submit(uuid, jsonb),
  public.defi_results(uuid), public.defi_save(uuid, text, text, text, text, text, date, date, text, text[], boolean) from public;
grant execute on function public.defis_list(text), public.defi_register(uuid, text, text, text), public.defi_submit(uuid, jsonb), public.defi_results(uuid) to anon, authenticated;
grant execute on function public.defi_save(uuid, text, text, text, text, text, date, date, text, text[], boolean) to authenticated;

-- Pas d'inscription libre : désactivez « Allow new users to sign up » et créez
-- le compte administrateur avec scripts/creer-admin-bases.sql.
