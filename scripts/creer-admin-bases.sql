-- =====================================================================
--  Compte administrateur CC2S pour une base INTERFACE ou une base de DÉFIS
--  1. Remplacez le mot de passe ci-dessous (12 caractères au moins).
--  2. Lancez ce script dans Supabase › SQL Editor de la base concernée.
--  Identifiant de connexion dans l'application : cc2sdev
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;
do $$
declare
  v_email text := 'cc2sdev@kit-ecole.local';
  v_mdp   text := 'CHANGEZ-MOI-Mot2Passe!';
  v_id    uuid;
begin
  if v_mdp = 'CHANGEZ-MOI-Mot2Passe!' or char_length(v_mdp) < 12 then raise exception 'Choisissez un vrai mot de passe (12 caractères au moins)'; end if;
  select id into v_id from auth.users where email = v_email;
  if v_id is null then
    v_id := extensions.gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email, extensions.crypt(v_mdp, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
    insert into auth.identities(id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (extensions.gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', v_email), 'email', now(), now(), now());
  else
    update auth.users set encrypted_password = extensions.crypt(v_mdp, extensions.gen_salt('bf')), updated_at = now() where id = v_id;
  end if;
  insert into public.admins(user_id) values (v_id) on conflict do nothing;
end $$;
select u.email, (a.user_id is not null) as administrateur from auth.users u left join public.admins a on a.user_id = u.id where u.email = 'cc2sdev@kit-ecole.local';
