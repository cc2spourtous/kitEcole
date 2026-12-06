# RGPD : CC2S Kit École

| Principe | Mise en œuvre |
|---|---|
| Finalité | Activité physique, EPS, santé et challenge de pas à l'école (mission d'intérêt public, art. 6-1-e). |
| Minimisation | Prénom + initiale ou pseudonyme, avec raccourcissement automatique. Aucune donnée de santé individuelle, aucune photo, aucune position. |
| Questionnaires santé | **Anonymes** : seuls le groupe, la date et le numéro de feuille sont enregistrés. Les photos des feuilles sont lues sur l'appareil, puis oubliées. Les élèves n'ont pas accès aux réponses. |
| Pas de tiers | Bibliothèques et polices copiées dans le site par la publication GitHub. Ni IA, ni Strava, ni publicité, ni traceur. Vidéos externes en mode « sans cookie ». |
| Cloisonnement | Une base Supabase par client. |
| Durée | Purge de fin d'année (Administration › Données personnelles) ; sessions de 30 jours au plus. |
| Droits | Export JSON et suppression des données d'un élève ; page Confidentialité accessible à tous. |
| Documents | Registre des traitements et note d'information aux familles, générés en Word. |
| Sous-traitants | Supabase (région UE) pour les données ; GitHub pour le site, qui ne contient aucune donnée personnelle. |

Les informations affichées (responsable, contact, DPO, durée) se règlent dans `site/config.js`, rubrique `rgpd`.
