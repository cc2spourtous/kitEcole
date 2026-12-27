# RGPD : CC2S Kit École

| Principe | Mise en œuvre |
|---|---|
| Finalité | Activité physique, EPS, santé et challenge de pas à l'école (mission d'intérêt public, art. 6-1-e). |
| Minimisation | Prénom + initiale ou pseudonyme, avec raccourcissement automatique. Aucune donnée de santé individuelle, aucune photo, aucune position. |
| Questionnaires, quiz et tests | Au choix : **nominatifs** (une feuille par élève sélectionné, son nom en haut, réponses rattachées à l'élève) ou **anonymes** (case « Feuilles anonymes »). Les photos sont lues sur l'appareil, puis oubliées. Les élèves et les parents n'ont jamais accès à ces résultats. Les questionnaires et tests physiques nominatifs touchent à la santé : informez les familles et inscrivez ce traitement au registre. |
| Pas de tiers | Bibliothèques et polices copiées dans le site par la publication GitHub. Ni IA, ni Strava, ni publicité, ni traceur. Vidéos externes en mode « sans cookie ». |
| Tests physiques et mesures | Nominatifs ou anonymes, au choix, sur la feuille comme dans la saisie manuelle (Administration › Données physio et tests). Visibles des seuls encadrants de l'école. |
| Quiz santé | Fiches réponses anonymes (groupe et numéro de feuille). |
| Défis inter-écoles et CC2S | La base du défi reçoit, pour chaque élève participant, le **prénom + initiale** (ou un numéro de dossard si l'école coche « pseudonymes »), l'équipe et le score. Ces données sont visibles des autres écoles du défi : informez les familles avant l'inscription. Purge à la clôture du défi par l'administrateur CC2S. |
| Base interface | Ne contient que l'état de validation des fiches : aucune donnée d'élève. |
| Hors ligne | Les fiches et vidéos enregistrées pour le hors ligne restent dans le navigateur de l'appareil ; aucune donnée d'élève n'y est copiée (mode hors ligne sans base). |
| Cloisonnement | Une base Supabase par école ; une base par défi ; une base interface sans données personnelles. |
| Durée | Purge de fin d'année (Administration › Données personnelles) ; sessions de 30 jours au plus. |
| Droits | Export JSON et suppression des données d'un élève ; page Confidentialité accessible à tous. |
| Documents | Registre des traitements et note d'information aux familles, générés en Word. |
| Sous-traitants | Supabase (région UE) pour les données ; GitHub pour le site, qui ne contient aucune donnée personnelle. |

Les informations affichées (responsable, contact, DPO, durée) se règlent dans `site/config.js`, rubrique `rgpd`.
