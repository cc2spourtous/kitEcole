/* Protection contre l'affichage du site dans un cadre d'un autre site (GitHub Pages ne permet pas l'en-tête frame-ancestors) */
if (window.top !== window.self){ try { window.top.location = window.self.location.href; } catch(e){ document.documentElement.style.display = 'none'; } }
/* Démarrage : en ligne, les bibliothèques sont servies par le site lui-même
   (dossier vendor, créé par l’action GitHub de publication). En mode local (fichier ouvert
   depuis l'ordinateur), on se replie sur les CDN publics. */
(function(){
  if (window.supabase && window.XLSX) return;
  var w = function(src){ document.write('<script src="' + src + '" crossorigin="anonymous"><\/script>'); };
  if (!window.XLSX) w('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
  if (!window.supabase) w('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js');
})();
// En ligne, si les bibliothèques n'ont pas été copiées au déploiement, on le signale clairement
window.addEventListener('load', function(){
  if (window.supabase || location.protocol !== 'https:') return;
  var d = document.createElement('div'); d.setAttribute('role', 'alert');
  d.style.cssText = 'background:#C2362B;color:#fff;padding:14px;font:600 15px sans-serif';
  d.textContent = 'Déploiement incomplet : le dossier « vendor » est absent. La publication GitHub (action « Publier le site ») copie ce dossier automatiquement : vérifiez qu’elle s’est bien terminée. Voir LISEZMOI.md.';
  document.body.insertBefore(d, document.body.firstChild);
});
