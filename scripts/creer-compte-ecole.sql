-- =====================================================================
--  CC2S Kit École · création d'un compte ÉCOLE (gestionnaire ou enseignant)
--  À lancer APRÈS supabase.sql, une fois par compte à créer,
--  dans Supabase › SQL Editor. Remplacez CHANGEZ-MOI par votre mot de passe
--  (8 caractères au moins ; 12 ou plus recommandé) avant de cliquer sur « Run ».
--  Remplacez aussi l'identifiant et le rôle : 'admin' = gestionnaire école,
--  'prof' = enseignant, 'lecteur' = consultation seule.
--  Connexion dans l'application : carte « École », identifiant + ce mot de passe.
-- =====================================================================
do $$
declare
  v_ident text := 'ecole35290';         -- identifiant de connexion (lettres, chiffres, tirets)
  v_role  text := 'admin';              -- 'admin' (gestionnaire), 'prof' ou 'lecteur'
  v_email text := lower(v_ident) || '@kit-ecole.local';
  v_pass  text := 'CHANGEZ-MOI';
  v_id uuid;
begin
  if v_role not in ('admin', 'prof', 'lecteur') then raise exception 'Rôle inconnu : admin, prof ou lecteur.'; end if;
  if v_pass = 'CHANGEZ-MOI' or length(v_pass) < 8 then
    raise exception 'Remplacez CHANGEZ-MOI par un vrai mot de passe (8 caractères au moins).';
  end if;
  select id into v_id from auth.users where email = v_email;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
      extensions.crypt(v_pass, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '', '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  else
    update auth.users set encrypted_password = extensions.crypt(v_pass, extensions.gen_salt('bf')), updated_at = now() where id = v_id;
  end if;
  insert into public.members (user_id, email, role) values (v_id, v_email, v_role)
    on conflict (user_id) do update set role = v_role;
  raise notice 'Compte % prêt (rôle %).', v_ident, v_role;
end $$;
