# CC2S Kit École · version 1.1 (21 décembre 2026)

Application web pour l'école (maternelle au collège) : sédentarité, activité physique, sport, prévention santé, défis et fiches interdisciplinaires. Site statique publié par **GitHub Pages**, données dans **Supabase**. Pas de moteur IA, pas de connexion à des applications tierces.

## Nouveautés de la version 1.1
- Onglets en intercalaires : l'onglet choisi et son contenu sont entourés de la couleur de la famille.
- Feuilles nominatives (une par élève sélectionné, nom en haut, réponses rattachées à l'élève) pour les questionnaires, quiz, tests physiques, relevés de pas et la saisie manuelle ; option « anonymes ».
- Sédentarité : Vidéos routine, Jeux contre la sédentarité (9 jeux de 2 minutes), Compteur de pas.
- Diaporamas plein écran avec Leehan et chronomètre : jeux de 2 minutes, Hip-hop statues, défi du jour.
- Accueil : agenda des défis (défi sport et défi santé du jour) avec lien vers le diaporama.
- Défis calendrier : défis santé du jour ; plus de calendrier PDF par élève.
- Premières fiches validables : 3 récrés actives, 3 séances APQ et sport.
- Date et heure de la version affichées en bas du menu (aussi dans VERSION.txt).
- Écran de connexion à 3 accès : École, Parent (saisie des pas uniquement), Développeur. Licences des comptes école (base interface, table `licences`) : Administration › Comptes et licences ; une école dont la licence est expirée ne peut plus se connecter.
- Nouveau modèle de fiche (« Tir en cascade ») pour toutes les fiches de séances, jeux, routines, défis coopération et interdisciplinaires : situation de base, variante 1, variante 2 (schémas), cartes Consigne, Rotation, Variables, Défi, Sécurité, logo CC2S. Format A4 paysage.
- Fichiers des fiches rangés par rubrique dans `site/fiches/` (PDF et Impress .odp), téléchargeables depuis chaque fiche.
- Index des fiches (rubrique, sous-rubrique, mots-clés, résumé, fichiers) dans la base interface, modifiable par le développeur dans Administration › Index des fiches ; la recherche utilise ces mots-clés.

```
cc2s-kit-ecole/
├── site/                          le site publié (index.html, app.js, config.js, img/, fiches/, vidéos, application mobile)
│   └── fiches/<famille>/<rubrique>/<fiche>.pdf et .odp   fiches imprimables (PDF) et modifiables (Impress)
├── config-ecole35290.js           config.js prêt pour votre école (à renommer config.js dans site/)
├── VERSION.txt                    date et heure de cette version
├── supabase.sql                   base d'une ÉCOLE : tables, rôles, sécurité (RLS), accès utilisateurs. Relançable.
├── supabase-interface.sql         base INTERFACE commune : validation et index des fiches. Relançable.
├── supabase-defi.sql              base d'un DÉFI (CC2S ou inter-écoles) : défis, écoles, scores. Relançable.
├── scripts/creer-compte-developpeur.sql   compte « cc2sdev » d'une base école
├── scripts/creer-admin-bases.sql          compte « cc2sdev » des bases interface et défis
├── scripts/vendor.mjs             copie locale des bibliothèques (lancé par GitHub)
├── .github/workflows/publier.yml  publication des 3 environnements sur GitHub Pages
├── .github/workflows/promouvoir.yml  déploiement test → recette → production
├── package.json
├── SECURITE.md · RGPD.md
```

## Organisation de l'outil
Menu à gauche avec une icône par **famille** ; les **sous-familles** sont des onglets en haut de page ; les sous-sous-familles des onglets juste en dessous.

- **Accueil** : cadre « Accès rapide » (boutons réglables), **agenda des défis** (défi sport et défi santé du jour, d'après le calendrier enregistré dans Défis › Défis calendrier), grands boutons des familles, classement des équipes du challenge de pas, classement de l'école dans le défi CC2S.
- **Sédentarité** : Routines & pauses actives (bibliothèque) ; Vidéos routine ; Jeux contre la sédentarité (jeux de 2 minutes en classe, lancés en diaporama plein écran avec chronomètre et signal sonore) ; Compteur de pas (choix des équipes, paramétrage des challenges, saisie des pas et feuilles à lecture automatique, résultats, animations et vidéo MP4, historique, médailles).
- **APQ & sports** : Récrés actives, Séances APQ, Séances sport (une seule bibliothèque de séances, l'onglet règle le filtre « Type ») ; générateur APQ et vidéos minutes actives ; Cycles complets (et Savoir rouler à vélo).
- **Prévention santé** : Tests (bibliothèque, impression PDF et lecture automatique, résultats) ; Nutrition, Sédentarité, Addiction aux écrans, Santé mentale, chacun avec 3 rubriques : fiches leçons et exercices, quiz PDF avec fiche réponse lisible par photo, compilation des résultats (plusieurs photos à la fois, affichage, export CSV détaillé).
- **Défis & challenges** : Challenge pas ; Défis calendrier (période, jours, défis 5 minutes de renforcement, équilibre, cardio, souplesse, défis santé du jour, calendrier PDF par élève) ; Défis coopération (consigne PDF + feuille de score) ; Défis inter-écoles (choix des défis autorisés, équipes, envoi des scores, résultats et **badges**) ; Défi CC2S (inscription, résultats).
- **Interdisciplinaires** : Routines école ; Jeux interdisciplinaires & AP ; Leçons interdisciplinaires sur le thème de l'activité physique.
- **Administration** : Gestion des utilisateurs (élèves, comptes et codes, accès utilisateurs, **données physio et tests anonymes**) ; Interface (logo, couleurs, boutons d'accès rapide, réglages) ; Sauvegarde & restauration ; RGPD et sécurité ; **Validation des fiches** (développeur) ; **Environnements** (développeur).

### Bibliothèques
Barre de recherche horizontale au-dessus des résultats, filtres (type, niveau de classe, matériel, lieu, durée) et tri. Les filtres choisis s'affichent en pastilles avec une petite croix, comme sur un site d'achat. La liste montre une description ; la fiche choisie s'ouvre dans le cadre de droite (impression sur une page, Word, enregistrement hors ligne).

**Version de démonstration** : 3 fiches par bibliothèque. Une fiche non validée est **grisée** avec la mention « Non validée ». Le développeur la valide depuis la fiche (« Valider cette fiche ») ou depuis Administration › Validation des fiches. La validation est enregistrée dans la base interface, commune à toutes les écoles.

### Mode hors ligne
Sur l'écran de connexion : « Utiliser hors ligne ». L'accès rapide, les bibliothèques **limitées aux fiches enregistrées** sur l'appareil (bouton « Enregistrer hors ligne » de chaque fiche) et les vidéos enregistrées (APQ & sports › Vidéos minutes actives) restent disponibles sans réseau. Aucune donnée d'élève n'est utilisée hors ligne.

## Fiches PDF / Impress et index
- Chaque fiche existe en **PDF** (A4 paysage, logo CC2S) et en **Impress** (.odp, textes modifiables, schémas en images), rangés par rubrique : `sedentarite/routines`, `sedentarite/jeux`, `apq-sports/recres`, `apq-sports/apq`, `apq-sports/sport`, `defis/cooperation`, `interdisciplinaires/jeux`, `interdisciplinaires/lecons`.
- L'**index** n'est pas un fichier : il est dans la table `fiches_index` de la base interface (relancez `supabase-interface.sql`). Le développeur ouvre Administration › Validation des fiches › **Index des fiches**, se connecte, clique « Synchroniser depuis le kit » la première fois, puis modifie titres, rubriques, mots-clés, résumés ou chemins des fichiers.
- Une fiche Impress modifiée peut être exportée en PDF depuis LibreOffice et redéposée au même endroit dans `site/fiches/`.

## Rôles
| Rôle | Qui | Accès |
|---|---|---|
| **Développeur** | compte `cc2sdev` | tout, plus validation des fiches, environnements, clients et modules |
| **Gestionnaire école** | directeur, coordinateur | tout, sauf les pages développeur ; inscrit l'école aux défis |
| **Professeur** | enseignants | tout, sauf les paramétrages |
| Professeur référent, Lecteur | facultatifs | ses groupes seulement, ou consultation |
| **Utilisateur** | élève ou parent | uniquement le challenge de pas |

## Bases de données
| Base | Combien | Script | Contenu |
|---|---|---|---|
| École | une par école et par environnement | `supabase.sql` | élèves, pas, résultats anonymes, réglages |
| Interface | une par environnement | `supabase-interface.sql` | validation des fiches (aucune donnée d'élève) |
| Défi | une par challenge CC2S ou regroupement inter-écoles, par environnement | `supabase-defi.sql` | défis, écoles inscrites, scores par élève (prénom + initiale) |

Toutes se déclarent dans `site/config.js` (rubriques `clients`, `interface`, `defis`). Le fichier ne contient que des clés publiques.

## Environnements test, recette, production
| Environnement | Branche GitHub | Adresse |
|---|---|---|
| Test | `test` | `https://<compte>.github.io/<dépôt>/test/` |
| Recette | `recette` | `https://<compte>.github.io/<dépôt>/recette/` |
| Production | `main` | `https://<compte>.github.io/<dépôt>/` |

L'environnement se déduit de l'adresse ; chacun utilise ses propres bases (`prod`, `recette`, `test` dans `config.js`). Un bandeau TEST ou RECETTE s'affiche hors production.

**Créer les branches (une fois)** : sur GitHub, menu des branches › saisir `test` › « Create branch test from main », puis de même `recette`.

**Déployer** : Administration › Environnements › « Déployer vers recette » ou « Déployer vers production ». La page GitHub de l'action **Promouvoir** s'ouvre : *Run workflow*, choisir le sens, *Run workflow*. La branche cible reçoit exactement le contenu de la source (l'état précédent est sauvegardé par une étiquette `avant-…`), puis le site est republié en 1 à 2 minutes. Aucun jeton n'est stocké dans le site.

## 0. Tester sur l'ordinateur, sans rien installer
Double-cliquez sur `site/index.html` (Chrome ou Edge). Le mode local s'ouvre, avec les données dans le navigateur. Le menu **Voir comme** permet de tester chaque rôle.

## 1. Créer la base d'une école (Supabase)
1. supabase.com › **New project**, région **Union européenne**. Un projet par école et par environnement.
2. **SQL Editor › New query** : collez tout `supabase.sql`, puis **Run** (relançable sans perte de données).
3. `scripts/creer-compte-developpeur.sql` : remplacez le mot de passe, lancez-le. **Ne publiez pas** ce fichier rempli.
4. **Authentication › Sign In / Providers › Email** : désactivez « Confirm email », ou réglez un SMTP.
5. **Project Settings › API** : notez l'adresse du projet et la clé `anon` / `public` (jamais `service_role`).

## 2. Base interface et bases de défis
1. Un projet Supabase pour l'interface (et un par défi), région UE.
2. SQL Editor : `supabase-interface.sql` (ou `supabase-defi.sql`), puis `scripts/creer-admin-bases.sql` avec un vrai mot de passe.
3. Authentication : désactivez « Allow new users to sign up ».
4. Déclarez l'adresse et la clé `anon` dans `config.js` : rubrique `interface`, ou une ligne dans `defis` avec `key` (court, sans espace), `nom`, `type` (`cc2s` ou `inter`).
5. Le développeur se connecte à la base interface depuis Administration › Validation des fiches, et à une base de défis depuis Défis › Défi CC2S (ou Inter-écoles) pour **lancer un défi** : nom, mesure (pas, minutes, points, km), dates, code d'inscription, écoles autorisées.

## 3. Inscrire une école à un défi
Le gestionnaire ouvre Défis › Défi CC2S (ou Inter-écoles), coche les équipes qui participent, saisit le code donné par CC2S et clique « Inscrire l'école ». Puis « Envoyer les scores » : pour un défi en pas, les pas saisis entre les dates du défi sont additionnés automatiquement ; sinon on saisit les valeurs. Les résultats (écoles, meilleurs élèves) et les **badges** (podium, meilleure moyenne, plus grand nombre de participants, meilleur score individuel, plus de 20 participants) s'affichent dans « Résultats ».

## 4. Publier sur GitHub
1. Déposez tout le contenu du dossier, y compris `.github`.
2. **Settings › Pages › Source : GitHub Actions**.
3. L'onglet **Actions** montre « Publier le site » : il publie `main` à la racine, `recette` dans `/recette/` et `test` dans `/test/` (une branche absente est ignorée).
4. Dans chaque projet Supabase école, **Authentication › URL Configuration** : Site URL = l'adresse du site.

### Mise à jour depuis la version 1.0
- Remplacez `site/app.js`, `site/index.html`, `site/sw.js` et les deux fichiers de `.github/workflows/`.
- **`site/config.js`** : gardez vos adresses et clés, mais reprenez du nouveau modèle les rubriques `interface`, `defis`, `depot` et tout le bloc « Choix du client et de l'environnement » en bas du fichier. Renommez l'environnement `dev` en `test` (l'ancien nom reste accepté).
- Relancez `supabase.sql` dans chaque base école (correction : les résultats anonymes et les jetons de défi ne sont jamais envoyés aux comptes élèves et parents).

## 5. Lecture automatique des feuilles (LAD)
- **Questionnaires et tests physiques** : Prévention santé › Tests › Impression et lecture. Questionnaire : une feuille anonyme par élève. Test physique (ex. chaise) : une feuille de mesures anonymes, une ligne par numéro d'élève (3 chiffres).
- **Quiz** : Prévention santé › (thème) › Quiz › « Fiches réponses (PDF) » : une fiche par élève, cases A à D. Lecture dans « Compilation des résultats ».
- **Relevés de pas** : Sédentarité › Challenge pas › Saisie des pas › Feuilles à lecture automatique. Il produit une feuille par groupe et par jour : chaque élève noircit ses 3 chiffres (arrondi à la centaine).
- **Lecture** : photographiez les feuilles avec un téléphone ou un scanner, à plat et en entier, les 4 carrés noirs visibles. Puis cliquez sur **Choisir des photos**.
  - Les images sont analysées sur l'appareil, rien n'est envoyé.
  - Les réponses incertaines (deux cases, trait léger) s'affichent en orange pour vérification avant l'enregistrement.
  - Une feuille déjà lue est signalée.
  - Testé avec des photos penchées, retournées, à l'ombre, et avec des cases gribouillées.
- Une feuille ne peut être lue que dans la base qui l'a imprimée, car son code y est enregistré.

## Limites connues
- GitHub Pages ne permet pas d'envoyer des en-têtes HTTP de sécurité. La politique de sécurité du contenu est donc dans la page, et une protection contre l'affichage dans un cadre est ajoutée par script. HTTPS est automatique.
- Supabase gratuit : un projet sans activité pendant 7 jours est mis en pause. Passez en offre Pro avant de facturer un client.
- Lecture automatique : une photo d'au moins 800 pixels de large est nécessaire. Un téléphone convient toujours ; évitez seulement les captures très compressées.
