# CC2S Kit École · version 1.0 (5 décembre 2026)

Application web pour l'école (maternelle au collège) : activité physique, accompagnement EPS, fiches interdisciplinaires, challenge compteur de pas et santé. Site statique publié par **GitHub Pages**, données dans **Supabase** (une base par client et par environnement). Pas de moteur IA, pas de connexion à des applications tierces.

```
cc2s-kit-ecole/
├── site/                         le site publié (index.html, app.js, config.js, vidéos, application mobile)
├── supabase.sql                  TOUTE la base : tables, rôles, sécurité (RLS), accès utilisateurs. Relançable.
├── scripts/creer-compte-developpeur.sql   compte « cc2sdev » (à lancer une fois par base)
├── scripts/vendor.mjs            copie locale des bibliothèques (lancé par GitHub)
├── .github/workflows/publier.yml publication automatique sur GitHub Pages
├── package.json
├── SECURITE.md · RGPD.md
```

## Organisation de l'outil
- **Accueil** : boutons d'accès rapide réglables par chaque utilisateur (vidéo APQ du matin et de l'après-midi, dictée du jour, problème du jour, anglais, course à thème, saisie des pas), les 5 parties du kit et le tableau de bord du challenge.
- **1. Activités physiques** :
  - fiches de séances APQ : en extérieur, en classe, course à thème, avec chrono ;
  - **Récréations actives** : 16 fiches de zones et de jeux en autonomie ;
  - **Jeux traditionnels sportifs** : 16 fiches ;
  - **Vidéos minutes actives** : 16 vidéos de Pep et 2 catalogues, avec un filtre par durée (5 min, 7 min 30, plus longues).
  - Filtres des fiches : cycle, lieu, sans matériel, recherche. Téléchargement en Word.
- **2. Accompagnement EPS** :
  - générateur de séances avec schémas ;
  - **Séances prêtes** : une séance par sport, filtrée selon le sport, le niveau de classe, le matériel disponible, le lieu et la durée ;
  - **Projets pédagogiques** : cycles EPS, Savoir rouler à vélo, et document « projet pédagogique » en Word.
- **3. Fiches interdisciplinaires** :
  - **Routines** maths, français, anglais ;
  - **Kits défis sportifs + apprentissages** : 12 séances qui font apprendre en bougeant (relais-réponses, course des tables, dictée relais, bingo bouge en anglais…), avec cartes-questions générées selon le cycle ;
  - défis APQ maths et anglais à projeter ;
  - **Bibliothèque de fiches** par classe, de la **maternelle** (12 fiches PS-MS-GS) à la 3e, en lien avec les programmes.
- **4. Challenge compteur de pas** (repris de l'outil Compteur de pas) :
  - **Saisie des pas**, et **feuilles à lecture automatique** : on imprime une feuille par groupe et par jour, on noircit les chiffres, une photo saisit tous les pas ;
  - **Résultats** : classements, podium animé et vidéo, historique, médailles ;
  - **Gestion** : élèves, groupes, composition des groupes, challenges, comptes et codes, **accès utilisateurs** (identifiant + mot de passe, type Élève ou Parent).
- **5. Santé** :
  - quiz ;
  - **kits de sensibilisation** (sommeil, écrans, alimentation, hydratation, sédentarité, activité physique, hygiène, émotions), avec messages par cycle, activités, défi famille et affiche PDF ;
  - **tests et statistiques** : questionnaires anonymes (sédentarité, activité physique, sport, sommeil, écrans) imprimés en PDF à cases, lus automatiquement depuis une photo, puis consolidés en statistiques par groupe, avec export CSV.
- **Administration** : réglages, **design et logo de l'école** (6 thèmes de couleurs, nom, sous-titre, logo), programmes scolaires, sauvegardes, boutons d'accès rapide, RGPD, sécurité, confidentialité, **espace développeur**.

## Rôles
| Rôle | Qui | Accès |
|---|---|---|
| **Développeur** | compte `cc2sdev` | tout, plus l'espace développeur : clients, environnements, modules ouverts pour l'école |
| **Gestionnaire école** | directeur, coordinateur | tout, sauf l'espace développeur ; gère les comptes encadrants |
| **Professeur** | enseignants | tout, sauf les paramétrages (Administration réduite à ses boutons et à la confidentialité) |
| Professeur référent, Lecteur | facultatifs | ses groupes seulement, ou consultation |
| **Utilisateur** | élève ou parent | uniquement le challenge de pas. Élève : sa page, ses pas, les classements et le podium (code à 6 chiffres ou identifiant). Parent : seulement la saisie des pas de son enfant (identifiant + mot de passe, qu'il peut changer). |

Le développeur peut fermer un module pour une école (Administration › Développeur › Modules ouverts). Il disparaît alors pour tous ses comptes.

## Clients et environnements
Chaque client (école, circonscription…) a **sa propre base Supabase**, et chaque environnement aussi : `dev` (développement), `test` (recette), `prod` (production). Tout se déclare dans `site/config.js` :
- le lien `https://votre-compte.github.io/cc2s-kit-ecole/?client=ecole-a&env=test` ouvre la base « test » de « ecole-a » ; ce choix est retenu sur l'appareil ;
- un client peut aussi avoir son propre nom de domaine (rubrique `domaines`) ;
- un bandeau **DEV** ou **TEST** s'affiche tant qu'on n'est pas en production.

## 0. Tester sur l'ordinateur, sans rien installer
Double-cliquez sur `site/index.html` (Chrome ou Edge). Le mode local s'ouvre, avec les données dans le navigateur. Le menu **Voir comme** permet de tester chaque rôle : Développeur, Gestionnaire, Professeur, Lecteur, Professeur référent, Élève, Parent.

## 1. Créer la base d'un client (Supabase)
1. supabase.com › **New project**, région **Union européenne** (Paris ou Francfort). Un projet par client et par environnement.
2. **SQL Editor › New query** : collez tout `supabase.sql`, puis **Run**. Le script est relançable sans perte de données.
3. Ouvrez `scripts/creer-compte-developpeur.sql`, remplacez `CHANGEZ-MOI` par un mot de passe solide (12 caractères au moins), collez-le dans le SQL Editor et lancez-le. **Ne publiez pas** ce fichier une fois le mot de passe écrit dedans.
4. **Authentication › Sign In / Providers › Email** : désactivez « Confirm email », ou réglez un SMTP (voir le Kit Triathlon).
5. **Project Settings › API** : notez l'adresse du projet et la clé `anon` / `public` (jamais la clé `service_role`).

## 2. Déclarer le client dans `site/config.js`
Ajoutez un bloc dans `clients`, avec l'adresse et la clé publique de chaque environnement. Le fichier ne contient aucun secret.

## 3. Publier sur GitHub
1. Créez un dépôt (par exemple `cc2s-kit-ecole`). En offre GitHub gratuite, GitHub Pages exige un dépôt **public**. Ce n'est pas un problème : il ne contient aucun secret.
2. Déposez tout le contenu du dossier, y compris `.github`. Utilisez **Add file › Upload files**, ou GitHub Desktop pour les vidéos (79 Mo).
3. **Settings › Pages › Build and deployment › Source : GitHub Actions**.
4. L'onglet **Actions** montre « Publier le site » : il copie les bibliothèques (aucune requête vers des serveurs tiers) et publie le dossier `site`. Comptez 1 à 2 minutes.
5. Dans chaque projet Supabase, **Authentication › URL Configuration** : Site URL = l'adresse GitHub Pages.

Pour une mise à jour, modifiez les fichiers dans GitHub : la publication est automatique.

## 4. Premier démarrage d'une école
1. Le développeur se connecte (**Connexion encadrant**, identifiant `cc2sdev` et son mot de passe), puis règle les modules ouverts pour l'école.
2. Le gestionnaire de l'école crée son compte (Connexion encadrant › Créer un compte). Le développeur lui donne le rôle **Gestionnaire école** dans Challenge › Gestion › Comptes et codes.
3. Le gestionnaire règle le **design et le logo**, ajoute les professeurs (rôle Professeur), les élèves et les groupes.
4. Pour les élèves et les parents :
   - **Comptes et codes** : codes à 6 chiffres et cartes PDF ;
   - **Accès utilisateurs** : identifiant + mot de passe, en type Élève ou Parent. Le mot de passe n'est affiché qu'une fois : imprimez les cartes tout de suite.

## 5. Lecture automatique des feuilles (LAD)
- **Questionnaires santé** : Santé › Tests et statistiques › Créer le PDF. Il produit une feuille anonyme par élève, avec un code de feuille et des cases à noircir.
- **Relevés de pas** : Challenge › Saisie › Feuilles à lecture automatique. Il produit une feuille par groupe et par jour : chaque élève noircit ses 3 chiffres (arrondi à la centaine).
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
