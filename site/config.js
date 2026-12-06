// =====================================================================
//  CC2S Kit École : réglages publics (aucun secret ici)
//  Une base Supabase par CLIENT (école, circonscription…) et par
//  ENVIRONNEMENT (dev = développement, test = recette, prod = production).
//
//  Pour chaque base : Supabase › Project Settings › API
//   - Project URL               → supabaseUrl
//   - clé « anon » / « public »  → supabaseAnonKey   (publique, sans risque)
//  Ne mettez JAMAIS ici la clé « service_role » (l'application se bloque
//  d'elle-même si vous le faites).
//
//  Choix de la base à l'ouverture du site :
//   1. lien  …/?client=ecole-a&env=test   (retenu ensuite sur l'appareil)
//   2. sinon le nom de domaine, s'il figure dans « domaines »
//   3. sinon le client « defaut », en production
//  Sur l'ordinateur (fichier ouvert directement ou localhost), le mode
//  local est utilisé : données dans le navigateur, sans Supabase.
// =====================================================================
window.KIT_CONFIG = {
  defaut: 'ecole35290',
  clients: {
    ecole35290: {
      nom: 'ecole35290',
      env: {
        prod: {supabaseUrl: 'https://ymdwdyxlvlwekubtioxe.supabase.co', supabaseAnonKey: 'sb_publishable_GBKGI95w_00czSTB4xNmzw_9JR4nkSh'},
        test: {supabaseUrl: 'https://ymdwdyxlvlwekubtioxe.supabase.co', supabaseAnonKey: 'sb_publishable_GBKGI95w_00czSTB4xNmzw_9JR4nkSh'},
        dev:  {supabaseUrl: 'https://ymdwdyxlvlwekubtioxe.supabase.co', supabaseAnonKey: 'sb_publishable_GBKGI95w_00czSTB4xNmzw_9JR4nkSh'},
      }
    }
    // Exemple d'un autre client :
    // 'ecole-jaures': {nom: 'École Jean-Jaurès', env: {prod: {supabaseUrl: 'https://xxxx.supabase.co', supabaseAnonKey: 'eyJ…'}}}
  },
  // nom de domaine → [client, environnement] (facultatif, si un client a sa propre adresse)
  domaines: {
    // 'kit.ecole-jaures.fr': ['ecole-jaures', 'prod']
  },
  // 'auto' : local sur l'ordinateur, Supabase en ligne ; 'local' ou 'supabase' pour forcer
  mode: 'auto',
  // domaine technique des comptes sans e-mail (identifiant « cc2sdev »)
  devDomain: 'kit-ecole.local',
  // informations RGPD affichées dans « Confidentialité » et les documents générés
  rgpd: {
    responsable: 'responsable-Ecole35290',          // ex. 'Mme Martin, directrice de l’école Jean-Jaurès'
    contact: 'contact-Ecole35290',              // ex. 'ce.0971234a@ac-guadeloupe.fr'
    dpo: 'dpoEcole35290',                  // ex. 'DPO de l’académie : dpo@ac-guadeloupe.fr'
    hebergement: 'Supabase (région Union européenne) ; site publié par GitHub Pages',
    duree: 'jusqu’à la fin de l’année scolaire'
  }
};

// ---- Choix du client et de l'environnement (ne pas modifier) ----
(function(){
  var K = window.KIT_CONFIG, q = new URLSearchParams(location.search), store = {};
  try { store = JSON.parse(localStorage.getItem('kit-ecole-client') || '{}'); } catch(e){}
  var dom = (K.domaines || {})[location.hostname] || [];
  var client = q.get('client') || store.client || dom[0] || K.defaut;
  if (!K.clients[client]) client = K.defaut;
  var envs = K.clients[client].env || {}, env = q.get('env') || (store.client === client && store.env) || dom[1] || 'prod';
  if (!envs[env]) env = envs.prod ? 'prod' : Object.keys(envs)[0];
  if (q.get('client') || q.get('env')){ try { localStorage.setItem('kit-ecole-client', JSON.stringify({client: client, env: env})); } catch(e){} }
  var e = envs[env] || {};
  window.OISCL_CONFIG = {mode: K.mode, client: client, clientNom: K.clients[client].nom || client, env: env,
    supabaseUrl: e.supabaseUrl || '', supabaseAnonKey: e.supabaseAnonKey || '', devDomain: K.devDomain, rgpd: K.rgpd, strava: false};
})();
