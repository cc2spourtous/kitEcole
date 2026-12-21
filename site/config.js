// =====================================================================
//  CC2S Kit École : réglages publics (aucun secret ici)
//  Trois sortes de bases Supabase :
//   - une base par ÉCOLE (clients) : élèves, pas, résultats ;
//   - une base INTERFACE commune : validation des fiches ;
//   - une base par CHALLENGE CC2S ou inter-écoles (defis) : défis et scores.
//  Chaque base existe pour chaque ENVIRONNEMENT :
//   test (…/test/), recette (…/recette/), prod (adresse principale).
//
//  Pour chaque base : Supabase › Project Settings › API
//   - Project URL               → supabaseUrl
//   - clé « anon » / « public »  → supabaseAnonKey   (publique, sans risque)
//  Ne mettez JAMAIS ici la clé « service_role » (l'application se bloque
//  d'elle-même si vous le faites).
//
//  Choix de la base à l'ouverture du site :
//   1. lien  …/?client=ecole-a   (retenu ensuite sur l'appareil)
//      L'environnement vient de l'adresse : …/test/ → test, …/recette/ → recette, sinon prod.
//   2. sinon le nom de domaine, s'il figure dans « domaines »
//   3. sinon le client « defaut », en production
//  Sur l'ordinateur (fichier ouvert directement ou localhost), le mode
//  local est utilisé : données dans le navigateur, sans Supabase.
// =====================================================================
window.KIT_CONFIG = {
  defaut: 'ecole35290',
  clients: {
    ecole35290: {
      nom: 'École 35290',
      env: {
        // base actuelle (projet Supabase « kitEcole-dev ») utilisée pour les 3 environnements tant que
        // les bases de recette et de test ne sont pas créées
        prod:    {supabaseUrl: 'https://ymdwdyxlvlwekubtioxe.supabase.co', supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InltZHdkeXhsdmx3ZWt1YnRpb3hlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NTU0MjYsImV4cCI6MjExMjEzMTQyNn0.t6VZPaypBsUMQSNwkg17yBvGy27cXNsfGfGl_y7e8gE'},
        recette: {supabaseUrl: 'https://ymdwdyxlvlwekubtioxe.supabase.co', supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InltZHdkeXhsdmx3ZWt1YnRpb3hlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NTU0MjYsImV4cCI6MjExMjEzMTQyNn0.t6VZPaypBsUMQSNwkg17yBvGy27cXNsfGfGl_y7e8gE'},
        test:    {supabaseUrl: 'https://ymdwdyxlvlwekubtioxe.supabase.co', supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InltZHdkeXhsdmx3ZWt1YnRpb3hlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NTU0MjYsImV4cCI6MjExMjEzMTQyNn0.t6VZPaypBsUMQSNwkg17yBvGy27cXNsfGfGl_y7e8gE'}
      }
    }
    // Exemple d'un autre client :
    // 'ecole-jaures': {nom: 'École Jean-Jaurès', env: {prod: {supabaseUrl: 'https://xxxx.supabase.co', supabaseAnonKey: 'eyJ…'}}}
  },
  // Base INTERFACE (script supabase-interface.sql) : validation des fiches, commune à toutes les écoles
  interface: {
    prod:    {url: '', anonKey: ''},   // à remplir après création de la base interface
    recette: {url: '', anonKey: ''},
    test:    {url: '', anonKey: ''}
  },
  // Bases de DÉFIS (script supabase-defi.sql) : une par challenge CC2S ou inter-écoles
  //   key : identifiant court (lettres, chiffres, tirets) · type : 'cc2s' ou 'inter'
  defis: {
    prod: [
      // {key: 'cc2s-2027', nom: 'Challenge CC2S 2027', type: 'cc2s', url: 'https://xxxx.supabase.co', anonKey: 'eyJ…'},
      // {key: 'inter-35', nom: 'Défis inter-écoles du secteur', type: 'inter', url: 'https://yyyy.supabase.co', anonKey: 'eyJ…'}
    ],
    recette: [],
    test: []
  },
  // dépôt GitHub (boutons « Déployer » d'Administration › Environnements)
  depot: 'cc2spourtous/kitEcole',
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
    responsable: '',          // ex. 'Mme Martin, directrice de l’école Jean-Jaurès'
    contact: '',              // ex. 'ce.0971234a@ac-guadeloupe.fr'
    dpo: '',                  // ex. 'DPO de l’académie : dpo@ac-guadeloupe.fr'
    hebergement: 'Supabase (région Union européenne) ; site publié par GitHub Pages',
    duree: 'jusqu’à la fin de l’année scolaire'
  }
};

// ---- Choix du client et de l'environnement (ne pas modifier) ----
(function(){
  var K = window.KIT_CONFIG, q = new URLSearchParams(location.search), store = {};
  try { store = JSON.parse(localStorage.getItem('kit-ecole-client') || '{}'); } catch(e){}
  var dom = (K.domaines || {})[location.hostname] || [];
  var noms = Object.keys(K.clients || {});
  var client = q.get('client') || store.client || dom[0] || K.defaut;
  if (!K.clients[client]) client = K.clients[K.defaut] ? K.defaut : noms[0];
  if (!client){ window.OISCL_CONFIG = {mode: K.mode, rgpd: K.rgpd}; return; }
  var envs = K.clients[client].env || {}, m = location.pathname.match(/\/(test|recette)\//);
  var env = m ? m[1] : (q.get('env') || dom[1] || 'prod');
  if (env === 'dev') env = 'test';
  if (q.get('client')){ try { localStorage.setItem('kit-ecole-client', JSON.stringify({client: client})); } catch(e){} }
  var e = envs[env] || (env === 'test' && envs.dev) || {};
  window.OISCL_CONFIG = {mode: K.mode, client: client, clientNom: K.clients[client].nom || client, env: env,
    supabaseUrl: e.supabaseUrl || '', supabaseAnonKey: e.supabaseAnonKey || '', devDomain: K.devDomain, rgpd: K.rgpd, strava: false,
    interface: (K.interface || {})[env] || null, defis: ((K.defis || {})[env] || []).filter(function(b){ return b && /^[a-z0-9-]{1,40}$/.test(b.key || ''); }), depot: K.depot || ''};
})();
