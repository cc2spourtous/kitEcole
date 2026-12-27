// =====================================================================
//  CC2S Kit École : réglages publics (aucun secret ici)
//  - une base Supabase par ÉCOLE (clients) : élèves, pas, résultats ;
//  - une base INTERFACE commune (facultative) : validation et index des fiches, licences ;
//  - une base par CHALLENGE CC2S ou inter-écoles (facultative) : défis et scores.
//
//  Pour chaque base : Supabase › Project Settings › API
//   - Project URL               → supabaseUrl / url
//   - clé « anon » / « public »  → supabaseAnonKey / anonKey   (publique, sans risque)
//  Ne mettez JAMAIS ici la clé « service_role ».
//
//  Choix de l'école à l'ouverture du site :
//   1. lien  …/?client=identifiant   (retenu ensuite sur l'appareil)
//   2. sinon le nom de domaine, s'il figure dans « domaines »
//   3. sinon l'école « defaut »
//  Sur l'ordinateur (fichier ouvert directement ou localhost), le mode
//  local est utilisé : données dans le navigateur, sans Supabase.
// =====================================================================
window.KIT_CONFIG = {
  defaut: 'ecole35290',
  clients: {
    ecole35290: {nom: 'École 35290', supabaseUrl: 'https://vfeflvdnthdmivvryian.supabase.co', supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZmZWZsdmRudGhkbWl2dnJ5aWFuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgzOTkxNDksImV4cCI6MjExMzk3NTE0OX0.w43ntxOsknj75Cnk6rw8hiygR-28RCn7YR_IKQONXwk'}
    // Autre école :
    // 'ecole-jaures': {nom: 'École Jean-Jaurès', supabaseUrl: 'https://xxxx.supabase.co', supabaseAnonKey: 'eyJ…'}
  },
  // Base INTERFACE (supabase-interface.sql) : ici la même base que l'école 35290 (validation, index des fiches, licences)
  interface: {url: 'https://vfeflvdnthdmivvryian.supabase.co', anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZmZWZsdmRudGhkbWl2dnJ5aWFuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgzOTkxNDksImV4cCI6MjExMzk3NTE0OX0.w43ntxOsknj75Cnk6rw8hiygR-28RCn7YR_IKQONXwk'},
  // Bases de DÉFIS (supabase-defi.sql), facultatives
  //   key : identifiant court (lettres, chiffres, tirets) · type : 'cc2s' ou 'inter'
  defis: [
    // {key: 'cc2s-2027', nom: 'Challenge CC2S 2027', type: 'cc2s', url: 'https://xxxx.supabase.co', anonKey: 'eyJ…'}
  ],
  // nom de domaine → identifiant d'école (facultatif, si une école a sa propre adresse)
  domaines: {
    // 'kit.ecole-jaures.fr': 'ecole-jaures'
  },
  // 'auto' : local sur l'ordinateur, Supabase en ligne ; 'local' ou 'supabase' pour forcer
  mode: 'auto',
  // domaine technique des comptes sans e-mail (identifiants « cc2sDev », « ecole35290 »…)
  devDomain: 'kit-ecole.local',
  // informations RGPD affichées dans « Confidentialité » et les documents générés
  rgpd: {
    responsable: '',          // ex. 'Mme Martin, directrice de l’école Jean-Jaurès'
    contact: '',              // ex. 'ce.0351234a@ac-rennes.fr'
    dpo: '',                  // ex. 'DPO de l’académie : dpo@ac-rennes.fr'
    hebergement: 'Supabase (région Union européenne) ; site publié par GitHub Pages',
    duree: 'jusqu’à la fin de l’année scolaire'
  }
};

// ---- Choix de l'école (ne pas modifier) ----
(function(){
  var K = window.KIT_CONFIG, q = new URLSearchParams(location.search), store = {};
  try { store = JSON.parse(localStorage.getItem('kit-ecole-client') || '{}'); } catch(e){}
  var dom = (K.domaines || {})[location.hostname]; if (Array.isArray(dom)) dom = dom[0];
  var noms = Object.keys(K.clients || {});
  var client = q.get('client') || store.client || dom || K.defaut;
  if (!K.clients[client]) client = K.clients[K.defaut] ? K.defaut : noms[0];
  if (!client){ window.OISCL_CONFIG = {mode: K.mode, rgpd: K.rgpd}; return; }
  if (q.get('client')){ try { localStorage.setItem('kit-ecole-client', JSON.stringify({client: client})); } catch(e){} }
  var c = K.clients[client], e = c.supabaseUrl ? c : ((c.env || {}).prod || {});   // ancien format accepté
  var itf = K.interface && K.interface.prod !== undefined ? K.interface.prod : K.interface;
  var dfs = Array.isArray(K.defis) ? K.defis : ((K.defis || {}).prod || []);
  window.OISCL_CONFIG = {mode: K.mode, client: client, clientNom: c.nom || client,
    supabaseUrl: e.supabaseUrl || '', supabaseAnonKey: e.supabaseAnonKey || '', devDomain: K.devDomain, rgpd: K.rgpd, strava: false,
    interface: itf && itf.url ? itf : null, defis: dfs.filter(function(b){ return b && /^[a-z0-9-]{1,40}$/.test(b.key || ''); })};
})();
