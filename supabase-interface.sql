-- =====================================================================
--  CC2S Kit École · base INTERFACE (commune à toutes les écoles)
--  Contient uniquement l'état de validation des fiches des bibliothèques.
--  Aucune donnée d'élève. Lecture publique, écriture réservée aux
--  administrateurs CC2S (table admins).
--  À lancer dans Supabase › SQL Editor (relançable sans risque).
-- =====================================================================
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

create table if not exists public.fiches_statut (
  id     text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  valide boolean not null default false,
  par    text check (char_length(par) <= 120),
  at     timestamptz not null default now()
);
alter table public.fiches_statut enable row level security;
drop policy if exists fs_lecture on public.fiches_statut;
drop policy if exists fs_ajout on public.fiches_statut;
drop policy if exists fs_modif on public.fiches_statut;
drop policy if exists fs_suppr on public.fiches_statut;
create policy fs_lecture on public.fiches_statut for select to anon, authenticated using (true);
create policy fs_ajout  on public.fiches_statut for insert to authenticated with check (public.is_admin());
create policy fs_modif  on public.fiches_statut for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy fs_suppr  on public.fiches_statut for delete to authenticated using (public.is_admin());
revoke all on public.fiches_statut from anon, authenticated;
grant select on public.fiches_statut to anon, authenticated;
grant insert, update, delete on public.fiches_statut to authenticated;

-- Pas d'inscription libre sur cette base : désactivez « Allow new users to sign up »
-- (Authentication › Sign In / Providers) et créez le compte avec scripts/creer-admin-bases.sql.

-- ---------------------------------------------------------------------
--  Index des fiches (rubriques, mots-clés, fichiers PDF et Impress)
--  Lecture publique ; modification par les administrateurs (développeur)
--  depuis Administration › Index des fiches.
-- ---------------------------------------------------------------------
create table if not exists public.fiches_index (
  id            text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  titre         text not null check (char_length(titre) between 1 and 120),
  type          text check (char_length(type) <= 20),
  rubrique      text check (char_length(rubrique) <= 60),
  sous_rubrique text check (char_length(sous_rubrique) <= 80),
  niveaux       text[] not null default '{}',
  effectif      text check (char_length(effectif) <= 60),
  duree         text check (char_length(duree) <= 30),
  lieux         text[] not null default '{}',
  materiel      text[] not null default '{}',
  mots_cles     text[] not null default '{}' check (cardinality(mots_cles) <= 40),
  resume        text check (char_length(resume) <= 400),
  pdf           text check (pdf ~ '^fiches/[a-z0-9/_-]+\.pdf$'),
  odp           text check (odp ~ '^fiches/[a-z0-9/_-]+\.odp$'),
  maj           timestamptz not null default now(),
  par           text check (char_length(par) <= 120)
);
create index if not exists fiches_index_mots on public.fiches_index using gin (mots_cles);
alter table public.fiches_index enable row level security;
drop policy if exists fi_lecture on public.fiches_index;
drop policy if exists fi_ajout on public.fiches_index;
drop policy if exists fi_modif on public.fiches_index;
drop policy if exists fi_suppr on public.fiches_index;
create policy fi_lecture on public.fiches_index for select to anon, authenticated using (true);
create policy fi_ajout  on public.fiches_index for insert to authenticated with check (public.is_admin());
create policy fi_modif  on public.fiches_index for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy fi_suppr  on public.fiches_index for delete to authenticated using (public.is_admin());
revoke all on public.fiches_index from anon, authenticated;
grant select on public.fiches_index to anon, authenticated;
grant insert, update, delete on public.fiches_index to authenticated;

-- ---------------------------------------------------------------------
--  Licences des comptes école
--  Seuls les administrateurs (développeur) lisent et modifient la table ;
--  l'application de chaque école interroge seulement licence_etat(client).
-- ---------------------------------------------------------------------
create table if not exists public.licences (
  client  text primary key check (client ~ '^[A-Za-z0-9_-]{1,40}$'),
  nom     text not null check (char_length(nom) between 1 and 120),
  actif   boolean not null default true,
  debut   date not null default current_date,
  fin     date not null,
  contact text check (char_length(contact) <= 120),
  maj     timestamptz not null default now(),
  check (fin >= debut)
);
alter table public.licences enable row level security;
drop policy if exists lic_admin on public.licences;
create policy lic_admin on public.licences for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.licences from anon, authenticated;
grant select, insert, update, delete on public.licences to authenticated;

create or replace function public.licence_etat(p_client text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('connue', true, 'valide', l.actif and current_date between l.debut and l.fin, 'fin', l.fin)
                   from public.licences l where l.client = p_client), jsonb_build_object('connue', false, 'valide', true));
$$;
revoke all on function public.licence_etat(text) from public;
grant execute on function public.licence_etat(text) to anon, authenticated;
