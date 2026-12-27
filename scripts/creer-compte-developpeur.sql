-- =====================================================================
--  CC2S Kit École · création du compte développeur « cc2sdev »
--  À lancer UNE fois par base école, APRÈS supabase.sql,
--  dans Supabase › SQL Editor. Remplacez CHANGEZ-MOI par votre mot de passe
--  (8 caractères au moins ; 12 ou plus recommandé) avant de cliquer sur « Run ».
--  Connexion dans l'application : carte « Développeur », identifiant « cc2sDev » + ce mot de passe.
-- =====================================================================
do $$
declare
  v_email text := 'cc2sdev@kit-ecole.local';
  v_pass  text := 'CHANGEZ-MOI';
  v_id uuid;
begin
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
  insert into public.members (user_id, email, role) values (v_id, v_email, 'dev')
    on conflict (user_id) do update set role = 'dev';
  raise notice 'Compte cc2sdev prêt.';
end $$;
