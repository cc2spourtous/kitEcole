# Sécurité : CC2S Kit École

## En place
**Site (GitHub Pages)**
- Politique de sécurité du contenu dans la page : scripts du site uniquement, aucun script en ligne, connexions limitées à Supabase, pas d'objets ni de formulaires externes. Iframes autorisées seulement pour YouTube sans cookie, Vimeo et Dailymotion.
- Protection contre l'affichage du site dans un cadre d'un autre site ; HTTPS imposé par GitHub ; aucun référent envoyé.
- L'application se bloque si une clé secrète `service_role` est collée dans `config.js`.
- Déconnexion automatique des encadrants après 30 minutes d'inactivité (réglable) ; élèves déconnectés après 5 minutes sur une tablette partagée.

**Base de données (Supabase)**
- Sécurité par ligne (RLS) sur toutes les tables. Chaque fonction vérifie le rôle de l'appelant.
- Comptes encadrants gérés uniquement par le gestionnaire ou le développeur. Seul le développeur peut donner ou retirer le rôle « Développeur », et un verrou dans la base l'impose.
- Codes élèves à 6 chiffres ; mots de passe des accès utilisateurs chiffrés (bcrypt) ; blocage après 5 erreurs en 15 minutes ; frein global si plus de 40 échecs en 5 minutes.
- Table des mots de passe inaccessible depuis le navigateur, sauf par les fonctions de connexion.
- Sessions des élèves et des parents limitées à 30 jours. Un nouveau mot de passe déconnecte les autres appareils.
- Journal d'audit : rôles, suppressions d'élèves, accès créés, purges.
- Une base par client : aucune école ne peut voir les données d'une autre.

**Base interface (validation des fiches)**
- Lecture publique, écriture réservée aux comptes de la table `admins` (RLS). Pas d'inscription libre.

**Bases de défis**
- Aucun accès direct aux tables : tout passe par des fonctions contrôlées (`defis_list`, `defi_register`, `defi_submit`, `defi_results`, `defi_save`).
- Inscription d'une école avec le code du défi (stocké chiffré, bcrypt), limitée à 5 essais par 15 minutes ; liste d'écoles autorisées possible.
- L'école reçoit un jeton aléatoire secret, conservé dans sa propre base ; la base du défi n'en garde qu'une empreinte SHA-256.
- Seuls les administrateurs CC2S lancent, modifient ou ferment un défi.

**Déploiement test → recette → production**
- Aucun jeton GitHub dans le site : le déploiement se lance depuis GitHub (action « Promouvoir »), par une personne ayant accès au dépôt.
- Avant chaque déploiement, l'état précédent est sauvegardé par une étiquette Git `avant-…` (retour arrière possible).

## À faire une fois
- [ ] Projets Supabase en **région UE**. **MFA** sur les comptes Supabase et GitHub.
- [ ] Mot de passe solide pour `cc2sdev`, différent dans chaque base. Ne jamais publier `creer-compte-developpeur.sql` ni `creer-admin-bases.sql` une fois remplis.
- [ ] Bases interface et défis : désactiver « Allow new users to sign up ».
- [ ] GitHub : n'ajouter comme collaborateurs du dépôt que les personnes qui peuvent déployer (elles seules lancent « Promouvoir »).
- [ ] Supabase › Authentication : mots de passe de 12 caractères au moins. Désactiver « Allow new users to sign up » une fois les comptes encadrants créés (les nouveaux comptes restent de toute façon « en attente »).
- [ ] Ne jamais communiquer la clé `service_role`. La régénérer immédiatement si elle a circulé.
- [ ] Signer l'accord de sous-traitance (DPA) de Supabase.
- [ ] Renouveler les codes et les mots de passe en début d'année, ou s'ils ont circulé.

## En cas d'incident
1. Supabase › Project Settings › API : régénérer les clés, puis mettre à jour `config.js`.
2. Passer les comptes suspects en « Sans accès » et changer tous les codes.
3. Consulter la table `audit_log`.
4. Prévenir le chef d'établissement et le DPO. Une violation présentant un risque doit être notifiée à la CNIL sous 72 heures.
