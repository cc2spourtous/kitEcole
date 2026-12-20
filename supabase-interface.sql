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
