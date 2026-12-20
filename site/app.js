(function(){
'use strict';
/* ---------- Outils ---------- */
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = new Intl.NumberFormat('fr-FR');
const fmt = n => nf.format(Math.round(n));
const uid = p => p + '_' + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate());
const todayISO = () => iso(new Date());
const addDays = (s, n) => { const [y,m,d] = s.split('-').map(Number); return iso(new Date(y, m-1, d+n)); };
const dayLabel = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d).toLocaleDateString('fr-FR', {weekday:'long', day:'numeric', month:'long'}); };
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const nameKey = s => norm(s).split(' ').filter(Boolean).sort().join(' ');
const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const PALETTE = ['#E4572E','#14A38B','#8E5BD0','#2E9E5B','#E0457B','#3AA0E8','#E3A600','#6B7C8C'];
const isM = () => state.unit === 'm';
const uw = () => isM() ? 'm' : 'pas';            // unité courte
const ul = () => isM() ? 'mètres' : 'pas';        // unité en toutes lettres
const DEFAULT_PRESETS = [2000, 5000, 10000, 15000, 20000];
const presets = () => (state.presets && state.presets.length) ? state.presets : DEFAULT_PRESETS;
const cleanPresets = a => { const out = [...new Set((Array.isArray(a) ? a : []).map(n => Math.round(+n)).filter(n => n > 0 && n <= 1000000))].sort((x, y) => x - y).slice(0, 8); return out.length ? out : null; };
const LS_KEY = 'oiscl-compteur-pas-v1';

function parseSteps(v){
  if (typeof v === 'number') return (isFinite(v) && v >= 0) ? Math.round(v) : null;
  let s = String(v ?? '').trim().replace(/\s/g, '');
  if (!s) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(parseFloat(s));
}

/* ---------- État ---------- */
const emptyState = () => ({v:1, example:false, challenges:[], teams:[], players:[], steps:{}, nextBib:1, weekStart:1, maxPlayers:5, presets:DEFAULT_PRESETS.slice(), unit:'pas', pins:{}, prog:{etab:'', ref3:'', ref4:'', niv:{}}, profiles:{}, medals:[]});
let state = emptyState();
let loaded = false, canWrite = true, baseWrite = true, storage = 'none';   // 'db' | 'local' | 'none'
let sb = null, mode = 'boot', role = 'attente', realRole = 'attente', me = {id: null, email: ''}, member = null, student = null, pendingReplace = false;   // rôles : admin | referent | lecteur | eleve | attente
let dbDoc = null, dl = null;
let dirty = false, saving = false, saveTimer = 0, pendingRemote = null, armed = null;
const ui = {
  tab: 'accueil',
  entry: {mode:'week', date: todayISO(), q:'', team:'all', pid:'', wdate: todayISO(), pdf:false, pdfScope:'all', pdfMsg:''},
  period: {from:'', to:''},
  basis: 'coef',
  ch: '',
  sel: null,
  rank: {team:'all'},
  pod: {scope:'teams', team:'all', manual:false, anim:'podium'},
  setup: {lastTeam:'', msg:'', list:'', sub:'players', hidePlaced:true},
  selT: null,
  imp: null
};

function normalize(d){
  const s = emptyState();
  if (!d || typeof d !== 'object') return s;
  s.example = !!d.example;
  s.challenges = Array.isArray(d.challenges) ? d.challenges.filter(c => c && c.id).map(c => normCh(c)) : [normCh({id:'c1', name:'Challenge 1'})];
  s.teams = Array.isArray(d.teams) ? d.teams.filter(t=>t && t.id).map(t=>{ const o = {id:t.id, name:String(t.name||''), color:t.color||PALETTE[0]}; { const raw = Array.isArray(t.challengeIds) ? t.challengeIds : [t.challengeId]; let ids = s.challenges.filter(c => raw.includes(c.id)).map(c => c.id); if (!ids.length && s.challenges.length) ids = [s.challenges[0].id]; o.challengeIds = ids; o.challengeId = ids[0] || ''; } if (typeof t.logo === 'string' && /^data:image\//.test(t.logo) && t.logo.length < 60000) o.logo = t.logo; return o; }) : [];
  s.players = Array.isArray(d.players) ? d.players.filter(p=>p && p.id).map(p=>{ const ids = Array.isArray(p.teamIds) ? p.teamIds : (p.teamId ? [p.teamId] : []); return {id:p.id, name:String(p.name||''), teamIds:[...new Set(ids.filter(x => s.teams.some(t => t.id === x)))], bib:+p.bib||0, list:String(p.list||'').trim().slice(0,40)}; }) : [];
  s.steps = (d.steps && typeof d.steps === 'object') ? d.steps : {};
  s.nextBib = +d.nextBib || (Math.max(0, ...s.players.map(p=>p.bib)) + 1);
  const wd = normWorld(d.world); if (wd) s.world = wd;
  if (Number.isInteger(d.weekStart) && d.weekStart >= 0 && d.weekStart <= 6) s.weekStart = d.weekStart;
  if (Number.isFinite(+d.maxPlayers) && +d.maxPlayers >= 1) s.maxPlayers = Math.min(99, Math.round(+d.maxPlayers));
  { const pr = cleanPresets(d.presets); if (pr) s.presets = pr; }
  if (d.unit === 'm') s.unit = 'm';
  s.basis = d.basis === 'avg' || d.basis === 'total' ? d.basis : 'coef'; if (typeof ui !== 'undefined') ui.basis = s.basis;
  if (d.pins && typeof d.pins === 'object') for (const [k, v] of Object.entries(d.pins)) if (s.players.some(p => p.id === k) && /^\d{4,6}$/.test(String(v))) s.pins[k] = String(v);
  if (d.prog && typeof d.prog === 'object'){
    ['etab','ref2','ref3','ref4'].forEach(k => { if (typeof d.prog[k] === 'string') s.prog[k] = d.prog[k].slice(0, 120); });
    if (d.prog.niv && typeof d.prog.niv === 'object') for (const [k, v] of Object.entries(d.prog.niv)) if (Array.isArray(v)) s.prog.niv[k] = v.filter(n => ['CP','CE1','CE2','CM1','CM2','6e','5e','4e','3e'].includes(n));
    if (d.prog.srav && typeof d.prog.srav === 'object'){ s.prog.srav = {}; for (const [k, v] of Object.entries(d.prog.srav)) if (Array.isArray(v) && s.players.some(p => p.id === k)) s.prog.srav[k] = [0, 1, 2].map(i => v[i] ? 1 : 0); }
    if (Array.isArray(d.prog.cycles)) s.prog.cycles = d.prog.cycles.filter(c => c && typeof c.id === 'string' && FAMILLES[c.fam]).slice(-30).map(c => ({id: c.id.slice(0, 40), nom: String(c.nom || '').slice(0, 80), fam: c.fam, sport: FAMILLES[c.fam].sports[c.sport] ? c.sport : '', age: Math.max(3, Math.min(99, +c.age || 10)), n: Math.max(1, Math.min(60, +c.n || 24)), dur: [30, 45, 60, 90].includes(+c.dur) ? +c.dur : 45, lieu: ['*', 'int', 'ext'].includes(c.lieu) ? c.lieu : '*', nbs: [6, 8, 10, 12].includes(+c.nbs) ? +c.nbs : 8, start: /^\d{4}-\d{2}-\d{2}$/.test(c.start || '') ? c.start : '', seed: (+c.seed >>> 0) || 1}));
    if (Array.isArray(d.prog.videos)) s.prog.videos = d.prog.videos.filter(v => v && typeof v.t === 'string' && typeof v.u === 'string' && /^https:\/\//.test(v.u)).slice(0, 60).map(v => ({t: v.t.slice(0, 80), u: v.u.slice(0, 300), l: ['classe','ext','both'].includes(v.l) ? v.l : 'both'}));
    if (d.prog.design && typeof d.prog.design === 'object'){ const g = d.prog.design; s.prog.design = {theme: ['cc2s','ocean','foret','soleil','framboise','ardoise'].includes(g.theme) ? g.theme : 'cc2s', nom: String(g.nom || '').slice(0, 50), sous: String(g.sous || '').slice(0, 70), logo: typeof g.logo === 'string' && g.logo.length < 400000 && /^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(g.logo) ? g.logo : ''}; }
    if (d.prog.modules && typeof d.prog.modules === 'object'){ s.prog.modules = {}; ['sed','apqs','prev','defi','inter'].forEach(k => { if (d.prog.modules[k] === false) s.prog.modules[k] = false; }); }
    if (d.prog.lad && typeof d.prog.lad === 'object'){ const L = d.prog.lad, o = {seq: Math.max(0, Math.min(1000000, parseInt(L.seq) || 0)), s: {}, read: Array.isArray(L.read) ? L.read.filter(Number.isInteger).slice(-3000) : []};
      for (const [k, m] of Object.entries(L.s || {}).slice(-3000)){ if (!/^\d{1,7}$/.test(k) || !m || typeof m !== 'object') continue; const x = {k: m.k === 'p' ? 'p' : 'q', at: String(m.at || '').slice(0, 10), d: /^\d{4}-\d{2}-\d{2}$/.test(m.d) ? m.d : ''};
        x.k = ['q','p','r','m'].includes(m.k) ? m.k : 'q';
        if (x.k === 'q'){ x.q = String(m.q || '').slice(0, 12); x.g = String(m.g || '').slice(0, 40); x.n = parseInt(m.n) || 0; }
        else if (x.k === 'r'){ x.quiz = String(m.quiz || '').slice(0, 30); x.g = String(m.g || '').slice(0, 40); x.n = parseInt(m.n) || 0; }
        else if (x.k === 'm'){ x.test = String(m.test || '').slice(0, 30); x.g = String(m.g || '').slice(0, 40); x.n0 = parseInt(m.n0) || 1; x.c = Math.min(20, parseInt(m.c) || 0); }
        else { x.t = String(m.t || '').slice(0, 40); x.p = Array.isArray(m.p) ? m.p.map(String).slice(0, 20) : []; } o.s[k] = x; }
      s.prog.lad = o; }
    if (Array.isArray(d.prog.tests)) s.prog.tests = d.prog.tests.filter(r => r && typeof r.q === 'string' && Array.isArray(r.a)).slice(-20000).map(r => ({sid: Number.isInteger(r.sid) ? r.sid : undefined, q: r.q.slice(0, 12), g: String(r.g || '').slice(0, 40), n: parseInt(r.n) || 0, d: /^\d{4}-\d{2}-\d{2}$/.test(r.d) ? r.d : '', a: r.a.slice(0, 20).map(v => Number.isInteger(v) && v >= 0 && v < 6 ? v : null), src: ['lad','main'].includes(r.src) ? r.src : 'main'}));
    if (Array.isArray(d.prog.quizres)) s.prog.quizres = d.prog.quizres.filter(r => r && typeof r.quiz === 'string' && Array.isArray(r.a)).slice(-20000).map(r => ({sid: Number.isInteger(r.sid) ? r.sid : undefined, quiz: r.quiz.slice(0, 30), g: String(r.g || '').slice(0, 40), n: parseInt(r.n) || 0, d: /^\d{4}-\d{2}-\d{2}$/.test(r.d) ? r.d : '', a: r.a.slice(0, 20).map(v => Number.isInteger(v) && v >= 0 && v < 4 ? v : null), score: Math.max(0, parseInt(r.score) || 0)}));
    if (Array.isArray(d.prog.mesures)) s.prog.mesures = d.prog.mesures.filter(r => r && typeof r.test === 'string' && Array.isArray(r.vals)).slice(-5000).map(r => ({sid: Number.isInteger(r.sid) ? r.sid : undefined, test: r.test.slice(0, 30), g: String(r.g || '').slice(0, 40), d: /^\d{4}-\d{2}-\d{2}$/.test(r.d) ? r.d : '', vals: r.vals.filter(v => typeof v === 'number' && isFinite(v) && v >= 0 && v < 100000).slice(0, 200)}));
    if (d.prog.cal && typeof d.prog.cal === 'object'){ const c = d.prog.cal; s.prog.cal = {debut: /^\d{4}-\d{2}-\d{2}$/.test(c.debut) ? c.debut : '', fin: /^\d{4}-\d{2}-\d{2}$/.test(c.fin) ? c.fin : '', jours: Array.isArray(c.jours) ? c.jours.slice(0, 7).map(x => x ? 1 : 0) : [1,1,1,1,1,0,0], defis: Array.isArray(c.defis) ? c.defis.map(String).slice(0, 20) : [], tid: String(c.tid || '').slice(0, 40)}; }
    if (d.prog.defis && typeof d.prog.defis === 'object'){ s.prog.defis = {}; for (const [k, v] of Object.entries(d.prog.defis).slice(0, 50)) if (v && /^[0-9a-f-]{36}$/i.test(String(v.token)) && /^[a-z0-9_-]{1,40}:[A-Za-z0-9_-]{1,64}$/.test(k)) s.prog.defis[k] = {token: v.token, teams: Array.isArray(v.teams) ? v.teams.map(String).slice(0, 50) : [], pseudo: !!v.pseudo, sent: Number.isFinite(v.sent) ? v.sent : 0, vals: v.vals && typeof v.vals === 'object' ? Object.fromEntries(Object.entries(v.vals).slice(0, 2000).filter(([, x]) => typeof x === 'number' && isFinite(x))) : {}}; }
    if (Array.isArray(d.prog.projets)) s.prog.projets = d.prog.projets.filter(p => p && typeof p.titre === 'string').slice(-30).map(p => ({titre: p.titre.slice(0, 90), classes: String(p.classes || '').slice(0, 80), periode: String(p.periode || '').slice(0, 60), dom: ['eps','sante','inter','challenge','ap'].includes(p.dom) ? p.dom : 'eps', obj: Array.isArray(p.obj) ? p.obj.filter(Number.isInteger).slice(0, 10) : [], seances: Math.max(1, Math.min(30, parseInt(p.seances) || 8)), part: String(p.part || '').slice(0, 120), eval: String(p.eval || '').slice(0, 200)}));
    if (d.prog.logins && typeof d.prog.logins === 'object'){ s.prog.logins = {}; for (const [k, l] of Object.entries(d.prog.logins)) if (l && typeof l.u === 'string' && typeof l.h === 'string' && s.players.some(p => p.id === k)) s.prog.logins[k] = {u: l.u.slice(0, 40), s: String(l.s || '').slice(0, 20), h: l.h.slice(0, 64), k: l.k === 'parent' ? 'parent' : 'eleve', d: l.d ? 1 : 0}; }
  }
  const hasP = id => s.players.some(p => p.id === id);
  if (d.profiles && typeof d.profiles === 'object') for (const [k, v] of Object.entries(d.profiles)) if (hasP(k) && v && typeof v === 'object') s.profiles[k] = {av: cleanAvatar(v.av), st: STATUTS.includes(v.st) ? v.st : '', fr: Array.isArray(v.fr) ? [...new Set(v.fr.filter(x => typeof x === 'string' && x !== k && hasP(x)))].slice(0, 50) : []};
  if (Array.isArray(d.medals)) s.medals = d.medals.filter(m => m && MEDALS[m.k] && hasP(m.pid)).map(m => ({id: String(m.id || uid('m')), pid: m.pid, k: m.k, label: String(m.label || '').slice(0, 80), ch: String(m.ch || '').slice(0, 80), date: String(m.date || '').slice(0, 10)}));
  return s;
}

/* ---------- Enregistrement ---------- */
function setStatus(txt, cls){ const el = $('#status'); el.textContent = txt; el.className = 'status ' + (cls||''); }
function touch(){ dirty = true; queueSave(); }
function queueSave(){ clearTimeout(saveTimer); setStatus('Enregistrement…','busy'); saveTimer = setTimeout(flush, 500); }
async function flush(){
  if (saving){ queueSave(); return; }
  saveTimer = 0;
  if (storage === 'local'){
    try { localStorage.setItem(LKEY, JSON.stringify(state)); dirty = false; setStatus('Enregistré sur ce PC', 'ok'); }
    catch(e){ setStatus('Espace du navigateur plein : exporte une sauvegarde', 'err'); }
    if (isLocal && !state.players.some(p => 'eleve:' + p.id === localView) && !state.teams.some(t => 'ref:' + t.id === localView) && !['admin','lecteur'].includes(localView)) localView = 'admin';
    return;
  }
  if (role !== 'admin' || !sb || mode !== 'staff'){ dirty = false; if (!stepQ.size) setStatus('Enregistré', 'ok'); return; }
  saving = true;
  const snap = JSON.stringify(dataOf(state));
  let failed = false;
  try {
    const r = await sb.from('app_state').upsert({id: 'main', data: JSON.parse(snap), updated_at: new Date().toISOString()});
    if (r.error) throw r.error;
    if (pendingReplace){ const r2 = await sb.rpc('replace_all_steps', {p_steps: state.steps}); if (r2.error) throw r2.error; pendingReplace = false; }
    if (pendingPins){ const list = Object.entries(state.pins || {}); if (list.length){ const r3 = await sb.from('pins').upsert(list.map(([player_id, pin]) => ({player_id, pin})), {onConflict: 'player_id'}); if (r3.error) throw r3.error; } pendingPins = false; }
    if (JSON.stringify(dataOf(state)) === snap) dirty = false;
    setStatus('Enregistré', 'ok');
  } catch(e){ failed = true; setStatus('Échec de l’enregistrement : nouvel essai…', 'err'); try { console.error(e); } catch(_){} }
  saving = false;
  if (dirty && !saveTimer) saveTimer = setTimeout(flush, failed ? 5000 : 500);
}
function isTyping(){
  const a = document.activeElement;
  return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $('#view').contains(a);
}
function applyRemote(data){
  if (dirty || saving) return;
  const next = normalize(Object.assign({}, JSON.parse(JSON.stringify(data || {})), {steps: state.steps, pins: state.pins, profiles: state.profiles}));
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  if (isTyping() || playing){ pendingRemote = next; return; }
  state = next; render();
}
document.addEventListener('focusout', () => setTimeout(() => {
  if (pendingRemote && !isTyping() && !playing && !dirty){ state = pendingRemote; pendingRemote = null; render(); }
}, 80));

/* ---------- Calculs ---------- */
const inRange = d => (!ui.period.from || d >= ui.period.from) && (!ui.period.to || d <= ui.period.to);
function playerTotals(){
  return state.players.map(p => {
    let total = 0, days = 0;
    for (const [d, v] of Object.entries(state.steps[p.id] || {})) if (inRange(d)){ total += v; days++; }
    return {p, total, days};
  });
}
function teamTotals(){
  const pt = playerTotals();
  return state.teams.map(t => {
    const m = pt.filter(x => inTeam(x.p, t.id));
    const total = m.reduce((a,x)=>a+x.total, 0);
    return {t, total, n:m.length, avg: m.length ? total/m.length : 0, coef: m.length ? total / m.length * (state.maxPlayers || 5) : 0};
  });
}
const teamOf = id => state.teams.find(t => t.id === id);
/* Challenges : un challenge regroupe plusieurs équipes ; un joueur peut être dans plusieurs équipes */
const multiCh = () => (state.challenges || []).length > 1;
const chOf = id => (state.challenges || []).find(c => c.id === id);
const chId = () => ui.ch === 'all' ? 'all' : (chOf(ui.ch) ? ui.ch : (((state.challenges || [])[0] || {}).id || 'all'));
const inTeam = (p, tid) => (p.teamIds || []).includes(tid);
const pTeamsOf = p => (p.teamIds || []).map(teamOf).filter(Boolean);
const primaryTeam = p => pTeamsOf(p)[0] || null;
function chIdsOf(t){ return (Array.isArray(t.challengeIds) ? t.challengeIds : [t.challengeId]).filter(Boolean); }
function inChal(t, c){ return chIdsOf(t).includes(c); }
function moveTeam(tid, from, to, copy){
  const t = teamOf(tid); if (!t) return;
  let ids = chIdsOf(t).slice();
  if (to){ if (!copy && from) ids = ids.filter(x => x !== from); if (!ids.includes(to)) ids.push(to); }
  else if (from && ids.length > 1) ids = ids.filter(x => x !== from);
  ids = state.challenges.filter(c => ids.includes(c.id)).map(c => c.id);
  if (!ids.length) return;
  t.challengeIds = ids; t.challengeId = ids[0];
}
const teamsInCh = () => { const c = chId(); return c === 'all' ? state.teams : state.teams.filter(t => inChal(t, c)); };
const scopeTeamsOf = p => { const c = chId(); return c === 'all' ? pTeamsOf(p) : pTeamsOf(p).filter(t => inChal(t, c)); };
const teamIn = p => scopeTeamsOf(p)[0] || primaryTeam(p);
const newTeamCh = () => { const c = chId(); return c === 'all' ? ((state.challenges[0] || {}).id || '') : c; };
const newTeamChs = () => { const c = newTeamCh(); return c ? [c] : []; };
const teamPill = id => { const t = teamOf(id); return t ? `<span class="pill" style="--c:${t.color}"><span class="dot" style="--c:${t.color}"></span>${esc(t.name)}</span>` : `<span class="pill none">Sans équipe</span>`; };
const byName = (a,b) => a.localeCompare(b, 'fr');
const valHdr = () => ui.pod.scope === 'teams' && ui.basis === 'coef' ? 'Total compensé' : ui.pod.scope === 'teams' && ui.basis === 'avg' ? (isM() ? 'Mètres' : 'Pas') + ' / joueur' : (isM() ? 'Mètres' : 'Pas');
const basisKey = () => ui.basis === 'avg' ? 'avg' : ui.basis === 'total' ? 'total' : 'coef';
const basisLabel = () => ui.basis === 'avg' ? 'moyenne par joueur' : ui.basis === 'total' ? (isM() ? 'total réel en mètres' : 'total réel des pas') : `total final compensé (total ÷ joueurs × ${state.maxPlayers || 5})`;
function rankedTeams(){
  const key = basisKey();
  const c = chId();
  return teamTotals().filter(x => x.n > 0 && (c === 'all' || inChal(x.t, c))).sort((a,b) => b[key]-a[key] || byName(a.t.name,b.t.name));
}
function rankedPlayers(teamFilter){
  let pt = playerTotals();
  if (teamFilter === 'none') pt = pt.filter(x => !pTeamsOf(x.p).length);
  else if (teamFilter && teamFilter !== 'all') pt = pt.filter(x => inTeam(x.p, teamFilter));
  else if (chId() !== 'all') pt = pt.filter(x => scopeTeamsOf(x.p).length);
  return pt.sort((a,b) => b.total-a.total || byName(a.p.name,b.p.name));
}
function setSteps(pid, date, val){
  if (!canWrite || (scoped() && !allowedPlayer(state.players.find(x => x.id === pid)))) return;
  const cur = state.steps[pid] || {};
  if (val == null) delete cur[date]; else cur[date] = val;
  if (Object.keys(cur).length) state.steps[pid] = cur; else delete state.steps[pid];
  queueStep(pid, date, val);
}

/* ---------- Rendu général ---------- */
const TABS = [
  ['equipes','Joueurs et équipes','Équipes'],
  ['pas','Saisie des pas','Pas'],
  ['classement','Classement','Classement'],
  ['podium','Podium animé','Podium'],
  ['sauv','Sauvegardes','Copies'],
  ['params','Paramètres application','Réglages']
];
function render(){
  run++; playing = false; expRun++;
  canWrite = baseWrite && ['admin','referent','eleve'].includes(role) && (mode === 'staff' || mode === 'student');
  const tabs = tabsFor();
  if (ui.tab === 'equipes') ui.tab = 'u-players';
  if (loaded && tabs.length && !tabs.some(x => x[0] === ui.tab)) ui.tab = tabs.some(x => x[0] === 'accueil') ? 'accueil' : tabs[0][0];
  renderUserbar();
  renderNav(tabs);
  $('#banner').innerHTML = !loaded || (mode !== 'staff' && mode !== 'student') ? '' : roleBanner() || (!canWrite
    ? `<div class="banner"><span>Lecture seule : tu peux consulter les classements et lancer le podium.</span></div>`
    : (state.example ? `<div class="banner"><span>Ces joueurs et ces pas sont des <strong>données d’exemple</strong>. Efface-les pour démarrer ton propre challenge.</span><button class="btn danger sm ${armed==='wipe-banner'?'armed':''}" data-act="wipe" data-key="wipe-banner">${armed==='wipe-banner'?'Confirmer l’effacement':'Tout effacer'}</button></div>` : ''));
  const v = $('#view');
  v.className = canWrite ? '' : 'ro';
  const av = loaded ? authView() : '';
  v.innerHTML = !loaded ? `<div class="empty"><strong>Chargement des données…</strong></div>` :
    av ? av :
    KIT_VIEWS[ui.tab] ? KIT_VIEWS[ui.tab]() : ui.tab === 'confid' ? viewConfid() : ui.tab === 'rgpd' ? viewRGPD() : ui.tab === 'ia' ? viewIAAdmin() : ui.tab === 'tiers' ? viewTiers() : ui.tab === 'securite' ? viewSecu() : ui.tab === 'sante' ? viewSante() : ui.tab === 'routines' ? viewRoutines() : ui.tab === 'apq' ? viewApq() : ui.tab === 'srav' ? viewSRAV() : ui.tab === 'cycles' ? viewCycles() : ui.tab === 'apq-videos' ? apqVideosView() : ui.tab === 'apq-maths' ? viewAD('maths') : ui.tab === 'apq-ang' ? viewAD('ang') : ui.tab === 'r-boutons' ? viewQuickSettings() : ui.tab === 'accueil' ? viewLauncher() : ui.tab === 'tableau' ? viewHome() : ui.tab === 'historique' ? viewHist() : ui.tab === 'profil' ? viewProfile() : ui.tab === 'medailles' ? viewMedals() : ui.tab === 'classement' ? viewRankX() :
    ui.tab === 'moi' ? viewMe() : ui.tab === 'comptes' ? viewAccounts() :
    /^i-/.test(ui.tab) ? viewEx(ui.tab.slice(2)) : ui.tab === 'programmes' ? viewProg() : ui.tab === 'seances' ? viewSeances() : SETUP_PAGES[ui.tab] ? viewSetupPage(SETUP_PAGES[ui.tab]) :
    ui.tab === 'equipes' ? viewSetup() :
    ui.tab === 'pas' ? viewEntry() :
    ui.tab === 'classement' ? viewRank() : ui.tab === 'sauv' ? viewBackup() : ui.tab === 'params' ? viewParams() : viewPodium();
  if (loaded && !av){ const st = pageStrip(); if (st) v.insertAdjacentHTML('afterbegin', st); }
  if (loaded && !av && ui.tab === 'pas'){ applyEntryFilter(); if (ui.entry.mode === 'week' && canWrite) refreshWeek(); }
  if (loaded && !av && ui.tab === 'moi' && studentPid()) refreshWeek();
  setTitle(av ? [] : tabs); decorateUserbar(); renderRail(); maybeOnboard(); renderModal(); animateRace();
}
function go(tab){
  ui.tab = tab; ui.sel = null; ui.selT = null;
  try { history.replaceState(null, '', '#' + tab); } catch(e){}
  render(); window.scrollTo({top:0});
}
function delBtn(kind, id){
  const key = kind + id;
  return `<button class="btn danger sm ${armed===key?'armed':''} needs-write" data-act="del" data-kind="${kind}" data-id="${id}" aria-label="Supprimer">${armed===key?'Confirmer':'Supprimer'}</button>`;
}
function arm(key){
  armed = key;
  setTimeout(() => { if (armed === key){ armed = null; if (!isTyping()) render(); } }, 4000);
}

/* ---------- Écran 1 : joueurs et équipes ---------- */
function teamOptions(sel){
  const opt = t => `<option value="${t.id}" ${t.id===sel?'selected':''}>${esc(t.name)}</option>`;
  if (!multiCh()) return `<option value="">Sans équipe</option>` + state.teams.map(opt).join('');
  return `<option value="">Sans équipe</option>` + state.challenges.map(c => { const ts = state.teams.filter(t => inChal(t, c.id)); return ts.length ? `<optgroup label="${esc(c.name)}">${ts.map(opt).join('')}</optgroup>` : ''; }).join('');
}
function challengeBar(){
  if (!(state.challenges || []).length) return '';
  const cur = chId();
  return `<div class="chpick"><span class="muted" style="font-weight:700">Challenge</span><div class="seg chbar" role="group" aria-label="Challenge affiché">${multiCh() ? `<button data-act="ch-tab" data-id="all" aria-pressed="${cur === 'all'}">Tous</button>` : ''}${state.challenges.map(c => `<button data-act="ch-tab" data-id="${c.id}" aria-pressed="${cur === c.id}">${esc(c.name)}</button>`).join('')}</div></div>`;
}
const curListName = () => { const l = ui.setup.list; return (l && l !== '__none') ? l : ''; };
function movePlayer(pid, from, to, copy){
  const p = state.players.find(x => x.id === pid); if (!p) return;
  const ids = new Set(p.teamIds || []);
  if (to){ if (!copy && from) ids.delete(from); ids.add(to); } else if (from) ids.delete(from);
  p.teamIds = state.teams.filter(t => ids.has(t.id)).map(t => t.id);
}
function setupSubBar(){
  const sub = ui.setup.sub;
  const items = [['players','Joueurs',state.players.length],['teams','Équipes',state.teams.length],['challenges','Challenges',state.challenges.length],['compose','Composer les équipes'],['composech','Composer les challenges']];
  return `<div class="seg subtabs" role="tablist" aria-label="Joueurs, équipes et challenges">${items.map(([k, l, n]) => `<button role="tab" data-act="setup-sub" data-sub="${k}" aria-pressed="${sub === k}" aria-selected="${sub === k}">${l}${n != null ? ` <small>${n}</small>` : ''}</button>`).join('')}</div>`;
}
const listsOf = () => [...new Set(state.players.map(p => p.list).filter(Boolean))].sort(byName);
function listBarFor(base, withDrop){
  const w = canWrite, allLists = listsOf(); if (!allLists.length) return { bar: '', cur: '', filter: () => true };
  const lf = ui.setup.list, cur = (lf === '' || lf === '__none' || allLists.includes(lf)) ? lf : '';
  const cnt = l => base.filter(p => l === '__none' ? !p.list : p.list === l).length;
  const dr = (l) => withDrop && w ? `data-drop="list" data-lv="${esc(l === '__none' ? '' : l)}"` : '';
  const bar = `<div class="lchips" role="group" aria-label="Filtrer par groupe-source"><button class="lchip ${cur === '' ? 'on' : ''}" data-act="list-pick" data-l="">Toutes <small>${base.length}</small></button>${allLists.map(l => `<button class="lchip ${cur === l ? 'on' : ''}" data-act="list-pick" data-l="${esc(l)}" ${dr(l)}>${esc(l)} <small>${cnt(l)}</small></button>`).join('')}<button class="lchip ${cur === '__none' ? 'on' : ''}" data-act="list-pick" data-l="__none" ${dr('__none')}>Sans groupe-source <small>${cnt('__none')}</small></button></div>`;
  return { bar, cur, filter: p => cur === '' ? true : cur === '__none' ? !p.list : p.list === cur };
}
const logoCtl = (t, w) => (t.logo || w) ? `<span class="lgwrap"><label class="tlogo sm ${t.logo ? 'has' : ''}" title="${t.logo ? 'Changer le logo' : 'Ajouter un logo'}">${t.logo ? `<img src="${t.logo}" alt="Logo de ${esc(t.name)}">` : '<span aria-hidden="true">+</span><span class="sr">Ajouter un logo pour ' + esc(t.name) + '</span>'}${w ? `<input type="file" accept="image/*" hidden data-logo="${t.id}">` : ''}</label>${t.logo && w ? `<button class="lgx" data-act="logo-del" data-id="${t.id}" aria-label="Retirer le logo de ${esc(t.name)}" title="Retirer le logo">×</button>` : ''}</span>` : '';

/* — Onglet Joueurs — */
function setupPlayers(){
  const w = canWrite, lb = listBarFor(state.players, false);
  const ps = state.players.slice().sort((a, b) => byName(a.name, b.name)).filter(lb.filter);
  const sp = ui.setup.selp = Object.fromEntries(Object.keys(ui.setup.selp || {}).filter(id => state.players.some(p => p.id === id)).map(id => [id, 1]));
  const nSel = Object.keys(sp).length, qn = norm(ui.setup.plq || '');
  const allSel = ps.length > 0 && ps.every(p => sp[p.id]);
  const groups = listsOf();
  const mgr = groups.length ? `<details class="bulk needs-write" id="gs-mgr" ${ui.setup.mgr ? 'open' : ''}><summary>Gérer les groupes-sources (${groups.length})</summary><div class="rows">${groups.map(g => { const n = state.players.filter(p => p.list === g).length; return `<div class="rrow grow"><input class="in" value="${esc(g)}" maxlength="40" data-chg="gs-rename" data-id="${esc(g)}" aria-label="Renommer le groupe-source ${esc(g)}"><span class="muted rt">${n} joueur(s)</span><button class="btn ghost sm" data-act="gs-clear" data-g="${esc(g)}" title="Les joueurs restent, sans groupe-source">Retirer le groupe</button><button class="btn danger sm ${armed === 'gs' + g ? 'armed' : ''}" data-act="gs-del" data-g="${esc(g)}">${armed === 'gs' + g ? 'Confirmer ?' : 'Supprimer ses joueurs'}</button></div>`; }).join('')}</div></details>` : '';
  const dl2 = `<datalist id="lists-dl">${listsOf().map(l => `<option value="${esc(l)}">`).join('')}</datalist>`;
  return `<section class="panel boardwrap"><h2 class="sh">Saisie des joueurs</h2>
    <div class="addgrid needs-write">
      <form class="addrow" data-form="player"><input class="in" id="new-player" placeholder="Nom du joueur" autocomplete="off" required><input class="in" id="new-player-list" list="lists-dl" placeholder="Groupe-source (facultatif)" maxlength="40" value="${esc(curListName())}" autocomplete="off"><button class="btn sm">Ajouter</button></form>
      <details class="bulk"><summary>Ajouter une liste de noms</summary><form data-form="bulk"><input class="in" id="bulk-list" list="lists-dl" placeholder="Groupe-source : choisir un existant ou en saisir un nouveau" maxlength="40" value="${esc(curListName())}" autocomplete="off"><textarea class="in" id="bulk-names" rows="4" placeholder="Un nom par ligne, ou collé depuis un tableur" required></textarea><button class="btn sm">Ajouter la liste</button></form></details>
      ${mgr}
    </div>
    ${lb.bar}
    <input class="in pl-search" type="search" id="pl-q" data-input="pl-q" value="${esc(ui.setup.plq || '')}" placeholder="Chercher un joueur" aria-label="Chercher un joueur" autocomplete="off">
    ${w && ps.length ? `<div class="selrow"><label class="chk"><input type="checkbox" data-chg="pl-selall" ${allSel ? 'checked' : ''}> Tout sélectionner (${ps.length})</label>${nSel ? `<button class="btn danger sm ${armed === 'selpl' ? 'armed' : ''}" data-act="sel-del">${armed === 'selpl' ? 'Confirmer la suppression de ' + nSel + ' joueur(s) ?' : 'Supprimer la sélection (' + nSel + ')'}</button><button class="btn ghost sm" data-act="sel-none">Désélectionner</button>` : ''}</div>` : ''}
    <div class="rows" id="pl-rows">${ps.map(p => `<div class="rrow prow" data-name="${esc(norm(p.name))}" ${qn && !norm(p.name).includes(qn) ? 'hidden' : ''}>${w ? `<input type="checkbox" class="rsel" data-chg="pl-sel" data-id="${p.id}" ${sp[p.id] ? 'checked' : ''} aria-label="Sélectionner ${esc(p.name)}">` : ''}<span class="bibn" title="Dossard">${p.bib}</span>
      <input class="in" value="${esc(p.name)}" data-chg="player-name" data-id="${p.id}" aria-label="Nom du joueur" ${w ? '' : 'readonly'}>
      <input class="in" list="lists-dl" value="${esc(p.list || '')}" placeholder="Groupe-source" maxlength="40" data-chg="player-list" data-id="${p.id}" aria-label="Groupe-source de ${esc(p.name)}" ${w ? '' : 'readonly'}>
      <span class="muted rt">${pTeamsOf(p).map(t => esc(t.name)).join(', ') || 'Sans équipe'}</span>${delBtn('player', p.id)}</div>`).join('') || '<div class="empty"><strong>Aucun joueur</strong>Ajoute un joueur ci-dessus.</div>'}</div>${dl2}</section>
    <div class="zone needs-write"><span class="muted">Efface les joueurs, les équipes et toutes les valeurs saisies.</span>
      <button class="btn danger sm ${armed==='wipe-zone'?'armed':''}" data-act="wipe" data-key="wipe-zone">${armed==='wipe-zone'?'Confirmer l’effacement':'Tout effacer'}</button></div>`;
}

/* — Onglet Équipes — */
function setupTeams(){
  const w = canWrite;
  const chSel = (sel, attrs) => `<select class="in" ${attrs}>${state.challenges.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
  return `<section class="panel boardwrap"><h2 class="sh">Saisie des équipes</h2>
    <form class="addrow needs-write" data-form="team"><input class="in" id="new-team" placeholder="Nom de l’équipe" autocomplete="off" required>
      <button class="btn sm">Ajouter</button></form>
    <div class="rows">${state.teams.map(t => `<div class="rrow trow" style="--c:${t.color}">
      <button class="swatch sm" style="--c:${t.color}" data-act="color" data-id="${t.id}" aria-label="Changer la couleur de ${esc(t.name)}" ${w ? '' : 'disabled'}></button>
      ${logoCtl(t, w)}
      <input class="in tname" id="tn-${t.id}" value="${esc(t.name)}" data-chg="team-name" data-id="${t.id}" aria-label="Nom de l’équipe" ${w ? '' : 'readonly'}>
      <span class="muted rt">${state.players.filter(p => inTeam(p, t.id)).length} joueur(s)</span>${delBtn('team', t.id)}</div>`).join('') || '<div class="empty"><strong>Aucune équipe</strong>Ajoute une équipe ci-dessus.</div>'}</div></section>`;
}

/* — Onglet Challenges — */
function setupChallenges(){
  const w = canWrite;
  return `<section class="panel boardwrap"><h2 class="sh">Saisie des challenges</h2>
    <p class="muted" style="margin:0 0 12px">Un challenge regroupe plusieurs équipes. Les classements et les animations se font challenge par challenge.</p>
    <form class="addrow needs-write" data-form="challenge"><input class="in" id="new-ch" placeholder="Nom du challenge" autocomplete="off" required><button class="btn sm">Ajouter</button></form>
    <div class="rows">${state.challenges.length ? '' : '<div class="empty"><strong>Aucun challenge</strong>Les équipes comptent ensemble. Crée un challenge pour les répartir en plusieurs compétitions.</div>'}${state.challenges.map(c => `<div class="rrow crow">
      <input class="in" value="${esc(c.name)}" data-chg="ch-name" data-id="${c.id}" aria-label="Nom du challenge" ${w ? '' : 'readonly'}>
      <span class="muted rt">${state.teams.filter(t => inChal(t, c.id)).length} équipe(s)</span>${delBtn('challenge', c.id)}</div>`).join('')}</div></section>`;
}

/* — Onglet Composer les équipes — */
function setupCompose(){
  const w = canWrite, teams = state.teams;
  const inCh = p => teams.some(t => inTeam(p, t.id));
  const sel = ui.sel && state.players.find(p => p.id === ui.sel.pid) ? ui.sel : null;
  const chip = (p, from) => {
    const n = (p.teamIds || []).length, on = sel && sel.pid === p.id && sel.from === from, placed = from === '' && inCh(p);
    return `<button class="pchip ${on ? 'on' : ''} ${placed ? 'placed' : ''}" ${w ? 'draggable="true"' : ''} data-drag="player" data-id="${p.id}" data-from="${from}" data-act="pick-player" data-name="${esc(norm(p.name))}" title="${esc(p.name)}${p.list ? ' · groupe-source ' + esc(p.list) : ''}${n ? ' · ' + esc(pTeamsOf(p).map(t => t.name).join(', ')) : ''}"><span class="bibn">${p.bib}</span><span class="pn">${esc(p.name)}</span>${n > 1 ? `<span class="pmulti" title="Dans ${n} équipes">${n}</span>` : ''}</button>`;
  };
  const col = t => {
    const ps = state.players.filter(p => inTeam(p, t.id)).sort((a, b) => byName(a.name, b.name));
    return `<section class="tcol" style="--c:${t.color}" data-drop="team" data-id="${t.id}" data-tid="${t.id}" data-act="col-drop">
      <header><span class="swatch sm static" style="--c:${t.color}"></span>${t.logo ? `<img class="tlogo-s" src="${t.logo}" width="22" height="22" alt="">` : ''}<strong class="tn2">${esc(t.name)}</strong><span class="cnt" title="Joueurs">${ps.length}</span></header>
      <div class="tbody">${ps.map(p => chip(p, t.id)).join('') || '<span class="tempty">Dépose des joueurs ici</span>'}</div></section>`;
  };
  const lb = listBarFor(state.players, true);
  const hide = ui.setup.hidePlaced !== false;
  const base = state.players.slice().sort((a, b) => byName(a.name, b.name)).filter(lb.filter);
  const pool = base.filter(p => !(hide && inCh(p)));
  const nPlaced = base.filter(inCh).length;
  const poolCol = `<section class="tcol pool" data-drop="pool" data-tid="" data-act="col-drop">
    <header><strong>Joueurs</strong><span class="cnt" title="Joueurs affichés">${pool.length}</span></header>
    ${lb.bar ? '<div class="muted fl">Groupe-source</div>' + lb.bar : ''}
    <input class="in" type="search" id="pool-q" data-input="pool-q" placeholder="Chercher un joueur" aria-label="Chercher un joueur" autocomplete="off">
    <label class="chk"><input type="checkbox" data-chg="hide-placed" ${hide ? 'checked' : ''}> Masquer ceux déjà placés${nPlaced ? ` (${nPlaced})` : ''}</label>
    <div class="tbody" id="pool-body">${pool.map(p => chip(p, '')).join('') || `<span class="tempty">${state.players.length ? (hide ? 'Tout le monde est placé' : 'Aucun joueur dans ce groupe-source') : 'Ajoute d’abord des élèves (Création challenge › Élèves)'}</span>`}</div></section>`;
  const sp = sel ? state.players.find(x => x.id === sel.pid) : null;
  const selBar = sp ? `<div class="selbar" role="status"><span><strong>${esc(sp.name)}</strong> : touche une équipe pour le placer</span>
      <span class="seg" role="group" aria-label="Action"><button data-act="sel-mode" data-m="move" aria-pressed="${!sel.copy}">Déplacer</button><button data-act="sel-mode" data-m="copy" aria-pressed="${!!sel.copy}">Ajouter aussi</button></span>
      <button class="btn ghost sm" data-act="sel-cancel">Fermer</button></div>`
    : `<p class="muted hint">Glisse un joueur de la liste de gauche sur une équipe. Pour le retirer d’une équipe, glisse-le vers la liste. Avec Alt ou Ctrl enfoncé depuis une équipe, il est ajouté à l’autre sans quitter la première. Sur téléphone : touche le joueur, puis l’équipe.</p>`;
  return `<section class="panel boardwrap"><h2 class="sh">Composer les équipes</h2>
      ${teams.length ? selBar : ''}
      ${teams.length ? `<div class="board two">${poolCol}<div class="tcols">${teams.map(col).join('')}</div></div>` : `<div class="empty"><strong>Aucune équipe</strong>Crée d’abord des équipes dans l’onglet « Équipes ».</div>`}</section>`;
}

/* — Onglet Composer les challenges — */
function setupComposeCh(){
  const w = canWrite, selT = ui.selT && teamOf(ui.selT.id) ? ui.selT : null;
  const chipT = (t, from) => `<button class="pchip tchip ${selT && selT.id === t.id && selT.from === from ? 'on' : ''}" style="--c:${t.color}" ${w ? 'draggable="true"' : ''} data-drag="team" data-id="${t.id}" data-from="${from}" data-act="pick-team"><span class="dot" style="background:${t.color}"></span>${t.logo ? `<img class="tlogo-s" src="${t.logo}" width="18" height="18" alt="">` : ''}<span class="pn">${esc(t.name)}</span></button>`;
  const left = `<section class="tcol pool" data-drop="chpool" data-act="ch-col" data-cid=""><header><strong>Équipes</strong><span class="cnt">${state.teams.length}</span></header>
    <div class="tbody tall">${state.teams.map(t => `<div class="trl">${chipT(t, '')}<small class="muted">${esc(chIdsOf(t).map(k => (chOf(k) || {}).name).filter(Boolean).join(' · '))}</small></div>`).join('') || '<span class="tempty">Crée d’abord des équipes (onglet Équipes)</span>'}</div></section>`;
  const cols = state.challenges.map(c => {
    const ts = state.teams.filter(t => inChal(t, c.id));
    return `<section class="tcol chcol" data-drop="ch" data-id="${c.id}" data-act="ch-col" data-cid="${c.id}"><header><strong class="tn2">${esc(c.name)}</strong><span class="cnt">${ts.length}</span></header>
      <div class="tbody">${ts.map(t => chipT(t, c.id)).join('') || '<span class="tempty">Dépose des équipes ici</span>'}</div></section>`;
  }).join('');
  const st = selT ? teamOf(selT.id) : null;
  const bar = st ? `<div class="selbar" role="status"><span><strong>${esc(st.name)}</strong> : touche un challenge pour y placer l’équipe</span>
      <span class="seg" role="group" aria-label="Action"><button data-act="selt-mode" data-m="move" aria-pressed="${!selT.copy}">Déplacer</button><button data-act="selt-mode" data-m="copy" aria-pressed="${!!selT.copy}">Ajouter aussi</button></span><button class="btn ghost sm" data-act="sel-cancel">Fermer</button></div>`
    : `<p class="muted hint">Une équipe peut participer à plusieurs challenges. Glisse-la de la liste de gauche sur un challenge pour l’y ajouter. D’un challenge à un autre, elle est déplacée ; avec Alt ou Ctrl enfoncé, elle reste dans les deux. Pour la retirer d’un challenge, glisse-la vers la liste. Sur téléphone : touche l’équipe, puis le challenge.</p>`;
  return `<section class="panel boardwrap"><h2 class="sh">Composer les challenges</h2>${bar}
    ${state.challenges.length ? `<div class="board two">${left}<div class="tcols">${cols}</div></div>` : '<div class="empty"><strong>Aucun challenge</strong>Crée d’abord un challenge dans l’onglet « Challenges ».</div>'}</section>`;
}

function viewSetup(){
  const sub = ui.setup.sub || 'players';
  const body = sub === 'teams' ? setupTeams() : sub === 'challenges' ? setupChallenges() : sub === 'compose' ? setupCompose() : sub === 'composech' ? setupComposeCh() : setupPlayers();
  return `${ui.setup.msg ? `<div class="svmsg err" role="status" style="margin-bottom:14px">${esc(ui.setup.msg)}</div>` : ''}${setupSubBar()}${body}`;
}

/* ---------- Logos d'équipe et prénoms ---------- */
const firstName = full => {
  const w = String(full ?? '').trim().split(/\s+/).filter(Boolean); if (!w.length) return '';
  if (w.length > 1 && w[0].length > 1 && w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase() && w[1] !== w[1].toUpperCase()) return w[1];   // « DUPONT Marie »
  return w[0];
};
const logoImg = (t, size) => t && t.logo ? `<img class="tlogo-s" src="${t.logo}" width="${size}" height="${size}" alt="">` : '';
function makeLogo(file){
  return new Promise((res, rej) => {
    if (!/^image\//.test(file.type || '')) return rej(new Error('Ce fichier n’est pas une image.'));
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      try {
        const iw = im.naturalWidth || im.width || 150, ih = im.naturalHeight || im.height || 150;
        for (const size of [160, 120, 88, 64]){
          const cv = document.createElement('canvas'); cv.width = cv.height = size; const c = cv.getContext('2d');
          const k = Math.min(size / iw, size / ih), w = iw * k, h = ih * k; c.drawImage(im, (size - w) / 2, (size - h) / 2, w, h);
          let out = cv.toDataURL('image/webp', .85); if (!/^data:image\/webp/.test(out)) out = cv.toDataURL('image/png');
          if (out.length < 22000){ URL.revokeObjectURL(url); return res(out); }
        }
        URL.revokeObjectURL(url); rej(new Error('Image trop complexe : choisis un logo plus simple.'));
      } catch(e){ rej(e); }
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Image illisible (PNG, JPG, SVG ou WebP).')); };
    im.src = url;
  });
}
async function setTeamLogo(tid, file){
  const tm = teamOf(tid); if (!tm || !canWrite) return;
  ui.setup.msg = '';
  try {
    const url = await makeLogo(file), prev = tm.logo;
    tm.logo = url;
    if (JSON.stringify(state).length > 235000){ if (prev) tm.logo = prev; else delete tm.logo; throw new Error('Trop de données pour être enregistrées : retire un logo ou choisis une image plus simple.'); }
    touch();
  } catch(e){ ui.setup.msg = (e && e.message) || 'Logo impossible.'; }
  render();
}

/* ---------- Écran 5 : versions et sauvegardes ---------- */
const VKEY = 'oiscl-versions-v1', BKEY = 'oiscl-last-backup', MAXV = 100, APP_ID = 'oiscl-compteur-pas';
let versions = [], vcol = null;
ui.sv = {msg:'', err:false, withHist:true, imp:null, busy:false};
const stable = v => v && typeof v === 'object' ? (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}') : JSON.stringify(v);
const hashOf = o => { const s = stable(o); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return s.length + ':' + h; };
const fmtWhen = at => { try { return new Date(at).toLocaleString('fr-FR', {dateStyle:'medium', timeStyle:'short'}); } catch(e){ return String(at || ''); } };
function stateCounts(st){
  let days = 0, steps = 0; Object.values(st.steps || {}).forEach(o => Object.values(o || {}).forEach(v => { days++; steps += +v || 0; }));
  return {teams: (st.teams || []).length, players: (st.players || []).length, steps};
}
const countsText = c => `${c.teams} équipe${c.teams > 1 ? 's' : ''} · ${c.players} joueur${c.players > 1 ? 's' : ''} · ${fmt(c.steps)} ${uw()}`;
function sortVersions(){ versions.sort((a, b) => String(b.at).localeCompare(String(a.at))); }
function loadLocalVersions(){ try { const r = JSON.parse(localStorage.getItem(VKEY) || '[]'); if (Array.isArray(r)) versions = r; sortVersions(); } catch(e){ versions = []; } }
function persistLocalVersions(){ try { localStorage.setItem(VKEY, JSON.stringify(versions)); } catch(e){ throw new Error('Espace de stockage de l’appareil saturé : exporte une sauvegarde sur disque, puis supprime d’anciennes versions.'); } }
async function putVersion(v){
  if (JSON.stringify(v).length > 240000) throw new Error('Les données sont trop volumineuses pour être enregistrées comme version. Utilise l’export sur disque.');
  if (!versions.some(x => x.id === v.id) && versions.length >= MAXV) throw new Error(`Limite de ${MAXV} versions atteinte : supprime d’anciennes versions.`);
  if (vcol){ const { error } = await sb.from('versions').upsert({id: v.id, name: v.name, at: v.at, state: v.state}); if (error) throw new Error('Version non enregistrée : ' + error.message); }
  versions = versions.filter(x => x.id !== v.id); versions.push(v); sortVersions();
  if (!vcol) persistLocalVersions();
}
async function removeVersion(id){
  if (vcol){ const { error } = await sb.from('versions').delete().eq('id', id); if (error) throw new Error('Suppression impossible : ' + error.message); }
  versions = versions.filter(x => x.id !== id);
  if (!vcol) persistLocalVersions();
}
const newVersion = (name, st) => ({id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, at: new Date().toISOString(), state: stripPins(JSON.parse(JSON.stringify(st || state)))});
const defaultVersionName = () => 'Version du ' + new Date().toLocaleString('fr-FR', {day:'numeric', month:'long', hour:'2-digit', minute:'2-digit'});
function svMsg(msg, err){ ui.sv.msg = msg; ui.sv.err = !!err; }
function backupObject(withHist){
  const o = {app: APP_ID, format: 1, exportedAt: new Date().toISOString(), state: JSON.parse(JSON.stringify(state))};
  if (withHist) o.versions = versions.map(v => ({id: v.id, name: v.name, at: v.at, state: v.state}));
  return o;
}
async function saveToDisk(filename, text){
  const blob = new Blob([text], {type: 'application/json'});
  if (window.showSaveFilePicker){
    try {
      const h = await window.showSaveFilePicker({suggestedName: filename, types: [{description: 'Sauvegarde (JSON)', accept: {'application/json': ['.json']}}]});
      const w = await h.createWritable(); await w.write(blob); await w.close(); return 'picker';
    } catch(e){ if (e && e.name === 'AbortError') return 'cancel'; }
  }
  if (dl){
    try { await dl.save({filename, data: blob}); return 'dl'; } catch(e){ if (e && e.code === 'declined') return 'cancel'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000); return 'link';
}
const DISK_MSG = {
  picker: 'Sauvegarde enregistrée à l’emplacement choisi.',
  dl: 'Sauvegarde enregistrée à l’emplacement choisi dans la fenêtre d’enregistrement.',
  link: 'Fichier téléchargé : il est dans ton dossier de téléchargements. Copie-le ensuite sur ton disque externe.'
};
async function exportBackup(){
  const text = JSON.stringify(backupObject(ui.sv.withHist), null, 1);
  const how = await saveToDisk('sauvegarde-acp-' + todayISO() + '.json', text);
  if (how === 'cancel') return;
  try { localStorage.setItem(BKEY, JSON.stringify({at: new Date().toISOString(), h: hashNoPins(state)})); } catch(e){}
  svMsg(DISK_MSG[how]); render();
}
async function exportOneVersion(id){
  const v = versions.find(x => x.id === id); if (!v) return;
  const o = {app: APP_ID, format: 1, exportedAt: new Date().toISOString(), label: v.name, savedAt: v.at, state: v.state};
  const slug = norm(v.name).replace(/ /g, '-').slice(0, 40) || 'version';
  const how = await saveToDisk('version-acp-' + slug + '.json', JSON.stringify(o, null, 1));
  if (how !== 'cancel'){ svMsg(DISK_MSG[how]); render(); }
}
function lastBackupInfo(){
  try { const r = JSON.parse(localStorage.getItem(BKEY) || 'null'); return r && r.at ? r : null; } catch(e){ return null; }
}
function parseBackup(text, fileName){
  let o; try { o = JSON.parse(text.replace(/^﻿/, '')); } catch(e){ throw new Error('Ce fichier n’est pas une sauvegarde valide (JSON illisible).'); }
  let raw = null, vs = [];
  if (o && o.app === APP_ID && o.state) { raw = o.state; vs = Array.isArray(o.versions) ? o.versions : []; }
  else if (o && Array.isArray(o.teams) && Array.isArray(o.players)) raw = o;
  if (!raw) throw new Error('Ce fichier ne ressemble pas à une sauvegarde de « Kit École ».');
  const st = normalize(raw);
  const vlist = vs.filter(v => v && v.state && typeof v.name === 'string').map(v => ({id: String(v.id || ''), name: v.name.slice(0, 80), at: v.at || new Date().toISOString(), state: normalize(v.state)}));
  return {fileName, exportedAt: o.exportedAt || o.savedAt || '', label: o.label || '', state: st, versions: vlist, counts: stateCounts(st), withHist: vlist.length > 0};
}
async function readBackupFile(file){
  try { ui.sv.imp = parseBackup(await file.text(), file.name); svMsg(''); }
  catch(e){ ui.sv.imp = null; svMsg(e.message || 'Lecture impossible.', true); }
  render();
}
async function mergeImportedVersions(imp){
  let added = 0;
  for (const v of imp.versions){
    if (v.id && versions.some(x => x.id === v.id)) continue;
    const id = v.id || newVersion('').id;
    await putVersion({id, name: v.name, at: v.at, state: v.state}); added++;
  }
  return added;
}
async function svRun(fn){
  if (ui.sv.busy) return; ui.sv.busy = true;
  try { await fn(); } catch(e){ svMsg((e && e.message) || 'Opération impossible.', true); }
  ui.sv.busy = false; render();
}
function viewBackup(){
  const sv = ui.sv, last = lastBackupInfo(), cur = hashNoPins(state), changed = !last || last.h !== cur, w = canWrite;
  const rows = versions.map(v => {
    const c = stateCounts(v.state || {}), same = hashNoPins(normalize(v.state)) === cur;
    return `<li class="vrow">
      <div class="vinfo"><strong>${esc(v.name)}</strong>${same ? ' <span class="tag">identique aux données actuelles</span>' : ''}
        <span class="muted">${esc(fmtWhen(v.at))} · ${esc(countsText(c))}</span></div>
      <div class="vact">
        ${w ? `<button class="btn sm ${armed === 'vr' + v.id ? 'gold' : ''}" data-act="sv-restore" data-id="${v.id}">${armed === 'vr' + v.id ? 'Confirmer la restauration' : 'Restaurer'}</button>` : ''}
        <button class="btn ghost sm" data-act="sv-export" data-id="${v.id}">Exporter</button>
        ${w ? `<button class="btn danger sm ${armed === 'vd' + v.id ? 'armed' : ''}" data-act="sv-del" data-id="${v.id}">${armed === 'vd' + v.id ? 'Confirmer' : 'Supprimer'}</button>` : ''}
      </div></li>`;
  }).join('');
  const imp = sv.imp;
  const impBox = imp ? `<div class="impbox"><strong>${esc(imp.fileName)}</strong>
      <div class="muted">${imp.label ? 'Version « ' + esc(imp.label) + ' » · ' : ''}${imp.exportedAt ? 'exportée le ' + esc(fmtWhen(imp.exportedAt)) + ' · ' : ''}${esc(countsText(imp.counts))}${imp.versions.length ? ' · ' + imp.versions.length + ' version' + (imp.versions.length > 1 ? 's' : '') + ' d’historique' : ''}</div>
      ${imp.versions.length ? `<label><input type="checkbox" data-chg="bk-imp-hist" ${imp.withHist ? 'checked' : ''}> Importer aussi l’historique des versions</label>` : ''}
      <div class="row"><button class="btn gold" data-act="bk-apply" ${w ? '' : 'disabled'}>${armed === 'bk-apply' ? 'Confirmer : remplacer les données' : 'Remplacer les données actuelles'}</button>
        <button class="btn ghost" data-act="bk-add" ${w ? '' : 'disabled'}>Ajouter à l’historique seulement</button>
        <button class="btn ghost" data-act="bk-cancel">Annuler</button></div>
      <p class="muted" style="margin:6px 0 0;font-size:13px">Avant de remplacer, une version « Avant import » des données actuelles est enregistrée automatiquement.</p></div>` : '';
  return `<div class="svwrap">
  ${sv.msg ? `<div class="svmsg ${sv.err ? 'err' : ''}" role="status">${esc(sv.msg)}</div>` : ''}
  <section class="panel needs-write"><h2>Enregistrer une version <small>${versions.length} / ${MAXV}</small></h2>
    <form data-form="version" class="row"><input class="in" id="sv-name" style="flex:1 1 240px" maxlength="80" placeholder="Nom de la version (facultatif), par exemple « Fin de la semaine 1 »" aria-label="Nom de la version"><button class="btn gold" ${sv.busy ? 'disabled' : ''}>Enregistrer la version</button></form>
    <p class="muted" style="margin:10px 0 0;font-size:13px">Une version est une copie complète des joueurs, des équipes et des pas à cet instant. ${vcol ? 'Elle est conservée en ligne et visible des administrateurs.' : 'Elle est conservée sur cet appareil.'}</p>
  </section>
  <section class="panel"><h2>Historique des versions</h2>
    ${versions.length ? `<ul class="vlist">${rows}</ul>` : `<div class="empty"><strong>Aucune version enregistrée</strong>Enregistre une version avant un gros changement pour pouvoir y revenir.</div>`}
  </section>
  <section class="panel"><h2>Sauvegarde sur disque <small>disque externe, clé USB, ordinateur</small></h2>
    <p style="margin:0 0 12px">Le fichier de sauvegarde (.json) contient tout le challenge. Dans la fenêtre d’enregistrement, choisis le disque externe comme emplacement.</p>
    <div class="row">
      <button class="btn" data-act="bk-export">Exporter une sauvegarde</button>
      ${w ? `<label class="btn ghost" for="bk-in" role="button" tabindex="0" id="bk-in-lbl">Importer une sauvegarde…</label><input type="file" id="bk-in" accept=".json,application/json" hidden>` : ''}
      <label><input type="checkbox" data-chg="bk-hist" ${sv.withHist ? 'checked' : ''}> Inclure l’historique des versions (${versions.length})</label>
    </div>
    <p class="muted bkstat" style="margin:12px 0 0">${last ? `Dernière sauvegarde sur disque depuis cet appareil : ${esc(fmtWhen(last.at))}. ${changed ? '<strong>Des modifications ont eu lieu depuis.</strong>' : 'Les données n’ont pas changé depuis.'}` : '<strong>Aucune sauvegarde sur disque faite depuis cet appareil.</strong>'}</p>
    ${impBox}
  </section></div>`;
}

/* ---------- Écran 2 : saisie et import ---------- */
function viewEntry(){
  const e = ui.entry, canImp = canWrite && fullStaff(); if (e.mode === 'import' && !canImp) e.mode = 'week';
  const mode = canWrite ? e.mode : 'manual';
  const seg = `<div class="seg" role="group" aria-label="Mode">${canWrite?`<button data-act="entry-mode" data-mode="week" aria-pressed="${mode==='week'}">Saisie par joueur</button>`:''}<button data-act="entry-mode" data-mode="manual" aria-pressed="${mode==='manual'}">Saisie par jour</button>${canImp?`<button data-act="entry-mode" data-mode="import" aria-pressed="${mode==='import'}">Importer un fichier</button>`:''}</div>`;
  return `<div class="row" style="margin-bottom:16px">${seg}</div>` + (mode === 'import' ? viewImport() : mode === 'week' ? viewWeek() : viewManual());
}
/* ----- Saisie de la semaine d'un joueur ----- */
const DOW = ['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
const parseISO = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
function weekStartOf(dateISO, ws){ const diff = (parseISO(dateISO).getDay() - ws + 7) % 7; return addDays(dateISO, -diff); }
function sortedPlayers(){
  const ti = p => { const t = primaryTeam(p); const i = t ? state.teams.indexOf(t) : -1; return i < 0 ? 999 : i; };
  return state.players.slice().sort((a,b) => ti(a) - ti(b) || byName(a.name, b.name));
}
function filteredPlayers(){
  if (studentMode()) return state.players.filter(p => p.id === studentPid());
  if (scoped()) return sortedPlayers().filter(allowedPlayer).filter(p => { const e = ui.entry, g = e.fG || '', tm = e.fT || '', c = e.fC || ''; return (!g || (g === '__none' ? !p.list : p.list === g)) && (!tm || inTeam(p, tm)) && (!c || pTeamsOf(p).some(t => inChal(t, c))); });
  const e = ui.entry, g = e.fG || '', tm = e.fT || '', c = e.fC || '';
  return sortedPlayers().filter(p => (!g || (g === '__none' ? !p.list : p.list === g)) && (!tm || inTeam(p, tm)) && (!c || pTeamsOf(p).some(t => inChal(t, c))));
}
function weekFilters(){
  const e = ui.entry, groups = listsOf(), c = e.fC || '';
  const teams = myTeams().filter(t => !c || inChal(t, c));
  if (e.fT && !teams.some(t => t.id === e.fT)) e.fT = '';
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  const sel = (k, label, all, opts, cur) => `<label class="wkf"><span>${label}</span><select class="in" data-chg="wk-f" data-k="${k}" aria-label="Filtrer par ${label.toLowerCase()}">${opt('', all, cur)}${opts}</select></label>`;
  const parts = [];
  if (groups.length) parts.push(sel('fG', 'Groupe-source', 'Tous', groups.map(g => opt(g, g, e.fG || '')).join('') + opt('__none', 'Sans groupe-source', e.fG || ''), e.fG || ''));
  if (state.teams.length) parts.push(sel('fT', 'Équipe', 'Toutes', teams.map(t => opt(t.id, t.name, e.fT || '')).join(''), e.fT || ''));
  if (multiCh()) parts.push(sel('fC', 'Challenge', 'Tous', state.challenges.map(ch => opt(ch.id, ch.name, c)).join(''), c));
  const on = !!(e.fG || e.fT || e.fC);
  return parts.length ? `<div class="wkfilters">${parts.join('')}${on ? '<button class="btn ghost sm" data-act="wk-fclear">Tout afficher</button>' : ''}</div>` : '';
}
function weekPlayer(){
  const ps = filteredPlayers(); if (!ps.length) return null;
  return ps.find(p => p.id === ui.entry.pid) || ps[0];
}
function weekDates(){ const st = weekStartOf(ui.entry.wdate, state.weekStart); return Array.from({length:7}, (_, i) => addDays(st, i)); }
function weekRow(p, date){
  const v = (state.steps[p.id] || {})[date], dt = parseISO(date), today = date === todayISO();
  return `<div class="wrow ${today ? 'today' : ''}" data-date="${date}">
    <div class="wday"><strong>${esc(dt.toLocaleDateString('fr-FR', {weekday:'long'}))}</strong><span>${esc(dt.toLocaleDateString('fr-FR', {day:'numeric', month:'short'}))}${today ? ' · aujourd’hui' : ''}</span></div>
    <input class="in num" inputmode="numeric" autocomplete="off" placeholder="0" enterkeyhint="next" value="${v != null ? fmt(v) : ''}" data-chg="wk-steps" data-date="${date}" aria-label="Pas du ${esc(dayLabel(date))}">
    <div class="chips">${presets().map(n => `<button class="chip ${v === n ? 'on' : ''}" data-act="wk-preset" data-date="${date}" data-n="${n}">${fmt(n)}</button>`).join('')}</div>
    <button class="x" data-act="wk-clear" data-date="${date}" aria-label="Effacer le ${esc(dayLabel(date))}">×</button></div>`;
}
/* ---------- Fiches papier PDF (A4) ---------- */
const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const CP = {'€':128,'‚':130,'ƒ':131,'„':132,'…':133,'‘':145,'’':146,'“':147,'”':148,'•':149,'–':150,'—':151,'œ':156,'Œ':140,' ':32,' ':32};
const pdfBytes = str => Array.from(str, ch => { const c = ch.charCodeAt(0); return CP[ch] || (c < 256 ? c : 63); });
const baseCh = c => { const t = 'ÀÁÂÃÄÅ'.includes(c) ? 'A' : 'ÈÉÊË'.includes(c) ? 'E' : 'ÌÍÎÏ'.includes(c) ? 'I' : 'ÒÓÔÕÖ'.includes(c) ? 'O' : 'ÙÚÛÜ'.includes(c) ? 'U' : 'àáâãäå'.includes(c) ? 'a' : 'èéêë'.includes(c) ? 'e' : 'ìíîï'.includes(c) ? 'i' : 'òóôõö'.includes(c) ? 'o' : 'ùúûü'.includes(c) ? 'u' : c === 'ç' ? 'c' : c === 'Ç' ? 'C' : c === 'ñ' ? 'n' : null; return t; };
function pdfW(str, size, bold){
  let w = 0;
  for (const ch of str){ let c = ch.charCodeAt(0); const b = baseCh(ch); if (b) c = b.charCodeAt(0);
    w += (c >= 32 && c <= 126) ? HW[c - 32] : 556; }
  return w * size / 1000 * (bold ? 1.07 : 1);
}
const pdfNum = n => (Math.round(n * 100) / 100).toString();
function makePdf(pages){
  const objs = []; const add = o => { objs.push(o); return objs.length; };
  const catalog = add(null), tree = add(null), f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'), f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  pages.forEach(ops => {
    const body = ops.join('\n');
    const c = add({stream: body});
    const p = add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`);
    kids.push(p);
  });
  objs[catalog-1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objs[tree-1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  const out = []; const offs = []; let len = 0;
  const push = arr => { for (let i = 0; i < arr.length; i++) out.push(arr[i]); len += arr.length; };
  const asc = str => Array.from(str, ch => ch.charCodeAt(0) & 255);
  push(asc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
  objs.forEach((o, i) => {
    offs.push(len); push(asc(`${i + 1} 0 obj\n`));
    if (o && o.stream != null){ const b = pdfBytes(o.stream); push(asc(`<< /Length ${b.length} >>\nstream\n`)); push(b); push(asc('\nendstream')); }
    else push(asc(o));
    push(asc('\nendobj\n'));
  });
  const xr = len;
  push(asc(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xr}\n%%EOF\n`));
  return new Blob([new Uint8Array(out)], {type:'application/pdf'});
}
function pdfSheets(players){
  const W = 595.28, H = 841.89, M = 34, Y = y => H - y;
  const start = weekStartOf(ui.entry.wdate, state.weekStart), pr = presets();
  const fnum = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const dd = d => { const t = parseISO(d); return String(t.getDate()).padStart(2, '0') + '/' + String(t.getMonth() + 1).padStart(2, '0'); };
  return players.map(p => {
    const o = [];
    const txt = (x, y, str, size, bold, gray) => o.push(`BT ${gray != null ? gray + ' g' : '0 g'} /${bold ? 'F2' : 'F1'} ${size} Tf ${pdfNum(x)} ${pdfNum(Y(y))} Td <${pdfBytes(str).map(b => b.toString(16).padStart(2, '0')).join('')}> Tj ET`);
    const line = (x1, y1, x2, y2, w, g) => o.push(`${g != null ? g : 0.6} G ${w || 0.5} w ${pdfNum(x1)} ${pdfNum(Y(y1))} m ${pdfNum(x2)} ${pdfNum(Y(y2))} l S`);
    const box = (x, y, sz) => o.push(`0.25 G 0.8 w ${pdfNum(x)} ${pdfNum(Y(y + sz))} ${sz} ${sz} re S`);
    // en-tête
    const tn = pTeamsOf(p).map(t => t.name).join(' · ');
    const meta = [tn, state.players.length && p.bib ? 'Dossard ' + p.bib : '', isM() ? 'Unité : mètres' : ''].filter(Boolean).join('   |   ');
    txt(M, 44, meta, 10, false, 0.35);
    const t1 = 'Fiche de saisie – CC2S Kit École'; txt(W - M - pdfW(t1, 10, true), 44, t1, 10, true, 0.35);
    const t2 = 'Coche le montant de ' + ul() + ' de chaque jour – découpe chaque semaine'; txt(W - M - pdfW(t2, 8.5), 58, t2, 8.5, false, 0.45);
    line(M, 68, W - M, 68, 1.2, 0.2);
    const top0 = 80, bh = 176;
    for (let w = 0; w < 4; w++){
      const ws = addDays(start, w * 7), we = addDays(ws, 6), y0 = top0 + w * bh;
      const hd = `Semaine du ${dd(ws)} au ${dd(we)}/${parseISO(we).getFullYear()}`;
      txt(M, y0 + 10, p.name, 13, true); txt(M + pdfW(p.name, 13, true) + 10, y0 + 10, hd, 11, false, 0.25);
      const tt = tn ? tn : ''; if (tt) txt(W - M - pdfW(tt, 8.5), y0 + 10, tt, 8.5, false, 0.45);
      if (w > 0){ o.push(`0.5 G 0.6 w [4 3] 0 d ${M} ${pdfNum(Y(y0 - 4))} m ${pdfNum(W - M)} ${pdfNum(Y(y0 - 4))} l S [] 0 d`); }
      const rowTop = y0 + 18, rh = 21;
      for (let d = 0; d < 7; d++){
        const date = addDays(ws, d), y = rowTop + d * rh;
        if (d % 2 === 0) o.push(`0.955 g ${M} ${pdfNum(Y(y + rh))} ${W - 2 * M} ${rh} re f`);
        txt(M + 4, y + 14, `${DOW[parseISO(date).getDay()]} ${dd(date)}`, 9.5, true);
        let x = M + 100; const avail = W - M - 4 - x;
        const labels = pr.map(n => fnum(n)), otherW = 0;
        let fs = 9, need = 0; const calc = () => labels.reduce((a, l) => a + 9 + 3 + pdfW(l, fs) + 9, 0) + otherW;
        while (calc() > avail && fs > 6) fs -= 0.5;
        const gap = Math.min(44, Math.max(9, (avail - 12 - labels.reduce((a, l) => a + 12 + pdfW(l, fs), 0)) / Math.max(1, labels.length - 1)));
        labels.forEach(l => { box(x, y + 5.5, 9); txt(x + 12, y + 13.5, l, fs, false); x += 12 + pdfW(l, fs) + gap; });
      }
      line(M, rowTop + 7 * rh, W - M, rowTop + 7 * rh, 0.5, 0.75);
    }
    return o;
  });
}
function pdfPlayers(){
  const ps = filteredPlayers(), p = weekPlayer(), sc = ui.entry.pdfScope;
  if (sc === 'one') return p ? [p] : [];
  if (sc === 'team'){ const t = p && primaryTeam(p); return t ? sortedPlayers().filter(x => (x.teamIds || []).includes(t.id) && (!scoped() || allowedPlayer(x))) : (p ? [p] : []); }
  return ps;
}
function pdfBox(p){
  const t = primaryTeam(p), sc = ui.entry.pdfScope, n = pdfPlayers().length;
  const days = weekDates();
  return `<div class="pdfbox"><strong>Fiches papier A4</strong>
    <label class="muted">Pour <select class="in" data-chg="pdf-scope" aria-label="Joueurs concernés">
      <option value="all" ${sc === 'all' ? 'selected' : ''}>${ui.entry.fG || ui.entry.fT || ui.entry.fC ? 'les joueurs filtrés' : 'tous les joueurs'} (${filteredPlayers().length})</option>
      ${t ? `<option value="team" ${sc === 'team' ? 'selected' : ''}>l’équipe ${esc(t.name)}</option>` : ''}
      <option value="one" ${sc === 'one' ? 'selected' : ''}>${esc(p.name)} seulement</option></select></label>
    <button class="btn gold sm" data-act="pdf-go">Générer le PDF (${n} page${n > 1 ? 's' : ''})</button>
    <span class="muted" style="font-size:13px">1 page par joueur, prénom répété sur chaque semaine (à découper) : semaine affichée (${esc(dayLabel(days[0]))}) + 3 suivantes.</span>
    ${ui.entry.pdfMsg ? `<span class="muted" role="status">${esc(ui.entry.pdfMsg)}</span>` : ''}</div>`;
}
async function pdfGo(){
  const pl = pdfPlayers(); if (!pl.length) return;
  const blob = makePdf(pdfSheets(pl));
  const name = 'fiches-saisie-' + weekStartOf(ui.entry.wdate, state.weekStart) + '.pdf';
  try {
    if (dl){ await dl.save({filename: name, data: blob}); ui.entry.pdfMsg = 'PDF enregistré.'; }
    else { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); ui.entry.pdfMsg = 'PDF téléchargé.'; }
  } catch(e){ ui.entry.pdfMsg = e && e.code === 'declined' ? '' : 'Échec de l’enregistrement du PDF.'; }
  render();
}
function viewWeek(){
  if (!state.players.length) return `<div class="panel"><div class="empty"><strong>Aucun joueur à saisir</strong>Ajoute d’abord des élèves dans « Projets › Challenges pas › Élèves ».</div></div>`;
  const p = weekPlayer(), ps = filteredPlayers(), days = weekDates();
  if (!p) return `<section class="panel wk">${weekFilters()}<div class="empty"><strong>Aucun joueur pour ce filtre</strong>Change le filtre ou clique sur « Tout afficher ».</div></section>`;
  const idx = ps.indexOf(p);
  ui.entry.pid = p.id;
  const f = (d, o) => parseISO(d).toLocaleDateString('fr-FR', o);
  const range = `${f(days[0], {day:'numeric', month: f(days[0], {year:'numeric'}) === f(days[6], {year:'numeric'}) && parseISO(days[0]).getMonth() === parseISO(days[6]).getMonth() ? undefined : 'long'})} au ${f(days[6], {day:'numeric', month:'long', year:'numeric'})}`;
  const isCur = weekStartOf(todayISO(), state.weekStart) === days[0];
  const groups = state.teams.map(t => ({t, ps: ps.filter(x => (primaryTeam(x) || {}).id === t.id)})).concat([{t:null, ps: ps.filter(x => !primaryTeam(x))}]).filter(g => g.ps.length);
  return `<section class="panel wk">
    ${weekFilters()}
    <div class="wk-top">
      <div class="daynav"><button class="btn ghost sm" data-act="wk-pl" data-n="-1" aria-label="Joueur précédent">‹</button>
        <select class="in wk-pick" id="wk-player" data-chg="wk-player" aria-label="Joueur">${groups.map(g => `<optgroup label="${g.t ? esc(g.t.name) : 'Sans équipe'}">${g.ps.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select>
        <button class="btn ghost sm" data-act="wk-pl" data-n="1" aria-label="Joueur suivant">›</button>
        <span class="muted tn">${idx + 1}/${ps.length}</span></div>
      <button class="btn ghost sm" data-act="pdf-open" aria-expanded="${!!ui.entry.pdf}">📄 Fiches PDF</button>
      <span class="wk-start muted">La semaine commence le ${DOW[state.weekStart].toLowerCase()}${fullStaff() ? ' · <button class="link" data-act="tab" data-tab="params">modifier</button>' : ''}</span>
    </div>
    ${ui.entry.pdf ? pdfBox(p) : ''}
    <div class="daybar">
      <div class="daynav"><button class="btn ghost sm" data-act="wk-week" data-n="-1" aria-label="Semaine précédente">‹</button>
        <span class="daylabel">Semaine du ${esc(range)}</span>
        <button class="btn ghost sm" data-act="wk-week" data-n="1" aria-label="Semaine suivante">›</button>
        ${isCur ? '' : `<button class="btn ghost sm" data-act="wk-today">Cette semaine</button>`}</div>
      <div class="muted tn" id="wk-sum"></div>
    </div>
    <div class="wlist2">${days.map(d => weekRow(p, d)).join('')}</div>
    <div class="wk-foot">
      <div class="wk-fill"><span class="muted">Remplir les jours vides :</span><span class="chips">${presets().map(n => `<button class="chip" data-act="wk-fill" data-n="${n}">${fmt(n)}</button>`).join('')}</span></div>
      <button class="btn gold" id="wk-next" data-act="wk-pl" data-n="1" data-focus="1">Joueur suivant →</button>
    </div>
    <p class="muted" style="margin:14px 0 0;font-size:13px">Tape le nombre de ${ul()} puis <kbd>Entrée</kbd> pour passer au jour suivant, ou touche un montant. Après le dernier jour, <kbd>Entrée</kbd> mène au joueur suivant.</p>
  </section>`;
}
function refreshWeek(){
  const p = weekPlayer(); if (!p) return;
  let sum = 0, n = 0;
  $$('.wrow').forEach(r => {
    const v = (state.steps[p.id] || {})[r.dataset.date], inp = $('input', r);
    if (v != null){ sum += v; n++; }
    if (document.activeElement !== inp) inp.value = v != null ? fmt(v) : '';
    $$('.chip', r).forEach(c => c.classList.toggle('on', +c.dataset.n === v));
  });
  const el = $('#wk-sum'); if (el) el.textContent = `${fmt(sum)} ${uw()} · ${n}/7 jours${n ? ' · moyenne ' + fmt(sum / n) + ' / jour' : ''}`;
  if (ui.tab === 'moi'){ const ms = $('#me-stats'); if (ms) ms.innerHTML = meStats(); }
}
function focusWeekInput(){
  const ins = $$('.wrow input'); if (!ins.length) return;
  const t = ins.find(i => !i.value) || ins[0]; t.focus(); t.select && t.select();
}
function weekPlayerStep(n){
  const ps = filteredPlayers(), p = weekPlayer(); if (!p) return;
  ui.entry.pid = ps[(ps.indexOf(p) + n + ps.length) % ps.length].id;
}
function groupsForEntry(){
  const f = ui.entry.team;
  const pool = entryPool();
  const g = state.teams.map(t => ({t, ps: pool.filter(p => (primaryTeam(p) || {}).id === t.id)}));
  g.push({t:null, ps: pool.filter(p => !primaryTeam(p))});
  return g.filter(x => x.ps.length && (f === 'all' || (f === 'none' ? !x.t : x.t && x.t.id === f)));
}
function entryRow(p, d){
  const v = (state.steps[p.id] || {})[d];
  const dis = canWrite ? '' : 'disabled';
  return `<div class="erow" data-pid="${p.id}" data-name="${esc(norm(p.name))}">
    <div class="who"><span class="bibn">${p.bib}</span><span>${esc(p.name)}</span></div>
    <input class="in num" id="st-${p.id}" inputmode="numeric" autocomplete="off" placeholder="0" value="${v!=null?fmt(v):''}" data-chg="steps" data-id="${p.id}" aria-label="Pas de ${esc(p.name)}" ${dis}>
    <div class="chips">${presets().map(n => `<button class="chip ${v===n?'on':''}" data-act="preset" data-id="${p.id}" data-n="${n}" ${dis}>${fmt(n)}</button>`).join('')}</div>
    <button class="x" data-act="clear" data-id="${p.id}" aria-label="Effacer les pas de ${esc(p.name)}" ${dis}>×</button></div>`;
}
function viewManual(){
  const e = ui.entry, d = e.date;
  if (!state.players.length) return `<div class="panel"><div class="empty"><strong>Aucun joueur à saisir</strong>Ajoute d’abord des élèves dans « Projets › Challenges pas › Élèves ».</div></div>`;
  const groups = groupsForEntry();
  return `<section class="panel">
    <div class="daybar">
      <div class="daynav"><button class="btn ghost sm" data-act="day" data-n="-1" aria-label="Jour précédent">‹</button>
        <input class="in" type="date" id="ent-date" value="${d}" data-chg="ent-date" aria-label="Date de saisie">
        <button class="btn ghost sm" data-act="day" data-n="1" aria-label="Jour suivant">›</button>
        ${d !== todayISO() ? `<button class="btn ghost sm" data-act="day-today">Aujourd’hui</button>` : ''}</div>
      <div><span class="daylabel">${esc(dayLabel(d))}</span> <span class="muted tn" id="day-sum"></span></div>
    </div>
    <div class="filters"><input class="in" id="ent-q" type="search" placeholder="Chercher un joueur" value="${esc(e.q)}" data-input="ent-q" aria-label="Chercher un joueur">
      <select class="in" id="ent-team" data-chg="ent-team" aria-label="Filtrer par équipe"><option value="all">Toutes les équipes</option>${myTeams().map(t=>`<option value="${t.id}" ${e.team===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}<option value="none" ${e.team==='none'?'selected':''}>Sans équipe</option></select></div>
    ${groups.map(g => `<div class="grp" data-team="${g.t?g.t.id:''}" style="--c:${g.t?g.t.color:'var(--line)'}">
      <div class="grp-h"><span class="dot" style="--c:${g.t?g.t.color:'var(--muted)'}"></span>${g.t?esc(g.t.name):'Sans équipe'}<span class="tn" data-gsum></span></div>
      ${g.ps.map(p => entryRow(p, d)).join('')}</div>`).join('')}
    <p class="muted" style="margin:14px 0 0;font-size:13px">Touche un montant pour l’appliquer, ou tape un nombre libre (par exemple 20 000). Chaque jour a sa propre valeur.</p>
  </section>`;
}
function refreshEntryTotals(){
  const d = ui.entry.date; let sum = 0, filled = 0;
  const pool = entryPool();
  pool.forEach(p => { const v = (state.steps[p.id]||{})[d]; if (v != null){ sum += v; filled++; } });
  const ds = $('#day-sum'); if (ds) ds.textContent = `· ${fmt(sum)} ${uw()} · ${filled}/${pool.length} joueurs saisis`;
  $$('.grp').forEach(g => {
    const tid = g.dataset.team; let s = 0;
    pool.filter(p => (tid ? (primaryTeam(p) || {}).id === tid : !primaryTeam(p))).forEach(p => { s += (state.steps[p.id]||{})[d] || 0; });
    const el = $('[data-gsum]', g); if (el) el.textContent = fmt(s) + ' ' + uw();
  });
}
function refreshRow(pid){
  const row = $(`.erow[data-pid="${pid}"]`); if (!row) return;
  const v = (state.steps[pid] || {})[ui.entry.date];
  const inp = $('input', row); inp.value = v != null ? fmt(v) : '';
  $$('.chip', row).forEach(c => c.classList.toggle('on', +c.dataset.n === v));
  refreshEntryTotals();
}
function applyEntryFilter(){
  const q = norm(ui.entry.q);
  $$('.erow').forEach(r => { r.hidden = !!q && !r.dataset.name.includes(q); });
  $$('.grp').forEach(g => { g.hidden = !$$('.erow', g).some(r => !r.hidden); });
  refreshEntryTotals();
}

/* ----- Import ----- */
function parseCSV(text){
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const cnt = ch => (first.match(new RegExp(ch === '\t' ? '\\t' : '\\' + ch, 'g')) || []).length;
  const delim = [';', '\t', ',', '|'].map(c => [c, cnt(c)]).sort((a,b) => b[1]-a[1])[0][1] ? [';','\t',',','|'].map(c=>[c,cnt(c)]).sort((a,b)=>b[1]-a[1])[0][0] : ';';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++){
    const c = text[i];
    if (q){ if (c === '"'){ if (text[i+1] === '"'){ cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim){ row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r'){ if (c === '\r' && text[i+1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length){ row.push(cur); rows.push(row); }
  return rows;
}
const MONTHS = ['janv','fevr','mars','avr','mai','juin','juil','aout','sept','oct','nov','dec'];
function parseDateCell(v){
  if (v == null || v === '') return null;
  const mk = (y,m,d) => { const dt = new Date(y, m-1, d); return (dt.getFullYear()===y && dt.getMonth()===m-1 && dt.getDate()===d) ? iso(dt) : null; };
  if (typeof v === 'number'){
    if (v > 40000 && v < 70000){ const dt = new Date(Math.round((v - 25569) * 86400000)); return mk(dt.getUTCFullYear(), dt.getUTCMonth()+1, dt.getUTCDate()); }
    return null;
  }
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return mk(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/))) return mk(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})[\/.](\d{1,2})$/))) return mk(new Date().getFullYear(), +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-zÀ-ÿ.]+)\s*(\d{4})?$/))){
    const mi = MONTHS.findIndex(x => norm(m[2]).startsWith(x));
    if (mi >= 0) return mk(m[3] ? +m[3] : new Date().getFullYear(), mi+1, +m[1]);
  }
  return null;
}
function analyse(rows, fileName){
  rows = rows.map(r => r.map(c => typeof c === 'string' ? c.trim() : c)).filter(r => r.some(c => String(c).trim() !== ''));
  if (!rows.length) return {error:'Le fichier est vide.', fileName};
  const header = rows[0].map(c => String(c).trim());
  const hk = header.map(norm);
  const find = re => hk.findIndex(c => re.test(c));
  let cName = find(/^(nom|joueur|joueuse|prenom|name|participant|pseudo)/);
  const cTeam = find(/(equipe|groupe|team)/), cList = find(/(^|\s)(liste|classe|list)(\s|$)/);
  const cDate = find(/^(date|jour)/);
  const cSteps = find(/(^|\s)(pas|steps|metres?|mètres?|distance|total|nombre|nb)(\s|$)/);
  const dateCols = header.map((h,i) => ({i, date: parseDateCell(rows[0][i])})).filter(x => x.date && x.i !== cName && x.i !== cTeam && x.i !== cList);
  const hasHeader = cName >= 0 || cTeam >= 0 || cDate >= 0 || cSteps >= 0 || dateCols.length > 0;
  const body = hasHeader ? rows.slice(1) : rows;
  if (cName < 0) cName = 0;
  const entries = []; let fmtName;
  if (hasHeader && cDate >= 0 && cSteps >= 0){
    fmtName = 'Un jour par ligne (nom, date, pas)';
    body.forEach(r => { const st = parseSteps(r[cSteps]), dt = parseDateCell(r[cDate]); if (String(r[cName]).trim() && st != null && dt) entries.push({name:String(r[cName]).trim(), team: cTeam>=0 ? String(r[cTeam]).trim() : '', list: cList>=0 ? String(r[cList]).trim().slice(0,40) : '', date:dt, steps:st}); });
  } else if (hasHeader && dateCols.length){
    fmtName = `Une colonne par jour (${dateCols.length} jour${dateCols.length>1?'s':''} détecté${dateCols.length>1?'s':''})`;
    body.forEach(r => dateCols.forEach(dc => { const st = parseSteps(r[dc.i]); if (String(r[cName]).trim() && st != null) entries.push({name:String(r[cName]).trim(), team: cTeam>=0 ? String(r[cTeam]).trim() : '', list: cList>=0 ? String(r[cList]).trim().slice(0,40) : '', date:dc.date, steps:st}); }));
  } else {
    let cs = cSteps;
    if (cs < 0){ cs = header.findIndex((h,i) => i !== cName && i !== cTeam && i !== cList && body.some(r => parseSteps(r[i]) != null)); }
    if (cs < 0) return {error:'Aucune colonne de pas reconnue. Utilise le modèle pour voir le format attendu.', fileName};
    fmtName = 'Un total par joueur (appliqué à la date choisie)';
    body.forEach(r => { const st = parseSteps(r[cs]); if (String(r[cName]).trim() && st != null) entries.push({name:String(r[cName]).trim(), team: cTeam>=0 ? String(r[cTeam]).trim() : '', list: cList>=0 ? String(r[cList]).trim().slice(0,40) : '', date:null, steps:st}); });
  }
  if (!entries.length) return {error:'Aucune ligne exploitable (nom + nombre de pas).', fileName};
  return {fileName, fmtName, entries, needDate: entries.some(x => !x.date), date: ui.entry.date, mode:'replace', create:false, teamId:'', teamFromFile: entries.some(x => x.team)};
}
function matchMap(){ const m = new Map(); state.players.forEach(p => m.set(nameKey(p.name), p)); return m; }
async function readFileRows(file){
  const ext = file.name.split('.').pop().toLowerCase();
  if (['csv','txt','tsv'].includes(ext)){
    const buf = await file.arrayBuffer(); let text;
    try { text = new TextDecoder('utf-8', {fatal:true}).decode(buf); } catch(e){ text = new TextDecoder('windows-1252').decode(buf); }
    return parseCSV(text);
  }
  if (!window.XLSX) throw new Error('Le lecteur Excel n’a pas pu se charger. Enregistre le fichier en CSV et réessaie.');
  const wb = XLSX.read(await file.arrayBuffer(), {type:'array'});
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, raw:true, defval:''});
}
async function handleFile(file){
  try { ui.imp = analyse(await readFileRows(file), file.name); }
  catch(err){ ui.imp = {error: err.message || 'Lecture impossible.', fileName: file.name}; }
  render();
}
function viewImport(){
  const imp = ui.imp;
  const head = `<section class="panel"><h2>Importer un fichier <small>CSV ou Excel</small></h2>
    <div class="drop" id="drop"><strong>Dépose ton fichier ici</strong>
      <span class="muted">ou choisis-le sur ton appareil (.csv, .xlsx, .xls)</span>
      <label class="btn" for="file-in" style="cursor:pointer">Choisir un fichier</label>
      <input type="file" id="file-in" accept=".csv,.txt,.tsv,.xlsx,.xls" hidden>
      <button class="btn ghost sm" data-act="template">Télécharger un modèle</button></div>
    <p class="muted" style="font-size:13px;margin:10px 0 0">Colonnes reconnues : <em>Nom</em>, <em>Équipe</em> (facultatif), puis soit <em>Date</em> + <em>Pas</em> sur chaque ligne, soit une colonne par jour, soit un seul total par joueur.</p>`;
  if (!imp) return head + `</section>`;
  if (imp.done) return head + `<div class="note ok" style="margin-top:14px">${imp.done}</div></section>`;
  if (imp.error) return head + `<div class="note warn" style="margin-top:14px"><strong>${esc(imp.fileName||'')}</strong> : ${esc(imp.error)}</div></section>`;
  const mm = matchMap();
  const known = imp.entries.filter(x => mm.has(nameKey(x.name)));
  const unknown = [...new Set(imp.entries.filter(x => !mm.has(nameKey(x.name))).map(x => x.name))];
  const sample = imp.entries.slice(0, 8);
  return head + `<div class="note" style="margin-top:14px"><strong>${esc(imp.fileName)}</strong> · ${esc(imp.fmtName)}<br>${imp.entries.length} valeur${imp.entries.length>1?'s':''} lue${imp.entries.length>1?'s':''}, ${known.length} reconnue${known.length>1?'s':''} parmi tes joueurs${unknown.length ? `, <strong>${unknown.length} nom${unknown.length>1?'s':''} inconnu${unknown.length>1?'s':''}</strong> (${esc(unknown.slice(0,6).join(', '))}${unknown.length>6?'…':''})` : ''}.</div>
    <div class="imp-opts">
      ${imp.needDate ? `<label>Date à appliquer : <input class="in" type="date" id="imp-date" value="${imp.date}" data-chg="imp-date"></label>` : ''}
      <div class="row"><span>Si une valeur existe déjà :</span>
        <label><input type="radio" name="imp-mode" id="imp-mode-r" value="replace" data-chg="imp-mode" ${imp.mode==='replace'?'checked':''}> la remplacer</label>
        <label><input type="radio" name="imp-mode" id="imp-mode-a" value="add" data-chg="imp-mode" ${imp.mode==='add'?'checked':''}> l’additionner</label></div>
      ${unknown.length ? `<label><input type="checkbox" id="imp-create" data-chg="imp-create" ${imp.create?'checked':''}> Créer les ${unknown.length} joueur${unknown.length>1?'s':''} inconnu${unknown.length>1?'s':''}</label>
        ${imp.create ? `<label>${imp.teamFromFile?'Équipe par défaut si le fichier n’en donne pas :':'Équipe des nouveaux joueurs :'} <select class="in" id="imp-team" data-chg="imp-team">${teamOptions(imp.teamId)}</select></label>` : ''}` : ''}
    </div>
    <div class="scroll"><table class="tbl"><thead><tr><th>Nom</th><th>Date</th><th class="r">${isM() ? 'Mètres' : 'Pas'}</th><th>Statut</th></tr></thead><tbody>
      ${sample.map(x => `<tr><td class="nm">${esc(x.name)}</td><td>${esc(x.date || (imp.date + ' (choisie)'))}</td><td class="r">${fmt(x.steps)}</td><td>${mm.has(nameKey(x.name)) ? 'Reconnu' : (imp.create ? 'Sera créé' : 'Ignoré')}</td></tr>`).join('')}
      ${imp.entries.length > sample.length ? `<tr><td colspan="4" class="muted">… et ${imp.entries.length - sample.length} autres lignes</td></tr>` : ''}</tbody></table></div>
    <div class="row" style="margin-top:16px"><button class="btn" data-act="import-go">Importer ces valeurs</button><button class="btn ghost" data-act="import-cancel">Annuler</button></div></section>`;
}
function applyImport(){
  const imp = ui.imp; if (!imp || !imp.entries || !canWrite || !fullStaff()) return;
  let n = 0, created = 0, skipped = 0, teamsMade = 0;
  const mm = matchMap();
  const teamByName = new Map(state.teams.map(t => [norm(t.name), t]));
  imp.entries.forEach(x => {
    let p = mm.get(nameKey(x.name));
    if (!p){
      if (!imp.create){ skipped++; return; }
      let tid = imp.teamId;
      if (x.team){
        let t = teamByName.get(norm(x.team));
        if (!t){ t = {id: uid('t'), name: x.team, color: PALETTE[state.teams.length % PALETTE.length], challengeIds: newTeamChs(), challengeId: newTeamCh()}; state.teams.push(t); teamByName.set(norm(x.team), t); teamsMade++; }
        tid = t.id;
      }
      p = {id: uid('p'), name: x.name, teamIds: tid ? [tid] : [], bib: state.nextBib++, list: x.list || ''};
      state.players.push(p); mm.set(nameKey(p.name), p); created++;
    }
    if (imp.create && x.list && !p.list) p.list = x.list;
    if (imp.create && x.team){ const t2 = teamByName.get(norm(x.team)); if (t2 && !inTeam(p, t2.id)) p.teamIds.push(t2.id); }
    const date = x.date || imp.date;
    const cur = (state.steps[p.id] || {})[date];
    setSteps(p.id, date, (imp.mode === 'add' && cur != null) ? cur + x.steps : x.steps); n++;
  });
  ui.imp = {done: `<strong>${n}</strong> valeur${n>1?'s':''} importée${n>1?'s':''}${created?`, ${created} joueur${created>1?'s':''} créé${created>1?'s':''}`:''}${teamsMade?`, ${teamsMade} équipe${teamsMade>1?'s':''} créée${teamsMade>1?'s':''}`:''}${skipped?`, ${skipped} ligne${skipped>1?'s':''} ignorée${skipped>1?'s':''} (nom inconnu)`:''}.`};
  state.example = false; touch();
  render();
}

/* ---------- Écran 3 : classement ---------- */
function periodBar(){
  const { from, to } = ui.period;
  return `<div class="period"><label for="per-from">Du</label><input class="in" type="date" id="per-from" value="${from}" data-chg="per-from"><label for="per-to">au</label><input class="in" type="date" id="per-to" value="${to}" data-chg="per-to">
    ${(from || to) ? `<button class="btn ghost sm" data-act="per-clear">Toute la période</button>` : `<span class="muted">Toute la période</span>`}</div>`;
}
function basisBar(){
  return `<div class="seg" role="group" aria-label="Critère des équipes"><button data-act="basis" data-b="coef" aria-pressed="${ui.basis==='coef'}">Total final compensé</button><button data-act="basis" data-b="total" aria-pressed="${ui.basis==='total'}">Total réel</button><button data-act="basis" data-b="avg" aria-pressed="${ui.basis==='avg'}">Moyenne par joueur</button></div>${ui.basis==='coef' ? `<span class="maxp muted">Joueurs max. par équipe : <strong>${state.maxPlayers || 5}</strong> · <button class="link" data-act="tab" data-tab="params">modifier</button></span>` : ''}`;
}
const rkClass = i => i < 3 ? ' r' + (i+1) : '';
function viewRank(){
  const teams = rankedTeams(), key = basisKey();
  const max = Math.max(1, ...teams.map(x => x[key]));
  const tf = ui.rank.team, players = rankedPlayers(tf);
  const chips = [['all','Tous'], ...teamsInCh().map(t => [t.id, t.name])];
  return `${ui.noBar ? '' : `<div class="toolbar">${periodBar()}${challengeBar()}${basisBar()}</div>`}
  <div class="grid2">
    <section class="panel"><h2>Classement des équipes <small>${basisLabel()}</small></h2>
      ${teams.length ? teams.map((x,i) => `<div class="trank" style="--c:${x.t.color};--w:${Math.max(2, x[key]/max*100)}%">
        <span class="rk${rkClass(i)}">${i+1}</span><div class="nm">${logoImg(x.t, 22)}${esc(x.t.name)}<div class="muted" style="font:400 13px var(--f-body)">${x.n} joueur${x.n>1?'s':''}</div></div>
        <div class="val">${fmt(x[key])}<small>${ui.basis==='total' ? `${fmt(x.avg)} par joueur` : ui.basis==='avg' ? `${fmt(x.total)} ${uw()} au total` : `total réel : ${fmt(x.total)} ${uw()}`}</small></div><div class="bar"><span></span></div></div>`).join('')
      : `<div class="empty"><strong>Pas encore de classement</strong>Crée des équipes avec des joueurs, puis saisis leurs ${ul()}.</div>`}
    </section>
    <section class="panel"><h2>Classement des joueurs <small>${players.length}</small></h2>
      <div class="fchips">${chips.map(([id,l]) => `<button class="chip ${tf===id?'on':''}" data-act="rank-team" data-id="${id}">${esc(l)}</button>`).join('')}</div>
      ${players.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Rang</th><th>Joueur</th><th>Équipe</th><th class="r">Jours</th><th class="r">Total</th></tr></thead><tbody>
        ${players.map((x,i) => `<tr><td><span class="rk${rkClass(i)}">${i+1}</span></td><td class="nm">${plink(x.p)}</td><td>${scopeTeamsOf(x.p).length ? scopeTeamsOf(x.p).map(t => teamPill(t.id)).join(' ') : teamPill('')}</td><td class="r">${x.days}</td><td class="r"><strong>${fmt(x.total)}</strong></td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty"><strong>Aucun joueur ici</strong>Choisis un autre groupe.</div>`}
      ${players.length ? `<div class="row" style="margin-top:14px"><button class="btn ghost sm" data-act="export">Exporter en CSV</button></div>` : ''}
    </section></div>`;
}
async function saveFile(filename, text){
  if (!dl){ const b = new Blob(['\ufeff' + text], {type: 'text/csv;charset=utf-8'}), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); return; }
  try { await dl.save({filename, data: '﻿' + text}); } catch(e){ if (e && e.code !== 'declined') setStatus('Export indisponible','err'); }
}
const csvCell = v => /[;"\n]/.test(String(v)) ? '"' + String(v).replace(/"/g,'""') + '"' : String(v);

/* ---------- Écran 4 : podium animé ---------- */
function podiumItems(){
  if (ui.pod.scope === 'teams'){
    const key = basisKey();
    return rankedTeams().map(x => ({name:x.t.name, sub:`${x.n} joueur${x.n>1?'s':''}${ui.basis==='coef' ? ' (×' + String(Math.round((state.maxPlayers || 5) / x.n * 100) / 100).replace('.', ',') + ') · ' + fmt(x.total) + ' ' + uw() + ' réels' : ''}`, value:x[key], unit: ui.basis==='avg' ? uw() + ' / joueur' : uw(), col:x.t.color, logo:x.t.logo || '', members: state.players.filter(p => inTeam(p, x.t.id)).map(p => firstName(p.name)).filter(Boolean).sort(byName)}));
  }
  return rankedPlayers(ui.pod.team).map(x => ({name:x.p.name, sub:(teamIn(x.p)||{name:'Sans équipe'}).name, value:x.total, unit:uw(), col:(teamIn(x.p)||{color:'#9FB4C5'}).color, logo:(teamIn(x.p)||{}).logo || '', members:[]}));
}
function viewPodium(){
  const p = ui.pod, items = podiumItems();
  const styles = `<div class="styles" role="radiogroup" aria-label="Style d’animation">${Object.values(SCENES).map(s => `<button class="style" role="radio" aria-checked="${curScene().id === s.id}" data-act="anim" data-id="${s.id}"><svg viewBox="0 0 24 24" aria-hidden="true">${s.icon}</svg><span><strong>${s.name}</strong><small>${s.desc}</small></span></button>`).join('')}</div>`;
  return `<div class="toolbar">${periodBar()}${challengeBar()}</div>
  ${styles}
  ${curScene().settings ? `<p class="muted wnote">Parcours, villes et conversion des pas : <button class="link" data-act="tab" data-tab="params">modifier dans Paramètres application</button></p>` : ''}
  <div class="podopts">
    <div class="seg" role="group" aria-label="Qui classer"><button data-act="pod-scope" data-s="teams" aria-pressed="${p.scope==='teams'}">Les équipes</button><button data-act="pod-scope" data-s="players" aria-pressed="${p.scope==='players'}">Les joueurs</button></div>
    ${p.scope==='teams' ? basisBar() : `<select class="in" id="pod-team" data-chg="pod-team" aria-label="Groupe à classer"><option value="all">Tous les groupes</option>${teamsInCh().map(t=>`<option value="${t.id}" ${p.team===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}<option value="none" ${p.team==='none'?'selected':''}>Sans équipe</option></select>`}
    <label><input type="checkbox" id="pod-manual" data-chg="pod-manual" ${p.manual?'checked':''}> Révéler au clic (pour animer en direct)</label>
  </div>
  <div class="stage" id="stage">${idleStage(items)}</div>
  <div class="stage-ctl"><button class="btn gold" id="next" hidden>Suivant</button><button class="btn ghost" id="skip" data-act="skip" hidden>Passer l’animation</button><button class="btn ghost" id="replay" data-act="play" hidden>Rejouer</button>${items.length ? `<button class="btn ghost" id="export-btn" data-act="export-video">Exporter en vidéo</button>` : ''}</div>
  <div id="exp"></div>`;
}
function viewParams(){
  const dis = canWrite ? '' : 'disabled', mp = state.maxPlayers || 5;
  return `<div class="params">
  <section class="panel" aria-label="Unité">
    <h2>Unité de mesure</h2>
    <label class="prow"><span><strong>L’application compte en</strong><small>Change les libellés partout (saisie, classements, animations, exports). Les nombres déjà saisis ne sont pas convertis : ils sont simplement lus dans la nouvelle unité. Pour le tour du monde, 1 000 m = 1 km.</small></span>
      <select class="in" data-chg="unit" aria-label="Unité de mesure" ${dis}><option value="pas" ${isM() ? '' : 'selected'}>des pas</option><option value="m" ${isM() ? 'selected' : ''}>des mètres</option></select></label>
  </section>
  <section class="panel" aria-label="Saisie">
    <h2>Saisie</h2>
    <label class="prow"><span><strong>Premier jour de la semaine</strong><small>Utilisé par la saisie par joueur pour afficher et naviguer entre les semaines.</small></span>
      <select class="in" id="wk-start" data-chg="wk-start" aria-label="Premier jour de la semaine" ${dis}>${[1,2,3,4,5,6,0].map(d => `<option value="${d}" ${state.weekStart === d ? 'selected' : ''}>${DOW[d].toLowerCase()}</option>`).join('')}</select></label>
  </section>
  <section class="panel" aria-label="Classement des équipes">
    <h2>Classement des équipes</h2>
    <label class="prow"><span><strong>Critère par défaut</strong><small>Critère appliqué à l’ouverture de l’application, dans les classements et dans les animations. On peut le changer ponctuellement dans ces écrans.</small></span>
      <select class="in" data-chg="basis-def" aria-label="Critère de classement par défaut" ${dis}><option value="coef" ${state.basis !== 'total' && state.basis !== 'avg' ? 'selected' : ''}>Total final compensé (avec le maximum ci-dessous)</option><option value="total" ${state.basis === 'total' ? 'selected' : ''}>Total réel</option><option value="avg" ${state.basis === 'avg' ? 'selected' : ''}>Moyenne par joueur</option></select></label>
    <label class="prow"><span><strong>Nombre maximum de joueurs par équipe</strong><small>Sert au critère « Total final compensé » : total de l’équipe ÷ nombre de joueurs × ce maximum. Avec ${mp} : une équipe de 4 joueurs voit sa moyenne multipliée par ${mp}.</small></span>
      <input class="in num" type="number" min="1" max="99" step="1" inputmode="numeric" value="${mp}" data-chg="maxp" aria-label="Nombre maximum de joueurs par équipe" ${dis}></label>
  </section>
  <section class="panel" aria-label="Montants rapides">
    <h2>Montants rapides</h2>
    <label class="prow"><span><strong>Boutons de saisie rapide</strong><small>Les montants proposés sous chaque jour et dans « Remplir les jours vides ». De 1 à 8 valeurs séparées par un point-virgule, par exemple : 2 000 ; 5 000 ; 10 000 ; 15 000 ; 20 000.</small></span>
      <input class="in" id="presets-in" data-chg="presets" value="${presets().map(fmt).join(' ; ')}" aria-label="Montants rapides de pas" ${dis}></label>
    ${canWrite ? `<div class="row" style="margin-top:12px"><button class="btn ghost sm" data-act="presets-reset">Valeurs par défaut</button></div>` : ''}
  </section>
  ${worldPanel()}
  </div>`;
}
function ensureWorld(){ if (!state.world) state.world = defaultWorld(); return state.world; }
function worldPanel(){
  const w = getWorld(), R = buildRoute(w), sk = strideKm(w, R), dis = canWrite ? '' : 'disabled', n = w.cities.length;
  const fm = v => (Math.round(v * 100) / 100).toString().replace('.', ',');
  const rows = w.cities.map((c, i) => `<li class="wc">
    <span class="wn" aria-hidden="true">${i + 1}</span>
    <input class="in" data-chg="w-name" data-id="${i}" value="${esc(c.name)}" aria-label="Nom de l’étape ${i + 1}" maxlength="40" ${dis}>
    <input class="in num" type="number" step="0.01" min="-90" max="90" data-chg="w-lat" data-id="${i}" value="${c.lat}" aria-label="Latitude de ${esc(c.name)}" ${dis}>
    <input class="in num" type="number" step="0.01" min="-180" max="180" data-chg="w-lon" data-id="${i}" value="${c.lon}" aria-label="Longitude de ${esc(c.name)}" ${dis}>
    <span class="wd">${i ? fmt(R.legs[i - 1]) + ' km' : 'Départ'}</span>
    ${canWrite ? `<span class="wb"><button class="btn ghost sm" data-act="w-up" data-id="${i}" aria-label="Monter ${esc(c.name)}" ${i ? '' : 'disabled'}>↑</button><button class="btn ghost sm" data-act="w-down" data-id="${i}" aria-label="Descendre ${esc(c.name)}" ${i < n - 1 ? '' : 'disabled'}>↓</button><button class="btn ghost sm" data-act="w-del" data-id="${i}" aria-label="Retirer ${esc(c.name)}" ${n > 2 ? '' : 'disabled'}>✕</button></span>` : ''}
  </li>`).join('');
  const opts = CITY_DB.slice().sort((a, b) => a[0].localeCompare(b[0], 'fr')).map(c => `<option value="${esc(c[0])}">${esc(c[0])}</option>`).join('');
  const need = sk > 0 ? Math.round(R.L / sk / 1000) * 1000 : 0;
  return `<section class="panel world" aria-label="Réglages du tour du monde">
    <h2>Réglages du tour du monde <small>${n} étapes · ${fmt(R.L)} km</small></h2>
    <div class="wh" aria-hidden="true"><span></span><span>Étape</span><span>Latitude</span><span>Longitude</span><span>Distance</span><span></span></div>
    <ol class="wlist">${rows}</ol>
    ${canWrite ? `<div class="row wadd"><select class="in" id="w-pick" aria-label="Ville à ajouter">${opts}<option value="__custom">Autre lieu (coordonnées à saisir)…</option></select>
      <button class="btn sm" data-act="w-add" ${n >= 16 ? 'disabled' : ''}>Ajouter à la fin du parcours</button>
      <button class="btn ghost sm" data-act="w-reset">${armed === 'w-reset' ? 'Confirmer la réinitialisation' : 'Parcours et conversion par défaut'}</button></div>` : ''}
    ${isM() ? `<p class="muted wsum">Les valeurs sont saisies en mètres : 1 km = 1 000 m, aucune conversion à régler. Il faut ${fmt(Math.round(R.L * 1000))} m pour finir le parcours.</p>` : `<fieldset class="wconv"><legend>Conversion des pas en kilomètres</legend>
      <label class="wmode"><input type="radio" name="wmode" data-chg="w-mode" value="ratio" ${w.mode === 'ratio' ? 'checked' : ''} ${dis}> Caler sur le trajet :
        <input class="in num" type="number" min="1" step="1000" data-chg="w-ref" value="${w.refSteps}" aria-label="Nombre de pas de référence" ${dis}> pas =
        <input class="in num" type="number" min="0.1" step="1" data-chg="w-pct" value="${w.refPct}" aria-label="Part du trajet en pourcentage" ${dis}> % du trajet</label>
      <label class="wmode"><input type="radio" name="wmode" data-chg="w-mode" value="metres" ${w.mode === 'metres' ? 'checked' : ''} ${dis}> Longueur d’un pas :
        <input class="in num" type="number" min="0.01" step="0.05" data-chg="w-m" value="${w.m}" aria-label="Longueur d’un pas en mètres" ${dis}> m</label>
      <p class="muted wsum">1 pas = ${fm(sk * 1000)} m · il faut environ ${fmt(need)} pas pour finir le parcours.</p>
    </fieldset>`}
  </section>`;
}
function idleStage(items){
  if (!items.length) return `<div class="stage-idle"><h2>Le podium attend ses champions</h2><p>Ajoute des joueurs, saisis leurs ${ul()}, puis reviens lancer l’animation.</p></div>`;
  return `<div class="stage-idle"><h2>Prêt pour la remise des prix ?</h2>
    <p>${items.length} ${ui.pod.scope==='teams'?'équipe'+(items.length>1?'s':''):'joueur'+(items.length>1?'s':'')} en lice. Style choisi : ${esc(curScene().name)}. On commence par la troisième place, puis la deuxième, puis la première, et le reste du classement arrive en tableau.</p>
    <button class="btn big gold" data-act="play">Lancer l’animation</button></div>`;
}
const CROWN = `<svg class="crown" viewBox="0 0 48 34" aria-hidden="true"><path d="M3 30 L7 9 L17 20 L24 4 L31 20 L41 9 L45 30 Z" fill="#F5B700" stroke="#FFE08A" stroke-width="2" stroke-linejoin="round"/><circle cx="7" cy="8" r="3" fill="#FFE08A"/><circle cx="24" cy="3.5" r="3" fill="#FFE08A"/><circle cx="41" cy="8" r="3" fill="#FFE08A"/></svg>`;
function buildStage(items){
  const top = items.slice(0,3), rest = items.slice(3);
  const order = [1,0,2].filter(i => top[i]);
  return `<p class="stage-msg" id="stage-msg" aria-live="polite"></p>
  <div class="podium">${order.map(i => { const x = top[i]; return `<div class="slot p${i+1}" data-i="${i}">
    <div class="pcard">${i===0?CROWN:''}${x.logo?`<img class="plogo" src="${x.logo}" alt="" style="--c:${x.col}">`:''}<div class="pname">${esc(x.name)}</div><div class="psub">${esc(x.sub)}</div><div class="pval"><span class="cnt" data-v="${x.value}">0</span><small>${x.unit}</small></div></div>
    <div class="pblock"><span>${i+1}</span></div></div>`; }).join('')}</div>
  ${rest.length ? `<div class="rest" id="rest" hidden><h3>Le reste du peloton</h3><table><thead><tr><th>Rang</th><th>${ui.pod.scope==='teams'?'Équipe':'Joueur'}</th><th>${ui.pod.scope==='teams'?'Joueurs':'Équipe'}</th><th class="r">${valHdr()}</th></tr></thead><tbody>
    ${rest.map((x,k) => `<tr class="rrow"><td>${k+4}</td><td class="nm">${x.logo?`<img class="tlogo-s" src="${x.logo}" alt="">`:''}${esc(x.name)}</td><td>${esc(x.sub)}</td><td class="r">${fmt(x.value)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}
let run = 0, playing = false, ctl = {skip:false, wake:null};
function pause(ms){
  return new Promise(res => {
    if (ctl.skip){ res(); return; }
    const manual = ui.pod.manual, nb = $('#next'); let t;
    if (manual && nb) nb.hidden = false;
    const done = () => { clearTimeout(t); ctl.wake = null; if (nb) nb.hidden = true; res(); };
    ctl.wake = done;
    if (!manual) t = setTimeout(done, ms);
  });
}
function countTo(el, target, ms){
  if (ctl.skip || REDUCED){ el.textContent = fmt(target); return; }
  const t0 = performance.now();
  const step = t => { const k = Math.min(1, (t - t0) / ms); el.textContent = fmt(target * (1 - Math.pow(1 - k, 3))); if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = fmt(target); };
  requestAnimationFrame(step);
}
async function play(){
  const items = podiumItems(); if (!items.length) return;
  const my = ++run; playing = true; ctl = {skip:false, wake:null};
  const stage = $('#stage'); stage.innerHTML = buildStage(items);
  $('#skip').hidden = false; $('#replay').hidden = true; $('#next').hidden = true;
  { const eb = $('#export-btn'); if (eb) eb.hidden = true; }
  const say = t => { const m = $('#stage-msg'); if (m) m.textContent = t; };
  const live = () => my === run;
  const teams = ui.pod.scope === 'teams';
  const tease = teams
    ? ['Et l’équipe gagnante est…', 'Sur la deuxième marche…', 'Sur la troisième marche…']
    : ['Et le grand gagnant est…', 'En deuxième position…', 'Sur la troisième marche…'];
  say('Roulement de tambour…');
  await pause(1600); if (!live()) return;
  for (const i of [2,1,0]){
    const slot = $(`.slot[data-i="${i}"]`); if (!slot) continue;
    say(tease[i]); await pause(i === 0 ? 2200 : 1500); if (!live()) return;
    slot.classList.add('in');
    const cnt = $('.cnt', slot); countTo(cnt, +cnt.dataset.v, i === 0 ? 2000 : 1400);
    const x = items[i];
    setTimeout(() => { if (live() && !ctl.skip){ const r = $('.pcard', slot).getBoundingClientRect(); if (i === 0){ bigConfetti(x.col); } else burst(r.left + r.width/2, r.top + 20, 60, [x.col, '#F5B700', '#FFFFFF']); } }, REDUCED ? 0 : 450);
    if (!ctl.skip) await pause(i === 0 ? 3200 : 2300); if (!live()) return;
    if (ui.pod.manual && i !== 0) { /* le clic suivant lance l’annonce suivante */ }
  }
  const w0 = items[0];
  if (teams && w0.members && w0.members.length){
    const mem = w0.members.length > 24 ? w0.members.slice(0, 23).concat(`+ ${w0.members.length - 23} autres`) : w0.members;
    const box = document.createElement('div'); box.className = 'champ'; box.id = 'champ';
    box.innerHTML = `${w0.logo ? `<img class="plogo" src="${w0.logo}" alt="" style="--c:${w0.col}">` : ''}<h3>${esc(w0.name)}</h3><p class="csub">Équipe championne · bravo à :</p><div class="cpills">${mem.map(m => `<span class="cpill">${esc(m)}</span>`).join('')}</div>`;
    const pd = $('.podium'); if (pd) pd.insertAdjacentElement('afterend', box);
    say('Bravo à l’équipe championne !'); if (!ctl.skip) bigConfetti(w0.col);
    for (const pl of $$('.cpill', box)){ pl.classList.add('in'); if (!ctl.skip && !REDUCED) await new Promise(s2 => setTimeout(s2, 260)); if (!live()) return; }
    if (!ctl.skip) await pause(2200); if (!live()) return;
  }
  const rest = $('#rest');
  if (rest){
    say('Le reste du peloton'); rest.hidden = false;
    const rows = $$('.rrow', rest), gap = ctl.skip ? 0 : Math.min(160, 3000 / rows.length);
    for (const r of rows){ r.classList.add('in'); if (gap && !REDUCED) await new Promise(s => setTimeout(s, gap)); if (!live()) return; }
  }
  say('Bravo à tous les participants !');
  playing = false; $('#skip').hidden = true; $('#next').hidden = true; $('#replay').hidden = false;
  { const eb = $('#export-btn'); if (eb) eb.hidden = false; }
  if (pendingRemote){ const p = pendingRemote; pendingRemote = null; state = p; }
}

/* ---------- Confettis ---------- */
const cv = $('#confetti'), cx = cv.getContext('2d'); let parts = [], raf = 0;
function sizeCv(){ const r = window.devicePixelRatio || 1; cv.width = innerWidth * r; cv.height = innerHeight * r; cx.setTransform(r,0,0,r,0,0); }
addEventListener('resize', sizeCv); sizeCv();
function burst(x, y, n, colors, spread = Math.PI * 1.3, angle = -Math.PI / 2, power = 11){
  if (REDUCED) return;
  for (let i = 0; i < n; i++){
    const a = angle + (Math.random() - .5) * spread, v = power * (.45 + Math.random() * .75);
    parts.push({x, y, vx:Math.cos(a)*v, vy:Math.sin(a)*v, w:6+Math.random()*6, h:4+Math.random()*6, r:Math.random()*6, vr:(Math.random()-.5)*.4, c:colors[i % colors.length], life:0});
  }
  if (!raf) raf = requestAnimationFrame(tick);
}
function bigConfetti(col){
  const cols = ['#F5B700','#FFE08A','#FFFFFF', col, '#3AA0E8','#E0457B'];
  burst(innerWidth*.2, innerHeight*.75, 90, cols, Math.PI*.9, -Math.PI*.38, 17);
  burst(innerWidth*.8, innerHeight*.75, 90, cols, Math.PI*.9, -Math.PI*.62, 17);
  setTimeout(() => burst(innerWidth*.5, innerHeight*.35, 120, cols, Math.PI*2, 0, 9), 500);
  setTimeout(() => { burst(innerWidth*.3, innerHeight*.2, 60, cols, Math.PI*2, 0, 7); burst(innerWidth*.7, innerHeight*.2, 60, cols, Math.PI*2, 0, 7); }, 1100);
}
function tick(){
  cx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter(p => p.y < innerHeight + 30 && p.life < 260);
  for (const p of parts){
    p.life++; p.vy += .3; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
    cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.globalAlpha = Math.min(1, (260 - p.life) / 60);
    cx.fillStyle = p.c; cx.fillRect(-p.w/2, -p.h/2, p.w, p.h); cx.restore();
  }
  raf = parts.length ? requestAnimationFrame(tick) : 0;
  if (!raf) cx.clearRect(0, 0, innerWidth, innerHeight);
}

/* ---------- Scènes canvas : aperçu, animations et export vidéo ---------- */
const VW = 1280, VH = 720;
const FD = '"Bricolage Grotesque","Trebuchet MS",sans-serif', FB = '"Figtree",system-ui,sans-serif';
const clamp01 = k => Math.max(0, Math.min(1, k));
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = k => 1 - Math.pow(1 - k, 3);
const easeInOut = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const easeBack = k => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
const MIMES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
const pickMime = () => (window.MediaRecorder && MediaRecorder.isTypeSupported) ? (MIMES.find(m => MediaRecorder.isTypeSupported(m)) || '') : '';
const canRecord = !!(window.MediaRecorder && window.HTMLCanvasElement && HTMLCanvasElement.prototype.captureStream);
let expBlob = null, expExt = 'webm', expRun = 0;
const MEDAL = ['#F5B700', '#B8C4CE', '#CD8B55'];
const PLACE_LBL = ['1re place', '2e place', '3e place'];
const SLOT = {0:{dx:0, h:250, col:'#F5B700'}, 1:{dx:-310, h:180, col:'#B8C4CE'}, 2:{dx:310, h:128, col:'#CD8B55'}};
const BASE = 640, BW = 270;
const DOCKX = {2: VW/2 - 370, 1: VW/2, 0: VW/2 + 370};

/* ----- Outils de dessin ----- */
let lastFit = 20;
function setFont(c, w, s, f){ c.font = `${w} ${s}px ${f}`; }
function fitText(c, str, maxW, w, start, min, f){
  let s = start; setFont(c, w, s, f);
  while (s > min && c.measureText(str).width > maxW){ s -= 2; setFont(c, w, s, f); }
  lastFit = s;
  if (c.measureText(str).width <= maxW) return str;
  let t = str; while (t.length > 1 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
function txt(c, str, x, y, w, size, f, color, align){ setFont(c, w, size, f); c.fillStyle = color; c.textAlign = align || 'center'; c.textBaseline = 'alphabetic'; c.fillText(str, x, y); }
function fit(c, str, x, y, maxW, w, start, min, f, color, align){ const s = fitText(c, str, maxW, w, start, min, f); txt(c, s, x, y, w, lastFit, f, color, align); }
const CROWN_PATH = new Path2D('M3 30 L7 9 L17 20 L24 4 L31 20 L41 9 L45 30 Z');
function drawCrown(c, x, y, w){
  const s = w / 48; c.save(); c.translate(x - w/2, y); c.scale(s, s);
  c.fillStyle = '#F5B700'; c.strokeStyle = '#FFE08A'; c.lineWidth = 2; c.lineJoin = 'round';
  c.fill(CROWN_PATH); c.stroke(CROWN_PATH);
  c.fillStyle = '#FFE08A'; [[7,8],[24,3.5],[41,8]].forEach(([a,b]) => { c.beginPath(); c.arc(a, b, 3, 0, 7); c.fill(); });
  c.restore();
}
function drawBg(c){
  c.globalAlpha = 1; c.fillStyle = '#0E2236'; c.fillRect(0, 0, VW, VH);
  const g = c.createRadialGradient(VW/2, -70, 0, VW/2, -70, VW * .75);
  g.addColorStop(0, 'rgba(245,183,0,.28)'); g.addColorStop(1, 'rgba(245,183,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, VW, VH);
}
function drawBrand(c){
  c.globalAlpha = 1; c.fillStyle = '#FFFFFF'; c.beginPath(); c.roundRect(36, 28, 236, 40, 6); c.fill();
  c.strokeStyle = '#0F2231'; c.lineWidth = 2; c.stroke();
  txt(c, 'CC2S Kit École', 154, 56, 800, 22, FD, '#0F2231', 'center');
}
function badge(c, x, y, r, rank, a){
  c.save(); c.globalAlpha = a; c.fillStyle = MEDAL[rank]; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 2; c.stroke();
  txt(c, String(rank + 1), x, y + r * .36, 800, r * 1.1, FD, '#0F2231', 'center'); c.restore();
}
function dockTile(c, cx, cy, p, item, a){
  const w = 340, h = 92; c.save(); c.globalAlpha *= a;
  c.fillStyle = 'rgba(255,255,255,.09)'; c.beginPath(); c.roundRect(cx - w/2, cy - h/2, w, h, 14); c.fill();
  c.fillStyle = MEDAL[p.i]; c.beginPath(); c.roundRect(cx - w/2, cy - h/2, 8, h, [14, 0, 0, 14]); c.fill();
  txt(c, String(p.i + 1), cx - w/2 + 44, cy + 14, 800, 44, FD, MEDAL[p.i], 'center');
  const lg = item.logo && drawLogo(c, item.logo, cx - w/2 + 96, cy, 27, item.col), tx = cx - w/2 + (lg ? 134 : 80);
  fit(c, item.name, tx, cy - 6, lg ? 190 : 244, 700, 26, 15, FD, '#F4F8FB', 'left');
  txt(c, `${fmt(item.value)} ${item.unit}`, tx, cy + 26, 500, 22, FB, '#9FB4C5', 'left');
  c.restore();
}

/* ----- Logos et page « équipe championne » ----- */
const IMGS = new Map();
function imgOf(url){
  if (!url) return null;
  let e = IMGS.get(url);
  if (!e){ e = {im: new Image(), ok: false}; e.im.onload = () => { e.ok = true; }; e.im.src = url; IMGS.set(url, e); }
  if (!e.ok && e.im.complete && e.im.naturalWidth > 0) e.ok = true;
  return e.ok ? e.im : null;
}
function preloadLogos(items){
  return Promise.all(items.filter(x => x.logo).map(x => new Promise(res => {
    imgOf(x.logo); const e = IMGS.get(x.logo); if (e.ok || e.im.complete) return res();
    e.im.addEventListener('load', res); e.im.addEventListener('error', res); setTimeout(res, 2500);
  })));
}
function drawLogo(c, url, cx, cy, r, ring){
  const im = imgOf(url); if (!im) return false;
  c.save(); c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill();
  c.save(); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.clip();
  const k = Math.min(2 * r * .88 / im.width, 2 * r * .88 / im.height); c.drawImage(im, cx - im.width * k / 2, cy - im.height * k / 2, im.width * k, im.height * k);
  c.restore();
  if (ring){ c.strokeStyle = ring; c.lineWidth = Math.max(2, r * .11); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke(); }
  c.restore(); return true;
}
function champLayout(c, names, maxW, availH){
  for (let f = 30; f >= 15; f -= 2){
    setFont(c, 700, f, FD); const ph = f * 1.55, gap = 10, rows = [[]], ws = [];
    let x = 0; const wd = names.map(n => c.measureText(n).width + f * 1.3);
    wd.forEach((w, i) => { if (x + w > maxW && rows[rows.length - 1].length){ rows.push([]); x = 0; } rows[rows.length - 1].push(i); x += w + gap; });
    if (rows.length * (ph + gap) <= availH || f === 15) return {f, ph, gap, rows, wd};
  }
}
function drawChamp(c, tl, t){
  const ch = tl.champ; if (!ch || t < ch.start || t >= ch.start + ch.dur) return;
  const lt = t - ch.start, a = Math.min(clamp01(lt / .45), clamp01((ch.dur - lt) / .45)), it = tl.top[0], dy = it.logo ? 46 : 14;
  c.save(); c.globalAlpha = a;
  const kk = easeBack(clamp01(lt / .7));
  c.save(); c.translate(VW/2, 100 + dy * .6); c.scale(kk, kk); drawCrown(c, 0, -26, 58); c.restore();
  if (it.logo){ c.save(); c.translate(VW/2, 178 + dy * .6); c.scale(kk, kk); drawLogo(c, it.logo, 0, 0, 54, '#F5B700'); c.restore(); }
  txt(c, 'ÉQUIPE CHAMPIONNE', VW/2, 270 + dy, 800, 22, FD, '#F5B700', 'center');
  c.save(); c.shadowColor = 'rgba(245,183,0,.45)'; c.shadowBlur = 26;
  fit(c, it.name, VW/2, 334 + dy, 1020, 800, 66, 30, FD, '#F4F8FB', 'center'); c.restore();
  txt(c, `${fmt(it.value)} ${it.unit}`, VW/2, 372 + dy, 600, 26, FB, '#9FB4C5', 'center');
  const all = it.members, names = all.length > 24 ? all.slice(0, 23).concat(`+ ${all.length - 23} autres`) : all;
  txt(c, 'Bravo à :', VW/2, 424 + dy, 700, 26, FD, '#F4F8FB', 'center');
  const y0 = 446 + dy, L = champLayout(c, names, 1040, VH - 62 - y0);
  L.rows.forEach((row, r) => {
    const tot = row.reduce((s2, i) => s2 + L.wd[i], 0) + (row.length - 1) * L.gap; let x = (VW - tot) / 2;
    row.forEach(i => {
      const w = L.wd[i], k = clamp01((lt - (1.3 + i * .28)) / .35), cy = y0 + r * (L.ph + L.gap) + L.ph / 2;
      if (k > 0){
        const sc = .5 + .5 * easeBack(k); c.save(); c.globalAlpha = a * Math.min(1, k * 2); c.translate(x + w / 2, cy); c.scale(sc, sc);
        c.fillStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.roundRect(-w / 2, -L.ph / 2, w, L.ph, L.ph / 2); c.fill();
        c.strokeStyle = i >= 23 && all.length > 24 ? 'rgba(255,255,255,.3)' : 'rgba(245,183,0,.75)'; c.lineWidth = 2; c.stroke();
        txt(c, names[i], 0, L.f * .35, 700, L.f, FD, '#F4F8FB', 'center'); c.restore();
      }
      x += w + L.gap;
    });
  });
  c.restore();
}
function makeEvents(tl, S){
  const ev = tl.scene.events(tl, S);
  if (tl.champ){ const col = tl.top[0].col; evConfetti(ev, S, tl.champ.start + .35, VW/2, 300, col, true); evConfetti(ev, S, tl.champ.start + 2.4, VW/2, 300, col, true); }
  return ev;
}

/* ----- Textes et calendrier communs ----- */
function teaseTexts(){
  return ui.pod.scope === 'teams'
    ? ['Et l’équipe gagnante est…', 'En deuxième position…', 'En troisième position…']
    : ['Et le grand gagnant est…', 'En deuxième position…', 'En troisième position…'];
}
function captionText(){
  const p = ui.period, f = d => d.split('-').reverse().join('/');
  let s = (multiCh() && chId() !== 'all' ? (chOf(chId()) || {name:''}).name + ' · ' : '') + (ui.pod.scope === 'teams'
    ? 'Classement des équipes · ' + (ui.basis === 'avg' ? 'moyenne par joueur' : ui.basis === 'total' ? (isM() ? 'total réel en mètres' : 'total réel des pas') : `total final compensé (total ÷ joueurs × ${state.maxPlayers || 5})`)
    : 'Classement des joueurs' + (ui.pod.team === 'all' ? '' : ' · ' + (ui.pod.team === 'none' ? 'Sans équipe' : (teamOf(ui.pod.team) || {name:''}).name)));
  if (p.from || p.to) s += ' · ' + (p.from && p.to ? `du ${f(p.from)} au ${f(p.to)}` : p.from ? `depuis le ${f(p.from)}` : `jusqu’au ${f(p.to)}`);
  return s;
}
function headline(tl, t, intro){
  let m = intro;
  tl.places.forEach(p => { if (t >= p.tease) m = tl.tease[p.i]; });
  const w = tl.places.find(p => p.i === 0);
  if (w && t >= w.reveal + 1.2) m = 'Félicitations !';
  return m;
}
function baseTL(items, scene){
  return {scene, items, top: items.slice(0, 3), restItems: items.slice(3), places: [], rest: [], tease: teaseTexts(), caption: captionText(), cues: []};
}
function finishTL(tl, sceneEnd, addHold){
  const rest = tl.restItems, w0 = tl.top[0];
  if (ui.pod.scope === 'teams' && w0 && w0.members && w0.members.length){ const n = Math.min(w0.members.length, 24); tl.champ = {start: sceneEnd, dur: 2.6 + n * .28 + 2.4}; }
  else if (!rest.length && addHold) sceneEnd += 2.4;
  tl.sceneEnd = sceneEnd; let cur = sceneEnd + (tl.champ ? tl.champ.dur : 0);
  for (let k = 0; k < rest.length; k += 8){
    const rows = rest.slice(k, k + 8), dur = 1.2 + rows.length * .28 + 2.0;
    tl.rest.push({start: cur, dur, rows, offset: k}); cur += dur;
  }
  tl.endStart = cur; tl.total = rest.length ? cur + 2.4 : cur;
  tl.cues = tl.places.map(p => p.cue != null ? p.cue : p.reveal - .01).sort((a, b) => a - b);
  if (rest.length || tl.champ) tl.cues.push(sceneEnd - .45);
  if (tl.champ && rest.length) tl.cues.push(sceneEnd + tl.champ.dur - .45);
  return tl;
}
function drawRestPage(c, tl, t, pg){
  const lt = t - pg.start, a = Math.min(clamp01(lt / .4), clamp01((pg.dur - lt) / .4));
  c.save(); c.globalAlpha = a;
  const teams = ui.pod.scope === 'teams';
  txt(c, 'Le reste du peloton', VW/2, 128, 700, 48, FD, '#F4F8FB', 'center');
  const hdr = '#9FB4C5';
  txt(c, 'RANG', 190, 186, 600, 18, FB, hdr, 'left');
  txt(c, teams ? 'ÉQUIPE' : 'JOUEUR', 270, 186, 600, 18, FB, hdr, 'left');
  txt(c, teams ? 'JOUEURS' : 'ÉQUIPE', 770, 186, 600, 18, FB, hdr, 'left');
  txt(c, valHdr().toUpperCase(), 1090, 186, 600, 18, FB, hdr, 'right');
  c.strokeStyle = 'rgba(255,255,255,.2)'; c.lineWidth = 1; c.beginPath(); c.moveTo(170, 198); c.lineTo(1110, 198); c.stroke();
  const anyLogo = pg.rows.some(x => x.logo);
  pg.rows.forEach((x, r) => {
    const k = clamp01((lt - (.7 + r * .28)) / .35); if (k <= 0) return;
    const y = 250 + r * 56 + (1 - k) * 14;
    c.save(); c.globalAlpha = a * k;
    txt(c, String(pg.offset + r + 4), 190, y, 700, 28, FD, '#F4F8FB', 'left');
    if (anyLogo && x.logo) drawLogo(c, x.logo, 252, y - 9, 16, x.col);
    fit(c, x.name, anyLogo ? 282 : 270, y, anyLogo ? 448 : 460, 600, 28, 18, FB, '#F4F8FB', 'left');
    fit(c, x.sub, 770, y, 215, 500, 24, 14, FB, '#9FB4C5', 'left');
    txt(c, fmt(x.value), 1090, y, 700, 28, FD, '#F4F8FB', 'right');
    c.strokeStyle = 'rgba(255,255,255,.1)'; c.beginPath(); c.moveTo(170, y + 16); c.lineTo(1110, y + 16); c.stroke();
    c.restore();
  });
  c.restore();
}

/* ----- Confettis et étincelles ----- */
function vburst(S, x, y, n, cols, spread, angle, power){
  if (S.calm) return;
  for (let i = 0; i < n; i++){
    const a = angle + (Math.random() - .5) * spread, v = power * (.45 + Math.random() * .75);
    S.parts.push({x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 7 + Math.random() * 7, h: 5 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: cols[i % cols.length], life: 0});
  }
}
function vfire(S, x, y, col, n, power){
  if (S.calm) return;
  for (let i = 0; i < n; i++){
    const a = Math.random() * Math.PI * 2, v = power * (.35 + Math.random() * .75);
    S.parts.push({k:'s', x, y, px:x, py:y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: i % 3 === 0 ? '#FFFFFF' : col, life: 0, max: 70 + Math.random() * 50});
  }
}
function evConfetti(ev, S, at, x, y, col, big){
  if (!big){ ev.push({t: at, fn: () => vburst(S, x, y, 60, [col, '#F5B700', '#FFFFFF'], Math.PI * 1.3, -Math.PI / 2, 11)}); return; }
  const cols = ['#F5B700', '#FFE08A', '#FFFFFF', col, '#3AA0E8', '#E0457B'];
  ev.push({t: at, fn: () => { vburst(S, VW * .2, VH * .75, 90, cols, Math.PI * .9, -Math.PI * .38, 17); vburst(S, VW * .8, VH * .75, 90, cols, Math.PI * .9, -Math.PI * .62, 17); }});
  ev.push({t: at + .5, fn: () => vburst(S, VW * .5, VH * .35, 120, cols, Math.PI * 2, 0, 9)});
  ev.push({t: at + 1.1, fn: () => { vburst(S, VW * .3, VH * .2, 60, cols, Math.PI * 2, 0, 7); vburst(S, VW * .7, VH * .2, 60, cols, Math.PI * 2, 0, 7); }});
}
function stepConfetti(c, S, ticks){
  const arr = S.parts, drag = Math.pow(.985, ticks), sd = Math.pow(.972, ticks);
  for (let i = arr.length - 1; i >= 0; i--){
    const p = arr[i]; p.life += ticks;
    if (p.k === 's'){
      if (p.life > p.max){ arr.splice(i, 1); continue; }
      p.vy += .07 * ticks; p.vx *= sd; p.vy *= sd; p.px = p.x; p.py = p.y; p.x += p.vx * ticks; p.y += p.vy * ticks;
      c.save(); c.globalAlpha = clamp01((p.max - p.life) / 35); c.strokeStyle = p.c; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(p.px, p.py); c.lineTo(p.x, p.y); c.stroke(); c.restore(); continue;
    }
    p.vy += .3 * ticks; p.vx *= drag; p.vy *= drag; p.x += p.vx * ticks; p.y += p.vy * ticks; p.r += p.vr * ticks;
    if (p.y > VH + 30 || p.life > 260){ arr.splice(i, 1); continue; }
    c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.globalAlpha = Math.min(1, (260 - p.life) / 60); c.fillStyle = p.c; c.fillRect(-p.w/2, -p.h/2, p.w, p.h); c.restore();
  }
}

/* ===== Scène 1 : Podium ===== */
function buildPodium(items){
  const tl = baseTL(items, SCENES.podium); let cur = 2.0;
  for (const i of [2, 1, 0]) if (tl.top[i]){
    const reveal = cur + (i === 0 ? 2.4 : 1.6);
    tl.places.push({i, tease: cur, reveal, dur: i === 0 ? 2.2 : 1.5});
    cur = reveal + (i === 0 ? 3.8 : 2.5);
  }
  return finishTL(tl, cur, true);
}
function eventsPodium(tl, S){
  const ev = [];
  tl.places.forEach(p => { const sl = SLOT[p.i]; evConfetti(ev, S, p.reveal + .45, VW/2 + sl.dx, BASE - sl.h - 110, tl.top[p.i].col, p.i === 0); });
  return ev;
}
function drawPodiumScene(c, tl, t, alpha, S){
  c.globalAlpha = alpha;
  let msg = 'Roulement de tambour…';
  tl.places.forEach(p => { if (t >= p.tease) msg = tl.tease[p.i]; });
  const last = tl.places[tl.places.length - 1];
  if (!tl.rest.length && !tl.champ && t >= last.reveal + 3.0) msg = 'Bravo à tous les participants !';
  txt(c, msg, VW/2, 128, 700, 48, FD, '#F4F8FB', 'center');
  if (t < tl.places[0].tease){
    for (let k = 0; k < 3; k++){ const r = 7 + 5 * Math.max(0, Math.sin(t * 7 - k * 1.1)); c.fillStyle = '#F5B700'; c.beginPath(); c.arc(VW/2 - 36 + k * 36, 186, r, 0, 7); c.fill(); }
  }
  tl.places.forEach(p => {
    if (t < p.reveal) return;
    const sl = SLOT[p.i], cx = VW/2 + sl.dx, item = tl.top[p.i];
    const k = clamp01((t - p.reveal) / 0.7), h = sl.h * easeBack(k);
    c.globalAlpha = alpha; c.fillStyle = sl.col; c.beginPath(); c.roundRect(cx - BW/2, BASE - h, BW, Math.max(h, 0), [14, 14, 0, 0]); c.fill();
    if (k > .55) txt(c, String(p.i + 1), cx, BASE - sl.h + 82, 800, 76, FD, '#0F2231', 'center');
    const k2 = clamp01((t - p.reveal - .25) / .6);
    if (k2 > 0){
      c.save(); c.globalAlpha = alpha * clamp01(k2 * 1.6);
      const sc = .85 + .15 * easeBack(k2); c.translate(cx, BASE - sl.h - 20); c.scale(sc, sc);
      if (p.i === 0){ c.shadowColor = 'rgba(245,183,0,' + (.35 + .25 * Math.sin(t * 2.4)) + ')'; c.shadowBlur = 26; }
      const v = item.value * easeOut(clamp01((t - p.reveal) / p.dur));
      txt(c, `${fmt(v)} ${item.unit}`, 0, 0, 700, 32, FD, '#F4F8FB', 'center');
      c.shadowBlur = 0;
      fit(c, item.sub, 0, -42, 300, 500, 24, 16, FB, '#9FB4C5', 'center');
      if (p.i === 0) c.shadowBlur = 24;
      fit(c, item.name, 0, -84, 310, 700, p.i === 0 ? 46 : 38, 22, FD, '#F4F8FB', 'center');
      c.shadowBlur = 0;
      const lgo = item.logo && drawLogo(c, item.logo, 0, p.i === 0 ? -162 : -150, p.i === 0 ? 30 : 26, MEDAL[p.i]);
      if (p.i === 0) drawCrown(c, 0, lgo ? -228 : -170, 54);
      c.restore();
    }
  });
}

/* ===== Course (coureurs) et Barres en direct : même calendrier ===== */
function buildRace(items, scene, raceStart, raceDur){
  const tl = baseTL(items, scene);
  tl.lanes = items.slice(0, 8); tl.raceStart = raceStart; tl.raceDur = raceDur;
  tl.wob = tl.lanes.map((_, k) => Math.sin(k * 12.9898 + 1.7) * .14);
  const ord = tl.lanes.map((_, k) => k).sort((a, b) => Math.sin(a * 91.7 + .3) - Math.sin(b * 91.7 + .3));
  tl.row = []; ord.forEach((k, r) => { tl.row[k] = r; });
  let cur = raceStart + raceDur + .9;
  for (const i of [2, 1, 0]) if (tl.top[i]){
    const reveal = cur + 1.6; tl.places.push({i, tease: cur, reveal, dur: 1.5}); cur = reveal + (i === 0 ? 3.8 : 2.2);
  }
  return finishTL(tl, cur, true);
}
const raceU = (tl, t) => { const u = clamp01((t - tl.raceStart) / tl.raceDur); return u * u * (3 - 2 * u); };
const raceG = (tl, k, u) => u + tl.wob[k] * Math.sin(Math.PI * u);
function eventsRace(tl, S){
  const ev = [];
  tl.places.forEach(p => evConfetti(ev, S, p.reveal + .4, p.i === 1 ? VW * .35 : VW * .65, 330, tl.top[p.i].col, p.i === 0));
  return ev;
}
function drawRunner(c, x, y, s, col, phase, moving){
  c.save(); c.translate(x, y); c.lineCap = 'round'; c.lineJoin = 'round';
  const L1 = s * .22, L2 = s * .22, lw = s * .13;
  [0, Math.PI].forEach(off => {
    const a = moving ? Math.sin(phase + off) : 0, th = a * .9, kx = Math.sin(th) * L1, ky = Math.cos(th) * L1;
    const sh = th - (moving ? (a > 0 ? .25 : .95) : 0);
    c.strokeStyle = off ? '#C8D4DD' : '#F4F8FB'; c.lineWidth = lw;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(kx, ky); c.lineTo(kx + Math.sin(sh) * L2, ky + Math.cos(sh) * L2); c.stroke();
  });
  c.strokeStyle = col; c.lineWidth = s * .22; c.beginPath(); c.moveTo(0, 0); c.lineTo(s * .08, -s * .36); c.stroke();
  [0, Math.PI].forEach(off => {
    const a = moving ? Math.sin(phase + off + Math.PI) : -.3;
    c.strokeStyle = '#F2C9A5'; c.lineWidth = lw * .8;
    c.beginPath(); c.moveTo(s * .08, -s * .32); c.lineTo(s * .08 + Math.sin(a * 1.1) * s * .26, -s * .32 + Math.cos(a * 1.1) * s * .2); c.stroke();
  });
  c.fillStyle = '#F2C9A5'; c.beginPath(); c.arc(s * .12, -s * .5, s * .11, 0, 7); c.fill();
  c.restore();
}
function drawCourse(c, tl, t, alpha, S){
  const L = tl.lanes, K = L.length, x0 = 310, x1 = 1170, top = 172, lh = Math.min(68, 470 / K), max = Math.max(1, L[0].value);
  c.globalAlpha = alpha;
  let msg = t < 1.5 ? 'À vos marques…' : t < 3 ? 'Prêts ?' : 'Partez !';
  if (t >= tl.raceStart + tl.raceDur) msg = 'Sur la ligne d’arrivée…';
  txt(c, headline(tl, t, msg), VW/2, 118, 700, 46, FD, '#F4F8FB', 'center');
  for (let r = 0; r < K; r++){ c.fillStyle = r % 2 ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.075)'; c.fillRect(40, top + r * lh, VW - 80, lh); }
  tl.places.forEach(p => { if (t >= p.reveal){ const k = tl.top[p.i] && tl.lanes.indexOf(tl.top[p.i]); if (k >= 0){ c.fillStyle = MEDAL[p.i]; c.globalAlpha = alpha * .17; c.fillRect(40, top + tl.row[k] * lh, VW - 80, lh); c.globalAlpha = alpha; } } });
  c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(x0 - 22, top, 3, K * lh);
  for (let yy = 0; yy < K * lh; yy += 12) for (let q = 0; q < 2; q++){ c.fillStyle = ((yy / 12 + q) % 2) ? '#0F2231' : '#F4F8FB'; c.fillRect(x1 + 14 + q * 12, top + yy, 12, Math.min(12, K * lh - yy)); }
  txt(c, 'ARRIVÉE', x1 + 26, top - 10, 700, 16, FB, '#9FB4C5', 'center');
  const u = raceU(tl, t), moving = u > 0 && u < 1, s = Math.min(lh * .62, 38);
  L.forEach((it, k) => {
    const yc = top + tl.row[k] * lh + lh / 2, g = raceG(tl, k, u);
    const lgc = it.logo && drawLogo(c, it.logo, 72, yc, Math.min(15, lh * .4), it.col);
    fit(c, it.name, lgc ? 96 : 56, yc + 7, lgc ? 195 : 235, 600, 22, 14, FB, '#F4F8FB', 'left');
    const x = x0 + (x1 - x0 - 12) * (it.value / max) * g;
    drawRunner(c, x, yc + s * .12, s, it.col, x * .085, moving);
    const val = `${fmt(it.value * g)} ${uw()}`;
    if (x > 980) txt(c, val, x - 58, yc + 7, 500, 19, FB, '#C9D6E0', 'right'); else txt(c, val, x + 30, yc + 7, 500, 19, FB, '#C9D6E0', 'left');
    tl.places.forEach(p => { if (tl.top[p.i] === it && t >= p.reveal) badge(c, x - 34, yc, 15, p.i, clamp01((t - p.reveal) / .3)); });
  });
}

function drawBars(c, tl, t, alpha, S){
  const L = tl.lanes, K = L.length, x0 = 340, wmax = 730, top = 172, rh = Math.min(62, 470 / K), max = Math.max(1, L[0].value);
  c.globalAlpha = alpha;
  let msg = t < tl.raceStart ? 'Prêts pour le classement ?' : 'Les barres se remplissent…';
  if (t >= tl.raceStart + tl.raceDur) msg = 'Le classement est tombé…';
  txt(c, headline(tl, t, msg), VW/2, 118, 700, 46, FD, '#F4F8FB', 'center');
  const u = raceU(tl, t), cur = L.map((it, k) => it.value * raceG(tl, k, u));
  const order = cur.map((_, k) => k).sort((a, b) => (cur[b] - cur[a]) || (a - b));
  const target = []; order.forEach((k, r) => { target[k] = r * rh; });
  S.ys = S.ys || {}; const ease = 1 - Math.pow(.002, (S.ticks || 1) / 60);
  c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x0, top - 6); c.lineTo(x0, top + K * rh); c.stroke();
  const anyReveal = tl.places.length && t >= tl.places[0].tease;
  L.forEach((it, k) => {
    if (S.ys[k] == null) S.ys[k] = target[k]; S.ys[k] += (target[k] - S.ys[k]) * ease;
    const y = top + S.ys[k], bh = rh * .72, w = Math.max(6, cur[k] / max * wmax);
    const pl = tl.places.find(p => tl.top[p.i] === it && t >= p.reveal);
    c.globalAlpha = alpha * (anyReveal && !pl ? .55 : 1);
    const lr = Math.min(16, bh * .46), lgb = it.logo && drawLogo(c, it.logo, x0 - 18 - lr, y + bh / 2, lr, it.col);
    fit(c, it.name, lgb ? x0 - 30 - 2 * lr : x0 - 16, y + bh / 2 + 8, lgb ? 260 : 290, 600, 24, 14, FB, '#F4F8FB', 'right');
    c.fillStyle = it.col; c.beginPath(); c.roundRect(x0, y, w, bh, [0, 10, 10, 0]); c.fill();
    if (pl){ c.strokeStyle = MEDAL[pl.i]; c.lineWidth = 4; c.stroke(); }
    txt(c, `${fmt(cur[k])} ${uw()}`, x0 + w + 14, y + bh / 2 + 8, 700, 22, FD, '#F4F8FB', 'left');
    if (pl) badge(c, x0 + 26, y + bh / 2, Math.min(17, bh * .42), pl.i, clamp01((t - pl.reveal) / .3));
  });
}

/* ===== Montgolfières ===== */
function buildBalloons(items){
  const tl = baseTL(items, SCENES.ballons); let cur = 2.0;
  for (const i of [2, 1, 0]) if (tl.top[i]){
    const riseDur = i === 0 ? 3.6 : 2.8, reveal = cur + riseDur;
    tl.places.push({i, tease: cur, reveal, riseStart: cur, riseDur, dur: 1.4, cue: cur - .01});
    cur = reveal + (i === 0 ? 3.8 : 1.4);
  }
  return finishTL(tl, cur, true);
}
const BALLOON_DX = {0: 0, 1: -340, 2: 340};
function balloonY(tl, i){ const max = Math.max(1, tl.top[0].value); return 440 - (tl.top[i].value / max) * 210; }
function eventsBalloons(tl, S){
  const ev = [];
  tl.places.forEach(p => evConfetti(ev, S, p.reveal + .2, VW/2 + BALLOON_DX[p.i], balloonY(tl, p.i) - 60, tl.top[p.i].col, p.i === 0));
  return ev;
}
function drawBalloons(c, tl, t, alpha, S){
  c.globalAlpha = alpha;
  const g = c.createLinearGradient(0, 0, 0, VH); g.addColorStop(0, '#0E2236'); g.addColorStop(.62, '#2A5B8E'); g.addColorStop(1, '#E9A86A');
  c.fillStyle = g; c.fillRect(0, 0, VW, VH);
  c.fillStyle = '#FFFFFF';
  for (let k = 0; k < 40; k++){ c.globalAlpha = alpha * (.25 + .4 * Math.abs(Math.sin(t * 1.3 + k))); c.fillRect((k * 173) % VW, (k * 97) % 250 + 12, 2, 2); }
  c.globalAlpha = alpha; c.fillStyle = 'rgba(255,255,255,.16)';
  for (let k = 0; k < 7; k++){
    const x = ((k * 230 + t * (14 + k * 5)) % (VW + 300)) - 150, y = 170 + ((k * 131) % 400);
    c.beginPath(); c.ellipse(x, y, 90, 26, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(x + 50, y - 14, 60, 24, 0, 0, 7); c.fill();
  }
  txt(c, headline(tl, t, 'Cap sur les nuages !'), VW/2, 118, 700, 46, FD, '#F4F8FB', 'center');
  tl.places.forEach(p => {
    if (t < p.riseStart) return;
    const item = tl.top[p.i], k = clamp01((t - p.riseStart) / p.riseDur), yT = balloonY(tl, p.i);
    const R = p.i === 0 ? 78 : 64, x = VW/2 + BALLOON_DX[p.i] + Math.sin(t * 1.6 + p.i) * 8, y = lerp(660, yT, easeInOut(k));
    c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 2; c.beginPath();
    c.moveTo(x - R * .5, y + R * .8); c.lineTo(x - 17, y + R + 36); c.moveTo(x + R * .5, y + R * .8); c.lineTo(x + 17, y + R + 36); c.stroke();
    c.fillStyle = '#8A5A33'; c.beginPath(); c.roundRect(x - 20, y + R + 34, 40, 28, 6); c.fill();
    c.fillStyle = item.col; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill();
    c.beginPath(); c.moveTo(x - R * .62, y + R * .78); c.lineTo(x - 18, y + R + 36); c.lineTo(x + 18, y + R + 36); c.lineTo(x + R * .62, y + R * .78); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.ellipse(x, y, R * .36, R, 0, 0, 7); c.fill();
    c.fillStyle = 'rgba(0,0,0,.14)'; c.beginPath(); c.ellipse(x + R * .35, y + R * .1, R * .3, R * .9, 0, 0, 7); c.fill();
    if (item.logo) drawLogo(c, item.logo, x, y - R * .1, R * .46, '#FFFFFF');
    if (p.i === 0 && t >= p.reveal) drawCrown(c, x, y - R - 44, 60);
    if (t >= p.reveal){
      const a = clamp01((t - p.reveal) / .5), ly = y + R + 112;
      if (item.logo) badge(c, x, y + R * .62, 19, p.i, a); else badge(c, x, y, 24, p.i, a);
      c.save(); c.globalAlpha = alpha * a; c.fillStyle = 'rgba(8,20,32,.55)'; c.beginPath(); c.roundRect(x - 150, ly - 40, 300, 82, 16); c.fill();
      fit(c, item.name, x, ly - 6, 270, 700, 28, 16, FD, '#F4F8FB', 'center');
      txt(c, `${fmt(item.value * easeOut(clamp01((t - p.reveal) / p.dur)))} ${item.unit}`, x, ly + 28, 500, 22, FB, '#C9D6E0', 'center');
      c.restore();
    }
  });
  c.globalAlpha = alpha; c.fillStyle = '#0A1B2A'; c.beginPath(); c.moveTo(0, VH);
  for (let x = 0; x <= VW; x += 20) c.lineTo(x, 676 + Math.sin(x * .012) * 14 + Math.sin(x * .031) * 6);
  c.lineTo(VW, VH); c.closePath(); c.fill();
}

/* ===== Machine à sous ===== */
function buildSlot(items){
  const tl = baseTL(items, SCENES.slot); tl.names = items.map(x => x.name); tl.spinStart = .8; tl.reels = [];
  const plan = {2: {reveal: 4.4, dec: 2.0}, 1: {reveal: 7.0, dec: 2.0}, 0: {reveal: 10.2, dec: 3.0}}, N = tl.names.length;
  for (const i of [2, 1, 0]) if (tl.top[i]){
    const p = plan[i], ds = p.reveal - p.dec, pos0 = (ds - tl.spinStart) * 16, end = i + N * Math.ceil((pos0 + 10 - i) / N);
    tl.reels.push({i, ds, dec: p.dec, end});
    tl.places.push({i, tease: ds, reveal: p.reveal, dur: 1.2, cue: ds - .01});
  }
  return finishTL(tl, tl.places[tl.places.length - 1].reveal + 3.8, true);
}
const SLOT_X = {1: [640], 2: [485, 795], 3: [330, 640, 950]};
const WIN_W = 280, WIN_H = 210, WIN_Y = 275;
function slotPos(tl, r, t){
  if (t < tl.spinStart) return 0;
  if (t < r.ds) return (t - tl.spinStart) * 16;
  const pos0 = (r.ds - tl.spinStart) * 16;
  return pos0 + (r.end - pos0) * easeOut(clamp01((t - r.ds) / r.dec));
}
function eventsSlot(tl, S){
  const ev = [], xs = SLOT_X[tl.reels.length];
  tl.reels.forEach((r, j) => evConfetti(ev, S, tl.places[j].reveal + .1, xs[j], WIN_Y - 20, tl.top[r.i].col, r.i === 0));
  return ev;
}
function drawSlot(c, tl, t, alpha, S){
  c.globalAlpha = alpha;
  txt(c, headline(tl, t, t < tl.spinStart ? 'Tirage du classement !' : 'Les rouleaux tournent…'), VW/2, 118, 700, 46, FD, '#F4F8FB', 'center');
  c.fillStyle = '#12304B'; c.beginPath(); c.roundRect(140, 205, 1000, 420, 28); c.fill();
  c.strokeStyle = '#F5B700'; c.lineWidth = 6; c.stroke();
  const flip = Math.floor(t * 4);
  const bulb = (x, y, n) => { c.fillStyle = (n + flip) % 2 ? '#F5B700' : '#FFFFFF'; c.globalAlpha = alpha * .9; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); };
  let n = 0; for (let x = 170; x <= 1110; x += 47) { bulb(x, 205, n); bulb(x, 625, n + 1); n++; }
  n = 0; for (let y = 250; y <= 590; y += 47) { bulb(140, y, n); bulb(1140, y, n + 1); n++; }
  c.globalAlpha = alpha;
  const pull = t < .4 ? 0 : t < .9 ? easeInOut((t - .4) / .5) : t < 1.4 ? 1 - easeInOut((t - .9) / .5) : 0, ang = -Math.PI / 2.2 + pull * Math.PI / 1.3;
  c.strokeStyle = '#B8C4CE'; c.lineWidth = 10; c.lineCap = 'round'; c.beginPath(); c.moveTo(1205, 450); c.lineTo(1205 + Math.cos(ang) * 130, 450 + Math.sin(ang) * 130); c.stroke();
  c.fillStyle = '#E0457B'; c.beginPath(); c.arc(1205 + Math.cos(ang) * 130, 450 + Math.sin(ang) * 130, 17, 0, 7); c.fill();
  c.fillStyle = '#6B7C8C'; c.beginPath(); c.arc(1205, 450, 15, 0, 7); c.fill();
  const xs = SLOT_X[tl.reels.length], N = tl.names.length, ih = 100;
  tl.reels.forEach((r, j) => {
    const cx = xs[j], item = tl.top[r.i], place = tl.places[j], landed = t >= place.reveal, col = MEDAL[r.i];
    txt(c, PLACE_LBL[r.i], cx, 254, 700, 26, FD, col, 'center');
    c.fillStyle = '#0A1620'; c.beginPath(); c.roundRect(cx - WIN_W/2, WIN_Y, WIN_W, WIN_H, 16); c.fill();
    c.save(); c.beginPath(); c.roundRect(cx - WIN_W/2, WIN_Y, WIN_W, WIN_H, 16); c.clip();
    c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(cx - WIN_W/2, WIN_Y + WIN_H/2 - ih/2, WIN_W, ih);
    const pos = slotPos(tl, r, t), cy = WIN_Y + WIN_H / 2, spinning = t >= tl.spinStart && !landed;
    for (let q = Math.floor(pos) - 2; q <= Math.floor(pos) + 3; q++){
      const yy = cy + (q - pos) * ih, a = clamp01(1 - Math.abs(yy - cy) / (WIN_H * .62)); if (a <= 0) continue;
      const nm = tl.names[((q % N) + N) % N];
      if (spinning){ c.globalAlpha = alpha * a * .3; fit(c, nm, cx, yy - 8 + 9, WIN_W - 30, 700, 30, 16, FD, '#F4F8FB', 'center'); fit(c, nm, cx, yy + 8 + 9, WIN_W - 30, 700, 30, 16, FD, '#F4F8FB', 'center'); }
      c.globalAlpha = alpha * a * (spinning ? .6 : 1);
      fit(c, nm, cx, yy + 10, WIN_W - 30, 700, landed && Math.abs(yy - cy) < 4 ? 34 : 30, 16, FD, landed && Math.abs(yy - cy) < 4 ? col : '#F4F8FB', 'center');
    }
    c.restore(); c.globalAlpha = alpha;
    c.strokeStyle = landed ? col : '#2B4A63'; c.lineWidth = landed ? 6 : 4; c.beginPath(); c.roundRect(cx - WIN_W/2, WIN_Y, WIN_W, WIN_H, 16); c.stroke();
    if (landed){
      const k = clamp01((t - place.reveal) / place.dur);
      if (item.logo){ const ks = easeBack(clamp01((t - place.reveal) / .5)); c.save(); c.translate(cx + WIN_W/2 - 6, WIN_Y + 6); c.scale(ks, ks); drawLogo(c, item.logo, 0, 0, 31, col); c.restore(); }
      txt(c, `${fmt(item.value * easeOut(k))} ${item.unit}`, cx, WIN_Y + WIN_H + 52, 700, 34, FD, '#F4F8FB', 'center');
      fit(c, item.sub, cx, WIN_Y + WIN_H + 88, 290, 500, 24, 15, FB, '#9FB4C5', 'center');
    }
  });
}

/* ===== Enveloppes ===== */
function buildEnvelopes(items){
  const tl = baseTL(items, SCENES.envelopes); let cur = 2.0;
  for (const i of [2, 1, 0]) if (tl.top[i]){
    const reveal = cur + 2.2, dockStart = reveal + (i === 0 ? 3.8 : 3.0);
    tl.places.push({i, tease: cur, reveal, dockStart, dur: 1.2, cue: cur - .01});
    cur = dockStart + .5;
  }
  const last = tl.places[tl.places.length - 1];
  return finishTL(tl, last.dockStart + .7 + 1.6, true);
}
function eventsEnvelopes(tl, S){
  const ev = []; tl.places.forEach(p => evConfetti(ev, S, p.reveal + .5, VW/2, 250, tl.top[p.i].col, p.i === 0)); return ev;
}
function drawEnvelopes(c, tl, t, alpha, S){
  c.globalAlpha = alpha;
  const gl = c.createRadialGradient(VW/2, 380, 20, VW/2, 380, 520); gl.addColorStop(0, 'rgba(245,183,0,.2)'); gl.addColorStop(1, 'rgba(245,183,0,0)');
  c.fillStyle = gl; c.fillRect(0, 0, VW, VH);
  txt(c, headline(tl, t, 'L’enveloppe, s’il vous plaît…'), VW/2, 118, 700, 46, FD, '#F4F8FB', 'center');
  tl.places.forEach(p => {
    const item = tl.top[p.i], dockEnd = p.dockStart + .7;
    if (t >= p.dockStart) dockTile(c, DOCKX[p.i], 614, p, item, clamp01((t - p.dockStart) / .7));
    if (t < p.tease || t > dockEnd) return;
    const w = 400, h = 240, enter = easeOut(clamp01((t - p.tease) / .8)), exit = easeInOut(clamp01((t - p.dockStart) / .7));
    const cx = lerp(VW + 300, VW/2, enter) - exit * (VW/2 + 500), cy = 440;
    const shake = (t > p.tease + .8 && t < p.reveal - .6) ? Math.sin(t * 34) * .045 * clamp01((t - p.tease - .8) / .6) : 0;
    const flap = easeOut(clamp01((t - (p.reveal - .7)) / .7)), rise = easeOut(clamp01((t - p.reveal) / .9));
    c.save(); c.globalAlpha = alpha * (1 - exit * .6); c.translate(cx, cy); c.rotate(shake);
    c.fillStyle = '#6E1224'; c.beginPath(); c.roundRect(-w/2, -h/2, w, h, 10); c.fill();
    const cardCy = lerp(24, -140, rise), fh = (h * .55) * Math.cos(Math.PI * flap);
    if (flap >= .5){ c.fillStyle = '#7E1527'; c.beginPath(); c.moveTo(-w/2, -h/2); c.lineTo(w/2, -h/2); c.lineTo(0, -h/2 + fh); c.closePath(); c.fill(); }
    c.fillStyle = '#FBFCFD'; c.beginPath(); c.roundRect(-190, cardCy - 110, 380, 220, 14); c.fill();
    if (rise > .15){
      c.save(); c.globalAlpha *= clamp01((rise - .15) / .4);
      txt(c, PLACE_LBL[p.i], 0, cardCy - 62, 800, 28, FD, p.i === 0 ? '#B07D00' : p.i === 1 ? '#6B7C8C' : '#9A5B2B', 'center');
      if (item.logo){ drawLogo(c, item.logo, -148, cardCy - 70, 27, '#D5DEE5'); }
      fit(c, item.name, 0, cardCy - 8, 340, 700, 42, 20, FD, '#0F2231', 'center');
      fit(c, item.sub, 0, cardCy + 28, 340, 500, 24, 14, FB, '#586C7B', 'center');
      txt(c, `${fmt(item.value * easeOut(clamp01((t - p.reveal) / p.dur)))} ${item.unit}`, 0, cardCy + 78, 700, 34, FD, '#1E4FD8', 'center');
      c.restore();
    }
    c.fillStyle = '#8F1A30'; c.beginPath(); c.moveTo(-w/2, h/2); c.lineTo(-w/2, -h/2 + 30); c.lineTo(0, 12); c.lineTo(w/2, -h/2 + 30); c.lineTo(w/2, h/2); c.closePath(); c.fill();
    if (flap < .5){ c.fillStyle = '#B3263D'; c.beginPath(); c.moveTo(-w/2, -h/2); c.lineTo(w/2, -h/2); c.lineTo(0, -h/2 + fh); c.closePath(); c.fill(); }
    if (flap < .5){ c.fillStyle = '#F5B700'; c.beginPath(); c.arc(0, -h/2 + fh, 22, 0, 7); c.fill(); txt(c, 'O', 0, -h/2 + fh + 8, 800, 22, FD, '#7A5600', 'center'); }
    c.restore();
  });
}

/* ===== Feux d'artifice ===== */
const FW = {2: [.28, 250], 1: [.72, 230], 0: [.5, 200]};
function buildFireworks(items){
  const tl = baseTL(items, SCENES.feux); let cur = 1.6;
  for (const i of [2, 1, 0]) if (tl.top[i]){
    const reveal = cur + 1.5; tl.places.push({i, tease: cur, launch: cur + .4, reveal, dur: 1.2, cue: cur - .01});
    cur = reveal + 3.0;
  }
  const last = tl.places[tl.places.length - 1];
  tl.places.forEach((p, j) => { p.bannerEnd = j < tl.places.length - 1 ? tl.places[j + 1].tease + .4 : Infinity; });
  return finishTL(tl, last.reveal + 5.2, true);
}
function eventsFireworks(tl, S){
  const ev = [];
  tl.places.forEach(p => {
    const [fx, fy] = FW[p.i], col = tl.top[p.i].col;
    ev.push({t: p.reveal, fn: () => { vfire(S, VW * fx, fy, col, 150, 6.5); vfire(S, VW * fx, fy, '#FFE08A', 60, 3.5); }});
    if (p.i === 0){
      const spots = [[.25, 230], [.75, 210], [.4, 170], [.62, 270], [.5, 190], [.18, 280], [.82, 270]], cols = [col, '#F5B700', '#E0457B', '#3AA0E8', '#FFFFFF'];
      spots.forEach((s, k) => ev.push({t: p.reveal + .4 + k * .38, fn: () => vfire(S, VW * s[0], s[1], cols[k % cols.length], 110, 6)}));
    }
  });
  return ev;
}
function drawFireworks(c, tl, t, alpha, S){
  c.globalAlpha = alpha;
  const g = c.createLinearGradient(0, 0, 0, VH); g.addColorStop(0, '#050B14'); g.addColorStop(1, '#14304A'); c.fillStyle = g; c.fillRect(0, 0, VW, VH);
  c.fillStyle = '#FFFFFF';
  for (let k = 0; k < 60; k++){ c.globalAlpha = alpha * (.2 + .5 * Math.abs(Math.sin(t * 1.1 + k * 1.7))); c.fillRect((k * 211) % VW, (k * 83) % 420 + 10, 2, 2); }
  c.globalAlpha = alpha; c.fillStyle = '#050B12';
  for (let x = 0, k = 0; x < VW; x += 70, k++){ const bh = 40 + (k * 37) % 70; c.fillRect(x, VH - bh, 64, bh); }
  c.fillStyle = 'rgba(245,183,0,.55)';
  for (let x = 0, k = 0; x < VW; x += 70, k++){ const bh = 40 + (k * 37) % 70; for (let q = 0; q < 3; q++) if ((k * 3 + q) % 2) c.fillRect(x + 10 + q * 18, VH - bh + 12 + (q % 2) * 16, 7, 9); }
  txt(c, headline(tl, t, 'La nuit est tombée…'), VW/2, 118, 700, 46, FD, '#F4F8FB', 'center');
  tl.places.forEach(p => {
    const item = tl.top[p.i], [fx, fy] = FW[p.i];
    if (t >= p.launch && t < p.reveal){
      const k = clamp01((t - p.launch) / (p.reveal - p.launch));
      for (let j = 0; j < 9; j++){ const kk = Math.max(0, k - j * .028), y = 700 + (fy - 700) * easeOut(kk); c.globalAlpha = alpha * (1 - j / 9) * .8; c.fillStyle = j ? '#FFB347' : '#FFFFFF'; c.beginPath(); c.arc(VW * fx + Math.sin(kk * 20) * 2, y, 5 - j * .4, 0, 7); c.fill(); }
      c.globalAlpha = alpha;
    }
    if (t >= p.reveal + .25 && t < p.bannerEnd){
      const k = clamp01((t - p.reveal - .25) / .5), out = clamp01((p.bannerEnd - t) / .4), a = Math.min(clamp01(k * 1.5), out);
      c.save(); c.globalAlpha = alpha * a; c.translate(VW/2, 340); const sc = .85 + .15 * easeBack(k); c.scale(sc, sc);
      txt(c, PLACE_LBL[p.i].toUpperCase(), 0, -80, 800, 28, FD, MEDAL[p.i], 'center');
      if (item.logo) drawLogo(c, item.logo, 0, -170, 36, MEDAL[p.i]);
      if (p.i === 0){ c.shadowColor = 'rgba(245,183,0,.5)'; c.shadowBlur = 28; }
      fit(c, item.name, 0, 10, 980, 800, p.i === 0 ? 84 : 68, 30, FD, '#F4F8FB', 'center'); c.shadowBlur = 0;
      txt(c, `${fmt(item.value * easeOut(clamp01((t - p.reveal) / p.dur)))} ${item.unit}`, 0, 76, 700, 40, FD, MEDAL[p.i], 'center');
      fit(c, item.sub, 0, 120, 700, 500, 26, 16, FB, '#9FB4C5', 'center');
      c.restore();
    }
    if (t >= p.reveal + 1.4) dockTile(c, DOCKX[p.i], 530, p, item, clamp01((t - p.reveal - 1.4) / .5));
  });
}

/* ===== Tour du monde (carte vue du pôle Nord) ===== */
const CITY_DB = [
  ['Paris',48.857,2.352],['Lyon',45.764,4.835],['Marseille',43.296,5.37],['Bordeaux',44.838,-0.579],['Lille',50.629,3.057],['Strasbourg',48.573,7.752],['Nantes',47.218,-1.553],['Toulouse',43.604,1.444],
  ['Londres',51.507,-0.128],['Dublin',53.349,-6.26],['Lisbonne',38.722,-9.139],['Madrid',40.417,-3.704],['Rome',41.903,12.496],['Berlin',52.52,13.405],['Athènes',37.984,23.728],
  ['Oslo',59.913,10.752],['Stockholm',59.329,18.069],['Helsinki',60.17,24.94],['Reykjavik',64.147,-21.943],['Moscou',55.756,37.617],['Istanbul',41.008,28.978],
  ['Casablanca',33.573,-7.589],['Dakar',14.693,-17.447],['Lagos',6.524,3.379],['Le Caire',30.044,31.236],['Nairobi',-1.286,36.82],['Le Cap',-33.925,18.424],
  ['Téhéran',35.689,51.389],['Dubaï',25.205,55.271],['Delhi',28.614,77.209],['Mumbai',19.076,72.878],['Novossibirsk',55.03,82.92],
  ['Bangkok',13.756,100.502],['Hanoï',21.028,105.854],['Singapour',1.352,103.82],['Jakarta',-6.209,106.846],['Manille',14.6,120.984],
  ['Pékin',39.904,116.407],['Shanghai',31.23,121.474],['Séoul',37.567,126.978],['Vladivostok',43.115,131.886],['Tokyo',35.676,139.65],
  ['Sydney',-33.869,151.209],['Auckland',-36.849,174.763],['Honolulu',21.307,-157.858],['Anchorage',61.218,-149.9],['Vancouver',49.283,-123.121],
  ['Los Angeles',34.052,-118.244],['Mexico',19.433,-99.133],['Chicago',41.878,-87.63],['New York',40.713,-74.006],['Montréal',45.502,-73.567],
  ['Bogotá',4.711,-74.072],['Lima',-12.046,-77.043],['Rio de Janeiro',-22.907,-43.173],['São Paulo',-23.55,-46.633],['Buenos Aires',-34.604,-58.382],
  ['Pôle Nord',90,0]
];
const cityByName = n => CITY_DB.find(c => c[0] === n);
function defaultWorld(){
  const names = ['Paris','Moscou','Pékin','Tokyo','Vancouver','New York','Reykjavik','Paris'];
  return {cities: names.map(n => { const c = cityByName(n); return {name:c[0], lat:c[1], lon:c[2]}; }), mode:'ratio', refSteps:100000, refPct:20, m:0.75};
}
function normWorld(d){
  if (!d || typeof d !== 'object' || !Array.isArray(d.cities)) return null;
  const cities = d.cities.map(c => c && ({name:String(c.name || '').slice(0, 40), lat:Math.max(-90, Math.min(90, +c.lat)), lon:Math.max(-180, Math.min(180, +c.lon))}))
    .filter(c => c && isFinite(c.lat) && isFinite(c.lon)).slice(0, 16);
  if (cities.length < 2) return null;
  const def = defaultWorld();
  return {cities, mode: d.mode === 'metres' ? 'metres' : 'ratio',
    refSteps: +d.refSteps > 0 ? +d.refSteps : def.refSteps, refPct: +d.refPct > 0 ? +d.refPct : def.refPct, m: +d.m > 0 ? +d.m : def.m};
}
const getWorld = () => (state && state.world) || defaultWorld();

/* Géométrie : sphère, grands cercles, projection polaire centrée sur le pôle Nord (Paris vers le haut) */
const EARTH = 6371, DEG = Math.PI / 180, LON0 = 2.35;
const MCX = 350, MCY = 412, MR = 258, MLAT = 150;
const vec = (lat, lon) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
function unvec(v){ const n = Math.hypot(v[0], v[1], v[2]) || 1; return {lat: Math.asin(Math.max(-1, Math.min(1, v[2] / n))) / DEG, lon: Math.atan2(v[1], v[0]) / DEG}; }
const angBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0]*b[0] + a[1]*b[1] + a[2]*b[2])));
function projRaw(lat, lon){
  const rho = Math.min(MR, Math.max(0, (90 - lat) / MLAT * MR)), th = (lon - LON0) * DEG;
  return [MCX - rho * Math.sin(th), MCY - rho * Math.cos(th)];
}
/* Vue (zoom) : le point (VFX, VFY) de la carte de base est ramené au centre de la fenêtre */
let VK = 1, VFX = MCX, VFY = MCY;
function proj(lat, lon){ const p = projRaw(lat, lon); return [MCX + (p[0] - VFX) * VK, MCY + (p[1] - VFY) * VK]; }
const WIN = {x: 40, y: 150, w: 632, h: 524};
function setView(tl, z){ VK = lerp(1, tl.zoom.k, z); VFX = lerp(MCX, tl.zoom.fx, z); VFY = lerp(MCY, tl.zoom.fy, z); }
function buildRoute(w){
  const V = w.cities.map(c => vec(c.lat, c.lon)), dense = [{v: V[0], d: 0}], cum = [0], legs = []; let d = 0;
  for (let i = 1; i < V.length; i++){
    const a = angBetween(V[i-1], V[i]), L = a * EARTH, n = Math.max(4, Math.ceil(L / 150)); legs.push(L);
    for (let k = 1; k <= n; k++){
      const t = k / n, s = Math.sin(a);
      const v = s < 1e-6 ? V[i].slice() : [0, 1, 2].map(j => (V[i-1][j] * Math.sin((1 - t) * a) + V[i][j] * Math.sin(t * a)) / s);
      dense.push({v, d: d + L * t});
    }
    d += L; cum.push(d);
  }
  return {V, dense, cum, legs, L: Math.max(1, d)};
}
function posAt(R, dd){
  dd = Math.max(0, Math.min(R.L, dd)); const A = R.dense;
  let lo = 0, hi = A.length - 1;
  while (hi - lo > 1){ const mid = (lo + hi) >> 1; if (A[mid].d <= dd) lo = mid; else hi = mid; }
  const a = A[lo], b = A[hi], t = b.d > a.d ? (dd - a.d) / (b.d - a.d) : 0;
  return unvec([0, 1, 2].map(j => a.v[j] + (b.v[j] - a.v[j]) * t));
}
function routePts(R, dd){
  dd = Math.min(R.L, dd); const pts = [];
  for (const q of R.dense){ if (q.d >= dd) break; const p = unvec(q.v); pts.push(proj(p.lat, p.lon)); }
  const e = posAt(R, dd); pts.push(proj(e.lat, e.lon)); return pts;
}
function strideKm(w, R){
  if (isM()) return .001;
  if (w.mode === 'metres') return Math.max(1e-6, w.m) / 1000;
  return R.L * (w.refPct / 100) / Math.max(1, w.refSteps);
}

/* Fond de carte simplifié (lon lat ; ...) : contours volontairement stylisés */
const LAND_SRC = [
 // Amérique du Nord
 '-168 66;-162 70;-156 71.3;-141 69.6;-128 70;-115 68.5;-108 68;-95 71.5;-90 69;-82 69.5;-81 67;-86 66;-93 62;-94.5 59;-92.5 57;-85 55.2;-82.3 52.9;-79.5 51.5;-79 54.5;-77 57.5;-77.5 60.5;-73 62;-69.5 59;-65 60.2;-61.8 57.5;-60.5 55.5;-56 52.5;-58 50.2;-64.5 50.2;-66 49.2;-64.5 46.5;-61 45.5;-66 43.8;-70 43.7;-70.7 42.2;-74 40.6;-75.5 38;-76 35;-78 33.8;-81 31.5;-80 27;-80.2 25.3;-81.8 26.2;-82.8 28;-84 30;-87 30.4;-89.5 30.2;-90 29;-94 29.6;-97.2 27.5;-97.5 24;-97.7 21;-96 19;-94.5 18.2;-91 18.7;-90.5 21;-87 21.5;-87.5 18;-88.5 16;-84 15.8;-83.2 14.5;-83.5 11;-81.5 9;-79.5 9.5;-77.4 8.4;-78 7.2;-80.5 7.3;-82.8 8.2;-85.7 10;-87.5 13;-91.5 14;-94.5 16;-97 15.8;-101 17.3;-105.5 20;-105.7 22.5;-109.2 25.8;-112.8 29.3;-114.8 31.7;-114.8 30;-112.8 27;-110 23;-112.2 24.5;-114.5 27.8;-116 30.5;-117.1 32.5;-118.5 34;-120.6 34.6;-122.5 37.5;-124.2 40.5;-124 46;-124.7 48.4;-123 49;-127 50.8;-130 54;-133 57;-137 58.5;-141 60;-146 60.8;-150 59.5;-152 58;-157 56.5;-162 55;-164 54.7;-160 58.5;-162 60;-165 62;-161 64.5;-166 65',
 // Groenland
 '-73 78;-67 80;-45 83;-25 83.5;-20 80;-18 76;-21 72;-24 70;-32 68;-39 65.5;-43 60;-48 61;-52 64.5;-54 67;-53 70;-56 73;-60 76;-66 76',
 // Îles arctiques canadiennes
 '-80 73;-74 72;-68 70;-62 66.5;-65 63;-70 62.5;-74 65;-78 65;-72 68.5;-80 70',
 '-118 72;-105 73;-100 70.5;-108 68.8;-117 70',
 '-90 76.5;-80 76;-75 79;-62 82;-80 83;-90 81.5',
 // Amérique du Sud
 '-77.3 8.4;-75.5 10.8;-72 12;-71.5 10.7;-68 10.6;-64 10.6;-61 10.5;-60 8.5;-57 6;-52 5;-50 1.8;-50 0;-48 -1;-44 -2.5;-40 -3;-35.2 -5.5;-34.8 -8;-37 -12;-39 -14.5;-39.2 -18;-41 -22;-43.2 -23;-45 -23.8;-48.5 -26;-48.8 -28.5;-51 -31;-53 -34;-55 -35;-57 -35.5;-57.5 -38;-62 -39;-62 -41;-65 -41;-64.5 -43;-66 -45;-67.5 -46.5;-66 -48;-69 -51;-68.5 -53;-66 -55;-68 -55.3;-71 -54.5;-74.5 -52;-75 -48;-73.5 -43;-73.7 -37;-71.5 -32;-71.5 -28;-70.3 -23;-70.3 -18.4;-75 -15;-77 -12;-79.5 -7;-81 -5;-80 -2.5;-80.5 -0.5;-79.5 1.5;-78 2.5;-77.5 4.5;-77.4 7',
 '-85 22;-80 23;-74.2 20.2;-77.5 19.8;-82 22.5',
 '-74.4 18.4;-72 19.9;-68.4 18.6;-71.5 17.7',
 // Eurasie
 '-9 37;-9.5 39;-8.8 42;-9.3 43.2;-8 43.7;-2 43.5;-1.3 46;-4.5 48.4;-1.5 48.7;-1.6 49.7;0 49.5;2 51;4.5 52.5;8 54;8.6 56.5;10.6 57.7;10.3 55;12 54.2;14 54;18.5 54.7;21 55.2;21 57;24 57.2;24.5 59.5;29.5 60;25 60.2;23 59.9;21.5 61;21.5 63;25 65;25.3 65.5;22 65.7;21 64;18.5 62.5;17.2 61;18.8 60;16.5 57;14 55.6;12.8 56.2;11.8 58.5;10.5 59.5;8 58;5.5 59;5 61;7 63;11 64.5;14 67;16.5 69;21 70;25 71;31 70.3;33 69.4;41 67.2;40 66;34 66.3;35 64.3;37 63.8;40.5 64.8;44 66.2;44 68.5;53 68.8;60 68.5;66 69.8;69 73;73 72.5;73 68;77 71.5;80 73;87 75.2;95 76;104 77.7;112 76;113 73.7;120 73;128 72;131 71;140 72.5;150 71.5;160 70;170 70;180 69;188 68;190 66;183 64.5;178 62.5;172 61;165 60;163 58;162 56;160 53;156.7 51;156 53;155.8 56;158.5 58;161 60.5;156 61.5;150 59.5;143 59.3;138 56;135 54.5;140.5 53;141 49;138 46;135 43.5;132 42.8;130 42.5;129.7 40.7;128 39.5;129.4 37;129.4 35.3;126.6 34.5;126.5 36.8;125 38;125 39.6;121.5 39;121.2 40.8;118 39.2;119 37.2;122.5 37.3;119.5 35;121 32;122 30;121.5 28;119.5 25.5;117 23.5;114 22.3;110.5 21;108 21.5;106.5 20;106 18;108.8 15.5;109.3 12;107 10.4;105 8.6;104.8 10;102.5 12;100.8 13.5;100 12.5;99.2 10;100.3 7.5;101.5 6.8;103.4 5;103.5 4;104.2 1.4;102 2.5;100.5 4.5;100.4 6.2;98.4 8;98.5 10;98.6 13;97.5 16.5;95.4 15.8;94.2 16.5;94.5 18.5;92.2 20.8;91.5 22.5;90 22;87 21.5;86.8 20;84.8 19;82.2 16.5;80.2 15.3;80.3 13;79.8 10.3;78.2 8.9;77.5 8.1;76.3 9.5;75 12.5;73.5 16;72.8 19.5;72.6 21.5;70.5 20.8;69 22.4;67 24.8;64 25.3;61.5 25.2;57 25.8;56.4 27.1;54 26.7;51 28;49.5 30;48 30;48.5 29;50 26.3;51.5 25.2;51.6 24.2;54 24.2;56.3 26.2;56.8 24.5;58.7 23.5;59.8 22.5;58.5 20.5;55.5 17.6;52.2 16;48.8 14;45 12.8;43.3 12.7;42.7 15.5;42.8 16.9;40 20.5;38.5 24;36.5 26;35 28;34.9 29.5;34.2 31.3;34.9 32.8;35.8 34.5;36 35.9;34.6 36.8;32 36.1;30.5 36.6;28.2 36.7;27.3 37.3;26.5 38.3;26.2 39.5;26.5 40.4;24.5 40.9;23.5 40.2;22.7 40.3;22.9 38.5;24 38;23 36.5;21.7 36.8;21.2 38.4;20.2 39.7;19.4 41.8;18.5 42.4;15.5 44;14.3 45.2;13.7 45.6;12.3 45.4;13.5 43.6;16 41.9;18.5 40.2;17 39;16.1 38;15.7 37.9;15.8 38.6;15.9 40;14 40.8;13 41.3;11 42.5;10.2 43.9;8.8 44.4;7.5 43.8;6 43.1;4 43.5;3.1 42.4;0.8 41;0 39.5;-0.7 37.7;-2 36.8;-4.4 36.7;-5.6 36;-6.3 36.9;-7.4 37.2',
 // Afrique
 '-5.8 35.8;-2 35.1;1 36.6;5 36.8;9.5 37.3;11 37;10.5 35.5;10.2 34.2;11.1 33.2;15 32.4;18.5 30.4;20 31;21.5 32.9;25 31.7;29 30.9;32 31.3;34.2 31.3;32.5 29.9;33.8 27.3;35.5 24;37.2 21;38.8 18;40 15.5;43 12.6;43.3 11.5;44.5 10.4;51 11.8;51.2 10.5;49 6;47 4.5;45 2;42 -0.8;40.2 -2.7;39.3 -4.7;39.5 -8;40.5 -10.5;40.5 -14.5;35 -17.5;35 -20;35.5 -24;32.8 -26.9;32.5 -28.5;30 -31;27 -33.5;25.6 -34;22 -34;20 -34.8;18.4 -34.2;17.8 -32.2;16.5 -28.6;15 -26.5;14.3 -22.5;12.5 -18;11.8 -15.5;13.5 -12;13.2 -9;12.2 -6;11.2 -3.5;9.3 -1;9.5 1;9.8 3.8;8.5 4.5;5.5 4.3;4.5 6.3;1 6;-2 4.8;-4.5 5.2;-7.5 4.4;-9.8 6.5;-13 8.4;-15 10.8;-16.7 12.5;-17.4 14.7;-16.5 16.5;-16.2 19.5;-17 21;-15 24.5;-13 27.7;-10 29.5;-9.8 31;-8.5 33.2;-6.5 34.2',
 '49.3 -12;50.4 -15.5;49.5 -18;47.5 -24.5;45 -25.5;43.7 -23;44.3 -20;44 -17;46.5 -15.7;48.5 -13.5',
 // Océanie
 '114 -22;113.5 -26;115 -34.3;118 -35;123.5 -34;129 -31.7;134 -32.8;137.7 -35.2;140 -37.5;144 -38.5;146.5 -39;150 -37.5;151.3 -33.8;153.3 -28.5;153 -25.5;150.5 -22.5;146.3 -19;145.3 -15;143.5 -14;142.5 -10.8;141.3 -13;141.5 -17;139 -17.4;136 -15.5;136.7 -12.2;132 -11.3;130 -12.3;129 -15;126 -14;123 -17;122 -18;118 -20.3',
 '145 -40.8;148.3 -41;148 -43.2;146 -43.6',
 '173 -34.5;175.5 -37;178.5 -37.7;175.5 -41.5;174.5 -39.5;173.8 -36.5',
 '172.7 -40.5;174 -41.7;171 -44.5;168.3 -46.6;166.5 -45.8;170.5 -43;172.5 -41',
 // Insulinde
 '95.3 5.6;97.5 5.2;100 3.5;103.5 0.8;104.5 -1.5;106 -3;105.8 -5.9;104.5 -5.7;102 -4;100.3 -0.5;98.5 1.8;96 3.8',
 '105.3 -6.8;108 -6.3;111 -6.5;114.5 -7.7;114.4 -8.7;110 -8.2;106.5 -7.4',
 '109 1.5;111 1.8;113.5 3.2;115.5 5;117.5 7;119 5.2;117.8 2;118.5 0.8;117.5 -1;116.3 -3.8;114.5 -4;111.8 -3.5;110.2 -2.8;109 -0.5',
 '119.5 -5.5;119 -3;119.8 0.5;124.5 1.4;121.5 -0.8;123.2 -3.2;121.5 -4.5;120.5 -3;120.4 -5.5',
 '131 -0.8;134 -0.8;138 -1.6;141 -2.6;145.5 -5.5;147.5 -6.2;147.8 -8;150.5 -10.5;147 -10;144 -7.8;141 -9;138.5 -8.3;137.8 -5.3;134 -4;132.5 -3.2;133 -2.3',
 '120.5 18.5;122.2 18.4;122 16;124 13;121.5 13.5;120 14.5;120.2 16.5',
 '122 7;125.6 9.7;126.4 7;125.5 5.8;123.5 7.5',
 // Asie de l'Est et îles du Nord
 '130.9 34;133 35.5;136 36;137.5 37.3;139.8 39.8;140.3 41.2;141.7 41.4;142 39;141 37;140.9 35.7;139.8 35;138 34.6;136.7 34.3;135.2 33.5;133 33.9',
 '140 41.6;141.5 45.4;145.5 43.3;143 42;140.5 42.3',
 '130 31.3;131.5 31.5;132 33.5;130 33.8;129.8 32.5',
 '120.2 23;121.5 25;122 24;121 22.2',
 '79.8 9.5;81.8 7.5;81 6;80 6.2;79.9 8',
 '142 46;143 49;143 54;142.5 53.5;142 49.5',
 '-5.7 50;-3 50.6;1.4 51.2;1.7 52.7;0.2 53.5;-0.2 54.5;-2 55.8;-2.5 56.5;-1.8 57.6;-3.3 58.6;-5 58.6;-6 57.5;-5.6 56;-4.8 54.8;-3.2 54.8;-3 53.5;-4.7 52.8;-4.2 51.6;-5.2 51.7;-3.4 51.4',
 '-6 52.2;-6 54.5;-8.5 55.2;-10 54;-9.8 52;-8 51.6',
 '-24 65.5;-22 66.4;-18 66.1;-14.5 66.3;-13.6 65;-18 63.4;-22.5 63.8',
 '11 78.5;16 80;25 80.2;20 77.5;15 76.8',
 '51.5 71.5;55 73.5;58 75.5;68.5 76.9;60 75;57 71.5;54 70.8',
 '12.5 38;15.6 38.2;15.1 36.7',
 '8.3 41;9.6 41;9.5 39.2;8.5 39'
];
const SEA_SRC = [
 '28 41.5;28.5 43.5;29.7 45.3;30.8 46.5;33 46;32 45.2;33.5 44.4;35 45;36.5 45.4;38 47;37.5 44.7;39.5 43.4;41.5 41.5;41 41;36 41.3;33 42;31 41.1;29 41.1',
 '47 45.2;49 46.5;51 47;53 46.5;51 45;50.3 44.3;51.5 43;52.7 42;53 40;53.8 37.5;51 36.8;49 37.6;49.5 40.3;48.5 41.8;47.5 43'
];
let MAPP = null;
function mapPaths(){
  if (MAPP) return MAPP;
  const make = src => src.map(s => {
    const pts = s.split(';').map(q => q.split(' ').map(Number)), out = [];
    for (let i = 0; i < pts.length; i++){
      const a = pts[i], b = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / 2));
      for (let k = 0; k < n; k++){ const q = projRaw(a[1] + (b[1] - a[1]) * k / n, a[0] + (b[0] - a[0]) * k / n); out.push(q); }
    }
    return new Path2D('M' + out.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L') + 'Z');
  });
  return MAPP = {land: make(LAND_SRC), sea: make(SEA_SRC)};
}
function drawWorldMap(c, alpha, z){
  c.save(); c.globalAlpha = alpha;
  const cc = proj(90, 0), rr = MR * VK;
  if (z > 0){ c.globalAlpha = alpha * z; c.fillStyle = '#123A57'; c.fillRect(WIN.x, WIN.y, WIN.w, WIN.h); c.globalAlpha = alpha; }
  c.fillStyle = '#123A57'; c.beginPath(); c.arc(cc[0], cc[1], rr, 0, 7); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.08)'; c.lineWidth = 1;
  [60, 30, 0, -30].forEach(la => { c.beginPath(); c.arc(cc[0], cc[1], (90 - la) / MLAT * rr, 0, 7); c.stroke(); });
  for (let lo = 0; lo < 360; lo += 30){ const e = proj(-60, lo + LON0); c.beginPath(); c.moveTo(cc[0], cc[1]); c.lineTo(e[0], e[1]); c.stroke(); }
  const P = mapPaths();
  c.save(); c.translate(MCX - VFX * VK, MCY - VFY * VK); c.scale(VK, VK);
  c.fillStyle = '#2F6B80'; c.strokeStyle = 'rgba(170,215,230,.5)'; c.lineWidth = 1.2 / VK; c.lineJoin = 'round';
  P.land.forEach(p => { c.fill(p); c.stroke(p); });
  c.fillStyle = '#123A57'; P.sea.forEach(p => { c.fill(p); c.stroke(p); });
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; c.beginPath(); c.arc(cc[0], cc[1], rr, 0, 7); c.stroke();
  c.restore();
}
function buildWorld(items){
  const tl = buildRace(items, SCENES.monde, 3.0, 11.0), w = getWorld();
  tl.world = w; tl.route = buildRoute(w); tl.stride = strideKm(w, tl.route);
  // zoom final : cadre le parcours complet (étapes + voyageurs) dans la fenêtre, étiquettes comprises
  setView({zoom:{k:1, fx:MCX, fy:MCY}}, 0);
  const pts = tl.route.dense.map(q => { const p = unvec(q.v); return projRaw(p.lat, p.lon); });
  tl.world.cities.forEach(ct => pts.push(projRaw(ct.lat, ct.lon)));
  const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1]));
  const kz = Math.min((WIN.w - 190) / Math.max(40, x1 - x0), (WIN.h - 110) / Math.max(40, y1 - y0));
  tl.zoom = {k: Math.max(1, Math.min(6, kz)), fx: (x0 + x1) / 2, fy: (y0 + y1) / 2, start: tl.raceStart + tl.raceDur + .3, dur: 2.4};
  return tl;
}
function worldPx(tl, it, g){ const p = posAt(tl.route, it.value * tl.stride * (g == null ? 1 : g)); return proj(p.lat, p.lon); }
function eventsWorld(tl, S){
  const ev = [];
  setView(tl, 1);
  tl.places.forEach(p => { const it = tl.top[p.i], q = worldPx(tl, it); evConfetti(ev, S, p.reveal + .4, Math.max(WIN.x + 20, Math.min(WIN.x + WIN.w - 20, q[0])), Math.max(WIN.y + 20, Math.min(WIN.y + WIN.h - 20, q[1])) - 10, it.col, p.i === 0); });
  setView(tl, 0);
  return ev;
}
function drawWorld(c, tl, t, alpha, S){
  const R = tl.route, L = R.L, Ls = tl.lanes, K = Ls.length, u = raceU(tl, t), cities = tl.world.cities;
  c.globalAlpha = alpha;
  let msg = t < 1.5 ? 'En route pour le tour du monde !' : t < tl.raceStart ? 'Prêts pour le départ ?' : 'Et c’est parti !';
  if (t >= tl.raceStart + tl.raceDur) msg = 'Les voyageurs font le point…';
  txt(c, headline(tl, t, msg), VW/2, 118, 700, 46, FD, '#F4F8FB', 'center');
  const z = easeInOut(clamp01((t - tl.zoom.start) / tl.zoom.dur)); setView(tl, z);
  c.save(); c.beginPath(); c.roundRect(WIN.x, WIN.y, WIN.w, WIN.h, 16); c.clip();
  drawWorldMap(c, alpha, z);
  c.globalAlpha = alpha;
  const km = Ls.map((it, k) => it.value * tl.stride * raceG(tl, k, u));
  const lead = Math.max(0, ...km), order = km.map((_, k) => k).sort((a, b) => (km[b] - km[a]) || (a - b));
  // parcours, puis traces des voyageurs (du plus loin au moins loin)
  const base = routePts(R, L); c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 2; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); base.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); c.stroke();
  order.forEach(k => {
    if (km[k] <= 0) return; const pts = routePts(R, km[k]);
    c.strokeStyle = Ls[k].col; c.lineWidth = 4; c.globalAlpha = alpha * .9;
    c.beginPath(); pts.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); c.stroke();
  });
  c.globalAlpha = alpha;
  // villes-étapes
  cities.forEach((ct, i) => {
    const q = proj(ct.lat, ct.lon), passed = lead >= R.cum[i] - 1e-6 && lead > 0;
    c.fillStyle = passed ? '#F5B700' : '#F4F8FB'; c.beginPath(); c.arc(q[0], q[1], 5.5, 0, 7); c.fill();
    c.strokeStyle = '#0E2236'; c.lineWidth = 2; c.stroke();
    const name = ct.name || '…'; setFont(c, 700, 15, FB); const w = c.measureText(name).width + 12;
    const dx = q[0] - MCX, dy = q[1] - MCY, dl = Math.hypot(dx, dy);
    let side = dl < 20 ? 1 : (dx >= 0 ? 1 : -1);
    if (q[0] + side * (10 + w) > WIN.x + WIN.w - 6 || q[0] + side * (10 + w) < WIN.x + 6) side = -side;
    const ly = q[1] + (dl < 20 ? -14 : (dy / (dl || 1)) * 12) - 4, lx = side > 0 ? q[0] + 9 : q[0] - 9 - w;
    c.fillStyle = 'rgba(14,34,54,.78)'; c.beginPath(); c.roundRect(lx, ly - 13, w, 20, 6); c.fill();
    txt(c, name, lx + w / 2, ly + 2, 700, 15, FB, passed ? '#FFE08A' : '#F4F8FB', 'center');
  });
  // voyageurs : du dernier au premier pour que le leader reste visible
  order.slice().reverse().forEach(k => {
    const it = Ls[k], q = worldPx(tl, it, raceG(tl, k, u)), a = 2.4 * k, jr = 3 + k * 1.3, x = q[0] + Math.cos(a) * jr, y = q[1] + Math.sin(a) * jr;
    const pl = tl.places.find(p => tl.top[p.i] === it && t >= p.reveal);
    if (pl){ const kk = clamp01((t - pl.reveal) / .5); c.strokeStyle = MEDAL[pl.i]; c.lineWidth = 4; c.globalAlpha = alpha * (1 - kk * .25); c.beginPath(); c.arc(x, y, 14 + 10 * (1 - easeOut(kk)), 0, 7); c.stroke(); c.globalAlpha = alpha; }
    if (!(it.logo && drawLogo(c, it.logo, x, y, 13, it.col))){
      c.fillStyle = it.col; c.beginPath(); c.arc(x, y, 10, 0, 7); c.fill();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 2.5; c.stroke();
      txt(c, String(k + 1), x, y + 4.5, 800, 13, FD, '#FFFFFF', 'center');
    }
    if (pl && pl.i === 0) drawCrown(c, x, y - 40, 32);
  });
  c.restore();
  // panneau de droite
  const px = 706, pw = 1244 - px, rh = Math.min(52, 400 / K), top = 226;
  c.fillStyle = 'rgba(255,255,255,.06)'; c.beginPath(); c.roundRect(px - 14, 150, pw + 28, 524, 16); c.fill();
  txt(c, `Trajet : ${fmt(L)} km`, px, 186, 700, 24, FD, '#F4F8FB', 'left');
  const sm = tl.stride * 1000, smTxt = sm >= 10 ? fmt(sm) : (Math.round(sm * 100) / 100).toString().replace('.', ',');
  const bs = ui.pod.scope === 'teams' ? (ui.basis === 'coef' ? 'Total compensé · ' : ui.basis === 'avg' ? 'Moyenne · ' : '') : '';
  txt(c, bs + (isM() ? '1 km = 1 000 m' : `1 pas = ${smTxt} m`), px + pw, 186, 600, 18, FB, '#9FB4C5', 'right');
  let last = -1; cities.forEach((ct, i) => { if (lead > 0 && lead >= R.cum[i] - 1e-6) last = i; });
  const doneAll = lead >= L;
  fit(c, last < 0 ? 'Départ : ' + (cities[0].name || '…') : (doneAll ? 'Arrivée atteinte à ' : 'Dernière étape franchie : ') + (cities[last].name || '…'), px, top - 6, pw, 600, 18, 13, FB, '#FFE08A', 'left');
  S.ys = S.ys || {}; const ease = 1 - Math.pow(.002, (S.ticks || 1) / 60);
  order.forEach((k, r) => { if (S.ys[k] == null) S.ys[k] = r * rh; S.ys[k] += (r * rh - S.ys[k]) * ease; });
  const sortedK = order.slice().sort((a, b) => a - b);
  sortedK.forEach(k => {
    const it = Ls[k], y = top + 20 + S.ys[k], pl = tl.places.find(p => tl.top[p.i] === it && t >= p.reveal);
    c.globalAlpha = alpha;
    const lgw = it.logo && drawLogo(c, it.logo, px + 16, y, 15, it.col);
    if (!lgw){ c.fillStyle = it.col; c.beginPath(); c.arc(px + 16, y, 14, 0, 7); c.fill(); txt(c, String(k + 1), px + 16, y + 5, 800, 15, FD, '#FFFFFF', 'center'); }
    if (pl) { if (lgw) badge(c, px + 29, y + 11, 9, pl.i, clamp01((t - pl.reveal) / .3)); else badge(c, px + 16, y, 15, pl.i, clamp01((t - pl.reveal) / .3)); }
    fit(c, it.name, px + 42, y - 3, pw - 190, 700, 22, 14, FB, '#F4F8FB', 'left');
    txt(c, `${fmt(km[k])} km`, px + pw, y - 3, 700, 22, FD, '#F4F8FB', 'right');
    const bw = pw - 42, f = clamp01(km[k] / L);
    c.fillStyle = 'rgba(255,255,255,.14)'; c.beginPath(); c.roundRect(px + 42, y + 8, bw, 7, 3.5); c.fill();
    if (f > 0){ c.fillStyle = it.col; c.beginPath(); c.roundRect(px + 42, y + 8, Math.max(7, bw * f), 7, 3.5); c.fill(); }
  });
  if (items_more(tl)) txt(c, `+ ${tl.items.length - K} autres au classement`, px, 664, 500, 16, FB, '#9FB4C5', 'left');
}
const items_more = tl => tl.items.length > tl.lanes.length;

/* ----- Registre des animations ----- */
const SCENES = {
  podium: {id:'podium', name:'Podium', desc:'Les trois marches se dressent, puis le reste du classement.', build: buildPodium, main: drawPodiumScene, events: eventsPodium,
    icon:'<rect x="9" y="5" width="6" height="15"/><rect x="2.5" y="11" width="6" height="9"/><rect x="15.5" y="14" width="6" height="6"/>'},
  course: {id:'course', name:'Course', desc:'Chaque coureur avance selon son nombre de pas.', build: items => buildRace(items, SCENES.course, 3.4, 9.0), main: drawCourse, events: eventsRace,
    icon:'<path d="M2 20h20"/><circle cx="14" cy="5" r="1.8"/><path d="M13 8l-2.5 4.5 3.5 2 1 4.5M11 12.5l-4 1M13.5 8.5l4 2"/>'},
  ballons: {id:'ballons', name:'Montgolfières', desc:'Plus on a de pas, plus la montgolfière monte haut.', build: buildBalloons, main: drawBalloons, events: eventsBalloons,
    icon:'<circle cx="12" cy="9" r="6.5"/><path d="M7.8 14l3 4.5h2.4l3-4.5M10.5 22h3v-3.5h-3z"/>'},
  slot: {id:'slot', name:'Machine à sous', desc:'Trois rouleaux tournent et s’arrêtent sur les gagnants.', build: buildSlot, main: drawSlot, events: eventsSlot,
    icon:'<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M9 5v14M15 5v14"/>'},
  envelopes: {id:'envelopes', name:'Enveloppes', desc:'On ouvre l’enveloppe, la carte du gagnant en sort.', build: buildEnvelopes, main: drawEnvelopes, events: eventsEnvelopes,
    icon:'<rect x="2.5" y="6" width="19" height="13" rx="2"/><path d="M3 8l9 6 9-6"/>'},
  feux: {id:'feux', name:'Feux d’artifice', desc:'Un feu d’artifice éclate pour chaque place.', build: buildFireworks, main: drawFireworks, events: eventsFireworks,
    icon:'<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>'},
  barres: {id:'barres', name:'Barres en direct', desc:'Les barres se remplissent et se réordonnent en direct.', build: items => buildRace(items, SCENES.barres, 1.2, 8.0), main: drawBars, events: eventsRace,
    icon:'<path d="M3 6h11M3 12h18M3 18h7"/>'},
  monde: {id:'monde', name:'Tour du monde', desc:'Les équipes avancent sur un planisphère vu du pôle Nord, de ville en ville.', build: buildWorld, main: drawWorld, events: eventsWorld, settings: true,
    icon:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18"/>'}
};
const curScene = () => SCENES[ui.pod.anim] || SCENES.podium;

/* ----- Image complète ----- */
function drawVideoFrame(c, tl, t, ticks, S){
  S.ticks = ticks;
  drawBg(c);
  if (t < tl.sceneEnd){
    c.save(); tl.scene.main(c, tl, t, tl.rest.length || tl.champ ? clamp01((tl.sceneEnd - t) / .4) : 1, S); c.restore();
  }
  drawChamp(c, tl, t);
  tl.rest.forEach(pg => { if (t >= pg.start && t < pg.start + pg.dur) drawRestPage(c, tl, t, pg); });
  if (tl.rest.length && t >= tl.endStart){
    c.save(); c.globalAlpha = clamp01((t - tl.endStart) / .5);
    txt(c, 'Bravo à tous les participants !', VW/2, VH/2 + 14, 800, 66, FD, '#F4F8FB', 'center');
    c.restore();
  }
  drawBrand(c);
  S.events.forEach(ev => { if (!ev.done && t >= ev.t){ ev.done = true; ev.fn(); } });
  stepConfetti(c, S, ticks);
  c.globalAlpha = 1; txt(c, tl.caption, VW/2, VH - 26, 500, 22, FB, '#9FB4C5', 'center');
}
async function loadFonts(){
  try { await Promise.all([document.fonts.load('800 40px "Bricolage Grotesque"'), document.fonts.load('700 30px "Bricolage Grotesque"'), document.fonts.load('600 28px "Figtree"'), document.fonts.load('500 22px "Figtree"')]); } catch(e){}
}

/* ----- Lecture à l'écran (toutes les animations sauf le podium DOM) ----- */
async function playScene(){
  const items = podiumItems(); if (!items.length) return;
  const my = ++run; playing = true; ctl = {skip:false, wake:null};
  const stage = $('#stage'); stage.classList.add('cv');
  stage.innerHTML = `<canvas id="scv" width="${VW}" height="${VH}" role="img" aria-label="Animation du classement"></canvas>`;
  $('#skip').hidden = false; $('#replay').hidden = true; $('#next').hidden = true;
  { const eb = $('#export-btn'); if (eb) eb.hidden = true; }
  await loadFonts(); await preloadLogos(items); if (my !== run) return;
  const cvEl = $('#scv'), c = cvEl.getContext('2d'), tl = curScene().build(items);
  const S = {parts: [], events: [], ys: {}, calm: REDUCED}; S.events = makeEvents(tl, S);
  let vt = 0, cueIdx = 0, waiting = false, prev = performance.now();
  const frame = now => {
    if (my !== run || !cvEl.isConnected) return;
    const dt = Math.min(.1, (now - prev) / 1000); prev = now;
    if (ctl.skip) vt += dt * 8; else if (!waiting) vt += dt;
    if (ui.pod.manual && !ctl.skip){
      const cue = tl.cues[cueIdx];
      if (cue != null && vt >= cue){
        vt = cue;
        if (!waiting){ waiting = true; $('#next').hidden = false; ctl.wake = () => { waiting = false; cueIdx++; vt = cue + .001; $('#next').hidden = true; ctl.wake = null; }; }
      }
    }
    const t = Math.min(tl.total, vt);
    drawVideoFrame(c, tl, t, dt * 60, S);
    if (vt >= tl.total){
      playing = false; $('#skip').hidden = true; $('#next').hidden = true; $('#replay').hidden = false;
      const eb = $('#export-btn'); if (eb) eb.hidden = false; return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* ----- Export vidéo ----- */
async function exportVideo(){
  const items = podiumItems(); if (!items.length) return;
  const my = ++expRun, box = $('#exp'); if (!box) return;
  expBlob = null;
  if (!canRecord){
    box.innerHTML = `<section class="panel"><h2>Export vidéo</h2><p class="muted" style="margin:0">Ce navigateur ne permet pas d’enregistrer la vidéo. Essaie avec Chrome, Edge ou Firefox sur ordinateur.</p><div class="row" style="margin-top:14px"><button class="btn ghost" data-act="exp-cancel">Fermer</button></div></section>`;
    return;
  }
  box.innerHTML = `<section class="panel"><h2>Export vidéo <small id="exp-state">Enregistrement en cours</small></h2>
    <canvas id="vcv" width="${VW}" height="${VH}" role="img" aria-label="Aperçu de la vidéo en cours d’enregistrement"></canvas>
    <div class="pbar"><span id="exp-bar"></span></div>
    <p class="muted" id="exp-msg" style="margin:10px 0 0">La vidéo se joue en direct puis s’enregistre. Garde cet onglet affiché jusqu’à la fin.</p>
    <div class="row" id="exp-act" style="margin-top:14px"><button class="btn ghost" data-act="exp-cancel">Annuler</button></div></section>`;
  box.scrollIntoView({behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest'});
  await loadFonts(); await preloadLogos(items);
  if (my !== expRun) return;
  const cvEl = $('#vcv'), c = cvEl.getContext('2d'), sc = curScene(), tl = sc.build(items);
  const S = {parts: [], events: [], ys: {}, calm: false}; S.events = makeEvents(tl, S);
  const mime = pickMime(); expExt = /mp4/.test(mime) ? 'mp4' : 'webm';
  let rec, chunks = [];
  try {
    rec = new MediaRecorder(cvEl.captureStream(30), mime ? {mimeType: mime, videoBitsPerSecond: 6000000} : {});
  } catch(e){ $('#exp-state').textContent = 'Indisponible'; $('#exp-msg').textContent = 'Ce navigateur ne peut pas enregistrer la vidéo.'; return; }
  rec.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
  const stopped = new Promise(res => { rec.onstop = res; });
  rec.start(500);
  const t0 = performance.now(); let prev = t0;
  const finish = async () => {
    await new Promise(r => setTimeout(r, 250));
    try { if (rec.state !== 'inactive') rec.stop(); } catch(e){}
    await stopped;
    if (my !== expRun) return;
    expBlob = new Blob(chunks, {type: (rec.mimeType || mime || 'video/webm').split(';')[0]});
    const st = $('#exp-state'), msg = $('#exp-msg'), act = $('#exp-act'), bar = $('#exp-bar');
    if (!st) return;
    bar.style.width = '100%'; st.textContent = 'Vidéo prête';
    msg.textContent = `${sc.name} · ${expExt.toUpperCase()} · ${Math.round(tl.total)} s · ${(expBlob.size / 1048576).toFixed(1)} Mo`;
    let href = ''; try { href = URL.createObjectURL(expBlob); } catch(e){}
    act.innerHTML = `${dl ? '<button class="btn gold" data-act="exp-save">Enregistrer la vidéo</button>' : ''}${href ? `<a class="btn ${dl ? 'ghost' : 'gold'}" href="${href}" download="animation-acp-${sc.id}.${expExt}">Télécharger (.${expExt})</a>` : ''}<button class="btn ghost" data-act="export-video">Refaire</button><button class="btn ghost" data-act="exp-cancel">Fermer</button>`;
    if (!dl && !href) msg.textContent += ' · Aucun téléchargement possible dans cette vue.';
  };
  const frame = now => {
    if (my !== expRun || !cvEl.isConnected){ try { if (rec.state !== 'inactive') rec.stop(); } catch(e){} return; }
    const t = Math.min(tl.total, (now - t0) / 1000), dt = Math.min(.1, (now - prev) / 1000); prev = now;
    drawVideoFrame(c, tl, t, dt * 60, S);
    const bar = $('#exp-bar'); if (bar) bar.style.width = (t / tl.total * 100) + '%';
    const msg = $('#exp-msg'); if (msg) msg.textContent = `Enregistrement : ${Math.floor(t)} s sur ${Math.ceil(tl.total)} s. Garde cet onglet affiché.`;
    if (t >= tl.total) finish(); else requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
async function saveVideo(){
  if (!expBlob || !dl) return;
  try { await dl.save({filename: 'animation-kit-ecole-' + curScene().id + '.' + expExt, data: expBlob}); }
  catch(e){ if (e && e.code !== 'declined'){ const m = $('#exp-msg'); if (m) m.textContent = 'L’enregistrement a échoué (' + (e.code || 'erreur') + '). Utilise le lien « Télécharger » ci-dessous.'; } }
}

/* ---------- Supabase : connexions, rôles, codes élèves et espace élève ---------- */
const CFG = window.OISCL_CONFIG || {};
const ROLE_LBL = {admin:'Administrateur', referent:'Référent d’équipe', lecteur:'Lecteur', eleve:'Élève', attente:'En attente'};
const TOKKEY = 'oiscl-eleve-session';
ui.k = {who:'', err:'', busy:false}; ui.acc = {show:false, msg:''}; ui.auth = {view:'login', email:'', msg:'', err:'', busy:false}; ui.loadErr = '';
let members = [], hasAdmin = true, pendingPins = false, chan = null, rtTimer = 0;
const isStaff = () => role === 'admin' || role === 'referent';
const fullStaff = () => role === 'admin';
const studentMode = () => role === 'eleve';
const studentPid = () => (student && student.pid && state.players.some(p => p.id === student.pid)) ? student.pid : '';
const scoped = () => studentMode() || role === 'referent';
const myTeamIds = () => (member && Array.isArray(member.teams)) ? member.teams : [];
function staffAllowed(p){
  if (!p) return false;
  if (role === 'admin') return true;
  if (role === 'referent') return (p.teamIds || []).some(t => myTeamIds().includes(t));
  return false;
}
function allowedPlayer(p){ if (!p) return false; return studentMode() ? p.id === studentPid() : staffAllowed(p); }
const entryPool = () => scoped() ? state.players.filter(allowedPlayer) : state.players;
const myTeams = () => role === 'referent' ? state.teams.filter(t => myTeamIds().includes(t.id)) : state.teams;
const dataOf = s => { const o = Object.assign({}, s); delete o.steps; delete o.pins; delete o.profiles; return o; };
const stripPins = s => { if (s && typeof s === 'object') delete s.pins; return s; };
const hashNoPins = s => hashOf(Object.assign({}, s, {pins: {}}));
function keepAccess(next){
  const cur = Object.fromEntries(Object.entries(state.pins || {}).filter(([k]) => (next.players || []).some(p => p.id === k)));
  next.pins = Object.assign({}, next.pins || {}, cur);
  pendingReplace = true; pendingPins = true;
  return next;
}
const IC = {
  params:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.6c2.8.1 4.8 1.8 5.4 4.9"/>',
  pas:'<path d="M7 3c1.8 0 2.8 2.4 2.8 5S8.4 12.6 6.8 12.6 4.3 10.8 4.3 8.2 5.2 3 7 3zM4.6 14.7l4.6.3-.2 3a2.2 2.2 0 0 1-4.4-.3z"/><path d="M17 6.5c1.8 0 2.7 5.2 2.7 7.8s-1.4 4.6-3 4.6-2.5-1.8-2.5-4.4S15.2 6.5 17 6.5z"/>',
  inter:'<path d="M4 7h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v4H4z"/>',
  seances:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M8.5 10h7M8.5 14h7M8.5 18h4"/>',
  classement:'<path d="M4 20V11M10 20V5M16 20v-7M2 20h20"/>',
  podium:'<rect x="9" y="5" width="6" height="15"/><rect x="2.5" y="11" width="6" height="9"/><rect x="15.5" y="14" width="6" height="6"/>'
};
const SECTIONS = [
  {id:'home', label:'Accueil et routines', short:'Accueil', pages:[['accueil','Accueil et routines',null,'Accueil'],['routines','Routines du jour','accueil']]},
  {id:'apq', label:'APQ', short:'APQ', pages:[['apq-videos','Vidéos'],['apq','Séances'],['apq-maths','APQ et maths','apq'],['apq-ang','APQ et anglais','apq']]},
  {id:'projets', label:'Projets', short:'Projets', pages:[['pas','Challenges pas',null,'Saisie des pas'],['classement','Classements','pas'],['podium','Podium animé','pas'],['historique','Historique','pas'],['medailles','Médailles','pas'],['p-challenges','Création challenge','pas'],['u-players','Élèves','pas'],['u-teams','Équipes','pas'],['u-compose','Composer les équipes','pas'],['comptes','Comptes et codes','pas'],['sante','Santé'],['srav','SRAV'],['cycles','Cycles EPS']]},
  {id:'epsi', label:'Générateur EPS & interdisciplinarités', short:'EPS & interdis.', pages:[['seances','Générateur EPS'],['i-fr','Interdisciplinarités',null,'Français'],['i-maths','Mathématiques','i-fr'],['i-hist','Histoire','i-fr'],['i-geo','Géographie','i-fr'],['i-ang','Anglais','i-fr'],['i-svt','SVT','i-fr'],['i-pc','Physique-chimie','i-fr'],['i-tech','Technologie','i-fr'],['i-emc','EMC','i-fr'],['i-arts','Arts plastiques','i-fr'],['i-mus','Éducation musicale','i-fr']]},
  {id:'admin', label:'Administration', short:'Admin.', pages:[['params','Réglages'],['programmes','Programmes scolaires'],['sauv','Sauvegardes'],['r-boutons','Boutons d’accès rapide'],['rgpd','Données personnelles (RGPD)'],['securite','Sécurité'],['ia','Moteur IA'],['tiers','Applications tierces'],['confid','Confidentialité']]}
];
const ALL_PAGES = SECTIONS.flatMap(sc => sc.pages.map(p => p[0])).concat(['moi', 'profil']);
const SETUP_PAGES = {'u-players':'players', 'u-teams':'teams', 'u-compose':'compose', 'p-challenges':'challenges', 'p-composech':'composech'};
const ALLOW = {
  referent: ['accueil','tableau','routines','r-boutons','pas','classement','historique','podium','comptes','i-fr','i-maths','i-hist','i-geo','i-ang','i-svt','i-pc','i-tech','i-emc','i-arts','i-mus','seances','sante','srav','cycles','apq','apq-videos','apq-maths','apq-ang','r-boutons','confid','tiers'],
  lecteur: ['accueil','tableau','routines','r-boutons','u-players','u-teams','pas','classement','historique','podium','i-fr','i-maths','i-hist','i-geo','i-ang','i-svt','i-pc','i-tech','i-emc','i-arts','i-mus','seances','sante','srav','cycles','apq','apq-videos','apq-maths','apq-ang','r-boutons','confid']
};
const pageLabel = (k, l) => k === 'comptes' && role !== 'admin' ? 'Codes élèves' : k === 'pas' && isM() ? 'Saisie des mètres' : l;
ui.lastPage = {};
function tabsFor(){
  if (!loaded || (mode !== 'staff' && mode !== 'student')) return [];
  if (studentMode()) return studentPid() ? [['accueil','Accueil','Accueil'], ['tableau','Mon challenge','Challenge'], ['moi', 'Mes ' + ul(), 'Mes pas'], ['historique','Historique','Historique'], ['classement','Classements','Classement'], ['podium','Podium animé','Podium'], ['sante','Santé','Santé'], ['profil','Mon profil','Profil'], ['confid','Confidentialité','Vie privée']] : [];
  const ok = role === 'admin' ? null : (ALLOW[role] || []);
  return SECTIONS.flatMap(sc => sc.pages.filter(p => !ok || ok.includes(p[0])).map(p => [p[0], pageLabel(p[0], p[3] || p[1]), p[1]])).concat([['profil', 'Profil', 'Profil']]);
}
Object.assign(IC, {
  admin: IC.params,
  apq: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M10 2h4M12 2v3"/>',
  routines: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/><path d="M9 8h6"/>',
  challenge: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8.5 20h7l-1-3h-5z"/>',
  sante: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M7.5 12h2.5l1-2 2 4 1-2h2.5"/>',
  home: '<path d="M3 11 L12 3 L21 11"/><path d="M5 9.5 V20 H10 V14 H14 V20 H19 V9.5"/>',
  hist: '<path d="M3 3 V21 H21"/><path d="M7 15 L11 10 L14 13 L20 6"/>',
  prof: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6.2 8-6.2s7.2 2.2 8 6.2"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8.5 3 L12 9 L15.5 3"/><path d="M12 12.6l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z"/>'
});
const SEC_COL = {home: '#F5B700', params: '#9FB4C5', users: '#B48CF2', pas: '#6F93FF', inter: '#2CC4A0', routines: '#B48CF2', projets: '#6F93FF', epsi: '#FF8A5B', admin: '#9FB4C5', challenge: '#6F93FF', seances: '#FF8A5B', sante: '#FF6F91', apq: '#FFB020'};
IC.projets = IC.challenge; IC.epsi = IC.seances;
const STU_NAV = {accueil: ['home', '#F5B700'], tableau: ['challenge', '#3AA0E8'], moi: ['pas', '#6F93FF'], historique: ['hist', '#2CC4A0'], classement: ['classement', '#B48CF2'], podium: ['podium', '#FF8A5B'], sante: ['sante', '#FF6F91'], profil: ['prof', '#FF7BA9']};
function navBtn(attrs, label, short, icon, col, on, sub){
  return `<button class="snav" ${attrs} style="--sc:${col}" ${on ? 'aria-current="page"' : ''}><span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></span><span class="l">${esc(label)}</span><span class="s">${esc(short)}</span></button>${sub || ''}`;
}
function renderNav(tabs){
  const main = $('#tabs'), sub = $('#subtabs'), app = $('#app');
  app.classList.toggle('noside', !tabs.length);
  if (!tabs.length){ main.innerHTML = ''; sub.hidden = true; sub.innerHTML = ''; return; }
  if (studentMode()){
    const own = studentPid();
    main.innerHTML = tabs.map(([k, l, s2]) => { const [ic, col] = STU_NAV[k] || ['pas', '#6F93FF']; const on = ui.tab === k && (k !== 'profil' || !ui.prof || ui.prof === own);
      return navBtn(k === 'profil' ? `data-act="prof" data-id="${own}"` : `data-act="tab" data-tab="${k}"`, l, s2, IC[ic], col, on); }).join('');
    sub.hidden = true; sub.innerHTML = ''; return;
  }
  const allowed = new Map(tabs.map(t => [t[0], t[1]]));
  const secs = SECTIONS.map(sc => Object.assign({}, sc, {all: sc.pages, pages: sc.pages.filter(p => allowed.has(p[0]) && !(p[2] && allowed.has(p[2])))})).filter(sc => sc.pages.length);
  const cur = secs.find(sc => sc.all.some(p => p[0] === ui.tab && allowed.has(p[0])));
  const parentOf = k => { const p = cur && cur.all.find(x => x[0] === k); return p && p[2] && allowed.has(p[2]) ? p[2] : k; };
  if (cur) ui.lastPage[cur.id] = ui.tab;
  main.innerHTML = secs.map(sc => { const on = cur && cur.id === sc.id, multi = sc.pages.length > 1;
    return navBtn(`data-act="sec" data-sec="${sc.id}"`, sc.label, sc.short, IC[sc.id], SEC_COL[sc.id], on,
      on && multi ? `<div class="ssub" style="--sc:${SEC_COL[sc.id]}">${sc.pages.map(([k, l]) => `<button class="ssubi" data-act="tab" data-tab="${k}" ${parentOf(ui.tab) === k ? 'aria-current="page"' : ''}>${esc(pageLabel(k, l))}</button>`).join('')}</div>` : ''); }).join('');
  if (cur && cur.pages.length > 1){
    sub.hidden = false;
    sub.innerHTML = cur.pages.map(([k, l]) => `<button class="tab" data-act="tab" data-tab="${k}" ${parentOf(ui.tab) === k ? 'aria-current="page"' : ''}>${esc(pageLabel(k, l))}</button>`).join('');
  } else { sub.hidden = true; sub.innerHTML = ''; }
}
function setTitle(tabs){
  const el = $('#ptitle'); if (!el) return;
  if (!tabs.length){ el.innerHTML = ''; return; }
  let label = (tabs.find(t => t[0] === ui.tab) || [])[1] || '', icon = IC.pas, col = '#6F93FF';
  if (studentMode()){ const n = STU_NAV[ui.tab]; if (n){ icon = IC[n[0]]; col = n[1]; } if (ui.tab === 'profil' && ui.prof && ui.prof !== studentPid()) label = 'Profil'; }
  else { const sc = SECTIONS.find(x => x.pages.some(p => p[0] === ui.tab)); if (sc){ icon = IC[sc.id]; col = SEC_COL[sc.id]; if (sc.pages.length > 1) label = sc.label + ' · ' + label; else label = sc.label; } if (ui.tab === 'profil'){ icon = IC.prof; col = '#FF7BA9'; label = 'Profil'; } }
  el.innerHTML = `<span class="pi" style="--sc:${col}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></span><span>${esc(label)}</span>`;
}
function decorateUserbar(){
  const el = $('#userbar'); if (!el || !loaded || !(mode === 'staff' || mode === 'student')) return;
  if (studentMode() && studentPid()){ const p = pById(studentPid()); el.insertAdjacentHTML('afterbegin', `<button class="ucard" data-act="prof" data-id="${p.id}">${avOf(p.id, 40)}<span>${esc(firstName(p.name) || p.name)}<small>Dossard ${p.bib}</small></span></button>`); }
  if (!studentMode()) el.insertAdjacentHTML('beforeend', `<button class="btn ghost sm" data-act="my-prof">Mes boutons d’accès rapide</button>`);
  el.insertAdjacentHTML('beforeend', `<button class="btn ghost sm" data-act="help">Revoir le tutoriel</button>`);
}

function goSection(id){
  const tabs = tabsFor(), sc = SECTIONS.find(x => x.id === id); if (!sc) return;
  const ok = sc.pages.map(p => p[0]).filter(k => tabs.some(t => t[0] === k)); if (!ok.length) return;
  go(id !== 'home' && ok.includes(ui.lastPage[id]) ? ui.lastPage[id] : ok[0]);
}
function viewSetupPage(sub){
  ui.setup.sub = sub;
  const body = sub === 'teams' ? setupTeams() : sub === 'challenges' ? setupChallenges2() + setupComposeCh() : sub === 'compose' ? setupCompose() : sub === 'composech' ? setupComposeCh() : setupPlayers();
  return `${ui.setup.msg ? `<div class="svmsg err" role="status" style="margin-bottom:14px">${esc(ui.setup.msg)}</div>` : ''}${body}`;
}
function viewSoon(title, icon){
  return `<section class="panel soon"><h2>${title}</h2>
    <p class="muted" style="margin:0 0 14px">Module en préparation. Il est déjà placé dans la navigation et suit les droits de chaque rôle.</p>
    <div class="empty"><svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true" style="fill:none;stroke:var(--accent);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round">${icon}</svg><strong>Bientôt disponible</strong></div></section>`;
}

/* — Mode local (test sur le PC, sans Supabase) — */
const OFFLINE = (() => { try { return sessionStorage.getItem('kit-offline') === '1'; } catch(e){ return false; } })();
const LKEY = OFFLINE ? 'kit-offline-v1' : 'oiscl-local-v2' + (CFG.client && CFG.client !== 'demo' ? '-' + CFG.client : ''), RKEY = 'oiscl-local-voir-comme';
let isLocal = false, localView = 'admin';
const LOCAL_WANTED = () => OFFLINE || CFG.mode === 'local' || (CFG.mode !== 'supabase' && (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)));
function bootLocal(){
  isLocal = true; storage = 'local'; sb = null; vcol = null; loadLocalVersions();
  try { const raw = localStorage.getItem(LKEY); if (raw) state = normalize(JSON.parse(raw)); } catch(e){}
  let v = 'admin'; try { v = localStorage.getItem(RKEY) || 'admin'; } catch(e){}
  applyLocalView(v);
}
function applyLocalView(v){
  me = {id: 'local', email: 'Test local'}; student = null; member = null; baseWrite = true;
  if (/^ref:/.test(v) && state.teams.some(t => t.id === v.slice(4))){ role = 'referent'; member = {teams: [v.slice(4)]}; mode = 'staff'; }
  else if (/^eleve:/.test(v) && state.players.some(p => p.id === v.slice(6))){ role = 'eleve'; student = {token: null, pid: v.slice(6), remember: true}; mode = 'student'; ui.tab = 'accueil'; }
  else if (v === 'lecteur'){ role = 'lecteur'; mode = 'staff'; baseWrite = false; }
  else { v = 'admin'; role = 'admin'; mode = 'staff'; }
  localView = v; try { localStorage.setItem(RKEY, v); } catch(e){}
  loaded = true; setStatus(baseWrite ? 'Enregistré sur ce PC' : 'Lecture seule', baseWrite ? 'ok' : 'err');
  render(); window.scrollTo({top:0});
}
function localUserbar(){
  const opt = (v, l) => `<option value="${esc(v)}" ${localView === v ? 'selected' : ''}>${esc(l)}</option>`;
  const teams = state.teams.length ? `<optgroup label="Professeur référent">${state.teams.map(t => opt('ref:' + t.id, 'Professeur référent · ' + t.name)).join('')}</optgroup>` : '';
  const pl = state.players.slice().sort((a, b) => byName(a.name, b.name));
  const studs = pl.length ? `<optgroup label="Utilisateur élève">${pl.map(p => opt('eleve:' + p.id, 'Élève · ' + p.name)).join('')}</optgroup><optgroup label="Utilisateur parent">${pl.map(p => opt('parent:' + p.id, 'Parent de ' + p.name)).join('')}</optgroup>` : '';
  return `<span class="rolechip local" title="Les données sont enregistrées dans ce navigateur, sur ce PC. Rien n’est envoyé en ligne.">Mode local</span>
    <label class="viewas">Voir comme <select class="in" data-chg="view-as" aria-label="Tester l’outil avec le rôle">${opt('dev', 'Développeur (cc2sdev)')}${opt('admin', 'Gestionnaire école')}${opt('prof', 'Professeur')}${opt('lecteur', 'Lecteur')}${teams}${studs}</select></label>`;
}
function localAccountsNote(){
  return `<section class="panel"><h2>Comptes encadrants</h2><p class="muted" style="margin:0">En mode local, il n’y a pas de vrais comptes. Pour tester ce que voit chaque rôle, utilise « Voir comme » en haut de la page (administrateur, lecteur, référent d’une équipe, élève). Les comptes réels se gèrent ici une fois le site en ligne avec Supabase.</p></section>`;
}
document.addEventListener('change', e => { if (e.target && e.target.dataset && e.target.dataset.chg === 'view-as' && isLocal){ if (dirty) flush(); ui.tab = 'accueil'; ui.prof = ''; ui.ob = null; applyLocalView(e.target.value); } });
function renderUserbar(){
  const el = $('#userbar'); if (!el) return;
  let h = '';
  if (isLocal && loaded){ el.innerHTML = localUserbar(); const st0 = $('#status'); if (st0) st0.hidden = false; return; }
  if (loaded && mode === 'student'){
    const p = state.players.find(x => x.id === studentPid());
    h = `${p ? `<span class="rolechip me">${esc(firstName(p.name) || p.name)} · dossard ${p.bib}</span>` : ''}<button class="btn ghost sm" data-act="s-logout">Se déconnecter</button>`;
  } else if (loaded && (mode === 'staff' || mode === 'pending')){
    h = `<span class="rolechip" title="${esc(me.email)}">${ROLE_LBL[realRole] || ROLE_LBL[role] || ''}</span><button class="btn ghost sm" data-act="staff-logout">Se déconnecter</button>`;
  }
  el.innerHTML = h;
  const st = $('#status'); if (st) st.hidden = !(loaded && (mode === 'staff' || mode === 'student'));
}
function roleBanner(){
  if (role === 'referent' && !myTeams().length) return `<div class="banner"><span>Aucune équipe ne t’est encore attribuée. L’administrateur doit cocher tes équipes dans l’onglet « Comptes ».</span></div>`;
  return '';
}
function authView(){
  if (mode === 'config') return viewConfig();
  if (mode === 'landing') return viewKiosk();
  if (mode === 'staffLogin') return viewStaffLogin();
  if (mode === 'recovery') return viewRecovery();
  if (mode === 'pending') return viewPending();
  if (mode === 'error') return `<section class="panel kiosk"><h2>Données indisponibles</h2><p class="muted">${esc(ui.loadErr || 'Le serveur ne répond pas.')}</p><div class="row" style="justify-content:center;margin-top:14px"><button class="btn" data-act="reload">Réessayer</button><button class="btn ghost" data-act="staff-logout">Se déconnecter</button></div></section>`;
  return '';
}
let bibLogo = '<span class="bib" aria-hidden="true"><i></i><i></i><i></i><i></i>CC2S Kit École</span><span class="bibsub">Kit École</span>';
function viewConfig(){
  return `<section class="panel kiosk">${bibLogo}<h2>Configuration requise</h2>
    ${window.supabase ? `<p class="muted" style="text-align:left">Ouvre le fichier <strong>config.js</strong> et renseigne l’adresse de ton projet Supabase et sa clé publique (Supabase › Project Settings › API), puis enregistre-le sur GitHub : le site est republié tout seul.</p>` : `<p class="muted" style="text-align:left"><strong>La bibliothèque Supabase n’est pas chargée</strong> : la publication GitHub n’a pas copié le dossier <code>vendor</code>. Vérifie que le fichier <code>.github/workflows/publier.yml</code> est bien dans le dépôt et que <strong>Settings › Pages › Source</strong> vaut <strong>GitHub Actions</strong>, puis relance « Publier le site » dans l’onglet Actions.</p>`}
    ${window.supabase ? '' : '<div class="note warn" style="text-align:left;margin-top:12px">La bibliothèque Supabase n’a pas pu se charger : vérifie la connexion internet.</div>'}</section>`;
}

/* — Espace élève : connexion — */
function viewKiosk(){
  const k = ui.k;
  return `<section class="panel kiosk">${bibLogo}
    <h2>Espace élève</h2>
    <p class="muted" style="margin:0">Écris ton nom (ou ton numéro de dossard) et ton code secret à 6 chiffres.</p>
    <form id="k-form" autocomplete="off" novalidate>
      <label>Nom ou dossard<input class="in" id="k-who" autocomplete="off" spellcheck="false" value="${esc(k.who)}"></label>
      <label>Code secret<input class="in pinin" id="k-pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></label>
      <label class="chk" style="font-weight:500;display:flex"><input type="checkbox" id="k-remember"> Rester connecté sur cet appareil (mon téléphone personnel)</label>
      <p class="kerr" role="alert">${esc(k.err)}</p>
      <button class="btn big gold" type="submit" ${k.busy ? 'disabled' : ''}>${k.busy ? 'Connexion…' : 'Entrer'}</button></form>
    <div class="kexit"><button class="link" data-act="go-staff">Connexion encadrant</button></div>
  </section>`;
}
function focusK(){ setTimeout(() => { const w = $('#k-who'), p = $('#k-pin'); if (w && !w.value) w.focus(); else if (p) p.focus(); }, 30); }
async function kioskLogin(){
  const k = ui.k; if (k.busy) return;
  const who = (($('#k-who') || {}).value || '').trim(), pin = (($('#k-pin') || {}).value || '').trim(), rem = !!(($('#k-remember') || {}).checked);
  k.who = who;
  if (!who || !/^\d{4,6}$/.test(pin)){ k.err = 'Écris ton nom et ton code secret (6 chiffres).'; render(); focusK(); return; }
  k.busy = true; k.err = ''; render();
  let r; try { r = await sb.rpc('student_login', {p_who: who, p_pin: pin, p_days: rem ? 60 : 1}); } catch(e){ r = {error: e}; }
  k.busy = false;
  const d = r && r.data;
  if (r.error || !d){ k.err = 'Connexion impossible pour le moment. Réessaie dans un instant.'; render(); focusK(); return; }
  if (!d.ok){
    k.err = d.reason === 'locked' ? 'Trop d’essais : attends 10 minutes ou demande ton code à ton encadrant.'
      : d.reason === 'nopin' ? 'Tu n’as pas encore de code : demande-le à ton encadrant.'
      : 'Nom ou code incorrect. Réessaie.';
    render(); focusK(); return;
  }
  setToken(d.token, rem);
  if (!(await enterStudent(d.token, rem))){ k.err = 'Connexion impossible pour le moment.'; render(); }
}
function getToken(){ try { return localStorage.getItem(TOKKEY) || sessionStorage.getItem(TOKKEY) || ''; } catch(e){ return ''; } }
function tokenRemembered(){ try { return !!localStorage.getItem(TOKKEY); } catch(e){ return false; } }
function setToken(t, rem){ try { localStorage.removeItem(TOKKEY); sessionStorage.removeItem(TOKKEY); (rem ? localStorage : sessionStorage).setItem(TOKKEY, t); } catch(e){} }
function clearToken(){ try { localStorage.removeItem(TOKKEY); sessionStorage.removeItem(TOKKEY); } catch(e){} }
async function enterStudent(tok, rem){
  let r; try { r = await sb.rpc('student_data', {p_token: tok}); } catch(e){ r = {error: e}; }
  if (r.error || !r.data){ if (!r.error) clearToken(); return false; }
  student = {token: tok, pid: r.data.player_id, remember: rem == null ? tokenRemembered() : !!rem, kind: r.data.kind === 'parent' ? 'parent' : 'eleve', login: !!r.data.login}; realRole = 'eleve';
  role = 'eleve'; mode = 'student'; baseWrite = true; vcol = null; member = null;
  state = normalize(r.data.state || {}); loaded = true; ui.tab = 'accueil'; ui.entry.wdate = todayISO(); lastAct = Date.now(); resetK();
  setStatus('Enregistré', 'ok'); render(); window.scrollTo({top:0});
  return true;
}
const resetK = () => { ui.k = {who:'', err:'', busy:false}; };
async function logoutStudent(msg){
  await flushSteps();
  const tok = student && student.token;
  if (tok) sb.rpc('student_logout', {p_token: tok}).then(() => {}, () => {});
  clearToken(); student = null; role = 'attente'; realRole = 'attente'; mode = 'landing'; state = emptyState();
  resetK(); ui.k.err = msg || ''; ui.tab = 'moi';
  try { document.activeElement && document.activeElement.blur(); } catch(e){}
  render(); window.scrollTo({top:0}); focusK();
}
let lastAct = Date.now();
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { lastAct = Date.now(); }, true));
setInterval(() => { if (mode === 'student' && student && !student.remember && Date.now() - lastAct > 300000) logoutStudent('Tu as été déconnecté après 5 minutes sans activité.'); }, 15000);
setInterval(async () => {
  if (!sb || mode !== 'student' || !student || stepQ.size || stepBusy || isTyping() || playing || document.hidden) return;
  let r; try { r = await sb.rpc('student_data', {p_token: student.token}); } catch(e){ return; }
  if (r.error) return;
  if (!r.data){ logoutStudent('Ta session a expiré : reconnecte-toi.'); return; }
  const next = normalize(r.data.state || {});
  if (JSON.stringify(next) !== JSON.stringify(state) && mode === 'student' && !stepQ.size && !isTyping() && !playing){ state = next; render(); }
}, 60000);
function viewMe(){
  const p = state.players.find(x => x.id === studentPid());
  if (!p) return `<div class="panel"><div class="empty"><strong>Joueur introuvable</strong>Demande à ton encadrant.</div></div>`;
  ui.entry.pid = p.id;
  const days = weekDates(), isCur = weekStartOf(todayISO(), state.weekStart) === days[0];
  const f = (d, o) => parseISO(d).toLocaleDateString('fr-FR', o);
  const range = `${f(days[0], {day:'numeric', month:'long'})} au ${f(days[6], {day:'numeric', month:'long', year:'numeric'})}`;
  const ts = pTeamsOf(p);
  return `<section class="panel wk">
    <div class="mehead"><div><h2>Bonjour ${esc(firstName(p.name) || p.name)} !</h2><span class="muted">${ts.length ? esc(ts.map(t => t.name).join(' · ')) + ' · ' : ''}Dossard ${p.bib}</span></div></div>
    <div class="mestats" id="me-stats">${meStats(p)}</div>
    <div class="daybar">
      <div class="daynav"><button class="btn ghost sm" data-act="wk-week" data-n="-1" aria-label="Semaine précédente">‹</button>
        <span class="daylabel">Semaine du ${esc(range)}</span>
        <button class="btn ghost sm" data-act="wk-week" data-n="1" aria-label="Semaine suivante">›</button>
        ${isCur ? '' : `<button class="btn ghost sm" data-act="wk-today">Cette semaine</button>`}</div>
      <div class="muted tn" id="wk-sum"></div>
    </div>
    <div class="wlist2">${days.map(d => weekRow(p, d)).join('')}</div>
    <p class="muted" style="margin:14px 0 0;font-size:13px">Tape ton nombre de ${ul()} pour chaque jour, ou touche un montant. Tout est enregistré automatiquement.${student && student.remember ? '' : ' Pense à te déconnecter quand tu as fini.'}</p>
  </section>`;
}
function meStats(p){
  p = p || state.players.find(x => x.id === studentPid()); if (!p) return '';
  const all = playerTotals(), mine = all.find(x => x.p.id === p.id) || {total:0};
  const pos = all.filter(x => x.total > mine.total).length + 1;
  const ts = pTeamsOf(p), tr = ts[0] ? rankedTeams().findIndex(x => x.t.id === ts[0].id) : -1;
  return `<div class="mestat"><span>Mon total</span><b>${fmt(mine.total)} ${uw()}</b></div>
      <div class="mestat"><span>Mon rang</span><b>${mine.total ? (pos === 1 ? '1er' : pos + 'e') : '–'} <small class="muted" style="font:500 14px var(--f-body)">sur ${all.length}</small></b></div>
      ${tr >= 0 ? `<div class="mestat"><span>Rang de mon équipe</span><b>${tr === 0 ? '1re' : (tr + 1) + 'e'}</b></div>` : ''}`;
}

/* — Encadrants : connexion par e-mail et mot de passe — */
const siteUrl = () => location.origin + location.pathname;
function viewStaffLogin(){
  const a = ui.auth, v = a.view;
  const title = v === 'signup' ? 'Créer un compte encadrant' : v === 'forgot' ? 'Mot de passe oublié' : 'Connexion encadrant';
  const btn = v === 'signup' ? 'Créer mon compte' : v === 'forgot' ? 'Recevoir un lien par e-mail' : 'Se connecter';
  return `<section class="panel kiosk">${bibLogo}<h2>${title}</h2>
    ${v === 'signup' ? '<p class="muted" style="margin:0">Après la création, l’administrateur devra te donner un rôle.</p>' : ''}
    <form id="auth-form" novalidate>
      <label>Adresse e-mail (ou identifiant développeur)<input class="in" id="au-email" type="text" autocapitalize="none" autocomplete="username" value="${esc(a.email)}"></label>
      ${v !== 'forgot' ? `<label>Mot de passe<input class="in" id="au-pass" type="password" autocomplete="${v === 'signup' ? 'new-password' : 'current-password'}"></label>` : ''}
      ${v === 'signup' ? '<small class="muted" style="margin-top:-6px">8 caractères minimum.</small>' : ''}
      <p class="kerr" role="alert">${esc(a.err)}</p>
      ${a.msg ? `<div class="svmsg" role="status" style="text-align:left">${esc(a.msg)}</div>` : ''}
      <button class="btn big gold" type="submit" ${a.busy ? 'disabled' : ''}>${a.busy ? 'Un instant…' : btn}</button></form>
    <div class="kexit">
      ${v !== 'login' ? '<button class="link" data-act="auth-view" data-v="login">J’ai déjà un compte</button>' : '<button class="link" data-act="auth-view" data-v="signup">Créer un compte</button><button class="link" data-act="auth-view" data-v="forgot">Mot de passe oublié</button>'}
      <button class="link" data-act="go-student">Espace élève</button></div>
  </section>`;
}
function viewRecovery(){
  const a = ui.auth;
  return `<section class="panel kiosk">${bibLogo}<h2>Nouveau mot de passe</h2>
    <form id="rec-form" novalidate><label>Nouveau mot de passe<input class="in" id="rec-pass" type="password" autocomplete="new-password"></label>
      <small class="muted" style="margin-top:-6px">8 caractères minimum.</small>
      <p class="kerr" role="alert">${esc(a.err)}</p>
      <button class="btn big gold" type="submit" ${a.busy ? 'disabled' : ''}>Enregistrer</button></form></section>`;
}
function viewPending(){
  return `<section class="panel kiosk">${bibLogo}<h2>Compte en attente</h2>
    <p class="muted">Ton compte <strong>${esc(me.email)}</strong> est bien créé. L’administrateur doit maintenant te donner un rôle (référent d’équipe ou lecteur).</p>
    ${hasAdmin ? `<div class="row" style="justify-content:center;margin-top:14px"><button class="btn ghost" data-act="reload">Vérifier à nouveau</button></div>`
      : `<div class="note warn" style="text-align:left;margin-top:14px">Aucun administrateur n’est encore défini. Si c’est toi qui installes l’application, active ton compte administrateur. Le premier qui clique devient administrateur.</div>
         <div class="row" style="justify-content:center;margin-top:14px"><button class="btn gold" data-act="claim-admin">Je suis l’administrateur</button></div>`}
  </section>`;
}
async function authSubmit(){
  const a = ui.auth; if (a.busy) return;
  let email = (($('#au-email') || {}).value || '').trim(); if (email && !email.includes('@')) email = email.toLowerCase() + '@' + (CFG.devDomain || 'kit-ecole.local'); const pass = ($('#au-pass') || {}).value || '';
  a.email = email; a.err = ''; a.msg = '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ a.err = 'Adresse e-mail invalide.'; render(); return; }
  if (a.view !== 'forgot' && !pass){ a.err = 'Écris ton mot de passe.'; render(); return; }
  if (a.view === 'signup' && pass.length < 8){ a.err = 'Le mot de passe doit faire au moins 8 caractères.'; render(); return; }
  a.busy = true; render();
  try {
    if (a.view === 'login'){
      const { data, error } = await sb.auth.signInWithPassword({email, password: pass});
      a.busy = false;
      if (error){ a.err = /confirm/i.test(error.message) ? 'Confirme d’abord ton adresse avec le lien reçu par e-mail.' : 'Adresse ou mot de passe incorrect.'; render(); return; }
      await enterStaff(data.session); return;
    }
    if (a.view === 'signup'){
      const { data, error } = await sb.auth.signUp({email, password: pass, options: {emailRedirectTo: siteUrl()}});
      a.busy = false;
      if (error){ a.err = /registered|exists/i.test(error.message) ? 'Un compte existe déjà avec cette adresse.' : 'Création impossible : ' + error.message; render(); return; }
      if (data.session){ await enterStaff(data.session); return; }
      a.view = 'login'; a.msg = 'Compte créé. Ouvre le lien de confirmation reçu par e-mail, puis connecte-toi.'; render(); return;
    }
    const { error } = await sb.auth.resetPasswordForEmail(email, {redirectTo: siteUrl()});
    a.busy = false;
    if (error){ a.err = 'Envoi impossible : ' + error.message; render(); return; }
    a.view = 'login'; a.msg = 'Si un compte existe avec cette adresse, un lien pour choisir un nouveau mot de passe vient d’être envoyé.'; render();
  } catch(e){ a.busy = false; a.err = 'Le serveur ne répond pas. Réessaie.'; render(); }
}
async function recoverySubmit(){
  const a = ui.auth, pass = ($('#rec-pass') || {}).value || '';
  if (pass.length < 8){ a.err = 'Le mot de passe doit faire au moins 8 caractères.'; render(); return; }
  a.busy = true; render();
  const { error } = await sb.auth.updateUser({password: pass});
  a.busy = false;
  if (error){ a.err = 'Modification impossible : ' + error.message; render(); return; }
  a.err = ''; const { data } = await sb.auth.getSession();
  if (data && data.session) await enterStaff(data.session); else { mode = 'staffLogin'; a.msg = 'Mot de passe modifié : connecte-toi.'; render(); }
}
function loadFail(e){
  ui.loadErr = (e && e.message) ? 'Erreur : ' + e.message : 'Le serveur ne répond pas.';
  mode = 'error'; loaded = true; baseWrite = false; render();
}
async function fetchAll(q){
  const out = [];
  for (let from = 0; ; from += 1000){
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out.push(...data); if (data.length < 1000) break;
  }
  return out;
}
async function loadMembers(){
  const { data, error } = await sb.from('members').select('user_id,email,role,teams,created_at').order('created_at');
  if (!error) members = data || [];
}
async function loadVersions(){
  const { data, error } = await sb.from('versions').select('id,name,at,state').order('at', {ascending: false}).limit(MAXV);
  if (!error){ versions = data || []; sortVersions(); }
}
async function loadStaffData(){
  const st = await sb.from('app_state').select('data').eq('id', 'main').maybeSingle();
  if (st.error) throw st.error;
  const rows = await fetchAll(() => sb.from('steps').select('player_id,day,value').order('player_id').order('day'));
  const steps = {}; rows.forEach(r => { (steps[r.player_id] = steps[r.player_id] || {})[r.day] = r.value; });
  const pins = {};
  if (isStaff()) (await fetchAll(() => sb.from('pins').select('player_id,pin').order('player_id'))).forEach(r => { pins[r.player_id] = r.pin; });
  const profiles = {};
  { const rp = await sb.from('profiles').select('player_id,avatar,status,friends'); if (!rp.error) (rp.data || []).forEach(r => { profiles[r.player_id] = {av: r.avatar, st: r.status || '', fr: r.friends || []}; }); }
  state = normalize(Object.assign({}, (st.data && st.data.data) || {}, {steps, pins, profiles}));
  if (role === 'admin'){ await loadMembers(); await loadVersions(); vcol = true; } else { vcol = null; versions = []; }
}
async function enterStaff(session){
  if (!session || !session.user) return;
  me = {id: session.user.id, email: session.user.email || ''};
  if (student) clearToken(); student = null;
  mode = 'boot'; loaded = false; render();
  const { data: m, error } = await sb.from('members').select('user_id,email,role,teams').eq('user_id', me.id).maybeSingle();
  if (error) return loadFail(error);
  member = m || null;
  role = m && ['dev','admin','prof','referent','lecteur'].includes(m.role) ? m.role : 'attente'; realRole = role; if (role === 'dev' || role === 'prof') role = 'admin';
  if (role === 'attente'){
    const r = await sb.rpc('has_admin'); hasAdmin = r.error ? true : !!r.data;
    mode = 'pending'; loaded = true; render(); return;
  }
  try { await loadStaffData(); } catch(e){ return loadFail(e); }
  mode = 'staff'; baseWrite = role !== 'lecteur'; loaded = true; ui.tab = 'accueil'; ui.auth = {view:'login', email:'', msg:'', err:'', busy:false};
  setStatus(baseWrite ? 'Enregistré' : 'Lecture seule', baseWrite ? 'ok' : 'err');
  subscribeRealtime(); render(); window.scrollTo({top:0});
}
async function staffLogout(){
  try { if (dirty) await flush(); await flushSteps(); } catch(e){}
  if (chan){ try { sb.removeChannel(chan); } catch(e){} chan = null; }
  try { await sb.auth.signOut(); } catch(e){}
  member = null; role = 'attente'; realRole = 'attente'; mode = 'landing'; state = emptyState(); versions = []; members = []; vcol = null; baseWrite = true;
  resetK(); ui.tab = 'moi'; render(); window.scrollTo({top:0}); focusK();
}

/* — Temps réel — */
function subscribeRealtime(){
  if (chan){ try { sb.removeChannel(chan); } catch(e){} }
  chan = sb.channel('oiscl-' + me.id)
    .on('postgres_changes', {event: '*', schema: 'public', table: 'app_state'}, p => { if (p.new && p.new.data && mode === 'staff') applyRemote(p.new.data); })
    .on('postgres_changes', {event: '*', schema: 'public', table: 'steps'}, remoteStep)
    .on('postgres_changes', {event: '*', schema: 'public', table: 'pins'}, remotePin)
    .on('postgres_changes', {event: '*', schema: 'public', table: 'members'}, remoteMember)
    .on('postgres_changes', {event: '*', schema: 'public', table: 'profiles'}, remoteProfile)
    .subscribe();
}
function remoteStep(p){
  if (mode !== 'staff') return;
  const n = p.new && p.new.player_id ? p.new : null, o = p.old || {};
  const pid = n ? n.player_id : o.player_id, day = n ? n.day : o.day; if (!pid || !day) return;
  if (stepQ.has(pid + '|' + day)) return;
  const cur = state.steps[pid] || {};
  if (p.eventType === 'DELETE') delete cur[day]; else cur[day] = n.value;
  if (Object.keys(cur).length) state.steps[pid] = cur; else delete state.steps[pid];
  softRefresh();
}
function remotePin(p){
  if (mode !== 'staff') return;
  if (p.eventType === 'DELETE'){ if (p.old && p.old.player_id) delete state.pins[p.old.player_id]; }
  else if (p.new && p.new.player_id) state.pins[p.new.player_id] = p.new.pin;
  if (ui.tab === 'comptes' && !isTyping()) render();
}
function remoteProfile(p){
  if (mode !== 'staff') return; state.profiles = state.profiles || {};
  if (p.eventType === 'DELETE'){ if (p.old && p.old.player_id) delete state.profiles[p.old.player_id]; }
  else if (p.new && p.new.player_id) state.profiles[p.new.player_id] = {av: cleanAvatar(p.new.avatar), st: STATUTS.includes(p.new.status) ? p.new.status : '', fr: p.new.friends || []};
  softRefresh();
}
function remoteMember(p){
  const row = p.new && p.new.user_id ? p.new : p.old || {};
  if (row.user_id === me.id && (!p.new || p.new.role !== role || JSON.stringify(p.new.teams || []) !== JSON.stringify(myTeamIds()))){ location.reload(); return; }
  if (role === 'admin') loadMembers().then(() => { if (ui.tab === 'comptes' && !isTyping()) render(); });
}
function softRefresh(){
  clearTimeout(rtTimer);
  rtTimer = setTimeout(() => {
    if (playing) return;
    if ($('.wrow')){ refreshWeek(); return; }
    if ($('.erow')){ state.players.forEach(p => { const r = $(`.erow[data-pid="${p.id}"]`); if (r && !r.contains(document.activeElement)) refreshRow(p.id); }); return; }
    if (!isTyping()) render();
  }, 300);
}

/* — File d’attente des pas (enregistrement ligne par ligne) — */
const stepQ = new Map(), stepTry = new Map(); let stepTimer = 0, stepBusy = false;
function queueStep(pid, date, val){
  if (storage === 'local'){ touch(); return; }
  stepQ.set(pid + '|' + date, val); stepTry.delete(pid + '|' + date);
  setStatus('Enregistrement…', 'busy');
  clearTimeout(stepTimer); stepTimer = setTimeout(flushSteps, 300);
}
async function flushSteps(){
  clearTimeout(stepTimer); stepTimer = 0;
  if (!sb || !stepQ.size) return;
  if (stepBusy){ stepTimer = setTimeout(flushSteps, 300); return; }
  const ops = Array.from(stepQ.entries()); stepQ.clear();
  stepBusy = true; const failed = [];
  try {
    if (mode === 'student' && student){
      for (const [k, v] of ops){
        const d = k.split('|')[1];
        const r = await sb.rpc('student_set_steps', {p_token: student.token, p_day: d, p_value: v});
        if (r.error){ if (/session/.test(r.error.message || '')){ stepBusy = false; logoutStudent('Ta session a expiré : reconnecte-toi.'); return; } failed.push([k, v]); }
      }
    } else {
      const ups = ops.filter(o => o[1] != null), dels = ops.filter(o => o[1] == null);
      for (let i = 0; i < ups.length; i += 500){
        const part = ups.slice(i, i + 500);
        const r = await sb.from('steps').upsert(part.map(([k, v]) => { const [pid, d] = k.split('|'); return {player_id: pid, day: d, value: v, updated_at: new Date().toISOString()}; }), {onConflict: 'player_id,day'});
        if (r.error) failed.push(...part);
      }
      for (const [k] of dels){ const [pid, d] = k.split('|'); const r = await sb.from('steps').delete().eq('player_id', pid).eq('day', d); if (r.error) failed.push([k, null]); }
    }
  } catch(e){ failed.push(...ops); }
  stepBusy = false;
  failed.forEach(([k, v]) => { const n = (stepTry.get(k) || 0) + 1; if (n <= 3 && !stepQ.has(k)){ stepQ.set(k, v); stepTry.set(k, n); } });
  if (failed.length) setStatus('Échec de l’enregistrement : nouvel essai…', 'err'); else if (!stepQ.size) setStatus('Enregistré', 'ok');
  if (stepQ.size) stepTimer = setTimeout(flushSteps, failed.length ? 4000 : 300);
}
window.addEventListener('beforeunload', e => { if (storage === 'local'){ if (dirty) flush(); return; } if (stepQ.size || stepBusy || dirty){ flushSteps(); e.preventDefault(); e.returnValue = ''; } });
async function savePins(list){
  if (!list.length) return true;
  if (storage === 'local'){ touch(); return true; }
  setStatus('Enregistrement…', 'busy');
  const { error } = await sb.from('pins').upsert(list.map(([player_id, pin]) => ({player_id, pin})), {onConflict: 'player_id'});
  setStatus(error ? 'Échec de l’enregistrement' : 'Enregistré', error ? 'err' : 'ok');
  if (error) ui.acc.msg = 'Codes non enregistrés : ' + error.message;
  return !error;
}

/* — Comptes encadrants (administrateur) — */
function viewAccounts(){ return `<div class="acwrap">${ui.acc.msg ? `<div class="svmsg" role="status">${esc(ui.acc.msg)}</div>` : ''}${(realRole === 'admin' || realRole === 'dev') ? (isLocal ? localAccountsNote() : accountsPanel()) : ''}${pinsPanel()}</div>`; }
function accountsPanel(){
  const others = members.filter(m => m.user_id !== me.id).sort((a, b) => (a.role === 'attente' ? 0 : 1) - (b.role === 'attente' ? 0 : 1) || byName(a.email || '', b.email || ''));
  const roles = [['prof','Professeur'],['referent','Professeur référent (ses groupes)'],['lecteur','Lecteur (consultation)'],['admin','Gestionnaire école'],...(realRole === 'dev' ? [['dev','Développeur']] : []),['attente','Sans accès']];
  const rows = others.map(m => {
    const id = m.user_id, teams = m.teams || [];
    return `<div class="acct"><div class="who"><strong>${esc(m.email || 'Adresse inconnue')}</strong>${m.role === 'attente' ? '<span class="tag">en attente</span>' : ''}</div>
      <select class="in" data-chg="mem-role" data-id="${esc(id)}" aria-label="Rôle de ${esc(m.email || '')}">${roles.map(([v, l]) => `<option value="${v}" ${m.role === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${m.role === 'referent' ? (state.teams.length ? `<div class="tchecks" role="group" aria-label="Équipes de ${esc(m.email || '')}">${state.teams.map(t => `<label class="tcheck" style="--c:${t.color}"><input type="checkbox" data-chg="mem-team" data-id="${esc(id)}" data-tid="${t.id}" ${teams.includes(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}</div>` : '<div class="tchecks muted">Crée d’abord des équipes.</div>') : ''}</div>`;
  }).join('');
  return `<section class="panel"><h2>Comptes encadrants <small>${others.length} autre${others.length > 1 ? 's' : ''} compte${others.length > 1 ? 's' : ''}</small></h2>
    <p class="muted" style="margin:0 0 6px">Pour ajouter un encadrant : envoie-lui l’adresse du site. Il clique sur « Connexion encadrant », puis « Créer un compte ». Son compte apparaît ici « en attente » : choisis son rôle. Un référent ne saisit que pour les équipes cochées.</p>
    <div class="acct"><div class="who"><strong>${esc(me.email)}</strong> <span class="muted">(toi)</span></div><span class="rolechip me">${ROLE_LBL[realRole] || 'Gestionnaire école'}</span></div>
    ${rows || '<p class="muted" style="margin:10px 0 0">Aucun autre compte pour l’instant.</p>'}
  </section>`;
}

/* — Codes élèves — */
function newPin(avoid){
  const b = new Uint32Array(1);
  for (let i = 0; i < 60; i++){
    crypto.getRandomValues(b); const s = String(b[0] % 1000000).padStart(6, '0');
    if (/^(\d)\1{5}$/.test(s) || /^(\d\d)\1\1$/.test(s) || /^(\d{3})\1$/.test(s) || '0123456789'.includes(s) || '9876543210'.includes(s) || s === avoid) continue;
    return s;
  }
  return '482613';
}
const pinPool = () => state.players.filter(staffAllowed).sort((a, b) => a.bib - b.bib || byName(a.name, b.name));
function pinsPanel(){
  const pool = pinPool(), n = pool.filter(p => state.pins[p.id]).length, show = ui.acc.show, w = canWrite;
  const rows = pool.map(p => { const pin = state.pins[p.id];
    return `<tr data-name="${esc(norm(p.name + ' ' + p.bib))}"><td><span class="bibn">${p.bib}</span></td><td class="nm">${esc(p.name)}</td><td>${esc(pTeamsOf(p).map(t => t.name).join(', ')) || '<span class="muted">Sans équipe</span>'}</td>
      <td>${pin ? `<span class="pin">${show ? pin : '••••'}</span>` : '<span class="pin none">pas de code</span>'}</td>
      <td style="text-align:right">${w ? `<button class="btn ghost sm" data-act="pin-one" data-id="${p.id}">${pin ? 'Nouveau code' : 'Créer'}</button>` : ''}</td></tr>`; }).join('');
  return `<section class="panel"><h2>Codes élèves <small>${n} sur ${pool.length} avec un code</small></h2>
    <p class="muted" style="margin:0 0 12px">Chaque élève ouvre l’adresse du site, puis entre son nom (ou son numéro de dossard) et ce code à 6 chiffres. Il ne voit que ses propres ${ul()} et les classements. Sur une tablette partagée, déconnecte-toi : la page affiche alors l’espace élève.</p>
    ${pool.length ? `<div class="row" style="margin-bottom:12px">
      ${w ? `<button class="btn" data-act="pin-gen" ${n === pool.length ? 'disabled' : ''}>Créer les codes manquants${n < pool.length ? ' (' + (pool.length - n) + ')' : ''}</button>` : ''}
      ${w && n ? `<button class="btn danger ${armed === 'pin-all' ? 'armed' : ''}" data-act="pin-all">${armed === 'pin-all' ? 'Confirmer : changer tous les codes' : 'Changer tous les codes'}</button>` : ''}
      ${n ? `<button class="btn ghost" data-act="pin-show">${show ? 'Masquer les codes' : 'Afficher les codes'}</button><button class="btn ghost" data-act="pin-pdf">Cartes à découper (PDF)</button><button class="btn ghost" data-act="pin-csv">Liste (CSV)</button>` : ''}</div>
      <input class="in" type="search" id="pin-q" placeholder="Chercher un élève" aria-label="Chercher un élève" autocomplete="off" style="width:100%;margin-bottom:6px">
      <div class="scroll"><table class="pintbl"><thead><tr><th>Dossard</th><th>Nom</th><th>Équipe</th><th>Code</th><th></th></tr></thead><tbody id="pin-rows">${rows}</tbody></table></div>`
    : `<div class="empty"><strong>Aucun joueur</strong>${role === 'referent' ? 'Aucun joueur dans tes équipes pour l’instant.' : 'Ajoute d’abord des joueurs.'}</div>`}
  </section>`;
}
function pinCards(players){
  const W = 595.28, H = 841.89, M = 30, Y = y => H - y, cols = 2, rowsN = 5, cw = (W - 2 * M) / cols, chh = (H - 2 * M) / rowsN, per = cols * rowsN, pages = [];
  const site = (location.host || '').slice(0, 60);
  for (let i = 0; i < players.length; i += per){
    const o = [];
    const tx = (x, y, str, size, bold, gray) => o.push(`BT ${gray != null ? gray + ' g' : '0 g'} /${bold ? 'F2' : 'F1'} ${size} Tf ${pdfNum(x)} ${pdfNum(Y(y))} Td <${pdfBytes(str).map(b => b.toString(16).padStart(2, '0')).join('')}> Tj ET`);
    players.slice(i, i + per).forEach((p, k) => {
      const x = M + (k % cols) * cw, y = M + Math.floor(k / cols) * chh, cx = x + 18, maxW = cw - 36;
      o.push(`0.6 G 0.6 w [4 3] 0 d ${pdfNum(x)} ${pdfNum(Y(y + chh))} ${pdfNum(cw)} ${pdfNum(chh)} re S [] 0 d`);
      tx(cx, y + 28, 'CC2S Kit École · Espace élève', 9, true, 0.4);
      let fs = 18; while (fs > 9 && pdfW(p.name, fs, true) > maxW) fs -= 1;
      tx(cx, y + 56, p.name, fs, true);
      let meta = [pTeamsOf(p).map(t => t.name).join(' · '), 'Dossard ' + p.bib].filter(Boolean).join('   |   ');
      while (meta.length > 4 && pdfW(meta, 10) > maxW) meta = meta.slice(0, -2) + '…';
      tx(cx, y + 74, meta, 10, false, 0.35);
      tx(cx, y + 104, 'Mon code secret :', 11, false, 0.25);
      tx(cx + pdfW('Mon code secret :', 11) + 12, y + 106, (state.pins[p.id] || '').split('').join(' '), 24, true);
      if (site) tx(cx, y + 126, 'Site : ' + site, 8.5, true, 0.3);
      tx(cx, y + 138, 'Pour entrer : ton nom (ou ton dossard) + ce code.', 8.5, false, 0.45);
      tx(cx, y + 149, 'Garde ce code pour toi.', 8.5, false, 0.45);
    });
    pages.push(o);
  }
  return pages;
}
async function saveBlob(name, blob){
  try {
    const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
    return 'Fichier téléchargé : regarde dans ton dossier de téléchargements.';
  } catch(e){ return 'Téléchargement impossible.'; }
}

/* — Événements propres à cette version — */
document.addEventListener('input', e => {
  if (e.target.id === 'pin-q'){ const q = norm(e.target.value); $$('#pin-rows tr').forEach(r => { r.hidden = !!q && !r.dataset.name.includes(q); }); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, id = t.dataset.id;
  switch (a){
    case 'go-staff': mode = 'staffLogin'; ui.auth.err = ''; render(); setTimeout(() => { const el = $('#au-email'); if (el) el.focus(); }, 30); break;
    case 'go-student': mode = 'landing'; render(); focusK(); break;
    case 'auth-view': ui.auth.view = t.dataset.v; ui.auth.err = ''; ui.auth.msg = ''; render(); break;
    case 's-logout': if (isLocal) applyLocalView('admin'); else logoutStudent(); break;
    case 'sec': goSection(t.dataset.sec); break;
    case 'staff-logout': staffLogout(); break;
    case 'reload': location.reload(); break;
    case 'claim-admin': {
      t.disabled = true; const r = await sb.rpc('claim_admin');
      if (r.error || !r.data){ hasAdmin = true; render(); break; }
      const { data } = await sb.auth.getSession(); if (data && data.session) enterStaff(data.session); break;
    }
    case 'pin-gen': {
      if (!canWrite) break; const list = [];
      pinPool().forEach(p => { if (!state.pins[p.id]){ state.pins[p.id] = newPin(); list.push([p.id, state.pins[p.id]]); } });
      if (list.length){ ui.acc.show = true; ui.acc.msg = list.length + ' code' + (list.length > 1 ? 's' : '') + ' créé' + (list.length > 1 ? 's' : '') + '. Distribue-les avec les cartes à découper.'; render(); await savePins(list); }
      render(); break;
    }
    case 'pin-all': {
      if (!canWrite) break;
      if (armed !== 'pin-all'){ arm('pin-all'); render(); break; }
      armed = null; const list = pinPool().map(p => { state.pins[p.id] = newPin(state.pins[p.id]); return [p.id, state.pins[p.id]]; });
      ui.acc.show = true; ui.acc.msg = 'Tous les codes ont changé : les anciens ne marchent plus.'; render(); await savePins(list); render(); break;
    }
    case 'pin-one': {
      if (!canWrite) break; const p = state.players.find(x => x.id === id); if (!p || !staffAllowed(p)) break;
      state.pins[id] = newPin(state.pins[id]); ui.acc.show = true; ui.acc.msg = 'Nouveau code pour ' + p.name + ' : ' + state.pins[id] + '.'; render(); await savePins([[id, state.pins[id]]]); render(); break;
    }
    case 'pin-show': ui.acc.show = !ui.acc.show; render(); break;
    case 'pin-pdf': {
      const ps = pinPool().filter(p => state.pins[p.id]); if (!ps.length) break;
      ui.acc.msg = await saveBlob('codes-eleves-acp.pdf', makePdf(pinCards(ps))); render(); break;
    }
    case 'pin-csv': {
      const ps = pinPool().filter(p => state.pins[p.id]); if (!ps.length) break;
      saveFile('codes-eleves-acp.csv', ['Dossard;Nom;Équipe;Code', ...ps.map(p => [p.bib, p.name, pTeamsOf(p).map(t => t.name).join(', '), "'" + state.pins[p.id]].map(csvCell).join(';'))].join('\n') + '\n'); break;
    }
  }
});
document.addEventListener('change', async e => {
  const t = e.target.closest('[data-chg]'); if (!t) return;
  const k = t.dataset.chg, id = t.dataset.id, val = t.value;
  if (k !== 'mem-role' && k !== 'mem-team') return;
  const m = members.find(x => x.user_id === id); if (!m || role !== 'admin') return;
  const patch = {};
  if (k === 'mem-role') patch.role = ['admin','referent','lecteur','attente'].includes(val) ? val : 'attente';
  else { const s2 = new Set(m.teams || []); if (t.checked) s2.add(t.dataset.tid); else s2.delete(t.dataset.tid); patch.teams = state.teams.filter(x => s2.has(x.id)).map(x => x.id); }
  setStatus('Enregistrement…', 'busy');
  const { error } = await sb.from('members').update(patch).eq('user_id', id);
  if (error){ setStatus('Échec de l’enregistrement', 'err'); ui.acc.msg = 'Modification refusée : ' + error.message; render(); return; }
  Object.assign(m, patch); setStatus('Enregistré', 'ok'); ui.acc.msg = '';
  if (k === 'mem-role') render();
});
document.addEventListener('submit', e => {
  if (e.target.id === 'k-form'){ e.preventDefault(); kioskLogin(); }
  else if (e.target.id === 'auth-form'){ e.preventDefault(); authSubmit(); }
  else if (e.target.id === 'rec-form'){ e.preventDefault(); recoverySubmit(); }
});

/* — Démarrage — */
async function bootSb(){
  if (LOCAL_WANTED()) return bootLocal();
  const lib = window.supabase;
  if (KEY_DANGER){ mode = 'config'; loaded = true; render(); document.body.insertAdjacentHTML('afterbegin', '<div role="alert" style="background:#C2362B;color:#fff;padding:14px;font-weight:700">Sécurité : config.js contient une clé secrète (service_role). L’application est bloquée : remplacez-la par la clé publique « anon » et régénérez la clé secrète dans Supabase.</div>'); return; }
  if (!lib || !lib.createClient || !CFG.supabaseUrl || !CFG.supabaseAnonKey || /VOTRE/i.test(CFG.supabaseUrl + CFG.supabaseAnonKey)){
    mode = 'config'; loaded = true; render(); return;
  }
  sb = lib.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});
  storage = 'db';
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY'){ mode = 'recovery'; loaded = true; ui.auth.err = ''; render(); } });
  let session = null;
  try { const r = await sb.auth.getSession(); session = r.data && r.data.session; } catch(e){}
  if (mode === 'recovery') return;
  if (session) return enterStaff(session);
  const tok = getToken();
  if (tok && await enterStudent(tok)) return;
  mode = 'landing'; loaded = true; render(); focusK();
}

/* ---------- Création de fichiers Word (.docx) sans bibliothèque externe ---------- */
const DOCX = (() => {
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++){ let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files){
    const enc = new TextEncoder(), parts = [], cent = []; let off = 0;
    const u16 = (a, v) => a.push(v & 255, (v >>> 8) & 255), u32 = (a, v) => a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
    for (const [name, text] of files){
      const nb = enc.encode(name), db = text instanceof Uint8Array ? text : enc.encode(text), crc = crc32(db), h = [];
      u32(h, 0x04034b50); u16(h, 20); u16(h, 0x0800); u16(h, 0); u16(h, 0); u16(h, 0x21); u32(h, crc); u32(h, db.length); u32(h, db.length); u16(h, nb.length); u16(h, 0);
      parts.push(new Uint8Array(h), nb, db);
      const c = []; u32(c, 0x02014b50); u16(c, 20); u16(c, 20); u16(c, 0x0800); u16(c, 0); u16(c, 0); u16(c, 0x21); u32(c, crc); u32(c, db.length); u32(c, db.length); u16(c, nb.length); u16(c, 0); u16(c, 0); u16(c, 0); u16(c, 0); u32(c, 0); u32(c, off);
      cent.push(new Uint8Array(c), nb); off += h.length + nb.length + db.length;
    }
    const cs = cent.reduce((n, x) => n + x.length, 0), e = [];
    u32(e, 0x06054b50); u16(e, 0); u16(e, 0); u16(e, files.length); u16(e, files.length); u32(e, cs); u32(e, off); u16(e, 0);
    return new Blob([...parts, ...cent, new Uint8Array(e)], {type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }
  const x = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const runs = r => (Array.isArray(r) ? r : [r]).map(o => typeof o === 'string' ? {text: o} : o).map(o =>
    `<w:r>${o.b || o.i || o.color || o.sz ? `<w:rPr>${o.b ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}${o.sz ? `<w:sz w:val="${o.sz}"/>` : ''}</w:rPr>` : ''}${String(o.text ?? '').split('\n').map((l, i) => (i ? '<w:br/>' : '') + `<w:t xml:space="preserve">${x(l)}</w:t>`).join('')}</w:r>`).join('');
  const para = (r, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ''}${o.keep ? '<w:keepNext/>' : ''}${o.align ? `<w:jc w:val="${o.align}"/>` : ''}${o.ind ? `<w:ind w:left="${o.ind}" w:hanging="${o.hang || 0}"/>` : ''}${o.after != null ? `<w:spacing w:after="${o.after}"/>` : ''}</w:pPr>${runs(r)}</w:p>`;
  const W = 9638; // largeur utile A4 avec marges de 2 cm (twips)
  function table(rows, o = {}){
    const n = Math.max(...rows.map(r => r.length)), ws = o.widths ? o.widths.map(f => Math.round(f * W)) : Array(n).fill(Math.round(W / n));
    const b = '<w:top w:val="single" w:sz="4" w:color="8FA3B3"/><w:left w:val="single" w:sz="4" w:color="8FA3B3"/><w:bottom w:val="single" w:sz="4" w:color="8FA3B3"/><w:right w:val="single" w:sz="4" w:color="8FA3B3"/><w:insideH w:val="single" w:sz="4" w:color="8FA3B3"/><w:insideV w:val="single" w:sz="4" w:color="8FA3B3"/>';
    return `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblBorders>${b}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${ws.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map((r, i) => {
      const head = o.header && i === 0, side = o.side && !head;
      return `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${Array.from({length: n}, (_, j) => { const v = r[j] ?? '', bold = head || (side && j === 0), fill = head ? 'DCE6F2' : side && j === 0 ? 'EEF3F8' : '';
        return `<w:tc><w:tcPr><w:tcW w:w="${ws[j]}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${String(v).split('\n\n').map(pv => para({text: pv, b: bold}, {after: 0, align: o.align && o.align[j]})).join('')}</w:tc>`; }).join('')}</w:tr>`; }).join('')}</w:tbl>${para('', {after: 60})}`;
  }
  let IMGS = [];
  function body(blocks){
    return blocks.map(b => {
      switch (b.t){
        case 'img': { IMGS.push(b.png); const n = IMGS.length, id = 'rIdI' + n, cx = Math.round(b.w * 9525), cy = Math.round(b.h * 9525);
          return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="80"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Schéma ${n}" descr="${x(b.alt || '')}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="schema${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`; }
        case 'title': return para({text: b.text}, {style: 'Title'});
        case 'h1': return para({text: b.text}, {style: 'Heading1', keep: true});
        case 'h2': return para({text: b.text}, {style: 'Heading2', keep: true});
        case 'h3': return para({text: b.text}, {style: 'Heading3', keep: true});
        case 'meta': return para({text: b.text, i: true, color: '586C7B'}, {});
        case 'list': return b.items.map((it, i) => para([{text: (b.numbered ? (i + 1) + '. ' : '•  '), b: !!b.numbered}, ...(Array.isArray(it) ? it : [it])], {ind: 567, hang: 340, after: 60})).join('');
        case 'q': return para([{text: b.n + ') ', b: true}, ...(Array.isArray(b.text) ? b.text : [b.text])], {ind: 397, hang: 397, after: 80});
        case 'lines': return Array.from({length: b.n || 2}, () => para({text: '…………………………………………………………………………………………………………………', color: 'A0AEBA'}, {after: 60})).join('');
        case 'table': return table(b.rows, b);
        case 'break': return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
        default: return para(b.runs || {text: b.text || ''}, {align: b.align});
      }
    }).join('');
  }
  function build(blocks, meta = {}){
    IMGS = [];
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body(blocks)}<w:sectPr>${meta.footer ? '<w:footerReference w:type="default" r:id="rIdF"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const st = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:color w:val="0F2231"/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="2" w:color="1E4FD8"/></w:pBdr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1E4FD8"/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="0F2231"/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:color w:val="586C7B"/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="8FA3B3"/><w:sz w:val="16"/></w:rPr></w:style></w:styles>`;
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${meta.footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
      ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(meta.title || '')}</dc:title><dc:creator>CC2S Kit École</dc:creator><dc:language>fr-FR</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`],
      ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${meta.footer ? '<Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}${IMGS.map((_, i) => `<Relationship Id="rIdI${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/schema${i + 1}.png"/>`).join('')}</Relationships>`],
      ['word/document.xml', doc],
      ['word/styles.xml', st]
    ];
    if (meta.footer) files.push(['word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">${x(meta.footer)} · page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`]);
    IMGS.forEach((png, i) => files.push(['word/media/schema' + (i + 1) + '.png', png]));
    return zip(files);
  }
  return {build};
})();
async function downloadBlob(name, blob){
  try {
    if (dl){ await dl.save({filename: name, data: blob}); return 'Document enregistré.'; }
    const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
    return 'Document téléchargé : regarde dans ton dossier de téléchargements.';
  } catch(e){ return e && e.code === 'declined' ? '' : 'Téléchargement impossible.'; }
}
const fileSlug = s => norm(s).replace(/ /g, '-').slice(0, 50) || 'document';

/* ---------- Module Interdisciplinaire : modèles d'exercices ---------- */
const NIVEAUX = ['CP','CE1','CE2','CM1','CM2','6e','5e','4e','3e'];
const CYCLE = n => ['CP','CE1','CE2'].includes(n) ? 2 : ['CM1','CM2','6e'].includes(n) ? 3 : 4;
const AGE = {CP: 6, CE1: 7, CE2: 8, CM1: 9, CM2: 10, '6e': 11, '5e': 12, '4e': 13, '3e': 14};
const MATIERES = {maths: 'Mathématiques', svt: 'SVT', pc: 'Physique-chimie', geo: 'Géographie'};
const PRENOMS = ['Léa','Hugo','Inès','Nathan','Chloé','Lucas','Jade','Adam','Emma','Yanis','Manon','Noah','Sarah','Léo','Camille','Malo','Lina','Tom','Zoé','Rayan','Louise','Sacha','Nour','Gabin'];
const EQUIPES_FICTIVES = ['Les Foulées','Les Gazelles','Les Comètes','Les Guépards','Les Marcheurs','Les Éclairs','Les Baskets','Les Tornades'];
const JOURS = ['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'];
const fd = (n, d = 2) => Number(n).toLocaleString('fr-FR', {maximumFractionDigits: d, minimumFractionDigits: 0});
const fi = n => fmt(Math.round(n));
function rng(seed){
  let a = seed >>> 0;
  const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const R = {
    f: r,
    int: (lo, hi) => lo + Math.floor(r() * (hi - lo + 1)),
    pick: a2 => a2[Math.floor(r() * a2.length)],
    shuffle: a2 => { const b = a2.slice(); for (let i = b.length - 1; i > 0; i--){ const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; },
    step: (lo, hi, st) => lo + st * Math.floor(r() * (Math.floor((hi - lo) / st) + 1)),
    names: k => R.shuffle(PRENOMS).slice(0, k)
  };
  return R;
}
/* Pays et continents des villes du tour du monde */
const CITY_INFO = {
  'Paris':['France','Europe'],'Lyon':['France','Europe'],'Marseille':['France','Europe'],'Bordeaux':['France','Europe'],'Lille':['France','Europe'],'Strasbourg':['France','Europe'],'Nantes':['France','Europe'],'Toulouse':['France','Europe'],
  'Londres':['Royaume-Uni','Europe'],'Dublin':['Irlande','Europe'],'Lisbonne':['Portugal','Europe'],'Madrid':['Espagne','Europe'],'Rome':['Italie','Europe'],'Berlin':['Allemagne','Europe'],'Athènes':['Grèce','Europe'],
  'Oslo':['Norvège','Europe'],'Stockholm':['Suède','Europe'],'Helsinki':['Finlande','Europe'],'Reykjavik':['Islande','Europe'],'Moscou':['Russie','Europe'],'Istanbul':['Turquie','Europe / Asie'],
  'Casablanca':['Maroc','Afrique'],'Dakar':['Sénégal','Afrique'],'Lagos':['Nigeria','Afrique'],'Le Caire':['Égypte','Afrique'],'Nairobi':['Kenya','Afrique'],'Le Cap':['Afrique du Sud','Afrique'],
  'Téhéran':['Iran','Asie'],'Dubaï':['Émirats arabes unis','Asie'],'Delhi':['Inde','Asie'],'Mumbai':['Inde','Asie'],'Novossibirsk':['Russie','Asie'],
  'Bangkok':['Thaïlande','Asie'],'Hanoï':['Viêt Nam','Asie'],'Singapour':['Singapour','Asie'],'Jakarta':['Indonésie','Asie'],'Manille':['Philippines','Asie'],
  'Pékin':['Chine','Asie'],'Shanghai':['Chine','Asie'],'Séoul':['Corée du Sud','Asie'],'Vladivostok':['Russie','Asie'],'Tokyo':['Japon','Asie'],
  'Sydney':['Australie','Océanie'],'Auckland':['Nouvelle-Zélande','Océanie'],'Honolulu':['États-Unis','Océanie'],'Anchorage':['États-Unis','Amérique'],'Vancouver':['Canada','Amérique'],
  'Los Angeles':['États-Unis','Amérique'],'Mexico':['Mexique','Amérique'],'Chicago':['États-Unis','Amérique'],'New York':['États-Unis','Amérique'],'Montréal':['Canada','Amérique'],
  'Bogotá':['Colombie','Amérique'],'Lima':['Pérou','Amérique'],'Rio de Janeiro':['Brésil','Amérique'],'São Paulo':['Brésil','Amérique'],'Buenos Aires':['Argentine','Amérique']
};
const cityDist = (a, b) => angBetween(vec(a[1], a[2]), vec(b[1], b[2])) * EARTH;
const latTxt = v => fd(Math.abs(v), 0) + '° ' + (v >= 0 ? 'N' : 'S');
const lonTxt = v => fd(Math.abs(v), 0) + '° ' + (v >= 0 ? 'E' : 'O');

/* Données réelles du challenge (option) : prénoms et pas saisis */
function realData(){
  const ps = state.players.map(p => { const e = Object.entries(state.steps[p.id] || {}).sort((a, b) => a[0].localeCompare(b[0])); return {p, e, tot: e.reduce((s2, x) => s2 + x[1], 0)}; }).filter(x => x.e.length);
  return {
    one(k){ const c = ps.filter(x => x.e.length >= k).sort((a, b) => b.e.length - a.e.length)[0]; if (!c) return null; const last = c.e.slice(-k); return {name: firstName(c.p.name) || c.p.name, vals: last.map(x => x[1]), labels: last.map(x => { const dd = parseISO(x[0]); return dd.toLocaleDateString('fr-FR', {weekday: 'long'}).replace(/^./, m => m.toUpperCase()) + ' ' + dd.getDate(); })}; },
    many(k){ if (ps.length < Math.min(k, 5)) return null; return ps.sort((a, b) => b.tot - a.tot).slice(0, k).map(x => ({name: firstName(x.p.name) || x.p.name, val: x.tot})); },
    teams(){ const t = teamTotals().filter(x => x.total > 0); return t.length >= 3 ? t.slice(0, 6).map(x => ({name: x.t.name, val: x.total})) : null; }
  };
}
function makeCtx(R, opt){
  const real = opt.real ? realData() : null, d = opt.diff;
  const rv = (lo, hi) => d === 1 ? R.step(lo, hi, 500) : d === 2 ? R.step(lo, hi, 10) : R.int(lo, hi);
  return {
    niv: opt.niv, diff: d, cyc: CYCLE(opt.niv), age: AGE[opt.niv], R, rv,
    one(k){ const r = real && real.one(k); if (r) return r; return {name: R.pick(PRENOMS), vals: Array.from({length: k}, () => rv(3000, 14000)), labels: JOURS.slice(0, k)}; },
    many(k){ const r = real && real.many(k); if (r) return r; return R.names(k).map(n => ({name: n, val: R.step(25000, 95000, d === 1 ? 1000 : 100)})); },
    teams(k){ const r = real && real.teams(); if (r) return r.slice(0, k); return R.shuffle(EQUIPES_FICTIVES).slice(0, k).map(n => ({name: n, val: R.step(60000, 260000, d === 1 ? 5000 : 500)})); }
  };
}
const P_ = text => ({t: 'p', text});
const T_ = (rows, o = {}) => Object.assign({t: 'table', rows, header: true}, o);
const Q_ = (q, rep, lines = 2) => ({q, rep, lines});

const EXOS = [
/* ===== Mathématiques ===== */
{id:'m-ops', mat:'maths', notion:'Addition et soustraction de grands nombres', niv:['CM1','CM2','6e'], gen(c){
  const R = c.R, p = c.one(5), tot = p.vals.reduce((a, b) => a + b, 0);
  const iMax = p.vals.indexOf(Math.max(...p.vals)), iMin = p.vals.indexOf(Math.min(...p.vals));
  const goal = R.pick([35000, 40000, 45000, 50000]), diffG = tot - goal;
  return {titre: `La semaine de ${p.name}`, blocks: [P_(`${p.name} a noté son nombre de pas pendant 5 jours.`), T_([['Jour', ...p.labels], ['Nombre de pas', ...p.vals.map(fi)]])],
    qs: [Q_(`Calcule le nombre total de pas sur ces 5 jours.`, `${p.vals.map(fi).join(' + ')} = ${fi(tot)} pas.`),
      Q_(`Quel est le jour où ${p.name} a fait le plus de pas ? Et le moins ?`, `Le plus : ${p.labels[iMax]} (${fi(p.vals[iMax])} pas). Le moins : ${p.labels[iMin]} (${fi(p.vals[iMin])} pas).`, 1),
      Q_(`Calcule l’écart entre ces deux jours.`, `${fi(p.vals[iMax])} − ${fi(p.vals[iMin])} = ${fi(p.vals[iMax] - p.vals[iMin])} pas.`),
      Q_(`L’objectif était de ${fi(goal)} pas sur les 5 jours. Est-il atteint ? De combien de pas est-on au-dessus ou en dessous ?`, diffG >= 0 ? `Oui : ${fi(tot)} − ${fi(goal)} = ${fi(diffG)} pas au-dessus de l’objectif.` : `Non : ${fi(goal)} − ${fi(tot)} = ${fi(-diffG)} pas manquent.`)]};
}},
{id:'m-mult', mat:'maths', notion:'Multiplication et division euclidienne', niv:['CM1','CM2','6e'], gen(c){
  const R = c.R, t = R.int(18, 42) * 10, n = R.int(3, 9), k = R.int(20, 28), name = R.pick(PRENOMS);
  const q = R.int(8, 25), r = R.int(1, t - 1), P = t * q + r;
  const qs = [Q_(`Combien de pas faut-il pour faire ${n} tours ?`, `${t} × ${n} = ${fi(t * n)} pas.`),
    Q_(`Les ${k} élèves de la classe font chacun ${n} tours. Combien de pas la classe fait-elle en tout ?`, `${fi(t * n)} × ${k} = ${fi(t * n * k)} pas.`)];
  if (c.niv !== 'CM1' || c.diff > 1) qs.push(Q_(`${name} a fait ${fi(P)} pas en tournant dans la cour. Combien de tours complets cela représente-t-il ? Combien de pas reste-t-il ?`, `${fi(P)} = ${t} × ${q} + ${r} : ${q} tours complets et il reste ${r} pas.`));
  return {titre: 'Les tours de cour', blocks: [P_(`Dans la cour de l’école, un tour complet mesure ${t} pas.`)], qs};
}},
{id:'m-moy', mat:'maths', notion:'Calculer une moyenne', niv:['CM2','6e','5e','4e'], gen(c){
  const p = c.one(7), tot = p.vals.reduce((a, b) => a + b, 0), avg = tot / p.vals.length;
  const M = Math.ceil((avg + 800) / 500) * 500, need = M * 8 - tot;
  return {titre: `La moyenne de ${p.name}`, blocks: [P_(`Voici le nombre de pas de ${p.name} pendant une semaine.`), T_([['Jour', ...p.labels], ['Pas', ...p.vals.map(fi)]])],
    qs: [Q_(`Calcule le nombre total de pas de la semaine.`, `Total = ${fi(tot)} pas.`),
      Q_(`Calcule le nombre moyen de pas par jour (arrondi à l’unité).`, `${fi(tot)} ÷ 7 ≈ ${fi(avg)} pas par jour.`),
      Q_(`Combien de jours sont au-dessus de la moyenne ?`, `${p.vals.filter(v => v > avg).length} jour(s).`, 1),
      Q_(`Combien de pas faudrait-il faire un 8e jour pour avoir une moyenne de ${fi(M)} pas par jour sur 8 jours ?`, `${fi(M)} × 8 = ${fi(M * 8)} ; ${fi(M * 8)} − ${fi(tot)} = ${fi(need)} pas.`, 3)]};
}},
{id:'m-conv', mat:'maths', notion:'Longueurs et conversions', niv:['CM1','CM2','6e'], gen(c){
  const R = c.R, L = R.int(55, 80), N = c.diff === 1 ? R.pick([1000, 2000, 3000, 5000]) : R.step(2500, 12000, c.diff === 2 ? 500 : 50), name = R.pick(PRENOMS);
  const cm = N * L, per = Math.round(100000 / L);
  const qs = [Q_(`Quelle est la distance parcourue par ${name} en ${fi(N)} pas ? Donne le résultat en centimètres.`, `${fi(N)} × ${L} = ${fi(cm)} cm.`),
    Q_(`Convertis cette distance en mètres, puis en kilomètres.`, `${fi(cm)} cm = ${fd(cm / 100)} m = ${fd(cm / 100000, 3)} km.`)];
  if (c.diff > 1 || c.niv !== 'CM1') qs.push(Q_(`Environ combien de pas faut-il à ${name} pour parcourir 1 km ?`, `1 km = 100 000 cm ; 100 000 ÷ ${L} ≈ ${fi(per)} pas.`));
  return {titre: 'La longueur d’un pas', blocks: [P_(`Un pas de ${name} mesure ${L} cm.`)], qs};
}},
{id:'m-prop', mat:'maths', notion:'Proportionnalité', niv:['6e','5e','4e'], gen(c){
  const R = c.R, d = R.int(30, 40) * 20, name = R.pick(PRENOMS), cols = [1000, 2000, 5000, R.pick([3000, 4000, 6000]), R.pick([8000, 10000, 12000])];
  const dist = cols.map(x => x * d / 1000), S = R.pick([3500, 4500, 7500, 9000, 15000]), D = S * d / 1000;
  return {titre: 'Des pas aux mètres', blocks: [P_(`Pour ${name}, 1 000 pas correspondent à ${fi(d)} mètres. Le nombre de mètres est proportionnel au nombre de pas.`),
      T_([['Nombre de pas', ...cols.map(fi)], ['Distance (m)', fi(dist[0]), '…', '…', '…', '…']], {side: true, header: false})],
    qs: [Q_(`Complète le tableau.`, `${cols.slice(1).map((x, i) => `${fi(x)} pas → ${fi(dist[i + 1])} m`).join(' ; ')}.`, 1),
      Q_(`Quelle distance correspond à 1 pas ? (coefficient de proportionnalité)`, `${fi(d)} ÷ 1 000 = ${fd(d / 1000, 3)} m par pas.`, 1),
      Q_(`Combien de pas faut-il pour parcourir ${fi(D)} m ?${c.niv === '4e' ? ' Utilise un produit en croix.' : ''}`, `${fi(D)} × 1 000 ÷ ${fi(d)} = ${fi(S)} pas.`)]};
}},
{id:'m-pct', mat:'maths', notion:'Pourcentages', niv:['5e','4e','3e'], gen(c){
  const R = c.R, O = R.pick([8000, 10000]), name = R.pick(PRENOMS);
  const v = Array.from({length: 3}, () => c.diff === 1 ? R.step(4000, 14000, 500) : R.step(3000, 15000, 10)), p = R.pick([10, 15, 20, 25]);
  const qs = [Q_(`Pour chaque jour, calcule le pourcentage de l’objectif atteint (arrondi à l’unité).`, v.map((x, i) => `${JOURS[i]} : ${fi(x)} ÷ ${fi(O)} × 100 ≈ ${fi(x / O * 100)} %`).join(' ; ') + '.'),
    Q_(`Le jeudi, ${name} augmente de ${p} % son nombre de pas du mercredi. Quel est son nombre de pas jeudi ?`, `${fi(v[2])} × ${fd(1 + p / 100)} = ${fd(v[2] * (1 + p / 100), 1)} pas.`)];
  if (c.niv === '3e' || c.diff === 3) qs.push(Q_(`Calcule le pourcentage d’évolution entre lundi et mardi (arrondi au dixième).`, `(${fi(v[1])} − ${fi(v[0])}) ÷ ${fi(v[0])} × 100 ≈ ${fd((v[1] - v[0]) / v[0] * 100, 1)} %.`));
  return {titre: 'Objectif quotidien', blocks: [P_(`L’objectif de ${name} est de faire ${fi(O)} pas par jour.`), T_([['Jour', 'Lundi', 'Mardi', 'Mercredi'], ['Pas', ...v.map(fi)]])], qs};
}},
{id:'m-stat', mat:'maths', notion:'Statistiques : moyenne, médiane, étendue', niv:['5e','4e','3e'], gen(c){
  const k = c.diff === 1 ? 9 : c.diff === 2 ? 10 : 11, rows = c.many(k), vals = rows.map(x => x.val), s2 = vals.slice().sort((a, b) => a - b);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length, med = s2.length % 2 ? s2[(s2.length - 1) / 2] : (s2[s2.length / 2 - 1] + s2[s2.length / 2]) / 2;
  const seuil = 50000, nb = vals.filter(v => v >= seuil).length;
  const qs = [Q_(`Calcule la moyenne de cette série (arrondie à l’unité).`, `Somme = ${fi(vals.reduce((a, b) => a + b, 0))} ; moyenne ≈ ${fi(mean)} pas.`),
    Q_(`Calcule l’étendue de la série.`, `${fi(s2[s2.length - 1])} − ${fi(s2[0])} = ${fi(s2[s2.length - 1] - s2[0])} pas.`, 1)];
  if (c.niv !== '5e') qs.push(Q_(`Détermine la médiane de la série. Explique ta méthode.`, `Valeurs rangées : ${s2.map(fi).join(' ; ')}. Médiane = ${fi(med)} pas.`, 3));
  qs.push(Q_(`Quel pourcentage des élèves a fait au moins ${fi(seuil)} pas (arrondi à l’unité) ?`, `${nb} élève(s) sur ${vals.length} : ${fi(nb / vals.length * 100)} %.`));
  return {titre: 'Les pas de l’équipe', blocks: [P_(`Voici le nombre de pas de chaque membre d’une équipe pendant une semaine.`), T_([['Élève', 'Nombre de pas'], ...rows.map(x => [x.name, fi(x.val)])], {widths: [.5, .5]})], qs};
}},
{id:'m-fonc', mat:'maths', notion:'Expressions littérales et fonctions linéaires', niv:['4e','3e'], gen(c){
  const R = c.R, a = R.int(60, 80) / 100, name = R.pick(PRENOMS), n1 = R.step(2000, 12000, 500), d2 = Math.round(a * R.step(3000, 15000, 1000));
  const ant = d2 / a, is3 = c.niv === '3e';
  const qs = [Q_(`Calcule la distance parcourue pour ${fi(n1)} pas.`, `${fd(a)} × ${fi(n1)} = ${fd(a * n1, 1)} m.`, 1),
    Q_(`Combien de pas faut-il pour parcourir ${fi(d2)} m ?`, `${fi(d2)} ÷ ${fd(a)} ≈ ${fi(ant)} pas.`)];
  if (is3){
    qs.push(Q_(`On note f la fonction qui à x associe ${fd(a)}x. Quelle est l’image de 4 000 par f ? Quel est l’antécédent de ${fi(d2)} ?`, `f(4 000) = ${fd(a * 4000)} ; l’antécédent de ${fi(d2)} est environ ${fi(ant)}.`));
    qs.push(Q_(`Pourquoi f est-elle une fonction linéaire ? Que représente le nombre ${fd(a)} ?`, `f(x) = ax avec a = ${fd(a)} : c’est une fonction linéaire. ${fd(a)} est la longueur d’un pas en mètres.`));
    qs.push(Q_(`Trace la représentation graphique de f pour x entre 0 et 10 000.`, `Une droite passant par l’origine et par le point (10 000 ; ${fd(a * 10000)}).`, 4));
  } else qs.push(Q_(`Écris une expression qui donne la distance d (en m) en fonction du nombre de pas n.`, `d = ${fd(a)} × n.`, 1));
  return {titre: 'Distance et nombre de pas', blocks: [P_(`Un pas de ${name} mesure ${fd(a)} m. On note n le nombre de pas et d la distance parcourue en mètres.`)], qs};
}},
{id:'m-dur', mat:'maths', notion:'Durées et horaires', niv:['CM1','CM2','6e'], gen(c){
  const R = c.R, h = R.int(8, 15), m = R.step(0, 55, 5), dur = R.step(20, 95, 5), fin = h * 60 + m + dur;
  const h2 = R.int(9, 16), m2 = R.step(0, 50, 10), d2 = R.step(25, 110, 5), f2 = h2 * 60 + m2 + d2, mins = R.int(75, 190);
  const hm = x => `${Math.floor(x / 60)} h ${pad(x % 60)}`;
  return {titre: 'La course de l’après-midi', blocks: [P_(`La course de la classe commence à ${hm(h * 60 + m)} et dure ${dur} minutes.`)],
    qs: [Q_(`À quelle heure se termine la course ?`, `${hm(h * 60 + m)} + ${dur} min = ${hm(fin)}.`, 1),
      Q_(`Une randonnée part à ${hm(h2 * 60 + m2)} et arrive à ${hm(f2)}. Combien de temps a-t-elle duré ?`, `${d2} minutes, soit ${Math.floor(d2 / 60)} h ${pad(d2 % 60)} min.`),
      Q_(`Convertis ${mins} minutes en heures et minutes.`, `${mins} min = ${Math.floor(mins / 60)} h ${pad(mins % 60)} min.`, 1)]};
}},
{id:'m-graph', mat:'maths', notion:'Lire un tableau et construire un diagramme', niv:['CM2','6e','5e'], gen(c){
  const R = c.R, t = c.teams(5), s2 = t.slice().sort((a, b) => b.val - a.val), tot = t.reduce((a, b) => a + b.val, 0);
  const max = s2[0].val, unit = [5000, 10000, 20000, 25000, 50000].find(u => max / u <= 12) || 50000;
  return {titre: 'Le classement des équipes', blocks: [P_(`Voici le nombre total de pas de chaque équipe à la fin du challenge.`), T_([['Équipe', 'Nombre de pas'], ...t.map(x => [x.name, fi(x.val)])], {widths: [.55, .45]})],
    qs: [Q_(`Range les équipes de la première à la dernière.`, s2.map((x, i) => `${i + 1}. ${x.name}`).join(' ; ') + '.'),
      Q_(`Combien de pas séparent la première et la dernière équipe ?`, `${fi(s2[0].val)} − ${fi(s2[s2.length - 1].val)} = ${fi(s2[0].val - s2[s2.length - 1].val)} pas.`),
      Q_(`Combien de pas ont été faits en tout ?`, `Total = ${fi(tot)} pas.`, 1),
      Q_(`Construis un diagramme en barres : 1 cm représente ${fi(unit)} pas.`, t.map(x => `${x.name} : ${fd(x.val / unit, 1)} cm`).join(' ; ') + '.', 6)]};
}},
/* ===== Physique-chimie ===== */
{id:'p-vit', mat:'pc', notion:'Vitesse moyenne', niv:['5e','4e','3e'], gen(c){
  const R = c.R, [a, b] = R.names(2), dA = R.step(800, 2000, 100), dB = R.step(800, 2000, 100);
  const tA = R.int(240, 720), tB = R.int(240, 720), vA = dA / tA, vB = dB / tB, ms = t => `${Math.floor(t / 60)} min ${pad(t % 60)} s`;
  const qs = [Q_(`Convertis les deux durées en secondes.`, `${a} : ${tA} s ; ${b} : ${tB} s.`, 1),
    Q_(`Calcule la vitesse moyenne de chaque élève en m/s (arrondie au dixième).`, `${a} : ${dA} ÷ ${tA} ≈ ${fd(vA, 1)} m/s ; ${b} : ${dB} ÷ ${tB} ≈ ${fd(vB, 1)} m/s.`),
    Q_(`Qui a été le plus rapide ?`, vA === vB ? 'Ils ont la même vitesse.' : `${vA > vB ? a : b}.`, 1)];
  if (c.niv !== '5e') qs.push(Q_(`Convertis ces vitesses en km/h.`, `${a} : ${fd(vA * 3.6, 1)} km/h ; ${b} : ${fd(vB * 3.6, 1)} km/h (on multiplie par 3,6).`));
  return {titre: 'Qui court le plus vite ?', blocks: [P_(`${a} parcourt ${fi(dA)} m en ${ms(tA)}. ${b} parcourt ${fi(dB)} m en ${ms(tB)}.`), P_('Rappel : v = d ÷ t.')], qs};
}},
{id:'p-dist', mat:'pc', notion:'Relation entre distance, vitesse et durée', niv:['5e','4e','3e'], gen(c){
  const R = c.R, v = R.pick([4, 4.5, 5, 5.4, 6]), t = R.step(15, 90, 5), D = R.pick([3, 4.5, 6, 7.5, 9]), name = R.pick(PRENOMS);
  const d = v * t / 60, tt = D / v * 60;
  return {titre: 'La randonnée', blocks: [P_(`${name} marche à une vitesse moyenne de ${fd(v)} km/h. Un pas mesure 0,7 m.`)],
    qs: [Q_(`Quelle est la distance parcourue en ${t} minutes ?`, `d = v × t = ${fd(v)} × ${fd(t / 60, 3)} h ≈ ${fd(d, 2)} km.`),
      Q_(`Combien de temps lui faut-il pour parcourir ${fd(D)} km ? Donne la réponse en minutes.`, `t = d ÷ v = ${fd(D)} ÷ ${fd(v)} ≈ ${fd(D / v, 2)} h ≈ ${fi(tt)} min.`),
      Q_(`Combien de pas cela représente-t-il pour ${fd(D)} km ?`, `${fd(D)} km = ${fi(D * 1000)} m ; ${fi(D * 1000)} ÷ 0,7 ≈ ${fi(D * 1000 / 0.7)} pas.`)]};
}},
{id:'p-mouv', mat:'pc', notion:'Décrire un mouvement', niv:['CM2','6e','5e'], gen(c){
  const R = c.R, n1 = R.int(2, 3), n2 = R.int(2, 3), n3 = R.int(2, 3), base = R.int(2, 3);
  const deltas = [...Array.from({length: n1}, (_, i) => base + i + 1), ...Array(n2).fill(base + n1 + 1), ...Array.from({length: n3}, (_, i) => base + n1 - i)];
  const pos = [0]; deltas.forEach(x => pos.push(pos[pos.length - 1] + x));
  const name = R.pick(PRENOMS), t1 = n1, t2 = n1 + n2;
  return {titre: 'Le sprint chronophotographié', blocks: [P_(`On a relevé la position de ${name} chaque seconde pendant un sprint en ligne droite.`), T_([['Temps (s)', ...pos.map((_, i) => String(i))], ['Position (m)', ...pos.map(String)]], {side: true, header: false})],
    qs: [Q_(`Calcule la distance parcourue pendant chaque seconde.`, deltas.map((x, i) => `${i}→${i + 1} s : ${x} m`).join(' ; ') + '.'),
      Q_(`Décris le mouvement entre 0 et ${t1} s, entre ${t1} et ${t2} s, puis après ${t2} s.`, `0 à ${t1} s : accéléré (la distance par seconde augmente). ${t1} à ${t2} s : uniforme (même distance chaque seconde). Après ${t2} s : ralenti.`, 3),
      Q_(`Quelle est la trajectoire de ${name} ?`, `Rectiligne (en ligne droite).`, 1)]};
}},
{id:'p-ener', mat:'pc', notion:'Énergie et puissance', niv:['3e'], gen(c){
  const R = c.R, P = R.step(500, 900, 50), t = R.step(10, 40, 5), E = P * t * 60, name = R.pick(PRENOMS);
  return {titre: 'L’énergie de la course', blocks: [P_(`Pendant une course, le corps de ${name} fournit une puissance moyenne de ${P} W pendant ${t} minutes. Rappel : E = P × t (E en joules, P en watts, t en secondes).`), P_(`Un pain au chocolat apporte environ 1 200 kJ, une pomme environ 220 kJ (valeurs moyennes).`)],
    qs: [Q_(`Convertis la durée en secondes.`, `${t} × 60 = ${fi(t * 60)} s.`, 1),
      Q_(`Calcule l’énergie fournie en joules, puis en kilojoules.`, `E = ${P} × ${fi(t * 60)} = ${fi(E)} J = ${fd(E / 1000, 1)} kJ.`),
      Q_(`Cette énergie est-elle supérieure à celle d’un pain au chocolat ?`, E / 1000 > 1200 ? `Oui : ${fd(E / 1000, 1)} kJ > 1 200 kJ.` : `Non : ${fd(E / 1000, 1)} kJ < 1 200 kJ.`, 1),
      Q_(`Combien de minutes de course faut-il pour fournir l’énergie d’une pomme ?`, `t = E ÷ P = 220 000 ÷ ${P} ≈ ${fi(220000 / P)} s, soit environ ${fd(220000 / P / 60, 1)} min.`)]};
}},
/* ===== SVT ===== */
{id:'s-fc', mat:'svt', notion:'Fréquence cardiaque et effort', niv:['CM2','6e','5e','4e','3e'], gen(c){
  const R = c.R, a = R.int(16, 21), b = R.int(34, 44), r = R.int(21, 27), name = R.pick(PRENOMS), fmax = 220 - c.age;
  const qs = [Q_(`Calcule la fréquence cardiaque (en battements par minute) dans chaque situation.`, `Repos : ${a} × 4 = ${a * 4} bpm ; après l’effort : ${b} × 4 = ${b * 4} bpm ; après 3 min : ${r} × 4 = ${r * 4} bpm.`),
    Q_(`Comment évolue la fréquence cardiaque pendant et après l’effort ?`, `Elle augmente fortement pendant l’effort, puis diminue pendant la récupération sans revenir tout de suite à la valeur de repos.`),
    Q_(`Pourquoi le cœur bat-il plus vite pendant l’effort ?`, `Les muscles qui travaillent ont besoin de plus de dioxygène et de nutriments : le cœur accélère pour que le sang les leur apporte plus vite.`, 3)];
  if (c.cyc === 4) qs.push(Q_(`La fréquence cardiaque maximale théorique se calcule par 220 − âge. Calcule-la pour un élève de ${c.age} ans, puis le pourcentage atteint après l’effort.`, `220 − ${c.age} = ${fmax} bpm ; ${b * 4} ÷ ${fmax} × 100 ≈ ${fi(b * 4 / fmax * 100)} %.`));
  return {titre: 'Le cœur pendant l’effort', blocks: [P_(`${name} a compté ses battements de cœur pendant 15 secondes dans trois situations.`), T_([['Situation', 'Battements en 15 s'], ['Au repos', String(a)], ['Juste après une course', String(b)], ['3 minutes après la course', String(r)]], {widths: [.6, .4]})], qs};
}},
{id:'s-resp', mat:'svt', notion:'Respiration et effort', niv:['5e','4e'], gen(c){
  const R = c.R, f1 = R.int(12, 16), f2 = R.int(30, 42), v1 = 0.5, v2 = R.pick([1.5, 2, 2.5]), d1 = f1 * v1, d2 = f2 * v2;
  return {titre: 'Respirer pendant l’effort', blocks: [T_([['', 'Au repos', 'Pendant l’effort'], ['Mouvements respiratoires par minute', String(f1), String(f2)], ['Volume d’air par mouvement (L)', fd(v1), fd(v2)]], {side: true})],
    qs: [Q_(`Calcule le volume d’air respiré en une minute au repos, puis pendant l’effort.`, `Repos : ${f1} × ${fd(v1)} = ${fd(d1)} L/min ; effort : ${f2} × ${fd(v2)} = ${fd(d2)} L/min.`),
      Q_(`Combien de fois plus d’air respire-t-on pendant l’effort ?`, `${fd(d2)} ÷ ${fd(d1)} ≈ ${fd(d2 / d1, 1)} fois plus.`, 1),
      Q_(`Explique pourquoi la respiration s’accélère pendant l’effort.`, `Les muscles consomment plus de dioxygène et rejettent plus de dioxyde de carbone : la respiration s’accélère et s’amplifie pour renouveler l’air des poumons plus vite.`, 3)]};
}},
{id:'s-ener', mat:'svt', notion:'Besoins énergétiques et alimentation', niv:['5e','4e','3e'], gen(c){
  const R = c.R, N = R.step(6000, 15000, 500), E = N / 1000 * 170, name = R.pick(PRENOMS);
  const foods = R.shuffle([['Une pomme', 220], ['Une banane', 380], ['Une barre de céréales', 450], ['Un pain au chocolat', 1200], ['Un verre de jus d’orange', 300], ['Un yaourt nature', 250]]).slice(0, 3);
  const gout = foods.reduce((s2, x) => s2 + x[1], 0), big = foods.reduce((m, x) => x[1] > m[1] ? x : m);
  return {titre: 'Marcher et se nourrir', blocks: [P_(`En marchant, un élève dépense en moyenne 170 kJ pour 1 000 pas (valeur approximative). ${name} a fait ${fi(N)} pas aujourd’hui. Au goûter, ${name} a mangé :`), T_([['Aliment', 'Énergie apportée (kJ)'], ...foods.map(x => [x[0], fi(x[1])])], {widths: [.6, .4]})],
    qs: [Q_(`Calcule l’énergie dépensée par ${name} en marchant aujourd’hui.`, `${fi(N)} ÷ 1 000 × 170 = ${fi(E)} kJ.`),
      Q_(`Calcule l’énergie apportée par le goûter.`, `${foods.map(x => fi(x[1])).join(' + ')} = ${fi(gout)} kJ.`, 1),
      Q_(`Combien de pas faut-il pour dépenser l’énergie apportée par l’aliment le plus énergétique (${big[0].toLowerCase()}) ?`, `${fi(big[1])} ÷ 170 × 1 000 ≈ ${fi(big[1] / 170 * 1000)} pas.`),
      Q_(`Pourquoi l’organisme a-t-il besoin d’énergie, même au repos ?`, `Pour fonctionner en permanence : battements du cœur, respiration, maintien de la température du corps, fonctionnement du cerveau et des organes.`, 3)]};
}},
{id:'s-musc', mat:'svt', notion:'Muscles, os et articulations', niv:['CM1','CM2','6e','5e'], gen(c){
  const R = c.R, mv = R.pick([
    {nom: 'plier le bras (flexion)', c: 'biceps', r: 'triceps', a: 'du coude'},
    {nom: 'tendre la jambe en marchant', c: 'quadriceps (avant de la cuisse)', r: 'ischio-jambiers (arrière de la cuisse)', a: 'du genou'},
    {nom: 'monter sur la pointe des pieds', c: 'mollet', r: 'muscle de l’avant de la jambe', a: 'de la cheville'}]);
  return {titre: 'Comment bouge-t-on ?', blocks: [P_(`Mots à utiliser : os – muscle – articulation – tendon – se contracte – se relâche.`), P_(`Mouvement étudié : ${mv.nom}.`)],
    qs: [Q_(`Complète : « Pour ${mv.nom}, le ${mv.c} … et le ${mv.r} … . Le muscle est attaché à l’… par un … . Le mouvement se fait au niveau de l’… ${mv.a}. »`, `Le ${mv.c} se contracte et le ${mv.r} se relâche. Le muscle est attaché à l’os par un tendon. Le mouvement se fait au niveau de l’articulation ${mv.a}.`, 3),
      Q_(`Quels éléments du corps travaillent ensemble pour produire un mouvement ?`, `Les muscles, les tendons, les os et les articulations (commandés par le système nerveux).`, 2),
      Q_(`Pourquoi faut-il deux muscles qui travaillent « en opposition » pour bouger une articulation dans les deux sens ?`, `Un muscle ne peut que tirer en se contractant : un muscle plie l’articulation, l’autre la tend.`, 3)]};
}},
/* ===== Géographie ===== */
{id:'g-dist', mat:'geo', notion:'Distances et voyage virtuel entre villes', niv:['CM1','CM2','6e','5e','4e','3e'], gen(c){
  const R = c.R, pool = CITY_DB.filter(x => CITY_INFO[x[0]]), fr = pool.filter(x => CITY_INFO[x[0]][0] === 'France');
  const A = c.cyc === 3 ? R.pick(fr) : R.pick(pool.filter(x => CITY_INFO[x[0]][1] === 'Europe'));
  const far = pool.filter(x => x !== A && cityDist(A, x) > (c.cyc === 3 ? 300 : 1500) && cityDist(A, x) < (c.cyc === 3 ? 3000 : 12000));
  const B = R.pick(far), D = Math.round(cityDist(A, B) / 10) * 10, k = R.int(20, 28), p = R.step(6000, 10000, 500);
  const kmJ = k * p * 0.7 / 1000, j = Math.ceil(D / kmJ);
  const qs = [Q_(`Quelle distance la classe parcourt-elle en une journée ? Donne le résultat en kilomètres.`, `${k} × ${fi(p)} = ${fi(k * p)} pas ; ${fi(k * p)} × 0,7 = ${fi(k * p * 0.7)} m ≈ ${fd(kmJ, 1)} km.`),
    Q_(`En combien de jours la classe atteindra-t-elle ${B[0]} ?`, `${fi(D)} ÷ ${fd(kmJ, 1)} ≈ ${fd(D / kmJ, 1)} : il faut ${j} jours.`),
    Q_(`Dans quel pays et sur quel continent se trouve ${B[0]} ?`, `${B[0]} : ${CITY_INFO[B[0]][0]}, ${CITY_INFO[B[0]][1]}.`, 1)];
  if (c.cyc === 4) qs.push(Q_(`Cite deux pays traversés (ou survolés) en allant en ligne droite de ${A[0]} à ${B[0]}. Utilise un atlas.`, `Réponse à vérifier sur un atlas ou une carte.`, 2));
  return {titre: `De ${A[0]} à ${B[0]}`, blocks: [P_(`La classe de ${k} élèves fait un voyage virtuel de ${A[0]} à ${B[0]}, soit environ ${fi(D)} km à vol d’oiseau. Chaque élève fait en moyenne ${fi(p)} pas par jour, et un pas mesure 0,7 m.`)], qs};
}},
{id:'g-ech', mat:'geo', notion:'Utiliser l’échelle d’une carte', niv:['CM2','6e','5e'], gen(c){
  const R = c.R, S = R.pick([10000, 25000, 50000, 100000]), cm = c.diff === 1 ? R.int(2, 12) : R.int(15, 120) / 10, real = cm * S, km2 = R.pick([1, 2, 3, 5]);
  return {titre: 'Lire une carte', blocks: [P_(`Sur une carte à l’échelle 1/${fi(S)}, 1 cm représente ${fi(S)} cm dans la réalité, soit ${fd(S / 100)} m. Le trajet du cross mesure ${fd(cm, 1)} cm sur la carte.`)],
    qs: [Q_(`Quelle est la longueur réelle du trajet en mètres, puis en kilomètres ?`, `${fd(cm, 1)} × ${fi(S)} = ${fi(real)} cm = ${fd(real / 100)} m = ${fd(real / 100000, 3)} km.`),
      Q_(`Combien de pas de 0,7 m faut-il pour faire ce trajet ?`, `${fd(real / 100)} ÷ 0,7 ≈ ${fi(real / 100 / 0.7)} pas.`, 1),
      Q_(`Quelle longueur sur la carte représente un trajet réel de ${km2} km ?`, `${km2} km = ${fi(km2 * 100000)} cm ; ${fi(km2 * 100000)} ÷ ${fi(S)} = ${fd(km2 * 100000 / S, 1)} cm.`)]};
}},
{id:'g-coord', mat:'geo', notion:'Se repérer : latitude et longitude', niv:['6e','5e','4e'], gen(c){
  const R = c.R, cs = R.shuffle(CITY_DB.filter(x => CITY_INFO[x[0]] && Math.abs(x[1]) > 3)).slice(0, 5);
  const byLat = cs.slice().sort((a, b) => b[1] - a[1]), eq = cs.slice().sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))[0];
  return {titre: 'Les villes du tour du monde', blocks: [P_(`Voici les coordonnées géographiques (arrondies) de cinq villes.`), T_([['Ville', 'Latitude', 'Longitude'], ...cs.map(x => [x[0], latTxt(x[1]), lonTxt(x[2])])])],
    qs: [Q_(`Pour chaque ville, indique si elle est dans l’hémisphère Nord ou Sud.`, cs.map(x => `${x[0]} : ${x[1] >= 0 ? 'Nord' : 'Sud'}`).join(' ; ') + '.'),
      Q_(`Quelle ville est la plus proche de l’équateur ?`, `${eq[0]} (latitude ${latTxt(eq[1])}).`, 1),
      Q_(`Range les villes de la plus au nord à la plus au sud.`, byLat.map(x => x[0]).join(' ; ') + '.'),
      Q_(`Lesquelles sont à l’ouest du méridien de Greenwich ?`, (cs.filter(x => x[2] < 0).map(x => x[0]).join(', ') || 'Aucune') + '.', 1)]};
}},
{id:'g-cont', mat:'geo', notion:'Continents et pays', niv:['CM1','CM2','6e'], gen(c){
  const R = c.R, cs = R.shuffle(CITY_DB.filter(x => CITY_INFO[x[0]] && CITY_INFO[x[0]][0] !== 'France' && !/\//.test(CITY_INFO[x[0]][1]))).slice(0, 6);
  return {titre: 'Où sont ces villes ?', blocks: [P_(`Pendant le tour du monde, les équipes passent par ces villes : ${cs.map(x => x[0]).join(', ')}.`), T_([['Ville', 'Pays', 'Continent'], ...cs.map(x => [x[0], '', ''])])],
    qs: [Q_(`Complète le tableau à l’aide d’un atlas.`, cs.map(x => `${x[0]} : ${CITY_INFO[x[0]][0]}, ${CITY_INFO[x[0]][1]}`).join(' ; ') + '.', 1),
      Q_(`Quel continent revient le plus souvent ?`, (() => { const n = {}; cs.forEach(x => { const k = CITY_INFO[x[0]][1]; n[k] = (n[k] || 0) + 1; }); const m = Math.max(...Object.values(n)); return Object.keys(n).filter(k => n[k] === m).join(', ') + '.'; })(), 1),
      Q_(`Cite les cinq continents habités et les océans qui les séparent.`, `Europe, Asie, Afrique, Amérique, Océanie. Océans : Atlantique, Pacifique, Indien (et Arctique, Austral).`, 2)]};
}}
];
/* ===== Cycle 2 (CP, CE1, CE2) ===== */
EXOS.push(
{id:'m2-num', mat:'maths', notion:'Comparer et ranger des nombres', niv:['CP','CE1'], gen(c){
  const R = c.R, ns = R.names(4), cp = c.niv === 'CP', v = ns.map(() => cp ? R.int(5, 60) : R.int(60, 600)), s2 = v.slice().sort((a, b) => a - b), mx = Math.max(...v), mn = Math.min(...v), seuil = cp ? 30 : 300;
  return {titre: 'Les sauts à la corde', blocks: [P_(`Chaque enfant a compté ses sauts à la corde.`), T_([['Enfant', ...ns], ['Sauts', ...v.map(fi)]])],
    qs: [Q_(`Qui a fait le plus de sauts ? Qui en a fait le moins ?`, `Le plus : ${ns[v.indexOf(mx)]} (${fi(mx)}). Le moins : ${ns[v.indexOf(mn)]} (${fi(mn)}).`, 1),
      Q_(`Range les nombres du plus petit au plus grand.`, s2.map(fi).join(' < ') + '.', 1),
      Q_(`Entoure les nombres plus grands que ${seuil}.`, (v.filter(x => x > seuil).map(fi).join(', ') || 'aucun') + '.', 1),
      Q_(`Combien de sauts de plus pour ${ns[v.indexOf(mx)]} que pour ${ns[v.indexOf(mn)]} ?`, `${fi(mx)} − ${fi(mn)} = ${fi(mx - mn)} sauts.`)]};
}},
{id:'m2-add', mat:'maths', notion:'Additionner et soustraire', niv:['CP','CE1','CE2'], gen(c){
  const R = c.R, n = R.pick(PRENOMS), L = c.niv === 'CP' ? [3, 15] : c.niv === 'CE1' ? [20, 150] : [120, 900], a = R.int(...L), b = R.int(...L), goal = (c.niv === 'CP' ? 10 : c.niv === 'CE1' ? 100 : 500) * Math.ceil((a + b + 1) / (c.niv === 'CP' ? 10 : c.niv === 'CE1' ? 100 : 500));
  return {titre: 'Les tours de piste', blocks: [P_(`Lundi, ${n} a fait ${a} tours de piste. Mardi, ${b} tours.`)],
    qs: [Q_(`Combien de tours en tout sur les deux jours ?`, `${a} + ${b} = ${a + b} tours.`),
      Q_(`Quel jour y a-t-il eu le plus de tours ? Combien de plus ?`, a === b ? `Autant les deux jours.` : `${a > b ? 'Lundi' : 'Mardi'} : ${Math.max(a, b)} − ${Math.min(a, b)} = ${Math.abs(a - b)} tours de plus.`),
      Q_(`L’objectif est de ${goal} tours. Combien de tours manque-t-il ?`, `${goal} − ${a + b} = ${goal - a - b} tours.`)]};
}},
{id:'m2-mult', mat:'maths', notion:'Multiplier et partager', niv:['CE1','CE2'], gen(c){
  const R = c.R, k = R.int(2, 5), q = R.int(3, 6), N = k * q, t = R.int(2, 5), M = R.int(17, 29), d = R.pick([3, 4, 5]), e = R.pick([2, 3, 4]);
  const qs = [Q_(`La classe forme ${q} équipes de ${k} enfants. Combien y a-t-il d’enfants ?`, `${q} × ${k} = ${N} enfants.`),
    Q_(`Chaque enfant fait ${t} tours de cour. Combien de tours la classe fait-elle en tout ?`, `${N} × ${t} = ${N * t} tours.`)];
  if (c.niv === 'CE2') qs.push(Q_(`${M} enfants veulent faire des équipes de ${d}. Combien d’équipes complètes ? Combien d’enfants restent ?`, `${M} = ${d} × ${Math.floor(M / d)} + ${M % d} : ${Math.floor(M / d)} équipes et il reste ${M % d} enfant${M % d > 1 ? 's' : ''}.`));
  else qs.push(Q_(`On partage 24 balles entre ${e} équipes. Combien de balles par équipe ?`, `24 ÷ ${e} = ${24 / e} balles par équipe.`));
  return {titre: 'Les équipes de la classe', blocks: [], qs};
}},
{id:'m2-mes', mat:'maths', notion:'Mesurer des longueurs (m, cm)', niv:['CE1','CE2'], gen(c){
  const R = c.R, n = R.pick(PRENOMS), L = c.niv === 'CE1' ? 50 : R.pick([40, 50, 60]), p = R.int(4, 12), D = R.int(8, 30);
  const cm = p * L, qs = [Q_(`Un pas de ${n} mesure ${L} cm. Combien mesurent ${p} pas ?`, `${p} × ${L} = ${cm} cm${cm >= 100 ? `, soit ${Math.floor(cm / 100)} m${cm % 100 ? ' ' + (cm % 100) + ' cm' : ''}` : ''}.`),
    Q_(`Complète : 1 m = …… cm.`, `1 m = 100 cm.`, 1)];
  if (L === 50) qs.push(Q_(`Combien de pas faut-il à ${n} pour faire 1 m ? Et pour traverser la cour, longue de ${D} m ?`, `2 pas pour 1 m, donc ${D} × 2 = ${D * 2} pas.`));
  else qs.push(Q_(`La cour mesure ${D} m. Combien de centimètres cela fait-il ?`, `${D} × 100 = ${D * 100} cm.`));
  return {titre: 'Mesurer avec ses pas', blocks: [], qs};
}},
{id:'m2-heure', mat:'maths', notion:'Lire l’heure et calculer une durée', niv:['CE1','CE2'], gen(c){
  const R = c.R, ce1 = c.niv === 'CE1', h = R.int(8, 15), m = ce1 ? R.pick([0, 30]) : R.step(0, 55, 5), d = ce1 ? R.pick([30, 60]) : R.step(20, 90, 5), f = h * 60 + m + d;
  const hm = x => `${Math.floor(x / 60)} h ${pad(x % 60)}`;
  return {titre: 'L’heure de l’EPS', blocks: [P_(`La séance d’EPS commence à ${hm(h * 60 + m)}. Elle dure ${d} minutes.`)],
    qs: [Q_(`À quelle heure se termine la séance ?`, `${hm(h * 60 + m)} + ${d} min = ${hm(f)}.`, 1),
      Q_(`Combien de minutes y a-t-il dans une heure ?`, `60 minutes.`, 1),
      Q_(`Dessine les aiguilles d’une horloge pour l’heure du début de la séance.`, `La petite aiguille montre ${h > 12 ? h - 12 : h}, la grande aiguille montre ${m === 0 ? '12' : m === 30 ? '6' : m / 5}.`, 4)]};
}},
{id:'m2-graph', mat:'maths', notion:'Lire un tableau et un graphique', niv:['CP','CE1','CE2'], gen(c){
  const R = c.R, t = R.shuffle(EQUIPES_FICTIVES).slice(0, 4), big = c.niv === 'CE2', v = t.map(() => big ? R.int(2, 12) * 2 : R.int(1, 10)), tot = v.reduce((a, b) => a + b, 0), mx = Math.max(...v);
  const qs = [Q_(`Quelle équipe a fait le plus de tours ?`, `${t[v.indexOf(mx)]} (${mx} tours).`, 1), Q_(`Combien de tours ont fait ${t[0]} et ${t[1]} ensemble ?`, `${v[0]} + ${v[1]} = ${v[0] + v[1]} tours.`, 1)];
  qs.push(big ? Q_(`Dessine un graphique : 1 carré = 2 tours. Combien de carrés pour chaque équipe ?`, t.map((x, i) => `${x} : ${v[i] / 2} carrés`).join(' ; ') + '.', 5) : Q_(`Combien de tours en tout ?`, `${v.join(' + ')} = ${tot} tours.`, 1));
  return {titre: 'Les tours des équipes', blocks: [P_(`Voici le nombre de tours de cour de chaque équipe.`), T_([['Équipe', 'Tours'], ...t.map((x, i) => [x, String(v[i])])], {widths: [.6, .4]})], qs};
}},
{id:'s2-corps', mat:'svt', notion:'Questionner le monde : le corps en mouvement', niv:['CP','CE1','CE2'], gen(c){
  const R = c.R, n = R.pick(PRENOMS), pool = [
    Q_(`Après la course, ${n} pose la main sur sa poitrine. Que fait son cœur ?`, `Il bat plus vite et plus fort.`, 1),
    Q_(`Après avoir couru, respire-t-on plus vite ou moins vite ?`, `Plus vite : le corps a besoin de plus d’air.`, 1),
    Q_(`Pourquoi faut-il boire de l’eau quand on fait du sport ?`, `Parce qu’on transpire et qu’on perd de l’eau.`, 2),
    Q_(`Cite trois articulations du corps.`, `Par exemple : le genou, le coude, la cheville, l’épaule, le poignet, la hanche.`, 1),
    Q_(`Qu’est-ce qui fait bouger nos os ?`, `Les muscles.`, 1),
    Q_(`Pourquoi s’échauffe-t-on avant le sport ?`, `Pour préparer les muscles et le cœur, et éviter de se blesser.`, 2)];
  return {titre: 'Mon corps quand je bouge', blocks: [P_(`${n} vient de courir pendant 5 minutes dans la cour.`)], qs: R.shuffle(pool).slice(0, 4)};
}},
{id:'s2-hyg', mat:'svt', notion:'Questionner le monde : hygiène de vie', niv:['CP','CE1','CE2'], gen(c){
  const R = c.R, pool = [
    Q_(`Combien d’heures un enfant de ton âge devrait-il dormir chaque nuit ? (entoure) : 5 h · 7 h · 10 h`, `Environ 10 heures (entre 9 et 12 heures).`, 1),
    Q_(`Quelle est la meilleure boisson pour avoir soif ? (entoure) : soda · eau · sirop`, `L’eau.`, 1),
    Q_(`Combien de fruits et légumes faut-il manger par jour ?`, `Au moins 5.`, 1),
    Q_(`Quand faut-il se laver les mains ? Donne deux moments.`, `Avant de manger, après être allé aux toilettes, après la récréation ou le sport.`, 2),
    Q_(`Combien de fois par jour se brosse-t-on les dents ?`, `Au moins 2 fois, matin et soir, pendant 2 minutes.`, 1),
    Q_(`Faut-il regarder un écran juste avant de dormir ? Pourquoi ?`, `Non : les écrans empêchent de bien s’endormir.`, 2)];
  return {titre: 'Prendre soin de soi', blocks: [], qs: R.shuffle(pool).slice(0, 4)};
}},
{id:'p2-vit', mat:'pc', notion:'Questionner le monde : plus rapide, plus lent', niv:['CE1','CE2'], gen(c){
  const R = c.R, ns = R.names(4), v = R.shuffle([R.int(5, 6), R.int(7, 8), R.int(9, 10), R.int(11, 13)]), s2 = ns.map((n, i) => [n, v[i]]).sort((a, b) => a[1] - b[1]);
  return {titre: 'La course de 20 mètres', blocks: [P_(`Quatre enfants ont couru 20 m. On a mesuré leur temps avec un chronomètre.`), T_([['Enfant', 'Temps (secondes)'], ...ns.map((n, i) => [n, String(v[i])])], {widths: [.6, .4]})],
    qs: [Q_(`Qui est le plus rapide ? Attention : le plus rapide met le moins de temps !`, `${s2[0][0]} (${s2[0][1]} secondes).`, 1),
      Q_(`Range les enfants du plus rapide au plus lent.`, s2.map(x => x[0]).join(', ') + '.', 1),
      Q_(`Combien de secondes de plus a mis ${s2[3][0]} que ${s2[0][0]} ?`, `${s2[3][1]} − ${s2[0][1]} = ${s2[3][1] - s2[0][1]} secondes.`, 1)]};
}},
{id:'g2-plan', mat:'geo', notion:'Questionner le monde : se repérer sur un plan', niv:['CP','CE1','CE2'], gen(c){
  const R = c.R, objs = R.shuffle(['le but', 'le banc', 'l’arbre', 'les plots', 'le panier', 'la marelle']).slice(0, 4), cells = R.shuffle([...Array(16).keys()]).slice(0, 4), L = 'ABCD';
  const name = i => L[i % 4] + (Math.floor(i / 4) + 1), grid = [['', ...L]];
  for (let r = 0; r < 4; r++) grid.push([String(r + 1), ...[0, 1, 2, 3].map(k => { const j = cells.indexOf(r * 4 + k); return j >= 0 ? objs[j].replace(/^(le |la |les |l’)/, '') : ''; })]);
  const st = cells[0], col = st % 4, row = Math.floor(st / 4), mv = col < 2 ? 2 : -2, dest = row * 4 + col + mv;
  return {titre: 'Le plan de la cour', blocks: [P_(`Voici le plan de la cour, découpé en cases. Une case se nomme par sa lettre puis son chiffre (exemple : B3).`), T_(grid)],
    qs: [Q_(`Dans quelle case se trouve ${objs[1]} ?`, `${name(cells[1])}.`, 1),
      Q_(`Qu’y a-t-il dans la case ${name(cells[2])} ?`, `${objs[2][0].toUpperCase() + objs[2].slice(1)}.`, 1),
      Q_(`Pars de ${objs[0]} et avance de 2 cases vers la ${mv > 0 ? 'droite' : 'gauche'}. Dans quelle case arrives-tu ?`, `${name(dest)}.`, 1)]};
}},
{id:'g2-temps', mat:'geo', notion:'Questionner le monde : se repérer dans le temps', niv:['CP','CE1','CE2'], gen(c){
  const R = c.R, J = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'], i = R.int(1, 5), w = R.int(2, 4);
  return {titre: 'Le calendrier du challenge', blocks: [P_(`Le challenge de pas commence un ${J[i]} et dure ${w} semaines.`)],
    qs: [Q_(`Quel jour sommes-nous le lendemain du début du challenge ? Et la veille ?`, `Le lendemain : ${J[(i + 1) % 7]}. La veille : ${J[(i + 6) % 7]}.`, 1),
      Q_(`Combien y a-t-il de jours dans une semaine ? Combien de jours dure le challenge ?`, `7 jours ; ${w} × 7 = ${w * 7} jours.`, 1),
      Q_(`Écris les jours de la semaine dans l’ordre, en commençant par lundi.`, J.join(', ') + '.', 2)]};
}}
);
/* ===== Nouvelles disciplines : français, histoire, anglais, EMC, technologie, arts plastiques, éducation musicale ===== */
Object.assign(MATIERES, {fr: 'Français', hist: 'Histoire', ang: 'Anglais', emc: 'EMC', tech: 'Technologie', arts: 'Arts plastiques', mus: 'Éducation musicale'});
const C2 = ['CP','CE1','CE2'], C3 = ['CM1','CM2','6e'], C4 = ['5e','4e','3e'];
/* — Conjugaison — */
const CJ_IRR = {
  courir: {pr: ['cours','cours','court','courons','courez','courent'], fu: ['courrai','courras','courra','courrons','courrez','courront'], im: ['courais','courais','courait','courions','couriez','couraient'], pp: 'couru'},
  finir: {pr: ['finis','finis','finit','finissons','finissez','finissent'], fu: ['finirai','finiras','finira','finirons','finirez','finiront'], im: ['finissais','finissais','finissait','finissions','finissiez','finissaient'], pp: 'fini'},
  faire: {pr: ['fais','fais','fait','faisons','faites','font'], fu: ['ferai','feras','fera','ferons','ferez','feront'], im: ['faisais','faisais','faisait','faisions','faisiez','faisaient'], pp: 'fait'},
  aller: {pr: ['vais','vas','va','allons','allez','vont'], fu: ['irai','iras','ira','irons','irez','iront'], im: ['allais','allais','allait','allions','alliez','allaient'], pp: 'allé', etre: true}
};
const PRON = ['je', 'tu', 'il', 'nous', 'vous', 'elles'];
function conj(v, t, p){
  let f;
  if (CJ_IRR[v]){ const I = CJ_IRR[v]; if (t === 'pc'){ const aux = I.etre ? ['suis','es','est','sommes','êtes','sont'][p] : ['ai','as','a','avons','avez','ont'][p]; const pp = I.pp + (I.etre ? (p === 3 ? 's' : p === 5 ? 'es' : p === 4 ? '(s)' : '') : ''); f = aux + ' ' + pp; } else f = I[t][p]; }
  else { const st = v.slice(0, -2), soft = s2 => v === 'lancer' ? st.slice(0, -1) + 'ç' : v === 'nager' || v === 'manger' ? st + 'e' : st;
    if (t === 'pr') f = [st + 'e', st + 'es', st + 'e', soft() + 'ons', st + 'ez', st + 'ent'][p];
    else if (t === 'fu') f = v + ['ai','as','a','ons','ez','ont'][p];
    else if (t === 'im') f = [soft() + 'ais', soft() + 'ais', soft() + 'ait', st + 'ions', st + 'iez', soft() + 'aient'][p];
    else f = ['ai','as','a','avons','avez','ont'][p] + ' ' + st + 'é'; }
  const pr = PRON[p]; return (pr === 'je' && /^[aeiouéèêh]/.test(f) ? 'j’' : pr + ' ') + f;
}
const TEMPS = {pr: 'présent', fu: 'futur', im: 'imparfait', pc: 'passé composé'};
EXOS.push(
/* ===== Français ===== */
{id:'fr-mots', mat:'fr', notion:'Les mots du sport : nom ou verbe ?', niv: C2, gen(c){
  const R = c.R, N = R.shuffle(['ballon','course','équipe','but','corde','vélo','piscine','sifflet']).slice(0, 4), V = R.shuffle(['courir','sauter','lancer','nager','jouer','marcher','danser','grimper']).slice(0, 4), all = R.shuffle([...N, ...V]);
  const qs = [Q_(`Range ces mots dans le tableau : ${all.join(', ')}.`, `Noms : ${N.join(', ')}. Verbes : ${V.join(', ')}.`, 2), Q_(`Écris « le », « la » ou « l’ » devant chaque nom : ${N.join(', ')}.`, N.map(n => (/^[aeiouéèh]/.test(n) ? 'l’' : ['course','équipe','corde','piscine'].includes(n) ? 'la ' : 'le ') + n).join(', ') + '.', 1)];
  if (c.niv !== 'CP') qs.push(Q_(`Écris au pluriel : un ${N.find(n => !['course','équipe','corde','piscine'].includes(n)) || 'ballon'}, une ${N.find(n => ['course','équipe','corde','piscine'].includes(n)) || 'course'}.`, `des ${N.find(n => !['course','équipe','corde','piscine'].includes(n)) || 'ballon'}s, des ${N.find(n => ['course','équipe','corde','piscine'].includes(n)) || 'course'}s.`, 1));
  return {titre: 'Les mots du sport', blocks: [T_([['Noms', 'Verbes'], ['', ''], ['', ''], ['', ''], ['', '']], {widths: [.5, .5]})], qs};
}},
{id:'fr-conj', mat:'fr', notion:'Conjuguer les verbes du sport', niv: ['CE1','CE2','CM1','CM2','6e','5e'], gen(c){
  const R = c.R, lvl = NIVEAUX.indexOf(c.niv), verbs = lvl <= 1 ? ['jouer','sauter','marcher','aller','faire'] : lvl <= 3 ? ['jouer','sauter','lancer','nager','aller','faire'] : ['jouer','lancer','nager','courir','finir','aller','faire'];
  const tps = lvl === 1 ? ['pr'] : lvl === 2 ? ['pr','fu','im'] : ['pr','fu','im','pc'], items = Array.from({length: 6}, () => [R.pick(verbs), R.pick(tps), R.int(0, 5)]);
  return {titre: 'Conjugaison sportive', blocks: [P_(`Conjugue chaque verbe au temps demandé.`)],
    qs: items.map(([v, t, p]) => Q_(`${v} (${TEMPS[t]}) → ${PRON[p] === 'je' ? 'je / j’' : PRON[p]} …`, conj(v, t, p) + '.', 1))};
}},
{id:'fr-lect', mat:'fr', notion:'Lire et comprendre un texte', niv: [...C2, ...C3, ...C4], gen(c){
  const R = c.R, [a, b] = R.names(2), lvl = NIVEAUX.indexOf(c.niv), n1 = R.int(3, 9) * 1000, n2 = n1 + R.int(1, 4) * 500, jour = R.pick(['lundi','mardi','jeudi','vendredi']), lieu = R.pick(['dans la cour','au stade','au parc']);
  const txt = lvl <= 1 ? `${a} et ${b} courent ${lieu}. ${b} court vite. ${a} rit. Ils boivent de l’eau.` : lvl <= 4 ? `Ce ${jour}, la classe a organisé une course ${lieu}. ${a} a fait ${fi(n1)} pas et ${b} en a fait ${fi(n2)}. À l’arrivée, tout le monde était essoufflé mais heureux. La maîtresse a rappelé qu’il fallait boire de l’eau après l’effort.`
    : `Ce ${jour}, malgré un ciel menaçant, la classe s’est rassemblée ${lieu} pour la course du challenge. ${a}, qu’on remarque rarement, a surpris tout le monde en terminant en tête, tandis que ${b}, que tout le monde voyait gagner, a fait une pause pour aider un camarade tombé. Le soir, le podomètre de ${a} affichait ${fi(n1)} pas, celui de ${b} ${fi(n2)}. « Le plus beau geste de la journée », a conclu l’enseignante.`;
  const qs = lvl <= 1 ? [Q_(`Qui court ?`, `${a} et ${b}.`, 1), Q_(`Où courent-ils ?`, lieu.charAt(0).toUpperCase() + lieu.slice(1) + '.', 1), Q_(`Que boivent-ils ?`, `De l’eau.`, 1)]
    : lvl <= 4 ? [Q_(`Quel jour a eu lieu la course ?`, jour.charAt(0).toUpperCase() + jour.slice(1) + '.', 1), Q_(`Qui a fait le plus de pas ? Combien de plus ?`, `${b} : ${fi(n2)} − ${fi(n1)} = ${fi(n2 - n1)} pas de plus.`, 2), Q_(`Comment se sentaient les élèves à l’arrivée ?`, `Essoufflés mais heureux.`, 1), Q_(`Quel conseil la maîtresse a-t-elle donné ?`, `Boire de l’eau après l’effort.`, 1)]
    : [Q_(`Relève l’expression qui montre que ${a} n’est pas, d’habitude, le plus remarqué.`, `« qu’on remarque rarement ».`, 1), Q_(`Pourquoi ${b} n’a pas gagné ?`, `Parce que ${b} a fait une pause pour aider un camarade tombé.`, 2), Q_(`À quel geste l’enseignante fait-elle allusion dans sa conclusion ? Qu’en penses-tu ?`, `Au geste de ${b} qui a aidé un camarade : l’entraide compte plus que la victoire. (Réponse personnelle argumentée.)`, 3), Q_(`Relève un connecteur d’opposition.`, `« malgré », « tandis que » ou « pourtant ».`, 1)];
  return {titre: 'La course de la classe', blocks: [P_(txt)], qs};
}},
{id:'fr-voc', mat:'fr', notion:'Vocabulaire : familles de mots et synonymes', niv: [...C3, ...C4], gen(c){
  const R = c.R, F = R.shuffle([['courir', 'coureur, course, parcourir, accourir'], ['sauter', 'saut, sauteur, sautiller, sauterelle'], ['nager', 'nage, nageur, nageoire, natation (même origine latine)'], ['jouer', 'jeu, joueur, jouet, enjouer'], ['marcher', 'marche, marcheur, démarche, marchepied']]).slice(0, 2);
  const S = R.shuffle([['rapide', 'vif, véloce, prompt'], ['fatigué', 'épuisé, las, exténué'], ['gagner', 'remporter, l’emporter, triompher'], ['content', 'heureux, ravi, joyeux']]).slice(0, 2);
  return {titre: 'Les mots du sport', blocks: [],
    qs: [...F.map(([m, r]) => Q_(`Trouve au moins trois mots de la famille de « ${m} ».`, r + '.', 1)), ...S.map(([m, r]) => Q_(`Donne deux synonymes de « ${m} ».`, r + '.', 1)), Q_(`Écris une phrase avec trois mots du champ lexical du sport.`, `Réponse libre (exemple : « L’équipe a marqué un but à la dernière minute du match. »).`, 2)]};
}},
{id:'fr-ecrit', mat:'fr', notion:'Écrire : raconter et argumenter', niv: [...C3, ...C4], gen(c){
  const lvl = NIVEAUX.indexOf(c.niv), sujet = lvl <= 4 ? 'Raconte ta journée la plus sportive du challenge : ce que tu as fait, avec qui, et ce que tu as ressenti.' : lvl <= 6 ? 'Rédige l’article du journal de l’école sur le challenge de pas : les résultats, une anecdote et une citation d’un élève.' : 'Faut-il imposer 30 minutes de sport par jour à l’école ? Rédige un texte argumenté avec au moins deux arguments, des exemples et une conclusion.';
  const crit = lvl <= 4 ? 'Le texte est au passé ; il dit quoi, qui, où, quand ; il exprime au moins un sentiment ; ponctuation et majuscules.' : lvl <= 6 ? 'Un titre, un chapeau, des paragraphes ; des faits précis (chiffres) ; une citation entre guillemets ; le texte répond aux questions qui, quoi, où, quand.' : 'Une thèse claire ; au moins deux arguments illustrés d’exemples ; des connecteurs logiques (d’abord, de plus, cependant, en conclusion) ; une conclusion qui répond à la question.';
  return {titre: 'Atelier d’écriture', blocks: [P_(sujet)], qs: [Q_(`Au brouillon, note tes idées en quelques mots.`, `Réponse libre.`, 4), Q_(`Rédige ton texte (${lvl <= 4 ? '8 à 10' : lvl <= 6 ? '12 à 15' : '20 à 25'} lignes).`, 'Critères de réussite : ' + crit, lvl <= 4 ? 10 : 16)]};
}},
/* ===== Histoire ===== */
{id:'hi-jeux', mat:'hist', notion:'Jeux d’autrefois et d’aujourd’hui', niv: C2, gen(c){
  const R = c.R, A = ['la marelle','le cerceau','les billes','la toupie','le bilboquet'], N = ['la trottinette','le jeu vidéo','le skateboard','la tablette'], all = R.shuffle([...R.shuffle(A).slice(0, 3), ...R.shuffle(N).slice(0, 3)]);
  return {titre: 'Les jeux de nos grands-parents', blocks: [P_(`Voici des jeux : ${all.join(', ')}.`), T_([['Jeux d’autrefois (et encore aujourd’hui)', 'Jeux apparus récemment'], ['', ''], ['', ''], ['', '']], {widths: [.5, .5]})],
    qs: [Q_(`Range ces jeux dans le tableau.`, `Autrefois : ${all.filter(x => A.includes(x)).join(', ')}. Récents : ${all.filter(x => N.includes(x)).join(', ')}.`, 1), Q_(`Demande à un adulte de ta famille à quoi il jouait dans la cour. Note sa réponse.`, `Réponse libre (enquête).`, 2), Q_(`Les mots « autrefois », « aujourd’hui », « plus tard » : lequel parle du passé ?`, `« Autrefois ».`, 1)]};
}},
{id:'hi-siecle', mat:'hist', notion:'Se repérer dans le temps : dates et siècles', niv: [...C3, ...C4], gen(c){
  const R = c.R, EV = [[1896, 'Premiers Jeux olympiques modernes à Athènes'], [1903, 'Premier Tour de France cycliste'], [1924, 'Premiers Jeux olympiques d’hiver, à Chamonix'], [1930, 'Première Coupe du monde de football, en Uruguay'], [1960, 'Premiers Jeux paralympiques, à Rome'], [1991, 'Première Coupe du monde de football féminine'], [1998, 'La France gagne la Coupe du monde de football'], [2024, 'Jeux olympiques et paralympiques de Paris']];
  const ev = R.shuffle(EV).slice(0, 5).sort((a, b) => a[0] - b[0]), sc = y => Math.floor((y - 1) / 100) + 1, rom = n => ({19: 'XIXe', 20: 'XXe', 21: 'XXIe'}[n]), y0 = 2026;
  return {titre: 'Le sport dans l’histoire', blocks: [T_([['Date', 'Événement', 'Siècle'], ...R.shuffle(ev.slice()).map(e => [String(e[0]), e[1], ''])], {widths: [.15, .65, .2]})],
    qs: [Q_(`Complète la colonne « Siècle ».`, ev.map(e => `${e[0]} : ${rom(sc(e[0]))} siècle`).join(' ; ') + '.', 1), Q_(`Range les événements du plus ancien au plus récent.`, ev.map(e => e[0]).join(', ') + '.', 1),
      Q_(`Combien d’années séparent le premier et le dernier événement ?`, `${ev[4][0]} − ${ev[0][0]} = ${ev[4][0] - ev[0][0]} ans.`, 1), Q_(`Trace une frise de 1880 à 2040 (1 cm = 10 ans) et places-y les événements.`, `${ev.map(e => `${e[0]} à ${fd((e[0] - 1880) / 10, 1)} cm`).join(' ; ')} du début de la frise.`, 4)]};
}},
{id:'hi-olymp', mat:'hist', notion:'Les Jeux olympiques dans l’Antiquité', niv: ['CM1','CM2','6e'], gen(c){
  return {titre: 'Les Jeux d’Olympie', blocks: [P_(`Selon la tradition, les premiers Jeux olympiques ont lieu en 776 av. J.-C. à Olympie, un sanctuaire grec consacré à Zeus. Ils se déroulent tous les quatre ans. Pendant les Jeux, une trêve sacrée permet aux athlètes et aux spectateurs de voyager en sécurité. Seuls les hommes grecs libres peuvent concourir : course à pied, lutte, pugilat, pentathlon, courses de chars. Le vainqueur reçoit une couronne d’olivier. Les Jeux antiques disparaissent à la fin du IVe siècle après J.-C.`)],
    qs: [Q_(`Où et en quelle année ont eu lieu les premiers Jeux, selon la tradition ?`, `À Olympie, en 776 av. J.-C.`, 1), Q_(`En l’honneur de quel dieu les Jeux étaient-ils organisés ?`, `Zeus.`, 1), Q_(`Qui pouvait participer ? Qui était exclu ?`, `Les hommes grecs libres. Les femmes, les esclaves et les étrangers étaient exclus des épreuves.`, 2), Q_(`À quoi servait la trêve sacrée ?`, `À permettre aux athlètes et aux spectateurs de voyager et de venir aux Jeux en sécurité.`, 2), Q_(`Combien d’années séparent les premiers Jeux antiques (776 av. J.-C.) des premiers Jeux modernes (1896) ?`, `776 + 1896 − 1 = 2671 ans (il n’y a pas d’année zéro).`, 1)]};
}},
{id:'hi-xx', mat:'hist', notion:'Le sport, miroir du XXe siècle', niv: ['4e','3e'], gen(c){
  return {titre: 'Sport et histoire au XXe siècle', blocks: [T_([['Date', 'Événement'], ['1936', 'Jeux olympiques de Berlin, utilisés par le régime nazi pour sa propagande ; l’athlète afro-américain Jesse Owens y remporte quatre médailles d’or.'], ['1936', 'En France, le Front populaire crée les congés payés ; Léo Lagrange développe le sport et les loisirs pour tous.'], ['1968', 'Jeux de Mexico : les sprinteurs Tommie Smith et John Carlos lèvent le poing sur le podium contre la ségrégation raciale aux États-Unis.'], ['1980 et 1984', 'Boycotts des Jeux de Moscou (par les États-Unis et leurs alliés) puis de Los Angeles (par l’URSS et ses alliés).']], {widths: [.18, .82]})],
    qs: [Q_(`Pourquoi peut-on dire que les Jeux de Berlin ont servi la propagande ?`, `Le régime nazi voulait montrer sa puissance et sa prétendue supériorité ; la victoire de Jesse Owens contredit son idéologie raciste.`, 3), Q_(`Quel lien fais-tu entre le geste de 1968 et la société américaine de l’époque ?`, `C’est une protestation contre la ségrégation et pour les droits civiques des Afro-Américains.`, 2), Q_(`Dans quel contexte international les boycotts de 1980 et 1984 s’inscrivent-ils ?`, `La guerre froide : l’affrontement entre le bloc de l’Ouest (États-Unis) et le bloc de l’Est (URSS).`, 2), Q_(`Montre, avec deux exemples, que le sport n’est pas seulement un jeu.`, `Il peut servir la propagande (1936), porter des revendications politiques (1968), refléter les tensions internationales (1980-1984) ou des progrès sociaux (congés payés).`, 3)]};
}},
/* ===== Anglais ===== */
{id:'en-vocab', mat:'ang', notion:'Sport vocabulary', niv: [...C2, 'CM1', 'CM2', '6e'], gen(c){
  const R = c.R, V = R.shuffle([['run','courir'],['jump','sauter'],['swim','nager'],['throw','lancer'],['kick','taper du pied'],['ball','ballon'],['team','équipe'],['win','gagner'],['walk','marcher'],['dance','danser']]).slice(0, NIVEAUX.indexOf(c.niv) <= 1 ? 5 : 8);
  const half = V.map((x, i) => i % 2 ? [x[0], ''] : ['', x[1]]);
  return {titre: 'Sport words', blocks: [P_(`Complete the table. / Complète le tableau.`), T_([['English', 'Français'], ...half], {widths: [.5, .5]})],
    qs: [Q_(`Complete the table.`, V.map(x => `${x[0]} = ${x[1]}`).join(' ; ') + '.', 1), Q_(`Draw your favourite sport and write its name in English.`, `Free answer (e.g. football, basketball, swimming, tennis, cycling).`, 3)]};
}},
{id:'en-nums', mat:'ang', notion:'Numbers and colours', niv: C2, gen(c){
  const R = c.R, NB = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'], ns = R.shuffle([...Array(13).keys()].slice(1)).slice(0, 4), COL = R.shuffle([['red','rouge'],['blue','bleu'],['green','vert'],['yellow','jaune'],['orange','orange'],['purple','violet']]).slice(0, 3);
  return {titre: 'Count and colour', blocks: [],
    qs: [Q_(`Write the numbers in digits: ${ns.map(n => NB[n]).join(', ')}.`, ns.map(n => `${NB[n]} = ${n}`).join(' ; ') + '.', 1), Q_(`The teams wear these colours: ${COL.map(x => x[0]).join(', ')}. Colour three T-shirts.`, COL.map(x => `${x[0]} = ${x[1]}`).join(' ; ') + '.', 3), Q_(`Count from one to ten in English, out loud, while jumping!`, `one, two, three, four, five, six, seven, eight, nine, ten.`, 1)]};
}},
{id:'en-can', mat:'ang', notion:'Can / likes : présent simple', niv: ['CM1','CM2','6e','5e'], gen(c){
  const R = c.R, ns = R.names(4), act = R.shuffle(['swim','run fast','ride a bike','play football','dance','climb']), it = ns.map((n, i) => [n, act[i], R.f() < .5]);
  return {titre: 'What can they do?', blocks: [T_([['Name', 'Activity', '✓ / ✗'], ...it.map(x => [x[0], x[1], x[2] ? '✓' : '✗'])], {widths: [.3, .5, .2]})],
    qs: [...it.slice(0, 3).map(x => Q_(`Write a sentence about ${x[0]} with can or can’t.`, `${x[0]} ${x[2] ? 'can' : 'can’t'} ${x[1]}.`, 1)), Q_(`Complete: ${ns[3]} like___ sport. ${ns[0]} and ${ns[1]} like___ music.`, `${ns[3]} likes sport. ${ns[0]} and ${ns[1]} like music (no -s with “they”).`, 1), Q_(`And you? What can you do? Write two sentences.`, `Free answer: I can … / I can’t …`, 2)]};
}},
{id:'en-read', mat:'ang', notion:'Reading: a step challenge', niv: C4, gen(c){
  const R = c.R, [a] = R.names(1), s = R.step(6000, 14000, 500), d = R.pick(['Monday','Tuesday','Wednesday','Thursday','Friday']);
  return {titre: 'The step challenge', blocks: [P_(`Last ${d}, our class started a step challenge. Every day, we count our steps with a pedometer. ${a} is the best walker in the class: yesterday, ${a} walked ${fi(s)} steps! Our teacher says that children should be active for at least one hour a day. We walk to school, we play in the playground and we go cycling at the weekend.`)],
    qs: [Q_(`When did the challenge start?`, `Last ${d}.`, 1), Q_(`How do the students count their steps?`, `With a pedometer.`, 1), Q_(`How many steps did ${a} walk yesterday?`, `${fi(s)} steps.`, 1), Q_(`According to the teacher, how long should children be active every day?`, `At least one hour a day.`, 1), Q_(`Find three activities mentioned in the text.`, `Walking to school, playing in the playground, cycling.`, 1)]};
}},
{id:'en-past', mat:'ang', notion:'Prétérit des verbes irréguliers', niv: ['4e','3e'], gen(c){
  const R = c.R, V = R.shuffle([['run','ran'],['swim','swam'],['win','won'],['throw','threw'],['ride','rode'],['fall','fell'],['catch','caught'],['go','went'],['take','took'],['lose','lost']]).slice(0, 6), n = R.pick(PRENOMS);
  return {titre: 'What happened yesterday?', blocks: [T_([['Base verbal', 'Prétérit'], ...V.map(v => [v[0], ''])], {widths: [.5, .5]})],
    qs: [Q_(`Complete the table.`, V.map(v => `${v[0]} → ${v[1]}`).join(' ; ') + '.', 1), Q_(`Put the verbs in the past: Yesterday, ${n} (${V[0][0]}) … and (${V[1][0]}) … .`, `Yesterday, ${n} ${V[0][1]} … and ${V[1][1]} … .`, 1), Q_(`Write three sentences about your last PE lesson using the preterite.`, `Free answer (e.g. We ran around the gym. I caught the ball.).`, 3)]};
}},
/* ===== EMC ===== */
{id:'em-regles', mat:'emc', notion:'Les règles du jeu et le respect', niv: [...C2, 'CM1', 'CM2'], gen(c){
  const R = c.R, n = R.pick(PRENOMS), S = R.shuffle([[`${n} triche pour gagner la course.`, 'Pas juste : on respecte les règles, sinon le jeu n’a plus de sens.'], [`${n} serre la main de l’équipe adverse à la fin du match.`, 'Juste : c’est respecter ses adversaires (fair-play).'], [`${n} se moque d’un camarade qui est tombé.`, 'Pas juste : on aide ou on encourage, on ne se moque pas.'], [`${n} accepte la décision de l’arbitre, même s’il n’est pas d’accord.`, 'Juste : l’arbitre fait respecter les règles pour tous.'], [`${n} refuse de jouer avec un élève nouveau.`, 'Pas juste : tout le monde a le droit de jouer.'], [`${n} encourage son équipe qui perd.`, 'Juste : c’est l’esprit d’équipe.']]).slice(0, 4);
  return {titre: 'Juste ou pas juste ?', blocks: [P_(`Pour chaque situation, écris « juste » ou « pas juste », puis explique.`)], qs: [...S.map(s2 => Q_(s2[0], s2[1], 1)), Q_(`Pourquoi a-t-on besoin de règles pour jouer ensemble ?`, `Pour que le jeu soit le même pour tous, équitable, et que chacun soit en sécurité.`, 2)]};
}},
{id:'em-fair', mat:'emc', notion:'Fair-play et coopération', niv: ['CM1','CM2','6e','5e'], gen(c){
  const R = c.R, D = R.shuffle([['Pendant un match, tu vois qu’un ballon est sorti, mais l’arbitre ne l’a pas vu. Ton équipe en profite. Que fais-tu ?', 'Le dire honnêtement, même si cela ne t’arrange pas : le fair-play passe avant la victoire.'], ['Un camarade moins rapide fait perdre ton équipe au relais. Certains le critiquent. Que fais-tu ?', 'Le défendre, rappeler que l’équipe gagne et perd ensemble, et proposer de s’entraîner ensemble.'], ['Ton adversaire se blesse alors que tu vas marquer. Que fais-tu ?', 'S’arrêter et prévenir un adulte : la santé passe avant le jeu.'], ['On te propose de mentir sur ton nombre de pas pour faire gagner ton équipe. Que réponds-tu ?', 'Refuser : tricher fausse le challenge et n’est pas juste pour les autres.']]).slice(0, 3);
  return {titre: 'Dilemmes de sportif', blocks: [], qs: [...D.map(d => Q_(d[0], d[1], 3)), Q_(`Donne ta définition du fair-play.`, `Respecter les règles, l’arbitre, ses partenaires et ses adversaires ; savoir gagner et perdre dignement.`, 2)]};
}},
{id:'em-egal', mat:'emc', notion:'Égalité et inclusion dans le sport', niv: ['CM2','6e','5e','4e','3e'], gen(c){
  return {titre: 'Le sport pour toutes et tous', blocks: [P_(`Aux premiers Jeux olympiques modernes (1896), aucune femme ne participe. Les femmes y concourent pour la première fois en 1900, à Paris. Les Jeux paralympiques, réservés aux athlètes en situation de handicap, ont lieu pour la première fois en 1960, à Rome. À Paris 2024, il y a eu autant de places pour les athlètes femmes que pour les hommes.`)],
    qs: [Q_(`En quelle année les femmes participent-elles pour la première fois aux Jeux ?`, `En 1900, à Paris.`, 1), Q_(`Qu’est-ce que les Jeux paralympiques ? Depuis quand existent-ils ?`, `Des Jeux pour les athlètes en situation de handicap, depuis 1960 (Rome).`, 1), Q_(`Quel principe de la devise républicaine ces évolutions illustrent-elles ? Explique.`, `L’égalité : chacun et chacune doit pouvoir pratiquer le sport et concourir.`, 2), Q_(`Propose deux idées pour que tous les élèves de la classe puissent participer au challenge.`, `Exemples : adapter les distances ou les règles, former des équipes mixtes et équilibrées, compter la participation et pas seulement la performance.`, 2)]};
}},
{id:'em-valeurs', mat:'emc', notion:'Valeurs de la République et valeurs olympiques', niv: ['4e','3e'], gen(c){
  return {titre: 'Des valeurs partagées', blocks: [P_(`Les valeurs olympiques sont l’excellence, l’amitié et le respect. La devise de la République française est « Liberté, Égalité, Fraternité ».`)],
    qs: [Q_(`Associe une valeur olympique à une valeur républicaine et justifie.`, `Exemples : amitié et fraternité (solidarité entre les personnes) ; respect et égalité (mêmes règles et même dignité pour tous).`, 3), Q_(`Le sport à l’école doit-il être obligatoire pour tous ? Donne un argument pour et un argument contre.`, `Pour : santé, égalité d’accès, apprentissage du vivre-ensemble. Contre : des élèves peuvent être en difficulté ou dispensés ; il faut alors adapter plutôt qu’exclure.`, 4), Q_(`Rédige trois règles pour une charte du fair-play de la classe.`, `Exemples : respecter l’arbitre ; serrer la main de l’adversaire ; encourager plutôt que critiquer.`, 3)]};
}},
/* ===== Technologie ===== */
{id:'te-mat', mat:'tech', notion:'Objets du sport et matériaux', niv: C2, gen(c){
  const R = c.R, O = R.shuffle([['le ballon', 'caoutchouc, cuir ou plastique'], ['la corde à sauter', 'plastique ou tissu tressé'], ['le cerceau', 'plastique'], ['la raquette', 'bois, métal ou carbone'], ['le maillot', 'tissu'], ['la gourde', 'métal ou plastique']]).slice(0, 4);
  return {titre: 'De quoi sont faits les objets du sport ?', blocks: [T_([['Objet', 'Matériau'], ...O.map(o => [o[0], ''])], {widths: [.45, .55]})],
    qs: [Q_(`Complète le tableau avec le matériau de chaque objet.`, O.map(o => `${o[0]} : ${o[1]}`).join(' ; ') + '.', 1), Q_(`Pourquoi un ballon doit-il être souple ?`, `Pour rebondir et ne pas faire mal quand on le reçoit.`, 1), Q_(`Quel objet de la liste sert à transporter de l’eau ?`, `La gourde.`, 1)]};
}},
{id:'te-podo', mat:'tech', notion:'Le podomètre, un objet connecté', niv: ['CM1','CM2','6e','5e','4e','3e'], gen(c){
  const lvl = NIVEAUX.indexOf(c.niv);
  return {titre: 'Comment fonctionne un podomètre ?', blocks: [P_(`Un podomètre détecte les mouvements du corps grâce à un capteur (un accéléromètre). Un petit microcontrôleur compte les pas et calcule la distance. Le résultat s’affiche sur un écran ou est envoyé au téléphone par Bluetooth. L’objet fonctionne avec une pile ou une batterie.`)],
    qs: [Q_(`Quelle est la fonction d’usage d’un podomètre ?`, `Compter les pas (et estimer la distance parcourue).`, 1), Q_(`Complète la chaîne d’information : acquérir → traiter → communiquer. Quel élément réalise chaque fonction ?`, `Acquérir : l’accéléromètre (capteur) ; traiter : le microcontrôleur ; communiquer : l’écran ou le Bluetooth.`, 2), Q_(`D’où vient l’énergie du podomètre ?`, `D’une pile ou d’une batterie (énergie électrique stockée chimiquement).`, 1), ...(lvl >= 6 ? [Q_(`Le podomètre compte parfois des pas quand on est en voiture. Explique pourquoi et propose une amélioration.`, `Les secousses sont détectées comme des pas par l’accéléromètre. Amélioration : filtrer les mouvements trop réguliers ou trop faibles, combiner avec un autre capteur (GPS, gyroscope).`, 3)] : [])]};
}},
{id:'te-algo', mat:'tech', notion:'Algorithme : programmer un compteur de pas', niv: ['CM2','6e','5e','4e','3e'], gen(c){
  const R = c.R, obj = R.pick([5000, 8000, 10000]), steps = [R.step(1500, 4000, 500), R.step(1500, 4000, 500), R.step(1000, 3000, 500)], tot = steps.reduce((a, b) => a + b, 0);
  return {titre: 'Le programme du compteur', blocks: [P_(`Voici l’algorithme d’un compteur de pas :`), P_(`Au démarrage : pas ← 0 ; objectif ← ${fi(obj)}. Quand un pas est détecté : pas ← pas + 1. Si pas ≥ objectif alors afficher « Bravo ! » sinon afficher le nombre de pas restants (objectif − pas).`)],
    qs: [Q_(`Quelles sont les variables de ce programme ?`, `« pas » et « objectif ».`, 1), Q_(`Le matin, ${fi(steps[0])} pas sont détectés ; à midi, ${fi(steps[1])} de plus ; le soir, ${fi(steps[2])} de plus. Que vaut la variable « pas » le soir ?`, `${steps.map(fi).join(' + ')} = ${fi(tot)}.`, 1), Q_(`Qu’affiche le compteur le soir ?`, tot >= obj ? `« Bravo ! » car ${fi(tot)} ≥ ${fi(obj)}.` : `Le nombre de pas restants : ${fi(obj)} − ${fi(tot)} = ${fi(obj - tot)}.`, 1), Q_(`Écris l’algorithme avec des blocs (type Scratch) ou en pseudo-code, en ajoutant une remise à zéro chaque jour à minuit.`, `Exemple : quand il est minuit → mettre pas à 0. (La structure « si … alors … sinon » est conservée.)`, 4)]};
}},
{id:'te-velo', mat:'tech', notion:'Le vélo : transmettre le mouvement', niv: ['CM2','6e','5e','4e','3e'], gen(c){
  const R = c.R, [p, g] = R.pick([[44, 11], [48, 12], [36, 12], [40, 20], [32, 16], [42, 14], [50, 25]]), r = p / g, roue = R.pick([2, 2.1]), tours = R.int(30, 60);
  return {titre: 'Plateau, chaîne et pignon', blocks: [P_(`Sur un vélo, le pédalier fait tourner le plateau (${p} dents). La chaîne transmet le mouvement au pignon de la roue arrière (${g} dents). Une roue fait environ ${fd(roue)} m de circonférence.`)],
    qs: [Q_(`Quel élément transmet le mouvement du plateau au pignon ?`, `La chaîne.`, 1), Q_(`Combien de tours fait la roue arrière quand on fait un tour de pédalier ?`, `${p} ÷ ${g} = ${fd(r)} tours.`, 1), Q_(`Quelle distance parcourt-on en ${tours} tours de pédalier ?`, `${tours} × ${fd(r)} × ${fd(roue)} = ${fd(tours * r * roue, 1)} m.`, 2), Q_(`Pour monter une côte, vaut-il mieux un petit ou un grand pignon ? Pourquoi ?`, `Un grand pignon : la roue tourne moins vite à chaque tour de pédale, l’effort est plus facile (mais on avance moins).`, 2)]};
}},
/* ===== Arts plastiques ===== */
{id:'ar-mouv', mat:'arts', notion:'Représenter le mouvement', niv: [...C2, ...C3, ...C4], gen(c){
  const lvl = NIVEAUX.indexOf(c.niv), sujet = lvl <= 2 ? 'Dessine un enfant qui court, puis le même enfant qui saute. Montre le mouvement avec des traits de vitesse.' : lvl <= 5 ? 'Découpe ou dessine 5 silhouettes d’un même sportif à différents moments de son geste (comme une bande dessinée sans cases), de gauche à droite.' : 'À la manière de la chronophotographie (Étienne-Jules Marey, Eadweard Muybridge, fin du XIXe siècle), représente la décomposition d’un geste sportif en une seule image.';
  return {titre: 'Le corps en mouvement', blocks: [P_(sujet)],
    qs: [Q_(`Réalise ta production sur une feuille à part.`, lvl <= 2 ? `Critères : le personnage est en action, les traits de vitesse sont visibles.` : lvl <= 5 ? `Critères : 5 étapes du geste, ordre logique, même personnage reconnaissable.` : `Critères : superposition ou succession des positions, lisibilité du geste, choix plastiques (transparence, couleur, répétition).`, 1),
      Q_(`Quel geste as-tu choisi ? Quels moyens as-tu utilisés pour montrer le mouvement ?`, `Réponse personnelle : traits, répétition, flou, superposition, orientation des lignes…`, 3)]};
}},
{id:'ar-affiche', mat:'arts', notion:'Créer l’affiche du challenge', niv: ['CE2','CM1','CM2','6e','5e','4e','3e'], gen(c){
  const R = c.R, [a, b] = R.pick([['bleu', 'orange'], ['rouge', 'vert'], ['jaune', 'violet']]);
  return {titre: 'L’affiche du challenge', blocks: [P_(`Crée l’affiche qui annonce le challenge de pas de l’école. Contraintes : un titre lisible de loin, une image forte, et deux couleurs complémentaires : ${a} et ${b}.`)],
    qs: [Q_(`Quelles sont les trois couleurs primaires ?`, `Le rouge (magenta), le bleu (cyan) et le jaune.`, 1), Q_(`Pourquoi le ${a} et le ${b} sont-ils dits complémentaires ?`, `Ils sont opposés sur le cercle chromatique ; placés côte à côte, ils se renforcent et créent un contraste fort.`, 2), Q_(`Réalise ton affiche, puis explique un choix (place du titre, taille de l’image, couleurs).`, `Critères : titre lisible, image qui attire l’œil, contraste des couleurs complémentaires, message compréhensible.`, 2)]};
}},
{id:'ar-oeuvre', mat:'arts', notion:'Regarder une œuvre sur le sport', niv: ['CM1','CM2','6e','5e','4e','3e'], gen(c){
  const R = c.R, O = R.pick([['Henri Rousseau', 'Les Joueurs de football', '1908'], ['Robert Delaunay', 'L’Équipe de Cardiff', '1912-1913'], ['Nicolas de Staël', 'Le Parc des Princes', '1952']]);
  return {titre: `${O[1]}, ${O[0]}`, blocks: [P_(`Recherche l’œuvre « ${O[1]} » de ${O[0]} (${O[2]}) dans un livre d’art ou sur un site de musée, et observe-la attentivement.`), T_([['Artiste', 'Titre', 'Date', 'Technique'], [O[0], O[1], O[2], '']], {widths: [.25, .35, .18, .22]})],
    qs: [Q_(`Quelle technique l’artiste a-t-il utilisée ?`, `Peinture à l’huile sur toile.`, 1), Q_(`Décris ce que tu vois : personnages, couleurs, formes.`, `Réponse personnelle à partir de l’observation.`, 3), Q_(`Comment l’artiste donne-t-il l’impression du mouvement ou de l’énergie ?`, `Réponse personnelle : lignes, contrastes de couleurs, formes simplifiées, cadrage, répétition…`, 3), Q_(`Quel titre aurais-tu donné à cette œuvre ? Pourquoi ?`, `Réponse personnelle.`, 1)]};
}},
/* ===== Éducation musicale ===== */
{id:'mu-puls', mat:'mus', notion:'Pulsation et rythme', niv: [...C2, 'CM1', 'CM2'], gen(c){
  const R = c.R, m = R.pick([2, 3, 4]), n = R.int(3, 6);
  return {titre: 'Marcher en rythme', blocks: [P_(`La pulsation, c’est le battement régulier de la musique, comme les pas quand on marche. Une mesure à ${m} temps compte « ${Array.from({length: m}, (_, i) => i + 1).join(', ')} ».`)],
    qs: [Q_(`Marche sur une musique en posant un pied sur chaque temps. Frappe dans tes mains sur le temps 1.`, `Activité pratique : le temps 1 est plus marqué.`, 1), Q_(`Combien de temps y a-t-il dans ${n} mesures à ${m} temps ?`, `${n} × ${m} = ${n * m} temps.`, 1), Q_(`Une musique lente donne-t-elle envie de marcher ou de courir ? Et une musique rapide ?`, `Lente : marcher ; rapide : courir.`, 1)]};
}},
{id:'mu-tempo', mat:'mus', notion:'Le tempo (BPM) et l’effort', niv: ['CM1','CM2','6e','5e','4e','3e'], gen(c){
  const R = c.R, bpm = R.pick([60, 90, 120, 150, 180]), s = R.pick([30, 20, 15]);
  return {titre: 'Courir en musique', blocks: [P_(`Le tempo se mesure en battements par minute (BPM). En italien, on dit lento (lent), moderato (modéré), allegro (rapide), presto (très rapide). Un coureur qui pose un pied sur chaque battement d’une musique à 180 BPM fait 180 pas par minute.`)],
    qs: [Q_(`Combien de battements entend-on en ${s} secondes sur une musique à ${bpm} BPM ?`, `${bpm} ÷ 60 × ${s} = ${bpm / 60 * s} battements.`, 1), Q_(`Combien de pas fait en 5 minutes un coureur qui suit une musique à ${bpm} BPM (un pas par battement) ?`, `${bpm} × 5 = ${fi(bpm * 5)} pas.`, 1), Q_(`Classe ces mots du plus lent au plus rapide : allegro, lento, presto, moderato.`, `lento, moderato, allegro, presto.`, 1), Q_(`Quelle musique choisirais-tu pour l’échauffement ? Pour le retour au calme ? Justifie avec le mot « tempo ».`, `Échauffement : tempo modéré qui augmente ; retour au calme : tempo lent. (Réponse argumentée.)`, 2)]};
}},
{id:'mu-hymne', mat:'mus', notion:'Hymnes et musique dans le sport', niv: ['6e','5e','4e','3e'], gen(c){
  return {titre: 'Quand le sport se met en musique', blocks: [P_(`Lors des grandes compétitions, on joue l’hymne national du vainqueur. En France, c’est La Marseillaise, composée par Rouget de Lisle en 1792. L’hymne olympique a été composé par Spyridon Samaras pour les Jeux de 1896. L’hymne européen reprend l’« Ode à la joie » de la 9e symphonie de Beethoven.`)],
    qs: [Q_(`Qui a composé La Marseillaise et en quelle année ?`, `Rouget de Lisle, en 1792.`, 1), Q_(`Pour quels Jeux l’hymne olympique a-t-il été composé ?`, `Pour les premiers Jeux olympiques modernes, à Athènes, en 1896.`, 1), Q_(`D’où vient la mélodie de l’hymne européen ?`, `De l’« Ode à la joie », dans la 9e symphonie de Beethoven.`, 1), Q_(`Écoute un hymne et décris-le : tempo, nuances, instruments, caractère. Pourquoi joue-t-on un hymne lors d’une remise de médailles ?`, `Réponse personnelle pour l’écoute. Un hymne représente le pays : il honore l’athlète et rassemble le public.`, 3)]};
}}
);
const exoById = id => EXOS.find(e => e.id === id);
/* Niveaux autorisés pour une notion, d'après les réglages « Programmes » */
const exoNiv = e => { const o = state.prog && state.prog.niv && state.prog.niv[e.id]; return Array.isArray(o) ? o : e.niv; };
const exosFor = (mat, niv) => EXOS.filter(e => e.mat === mat && exoNiv(e).includes(niv));
function generateSheet(mat, o){
  const list = exosFor(mat, o.niv).filter(e => o.notions.includes(e.id)), out = [];
  if (!list.length) return null;
  for (let i = 0; i < o.n; i++){
    const e = list[i % list.length], R = rng((o.seed + i * 7919) >>> 0), c = makeCtx(R, o);
    try { const x = e.gen(c); out.push(Object.assign({notion: e.notion, id: e.id}, x)); } catch(err){ out.push({notion: e.notion, id: e.id, titre: e.notion, blocks: [P_('Exercice indisponible pour ces réglages.')], qs: []}); }
  }
  return out;
}

/* ---------- Générateur de séances : banque d'activités ---------- */
const FAMILLES = {
  co: {nom: 'Sports collectifs', sports: {foot: 'Football', basket: 'Basket-ball', hand: 'Handball', volley: 'Volley-ball', rugby: 'Rugby sans contact (flag)'}},
  at: {nom: 'Athlétisme', sports: {vitesse: 'Course de vitesse', endurance: 'Course d’endurance', relais: 'Relais', sauts: 'Sauts', lancers: 'Lancers'}},
  ra: {nom: 'Sports de raquette', sports: {badminton: 'Badminton', tt: 'Tennis de table'}},
  gy: {nom: 'Gymnastique et acrosport', sports: {gym: 'Gymnastique au sol', acro: 'Acrosport'}},
  op: {nom: 'Jeux d’opposition', sports: {lutte: 'Lutte et jeux d’opposition'}},
  or: {nom: 'Orientation', sports: {orient: 'Course d’orientation'}},
  jt: {nom: 'Jeux collectifs et traditionnels', sports: {poursuite: 'Jeux de poursuite', ballon: 'Jeux de ballon'}}
};
const MATERIEL = {plots: 'Plots / coupelles', chasubles: 'Chasubles', bfoot: 'Ballons de football', bbasket: 'Ballons de basket', bhand: 'Ballons de handball', bvolley: 'Ballons de volley', brugby: 'Ballons de rugby', bmousse: 'Balles en mousse', cerceaux: 'Cerceaux', cordes: 'Cordes à sauter', haies: 'Haies basses ou lattes', chrono: 'Chronomètre', temoins: 'Témoins de relais', vortex: 'Vortex, balles ou anneaux de lancer', buts: 'Petits buts ou cages', paniers: 'Paniers de basket', filet: 'Filet ou corde tendue', bad: 'Raquettes et volants de badminton', tt: 'Tables, raquettes et balles de tennis de table', tapis: 'Tapis de gymnastique', balises: 'Balises et cartes du terrain', flags: 'Ceintures et flags (ou foulards)'};
const BALL = {foot: 'bfoot', basket: 'bbasket', hand: 'bhand', volley: 'bvolley', rugby: 'brugby', ballon: 'bmousse'};
const OBJECTIFS = {dec: 'Découvrir l’activité', tech: 'Progresser techniquement', jeu: 'Jouer et coopérer', cond: 'Développer la condition physique'};
/* ph : echauf | appr | jeu | calme ; fam '*' = toutes ; lieu : int | ext | * ; grp = taille d'une équipe ou d'un groupe */
const ACTIVITES = [
/* — Échauffements généraux — */
{id:'e-trot', n:'Footing et réveil articulaire', ph:'echauf', fam:'*', age:[6,99], eff:[1,60], mat:[], lieu:'*', d:[5,8], obj:['dec','tech','jeu','cond'],
 org:'Les participants courent librement dans l’espace délimité.', der:'2 à 3 minutes de course lente, puis, en marchant : rotations des chevilles, genoux, hanches, épaules et poignets (10 fois dans chaque sens). Reprendre la course avec montées de genoux et talons-fesses sur quelques mètres.', cons:['Courir sans se toucher, en regardant devant soi','Aller progressivement plus vite'], reus:['Tout le monde respire sans être essoufflé à la fin'], plus:'Ajouter des changements de direction au signal.', moins:'Remplacer la course par de la marche rapide.'},
{id:'e-miroir', n:'Le miroir en déplacement', ph:'echauf', fam:'*', age:[6,99], eff:[2,60], mat:[], lieu:'*', d:[4,6], obj:['dec','jeu'], grp:2,
 org:'Par deux, face à face ou l’un derrière l’autre.', der:'Le meneur se déplace (pas chassés, petits sauts, course arrière, accroupi…) ; le suiveur reproduit ses mouvements comme dans un miroir. On inverse les rôles toutes les 45 secondes.', cons:['Le meneur choisit des mouvements que le partenaire peut suivre','Rester à environ 2 m l’un de l’autre'], reus:['Le suiveur reste synchronisé'], plus:'Accélérer le rythme ou ajouter des ballons.', moins:'Rester sur place, mouvements lents.'},
{id:'e-gammes', n:'Gammes athlétiques', ph:'echauf', fam:['at','co','jt','or'], age:[8,99], eff:[1,40], mat:['plots'], lieu:'*', d:[6,10], obj:['tech','cond'],
 org:'Couloirs de 15 à 20 m matérialisés par des plots, en colonnes de 4 à 6.', der:'Aller en exercice, retour en marchant : montées de genoux, talons-fesses, pas chassés de chaque côté, jambes tendues, foulées bondissantes, puis une accélération progressive.', cons:['Rester gainé, le regard devant','Appuis dynamiques sur l’avant du pied'], reus:['Les mouvements sont amples et réguliers'], plus:'Enchaîner deux gammes sur le même aller.', moins:'Réduire la distance à 10 m.'},
{id:'e-loup', n:'Loup glacé', ph:'echauf', fam:'*', age:[6,14], eff:[8,40], mat:['chasubles'], lieu:'*', d:[5,8], obj:['jeu','cond','dec'],
 org:'Espace délimité. 2 à 4 loups avec une chasuble.', der:'Les loups touchent les autres joueurs, qui s’immobilisent bras écartés. Un joueur libre délivre un joueur glacé en passant sous son bras. Changer de loups toutes les 90 secondes.', cons:['Toucher sans pousser','Rester dans l’espace de jeu'], reus:['Les loups glacent tout le monde en moins de 90 s, ou les joueurs résistent jusqu’au bout'], plus:'Plus de loups ou espace plus grand.', moins:'Moins de loups ; deux joueurs libres pour délivrer.'},
{id:'e-passes', n:'Passes en mouvement', ph:'echauf', fam:['co','jt'], age:[7,99], eff:[4,40], mat:['BALL'], lieu:'*', d:[5,8], obj:['tech','dec','jeu'], grp:4,
 org:'Groupes de 3 ou 4, un ballon par groupe, dans un espace libre.', der:'Les joueurs se déplacent en marchant puis en trottinant et se passent le ballon. Après chaque passe, le passeur change de place. Au signal, changer de type de passe.', cons:['Appeler le partenaire avant de passer','Se déplacer après la passe'], reus:['10 passes de suite sans faire tomber le ballon'], plus:'Interdire de rendre la balle à celui qui vient de passer.', moins:'Passes à l’arrêt, groupes de 2.'},
{id:'e-corde', n:'Circuit cardio', ph:'echauf', fam:'*', age:[8,99], eff:[1,40], mat:['cerceaux'], lieu:'*', d:[6,10], obj:['cond'],
 org:'4 ateliers disposés en carré, petits groupes répartis sur les ateliers.', der:'30 secondes d’effort par atelier, 30 secondes de récupération en marchant vers l’atelier suivant : sauts dans les cerceaux, montées de genoux sur place, jumping jacks, gainage sur les avant-bras. 2 tours.', cons:['Garder un rythme régulier','S’arrêter en cas de douleur'], reus:['Réaliser les 2 tours sans s’arrêter'], plus:'40 s d’effort, 20 s de récupération.', moins:'20 s d’effort, un seul tour.'},
/* — Retours au calme — */
{id:'c-etir', n:'Étirements doux et respiration', ph:'calme', fam:'*', age:[6,99], eff:[1,60], mat:[], lieu:'*', d:[4,8], obj:['dec','tech','jeu','cond'],
 org:'En cercle, l’encadrant au centre.', der:'Marcher 1 minute en ralentissant, puis étirements doux tenus 15 à 20 secondes : mollets, cuisses, épaules, dos. Finir par 5 grandes respirations, bras qui montent à l’inspiration.', cons:['Ne jamais forcer, l’étirement ne doit pas faire mal','Respirer calmement'], reus:['Le calme revient, la respiration ralentit'], plus:'Un élève mène les étirements.', moins:'Seulement marche et respiration.'},
{id:'c-bilan', n:'Marche et bilan de séance', ph:'calme', fam:'*', age:[8,99], eff:[1,60], mat:[], lieu:'*', d:[4,6], obj:['dec','tech','jeu','cond'],
 org:'Tous ensemble, en marchant puis assis en cercle.', der:'2 minutes de marche lente pour récupérer, puis bilan collectif : qu’avons-nous appris ? Qu’est-ce qui a été difficile ? Chacun donne un mot sur la séance.', cons:['Écouter celui qui parle','Donner un exemple précis'], reus:['Chacun peut citer un point appris'], plus:'Chaque groupe propose une règle pour la prochaine séance.', moins:'Lever le pouce (en haut, au milieu, en bas) pour dire comment s’est passée la séance.'},
{id:'c-statues', n:'Le jeu des statues silencieuses', ph:'calme', fam:'*', age:[6,11], eff:[4,40], mat:[], lieu:'*', d:[4,6], obj:['jeu','dec'],
 org:'Tous dispersés dans l’espace.', der:'Les enfants marchent lentement. Au signal, ils s’immobilisent dans une position d’équilibre et restent silencieux 10 secondes. L’encadrant cherche qui bouge. On termine allongés, yeux fermés, 1 minute.', cons:['Marcher lentement, sans bruit','Garder la position sans parler'], reus:['Le groupe reste immobile et silencieux'], plus:'Positions sur un pied.', moins:'Positions à deux pieds, 5 secondes.'},
{id:'c-relax', n:'Relaxation allongée', ph:'calme', fam:'*', age:[6,99], eff:[1,40], mat:['tapis'], lieu:'int', d:[4,8], obj:['dec','tech','jeu','cond'],
 org:'Allongés sur les tapis, dans une salle calme.', der:'Yeux fermés, l’encadrant guide la respiration (inspirer en gonflant le ventre, souffler longuement), puis la détente de chaque partie du corps, des pieds jusqu’à la tête. Se relever lentement en passant sur le côté.', cons:['Rester silencieux','Respirer lentement par le nez'], reus:['Le corps est détendu, la respiration lente'], plus:'Ajouter une contraction-relâchement de chaque muscle.', moins:'Version assise, 2 minutes.'},
/* — Athlétisme — */
{id:'a-reac', n:'Départs en réaction', ph:'appr', fam:['at'], sp:['vitesse','relais'], age:[7,99], eff:[2,40], mat:['plots'], lieu:'*', d:[10,15], obj:['tech','dec','cond'], grp:4,
 org:'Couloirs de 20 m, vagues de 4 coureurs, ligne de départ et ligne d’arrivée marquées.', der:'Départs depuis des positions variées (assis, allongé, dos à la course, à genoux) au signal sonore ou visuel. Sprint jusqu’à la ligne d’arrivée. Retour en marchant.', cons:['Réagir au signal, pas avant','Courir droit dans son couloir, sur l’avant du pied'], reus:['Partir dans la seconde qui suit le signal','Ne pas ralentir avant la ligne'], plus:'Départ en position de « starting-block » (pieds décalés, mains au sol).', moins:'Départ debout uniquement, distance de 15 m.'},
{id:'a-navette', n:'Relais navette', ph:'jeu', fam:['at','jt'], sp:['vitesse','relais','poursuite'], age:[6,99], eff:[8,40], mat:['plots'], lieu:'*', d:[10,15], obj:['jeu','cond','dec'], grp:5,
 org:'Équipes de 4 à 6 en colonne derrière un plot, un plot de retournement à 15–20 m.', der:'Chaque coureur fait l’aller-retour et tape la main du suivant. La première équipe dont tous les coureurs ont couru gagne. 3 à 4 manches avec des déplacements différents (course, pas chassés, course arrière).', cons:['Partir seulement après avoir touché la main','Contourner le plot'], reus:['Aucun faux départ dans l’équipe'], plus:'Transmettre un objet (témoin) au lieu de la main.', moins:'Distance plus courte, marche rapide.'},
{id:'a-temoin', n:'Transmission du témoin', ph:'appr', fam:['at'], sp:['relais','vitesse'], age:[9,99], eff:[4,40], mat:['temoins','plots'], lieu:'ext', d:[12,18], obj:['tech'], grp:4,
 org:'Binômes dans un couloir : une zone de transmission de 10 m marquée par deux plots.', der:'Le donneur arrive en courant, crie « hop ». Le receveur, déjà lancé, tend la main en arrière, paume vers le haut. Transmission dans la zone, sans s’arrêter. Changer les rôles.', cons:['Le receveur part quand le donneur passe la marque','Ne pas se retourner pour recevoir'], reus:['Le témoin est transmis dans la zone, en courant'], plus:'Relais 4 × 50 m chronométré.', moins:'Transmission en trottinant.'},
{id:'a-allure', n:'Courir à allure régulière (contrat de temps)', ph:'appr', fam:['at'], sp:['endurance'], age:[8,99], eff:[2,40], mat:['plots','chrono'], lieu:'*', d:[12,20], obj:['cond','tech'], grp:2,
 org:'Boucle de 100 à 200 m balisée tous les 25 m par un plot. Coureurs par deux : un court, l’autre observe.', der:'Chaque coureur annonce le nombre de plots qu’il pense atteindre en 3 minutes. Au signal, il court à allure régulière ; l’observateur compte les plots. On compare au contrat, puis on inverse les rôles. 2 ou 3 séries avec 2 minutes de récupération.', cons:['Garder la même vitesse du début à la fin','Pouvoir parler en courant'], reus:['Atteindre son contrat à un plot près'], plus:'Courses de 5 à 6 minutes.', moins:'Courses de 2 minutes, boucle plus courte.'},
{id:'a-tours', n:'Le défi des tours en duo', ph:'jeu', fam:['at'], sp:['endurance'], age:[8,99], eff:[4,40], mat:['plots','chrono'], lieu:'*', d:[10,15], obj:['cond','jeu'], grp:2,
 org:'Boucle balisée de 150 à 300 m, coureurs en duo.', der:'Pendant 10 minutes, les deux coureurs se relaient : l’un court un tour pendant que l’autre récupère en marchant. Chaque duo compte ses tours. Classement des duos.', cons:['Choisir une allure qu’on peut tenir','Encourager son partenaire'], reus:['Faire au moins autant de tours que l’objectif fixé'], plus:'Courir à deux en même temps, côte à côte.', moins:'Durée de 6 minutes.'},
{id:'a-haies', n:'Rythme sur lattes ou haies basses', ph:'appr', fam:['at'], sp:['vitesse','sauts'], age:[7,99], eff:[2,40], mat:['haies','plots'], lieu:'*', d:[12,18], obj:['tech'], grp:5,
 org:'3 ou 4 couloirs de 4 à 5 obstacles bas espacés régulièrement (environ 5 à 6 m), colonnes de 4 à 6.', der:'Franchir les obstacles en courant, sans s’arrêter, en gardant le même nombre d’appuis entre chaque obstacle. Choisir le couloir dont l’espacement convient le mieux.', cons:['Ne pas sauter haut mais vers l’avant','Garder la même jambe d’attaque si possible'], reus:['Franchir sans toucher et sans piétiner'], plus:'Obstacles plus hauts ou plus espacés, chronométrer.', moins:'Lattes au sol uniquement.'},
{id:'a-cerceaux', n:'Sauts dans les cerceaux (multibonds)', ph:'appr', fam:['at'], sp:['sauts'], age:[6,99], eff:[2,40], mat:['cerceaux','plots'], lieu:'*', d:[10,15], obj:['tech','dec'], grp:5,
 org:'3 ou 4 lignes de 5 cerceaux, colonnes de 4 à 6.', der:'Enchaîner des sauts dans les cerceaux : pieds joints, à cloche-pied, en alternant les pieds. Ensuite, écarter un peu les cerceaux pour allonger les bonds et finir par un saut dans une zone de réception.', cons:['Sauter sur l’avant du pied, bras qui accompagnent','Se réceptionner pieds joints, genoux fléchis'], reus:['Enchaîner sans s’arrêter ni toucher les cerceaux'], plus:'Mesurer la longueur du dernier bond.', moins:'Cerceaux rapprochés, sauts pieds joints.'},
{id:'a-lancer', n:'Lancer loin avec élan', ph:'appr', fam:['at'], sp:['lancers'], age:[7,99], eff:[2,40], mat:['vortex','plots'], lieu:'*', d:[12,18], obj:['tech','dec'], grp:4,
 org:'Zone de lancer avec une ligne d’élan et des plots tous les 5 m. Les ramasseurs attendent le signal pour aller chercher les engins.', der:'Lancer d’abord à l’arrêt, bras armé en arrière, puis avec 3 pas d’élan. Chacun repère son plot d’arrivée et essaie de le dépasser.', cons:['Lancer vers le haut et l’avant','Ne ramasser qu’au signal de l’encadrant'], reus:['Dépasser son meilleur plot avec élan'], plus:'5 pas d’élan, concours de la meilleure moyenne.', moins:'Balles légères, lancer à deux mains.', secu:'Personne dans la zone de lancer : on lance et on ramasse tous ensemble au signal.'},
{id:'a-3030', n:'Course fractionnée 30-30', ph:'appr', fam:['at'], sp:['endurance'], age:[9,99], eff:[2,40], mat:['plots','chrono'], lieu:'*', d:[12,18], obj:['cond','tech'], grp:2,
 org:'Ligne droite ou boucle balisée tous les 10 m, coureurs par deux (un court, un observe).', der:'Alterner 30 secondes de course rapide et 30 secondes de marche ou de trot lent, 6 à 8 fois. L’observateur note le plot atteint à chaque fraction ; le coureur essaie d’atteindre le même plot à chaque fois.', cons:['Courir vite mais pouvoir tenir toutes les fractions','Récupérer en marchant, sans s’arrêter'], reus:['Atteindre le même plot à chaque fraction, à un plot près'], plus:'Passer à 45 s / 15 s.', moins:'20 s de course, 40 s de récupération.'},
{id:'a-cibles', n:'Lancer de précision dans les cibles', ph:'appr', fam:['at'], sp:['lancers'], age:[6,99], eff:[2,40], mat:['vortex','cerceaux','plots'], lieu:'*', d:[10,15], obj:['tech','dec','jeu'], grp:4,
 org:'Cerceaux posés au sol à 5, 8 et 12 m d’une ligne de lancer, groupes de 3 ou 4 par couloir.', der:'Chaque lanceur dispose de 3 lancers pour atteindre les cerceaux (1, 2 ou 3 points selon la distance). On ramasse tous ensemble au signal, puis on change de lanceur.', cons:['Viser en tendant le bras vers la cible','Ramasser seulement au signal'], reus:['Toucher au moins 2 cibles sur 3'], plus:'Lancer de la main faible ou depuis plus loin.', moins:'Cibles plus proches et plus grandes.', secu:'Personne dans la zone de lancer : on lance et on ramasse tous ensemble au signal.'},
{id:'a-concours', n:'Concours de lancer par équipes', ph:'jeu', fam:['at'], sp:['lancers'], age:[7,99], eff:[6,40], mat:['vortex','plots'], lieu:'*', d:[10,15], obj:['jeu','tech'], grp:5,
 org:'Zones de points marquées par des plots (5, 10, 15, 20 m = 1, 2, 3, 4 points).', der:'Chaque équipe lance à tour de rôle. Les points de tous les lancers de l’équipe s’additionnent. 3 manches.', cons:['Attendre son tour derrière la ligne','Ramasser seulement au signal'], reus:['Chaque lancer marque au moins 1 point'], plus:'Ajouter une zone bonus à atteindre avec précision.', moins:'Zones plus proches.', secu:'Personne dans la zone de lancer : on lance et on ramasse tous ensemble au signal.'},
{id:'a-ateliers', n:'Le relais des 4 ateliers', ph:'jeu', fam:['at'], age:[7,99], eff:[8,40], mat:['plots','cerceaux'], lieu:'*', d:[12,18], obj:['jeu','cond'], grp:4,
 org:'4 ateliers (sprint, sauts dans les cerceaux, slalom entre plots, course arrière), équipes de 4.', der:'Chaque membre de l’équipe passe par un atelier puis touche la main du suivant. Les équipes changent d’ordre à chaque manche.', cons:['Respecter le parcours','Encourager son équipe'], reus:['Aucune faute sur le parcours'], plus:'Ajouter un atelier de lancer de précision.', moins:'Ateliers plus courts.'},
/* — Sports collectifs (tous) — */
{id:'k-passe10', vs:true, n:'La passe à 10', ph:'appr', fam:['co','jt'], age:[7,99], eff:[8,30], mat:['chasubles','BALL','plots'], lieu:'*', d:[10,15], obj:['jeu','tech','dec'], grp:5,
 org:'Terrains de 15 × 15 m, deux équipes de 4 ou 5 par terrain.', der:'L’équipe en possession doit réussir 10 passes consécutives sans interception ni sortie du ballon : elle marque un point. En cas d’interception, l’autre équipe recommence à compter.', cons:['Se démarquer : se placer là où il n’y a pas d’adversaire','Compter les passes à voix haute'], reus:['Réussir au moins 5 passes de suite'], plus:'Interdiction de rendre au passeur ; 3 secondes maximum avec le ballon.', moins:'Supériorité numérique : un joueur neutre joue avec l’équipe qui attaque.'},
{id:'k-surnombre', n:'Conserver en surnombre (3 contre 1)', ph:'appr', fam:['co'], age:[8,99], eff:[4,40], mat:['BALL','plots','chasubles'], lieu:'*', d:[10,15], obj:['tech'], grp:4,
 org:'Carrés de 8 × 8 m, 3 attaquants et 1 défenseur par carré.', der:'Les 3 attaquants se passent le ballon sans que le défenseur l’intercepte. À chaque interception, le défenseur échange son rôle avec le joueur qui a perdu le ballon.', cons:['Après la passe, se déplacer pour offrir une solution','Passer quand le défenseur est loin'], reus:['8 passes sans interception'], plus:'Carré plus petit ou 3 contre 2.', moins:'Carré plus grand, défenseur sans les mains.'},
{id:'k-match', vs:true, n:'Match à effectif réduit', ph:'jeu', fam:['co'], age:[7,99], eff:[6,40], mat:['BALL','chasubles','plots'], lieu:'*', d:[12,20], obj:['jeu','tech','cond'], grp:5,
 org:'Plusieurs petits terrains, équipes de 4 ou 5, rotations toutes les 5 minutes.', der:'Matchs courts avec règles simplifiées du sport. Les équipes qui ne jouent pas arbitrent ou observent un critère (nombre de passes, tirs).', cons:['Respecter les adversaires et l’arbitre','Tout le monde touche le ballon'], reus:['Chaque joueur a participé au jeu'], plus:'Ajouter une règle de jeu à exploiter (but bonus après 5 passes).', moins:'Joueur neutre qui joue avec l’équipe en attaque.'},
/* — Football — */
{id:'f-slalom', n:'Conduite de balle en slalom', ph:'appr', fam:['co'], sp:['foot'], age:[6,99], eff:[2,40], mat:['bfoot','plots'], lieu:'*', d:[10,15], obj:['tech','dec'], grp:4,
 org:'Couloirs de slalom de 6 plots espacés de 2 m, un ballon par joueur ou pour deux.', der:'Conduire le ballon entre les plots avec l’intérieur puis l’extérieur du pied, revenir en ligne droite le plus vite possible.', cons:['Toucher le ballon à chaque pas','Lever la tête entre deux touches'], reus:['Faire le slalom sans toucher de plot'], plus:'Chronométrer, n’utiliser que le pied faible.', moins:'Plots plus espacés, en marchant.'},
{id:'f-tir', n:'Tirer dans les petits buts', ph:'appr', fam:['co'], sp:['foot'], age:[6,99], eff:[4,40], mat:['bfoot','buts','plots'], lieu:'*', d:[10,15], obj:['tech'], grp:5,
 org:'Petits buts, colonnes de joueurs à 8–12 m, un gardien qui change à chaque passage.', der:'Conduire le ballon jusqu’à une ligne de plots puis tirer. Variante : recevoir une passe d’un partenaire et tirer en une ou deux touches.', cons:['Tirer avec l’intérieur du pied pour être précis','Regarder le but avant de tirer'], reus:['Cadrer au moins 3 tirs sur 5'], plus:'Tir après une passe, en une touche.', moins:'But plus grand, pas de gardien.'},
{id:'f-match', vs:true, n:'Match 4 contre 4 sur petits buts', ph:'jeu', fam:['co'], sp:['foot'], age:[7,99], eff:[8,40], mat:['bfoot','buts','chasubles','plots'], lieu:'*', d:[12,20], obj:['jeu','cond'], grp:4,
 org:'Terrains de 25 × 15 m avec deux petits buts, sans gardien.', der:'Matchs de 5 minutes. Le but compte seulement si tous les attaquants ont dépassé la ligne médiane.', cons:['Jouer ensemble, faire des passes','Remise en jeu au pied'], reus:['Marquer après au moins 3 passes'], plus:'But autorisé uniquement en une touche.', moins:'Buts plus larges, 5 contre 3.'},
/* — Basket-ball — */
{id:'b-voleur', n:'Dribbler et protéger : le voleur de ballons', ph:'appr', fam:['co'], sp:['basket'], age:[7,99], eff:[6,40], mat:['bbasket','chasubles'], lieu:'int', d:[8,12], obj:['tech','jeu'],
 org:'Un ballon par joueur dans la moitié du terrain, 2 ou 3 voleurs sans ballon avec une chasuble.', der:'Les dribbleurs se déplacent dans l’espace ; les voleurs essaient de récupérer les ballons. Le joueur qui perd son ballon devient voleur.', cons:['Dribbler à hauteur de hanche, ballon loin du voleur','Lever la tête'], reus:['Garder son ballon 1 minute'], plus:'Dribbler uniquement de la main faible.', moins:'Un seul voleur.'},
{id:'b-tir', n:'Tirs près du panier', ph:'appr', fam:['co'], sp:['basket'], age:[7,99], eff:[4,40], mat:['bbasket','paniers','plots'], lieu:'int', d:[10,15], obj:['tech'], grp:5,
 org:'Plots en arc de cercle à 2–3 m du panier, groupes de 4 à 6 par panier.', der:'Chaque joueur tire depuis chaque plot, récupère son rebond et passe au suivant. Puis tir après deux pas d’élan (double-pas).', cons:['Pieds orientés vers le panier, coude sous le ballon','Viser le carré sur la planche'], reus:['Marquer 3 paniers sur 5'], plus:'Concours entre groupes en 2 minutes.', moins:'Panier abaissé, ballon plus léger.'},
{id:'b-3c3', vs:true, n:'Match 3 contre 3 sur un panier', ph:'jeu', fam:['co'], sp:['basket'], age:[8,99], eff:[6,40], mat:['bbasket','paniers','chasubles'], lieu:'int', d:[12,20], obj:['jeu','tech'], grp:3,
 org:'Un panier par terrain, équipes de 3, rotations toutes les 4 minutes.', der:'Après un panier ou une récupération, le ballon doit ressortir derrière la ligne des 3 points avant d’attaquer à nouveau. Le panier vaut 2 points.', cons:['Pas de contact','Passer à un partenaire démarqué'], reus:['Marquer après au moins 2 passes'], plus:'Panier compté double après 4 passes.', moins:'4 contre 2.'},
/* — Handball — */
{id:'h-montee', n:'Passes en course et tir', ph:'appr', fam:['co'], sp:['hand'], age:[8,99], eff:[4,40], mat:['bhand','buts','plots'], lieu:'*', d:[12,18], obj:['tech'], grp:3,
 org:'Par 3, de la ligne médiane jusqu’au but, un gardien qui change à chaque passage.', der:'Les 3 joueurs remontent le terrain en se passant le ballon sans dribbler, le dernier receveur tire à la limite de la zone.', cons:['Passer devant le partenaire qui court','Ne pas entrer dans la zone pour tirer'], reus:['Arriver au tir en moins de 5 passes, sans perte de balle'], plus:'Ajouter un défenseur.', moins:'Remontée en marchant, but sans gardien.'},
{id:'h-tir', n:'Tirer face au gardien', ph:'appr', fam:['co'], sp:['hand'], age:[8,99], eff:[4,40], mat:['bhand','buts','plots'], lieu:'*', d:[10,15], obj:['tech'], grp:5,
 org:'Plots devant le but, à différents angles, colonnes de joueurs.', der:'Tir en appui puis en suspension depuis chaque plot. Le gardien change toutes les 5 tentatives.', cons:['Armer le bras haut, derrière la tête','Viser un coin, loin du gardien'], reus:['Marquer 2 tirs sur 5'], plus:'Tir après une feinte.', moins:'Ballon en mousse, pas de gardien.', secu:'Le gardien porte une protection ou utiliser des ballons en mousse pour les plus jeunes.'},
{id:'h-match', vs:true, n:'Match à 5 avec zone', ph:'jeu', fam:['co'], sp:['hand'], age:[8,99], eff:[10,40], mat:['bhand','buts','chasubles','plots'], lieu:'*', d:[12,20], obj:['jeu'], grp:5,
 org:'Demi-terrain ou terrain réduit, une zone de 5 à 6 m devant chaque but.', der:'Matchs de 6 minutes. Seul le gardien entre dans la zone. 3 pas maximum avec le ballon.', cons:['Pas de contact','Repli rapide en défense'], reus:['L’équipe tire au moins une fois par attaque'], plus:'Interdire le dribble.', moins:'Ballon en mousse, zone plus petite.'},
/* — Volley-ball — */
{id:'v-jongle', n:'Jongler à deux : manchette et passe haute', ph:'appr', fam:['co'], sp:['volley'], age:[8,99], eff:[2,40], mat:['bvolley'], lieu:'*', d:[10,15], obj:['tech','dec'], grp:2,
 org:'Par deux, un ballon pour deux, à 3–4 m l’un de l’autre.', der:'Faire des échanges en passe haute (doigts au-dessus du front), puis en manchette (avant-bras serrés). Compter les échanges réussis.', cons:['Se placer sous le ballon avant de le frapper','Pousser avec les jambes'], reus:['10 échanges sans que le ballon touche le sol'], plus:'Alterner passe haute et manchette.', moins:'Autoriser un rebond ou attraper puis relancer.'},
{id:'v-2c2', vs:true, n:'Renvoi au-dessus du filet (2 contre 2)', ph:'jeu', fam:['co'], sp:['volley'], age:[8,99], eff:[4,40], mat:['bvolley','filet','plots'], lieu:'*', d:[12,20], obj:['jeu','tech'], grp:2,
 org:'Petits terrains de 4,5 × 4,5 m de chaque côté d’un filet ou d’une corde.', der:'Matchs 2 contre 2 en 7 points. Le ballon doit être touché par les deux joueurs avant d’être renvoyé.', cons:['Annoncer « j’ai » avant de toucher le ballon','Renvoyer dans les espaces libres'], reus:['Faire au moins une passe à son partenaire avant de renvoyer'], plus:'3 touches obligatoires, terrain plus grand.', moins:'Autoriser à attraper le ballon puis à le relancer.'},
/* — Rugby sans contact — */
{id:'r-passe', n:'Passes en arrière en avançant', ph:'appr', fam:['co'], sp:['rugby'], age:[7,99], eff:[3,40], mat:['brugby','plots'], lieu:'ext', d:[10,15], obj:['tech','dec'], grp:3,
 org:'Groupes de 3 alignés et légèrement décalés, couloir de 30 m.', der:'Les joueurs avancent en courant et se passent le ballon vers l’arrière jusqu’au bout du couloir, puis reviennent dans l’autre sens.', cons:['La passe va toujours en arrière ou à plat','Tenir le ballon à deux mains'], reus:['Atteindre le bout sans faire tomber le ballon'], plus:'Ajouter un défenseur qui « touche ».', moins:'En marchant, couloir plus court.'},
{id:'r-flag', vs:true, n:'Rugby flag : marquer un essai', ph:'jeu', fam:['co'], sp:['rugby'], age:[7,99], eff:[8,40], mat:['brugby','flags','chasubles','plots'], lieu:'ext', d:[12,20], obj:['jeu','cond'], grp:5,
 org:'Terrain de 30 × 20 m avec une zone d’en-but de chaque côté. Chaque joueur porte une ceinture avec deux flags.', der:'Marquer en posant le ballon dans l’en-but adverse. Quand un défenseur arrache un flag du porteur, celui-ci s’arrête et doit passer en arrière dans les 3 secondes.', cons:['Aucun contact : on arrache le flag, on ne plaque pas','Passes uniquement en arrière'], reus:['Marquer en moins de 5 flags arrachés'], plus:'Après 3 flags arrachés, le ballon change d’équipe.', moins:'Supériorité numérique en attaque.'},
/* — Raquettes — */
{id:'bd-coop', n:'Échanges coopératifs en badminton', ph:'appr', fam:['ra'], sp:['badminton'], age:[7,99], eff:[2,40], mat:['bad'], lieu:'int', d:[10,15], obj:['tech','dec'], grp:2,
 org:'Par deux, de part et d’autre d’un filet ou d’une ligne.', der:'Faire durer l’échange le plus longtemps possible : d’abord en coup droit, puis en revers, puis en dégageant haut et loin.', cons:['Frapper le volant devant soi','Revenir au centre après chaque frappe'], reus:['15 échanges sans faute'], plus:'Alterner volants courts et longs.', moins:'Renvoyer le volant à la main ou frapper après un lancer.'},
{id:'bd-zones', n:'Servir et viser des zones', ph:'appr', fam:['ra'], sp:['badminton'], age:[8,99], eff:[2,40], mat:['bad','plots'], lieu:'int', d:[10,15], obj:['tech'], grp:2,
 org:'Par deux, de part et d’autre du filet ; 4 zones marquées par des plots dans chaque demi-terrain (avant, fond, gauche, droite).', der:'Chaque joueur sert 5 fois puis joue des échanges en visant la zone annoncée par le partenaire. On compte les volants tombés dans la bonne zone.', cons:['Service sous la ceinture, de bas en haut','Orienter la raquette vers la zone visée'], reus:['3 volants sur 5 dans la zone annoncée'], plus:'Zones plus petites ; alterner amorti court et dégagé long.', moins:'Grandes zones, service à la main.'},
{id:'bd-montee', n:'Montante-descendante', ph:'jeu', fam:['ra'], sp:['badminton'], age:[8,99], eff:[4,40], mat:['bad','filet'], lieu:'int', d:[12,20], obj:['jeu'], grp:2,
 org:'Terrains numérotés du terrain « roi » au dernier terrain, matchs en simple.', der:'Matchs en 5 minutes ou en 7 points. Le gagnant monte d’un terrain, le perdant descend. Plusieurs rotations.', cons:['Annoncer le score à voix haute','Servir en diagonale, sous la ceinture'], reus:['Gagner au moins un match ou monter d’un terrain'], plus:'Points gagnants seulement dans les couloirs.', moins:'Jeu en coopération : on compte les échanges.'},
{id:'tt-coop', n:'Le plus long rallye en tennis de table', ph:'appr', fam:['ra'], sp:['tt'], age:[7,99], eff:[2,40], mat:['tt'], lieu:'*', d:[10,15], obj:['tech','dec'], grp:2,
 org:'2 joueurs par table, rotations toutes les 3 minutes.', der:'Faire le plus long échange en coup droit, puis en revers, puis en alternant. Chaque binôme note son record.', cons:['Raquette devant soi, frapper la balle quand elle redescend','Viser le milieu de la table'], reus:['Battre son record à chaque série'], plus:'Imposer des zones de renvoi.', moins:'Faire rebondir la balle sur sa raquette avant de la renvoyer.'},
{id:'tt-zones', n:'Service et renvoi dans des zones', ph:'appr', fam:['ra'], sp:['tt'], age:[8,99], eff:[2,40], mat:['tt'], lieu:'*', d:[10,15], obj:['tech'], grp:2,
 org:'2 joueurs par table ; la table est partagée en 2 ou 4 zones avec un repère (craie ou ruban).', der:'Servir 5 fois en diagonale, puis renvoyer en coup droit ou en revers dans la zone annoncée par le partenaire. Changer de rôle après chaque série.', cons:['Lancer la balle verticalement au service','Accompagner la balle vers la zone visée'], reus:['3 balles sur 5 dans la zone annoncée'], plus:'Zones plus petites, enchaîner coup droit et revers.', moins:'Service libre, une seule zone.'},
{id:'tt-tour', n:'La tournante', ph:'jeu', fam:['ra'], sp:['tt'], age:[7,99], eff:[4,40], mat:['tt'], lieu:'*', d:[10,15], obj:['jeu','cond'],
 org:'Groupes de 4 à 8 par table (plusieurs tables si besoin), répartis en deux files.', der:'Chaque joueur frappe une fois la balle puis court se placer dans la file de l’autre côté. Celui qui rate perd une vie (3 vies). On termine en finale à deux.', cons:['Frapper doucement pour assurer','Se déplacer vite après la frappe'], reus:['Rester dans le jeu le plus longtemps possible'], plus:'Pas de vies : celui qui rate sort tout de suite.', moins:'Autoriser deux rebonds.'},
/* — Gymnastique et acrosport — */
{id:'g-roul', n:'Parcours de roulades', ph:'appr', fam:['gy'], sp:['gym'], age:[6,99], eff:[2,30], mat:['tapis'], lieu:'int', d:[12,18], obj:['tech','dec'], grp:5,
 org:'3 ateliers : plan incliné (roulade avant), tapis plat (roulade arrière), tapis de réception (roulade sur le côté). Groupes de 4 à 6.', der:'Chacun passe sur chaque atelier, puis enchaîne deux roulades différentes. Un camarade observe et donne un conseil.', cons:['Rentrer le menton sur la poitrine','Mains à plat, à la largeur des épaules'], reus:['Rouler droit et se relever sans les mains'], plus:'Enchaîner roulade avant puis arrière.', moins:'Rouler uniquement sur le plan incliné.', secu:'Toujours rouler sur un tapis ; un seul élève à la fois par tapis.'},
{id:'g-equil', n:'Équilibres et positions tenues', ph:'appr', fam:['gy'], sp:['gym','acro'], age:[6,99], eff:[2,30], mat:['tapis'], lieu:'int', d:[10,15], obj:['tech','dec'], grp:4,
 org:'Groupes de 3 ou 4 sur un tapis.', der:'Tenir 3 secondes différentes positions : chandelle, planche (équilibre sur une jambe), pont, appui tendu renversé contre un mur pour les plus à l’aise. Un camarade compte et vérifie l’alignement.', cons:['Corps gainé, regard fixe','Tenir sans bouger 3 secondes'], reus:['Réussir 3 positions tenues 3 secondes'], plus:'Enchaîner les positions sans s’arrêter.', moins:'Tenir 2 secondes, positions plus basses.', secu:'Toujours sur tapis ; parade d’un camarade pour les appuis renversés.'},
{id:'ac-pyr', n:'Pyramides à 2 ou 3', ph:'appr', fam:['gy'], sp:['acro'], age:[9,99], eff:[3,30], mat:['tapis'], lieu:'int', d:[15,20], obj:['tech','jeu'], grp:3,
 org:'Groupes de 3 sur un tapis : un porteur, un voltigeur, un pareur, puis on change de rôle.', der:'Réaliser des figures simples à 2 puis à 3 (fiches de figures), les tenir 3 secondes et les défaire en contrôlant.', cons:['Le porteur a le dos plat ; le voltigeur s’appuie sur les épaules ou le bassin, jamais au milieu du dos','Monter et descendre doucement'], reus:['Tenir la figure 3 secondes et la défaire sans chute'], plus:'Enchaîner 2 figures avec une transition.', moins:'Figures à 2, appuis au sol.', secu:'Un pareur par figure ; on ne monte jamais sur le milieu du dos.'},
{id:'ac-encha', n:'Enchaînement présenté au groupe', ph:'jeu', fam:['gy'], sp:['gym','acro'], age:[8,99], eff:[3,30], mat:['tapis'], lieu:'int', d:[12,20], obj:['jeu','tech'], grp:4,
 org:'Groupes de 3 ou 4. Les autres groupes sont spectateurs et juges.', der:'Chaque groupe prépare un court enchaînement (2 ou 3 éléments travaillés, une entrée et une sortie) puis le présente. Les juges notent la tenue, la synchronisation et l’originalité.', cons:['Commencer et finir immobile','Respecter l’ordre prévu'], reus:['Présenter l’enchaînement sans chute ni hésitation'], plus:'Ajouter une musique et un élément original.', moins:'2 éléments seulement.'},
/* — Jeux d’opposition — */
{id:'l-pousse', n:'Pousser hors de la zone', ph:'appr', fam:['op'], sp:['lutte'], age:[6,99], eff:[2,30], mat:['tapis'], lieu:'int', d:[10,15], obj:['tech','jeu'], grp:2,
 org:'Par deux, de même gabarit, à genoux au centre d’un tapis.', der:'Au signal « hajime », chacun essaie de pousser l’autre hors du tapis en 30 secondes. Puis dos à dos, puis debout, mains sur les épaules. Changer de partenaire.', cons:['Pousser, sans frapper, sans tirer les vêtements ni les cheveux','Arrêter immédiatement au signal ou si l’autre dit « stop »'], reus:['Gagner en restant équilibré, sans brutalité'], plus:'Gagner sans utiliser les bras.', moins:'Zone plus grande, 20 secondes.', secu:'Saluer avant et après ; arrêt immédiat au signal.'},
{id:'l-foulard', n:'Garder son foulard', ph:'appr', fam:['op'], sp:['lutte'], age:[6,99], eff:[2,30], mat:['tapis','flags'], lieu:'int', d:[10,15], obj:['jeu','tech'], grp:2,
 org:'Par deux, à genoux sur un tapis ; chacun porte un foulard ou un flag accroché à la ceinture, dans le dos.', der:'Combats de 30 secondes : prendre le foulard de l’autre en protégeant le sien, en restant à genoux. Changer de partenaire après chaque combat.', cons:['Pas de coups, pas de saisie au cou ou à la tête','Arrêt immédiat au signal'], reus:['Prendre le foulard en gardant le sien'], plus:'Deux foulards chacun, combat debout.', moins:'Le défenseur n’a pas le droit d’attaquer.', secu:'Saluer avant et après ; arrêt immédiat au signal.'},
{id:'l-tortue', n:'Retourner la tortue', ph:'jeu', fam:['op'], sp:['lutte'], age:[6,99], eff:[2,30], mat:['tapis'], lieu:'int', d:[10,15], obj:['jeu','tech'], grp:2,
 org:'Par deux, sur un tapis : l’un est la « tortue » à quatre pattes, l’autre doit la retourner sur le dos.', der:'Combats de 30 secondes. La tortue s’agrippe au sol, l’attaquant cherche à la retourner. On change de rôle, puis de partenaire.', cons:['Pas de coups, pas de clés, ne pas toucher la tête','Arrêt immédiat au signal'], reus:['Retourner la tortue en moins de 30 secondes'], plus:'Immobiliser ensuite 3 secondes sur le dos.', moins:'La tortue est à genoux, 20 secondes.', secu:'Saluer avant et après ; arrêt immédiat au signal.'},
/* — Orientation — */
{id:'o-etoile', n:'Course en étoile', ph:'appr', fam:['or'], sp:['orient'], age:[8,99], eff:[2,40], mat:['balises','plots'], lieu:'*', d:[15,20], obj:['tech','dec'], grp:2,
 org:'Un point central où se trouve l’encadrant, 8 à 12 balises placées autour. Coureurs seuls ou par deux.', der:'Chaque coureur reçoit le plan avec une seule balise à trouver, y va, note le code, revient au centre et reçoit une nouvelle balise.', cons:['Orienter le plan avec le terrain','Repérer des points remarquables avant de partir'], reus:['Trouver chaque balise du premier coup'], plus:'Deux balises par sortie, chronométrer.', moins:'Balises visibles depuis le centre.'},
{id:'o-relais', n:'Relais des balises', ph:'appr', fam:['or'], sp:['orient'], age:[7,99], eff:[4,40], mat:['balises','plots'], lieu:'*', d:[12,18], obj:['tech','jeu'], grp:4,
 org:'Équipes de 3 ou 4 au point de départ ; chaque équipe a une feuille avec le plan et des balises numérotées.', der:'Le premier coureur part chercher une balise désignée sur le plan, revient, passe le relais au suivant qui cherche la balise suivante. L’équipe qui a trouvé toutes ses balises en premier gagne.', cons:['Orienter le plan avant de partir','Noter le code de la balise sans l’emporter'], reus:['Trouver chaque balise du premier coup'], plus:'Balises plus éloignées, plan sans repères.', moins:'Balises visibles depuis le départ.'},
{id:'o-score', n:'Course au score', ph:'jeu', fam:['or'], sp:['orient'], age:[8,99], eff:[2,40], mat:['balises','chrono'], lieu:'*', d:[15,25], obj:['jeu','cond'], grp:2,
 org:'Balises de 1 à 3 points selon la difficulté, temps limité (12 à 15 minutes). Équipes de 2.', der:'Les équipes choisissent leur itinéraire pour trouver le plus de points possible dans le temps imparti. Une pénalité de 1 point par minute de retard.', cons:['Rester ensemble','Revenir avant la fin du temps'], reus:['Revenir à l’heure avec au moins 10 points'], plus:'Balises bonus éloignées.', moins:'Temps plus long, balises proches.', secu:'Limites du terrain clairement indiquées ; signal sonore de retour.'},
/* — Jeux collectifs et traditionnels — */
{id:'j-epervier', n:'L’épervier', ph:'jeu', fam:['jt'], sp:['poursuite'], age:[6,13], eff:[10,40], mat:['plots'], lieu:'*', d:[10,15], obj:['jeu','cond'],
 org:'Terrain rectangulaire, les joueurs sur une ligne de fond, 1 ou 2 éperviers au milieu.', der:'Au signal « épervier ! », les joueurs traversent jusqu’à l’autre ligne. Les joueurs touchés deviennent éperviers et se donnent la main. Le dernier joueur libre gagne.', cons:['Toucher sans pousser','Traverser au signal'], reus:['Traverser plusieurs fois sans être touché'], plus:'Les éperviers doivent rester en chaîne.', moins:'Terrain plus large, un seul épervier.'},
{id:'j-demenageurs', n:'Les déménageurs', ph:'appr', fam:['jt'], sp:['poursuite','ballon'], age:[6,13], eff:[8,40], mat:['plots','cerceaux','bmousse'], lieu:'*', d:[10,15], obj:['jeu','cond','dec'], grp:5,
 org:'4 équipes, chacune avec une « maison » (cerceau) dans un coin ; des objets (balles) au centre.', der:'Au signal, les joueurs rapportent les objets un par un dans leur maison, puis peuvent aller en prendre dans les maisons des autres. À la fin du temps, l’équipe qui a le plus d’objets gagne.', cons:['Un seul objet à la fois, on ne le lance pas','On ne défend pas sa maison en touchant les autres'], reus:['L’équipe a une stratégie (qui va où)'], plus:'Les objets valent des points différents.', moins:'Seulement le stock central.'},
{id:'j-drapeau', vs:true, n:'La capture du drapeau', ph:'jeu', fam:['jt'], sp:['poursuite'], age:[7,99], eff:[10,40], mat:['chasubles','plots'], lieu:'*', d:[12,20], obj:['jeu','cond'], grp:8,
 org:'Terrain coupé en deux camps, un « drapeau » (chasuble) dans un cerceau ou une zone au fond de chaque camp, une prison à côté.', der:'Chaque équipe essaie de prendre le drapeau adverse et de le ramener dans son camp. Un joueur touché dans le camp adverse va en prison ; un partenaire peut le libérer en le touchant.', cons:['On ne peut être touché que dans le camp adverse','Toucher sans pousser'], reus:['L’équipe organise attaque et défense'], plus:'Deux drapeaux par camp.', moins:'Terrain plus petit, pas de prison.'},
{id:'j-balleass', n:'La balle assise', ph:'jeu', fam:['jt'], sp:['ballon'], age:[7,14], eff:[8,30], mat:['bmousse'], lieu:'*', d:[8,12], obj:['jeu','cond'],
 org:'Espace délimité, une ou deux balles en mousse, chacun pour soi.', der:'Le joueur qui a la balle ne se déplace pas et la lance pour toucher un autre joueur sous les épaules. Le joueur touché s’assoit ; il est délivré s’il attrape une balle qui passe près de lui.', cons:['Lancer sous les épaules, uniquement avec une balle en mousse','Ne pas se déplacer avec la balle'], reus:['Rester debout le plus longtemps possible'], plus:'Deux balles en jeu.', moins:'Espace plus petit, une seule balle.'},
{id:'j-capitaine', vs:true, n:'La balle au capitaine', ph:'jeu', fam:['jt'], sp:['ballon'], age:[7,99], eff:[8,30], mat:['bmousse','cerceaux','chasubles'], lieu:'*', d:[10,15], obj:['jeu','tech'], grp:5,
 org:'Deux équipes ; le capitaine de chaque équipe se tient dans un cerceau au fond du terrain adverse.', der:'L’équipe marque un point quand son capitaine attrape une passe sans sortir de son cerceau. On change de capitaine après chaque point.', cons:['Pas de déplacement avec la balle','Pas de contact'], reus:['Marquer après au moins 3 passes'], plus:'Le capitaine doit attraper à une main.', moins:'Grande zone pour le capitaine.'}
];
/* ===== Maternelle (3-6 ans) ===== */
FAMILLES.mo = {nom: 'Motricité (maternelle)', sports: {parcours: 'Parcours et équilibre', lancers: 'Lancer, viser', danse: 'Rondes et jeux dansés', jeux: 'Jeux collectifs simples'}};
ACTIVITES.push(
{id:'m-animaux', n:'La marche des animaux', ph:'echauf', fam:'*', age:[3,7], eff:[1,40], mat:[], lieu:'*', d:[4,8], obj:['dec','tech','jeu','cond'],
 org:'Les enfants se déplacent librement dans l’espace délimité.', der:'L’adulte annonce un animal et les enfants l’imitent : marcher comme un éléphant (lourd et lent), sauter comme un kangourou, ramper comme un serpent, courir sur la pointe des pieds comme une souris, marcher à quatre pattes comme un ours.', cons:['Rester dans l’espace de jeu','Ne pas toucher les copains'], reus:['Chaque enfant change de déplacement au signal'], plus:'Enchaîner deux animaux sans s’arrêter.', moins:'Montrer chaque déplacement avant de le demander.'},
{id:'m-bulle', n:'La bulle de calme', ph:'calme', fam:'*', age:[3,7], eff:[1,40], mat:[], lieu:'*', d:[3,6], obj:['dec','tech','jeu','cond'],
 org:'Assis ou allongés, chacun dans sa « bulle » sans toucher les autres.', der:'Gonfler une bulle imaginaire en soufflant doucement (5 fois), puis faire la statue les yeux fermés pendant que l’adulte compte jusqu’à 10. Pour finir, s’étirer comme un chat qui se réveille.', cons:['Respirer doucement','Rester silencieux'], reus:['L’enfant reste calme jusqu’à la fin'], plus:'Compter jusqu’à 20.', moins:'Garder les yeux ouverts.'},
{id:'m-parcours', n:'Le parcours de l’aventurier', ph:'appr', fam:['mo'], sp:['parcours'], age:[3,7], eff:[1,40], mat:['cerceaux','plots'], lieu:'*', d:[10,20], obj:['dec','tech','cond'], grp:6,
 org:'Un parcours en boucle : sauter de cerceau en cerceau, slalomer entre les plots, ramper sous une corde, marcher sur une ligne. Groupes de 5 à 6 enfants qui partent l’un après l’autre.', der:'Chaque enfant fait le parcours puis revient en marchant au départ. Après quelques passages, on change un atelier ou on retourne le sens du parcours.', cons:['Attendre que le copain devant ait fini l’atelier','Faire chaque atelier sans le sauter'], reus:['Faire tout le parcours sans aide'], plus:'Sauter à pieds joints dans les cerceaux, ou porter une balle.', moins:'Réduire le nombre d’ateliers ; donner la main pour l’équilibre.', secu:'Espacer les ateliers ; tapis sous les ateliers de saut ou d’escalade.'},
{id:'m-funa', n:'Les funambules', ph:'appr', fam:['mo'], sp:['parcours'], age:[3,7], eff:[1,30], mat:['plots'], lieu:'*', d:[8,15], obj:['tech','dec'], grp:5,
 org:'Des lignes au sol (craie, ruban ou cordes) et des plots, en groupes de 5.', der:'Marcher sur la ligne sans poser le pied à côté : en avant, puis en arrière, puis de côté, puis en portant un objet sur la tête ou sur la main.', cons:['Regarder devant soi','Bras écartés pour l’équilibre'], reus:['Aller au bout de la ligne sans en sortir'], plus:'Marcher sur un banc bas.', moins:'Ligne plus large ; donner la main.'},
{id:'m-cible', n:'Lancer dans la cible', ph:'appr', fam:['mo'], sp:['lancers'], age:[3,7], eff:[2,30], mat:['bmousse','cerceaux'], lieu:'*', d:[8,15], obj:['tech','jeu','dec'], grp:4,
 org:'Des cerceaux posés au sol à 2, 3 et 4 m d’une ligne de lancer. Groupes de 4 avec quelques balles chacun.', der:'Chaque enfant lance une balle pour la faire tomber dans un cerceau. Le cerceau le plus loin rapporte le plus de points. On ramasse ensemble quand toutes les balles sont lancées.', cons:['Lancer seulement depuis la ligne','Ramasser au signal'], reus:['Mettre au moins une balle dans un cerceau'], plus:'Lancer avec l’autre main ; reculer la ligne.', moins:'Rapprocher les cerceaux ; lancer à deux mains.', secu:'Personne ne va ramasser pendant que d’autres lancent.'},
{id:'m-ronde', n:'La ronde qui danse', ph:'appr', fam:['mo'], sp:['danse'], age:[3,8], eff:[4,40], mat:[], lieu:'*', d:[8,15], obj:['dec','jeu'],
 org:'En ronde, en se donnant la main, avec une musique ou une comptine.', der:'Tourner dans un sens puis dans l’autre, avancer vers le centre puis reculer, taper dans ses mains, s’accroupir et se relever au rythme. Un enfant au centre propose un geste que tout le monde imite.', cons:['Garder la main de ses voisins','Suivre le rythme'], reus:['La ronde reste ronde du début à la fin'], plus:'Enchaîner 4 mouvements à mémoriser.', moins:'Un seul mouvement à la fois, montré par l’adulte.'},
{id:'m-dem', n:'Les déménageurs', ph:'jeu', fam:['mo','jt'], age:[3,8], eff:[6,40], mat:['bmousse','cerceaux'], lieu:'*', d:[8,15], obj:['jeu','cond','dec'], grp:6, vs:true,
 org:'Au centre, une réserve de balles ; chaque équipe a sa maison (un cerceau) dans un coin.', der:'Au signal, les enfants vont chercher une balle à la fois dans la réserve et la rapportent dans leur maison. Quand la réserve est vide, on compte les balles de chaque maison.', cons:['Une seule balle à la fois','On ne prend pas dans les autres maisons'], reus:['L’équipe rapporte le plus de balles'], plus:'Autoriser à prendre dans les autres maisons.', moins:'Jouer sans compter, juste vider la réserve.'},
{id:'m-renard', n:'Le renard et les poules', ph:'jeu', fam:['mo','jt'], age:[3,8], eff:[6,40], mat:['plots'], lieu:'*', d:[8,15], obj:['jeu','cond'],
 org:'Un poulailler (zone refuge) d’un côté, un champ de l’autre ; un ou deux enfants sont les renards.', der:'Les poules traversent le champ au signal « Les poules, sortez ! ». Les renards essaient de les toucher. Une poule touchée devient renard. On rejoue jusqu’au dernier.', cons:['Courir sans pousser','Dans le poulailler, on est à l’abri'], reus:['Traverser sans être touché'], plus:'Ajouter un deuxième renard.', moins:'Le renard se déplace à quatre pattes ou en marchant.'},
{id:'m-statues', n:'Les statues musicales', ph:'jeu', fam:['mo'], age:[3,8], eff:[2,40], mat:[], lieu:'*', d:[6,10], obj:['jeu','dec'],
 org:'Tous les enfants dans l’espace, avec une musique.', der:'Quand la musique joue, on danse ; quand elle s’arrête, on devient une statue. L’adulte annonce une consigne de statue : sur un pied, toute petite, très grande, comme un animal.', cons:['S’arrêter dès que la musique s’arrête','Ne plus bouger'], reus:['Tenir la statue jusqu’au retour de la musique'], plus:'Statue à deux.', moins:'Statue libre, sans consigne.'},
{id:'m-passe', n:'Rouler, lancer, attraper', ph:'appr', fam:['mo'], sp:['jeux','lancers'], age:[3,7], eff:[2,40], mat:['bmousse'], lieu:'*', d:[8,15], obj:['tech','jeu','dec'], grp:2,
 org:'Par deux, face à face, à 2 ou 3 m, une balle pour deux.', der:'D’abord rouler la balle au sol vers son partenaire, qui l’arrête avec les mains. Puis la lancer à deux mains pour qu’il l’attrape. Reculer d’un pas après 3 réussites.', cons:['Regarder son partenaire avant de lancer','Attraper avec les deux mains'], reus:['Réussir 3 passes de suite'], plus:'Lancer d’une seule main ; faire un rebond.', moins:'Rester assis et rouler la balle.'}
);
function filterActs(o, ph){
  const has = m => m === 'BALL' ? (o.sport && BALL[o.sport] ? o.mat.includes(BALL[o.sport]) : ['bfoot','bbasket','bhand','bvolley','brugby','bmousse'].some(k => o.mat.includes(k))) : o.mat.includes(m);
  return ACTIVITES.filter(a => a.ph === ph
    && (a.fam === '*' || a.fam.includes(o.fam))
    && (!a.sp || !o.sport || a.sp.includes(o.sport))
    && o.age >= a.age[0] && o.age <= a.age[1]
    && o.n >= a.eff[0] && o.n <= a.eff[1]
    && (o.lieu === '*' || a.lieu === '*' || a.lieu === o.lieu)
    && a.mat.every(has));
}
function weightPick(R, list, o, prefer){
  if (!list.length) return null;
  const w = list.map(a => 1 + (a.obj.includes(o.obj) ? 3 : 0) + (a.sp && o.sport && a.sp.includes(o.sport) ? 4 : 0) + (prefer && a.fam !== '*' ? 2 : 0));
  let r = R.f() * w.reduce((s2, x) => s2 + x, 0);
  for (let i = 0; i < list.length; i++){ r -= w[i]; if (r <= 0) return list[i]; }
  return list[list.length - 1];
}
function groupText(a, n){
  if (!a.grp || n <= a.grp) return a.grp === 2 ? 'Par deux.' : '';
  let k = Math.max(2, Math.round(n / a.grp)); if (a.vs && k % 2) k = k + 1 <= n / Math.max(2, a.grp - 1) ? k + 1 : k - 1;
  const base = Math.floor(n / k), extra = n - base * k;
  return a.grp === 2 && !a.vs ? `${Math.floor(n / 2)} binômes${n % 2 ? ' (un groupe de 3)' : ''}.` : `${k} ${a.vs ? 'équipes' : 'groupes'} : ${extra ? `${extra} de ${base + 1} et ${k - extra} de ${base}` : `${k} de ${base}`}${a.vs ? `, soit ${k / 2} match${k > 2 ? 's' : ''} en même temps` : ''}.`;
}
function matLabel(m, sport){ if (m === 'BALL') return sport && BALL[sport] ? MATERIEL[BALL[sport]] : 'Ballons adaptés à l’activité'; return MATERIEL[m] || m; }
function generateSession(o){
  const R = rng(o.seed), D = o.dur, plan = [], missing = [];
  const tw = Math.max(5, Math.round(D * .18)), tc = Math.max(4, Math.round(D * .1)), tj = Math.round(D * .3), ta = D - tw - tc - tj;
  const add = (ph, label, minutes, prefer, avoid) => {
    const list = filterActs(o, ph).filter(a => !avoid.includes(a.id)), a = weightPick(R, list, o, prefer);
    if (!a){ missing.push(label); return null; }
    plan.push({ph, label, a, min: Math.max(a.d[0], Math.min(a.d[1] + 5, minutes))}); return a.id;
  };
  const used = [];
  used.push(add('echauf', 'Échauffement', tw, false, used));
  const tryAdd = (ph, label, minutes) => { const list = filterActs(o, ph).filter(a => !used.includes(a.id)), a = weightPick(R, list, o, true); if (!a) return null; plan.push({ph, label, a, min: Math.max(a.d[0], Math.min(a.d[1] + 5, minutes))}); used.push(a.id); return a; };
  if (ta >= 22){
    const a1 = tryAdd('appr', 'Situation d’apprentissage 1', Math.round(ta / 2));
    if (!a1) missing.push('Situation d’apprentissage');
    const a2 = tryAdd('appr', 'Situation d’apprentissage 2', ta - Math.round(ta / 2)) || (a1 && filterActs(o, 'jeu').filter(a => !used.includes(a.id)).length >= 2 && tryAdd('jeu', 'Jeu d’application', ta - Math.round(ta / 2)));
    if (a1 && !a2) plan[plan.length - 1].min += ta - Math.round(ta / 2);
  } else used.push(add('appr', 'Situation d’apprentissage', ta, true, used));
  used.push(add('jeu', 'Situation de jeu', tj, true, used));
  used.push(add('calme', 'Retour au calme', tc, false, used));
  const tot = plan.reduce((s2, x) => s2 + x.min, 0);
  if (plan.length && tot !== D){ const k = plan.filter(x => x.ph === 'appr' || x.ph === 'jeu'); const tgt = k.length ? k : plan; let diff = D - tot, i = 0; while (diff !== 0 && i < 200){ const x = tgt[i % tgt.length]; const st = diff > 0 ? 1 : -1; if (x.min + st >= 3){ x.min += st; diff -= st; } i++; } }
  const mat = [...new Set(plan.flatMap(x => x.a.mat.map(m => matLabel(m, o.sport))))];
  return {plan, missing, mat};
}

/* ---------- Écrans : Interdisciplinaire, Programmes, Générateur de séances ---------- */
const PROG_DEF = {2: 'Programme officiel en vigueur – cycle 2', 3: 'Programme officiel en vigueur – cycle 3', 4: 'Programme officiel en vigueur – cycle 4'};
const progRef = niv => (state.prog && state.prog['ref' + CYCLE(niv)]) || PROG_DEF[CYCLE(niv)];
const newSeed = () => (Math.random() * 4294967296) >>> 0;
ui.ex = {};
function exState(mat){
  if (!ui.ex[mat]) ui.ex[mat] = {niv: '6e', notions: null, n: 3, diff: 2, corr: true, lines: true, real: false, titre: '', seed: newSeed(), out: null, show: false, msg: ''};
  const st = ui.ex[mat];
  if (!exosFor(mat, st.niv).length){ const nv = NIVEAUX.find(n => exosFor(mat, n).length); if (nv) st.niv = nv; }
  const avail = exosFor(mat, st.niv).map(e => e.id);
  st.notions = (st.notions || avail).filter(id => avail.includes(id));
  if (!st.notions.length) st.notions = avail.slice();
  return st;
}
const sheetTitle = (mat, st) => st.titre.trim() || `Fiche d’exercices – ${MATIERES[mat]} – ${st.niv}`;
const hasReal = () => state.players.some(p => Object.keys(state.steps[p.id] || {}).length);
function blocksHTML(bs){
  return bs.map(b => b.t === 'table'
    ? `<div class="scroll"><table class="tbl exo-t ${b.side ? 'side' : ''}">${b.rows.map((r, i) => `<tr>${r.map(cv => (b.header && i === 0) || (b.side && !b.header && false) ? `<th>${esc(cv)}</th>` : `<td>${esc(cv)}</td>`).join('')}</tr>`).join('')}</table></div>`
    : `<p>${esc(b.text)}</p>`).join('');
}
function viewEx(mat){
  const st = exState(mat), all = exosFor(mat, st.niv), w = '';
  const nivOpts = NIVEAUX.map(n => `<option value="${n}" ${st.niv === n ? 'selected' : ''} ${exosFor(mat, n).length ? '' : 'disabled'}>${n}</option>`).join('');
  const notions = all.length ? all.map(e => `<label class="ncheck"><input type="checkbox" data-exn="${e.id}" data-mat="${mat}" ${st.notions.includes(e.id) ? 'checked' : ''}> ${esc(e.notion)}</label>`).join('')
    : `<p class="muted">Aucune notion disponible pour ce niveau. ${fullStaff() ? 'Voir <button class="link" data-act="tab" data-tab="programmes">Paramètres › Programmes scolaires</button>.' : ''}</p>`;
  const form = `<section class="panel exform"><h2>${MATIERES[mat]}</h2>
    <p class="muted" style="margin:-6px 0 14px">Exercices en lien avec l’activité physique, les nombres changent à chaque génération.</p>
    <div class="fgrid">
      <label class="fl2">Niveau<select class="in" data-exk="niv" data-mat="${mat}">${nivOpts}</select></label>
      <label class="fl2">Nombre d’exercices<select class="in" data-exk="n" data-mat="${mat}">${[1,2,3,4,5,6].map(n => `<option ${st.n === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div>
    <div class="fl2">Notions <small class="muted">· ${esc(progRef(st.niv))}</small></div>
    <div class="nlist">${notions}</div>
    <div class="fl2">Difficulté</div>
    <div class="seg" role="group" aria-label="Difficulté" style="margin-bottom:12px">${[[1,'Facile'],[2,'Standard'],[3,'Approfondi']].map(([v, l]) => `<button data-act="ex-diff" data-mat="${mat}" data-v="${v}" aria-pressed="${st.diff === v}">${l}</button>`).join('')}</div>
    <label class="chk2"><input type="checkbox" data-exk="corr" data-mat="${mat}" ${st.corr ? 'checked' : ''}> Ajouter le corrigé en fin de document</label>
    <label class="chk2"><input type="checkbox" data-exk="lines" data-mat="${mat}" ${st.lines ? 'checked' : ''}> Lignes pour répondre</label>
    <label class="chk2 ${hasReal() ? '' : 'off'}"><input type="checkbox" data-exk="real" data-mat="${mat}" ${st.real && hasReal() ? 'checked' : ''} ${hasReal() ? '' : 'disabled'}> Utiliser les prénoms et les pas réels du challenge${hasReal() ? '' : ' (aucun pas saisi)'}</label>
    <label class="fl2" style="margin-top:10px">Titre de la fiche<input class="in" data-exk="titre" data-mat="${mat}" value="${esc(st.titre)}" placeholder="${esc(`Fiche d’exercices – ${MATIERES[mat]} – ${st.niv}`)}" maxlength="90"></label>
    <div class="row" style="margin-top:14px"><button class="btn gold" data-act="ex-gen" data-mat="${mat}" ${all.length ? '' : 'disabled'}>${st.out ? 'Mettre à jour la fiche' : 'Générer la fiche'}</button>
      ${st.out ? `<button class="btn ghost" data-act="ex-new" data-mat="${mat}">Nouvelles valeurs</button>` : ''}</div>
    ${st.msg ? `<p class="muted" role="status" style="margin:10px 0 0">${esc(st.msg)}</p>` : ''}
  </section>`;
  return `<div class="exgrid">${form}<section class="panel exprev">${st.out ? sheetHTML(mat, st) : `<div class="empty"><strong>Aperçu de la fiche</strong>Choisis le niveau et les notions, puis clique sur « Générer la fiche ».</div>`}</section></div>`;
}
function sheetHTML(mat, st){
  return `<div class="prevbar"><strong>Aperçu</strong><span class="row"><label class="chk2" style="margin:0"><input type="checkbox" data-exk="show" data-mat="${mat}" ${st.show ? 'checked' : ''}> Afficher le corrigé</label><button class="btn sm" data-act="ex-word" data-mat="${mat}">Télécharger en Word</button></span></div>
  <article class="sheet"><h2>${esc(sheetTitle(mat, st))}</h2><p class="smeta">${esc([state.prog && state.prog.etab, 'Niveau ' + st.niv, progRef(st.niv)].filter(Boolean).join(' · '))}</p>
  <p class="sname">Nom : …………………… Prénom : …………………… Classe : ……</p>
  ${st.out.map((x, i) => `<div class="exo"><h3>Exercice ${i + 1} – ${esc(x.titre)} <span class="tag">${esc(x.notion)}</span></h3>${blocksHTML(x.blocks)}
    <ol class="qlist">${x.qs.map(q => `<li>${esc(q.q)}${st.show ? `<div class="rep">${esc(q.rep)}</div>` : ''}</li>`).join('')}</ol></div>`).join('')}</article>`;
}
function sheetDocx(mat, st){
  const B = [{t: 'title', text: sheetTitle(mat, st)}, {t: 'meta', text: [state.prog && state.prog.etab, 'Niveau ' + st.niv, MATIERES[mat], progRef(st.niv)].filter(Boolean).join(' · ')}, {t: 'p', text: 'Nom : ………………………………   Prénom : ………………………………   Classe : ………'}];
  st.out.forEach((x, i) => {
    B.push({t: 'h1', text: `Exercice ${i + 1} – ${x.titre}`}, {t: 'meta', text: x.notion}, ...x.blocks);
    x.qs.forEach((q, k) => { B.push({t: 'q', n: k + 1, text: q.q}); if (st.lines) B.push({t: 'lines', n: q.lines}); });
  });
  if (st.corr){
    B.push({t: 'break'}, {t: 'title', text: 'Corrigé'}, {t: 'meta', text: sheetTitle(mat, st)});
    st.out.forEach((x, i) => { B.push({t: 'h2', text: `Exercice ${i + 1} – ${x.titre}`}); x.qs.forEach((q, k) => B.push({t: 'q', n: k + 1, text: q.rep})); });
  }
  return DOCX.build(B, {title: sheetTitle(mat, st), footer: 'CC2S Kit École · ' + MATIERES[mat] + ' · ' + st.niv});
}
function exGenerate(mat, fresh){
  const st = exState(mat); if (fresh) st.seed = newSeed();
  if (!st.notions.length){ st.msg = 'Coche au moins une notion.'; render(); return; }
  st.out = generateSheet(mat, {niv: st.niv, notions: st.notions, n: st.n, diff: st.diff, real: st.real && hasReal(), seed: st.seed}); st.msg = '';
  render();
}

/* — Paramètres › Programmes scolaires — */
function viewProg(){
  const w = canWrite && fullStaff(), dis = w ? '' : 'disabled', pg = state.prog || {};
  const mats = Object.keys(MATIERES).map(mat => `<section class="panel"><h2>${MATIERES[mat]}</h2>
    <div class="scroll"><table class="tbl progt"><thead><tr><th>Notion</th>${NIVEAUX.map(n => `<th class="c">${n}</th>`).join('')}</tr></thead><tbody>
    ${EXOS.filter(e => e.mat === mat).map(e => { const nv = exoNiv(e); return `<tr><td>${esc(e.notion)}${pg.niv && pg.niv[e.id] ? ' <span class="tag">modifié</span>' : ''}</td>${NIVEAUX.map(n => `<td class="c"><input type="checkbox" data-chg="prog-niv" data-id="${e.id}" data-niv="${n}" ${nv.includes(n) ? 'checked' : ''} ${dis} aria-label="${esc(e.notion)} en ${n}"></td>`).join('')}</tr>`; }).join('')}
    </tbody></table></div></section>`).join('');
  return `<div class="params">
    <section class="panel"><h2>Programmes scolaires</h2>
      <p class="muted" style="margin:0 0 14px">Les fiches suivent le programme officiel. Coche ici les niveaux où chaque notion est proposée, et indique la référence du programme : elle est imprimée en tête des fiches.</p>
      <label class="prow"><span><strong>Établissement</strong><small>Affiché en tête des fiches (facultatif).</small></span><input class="in" data-chg="prog-txt" data-k="etab" value="${esc(pg.etab || '')}" maxlength="120" ${dis} style="min-width:260px"></label>
      <label class="prow"><span><strong>Référence du programme – cycle 2</strong><small>CP, CE1, CE2.</small></span><input class="in" data-chg="prog-txt" data-k="ref2" value="${esc(pg.ref2 || '')}" placeholder="${esc(PROG_DEF[2])}" maxlength="120" ${dis} style="min-width:260px"></label>
      <label class="prow"><span><strong>Référence du programme – cycle 3</strong><small>CM1, CM2, 6e.</small></span><input class="in" data-chg="prog-txt" data-k="ref3" value="${esc(pg.ref3 || '')}" placeholder="${esc(PROG_DEF[3])}" maxlength="120" ${dis} style="min-width:260px"></label>
      <label class="prow"><span><strong>Référence du programme – cycle 4</strong><small>5e, 4e, 3e.</small></span><input class="in" data-chg="prog-txt" data-k="ref4" value="${esc(pg.ref4 || '')}" placeholder="${esc(PROG_DEF[4])}" maxlength="120" ${dis} style="min-width:260px"></label>
      ${w ? `<div class="row" style="margin-top:12px"><button class="btn ghost sm ${armed === 'prog-reset' ? 'armed' : ''}" data-act="prog-reset">${armed === 'prog-reset' ? 'Confirmer : revenir aux niveaux par défaut' : 'Niveaux par défaut'}</button></div>` : ''}
    </section>${mats}</div>`;
}

/* — Générateur de séances — */
ui.se = {fam: 'co', sport: '', age: 11, n: 24, dur: 60, lieu: '*', obj: 'dec', mat: Object.keys(MATERIEL), seed: newSeed(), out: null, msg: ''};
const SPORT_NAME = (fam, sp) => sp ? FAMILLES[fam].sports[sp] : FAMILLES[fam].nom;
function viewSeances(){
  const s2 = ui.se, F = FAMILLES[s2.fam];
  const form = `<section class="panel exform"><h2>Générateur de séances</h2>
    <p class="muted" style="margin:-6px 0 14px">Une séance prête à mettre en place : échauffement, apprentissage, jeu et retour au calme.</p>
    <div class="fgrid">
      <label class="fl2">Famille de sport<select class="in" data-sek="fam">${Object.entries(FAMILLES).map(([k, f]) => `<option value="${k}" ${s2.fam === k ? 'selected' : ''}>${esc(f.nom)}</option>`).join('')}</select></label>
      <label class="fl2">Sport<select class="in" data-sek="sport"><option value="">Au choix</option>${Object.entries(F.sports).map(([k, l]) => `<option value="${k}" ${s2.sport === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="fl2">Âge des participants<input class="in" type="number" min="3" max="99" data-sek="age" value="${s2.age}"></label>
      <label class="fl2">Nombre de participants<input class="in" type="number" min="1" max="60" data-sek="n" value="${s2.n}"></label>
      <label class="fl2">Durée<select class="in" data-sek="dur">${[30,45,60,90,120].map(d => `<option value="${d}" ${s2.dur === d ? 'selected' : ''}>${d} min</option>`).join('')}</select></label>
      <label class="fl2">Objectif<select class="in" data-sek="obj">${Object.entries(OBJECTIFS).map(([k, l]) => `<option value="${k}" ${s2.obj === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    </div>
    <div class="fl2">Lieu</div>
    <div class="seg" role="group" aria-label="Lieu" style="margin-bottom:12px">${[['int','Intérieur'],['ext','Extérieur'],['*','Peu importe']].map(([v, l]) => `<button data-act="se-lieu" data-v="${v}" aria-pressed="${s2.lieu === v}">${l}</button>`).join('')}</div>
    <div class="fl2">Matériel disponible <button class="link" data-act="se-matall">tout</button> · <button class="link" data-act="se-matnone">rien</button></div>
    <div class="nlist mats">${Object.entries(MATERIEL).map(([k, l]) => `<label class="ncheck"><input type="checkbox" data-sem="${k}" ${s2.mat.includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn gold" data-act="se-gen">${s2.out ? 'Mettre à jour la séance' : 'Générer la séance'}</button>${s2.out ? '<button class="btn ghost" data-act="se-new">Autre proposition</button>' : ''}</div>
    ${s2.msg ? `<p class="muted" role="status" style="margin:10px 0 0">${esc(s2.msg)}</p>` : ''}
  </section>`;
  return `<div class="exgrid">${form}<section class="panel exprev">${s2.out ? sessionHTML() : `<div class="empty"><strong>Aperçu de la séance</strong>Choisis tes critères puis clique sur « Générer la séance ».</div>`}</section></div>`;
}
const seTitle = () => `Séance – ${SPORT_NAME(ui.se.out.o.fam, ui.se.out.o.sport)}`;
const seMeta = o => [`${o.age} ans`, `${o.n} participant${o.n > 1 ? 's' : ''}`, `${o.dur} min`, o.lieu === 'int' ? 'Intérieur' : o.lieu === 'ext' ? 'Extérieur' : 'Intérieur ou extérieur', OBJECTIFS[o.obj]];
function sessionHTML(){
  const R2 = ui.se.out, o = R2.o, det = !!ui.se.det; let t0 = 0;
  return `<div class="prevbar"><strong>Aperçu</strong><span class="row"><label class="chk2"><input type="checkbox" data-sek="det" ${det ? 'checked' : ''}> Fiche détaillée</label><button class="btn sm" data-act="se-word">Télécharger en Word</button></span></div>
  <article class="sheet"><h2>${esc(seTitle())}</h2><p class="smeta">${esc(seMeta(o).join(' · '))}</p>
  ${R2.missing.length ? `<div class="note warn" style="margin-bottom:12px">Aucune activité ne correspond pour : ${esc(R2.missing.join(', '))}. Coche plus de matériel, change le lieu ou choisis « Au choix » pour le sport.</div>` : ''}
  <p><strong>Matériel à prévoir :</strong> ${esc(R2.mat.join(', ') || 'aucun')}</p>
  ${R2.plan.map(x => { const a = x.a, from = t0; t0 += x.min; const g = groupText(a, o.n); return `<div class="exo seexo"><h3>${esc(x.label)} · ${x.min} min <span class="tag">${from} → ${t0} min</span></h3>
    <p class="sename">${esc(a.n)}</p>
    <div class="seschema">${schemaSVG(a, o.n)}</div>
    <p><strong>Disposition de départ :</strong> ${esc(a.org)}${g ? ' ' + esc(g) : ''}</p>
    <p class="secons"><strong>Consigne :</strong> ${esc(det ? a.der : mainConsigne(a))}</p>
    ${det ? `<p><em>Consignes :</em></p><ul>${a.cons.map(cv => `<li>${esc(cv)}</li>`).join('')}</ul>
    <p><em>Critères de réussite :</em> ${esc(a.reus.join(' ; '))}</p>
    <p><em>Pour adapter :</em> plus difficile : ${esc(a.plus)} · plus facile : ${esc(a.moins)}</p>` : ''}
    ${a.secu ? `<p class="secu"><em>Sécurité :</em> ${esc(a.secu)}</p>` : ''}</div>`; }).join('')}
  </article>`;
}
async function sessionDocx(){
  const R2 = ui.se.out, o = R2.o, det = !!ui.se.det, B = [{t: 'title', text: seTitle()}, {t: 'meta', text: [state.prog && state.prog.etab, ...seMeta(o)].filter(Boolean).join(' · ')}];
  B.push({t: 'p', runs: [{text: 'Matériel : ', b: true}, {text: R2.mat.join(', ') || 'aucun'}]});
  let t0 = 0;
  for (const x of R2.plan){
    const a = x.a, from = t0; t0 += x.min; const g = groupText(a, o.n);
    B.push({t: 'h1', text: `${x.label} · ${x.min} min (${from} → ${t0} min)`}, {t: 'h2', text: a.n});
    const png = await svgToPng(schemaSVG(a, o.n), 420, 280); if (png) B.push({t: 'img', png, w: 420, h: 280, alt: 'Schéma : ' + a.n});
    B.push({t: 'p', runs: [{text: 'Disposition de départ : ', b: true}, {text: a.org + (g ? ' ' + g : '')}]}, {t: 'p', runs: [{text: 'Consigne : ', b: true}, {text: det ? a.der : mainConsigne(a)}]});
    if (det) B.push({t: 'h3', text: 'Consignes'}, {t: 'list', items: a.cons}, {t: 'h3', text: 'Critères de réussite'}, {t: 'list', items: a.reus}, {t: 'h3', text: 'Pour adapter'}, {t: 'list', items: [[{text: 'Plus difficile : ', b: true}, {text: a.plus}], [{text: 'Plus facile : ', b: true}, {text: a.moins}]]});
    if (a.secu) B.push({t: 'p', runs: [{text: 'Sécurité : ', b: true, color: 'C2362B'}, {text: a.secu}]});
  }
  return DOCX.build(B, {title: seTitle(), footer: 'CC2S Kit École · Générateur de séances'});
}
function seGenerate(fresh){
  const s2 = ui.se; if (fresh) s2.seed = newSeed();
  const o = {fam: s2.fam, sport: s2.sport, age: s2.age, n: s2.n, dur: s2.dur, lieu: s2.lieu, obj: s2.obj, mat: s2.mat.slice(), seed: s2.seed};
  s2.out = Object.assign(generateSession(o), {o}); s2.msg = ''; render();
}
/* — Événements des modules — */
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.exk){ const st = exState(t.dataset.mat), k = t.dataset.exk;
    if (k === 'niv'){ st.niv = t.value; st.notions = null; st.out = null; }
    else if (k === 'n') st.n = +t.value;
    else if (k === 'titre') st.titre = t.value.slice(0, 90);
    else st[k] = t.checked;
    if (st.out && ['n','real'].includes(k)) st.out = generateSheet(t.dataset.mat, {niv: st.niv, notions: st.notions, n: st.n, diff: st.diff, real: st.real && hasReal(), seed: st.seed});
    render(); return; }
  if (t.dataset.exn){ const st = exState(t.dataset.mat); st.notions = t.checked ? [...new Set([...st.notions, t.dataset.exn])] : st.notions.filter(x => x !== t.dataset.exn); if (!t.checked && !st.notions.length){ st.notions = [t.dataset.exn]; st.msg = 'Au moins une notion doit rester cochée.'; } render(); return; }
  if (t.dataset.sek){ const s2 = ui.se, k = t.dataset.sek;
    if (k === 'fam'){ s2.fam = t.value; s2.sport = ''; }
    else if (k === 'age') s2.age = Math.max(3, Math.min(99, Math.round(+t.value) || 11));
    else if (k === 'n') s2.n = Math.max(1, Math.min(60, Math.round(+t.value) || 24));
    else if (k === 'dur') s2.dur = +t.value;
    else if (k === 'det') s2.det = t.checked;
    else s2[k] = t.value;
    render(); return; }
  if (t.dataset.sem){ const s2 = ui.se; s2.mat = t.checked ? [...new Set([...s2.mat, t.dataset.sem])] : s2.mat.filter(x => x !== t.dataset.sem); return; }
  if (t.dataset.chg === 'prog-niv' && canWrite && fullStaff()){
    const e2 = exoById(t.dataset.id); if (!e2) return; state.prog = state.prog || {}; state.prog.niv = state.prog.niv || {};
    const cur = new Set(exoNiv(e2)); if (t.checked) cur.add(t.dataset.niv); else cur.delete(t.dataset.niv);
    const arr = NIVEAUX.filter(n => cur.has(n)); if (arr.join() === e2.niv.join()) delete state.prog.niv[e2.id]; else state.prog.niv[e2.id] = arr;
    touch(); render(); return; }
  if (t.dataset.chg === 'prog-txt' && canWrite && fullStaff()){ state.prog = state.prog || {}; state.prog[t.dataset.k] = t.value.trim().slice(0, 120); touch(); return; }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, mat = t.dataset.mat;
  switch (a){
    case 'ex-diff': { const st = exState(mat); st.diff = +t.dataset.v; if (st.out) st.out = generateSheet(mat, {niv: st.niv, notions: st.notions, n: st.n, diff: st.diff, real: st.real && hasReal(), seed: st.seed}); render(); break; }
    case 'ex-gen': exGenerate(mat, false); break;
    case 'ex-new': exGenerate(mat, true); break;
    case 'ex-word': { const st = exState(mat); if (!st.out) break; st.msg = await downloadBlob(fileSlug(sheetTitle(mat, st)) + '.docx', sheetDocx(mat, st)); render(); break; }
    case 'se-lieu': ui.se.lieu = t.dataset.v; render(); break;
    case 'se-matall': ui.se.mat = Object.keys(MATERIEL); render(); break;
    case 'se-matnone': ui.se.mat = []; render(); break;
    case 'se-gen': seGenerate(false); break;
    case 'se-new': seGenerate(true); break;
    case 'se-word': if (!ui.se.out) break; ui.se.msg = await downloadBlob(fileSlug(seTitle() + ' ' + ui.se.out.o.age + ' ans') + '.docx', await sessionDocx()); render(); break;
    case 'prog-reset': if (!canWrite || !fullStaff()) break; if (armed !== 'prog-reset'){ arm('prog-reset'); render(); break; } armed = null; state.prog = Object.assign({}, state.prog, {niv: {}}); touch(); render(); break;
  }
});


/* ---------- Avatars, phrases de profil et médailles ---------- */
const HEX = /^#[0-9a-f]{6}$/i;
function shade(hex, k){ const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = n >> 8 & 255, b = n & 255; const f = v => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)))); return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join(''); }
const eyes = (y = 58, dx = 10, r = 3.6) => `<circle cx="${60 - dx}" cy="${y}" r="${r}" fill="#1B1B1B"/><circle cx="${60 + dx}" cy="${y}" r="${r}" fill="#1B1B1B"/><circle cx="${61 - dx}" cy="${y - 1.4}" r="1.2" fill="#fff"/><circle cx="${61 + dx}" cy="${y - 1.4}" r="1.2" fill="#fff"/>`;
const cheeks = (y = 68) => `<circle cx="42" cy="${y}" r="4" fill="#FF8FA3" opacity=".45"/><circle cx="78" cy="${y}" r="4" fill="#FF8FA3" opacity=".45"/>`;
const ANIMAUX = {
  pingouin: {nom: 'Pingouin', c: '#263A4F', body: c => `<ellipse cx="60" cy="122" rx="34" ry="28" fill="${c}"/><ellipse cx="60" cy="124" rx="20" ry="22" fill="#fff"/>`,
    head: c => `<circle cx="60" cy="58" r="30" fill="${c}"/><ellipse cx="52" cy="62" rx="11" ry="14" fill="#fff"/><ellipse cx="68" cy="62" rx="11" ry="14" fill="#fff"/>${eyes(59, 8, 3.4)}<path d="M53 67 L67 67 L60 76 Z" fill="#F59E0B"/>${cheeks(71)}`},
  chat: {nom: 'Chat', c: '#F2A65A', ears: c => `<path d="M33 46 L38 16 L56 33 Z" fill="${c}"/><path d="M87 46 L82 16 L64 33 Z" fill="${c}"/><path d="M38 38 L40 23 L50 32 Z" fill="#FFB3C1"/><path d="M82 38 L80 23 L70 32 Z" fill="#FFB3C1"/>`,
    head: c => `<circle cx="60" cy="58" r="30" fill="${c}"/>${eyes(57, 10, 3.6)}<path d="M57 65 L63 65 L60 69 Z" fill="#E87A90"/><path d="M60 69 Q56 74 52 71 M60 69 Q64 74 68 71" stroke="#5B3A29" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M30 64 L45 66 M30 70 L45 69 M90 64 L75 66 M90 70 L75 69" stroke="#5B3A29" stroke-width="1.2" opacity=".6"/>${cheeks(66)}`},
  chien: {nom: 'Chien', c: '#C68B59', head: c => `<circle cx="60" cy="58" r="30" fill="${c}"/><ellipse cx="60" cy="69" rx="15" ry="11" fill="${shade(c, .55)}"/>${eyes(55, 10, 3.6)}<ellipse cx="60" cy="64" rx="5.5" ry="4" fill="#1B1B1B"/><path d="M57 73 Q60 80 63 73 Z" fill="#E87A90"/>`,
    after: c => `<ellipse cx="31" cy="58" rx="9" ry="19" fill="${shade(c, -.35)}" transform="rotate(14 31 58)"/><ellipse cx="89" cy="58" rx="9" ry="19" fill="${shade(c, -.35)}" transform="rotate(-14 89 58)"/>`},
  ours: {nom: 'Ours', c: '#8B5E3C', ears: c => `<circle cx="36" cy="34" r="11" fill="${c}"/><circle cx="84" cy="34" r="11" fill="${c}"/><circle cx="36" cy="34" r="5.5" fill="${shade(c, .45)}"/><circle cx="84" cy="34" r="5.5" fill="${shade(c, .45)}"/>`,
    head: c => `<circle cx="60" cy="58" r="30" fill="${c}"/><ellipse cx="60" cy="68" rx="13" ry="10" fill="${shade(c, .5)}"/>${eyes(55, 11, 3.6)}<ellipse cx="60" cy="64" rx="5" ry="3.6" fill="#1B1B1B"/><path d="M60 68 L60 72 M55 73 Q60 76 65 73" stroke="#1B1B1B" stroke-width="1.5" fill="none" stroke-linecap="round"/>`},
  renard: {nom: 'Renard', c: '#E8762C', ears: c => `<path d="M32 44 L36 12 L55 31 Z" fill="${c}"/><path d="M88 44 L84 12 L65 31 Z" fill="${c}"/><path d="M36 22 L37 13 L44 20 Z" fill="#2B1B12"/><path d="M84 22 L83 13 L76 20 Z" fill="#2B1B12"/>`,
    head: c => `<circle cx="60" cy="58" r="30" fill="${c}"/><path d="M31 60 Q44 66 60 82 Q76 66 89 60 Q86 80 60 88 Q34 80 31 60 Z" fill="#fff"/>${eyes(56, 11, 3.4)}<ellipse cx="60" cy="72" rx="4.5" ry="3.4" fill="#1B1B1B"/>`},
  lapin: {nom: 'Lapin', c: '#E4DCEF', ears: c => `<ellipse cx="47" cy="22" rx="8" ry="22" fill="${c}"/><ellipse cx="73" cy="22" rx="8" ry="22" fill="${c}"/><ellipse cx="47" cy="23" rx="4" ry="16" fill="#FFB3C1"/><ellipse cx="73" cy="23" rx="4" ry="16" fill="#FFB3C1"/>`,
    head: c => `<circle cx="60" cy="60" r="29" fill="${c}"/>${eyes(57, 10, 3.6)}<path d="M57 65 L63 65 L60 68.5 Z" fill="#E87A90"/><rect x="56.5" y="70" width="7" height="7" rx="1.5" fill="#fff" stroke="#C9BFD6"/><path d="M60 70 L60 77" stroke="#C9BFD6"/>${cheeks(67)}`},
  panda: {nom: 'Panda', c: '#1F2933', ears: c => `<circle cx="36" cy="34" r="11" fill="${c}"/><circle cx="84" cy="34" r="11" fill="${c}"/>`,
    head: c => `<circle cx="60" cy="58" r="30" fill="#FAFAFA"/><ellipse cx="49" cy="58" rx="7.5" ry="9.5" fill="${c}" transform="rotate(-25 49 58)"/><ellipse cx="71" cy="58" rx="7.5" ry="9.5" fill="${c}" transform="rotate(25 71 58)"/><circle cx="50" cy="57" r="3" fill="#fff"/><circle cx="70" cy="57" r="3" fill="#fff"/><ellipse cx="60" cy="68" rx="4.5" ry="3.2" fill="${c}"/><path d="M55 74 Q60 77 65 74" stroke="${c}" stroke-width="1.6" fill="none" stroke-linecap="round"/>${cheeks(70)}`},
  grenouille: {nom: 'Grenouille', c: '#4CAF50', ears: c => `<circle cx="43" cy="36" r="12" fill="${c}"/><circle cx="77" cy="36" r="12" fill="${c}"/><circle cx="43" cy="35" r="8" fill="#fff"/><circle cx="77" cy="35" r="8" fill="#fff"/><circle cx="44" cy="36" r="4" fill="#1B1B1B"/><circle cx="76" cy="36" r="4" fill="#1B1B1B"/>`,
    head: c => `<ellipse cx="60" cy="62" rx="34" ry="26" fill="${c}"/><path d="M40 66 Q60 84 80 66" stroke="#1E4D22" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="54" cy="58" r="1.3" fill="#1E4D22"/><circle cx="66" cy="58" r="1.3" fill="#1E4D22"/>${cheeks(68)}`},
  lion: {nom: 'Lion', c: '#E0A030', ears: c => `<circle cx="60" cy="58" r="42" fill="${shade(c, -.38)}"/>${Array.from({length: 12}, (_, i) => { const a = i / 12 * Math.PI * 2; return `<circle cx="${(60 + Math.cos(a) * 40).toFixed(1)}" cy="${(58 + Math.sin(a) * 40).toFixed(1)}" r="9" fill="${shade(c, -.38)}"/>`; }).join('')}`,
    head: c => `<circle cx="60" cy="58" r="29" fill="${c}"/><circle cx="38" cy="36" r="6" fill="${c}"/><circle cx="82" cy="36" r="6" fill="${c}"/><ellipse cx="60" cy="69" rx="13" ry="10" fill="${shade(c, .5)}"/>${eyes(55, 10, 3.5)}<path d="M55 63 L65 63 L60 68 Z" fill="#6B3E1E"/><path d="M60 68 L60 72 M55 73 Q60 76 65 73" stroke="#6B3E1E" stroke-width="1.5" fill="none" stroke-linecap="round"/>`},
  hibou: {nom: 'Hibou', c: '#8D6E63', ears: c => `<path d="M34 40 L36 18 L50 32 Z" fill="${c}"/><path d="M86 40 L84 18 L70 32 Z" fill="${c}"/>`,
    head: c => `<circle cx="60" cy="58" r="30" fill="${c}"/><circle cx="48" cy="56" r="11" fill="#fff" stroke="#F5B700" stroke-width="3"/><circle cx="72" cy="56" r="11" fill="#fff" stroke="#F5B700" stroke-width="3"/><circle cx="48" cy="57" r="5" fill="#1B1B1B"/><circle cx="72" cy="57" r="5" fill="#1B1B1B"/><circle cx="49.5" cy="55" r="1.6" fill="#fff"/><circle cx="73.5" cy="55" r="1.6" fill="#fff"/><path d="M56 66 L64 66 L60 74 Z" fill="#F59E0B"/>`,
    body: c => `<ellipse cx="60" cy="122" rx="34" ry="28" fill="${c}"/><ellipse cx="60" cy="122" rx="20" ry="22" fill="${shade(c, .5)}"/><path d="M52 104 l4 4 l4 -4 l4 4 l4 -4 M50 112 l4 4 l4 -4 l4 4 l4 -4 l4 4" stroke="${shade(c, -.2)}" stroke-width="1.5" fill="none"/>`}
};
const ACCESSOIRES = {
  aucun: {nom: 'Aucun', svg: () => ''},
  muscles: {nom: 'Musclé', svg: c => { const s2 = shade(c, .15), arm = (m) => `<g transform="${m}"><path d="M40 108 C 24 106, 16 94, 21 79" stroke="${s2}" stroke-width="13" fill="none" stroke-linecap="round"/><ellipse cx="25" cy="95" rx="10" ry="8" fill="${s2}"/><path d="M19 92 q5 -6 11 0" stroke="${shade(c, -.3)}" stroke-width="1.6" fill="none"/><circle cx="21" cy="77" r="7.5" fill="${s2}"/><rect x="9" y="73" width="24" height="4" rx="2" fill="#4A5560"/><rect x="5" y="67" width="6" height="16" rx="2" fill="#2B333B"/><rect x="31" y="67" width="6" height="16" rx="2" fill="#2B333B"/></g>`; return arm('') + arm('translate(120 0) scale(-1 1)'); }},
  lunettes: {nom: 'Lunettes de soleil', svg: () => `<rect x="41" y="51" width="16" height="11" rx="4" fill="#111"/><rect x="63" y="51" width="16" height="11" rx="4" fill="#111"/><path d="M57 55 L63 55 M41 55 L32 52 M79 55 L88 52" stroke="#111" stroke-width="2.4" stroke-linecap="round"/><path d="M44 54 l5 0" stroke="#fff" stroke-width="1.6" opacity=".7" stroke-linecap="round"/><path d="M66 54 l5 0" stroke="#fff" stroke-width="1.6" opacity=".7" stroke-linecap="round"/>`},
  casquette: {nom: 'Casquette', svg: () => `<path d="M31 42 Q34 20 60 19 Q86 20 89 42 Z" fill="#E4572E"/><path d="M60 19 L60 42" stroke="#B83F1F" stroke-width="1.4"/><circle cx="60" cy="19" r="2.6" fill="#B83F1F"/><path d="M84 40 Q102 38 106 45 Q92 49 80 45 Z" fill="#B83F1F"/>`},
  bandeau: {nom: 'Bandeau de sport', svg: () => `<path d="M31 40 Q60 30 89 40 L89 48 Q60 38 31 48 Z" fill="#E0457B"/><path d="M31 44 Q60 34 89 44" stroke="#fff" stroke-width="1.6" fill="none"/><path d="M88 44 l10 6 l-2 8 l-9 -9 Z" fill="#E0457B"/>`},
  couronne: {nom: 'Couronne', svg: () => `<path d="M40 30 L42 12 L51 22 L60 8 L69 22 L78 12 L80 30 Z" fill="#F5B700" stroke="#C98F00" stroke-width="1.5" stroke-linejoin="round"/><circle cx="60" cy="8" r="3" fill="#E0457B"/><circle cx="42" cy="12" r="2.4" fill="#3AA0E8"/><circle cx="78" cy="12" r="2.4" fill="#3AA0E8"/>`},
  ecouteurs: {nom: 'Casque audio', svg: () => `<path d="M28 60 Q28 22 60 22 Q92 22 92 60" stroke="#2B333B" stroke-width="5" fill="none"/><rect x="21" y="52" width="12" height="20" rx="5" fill="#E4572E"/><rect x="87" y="52" width="12" height="20" rx="5" fill="#E4572E"/>`},
  medaille: {nom: 'Médaille', svg: () => `<path d="M50 88 L56 104 L64 104 L70 88" fill="#3AA0E8"/><path d="M56 88 L60 100 L64 88" fill="#E4572E"/><circle cx="60" cy="108" r="9" fill="#F5B700" stroke="#C98F00" stroke-width="2"/><path d="M60 103 l1.6 3.4 3.7 .4 -2.8 2.5 .8 3.7 -3.3 -1.9 -3.3 1.9 .8 -3.7 -2.8 -2.5 3.7 -.4 Z" fill="#fff"/>`}
};
const FOURRURES = ['#263A4F','#F2A65A','#C68B59','#8B5E3C','#E8762C','#9AA5B1','#E4DCEF','#4CAF50','#E0A030','#8D6E63','#6B7FD7','#E0457B'];
const FONDS = ['#DCE8FF','#FFE8A3','#D7F5E3','#FFD9D2','#EBDDFF','#CDEFF5','#1E4FD8','#0F2231'];
const STATUTS = ['Toujours motivé·e','Pas à pas vers la victoire','Champion·ne du canapé','Devant la télé','Paresseux·se assumé·e','Je cours après les médailles','Marcheur·se de l’extrême','En mode turbo','Le sport, c’est la vie','Je fais de mon mieux','Objectif 10 000 pas','Rien ne m’arrête','Je compte sur mon équipe','Plutôt vélo que marche'];
function cleanAvatar(v){
  if (!v || typeof v !== 'object' || !ANIMAUX[v.a]) return null;
  return {a: v.a, c: HEX.test(v.c || '') ? v.c : ANIMAUX[v.a].c, x: ACCESSOIRES[v.x] ? v.x : 'aucun', bg: HEX.test(v.bg || '') ? v.bg : FONDS[0]};
}
function avatarSVG(v, size = 48, title){
  const av = cleanAvatar(v);
  if (!av) return `<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 120 120" role="img" aria-label="${esc(title || 'Sans avatar')}"><circle cx="60" cy="60" r="60" fill="#D3DEE6"/><circle cx="60" cy="48" r="20" fill="#9FB4C5"/><ellipse cx="60" cy="112" rx="34" ry="26" fill="#9FB4C5"/></svg>`;
  const A = ANIMAUX[av.a], c = av.c, uid2 = 'av' + Math.random().toString(36).slice(2, 8);
  const body = A.body ? A.body(c) : `<ellipse cx="60" cy="122" rx="34" ry="28" fill="${c}"/>`;
  const acc = ACCESSOIRES[av.x].svg(c), under = av.x === 'muscles' || av.x === 'medaille';
  return `<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 120 120" role="img" aria-label="${esc(title || A.nom)}"><defs><clipPath id="${uid2}"><circle cx="60" cy="60" r="60"/></clipPath></defs><g clip-path="url(#${uid2})"><rect width="120" height="120" fill="${av.bg}"/>${A.ears ? A.ears(c) : ''}${body}${under ? acc : ''}${A.head(c)}${A.after ? A.after(c) : ''}${under ? '' : acc}</g></svg>`;
}
/* — Médailles — */
const MEDALS = {
  first: {label: 'Premiers pas', desc: 'Première saisie de pas', col: '#3AA0E8', txt: '1'},
  d10k: {label: 'Journée 10 000', desc: '10 000 pas en une journée', col: '#14A38B', txt: '10k'},
  d20k: {label: 'Journée 20 000', desc: '20 000 pas en une journée', col: '#8E5BD0', txt: '20k'},
  wk7: {label: 'Semaine complète', desc: '7 jours de saisie d’affilée', col: '#E0457B', txt: '7j'},
  c100k: {label: '100 000 pas', desc: '100 000 pas au total', col: '#CD8B55', txt: '100k'},
  c500k: {label: '500 000 pas', desc: '500 000 pas au total', col: '#8FA3B3', txt: '500k'},
  c1m: {label: 'Millionnaire', desc: '1 million de pas au total', col: '#E3A600', txt: '1M'},
  or: {label: 'Vainqueur', desc: 'Équipe première d’un challenge', col: '#F5B700', txt: '1er'},
  argent: {label: 'Deuxième place', desc: 'Équipe deuxième d’un challenge', col: '#B8C4CE', txt: '2e'},
  bronze: {label: 'Troisième place', desc: 'Équipe troisième d’un challenge', col: '#CD8B55', txt: '3e'},
  legende: {label: 'Légende', desc: 'Premier du classement général', col: '#F5B700', txt: '★'}
};
function medalSVG(k, size = 56, locked){
  const m = MEDALS[k] || MEDALS.first, id = 'md' + Math.random().toString(36).slice(2, 8), col = locked ? '#C9D3DB' : m.col;
  if (k === 'legende' && !locked) return `<svg class="medal legend" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${esc(m.label)}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFE08A"/><stop offset=".35" stop-color="#F5B700"/><stop offset=".55" stop-color="#E0457B"/><stop offset=".75" stop-color="#8E5BD0"/><stop offset="1" stop-color="#3AA0E8"/><animateTransform attributeName="gradientTransform" type="rotate" values="0 .5 .5;360 .5 .5" dur="6s" repeatCount="indefinite"/></linearGradient></defs>
    <path d="M30 4 L42 30 L58 30 L70 4 Z" fill="#8E5BD0"/><path d="M42 4 L50 24 L58 4 Z" fill="#E0457B"/>
    <path d="M50 26 L59 44 L79 46 L64 60 L68 80 L50 70 L32 80 L36 60 L21 46 L41 44 Z" fill="url(#${id})" stroke="#FFF6D6" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="50" cy="56" r="9" fill="#fff" opacity=".9"/><text x="50" y="60.5" text-anchor="middle" font-size="12" font-weight="800" fill="#C98F00" font-family="Arial">★</text>
    <g fill="#fff"><circle cx="18" cy="30" r="2"><animate attributeName="opacity" values="0;1;0" dur="1.8s" repeatCount="indefinite"/></circle><circle cx="84" cy="34" r="2.4"><animate attributeName="opacity" values="1;0;1" dur="2.2s" repeatCount="indefinite"/></circle><circle cx="80" cy="84" r="1.8"><animate attributeName="opacity" values="0;1;0" dur="1.5s" repeatCount="indefinite"/></circle></g></svg>`;
  return `<svg class="medal ${locked ? 'locked' : ''}" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${esc(m.label)}${locked ? ' (à gagner)' : ''}"><defs><radialGradient id="${id}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${shade(col, .45)}"/><stop offset="1" stop-color="${col}"/></radialGradient></defs>
    <path d="M30 4 L42 34 L58 34 L70 4 Z" fill="${locked ? '#DDE4EA' : shade(col, -.25)}"/><path d="M42 4 L50 26 L58 4 Z" fill="${locked ? '#EEF2F5' : shade(col, .3)}"/>
    <circle cx="50" cy="62" r="30" fill="url(#${id})" stroke="${shade(col, -.3)}" stroke-width="3"/><circle cx="50" cy="62" r="22" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/>
    <text x="50" y="${m.txt.length > 3 ? 67 : 69}" text-anchor="middle" font-size="${m.txt.length > 3 ? 15 : 19}" font-weight="800" fill="${locked ? '#9FB0BE' : '#fff'}" font-family="Arial">${esc(m.txt)}</text></svg>`;
}

/* ---------- Profils, médailles, accueil, historique, course cycliste, tutoriel ---------- */
const prof = pid => (state.profiles || {})[pid] || null;
const myPid = () => studentMode() ? studentPid() : '';
const pById = id => state.players.find(p => p.id === id);
const avOf = (pid, size, ttl) => avatarSVG((prof(pid) || {}).av, size, ttl);
const daysOf = pid => Object.entries(state.steps[pid] || {}).sort((a, b) => a[0].localeCompare(b[0]));
const totalOf = pid => Object.values(state.steps[pid] || {}).reduce((a, b) => a + b, 0);
function generalRanking(){ return state.players.map(p => ({p, total: totalOf(p.id)})).sort((a, b) => b.total - a.total || byName(a.p.name, b.p.name)); }
function rankOf(pid){ const g = generalRanking(), i = g.findIndex(x => x.p.id === pid); return {rank: i + 1, of: g.length, total: i >= 0 ? g[i].total : 0}; }
function allTeamTotals(){ return state.teams.map(t => { const ps = state.players.filter(p => inTeam(p, t.id)), tot = ps.reduce((s2, p) => s2 + totalOf(p.id), 0); return {t, total: tot, n: ps.length, avg: ps.length ? tot / ps.length : 0, coef: ps.length ? tot / ps.length * (state.maxPlayers || 5) : 0}; }).filter(x => x.n); }
function streakOf(pid){
  const s2 = state.steps[pid] || {}; let d = todayISO(), n = 0;
  if (s2[d] == null) d = addDays(d, -1);
  while (s2[d] != null){ n++; d = addDays(d, -1); }
  return n;
}
function longestRun(pid){ const ds = daysOf(pid).map(x => x[0]); let best = 0, cur = 0, prev = ''; ds.forEach(d => { cur = prev && addDays(prev, 1) === d ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }); return best; }
const sumRange = (pid, from, n) => Array.from({length: n}, (_, i) => (state.steps[pid] || {})[addDays(from, i)] || 0);
function medalsOf(pid){
  const e = daysOf(pid), tot = e.reduce((a, x) => a + x[1], 0), mx = e.reduce((m, x) => Math.max(m, x[1]), 0), run = longestRun(pid);
  const auto = [['first', e.length > 0], ['d10k', mx >= 10000], ['d20k', mx >= 20000], ['wk7', run >= 7], ['c100k', tot >= 100000], ['c500k', tot >= 500000], ['c1m', tot >= 1000000]].map(([k, ok]) => ({k, ok}));
  const won = (state.medals || []).filter(m => m.pid === pid).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return {auto, won};
}

/* — Enregistrement du profil (avatar, phrase, amis) — */
async function saveProfile(pid, patch){
  const cur = Object.assign({av: null, st: '', fr: []}, prof(pid) || {}, patch);
  state.profiles = state.profiles || {}; state.profiles[pid] = cur;
  if (storage === 'local'){ touch(); return true; }
  if (mode === 'student' && student && sb){
    setStatus('Enregistrement…', 'busy');
    const r = await sb.rpc('student_save_profile', {p_token: student.token, p_avatar: cur.av, p_status: cur.st || '', p_friends: cur.fr || []});
    setStatus(r.error ? 'Échec de l’enregistrement' : 'Enregistré', r.error ? 'err' : 'ok');
    return !r.error;
  }
  return false;
}
async function resetProfile(pid){
  if (role !== 'admin') return;
  delete (state.profiles || {})[pid];
  if (storage === 'local'){ touch(); render(); return; }
  if (sb){ const r = await sb.from('profiles').delete().eq('player_id', pid); setStatus(r.error ? 'Échec de l’enregistrement' : 'Enregistré', r.error ? 'err' : 'ok'); }
  render();
}

/* — Course cycliste (classement animé) — */
function cyclist(col, head){
  return `<g class="bike"><g class="wheel"><circle cx="14" cy="-14" r="13" fill="none" stroke="#22303C" stroke-width="3"/><g class="spokes"><path d="M14 -27 L14 -1 M1 -14 L27 -14 M5 -23 L23 -5 M5 -5 L23 -23" stroke="#5B6B78" stroke-width="1.2"/></g></g>
    <g class="wheel"><circle cx="58" cy="-14" r="13" fill="none" stroke="#22303C" stroke-width="3"/><g class="spokes s2"><path d="M58 -27 L58 -1 M45 -14 L71 -14 M49 -23 L67 -5 M49 -5 L67 -23" stroke="#5B6B78" stroke-width="1.2"/></g></g>
    <path d="M14 -14 L32 -14 L46 -34 L24 -34 Z M32 -14 L24 -36 M46 -34 L58 -14 M44 -40 L50 -40" stroke="${col}" stroke-width="3.2" fill="none" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M20 -37 L30 -37" stroke="#22303C" stroke-width="3" stroke-linecap="round"/>
    <path d="M27 -40 L34 -26 L30 -15" stroke="#22303C" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M27 -41 L42 -55" stroke="${col}" stroke-width="10" stroke-linecap="round"/>
    <path d="M42 -54 L49 -41" stroke="#F2C9A5" stroke-width="4" stroke-linecap="round"/>
    ${head || `<circle cx="47" cy="-62" r="7.5" fill="#F2C9A5"/><path d="M39 -63 Q47 -74 55 -63 Z" fill="${col}" stroke="#fff" stroke-width="1"/>`}</g>`;
}
function raceSVG(items, o = {}){
  const L = items.slice(0, o.max || 8); if (!L.length) return '';
  const lh = o.compact ? 56 : 64, top = 48, H = top + L.length * lh + 14, x0 = 90, x1 = 930, max = Math.max(1, ...L.map(x => x.val));
  const lanes = L.map((x, i) => {
    const y = top + i * lh + lh - 10, X = x0 + (x.val / max) * (x1 - x0 - 10), lead = i === 0 && x.val > 0;
    const head = x.av !== undefined ? `<g transform="translate(36 -76)">${avatarSVG(x.av, 24, x.name).replace('<svg ', '<svg x="0" y="0" ')}</g>` : '';
    const lbl = X > 600 ? {x: -6, a: 'end'} : {x: 80, a: 'start'};
    return `<g class="lane"><rect x="0" y="${top + i * lh}" width="1000" height="${lh}" fill="${i % 2 ? 'var(--race-a)' : 'var(--race-b)'}"/>
      <path d="M${x0} ${y + 2} L${x1} ${y + 2}" stroke="var(--race-line)" stroke-width="2" stroke-dasharray="10 10"/>
      <text x="14" y="${y - 14}" class="rk-t">${i + 1}</text>
      <g class="rider" data-x="${X - 72}" data-y="${y}" style="transform:translate(${x0 - 72}px,${y}px)">${cyclist(x.col, head)}
        ${lead ? `<g transform="translate(36 -${head ? 96 : 92})"><path d="M0 12 L2 2 L7 7 L11 0 L15 7 L20 2 L22 12 Z" fill="#F5B700" stroke="#C98F00" stroke-width="1"/></g>` : ''}
        <text x="${lbl.x}" y="-34" text-anchor="${lbl.a}" class="rn">${esc(x.name.length > 22 ? x.name.slice(0, 21) + '…' : x.name)}</text>
        <text x="${lbl.x}" y="-16" text-anchor="${lbl.a}" class="rv">${fi(x.val)} ${uw()}</text></g></g>`;
  }).join('');
  const flag = Array.from({length: Math.ceil((H - top) / 10)}, (_, r) => [0, 1].map(q => `<rect x="${x1 + 8 + q * 10}" y="${top + r * 10}" width="10" height="10" fill="${(r + q) % 2 ? '#0F2231' : '#fff'}"/>`).join('')).join('');
  return `<svg class="race" viewBox="0 0 1000 ${H}" role="img" aria-label="${esc(o.label || 'Course du classement')} : ${esc(L.map((x, i) => `${i + 1}. ${x.name} ${fi(x.val)}`).join(', '))}">
    <rect x="${x0 - 4}" y="${top}" width="4" height="${H - top - 14}" fill="var(--race-line)"/>${lanes}${flag}<text x="${x1 + 18}" y="${top - 8}" text-anchor="middle" class="rv">ARRIVÉE</text></svg>`;
}
function animateRace(){
  const rs = $$('.rider[data-x]'); if (!rs.length) return;
  const fin = () => rs.forEach(g => { g.style.transform = `translate(${g.dataset.x}px,${g.dataset.y}px)`; });
  if (REDUCED){ fin(); return; }
  rs.forEach(g => g.classList.add('go'));
  requestAnimationFrame(() => requestAnimationFrame(fin));
  setTimeout(() => rs.forEach(g => g.classList.remove('go')), 2300);
}
ui.race = 'teams'; ui.rk = 'challenge';
function raceItems(kind){
  if (kind === 'players') return rankedPlayers(ui.rank.team).slice(0, 8).map(x => ({name: x.p.name, val: x.total, col: (teamIn(x.p) || {color: '#6B7C8C'}).color, av: (prof(x.p.id) || {}).av || null}));
  const key = basisKey(); return rankedTeams().slice(0, 8).map(x => ({name: x.t.name, val: x[key], col: x.t.color}));
}
function raceCard(){
  return `<section class="panel racecard"><div class="rchead"><h2>La course</h2><div class="seg" role="group" aria-label="Qui fait la course"><button data-act="race" data-v="teams" aria-pressed="${ui.race === 'teams'}">Équipes</button><button data-act="race" data-v="players" aria-pressed="${ui.race === 'players'}">Joueurs</button></div></div>
    <p class="muted" style="margin:0 0 10px">Plus il y a de ${ul()}, plus le cycliste avance. ${ui.race === 'teams' ? 'Critère : ' + esc(basisLabel()) + '.' : 'Les 8 premiers joueurs.'}</p>
    ${raceSVG(raceItems(ui.race)) || `<div class="empty"><strong>Pas encore de course</strong>Saisis des ${ul()} pour lancer les cyclistes.</div>`}</section>`;
}
const avMini = pid => `<span class="avm">${avOf(pid, 26)}</span>`;
const plink = p => `<button class="plink" data-act="prof" data-id="${p.id}">${avMini(p.id)}<span>${esc(p.name)}</span></button>`;
function viewRankX(){
  const stu = studentMode(), mine = myPid(), fr = mine ? ((prof(mine) || {}).fr || []) : [];
  const modes = [['challenge', 'Challenge'], ['general', 'Classement général'], ...(stu ? [['amis', 'Mes amis']] : [])];
  if (!modes.some(m => m[0] === ui.rk)) ui.rk = 'challenge';
  const seg = `<div class="seg rkseg" role="group" aria-label="Type de classement">${modes.map(([k, l]) => `<button data-act="rk" data-v="${k}" aria-pressed="${ui.rk === k}">${l}</button>`).join('')}</div>`;
  if (ui.rk === 'challenge'){ ui.noBar = true; const r = viewRank(); ui.noBar = false; return seg + `<div class="toolbar">${challengeBar()}${periodBar()}${basisBar()}</div>` + chGames() + raceCard() + r; }
  const g = generalRanking(), list = ui.rk === 'amis' ? g.filter(x => fr.includes(x.p.id) || x.p.id === mine) : g;
  return seg + `<section class="panel"><h2>${ui.rk === 'amis' ? 'Mes amis' : 'Classement général'} <small>${ui.rk === 'amis' ? 'toi et tes amis' : 'tous les joueurs, depuis le début'}</small></h2>
    ${ui.rk === 'amis' && !fr.length ? `<div class="empty"><strong>Pas encore d’amis</strong>Touche le nom d’un joueur pour voir son profil et l’ajouter à tes amis.</div>` : ''}
    ${list.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Rang</th><th>Joueur</th><th>Équipe</th><th class="r">Total</th></tr></thead><tbody>
    ${list.map(x => { const r = g.indexOf(x); return `<tr class="${x.p.id === mine ? 'meRow' : ''}"><td><span class="rk${rkClass(r)}">${r + 1}</span></td><td class="nm">${plink(x.p)}</td><td>${pTeamsOf(x.p).map(t => teamPill(t.id)).join(' ') || teamPill('')}</td><td class="r"><strong>${fi(x.total)}</strong></td></tr>`; }).join('')}</tbody></table></div>` : ''}</section>`;
}

/* — Accueil — */
ui.home = {day: 'today', msg: ''};
function worldProgress(km){
  const w = getWorld(), R = buildRoute(w), cs = w.cities; let i = 0; while (i < cs.length - 1 && R.cum[i + 1] <= km) i++;
  const done = km >= R.L, next = done ? null : cs[i + 1];
  return {L: R.L, km, pct: Math.min(100, km / R.L * 100), last: cs[i].name, next: next && next.name, left: next ? R.cum[i + 1] - km : 0, marks: R.cum.map((c, k) => ({pct: c / R.L * 100, name: cs[k].name, ok: km >= c}))};
}
function worldBar(team){
  const w = getWorld(), R = buildRoute(w), km = team.total * strideKm(w, R), wp = worldProgress(km);
  return `<div class="wbar"><div class="wtrack"><span style="width:${wp.pct.toFixed(1)}%;background:${team.t.color}"></span>${wp.marks.map(m => `<i class="${m.ok ? 'ok' : ''}" style="left:${m.pct.toFixed(1)}%" title="${esc(m.name)}"></i>`).join('')}</div>
    <p class="muted" style="margin:6px 0 0">${esc(team.t.name)} a parcouru <strong>${fi(km)} km</strong> sur ${fi(wp.L)} km. ${wp.next ? `Dernière étape : ${esc(wp.last)}. Prochaine : <strong>${esc(wp.next)}</strong> dans ${fi(wp.left)} km.` : 'Tour du monde terminé !'}</p></div>`;
}
function todayCard(pid){
  const day = ui.home.day === 'yest' ? addDays(todayISO(), -1) : todayISO(), v = (state.steps[pid] || {})[day], yv = (state.steps[pid] || {})[addDays(todayISO(), -1)];
  const lbl = dayLabel(day);
  return `<section class="panel today"><div class="tdh"><span class="tdi"><svg viewBox="0 0 24 24" aria-hidden="true">${IC.pas}</svg></span><div><h2>${ui.home.day === 'yest' ? 'Tes pas d’hier' : 'Tes pas d’aujourd’hui'}</h2><span class="muted" style="text-transform:capitalize">${esc(lbl)}</span></div></div>
    ${v != null && !ui.home.edit ? `<div class="tddone"><span class="tdv">${fi(v)}</span> <span>${ul()} enregistrés</span><button class="btn ghost sm" data-act="home-edit">Modifier</button></div>`
    : `<form class="tdform" id="home-form"><input class="in tdin" id="home-in" inputmode="numeric" autocomplete="off" placeholder="Ex. 8 500" value="${v != null ? fi(v) : ''}" aria-label="Nombre de ${ul()} du ${esc(lbl)}"><button class="btn big gold" type="submit">Valider</button></form>
      <div class="chips tdchips">${presets().map(n => `<button class="chip" data-act="home-chip" data-n="${n}">${fi(n)}</button>`).join('')}</div>`}
    ${ui.home.msg ? `<p class="tdmsg" role="status">${esc(ui.home.msg)}</p>` : ''}
    ${ui.home.day === 'today' && yv == null ? `<p class="tdyest">Tu n’as rien saisi hier. <button class="link" data-act="home-day" data-v="yest">Saisir les pas d’hier</button></p>` : ui.home.day === 'yest' ? `<p class="tdyest"><button class="link" data-act="home-day" data-v="today">Revenir à aujourd’hui</button></p>` : ''}
  </section>`;
}
function weekMini(pid){
  const ws = weekStartOf(todayISO(), state.weekStart), cur = sumRange(pid, ws, 7), prev = sumRange(pid, addDays(ws, -7), 7);
  const tc = cur.reduce((a, b) => a + b, 0), tp = prev.reduce((a, b) => a + b, 0), mx = Math.max(1, ...cur, ...prev);
  const ev = tp ? Math.round((tc - tp) / tp * 100) : null;
  return `<section class="panel"><h2>Ma semaine <small><button class="link" data-act="tab" data-tab="historique">Voir l’historique</button></small></h2>
    <div class="wkmini">${cur.map((v, i) => { const d = addDays(ws, i); return `<div class="wkd ${d === todayISO() ? 'now' : ''}" data-tip="${esc(dayLabel(d))} : ${fi(v)} ${uw()} (semaine précédente : ${fi(prev[i])})"><div class="wkb"><span class="pv" style="height:${(prev[i] / mx * 100).toFixed(1)}%"></span><span class="cv" style="height:${(v / mx * 100).toFixed(1)}%"></span></div><small>${DOW[parseISO(d).getDay()].slice(0, 3)}</small></div>`; }).join('')}</div>
    <p style="margin:10px 0 0"><strong>${fi(tc)} ${uw()}</strong> cette semaine${ev != null ? ` · <span class="${ev >= 0 ? 'up' : 'down'}">${ev >= 0 ? '▲ +' : '▼ '}${ev} %</span> par rapport à la semaine dernière` : ''}</p>
    <div class="lg"><span><i style="background:var(--c-cur)"></i>Cette semaine</span><span><i style="background:var(--c-prev)"></i>Semaine précédente</span></div></section>`;
}
function viewHome(){ return studentMode() ? homeStudent() : homeStaff(); }
function homeStudent(){
  const pid = studentPid(), p = pById(pid); if (!p) return '';
  const pr = prof(pid) || {}, rk = rankOf(pid), team = pTeamsOf(p)[0], at = allTeamTotals().sort((a, b) => b.coef - a.coef), tr = team ? at.findIndex(x => x.t.id === team.id) + 1 : 0;
  const md = medalsOf(pid), earned = [...md.won.map(m => m.k), ...md.auto.filter(x => x.ok).map(x => x.k)];
  return `<section class="hero"><button class="heroav" data-act="prof" data-id="${pid}" aria-label="Mon profil">${avOf(pid, 92)}</button><div><h2>Bonjour ${esc(firstName(p.name) || p.name)} !</h2>${pr.st ? `<p class="bubble">« ${esc(pr.st)} »</p>` : ''}<div class="row" style="gap:6px;margin-top:6px">${pTeamsOf(p).map(t => teamPill(t.id)).join('')}<span class="tag">Dossard ${p.bib}</span></div></div></section>
  ${todayCard(pid)}${stuGames(pid)}
  <div class="kpis"><div class="kpi"><span>Mon total</span><b>${fi(rk.total)}</b><small>${uw()}</small></div><div class="kpi"><span>Classement général</span><b>${rk.total ? rk.rank + (rk.rank === 1 ? 'er' : 'e') : '–'}</b><small>sur ${rk.of}</small></div>
    <div class="kpi"><span>Mon équipe</span><b>${tr ? tr + (tr === 1 ? 're' : 'e') : '–'}</b><small>${team ? esc(team.name) : 'sans équipe'}</small></div><div class="kpi"><span>Série en cours</span><b>${streakOf(pid)}</b><small>jour${streakOf(pid) > 1 ? 's' : ''} d’affilée</small></div></div>
  <div class="hgrid">${weekMini(pid)}
    <section class="panel"><h2>Mes médailles <small><button class="link" data-act="prof" data-id="${pid}">Voir mon profil</button></small></h2>${earned.length ? `<div class="medrow">${earned.slice(0, 6).map(k => `<span title="${esc(MEDALS[k].label)}">${medalSVG(k, 54)}</span>`).join('')}</div><p class="muted" style="margin:8px 0 0">${earned.length} médaille${earned.length > 1 ? 's' : ''} gagnée${earned.length > 1 ? 's' : ''}.</p>` : '<p class="muted" style="margin:0">Saisis tes premiers pas pour gagner ta première médaille !</p>'}</section></div>
  ${team ? `<section class="panel"><h2>Le tour du monde de ton équipe</h2>${worldBar(at.find(x => x.t.id === team.id) || {t: team, total: 0})}</section>` : ''}
  ${raceCard()}`;
}
function homeStaff(){
  const pool = entryPool(), today = todayISO(), done = pool.filter(p => (state.steps[p.id] || {})[today] != null), pct = pool.length ? done.length / pool.length * 100 : 0;
  const teams = myTeams().map(t => ({t, ps: pool.filter(p => inTeam(p, t.id))})).filter(x => x.ps.length);
  const none = pool.filter(p => !pTeamsOf(p).length); if (none.length) teams.push({t: {id: '', name: 'Sans équipe', color: '#9FB4C5'}, ps: none});
  const ws = weekStartOf(today, state.weekStart), wk = pool.reduce((s2, p) => s2 + sumRange(p.id, ws, 7).reduce((a, b) => a + b, 0), 0), lead = allTeamTotals().sort((a, b) => b.coef - a.coef)[0];
  return `<section class="hero" style="display:none"><div class="heroic"><svg viewBox="0 0 24 24" aria-hidden="true">${IC.challenge}</svg></div><div><h2>Bonjour !</h2><p class="muted" style="margin:2px 0 0;text-transform:capitalize">${esc(dayLabel(today))} · ${esc(ROLE_LBL[role] || '')}</p></div></section>
  <section class="panel today"><div class="tdh"><span class="tdi"><svg viewBox="0 0 24 24" aria-hidden="true">${IC.pas}</svg></span><div><h2>Saisies du jour</h2><span class="muted">${done.length} joueur${done.length > 1 ? 's' : ''} sur ${pool.length} ont saisi leurs ${ul()} aujourd’hui</span></div></div>
    <div class="pbar big"><span style="width:${pct.toFixed(1)}%"></span></div>
    ${pool.length ? `<div class="tdteams">${teams.map(x => { const miss = x.ps.filter(p => (state.steps[p.id] || {})[today] == null); return `<div class="tdteam" style="--c:${x.t.color}"><strong>${esc(x.t.name)}</strong> <span class="muted">${x.ps.length - miss.length}/${x.ps.length}</span>${miss.length ? `<div class="miss">${miss.slice(0, 14).map(p => `<button class="chip" data-act="home-goplayer" data-id="${p.id}" title="Saisir pour ${esc(p.name)}">${esc(firstName(p.name) || p.name)}</button>`).join('')}${miss.length > 14 ? `<span class="muted">+ ${miss.length - 14}</span>` : ''}</div>` : '<div class="ok">Tout le monde a saisi ✓</div>'}</div>`; }).join('')}</div>` : `<div class="empty"><strong>Aucun joueur</strong>${fullStaff() ? 'Ajoute des élèves dans Projets › Challenges pas › Élèves.' : ''}</div>`}
    ${canWrite ? `<div class="row" style="margin-top:14px"><button class="btn big gold" data-act="home-saisie">Saisir les ${ul()}</button><button class="btn ghost" data-act="tab" data-tab="classement">Voir le classement</button></div>` : ''}
  </section>
  <div class="kpis"><div class="kpi"><span>Cette semaine</span><b>${fi(wk)}</b><small>${uw()}</small></div><div class="kpi"><span>Moyenne par joueur</span><b>${fi(pool.length ? wk / pool.length : 0)}</b><small>${uw()} cette semaine</small></div><div class="kpi"><span>Joueurs</span><b>${pool.length}</b><small>${teams.length} équipe${teams.length > 1 ? 's' : ''}</small></div><div class="kpi"><span>Équipe en tête</span><b class="kt">${lead ? esc(lead.t.name) : '–'}</b><small>${lead ? fi(lead.total) + ' ' + uw() : ''}</small></div></div>
  ${raceCard()}`;
}

/* — Historique — */
ui.hist = {pid: '', w: ''};
function viewHist(){
  const pool = studentMode() ? state.players.filter(p => p.id === studentPid()) : entryPool().slice().sort((a, b) => byName(a.name, b.name));
  if (!pool.length) return `<div class="panel"><div class="empty"><strong>Aucun joueur</strong>Ajoute d’abord des élèves.</div></div>`;
  const p = pool.find(x => x.id === ui.hist.pid) || pool[0]; ui.hist.pid = p.id;
  const ws = weekStartOf(ui.hist.w || todayISO(), state.weekStart), pws = addDays(ws, -7), cur = sumRange(p.id, ws, 7), prev = sumRange(p.id, pws, 7);
  const tc = cur.reduce((a, b) => a + b, 0), tp = prev.reduce((a, b) => a + b, 0), ev = tp ? (tc - tp) / tp * 100 : null, nd = cur.filter(v => v > 0).length, best = Math.max(...cur);
  const f = d => parseISO(d).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
  const weeks = Array.from({length: 8}, (_, i) => { const s2 = addDays(ws, -7 * (7 - i)); return {s: s2, v: sumRange(p.id, s2, 7).reduce((a, b) => a + b, 0)}; });
  return `${studentMode() ? '' : `<div class="row" style="margin-bottom:14px"><label class="fl2" style="flex-direction:row;align-items:center;gap:10px">Joueur <select class="in" data-chg="hist-p">${pool.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div>`}
  <section class="panel"><div class="daybar"><div class="daynav"><button class="btn ghost sm" data-act="hist-w" data-n="-1" aria-label="Semaine précédente">‹</button><span class="daylabel" style="text-transform:none">Semaine du ${esc(f(ws))} au ${esc(f(addDays(ws, 6)))}</span><button class="btn ghost sm" data-act="hist-w" data-n="1" aria-label="Semaine suivante">›</button>${ws === weekStartOf(todayISO(), state.weekStart) ? '' : '<button class="btn ghost sm" data-act="hist-w" data-n="0">Cette semaine</button>'}</div></div>
    <div class="kpis in"><div class="kpi"><span>Cette semaine</span><b>${fi(tc)}</b><small>${uw()}</small></div><div class="kpi"><span>Semaine précédente</span><b>${fi(tp)}</b><small>${uw()}</small></div>
      <div class="kpi"><span>Évolution</span><b class="${ev == null ? '' : ev >= 0 ? 'up' : 'down'}">${ev == null ? '–' : (ev >= 0 ? '▲ +' : '▼ ') + fi(ev) + ' %'}</b><small>${ev == null ? 'pas de semaine précédente' : ev >= 0 ? 'en hausse' : 'en baisse'}</small></div>
      <div class="kpi"><span>Moyenne par jour saisi</span><b>${fi(nd ? tc / nd : 0)}</b><small>meilleur jour : ${fi(best)}</small></div></div>
    <h3 style="margin:16px 0 6px">Jour par jour</h3>
    <div class="lg"><span><i style="background:var(--c-cur)"></i>Cette semaine</span><span><i style="background:var(--c-prev)"></i>Semaine précédente</span></div>
    ${dayChart(cur, prev, ws)}
    <details class="tview"><summary>Voir le tableau</summary><div class="scroll"><table class="tbl"><thead><tr><th>Jour</th><th class="r">Cette semaine</th><th class="r">Semaine précédente</th><th class="r">Écart</th></tr></thead><tbody>${cur.map((v, i) => `<tr><td style="text-transform:capitalize">${esc(dayLabel(addDays(ws, i)))}</td><td class="r">${fi(v)}</td><td class="r">${fi(prev[i])}</td><td class="r">${v - prev[i] >= 0 ? '+' : ''}${fi(v - prev[i])}</td></tr>`).join('')}</tbody></table></div></details>
    <h3 style="margin:18px 0 6px">Les 8 dernières semaines</h3>${weeksChart(weeks, ws)}
  </section>`;
}
function niceMax(v){ if (v <= 0) return 1000; const e = Math.pow(10, Math.floor(Math.log10(v))), m = v / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * e; }
function dayChart(cur, prev, ws){
  const W = 720, H = 260, l = 54, r = 10, t = 10, b = 30, mx = niceMax(Math.max(...cur, ...prev)), gw = (W - l - r) / 7, bw = Math.min(26, gw / 2 - 5);
  const y = v => t + (H - t - b) * (1 - v / mx);
  const grid = [0, .25, .5, .75, 1].map(k => `<line x1="${l}" x2="${W - r}" y1="${y(mx * k)}" y2="${y(mx * k)}" class="gl"/><text x="${l - 8}" y="${y(mx * k) + 4}" text-anchor="end" class="ax">${fi(mx * k)}</text>`).join('');
  const bar = (x, v, cls, tip) => { const h = Math.max(0, H - b - y(v)); return `<g class="hb" data-tip="${esc(tip)}"><rect x="${x - 4}" y="${t}" width="${bw + 8}" height="${H - b - t}" fill="transparent"/>${v > 0 ? `<path d="M${x} ${H - b} V${y(v) + Math.min(4, h)} q0 -4 4 -4 h${bw - 8} q4 0 4 4 V${H - b} Z" class="${cls}"/>` : ''}</g>`; };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pas par jour, cette semaine comparée à la semaine précédente">${grid}${cur.map((v, i) => { const d = addDays(ws, i), cx = l + gw * i + gw / 2; return bar(cx - bw - 1, prev[i], 'bp', `${dayLabel(addDays(ws, i - 7))} : ${fi(prev[i])} ${uw()}`) + bar(cx + 1, v, 'bc', `${dayLabel(d)} : ${fi(v)} ${uw()}`) + `<text x="${cx}" y="${H - 10}" text-anchor="middle" class="ax">${DOW[parseISO(d).getDay()].slice(0, 3)}</text>`; }).join('')}<line x1="${l}" x2="${W - r}" y1="${H - b}" y2="${H - b}" class="bl"/></svg>`;
}
function weeksChart(weeks, ws){
  const W = 720, H = 200, l = 54, r = 10, t = 22, b = 30, mx = niceMax(Math.max(...weeks.map(w => w.v))), gw = (W - l - r) / weeks.length, bw = Math.min(40, gw - 14), y = v => t + (H - t - b) * (1 - v / mx);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Total de pas des 8 dernières semaines">${[0, .5, 1].map(k => `<line x1="${l}" x2="${W - r}" y1="${y(mx * k)}" y2="${y(mx * k)}" class="gl"/><text x="${l - 8}" y="${y(mx * k) + 4}" text-anchor="end" class="ax">${fi(mx * k)}</text>`).join('')}
    ${weeks.map((w, i) => { const x = l + gw * i + (gw - bw) / 2, h = H - b - y(w.v), now = w.s === ws, lab = parseISO(w.s).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'}); return `<g class="hb" data-tip="Semaine du ${esc(lab)} : ${fi(w.v)} ${uw()}"><rect x="${x - 4}" y="${t}" width="${bw + 8}" height="${H - b - t}" fill="transparent"/>${w.v > 0 ? `<path d="M${x} ${H - b} V${y(w.v) + Math.min(4, h)} q0 -4 4 -4 h${bw - 8} q4 0 4 4 V${H - b} Z" class="bc ${now ? '' : 'dim'}"/>` : ''}${now ? `<text x="${x + bw / 2}" y="${y(w.v) - 6}" text-anchor="middle" class="vl">${fi(w.v)}</text>` : ''}</g><text x="${x + bw / 2}" y="${H - 10}" text-anchor="middle" class="ax">${esc(lab)}</text>`; }).join('')}<line x1="${l}" x2="${W - r}" y1="${H - b}" y2="${H - b}" class="bl"/></svg>`;
}

/* — Profil — */
ui.prof = '';
function viewProfile(){
  if (!studentMode() && !ui.prof) return viewStaffProfile();
  const pid = ui.prof || myPid(), p = pById(pid);
  if (!p) return `<div class="panel"><div class="empty"><strong>Profil introuvable</strong></div></div>`;
  const pr = prof(pid) || {}, own = pid === myPid(), mine = myPid(), myFr = mine ? ((prof(mine) || {}).fr || []) : [], isFr = myFr.includes(pid);
  const rk = rankOf(pid), e = daysOf(pid), md = medalsOf(pid), best = e.reduce((m, x) => Math.max(m, x[1]), 0);
  const back = `<button class="btn ghost sm" data-act="prof-back">‹ Retour</button>`;
  return `${own ? '' : back}<section class="panel profile" style="margin-top:${own ? 0 : 12}px"><div class="phead"><div class="pav">${avOf(pid, 132, p.name)}</div><div class="pinfo"><h2>${esc(p.name)}</h2>
    ${pr.st ? `<p class="bubble big">« ${esc(pr.st)} »</p>` : `<p class="muted">${own ? 'Choisis une phrase qui te définit.' : 'Pas encore de phrase.'}</p>`}
    <div class="row" style="gap:6px">${pTeamsOf(p).map(t => teamPill(t.id)).join('')}<span class="tag">Dossard ${p.bib}</span></div>
    <div class="row" style="margin-top:12px">${own ? `<button class="btn" data-act="ob-edit">Modifier mon avatar</button><button class="btn ghost" data-act="ob-status">Changer ma phrase</button>` : ''}
      ${mine && !own ? `<button class="btn ${isFr ? 'ghost' : ''}" data-act="friend" data-id="${pid}">${isFr ? 'Retirer de mes amis' : 'Ajouter en ami'}</button>` : ''}
      ${role === 'admin' && (pr.av || pr.st) ? `<button class="btn danger sm ${armed === 'rp' + pid ? 'armed' : ''}" data-act="prof-reset" data-id="${pid}">${armed === 'rp' + pid ? 'Confirmer la réinitialisation' : 'Réinitialiser l’avatar et la phrase'}</button>` : ''}</div></div></div>
    <div class="kpis in"><div class="kpi"><span>Total</span><b>${fi(rk.total)}</b><small>${uw()}</small></div><div class="kpi"><span>Classement général</span><b>${rk.total ? rk.rank + (rk.rank === 1 ? 'er' : 'e') : '–'}</b><small>sur ${rk.of}</small></div><div class="kpi"><span>Record en un jour</span><b>${fi(best)}</b><small>${uw()}</small></div><div class="kpi"><span>Série en cours</span><b>${streakOf(pid)}</b><small>jour${streakOf(pid) > 1 ? 's' : ''} · ${e.length} jours saisis</small></div></div>
  </section>
  <section class="panel"><h2>Médailles <small>${md.won.length + md.auto.filter(x => x.ok).length} gagnée(s)</small></h2>
    ${md.won.length ? `<div class="medgrid big">${md.won.map(m => `<div class="medc ${m.k === 'legende' ? 'leg' : ''}">${medalSVG(m.k, m.k === 'legende' ? 96 : 76)}<strong>${esc(MEDALS[m.k].label)}</strong><small>${esc(m.label || '')}</small></div>`).join('')}</div>` : ''}
    <div class="medgrid">${md.auto.filter(x => x.ok || own || isStaff()).map(x => `<div class="medc ${x.ok ? '' : 'off'}">${medalSVG(x.k, 60, !x.ok)}<strong>${esc(MEDALS[x.k].label)}</strong><small>${esc(MEDALS[x.k].desc)}</small></div>`).join('') || '<p class="muted">Aucune médaille pour l’instant.</p>'}</div></section>
  ${own ? `<section class="panel"><h2>Mes amis <small>${myFr.length}</small></h2>${myFr.length ? `<div class="frlist">${myFr.map(pById).filter(Boolean).map(f => `<button class="frc" data-act="prof" data-id="${f.id}">${avOf(f.id, 56)}<span>${esc(firstName(f.name) || f.name)}</span><small>${fi(totalOf(f.id))} ${uw()}</small></button>`).join('')}</div>` : '<p class="muted" style="margin:0">Touche le nom d’un joueur dans les classements pour voir son profil et l’ajouter à tes amis.</p>'}</section>` : ''}`;
}

/* — Médailles (administrateur) — */
function chList(){ return state.challenges.length ? state.challenges : [{id: '_all', name: 'Challenge'}]; }
function chStanding(cid){ const key = basisKey(); return allTeamTotals().filter(x => cid === '_all' || inChal(x.t, cid)).sort((a, b) => b[key] - a[key]); }
const seasonName = () => { const d = new Date(), y = d.getFullYear(); return d.getMonth() >= 7 ? `Saison ${y}-${y + 1}` : `Saison ${y - 1}-${y}`; };
ui.md = {season: ''};
function viewMedals(){
  const w = canWrite && role === 'admin', meds = state.medals || [], g = generalRanking().filter(x => x.total > 0);
  const legend = meds.filter(m => m.k === 'legende');
  return `<div class="params"><section class="panel"><h2>Médailles des challenges</h2><p class="muted" style="margin:0 0 12px">À la fin d’un challenge, remets les médailles : or, argent et bronze à tous les membres des trois premières équipes (critère : ${esc(basisLabel())}). Les médailles automatiques (premiers pas, 10 000 pas, semaine complète…) se gagnent toutes seules.</p>
    ${chList().map(c => { const st = chStanding(c.id).slice(0, 3), given = meds.filter(m => m.ch === c.id); return `<div class="mdch"><div><strong>${esc(c.name)}</strong>${given.length ? ` <span class="tag">médailles remises</span>` : ''}<div class="row" style="gap:8px;margin-top:6px">${st.map((x, i) => `<span class="mdpos">${medalSVG(['or','argent','bronze'][i], 30)} ${esc(x.t.name)}</span>`).join('') || '<span class="muted">Pas encore d’équipe classée</span>'}</div></div>
      ${w ? `<div class="row"><button class="btn sm gold ${armed === 'mg' + c.id ? 'armed' : ''}" data-act="med-give" data-id="${c.id}" ${st.length ? '' : 'disabled'}>${armed === 'mg' + c.id ? 'Confirmer' : given.length ? 'Remettre à nouveau' : 'Remettre les médailles'}</button>${given.length ? `<button class="btn danger sm" data-act="med-del" data-id="${c.id}">Retirer</button>` : ''}</div>` : ''}</div>`; }).join('')}</section>
    <section class="panel"><h2>Médaille Légende</h2><p class="muted" style="margin:0 0 12px">La médaille spéciale du premier du classement général (tous les joueurs).</p>
      <div class="row">${medalSVG('legende', 64)}<div>${g[0] ? `En tête actuellement : <strong>${esc(g[0].p.name)}</strong> avec ${fi(g[0].total)} ${uw()}` : 'Pas encore de joueur classé.'}</div></div>
      ${w ? `<div class="row" style="margin-top:12px"><input class="in" id="md-season" value="${esc(ui.md.season || seasonName())}" maxlength="40" aria-label="Nom de la saison"><button class="btn gold ${armed === 'mleg' ? 'armed' : ''}" data-act="med-legend" ${g[0] ? '' : 'disabled'}>${armed === 'mleg' ? 'Confirmer' : 'Remettre la médaille Légende'}</button></div>` : ''}
      ${legend.length ? `<ul class="list" style="margin-top:12px">${legend.map(m => `<li class="mdch"><span>${esc((pById(m.pid) || {name: '?'}).name)} · ${esc(m.label)}</span>${w ? `<button class="btn danger sm" data-act="med-rm" data-id="${m.id}">Retirer</button>` : ''}</li>`).join('')}</ul>` : ''}</section></div>`;
}

/* — Tutoriel et création d’avatar — */
ui.ob = null;
const OB_STU = [
  {t: 'Saisis tes pas chaque jour', d: 'Sur l’écran d’accueil, touche Challenge : tape ton nombre de pas du jour dans le grand champ et valide. Ça prend dix secondes !', i: 'pas'},
  {t: 'Suis la course', d: 'Dans Classements, chaque équipe est un cycliste : plus vous faites de pas, plus il avance. Ton rang reste affiché sur le côté de l’écran.', i: 'classement'},
  {t: 'Gagne des médailles', d: 'Premiers pas, journée à 10 000, semaine complète… et des médailles spéciales pour les équipes gagnantes. Elles s’affichent sur ton profil.', i: 'medal'},
  {t: 'Teste tes connaissances', d: 'Dans Santé, choisis un thème (nutrition, sommeil, écrans, émotions…) et fais le quiz pour devenir incollable.', i: 'sante'},
  {t: 'Fais-toi des amis', d: 'Touche le nom d’un joueur pour voir son profil, son avatar et ses médailles, et l’ajouter à tes amis.', i: 'users'}];
const OB_STAFF = [
  {t: 'Le menu', d: 'Cinq parties dans la barre de gauche : Accueil, APQ (vidéos et séances), Projets (challenges pas, santé, SRAV, cycles EPS), Générateur EPS & interdisciplinarités, Administration.', i: 'home'},
  {t: 'L’accueil', d: 'En haut, tes boutons d’accès rapide (vidéo APQ, dictée, problème…). En dessous, le tableau de bord des challenges : qui a saisi ses pas aujourd’hui, équipe par équipe.', i: 'pas'},
  {t: 'Challenges et comptes', d: 'Dans Projets › Challenges pas : saisie, classements, médailles, création des challenges, élèves, équipes, comptes et codes élèves.', i: 'users'},
  {t: 'Réglages', d: 'Administration › Boutons d’accès rapide : choisis le nombre et le rôle des boutons de l’accueil. Les fiches, routines et séances se téléchargent en Word.', i: 'medal'}];
const staffTutoKey = () => 'oiscl-tuto-staff-' + (me.id || 'local');
function maybeOnboard(){
  if (ui.ob || !loaded) return;
  if (studentMode() && studentPid() && !(student && student.kind === 'parent') && !(prof(studentPid()) || {}).av){
    const keys = Object.keys(ANIMAUX), a = keys[Math.floor(Math.random() * keys.length)];
    ui.ob = {mode: 'first', step: 'welcome', av: {a, c: ANIMAUX[a].c, x: 'aucun', bg: FONDS[Math.floor(Math.random() * 6)]}, st: '', tab: 'a', k: 0};
  } else if (mode === 'staff' && ['admin','referent','lecteur'].includes(role)){
    let seen = false; try { seen = !!localStorage.getItem(staffTutoKey()); } catch(e){ seen = true; }
    if (!seen) ui.ob = {mode: 'staff', step: 'tuto', k: 0};
  }
}
function obBody(){
  const o = ui.ob;
  if (o.step === 'welcome') return `<div class="obc"><span class="bib" aria-hidden="true"><i></i><i></i><i></i><i></i>CC2S Kit École</span><h2>Bienvenue ${esc(firstName((pById(studentPid()) || {}).name || ''))} !</h2><p>Avant de commencer, crée ton avatar : un animal, une couleur, un accessoire. C’est lui qui te représentera dans les classements.</p><div class="obav">${avatarSVG(o.av, 140)}</div></div>
    <div class="obf"><span></span><button class="btn big gold" data-act="ob-next" data-to="avatar">Créer mon avatar</button></div>`;
  if (o.step === 'avatar'){
    const tabs = [['a', 'Animal'], ['c', 'Couleur'], ['x', 'Accessoire'], ['bg', 'Fond']];
    const grid = o.tab === 'a' ? Object.entries(ANIMAUX).map(([k, A]) => `<button class="obopt ${o.av.a === k ? 'on' : ''}" data-act="ob-av" data-k="a" data-v="${k}" aria-pressed="${o.av.a === k}">${avatarSVG({a: k, c: k === o.av.a ? o.av.c : A.c, x: 'aucun', bg: o.av.bg}, 64)}<span>${esc(A.nom)}</span></button>`).join('')
      : o.tab === 'x' ? Object.entries(ACCESSOIRES).map(([k, X]) => `<button class="obopt ${o.av.x === k ? 'on' : ''}" data-act="ob-av" data-k="x" data-v="${k}" aria-pressed="${o.av.x === k}">${avatarSVG(Object.assign({}, o.av, {x: k}), 64)}<span>${esc(X.nom)}</span></button>`).join('')
      : (o.tab === 'c' ? FOURRURES : FONDS).map(c => `<button class="obsw ${(o.tab === 'c' ? o.av.c : o.av.bg) === c ? 'on' : ''}" style="--c:${c}" data-act="ob-av" data-k="${o.tab}" data-v="${c}" aria-label="Couleur ${c}" aria-pressed="${(o.tab === 'c' ? o.av.c : o.av.bg) === c}"></button>`).join('');
    return `<div class="obc"><h2>${o.mode === 'first' ? 'Ton avatar' : 'Modifier mon avatar'}</h2><div class="obav">${avatarSVG(o.av, 150)}</div>
      <div class="seg obtabs" role="tablist">${tabs.map(([k, l]) => `<button data-act="ob-tab" data-v="${k}" aria-pressed="${o.tab === k}">${l}</button>`).join('')}</div>
      <div class="obgrid ${o.tab === 'c' || o.tab === 'bg' ? 'sw' : ''}">${grid}</div></div>
      <div class="obf"><button class="btn ghost" data-act="ob-rand">Au hasard</button><span class="row">${o.mode === 'edit' ? '<button class="btn ghost" data-act="ob-close">Annuler</button><button class="btn gold" data-act="ob-save">Enregistrer</button>' : '<button class="btn gold" data-act="ob-next" data-to="statut">Continuer</button>'}</span></div>`;
  }
  if (o.step === 'statut') return `<div class="obc"><h2>Ta phrase</h2><p>Choisis une phrase qui te définit. Elle s’affiche sur ton profil, comme un statut.</p><div class="obav sm">${avatarSVG(o.av, 90)}${o.st ? `<span class="bubble">« ${esc(o.st)} »</span>` : ''}</div>
      <div class="stlist">${STATUTS.map(s2 => `<button class="chip ${o.st === s2 ? 'on' : ''}" data-act="ob-st" data-v="${esc(s2)}" aria-pressed="${o.st === s2}">${esc(s2)}</button>`).join('')}<button class="chip ${!o.st ? 'on' : ''}" data-act="ob-st" data-v="" aria-pressed="${!o.st}">Pas de phrase</button></div></div>
      <div class="obf">${o.mode === 'first' ? '<button class="btn ghost" data-act="ob-next" data-to="avatar">‹ Retour</button>' : '<button class="btn ghost" data-act="ob-close">Annuler</button>'}<button class="btn gold" data-act="${o.mode === 'first' ? 'ob-first-save' : 'ob-save'}">${o.mode === 'first' ? 'Continuer' : 'Enregistrer'}</button></div>`;
  const S = o.mode === 'staff' ? OB_STAFF : OB_STU, s2 = S[o.k], last = o.k === S.length - 1;
  return `<div class="obc tuto"><div class="tico"><svg viewBox="0 0 24 24" aria-hidden="true">${IC[s2.i]}</svg></div><p class="muted" style="margin:0">Tutoriel · ${o.k + 1} / ${S.length}</p><h2>${esc(s2.t)}</h2><p>${esc(s2.d)}</p><div class="dots">${S.map((_, i) => `<i class="${i === o.k ? 'on' : ''}"></i>`).join('')}</div></div>
    <div class="obf"><button class="btn ghost" data-act="ob-skip">Passer</button><span class="row">${o.k ? '<button class="btn ghost" data-act="ob-prev">‹</button>' : ''}<button class="btn gold" data-act="${last ? 'ob-done' : 'ob-k'}">${last ? 'C’est parti !' : 'Suivant'}</button></span></div>`;
}
function renderModal(){
  let m = $('#modal');
  if (!ui.ob){ if (m) m.remove(); return; }
  if (!m){ m = document.createElement('div'); m.id = 'modal'; m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); document.body.appendChild(m); }
  m.innerHTML = `<div class="mbox">${obBody()}</div>`;
}
function obFinish(){
  if (ui.ob && ui.ob.mode === 'staff'){ try { localStorage.setItem(staffTutoKey(), '1'); } catch(e){} }
  ui.ob = null; render();
}

/* — Barre latérale droite : mon classement — */
function renderRail(){
  const el = $('#rail'), app = $('#app'); if (!el) return;
  const on = loaded && (mode === 'staff' || mode === 'student') && state.players.length > 0 && !(studentMode() && !studentPid()) && ui.tab !== 'accueil' && (studentMode() || ['u-teams','u-compose','p-challenges','pas','k-feuilles','classement','podium','historique','medailles','d-pas'].includes(ui.tab));
  app.classList.toggle('rail-on', on); el.hidden = !on; if (!on){ el.innerHTML = ''; return; }
  const g = generalRanking();
  if (studentMode()){
    const pid = studentPid(), i = g.findIndex(x => x.p.id === pid), p = pById(pid), team = pTeamsOf(p)[0], at = allTeamTotals().sort((a, b) => b.coef - a.coef), tr = team ? at.findIndex(x => x.t.id === team.id) + 1 : 0;
    const around = g.slice(Math.max(0, i - 2), Math.min(g.length, i + 3)), fr = ((prof(pid) || {}).fr || []), frs = g.filter(x => fr.includes(x.p.id)).slice(0, 4);
    el.innerHTML = `<h3>Mon classement</h3><div class="railrk"><span class="big">${g[i] && g[i].total ? i + 1 : '–'}<sup>${g[i] && g[i].total ? (i === 0 ? 'er' : 'e') : ''}</sup></span><span>sur ${g.length}<br><small>classement général</small></span></div>
      ${team ? `<p class="railteam" style="--c:${team.color}">${esc(team.name)} : <strong>${tr}${tr === 1 ? 're' : 'e'}</strong> sur ${at.length} équipes</p>` : ''}
      <ol class="raillist">${around.map(x => { const k = g.indexOf(x); return `<li class="${x.p.id === pid ? 'me' : ''}"><span class="n">${k + 1}</span><button class="plink" data-act="prof" data-id="${x.p.id}">${avMini(x.p.id)}<span>${esc(x.p.id === pid ? 'Moi' : (firstName(x.p.name) || x.p.name))}</span></button><span class="v">${fi(x.total)}</span></li>`; }).join('')}</ol>
      ${frs.length ? `<h3 style="margin-top:18px">Mes amis</h3><ol class="raillist">${frs.map(x => `<li><span class="n">${g.indexOf(x) + 1}</span><button class="plink" data-act="prof" data-id="${x.p.id}">${avMini(x.p.id)}<span>${esc(firstName(x.p.name) || x.p.name)}</span></button><span class="v">${fi(x.total)}</span></li>`).join('')}</ol>` : ''}
      <button class="link" data-act="tab" data-tab="classement" style="margin-top:12px">Voir tous les classements</button>`;
  } else {
    const at = allTeamTotals().sort((a, b) => b.coef - a.coef).slice(0, 3);
    el.innerHTML = `<h3>En tête</h3><ol class="raillist">${g.slice(0, 5).map((x, k) => `<li><span class="n">${k + 1}</span><button class="plink" data-act="prof" data-id="${x.p.id}">${avMini(x.p.id)}<span>${esc(x.p.name)}</span></button><span class="v">${fi(x.total)}</span></li>`).join('')}</ol>
      ${at.length ? `<h3 style="margin-top:18px">Équipes</h3><ol class="raillist">${at.map((x, k) => `<li><span class="n">${k + 1}</span><span class="tdot" style="background:${x.t.color}"></span><span class="tn">${esc(x.t.name)}</span><span class="v">${fi(x.total)}</span></li>`).join('')}</ol>` : ''}
      <button class="link" data-act="tab" data-tab="classement" style="margin-top:12px">Voir le classement</button>`;
  }
}

/* — Infobulles des graphiques — */
document.addEventListener('mouseover', e => {
  const t = e.target.closest && e.target.closest('[data-tip]'); let tip = $('#tip');
  if (!t){ if (tip) tip.hidden = true; return; }
  if (!tip){ tip = document.createElement('div'); tip.id = 'tip'; tip.className = 'tip'; document.body.appendChild(tip); }
  tip.textContent = t.dataset.tip; tip.hidden = false;
});
document.addEventListener('mousemove', e => { const tip = $('#tip'); if (tip && !tip.hidden){ tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; } });

/* — Événements — */
function homeSave(val){
  const pid = studentPid(), day = ui.home.day === 'yest' ? addDays(todayISO(), -1) : todayISO();
  if (!pid || !canWrite) return;
  const n = parseSteps(val); if (n == null || n > 100000){ ui.home.msg = 'Écris un nombre de pas valide (par exemple 8 500).'; render(); return; }
  const first = (state.steps[pid] || {})[day] == null;
  setSteps(pid, day, n); ui.home.edit = false;
  ui.home.msg = n >= 10000 ? `Bravo ! ${fi(n)} ${ul()} : super journée !` : `C’est noté : ${fi(n)} ${ul()}.`;
  if (ui.home.day === 'yest') ui.home.day = 'today';
  render();
  if (first && !REDUCED){ const b2 = $('.today'); if (b2){ const r = b2.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + 40, 70, ['#F5B700', '#1E4FD8', '#E0457B', '#14A38B']); } }
}
document.addEventListener('submit', e => { if (e.target.id === 'home-form'){ e.preventDefault(); homeSave(($('#home-in') || {}).value || ''); } });
document.addEventListener('change', e => { if (e.target && e.target.dataset && e.target.dataset.chg === 'hist-p'){ ui.hist.pid = e.target.value; render(); } });
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, id = t.dataset.id;
  switch (a){
    case 'race': ui.race = t.dataset.v; render(); break;
    case 'rk': ui.rk = t.dataset.v; render(); break;
    case 'prof': ui.profBack = ui.tab === 'profil' ? ui.profBack : ui.tab; ui.prof = id; go('profil'); break;
    case 'prof-back': go(ui.profBack || 'classement'); break;
    case 'friend': { const mine = myPid(); if (!mine || id === mine) break; const fr = new Set((prof(mine) || {}).fr || []); if (fr.has(id)) fr.delete(id); else fr.add(id); await saveProfile(mine, {fr: [...fr].slice(0, 50)}); render(); break; }
    case 'prof-reset': if (armed !== 'rp' + id){ arm('rp' + id); render(); break; } armed = null; resetProfile(id); break;
    case 'home-chip': homeSave(t.dataset.n); break;
    case 'home-edit': ui.home.edit = true; ui.home.msg = ''; render(); setTimeout(() => { const i = $('#home-in'); if (i){ i.focus(); i.select(); } }, 30); break;
    case 'home-day': ui.home.day = t.dataset.v; ui.home.edit = false; ui.home.msg = ''; render(); setTimeout(() => { const i = $('#home-in'); if (i) i.focus(); }, 30); break;
    case 'home-saisie': ui.entry.mode = 'manual'; ui.entry.date = todayISO(); go('pas'); break;
    case 'home-goplayer': ui.entry.mode = 'week'; ui.entry.pid = id; ui.entry.wdate = todayISO(); ui.entry.fG = ui.entry.fT = ui.entry.fC = ''; go('pas'); break;
    case 'hist-w': { const n = +t.dataset.n; ui.hist.w = n === 0 ? '' : addDays(weekStartOf(ui.hist.w || todayISO(), state.weekStart), 7 * n); render(); break; }
    case 'med-give': { if (role !== 'admin' || !canWrite) break; if (armed !== 'mg' + id){ arm('mg' + id); render(); break; } armed = null;
      const c = chList().find(x => x.id === id), st = chStanding(id).slice(0, 3), date = todayISO();
      state.medals = (state.medals || []).filter(m => m.ch !== id);
      st.forEach((x, i) => state.players.filter(p => inTeam(p, x.t.id)).forEach(p => state.medals.push({id: uid('m'), pid: p.id, k: ['or','argent','bronze'][i], label: `${c.name} · ${x.t.name}`, ch: id, date})));
      touch(); render(); break; }
    case 'med-del': if (role !== 'admin' || !canWrite) break; state.medals = (state.medals || []).filter(m => m.ch !== id); touch(); render(); break;
    case 'med-legend': { if (role !== 'admin' || !canWrite) break; const sn = (($('#md-season') || {}).value || seasonName()).trim().slice(0, 40); ui.md.season = sn; if (armed !== 'mleg'){ arm('mleg'); render(); break; } armed = null;
      const g = generalRanking().filter(x => x.total > 0); if (!g[0]) break; state.medals = (state.medals || []).filter(m => !(m.k === 'legende' && m.ch === 'legende:' + sn));
      state.medals.push({id: uid('m'), pid: g[0].p.id, k: 'legende', label: `${sn} · ${fi(g[0].total)} ${uw()}`, ch: 'legende:' + sn, date: todayISO()}); touch(); render(); break; }
    case 'med-rm': if (role !== 'admin' || !canWrite) break; state.medals = (state.medals || []).filter(m => m.id !== id); touch(); render(); break;
    case 'help': ui.ob = studentMode() ? {mode: 'tuto', step: 'tuto', k: 0} : {mode: 'staff', step: 'tuto', k: 0}; renderModal(); break;
    case 'ob-edit': { const pr = prof(myPid()) || {}; ui.ob = {mode: 'edit', step: 'avatar', av: Object.assign({}, cleanAvatar(pr.av) || {a: 'pingouin', c: ANIMAUX.pingouin.c, x: 'aucun', bg: FONDS[0]}), st: pr.st || '', tab: 'a'}; renderModal(); break; }
    case 'ob-status': { const pr = prof(myPid()) || {}; ui.ob = {mode: 'edit', step: 'statut', av: cleanAvatar(pr.av), st: pr.st || ''}; renderModal(); break; }
    case 'ob-next': ui.ob.step = t.dataset.to; renderModal(); break;
    case 'ob-tab': ui.ob.tab = t.dataset.v; renderModal(); break;
    case 'ob-av': { const k = t.dataset.k, v = t.dataset.v; ui.ob.av[k] = v; if (k === 'a') ui.ob.av.c = ANIMAUX[v].c; renderModal(); break; }
    case 'ob-rand': { const ks = Object.keys(ANIMAUX), xs = Object.keys(ACCESSOIRES), A = ks[Math.floor(Math.random() * ks.length)]; ui.ob.av = {a: A, c: Math.random() < .5 ? ANIMAUX[A].c : FOURRURES[Math.floor(Math.random() * FOURRURES.length)], x: xs[Math.floor(Math.random() * xs.length)], bg: FONDS[Math.floor(Math.random() * FONDS.length)]}; renderModal(); break; }
    case 'ob-st': ui.ob.st = t.dataset.v; renderModal(); break;
    case 'ob-first-save': { const o = ui.ob; await saveProfile(studentPid(), {av: cleanAvatar(o.av), st: o.st}); ui.ob = {mode: 'first', step: 'tuto', k: 0}; render(); break; }
    case 'ob-save': { const o = ui.ob, patch = {st: o.st}; if (o.step === 'avatar' || o.av) patch.av = cleanAvatar(o.av); await saveProfile(myPid(), patch); ui.ob = null; render(); break; }
    case 'ob-close': ui.ob = null; renderModal(); break;
    case 'ob-k': ui.ob.k++; renderModal(); break;
    case 'ob-prev': ui.ob.k = Math.max(0, ui.ob.k - 1); renderModal(); break;
    case 'ob-skip': case 'ob-done': obFinish(); break;
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.ob && ui.ob.mode !== 'first'){ obFinish(); } });

/* ---------- Module Santé : quiz par thème, à faire en ligne ou à imprimer ---------- */
const Q = (q, c, a, e, lv = 'tous') => ({q, c, a, e, lv});
const THEMES_SANTE = {
  nutrition: {nom: 'Nutrition', col: '#2E9E5B', desc: 'Bien manger et bien boire pour être en forme.', icon: '<path d="M12 7c-2-3-7-2-7 3 0 5 4 10 7 10s7-5 7-10c0-5-5-6-7-3z"/><path d="M12 7c0-2 1-4 3-4"/>', qs: [
    Q('Quelle boisson est la meilleure quand on a soif ?', ['L’eau', 'Le soda', 'Le sirop'], 0, 'L’eau ! C’est la seule boisson dont le corps a vraiment besoin.', 'pt'),
    Q('Lequel est un fruit ?', ['La pomme', 'Le fromage', 'Le pain'], 0, 'La pomme est un fruit. Il faut manger des fruits et des légumes tous les jours.', 'pt'),
    Q('Lequel donne de l’énergie pour courir longtemps ?', ['Les pâtes', 'Les bonbons', 'Le soda'], 0, 'Les pâtes, le riz et le pain donnent de l’énergie qui dure.', 'pt'),
    Q('Le matin, avant l’école, c’est bien de…', ['Prendre un petit-déjeuner', 'Ne rien manger', 'Manger des bonbons'], 0, 'Le petit-déjeuner donne de l’énergie pour la matinée.', 'pt'),
    Q('Le lait et le yaourt aident à avoir…', ['Des os solides', 'Les cheveux verts', 'Sommeil'], 0, 'Ils contiennent du calcium, bon pour les os et les dents.', 'pt'),
    Q('Combien de portions de fruits et légumes conseille-t-on de manger par jour ?', ['1', '3', 'Au moins 5', '10'], 2, 'Au moins 5 portions par jour (une portion, c’est à peu près la taille d’un poing). Frais, surgelés ou en conserve, ils comptent tous.'),
    Q('Quelle est la seule boisson indispensable ?', ['Le jus de fruits', 'L’eau', 'Le soda', 'Le sirop'], 1, 'L’eau est la seule boisson indispensable. Les jus et les sodas contiennent beaucoup de sucre.'),
    Q('Une canette de soda de 33 cl contient environ…', ['1 morceau de sucre', '3 morceaux de sucre', '7 morceaux de sucre', 'Aucun sucre'], 2, 'Environ 35 g de sucre, soit à peu près 7 morceaux.'),
    Q('Quels aliments donnent de l’énergie qui dure, utile pour le sport ?', ['Les bonbons', 'Les féculents (pâtes, riz, pain)', 'Les chips', 'Les sodas'], 1, 'Les féculents apportent des glucides complexes : l’énergie est libérée petit à petit.'),
    Q('Le Nutri-Score classe les aliments…', ['De 1 à 10', 'De A (vert) à E (rouge)', 'Du bronze à l’or', 'De 0 à 100'], 1, 'A en vert pour la meilleure qualité nutritionnelle, E en rouge pour la moins bonne. Il sert à comparer des produits d’une même famille.'),
    Q('Pourquoi le petit-déjeuner est-il important ?', ['Il remplace le déjeuner', 'Il donne de l’énergie pour la matinée', 'Il fait grandir plus vite', 'Il n’est pas important'], 1, 'Après la nuit, il recharge le corps en énergie pour être attentif et actif le matin.'),
    Q('Les protéines servent surtout à…', ['Construire et réparer les muscles', 'Donner un goût sucré', 'Remplacer l’eau', 'Rien du tout'], 0, 'On les trouve dans la viande, le poisson, les œufs, les légumes secs (lentilles, pois chiches) et les produits laitiers.'),
    Q('Quel aliment apporte beaucoup de calcium, utile pour les os ?', ['Le yaourt', 'Les frites', 'Le soda', 'Les bonbons'], 0, 'Les produits laitiers (lait, yaourt, fromage) sont riches en calcium.'),
    Q('Grignoter souvent entre les repas…', ['Aide à se concentrer', 'Peut déséquilibrer l’alimentation', 'Est obligatoire', 'N’a aucun effet'], 1, 'Le grignotage, souvent gras ou sucré, coupe l’appétit pour les repas. Un goûter à heure fixe, c’est différent.'),
    Q('Que veut dire « aliment ultra-transformé » ?', ['Un aliment très frais', 'Un produit industriel avec beaucoup d’additifs et d’ingrédients transformés', 'Un aliment bio', 'Un légume surgelé'], 1, 'Par exemple certains biscuits, sodas ou plats préparés. On conseille d’en limiter la consommation.', 'col')]},
  sommeil: {nom: 'Sommeil', col: '#5B6FD8', desc: 'Dormir assez pour grandir, apprendre et récupérer.', icon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>', qs: [
    Q('Pour être en forme, un enfant dort chaque nuit environ…', ['3 heures', '10 heures', '20 heures'], 1, 'Un enfant a besoin de beaucoup dormir : environ 10 à 12 heures.', 'pt'),
    Q('Avant de dormir, c’est mieux de…', ['Lire une histoire', 'Jouer à la tablette', 'Regarder la télé'], 0, 'Les écrans empêchent de bien s’endormir. Une histoire calme, c’est parfait !', 'pt'),
    Q('Quand on dort, le corps…', ['Se repose et grandit', 'Ne fait rien', 'Court'], 0, 'Pendant le sommeil, le corps se repose et grandit.', 'pt'),
    Q('Pour bien dormir, la chambre doit être…', ['Calme et sombre', 'Bruyante', 'Très éclairée'], 0, 'Le calme et le noir aident à s’endormir.', 'pt'),
    Q('Si on n’a pas assez dormi, on est…', ['Fatigué', 'Plus fort', 'Plus grand'], 0, 'Sans assez de sommeil, on est fatigué et on a du mal à apprendre.', 'pt'),
    Q('Combien d’heures par nuit un enfant de 6 à 12 ans devrait-il dormir ?', ['5 à 6 h', '7 h', '9 à 12 h', '14 à 16 h'], 2, 'Les spécialistes du sommeil recommandent 9 à 12 heures par nuit entre 6 et 12 ans.'),
    Q('Et un adolescent de 13 à 18 ans ?', ['5 à 6 h', '8 à 10 h', '12 à 14 h', '4 h'], 1, 'Entre 8 et 10 heures par nuit.', 'col'),
    Q('Les écrans juste avant de dormir…', ['Aident à s’endormir', 'Retardent l’endormissement', 'N’ont aucun effet', 'Font mieux rêver'], 1, 'La lumière des écrans et l’excitation des jeux ou des vidéos retardent l’endormissement. On conseille de les arrêter au moins 1 heure avant de dormir.'),
    Q('Pendant le sommeil, le corps…', ['Ne fait rien', 'Récupère, grandit, et le cerveau range ce qu’on a appris', 'S’arrête complètement', 'Oublie tout'], 1, 'L’hormone de croissance est surtout produite la nuit, et le sommeil aide à mémoriser.'),
    Q('Quel signe peut montrer un manque de sommeil ?', ['Être de bonne humeur toute la journée', 'Avoir du mal à se concentrer et s’énerver vite', 'Avoir plus d’énergie', 'Aucun signe'], 1, 'Fatigue, difficultés de concentration, irritabilité : ce sont des signes fréquents.'),
    Q('Pour bien dormir, la chambre doit être plutôt…', ['Chaude et éclairée', 'Calme, sombre et pas trop chaude', 'Bruyante', 'Pleine d’écrans allumés'], 1, 'Le calme, l’obscurité et une température fraîche (autour de 18 à 20 °C) favorisent le sommeil.'),
    Q('Faire du sport dans la journée…', ['Empêche de dormir', 'Aide à mieux dormir', 'N’a aucun effet', 'Oblige à faire la sieste'], 1, 'L’activité physique régulière améliore le sommeil, en évitant un effort très intense juste avant de se coucher.'),
    Q('Se coucher et se lever à des heures régulières…', ['N’a aucun intérêt', 'Aide l’horloge interne du corps', 'Fait grossir', 'Fatigue davantage'], 1, 'Des horaires réguliers, même le week-end, aident à s’endormir plus facilement.'),
    Q('Les boissons au cola ou énergisantes le soir…', ['Aident à dormir', 'Contiennent de la caféine qui empêche de dormir', 'Sont conseillées aux sportifs', 'Ne contiennent pas de sucre'], 1, 'La caféine est un excitant. Les boissons énergisantes sont déconseillées aux enfants et aux adolescents.', 'col')]},
  activite: {nom: 'Activité physique', col: '#1E4FD8', desc: 'Bouger chaque jour : pourquoi et comment.', icon: '<circle cx="14" cy="5" r="2"/><path d="M13 8l-3 5 4 2 1 5M10 13l-4 1M13.5 8.5l4 2.5"/>', qs: [
    Q('Bouger tous les jours, c’est…', ['Bon pour la santé', 'Mauvais pour la santé', 'Interdit'], 0, 'Bouger chaque jour rend le corps et le cœur plus forts.', 'pt'),
    Q('Quand on court, le cœur bat…', ['Plus vite', 'Moins vite', 'Il s’arrête'], 0, 'Quand on fait un effort, le cœur bat plus vite.', 'pt'),
    Q('Avant de faire du sport, on…', ['S’échauffe', 'Dort', 'Mange un gâteau'], 0, 'L’échauffement prépare le corps et évite de se faire mal.', 'pt'),
    Q('Quel jeu fait bouger ?', ['Le chat perché', 'Un dessin animé', 'Un puzzle'], 0, 'Le chat perché fait courir. Les jeux de cour, c’est du sport !', 'pt'),
    Q('Aller à l’école à pied, c’est…', ['Bouger', 'Dormir', 'Manger'], 0, 'Marcher, c’est déjà faire de l’activité physique.', 'pt'),
    Q('Combien de temps d’activité physique par jour l’OMS conseille-t-elle aux 5-17 ans ?', ['15 minutes', '30 minutes', 'Au moins 60 minutes', '3 heures'], 2, 'Au moins 60 minutes par jour en moyenne, d’intensité modérée à soutenue.'),
    Q('Une activité « modérée », c’est une activité où…', ['On reste assis', 'On respire plus vite mais on peut encore parler', 'On court le plus vite possible', 'On dort'], 1, 'Par exemple marcher vite ou faire du vélo tranquillement.'),
    Q('Quel nombre de pas par jour est souvent donné comme repère ?', ['500', '2 000', '10 000', '100 000'], 2, '10 000 pas par jour est un repère courant. Chaque pas compte, même si on en fait moins.'),
    Q('Rester assis longtemps sans bouger…', ['Est recommandé', 'Est mauvais pour la santé : il faut se lever et bouger régulièrement', 'Fait grandir', 'N’a aucun effet'], 1, 'On conseille de couper les longues périodes assises, par exemple toutes les heures.'),
    Q('Pourquoi s’échauffer avant le sport ?', ['Pour se fatiguer', 'Pour préparer les muscles, le cœur et les articulations et limiter les blessures', 'Ça ne sert à rien', 'Seulement pour avoir chaud'], 1, 'L’échauffement augmente progressivement la température du corps et le rythme cardiaque.'),
    Q('Pendant un effort, il faut boire…', ['Jamais', 'Régulièrement, de petites quantités d’eau', 'Uniquement des sodas', 'Seulement à la fin'], 1, 'Boire un peu et souvent, sans attendre d’avoir très soif.'),
    Q('L’activité physique est bonne pour…', ['Seulement les muscles', 'Le cœur, les os, le moral et le sommeil', 'Rien du tout', 'Seulement le poids'], 1, 'Elle a des effets sur presque tout le corps, et aussi sur la concentration et la bonne humeur.'),
    Q('Quel moyen de transport est aussi une activité physique ?', ['La voiture', 'Le bus', 'La marche ou le vélo', 'La trottinette électrique'], 2, 'Aller à l’école à pied ou à vélo, c’est déjà bouger !'),
    Q('Les activités qui renforcent les os et les muscles (sauter, grimper…) sont conseillées…', ['Jamais', 'Au moins 3 fois par semaine', 'Une fois par an', 'Seulement aux adultes'], 1, 'L’OMS recommande d’en pratiquer au moins 3 fois par semaine.', 'col')]},
  ecrans: {nom: 'Écrans', col: '#E0457B', desc: 'Utiliser les écrans sans se laisser envahir.', icon: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M11 18h2"/>', aide: true, qs: [
    Q('Avant de dormir, la tablette…', ['On l’éteint', 'On joue encore longtemps', 'On la met dans le lit'], 0, 'On éteint les écrans bien avant de dormir.', 'pt'),
    Q('Pendant le repas, la télé…', ['On l’éteint pour parler ensemble', 'On la regarde fort', 'On la met plus près'], 0, 'Le repas, c’est un moment pour se parler.', 'pt'),
    Q('Si quelque chose sur un écran te fait peur ou te gêne…', ['J’en parle à un adulte', 'Je ne dis rien', 'Je regarde encore'], 0, 'Un adulte de confiance peut t’aider.', 'pt'),
    Q('Au lieu de la tablette, on peut…', ['Jouer dehors', 'Regarder la télé', 'Jouer au téléphone'], 0, 'Jouer dehors, dessiner, lire : il y a plein d’idées sans écran.', 'pt'),
    Q('Combien de temps avant de dormir conseille-t-on d’éteindre les écrans ?', ['5 minutes', 'Au moins 1 heure', 'Ce n’est pas utile', '10 secondes'], 1, 'Au moins une heure avant, pour laisser le cerveau se calmer.'),
    Q('Selon les repères « 3-6-9-12 », à partir de quel âge les réseaux sociaux ?', ['3 ans', '6 ans', '9 ans', '12 ans'], 3, 'Repères du psychiatre Serge Tisseron : pas d’écran avant 3 ans, pas de console personnelle avant 6 ans, internet accompagné avant 9 ans, réseaux sociaux après 12 ans. Beaucoup de réseaux demandent d’ailleurs d’avoir au moins 13 ans.'),
    Q('Les applications et les jeux sont souvent conçus pour…', ['Nous faire rester le plus longtemps possible', 'Nous aider à dormir', 'Nous ennuyer', 'S’éteindre tout seuls'], 0, 'Notifications, vidéos qui s’enchaînent, récompenses : tout est fait pour capter l’attention.'),
    Q('Lequel de ces comportements peut être un signe d’usage excessif des écrans ?', ['S’énerver quand on doit arrêter et délaisser ses autres activités', 'Faire du sport', 'Bien dormir', 'Lire un livre'], 0, 'Si les écrans prennent la place du sommeil, du sport ou des amis, il est temps d’en parler.'),
    Q('Si quelqu’un te harcèle ou t’insulte en ligne…', ['Je réponds par des insultes', 'Je garde des preuves et j’en parle à un adulte, ou j’appelle le 3018', 'Je ne dis rien', 'Je supprime tout sans en parler'], 1, 'Le 3018 (gratuit, 7 jours sur 7 de 9 h à 23 h) aide les jeunes victimes de violences numériques. Fais des captures d’écran et parle à un adulte de confiance.'),
    Q('Avant de publier la photo d’un ami…', ['Je la publie sans rien demander', 'Je lui demande son accord', 'Je la modifie d’abord', 'Je la partage à tout le monde'], 1, 'Chacun a un droit sur son image : il faut l’accord de la personne.'),
    Q('Une information vue sur internet…', ['Est toujours vraie', 'Doit être vérifiée en comparant plusieurs sources fiables', 'Est toujours fausse', 'Ne peut pas se vérifier'], 1, 'Qui l’a écrite ? Quand ? D’autres sources sérieuses disent-elles la même chose ?'),
    Q('Le réglage « temps d’écran » ou « bien-être numérique » d’un téléphone sert à…', ['Jouer plus longtemps', 'Mesurer et limiter son temps d’écran', 'Recharger la batterie', 'Regarder plus de vidéos'], 1, 'Il permet de voir combien de temps on passe sur chaque appli et de fixer des limites.', 'col'),
    Q('Laquelle de ces idées aide à moins utiliser les écrans ?', ['Garder le téléphone dans la chambre la nuit', 'Couper les notifications et faire des pauses dehors', 'Activer toutes les notifications', 'Regarder des vidéos pendant les repas'], 1, 'Moins de notifications, des moments sans écran (repas, coucher) et plus d’activités dehors.')]},
  mental: {nom: 'Santé mentale et émotions', col: '#8E5BD0', desc: 'Comprendre ses émotions et savoir demander de l’aide.', icon: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>', aide: true, qs: [
    Q('Quand je suis triste, je peux…', ['En parler à quelqu’un', 'Tout garder pour moi', 'Taper quelqu’un'], 0, 'Parler à un adulte ou à un ami aide à se sentir mieux.', 'pt'),
    Q('Être en colère, ça arrive à…', ['Tout le monde', 'Personne', 'Seulement aux bébés'], 0, 'Tout le monde ressent de la colère parfois. On peut la dire avec des mots.', 'pt'),
    Q('Pour se calmer, on peut…', ['Respirer doucement', 'Crier très fort', 'Casser un jouet'], 0, 'Inspirer par le nez, souffler doucement par la bouche : ça calme !', 'pt'),
    Q('Si un enfant est seul dans la cour, je peux…', ['L’inviter à jouer', 'Me moquer de lui', 'Faire comme si de rien'], 0, 'Inviter quelqu’un à jouer, c’est gentil et ça fait du bien à tout le monde.', 'pt'),
    Q('Si quelqu’un se moque toujours d’un camarade, je…', ['Le dis à un adulte', 'Rigole aussi', 'Ne dis rien'], 0, 'Il faut prévenir un adulte : personne ne doit être embêté.', 'pt'),
    Q('Ressentir de la colère, de la peur ou de la tristesse, c’est…', ['Anormal', 'Normal : toutes les émotions ont une utilité', 'Interdit', 'Réservé aux adultes'], 1, 'Les émotions nous informent sur ce que l’on vit. L’important est de savoir les exprimer sans se faire de mal ni en faire aux autres.'),
    Q('Quand on ne va pas bien, une bonne idée est…', ['Tout garder pour soi', 'En parler à une personne de confiance (parent, ami, infirmier ou infirmière scolaire…)', 'S’isoler', 'Faire semblant que tout va bien'], 1, 'En parler aide à se sentir moins seul et à trouver des solutions.'),
    Q('Laquelle de ces habitudes aide à diminuer le stress ?', ['Bouger, respirer calmement, dormir suffisamment', 'Rester sur son téléphone toute la nuit', 'Sauter des repas', 'Se disputer'], 0, 'Le sport, le sommeil et des moments de calme aident à gérer le stress.'),
    Q('Une respiration lente (inspirer 4 secondes, souffler 6 secondes)…', ['Aide à se calmer', 'Rend nerveux', 'N’a aucun effet', 'Est dangereuse'], 0, 'Souffler longtemps ralentit le cœur et apaise. On peut le faire n’importe où.'),
    Q('Le harcèlement à l’école, c’est…', ['Une dispute entre deux amis', 'Des violences répétées (moqueries, insultes, mise à l’écart…) contre la même personne', 'Un jeu', 'Quelque chose de normal'], 1, 'Le 3020 aide les élèves et les familles confrontés au harcèlement scolaire.'),
    Q('Si tu es témoin de harcèlement…', ['Je ne dis rien', 'Je rigole avec les autres', 'J’en parle à un adulte et je soutiens la victime', 'Je filme la scène'], 2, 'Les témoins peuvent faire cesser le harcèlement en réagissant et en prévenant un adulte.'),
    Q('L’estime de soi, c’est…', ['Se trouver meilleur que les autres', 'L’opinion qu’on a de soi-même et de sa valeur', 'Sa note en sport', 'Un médicament'], 1, 'Elle se construit avec ses réussites, ses efforts et le regard bienveillant des autres.', 'col'),
    Q('Fil Santé Jeunes, c’est…', ['Un réseau social', 'Un service d’écoute gratuit et anonyme pour les 12-25 ans', 'Une application de jeux', 'Un club de sport'], 1, '0 800 235 236, tous les jours de 9 h à 23 h, ou filsantejeunes.com.', 'col'),
    Q('Se comparer aux photos des réseaux sociaux…', ['Donne une image juste de la réalité', 'Peut faire du mal, car les photos sont souvent choisies ou retouchées', 'Est toujours positif', 'Est obligatoire'], 1, 'Sur les réseaux, chacun montre surtout ses meilleurs moments.', 'col')]},
  addictions: {nom: 'Tabac, alcool et addictions', col: '#E4572E', desc: 'Connaître les risques et savoir dire non.', icon: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>', aide: true, qs: [
    Q('Une addiction, c’est…', ['Une passion', 'Une dépendance : on ne peut plus s’en passer malgré les effets négatifs', 'Un sport', 'Une maladie de la peau'], 1, 'On peut être dépendant à une substance (tabac, alcool…) ou à une activité (jeux, écrans…).'),
    Q('Quelle substance du tabac rend dépendant ?', ['La caféine', 'La nicotine', 'Le sucre', 'La vitamine C'], 1, 'La nicotine crée la dépendance ; ce sont surtout les autres substances de la fumée qui provoquent les maladies.'),
    Q('En France, la vente de tabac et d’alcool aux moins de 18 ans est…', ['Autorisée', 'Interdite', 'Autorisée le week-end', 'Autorisée avec un parent'], 1, 'La loi interdit de vendre du tabac et de l’alcool aux mineurs.'),
    Q('La fumée de cigarette contient…', ['Seulement de la vapeur d’eau', 'Des milliers de substances chimiques, dont des dizaines provoquent des cancers', 'De l’oxygène pur', 'Rien de dangereux'], 1, 'Goudrons, monoxyde de carbone, métaux lourds… dont de nombreuses substances cancérigènes.'),
    Q('Pour un sportif, le tabac…', ['Améliore les performances', 'Diminue le souffle et les performances', 'N’a pas d’effet', 'Fait courir plus vite'], 1, 'Le monoxyde de carbone de la fumée réduit l’oxygène transporté par le sang.'),
    Q('Le tabagisme passif, c’est…', ['Fumer sans s’en rendre compte', 'Respirer la fumée des autres', 'Arrêter de fumer', 'Fumer dehors'], 1, 'Respirer la fumée des autres est aussi dangereux pour la santé, surtout pour les enfants.'),
    Q('Chez les jeunes, l’alcool est particulièrement dangereux car…', ['Le cerveau est encore en développement', 'Il donne de l’énergie', 'Il est sans risque', 'Il fait grandir'], 0, 'Le cerveau se développe jusqu’à environ 25 ans : l’alcool peut l’abîmer et favorise les accidents.', 'col'),
    Q('Pour refuser une cigarette ou un verre proposé par des amis, on peut…', ['Accepter pour ne pas paraître différent', 'Dire simplement « non merci » et proposer autre chose', 'Se cacher', 'Mentir'], 1, 'Un vrai ami respecte ton choix. Dire non, c’est aussi une preuve de caractère.', 'col'),
    Q('En France, les jeux d’argent (paris, loteries) sont interdits aux mineurs.', ['Vrai', 'Faux'], 0, 'Ils sont interdits aux moins de 18 ans. Le site joueurs-info-service.fr informe et aide.', 'col'),
    Q('Où trouver des informations ou de l’aide sur le tabac ?', ['Sur tabac-info-service.fr', 'Dans un jeu vidéo', 'Nulle part', 'Sur n’importe quel réseau social'], 0, 'Il existe aussi alcool-info-service.fr et drogues-info-service.fr, ainsi que Fil Santé Jeunes.', 'col')]},
  hygiene: {nom: 'Hygiène et prévention', col: '#14A38B', desc: 'Les bons réflexes pour rester en bonne santé.', icon: '<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/>', qs: [
    Q('Avant de manger, je…', ['Me lave les mains', 'Saute', 'Mets mes chaussures'], 0, 'Se laver les mains avec du savon enlève les microbes.', 'pt'),
    Q('Je me brosse les dents…', ['Matin et soir', 'Une fois par semaine', 'Jamais'], 0, 'Matin et soir, pendant 2 minutes.', 'pt'),
    Q('Quand j’éternue, je mets…', ['Mon coude devant ma bouche', 'Rien du tout', 'Ma main sur l’ami'], 0, 'On éternue dans son coude pour ne pas donner ses microbes.', 'pt'),
    Q('Au soleil, pour jouer dehors, je mets…', ['Une casquette', 'Un bonnet de laine', 'Des moufles'], 0, 'Casquette, crème solaire et eau pour se protéger du soleil.', 'pt'),
    Q('Si je me fais mal en jouant, je…', ['Préviens un adulte', 'Continue sans rien dire', 'Me cache'], 0, 'Un adulte saura t’aider.', 'pt'),
    Q('Combien de temps faut-il se laver les mains au savon ?', ['2 secondes', 'Environ 30 secondes', '5 minutes', 'Pas besoin de savon'], 1, 'Environ 30 secondes, en frottant les paumes, le dos des mains, entre les doigts et les ongles.'),
    Q('Combien de fois par jour faut-il se brosser les dents ?', ['Une fois par semaine', 'Au moins 2 fois par jour, pendant 2 minutes', 'Seulement le matin', 'Jamais le soir'], 1, 'Matin et soir, pendant 2 minutes, avec un dentifrice au fluor.'),
    Q('Après le sport, la douche permet…', ['D’éliminer la transpiration et les microbes', 'Seulement de se refroidir', 'Rien du tout', 'D’être plus fatigué'], 0, 'Elle évite les odeurs et les irritations de la peau.'),
    Q('Pour se protéger du soleil pendant le sport dehors…', ['Rien n’est nécessaire', 'Casquette, crème solaire, eau, et éviter les heures les plus chaudes', 'Rester torse nu à midi', 'Boire du soda'], 1, 'Les heures les plus chaudes sont en général entre 12 h et 16 h.'),
    Q('Quand on tousse ou qu’on éternue, on le fait…', ['Dans sa main', 'Dans son coude', 'Vers les autres', 'En l’air'], 1, 'Cela évite de transmettre les microbes par les mains.'),
    Q('En cas de blessure pendant le sport (douleur forte, gonflement)…', ['On continue à jouer', 'On s’arrête et on prévient un adulte', 'On ne dit rien', 'On court plus vite'], 1, 'Continuer peut aggraver la blessure. Un adulte saura quoi faire.'),
    Q('Les vaccins servent à…', ['Protéger contre certaines maladies infectieuses', 'Guérir une fracture', 'Faire grandir', 'Rien'], 0, 'Ils apprennent au système immunitaire à se défendre contre un microbe.', 'col'),
    Q('Partager sa gourde ou sa brosse à dents…', ['Est conseillé', 'Peut transmettre des microbes', 'Est sans aucun risque', 'Rend plus fort'], 1, 'Chacun sa gourde, chacun sa brosse à dents !')]}
};
const AIDE_SANTE = [
  ['Fil Santé Jeunes', '0 800 235 236 (gratuit, anonyme, 12-25 ans, tous les jours de 9 h à 23 h)'],
  ['3018', 'violences numériques et cyberharcèlement (gratuit, 7 jours sur 7, de 9 h à 23 h)'],
  ['3020', 'harcèlement scolaire, pour les élèves et les familles'],
  ['Un adulte de confiance', 'parent, enseignant, infirmier ou infirmière scolaire, CPE…']
];
const LV_LABEL = {mat: 'Maternelle – CP', c2: 'CE1 – CE2', cm: 'CM1 – 6e', col: '5e – 3e'};
ui.qz = {theme: '', lv: 'cm', n: 10, corr: true, run: null, msg: ''};
function quizPool(th, lv){ return THEMES_SANTE[th].qs.filter(q => lv === 'mat' || lv === 'c2' ? q.lv === 'pt' : q.lv === 'tous' || (q.lv === 'col' && lv === 'col')); }
function quizBuild(th, lv, n, seed){
  const R = rng(seed), pool = R.shuffle(quizPool(th, lv)).slice(0, n === 'all' ? 99 : n);
  return pool.map(q => { const idx = q.c.length > 2 ? R.shuffle(q.c.map((_, i) => i)) : q.c.map((_, i) => i); return {q: q.q, c: idx.map(i => q.c[i]), a: idx.indexOf(q.a), e: q.e}; });
}
function aideBox(){ return `<div class="aide"><strong>Besoin d’en parler ?</strong><ul>${AIDE_SANTE.map(([t, d]) => `<li><b>${esc(t)}</b> : ${esc(d)}</li>`).join('')}</ul></div>`; }
function viewSante(){
  const z = ui.qz;
  if (z.run) return quizRun();
  if (!z.theme) return `<p class="muted" style="margin:0 0 14px;max-width:70ch">Choisis un thème : tu peux faire le quiz ici, directement dans l’application, ou l’imprimer en PDF pour la classe.</p>
    <div class="thgrid">${Object.entries(THEMES_SANTE).map(([k, T]) => `<button class="thcard" data-act="qz-theme" data-v="${k}" style="--c:${T.col}"><span class="thi"><svg viewBox="0 0 24 24" aria-hidden="true">${T.icon}</svg></span><strong>${esc(T.nom)}</strong><span>${esc(T.desc)}</span><small>${T.qs.some(q => q.lv === 'pt') ? 'De la maternelle à la 3e' : 'Du CM1 à la 3e'}</small></button>`).join('')}</div>`;
  const T = THEMES_SANTE[z.theme], nPool = quizPool(z.theme, z.lv).length;
  return `<button class="btn ghost sm" data-act="qz-back">‹ Tous les thèmes</button>
  <section class="panel qzsetup" style="--c:${T.col};margin-top:12px"><div class="qzh"><span class="thi"><svg viewBox="0 0 24 24" aria-hidden="true">${T.icon}</svg></span><div><h2>${esc(T.nom)}</h2><p class="muted" style="margin:2px 0 0">${esc(T.desc)}</p></div></div>
    <div class="fgrid" style="max-width:520px;margin-top:16px">
      <label class="fl2">Niveau<select class="in" data-qzk="lv">${Object.entries(LV_LABEL).map(([k, l]) => `<option value="${k}" ${z.lv === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="fl2">Nombre de questions<select class="in" data-qzk="n">${[5, 10].filter(n => n < nPool).map(n => `<option value="${n}" ${z.n === n ? 'selected' : ''}>${n}</option>`).join('')}<option value="all" ${z.n === 'all' || z.n >= nPool ? 'selected' : ''}>Toutes (${nPool})</option></select></label>
    </div>
    ${nPool ? '' : '<p class="muted" style="margin:8px 0 0">Ce thème est proposé à partir du CM1. Choisis un autre niveau ou un autre thème.</p>'}
    <div class="row" style="margin-top:8px"><button class="btn big gold" data-act="qz-play" ${nPool ? '' : 'disabled'}>Faire le quiz</button><button class="btn ghost" data-act="qz-pdf" ${nPool ? '' : 'disabled'}>Imprimer en PDF</button>
      <label class="chk2"><input type="checkbox" data-qzk="corr" ${z.corr ? 'checked' : ''}> Ajouter le corrigé au PDF</label></div>
    ${z.msg ? `<p class="muted" role="status" style="margin:10px 0 0">${esc(z.msg)}</p>` : ''}
    ${T.aide ? aideBox() : ''}</section>`;
}
function quizRun(){
  const z = ui.qz, r = z.run, T = THEMES_SANTE[z.theme];
  if (r.i >= r.qs.length){
    const ok = r.ans.filter((a, i) => a === r.qs[i].a).length, pct = ok / r.qs.length;
    const msg = pct === 1 ? 'Parfait, sans faute !' : pct >= .8 ? 'Excellent !' : pct >= .5 ? 'Bien joué, encore un petit effort !' : 'Pas facile ! Relis les explications et réessaie.';
    return `<section class="panel qzend" style="--c:${T.col}"><span class="thi big"><svg viewBox="0 0 24 24" aria-hidden="true">${T.icon}</svg></span><h2>${esc(msg)}</h2><p class="qzscore"><b>${ok}</b> / ${r.qs.length}</p><p class="muted">Quiz « ${esc(T.nom)} » · niveau ${LV_LABEL[z.lv]}</p>
      <div class="row" style="justify-content:center;margin:14px 0"><button class="btn gold" data-act="qz-play">Recommencer</button><button class="btn ghost" data-act="qz-back">Autre thème</button></div>
      <ol class="qzrev">${r.qs.map((q, i) => `<li class="${r.ans[i] === q.a ? 'ok' : 'ko'}"><strong>${esc(q.q)}</strong><span>${r.ans[i] === q.a ? '✓' : '✗'} Bonne réponse : ${esc(q.c[q.a])}</span><small>${esc(q.e)}</small></li>`).join('')}</ol>
      ${T.aide ? aideBox() : ''}</section>`;
  }
  const q = r.qs[r.i], done = r.ans[r.i] != null;
  return `<section class="panel qzplay" style="--c:${T.col}"><div class="qzbar"><span>${esc(T.nom)} · question ${r.i + 1} / ${r.qs.length}</span><button class="link" data-act="qz-quit">Quitter</button></div>
    <div class="pbar"><span style="width:${(r.i / r.qs.length * 100).toFixed(1)}%;background:${T.col}"></span></div>
    <h2 class="qzq">${esc(q.q)}</h2>${typeof canSpeak === 'function' && canSpeak() ? `<button class="btn ghost sm" data-act="rt-say" data-l="fr-FR" data-txt="${esc(q.q + ' ' + q.c.map((c, i) => 'ABCD'[i] + ' : ' + c).join('. '))}" style="margin:-6px 0 14px">🔊 Écouter la question</button>` : ''}
    <div class="qzc">${q.c.map((c, i) => `<button class="qzo ${done ? (i === q.a ? 'good' : i === r.ans[r.i] ? 'bad' : 'dim') : ''}" data-act="qz-ans" data-v="${i}" ${done ? 'disabled' : ''}><span class="ql">${'ABCD'[i]}</span>${esc(c)}</button>`).join('')}</div>
    ${done ? `<div class="qzfb ${r.ans[r.i] === q.a ? 'good' : 'bad'}" role="status"><strong>${r.ans[r.i] === q.a ? 'Bonne réponse !' : 'Pas tout à fait…'}</strong> ${esc(q.e)}</div>
      <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn big gold" data-act="qz-next">${r.i === r.qs.length - 1 ? 'Voir mon score' : 'Question suivante'}</button></div>` : ''}</section>`;
}
/* — PDF imprimable — */
function quizPdf(th, qs, lv, corr){
  const T = THEMES_SANTE[th], W = 595.28, H = 841.89, M = 48, Y = y => H - y, pages = []; let o = [], y = 0;
  const tx = (x, yy, str, size, bold, gray) => o.push(`BT ${gray != null ? gray + ' g' : '0 g'} /${bold ? 'F2' : 'F1'} ${size} Tf ${pdfNum(x)} ${pdfNum(Y(yy))} Td <${pdfBytes(str).map(b => b.toString(16).padStart(2, '0')).join('')}> Tj ET`);
  const wrap = (str, size, bold, maxW) => { const out = []; let cur = ''; String(str).split(' ').forEach(w => { const t = cur ? cur + ' ' + w : w; if (pdfW(t, size, bold) > maxW && cur){ out.push(cur); cur = w; } else cur = t; }); if (cur) out.push(cur); return out; };
  const newPage = first => { if (o.length) pages.push(o); o = []; y = M;
    tx(M, y, `${'CC2S Kit École'} · Kit École · Quiz santé`, 9, true, 0.45); y += 10;
    o.push(`0.75 G 0.6 w ${M} ${pdfNum(Y(y))} m ${pdfNum(W - M)} ${pdfNum(Y(y))} l S`); y += 26;
    if (first){ tx(M, y, `Quiz santé – ${T.nom}`, 22, true); y += 20; tx(M, y, `Niveau ${LV_LABEL[lv]} · ${qs.length} questions · Coche une seule réponse par question.`, 10.5, false, 0.35); y += 22;
      tx(M, y, 'Nom : ……………………………   Prénom : ……………………………   Classe : ………', 11, false, 0.25); y += 26; } };
  const need = h => { if (y + h > H - M) newPage(false); };
  newPage(true);
  qs.forEach((q, n) => {
    const lines = wrap(`${n + 1}. ${q.q}`, 12, true, W - 2 * M), ch = q.c.map(c => wrap(c, 11, false, W - 2 * M - 40));
    need(lines.length * 16 + ch.reduce((a, l) => a + l.length * 14 + 6, 0) + 12);
    lines.forEach(l => { tx(M, y, l, 12, true); y += 16; }); y += 2;
    ch.forEach((cl, i) => { o.push(`0.3 G 0.8 w ${pdfNum(M + 10)} ${pdfNum(Y(y + 2))} 10 10 re S`); tx(M + 26, y + 0.5, 'ABCD'[i] + '.', 11, true, 0.3); cl.forEach((l, k) => { tx(M + 42, y + 0.5 + k * 14, l, 11); }); y += cl.length * 14 + 6; });
    y += 10;
  });
  if (T.aide){ need(110); y += 6; o.push(`0.93 g ${M} ${pdfNum(Y(y + 96))} ${pdfNum(W - 2 * M)} 96 re f`); y += 18; tx(M + 12, y, 'Besoin d’en parler ?', 12, true); y += 18;
    AIDE_SANTE.forEach(([t, d]) => { const l = wrap(`${t} : ${d}`, 10, false, W - 2 * M - 24)[0]; tx(M + 12, y, l, 10, false, 0.15); y += 16; }); }
  if (corr){
    newPage(false); tx(M, y, `Corrigé – ${T.nom}`, 18, true); y += 26;
    qs.forEach((q, n) => { const head = wrap(`${n + 1}. ${'ABCD'[q.a]} – ${q.c[q.a]}`, 11, true, W - 2 * M), ex = wrap(q.e, 10, false, W - 2 * M - 14);
      need(head.length * 15 + ex.length * 13 + 10); head.forEach(l => { tx(M, y, l, 11, true); y += 15; }); ex.forEach(l => { tx(M + 14, y, l, 10, false, 0.35); y += 13; }); y += 8; });
  }
  pages.push(o);
  return makePdf(pages);
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset || !t.dataset.qzk) return;
  const k = t.dataset.qzk; if (k === 'corr') ui.qz.corr = t.checked; else if (k === 'n') ui.qz.n = t.value === 'all' ? 'all' : +t.value; else ui.qz.lv = t.value;
  ui.qz.msg = ''; render();
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const z = ui.qz;
  switch (t.dataset.act){
    case 'qz-theme': z.theme = t.dataset.v; z.run = null; z.msg = ''; render(); window.scrollTo({top: 0}); break;
    case 'qz-back': z.theme = ''; z.run = null; render(); window.scrollTo({top: 0}); break;
    case 'qz-play': z.run = {qs: quizBuild(z.theme, z.lv, z.n, newSeed()), i: 0, ans: []}; render(); window.scrollTo({top: 0}); break;
    case 'qz-ans': if (!z.run || z.run.ans[z.run.i] != null) break; z.run.ans[z.run.i] = +t.dataset.v; render(); break;
    case 'qz-next': if (z.run){ z.run.i++; render(); window.scrollTo({top: 0}); if (z.run.i >= z.run.qs.length && !REDUCED){ const ok = z.run.ans.filter((a, i) => a === z.run.qs[i].a).length; if (ok / z.run.qs.length >= .8) setTimeout(() => bigConfetti(THEMES_SANTE[z.theme].col), 150); } } break;
    case 'qz-quit': z.run = null; render(); break;
    case 'qz-pdf': { const qs = quizBuild(z.theme, z.lv, z.n, newSeed()); z.msg = await downloadBlob('quiz-sante-' + norm(THEMES_SANTE[z.theme].nom).replace(/ /g, '-') + '-' + z.lv + '.pdf', quizPdf(z.theme, qs, z.lv, z.corr)); render(); break; }
  }
});

/* ---------- Écran d’accueil : un bouton par menu ---------- */
const SEC_DESC = {
  routines: 'Dictée, problème et anglais du jour, et réglage des boutons de lancement rapide',
  inter: 'Fiches d’exercices dans 11 disciplines, du CP à la 3e',
  challenge: 'Saisie des pas, classements, podium, médailles, élèves et équipes',
  sante: 'Quiz par thème, à faire en ligne ou à imprimer',
  apq: 'Vidéos APQ, APQ et EPS, APQ et maths, APQ et anglais',
  seances: 'Des séances d’EPS prêtes à mettre en place',
  users: 'Comptes des encadrants et codes de connexion des élèves',
  params: 'Réglages, programmes scolaires et sauvegardes'
};
function launchTile(attrs, label, desc, icon, col, badge){
  return `<button class="ltile" ${attrs} style="--c:${col}"><span class="lti"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></span><span class="ltt">${esc(label)}</span><span class="ltd">${esc(desc)}</span>${badge || ''}</button>`;
}
function viewLauncher(){
  const today = todayISO();
  if (studentMode()){
    const pid = studentPid(), p = pById(pid); if (!p) return '';
    const done = (state.steps[pid] || {})[today] != null;
    return `<p class="lhello">Bonjour ${esc(firstName(p.name) || p.name)} !</p><div class="lgrid">
      ${launchTile('data-act="tab" data-tab="tableau"', 'Challenge', 'Mes pas du jour, mon classement, la course et mes médailles', IC.challenge, SEC_COL.challenge, done ? '<span class="lbadge ok">✓ Pas du jour saisis</span>' : '<span class="lbadge hot">Saisis tes pas du jour !</span>')}
      ${launchTile(`data-act="prof" data-id="${pid}"`, 'Mon profil', 'Mon avatar, ma phrase, mes médailles et mes amis', IC.prof, '#FF7BA9')}</div>`;
  }
  return quickBar() + `<h2 class="homeh">Tableau de bord des challenges</h2>` + homeStaff();
}

/* ---------- Générateur de routines : dictée, problème, anglais ---------- */
const RT_NIV = ['PS', 'MS', 'GS', 'CP', 'CE1', 'CE2', 'CM1', 'CM2', '6e', '5e', '4e', '3e'];
const DQ = (t, f, a, b) => ({t, f, r: [a, b]});
const DICTEES = [
  DQ('Chaque matin, les élèves marchent jusqu’à l’école avec leurs amis.', 'accord du verbe avec un sujet pluriel (marchent) ; leurs + nom pluriel', 0, 1),
  DQ('Mon frère et moi jouons au ballon dans la cour.', 'sujet « mon frère et moi » = nous → jouons', 0, 1),
  DQ('Les joueuses courent vite pour attraper le ballon rouge.', 'pluriel du nom et du verbe (joueuses, courent)', 0, 1),
  DQ('Après la course, nous buvons de l’eau fraîche.', 'verbe boire au présent ; accord de l’adjectif (fraîche)', 0, 1),
  DQ('Le maître a donné un dossard à chaque coureur.', 'passé composé avec avoir ; « chaque » + singulier', 0, 1),
  DQ('Ce soir, je vais me coucher tôt pour être en forme demain.', 'infinitif après « vais » et « pour » (coucher, être)', 0, 1),
  DQ('Les enfants mangent des fruits et des légumes à la cantine.', 'pluriel des noms ; mangent', 0, 1),
  DQ('Il fait beau : toute la classe sortira faire du vélo.', 'futur (sortira) ; « toute la classe » est singulier', 0, 2),
  DQ('Elles ont gagné la course grâce à leurs efforts.', 'passé composé avec avoir ; leurs efforts', 0, 2),
  DQ('Pendant la récréation, Tom saute à la corde avec ses copains.', 'ses (à lui) et non ces', 0, 1),
  DQ('Les coureurs, épuisés par l’effort, se sont assis à l’ombre des arbres.', 'accord du participe passé avec être (assis) et de l’adjectif (épuisés)', 2, 3),
  DQ('Quand nous serons arrivés au stade, nous nous échaufferons ensemble.', 'futur antérieur et futur ; arrivés accordé avec nous', 2, 4),
  DQ('Les nageuses que j’ai encouragées ont battu leur record.', 'participe passé avec avoir accordé avec le COD placé avant (que = les nageuses)', 3, 5),
  DQ('Chaque semaine, notre équipe parcourt des kilomètres à pied.', '« chaque » + singulier ; parcourt (t final)', 2, 3),
  DQ('Il faut boire régulièrement, même lorsqu’on n’a pas soif.', 'ne pas oublier le « n’ » de la négation après « on »', 2, 3),
  DQ('Les légumes verts et les fruits frais apportent des vitamines indispensables.', 'accord des adjectifs (verts, frais, indispensables)', 2, 3),
  DQ('Hier, les élèves de cinquième ont parcouru dix kilomètres sous la pluie.', 'participe passé de parcourir (parcouru) ; dix invariable', 2, 3),
  DQ('Avant de partir, vérifie que tes lacets sont bien attachés.', 'impératif sans s (vérifie) ; participe passé accordé (attachés)', 2, 3),
  DQ('Les spectateurs applaudissaient chaque fois qu’un joueur marquait un but.', 'imparfait (applaudissaient, marquait)', 2, 3),
  DQ('Lorsqu’elle s’entraîne, Inès écoute les conseils de son entraîneur.', 'accent circonflexe (entraîne, entraîneur) ; verbe pronominal', 2, 3),
  DQ('Bien qu’ils soient fatigués, les athlètes continuent de s’entraîner avec rigueur.', 'subjonctif après « bien que » (soient)', 4, 5),
  DQ('Les efforts que nous avons fournis pendant ces trois mois ont enfin porté leurs fruits.', 'participe passé avec avoir accordé avec le COD placé avant (fournis)', 4, 5),
  DQ('Il est essentiel que chacun prenne le temps de dormir suffisamment.', 'subjonctif (prenne) ; adverbe en -ment', 4, 5),
  DQ('Les médailles qu’elles ont remportées seront exposées dans le hall du collège.', 'participes passés accordés (remportées, exposées)', 4, 5),
  DQ('Si nous avions marché davantage, nous aurions atteint notre objectif.', 'si + plus-que-parfait → conditionnel passé', 4, 5),
  DQ('Les écrans, utilisés trop tard le soir, perturbent notre sommeil.', 'participe passé employé comme adjectif (utilisés)', 3, 5),
  DQ('Nous nous sommes aperçus que la marche quotidienne améliorait notre concentration.', 's’apercevoir : participe accordé avec le sujet (aperçus) ; cédille', 4, 5),
  DQ('Les nombreux bienfaits du sport sont reconnus par les médecins.', 'voix passive : participe accordé avec le sujet (reconnus)', 3, 5),
  DQ('Après s’être échauffés, les joueurs se sont rassemblés au centre du terrain.', 'infinitif passé et passé composé pronominal accordés (échauffés, rassemblés)', 4, 5),
  DQ('Quelle que soit la météo, les élèves participent à la course avec enthousiasme.', '« quelle que » accordé avec la météo (féminin singulier)', 4, 5)
];
const EQ = (en, fr, a, b) => ({en, fr, r: [a, b]});
const ANGLAIS = [
  EQ('I walk to school every day.', 'Je vais à l’école à pied tous les jours.', 0, 2),
  EQ('My favourite sport is football.', 'Mon sport préféré est le football.', 0, 1),
  EQ('I am ten years old.', 'J’ai dix ans.', 0, 1),
  EQ('She can run very fast.', 'Elle peut courir très vite.', 0, 2),
  EQ('We drink water after the race.', 'Nous buvons de l’eau après la course.', 0, 2),
  EQ('I like apples and bananas.', 'J’aime les pommes et les bananes.', 0, 1),
  EQ('It is sunny today.', 'Il fait beau aujourd’hui.', 0, 1),
  EQ('He has got a red bike.', 'Il a un vélo rouge.', 0, 2),
  EQ('Let’s play basketball!', 'Jouons au basket !', 0, 2),
  EQ('I go to bed at nine o’clock.', 'Je vais me coucher à neuf heures.', 0, 2),
  EQ('Yesterday, I walked ten thousand steps.', 'Hier, j’ai fait dix mille pas.', 2, 3),
  EQ('We are playing volleyball in the gym.', 'Nous jouons au volley dans le gymnase.', 1, 3),
  EQ('How many steps did you take today?', 'Combien de pas as-tu faits aujourd’hui ?', 2, 4),
  EQ('You should eat more vegetables.', 'Tu devrais manger plus de légumes.', 2, 4),
  EQ('My team won the match last Saturday.', 'Mon équipe a gagné le match samedi dernier.', 2, 4),
  EQ('Don’t forget your water bottle!', 'N’oublie pas ta gourde !', 1, 3),
  EQ('She is taller than her brother.', 'Elle est plus grande que son frère.', 2, 3),
  EQ('I usually cycle to the park on Sundays.', 'D’habitude, je vais au parc à vélo le dimanche.', 2, 4),
  EQ('There are twenty-four students in my class.', 'Il y a vingt-quatre élèves dans ma classe.', 1, 3),
  EQ('What time does the race start?', 'À quelle heure commence la course ?', 2, 4),
  EQ('If you sleep well, you will feel better tomorrow.', 'Si tu dors bien, tu te sentiras mieux demain.', 4, 5),
  EQ('I have been running for twenty minutes.', 'Je cours depuis vingt minutes.', 4, 5),
  EQ('Our class has walked more than five hundred kilometres.', 'Notre classe a parcouru plus de cinq cents kilomètres.', 4, 5),
  EQ('Screens should be switched off one hour before bedtime.', 'Les écrans devraient être éteints une heure avant le coucher.', 4, 5),
  EQ('She has never missed a training session.', 'Elle n’a jamais manqué un entraînement.', 4, 5),
  EQ('Healthy food gives you the energy you need.', 'Une alimentation saine te donne l’énergie dont tu as besoin.', 3, 5),
  EQ('While I was jogging, it started to rain.', 'Pendant que je faisais mon footing, il a commencé à pleuvoir.', 4, 5),
  EQ('The more you practise, the better you get.', 'Plus tu t’entraînes, plus tu progresses.', 4, 5),
  EQ('I would like to take part in the next marathon.', 'J’aimerais participer au prochain marathon.', 3, 5),
  EQ('Teamwork is the key to success.', 'L’esprit d’équipe est la clé du succès.', 3, 5)
];
const feur = v => v.toFixed(2).replace('.', ',');
const fdec = v => String(Math.round(v * 100) / 100).replace('.', ',');
const rtHm = t => `${Math.floor(t / 60) % 24} h ${String(t % 60).padStart(2, '0')}`;
const PROBLEMES = [
  {r: [0, 2], f: R => { const n = R.pick(PRENOMS), a = R.step(3500, 9500, 50), b = R.step(3500, 9500, 50); return {q: `Lundi, ${n} a fait ${fi(a)} pas et mardi ${fi(b)} pas. Combien de pas en tout sur les deux jours ?`, s: `${fi(a)} + ${fi(b)} = ${fi(a + b)}`, a: `${fi(a + b)} pas`}; }},
  {r: [0, 2], f: R => { const n = R.pick(PRENOMS), o = R.pick([8000, 10000, 12000]), d = R.step(2500, o - 1500, 10); return {q: `${n} veut atteindre ${fi(o)} pas aujourd’hui. Le podomètre affiche ${fi(d)} pas. Combien de pas reste-t-il à faire ?`, s: `${fi(o)} − ${fi(d)} = ${fi(o - d)}`, a: `${fi(o - d)} pas`}; }},
  {r: [0, 2], f: R => { const k = R.int(3, 6), p = R.step(4000, 9000, 500); return {q: `Une équipe compte ${k} élèves. Chacun fait ${fi(p)} pas dans la journée. Combien de pas l’équipe fait-elle en tout ?`, s: `${k} × ${fi(p)} = ${fi(k * p)}`, a: `${fi(k * p)} pas`}; }},
  {r: [0, 1], f: R => { const g = R.pick([3, 4, 5, 6]), n = g * R.int(4, 7); return {q: `${n} élèves forment des équipes de ${g}. Combien d’équipes peut-on former ?`, s: `${n} ÷ ${g} = ${n / g}`, a: `${n / g} équipes`}; }},
  {r: [1, 3], f: R => { const h = R.int(8, 15), m = R.step(5, 55, 5), d = R.step(25, 95, 5), t = h * 60 + m; return {q: `La séance d’EPS commence à ${rtHm(t)} et dure ${d} minutes. À quelle heure se termine-t-elle ?`, s: `${rtHm(t)} + ${d} min = ${rtHm(t + d)}`, a: rtHm(t + d)}; }},
  {r: [1, 3], f: R => { const l = R.pick([0.4, 0.25, 0.5, 1.2]), t = R.int(3, 9); return {q: `Un tour de piste mesure ${fdec(l)} km. Combien de kilomètres parcourt-on en ${t} tours ?`, s: `${t} × ${fdec(l)} = ${fdec(l * t)}`, a: `${fdec(l * t)} km`}; }},
  {r: [1, 4], f: R => { const n = R.pick(PRENOMS), g = R.pick([3.5, 4.5, 6.2]), k = R.int(2, 5), pay = g * k > 20 ? 50 : 20, tot = Math.round(g * k * 100) / 100; return {q: `${n} achète ${k} gourdes à ${feur(g)} € l’une et paie avec un billet de ${pay} €. Combien d’argent lui rend-on ?`, s: `${k} × ${feur(g)} = ${feur(tot)} € ; ${pay} − ${feur(tot)} = ${feur(pay - tot)} €`, a: `${feur(pay - tot)} €`}; }},
  {r: [2, 4], f: R => { const per = R.pick([600, 700, 750]), p = R.step(3000, 12000, 1000), m = per * p / 1000; return {q: `1 000 pas représentent environ ${per} m. Quelle distance parcourt-on avec ${fi(p)} pas ? Donne la réponse en km.`, s: `${fi(p)} ÷ 1 000 = ${p / 1000} ; ${p / 1000} × ${per} = ${fi(m)} m = ${fdec(m / 1000)} km`, a: `${fdec(m / 1000)} km`}; }},
  {r: [2, 4], f: R => { const [nu, de] = R.pick([[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [2, 5], [3, 5]]), n = de * R.int(5, 7); return {q: `Dans une classe de ${n} élèves, ${nu}/${de} des élèves font du sport en club. Combien d’élèves cela représente-t-il ?`, s: `${n} ÷ ${de} = ${n / de} ; ${n / de} × ${nu} = ${n / de * nu}`, a: `${n / de * nu} élèves`}; }},
  {r: [3, 5], f: R => { const [n, p] = R.pick([[20, 10], [20, 25], [25, 20], [25, 40], [40, 25], [50, 30], [30, 10], [40, 15]]); return {q: `Sur ${n} élèves, ${p} % viennent à l’école à vélo. Combien d’élèves cela fait-il ?`, s: `${n} × ${p} ÷ 100 = ${n * p / 100}`, a: `${n * p / 100} élèves`}; }},
  {r: [3, 5], f: R => { const n = R.pick(PRENOMS), m = R.step(6000, 10000, 100), a = m + R.step(-1500, 1500, 100), b = m + R.step(-1500, 1500, 100), c = 3 * m - a - b; return {q: `Sur trois jours, ${n} a fait ${fi(a)}, ${fi(b)} et ${fi(c)} pas. Quelle est la moyenne de pas par jour ?`, s: `(${fi(a)} + ${fi(b)} + ${fi(c)}) ÷ 3 = ${fi(3 * m)} ÷ 3 = ${fi(m)}`, a: `${fi(m)} pas par jour`}; }},
  {r: [4, 5], f: R => { const [d, t] = R.pick([[6, 30], [5, 20], [9, 45], [12, 48], [4, 15], [10, 40], [3, 12], [8, 32]]); return {q: `Un cycliste parcourt ${d} km en ${t} minutes. Quelle est sa vitesse moyenne en km/h ?`, s: `${d} km en ${t} min, donc en 60 min : ${d} × 60 ÷ ${t} = ${d * 60 / t} km`, a: `${d * 60 / t} km/h`}; }},
  {r: [4, 5], f: R => { const b = R.step(30000, 60000, 1000), p = R.pick([10, 15, 20, 25]), x = b * p / 100; return {q: `La semaine dernière, la classe a fait ${fi(b)} pas. Cette semaine, elle en a fait ${p} % de plus. Combien de pas cette semaine ?`, s: `${fi(b)} × ${p} ÷ 100 = ${fi(x)} ; ${fi(b)} + ${fi(x)} = ${fi(b + x)}`, a: `${fi(b + x)} pas`}; }},
  {r: [4, 5], f: R => { const k = R.pick([10, 15, 20, 25]), a = 3 * k, b = 4 * k; return {q: `Un terrain rectangulaire mesure ${a} m sur ${b} m. Quelle distance parcourt-on en le traversant en diagonale ?`, s: `Pythagore : ${a}² + ${b}² = ${a * a + b * b} ; √${a * a + b * b} = ${5 * k}`, a: `${5 * k} m`}; }},
  {r: [4, 5], f: R => { const n = R.pick(PRENOMS), x = R.step(3000, 9000, 500), y = 2 * x + 1500; return {q: `On multiplie le nombre de pas de ${n} par 2, puis on ajoute 1 500 : on obtient ${fi(y)}. Combien de pas a fait ${n} ?`, s: `2x + 1 500 = ${fi(y)} ; 2x = ${fi(y - 1500)} ; x = ${fi(x)}`, a: `${fi(x)} pas`}; }}
];

/* Décalage : les banques ci-dessus sont écrites pour CM1 (0) → 3e (5) ; on ajoute PS, MS, GS, CP, CE1, CE2 devant. */
[DICTEES, ANGLAIS, PROBLEMES].forEach(a => a.forEach(x => { x.r = [x.r[0] + 6, x.r[1] + 6]; }));
DICTEES.push(
  DQ('Je cours vite comme un lapin.', 'faire répéter la phrase entière en articulant bien', 0, 2),
  DQ('Je saute dans le cerceau.', 'faire répéter, puis mimer l’action', 0, 2),
  DQ('Le ballon rouge roule dans la cour.', 'faire répéter ; chercher le mot qui dit la couleur', 0, 2),
  DQ('Je lance la balle à mon copain.', 'faire répéter, puis remplacer « copain » par un prénom', 0, 2),
  DQ('Après le sport, je bois de l’eau.', 'faire répéter ; parler de pourquoi on boit', 0, 2),
  DQ('Je marche sur la ligne sans tomber.', 'faire répéter, puis mimer l’équilibre', 0, 2),
  DQ('Nous dansons tous ensemble.', 'faire répéter en frappant les syllabes', 0, 2),
  DQ('Le soir, je dors dans mon lit.', 'faire répéter ; compter les mots de la phrase (GS)', 0, 2),
  DQ('Je cours.', 'son [ou] ; majuscule et point', 3, 3),
  DQ('Le vélo est rouge.', 'son [é] dans vélo ; majuscule et point', 3, 3),
  DQ('Tom a un ballon.', 'a (verbe avoir) sans accent', 3, 4),
  DQ('Lili saute à la corde.', 'à avec accent ; son [o] écrit « au »', 3, 4),
  DQ('Papa joue avec moi.', 'son [ou] ; son [wa] écrit « oi »', 3, 4),
  DQ('La balle est sur le mur.', 'est (verbe être) ; son [u]', 3, 4),
  DQ('Le matin, je marche jusqu’à l’école.', 'l’apostrophe (l’école) ; jusqu’à', 4, 5),
  DQ('Nous avons couru autour du stade.', 'nous avons + participe (couru)', 4, 5),
  DQ('Mes amis sautent très haut.', 'pluriel : amis, sautent ; h muet de haut', 4, 5),
  DQ('La maîtresse siffle le départ de la course.', 'accent circonflexe (maîtresse) ; double f, double s', 4, 5),
  DQ('Les joueurs portent un maillot bleu.', 'pluriel du verbe (portent) ; -ot de maillot', 4, 5),
  DQ('Demain, nous irons à la piscine.', 'futur (irons) ; virgule après Demain', 5, 5),
  DQ('Les enfants boivent de l’eau après la course.', 'pluriel du verbe boire (boivent)', 5, 5)
);
ANGLAIS.push(
  Object.assign(EQ('Hello!', 'Bonjour !', 0, 3), {pic: '👋'}), Object.assign(EQ('Goodbye!', 'Au revoir !', 0, 3), {pic: '👋'}),
  Object.assign(EQ('a ball', 'un ballon', 0, 2), {pic: '⚽'}), Object.assign(EQ('run', 'courir', 0, 3), {pic: '🏃'}),
  Object.assign(EQ('jump', 'sauter', 0, 3), {pic: '🤸'}), Object.assign(EQ('red', 'rouge', 0, 2), {pic: '🔴'}),
  Object.assign(EQ('blue', 'bleu', 0, 2), {pic: '🔵'}), Object.assign(EQ('one, two, three', 'un, deux, trois', 0, 3), {pic: '1️⃣ 2️⃣ 3️⃣'}),
  Object.assign(EQ('a cat', 'un chat', 0, 2), {pic: '🐱'}), Object.assign(EQ('water', 'de l’eau', 0, 3), {pic: '💧'}),
  Object.assign(EQ('an apple', 'une pomme', 0, 3), {pic: '🍎'}), Object.assign(EQ('a dog', 'un chien', 0, 2), {pic: '🐶'}),
  EQ('My name is Tom.', 'Je m’appelle Tom.', 3, 5), EQ('I am happy.', 'Je suis content.', 3, 5), EQ('I like football.', 'J’aime le football.', 3, 5),
  EQ('I can jump.', 'Je sais sauter.', 3, 5), EQ('Stand up!', 'Lève-toi !', 3, 4), EQ('Sit down, please.', 'Assieds-toi, s’il te plaît.', 3, 5),
  EQ('It is a blue ball.', 'C’est un ballon bleu.', 4, 5), EQ('I have got two cats.', 'J’ai deux chats.', 4, 5),
  EQ('How are you? I am fine.', 'Comment vas-tu ? Je vais bien.', 4, 5), EQ('Let’s run!', 'Courons !', 4, 5)
);
const EMO = (e, n) => Array(n).fill(e).join(' ');
PROBLEMES.push(
  {r: [0, 1], f: R => { const e = R.pick(['⚽', '🏀', '🏐']), n = R.int(1, 5); return {q: `Combien y a-t-il de ballons ?`, v: EMO(e, n), s: `On compte : ${Array.from({length: n}, (_, i) => i + 1).join(', ')}.`, a: String(n)}; }},
  {r: [1, 2], f: R => { const e = R.pick(['🏀', '⚽', '🥎']), a = R.int(1, 4), b = R.int(1, 3); return {q: `Il y a ${a} balle${a > 1 ? 's' : ''} dans le panier. On en ajoute ${b}. Combien y en a-t-il maintenant ?`, v: `${EMO(e, a)}  +  ${EMO(e, b)}`, s: `${a} + ${b} = ${a + b}`, a: `${a + b} balles`}; }},
  {r: [2, 3], f: R => { const n = R.int(4, 9), k = R.int(1, 3); return {q: `Il y a ${n} plots dans la cour. On en range ${k}. Combien en reste-t-il ?`, v: EMO('🔺', n), s: `${n} − ${k} = ${n - k}`, a: `${n - k} plots`}; }},
  {r: [2, 3], f: R => { const n = R.int(2, 4); return {q: `Chaque enfant a 2 pieds. Combien de pieds pour ${n} enfants ?`, v: EMO('🧒', n), s: Array(n).fill(2).join(' + ') + ` = ${2 * n}`, a: `${2 * n} pieds`}; }},
  {r: [3, 4], f: R => { const cp = R.f() < .5, a = R.int(3, 9), b = R.int(3, 9); return {q: `Dans l’équipe bleue, il y a ${a} enfants. Dans l’équipe rouge, il y en a ${b}. Combien d’enfants en tout ?`, s: `${a} + ${b} = ${a + b}`, a: `${a + b} enfants`}; }},
  {r: [3, 4], f: R => { const n = R.int(10, 20), k = R.int(2, 8); return {q: `Il y a ${n} balles dans le sac. On en sort ${k}. Combien en reste-t-il dans le sac ?`, s: `${n} − ${k} = ${n - k}`, a: `${n - k} balles`}; }},
  {r: [4, 5], f: R => { const t = R.int(2, 9); return {q: `Un tour de cour fait 50 pas. Combien de pas pour ${t} tours ?`, s: `${t} × 50 = ${t * 50}`, a: `${t * 50} pas`}; }},
  {r: [4, 5], f: R => { const a = R.step(120, 480, 10), b = R.step(120, 480, 10); return {q: `Lundi, la classe a fait ${a} tours de cour, et mardi ${b}. Combien de tours en tout ?`, s: `${a} + ${b} = ${a + b}`, a: `${a + b} tours`}; }},
  {r: [5, 6], f: R => { const g = R.pick([2, 3, 4, 5]), n = g * R.int(3, 6); return {q: `${n} enfants font des équipes de ${g}. Combien d’équipes ?`, s: `${n} ÷ ${g} = ${n / g}`, a: `${n / g} équipes`}; }}
);
const rtNom = k => k === 'd' && ui.rt.niv <= 2 ? 'Phrase du jour' : RT_PARTS[k][0];
const RT_PARTS = {d: ['Dictée', '#8E5BD0', 'dictee'], p: ['Problème', '#1E4FD8', 'probleme'], e: ['Anglais', '#E4572E', 'anglais']};
Object.assign(IC, {
  dictee: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  probleme: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h4"/>',
  anglais: '<path d="M4 5h10v8H8l-4 3z"/><path d="M14 9h6v8l-3-2h-5v-2"/>'
});
const JOURS5 = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'];
ui.rt = {niv: 6, parts: {d: true, p: true, e: true}, days: 1, seed: newSeed(), out: null, show: {}, proj: null, msg: ''};
function rtGenerate(){
  const z = ui.rt, R = rng(z.seed), L = z.niv, fit = x => L >= x.r[0] && L <= x.r[1];
  const dp = R.shuffle(DICTEES.filter(fit)), ep = R.shuffle(ANGLAIS.filter(fit)), pp = R.shuffle(PROBLEMES.filter(fit));
  z.out = Array.from({length: z.days}, (_, i) => {
    const en = ep[i % ep.length], toEn = L >= 8 && R.f() < .4;
    return {d: dp[i % dp.length], p: pp[i % pp.length].f(R), e: {src: toEn ? en.fr : en.en, ans: toEn ? en.en : en.fr, toEn, pic: en.pic || '', oral: L <= 3}};
  });
  z.show = {}; z.msg = '';
}
const canSpeak = () => 'speechSynthesis' in window;
function speak(text, lang){
  if (!canSpeak()) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = lang; u.rate = lang === 'fr-FR' ? 0.7 : 0.85;
    const v = speechSynthesis.getVoices().find(x => x.lang.replace('_', '-').toLowerCase().startsWith(lang.slice(0, 2).toLowerCase())); if (v) u.voice = v; speechSynthesis.speak(u); } catch(e){}
}
function rtBlock(k, day, i, big){
  const [, col, ic] = RT_PARTS[k], nom = rtNom(k), key = i + k, shown = !!ui.rt.show[key], sayBtn = (txt, lang, lbl) => canSpeak() ? `<button class="btn ghost sm" data-act="rt-say" data-l="${lang}" data-txt="${esc(txt)}">🔊 ${lbl}</button>` : '';
  let body = '';
  const mat = ui.rt.niv <= 2, lire = mat ? 'Lire la phrase' : 'Lire la dictée';
  if (k === 'd') body = big ? `<p class="rtins">${mat ? 'Écoute et répète la phrase.' : 'Écoute et écris la phrase.'}</p>${shown ? `<p class="rttxt">${esc(day.d.t)}</p><p class="rtf"><b>${mat ? 'Pour l’enseignant' : 'Point de vigilance'} :</b> ${esc(day.d.f)}</p>` : ''}<div class="row">${sayBtn(day.d.t, 'fr-FR', lire)}</div>`
    : `<p class="rttxt">${esc(day.d.t)}</p><p class="rtf"><b>${mat ? 'Pour l’enseignant' : 'Point de vigilance'} :</b> ${esc(day.d.f)}</p><div class="row">${sayBtn(day.d.t, 'fr-FR', lire)}</div>`;
  if (k === 'p') body = `<p class="rttxt">${esc(day.p.q)}</p>${day.p.v ? `<p class="rtpic">${esc(day.p.v)}</p>` : ''}${shown ? `<div class="rtans"><span>${esc(day.p.s)}</span><b>Réponse : ${esc(day.p.a)}</b></div>` : ''}`;
  if (k === 'e') body = `<p class="rtins">${day.e.oral ? 'Écoute et répète :' : day.e.toEn ? 'Translate into English / Traduis en anglais :' : 'Traduis en français :'}</p>${day.e.pic ? `<p class="rtpic">${day.e.pic}</p>` : ''}<p class="rttxt" lang="${day.e.toEn ? 'fr' : 'en'}">${esc(day.e.src)}</p>${shown ? `<div class="rtans"><b lang="${day.e.toEn ? 'en' : 'fr'}">${esc(day.e.ans)}</b></div>` : ''}<div class="row">${day.e.toEn ? (shown ? sayBtn(day.e.ans, 'en-GB', 'Écouter la réponse') : '') : sayBtn(day.e.src, 'en-GB', 'Écouter')}</div>`;
  const reveal = k === 'd' && !big ? '' : `<button class="link" data-act="rt-show" data-k="${key}">${shown ? 'Masquer la correction' : 'Voir la correction'}</button>`;
  return `<article class="rtcard" style="--c:${col}"><header><span class="rti"><svg viewBox="0 0 24 24" aria-hidden="true">${IC[ic]}</svg></span><h3>${nom}</h3>${reveal}</header>${body}</article>`;
}
function viewRoutines(){
  const z = ui.rt, ks = Object.keys(RT_PARTS).filter(k => z.parts[k]);
  let h = `<p class="muted" style="margin:0 0 14px;max-width:72ch">Une routine courte pour démarrer la journée : une phrase en dictée, un petit problème de calcul et une phrase d’anglais, adaptés au niveau. À projeter en classe ou à imprimer.</p>
  <section class="panel"><div class="fgrid" style="max-width:760px">
    <label class="fl2">Niveau<select class="in" data-rtk="niv">${RT_NIV.map((n, i) => `<option value="${i}" ${z.niv === i ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="fl2">Durée<select class="in" data-rtk="days"><option value="1" ${z.days === 1 ? 'selected' : ''}>Une journée</option><option value="5" ${z.days === 5 ? 'selected' : ''}>Une semaine (5 jours)</option></select></label></div>
    <div class="row" style="margin:6px 0 4px">${Object.keys(RT_PARTS).map(k => `<label class="chk2"><input type="checkbox" data-rtk="part" data-k="${k}" ${z.parts[k] ? 'checked' : ''}> ${rtNom(k)}</label>`).join('')}</div>
    <div class="row" style="margin-top:10px">${z.out ? `<button class="btn gold" data-act="rt-gen">Nouvelles routines</button><button class="btn ghost" data-act="rt-proj" data-i="0">Projeter en classe</button><button class="btn ghost" data-act="rt-word">Télécharger en Word</button>` : `<button class="btn big gold" data-act="rt-gen" ${ks.length ? '' : 'disabled'}>Générer la routine</button>`}</div>
    ${!ks.length ? '<p class="muted" style="margin:8px 0 0">Coche au moins une routine.</p>' : ''}${z.msg ? `<p class="muted" role="status" style="margin:10px 0 0">${esc(z.msg)}</p>` : ''}</section>`;
  if (z.out && ks.length) h += z.out.map((day, i) => `<section class="rtday"><div class="rtdh"><h2>${z.days > 1 ? JOURS5[i] : 'Routine du jour'} <small>· ${RT_NIV[z.niv]}</small></h2>${z.days > 1 ? `<button class="btn ghost sm" data-act="rt-proj" data-i="${i}">Projeter</button>` : ''}</div><div class="rtgrid">${ks.map(k => rtBlock(k, day, i, false)).join('')}</div></section>`).join('');
  if (z.out && z.proj != null && ks.length){
    const day = z.out[z.proj.i], k = ks[Math.min(z.proj.k, ks.length - 1)];
    h += `<div class="rtproj" role="dialog" aria-modal="true" aria-label="Projection"><div class="rtpbar"><span>${z.days > 1 ? JOURS5[z.proj.i] : 'Routine du jour'} · ${ks.indexOf(k) + 1} / ${ks.length}</span><span class="row"><button class="btn ghost sm" data-act="rt-pnav" data-n="-1" ${ks.indexOf(k) ? '' : 'disabled'}>‹ Précédent</button><button class="btn ghost sm" data-act="rt-pnav" data-n="1" ${ks.indexOf(k) < ks.length - 1 ? '' : 'disabled'}>Suivant ›</button><button class="btn sm" data-act="rt-pclose">Fermer</button></span></div>${rtBlock(k, day, z.proj.i, true)}</div>`;
  }
  return h;
}
function routinesDocx(){
  const z = ui.rt, ks = Object.keys(RT_PARTS).filter(k => z.parts[k]), title = `Routines – ${RT_NIV[z.niv]}`, B = [{t: 'title', text: title}, {t: 'meta', text: [state.prog && state.prog.etab, z.days > 1 ? 'Semaine' : 'Routine du jour'].filter(Boolean).join(' · ')}, {t: 'p', text: 'Nom : ………………………   Prénom : ………………………   Classe : ………'}];
  z.out.forEach((day, i) => {
    B.push({t: 'h1', text: z.days > 1 ? JOURS5[i] : 'Routine du jour'});
    const mat = z.niv <= 2;
    if (z.parts.d) B.push({t: 'h2', text: rtNom('d')}, mat ? {t: 'p', runs: [{text: 'À répéter : ', i: true}, {text: day.d.t, b: true}]} : {t: 'p', runs: [{text: 'Écris la phrase dictée.', i: true}]}, ...(mat ? [] : [{t: 'lines', n: 2}]));
    if (z.parts.p) B.push({t: 'h2', text: 'Problème'}, {t: 'p', text: day.p.q}, ...(day.p.v ? [{t: 'p', runs: [{text: day.p.v, sz: 40}]}] : []), {t: 'lines', n: mat ? 1 : 2});
    if (z.parts.e) B.push({t: 'h2', text: 'Anglais'}, {t: 'p', runs: [{text: day.e.oral ? 'Écoute et répète : ' : day.e.toEn ? 'Traduis en anglais : ' : 'Traduis en français : ', i: true}, {text: (day.e.pic ? day.e.pic + '  ' : '') + day.e.src, b: true}]}, ...(day.e.oral ? [] : [{t: 'lines', n: 1}]));
  });
  B.push({t: 'break'}, {t: 'title', text: 'Corrigé'});
  z.out.forEach((day, i) => {
    B.push({t: 'h2', text: z.days > 1 ? JOURS5[i] : 'Routine du jour'});
    const items = [];
    if (z.parts.d) items.push([{text: rtNom('d') + ' : ', b: true}, {text: day.d.t + ' '}, {text: '(point de vigilance : ' + day.d.f + ')', i: true, color: '586C7B'}]);
    if (z.parts.p) items.push([{text: 'Problème : ', b: true}, {text: day.p.s + ' → '}, {text: day.p.a, b: true}]);
    if (z.parts.e) items.push([{text: 'Anglais : ', b: true}, {text: day.e.ans}]);
    B.push({t: 'list', items});
  });
  return DOCX.build(B, {title, footer: 'CC2S Kit École · Routines'});
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset || !t.dataset.rtk) return;
  const z = ui.rt, k = t.dataset.rtk;
  if (k === 'part') z.parts[t.dataset.k] = t.checked; else z[k] = +t.value;
  if (z.out && k !== 'part'){ rtGenerate(); } render();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.rt.proj != null){ ui.rt.proj = null; render(); } });
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const z = ui.rt;
  switch (t.dataset.act){
    case 'rt-gen': z.seed = newSeed(); rtGenerate(); render(); break;
    case 'rt-show': z.show[t.dataset.k] = !z.show[t.dataset.k]; render(); break;
    case 'rt-say': speak(t.dataset.txt, t.dataset.l); break;
    case 'rt-proj': z.proj = {i: +t.dataset.i, k: 0}; render(); break;
    case 'rt-pnav': if (z.proj){ z.proj.k = Math.max(0, z.proj.k + +t.dataset.n); render(); } break;
    case 'rt-pclose': z.proj = null; if (canSpeak()) speechSynthesis.cancel(); render(); break;
    case 'rt-word': if (z.out){ z.msg = await downloadBlob(fileSlug('routines ' + RT_NIV[z.niv] + (z.days > 1 ? ' semaine' : '')) + '.docx', routinesDocx()); render(); } break;
  }
});

/* ---------- APQ : activité physique quotidienne ---------- */
const X = (n, d, lieu, int, kind) => ({n, d, lieu, int, kind: kind || 'ex'});
const APQ_EX = [
  X('Sauts écartés', 'Sauter en écartant bras et jambes, puis revenir pieds joints. Atterrir en douceur sur l’avant des pieds.', 'both', 2),
  X('Montées de genoux', 'Courir sur place en montant les genoux à hauteur des hanches. Les bras accompagnent.', 'both', 3),
  X('Talons-fesses', 'Courir sur place en ramenant les talons vers les fesses.', 'both', 2),
  X('Squats', 'Pieds écartés largeur d’épaules, descendre comme pour s’asseoir sur la chaise sans la toucher, puis remonter. Le dos reste droit.', 'both', 2),
  X('La chaise', 'Dos contre le mur, genoux pliés à angle droit, tenir la position. Bras croisés sur la poitrine.', 'classe', 2),
  X('Gainage', 'En planche sur les avant-bras (ou sur les genoux pour simplifier), le corps bien aligné de la tête aux pieds.', 'both', 2),
  X('Fentes alternées', 'Un grand pas en avant, plier les deux genoux, revenir. Changer de jambe à chaque fois.', 'both', 2),
  X('Course sur place rapide', 'Petits appuis très rapides sur l’avant des pieds, le plus vite possible.', 'both', 3),
  X('Boxe dans le vide', 'Enchaîner des coups de poing dans le vide devant soi, en restant léger sur ses appuis. Sans contact.', 'classe', 3),
  X('Pointes de pieds', 'Monter sur la pointe des pieds puis redescendre lentement. On peut se tenir au dossier de la chaise.', 'classe', 1),
  X('Équilibre sur un pied', 'Tenir sur un pied, bras écartés, puis changer. Plus difficile : fermer les yeux.', 'both', 1),
  X('Moulinets de bras', 'Faire de grands cercles avec les bras vers l’avant, puis vers l’arrière.', 'both', 1),
  X('Le grand soleil', 'Bras tendus vers le ciel en inspirant, puis descendre toucher ses pieds en soufflant, genoux souples.', 'both', 1),
  X('Jacques a dit', 'L’enseignant donne des consignes (sauter, tourner, s’accroupir…) : on ne les fait que si elles commencent par « Jacques a dit ».', 'classe', 2, 'jeu'),
  X('Le miroir', 'Par deux, face à face : l’un fait des mouvements lents, l’autre l’imite comme dans un miroir. On inverse les rôles.', 'classe', 1, 'jeu'),
  X('Statues musicales', 'On danse librement sur la musique ; quand elle s’arrête, tout le monde se fige en statue.', 'classe', 2, 'jeu'),
  X('Danse de la classe', 'Reproduire une courte chorégraphie de 4 mouvements montrée par l’enseignant ou un élève, sur une musique.', 'both', 2, 'jeu'),
  X('Course lente', 'Courir à petite allure autour de la cour en pouvant parler avec son voisin.', 'ext', 2),
  X('Marche rapide', 'Marcher vite autour de la cour en balançant les bras.', 'ext', 1),
  X('Corde à sauter', 'Sauter à la corde à pieds joints, puis en alternant les pieds.', 'ext', 3),
  X('Sauts de grenouille', 'S’accroupir puis sauter le plus loin possible vers l’avant, atterrir accroupi. Enchaîner.', 'ext', 3),
  X('Navettes', 'Aller-retour entre deux lignes distantes de 10 m, en touchant la ligne à chaque fois.', 'ext', 3),
  X('Pas chassés', 'Se déplacer de côté en pas chassés, sans croiser les pieds, puis changer de sens.', 'ext', 2),
  X('Cloche-pied', 'Avancer en sautant sur un pied jusqu’à la ligne, revenir sur l’autre pied.', 'ext', 2),
  X('Loup glacé', 'Un ou deux loups touchent les joueurs, qui se figent. Un joueur libre peut délivrer un camarade en passant sous ses jambes.', 'ext', 3, 'jeu'),
  X('L’épervier', 'Les joueurs traversent la cour d’un camp à l’autre sans se faire toucher par l’épervier. Les joueurs touchés deviennent éperviers.', 'ext', 3, 'jeu'),
  X('Relais en équipes', 'Par équipes de 4 à 6 en colonne : chacun court jusqu’au plot, le contourne et revient taper dans la main du suivant.', 'ext', 3, 'jeu'),
  X('Les déménageurs', 'Deux équipes : transporter un à un les objets (balles, plots) de sa caisse vers sa maison le plus vite possible.', 'ext', 3, 'jeu'),
  X('Parcours d’agilité', 'Slalom entre les plots, sauts par-dessus des lattes, passage sous une corde : enchaîner le parcours en boucle.', 'ext', 2, 'jeu'),
  X('Course à thème', 'Par équipes, un coureur de chaque équipe part au signal ; le premier à la ligne marque un point. On change de déplacement à chaque manche (à reculons, cloche-pied, pas chassés…) et on finit par un relais.', 'ext', 3, 'jeu'),
  X('Le béret', 'Deux équipes numérotées face à face ; au numéro appelé, les deux joueurs courent attraper le foulard et revenir sans se faire toucher.', 'ext', 2, 'jeu')
];
const APQ_COOL = X('Retour au calme', 'Marcher lentement, puis respirer profondément : inspirer 4 secondes, souffler 6 secondes. Secouer doucement bras et jambes.', 'both', 1);
const APQ_WARM = X('Échauffement', 'Marcher puis trottiner sur place, faire des moulinets de bras et des rotations de chevilles.', 'both', 1);
const APQ_RES = [
  ['Fiches d’activités « 30 minutes » (académie de Paris)', 'https://pedagogie-nord.ac-lille.fr/docuweb/eps-30-minutes/docs/30minutes-fiches-activites-ac-Paris.pdf'],
  ['Les pauses actives en classe (académie de Guadeloupe)', 'https://ste-anne-marie-galante.ien.ac-guadeloupe.fr/wp-content/uploads/sites/66/2021/09/LES-PAUSES-ACTIVES-EN-CLASSE.pdf'],
  ['30 minutes d’APQ (circonscription de Nanterre 2)', 'https://ien-nanterre2.ac-versailles.fr/wp-content/uploads/sites/434/2021/11/30APQ.pdf']
];
const APQ_MODES = {
  videos: ['Vidéos', '16 vidéos avec Pep (5 min ou 7 min 30, matin ou après-midi) et les vidéos de l’école.', '#E0457B', '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>'],
  ext: ['Exercices en extérieur', 'Jeux de course, relais et défis pour la cour.', '#2E9E5B', '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'],
  theme: ['Course à thème', 'Par équipes : le premier à la ligne marque un point, avec un déplacement différent à chaque manche et un relais pour finir.', '#E4572E', '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>'],
  classe: ['Exercices en classe', 'Pauses actives à côté de sa chaise, sans matériel.', '#1E4FD8', '<path d="M4 20V10l8-6 8 6v10"/><path d="M9 20v-6h6v6"/>']
};
const APQ_INT = {1: 'Douce', 2: 'Modérée', 3: 'Dynamique'};
ui.apq = {mode: '', dur: 10, int: 2, seed: newSeed(), plan: null, run: null, vt: '', vu: '', vl: 'both', vmsg: '', play: ''};
function apqVideos(){ return (state.prog && Array.isArray(state.prog.videos)) ? state.prog.videos : []; }
function apqEmbed(u){
  let m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/); if (m) return 'https://www.youtube-nocookie.com/embed/' + m[1] + '?autoplay=1';
  m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/); if (m) return 'https://player.vimeo.com/video/' + m[1] + '?autoplay=1';
  m = u.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/); if (m) return 'https://www.dailymotion.com/embed/video/' + m[1] + '?autoplay=1';
  return '';
}
function apqPlan(){
  const z = ui.apq, R = rng(z.seed), lieu = z.mode, total = z.dur * 60;
  const pool = APQ_EX.filter(e => (e.lieu === lieu || e.lieu === 'both') && Math.abs(e.int - z.int) <= 1);
  const warm = Math.min(120, Math.round(total * .15 / 30) * 30) || 60, cool = total >= 600 ? 120 : 60;
  const steps = [{x: APQ_WARM, sec: warm, k: 'effort'}];
  let left = total - warm - cool;
  const exs = R.shuffle(pool.filter(e => e.kind === 'ex')), jeux = R.shuffle(pool.filter(e => e.kind === 'jeu'));
  const work = z.int === 1 ? 30 : z.int === 2 ? 40 : 45, rest = 60 - work;
  let ie = 0, ij = 0, sinceGame = 0;
  while (left >= 60){
    const useGame = jeux.length && ij < jeux.length && left >= 240 && (lieu === 'ext' ? sinceGame >= 2 : sinceGame >= 4);
    if (useGame){ const g = Math.min(lieu === 'ext' ? 360 : 180, Math.floor(left / 60) * 60); steps.push({x: jeux[ij++], sec: g, k: 'effort'}); left -= g; sinceGame = 0; continue; }
    if (!exs.length) break;
    steps.push({x: exs[ie++ % exs.length], sec: work, k: 'effort'}, {x: null, sec: rest, k: 'repos'}); left -= 60; sinceGame++;
  }
  if (steps[steps.length - 1].k === 'repos') steps[steps.length - 1].sec += left; else steps.push({x: null, sec: left, k: 'repos'});
  steps.push({x: APQ_COOL, sec: cool, k: 'effort'});
  return steps.filter(s => s.sec > 0);
}
const fmtT = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function viewApq(){
  const z = ui.apq;
  if (!z.mode) return `<p class="muted" style="margin:0 0 14px;max-width:72ch">Séances d’activité physique quotidienne : avec chrono en extérieur ou en classe, course à thème par équipes, défis actifs en maths et en anglais.</p>
    <div class="lgrid">${Object.entries(APQ_MODES).filter(([k]) => k !== 'videos').map(([k, [nom, d, col, ic]]) => launchTile(`data-act="apq-mode" data-v="${k}"`, nom, d, ic, col)).join('')}${launchTile('data-act="tab" data-tab="apq-maths"', 'APQ et maths', AD_KIND.maths[1], IC.probleme, AD_KIND.maths[2])}${launchTile('data-act="tab" data-tab="apq-ang"', 'APQ et anglais', AD_KIND.ang[1], IC.anglais, AD_KIND.ang[2])}</div>`;
  const [nom, , col, ic] = APQ_MODES[z.mode];
  const head = `<div class="row" style="margin-bottom:12px"><button class="btn ghost sm" data-act="apq-mode" data-v="">‹ Séances</button>${Object.entries(APQ_MODES).filter(([k]) => k !== 'videos').map(([k, [n]]) => `<button class="chip ${k === z.mode ? 'on' : ''}" data-act="apq-mode" data-v="${k}">${n}</button>`).join('')}</div>`;
  if (z.mode === 'videos'){ z.mode = ''; return viewApq(); }
  if (z.mode === 'theme') return head + ctView();
  const steps = z.plan, tot = steps ? steps.reduce((a, s) => a + s.sec, 0) : 0;
  let h = head + `<section class="panel" style="--c:${col}"><div class="qzh"><span class="thi" style="--c:${col}"><svg viewBox="0 0 24 24" aria-hidden="true">${ic}</svg></span><div><h2>${nom}</h2><p class="muted" style="margin:2px 0 0">${esc(APQ_MODES[z.mode][1])}</p></div></div>
    <div class="fgrid" style="max-width:560px;margin-top:14px"><label class="fl2">Durée<select class="in" data-apk="dur">${[5, 10, 15, 20, 30].map(n => `<option value="${n}" ${z.dur === n ? 'selected' : ''}>${n} minutes</option>`).join('')}</select></label>
    <label class="fl2">Intensité<select class="in" data-apk="int">${Object.entries(APQ_INT).map(([k, l]) => `<option value="${k}" ${z.int === +k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="row" style="margin-top:8px"><button class="btn big gold" data-act="apq-start">▶ Lancer avec le chrono</button><button class="btn ghost" data-act="apq-new">Autre proposition</button></div></section>`;
  if (steps) h += `<section class="panel"><h2>Déroulé · ${fmtT(tot)} <small class="muted">· intensité ${APQ_INT[z.int].toLowerCase()}</small></h2><ol class="apqlist">${steps.map(s => s.k === 'repos' ? `<li class="rep"><span class="apt">${fmtT(s.sec)}</span><span>Récupération</span></li>` : `<li><span class="apt">${fmtT(s.sec)}</span><div><span><strong>${esc(s.x.n)}</strong>${s.x.kind === 'jeu' ? ' <span class="tag">jeu</span>' : ''}</span><small>${esc(s.x.d)}</small></div></li>`).join('')}</ol>
    <p class="muted" style="margin:10px 0 0">Sécurité : espace dégagé autour de chacun, chaussures adaptées, eau à disposition. Un élève qui a mal s’arrête et le signale.</p></section>`;
  if (z.run) h += apqRunView();
  return h;
}
function apqRunView(){
  const z = ui.apq, r = z.run, s = z.plan[r.i], nx = z.plan[r.i + 1];
  if (!s) return `<div class="rtproj apqrun"><div class="rtpbar"><span>APQ terminée</span><button class="btn sm" data-act="apq-stop">Fermer</button></div><div class="apqbig"><div class="apqname">Bravo, séance terminée !</div><div class="apqdesc">Pensez à boire un peu d’eau.</div></div></div>`;
  return `<div class="rtproj apqrun ${s.k}" role="dialog" aria-modal="true" aria-label="Chrono APQ"><div class="rtpbar"><span>${r.i + 1} / ${z.plan.length}</span><span class="row"><button class="btn ghost sm" data-act="apq-pause">${r.paused ? '▶ Reprendre' : '❚❚ Pause'}</button><button class="btn ghost sm" data-act="apq-skip">Passer ›</button><button class="btn sm" data-act="apq-stop">Fermer</button></span></div>
    <div class="apqbig"><div class="apqphase">${s.k === 'repos' ? 'Récupération' : 'C’est parti !'}</div><div class="apqname">${esc(s.k === 'repos' ? 'On souffle…' : s.x.n)}</div>${s.k !== 'repos' && pepKey(s.x.n) ? `<div class="pepbox pep-live" data-k="${pepKey(s.x.n)}">${FIG.svg(pepKey(s.x.n), 0, {bg: false})}</div>` : ''}<div class="apqclock" id="apq-left">${fmtT(r.left)}</div>
    <div class="pbar big"><span id="apq-bar" style="width:${(100 - r.left / s.sec * 100).toFixed(1)}%"></span></div>
    ${s.k === 'repos' ? '' : `<div class="apqdesc">${esc(s.x.d)}</div>`}
    ${nx ? `<div class="apqnext">Ensuite : <b>${esc(nx.k === 'repos' ? 'récupération' : nx.x.n)}</b></div>` : ''}</div></div>`;
}
function apqVideosView(){
  const z = ui.apq, vids = apqVideos(), edit = canWrite && fullStaff(), LBL = {both: 'Classe ou extérieur', classe: 'En classe', ext: 'En extérieur'};
  let h = apqCatalogue() + ``+ pepCatalog() + `
  <section class="panel"><h2>Vidéos de l’école</h2>${vids.length ? `<div class="vgrid">${vids.map((v, i) => { const emb = apqEmbed(v.u), on = z.play === String(i);
    return `<article class="vcard">${on && emb ? `<div class="vframe"><iframe src="${esc(emb)}" title="${esc(v.t)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>` : `<button class="vthumb" ${emb ? `data-act="apq-play" data-i="${i}"` : `data-act="apq-open" data-u="${esc(v.u)}"`} aria-label="Lire ${esc(v.t)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M10 8l6 4-6 4z"/></svg></button>`}
      <div class="vmeta"><strong>${esc(v.t)}</strong><span class="tag">${LBL[v.l] || LBL.both}</span>${emb ? '' : '<small class="muted">s’ouvre dans un nouvel onglet</small>'}${edit ? `<button class="link" data-act="apq-vdel" data-i="${i}">Retirer</button>` : ''}</div></article>`; }).join('')}</div>`
    : `<div class="empty"><strong>Aucune vidéo pour l’instant</strong>${edit ? 'Ajoute ci-dessous les liens des vidéos que tu utilises (YouTube, Vimeo, Dailymotion ou autre site).' : 'L’administrateur peut ajouter des vidéos.'}</div>`}</section>`;
  if (edit) h += `<section class="panel"><h2>Ajouter une vidéo</h2><div class="fgrid"><label class="fl2">Titre<input class="in" data-apv="vt" maxlength="80" value="${esc(z.vt)}" placeholder="Ex. Danse du matin"></label><label class="fl2">Lien de la vidéo<input class="in" data-apv="vu" maxlength="300" value="${esc(z.vu)}" placeholder="https://www.youtube.com/watch?v=…"></label>
    <label class="fl2">Où ?<select class="in" data-apv="vl">${Object.entries(LBL).map(([k, l]) => `<option value="${k}" ${z.vl === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="row"><button class="btn gold" data-act="apq-vadd">Ajouter</button>${z.vmsg ? `<span class="muted" role="status">${esc(z.vmsg)}</span>` : ''}</div>
    <p class="muted" style="margin:10px 0 0">Vérifie que la vidéo est adaptée aux élèves et que son usage en classe est autorisé. Les vidéos YouTube sont lues en mode « confidentialité renforcée ».</p></section>`;
  h += `<section class="panel"><h2>Ressources officielles</h2><ul class="apqres">${APQ_RES.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul></section>`;
  return h;
}
let apqTimer = null, apqAC = null;
function apqBeep(f, d){ try { apqAC = apqAC || new (window.AudioContext || window.webkitAudioContext)(); const o = apqAC.createOscillator(), g = apqAC.createGain(); o.frequency.value = f; o.connect(g); g.connect(apqAC.destination); g.gain.setValueAtTime(.25, apqAC.currentTime); g.gain.exponentialRampToValueAtTime(.001, apqAC.currentTime + d); o.start(); o.stop(apqAC.currentTime + d); } catch(e){} }
function apqTick(){
  const z = ui.apq, r = z.run; if (!r || ui.tab !== 'apq'){ clearInterval(apqTimer); apqTimer = null; if (r && ui.tab !== 'apq') z.run = null; return; }
  if (r.paused || r.i >= z.plan.length) return;
  const now = Date.now(); r.left -= (now - r.last) / 1000; r.last = now;
  if (r.left <= 3.05 && r.left > 0 && Math.ceil(r.left) !== r.beep){ r.beep = Math.ceil(r.left); apqBeep(660, .12); }
  if (r.left <= 0){ r.i++; const s = z.plan[r.i]; r.left = s ? s.sec : 0; r.beep = 0; apqBeep(s ? 990 : 1320, s ? .35 : .8); render(); return; }
  const el = document.getElementById('apq-left'), bar = document.getElementById('apq-bar'), s = z.plan[r.i];
  if (el) el.textContent = fmtT(r.left); if (bar) bar.style.width = (100 - r.left / s.sec * 100).toFixed(1) + '%';
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.apk){ ui.apq[t.dataset.apk] = +t.value; ui.apq.plan = apqPlan(); render(); }
  else if (t.dataset.apv){ ui.apq[t.dataset.apv] = t.value; }
});
document.addEventListener('input', e => { const t = e.target; if (t && t.dataset && t.dataset.apv) ui.apq[t.dataset.apv] = t.value; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.apq.run){ ui.apq.run = null; render(); } });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const z = ui.apq;
  switch (t.dataset.act){
    case 'apq-mode': z.mode = t.dataset.v; z.play = ''; z.run = null; if (z.mode && z.mode !== 'videos' && z.mode !== 'theme'){ z.seed = newSeed(); z.plan = apqPlan(); } render(); window.scrollTo({top: 0}); break;
    case 'apq-new': z.seed = newSeed(); z.plan = apqPlan(); render(); break;
    case 'apq-start': if (!z.plan) z.plan = apqPlan(); z.run = {i: 0, left: z.plan[0].sec, last: Date.now(), paused: false, beep: 0}; apqBeep(990, .35); clearInterval(apqTimer); apqTimer = setInterval(apqTick, 200); render(); break;
    case 'apq-pause': if (z.run){ z.run.paused = !z.run.paused; z.run.last = Date.now(); render(); } break;
    case 'apq-skip': if (z.run && z.run.i < z.plan.length){ z.run.i++; const s = z.plan[z.run.i]; z.run.left = s ? s.sec : 0; z.run.last = Date.now(); render(); } break;
    case 'apq-stop': z.run = null; clearInterval(apqTimer); apqTimer = null; render(); break;
    case 'apq-play': z.play = t.dataset.i; render(); break;
    case 'apq-open': window.open(t.dataset.u, '_blank', 'noopener'); break;
    case 'apq-vadd': { if (!(canWrite && fullStaff())) break; const u = z.vu.trim(), ti = z.vt.trim();
      if (!ti || !/^https:\/\/[^\s]+$/.test(u)){ z.vmsg = 'Indique un titre et un lien qui commence par https://'; render(); break; }
      state.prog = state.prog || {}; state.prog.videos = apqVideos().concat([{t: ti.slice(0, 80), u: u.slice(0, 300), l: z.vl}]).slice(0, 60); touch();
      z.vt = ''; z.vu = ''; z.vmsg = 'Vidéo ajoutée.'; render(); break; }
    case 'apq-vdel': if (canWrite && fullStaff()){ state.prog.videos = apqVideos().filter((_, i) => i !== +t.dataset.i); z.play = ''; touch(); render(); } break;
  }
});

/* — Animation de Pep (chrono et démonstrations) — */
const PEP_MAP = {'sauts écartés': 'jacks', 'montées de genoux': 'genoux', 'talons-fesses': 'talons', 'squats': 'squat', 'gainage': 'gainage', 'fentes alternées': 'fentes', 'course sur place rapide': 'course', 'course lente': 'course', 'boxe dans le vide': 'boxe', 'équilibre sur un pied': 'flamant', 'moulinets de bras': 'moulinets', 'le grand soleil': 'soleil', 'retour au calme': 'souffle', 'échauffement': 'moulinets'};
const pepKey = n => PEP_MAP[String(n).toLowerCase()] || '';
let pepRaf = 0, pepLast = 0;
function pepLoop(ts){
  pepRaf = 0; const els = document.querySelectorAll('.pep-live'); if (!els.length) return;
  if (ts - pepLast > 40){ pepLast = ts; const paused = ui.apq.run && ui.apq.run.paused;
    els.forEach(el => { if (paused && el.closest('.apqrun')) return; const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return; el.innerHTML = FIG.svg(el.dataset.k, ts / 1000, {bg: !el.closest('.apqrun')}); }); }
  if (!REDUCED) pepRaf = requestAnimationFrame(pepLoop);
}
new MutationObserver(() => { if (!pepRaf && document.querySelector('.pep-live')) pepRaf = requestAnimationFrame(pepLoop); }).observe(document.getElementById('view') || document.body, {childList: true, subtree: true});
/* — APQ : course à thème par équipes — */
const CT_MODES = [
  {n: 'Course en avant', d: 'Départ debout, courir le plus vite possible jusqu’à la ligne.'},
  {n: 'À reculons', d: 'Courir en arrière en regardant par-dessus son épaule. Pas trop vite : on garde l’équilibre !'},
  {n: 'Pas chassés', d: 'De côté, sans croiser les pieds, épaules face au côté du terrain.'},
  {n: 'Cloche-pied droit', d: 'Uniquement sur le pied droit. Si l’autre pied touche le sol, on repart de là où on est en faute.'},
  {n: 'Cloche-pied gauche', d: 'Uniquement sur le pied gauche.'},
  {n: 'Pieds joints', d: 'Sauter pieds joints jusqu’à la ligne, les pieds ne se séparent jamais.'},
  {n: 'Sauts de grenouille', d: 'Accroupi, sauter loin vers l’avant et retomber accroupi.'},
  {n: 'Talons-fesses', d: 'Avancer en ramenant les talons aux fesses à chaque pas.'},
  {n: 'Montées de genoux', d: 'Avancer en montant les genoux à hauteur des hanches.'},
  {n: 'Pas de géant', d: 'Le moins de pas possible : des enjambées immenses, sans courir.'},
  {n: 'Marche de l’ours', d: 'À quatre pattes, mains et pieds au sol, genoux décollés.'},
  {n: 'Marche du crabe', d: 'Assis, mains et pieds au sol, ventre vers le ciel : avancer pieds en premier.', s: 'sur sol propre et sec'},
  {n: 'Départ assis', d: 'Départ assis dos à la ligne d’arrivée : au signal, se lever, se retourner et sprinter.'},
  {n: 'Départ allongé', d: 'Départ allongé sur le ventre, mains sous les épaules : au signal, se relever et sprinter.', s: 'sur sol propre et sec'},
  {n: 'Balle entre les mains', d: 'Courir en portant une balle (ou un plot) à deux mains devant soi. Si elle tombe, on la ramasse sur place.'},
  {n: 'Slalom', d: 'Contourner les plots en slalom jusqu’à la ligne.', m: 'plots'},
  {n: 'Pas croisés', d: 'De côté en croisant les pieds devant puis derrière (pas de « grapevine »).'},
  {n: 'Course au signal sonore', d: 'Prêts, mais on ne part qu’au coup de sifflet : un faux départ = on recule d’un mètre.'}
];
const CT_RELAIS = {n: 'Relais final', d: 'Tous les joueurs de l’équipe courent à tour de rôle : aller jusqu’à la ligne, revenir et taper dans la main du suivant. La première équipe dont le dernier coureur revient franchir la ligne de départ gagne.'};
const CT_TEAMS = [['Rouges', '#E4572E', '#fff'], ['Bleus', '#1E4FD8', '#fff'], ['Verts', '#2E9E5B', '#fff'], ['Jaunes', '#F5B700', '#1a1a1a'], ['Violets', '#8E5BD0', '#fff'], ['Oranges', '#FF8A1F', '#1a1a1a']];
ui.apq.ct = {teams: 4, size: 5, rounds: 8, dist: 15, rp: 3, seed: newSeed(), list: null, res: [], run: false};
function ctGen(){ const c = ui.apq.ct, R = rng(c.seed); let l = R.shuffle(CT_MODES.filter(m => m.n !== 'Course en avant')); c.list = [CT_MODES[0], ...l.slice(0, c.rounds - 2), CT_RELAIS]; c.res = []; }
function ctScores(){ const c = ui.apq.ct, sc = Array(c.teams).fill(0); c.res.forEach((w, i) => { if (w != null && w >= 0) sc[w] += i === c.list.length - 1 ? c.rp : 1; }); return sc; }
function ctBoard(big){
  const c = ui.apq.ct, sc = ctScores(), mx = Math.max(1, ...sc);
  return `<div class="ctboard ${big ? 'big' : ''}">${CT_TEAMS.slice(0, c.teams).map(([n, col], i) => `<div class="ctrow"><span class="ctn" style="--c:${col}">${n}</span><span class="ctbar"><span style="width:${(sc[i] / mx * 100).toFixed(1)}%;background:${col}"></span></span><b>${sc[i]}</b></div>`).join('')}</div>`;
}
function ctView(){
  const c = ui.apq.ct; if (!c.list) ctGen();
  const sel = (k, opts, f) => `<select class="in" data-ctk="${k}">${opts.map(v => `<option value="${v}" ${c[k] === v ? 'selected' : ''}>${f(v)}</option>`).join('')}</select>`;
  let h = `<section class="panel"><div class="qzh"><span class="thi" style="--c:#E4572E"><svg viewBox="0 0 24 24" aria-hidden="true">${APQ_MODES.theme[3]}</svg></span><div><h2>Course à thème</h2><p class="muted" style="margin:2px 0 0">${esc(APQ_MODES.theme[1])}</p></div></div>
    <div class="fgrid" style="margin-top:14px">
      <label class="fl2">Équipes${sel('teams', [2, 3, 4, 5, 6], v => v + ' équipes')}</label>
      <label class="fl2">Joueurs par équipe${sel('size', [3, 4, 5, 6, 7, 8], v => v + ' joueurs')}</label>
      <label class="fl2">Manches${sel('rounds', [6, 8, 10, 12], v => v + ' manches')}</label>
      <label class="fl2">Distance${sel('dist', [10, 15, 20, 25], v => v + ' m')}</label>
      <label class="fl2">Points du relais final${sel('rp', [1, 2, 3, 5], v => v + ' point' + (v > 1 ? 's' : ''))}</label></div>
    <div class="row" style="margin-top:8px"><button class="btn big gold" data-act="ct-start">▶ ${c.res.length ? 'Reprendre' : 'Commencer'}</button><button class="btn ghost" data-act="ct-new">Autres déplacements</button>${c.res.length ? '<button class="btn ghost" data-act="ct-reset">Remettre les scores à zéro</button>' : ''}</div></section>
  <section class="panel"><h2>Organisation</h2><ul class="apqres"><li>Équipes en colonne derrière la ligne de départ, une chasuble de couleur par équipe. Ligne d’arrivée à ${c.dist} m, couloirs d’au moins 2 m entre les équipes.</li>
    <li>À chaque manche, un coureur par équipe part au signal (on tourne : coureur n° 1, puis n° 2…). Le premier à franchir la ligne marque <b>1 point</b> pour son équipe.</li>
    <li>Le relais final rapporte <b>${c.rp} point${c.rp > 1 ? 's' : ''}</b>. Avec des équipes de tailles différentes, un joueur de l’équipe la moins nombreuse court deux fois.</li></ul></section>
  <section class="panel"><h2>Les manches</h2><ol class="apqlist">${c.list.map((m, i) => `<li ${c.res[i] != null ? 'class="done"' : ''}><span class="apt">${i === c.list.length - 1 ? 'Final' : i + 1}</span><div><span><strong>${esc(m.n)}</strong>${c.res[i] != null && c.res[i] >= 0 ? ` <span class="tag" style="background:${CT_TEAMS[c.res[i]][1]};color:${CT_TEAMS[c.res[i]][2]};border-color:transparent">${CT_TEAMS[c.res[i]][0]}</span>` : ''}</span><small>${esc(m.d)}${m.s ? ' Attention : ' + esc(m.s) + '.' : ''}${m.m ? ' Matériel : ' + esc(m.m) + '.' : ''}</small></div></li>`).join('')}</ol></section>`;
  if (c.res.length) h += `<section class="panel"><h2>Scores</h2>${ctBoard(false)}</section>`;
  if (c.run) h += ctRunView();
  return h;
}
function ctRunView(){
  const c = ui.apq.ct, i = c.res.length, m = c.list[i], last = i === c.list.length - 1;
  if (!m){
    const sc = ctScores(), order = CT_TEAMS.slice(0, c.teams).map((t, k) => ({t, s: sc[k]})).sort((a, b) => b.s - a.s), top = order[0].s, win = order.filter(o => o.s === top);
    return `<div class="rtproj ctrun"><div class="rtpbar"><span>Course à thème terminée</span><span class="row"><button class="btn ghost sm" data-act="ct-undo">‹ Annuler la dernière manche</button><button class="btn sm" data-act="ct-close">Fermer</button></span></div>
      <div class="apqbig"><div class="apqphase">Victoire</div><div class="apqname">${win.map(w => `<span style="color:${w.t[1]}">${w.t[0]}</span>`).join(' et ')} !</div>${ctBoard(true)}</div></div>`;
  }
  return `<div class="rtproj ctrun" role="dialog" aria-modal="true" aria-label="Course à thème"><div class="rtpbar"><span>${last ? 'Relais final' : `Manche ${i + 1} / ${c.list.length - 1}`} · ${c.dist} m</span><span class="row"><button class="btn ghost sm" data-act="ct-undo" ${i ? '' : 'disabled'}>‹ Annuler</button><button class="btn sm" data-act="ct-close">Fermer</button></span></div>
    <div class="apqbig"><div class="apqphase">${last ? `Tous les joueurs · ${c.rp} point${c.rp > 1 ? 's' : ''} en jeu` : `Coureur n° ${i % c.size + 1} de chaque équipe`}</div><div class="apqname">${esc(m.n)}</div><div class="apqdesc">${esc(m.d)}${m.s ? ' <b>Attention : ' + esc(m.s) + '.</b>' : ''}</div>
    <div class="ctwin"><span class="muted">Qui arrive en premier ?</span><div class="ctbtns">${CT_TEAMS.slice(0, c.teams).map(([n, col, fg], k) => `<button class="ctb" data-act="ct-win" data-t="${k}" style="background:${col};color:${fg}">${n}</button>`).join('')}<button class="btn ghost" data-act="ct-win" data-t="-1">Égalité</button></div></div>
    ${ctBoard(true)}</div></div>`;
}
document.addEventListener('change', e => { const t = e.target; if (!t || !t.dataset || !t.dataset.ctk) return; const c = ui.apq.ct, k = t.dataset.ctk; c[k] = +t.value; if (k === 'rounds' || k === 'teams'){ ctGen(); } render(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.apq.ct.run){ ui.apq.ct.run = false; render(); } });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const c = ui.apq.ct;
  switch (t.dataset.act){
    case 'ct-start': if (!c.list) ctGen(); c.run = true; render(); break;
    case 'ct-new': c.seed = newSeed(); ctGen(); render(); break;
    case 'ct-reset': c.res = []; render(); break;
    case 'ct-close': c.run = false; render(); break;
    case 'ct-undo': c.res.pop(); render(); break;
    case 'ct-win': if (c.res.length < c.list.length){ c.res.push(+t.dataset.t); render(); if (c.res.length === c.list.length && !REDUCED){ const sc = ctScores(), k = sc.indexOf(Math.max(...sc)); setTimeout(() => bigConfetti(CT_TEAMS[k][1]), 150); } } break;
  }
});

/* ---------- Types de challenge : groupes, tour du monde, énigme, mot mystère, mot magique, puzzle ---------- */
const CH_TYPES = {
  groupes: {nom: 'Classement des groupes', d: 'Le classement classique des équipes.', u: '', col: '#6F93FF', ic: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'},
  monde: {nom: 'Tour du monde', d: 'Les pas deviennent des kilomètres : chaque équipe fait le tour du monde de ville en ville.', u: '', col: '#14A38B', ic: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>'},
  enigme: {nom: 'Jeu d’énigme', d: 'Chaque palier de pas débloque un indice pour résoudre l’énigme.', u: 'indice', col: '#8E5BD0', ic: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.5"/>'},
  mystere: {nom: 'Mot mystère', d: 'Chaque palier de pas débloque un mot-indice pour deviner le mot mystère.', u: 'mot-indice', col: '#E0457B', ic: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'},
  magique: {nom: 'Mot magique', d: 'Chaque palier de pas débloque une lettre du mot magique.', u: 'lettre', col: '#F5B700', ic: '<path d="M5 19L17 7M15 5l1-2 1 2 2 1-2 1-1 2-1-2-2-1zM6 6l.5-1 .5 1 1 .5-1 .5-.5 1-.5-1-1-.5z"/>'},
  puzzle: {nom: 'Puzzle', d: 'Chaque palier de pas débloque une pièce du puzzle.', u: 'pièce', col: '#E4572E', ic: '<path d="M4 4h6v2a2 2 0 1 0 4 0V4h6v6h-2a2 2 0 1 0 0 4h2v6h-6v-2a2 2 0 1 0-4 0v2H4v-6h2a2 2 0 1 0 0-4H4z"/>'}
};
const PZ_COLS = {9: 3, 12: 4, 16: 4, 20: 5, 25: 5};
function normCh(c){
  const o = {id: String(c.id), name: String(c.name || '')};
  o.type = ['groupes','monde','enigme','mystere','magique','puzzle'].includes(c.type) ? c.type : 'groupes';
  o.pal = Math.max(500, Math.min(10000000, Math.round(+c.pal) || 10000));
  if (typeof c.q === 'string') o.q = c.q.slice(0, 400);
  if (typeof c.rep === 'string') o.rep = c.rep.slice(0, 80);
  if (typeof c.mot === 'string') o.mot = c.mot.slice(0, 40);
  if (Array.isArray(c.ind)) o.ind = c.ind.filter(x => typeof x === 'string' && x.trim()).slice(0, 20).map(x => x.trim().slice(0, 160));
  if (typeof c.img === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(c.img) && c.img.length < 400000) o.img = c.img;
  o.pz = [9, 12, 16, 20, 25].includes(+c.pz) ? +c.pz : 12;
  if (c.rev === true) o.rev = true;
  return o;
}
const strSeed = s => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
function chUnits(c){
  if (c.type === 'enigme' || c.type === 'mystere') return (c.ind || []).length;
  if (c.type === 'magique') return [...(c.mot || '')].filter(ch => /[\p{L}\p{N}]/u.test(ch)).length;
  if (c.type === 'puzzle') return c.pz || 12;
  return 0;
}
function chTeams(c){ return allTeamTotals().filter(x => inChal(x.t, c.id)).sort((a, b) => b.coef - a.coef); }
const chGot = (c, x) => Math.min(chUnits(c), Math.floor((x ? x.coef : 0) / c.pal));
function pzDefault(){
  const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5BB8F5"/><stop offset="1" stop-color="#DDF2FF"/></linearGradient></defs><rect width="600" height="400" fill="url(#s)"/><circle cx="480" cy="85" r="46" fill="#FFD23F"/><g fill="#fff" opacity=".9"><ellipse cx="130" cy="70" rx="48" ry="16"/><ellipse cx="165" cy="58" rx="30" ry="16"/><ellipse cx="330" cy="110" rx="40" ry="12"/></g><path d="M0 250 L120 120 L210 230 L300 100 L420 240 L520 150 L600 220 V400 H0Z" fill="#7A8FB8"/><path d="M120 120 L95 148 L120 140 L140 152Z M300 100 L272 135 L300 125 L325 138Z" fill="#fff"/><path d="M0 290 Q150 230 300 280 T600 260 V400 H0Z" fill="#5CB85C"/><path d="M0 330 Q200 290 360 330 T600 320 V400 H0Z" fill="#3E9B47"/><path d="M250 400 Q300 330 380 320 T520 270" stroke="#E9D3A6" stroke-width="26" fill="none" stroke-linecap="round"/><g fill="#2F7D3A"><path d="M70 330 l18-50 18 50z"/><path d="M100 340 l14-40 14 40z"/><path d="M540 300 l16-46 16 46z"/></g><g fill="#7A4A2A"><rect x="85" y="330" width="5" height="10"/><rect x="560" y="300" width="5" height="10"/></g><g transform="translate(395 300)"><circle r="16" cx="0" cy="22" fill="none" stroke="#1F2A44" stroke-width="4"/><circle r="16" cx="46" cy="22" fill="none" stroke="#1F2A44" stroke-width="4"/><path d="M0 22 L18 0 L40 0 L46 22 M18 0 L24 22 L40 0" stroke="#E4572E" stroke-width="4" fill="none"/><circle cx="26" cy="-30" r="7" fill="#F2C29B"/><path d="M26 -22 L22 -4 L34 4 M22 -14 L40 -4" stroke="#1E4FD8" stroke-width="6" stroke-linecap="round" fill="none"/></g><g fill="#E4572E"><rect x="196" y="160" width="3" height="40" fill="#555"/><path d="M199 160 l26 8 -26 8z"/></g></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
}
ui.cg = {};
function chBoard(c, x){
  const T = CH_TYPES[c.type], n = chUnits(c), k = chGot(c, x), left = n && k < n ? c.pal * (k + 1) - (x ? x.coef : 0) : 0, staff = !studentMode();
  const nextTxt = k < n ? `<p class="muted" style="margin:8px 0 0">Prochain${T.u === 'lettre' || T.u === 'pièce' ? 'e' : ''} ${T.u} dans <strong>${fi(Math.max(1, left))} ${uw()}</strong>.</p>` : `<p class="cgdone">Tout est débloqué !</p>`;
  if (!n) return `<div class="empty"><strong>Challenge pas encore préparé</strong>${staff ? 'Ajoute le contenu dans Projets › Challenges pas › Création challenge.' : 'Ton enseignant le prépare.'}</div>`;
  if (c.type === 'enigme') return `${c.q ? `<p class="cgq">« ${esc(c.q)} »</p>` : ''}<ol class="cgind">${(c.ind || []).map((t, i) => i < k ? `<li class="ok">${esc(t)}</li>` : `<li class="lock">🔒 Indice ${i + 1}</li>`).join('')}</ol>${nextTxt}${c.rep && (c.rev || staff) ? `<p class="cgrep ${c.rev ? '' : 'adult'}">${c.rev ? 'Réponse' : 'Réponse (visible seulement par les adultes)'} : <b>${esc(c.rep)}</b></p>` : ''}`;
  if (c.type === 'mystere') return `<p class="cgq">Le mot mystère a ${[...(c.mot || '')].filter(ch => /[\p{L}]/u.test(ch)).length || '?'} lettres. Les mots-indices :</p><div class="cgchips">${(c.ind || []).map((t, i) => i < k ? `<span class="cgw">${esc(t)}</span>` : `<span class="cgw lock">?</span>`).join('')}</div>${nextTxt}${c.mot && (c.rev || staff) ? `<p class="cgrep ${c.rev ? '' : 'adult'}">${c.rev ? 'Le mot mystère' : 'Mot mystère (visible seulement par les adultes)'} : <b>${esc(c.mot)}</b></p>` : ''}`;
  if (c.type === 'magique'){
    const chars = [...(c.mot || '').toUpperCase()], pos = chars.map((ch, i) => /[\p{L}\p{N}]/u.test(ch) ? i : -1).filter(i => i >= 0), order = rng(strSeed(c.id + c.mot)).shuffle(pos), open = new Set(order.slice(0, k));
    return `<div class="cgmot">${chars.map((ch, i) => ch === ' ' ? '<span class="sp"></span>' : !/[\p{L}\p{N}]/u.test(ch) ? `<span class="pn">${esc(ch)}</span>` : `<span class="lt ${open.has(i) ? 'ok' : ''}">${open.has(i) ? esc(ch) : ''}</span>`).join('')}</div>${nextTxt}`;
  }
  if (c.type === 'puzzle'){
    const cols = PZ_COLS[c.pz] || 4, rows = c.pz / cols, img = c.img || pzDefault(), order = rng(strSeed(c.id + c.pz)).shuffle([...Array(c.pz).keys()]), open = new Set(order.slice(0, k));
    return `<div class="cgpz" style="grid-template-columns:repeat(${cols},1fr)">${[...Array(c.pz).keys()].map(i => { const cx = i % cols, cy = Math.floor(i / cols);
      return open.has(i) ? `<span class="pc ok" style="background-image:url('${img}');background-size:${cols * 100}% ${rows * 100}%;background-position:${cols > 1 ? cx / (cols - 1) * 100 : 0}% ${rows > 1 ? cy / (rows - 1) * 100 : 0}%"></span>` : `<span class="pc">${order.indexOf(i) + 1}</span>`; }).join('')}</div>${nextTxt}`;
  }
  return '';
}
function chGameCard(c, focusTid){
  const T = CH_TYPES[c.type]; if (!T || c.type === 'groupes') return '';
  const teams = chTeams(c);
  if (c.type === 'monde') return `<section class="panel cgcard" style="--c:${T.col}"><div class="cgh"><span class="rti" style="--c:${T.col}"><svg viewBox="0 0 24 24" aria-hidden="true">${T.ic}</svg></span><div><h2>${esc(c.name)}</h2><span class="muted">${T.nom}</span></div></div>${teams.length ? teams.map(x => worldBar(x)).join('') : '<div class="empty"><strong>Aucune équipe dans ce challenge</strong></div>'}</section>`;
  const n = chUnits(c), sel = teams.find(x => x.t.id === ui.cg[c.id]) || teams.find(x => x.t.id === focusTid) || teams[0];
  return `<section class="panel cgcard" style="--c:${T.col}"><div class="cgh"><span class="rti" style="--c:${T.col}"><svg viewBox="0 0 24 24" aria-hidden="true">${T.ic}</svg></span><div><h2>${esc(c.name)}</h2><span class="muted">${T.nom} · 1 ${T.u} tous les ${fi(c.pal)} ${uw()} par équipe</span></div>
    ${!studentMode() && canWrite && (c.type === 'enigme' || c.type === 'mystere') && (c.rep || c.mot) ? `<button class="btn ghost sm" data-act="cg-rev" data-id="${c.id}">${c.rev ? 'Cacher la réponse' : 'Révéler la réponse à tous'}</button>` : ''}</div>
    ${teams.length ? `<div class="cgteams">${teams.map(x => { const k = chGot(c, x); return `<button class="cgt ${sel && sel.t.id === x.t.id ? 'on' : ''}" data-act="cg-team" data-id="${c.id}" data-t="${x.t.id}" style="--tc:${x.t.color}"><span class="nm">${esc(x.t.name)}</span><span class="bar"><span style="width:${n ? (k / n * 100).toFixed(1) : 0}%"></span></span><small>${k} / ${n}</small></button>`; }).join('')}</div>
    <div class="cgboard"><h3 style="--tc:${sel.t.color}">${esc(sel.t.name)}</h3>${chBoard(c, sel)}</div>` : '<div class="empty"><strong>Aucune équipe dans ce challenge</strong>Ajoute des équipes dans Création challenge.</div>'}</section>`;
}
function chGames(){
  const c = chId(), list = c === 'all' ? state.challenges : state.challenges.filter(x => x.id === c);
  return list.map(x => chGameCard(x)).join('');
}
function stuGames(pid){
  const p = pById(pid); if (!p) return '';
  return state.challenges.map(c => { const t = pTeamsOf(p).find(t2 => inChal(t2, c.id)); return t ? chGameCard(c, t.id) : ''; }).join('');
}
/* — Écran Création challenge — */
function setupChallenges2(){
  const w = canWrite, dis = w ? '' : 'disabled';
  return `<section class="panel boardwrap"><h2 class="sh">Challenges</h2>
    <p class="muted" style="margin:0 0 12px">Un challenge regroupe plusieurs équipes. Choisis son type : classement, tour du monde ou un jeu où les pas débloquent des indices, des lettres ou des pièces de puzzle. Les paliers comptent les ${ul()} de chaque équipe (total compensé, pour que les petites équipes ne soient pas désavantagées).</p>
    <form class="addrow needs-write" data-form="challenge"><input class="in" id="new-ch" placeholder="Nom du nouveau challenge" autocomplete="off" required><button class="btn sm">Ajouter</button></form>
    ${state.challenges.length ? '' : '<div class="empty"><strong>Aucun challenge</strong>Crée un challenge pour commencer.</div>'}
    ${state.challenges.map(c => { const T = CH_TYPES[c.type], n = chUnits(c);
      return `<div class="chcard" style="--c:${T.col}"><div class="chtop"><input class="in" value="${esc(c.name)}" data-chg="ch-name" data-id="${c.id}" aria-label="Nom du challenge" ${w ? '' : 'readonly'}><span class="muted rt">${state.teams.filter(t => inChal(t, c.id)).length} équipe(s)</span>${delBtn('challenge', c.id)}</div>
        <div class="chtypes" role="radiogroup" aria-label="Type de challenge">${Object.entries(CH_TYPES).map(([k, t]) => `<button class="cht ${c.type === k ? 'on' : ''}" role="radio" aria-checked="${c.type === k}" data-act="chx-type" data-id="${c.id}" data-v="${k}" style="--c:${t.col}" ${dis}><span class="rti"><svg viewBox="0 0 24 24" aria-hidden="true">${t.ic}</svg></span><strong>${t.nom}</strong><small>${t.d}</small></button>`).join('')}</div>
        ${['enigme','mystere','magique','puzzle'].includes(c.type) ? `<div class="chcfg">
          <label class="fl2">1 ${T.u} tous les… (${ul()} par équipe)<input class="in" type="number" min="500" step="500" value="${c.pal}" data-chx="pal" data-id="${c.id}" ${dis}></label>
          ${c.type === 'enigme' ? `<label class="fl2 wide">Énigme<textarea class="in" rows="2" data-chx="q" data-id="${c.id}" maxlength="400" placeholder="Ex. Je suis un sport qui se joue avec un volant…" ${dis}>${esc(c.q || '')}</textarea></label>
            <label class="fl2">Réponse (vue seulement par les adultes)<input class="in" data-chx="rep" data-id="${c.id}" maxlength="80" value="${esc(c.rep || '')}" ${dis}></label>
            <label class="fl2 wide">Indices, un par ligne (dans l’ordre où ils se débloquent)<textarea class="in" rows="5" data-chx="ind" data-id="${c.id}" ${dis}>${esc((c.ind || []).join('\n'))}</textarea></label>` : ''}
          ${c.type === 'mystere' ? `<label class="fl2">Mot mystère (vu seulement par les adultes)<input class="in" data-chx="mot" data-id="${c.id}" maxlength="40" value="${esc(c.mot || '')}" ${dis}></label>
            <label class="fl2 wide">Mots-indices, un par ligne<textarea class="in" rows="5" data-chx="ind" data-id="${c.id}" placeholder="raquette&#10;volant&#10;filet" ${dis}>${esc((c.ind || []).join('\n'))}</textarea></label>` : ''}
          ${c.type === 'magique' ? `<label class="fl2 wide">Mot ou phrase magique<input class="in" data-chx="mot" data-id="${c.id}" maxlength="40" value="${esc(c.mot || '')}" placeholder="Ex. BOUGER C’EST LA SANTÉ" ${dis}></label>` : ''}
          ${c.type === 'puzzle' ? `<label class="fl2">Nombre de pièces<select class="in" data-chx="pz" data-id="${c.id}" ${dis}>${Object.keys(PZ_COLS).map(v => `<option value="${v}" ${c.pz === +v ? 'selected' : ''}>${v} pièces</option>`).join('')}</select></label>
            <div class="fl2 wide"><span>Image du puzzle</span><div class="row"><img class="pzprev" src="${c.img || pzDefault()}" alt="Image du puzzle">${w ? `<label class="btn ghost sm">Choisir une image<input type="file" accept="image/*" data-chx="img" data-id="${c.id}" hidden></label>${c.img ? `<button class="btn ghost sm" data-act="chx-noimg" data-id="${c.id}">Image par défaut</button>` : ''}` : ''}</div><small class="muted">L’image est recadrée au format 3:2 et allégée automatiquement.</small></div>` : ''}
          <p class="muted wide" style="margin:0">${n ? `${n} ${T.u}${n > 1 ? 's' : ''} à débloquer : tout sera débloqué à <b>${fi(n * c.pal)} ${uw()}</b> par équipe.` : `Ajoute le contenu pour lancer le jeu.`}</p></div>` : ''}
      </div>`; }).join('')}</section>`;
}
function readImg(file){
  return new Promise((ok, ko) => { const fr = new FileReader(); fr.onerror = ko; fr.onload = () => { const im = new Image(); im.onerror = ko; im.onload = () => {
    const W = 900, H = 600, r = 1.5, sw = im.width / im.height > r ? im.height * r : im.width, sh = sw / r, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    cv.getContext('2d').drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, 0, 0, W, H);
    let q = .82, u = cv.toDataURL('image/jpeg', q); while (u.length > 390000 && q > .3){ q -= .12; u = cv.toDataURL('image/jpeg', q); } ok(u); }; im.src = fr.result; }; fr.readAsDataURL(file); });
}
document.addEventListener('change', async e => {
  const t = e.target; if (!t || !t.dataset || !t.dataset.chx || !canWrite) return;
  const c = chOf(t.dataset.id); if (!c) return; const k = t.dataset.chx;
  if (k === 'img'){ const f = t.files && t.files[0]; if (!f) return; try { c.img = await readImg(f); } catch(err){ ui.setup.msg = 'Image illisible.'; } touch(); render(); return; }
  if (k === 'ind') c.ind = t.value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 20).map(x => x.slice(0, 160));
  else if (k === 'pal') c.pal = Math.max(500, Math.min(10000000, Math.round(+t.value) || 10000));
  else if (k === 'pz') c.pz = +t.value;
  else c[k] = t.value.trim().slice(0, k === 'q' ? 400 : k === 'rep' ? 80 : 40);
  touch(); render();
});
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  switch (t.dataset.act){
    case 'chx-type': { const c = chOf(t.dataset.id); if (c && canWrite){ c.type = t.dataset.v; touch(); render(); } break; }
    case 'chx-noimg': { const c = chOf(t.dataset.id); if (c && canWrite){ delete c.img; touch(); render(); } break; }
    case 'cg-team': ui.cg[t.dataset.id] = t.dataset.t; render(); break;
    case 'cg-rev': { const c = chOf(t.dataset.id); if (c && canWrite){ c.rev = !c.rev; if (!c.rev) delete c.rev; touch(); render(); } break; }
  }
});
/* — Sous-onglets dans la page (Tableau de bord › Historique, Médailles ; Classements › Podium ; Création challenge › Élèves, Équipes…) — */
function pageStrip(){
  if (studentMode()) return '';
  const tabs = tabsFor(), allowed = new Set(tabs.map(t => t[0])), sc = SECTIONS.find(x => x.pages.some(p => p[0] === ui.tab)); if (!sc) return '';
  const pg = sc.pages.find(p => p[0] === ui.tab), parent = pg[2] && allowed.has(pg[2]) ? pg[2] : pg[0];
  const grp = sc.pages.filter(p => (p[0] === parent || p[2] === parent) && allowed.has(p[0])); if (grp.length < 2) return '';
  const lbl = new Map(tabs.map(t => [t[0], t[1]]));
  return `<div class="seg pstrip" role="tablist">${grp.map(([k]) => `<button role="tab" data-act="tab" data-tab="${k}" aria-pressed="${ui.tab === k}" aria-selected="${ui.tab === k}">${esc(lbl.get(k))}</button>`).join('')}</div>`;
}

/* ---------- Personnage animé « Pep » : démonstrations APQ (SVG, sans fichier) ---------- */
const FIG = (() => {
  const L = {torso: 64, neck: 10, head: 22, ua: 30, fa: 28, th: 38, sh: 38};
  const STAND_F = {t: 0, sx: 15, hx: 9, aL1: -10, aL2: -6, aR1: 10, aR2: 6, lL1: -3, lL2: -3, lR1: 3, lR2: 3, jy: 0, fx: 0, dx: 0};
  const STAND_S = {t: 0, sx: 0, hx: 0, aL1: -6, aL2: 6, aR1: 6, aR2: 12, lL1: -4, lL2: -4, lR1: 4, lR2: 4, jy: 0, fx: 1, dx: 0};
  const P = (base, o) => Object.assign({}, base, o);
  /* chaque exercice : durée d’un cycle (s), images clés [instant 0-1, pose], vue */
  const EX = {
    jacks: {n: 'Sauts écartés', c: 'Saute en écartant bras et jambes, puis reviens pieds joints.', dur: 1.1, k: [
      [0, STAND_F], [.25, P(STAND_F, {aL1: -80, aL2: -95, aR1: 80, aR2: 95, lL1: -12, lL2: -12, lR1: 12, lR2: 12, jy: -16})],
      [.5, P(STAND_F, {aL1: -150, aL2: -165, aR1: 150, aR2: 165, lL1: -20, lL2: -20, lR1: 20, lR2: 20})], [.75, P(STAND_F, {aL1: -80, aL2: -95, aR1: 80, aR2: 95, lL1: -12, lL2: -12, lR1: 12, lR2: 12, jy: -16})], [1, STAND_F]]},
    genoux: {n: 'Montées de genoux', c: 'Cours sur place en montant les genoux à hauteur des hanches.', dur: .9, k: [
      [0, P(STAND_S, {lR1: 88, lR2: 0, lL1: -4, lL2: -4, aL1: 50, aL2: 120, aR1: -35, aR2: -10, jy: -4})], [.25, P(STAND_S, {lR1: 20, lR2: -10, lL1: 20, lL2: -10, aL1: 10, aL2: 60, aR1: 10, aR2: 60, jy: -8})],
      [.5, P(STAND_S, {lL1: 88, lL2: 0, lR1: -4, lR2: -4, aR1: 50, aR2: 120, aL1: -35, aL2: -10, jy: -4})], [.75, P(STAND_S, {lR1: 20, lR2: -10, lL1: 20, lL2: -10, aL1: 10, aL2: 60, aR1: 10, aR2: 60, jy: -8})], [1, null]]},
    talons: {n: 'Talons-fesses', c: 'Cours sur place en ramenant les talons vers les fesses.', dur: .8, k: [
      [0, P(STAND_S, {lR1: -12, lR2: -165, aL1: 40, aL2: 110, aR1: -30, aR2: -5, jy: -3})], [.25, P(STAND_S, {lR1: -6, lR2: -60, lL1: -6, lL2: -60, jy: -9})], [.5, P(STAND_S, {lL1: -12, lL2: -165, lR1: 2, lR2: 2, aR1: 40, aR2: 110, aL1: -30, aL2: -5, jy: -3})], [.75, P(STAND_S, {lR1: -6, lR2: -60, lL1: -6, lL2: -60, jy: -9})], [1, null]]},
    squat: {n: 'Squats', c: 'Plie les genoux comme pour t’asseoir, dos droit, puis remonte.', dur: 2.2, k: [
      [0, P(STAND_S, {aL1: 0, aL2: 0, aR1: 0, aR2: 0})], [.12, P(STAND_S, {aL1: 0, aL2: 0, aR1: 0, aR2: 0})], [.5, P(STAND_S, {t: 32, lL1: 82, lL2: -22, lR1: 86, lR2: -18, aL1: 88, aL2: 92, aR1: 92, aR2: 96})],
      [.62, P(STAND_S, {t: 32, lL1: 82, lL2: -22, lR1: 86, lR2: -18, aL1: 88, aL2: 92, aR1: 92, aR2: 96})], [1, null]]},
    moulinets: {n: 'Moulinets de bras', c: 'Fais de grands cercles avec les bras, vers l’avant puis vers l’arrière.', dur: 1.6, lin: true, k: [
      [0, P(STAND_F, {aL1: 0, aL2: 0, aR1: 0, aR2: 0})], [.25, P(STAND_F, {aL1: -90, aL2: -90, aR1: 90, aR2: 90})], [.5, P(STAND_F, {aL1: -180, aL2: -180, aR1: 180, aR2: 180})],
      [.75, P(STAND_F, {aL1: -270, aL2: -270, aR1: 270, aR2: 270})], [1, P(STAND_F, {aL1: -360, aL2: -360, aR1: 360, aR2: 360})]]},
    flamant: {n: 'Équilibre du flamant', c: 'Tiens sur un pied, bras écartés. Au signal, change de pied.', dur: 3, k: [
      [0, P(STAND_F, {aL1: -88, aL2: -92, aR1: 88, aR2: 92, lR1: 62, lR2: -28, t: -2})], [.5, P(STAND_F, {aL1: -88, aL2: -92, aR1: 88, aR2: 92, lR1: 62, lR2: -28, t: 3})], [1, null]]},
    soleil: {n: 'Le grand soleil', c: 'Bras vers le ciel en inspirant, puis descends toucher tes pieds en soufflant.', dur: 4, k: [
      [0, P(STAND_S, {aL1: 175, aL2: 178, aR1: 180, aR2: 182})], [.18, P(STAND_S, {aL1: 175, aL2: 178, aR1: 180, aR2: 182})], [.55, P(STAND_S, {t: 118, aL1: 15, aL2: 12, aR1: 18, aR2: 15, lL1: -12, lL2: -2, lR1: -10, lR2: 0})],
      [.72, P(STAND_S, {t: 118, aL1: 15, aL2: 12, aR1: 18, aR2: 15, lL1: -12, lL2: -2, lR1: -10, lR2: 0})], [1, null]]},
    boxe: {n: 'Boxe dans le vide', c: 'En garde, donne des coups de poing dans le vide, sans toucher personne.', dur: .9, k: [
      [0, P(STAND_S, {lL1: -14, lL2: -10, lR1: 14, lR2: 8, aL1: 30, aL2: 150, aR1: 40, aR2: 160})], [.25, P(STAND_S, {lL1: -14, lL2: -10, lR1: 14, lR2: 8, aL1: 30, aL2: 150, aR1: 90, aR2: 90, t: 6})],
      [.5, P(STAND_S, {lL1: -14, lL2: -10, lR1: 14, lR2: 8, aL1: 30, aL2: 150, aR1: 40, aR2: 160})], [.75, P(STAND_S, {lL1: -14, lL2: -10, lR1: 14, lR2: 8, aL1: 88, aL2: 88, aR1: 40, aR2: 160, t: 6})], [1, null]]},
    fentes: {n: 'Fentes', c: 'Fais un grand pas en avant, plie les deux genoux, puis reviens.', dur: 2.2, k: [
      [0, P(STAND_S, {aL1: 25, aL2: -55, aR1: 25, aR2: -55})], [.15, P(STAND_S, {aL1: 25, aL2: -55, aR1: 25, aR2: -55})], [.5, P(STAND_S, {aL1: 25, aL2: -55, aR1: 25, aR2: -55, lR1: 72, lR2: 0, lL1: -22, lL2: -88})],
      [.62, P(STAND_S, {aL1: 25, aL2: -55, aR1: 25, aR2: -55, lR1: 72, lR2: 0, lL1: -22, lL2: -88})], [1, null]]},
    gainage: {n: 'Gainage', c: 'Sur les avant-bras, le corps bien droit de la tête aux pieds. Tiens !', dur: 3, plank: true, k: [
      [0, {t: 72, sx: 0, hx: 0, aL1: -2, aL2: 88, aR1: 2, aR2: 92, lL1: -84, lL2: -84, lR1: -83, lR2: -83, jy: 0, fx: 1, dx: 0}], [.5, {t: 72, sx: 0, hx: 0, aL1: -2, aL2: 88, aR1: 2, aR2: 92, lL1: -84, lL2: -84, lR1: -83, lR2: -83, jy: -2, fx: 1, dx: 0}], [1, null]]},
    course: {n: 'Course sur place', c: 'Cours sur place très vite, sur l’avant des pieds.', dur: .55, k: [
      [0, P(STAND_S, {lR1: 45, lR2: -25, lL1: -20, lL2: -70, aL1: 45, aL2: 120, aR1: -35, aR2: 30, jy: -3})], [.5, P(STAND_S, {lL1: 45, lL2: -25, lR1: -20, lR2: -70, aR1: 45, aR2: 120, aL1: -35, aL2: 30, jy: -3})], [1, null]]},
    skieur: {n: 'Le skieur', c: 'Pieds joints, saute à gauche puis à droite, comme un skieur.', dur: 1.1, k: [
      [0, P(STAND_F, {dx: -34, lL1: 8, lL2: -6, lR1: 14, lR2: -2, aL1: 30, aL2: 40, aR1: 40, aR2: 50, t: 4})], [.25, P(STAND_F, {dx: 0, jy: -20, lL1: 0, lL2: 0, lR1: 6, lR2: 6, aL1: -30, aL2: -40, aR1: 30, aR2: 40})],
      [.5, P(STAND_F, {dx: 34, lL1: -14, lL2: 2, lR1: -8, lR2: 6, aL1: -40, aL2: -50, aR1: -30, aR2: -40, t: -4})], [.75, P(STAND_F, {dx: 0, jy: -20, lL1: -6, lL2: -6, lR1: 0, lR2: 0, aL1: -30, aL2: -40, aR1: 30, aR2: 40})], [1, null]]},
    grimpeur: {n: 'Le grimpeur', c: 'En appui sur les mains, ramène un genou puis l’autre vers la poitrine, vite.', dur: .7, plank: true, k: [
      [0, {t: 70, sx: 0, hx: 0, aL1: -4, aL2: -4, aR1: 4, aR2: 4, lL1: -78, lL2: -82, lR1: 25, lR2: -55, jy: 0, fx: 1, dx: 0}], [.5, {t: 70, sx: 0, hx: 0, aL1: -4, aL2: -4, aR1: 4, aR2: 4, lR1: -78, lR2: -82, lL1: 25, lL2: -55, jy: 0, fx: 1, dx: 0}], [1, null]]},
    etirement: {n: 'Étirement sur le côté', c: 'Un bras au-dessus de la tête, penche-toi doucement sur le côté, puis change.', dur: 5, k: [
      [0, STAND_F], [.15, P(STAND_F, {t: -16, aR1: 200, aR2: 214, aL1: -8, aL2: -4})], [.38, P(STAND_F, {t: -16, aR1: 200, aR2: 214, aL1: -8, aL2: -4})], [.5, STAND_F],
      [.65, P(STAND_F, {t: 16, aL1: -200, aL2: -214, aR1: 8, aR2: 4})], [.88, P(STAND_F, {t: 16, aL1: -200, aL2: -214, aR1: 8, aR2: 4})], [1, STAND_F]]},
    marche: {n: 'Marche sur place', c: 'Marche sur place en balançant bien les bras.', dur: 1.2, k: [
      [0, P(STAND_S, {lR1: 30, lR2: -5, lL1: -6, lL2: -6, aL1: 30, aL2: 55, aR1: -25, aR2: -15})], [.5, P(STAND_S, {lL1: 30, lL2: -5, lR1: -6, lR2: -6, aR1: 30, aR2: 55, aL1: -25, aL2: -15})], [1, null]]},
    ciel: {n: 'Coups de poing vers le ciel', c: 'Pousse un poing vers le ciel, puis l’autre, en restant bien droit.', dur: .9, k: [
      [0, P(STAND_F, {aL1: -172, aL2: -178, aR1: 30, aR2: 160, lL1: -10, lL2: -10, lR1: 10, lR2: 10})], [.5, P(STAND_F, {aR1: 172, aR2: 178, aL1: -30, aL2: -160, lL1: -10, lL2: -10, lR1: 10, lR2: 10})], [1, null]]},
    chaise: {n: 'La chaise', c: 'Dos contre le mur, genoux pliés comme sur une chaise invisible. Tiens !', dur: 3, wall: true, k: [
      [0, P(STAND_S, {lL1: 88, lL2: 0, lR1: 90, lR2: 2, aL1: 60, aL2: -40, aR1: 64, aR2: -36})], [.5, P(STAND_S, {lL1: 88, lL2: 0, lR1: 90, lR2: 2, aL1: 60, aL2: -40, aR1: 64, aR2: -36, jy: -1})], [1, null]]},
    souffle: {n: 'Retour au calme', c: 'Lève les bras en inspirant, baisse-les en soufflant doucement.', dur: 6, k: [
      [0, STAND_F], [.45, P(STAND_F, {aL1: -165, aL2: -170, aR1: 165, aR2: 170})], [.55, P(STAND_F, {aL1: -165, aL2: -170, aR1: 165, aR2: 170})], [1, STAND_F]]}
  };

  const S_ = o => P(STAND_S, o), F_ = o => P(STAND_F, o);
  const LIE = {t: 90, sx: 0, hx: 0, aL1: 88, aL2: 88, aR1: 90, aR2: 90, lL1: -90, lL2: -90, lR1: -91, lR2: -91, jy: 0, fx: 1, dx: 0};
  const BACK = {t: -90, sx: 0, hx: 0, aL1: 90, aL2: 90, aR1: 92, aR2: 92, lL1: 135, lL2: 10, lR1: 137, lR2: 12, jy: 0, fx: 1, dx: 0};
  const SIT = {t: 0, sx: 0, hx: 0, aL1: 60, aL2: 80, aR1: 64, aR2: 84, lL1: 92, lL2: 92, lR1: 92, lR2: 92, jy: 0, fx: 1, dx: 0};
  const QUAD = {t: 70, sx: 0, hx: 0, aL1: -2, aL2: -2, aR1: 2, aR2: 2, lL1: 0, lL2: -90, lR1: 2, lR2: -88, jy: 0, fx: 1, dx: 0};
  const sw = (o, a, b) => { const r = {}; for (const k in o){ r[k] = o[k]; } [['aL1', 'aR1'], ['aL2', 'aR2'], ['lL1', 'lR1'], ['lL2', 'lR2']].forEach(([x, y]) => { r[x] = o[y]; r[y] = o[x]; }); return r; };
  const mir = o => { const r = Object.assign({}, o); r.aL1 = -o.aR1; r.aR1 = -o.aL1; r.aL2 = -o.aR2; r.aR2 = -o.aL2; r.lL1 = -o.lR1; r.lR1 = -o.lL1; r.lL2 = -o.lR2; r.lR2 = -o.lL2; r.t = -(o.t || 0); r.dx = -(o.dx || 0); return r; };
  const alt = (dur, a, mid) => ({dur, k: [[0, a], ...(mid ? [[.25, mid], [.5, sw(a)], [.75, mid]] : [[.5, sw(a)]]), [1, a]]});
  const altF = (dur, a, mid) => ({dur, k: [[0, a], ...(mid ? [[.25, mid], [.5, mir(a)], [.75, mid]] : [[.5, mir(a)]]), [1, a]]});
  const hold = (dur, a, b) => ({dur, k: [[0, a], [.5, b || a], [1, a]]});
  const seq = (dur, ...ps) => ({dur, k: [...ps.map((x, i) => [i / ps.length, x]), [1, ps[0]]]});
  const NEW = {
    ciseaux: ['Ciseaux sautés', 'Saute en alternant une jambe devant, une jambe derrière.', alt(.9, S_({lR1: 35, lR2: 10, lL1: -30, lL2: -20, aL1: 40, aL2: 70, aR1: -30, aR2: -20}), S_({jy: -14}))],
    chasses: ['Pas chassés', 'Déplace-toi sur le côté sans croiser les pieds, puis reviens.', seq(3, F_({dx: -30, lL1: -16, lR1: 16, lL2: -16, lR2: 16}), F_({dx: -10}), F_({dx: 10, lL1: -16, lR1: 16, lL2: -16, lR2: 16}), F_({dx: 30}), F_({dx: 10, lL1: -16, lR1: 16, lL2: -16, lR2: 16}), F_({dx: -10}))],
    squatsaut: ['Squat sauté', 'Plie les genoux, puis saute le plus haut possible, bras vers le ciel.', seq(2, S_({}), S_({t: 32, lL1: 82, lL2: -22, lR1: 86, lR2: -18, aL1: 60, aL2: 70, aR1: 64, aR2: 74}), S_({jy: -30, aL1: 175, aL2: 178, aR1: 178, aR2: 180}), S_({t: 20, lL1: 50, lL2: -12, lR1: 54, lR2: -10, aL1: 40, aL2: 50, aR1: 44, aR2: 54}))],
    pompes: ['Pompes', 'En planche sur les mains (ou sur les genoux), descends la poitrine puis remonte.', Object.assign(hold(1.8, {t: 75, sx: 0, hx: 0, aL1: -2, aL2: -2, aR1: 2, aR2: 2, lL1: -80, lL2: -80, lR1: -79, lR2: -79, jy: 0, fx: 1, dx: 0}, {t: 84, sx: 0, hx: 0, aL1: -55, aL2: 30, aR1: -52, aR2: 33, lL1: -85, lL2: -85, lR1: -84, lR2: -84, jy: 0, fx: 1, dx: 0}), {plank: true})],
    pompesmur: ['Pompes contre le mur', 'Mains sur le mur, corps bien droit : plie les bras puis repousse.', Object.assign(hold(1.8, S_({t: 22, aL1: 72, aL2: 76, aR1: 74, aR2: 78, lL1: -22, lL2: -22, lR1: -20, lR2: -20}), S_({t: 32, aL1: 40, aL2: 125, aR1: 42, aR2: 127, lL1: -30, lL2: -30, lR1: -28, lR2: -28})), {wallR: true})],
    petitscercles: ['Petits cercles des bras', 'Bras tendus sur le côté, fais de petits cercles.', Object.assign(seq(.6, F_({aL1: -75, aL2: -75, aR1: 75, aR2: 75}), F_({aL1: -90, aL2: -95, aR1: 90, aR2: 95}), F_({aL1: -105, aL2: -105, aR1: 105, aR2: 105}), F_({aL1: -90, aL2: -85, aR1: 90, aR2: 85})), {lin: true})],
    pointes: ['Montées sur pointes', 'Monte sur la pointe des pieds, puis redescends doucement.', hold(1.6, S_({aL1: 25, aL2: -55, aR1: 25, aR2: -55}), S_({aL1: 25, aL2: -55, aR1: 25, aR2: -55, jy: -9, tip: 1}))],
    fentelat: ['Fentes latérales', 'Pose un pied loin sur le côté et plie ce genou, l’autre jambe tendue. Change de côté.', seq(3, F_({}), F_({dx: -18, t: 6, lL1: -45, lL2: -45, lR1: 32, lR2: -6, aL1: 30, aL2: 120, aR1: -30, aR2: -120}), F_({}), mir(F_({dx: -18, t: 6, lL1: -45, lL2: -45, lR1: 32, lR2: -6, aL1: 30, aL2: 120, aR1: -30, aR2: -120})))],
    genoucoude: ['Genou-coude', 'Monte un genou et touche-le avec le coude opposé. Alterne.', seq(2.2, S_({aL1: 160, aL2: 170, aR1: 162, aR2: 172}), S_({t: 35, lR1: 95, lR2: 10, aL1: 10, aL2: 40, aR1: -40, aR2: -10}), S_({aL1: 160, aL2: 170, aR1: 162, aR2: 172}), S_({t: 35, lL1: 95, lL2: 10, aR1: 10, aR2: 40, aL1: -40, aL2: -10}))],
    kick: ['Tir au but', 'Prends de l’élan avec la jambe, puis tire dans un ballon imaginaire.', seq(1.4, S_({}), S_({lR1: -35, lR2: -60, aL1: 40, aL2: 60, aR1: -30, aR2: -20, t: -5}), S_({lR1: 85, lR2: 80, aL1: 70, aL2: 80, aR1: -45, aR2: -30, t: -10}), S_({lR1: 20, lR2: 5}))],
    ruade: ['Coups de pied arrière', 'Penché en avant, pousse une jambe vers l’arrière comme un cheval qui rue. Alterne.', alt(1.4, S_({t: 25, aL1: 60, aL2: 70, aR1: 62, aR2: 72, lR1: -60, lR2: -72}), S_({t: 15, aL1: 60, aL2: 70, aR1: 62, aR2: 72}))],
    superman: ['Superman', 'À plat ventre, décolle bras et jambes du sol, tiens, puis repose.', Object.assign(hold(2.4, LIE, Object.assign({}, LIE, {t: 80, aL1: 102, aL2: 104, aR1: 104, aR2: 106, lL1: -100, lL2: -102, lR1: -101, lR2: -103})), {plank: true})],
    pont: ['Le pont', 'Sur le dos, genoux pliés, monte les fesses puis redescends doucement.', Object.assign(hold(2.4, BACK, Object.assign({}, BACK, {t: -68, lL1: 112, lL2: 14, lR1: 114, lR2: 16})), {plank: true})],
    crunch: ['Relevés de buste', 'Sur le dos, genoux pliés : décolle les épaules en regardant tes genoux.', Object.assign(hold(2, BACK, Object.assign({}, BACK, {t: -55, aL1: 120, aL2: 120, aR1: 122, aR2: 122})), {plank: true})],
    pedalage: ['Le vélo', 'Sur le dos, jambes en l’air : pédale comme sur un vélo.', Object.assign({dur: 1, lin: true, k: [[0, Object.assign({}, BACK, {lL1: 160, lL2: 120, lR1: 110, lR2: 40})], [.5, Object.assign({}, BACK, {lR1: 160, lR2: 120, lL1: 110, lL2: 40})], [1, null]]}, {plank: true})],
    ciseauxjambes: ['Ciseaux de jambes', 'Sur le dos, jambes tendues : monte et descends les jambes en ciseaux.', Object.assign({dur: 1, k: [[0, Object.assign({}, BACK, {lL1: 150, lL2: 150, lR1: 112, lR2: 112})], [.5, Object.assign({}, BACK, {lR1: 150, lR2: 150, lL1: 112, lL2: 112})], [1, null]]}, {plank: true})],
    avion: ['L’avion', 'Sur une jambe, penche le buste en avant et tends l’autre jambe derrière. Tiens !', hold(4, S_({t: 82, lL1: -95, lL2: -95, lR1: 2, lR2: 2, aL1: 90, aL2: 90, aR1: 92, aR2: 92}), S_({t: 86, lL1: -98, lL2: -98, lR1: 2, lR2: 2, aL1: 90, aL2: 90, aR1: 92, aR2: 92}))],
    soldat: ['Marche du soldat', 'Monte le genou bien haut et balance le bras opposé, bien droit.', alt(1.6, S_({lR1: 90, lR2: 0, aL1: 70, aL2: 70, aR1: -35, aR2: -35}))],
    kangourou: ['Sauts pieds joints', 'Fais de petits sauts sur place, pieds collés.', hold(.7, F_({aL1: -40, aL2: -130, aR1: 40, aR2: 130}), F_({jy: -22, aL1: -40, aL2: -130, aR1: 40, aR2: 130}))],
    clochepied: ['Cloche-pied', 'Saute sur un pied, l’autre jambe pliée. Change de pied.', hold(.7, S_({lL1: -20, lL2: -110, aL1: 30, aL2: 60, aR1: -20, aR2: -10}), S_({jy: -14, lL1: -20, lL2: -110, aL1: 30, aL2: 60, aR1: -20, aR2: -10}))],
    rotation: ['Rotation du buste', 'Bras pliés devant la poitrine, tourne le buste d’un côté puis de l’autre.', altF(2, F_({aL1: -100, aL2: -100, aR1: -40, aR2: -80, t: -4}))],
    quadri: ['Étirement de la cuisse', 'Sur une jambe, attrape ton pied derrière toi et tiens. Change de jambe.', hold(3, S_({lR1: -5, lR2: -165, aR1: -25, aR2: -12, aL1: 90, aL2: 90}), S_({lR1: -5, lR2: -165, aR1: -25, aR2: -12, aL1: 90, aL2: 90, t: 3}))],
    mollets: ['Étirement des mollets', 'Une jambe devant pliée, l’autre derrière bien tendue, talon au sol.', hold(3, S_({t: 14, lR1: 40, lR2: 0, lL1: -32, lL2: -32, aL1: 50, aL2: 25, aR1: 52, aR2: 27}), S_({t: 18, lR1: 44, lR2: 0, lL1: -34, lL2: -34, aL1: 50, aL2: 25, aR1: 52, aR2: 27}))],
    bras: ['Étirement des bras', 'Passe un bras devant ta poitrine et tiens-le avec l’autre. Change de bras.', {dur: 5, k: [[0, F_({aR1: -84, aR2: -88, aL1: -30, aL2: 60})], [.4, F_({aR1: -84, aR2: -88, aL1: -30, aL2: 60})], [.5, F_({aL1: 84, aL2: 88, aR1: 30, aR2: -60})], [.9, F_({aL1: 84, aL2: 88, aR1: 30, aR2: -60})], [1, null]]}],
    battements: ['Battements de bras', 'Bras tendus sur le côté, fais de petits battements rapides de haut en bas.', hold(.3, F_({aL1: -80, aL2: -80, aR1: 80, aR2: 80}), F_({aL1: -100, aL2: -100, aR1: 100, aR2: 100}))],
    clap: ['Pas de côté et clap', 'Fais un pas sur le côté et frappe dans tes mains au-dessus de la tête.', altF(1.6, F_({dx: -20, aL1: -168, aL2: -176, aR1: 168, aR2: 176, lR1: 24, lR2: 24}), F_({}))],
    esquive: ['Esquives', 'En garde, plie les genoux pour esquiver un coup imaginaire, puis remonte.', hold(1.2, S_({lL1: -14, lL2: -10, lR1: 14, lR2: 8, aL1: 30, aL2: 150, aR1: 40, aR2: 160}), S_({t: 30, lL1: 40, lL2: -30, lR1: 50, lR2: -20, aL1: 40, aL2: 160, aR1: 50, aR2: 170}))],
    patineur: ['Le patineur', 'Saute d’un pied sur l’autre sur le côté, l’autre jambe croisée derrière.', altF(1.4, F_({dx: -36, t: -10, lL1: -5, lL2: -5, lR1: -25, lR2: -50, aL1: -40, aL2: -40, aR1: -60, aR2: -60}), F_({jy: -16}))],
    burpee: ['Burpee', 'Accroupis-toi, mains au sol, jambes en arrière, reviens et saute bras en l’air.', seq(3.2, S_({}), S_({t: 60, lL1: 95, lL2: -25, lR1: 97, lR2: -23, aL1: 2, aL2: 2, aR1: 4, aR2: 4}), {t: 75, sx: 0, hx: 0, aL1: -2, aL2: -2, aR1: 2, aR2: 2, lL1: -80, lL2: -80, lR1: -79, lR2: -79, jy: 0, fx: 1, dx: 0}, S_({t: 60, lL1: 95, lL2: -25, lR1: 97, lR2: -23, aL1: 2, aL2: 2, aR1: 4, aR2: 4}), S_({jy: -24, aL1: 175, aL2: 178, aR1: 177, aR2: 180}))],
    chien: ['Le chien tête en bas', 'Mains et pieds au sol, monte les fesses vers le ciel. Respire.', hold(4, S_({t: 132, aL1: 40, aL2: 40, aR1: 42, aR2: 42, lL1: -32, lL2: -32, lR1: -30, lR2: -30}), S_({t: 136, aL1: 42, aL2: 42, aR1: 44, aR2: 44, lL1: -34, lL2: -34, lR1: -32, lR2: -32}))],
    arbre: ['L’arbre', 'Pose un pied contre ta jambe, mains jointes au-dessus de la tête. Tiens !', hold(4, F_({lR1: 55, lR2: -40, aL1: -166, aL2: -172, aR1: 166, aR2: 172, t: -2}), F_({lR1: 55, lR2: -40, aL1: -166, aL2: -172, aR1: 166, aR2: 172, t: 2}))],
    guerrier: ['Le guerrier', 'Grand pas en avant, genou plié, bras tendus vers le ciel. Tiens !', hold(4, S_({aL1: 176, aL2: 178, aR1: 178, aR2: 180, lR1: 72, lR2: 0, lL1: -24, lL2: -24}), S_({aL1: 176, aL2: 178, aR1: 178, aR2: 180, lR1: 74, lR2: 0, lL1: -26, lL2: -26, jy: 2}))],
    grenouille: ['Sauts de grenouille', 'Accroupi, mains au sol, saute vers le haut et retombe accroupi.', seq(1.6, S_({t: 40, lL1: 95, lL2: -30, lR1: 97, lR2: -28, aL1: 10, aL2: 10, aR1: 12, aR2: 12}), S_({jy: -30, aL1: 150, aL2: 160, aR1: 152, aR2: 162}))],
    ours: ['Marche de l’ours', 'Mains et pieds au sol, fesses en l’air : avance comme un ours.', alt(1.4, S_({t: 115, aL1: 5, aL2: 5, aR1: 25, aR2: 25, lL1: -25, lL2: -25, lR1: -5, lR2: -5}))],
    crabe: ['Marche du crabe', 'Assis, mains derrière, monte les fesses et avance comme un crabe.', alt(1.4, S_({t: -55, aL1: -25, aL2: -25, aR1: -15, aR2: -15, lL1: 70, lL2: 5, lR1: 55, lR2: 0}))],
    serpent: ['Le serpent', 'À plat ventre, avance en tirant avec les bras.', Object.assign(alt(1.4, Object.assign({}, LIE, {aL1: 100, aL2: 80, aR1: 60, aR2: 100, t: 88})), {plank: true})],
    chat: ['Le chat', 'À quatre pattes, arrondis le dos puis creuse-le doucement.', Object.assign(hold(3, QUAD, Object.assign({}, QUAD, {t: 60})), {plank: true})],
    lapin: ['Le lapin', 'Mains sur la tête comme des oreilles, fais de petits sauts.', hold(.6, F_({aL1: -145, aL2: 150, aR1: 145, aR2: -150}), F_({jy: -18, aL1: -145, aL2: 150, aR1: 145, aR2: -150}))],
    elephant: ['L’éléphant', 'Bras collés devant comme une trompe, marche lentement et lourdement.', alt(2, S_({t: 22, aL1: 20, aL2: 10, aR1: 22, aR2: 12, lR1: 25, lR2: -5}), S_({t: 22, aL1: -10, aL2: -20, aR1: -8, aR2: -18}))],
    girafe: ['La girafe', 'Bras tendus vers le ciel, marche sur la pointe des pieds.', alt(1.4, S_({aL1: 176, aL2: 178, aR1: 178, aR2: 180, lR1: 20, lR2: -5, jy: -6, tip: 1}))],
    canard: ['Marche du canard', 'Accroupi, mains sous les bras, avance à petits pas.', alt(1, S_({t: 18, lL1: 92, lL2: -12, lR1: 70, lR2: -25, aL1: -40, aL2: 70, aR1: -38, aR2: 72}))],
    papillon: ['Le papillon', 'Assis, plantes des pieds collées, fais battre tes genoux comme des ailes.', hold(.8, F_({lL1: -100, lL2: 88, lR1: 100, lR2: -88, aL1: -12, aL2: 10, aR1: 12, aR2: -10}), F_({lL1: -82, lL2: 78, lR1: 82, lR2: -78, aL1: -12, aL2: 10, aR1: 12, aR2: -10}))],
    pingouin: ['Le pingouin', 'Bras le long du corps, mains écartées, marche à tout petits pas en te dandinant.', altF(.8, F_({t: -8, aL1: -10, aL2: -60, aR1: 10, aR2: 60, lL1: -6, lR1: 4}))],
    robot: ['Le robot', 'Bouge les bras d’un coup sec, comme un robot.', Object.assign(seq(1.6, F_({aL1: -90, aL2: -180, aR1: 90, aR2: 0}), F_({aL1: -90, aL2: -180, aR1: 90, aR2: 0}), F_({aL1: -90, aL2: 0, aR1: 90, aR2: 180}), F_({aL1: -90, aL2: 0, aR1: 90, aR2: 180})), {})],
    crocodile: ['Le crocodile', 'Bras tendus devant, ouvre et ferme la bouche du crocodile.', hold(.8, S_({aL1: 90, aL2: 90, aR1: 92, aR2: 92}), S_({aL1: 122, aL2: 122, aR1: 60, aR2: 60}))],
    gorille: ['Le gorille', 'Jambes écartées, genoux pliés, tape doucement sur ta poitrine.', altF(.8, F_({lL1: -35, lL2: 15, lR1: 35, lR2: -15, aL1: -40, aL2: -150, aR1: 30, aR2: 100}))],
    cowboy: ['Le cow-boy', 'Fais tourner un lasso imaginaire au-dessus de ta tête.', Object.assign({dur: 1, k: [[0, F_({aR1: 150, aR2: 170, aL1: -30, aL2: 60})], [.25, F_({aR1: 180, aR2: 210, aL1: -30, aL2: 60})], [.5, F_({aR1: 210, aR2: 250, aL1: -30, aL2: 60})], [.75, F_({aR1: 180, aR2: 210, aL1: -30, aL2: 60})], [1, null]]}, {lin: true})],
    bucheron: ['Le bûcheron', 'Mains jointes au-dessus de la tête, descends d’un coup comme pour couper du bois.', hold(1.4, F_({aL1: -160, aL2: -170, aR1: 160, aR2: 170, lL1: -12, lR1: 12, lL2: -12, lR2: 12}), F_({t: 15, aL1: 30, aL2: 35, aR1: 40, aR2: 45, lL1: -12, lR1: 12, lL2: -12, lR2: 12}))],
    herisson: ['Le hérisson', 'Assis, serre tes genoux dans tes bras et balance-toi doucement.', hold(1.8, P(SIT, {t: 20, lL1: 130, lL2: 10, lR1: 132, lR2: 12, aL1: 115, aL2: 200, aR1: 117, aR2: 202}), P(SIT, {t: 5, lL1: 135, lL2: 15, lR1: 137, lR2: 17, aL1: 120, aL2: 205, aR1: 122, aR2: 207}))],
    dodo: ['Le dodo', 'Allongé sur le dos, ferme les yeux et respire doucement.', Object.assign(hold(4, Object.assign({}, BACK, {lL1: 92, lL2: 92, lR1: 90, lR2: 90}), Object.assign({}, BACK, {lL1: 92, lL2: 92, lR1: 90, lR2: 90, jy: -2})), {plank: true})],
    bonhommeneige: ['Le bonhomme de neige', 'Bras écartés, fonds tout doucement jusqu’au sol, puis grandis à nouveau.', hold(5, F_({aL1: -80, aL2: -80, aR1: 80, aR2: 80}), F_({lL1: -40, lL2: 25, lR1: 40, lR2: -25, aL1: -10, aL2: -5, aR1: 10, aR2: 5}))],
    chef: ['Le chef d’orchestre', 'Dirige un orchestre imaginaire avec de grands gestes des bras.', hold(1, F_({aR1: 120, aR2: 150, aL1: -100, aL2: -120}), F_({aR1: 60, aR2: 90, aL1: -60, aL2: -80}))],
    nageur: ['Le nageur', 'Fais de grands mouvements de crawl avec les bras, l’un après l’autre.', {dur: 1.6, lin: true, k: [[0, S_({aR1: 0, aR2: 0, aL1: 180, aL2: 180})], [.25, S_({aR1: 90, aR2: 90, aL1: 270, aL2: 270})], [.5, S_({aR1: 180, aR2: 180, aL1: 360, aL2: 360})], [.75, S_({aR1: 270, aR2: 270, aL1: 450, aL2: 450})], [1, S_({aR1: 360, aR2: 360, aL1: 540, aL2: 540})]]}],
    galop: ['Le galop', 'Avance en galopant, toujours le même pied devant.', hold(.7, S_({lR1: 30, lR2: 10, lL1: -25, lL2: -30, aL1: 40, aL2: 100, aR1: 45, aR2: 105}), S_({jy: -14, lR1: 15, lR2: 5, lL1: -10, lL2: -20, aL1: 40, aL2: 100, aR1: 45, aR2: 105}))],
    dribble: ['Le dribble', 'Genoux fléchis, fais rebondir un ballon imaginaire avec la main.', hold(.5, S_({t: 15, lL1: 30, lL2: -20, lR1: 34, lR2: -18, aR1: 50, aR2: 10, aL1: 30, aL2: 60}), S_({t: 15, lL1: 30, lL2: -20, lR1: 34, lR2: -18, aR1: 60, aR2: 60, aL1: 30, aL2: 60}))],
    lancer: ['Le lancer', 'Arme le bras en arrière, puis lance une balle imaginaire loin devant.', seq(1.6, S_({}), S_({t: -10, aR1: -150, aR2: -170, aL1: 70, aL2: 80, lR1: 15, lL1: -15}), S_({t: 15, aR1: 100, aR2: 85, aL1: -20, aL2: -10, lR1: 25, lL1: -20}), S_({}))],
    talonpointe: ['Talon devant', 'Mains sur les hanches, pose un talon devant puis l’autre, en rythme.', alt(1, S_({aL1: 25, aL2: -55, aR1: 25, aR2: -55, lR1: 30, lR2: 30}), S_({aL1: 25, aL2: -55, aR1: 25, aR2: -55, jy: -4}))],
    sautcorde: ['Corde à sauter imaginaire', 'Fais tourner une corde imaginaire et saute à chaque tour.', hold(.5, F_({aL1: -30, aL2: -10, aR1: 30, aR2: 10}), F_({jy: -12, aL1: -34, aL2: -40, aR1: 34, aR2: 40}))],
    corde: ['Grimper à la corde', 'Tire une corde imaginaire vers le bas, une main après l’autre.', altF(1.4, F_({aL1: -168, aL2: -175, aR1: 60, aR2: 150}))],
    ramer: ['Le rameur', 'Assis, bras tendus devant, tire les rames vers toi en te penchant en arrière.', hold(2, P(SIT, {t: 25, aL1: 88, aL2: 90, aR1: 90, aR2: 92}), P(SIT, {t: -15, aL1: -20, aL2: 80, aR1: -18, aR2: 82}))]
  };
  Object.entries(NEW).forEach(([k, [n, c, def]]) => { EX[k] = Object.assign({n, c}, def); });
  Object.values(EX).forEach(e => { const k = e.k; if (k[k.length - 1][1] === null) k[k.length - 1][1] = k[0][1]; });
  const ease = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  function pose(key, time){
    const e = EX[key], ph = ((time / e.dur) % 1 + 1) % 1, k = e.k;
    let i = 0; while (i < k.length - 2 && ph > k[i + 1][0]) i++;
    const [t0, a] = k[i], [t1, b] = k[i + 1], u = t1 > t0 ? (ph - t0) / (t1 - t0) : 0, w = e.lin ? u : ease(Math.max(0, Math.min(1, u)));
    const o = {}; for (const f in a) o[f] = a[f] + (b[f] - a[f]) * w; return o;
  }
  const rad = d => d * Math.PI / 180, dir = a => [Math.sin(rad(a)), Math.cos(rad(a))];
  /* Couleurs : maillot bleu, short orange, bandeau jaune */
  const C = {skin: '#F2C29B', skin2: '#E3AC82', shirt: '#1E4FD8', shirt2: '#163CA8', short: '#FF8A1F', short2: '#DB6F0B', shoe: '#1F2A44', band: '#F5B700', hair: '#5A3A22', ink: '#1F2A44'};
  function svg(key, time, o = {}){
    const W = o.w || 300, H = o.h || 300, g = o.ground || H - 22, p = pose(key, time);
    const tor = [Math.sin(rad(p.t)), -Math.cos(rad(p.t))], perp = [-tor[1], tor[0]];
    let hip = [W / 2, 0];
    const build = hip => {
      const neck = [hip[0] + tor[0] * L.torso, hip[1] + tor[1] * L.torso], head = [neck[0] + tor[0] * (L.neck + L.head), neck[1] + tor[1] * (L.neck + L.head)];
      const sh = s => [neck[0] + perp[0] * s * p.sx - tor[0] * 6, neck[1] + perp[1] * s * p.sx - tor[1] * 6], hp = s => [hip[0] + perp[0] * s * p.hx, hip[1] + perp[1] * s * p.hx];
      const limb = (o2, a1, l1, a2, l2) => { const d1 = dir(a1), m = [o2[0] + d1[0] * l1, o2[1] + d1[1] * l1], d2 = dir(a2); return [o2, m, [m[0] + d2[0] * l2, m[1] + d2[1] * l2]]; };
      return {neck, head, aL: limb(sh(-1), p.aL1, L.ua, p.aL2, L.fa), aR: limb(sh(1), p.aR1, L.ua, p.aR2, L.fa), lL: limb(hp(-1), p.lL1, L.th, p.lL2, L.sh), lR: limb(hp(1), p.lR1, L.th, p.lR2, L.sh)};
    };
    let B = build(hip); const pts = [...B.lL, ...B.lR, ...B.aL, ...B.aR, [B.head[0], B.head[1] + L.head], [hip[0], hip[1] + 12]];
    const low = Math.max(...pts.map(q => q[1]));
    hip = [W / 2 - (p.fx ? 8 : 0) + (EX[key].plank ? 28 : 0) + (EX[key].wall ? -20 : 0) + (p.dx || 0), g - low - 5 + (p.jy || 0)]; B = build(hip);
    const ln = (pts2, col, wd) => `<path d="M${pts2.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L')}" fill="none" stroke="${col}" stroke-width="${wd}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const arm = (a, far) => ln([a[0], a[1]], far ? C.shirt2 : C.shirt, 13) + ln([a[1], a[2]], far ? C.skin2 : C.skin, 11) + `<circle cx="${a[2][0].toFixed(1)}" cy="${a[2][1].toFixed(1)}" r="7" fill="${far ? C.skin2 : C.skin}"/>`;
    const leg = (l, far) => { const d = l[2], ang = p.fx ? (Math.atan2(l[2][1] - l[1][1], l[2][0] - l[1][0])) : null;
      const foot = (p.tip || 0) > .5 && p.fx ? `<path d="M${d[0].toFixed(1)} ${d[1].toFixed(1)} l7 9" stroke="${C.shoe}" stroke-width="10" stroke-linecap="round"/>` : p.fx ? `<path d="M${d[0].toFixed(1)} ${d[1].toFixed(1)} l${(Math.cos(ang - Math.PI / 2) * 14).toFixed(1)} ${(Math.sin(ang - Math.PI / 2) * 14).toFixed(1)}" stroke="${C.shoe}" stroke-width="11" stroke-linecap="round"/>` : `<ellipse cx="${d[0].toFixed(1)}" cy="${(d[1] + 2).toFixed(1)}" rx="9" ry="6" fill="${C.shoe}"/>`;
      return ln([l[0], l[1]], far ? C.short2 : C.short, 16) + ln([l[1], l[2]], far ? C.skin2 : C.skin, 12) + foot; };
    const hd = B.head, face = p.fx ? `<circle cx="${(hd[0] + 9).toFixed(1)}" cy="${(hd[1] - 3).toFixed(1)}" r="2.6" fill="${C.ink}"/><path d="M${(hd[0] + 8).toFixed(1)} ${(hd[1] + 8).toFixed(1)} q6 3 11 -2" stroke="${C.ink}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`
      : `<circle cx="${(hd[0] - 7).toFixed(1)}" cy="${(hd[1] - 2).toFixed(1)}" r="2.8" fill="${C.ink}"/><circle cx="${(hd[0] + 7).toFixed(1)}" cy="${(hd[1] - 2).toFixed(1)}" r="2.8" fill="${C.ink}"/><path d="M${(hd[0] - 7).toFixed(1)} ${(hd[1] + 8).toFixed(1)} q7 6 14 0" stroke="${C.ink}" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="${(hd[0] - 12).toFixed(1)}" cy="${(hd[1] + 5).toFixed(1)}" r="3.5" fill="#F29A9A" opacity=".6"/><circle cx="${(hd[0] + 12).toFixed(1)}" cy="${(hd[1] + 5).toFixed(1)}" r="3.5" fill="#F29A9A" opacity=".6"/>`;
    const rot = p.t * (EX[key].plank ? 1 : 0.4);
    const head = `<g transform="rotate(${rot.toFixed(1)} ${hd[0].toFixed(1)} ${hd[1].toFixed(1)})"><circle cx="${hd[0].toFixed(1)}" cy="${hd[1].toFixed(1)}" r="${L.head}" fill="${C.skin}"/><path d="M${(hd[0] - L.head).toFixed(1)} ${(hd[1] - 4).toFixed(1)} a${L.head} ${L.head} 0 0 1 ${2 * L.head} 0 q-${L.head} -9 -${2 * L.head} 0z" fill="${C.hair}"/><rect x="${(hd[0] - L.head + 1).toFixed(1)}" y="${(hd[1] - 12).toFixed(1)}" width="${2 * L.head - 2}" height="7" rx="3" fill="${C.band}"/>${face}</g>`;
    const torso = ln([[hip[0], hip[1]], [B.neck[0] - tor[0] * 4, B.neck[1] - tor[1] * 4]], C.shirt, p.fx ? 26 : 30) + (p.fx ? `<rect x="${(hip[0] - p.hx - 9).toFixed(1)}" y="${(hip[1] - 12).toFixed(1)}" width="${(2 * p.hx + 18).toFixed(1)}" height="22" rx="7" fill="${C.short}"/>` : `<circle cx="${hip[0].toFixed(1)}" cy="${hip[1].toFixed(1)}" r="14" fill="${C.short}"/>`);
    const shadow = `<ellipse cx="${(hip[0] + (EX[key].plank ? -10 : 0)).toFixed(1)}" cy="${g}" rx="${EX[key].plank ? 90 : 48}" ry="7" fill="#000" opacity="${(.14 - Math.min(.08, -(p.jy || 0) * .004)).toFixed(3)}"/>`;
    const body = p.fx ? leg(B.lL, true) + arm(B.aL, true) + torso + leg(B.lR) + head + arm(B.aR) : leg(B.lL) + leg(B.lR) + arm(B.aL) + arm(B.aR) + torso + head;
    const order = p.fx ? leg(B.lL, true) + arm(B.aL, true) + torso + head + leg(B.lR) + arm(B.aR) : leg(B.lL) + arm(B.aL) + torso + head + leg(B.lR) + arm(B.aR);
    const wall = EX[key].wallR ? `<rect x="${(Math.max(B.aR[2][0], B.aL[2][0]) + 7).toFixed(1)}" y="${g - 200}" width="14" height="200" fill="#B9C8D6"/>` : EX[key].wall ? `<rect x="${(hip[0] - 34).toFixed(1)}" y="${g - 190}" width="14" height="190" fill="#B9C8D6"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" ${o.attrs || ''}>${o.bg === false ? '' : `<rect x="0" y="${g}" width="${W}" height="${H - g}" fill="${o.floor || '#DDE7EF'}"/>`}${wall}${shadow}${p.fx ? order : leg(B.lL, true) + arm(B.aL, true) + torso + leg(B.lR) + head + arm(B.aR)}</svg>`;
  }
  return {EX, svg, pose};
})();

/* ---------- Schémas de disposition des séances EPS ---------- */
const SCH = {
  'e-trot': 'libre', 'e-miroir': 'binomes', 'e-gammes': 'lignes', 'e-loup': 'loup', 'e-passes': 'libreballe', 'e-corde': 'ateliers',
  'c-etir': 'cercle', 'c-bilan': 'boucle', 'c-statues': 'libre', 'c-relax': 'tapislibre',
  'a-reac': 'colonnes', 'a-navette': 'colonnes', 'a-temoin': 'colonnes', 'a-allure': 'boucle', 'a-tours': 'boucle', 'a-haies': 'haies', 'a-cerceaux': 'cerceaux',
  'a-lancer': 'lancer', 'a-3030': 'boucle', 'a-cibles': 'cibles', 'a-concours': 'lancer', 'a-ateliers': 'ateliers',
  'k-surnombre': 'carres', 'f-slalom': 'slalom', 'f-tir': 'buts', 'b-voleur': 'carreballe', 'b-tir': 'panier', 'h-montee': 'buts', 'h-tir': 'buts', 'v-jongle': 'binomes', 'r-passe': 'vagues',
  'bd-coop': 'filet', 'bd-zones': 'filet', 'bd-montee': 'filets', 'tt-coop': 'tables', 'tt-zones': 'tables', 'tt-tour': 'tables',
  'g-roul': 'tapis', 'g-equil': 'tapis', 'ac-pyr': 'tapis', 'ac-encha': 'scene', 'l-pousse': 'zones', 'l-foulard': 'zones', 'l-tortue': 'zones',
  'o-etoile': 'etoile', 'o-relais': 'etoile', 'o-score': 'etoile', 'j-epervier': 'epervier', 'j-demenageurs': 'demenageurs', 'j-balleass': 'libreballe',
  'm-animaux': 'libre', 'm-bulle': 'libre', 'm-parcours': 'parcours', 'm-funa': 'lignes', 'm-cible': 'cibles', 'm-ronde': 'cercle', 'm-dem': 'demenageurs', 'm-renard': 'epervier', 'm-statues': 'libre', 'm-passe': 'binomes',
  'k-passe10': 'carreopp', 'k-match': 'match', 'f-match': 'buts', 'b-3c3': 'panier', 'h-match': 'buts', 'v-2c2': 'filet', 'r-flag': 'enbut', 'j-drapeau': 'drapeau', 'j-capitaine': 'capitaine'
};
const SCH_LEG = {joueur: 'Joueur', j2: 'Autre équipe', loup: 'Chasseur', plot: 'Plot', balle: 'Balle', cerceau: 'Cerceau', tapis: 'Tapis', deplacement: 'Déplacement'};
function schemaSVG(a, n){
  const W = 420, H = 250, R = rng(strSeed(a.id)), out = [], used = new Set();
  const col1 = '#1E4FD8', col2 = '#E4572E', colL = '#8E5BD0';
  const P = (x, y, c, lbl) => { out.push(`<circle cx="${x}" cy="${y}" r="8" fill="${c || col1}" stroke="#fff" stroke-width="2"/>${lbl ? `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">${lbl}</text>` : ''}`); used.add(c === col2 ? 'j2' : c === colL ? 'loup' : 'joueur'); };
  const plot = (x, y) => { out.push(`<path d="M${x} ${y - 7} L${x + 6} ${y + 5} L${x - 6} ${y + 5}Z" fill="#FF8A1F"/>`); used.add('plot'); };
  const balle = (x, y) => { out.push(`<circle cx="${x}" cy="${y}" r="4.5" fill="#F5B700" stroke="#8a6a00" stroke-width="1"/>`); used.add('balle'); };
  const hoop = (x, y, r = 13) => { out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#14A38B" stroke-width="3"/>`); used.add('cerceau'); };
  const mat = (x, y, w, h) => { out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#9FB4C5" opacity=".55" stroke="#6F8597"/>`); used.add('tapis'); };
  const arrow = (x1, y1, x2, y2, curve = 0) => { const mx = (x1 + x2) / 2 + curve, my = (y1 + y2) / 2 - curve; out.push(`<path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" fill="none" stroke="#0F2231" stroke-width="1.8" stroke-dasharray="5 4" marker-end="url(#ah)"/>`); used.add('deplacement'); };
  const line = (x1, y1, x2, y2, c = '#0F2231', w = 2, dash = '') => out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`);
  const txt = (x, y, t, sz = 10) => out.push(`<text x="${x}" y="${y}" text-anchor="middle" font-size="${sz}" font-weight="700" fill="#4A5E6E">${t}</text>`);
  const zone = (x, y, w, h) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#9FB4C5" stroke-width="2" stroke-dasharray="6 5" rx="6"/>`);
  const scatter = (k, x0, y0, w, h, c) => { const pts = []; let guard = 0; while (pts.length < k && guard++ < 500){ const p = [x0 + R.f() * w, y0 + R.f() * h]; if (pts.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 22)) pts.push(p); } pts.forEach(p => P(Math.round(p[0]), Math.round(p[1]), c)); return pts; };
  const t = SCH[a.id] || (a.ph === 'calme' ? 'cercle' : a.ph === 'echauf' ? 'libre' : 'libre'), cnt = Math.min(n || 12, 14);
  out.push(`<rect x="10" y="10" width="${W - 20}" height="${H - 20}" rx="10" fill="#EAF4EC" stroke="#9BC7A4" stroke-width="2"/>`);
  switch (t){
    case 'libre': { zone(30, 26, 360, 196); const ps = scatter(cnt, 45, 40, 330, 170); ps.slice(0, 3).forEach(p => arrow(p[0], p[1], p[0] + 30 - R.f() * 60, p[1] + 26 - R.f() * 52, 10)); break; }
    case 'libreballe': { zone(30, 26, 360, 196); const ps = scatter(cnt, 45, 40, 330, 170, null); ps.slice(0, 4).forEach(p => balle(p[0] + 10, p[1] + 8)); arrow(ps[0][0], ps[0][1], ps[1][0], ps[1][1], 14); break; }
    case 'loup': { zone(30, 26, 360, 196); scatter(cnt - 2, 45, 40, 330, 170); P(200, 120, colL, 'L'); P(120, 70, colL, 'L'); arrow(200, 120, 250, 90, 10); break; }
    case 'binomes': { for (let i = 0; i < 4; i++){ const y = 50 + i * 48; P(150, y); P(270, y, col2); arrow(160, y, 258, y, 0); if (a.mat.length || /balle|ballon/i.test(a.org)) balle(210, y - 10); } txt(210, 238, '2 à 3 m'); break; }
    case 'cercle': { const k = Math.min(cnt, 12); for (let i = 0; i < k; i++){ const an = i / k * 2 * Math.PI; P(Math.round(210 + Math.cos(an) * 85), Math.round(125 + Math.sin(an) * 85)); } if (a.id === 'm-ronde') out.push(`<circle cx="210" cy="125" r="85" fill="none" stroke="#1E4FD8" stroke-width="1.5" stroke-dasharray="3 4"/>`); if (a.id === 'm-ronde') arrow(295, 125, 270, 185, 18); break; }
    case 'colonnes': { line(100, 30, 100, 220, '#0F2231', 3); txt(100, 24, 'DÉPART'); line(330, 30, 330, 220, '#0F2231', 2, '6 4'); txt(330, 24, a.id === 'a-reac' ? 'ARRIVÉE' : 'PLOT À CONTOURNER');
      for (let c = 0; c < 3; c++){ const y = 60 + c * 65, cc = [col1, col2, '#14A38B'][c]; for (let j = 0; j < 4; j++) out.push(`<circle cx="${86 - j * 18}" cy="${y}" r="8" fill="${cc}" stroke="#fff" stroke-width="2"/>`); plot(330, y); arrow(104, y - 7, 318, y - 7, 0); if (a.id !== 'a-reac') arrow(318, y + 7, 104, y + 7, 0); }
      used.add('joueur'); if (a.id === 'a-temoin') txt(215, 240, 'transmission du témoin dans une zone de 10 m'); else txt(215, 240, a.id === 'a-reac' ? '15 à 20 m' : '10 à 15 m'); break; }
    case 'boucle': { out.push(`<rect x="50" y="40" width="320" height="170" rx="70" fill="none" stroke="#9FB4C5" stroke-width="10" opacity=".7"/>`); [[60, 125], [210, 45], [360, 125], [210, 205], [110, 60], [310, 60], [110, 190], [310, 190]].forEach(p => plot(p[0], p[1])); [[150, 45], [260, 205], [365, 95], [55, 160]].forEach((p, i) => P(p[0], p[1], i % 2 ? col2 : col1)); arrow(170, 45, 250, 45, -6); arrow(250, 205, 170, 205, 6); txt(210, 130, '150 à 300 m'); break; }
    case 'lignes': { for (let i = 0; i < 4; i++){ const y = 50 + i * 50; line(90, y, 360, y, '#FFFFFF', 6); P(70, y); arrow(84, y - 12, 340, y - 12, 0); } if (a.id === 'm-funa') txt(225, 240, 'lignes au sol ou cordes'); break; }
    case 'haies': { for (let i = 0; i < 3; i++){ const y = 60 + i * 65; P(45, y, [col1, col2, '#14A38B'][i]); for (let j = 0; j < 5; j++) line(110 + j * 50, y - 12, 110 + j * 50, y + 12, '#FF8A1F', 5); arrow(60, y - 18, 360, y - 18, 0); } txt(210, 240, 'lattes ou haies basses, espacées régulièrement'); break; }
    case 'cerceaux': { for (let i = 0; i < 3; i++){ const y = 60 + i * 65; P(45, y, [col1, col2, '#14A38B'][i]); for (let j = 0; j < 6; j++) hoop(100 + j * 40, y + (j % 2 ? 6 : -6), 13); arrow(60, y - 22, 350, y - 22, 0); } break; }
    case 'lancer': { line(80, 30, 80, 220, '#0F2231', 3); txt(80, 24, 'LIGNE DE LANCER'); [150, 220, 290, 360].forEach((x, i) => { line(x, 40, x, 210, '#9FB4C5', 2, '5 5'); txt(x, 230, `${i + 1} pt${i ? 's' : ''}`); }); for (let i = 0; i < 4; i++){ P(55, 60 + i * 45, i % 2 ? col2 : col1); } balle(68, 60); arrow(70, 55, 250, 90, -30); break; }
    case 'cibles': { line(80, 30, 80, 220, '#0F2231', 3); [[170, 70, 22], [260, 130, 18], [340, 190, 14], [200, 180, 18], [320, 60, 14]].forEach(c => hoop(c[0], c[1], c[2])); for (let i = 0; i < 4; i++) P(55, 60 + i * 45, i % 2 ? col2 : col1); balle(68, 105); arrow(70, 100, 165, 75, -20); break; }
    case 'ateliers': { [[110, 70], [310, 70], [310, 180], [110, 180]].forEach((p, i) => { zone(p[0] - 70, p[1] - 45, 140, 90); txt(p[0], p[1] - 30, `Atelier ${i + 1}`); P(p[0] - 20, p[1] + 5, [col1, col2, '#14A38B', colL][i]); P(p[0] + 15, p[1] + 10, [col1, col2, '#14A38B', colL][i]); if (i === 0) hoop(p[0] + 40, p[1] + 20, 12); if (i === 2) plot(p[0] + 45, p[1] + 20); }); arrow(185, 70, 235, 70); arrow(310, 120, 310, 132); arrow(235, 180, 185, 180); arrow(110, 132, 110, 120); break; }
    case 'carres': { [[110, 125], [310, 125]].forEach(c => { zone(c[0] - 70, c[1] - 70, 140, 140); [[-50, -50], [50, -50], [0, 50]].forEach(d => P(c[0] + d[0], c[1] + d[1])); P(c[0], c[1] - 5, col2); balle(c[0] - 40, c[1] - 50); arrow(c[0] - 45, c[1] - 50, c[0] + 42, c[1] - 50, -12); }); break; }
    case 'slalom': { for (let i = 0; i < 3; i++){ const y = 60 + i * 65; P(45, y, [col1, col2, '#14A38B'][i]); balle(60, y + 8); for (let j = 0; j < 6; j++) plot(100 + j * 45, y); out.push(`<path d="M60 ${y} C80 ${y - 20},100 ${y - 20},122 ${y} S165 ${y + 20},190 ${y} S235 ${y - 20},258 ${y} S300 ${y + 20},330 ${y}" fill="none" stroke="#0F2231" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#ah)"/>`); } used.add('deplacement'); break; }
    case 'buts': { line(210, 15, 210, 235, '#fff', 3); out.push(`<rect x="12" y="95" width="12" height="60" fill="none" stroke="#0F2231" stroke-width="3"/><rect x="396" y="95" width="12" height="60" fill="none" stroke="#0F2231" stroke-width="3"/>`); [[90, 70], [90, 180], [150, 125], [40, 125]].forEach((p, i) => P(p[0], p[1], col1, i === 3 ? 'G' : '')); [[330, 70], [330, 180], [270, 125], [380, 125]].forEach((p, i) => P(p[0], p[1], col2, i === 3 ? 'G' : '')); balle(162, 118); arrow(150, 112, 240, 70, -20); txt(210, 246, 'G = gardien', 9); break; }
    case 'panier': { out.push(`<path d="M210 20 v20" stroke="#0F2231" stroke-width="3"/><circle cx="210" cy="48" r="10" fill="none" stroke="#E4572E" stroke-width="3"/><path d="M130 20 A85 85 0 0 0 290 20" fill="none" stroke="#9FB4C5" stroke-width="2" stroke-dasharray="5 5"/>`); [[120, 120], [180, 150], [240, 150], [300, 120], [210, 200]].forEach((p, i) => P(p[0], p[1], i % 2 ? col2 : col1)); balle(130, 112); arrow(125, 110, 200, 55, -20); txt(330, 230, 'tirs à 1 à 3 m du panier'); break; }
    case 'carreballe': { zone(40, 30, 340, 190); scatter(cnt - 2, 55, 45, 310, 160).forEach(p => balle(p[0] + 9, p[1] + 8)); P(210, 125, colL, 'V'); arrow(210, 125, 260, 100, 10); txt(210, 238, 'V = voleur, sans ballon'); break; }
    case 'vagues': { line(380, 20, 380, 230, '#fff', 4); txt(380, 245, 'EN-BUT'); for (let w = 0; w < 2; w++){ const x0 = 60 + w * 0; [[60, 70], [100, 110], [140, 150]].forEach(p => P(p[0] + w * 0, p[1] + w * 50, w ? col2 : col1)); } balle(150, 140); arrow(70, 60, 300, 60, 0); arrow(110, 100, 300, 100, 0); txt(220, 230, 'passes vers l’arrière, on avance ensemble'); break; }
    case 'filet': case 'filets': { const k = t === 'filets' ? 3 : 2; for (let i = 0; i < k; i++){ const x = 30 + i * (360 / k), w = 360 / k - 10; zone(x, 30, w, 190); line(x, 125, x + w, 125, '#0F2231', 4, '2 3'); P(x + w / 2, 70); P(x + w / 2, 180, col2); arrow(x + w / 2, 80, x + w / 2 + 10, 168, 18); } txt(210, 245, 'filet ou corde tendue', 9); break; }
    case 'tables': { [[110, 125], [310, 125]].forEach(c => { out.push(`<rect x="${c[0] - 40}" y="${c[1] - 25}" width="80" height="50" fill="#1E4FD8" opacity=".7" stroke="#fff" stroke-width="2"/><line x1="${c[0]}" y1="${c[1] - 30}" x2="${c[0]}" y2="${c[1] + 30}" stroke="#fff" stroke-width="3"/>`); P(c[0] - 62, c[1]); P(c[0] + 62, c[1], col2); balle(c[0] - 20, c[1] - 8); }); if (a.id === 'tt-tour'){ [[30, 60], [30, 190]].forEach(p => P(p[0], p[1])); arrow(48, 108, 300, 70, -40); } break; }
    case 'tapis': { [[40, 50], [160, 50], [280, 50], [40, 150], [160, 150], [280, 150]].forEach((p, i) => { mat(p[0], p[1], 100, 55); P(p[0] + 30, p[1] + 28, i % 2 ? col2 : col1); if (a.id === 'ac-pyr') P(p[0] + 60, p[1] + 28, i % 2 ? col2 : col1); }); arrow(120, 78, 180, 78); arrow(240, 78, 300, 78); break; }
    case 'scene': { mat(110, 40, 200, 100); txt(210, 34, 'ESPACE DE PRÉSENTATION'); [[160, 90], [210, 90], [260, 90]].forEach(p => P(p[0], p[1])); for (let i = 0; i < 9; i++) P(80 + i * 32, 200, col2); txt(210, 232, 'spectateurs'); break; }
    case 'zones': { [[90, 75], [210, 75], [330, 75], [90, 180], [210, 180], [330, 180]].forEach((c, i) => { out.push(`<circle cx="${c[0]}" cy="${c[1]}" r="44" fill="#fff" stroke="#9FB4C5" stroke-width="2"/>`); P(c[0] - 14, c[1], col1); P(c[0] + 14, c[1], col2); }); used.add('tapis'); txt(210, 246, 'une zone (tapis ou cercle) par binôme'); break; }
    case 'etoile': { out.push(`<rect x="190" y="110" width="40" height="30" rx="4" fill="#fff" stroke="#0F2231" stroke-width="2"/>`); txt(210, 106, 'BASE'); [[60, 50], [210, 30], [360, 50], [380, 180], [210, 225], [40, 190]].forEach((p, i) => { out.push(`<rect x="${p[0] - 7}" y="${p[1] - 7}" width="14" height="14" fill="#fff" stroke="#E4572E" stroke-width="2"/><path d="M${p[0] - 7} ${p[1] - 7} L${p[0] + 7} ${p[1] + 7} L${p[0] - 7} ${p[1] + 7}Z" fill="#E4572E"/>`); }); P(195, 150); P(225, 150, col2); arrow(200, 112, 70, 58, 20); arrow(230, 140, 370, 175, -20); txt(330, 240, '◩ = balise'); break; }
    case 'epervier': { line(60, 20, 60, 230, '#fff', 4); line(360, 20, 360, 230, '#fff', 4); txt(35, 245, 'CAMP A'); txt(385, 245, 'CAMP B'); for (let i = 0; i < Math.min(cnt - 1, 9); i++) P(38, 35 + i * 22); P(210, 125, colL, a.id === 'm-renard' ? 'R' : 'E'); arrow(48, 80, 380, 80, -10); arrow(48, 170, 380, 170, 10); break; }
    case 'demenageurs': { [[50, 50], [370, 50], [50, 200], [370, 200]].forEach((p, i) => { hoop(p[0], p[1], 24); P(p[0] + (i % 2 ? -36 : 36), p[1], [col1, col2, '#14A38B', colL][i]); }); out.push(`<rect x="185" y="100" width="50" height="50" rx="6" fill="#fff" stroke="#9FB4C5" stroke-width="2"/>`); for (let i = 0; i < 6; i++) balle(195 + (i % 3) * 15, 115 + Math.floor(i / 3) * 18); txt(210, 165, 'RÉSERVE'); arrow(86, 50, 185, 105, 0); arrow(185, 125, 80, 60, 0); break; }
    case 'parcours': { const st = [[60, 60, 'cerceaux'], [180, 60, 'slalom'], [320, 60, 'ramper'], [320, 190, 'ligne'], [180, 190, 'sauter'], [60, 190, 'arrivée']];
      st.forEach((s2, i) => { zone(s2[0] - 45, s2[1] - 35, 90, 70); txt(s2[0], s2[1] + 30, s2[2]); if (i === 0){ hoop(s2[0] - 18, s2[1] - 5, 11); hoop(s2[0] + 8, s2[1] - 5, 11); } if (i === 1){ plot(s2[0] - 25, s2[1] - 5); plot(s2[0], s2[1] - 5); plot(s2[0] + 25, s2[1] - 5); } if (i === 2) line(s2[0] - 30, s2[1] - 10, s2[0] + 30, s2[1] - 10, '#0F2231', 3); if (i === 3) line(s2[0] - 30, s2[1] - 5, s2[0] + 30, s2[1] - 5, '#fff', 6); if (i === 4) mat(s2[0] - 30, s2[1] - 18, 60, 22); });
      P(30, 120); P(30, 145, col2); arrow(105, 60, 135, 60); arrow(225, 60, 275, 60); arrow(320, 95, 320, 155); arrow(275, 190, 225, 190); arrow(135, 190, 105, 190); break; }
    case 'carreopp': { zone(60, 25, 300, 200); txt(210, 240, 'carré de 15 × 15 m'); [[110, 70], [300, 80], [150, 180], [270, 170], [210, 120]].forEach(p => P(p[0], p[1], col1)); [[180, 60], [250, 120], [120, 130], [320, 190], [210, 200]].forEach(p => P(p[0], p[1], col2)); balle(120, 82); arrow(115, 72, 290, 82, -20); arrow(300, 90, 270, 160, 10); break; }
    case 'match': { line(210, 15, 210, 235, '#fff', 3); out.push(`<circle cx="210" cy="125" r="28" fill="none" stroke="#fff" stroke-width="3"/>`); [[80, 70], [80, 180], [150, 100], [150, 160], [40, 125]].forEach(p => P(p[0], p[1], col1)); [[340, 70], [340, 180], [270, 100], [270, 160], [380, 125]].forEach(p => P(p[0], p[1], col2)); balle(160, 92); arrow(150, 100, 250, 60, -18); txt(210, 246, 'équipes de 4 ou 5 · rotation toutes les 5 min', 9); break; }
    case 'enbut': { out.push(`<rect x="12" y="12" width="40" height="226" fill="#1E4FD8" opacity=".15"/><rect x="368" y="12" width="40" height="226" fill="#E4572E" opacity=".15"/>`); txt(32, 130, 'EN-BUT', 9); txt(388, 130, 'EN-BUT', 9); [[110, 60], [110, 125], [110, 190], [160, 90], [160, 160]].forEach(p => P(p[0], p[1], col1)); [[300, 60], [300, 125], [300, 190], [250, 90], [250, 160]].forEach(p => P(p[0], p[1], col2)); balle(170, 92); arrow(165, 95, 360, 95, -10); break; }
    case 'drapeau': { line(210, 15, 210, 235, '#fff', 4); [[40, 125, col1], [380, 125, col2]].forEach(f => { hoop(f[0], f[1], 18); out.push(`<rect x="${f[0] - 6}" y="${f[1] - 10}" width="12" height="16" fill="${f[2]}"/>`); }); zone(15, 15, 50, 45); txt(40, 75, 'prison', 9); zone(355, 190, 50, 45); for (let i = 0; i < 5; i++){ P(110 + (i % 2) * 40, 50 + i * 38, col1); P(310 - (i % 2) * 40, 50 + i * 38, col2); } arrow(150, 88, 370, 120, -20); break; }
    case 'capitaine': { hoop(30, 125, 18); hoop(390, 125, 18); P(390, 125, col1, 'C'); P(30, 125, col2, 'C'); [[100, 60], [140, 125], [100, 190], [200, 90]].forEach(p => P(p[0], p[1], col1)); [[320, 60], [280, 125], [320, 190], [220, 160]].forEach(p => P(p[0], p[1], col2)); balle(210, 82); arrow(205, 88, 375, 120, -20); txt(210, 246, 'C = capitaine dans son cerceau, au fond du camp adverse', 9); break; }
    case 'tapislibre': { for (let i = 0; i < 8; i++){ const x = 50 + (i % 4) * 85, y = 60 + Math.floor(i / 4) * 100; mat(x, y, 60, 30); P(x + 30, y + 15); } break; }
  }
  const leg = [...used].filter(k => SCH_LEG[k]), legend = leg.map((k, i) => { const x = 12 + i * Math.min(100, Math.floor(400 / Math.max(1, leg.length))), y = H + 18; const ic = k === 'joueur' ? `<circle cx="${x + 6}" cy="${y - 4}" r="6" fill="${col1}"/>` : k === 'j2' ? `<circle cx="${x + 6}" cy="${y - 4}" r="6" fill="${col2}"/>` : k === 'loup' ? `<circle cx="${x + 6}" cy="${y - 4}" r="6" fill="${colL}"/>` : k === 'plot' ? `<path d="M${x + 6} ${y - 11} L${x + 12} ${y + 1} L${x} ${y + 1}Z" fill="#FF8A1F"/>` : k === 'balle' ? `<circle cx="${x + 6}" cy="${y - 4}" r="5" fill="#F5B700"/>` : k === 'cerceau' ? `<circle cx="${x + 6}" cy="${y - 4}" r="6" fill="none" stroke="#14A38B" stroke-width="2.5"/>` : k === 'tapis' ? `<rect x="${x}" y="${y - 10}" width="13" height="11" fill="#9FB4C5"/>` : `<path d="M${x} ${y - 4} h13" stroke="#0F2231" stroke-width="1.8" stroke-dasharray="4 3"/>`;
    return ic + `<text x="${x + 18}" y="${y}" font-size="${leg.length > 4 ? 10 : 11}" fill="#4A5E6E">${SCH_LEG[k]}</text>`; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H + 30}" font-family="Inter, Arial, sans-serif" role="img" aria-label="Schéma de la disposition de départ : ${esc(a.n)}"><defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10z" fill="#0F2231"/></marker></defs><rect width="${W}" height="${H + 30}" fill="#fff"/>${out.join('')}${legend}</svg>`;
}
/* Consigne principale : première phrase du déroulement */
function mainConsigne(a){ const s = a.der.split(/(?<=[.!?])\s+/); let c = s[0]; if (c.length < 60 && s[1]) c += ' ' + s[1]; return c; }
function svgToPng(svg, w, h){
  return new Promise(ok => { const im = new Image(); im.onload = () => { const cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h * 2; const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
    cv.toBlob(b => b ? b.arrayBuffer().then(buf => ok(new Uint8Array(buf))) : ok(null), 'image/png'); }; im.onerror = () => ok(null); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
}

/* ---------- Bibliothèque des vidéos APQ (fichiers dans videos/) ---------- */
const APQ_LIB = [{"id": "apq-matin-5-1", "t": "Réveil tonique n° 1", "m": "matin", "d": 300, "s": ["moulinets", "boxe", "genoux", "squat", "course", "ciel", "fentes", "soleil"]}, {"id": "apq-matin-5-2", "t": "Réveil tonique n° 2", "m": "matin", "d": 300, "s": ["marche", "boxe", "jacks", "fentes", "genoux", "grimpeur", "gainage", "souffle"]}, {"id": "apq-matin-5-3", "t": "Réveil tonique n° 3", "m": "matin", "d": 300, "s": ["moulinets", "jacks", "ciel", "fentes", "genoux", "skieur", "chaise", "etirement"]}, {"id": "apq-matin-5-4", "t": "Réveil tonique n° 4", "m": "matin", "d": 300, "s": ["marche", "skieur", "talons", "fentes", "jacks", "genoux", "squat", "soleil"]}, {"id": "apq-matin-7-1", "t": "Grand réveil n° 1", "m": "matin", "d": 450, "s": ["moulinets", "talons", "ciel", "gainage", "genoux", "boxe", "chaise", "jacks", "course", "squat", "grimpeur", "soleil"]}, {"id": "apq-matin-7-2", "t": "Grand réveil n° 2", "m": "matin", "d": 450, "s": ["marche", "talons", "boxe", "chaise", "ciel", "jacks", "gainage", "course", "grimpeur", "squat", "skieur", "souffle"]}, {"id": "apq-matin-7-3", "t": "Grand réveil n° 3", "m": "matin", "d": 450, "s": ["moulinets", "genoux", "talons", "squat", "ciel", "skieur", "fentes", "course", "grimpeur", "gainage", "jacks", "etirement"]}, {"id": "apq-matin-7-4", "t": "Grand réveil n° 4", "m": "matin", "d": 450, "s": ["marche", "course", "talons", "chaise", "ciel", "jacks", "fentes", "genoux", "skieur", "squat", "boxe", "soleil"]}, {"id": "apq-aprem-5-1", "t": "Pause active n° 1", "m": "aprem", "d": 300, "s": ["marche", "etirement", "genoux", "gainage", "chaise", "boxe", "ciel", "souffle"]}, {"id": "apq-aprem-5-2", "t": "Pause active n° 2", "m": "aprem", "d": 300, "s": ["marche", "genoux", "gainage", "flamant", "squat", "moulinets", "chaise", "etirement"]}, {"id": "apq-aprem-5-3", "t": "Pause active n° 3", "m": "aprem", "d": 300, "s": ["marche", "squat", "boxe", "gainage", "moulinets", "genoux", "flamant", "souffle"]}, {"id": "apq-aprem-5-4", "t": "Pause active n° 4", "m": "aprem", "d": 300, "s": ["marche", "squat", "flamant", "genoux", "chaise", "boxe", "moulinets", "soleil"]}, {"id": "apq-aprem-7-1", "t": "Bouger et se recentrer n° 1", "m": "aprem", "d": 450, "s": ["marche", "ciel", "moulinets", "squat", "boxe", "chaise", "flamant", "genoux", "etirement", "gainage", "ciel", "souffle"]}, {"id": "apq-aprem-7-2", "t": "Bouger et se recentrer n° 2", "m": "aprem", "d": 450, "s": ["marche", "moulinets", "ciel", "gainage", "squat", "boxe", "flamant", "genoux", "chaise", "moulinets", "ciel", "etirement"]}, {"id": "apq-aprem-7-3", "t": "Bouger et se recentrer n° 3", "m": "aprem", "d": 450, "s": ["marche", "flamant", "moulinets", "etirement", "gainage", "chaise", "genoux", "ciel", "squat", "boxe", "flamant", "souffle"]}, {"id": "apq-aprem-7-4", "t": "Bouger et se recentrer n° 4", "m": "aprem", "d": 450, "s": ["marche", "boxe", "gainage", "moulinets", "chaise", "flamant", "squat", "etirement", "genoux", "ciel", "boxe", "soleil"]}];

const MOM_LBL = {matin: 'Matin', aprem: 'Après-midi'}, DUR_LBL = {300: '5 min', 450: '7 min 30'};
const dayNum = () => { const d = parseISO(todayISO()); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
function apqDaily(m, d){ const l = APQ_LIB.filter(v => v.m === m && v.d === d); return l.length ? l[dayNum() % l.length] : null; }
function openVideo(id){
  const v = APQ_LIB.find(x => x.id === id); if (!v) return;
  closeVideo(); const el = document.createElement('div'); el.className = 'rtproj vplayer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', v.t);
  el.innerHTML = `<div class="rtpbar"><span>${esc(v.t)} · ${MOM_LBL[v.m]} · ${DUR_LBL[v.d]}</span><span class="row"><button class="btn ghost sm" data-act="vp-fs">Plein écran</button><button class="btn sm" data-act="vp-close">Fermer</button></span></div>
    <video class="vpvid" src="videos/${v.id}.mp4" poster="videos/${v.id}.jpg" controls autoplay playsinline>Ton navigateur ne peut pas lire cette vidéo.</video>`;
  document.body.appendChild(el); const vid = el.querySelector('video'); try { const p = vid.play(); if (p && p.catch) p.catch(() => {}); } catch(e){}
}
function closeVideo(){ document.querySelectorAll('.vplayer').forEach(x => { const vd = x.querySelector('video'); if (vd) vd.pause(); x.remove(); }); }
ui.vf = {d: 'all', m: 'all'};
function apqCatalogue(){
  const f = ui.vf, list = APQ_LIB.filter(v => (f.d === 'all' || (f.d === 'long' ? v.d > 450 : v.d === +f.d) || (v.m === 'cat' && f.m === 'cat')) && (f.m === 'all' || v.m === f.m));
  const seg = (k, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button data-act="vf" data-k="${k}" data-v="${v}" aria-pressed="${String(f[k]) === String(v)}">${l}</button>`).join('')}</div>`;
  return `<section class="panel"><h2>Vidéos APQ avec Pep</h2><p class="muted" style="margin:0 0 12px">Des vidéos créées pour l’application : Pep montre chaque exercice (30 secondes), la consigne s’affiche en sous-titre, un compte à rebours et une musique originale libre de droits accompagnent la classe.</p>
    <div class="row" style="gap:14px;margin-bottom:14px"><span class="vflt"><b>Durée</b>${seg('d', [['all', 'Toutes'], [300, '5 min'], [450, '7 min 30'], ['long', 'Plus longues']])}</span><span class="vflt"><b>Moment</b>${seg('m', [['all', 'Tous'], ['matin', 'Matin'], ['aprem', 'Après-midi'], ['cat', 'Tous les exercices']])}</span></div>
    <div class="vgrid">${list.map(v => { const today = [apqDaily('matin', v.d), apqDaily('aprem', v.d)].some(x => x && x.id === v.id);
      return `<article class="vcard"><button class="vposter" data-act="vp-open" data-id="${v.id}" aria-label="Lire ${esc(v.t)}"><img src="videos/${v.id}.jpg" alt="" loading="lazy"><span class="vplay"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg></span><span class="vdur">${DUR_LBL[v.d]}</span></button>
      <div class="vmeta"><strong>${esc(v.t)}</strong><span class="tag">${MOM_LBL[v.m]}</span>${today ? '<span class="tag today">Vidéo du jour</span>' : ''}<small class="muted">${v.m === 'cat' ? `${v.s.length} exercices numérotés, à choisir pour composer les vidéos` : esc(v.s.map(k => FIG.EX[k] ? FIG.EX[k].n : k).join(' · '))}</small></div></article>`; }).join('')}</div></section>`;
}
/* — Boutons de lancement rapide (réglés dans le profil) — */
const QUICK = {
  'apq-matin': ['Lancer la vidéo APQ du matin', '#FFB020', 'apq'], 'apq-aprem': ['Lancer la vidéo APQ de l’après-midi', '#FF8A5B', 'apq'],
  dictee: ['Lancer la dictée du jour', '#8E5BD0', 'dictee'], probleme: ['Lancer le problème du jour', '#1E4FD8', 'probleme'], anglais: ['Lancer l’anglais du jour', '#E4572E', 'anglais'],
  course: ['Lancer une course à thème', '#2E9E5B', 'challenge'], saisie: ['Saisir les pas du jour', '#6F93FF', 'pas']
};
const QDEF = {n: 4, b: ['apq-matin', 'apq-aprem', 'dictee', 'probleme'], dur: 300, niv: 6};
const qKey = () => 'oiscl-quick-' + ((typeof me !== 'undefined' && me && me.id) || 'local');
function qPrefs(){ let o = null; try { o = JSON.parse(localStorage.getItem(qKey()) || 'null'); } catch(e){} o = Object.assign({}, QDEF, o || {}); o.b = (Array.isArray(o.b) ? o.b : QDEF.b).filter(k => QUICK[k]); while (o.b.length < 6) o.b.push(Object.keys(QUICK).find(k => !o.b.includes(k)) || 'saisie'); o.n = Math.max(0, Math.min(6, +o.n || 0)); return o; }
function qSave(o){ try { localStorage.setItem(qKey(), JSON.stringify(o)); } catch(e){} }
function quickSub(k, P){
  if (k === 'apq-matin' || k === 'apq-aprem'){ const v = apqDaily(k === 'apq-matin' ? 'matin' : 'aprem', P.dur); return v ? `${v.t} · ${DUR_LBL[v.d]}` : ''; }
  if (k === 'dictee' || k === 'probleme' || k === 'anglais') return 'Niveau ' + RT_NIV[P.niv] + ' · à projeter';
  return '';
}
function quickBar(){
  if (studentMode()) return '';
  const P = qPrefs(), tabs = new Set(tabsFor().map(t => t[0])), btns = P.b.slice(0, P.n).filter(k => k !== 'saisie' || tabs.has('pas'));
  if (!btns.length) return '';
  return `<section class="qbar"><div class="qhead"><h2>Accès rapide</h2><button class="link" data-act="my-prof">Régler mes boutons</button></div><div class="qgrid">${btns.map(k => `<button class="qbtn" data-act="quick" data-k="${k}" style="--c:${QUICK[k][1]}"><span class="qi"><svg viewBox="0 0 24 24" aria-hidden="true">${k.startsWith('apq') ? '<path d="M8 5l11 7-11 7z"/>' : IC[QUICK[k][2]] || IC.pas}</svg></span><span class="qt">${esc(QUICK[k][0])}</span><small>${esc(quickSub(k, P))}</small></button>`).join('')}</div></section>`;
}
function runQuick(k){
  const P = qPrefs();
  if (k === 'apq-matin' || k === 'apq-aprem'){ const v = apqDaily(k === 'apq-matin' ? 'matin' : 'aprem', P.dur); if (v) openVideo(v.id); return; }
  if (k === 'dictee' || k === 'probleme' || k === 'anglais'){
    const z = ui.rt; z.niv = P.niv; z.days = 1; z.parts = {d: true, p: true, e: true}; z.seed = (dayNum() * 7919 + P.niv * 104729) >>> 0; rtGenerate(); z.proj = {i: 0, k: {dictee: 0, probleme: 1, anglais: 2}[k]}; go('routines'); return; }
  if (k === 'course'){ ui.apq.mode = 'theme'; ui.apq.ct.run = true; if (!ui.apq.ct.list) ctGen(); go('apq'); return; }
  if (k === 'saisie'){ go('pas'); return; }
}
function viewStaffProfile(){
  const P = qPrefs(), opt = (sel, list) => list.map(([v, l]) => `<option value="${v}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  return `<section class="panel"><div class="qzh"><span class="thi" style="--c:#FF7BA9"><svg viewBox="0 0 24 24" aria-hidden="true">${IC.prof}</svg></span><div><h2>Mon profil</h2><p class="muted" style="margin:2px 0 0">${esc((me && me.email) || 'Mode local')} · ${esc(ROLE_LBL[role] || '')}</p></div></div></section>
  <section class="panel"><h2>Boutons de lancement rapide</h2><p class="muted" style="margin:0 0 12px">Ils s’affichent en haut de l’écran d’accueil. Réglages enregistrés sur cet appareil.</p>
    <div class="fgrid" style="max-width:760px">
      <label class="fl2">Nombre de boutons<select class="in" data-qk="n">${opt(P.n, [0, 1, 2, 3, 4, 5, 6].map(n => [n, n === 0 ? 'Aucun' : n + ' bouton' + (n > 1 ? 's' : '')]))}</select></label>
      <label class="fl2">Durée des vidéos APQ<select class="in" data-qk="dur">${opt(P.dur, [[300, '5 minutes'], [450, '7 minutes 30']])}</select></label>
      <label class="fl2">Niveau de ma classe (dictée, problème, anglais)<select class="in" data-qk="niv">${opt(P.niv, RT_NIV.map((n, i) => [i, n]))}</select></label></div>
    ${P.n ? `<div class="qslots">${P.b.slice(0, P.n).map((k, i) => `<label class="fl2">Bouton ${i + 1}<select class="in" data-qk="b" data-i="${i}">${opt(k, Object.entries(QUICK).map(([v, x]) => [v, x[0]]))}</select></label>`).join('')}</div>` : ''}
    <h3 style="margin:18px 0 8px">Aperçu</h3>${quickBar() || '<p class="muted">Aucun bouton : l’accueil n’affiche que les menus.</p>'}</section>`;
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset || !t.dataset.qk) return; const P = qPrefs(), k = t.dataset.qk;
  if (k === 'b'){ const i = +t.dataset.i, j = P.b.indexOf(t.value); if (j >= 0 && j !== i) P.b[j] = P.b[i]; P.b[i] = t.value; } else P[k] = +t.value;
  qSave(P); render();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.vplayer')) closeVideo(); });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  switch (t.dataset.act){
    case 'vp-open': openVideo(t.dataset.id); break;
    case 'vp-close': closeVideo(); break;
    case 'vp-fs': { const v = document.querySelector('.vplayer video'); if (v && v.requestFullscreen) v.requestFullscreen().catch(() => {}); break; }
    case 'vf': ui.vf[t.dataset.k] = t.dataset.v; render(); break;
    case 'quick': runQuick(t.dataset.k); break;
    case 'my-prof': go('r-boutons'); break;
  }
});

/* — Catalogues « Tous les exercices » (numérotés comme dans les vidéos) — */
const CAT_CP = ["jacks", "genoux", "talons", "course", "skieur", "ciseaux", "chasses", "patineur", "kangourou", "clochepied", "squat", "squatsaut", "fentes", "fentelat", "chaise", "pompes", "pompesmur", "gainage", "grimpeur", "burpee", "superman", "pont", "crunch", "pedalage", "ciseauxjambes", "boxe", "esquive", "ciel", "genoucoude", "kick", "ruade", "soldat", "marche", "clap", "battements", "petitscercles", "moulinets", "rotation", "pointes", "flamant", "avion", "arbre", "guerrier", "chien", "soleil", "etirement", "quadri", "mollets", "bras", "souffle"];
const CAT_MAT = [["jacks", "Le pantin", "Saute en ouvrant bras et jambes, puis referme-les."], ["kangourou", "Le kangourou", "Pieds collés, fais de petits sauts."], ["grenouille", "La grenouille", "Accroupi, mains par terre, saute vers le ciel."], ["lapin", "Le lapin", "Mains sur la tête comme des oreilles, fais de petits sauts."], ["ours", "L’ours", "Mains et pieds par terre, fesses en l’air, avance comme un ours."], ["crabe", "Le crabe", "Assis, mains derrière, lève les fesses et avance."], ["serpent", "Le serpent", "À plat ventre, avance en tirant avec les bras."], ["chat", "Le chat", "À quatre pattes, fais le dos rond, puis creuse ton dos."], ["chien", "Le chien qui s’étire", "Mains et pieds au sol, monte les fesses vers le ciel."], ["canard", "Le canard", "Accroupi, mains sous les bras, avance à petits pas."], ["elephant", "L’éléphant", "Bras collés comme une trompe, marche lentement."], ["girafe", "La girafe", "Bras vers le ciel, marche sur la pointe des pieds."], ["pingouin", "Le pingouin", "Bras le long du corps, marche à petits pas en te dandinant."], ["flamant", "Le flamant rose", "Tiens sur un pied, bras écartés."], ["papillon", "Le papillon", "Assis, pieds collés, fais battre tes genoux comme des ailes."], ["crocodile", "Le crocodile", "Bras tendus devant, ouvre et ferme la grande bouche."], ["gorille", "Le gorille", "Jambes écartées, tape doucement sur ta poitrine."], ["herisson", "Le hérisson", "Assis, serre tes genoux et balance-toi doucement."], ["arbre", "L’arbre", "Un pied contre ta jambe, mains jointes au-dessus de la tête."], ["avion", "L’avion", "Sur une jambe, penche-toi en avant, l’autre jambe derrière."], ["soldat", "Le soldat", "Marche en montant bien les genoux."], ["robot", "Le robot", "Bouge les bras d’un coup sec, comme un robot."], ["cowboy", "Le cow-boy", "Fais tourner un lasso au-dessus de ta tête."], ["bucheron", "Le bûcheron", "Mains en haut, descends d’un coup pour couper le bois."], ["chef", "Le chef d’orchestre", "Fais de grands gestes avec les bras."], ["moulinets", "Le moulin à vent", "Fais de grands cercles avec les bras."], ["soleil", "Le grand soleil", "Bras vers le ciel, puis touche tes pieds."], ["squatsaut", "La fusée", "Accroupi, puis saute très haut, bras vers le ciel."], ["bonhommeneige", "Le bonhomme de neige", "Fonds tout doucement jusqu’au sol, puis grandis."], ["boxe", "Le boxeur", "Donne des coups de poing dans le vide."], ["skieur", "Le skieur", "Pieds collés, saute à gauche, puis à droite."], ["nageur", "Le nageur", "Nage avec les bras, l’un après l’autre."], ["galop", "Le cheval au galop", "Avance en galopant comme un cheval."], ["ruade", "Le cheval qui rue", "Penché en avant, envoie un pied vers l’arrière."], ["kick", "Le footballeur", "Tire dans un ballon imaginaire."], ["dribble", "Le basketteur", "Fais rebondir un ballon imaginaire."], ["lancer", "Le lanceur", "Bras en arrière, puis lance la balle loin devant."], ["talonpointe", "Le danseur", "Mains sur les hanches, pose un talon devant, puis l’autre."], ["clap", "Bravo !", "Fais un pas sur le côté et tape dans tes mains en l’air."], ["sautcorde", "La corde à sauter", "Fais tourner une corde imaginaire et saute."], ["corde", "Le grimpeur", "Grimpe à une corde imaginaire, une main après l’autre."], ["ramer", "Le rameur", "Assis, tire les rames vers toi."], ["pedalage", "Le vélo", "Sur le dos, pédale avec tes jambes en l’air."], ["ciseauxjambes", "Les ciseaux", "Sur le dos, croise et décroise les jambes en l’air."], ["pont", "Le pont", "Sur le dos, monte les fesses, puis redescends."], ["gainage", "La planche", "Sur les coudes, deviens tout droit comme une planche."], ["marche", "Le petit marcheur", "Marche sur place en balançant les bras."], ["course", "Le coureur", "Cours sur place très vite."], ["dodo", "Le dodo", "Allongé sur le dos, respire doucement."], ["souffle", "Le ballon qui se gonfle", "Lève les bras en gonflant le ballon, souffle doucement."]];
APQ_LIB.push({id: 'apq-catalogue-maternelle', t: 'Tous les exercices – Maternelle', m: 'cat', d: 464, s: CAT_MAT.map(x => x[0]), cat: 'mat'}, {id: 'apq-catalogue-cp-3e', t: 'Tous les exercices – CP à 3e', m: 'cat', d: 464, s: CAT_CP, cat: 'cp'});
MOM_LBL.cat = 'Catalogue'; DUR_LBL[464] = '7 min 44';
ui.pc = 'cp';
function pepCatalog(){
  const list = ui.pc === 'mat' ? CAT_MAT.map(([k, n, c]) => ({k, n, c})) : CAT_CP.map(k => ({k, n: FIG.EX[k].n, c: FIG.EX[k].c}));
  return `<section class="panel"><div class="qhead"><h2>Tous les exercices de Pep</h2><div class="seg" role="group"><button data-act="pc" data-v="cp" aria-pressed="${ui.pc === 'cp'}">CP à 3e (50)</button><button data-act="pc" data-v="mat" aria-pressed="${ui.pc === 'mat'}">Maternelle (50)</button></div></div>
    <p class="muted" style="margin:0 0 12px">Mêmes numéros que dans la vidéo « Tous les exercices ». Note les numéros à garder pour composer les vidéos de 5 min et de 7 min 30.</p>
    <div class="pepgrid">${list.map((x, i) => `<figure class="pepcard"><span class="pepnum">${i + 1}</span><div class="pep-live" data-k="${x.k}">${FIG.svg(x.k, 0, {w: 300, h: 300})}</div><figcaption><strong>${esc(x.n)}</strong><small>${esc(x.c)}</small></figcaption></figure>`).join('')}</div></section>`;
}
document.addEventListener('click', e => { const t = e.target.closest('[data-act="pc"]'); if (t){ ui.pc = t.dataset.v; render(); } });
Object.assign(PEP_MAP, {'pas chassés': 'chasses', 'cloche-pied': 'clochepied', 'sauts de grenouille': 'grenouille', 'corde à sauter': 'sautcorde', 'la chaise': 'chaise', 'pointes de pieds': 'pointes', 'danse de la classe': 'clap', 'navettes': 'course', 'marche rapide': 'marche', 'statues musicales': 'clap'});

/* ---------- APQ et maths / APQ et anglais : défis actifs à projeter ---------- */
const MOVE_TF = 'Vrai : bras vers le ciel · Faux : accroupis-toi';
function defisMaths(R, L, n){
  const out = [], pick = a => R.pick(a), E = ['⚽', '🏀', '🎾', '🏐'];
  const tf = (expr, ok, real) => ({q: expr + ' ?', help: MOVE_TF, k: ok ? 'ciel' : 'squat', ans: (ok ? 'Vrai' : 'Faux') + (real ? ' : ' + real : '')});
  const gens = L <= 2 ? [
    () => { const m = L === 0 ? 3 : L === 1 ? 5 : 8, x = R.int(1, m), e = pick(E); return {show: true, q: 'Compte les ballons et fais autant de sauts !', vis: Array(x).fill(e).join(' '), help: 'Pieds joints, on compte à voix haute.', k: 'kangourou', ans: x + ' saut' + (x > 1 ? 's' : '')}; },
    () => { const x = R.int(1, L === 0 ? 3 : 5); return {show: true, q: `Montre ${x} doigt${x > 1 ? 's' : ''}, puis tape ${x} fois dans tes mains !`, help: 'Un, deux, trois…', k: 'clap', ans: `${x} clap${x > 1 ? 's' : ''}`}; },
    () => { const x = R.int(1, L === 2 ? 6 : 4); return {show: true, q: `Fais ${x} pas de géant, puis ${x} petits pas !`, vis: Array(x).fill('👣').join(' '), help: 'On compte ensemble.', k: 'marche', ans: `${x} et ${x}`}; }
  ] : L <= 5 ? [
    () => { const m = L === 3 ? 10 : 20, a = R.int(1, Math.floor(m / 2)), b = R.int(1, m - a); return {q: `Fais autant de sauts que ${a} + ${b}`, help: 'Calcule dans ta tête, puis saute en comptant.', k: 'kangourou', ans: `${a} + ${b} = ${a + b}`}; },
    () => { const m = L === 3 ? 10 : L === 4 ? 20 : 50, a = R.int(2, m), b = R.int(1, a - 1 || 1), ok = R.f() < .5, c = ok ? a - b : a - b + pick([-1, 1, 2]); return tf(`${a} − ${b} = ${c}`, ok, `${a} − ${b} = ${a - b}`); },
    () => { const m = L === 3 ? 10 : 30, a = R.int(1, m), b = R.int(1, m), ok = R.f() < .5, c = ok ? a + b : a + b + pick([-2, -1, 1, 2]); return tf(`${a} + ${b} = ${c}`, ok, `${a} + ${b} = ${a + b}`); },
    () => { const x = R.int(1, L === 3 ? 20 : 99); return {q: `${x} est-il pair ou impair ?`, help: 'Pair : saut écarté · Impair : montées de genoux', k: x % 2 ? 'genoux' : 'jacks', ans: x % 2 ? 'Impair' : 'Pair'}; },
    () => { const x = R.int(2, 10); return {q: `Fais le double de ${x} en squats… ou en sauts !`, help: 'Le double, c’est deux fois le nombre.', k: 'squat', ans: `Le double de ${x} = ${2 * x}`}; }
  ] : L <= 8 ? [
    () => { const a = R.int(2, 10), b = R.int(2, 10), ok = R.f() < .5, c = ok ? a * b : a * b + pick([-a, a, 1, -1, 10]); return tf(`${a} × ${b} = ${c}`, ok, `${a} × ${b} = ${a * b}`); },
    () => { const d = pick([2, 3, 4, 5, 9, 10]), x = R.int(10, 120), ok = x % d === 0; return {q: `${x} est-il un multiple de ${d} ?`, help: 'Oui : saut écarté · Non : squat', k: ok ? 'jacks' : 'squat', ans: ok ? `Oui : ${x} = ${d} × ${x / d}` : `Non (${x} = ${d} × ${Math.floor(x / d)} + ${x % d})`}; },
    () => { const x = pick([10, 20, 30, 40, 50, 60, 70, 80, 90]) + pick([0, 5]), c = 100 - x; return {q: `Complète à 100 : ${x} + … = 100`, help: 'Fais autant de sauts que le nombre de dizaines du résultat.', k: 'kangourou', ans: `${c} (${Math.floor(c / 10)} dizaines)`}; },
    () => { const a = pick([0.5, 0.25, 0.75, 1.5, 2.5]), b = pick([0.5, 0.25, 1.25, 0.1]), ok = R.f() < .5, s = Math.round((a + b) * 100) / 100, c = ok ? s : Math.round((s + pick([0.1, -0.1, 0.5])) * 100) / 100, f = v => String(v).replace('.', ','); return L >= 7 ? tf(`${f(a)} + ${f(b)} = ${f(c)}`, ok, `${f(a)} + ${f(b)} = ${f(s)}`) : (() => { const a2 = R.int(2, 9) * 10, ok = R.f() < .5; return tf(`${a2} : 10 = ${ok ? a2 / 10 : a2 / 10 + 1}`, ok, `${a2} : 10 = ${a2 / 10}`); })(); },
    () => { const x = pick([12, 16, 18, 20, 24, 30]); return {q: `Fais autant de sauts que la moitié de ${x}`, help: 'La moitié, c’est partager en deux.', k: 'kangourou', ans: `${x} : 2 = ${x / 2}`}; }
  ] : [
    () => { const a = R.int(-9, 9), b = R.int(-9, 9), s = a + b, f = v => v < 0 ? `(${v})` : `${v}`; return s === 0 ? {q: `${f(a)} + ${f(-a)} = ?`, help: 'Nul : reste immobile comme une statue !', k: 'flamant', ans: '0'} : {q: `${f(a)} + ${f(b)} est-il positif ou négatif ?`, help: 'Positif : bras vers le ciel · Négatif : accroupi', k: s > 0 ? 'ciel' : 'squat', ans: `${f(a)} + ${f(b)} = ${s}`}; },
    () => { const a = R.int(2, 9), b = R.int(2, 6), c = R.int(2, 6), ok = R.f() < .5, v = a + b * c; return tf(`${a} + ${b} × ${c} = ${ok ? v : (a + b) * c}`, ok, `${a} + ${b} × ${c} = ${v} (la multiplication d’abord)`); },
    () => { const b = pick([2, 3, 5, 10]), e = b === 2 ? R.int(3, 7) : R.int(2, 3), v = Math.pow(b, e), ok = R.f() < .5; return tf(`${b}${['', '', '²', '³', '⁴', '⁵', '⁶', '⁷'][e]} = ${ok ? v : b * e}`, ok, `${b}${['', '', '²', '³', '⁴', '⁵', '⁶', '⁷'][e]} = ${v}`); },
    () => { const p = pick([10, 20, 25, 50]), x = pick([40, 80, 120, 200, 300]), v = p * x / 100, ok = R.f() < .5; return tf(`${p} % de ${x} = ${ok ? v : v + pick([5, 10, -5])}`, ok, `${p} % de ${x} = ${v}`); },
    () => { const x = R.int(4, 12), ok = R.f() < .5; return tf(`${x}² = ${ok ? x * x : x * 2}`, ok, `${x}² = ${x * x}`); }
  ];
  for (let i = 0; i < n; i++) out.push(gens[i % gens.length]());
  return R.shuffle(out);
}
const EN_ACT = [['Jump!', 'Saute !', 'kangourou'], ['Clap your hands!', 'Tape dans tes mains !', 'clap'], ['Run!', 'Cours !', 'course'], ['Touch your toes!', 'Touche tes pieds !', 'soleil'], ['Hands up!', 'Les mains en l’air !', 'ciel'], ['Squat down!', 'Accroupis-toi !', 'squat'], ['Hop on one foot!', 'Saute sur un pied !', 'clochepied'], ['March!', 'Marche au pas !', 'soldat'], ['Swim!', 'Nage !', 'nageur'], ['Box!', 'Boxe !', 'boxe'], ['Stretch!', 'Étire-toi !', 'etirement'], ['Do star jumps!', 'Fais des sauts écartés !', 'jacks']];
const EN_CNT = [['Jump', 'Saute', 'kangourou'], ['Clap your hands', 'Tape dans tes mains', 'clap']];
const EN_PAST = {'Jump!': 'jumped', 'Clap your hands!': 'clapped my hands', 'Run!': 'ran', 'Touch your toes!': 'touched my toes', 'Hands up!': 'put my hands up', 'Squat down!': 'squatted down', 'Hop on one foot!': 'hopped on one foot', 'March!': 'marched', 'Swim!': 'swam', 'Box!': 'boxed', 'Stretch!': 'stretched', 'Do star jumps!': 'did star jumps'};
const EN_NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
function defisAnglais(R, L, n){
  const out = [], pick = a => R.pick(a);
  const act = () => pick(EN_ACT);
  const gens = L <= 2 ? [
    () => { const [en, fr, k] = act(); return {show: true, q: en, say: en, help: fr, k, ans: fr}; },
    () => { const [c, f, e] = pick([['red', 'rouge', '🔴'], ['blue', 'bleu', '🔵'], ['yellow', 'jaune', '🟡'], ['green', 'vert', '🟢']]); return {q: `Touch something ${c}!`, vis: e, say: `Touch something ${c}!`, help: `Touche quelque chose de ${f} !`, k: 'marche', ans: `${c} = ${f}`}; },
    () => { const x = R.int(1, L === 2 ? 5 : 3); return {q: `Jump ${EN_NUM[x]} time${x > 1 ? 's' : ''}!`, say: `Jump ${EN_NUM[x]} time${x > 1 ? 's' : ''}!`, vis: Array(x).fill('⭐').join(' '), help: `Saute ${x} fois !`, k: 'kangourou', ans: `${EN_NUM[x]} = ${x}`}; }
  ] : L <= 5 ? [
    () => { const [en, fr, k] = act(), simon = R.f() < .65; return {q: (simon ? 'Simon says: ' : '') + en, say: (simon ? 'Simon says, ' : '') + en, help: 'On ne bouge que si « Simon says » !', k: simon ? k : 'flamant', ans: simon ? `Simon l’a dit : ${fr}` : 'Simon ne l’a pas dit : on ne bouge pas !'}; },
    () => { const x = R.int(2, 10), [en, fr, k] = pick(EN_CNT); return {q: `${en} ${EN_NUM[x]} times!`, say: `${en} ${EN_NUM[x]} times!`, help: 'Compte en anglais à voix haute.', k, ans: `${EN_NUM[x]} = ${x}`}; },
    () => { const [p, f] = pick([['your head', 'ta tête'], ['your knees', 'tes genoux'], ['your shoulders', 'tes épaules'], ['your nose', 'ton nez'], ['your toes', 'tes orteils']]); return {q: `Touch ${p}!`, say: `Touch ${p}!`, help: `Touche ${f} !`, k: p.includes('toes') ? 'soleil' : p.includes('knees') ? 'squat' : 'lapin', ans: `${p} = ${f}`}; }
  ] : L <= 8 ? [
    () => { const a = R.int(2, 5), b = R.int(2, 4), [e1, f1, k] = pick(EN_CNT), [e2, f2] = pick(EN_ACT.slice(3, 6)); return {q: `${e1} ${EN_NUM[a]} times, then ${e2.charAt(0).toLowerCase() + e2.slice(1, -1)} ${EN_NUM[b]} times!`, say: `${e1} ${EN_NUM[a]} times, then ${e2.slice(0, -1).toLowerCase()} ${EN_NUM[b]} times!`, help: 'Écoute bien l’ordre des actions.', k, ans: `${f1} ${a} fois, puis ${f2.replace(' !', '').toLowerCase()} ${b} fois`}; },
    () => { const [en, fr, k] = act(), simon = R.f() < .6; return {q: (simon ? 'Simon says: ' : '') + en, say: (simon ? 'Simon says, ' : '') + en, help: 'Attention au piège !', k: simon ? k : 'flamant', ans: simon ? `On bouge : ${fr}` : 'On ne bouge pas !'}; },
    () => { const [d, f] = pick([['Monday', 'lundi'], ['Wednesday', 'mercredi'], ['Friday', 'vendredi'], ['Sunday', 'dimanche']]); return {q: `If your favourite day is ${d}, jump! If not, squat!`, say: `If your favourite day is ${d}, jump! If not, squat!`, help: 'Comprends la condition « if ».', k: 'kangourou', ans: `${d} = ${f}`}; }
  ] : [
    () => { const [s, f] = pick([['spring', 'au printemps'], ['summer', 'en été'], ['autumn', 'en automne'], ['winter', 'en hiver']]); return {q: `If you were born in ${s}, do star jumps. Otherwise, run on the spot!`, say: `If you were born in ${s}, do star jumps. Otherwise, run on the spot!`, help: 'Comprends la consigne avant de bouger.', k: 'jacks', ans: `born in ${s} = né(e) ${f}`}; },
    () => { const [en, fr, k] = act(); return {q: `Don’t ${en.charAt(0).toLowerCase() + en.slice(1, -1)} — do the opposite!`, say: `Don't ${en.slice(0, -1).toLowerCase()}. Do the opposite!`, help: 'Fais le contraire (ou reste immobile).', k: 'flamant', ans: `Le contraire de « ${fr.replace(' !', '')} » (ou on reste immobile)`}; },
    () => { const x = R.int(10, 20); return {q: `Do ${x} jumping jacks and count out loud in English!`, say: `Do ${x} jumping jacks and count out loud in English!`, help: 'Compte en anglais : one, two, three…', k: 'jacks', ans: `… up to ${x === 20 ? 'twenty' : ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'][x - 10]}`}; },
    () => { const [en, fr, k] = pick(EN_ACT), past = EN_PAST[en]; return {q: `${en} Then say: “I ${past}.”`, say: en, help: 'Fais l’action, puis dis la phrase au prétérit.', k, ans: `I ${past}. (${fr})`}; }
  ];
  for (let i = 0; i < n; i++) out.push(gens[i % gens.length]());
  return R.shuffle(out);
}
const AD_KIND = {maths: ['APQ et maths', 'On bouge pour répondre : vrai ou faux, pair ou impair, autant de sauts que le résultat…', '#1E4FD8'], ang: ['APQ et anglais', 'Des consignes en anglais lues à voix haute : on écoute, on comprend, on bouge (Simon says…).', '#E4572E']};
ui.ad = {niv: null, n: 8, sec: 20, seed: newSeed(), list: null, kind: '', run: null};
function adGen(kind){ const z = ui.ad, R = rng(z.seed); if (z.niv == null) z.niv = qPrefs().niv; z.kind = kind; z.list = (kind === 'maths' ? defisMaths : defisAnglais)(R, z.niv, z.n); }
function viewAD(kind){
  const z = ui.ad; if (z.kind !== kind || !z.list) adGen(kind);
  const [nom, d, col] = AD_KIND[kind], opt = (sel, l) => l.map(([v, t]) => `<option value="${v}" ${String(sel) === String(v) ? 'selected' : ''}>${t}</option>`).join('');
  let h = `<section class="panel" style="--c:${col}"><div class="qzh"><span class="thi" style="--c:${col}"><svg viewBox="0 0 24 24" aria-hidden="true">${kind === 'maths' ? IC.probleme : IC.anglais}</svg></span><div><h2>${nom}</h2><p class="muted" style="margin:2px 0 0">${esc(d)}</p></div></div>
    <div class="fgrid" style="max-width:760px;margin-top:14px"><label class="fl2">Niveau<select class="in" data-adk="niv">${opt(z.niv, RT_NIV.map((n2, i) => [i, n2]))}</select></label>
      <label class="fl2">Nombre de défis<select class="in" data-adk="n">${opt(z.n, [[6, '6 défis'], [8, '8 défis'], [10, '10 défis'], [15, '15 défis']])}</select></label>
      <label class="fl2">Temps par défi<select class="in" data-adk="sec">${opt(z.sec, [[15, '15 secondes'], [20, '20 secondes'], [30, '30 secondes']])}</select></label></div>
    <div class="row" style="margin-top:8px"><button class="btn big gold" data-act="ad-start">▶ Lancer en projection</button><button class="btn ghost" data-act="ad-new">Autres défis</button></div></section>
  <section class="panel"><h2>Les défis <small class="muted">· durée ≈ ${fmtT(z.list.length * (z.sec + 6))}</small></h2><ol class="apqlist">${z.list.map(x => `<li><span class="apt">${z.sec}s</span><div><span><strong>${esc(x.q)}</strong>${x.vis ? ` <span class="advis">${esc(x.vis)}</span>` : ''}</span><small>${esc(x.help)} — Réponse : ${esc(x.ans)}</small></div></li>`).join('')}</ol></section>`;
  if (z.run) h += adRunView();
  return h;
}
function adRunView(){
  const z = ui.ad, r = z.run, x = z.list[r.i], col = AD_KIND[z.kind][2];
  if (!x) return `<div class="rtproj apqrun"><div class="rtpbar"><span>Terminé !</span><button class="btn sm" data-act="ad-stop">Fermer</button></div><div class="apqbig"><div class="apqname">Bravo, ${z.list.length} défis réussis !</div><div class="pepbox pep-live" data-k="souffle">${FIG.svg('souffle', 0, {bg: false})}</div></div></div>`;
  const a = r.ph === 'a';
  return `<div class="rtproj apqrun ${a ? 'effort' : 'repos'}" role="dialog" aria-modal="true" aria-label="${AD_KIND[z.kind][0]}"><div class="rtpbar"><span>${AD_KIND[z.kind][0]} · défi ${r.i + 1} / ${z.list.length}</span><span class="row">${x.say ? `<button class="btn ghost sm" data-act="ad-say">🔊 Réécouter</button>` : ''}<button class="btn ghost sm" data-act="ad-pause">${r.paused ? '▶ Reprendre' : '❚❚ Pause'}</button><button class="btn ghost sm" data-act="ad-skip">Suivant ›</button><button class="btn sm" data-act="ad-stop">Fermer</button></span></div>
    <div class="apqbig"><div class="apqphase" style="color:${col}">${a ? 'La réponse' : 'À toi de bouger !'}</div><div class="apqname" ${x.say ? 'lang="en"' : ''}>${esc(x.q)}</div>${x.vis ? `<div class="advis big">${esc(x.vis)}</div>` : ''}
    <div class="apqdesc">${a ? `<b>${esc(x.ans)}</b>` : esc(x.help)}</div>
    <div class="pepbox pep-live" data-k="${a || x.show ? x.k : 'marche'}">${FIG.svg(a || x.show ? x.k : 'marche', 0, {bg: false})}</div>
    <div class="apqclock" id="ad-left" style="font-size:clamp(40px,7vw,90px)">${fmtT(r.left)}</div><div class="pbar big"><span id="ad-bar" style="width:0%;background:${col}"></span></div></div></div>`;
}
let adTimer = null;
function adPhase(){ const z = ui.ad, r = z.run, x = z.list[r.i]; r.left = r.ph === 'q' ? z.sec : 6; r.dur = r.left; r.last = Date.now(); if (x && r.ph === 'q' && x.say && typeof speak === 'function') speak(x.say, 'en-GB'); if (typeof apqBeep === 'function') apqBeep(r.ph === 'q' ? 990 : 1320, .25); render(); }
function adTick(){
  const z = ui.ad, r = z.run; if (!r || !['apq-maths', 'apq-ang'].includes(ui.tab)){ clearInterval(adTimer); adTimer = null; if (r && !['apq-maths', 'apq-ang'].includes(ui.tab)) z.run = null; return; }
  if (r.paused || r.i >= z.list.length) return;
  const now = Date.now(); r.left -= (now - r.last) / 1000; r.last = now;
  if (r.left <= 0){ if (r.ph === 'q') r.ph = 'a'; else { r.i++; r.ph = 'q'; } if (r.i >= z.list.length){ render(); return; } adPhase(); return; }
  const el = document.getElementById('ad-left'), bar = document.getElementById('ad-bar'); if (el) el.textContent = fmtT(r.left); if (bar) bar.style.width = (100 - r.left / r.dur * 100).toFixed(1) + '%';
}
document.addEventListener('change', e => { const t = e.target; if (!t || !t.dataset || !t.dataset.adk) return; ui.ad[t.dataset.adk] = +t.value; if (t.dataset.adk !== 'sec') adGen(ui.ad.kind); render(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.ad.run){ ui.ad.run = null; clearInterval(adTimer); render(); } });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const z = ui.ad;
  switch (t.dataset.act){
    case 'ad-new': z.seed = newSeed(); adGen(z.kind); render(); break;
    case 'ad-start': z.run = {i: 0, ph: 'q', paused: false}; clearInterval(adTimer); adTimer = setInterval(adTick, 200); adPhase(); break;
    case 'ad-pause': if (z.run){ z.run.paused = !z.run.paused; z.run.last = Date.now(); render(); } break;
    case 'ad-skip': if (z.run && z.run.i < z.list.length){ if (z.run.ph === 'q') z.run.ph = 'a'; else { z.run.i++; z.run.ph = 'q'; } if (z.run.i < z.list.length) adPhase(); else render(); } break;
    case 'ad-stop': z.run = null; clearInterval(adTimer); adTimer = null; if (typeof canSpeak === 'function' && canSpeak()) speechSynthesis.cancel(); render(); break;
    case 'ad-say': { const x = z.run && z.list[z.run.i]; if (x && x.say) speak(x.say, 'en-GB'); break; }
  }
});
/* — Page Routines › Boutons de lancement — */
function viewQuickSettings(){ const h = viewStaffProfile(); return h.slice(h.indexOf('<section class="panel"><h2>Boutons de lancement rapide</h2>')); }

/* ---------- Projets : SRAV (Savoir Rouler à Vélo) et cycles EPS ---------- */
const SRAV_BLOCS = [
  {n: 'Bloc 1 · Savoir pédaler', d: 'Maîtriser les fondamentaux du vélo, en milieu fermé (cour, plateau).', col: '#2E9E5B',
   c: ['Vérifier son vélo et ajuster son casque', 'Démarrer et garder l’équilibre', 'Pédaler en ligne droite et en gardant une trajectoire', 'Freiner et s’arrêter dans une zone', 'Tourner et slalomer entre des plots', 'Regarder derrière soi sans dévier', 'Rouler d’une main quelques secondes'],
   a: ['Parcours d’équilibre : rouler lentement entre deux lignes', 'Le feu rouge : s’arrêter dans une zone au signal', 'Slalom et virages autour de plots', 'Lâcher une main pour attraper un objet', 'Le rétroviseur : dire la couleur d’un carton montré derrière soi']},
  {n: 'Bloc 2 · Savoir circuler', d: 'Rouler en groupe en milieu sécurisé et découvrir le code de la route.', col: '#1E4FD8',
   c: ['Rouler en file en gardant ses distances', 'Signaler un changement de direction avec le bras', 'Reconnaître les principaux panneaux', 'Respecter la priorité (à droite, cédez-le-passage, stop)', 'Traverser une intersection en sécurité'],
   a: ['Le petit train : rouler en file à distance régulière', 'Le carrefour simulé avec stop et cédez-le-passage', 'Jeu des panneaux : s’arrêter, céder, tourner selon le panneau', 'Tourner à gauche en tendant le bras gauche', 'Circuit vélo-école avec agents de circulation']},
  {n: 'Bloc 3 · Savoir rouler à vélo', d: 'Rouler en autonomie sur la voie publique, avec un encadrement.', col: '#E4572E',
   c: ['Se placer correctement sur la chaussée', 'Franchir des carrefours et un giratoire', 'Utiliser pistes, bandes cyclables et voies vertes', 'Anticiper les dangers (portières, angles morts)', 'Rouler en groupe en respectant les consignes'],
   a: ['Sortie encadrée sur un itinéraire repéré', 'Observation des angles morts d’un véhicule à l’arrêt', 'Trajet école – lieu de sortie en groupe', 'Bilan : ce que je sais faire seul à vélo']}
];
function sravOf(pid){ const v = state.prog && state.prog.srav && state.prog.srav[pid]; return Array.isArray(v) ? v : [0, 0, 0]; }
ui.srav = {open: 0, f: 'all'};
function viewSRAV(){
  const w = canWrite && fullStaff(), z = ui.srav, ps = state.players.filter(p => z.f === 'all' || inTeam(p, z.f)).slice().sort((a, b) => byName(a.name, b.name));
  const cnt = i => ps.filter(p => sravOf(p.id)[i]).length, done = ps.filter(p => sravOf(p.id).every(Boolean));
  let h = `<section class="panel"><h2>Savoir Rouler à Vélo (SRAV)</h2><p class="muted" style="margin:0 0 12px;max-width:80ch">Programme national pour les enfants de 6 à 11 ans : au moins 10 heures, en 3 blocs, pour être autonome à vélo à l’entrée au collège. L’attestation est remise à l’issue du bloc 3 aux enfants qui ont acquis les compétences des trois blocs.</p>
    <div class="sravgrid">${SRAV_BLOCS.map((b, i) => `<article class="sravb" style="--c:${b.col}"><header><strong>${esc(b.n)}</strong><span class="tag">${cnt(i)} / ${ps.length} validé${cnt(i) > 1 ? 's' : ''}</span></header><p class="muted">${esc(b.d)}</p>
      <details ${z.open === i ? 'open' : ''}><summary>Compétences et idées d’ateliers</summary><h4>Compétences</h4><ul>${b.c.map(x => `<li>${esc(x)}</li>`).join('')}</ul><h4>Idées d’ateliers</h4><ul>${b.a.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details></article>`).join('')}</div></section>
  <section class="panel"><div class="qhead"><h2>Suivi des élèves</h2><span class="row">${state.teams.length ? `<select class="in" data-srk="f"><option value="all">Toute la classe</option>${state.teams.map(t => `<option value="${t.id}" ${z.f === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : ''}<button class="btn ghost sm" data-act="srav-word">Feuille de suivi (Word)</button></span></div>
    ${ps.length ? `<div class="scroll"><table class="tbl sravt"><thead><tr><th>Élève</th>${SRAV_BLOCS.map((b, i) => `<th class="c">Bloc ${i + 1}</th>`).join('')}<th class="c">Attestation</th></tr></thead><tbody>
    ${ps.map(p => { const v = sravOf(p.id); return `<tr><td class="nm">${esc(p.name)}</td>${v.map((x, i) => `<td class="c"><input type="checkbox" aria-label="${esc(p.name)} bloc ${i + 1}" data-srav="${p.id}" data-i="${i}" ${x ? 'checked' : ''} ${w ? '' : 'disabled'}></td>`).join('')}<td class="c">${v.every(Boolean) ? '<span class="tag today">Prêt·e</span>' : ''}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="muted" style="margin:10px 0 0">${done.length} élève${done.length > 1 ? 's ont' : ' a'} validé les trois blocs.${w ? '' : ' Seul l’administrateur peut cocher les blocs.'}</p>` : '<div class="empty"><strong>Aucun élève</strong>Ajoute des élèves dans Projets › Challenges pas › Élèves.</div>'}</section>`;
  return h;
}
function sravDocx(){
  const ps = state.players.slice().sort((a, b) => byName(a.name, b.name)), B = [{t: 'title', text: 'Savoir Rouler à Vélo – suivi de la classe'}, {t: 'meta', text: [state.prog && state.prog.etab, new Date().toLocaleDateString('fr-FR')].filter(Boolean).join(' · ')}];
  B.push({t: 'table', header: true, widths: [.4, .15, .15, .15, .15], rows: [['Élève', 'Bloc 1', 'Bloc 2', 'Bloc 3', 'Attestation'], ...ps.map(p => { const v = sravOf(p.id); return [p.name, ...v.map(x => x ? '✓' : ''), v.every(Boolean) ? 'Oui' : '']; })]});
  SRAV_BLOCS.forEach(b => B.push({t: 'h2', text: b.n}, {t: 'list', items: b.c}));
  return DOCX.build(B, {title: 'SRAV', footer: 'CC2S Kit École · SRAV'});
}
/* — Cycles EPS — */
const CY_OBJ = n => Array.from({length: n}, (_, i) => i === 0 ? ['dec', 'Découverte et évaluation diagnostique'] : i === n - 1 ? ['jeu', 'Évaluation finale'] : i === n - 2 ? ['jeu', 'Situation de référence'] : i % 3 === 0 ? ['cond', 'Apprentissage et condition physique'] : i % 2 ? ['tech', 'Apprentissage technique'] : ['jeu', 'Apprentissage en situation de jeu']);
ui.cy = {nom: '', fam: 'co', sport: '', age: 10, n: 24, dur: 45, lieu: '*', nbs: 8, start: '', jour: 2, seed: newSeed(), open: -1, msg: '', id: ''};
function cyParams(){ const z = ui.cy; return {fam: z.fam, sport: z.sport, age: z.age, n: z.n, dur: z.dur, lieu: z.lieu, nbs: z.nbs, start: z.start, seed: z.seed}; }
function cyPlan(c){ return CY_OBJ(c.nbs).map(([obj, lbl], i) => { const o = {fam: c.fam, sport: c.sport, age: c.age, n: c.n, dur: c.dur, lieu: c.lieu, obj, mat: Object.keys(MATERIEL), seed: (c.seed + i * 7919) >>> 0}; return {i, obj, lbl, o, s: generateSession(o), date: c.start ? addDays(c.start, i * 7) : ''}; }); }
const cyTitle = c => c.nom || `Cycle ${SPORT_NAME(c.fam, c.sport)} – ${c.nbs} séances`;
function viewCycles(){
  const z = ui.cy, F = FAMILLES[z.fam], w = canWrite && fullStaff(), saved = (state.prog && state.prog.cycles) || [], c = cyParams(), plan = cyPlan(c);
  const opt = (sel, l) => l.map(([v, t]) => `<option value="${v}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('');
  let h = `<section class="panel"><h2>Cycles EPS</h2><p class="muted" style="margin:0 0 12px;max-width:80ch">Un cycle est une suite de séances sur une même activité, avec une progression : découverte, apprentissages, situation de référence et évaluation. Chaque séance est générée avec son schéma, sa disposition et sa consigne.</p>
    <div class="fgrid"><label class="fl2">Nom du cycle<input class="in" data-cyk="nom" maxlength="80" value="${esc(z.nom)}" placeholder="${esc(cyTitle(Object.assign({}, c, {nom: ''})))}"></label>
      <label class="fl2">Famille de sport<select class="in" data-cyk="fam">${opt(z.fam, Object.entries(FAMILLES).map(([k, f]) => [k, f.nom]))}</select></label>
      <label class="fl2">Sport<select class="in" data-cyk="sport"><option value="">Au choix</option>${opt(z.sport, Object.entries(F.sports))}</select></label>
      <label class="fl2">Âge<input class="in" type="number" min="3" max="99" data-cyk="age" value="${z.age}"></label>
      <label class="fl2">Effectif<input class="in" type="number" min="1" max="60" data-cyk="n" value="${z.n}"></label>
      <label class="fl2">Durée d’une séance<select class="in" data-cyk="dur">${opt(z.dur, [[30, '30 min'], [45, '45 min'], [60, '60 min'], [90, '90 min']])}</select></label>
      <label class="fl2">Lieu<select class="in" data-cyk="lieu">${opt(z.lieu, [['*', 'Peu importe'], ['int', 'Intérieur'], ['ext', 'Extérieur']])}</select></label>
      <label class="fl2">Nombre de séances<select class="in" data-cyk="nbs">${opt(z.nbs, [6, 8, 10, 12].map(x => [x, x + ' séances']))}</select></label>
      <label class="fl2">Première séance (facultatif)<input class="in" type="date" data-cyk="start" value="${z.start}"></label></div>
    <div class="row" style="margin-top:10px"><button class="btn gold" data-act="cy-new">Autre proposition</button><button class="btn ghost" data-act="cy-word">Télécharger le cycle en Word</button>${w ? `<button class="btn ghost" data-act="cy-save">${z.id ? 'Mettre à jour le cycle enregistré' : 'Enregistrer le cycle'}</button>` : ''}${z.msg ? `<span class="muted" role="status">${esc(z.msg)}</span>` : ''}</div></section>
  ${saved.length ? `<section class="panel"><h2>Cycles enregistrés</h2><div class="row" style="flex-wrap:wrap;gap:8px">${saved.map(s2 => `<span class="cychip ${z.id === s2.id ? 'on' : ''}"><button class="link" data-act="cy-load" data-id="${s2.id}">${esc(cyTitle(s2))}</button>${w ? `<button class="x" data-act="cy-del" data-id="${s2.id}" aria-label="Supprimer">×</button>` : ''}</span>`).join('')}</div></section>` : ''}
  <section class="panel"><h2>${esc(cyTitle(c))} <small class="muted">· ${SPORT_NAME(c.fam, c.sport)} · ${c.age} ans · ${c.n} élèves · ${c.dur} min</small></h2>
    <ol class="cylist">${plan.map(p => `<li class="${z.open === p.i ? 'on' : ''}"><button class="cyhead" data-act="cy-open" data-i="${p.i}"><span class="cyn">${p.i + 1}</span><span><strong>${esc(p.lbl)}</strong><small>${p.date ? esc(parseISO(p.date).toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'})) + ' · ' : ''}${esc(p.s.plan.map(x => x.a.n).join(' · '))}</small></span></button>
      ${z.open === p.i ? `<div class="cybody">${p.s.plan.map(x => { const g = groupText(x.a, c.n); return `<div class="exo seexo"><h3>${esc(x.label)} · ${x.min} min</h3><p class="sename">${esc(x.a.n)}</p><div class="seschema">${schemaSVG(x.a, c.n)}</div><p><strong>Disposition de départ :</strong> ${esc(x.a.org)}${g ? ' ' + esc(g) : ''}</p><p class="secons"><strong>Consigne :</strong> ${esc(mainConsigne(x.a))}</p></div>`; }).join('')}${p.s.missing.length ? `<p class="note warn">Rien ne correspond pour : ${esc(p.s.missing.join(', '))}.</p>` : ''}</div>` : ''}</li>`).join('')}</ol></section>`;
  return h;
}
async function cycleDocx(){
  const c = cyParams(), plan = cyPlan(c), title = cyTitle(Object.assign({}, c, {nom: ui.cy.nom})), B = [{t: 'title', text: title}, {t: 'meta', text: [state.prog && state.prog.etab, SPORT_NAME(c.fam, c.sport), c.age + ' ans', c.n + ' élèves', c.dur + ' min par séance'].filter(Boolean).join(' · ')}];
  B.push({t: 'table', header: true, widths: [.1, .2, .3, .4], rows: [['N°', 'Date', 'Objectif', 'Situations'], ...plan.map(p => [String(p.i + 1), p.date ? parseISO(p.date).toLocaleDateString('fr-FR') : '', p.lbl, p.s.plan.filter(x => x.ph === 'appr' || x.ph === 'jeu').map(x => x.a.n).join(' ; ')])]});
  for (const p of plan){
    B.push({t: 'break'}, {t: 'h1', text: `Séance ${p.i + 1} – ${p.lbl}`});
    for (const x of p.s.plan){ const g = groupText(x.a, c.n); B.push({t: 'h2', text: `${x.label} · ${x.min} min – ${x.a.n}`}); const png = await svgToPng(schemaSVG(x.a, c.n), 420, 280); if (png) B.push({t: 'img', png, w: 340, h: 227, alt: 'Schéma : ' + x.a.n}); B.push({t: 'p', runs: [{text: 'Disposition : ', b: true}, {text: x.a.org + (g ? ' ' + g : '')}]}, {t: 'p', runs: [{text: 'Consigne : ', b: true}, {text: mainConsigne(x.a)}]}); }
  }
  return DOCX.build(B, {title, footer: 'CC2S Kit École · Cycle EPS'});
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.srav != null && canWrite && fullStaff()){ state.prog = state.prog || {}; state.prog.srav = state.prog.srav || {}; const v = sravOf(t.dataset.srav).slice(); v[+t.dataset.i] = t.checked ? 1 : 0; state.prog.srav[t.dataset.srav] = v; touch(); render(); return; }
  if (t.dataset.srk){ ui.srav.f = t.value; render(); return; }
  if (t.dataset.cyk){ const z = ui.cy, k = t.dataset.cyk; if (k === 'fam'){ z.fam = t.value; z.sport = ''; } else if (['age', 'n', 'dur', 'nbs'].includes(k)) z[k] = Math.max(1, Math.round(+t.value) || 1); else z[k] = t.value; z.msg = ''; render(); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const z = ui.cy;
  switch (t.dataset.act){
    case 'srav-word': ui.srav.msg = await downloadBlob('suivi-savoir-rouler-a-velo.docx', sravDocx()); break;
    case 'cy-new': z.seed = newSeed(); z.open = -1; render(); break;
    case 'cy-open': z.open = z.open === +t.dataset.i ? -1 : +t.dataset.i; render(); break;
    case 'cy-word': z.msg = 'Préparation du document…'; render(); z.msg = await downloadBlob(fileSlug(cyTitle(Object.assign(cyParams(), {nom: z.nom}))) + '.docx', await cycleDocx()); render(); break;
    case 'cy-save': { if (!(canWrite && fullStaff())) break; state.prog = state.prog || {}; const L = (state.prog.cycles || []).slice(), rec = Object.assign({id: z.id || uid('cy'), nom: z.nom.trim()}, cyParams()); const i = L.findIndex(x => x.id === rec.id); if (i >= 0) L[i] = rec; else L.push(rec); state.prog.cycles = L.slice(-30); z.id = rec.id; z.msg = 'Cycle enregistré.'; touch(); render(); break; }
    case 'cy-load': { const s2 = ((state.prog && state.prog.cycles) || []).find(x => x.id === t.dataset.id); if (s2){ Object.assign(z, s2, {open: -1, msg: ''}); } render(); break; }
    case 'cy-del': if (canWrite && fullStaff()){ state.prog.cycles = (state.prog.cycles || []).filter(x => x.id !== t.dataset.id); if (z.id === t.dataset.id) z.id = ''; touch(); render(); } break;
  }
});

/* =====================================================================
   RGPD · Sécurité · Moteur IA · Applications tierces · Version smartphone
   ===================================================================== */
const RG = Object.assign({responsable: '', contact: '', dpo: '', hebergement: 'Supabase (Union européenne) et Netlify', duree: 'jusqu’à la fin de l’année scolaire', finalite: 'Organiser des défis d’activité physique et des projets santé à l’école'}, CFG.rgpd || {});
ui.svc = {ia: false, strava: false, checked: false};
ui.ia = {kind: '', niveau: 'CM1', theme: '', consigne: '', n: 5, busy: false, out: null, err: '', page: ''};
ui.tiers = {rows: null, msg: '', busy: false};
ui.rgpd = {msg: '', pid: '', keep: true};
ui.stuConn = null;
const IDLE_KEY = 'oiscl-idle-min';
const idleMin = () => { try { const v = +localStorage.getItem(IDLE_KEY); return [0, 15, 30, 60, 120].includes(v) ? v : 30; } catch(e){ return 30; } };

/* ---- Vérifications de sécurité au démarrage ---- */
function jwtRole(k){ try { return JSON.parse(atob(String(k).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role || ''; } catch(e){ return ''; } }
const KEY_DANGER = !!CFG.supabaseAnonKey && jwtRole(CFG.supabaseAnonKey) === 'service_role' || /^sb_secret_/.test(String(CFG.supabaseAnonKey || ''));
const ONLINE = () => !LOCAL_WANTED() && /^https:$/.test(location.protocol);
async function checkServices(){
  if (ui.svc.checked || !ONLINE()) return; ui.svc.checked = true;
  try { const r = await fetch('/.netlify/functions/status', {cache: 'no-store'}); if (r.ok){ const d = await r.json(); ui.svc.ia = !!d.ia; ui.svc.strava = !!d.strava && CFG.strava !== false; render(); } } catch(e){}
}
async function fnCall(name, body, auth){
  const h = {'content-type': 'application/json'};
  if (auth && sb){ const {data} = await sb.auth.getSession(); if (data && data.session) h.authorization = 'Bearer ' + data.session.access_token; }
  const r = await fetch('/.netlify/functions/' + name, {method: 'POST', headers: h, body: JSON.stringify(body || {})});
  let d = {}; try { d = await r.json(); } catch(e){}
  if (!r.ok) throw new Error(d.error || ('http_' + r.status));
  return d;
}
const ERRS = {quota_atteint: 'Quota horaire atteint : réessaie plus tard.', reserve_encadrants: 'Reconnecte-toi en tant qu’encadrant.', ia_non_configuree: 'Le moteur IA n’est pas encore configuré (Administration › Moteur IA).', reponse_invalide: 'Réponse inexploitable : relance la proposition.', ia_indisponible: 'Service IA momentanément indisponible.', non_configure: 'Connecteur non configuré.', trop_de_demandes: 'Trop de demandes : réessaie dans une heure.', non_connecte: 'Session expirée : reconnecte-toi.', reserve_admin: 'Réservé à l’administrateur.'};
const errTxt = e => ERRS[e && e.message] || 'Action impossible pour le moment.';

/* ---- Moteur IA : panneau commun aux générateurs ---- */
const IA_KINDS = {dictee: 'Dictée', probleme: 'Problème', anglais: 'Anglais', quiz: 'Quiz santé', fiche: 'Activités interdisciplinaires', seance: 'Situations EPS', defi: 'Défis APQ'};
const IA_NIV = ['PS', 'MS', 'GS', 'CP', 'CE1', 'CE2', 'CM1', 'CM2', '6e', '5e', '4e', '3e'];
const IA_LBL = {texte: 'Dictée', enonce: 'Énoncé', reponse: 'Réponse', en: 'Anglais', fr: 'Français', q: 'Question', explication: 'Explication', titre: 'Titre', consigne: 'Consigne', materiel: 'Matériel', disposition: 'Disposition de départ', variante: 'Variante', question: 'Question', mouvement: 'Mouvement'};
function iaPanel(kinds, theme){
  if (studentMode() || !kinds.length) return '';
  const z = ui.ia; if (z.page !== ui.tab){ Object.assign(z, {page: ui.tab, kind: kinds[0], theme: theme || '', out: null, err: ''}); }
  if (!kinds.includes(z.kind)) z.kind = kinds[0];
  const off = !ONLINE() ? 'Disponible une fois l’application en ligne (Netlify + Supabase).' : !ui.svc.ia ? 'Moteur IA non activé : voir Administration › Moteur IA.' : '';
  return `<details class="panel iabox" ${z.out || z.busy ? 'open' : ''}><summary><span class="iastar" aria-hidden="true">✨</span> Proposer avec l’IA <small class="muted">· aucune donnée d’élève n’est envoyée</small></summary>
  ${off ? `<p class="muted" style="margin:10px 0 0">${off}</p>` : `<div class="fgrid" style="max-width:820px;margin-top:10px">
    ${kinds.length > 1 ? `<label class="fl2">Contenu<select class="in" data-iak="kind">${kinds.map(k => `<option value="${k}" ${z.kind === k ? 'selected' : ''}>${IA_KINDS[k]}</option>`).join('')}</select></label>` : ''}
    <label class="fl2">Niveau<select class="in" data-iak="niveau">${IA_NIV.map(n => `<option ${z.niveau === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="fl2">Thème<input class="in" data-iak="theme" maxlength="120" value="${esc(z.theme)}" placeholder="ex. le sommeil, Halloween, les fractions"></label>
    <label class="fl2" style="grid-column:1/-1">Précision (facultatif)<input class="in" data-iak="consigne" maxlength="400" value="${esc(z.consigne)}" placeholder="ex. en lien avec la sortie au musée, pour une classe de 24 élèves"></label></div>
    <p class="muted" style="font-size:12.5px;margin:6px 0 0">N’écris aucun nom d’élève ni information personnelle dans ces champs. Relis toujours le contenu proposé avant de l’utiliser.</p>
    <div class="row" style="margin-top:10px"><button class="btn gold" data-act="ia-gen" ${z.busy ? 'disabled' : ''}>${z.busy ? 'Proposition en cours…' : z.out ? 'Nouvelle proposition' : 'Proposer'}</button>${z.out ? `<button class="btn ghost" data-act="ia-copy">Copier</button><button class="btn ghost" data-act="ia-word">Télécharger en Word</button>` : ''}${z.err ? `<span class="muted" role="status" style="color:var(--danger)">${esc(z.err)}</span>` : ''}</div>
    ${z.out ? `<ol class="iaout">${z.out.items.map(it => `<li>${Object.entries(it).map(([k, v]) => k === 'choix' ? `<div><b>Propositions :</b> ${v.map((c, i) => `<span class="iach ${i === it.bonne ? 'ok' : ''}">${esc(c)}</span>`).join(' ')}</div>` : k === 'bonne' ? '' : `<div><b>${esc(IA_LBL[k] || k)} :</b> ${esc(v)}</div>`).join('')}</li>`).join('')}</ol>` : ''}`}
  </details>`;
}
function iaText(){
  const z = ui.ia; if (!z.out) return '';
  return z.out.items.map((it, i) => (i + 1) + '. ' + Object.entries(it).map(([k, v]) => k === 'choix' ? 'Propositions : ' + v.map((c, j) => (j === it.bonne ? '✔ ' : '') + c).join(' / ') : k === 'bonne' ? '' : (IA_LBL[k] || k) + ' : ' + v).filter(Boolean).join('\n   ')).join('\n\n');
}
function iaDocx(){
  const z = ui.ia, title = IA_KINDS[z.kind] + ' · ' + z.niveau + (z.theme ? ' · ' + z.theme : '');
  const B = [{t: 'title', text: title}, {t: 'meta', text: 'Proposition du moteur IA, relue par l’enseignant'}];
  z.out.items.forEach((it, i) => { B.push({t: 'h2', text: 'N° ' + (i + 1)}); for (const [k, v] of Object.entries(it)){ if (k === 'bonne') continue; B.push({t: 'p', runs: [{text: (IA_LBL[k] || (k === 'choix' ? 'Propositions' : k)) + ' : ', b: true}, {text: k === 'choix' ? v.map((c, j) => (j === it.bonne ? '✔ ' : '') + c).join(' / ') : v}]}); } });
  return DOCX.build(B, {title, footer: 'CC2S Kit École · Moteur IA'});
}
const IA_MAT = {fr: 'français', maths: 'mathématiques', hist: 'histoire', geo: 'géographie', ang: 'anglais', svt: 'sciences de la vie et de la Terre', pc: 'physique-chimie', tech: 'technologie', emc: 'enseignement moral et civique', arts: 'arts plastiques', mus: 'éducation musicale'};

/* ---- Pages ---- */
function viewConfid(){
  const r = RG, li = a => `<ul>${a.map(x => `<li>${x}</li>`).join('')}</ul>`;
  return `<section class="panel legal"><h2>Confidentialité et données personnelles</h2>
  <p><b>Responsable du traitement :</b> ${esc(r.responsable || 'le directeur ou la directrice de l’établissement (à compléter dans config.js)')}${r.contact ? ' · ' + esc(r.contact) : ''}${r.dpo ? '<br><b>Délégué à la protection des données :</b> ' + esc(r.dpo) : ''}</p>
  <p><b>Finalité :</b> ${esc(r.finalite)} (mission d’intérêt public de l’enseignement, article 6-1-e du RGPD).</p>
  <h3>Données utilisées</h3>${li(['Prénom et initiale du nom de l’élève (ou un pseudonyme), classe ou équipe, numéro de dossard', 'Nombre de pas ou de mètres saisis, médailles, avatar et phrase choisis par l’élève', 'Pour les encadrants : adresse e-mail et rôle'])}
  <h3>Ce que l’application ne fait pas</h3>${li(['Aucune publicité, aucune revente, aucun traceur ni cookie publicitaire', 'Questionnaires santé anonymes : seuls le groupe et le numéro de feuille sont enregistrés ; les photos des feuilles sont lues sur l’appareil et ne sont pas conservées', 'Aucune police ni bibliothèque chargée depuis un serveur tiers une fois en ligne', 'Pas de géolocalisation, pas de données de santé, pas de fréquence cardiaque'])}
  <h3>Hébergement et durée</h3><p>${esc(r.hebergement)}. Les données sont conservées ${esc(r.duree)} puis supprimées (purge annuelle). Les sessions élèves expirent au bout de 30 jours au plus.</p>
  <h3>Vos droits</h3><p>Accès, rectification, effacement, limitation et opposition : adressez-vous au responsable du traitement${r.contact ? ' (' + esc(r.contact) + ')' : ''}. Vous pouvez aussi saisir la CNIL (cnil.fr).</p>
  <p class="muted" style="font-size:12.5px">Les vidéos externes (YouTube, Vimeo…) ajoutées par les encadrants sont lues en mode « sans cookie » quand c’est possible ; leur lecture contacte le site concerné.</p></section>`;
}
function looksFullName(n){ const w = String(n || '').trim().split(/\s+/); return w.length >= 2 && w.slice(1).some(x => x.replace(/\./g, '').length > 2); }
function viewRGPD(){
  const z = ui.rgpd, full = state.players.filter(p => looksFullName(p.name));
  return `<p class="muted" style="margin:0 0 14px;max-width:72ch">Outils pour respecter le RGPD : minimisation, droits des familles, durée de conservation et documents obligatoires.</p>
  <section class="panel"><h2>1. Minimisation des données</h2>${full.length ? `<p>${full.length} élève(s) semblent enregistrés avec un nom complet. Préférez <b>prénom + initiale</b> (ex. « Léa M. ») ou un pseudonyme :</p><p class="muted">${full.slice(0, 12).map(p => esc(p.name)).join(' · ')}${full.length > 12 ? ' …' : ''}</p><button class="btn ghost needs-write" data-act="rg-min">Raccourcir automatiquement en prénom + initiale</button>` : '<p>✔ Aucun nom complet détecté.</p>'}</section>
  <section class="panel"><h2>2. Droits d’accès et d’effacement</h2><div class="row"><select class="in" data-rgk="pid"><option value="">Choisir un élève…</option>${state.players.slice().sort((a, b) => a.name.localeCompare(b.name, 'fr')).map(p => `<option value="${p.id}" ${z.pid === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
  ${z.pid ? `<button class="btn ghost" data-act="rg-export">Exporter ses données (JSON)</button>${delBtn('player', z.pid)}` : ''}</div><p class="muted" style="font-size:12.5px;margin:8px 0 0">L’export contient tout ce que l’application conserve sur l’élève : à remettre à la famille sur demande.</p></section>
  <section class="panel"><h2>3. Purge de fin d’année</h2><p>Supprime tous les pas, profils, sessions, connexions à des applications tierces et les anciennes sauvegardes (plus de 30 jours).</p>
  <label class="chk2"><input type="checkbox" data-rgk="keep" ${z.keep ? 'checked' : ''}> Garder la liste des élèves et des équipes (sinon tout est effacé)</label>
  <div class="row" style="margin-top:8px"><button class="btn danger ${armed === 'rg-purge' ? 'armed' : ''}" data-act="rg-purge">${armed === 'rg-purge' ? 'Confirmer la purge définitive' : 'Lancer la purge annuelle'}</button></div></section>
  <section class="panel"><h2>4. Documents</h2><div class="row"><button class="btn ghost" data-act="rg-registre">Fiche du registre des traitements (Word)</button><button class="btn ghost" data-act="rg-note">Note d’information aux familles (Word)</button><button class="btn ghost" data-act="go-confid">Voir la page Confidentialité</button></div></section>
  ${z.msg ? `<p class="muted" role="status">${esc(z.msg)}</p>` : ''}`;
}
function viewIAAdmin(){
  return `<section class="panel"><h2>Moteur IA des générateurs</h2><p>État : ${ONLINE() ? (ui.svc.ia ? '<b style="color:#1d8a4e">activé</b>' : '<b>non configuré</b>') : 'mode local (le moteur IA fonctionne une fois en ligne)'}</p>
  <p>Le bouton « ✨ Proposer avec l’IA » apparaît dans les routines, les quiz santé, les fiches interdisciplinaires, le générateur EPS et les défis APQ.</p>
  <h3>Mise en service (Netlify › Site configuration › Environment variables)</h3><ul><li><code>ANTHROPIC_API_KEY</code> : clé d’API (jamais dans config.js)</li><li><code>SUPABASE_URL</code> et <code>SUPABASE_SERVICE_ROLE_KEY</code> : pour vérifier que l’appel vient d’un encadrant</li><li>Facultatif : <code>IA_MODEL</code> (modèle), <code>IA_QUOTA_HEURE</code> (30 par défaut et par encadrant)</li></ul>
  <h3>Garanties</h3><ul><li>Réservé aux encadrants connectés ; quota horaire par personne</li><li>Seuls le type de contenu, le niveau, le thème et la précision saisie sont transmis : jamais de nom ni de donnée d’élève</li><li>Le contenu est filtré (format vérifié, balises retirées) et doit être relu avant usage</li></ul></section>`;
}
function viewTiers(){
  const z = ui.tiers, adm = role === 'admin' || isLocal;
  if (ONLINE() && ui.svc.strava && z.rows == null && sb){ z.rows = []; sb.rpc('connections_list').then(r => { z.rows = (r && r.data) || []; render(); }).catch(() => {}); }
  return `<section class="panel"><h2>Applications tierces</h2><p>Les élèves peuvent relier une application de suivi d’activité pour que leurs ${ul()} soient importés automatiquement. Strava est le premier connecteur ; le cadre est prévu pour Fitbit, Garmin ou Withings.</p>
  <div class="warnbox"><b>À lire avant d’activer Strava</b><ul><li>Strava n’est ouvert qu’à partir de <b>13 ans</b> : réservé en pratique au collège, avec l’accord écrit des parents.</li><li>Les conditions de l’API Strava (novembre 2024) interdisent d’afficher les données d’activité d’un utilisateur à <b>d’autres utilisateurs</b>. Les pas importés alimentent les classements de classe : faites valider cet usage par Strava (demande de partenariat) ou n’utilisez le connecteur que pour le suivi personnel de l’élève.</li><li>Une application Strava nouvellement créée est limitée à un seul athlète tant qu’elle n’a pas été validée par Strava.</li><li>Seules la distance des marches et des courses est lue, puis convertie en pas (foulée moyenne réglable). Pas de position, pas de fréquence cardiaque.</li></ul></div>
  <p>État : ${!ONLINE() ? 'mode local (connecteurs disponibles en ligne seulement)' : ui.svc.strava ? '<b style="color:#1d8a4e">Strava activé</b>' : '<b>désactivé</b>'}</p>
  ${ui.svc.strava ? `<h3>Élèves connectés (${(z.rows || []).length})</h3>${(z.rows || []).length ? `<table class="tbl"><tr><th>Élève</th><th>Application</th><th>Dernier import</th></tr>${z.rows.map(r => `<tr><td>${esc((pById(r.player_id) || {}).name || '?')}</td><td>${esc(r.provider)}</td><td>${r.last_sync ? new Date(r.last_sync).toLocaleString('fr-FR') : '—'}</td></tr>`).join('')}</table>` : '<p class="muted">Aucun pour l’instant.</p>'}
  ${adm ? `<div class="row" style="margin-top:8px"><button class="btn ghost" data-act="st-sync" ${z.busy ? 'disabled' : ''}>Importer maintenant</button></div>` : ''}` : ''}
  <h3>Mise en service</h3><ol><li>Créer une application sur strava.com/settings/api (domaine de rappel : celui du site Netlify).</li><li>Dans Netlify, définir <code>STRAVA_ENABLED=true</code>, <code>STRAVA_CLIENT_ID</code>, <code>STRAVA_CLIENT_SECRET</code>, <code>TOKEN_KEY</code> (32 caractères aléatoires ou plus), <code>SUPABASE_URL</code>, <code>SUPABASE_SERVICE_ROLE_KEY</code> et éventuellement <code>STRIDE_M</code> (foulée en mètres, 0,65 par défaut).</li><li>Redéployer : l’import automatique a lieu chaque nuit à 3 h (UTC).</li></ol>${z.msg ? `<p class="muted" role="status">${esc(z.msg)}</p>` : ''}</section>`;
}
function viewSecu(){
  const ok = (b, t) => `<li class="${b ? 'ok' : 'ko'}">${b ? '✔' : '✖'} ${t}</li>`;
  return `<section class="panel"><h2>Sécurité</h2>
  ${KEY_DANGER ? '<div class="warnbox" style="border-color:var(--danger)"><b>DANGER : config.js contient une clé secrète (service_role).</b> Remplacez-la immédiatement par la clé publique « anon », puis régénérez la clé secrète dans Supabase.</div>' : ''}
  <h3>Contrôles automatiques</h3><ul class="chk">${ok(location.protocol === 'https:' || LOCAL_WANTED(), 'Connexion chiffrée (HTTPS)')}${ok(!KEY_DANGER, 'Aucune clé secrète dans config.js')}${ok(!!window.isSecureContext || LOCAL_WANTED(), 'Contexte sécurisé du navigateur')}${ok(!window.opener, 'Page non ouverte par un site tiers')}</ul>
  <h3>Déconnexion automatique des encadrants</h3><label class="fl2" style="max-width:340px">Après une inactivité de<select class="in" data-seck="idle">${[[15, '15 minutes'], [30, '30 minutes'], [60, '1 heure'], [120, '2 heures'], [0, 'jamais (déconseillé)']].map(([v, l]) => `<option value="${v}" ${idleMin() === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <h3>Protections en place</h3><ul><li>Politique de sécurité du contenu stricte (aucun script externe ni en ligne), pas de référent</li><li>Base de données : sécurité par ligne (RLS) sur toutes les tables, fonctions vérifiant le rôle</li><li>Codes élèves à 6 chiffres, blocage après 5 erreurs en 15 min et frein global en cas d’attaque</li><li>Sessions élèves limitées à 30 jours, révocables ; journal d’audit des comptes et suppressions</li><li>Mots de passe des accès utilisateurs chiffrés (bcrypt) dans la base, jamais stockés en clair ; aucune clé secrète dans le site</li></ul>
  <h3>À faire par l’administrateur</h3><ul><li>Supabase : région Union européenne, MFA sur le compte, mots de passe d’au moins 12 caractères, inscriptions publiques désactivées</li><li>GitHub : double authentification sur le compte, dépôt des scripts SQL en privé</li><li>Signer l’accord de traitement des données (DPA) de Supabase</li><li>Voir SECURITE.md pour la liste complète</li></ul></section>`;
}

/* ---- Documents RGPD ---- */
function registreDocx(){
  const r = RG, B = [{t: 'title', text: 'Registre des traitements – Kit École'}, {t: 'meta', text: (state.prog && state.prog.etab) || 'Établissement'}];
  const rows = [['Responsable', r.responsable || 'Chef d’établissement / directeur d’école'], ['Délégué à la protection des données', r.dpo || 'DPO académique'], ['Finalité', r.finalite], ['Base légale', 'Mission d’intérêt public (art. 6-1-e RGPD)'], ['Personnes concernées', 'Élèves, encadrants'], ['Données', 'Prénom + initiale ou pseudonyme, groupe, dossard, pas ou mètres, médailles, avatar, identifiant d’accès ; e-mail et rôle des encadrants ; réponses anonymes aux questionnaires santé'], ['Destinataires', 'Encadrants habilités de l’établissement'], ['Sous-traitants', 'Supabase (base de données, UE), GitHub (hébergement du site, aucune donnée personnelle)'], ['Durée de conservation', r.duree + ' ; sessions 30 jours max ; journal d’audit 1 an'], ['Sécurité', 'HTTPS, CSP stricte, RLS, codes à 6 chiffres et mots de passe chiffrés (bcrypt) avec blocage, sauvegardes, journal d’audit'], ['Droits', 'Accès, rectification, effacement, limitation, opposition auprès du responsable ; réclamation CNIL']];
  B.push({t: 'table', header: true, widths: [.3, .7], rows: [['Rubrique', 'Contenu'], ...rows]});
  return DOCX.build(B, {title: 'Registre des traitements', footer: 'CC2S Kit École · RGPD'});
}
function noteDocx(){
  const r = RG, B = [{t: 'title', text: 'Information aux familles'}, {t: 'meta', text: (state.prog && state.prog.etab) || ''},
    {t: 'p', runs: [{text: 'Votre enfant participe au projet « Kit École » : défis d’activité physique, projets santé et activités en classe. L’école utilise pour cela une application en ligne.'}]},
    {t: 'h2', text: 'Données utilisées'}, {t: 'p', runs: [{text: 'Prénom et initiale du nom (ou pseudonyme), équipe, nombre de pas saisis, médailles et avatar. Aucune donnée de santé, aucune photo, aucune géolocalisation.'}]},
    {t: 'h2', text: 'Pourquoi'}, {t: 'p', runs: [{text: r.finalite + '. Base légale : mission d’intérêt public de l’enseignement.'}]},
    {t: 'h2', text: 'Combien de temps'}, {t: 'p', runs: [{text: 'Les données sont conservées ' + r.duree + ', puis supprimées.'}]},
    {t: 'h2', text: 'Vos droits'}, {t: 'p', runs: [{text: 'Accès, rectification, effacement : contactez ' + (r.contact || 'l’établissement') + (r.dpo ? ' ou le délégué à la protection des données (' + r.dpo + ')' : '') + '. Vous pouvez aussi saisir la CNIL (www.cnil.fr).'}]}];
  return DOCX.build(B, {title: 'Information aux familles', footer: 'CC2S Kit École · RGPD'});
}
function playerExport(pid){
  const p = pById(pid); if (!p) return null;
  const steps = Object.assign({}, (state.steps || {})[pid] || {});
  return {exporte_le: new Date().toISOString(), application: 'Kit École', eleve: p, equipes: state.teams.filter(t => (p.teamIds || []).includes(t.id)).map(t => t.name), pas: steps, profil: (state.profiles || {})[pid] || prof(pid) || null, srav: state.prog && state.prog.srav ? state.prog.srav[pid] || null : null};
}

/* ---- Événements ---- */
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.iak){ ui.ia[t.dataset.iak] = t.value; if (t.dataset.iak === 'kind') ui.ia.out = null; if (t.tagName === 'SELECT') render(); return; }
  if (t.dataset.rgk){ if (t.dataset.rgk === 'keep') ui.rgpd.keep = t.checked; else ui.rgpd.pid = t.value; render(); return; }
  if (t.dataset.seck === 'idle'){ try { localStorage.setItem(IDLE_KEY, t.value); } catch(e2){} render(); }
});
document.addEventListener('input', e => { const t = e.target; if (t && t.dataset && t.dataset.iak && t.tagName === 'INPUT') ui.ia[t.dataset.iak] = t.value; });
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  switch (t.dataset.act){
    case 'ia-gen': { const z = ui.ia; if (z.busy) break; z.busy = true; z.err = ''; render();
      try { z.out = await fnCall('ia', {kind: z.kind, niveau: z.niveau, theme: z.theme, consigne: z.consigne, n: z.kind === 'quiz' || z.kind === 'defi' ? 6 : 4}, true); } catch(err){ z.err = errTxt(err); }
      z.busy = false; render(); break; }
    case 'ia-copy': try { await navigator.clipboard.writeText(iaText()); ui.ia.err = 'Copié.'; } catch(err){ ui.ia.err = 'Copie impossible.'; } render(); break;
    case 'ia-word': ui.ia.err = await downloadBlob(fileSlug(IA_KINDS[ui.ia.kind] + '-' + ui.ia.niveau) + '.docx', iaDocx()); render(); break;
    case 'go-confid': go('confid'); break;
    case 'rg-export': { const d = playerExport(ui.rgpd.pid); if (d) ui.rgpd.msg = await downloadBlob('donnees-' + fileSlug(d.eleve.name) + '.json', new Blob([JSON.stringify(d, null, 2)], {type: 'application/json'})); render(); break; }
    case 'rg-min': if (!canWrite) break; state.players.forEach(p => { if (looksFullName(p.name)){ const w = p.name.trim().split(/\s+/); p.name = w[0] + ' ' + w.slice(1).map(x => x[0].toUpperCase() + '.').join(''); } }); touch(); ui.rgpd.msg = 'Noms raccourcis.'; render(); break;
    case 'rg-registre': ui.rgpd.msg = await downloadBlob('registre-des-traitements.docx', registreDocx()); render(); break;
    case 'rg-note': ui.rgpd.msg = await downloadBlob('information-familles.docx', noteDocx()); render(); break;
    case 'rg-purge': {
      if (armed !== 'rg-purge'){ arm('rg-purge'); render(); break; } armed = null;
      if (!(role === 'admin' || isLocal)){ ui.rgpd.msg = 'Réservé à l’administrateur.'; render(); break; }
      const keep = ui.rgpd.keep;
      try { await putVersion(newVersion('Avant purge annuelle')); } catch(err){}
      if (storage === 'db' && sb){ const r = await sb.rpc('purge_school_year', {p_keep_players: keep}); if (r.error){ ui.rgpd.msg = 'Purge impossible : ' + r.error.message; render(); break; } }
      state.steps = {}; if (state.profiles) state.profiles = {}; if (state.prog) state.prog.srav = {};
      if (!keep){ state.players = []; state.teams = []; state.pins = {}; }
      touch(); ui.rgpd.msg = 'Purge effectuée.'; render(); break; }
    case 'st-on': { if (!($('#st-ok') || {}).checked){ ui.tiers.msg = 'Coche d’abord la case d’accord des parents.'; render(); break; }
      try { const d = await fnCall('strava-connect', {token: student.token}); if (/^https:\/\/www\.strava\.com\//.test(d.url)) location.href = d.url; } catch(err){ ui.tiers.msg = errTxt(err); render(); } break; }
    case 'st-off': try { await fnCall('strava-disconnect', {token: student.token}); ui.stuConn = null; ui.tiers.msg = 'Strava est déconnecté.'; } catch(err){ ui.tiers.msg = errTxt(err); } render(); break;
    case 'st-sync': ui.tiers.busy = true; render(); try { const d = await fnCall('strava-sync', {}, true); ui.tiers.msg = `${d.ok} élève(s) importé(s), ${d.jours} journée(s) mises à jour${d.err ? ', ' + d.err + ' erreur(s)' : ''}.`; ui.tiers.rows = null; } catch(err){ ui.tiers.msg = errTxt(err); } ui.tiers.busy = false; render(); break;
    case 'pwa-install': if (deferredInstall){ deferredInstall.prompt(); deferredInstall = null; render(); } break;
  }
});

/* ---- Déconnexion automatique des encadrants ---- */
setInterval(() => { const m = idleMin(); if (m && mode === 'staff' && sb && !playing && Date.now() - lastAct > m * 60000){ lastAct = Date.now(); sb.auth.signOut().finally(() => location.reload()); } }, 30000);

/* ---- Version smartphone (application installable) ---- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; render(); });
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
const STANDALONE = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
function installCard(){
  if (STANDALONE() || !ONLINE()) return '';
  if (deferredInstall) return `<section class="panel instcard"><h2>📱 Installer l’application</h2><p class="muted">Ajoutez « Kit École » à l’écran d’accueil du téléphone ou de la tablette : elle s’ouvre alors en plein écran, comme une application.</p><button class="btn gold" data-act="pwa-install">Installer</button></section>`;
  if (IS_IOS) return `<section class="panel instcard"><h2>📱 Installer sur iPhone ou iPad</h2><p class="muted">Dans Safari, touchez le bouton Partager <b>⬆︎</b> puis « Sur l’écran d’accueil ».</p></section>`;
  return '';
}
viewLauncher = (f => () => f() + installCard())(viewLauncher);
viewStaffProfile = (f => () => f() + installCard())(viewStaffProfile);
if ('serviceWorker' in navigator && ONLINE()) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));



/* =====================================================================
   CC2S Kit École : structure, rôles, clients/environnements, design
   ===================================================================== */
const KIT = {nom: 'CC2S Kit École', version: '1.0', date: '2026-12-05'};
const KIT_CLIENT = CFG.client || 'demo', KIT_ENV = CFG.env || 'prod';
/* ---- Navigation en 5 parties ---- */
SECTIONS.splice(0, SECTIONS.length,
  {id: 'home', label: 'Accueil', short: 'Accueil', pages: [['accueil', 'Accueil']]},
  {id: 'ap', label: 'Activités physiques', short: 'Activités', pages: [['k-apqf', 'Fiches APQ'], ['apq', 'Générateur de séances APQ', null, 'Générateur APQ'], ['k-recre', 'Récréations actives'], ['k-jeux', 'Jeux traditionnels sportifs'], ['apq-videos', 'Vidéos minutes actives']]},
  {id: 'eps', label: 'Accompagnement EPS', short: 'EPS', pages: [['seances', 'Générateur de séances'], ['k-biblio', 'Séances prêtes'], ['cycles', 'Projets pédagogiques', null, 'Cycles EPS'], ['k-projet', 'Projet pédagogique', 'cycles'], ['srav', 'Savoir rouler à vélo', 'cycles']]},
  {id: 'inter', label: 'Fiches interdisciplinaires', short: 'Interdisc.', pages: [['routines', 'Routines'], ['k-kits', 'Défis sportifs + apprentissages', null, 'Kits défis'], ['apq-maths', 'Défis maths', 'k-kits'], ['apq-ang', 'Défis anglais', 'k-kits'], ['i-fr', 'Bibliothèque de fiches', null, 'Français'], ['i-mat', 'Maternelle', 'i-fr'], ['i-maths', 'Mathématiques', 'i-fr'], ['i-hist', 'Histoire', 'i-fr'], ['i-geo', 'Géographie', 'i-fr'], ['i-ang', 'Anglais', 'i-fr'], ['i-svt', 'SVT', 'i-fr'], ['i-pc', 'Physique-chimie', 'i-fr'], ['i-tech', 'Technologie', 'i-fr'], ['i-emc', 'EMC', 'i-fr'], ['i-arts', 'Arts plastiques', 'i-fr'], ['i-mus', 'Éducation musicale', 'i-fr']]},
  {id: 'challenge', label: 'Challenge compteur de pas', short: 'Challenge', pages: [['pas', 'Saisie des pas', null, 'Saisie'], ['k-feuilles', 'Feuilles à lecture automatique', 'pas'], ['classement', 'Résultats', null, 'Classements'], ['podium', 'Podium et vidéo', 'classement'], ['historique', 'Historique', 'classement'], ['medailles', 'Médailles', 'classement'], ['u-players', 'Gestion', null, 'Élèves'], ['u-teams', 'Groupes', 'u-players'], ['u-compose', 'Composer les groupes', 'u-players'], ['p-challenges', 'Challenges', 'u-players'], ['comptes', 'Comptes et codes', 'u-players'], ['k-acces', 'Accès utilisateurs', 'u-players']]},
  {id: 'sante', label: 'Santé', short: 'Santé', pages: [['sante', 'Quiz et questionnaires', null, 'Quiz'], ['k-sensib', 'Kits de sensibilisation'], ['k-tests', 'Tests et statistiques', null, 'Questionnaires'], ['k-stats', 'Statistiques', 'k-tests']]},
  {id: 'admin', label: 'Administration', short: 'Admin.', pages: [['params', 'Réglages'], ['k-design', 'Design et logo'], ['programmes', 'Programmes scolaires'], ['sauv', 'Sauvegardes'], ['r-boutons', 'Boutons d’accès rapide'], ['rgpd', 'Données personnelles (RGPD)'], ['securite', 'Sécurité'], ['confid', 'Confidentialité'], ['k-dev', 'Développeur']]}
);
ALL_PAGES.splice(0, ALL_PAGES.length, ...SECTIONS.flatMap(sc => sc.pages.map(p => p[0])), 'moi', 'profil');
const KIT_SHARED = ['k-apqf', 'k-recre', 'k-jeux', 'k-biblio', 'k-projet', 'k-kits', 'i-mat', 'k-sensib', 'k-tests', 'k-stats'];
ALLOW.referent.push(...KIT_SHARED, 'k-feuilles', 'k-acces');
ALLOW.lecteur.push(...KIT_SHARED);
Object.assign(IC, {
  ap: '<circle cx="14" cy="4.5" r="2"/><path d="M9 21l3-6 3 2v4M7 12l3-4 4 1 3 3M12 15l-2-4"/>',
  eps: IC.seances, inter: IC.inter, sante: IC.sante, challenge: IC.challenge
});
Object.assign(SEC_COL, {ap: '#FFB020', eps: '#FF8A5B', inter: '#2CC4A0', challenge: '#6F93FF', sante: '#FF6F91'});
const MODULES = {ap: 'Activités physiques', eps: 'Accompagnement EPS', inter: 'Fiches interdisciplinaires', challenge: 'Challenge compteur de pas', sante: 'Santé'};
const modOn = id => !(state.prog && state.prog.modules && state.prog.modules[id] === false);

/* ---- Rôles : développeur, gestionnaire école, professeur, utilisateur ---- */
Object.assign(ROLE_LBL, {dev: 'Développeur', admin: 'Gestionnaire école', prof: 'Professeur', referent: 'Professeur référent', lecteur: 'Lecteur', eleve: 'Utilisateur'});
const ADMIN_ONLY = ['params', 'k-design', 'programmes', 'sauv', 'rgpd', 'securite'];
const isDev = () => realRole === 'dev';
const isGest = () => realRole === 'dev' || realRole === 'admin';
tabsFor = (f => () => {
  let t = f();
  if (studentMode()){
    t = t.filter(x => x[0] !== 'sante');
    if (student && student.kind === 'parent') t = t.filter(x => ['moi', 'confid'].includes(x[0]));
    return t;
  }
  if (!isDev()) t = t.filter(x => x[0] !== 'k-dev');
  if (realRole === 'prof') t = t.filter(x => !ADMIN_ONLY.includes(x[0]));
  if (!isDev()) t = t.filter(x => { const sc = SECTIONS.find(s => s.pages.some(p => p[0] === x[0])); return !sc || !MODULES[sc.id] || modOn(sc.id); });
  return t;
})(tabsFor);

/* ---- Accueil : boutons d'accès rapide + les 5 parties + tableau de bord ---- */
viewLauncher = (f => () => {
  if (studentMode()) return f();
  const tabs = new Set(tabsFor().map(t => t[0]));
  const tiles = SECTIONS.filter(sc => MODULES[sc.id]).map(sc => { const pg = sc.pages.find(p => tabs.has(p[0])); if (!pg) return '';
    const sub = sc.pages.filter(p => !p[2] && tabs.has(p[0])).map(p => p[1]).slice(0, 4).join(' · ');
    return launchTile(`data-act="sec" data-sec="${sc.id}"`, sc.label, sub, IC[sc.id], SEC_COL[sc.id]); }).join('');
  return quickBar() + `<h2 class="homeh">Le kit</h2><div class="lgrid kitgrid">${tiles}</div>` + (tabs.has('pas') ? `<h2 class="homeh">Tableau de bord du challenge</h2>` + homeStaff() : '');
})(viewLauncher);

/* ---- Design et logo de l'école ---- */
const DESIGNS = {
  cc2s: {nom: 'CC2S (bleu et or)', accent: '#1E4FD8', gold: '#F5B700', side: '#0F2231', bg: '#EEF3F6'},
  ocean: {nom: 'Océan', accent: '#0E7C9A', gold: '#FFC23C', side: '#0B2B36', bg: '#EAF4F6'},
  foret: {nom: 'Forêt', accent: '#2E8B4E', gold: '#F2B33D', side: '#11281A', bg: '#EEF4EE'},
  soleil: {nom: 'Soleil', accent: '#D9480F', gold: '#FAB005', side: '#3A1B0B', bg: '#FFF4E8'},
  framboise: {nom: 'Framboise', accent: '#C2255C', gold: '#F59F00', side: '#2B0E1C', bg: '#FBEFF4'},
  ardoise: {nom: 'Ardoise', accent: '#495057', gold: '#E8B931', side: '#1F2326', bg: '#F1F3F5'}
};
ui.dz = {msg: ''};
const design = () => Object.assign({theme: 'cc2s', nom: '', sous: '', logo: ''}, (state.prog && state.prog.design) || {});
let _lastDesign = '';
function applyDesign(){
  const d = design(), D = DESIGNS[d.theme] || DESIGNS.cc2s, key = JSON.stringify([d.theme, d.nom, d.sous, d.logo.length]);
  if (key === _lastDesign) return; _lastDesign = key;
  const r = document.documentElement.style;
  r.setProperty('--accent', D.accent); r.setProperty('--gold', D.gold); r.setProperty('--side', D.side); r.setProperty('--bg', D.bg); r.setProperty('--c-cur', D.accent);
  const nom = d.nom || KIT.nom, sous = d.sous || 'Activité physique, santé et apprentissages';
  const logo = d.logo ? `<img class="schlogo" src="${esc(d.logo)}" alt="Logo de l’école">` : '';
  const b = document.querySelector('.brand'); if (b) b.innerHTML = `${logo}<span class="bib" aria-hidden="true"><i></i><i></i><i></i><i></i>${esc(nom)}</span><span class="brand-sub">${esc(sous)}</span>`;
  bibLogo = `${logo ? `<span class="klogo">${logo}</span>` : ''}<span class="bib" aria-hidden="true"><i></i><i></i><i></i><i></i>${esc(nom)}</span><span class="bibsub">${esc(sous)}</span>`;
  document.title = nom + (KIT_ENV !== 'prod' ? ' [' + KIT_ENV.toUpperCase() + ']' : '');
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', D.accent);
}
render = (f => () => { try { applyDesign(); } catch(e){} f(); envBadge(); })(render);
function envBadge(){
  const ub = $('#userbar'); if (!ub || KIT_ENV === 'prod' || ub.querySelector('.envchip')) return;
  ub.insertAdjacentHTML('afterbegin', `<span class="rolechip envchip env-${esc(KIT_ENV)}" title="Environnement ${esc(KIT_ENV)} · client ${esc(KIT_CLIENT)}">${esc(KIT_ENV.toUpperCase())}</span>`);
}
function viewDesign(){
  const d = design(), w = canWrite && isGest();
  return `<section class="panel"><h2>Design et logo de l’école</h2><p class="muted" style="margin:0 0 12px">Ces réglages s’appliquent à tous les utilisateurs de l’école : couleurs, nom affiché et logo.</p>
  <div class="fgrid" style="max-width:760px"><label class="fl2">Nom affiché<input class="in" data-dzk="nom" maxlength="50" value="${esc(d.nom)}" placeholder="${esc(KIT.nom)}" ${w ? '' : 'disabled'}></label>
  <label class="fl2">Sous-titre<input class="in" data-dzk="sous" maxlength="70" value="${esc(d.sous)}" placeholder="ex. École Jean-Jaurès · Pointe-à-Pitre" ${w ? '' : 'disabled'}></label></div>
  <h3>Couleurs</h3><div class="dzgrid">${Object.entries(DESIGNS).map(([k, D]) => `<button class="dzcard" data-act="dz-theme" data-v="${k}" aria-pressed="${d.theme === k}" ${w ? '' : 'disabled'}><span class="dzsw"><i style="background:${D.side}"></i><i style="background:${D.accent}"></i><i style="background:${D.gold}"></i><i style="background:${D.bg}"></i></span>${esc(D.nom)}</button>`).join('')}</div>
  <h3>Logo</h3><div class="row">${d.logo ? `<img class="dzlogo" src="${esc(d.logo)}" alt="Logo actuel">` : '<span class="muted">Aucun logo.</span>'}
  ${w ? `<label class="btn ghost">Choisir une image<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-dzk="logo" hidden></label>${d.logo ? '<button class="btn ghost" data-act="dz-nologo">Retirer le logo</button>' : ''}` : ''}</div>
  <p class="muted" style="font-size:12.5px">L’image est réduite automatiquement (256 pixels au plus) et enregistrée avec les données de l’école.</p>
  ${ui.dz.msg ? `<p class="muted" role="status">${esc(ui.dz.msg)}</p>` : ''}</section>`;
}
function setDesign(patch){ if (!(canWrite && isGest())) return; state.prog = state.prog || {}; state.prog.design = Object.assign(design(), patch); touch(); render(); }
async function logoFromFile(file){
  if (!file || file.size > 3e6){ ui.dz.msg = 'Image trop lourde (3 Mo au plus).'; render(); return; }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 256 / Math.max(img.naturalWidth || 256, img.naturalHeight || 256)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round((img.naturalWidth || 256) * k)); cv.height = Math.max(1, Math.round((img.naturalHeight || 256) * k));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    setDesign({logo: cv.toDataURL('image/png')}); ui.dz.msg = 'Logo enregistré.'; render();
  } catch(e){ ui.dz.msg = 'Image illisible.'; render(); } finally { URL.revokeObjectURL(url); }
}

/* ---- Espace développeur (compte cc2sdev) : clients, environnements, modules ---- */
function viewDev(){
  const K = window.KIT_CONFIG || {clients: {}}, mods = (state.prog && state.prog.modules) || {};
  const rows = Object.entries(K.clients || {}).map(([id, c]) => `<tr><td><b>${esc(id)}</b><br><small class="muted">${esc(c.nom || '')}</small></td><td>${Object.entries(c.env || {}).map(([e, v]) => `<a class="chip ${id === KIT_CLIENT && e === KIT_ENV ? 'on' : ''}" href="${esc(location.pathname.replace(/\/(test|recette)\/.*$/, '/').replace(/[^/]*$/, '') + (e === 'prod' ? '' : (e === 'dev' ? 'test' : e) + '/') + '?client=' + encodeURIComponent(id))}">${esc(e)}${v.supabaseUrl && !/VOTRE/.test(v.supabaseUrl) ? '' : ' · à configurer'}</a>`).join(' ')}</td></tr>`).join('');
  return `<section class="panel"><h2>Développeur · ${esc(KIT.nom)} ${esc(KIT.version)}</h2>
  <p>Client actuel : <b>${esc(KIT_CLIENT)}</b>${CFG.clientNom ? ' (' + esc(CFG.clientNom) + ')' : ''} · environnement : <b>${esc(KIT_ENV)}</b> · base : <code>${esc(isLocal ? 'mode local (navigateur)' : (CFG.supabaseUrl || '').replace(/^https:\/\//, ''))}</code></p>
  <h3>Clients et environnements (config.js)</h3><p class="muted" style="margin:0 0 8px">Chaque client a sa propre base Supabase par environnement (test, recette, prod). L’environnement dépend de l’adresse (…/test/, …/recette/ ou adresse principale) ; le client est choisi par le lien et retenu sur l’appareil.</p>
  ${rows ? `<table class="tbl"><tr><th>Client</th><th>Environnements</th></tr>${rows}</table>` : '<p class="muted">Aucun client déclaré dans config.js.</p>'}
  <h3>Modules ouverts pour ce client</h3><p class="muted" style="margin:0 0 8px">Un module fermé disparaît pour tous les comptes de l’école (le développeur le voit toujours).</p>
  <div class="row">${Object.entries(MODULES).map(([k, l]) => `<label class="chk2"><input type="checkbox" data-devmod="${k}" ${mods[k] === false ? '' : 'checked'} ${canWrite ? '' : 'disabled'}> ${esc(l)}</label>`).join('')}</div>
  <h3>Nouveau client</h3><ol class="muted"><li>Créer un projet Supabase (région UE), lancer <code>supabase.sql</code>, puis <code>scripts/creer-compte-developpeur.sql</code>.</li><li>Ajouter le client dans <code>site/config.js</code> (adresse du projet et clé publique, par environnement).</li><li>Pousser sur GitHub : le site est republié. Lien à donner à l’école : <code>${esc(location.origin + location.pathname)}?client=identifiant</code>.</li><li>Le gestionnaire de l’école crée son compte puis vous lui donnez le rôle « Gestionnaire école ».</li></ol></section>`;
}

/* ---- Vue d'aiguillage des nouvelles pages ---- */
const KIT_VIEWS = {'k-design': viewDesign, 'k-dev': viewDev};
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.dzk === 'logo'){ logoFromFile(t.files && t.files[0]); return; }
  if (t.dataset.dzk){ setDesign({[t.dataset.dzk]: t.value.trim().slice(0, 70)}); return; }
  if (t.dataset.devmod && canWrite && isDev()){ state.prog = state.prog || {}; state.prog.modules = Object.assign({}, state.prog.modules || {}, {[t.dataset.devmod]: t.checked}); touch(); render(); }
});
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.dataset.act === 'dz-theme') setDesign({theme: t.dataset.v});
  else if (t.dataset.act === 'dz-nologo') setDesign({logo: ''});
});

/* =====================================================================
   Kit École : fiches (récréations actives, jeux traditionnels, kits
   défis + apprentissages, maternelle, sensibilisation santé),
   séances prêtes, projet pédagogique
   ===================================================================== */
const CYC = {mat: 'Maternelle', c2: 'Cycle 2 (CP-CE2)', c3: 'Cycle 3 (CM1-6e)', c4: 'Cycle 4 (5e-3e)'};
const CYC_S = {mat: 'Mat.', c2: 'C2', c3: 'C3', c4: 'C4'};
const ESP = {cour: 'Cour', preau: 'Préau ou salle', classe: 'Classe', tous: 'Partout'};
const FI = (id, t, cyc, esp, n, dur, mat, but, dep, va, adulte, secu) => ({id, t, cyc, esp, n, dur, mat, but, dep, va, adulte, secu});
const RECRES = [
  FI('r-parcours', 'Parcours de motricité à la craie', ['mat', 'c2', 'c3'], 'cour', 'En autonomie, 2 à 10', 'Toute la récré', 'Craies, plots', 'Sauter, tourner, garder l’équilibre en suivant un parcours tracé au sol.', ['Tracer au sol un parcours fléché : lignes à suivre en équilibre, ronds à sauter pieds joints, zigzags, spirale.', 'Chaque case a un pictogramme : un pied, deux pieds, tourner, s’accroupir.', 'Les enfants passent chacun leur tour, puis inventent une case nouvelle à la craie.'], ['Chronométrer son passage', 'Parcours à faire en marche arrière', 'Parcours à deux en se tenant la main'], 'Tracer le parcours le lundi ; le faire évoluer chaque semaine avec un élève « architecte ».', ''),
  FI('r-marelles', 'Marelles géantes', ['mat', 'c2', 'c3'], 'cour', '2 à 6 par marelle', '10 à 20 min', 'Craies ou peinture au sol, palets (sacs lestés)', 'Sauter à cloche-pied, viser, compter.', ['Tracer une marelle classique (1 à 10), une marelle escargot et une marelle des tables (cases 2, 4, 6…).', 'Lancer le palet dans la case suivante, parcourir la marelle sans marcher sur les lignes ni dans la case du palet.', 'Celui qui rate passe son tour.'], ['Marelle des nombres en anglais', 'Marelle des tables de multiplication', 'Sauter en annonçant la case à voix haute'], 'Présenter les règles en classe ; afficher la règle illustrée près de la zone.', ''),
  FI('r-corde', 'Corde à sauter collective', ['c2', 'c3', 'c4'], 'cour', '3 à 8', '10 min et plus', 'Une grande corde (5 m), cordes individuelles', 'Sauter en rythme, coopérer.', ['Deux enfants tournent la grande corde, les autres entrent un par un en chantant une comptine.', 'On compte les sauts : celui qui accroche devient tourneur.', 'Ateliers individuels à côté : 20 sauts pieds joints, à cloche-pied, en courant.'], ['Entrer à deux', 'Comptine « Un, deux, trois, nous irons au bois »', 'Record de la classe affiché'], 'Apprendre à tourner la corde en classe ; désigner des « capitaines corde ».', 'Espace dégagé, pas de corde autour du cou.'),
  FI('r-elastique', 'Élastique', ['c2', 'c3'], 'cour', '3 à 5', '10 min et plus', 'Élastique de 3 m', 'Mémoriser un enchaînement de sauts, coordination.', ['Deux enfants tiennent l’élastique tendu autour des chevilles.', 'La sauteuse réalise l’enchaînement (dedans, dehors, sur, croisé) ; si elle réussit, l’élastique monte : genoux, cuisses, taille.', 'Une erreur : on change de rôle.'], ['Inventer un enchaînement et l’enseigner', 'Enchaînement en musique'], 'Montrer 2 ou 3 enchaînements de base ; les afficher en dessins.', ''),
  FI('r-passes', 'Passes à 10', ['c2', 'c3', 'c4'], 'cour', '2 équipes de 3 à 6', '10 min', 'Un ballon mousse, chasubles', 'Se démarquer, coopérer, faire des passes.', ['Deux équipes dans une zone délimitée.', 'L’équipe qui a le ballon doit réussir 10 passes sans le faire tomber ni se faire intercepter ; elle compte à voix haute.', '10 passes = 1 point ; le ballon change d’équipe.'], ['Interdiction de rendre la passe à celui qui vient de la donner', 'Passes à la main puis au pied'], 'Proposer des chasubles en libre-service ; un élève arbitre.', 'Ballon en mousse uniquement.'),
  FI('r-mur', 'Balle au mur', ['c2', 'c3', 'c4'], 'cour', '2 à 6', '10 min et plus', 'Balles de tennis ou balles rebondissantes, un mur sans fenêtre', 'Viser, rattraper, réagir vite.', ['Lancer la balle contre le mur et la rattraper après un rebond au sol.', 'Défis successifs : rattraper sans rebond, frapper dans les mains avant, tourner sur soi, rattraper d’une main.', 'Une erreur : on reprend au défi 1 et on laisse sa place.'], ['À deux en alternance', 'Défis numérotés à cocher sur une fiche'], 'Choisir un mur sans fenêtre ni passage ; tracer une ligne de lancer.', 'Mur éloigné des vitres et des portes.'),
  FI('r-chamboule', 'Chamboule-tout et quilles', ['mat', 'c2', 'c3'], 'cour', '2 à 6', '10 min', 'Boîtes ou bouteilles vides lestées, balles mousse', 'Viser, compter les points.', ['Monter une pyramide de 6 à 10 boîtes sur un banc ou au sol.', 'Lancer 3 balles depuis la ligne ; compter les boîtes tombées.', 'Remonter la pyramide pour le suivant.'], ['Boîtes numérotées : additionner les points', 'Distance de lancer selon l’âge'], 'Un élève « remonteur » à chaque tour.', ''),
  FI('r-golf', 'Mini-golf de cour', ['c2', 'c3', 'c4'], 'cour', '2 à 4 par parcours', '15 min', 'Balles mousse, crosses de hockey ou bâtons, cerceaux ou plots comme trous', 'Doser sa force, viser.', ['Installer 5 « trous » (cerceaux au sol) avec des obstacles (bancs, plots, cartons).', 'Compter les coups pour atteindre chaque cerceau ; noter sur une carte de score.', 'Le moins de coups gagne.'], ['Parcours inventé par les élèves', 'Jouer de la main faible'], 'Fournir des cartes de score et un crayon dans une caisse.', 'Crosse sous la hauteur des genoux.'),
  FI('r-orient', 'Course d’orientation dans la cour', ['c2', 'c3', 'c4'], 'cour', 'Par 2', '15 min', 'Plan de la cour, 10 balises (pinces ou lettres)', 'Lire un plan, se repérer, courir.', ['Afficher un plan simplifié de la cour avec 10 balises numérotées.', 'Par deux, retrouver les balises dans l’ordre et relever la lettre de chacune.', 'Les lettres forment un mot : montrer le mot à l’adulte.'], ['Ordre libre et chrono', 'Mot en anglais'], 'Préparer 3 parcours (couleurs) et changer le mot chaque semaine.', ''),
  FI('r-cerceaux', 'Défis cerceaux', ['mat', 'c2', 'c3'], 'cour', 'En autonomie', '10 min', 'Cerceaux', 'Coordination, rythme, persévérance.', ['Faire tourner le cerceau autour de la taille, du bras, de la cheville.', 'Faire rouler le cerceau et courir à côté sans le laisser tomber.', 'Sauter dans des cerceaux posés au sol selon un code couleur.'], ['Lancer et rattraper le cerceau en effet rétro', 'Record de tours affiché'], 'Caisse de cerceaux en libre-service ; défis illustrés.', ''),
  FI('r-cornhole', 'Sacs lestés (cornhole)', ['mat', 'c2', 'c3', 'c4'], 'cour', '2 équipes de 1 ou 2', '10 min', 'Sacs lestés, planches trouées ou cerceaux', 'Viser, doser, compter.', ['Lancer à tour de rôle 4 sacs vers la cible depuis la ligne.', 'Dans le trou ou le cerceau central : 3 points ; sur la planche ou dans le cerceau extérieur : 1 point.', 'Premier à 21 points.'], ['Lancer de la main faible', 'Calcul des points en multiplication'], 'Afficher la règle et le décompte des points.', ''),
  FI('r-danse', 'Zone danse', ['mat', 'c2', 'c3', 'c4'], 'preau', '4 à 15', '15 min', 'Enceinte, playlist validée', 'S’exprimer, mémoriser une chorégraphie.', ['Un « meneur » propose 4 mouvements sur 8 temps, le groupe imite.', 'On enchaîne les blocs pour construire une chorégraphie.', 'Le vendredi : petite démonstration volontaire.'], ['Danse miroir à deux', 'Freeze : on s’arrête quand la musique s’arrête'], 'Valider la playlist ; volume modéré.', ''),
  FI('r-calme', 'Zone calme active : équilibre et yoga', ['mat', 'c2', 'c3', 'c4'], 'preau', '2 à 10', '10 min', 'Tapis (facultatif), cartes de postures', 'Se recentrer, équilibre, respiration.', ['Tirer une carte de posture (arbre, flamant, chat, montagne) et la tenir 5 respirations.', 'Défis d’équilibre à deux : dos à dos, main dans la main.', 'Finir par 3 grandes respirations.'], ['Postures d’animaux pour la maternelle', 'Enchaînement de 4 postures'], 'Zone à l’ombre ou au calme ; cartes illustrées.', ''),
  FI('r-ligne', 'La ligne rouge', ['c2', 'c3'], 'cour', '6 à 20', '10 min', 'Craies ou plots', 'Courir, esquiver, réagir.', ['Un « gardien » au centre sur une ligne ; les autres sur un côté de la cour.', 'Au signal, tout le monde traverse ; le gardien touche le plus de joueurs possible sans quitter sa ligne.', 'Les joueurs touchés deviennent gardiens.'], ['Traverser à cloche-pied', 'Gardiens qui se tiennent la main'], 'Délimiter clairement ; un élève donne le signal.', 'Toucher l’épaule, sans pousser.'),
  FI('r-equilibre', 'Poutre et équilibre', ['mat', 'c2'], 'cour', 'En autonomie', '10 min', 'Bancs, lignes au sol, sacs lestés', 'Équilibre, confiance.', ['Marcher sur une ligne ou un banc bas en avant, en arrière, de côté.', 'Porter un sac lesté sur la tête.', 'Croiser un camarade sur le banc sans tomber.'], ['Yeux fermés sur une ligne au sol', 'S’accroupir au milieu'], 'Bancs bas uniquement.', 'Hauteur limitée, sol souple si possible.'),
  FI('r-jongle', 'Jonglerie et foulards', ['mat', 'c2', 'c3', 'c4'], 'tous', 'En autonomie', '10 min', 'Foulards, balles de jonglage', 'Coordination œil-main, concentration.', ['Lancer un foulard et le rattraper d’une main, puis de l’autre.', 'Deux foulards en alternance, puis trois.', 'Passer aux balles quand on réussit 10 échanges.'], ['Jongler à deux', 'Rattraper avec une partie du corps'], 'Montrer les 3 étapes ; caisse de foulards.', '')
];
const JEUX = [
  FI('j-epervier', 'L’épervier', ['c2', 'c3', 'c4'], 'cour', '10 à 30', '15 min', 'Plots pour délimiter', 'Courir, esquiver, coopérer.', ['Un épervier au centre, les autres alignés sur un côté.', 'Au cri « Épervier, sortez ! », tous traversent ; l’épervier touche des joueurs.', 'Les touchés se donnent la main avec l’épervier et forment un filet qui grandit. Le dernier libre gagne.'], ['Traverser en pas chassés', 'Plusieurs éperviers'], 'Annoncer le signal ; arbitrer les touches.', 'Toucher sans tirer ni pousser.'),
  FI('j-beret', 'Le béret', ['c2', 'c3', 'c4'], 'cour', '2 équipes de 5 à 10', '15 min', 'Un foulard, plots', 'Réagir vite, feinter, attraper.', ['Deux équipes face à face, chaque joueur a un numéro (les mêmes dans les deux équipes).', 'Le meneur appelle un numéro : les deux joueurs courent prendre le foulard au centre et le ramener dans leur camp sans se faire toucher.', 'Foulard rapporté : 1 point ; touché avec le foulard : 1 point pour l’autre équipe.'], ['Appeler un calcul (3 + 4) au lieu d’un numéro', 'Appeler deux numéros'], 'Tenir le score ; varier les appels.', ''),
  FI('j-prv', 'Poule, renard, vipère', ['c2', 'c3', 'c4'], 'cour', '3 équipes de 4 à 8', '15 min', 'Chasubles de 3 couleurs, plots', 'Attraper et fuir en même temps, stratégie.', ['Trois équipes, chacune avec son camp : les poules chassent les vipères, les vipères chassent les renards, les renards chassent les poules.', 'Un joueur touché va dans la prison de l’équipe qui l’a attrapé ; on peut délivrer ses coéquipiers en touchant leur main.', 'L’équipe qui a fait le plus de prisonniers gagne.'], ['Prison sans délivrance pour la maternelle', 'Changer les rôles à chaque manche'], 'Bien présenter le cycle qui chasse qui ; chasubles indispensables.', ''),
  FI('j-prisonnier', 'La balle au prisonnier', ['c2', 'c3', 'c4'], 'cour', '2 équipes de 6 à 12', '20 min', 'Ballon mousse, plots', 'Lancer, esquiver, rattraper.', ['Deux camps séparés par une ligne, une prison derrière chaque camp adverse.', 'On lance le ballon pour toucher un adversaire : touché sans rattraper = prisonnier.', 'Un prisonnier qui touche un adversaire depuis la prison est libéré.'], ['Balle à deux mains seulement', 'Deux ballons'], 'Ballon mousse ; pas de tir à la tête.', 'Tirs sous les épaules.'),
  FI('j-chat', 'Chat perché', ['mat', 'c2', 'c3'], 'cour', '6 à 25', '10 min', 'Bancs, plots ou cerceaux (refuges en hauteur)', 'Courir, esquiver.', ['Un chat poursuit les souris.', 'Une souris perchée (pieds au-dessus du sol) ne peut pas être touchée, mais seulement 5 secondes.', 'Souris touchée = nouveau chat.'], ['Chat glacé : les touchés s’immobilisent', 'Deux chats'], 'Refuges stables et bas.', ''),
  FI('j-soleil', '1, 2, 3, soleil', ['mat', 'c2', 'c3'], 'cour', '5 à 30', '10 min', 'Aucun', 'Contrôler son corps, s’arrêter net.', ['Le meneur tourne le dos et dit « 1, 2, 3, soleil ! », puis se retourne.', 'Les joueurs avancent et doivent être immobiles quand il se retourne ; celui qui bouge retourne au départ.', 'Le premier qui touche le mur prend la place du meneur.'], ['Avancer en sautillant ou à cloche-pied', 'Dire « 1, 2, 3, statue de… » (animal à mimer)'], 'Faire meneur un élève timide.', ''),
  FI('j-queue', 'La queue du renard', ['mat', 'c2', 'c3', 'c4'], 'cour', '8 à 30', '10 min', 'Foulards (un par joueur)', 'Attraper, protéger, esquiver.', ['Chaque joueur glisse un foulard dans sa ceinture (la queue).', 'Au signal, on essaie d’attraper le plus de queues possible en protégeant la sienne.', 'Sans queue, on continue à attraper.'], ['Par équipes', 'Zone qui rétrécit'], 'Foulard visible et accroché, pas noué.', 'Ne pas tenir sa queue avec la main.'),
  FI('j-demenageurs', 'Les déménageurs', ['mat', 'c2', 'c3'], 'cour', '2 à 4 équipes', '10 min', 'Beaucoup d’objets (balles, sacs, foulards), cerceaux', 'Courir vite, coopérer, compter.', ['Les objets sont au centre ; chaque équipe a sa maison (cerceau).', 'Au signal, on rapporte un objet à la fois dans sa maison.', 'Au coup de sifflet, on compte : l’équipe la plus riche gagne. Variante : on peut aller voler chez les autres.'], ['Objets qui valent des points différents', 'Trier par couleur'], 'Un objet par trajet, pas de lancer.', ''),
  FI('j-loup', 'Le loup glacé', ['mat', 'c2', 'c3'], 'cour', '8 à 30', '10 min', 'Chasubles pour les loups', 'Courir, délivrer, coopérer.', ['Un ou plusieurs loups ; les touchés sont glacés (bras écartés).', 'Un joueur libre délivre un glacé en passant sous son bras.', 'Les loups gagnent si tout le monde est glacé.'], ['Délivrer en tapant dans la main', 'Un loup pour 6 joueurs'], 'Changer les loups toutes les 2 minutes.', ''),
  FI('j-drapeau', 'La capture du drapeau', ['c3', 'c4'], 'cour', '2 équipes de 6 à 15', '20 min', 'Deux foulards, plots, chasubles', 'Stratégie, vitesse, coopération.', ['Chaque équipe garde son drapeau au fond de son camp.', 'Il faut aller prendre le drapeau adverse et le ramener ; un joueur touché dans le camp adverse va en prison.', 'Les prisonniers sont libérés par un coéquipier qui les touche.'], ['Plusieurs drapeaux', 'Zone de protection interdite aux défenseurs'], 'Prévoir une zone neutre ; arbitre au centre.', ''),
  FI('j-theque', 'La thèque', ['c2', 'c3', 'c4'], 'cour', '2 équipes de 6 à 10', '25 min', 'Raquette ou batte en mousse, balle, 4 plots (bases)', 'Frapper, courir, lancer, coopérer.', ['Les batteurs frappent la balle puis courent autour des bases.', 'Les défenseurs récupèrent la balle et la ramènent au plot du lanceur : le coureur entre deux bases est éliminé.', 'Un tour complet = 1 point. On change de rôle après 3 éliminés.'], ['Lancer à la main au lieu de frapper', 'Chaque joueur frappe une fois par manche'], 'Expliquer les rôles ; batte en mousse.', 'Batte posée au sol, pas lancée.'),
  FI('j-crocodiles', 'La rivière aux crocodiles', ['mat', 'c2', 'c3'], 'cour', '8 à 25', '10 min', 'Craies ou cordes (rivière)', 'Sauter, esquiver, réagir.', ['Une rivière au milieu, gardée par les crocodiles.', 'Les joueurs traversent en sautant sur les « pierres » (cerceaux) ; un crocodile peut les toucher dans l’eau.', 'Touché : on devient crocodile.'], ['Rivière qui s’élargit', 'Traverser en portant un objet'], 'Cerceaux bien posés (pas de glissade).', ''),
  FI('j-facteur', 'Le facteur n’est pas passé', ['mat', 'c2'], 'cour', '8 à 25', '10 min', 'Un foulard', 'Courir, réagir, rythme.', ['Les joueurs assis en cercle chantent « Le facteur n’est pas passé… ».', 'Le facteur tourne et dépose discrètement la lettre derrière un joueur, puis court.', 'Le joueur doit le rattraper avant qu’il ne prenne sa place.'], ['Faire le tour en sautant', 'Deux facteurs'], 'Cercle assez grand.', ''),
  FI('j-corde', 'Tir à la corde', ['c3', 'c4'], 'cour', '2 équipes de 4 à 8', '10 min', 'Grosse corde, foulard au milieu, craie', 'Coopérer, force, coordination.', ['Deux équipes de part et d’autre d’une ligne, foulard au milieu de la corde.', 'Au signal, chaque équipe tire : la première qui fait passer le foulard dans son camp gagne.', 'Équilibrer les équipes et faire 3 manches.'], ['Tirer assis', 'Tir à 4 équipes (corde en croix)'], 'Gants si la corde est rugueuse ; ne pas enrouler la corde autour des mains.', 'Ne jamais lâcher brusquement.'),
  FI('j-assise', 'La balle assise', ['c2', 'c3', 'c4'], 'cour', '6 à 20', '15 min', 'Ballon mousse', 'Lancer, rattraper, esquiver.', ['Chacun pour soi : celui qui a le ballon ne court pas et tente de toucher un joueur.', 'Touché : on s’assoit. Si on rattrape une balle assis, on se relève.', 'Le dernier debout gagne.'], ['Interdiction de lancer au même joueur deux fois de suite', 'Passes autorisées entre assis'], 'Ballon mousse ; tirs sous les épaules.', ''),
  FI('j-sorciers', 'Les sorciers et les fées', ['mat', 'c2'], 'cour', '10 à 25', '10 min', 'Chasubles (2 couleurs)', 'Courir, coopérer, délivrer.', ['Les sorciers changent en pierre les enfants qu’ils touchent.', 'Les fées délivrent les pierres en les touchant avec leur baguette (foulard).', 'On change les rôles toutes les 2 minutes.'], ['Les pierres prennent une posture d’animal', 'Plus de sorciers'], 'Délimiter la zone.', '')
];
/* Kits : défis sportifs + apprentissages */
const KITS = [
  {id: 'k-relais', t: 'Relais-réponses', mat2: 'Mathématiques', gen: 'calc', cyc: ['c2', 'c3', 'c4'], esp: 'cour', mat: 'Plots, cartes-questions (à imprimer), ardoises', but: 'Calculer vite et juste, courir en relais.', dep: ['Équipes de 4 à 6 en file derrière une ligne ; à 15 m, un plot avec une pile de cartes-questions par équipe.', 'Le premier court, lit une carte, revient et écrit la réponse sur l’ardoise de l’équipe, puis tape la main du suivant.', 'Une bonne réponse = 1 point ; l’équipe qui a le plus de points au bout de 8 minutes gagne.'], va: ['Réponse donnée à voix haute à un arbitre', 'Cartes de niveaux différents (couleurs)']},
  {id: 'k-tables', t: 'La course des tables', mat2: 'Mathématiques', gen: 'tables', cyc: ['c2', 'c3'], esp: 'cour', mat: 'Cerceaux numérotés de 0 à 100 (ou cartes au sol)', but: 'Mémoriser les tables de multiplication en se déplaçant.', dep: ['Des cartes-résultats sont posées au sol, éparpillées.', 'L’adulte annonce « 6 × 7 » : les élèves courent poser un pied sur la bonne carte.', 'Le premier arrivé marque un point pour son équipe.'], va: ['Résultats en anglais', 'Divisions pour le cycle 3']},
  {id: 'k-chasse', t: 'La chasse aux nombres', mat2: 'Mathématiques', gen: 'nombres', cyc: ['mat', 'c2', 'c3'], esp: 'cour', mat: 'Cartes-nombres cachées dans la cour, fiche-réponse', but: 'Lire, ordonner et décomposer les nombres.', dep: ['Cacher 12 cartes-nombres dans la cour.', 'Par 2, trouver le nombre qui correspond à chaque devinette (« le double de 15 », « entre 40 et 50 et pair »).', 'Revenir vite noter les réponses ; vérification collective.'], va: ['Ranger les nombres trouvés du plus petit au plus grand', 'Nombres décimaux pour le cycle 3']},
  {id: 'k-fractions', t: 'Le relais des fractions', mat2: 'Mathématiques', gen: 'fractions', cyc: ['c3', 'c4'], esp: 'cour', mat: 'Cerceaux, balles (12 par équipe)', but: 'Représenter une fraction d’une quantité.', dep: ['Chaque équipe a 12 balles et 4 cerceaux.', 'L’adulte annonce « les 3/4 dans le cerceau rouge » : l’équipe court placer la bonne quantité.', 'Validation par l’arbitre, 1 point par bonne réponse.'], va: ['Fractions équivalentes', 'Pourcentages au cycle 4']},
  {id: 'k-syllabes', t: 'La course aux syllabes', mat2: 'Français', gen: 'syllabes', cyc: ['mat', 'c2'], esp: 'cour', mat: 'Cartes-syllabes, cerceaux', but: 'Segmenter les mots en syllabes, reconstituer des mots.', dep: ['Les cartes-syllabes sont dans un cerceau central.', 'Chaque équipe doit reconstituer les mots de sa liste en rapportant une syllabe à la fois.', 'Premier mot complet et lu à voix haute = 1 point.'], va: ['Mots du thème sport ou santé', 'Taper dans les mains chaque syllabe avant de courir']},
  {id: 'k-dictee', t: 'La dictée relais', mat2: 'Français', gen: 'phrases', cyc: ['c2', 'c3', 'c4'], esp: 'cour', mat: 'Phrases affichées loin de l’équipe, feuille et crayon', but: 'Mémoriser et orthographier une phrase.', dep: ['La phrase est affichée à 15 m.', 'Chaque élève court, mémorise quelques mots, revient les écrire et passe le relais.', 'Phrase complète et sans erreur = victoire.'], va: ['Phrase en anglais', 'Pénalité de temps par erreur']},
  {id: 'k-conjug', t: 'Le twister des conjugaisons', mat2: 'Français', gen: 'conjug', cyc: ['c2', 'c3'], esp: 'preau', mat: 'Tapis de cases (pronoms), cartes-verbes', but: 'Associer pronom et terminaison.', dep: ['Les cases au sol portent les pronoms (je, tu, il, nous, vous, ils).', 'L’adulte lit une forme conjuguée (« nous courons ») : l’élève pose main ou pied sur le bon pronom.', 'Celui qui tombe ou se trompe sort ; le dernier gagne.'], va: ['Temps différents selon le niveau', 'Jeu par équipes']},
  {id: 'k-bingo', t: 'Bingo bouge (anglais)', mat2: 'Anglais', gen: 'anglais', cyc: ['c2', 'c3', 'c4'], esp: 'classe', mat: 'Grilles de bingo avec des actions en anglais', but: 'Comprendre des consignes en anglais, bouger en classe.', dep: ['Chaque élève a une grille de 9 actions (jump, clap, turn around…).', 'L’adulte tire une action en anglais : tout le monde la fait, ceux qui l’ont la cochent.', 'Ligne complète : « Bingo ! » et on fait la ligne entière.'], va: ['Un élève devient le meneur', 'Nombres en anglais pour le nombre de répétitions']},
  {id: 'k-simon', t: 'Simon says', mat2: 'Anglais', gen: 'anglais', cyc: ['mat', 'c2', 'c3'], esp: 'tous', mat: 'Aucun', but: 'Vocabulaire du corps et des actions en anglais.', dep: ['Le meneur donne des consignes en anglais : on obéit seulement si elles commencent par « Simon says ».', '« Simon says touch your nose » : on touche son nez ; « Jump! » sans Simon : on ne bouge pas.', 'Celui qui se trompe aide le meneur.'], va: ['Consignes de plus en plus longues', 'Les élèves mènent à tour de rôle']},
  {id: 'k-geo', t: 'Orientation géographique', mat2: 'Géographie', gen: 'geo', cyc: ['c3', 'c4'], esp: 'cour', mat: 'Cartes de pays et de capitales, balises', but: 'Connaître pays, capitales et repères.', dep: ['Les balises portent des noms de pays ; les capitales sont sur une liste.', 'Par 2, trouver la balise du pays de chaque capitale et noter la lettre.', 'Les lettres forment le nom d’un pays mystère.'], va: ['Départements et chefs-lieux', 'Océans et continents au cycle 2']},
  {id: 'k-oie', t: 'Le jeu de l’oie géant de la santé', mat2: 'Santé / EMC', gen: 'sante', cyc: ['c2', 'c3', 'c4'], esp: 'cour', mat: 'Plateau tracé à la craie (30 cases), gros dé, cartes-questions santé', but: 'Réviser les bons gestes santé en bougeant.', dep: ['Les équipes avancent leur pion humain selon le dé.', 'Case question : bonne réponse = on reste ; mauvaise = on recule de 2.', 'Case défi : 10 sauts, 20 s de gainage, un tour de plateau en courant.'], va: ['Questions tirées des quiz santé de l’application', 'Cases « famille » à faire à la maison']},
  {id: 'k-memory', t: 'Le mémory sportif', mat2: 'Vocabulaire', gen: 'memory', cyc: ['mat', 'c2', 'c3'], esp: 'cour', mat: 'Paires de cartes face cachée à 15 m', but: 'Mémoriser, associer (mot-image, mot-traduction).', dep: ['Les cartes sont retournées face cachée au bout de la piste.', 'Chaque élève court retourner deux cartes : paire = il la rapporte ; sinon il les remet.', 'L’équipe qui rapporte le plus de paires gagne.'], va: ['Paires français-anglais', 'Paires calcul-résultat']}
];
const kRnd = s => { let x = s >>> 0 || 1; return () => (x = (x * 1664525 + 1013904223) >>> 0) / 4294967296; };
function kitCards(gen, cyc, n, seed){
  const R = kRnd(seed), ri = (a, b) => a + Math.floor(R() * (b - a + 1)), pick = a => a[Math.floor(R() * a.length)], out = [];
  for (let i = 0; i < n; i++){
    let q = '', r = '';
    if (gen === 'calc'){ if (cyc === 'c2'){ const a = ri(5, 49), b = ri(2, 29); if (R() < .5){ q = `${a} + ${b}`; r = a + b; } else { q = `${a + b} − ${b}`; r = a; } } else if (cyc === 'c3'){ const a = ri(3, 12), b = ri(3, 12); if (R() < .5){ q = `${a} × ${b}`; r = a * b; } else { const c = ri(120, 990), d = ri(15, 99); q = `${c} + ${d}`; r = c + d; } } else { const a = ri(-12, 12), b = ri(-9, 9); q = `${a} × (${b})`; r = a * b; } }
    else if (gen === 'tables'){ const a = ri(2, 9), b = ri(2, 10); q = `${a} × ${b}`; r = a * b; }
    else if (gen === 'nombres'){ if (cyc === 'mat'){ const a = ri(1, 10); q = `Montre ${a} doigts puis trouve la carte ${a}`; r = a; } else { const a = ri(11, 99); const k = pick(['double', 'moitie', 'suivant', 'dizaine']); if (k === 'double'){ q = `Le double de ${a}`; r = a * 2; } else if (k === 'moitie'){ q = `La moitié de ${a * 2}`; r = a; } else if (k === 'suivant'){ q = `Le nombre qui suit ${a}`; r = a + 1; } else { q = `Combien de dizaines dans ${a * 10}`; r = a; } } }
    else if (gen === 'fractions'){ const d = pick([2, 3, 4, 6]), nn = ri(1, d - 1); q = `Les ${nn}/${d} de 12`; r = 12 * nn / d; }
    else if (gen === 'syllabes'){ const w = pick(['ba-llon', 'cou-rir', 'sau-ter', 'vé-lo', 'pom-me', 'é-qui-pe', 'ma-ra-thon', 'pa-ra-chute', 'to-ma-te', 'ba-na-ne', 'ca-ra-bi-ne', 'jo-li']); q = w.replace(/-/g, ' · '); r = w.replace(/-/g, ''); }
    else if (gen === 'phrases'){ q = pick(cyc === 'c2' ? ['Le sportif boit de l’eau.', 'Nous courons dans la cour.', 'Le ballon roule vite.'] : ['Après l’effort, les coureurs boivent de l’eau fraîche.', 'Chaque matin, nous marchons jusqu’à l’école.', 'Les joueuses ont gagné le match grâce à leur entraide.']); r = '—'; }
    else if (gen === 'conjug'){ const v = pick([['courir', ['cours', 'cours', 'court', 'courons', 'courez', 'courent']], ['sauter', ['saute', 'sautes', 'saute', 'sautons', 'sautez', 'sautent']], ['finir', ['finis', 'finis', 'finit', 'finissons', 'finissez', 'finissent']], ['aller', ['vais', 'vas', 'va', 'allons', 'allez', 'vont']]]), k = ri(0, 5); q = `… ${v[1][k]} (${v[0]})`; r = ['je', 'tu', 'il / elle', 'nous', 'vous', 'ils / elles'][k]; }
    else if (gen === 'anglais'){ const a = pick([['Jump', 'saute'], ['Clap your hands', 'tape dans tes mains'], ['Turn around', 'tourne sur toi'], ['Touch your toes', 'touche tes orteils'], ['Hop on one foot', 'saute à cloche-pied'], ['Run on the spot', 'cours sur place'], ['Stretch your arms', 'étire tes bras'], ['Sit down', 'assieds-toi'], ['Stand up', 'lève-toi'], ['Touch your nose', 'touche ton nez']]); q = a[0]; r = a[1]; }
    else if (gen === 'geo'){ const a = pick([['Madrid', 'Espagne'], ['Rome', 'Italie'], ['Berlin', 'Allemagne'], ['Londres', 'Royaume-Uni'], ['Lisbonne', 'Portugal'], ['Bruxelles', 'Belgique'], ['Ottawa', 'Canada'], ['Dakar', 'Sénégal'], ['Tokyo', 'Japon'], ['Brasilia', 'Brésil'], ['Port-au-Prince', 'Haïti'], ['Athènes', 'Grèce']]); q = `Capitale : ${a[0]}`; r = a[1]; }
    else if (gen === 'sante'){ const a = pick([['Combien de temps faut-il bouger par jour ?', '1 heure au moins'], ['Que boire pendant l’effort ?', 'De l’eau'], ['Combien d’heures de sommeil à 9 ans ?', 'Environ 10 heures'], ['Combien de temps pour se laver les mains ?', '30 secondes'], ['Combien de fruits et légumes par jour ?', '5 au moins'], ['Que faire avant le coucher ?', 'Éteindre les écrans 1 h avant']]); q = a[0]; r = a[1]; }
    else { const a = pick([['dog', 'chien'], ['cat', 'chat'], ['ball', 'ballon'], ['run', 'courir'], ['apple', 'pomme'], ['water', 'eau'], ['sleep', 'dormir'], ['bike', 'vélo']]); q = a[0]; r = a[1]; }
    out.push({q, r: String(r)});
  }
  return out;
}

/* Maternelle : fiches par domaine, autour du sport et de la santé */
const MAT_DOM = {agir: 'Agir, s’exprimer, comprendre à travers l’activité physique', lang: 'Mobiliser le langage dans toutes ses dimensions', nombre: 'Acquérir les premiers outils mathématiques', monde: 'Explorer le monde (le corps, la santé)', arts: 'Agir à travers les activités artistiques'};
const MATF = [
  {id: 'm1', t: 'Le parcours des animaux', dom: 'agir', niv: ['PS', 'MS', 'GS'], but: 'Se déplacer de différentes façons.', dep: ['Installer 5 ateliers : ramper comme un serpent, sauter comme une grenouille, marcher comme un ours, galoper comme un cheval, s’envoler comme un oiseau.', 'Montrer chaque animal avec une image.', 'Les enfants passent dans les ateliers en musique.'], prol: 'Créer un imagier des déplacements.'},
  {id: 'm2', t: 'Mon corps en chanson', dom: 'monde', niv: ['PS', 'MS'], but: 'Nommer les parties du corps.', dep: ['Chanter « Jean Petit qui danse » en montrant chaque partie du corps.', 'Jeu du miroir : l’adulte touche une partie, les enfants imitent et nomment.', 'Coller les parties du corps sur un pantin.'], prol: 'Version en anglais : head, shoulders, knees and toes.'},
  {id: 'm3', t: 'Les gestes santé du matin', dom: 'monde', niv: ['PS', 'MS', 'GS'], but: 'Connaître les gestes d’hygiène.', dep: ['Remettre dans l’ordre les images : se lever, se laver, s’habiller, déjeuner, se brosser les dents.', 'Mimer chaque geste en musique.', 'Apprendre la comptine du lavage des mains (30 secondes).'], prol: 'Affiche de classe des gestes santé.'},
  {id: 'm4', t: 'Compter en sautant', dom: 'nombre', niv: ['MS', 'GS'], but: 'Associer quantité et nombre.', dep: ['Des cerceaux au sol portent des constellations de dé.', 'L’adulte montre une carte-nombre : l’enfant saute dans le cerceau qui a la même quantité.', 'Variante : faire autant de sauts que le nombre montré.'], prol: 'Jeu de l’oie en grand dans la cour.'},
  {id: 'm5', t: 'Le petit déjeuner des champions', dom: 'monde', niv: ['MS', 'GS'], but: 'Découvrir les familles d’aliments.', dep: ['Trier des images d’aliments en familles (fruits, produits laitiers, céréales, boissons).', 'Composer un petit déjeuner équilibré sur un set de table dessiné.', 'Goûter collectif d’un fruit de saison.'], prol: 'Lien avec les familles : photo du petit déjeuner.'},
  {id: 'm6', t: 'Les mots du sport', dom: 'lang', niv: ['MS', 'GS'], but: 'Enrichir son vocabulaire.', dep: ['Montrer des images de sports et de matériel (ballon, raquette, vélo, piscine).', 'Jeu de Kim : retrouver l’image cachée.', 'Raconter ce qu’on a fait en motricité avec les mots appris.'], prol: 'Dictée à l’adulte : le récit de la séance.'},
  {id: 'm7', t: 'Danser les émotions', dom: 'arts', niv: ['PS', 'MS', 'GS'], but: 'Exprimer des émotions avec son corps.', dep: ['Écouter 4 musiques (joyeuse, triste, colère, calme).', 'Danser librement selon l’émotion ressentie.', 'Montrer la carte-émotion correspondante.'], prol: 'Météo des émotions de la classe.'},
  {id: 'm8', t: 'Rouler, lancer, viser', dom: 'agir', niv: ['PS', 'MS', 'GS'], but: 'Lancer loin, lancer précis.', dep: ['Atelier 1 : faire rouler une balle entre deux plots.', 'Atelier 2 : lancer des sacs lestés dans des bacs.', 'Atelier 3 : lancer loin des balles légères au-dessus d’une corde.'], prol: 'Compter les réussites avec des jetons.'},
  {id: 'm9', t: 'Le sommeil des animaux', dom: 'monde', niv: ['MS', 'GS'], but: 'Comprendre l’importance du sommeil.', dep: ['Lire un album sur le sommeil.', 'Comparer : qui dort le jour, qui dort la nuit ?', 'Rituel calme : respirer comme un ours qui hiberne.'], prol: 'Fiche « mon rituel du coucher » à colorier.'},
  {id: 'm10', t: 'Formes et parcours', dom: 'nombre', niv: ['PS', 'MS', 'GS'], but: 'Reconnaître des formes, se repérer dans l’espace.', dep: ['Tracer au sol des ronds, carrés, triangles.', 'Au signal « carré ! », courir dans un carré.', 'Suivre un parcours codé (flèches, formes).'], prol: 'Reproduire le parcours sur une feuille.'},
  {id: 'm11', t: 'Rondes et jeux chantés', dom: 'agir', niv: ['PS', 'MS'], but: 'Coopérer, suivre un rythme.', dep: ['Ronde « Savez-vous planter les choux ».', 'Jeu « Le loup y es-tu ? ».', 'Inventer un geste pour chaque couplet.'], prol: 'Enregistrer la ronde pour les familles.'},
  {id: 'm12', t: 'Écrans : je joue autrement', dom: 'lang', niv: ['GS'], but: 'Parler de ses loisirs, découvrir d’autres jeux.', dep: ['Discussion : à quoi je joue à la maison ?', 'Classer des images d’activités : avec écran, sans écran.', 'Choisir un jeu sans écran à faire à la maison ce soir.'], prol: 'Défi famille : une soirée sans écran.'}
];

/* Kits de sensibilisation santé */
const SENSIB = {
  sommeil: {t: 'Le sommeil', quiz: 'sommeil', col: '#5C6BC0', msg: {mat: ['Je dors bien pour bien grandir.', 'Le soir, je fais des choses calmes.'], c2: ['À mon âge, il faut dormir environ 10 heures.', 'J’éteins les écrans une heure avant de dormir.'], c3: ['Le sommeil aide la mémoire : on retient mieux ce qu’on a appris.', 'Se coucher à heure régulière, même le week-end.'], c4: ['Les écrans le soir retardent l’endormissement (lumière bleue, excitation).', '8 à 10 heures de sommeil sont nécessaires à l’adolescence.']}, act: [['Le carnet du sommeil', 'Pendant une semaine, chaque élève note son heure de coucher et de lever ; on calcule la durée et on compare.'], ['Le rituel du coucher', 'En groupe, imaginer un rituel calme de 20 minutes (douche, lecture, respiration) et l’illustrer.'], ['Vrai ou faux', 'Débat mouvant : on se déplace d’un côté de la classe pour « vrai », de l’autre pour « faux ».']], defi: 'Pendant 5 soirs, éteindre les écrans 1 heure avant le coucher.'},
  ecrans: {t: 'Les écrans', quiz: 'ecrans', col: '#00897B', msg: {mat: ['Pas d’écran le matin, pas d’écran au repas.', 'Je joue, je dessine, je bouge.'], c2: ['Pas plus d’une heure d’écran par jour, accompagné d’un adulte.', 'Pas d’écran dans la chambre.'], c3: ['Le temps d’écran remplace souvent le sommeil et le sport.', 'Je fais des pauses et je bouge toutes les 30 minutes.'], c4: ['Les applications sont conçues pour retenir l’attention : je garde le contrôle.', 'Je protège mes données et je respecte les autres en ligne.']}, act: [['Mon temps d’écran', 'Chacun estime son temps d’écran quotidien, puis le mesure sur 3 jours ; comparaison anonyme en classe.'], ['Les 4 pas', 'Présenter la règle des « 4 pas » : pas d’écran le matin, pendant les repas, avant de dormir, dans la chambre.'], ['La liste des 50 activités', 'Construire ensemble une liste de 50 activités sans écran à afficher.']], defi: 'Une soirée par semaine sans écran pour toute la famille.'},
  alim: {t: 'L’alimentation', quiz: 'nutrition', col: '#F57C00', msg: {mat: ['Je goûte de nouveaux aliments.', 'Je mange des fruits et des légumes.'], c2: ['4 repas par jour : petit déjeuner, déjeuner, goûter, dîner.', 'Au moins 5 fruits et légumes par jour.'], c3: ['Limiter les produits trop sucrés, trop salés, trop gras.', 'Lire une étiquette : sucres, sel, ingrédients.'], c4: ['Le Nutri-Score aide à comparer les produits.', 'Les boissons sucrées apportent beaucoup de sucre caché.']}, act: [['Le petit déjeuner équilibré', 'Composer un petit déjeuner avec une boisson, un produit céréalier, un produit laitier et un fruit.'], ['Le sucre caché', 'Représenter en morceaux de sucre la quantité contenue dans des boissons courantes.'], ['Les familles d’aliments', 'Course-tri : rapporter des cartes-aliments dans le bon cerceau-famille.']], defi: 'Préparer un goûter maison avec un fruit.'},
  eau: {t: 'L’hydratation', quiz: 'nutrition', col: '#0288D1', msg: {mat: ['Je bois de l’eau quand j’ai soif.'], c2: ['L’eau est la seule boisson indispensable.', 'Je bois avant, pendant et après le sport.'], c3: ['Le corps est composé d’environ 60 % d’eau.', 'Une gourde à l’école, c’est pratique.'], c4: ['Les boissons énergisantes ne sont pas faites pour les jeunes.', 'Même légère, la déshydratation diminue l’attention.']}, act: [['Ma gourde', 'Décorer sa gourde et suivre sa consommation d’eau sur une journée.'], ['L’expérience de la plante', 'Comparer une plante arrosée et une plante non arrosée pendant une semaine.'], ['Le relais de l’eau', 'Relais par équipes : transporter de l’eau avec une éponge pour remplir un récipient.']], defi: 'Remplacer les boissons sucrées par de l’eau pendant une semaine.'},
  sed: {t: 'La sédentarité', quiz: 'activite', col: '#6D4C41', msg: {mat: ['Je bouge souvent dans la journée.'], c2: ['Rester assis longtemps n’est pas bon : je me lève et je bouge.', 'Je viens à l’école à pied quand c’est possible.'], c3: ['Toutes les heures, une pause active de quelques minutes.', 'Être sédentaire, ce n’est pas la même chose qu’être inactif.'], c4: ['Le temps assis s’additionne : école, transport, écrans.', 'Monter les escaliers, marcher, faire du vélo : c’est déjà bouger.']}, act: [['Combien de temps assis ?', 'Chaque élève estime ses heures assis sur une journée ; graphique de classe.'], ['Les pauses actives', 'Inventer une pause active de 2 minutes à faire en classe.'], ['Le trajet actif', 'Cartographier les trajets possibles à pied ou à vélo vers l’école.']], defi: 'Faire le trajet de l’école à pied, à vélo ou à trottinette 3 fois dans la semaine.'},
  ap: {t: 'L’activité physique', quiz: 'activite', col: '#43A047', msg: {mat: ['Je cours, je saute, je grimpe tous les jours.'], c2: ['Au moins 1 heure d’activité physique par jour.', 'Bouger rend de bonne humeur.'], c3: ['L’activité physique renforce le cœur, les os et les muscles.', 'Après l’effort, je m’étire et je bois.'], c4: ['60 minutes par jour d’activité modérée à intense.', 'Trouver une activité qui me plaît pour en faire longtemps.']}, act: [['Mon cœur bat', 'Prendre son pouls au repos, après 1 minute de course, après 2 minutes de repos.'], ['Le compteur de pas', 'Relier au challenge de l’application : objectif de pas de la classe.'], ['Les 3 intensités', 'Classer des activités en faible, modérée, intense.']], defi: 'Faire une activité physique en famille le week-end.'},
  hygiene: {t: 'L’hygiène', quiz: 'hygiene', col: '#8E24AA', msg: {mat: ['Je me lave les mains avant de manger et après les toilettes.'], c2: ['Je me brosse les dents matin et soir, 2 minutes.', 'Je tousse dans mon coude.'], c3: ['Les microbes se transmettent par les mains.', 'Après le sport, je me change et je me lave.'], c4: ['Hygiène et protection : soleil, sommeil, vaccins.', 'Je prends soin de mon corps sans me comparer aux autres.']}, act: [['L’expérience des paillettes', 'Mettre des paillettes sur les mains et observer comment elles se propagent : c’est pareil pour les microbes.'], ['Le lavage des mains', 'Apprendre les 6 étapes du lavage des mains en 30 secondes.'], ['Le brossage des dents', 'Utiliser un sablier de 2 minutes et une affiche des gestes.']], defi: 'Se brosser les dents 2 minutes matin et soir toute la semaine.'},
  emotions: {t: 'Les émotions et le bien-être', quiz: 'mental', col: '#E53935', msg: {mat: ['Je sais dire si je suis content, triste ou en colère.'], c2: ['Toutes les émotions sont normales ; je peux en parler.', 'Respirer calmement aide quand je suis en colère.'], c3: ['Je peux demander de l’aide à un adulte de confiance.', 'Le sport et le sommeil aident à se sentir bien.'], c4: ['Le harcèlement n’est jamais acceptable : je parle, j’aide, je signale.', 'Prendre soin de sa santé mentale, c’est normal.']}, act: [['La météo des émotions', 'Chaque matin, placer son étiquette sur la météo de la classe.'], ['La respiration du ballon', 'Inspirer en gonflant le ventre comme un ballon, expirer doucement ; 5 fois.'], ['Le message positif', 'Chaque élève écrit un message gentil anonyme pour un camarade tiré au sort.']], defi: 'Chaque soir, dire à quelqu’un de sa famille un moment agréable de la journée.'}
};

/* ---------- Vues ---------- */
ui.kf = {cyc: '', esp: '', sansmat: false, q: '', open: '', niv: '', kcyc: 'c3', seed: 1};
function ficheFilters(list){
  const z = ui.kf, chip = (k, v, l) => `<button class="chip ${z[k] === v ? 'on' : ''}" data-act="kf" data-k="${k}" data-v="${v}">${l}</button>`;
  return `<div class="kfilt"><span><b>Cycle</b>${chip('cyc', '', 'Tous')}${Object.keys(CYC).map(k => chip('cyc', k, CYC_S[k])).join('')}</span>
  <span><b>Lieu</b>${chip('esp', '', 'Tous')}${['cour', 'preau', 'classe'].map(k => chip('esp', k, ESP[k])).join('')}</span>
  <label class="chk2"><input type="checkbox" data-kfk="sansmat" ${z.sansmat ? 'checked' : ''}> Sans matériel ou presque</label>
  <input class="in" data-kfk="q" placeholder="Rechercher…" value="${esc(z.q)}" style="max-width:200px"></div>`;
}
function filtFiches(list){
  const z = ui.kf, q = norm(z.q || '');
  return list.filter(f => (!z.cyc || f.cyc.includes(z.cyc)) && (!z.esp || f.esp === z.esp || f.esp === 'tous') && (!z.sansmat || /^(aucun|craies)/i.test(f.mat)) && (!q || norm(f.t + ' ' + f.but).includes(q)));
}
function ficheCard(f, extra){
  const open = ui.kf.open === f.id;
  return `<article class="kcard ${open ? 'open' : ''}"><button class="khead" data-act="kf-open" data-id="${f.id}" aria-expanded="${open}"><strong>${esc(f.t)}</strong><span class="ktags">${f.cyc.map(c => `<span class="tag">${CYC_S[c]}</span>`).join('')}<span class="tag">${ESP[f.esp] || ''}</span></span><small class="muted">${esc(f.but)}</small></button>
  ${open ? `<div class="kbody"><p><b>Participants :</b> ${esc(f.n || 'classe')} · <b>Durée :</b> ${esc(f.dur || '')} · <b>Matériel :</b> ${esc(f.mat)}</p><p><b>Déroulement</b></p><ol>${f.dep.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
  ${f.va && f.va.length ? `<p><b>Variantes :</b> ${esc(f.va.join(' · '))}</p>` : ''}${f.adulte ? `<p><b>Rôle de l’adulte :</b> ${esc(f.adulte)}</p>` : ''}${f.secu ? `<p class="secu"><b>Sécurité :</b> ${esc(f.secu)}</p>` : ''}${extra || ''}
  <div class="row"><button class="btn sm" data-act="kf-word" data-id="${f.id}">Télécharger la fiche (Word)</button></div></div>` : ''}</article>`;
}
function ficheBlocks(f, B){
  B.push({t: 'h1', text: f.t}, {t: 'p', runs: [{text: 'Pour : ', b: true}, {text: f.cyc.map(c => CYC[c]).join(', ') + (f.esp ? ' · ' + (ESP[f.esp] || '') : '')}]}, {t: 'p', runs: [{text: 'Objectif : ', b: true}, {text: f.but}]});
  B.push({t: 'p', runs: [{text: 'Participants : ', b: true}, {text: f.n || 'la classe'}, {text: '   Durée : ', b: true}, {text: f.dur || ''}]}, {t: 'p', runs: [{text: 'Matériel : ', b: true}, {text: f.mat}]});
  B.push({t: 'h3', text: 'Déroulement'}, {t: 'list', items: f.dep});
  if (f.va && f.va.length) B.push({t: 'h3', text: 'Variantes'}, {t: 'list', items: f.va});
  if (f.adulte) B.push({t: 'p', runs: [{text: 'Rôle de l’adulte : ', b: true}, {text: f.adulte}]});
  if (f.secu) B.push({t: 'p', runs: [{text: 'Sécurité : ', b: true, color: 'C2362B'}, {text: f.secu}]});
}
const footer = () => [design().nom || KIT.nom, state.prog && state.prog.etab].filter(Boolean).join(' · ');
function fichesDocx(title, list, extra){
  const B = [{t: 'title', text: title}, {t: 'meta', text: footer()}];
  list.forEach((f, i) => { if (i) B.push({t: 'break'}); ficheBlocks(f, B); if (extra) extra(f, B); });
  return DOCX.build(B, {title, footer: footer()});
}
function viewFiches(title, intro, list){
  const L = filtFiches(list);
  return `<p class="muted" style="margin:0 0 12px;max-width:80ch">${intro}</p>${ficheFilters(list)}
  <div class="row" style="margin:8px 0 12px"><span class="muted">${L.length} fiche${L.length > 1 ? 's' : ''}</span><button class="btn ghost sm" data-act="kf-all" data-v="${esc(title)}" ${L.length ? '' : 'disabled'}>Télécharger les fiches affichées (Word)</button></div>
  <div class="klist">${L.map(f => ficheCard(f)).join('') || '<div class="empty"><strong>Aucune fiche</strong>Change les filtres.</div>'}</div>`;
}
const viewRecre = () => viewFiches('Récréations actives', 'Des zones et des jeux à proposer pendant la récréation, que les élèves pratiquent en autonomie. Chaque fiche précise le matériel, les règles et le rôle de l’adulte.', RECRES);
const viewJeux = () => viewFiches('Jeux traditionnels sportifs', 'Des jeux connus, faciles à animer avec une classe entière et peu de matériel.', JEUX);
function viewKits(){
  const z = ui.kf, L = KITS.filter(k => !z.cyc || k.cyc.includes(z.cyc));
  return `<p class="muted" style="margin:0 0 12px;max-width:80ch">Des séances qui font apprendre <b>et</b> bouger : par exemple une course relais où chaque équipe doit rapporter la bonne réponse. Les cartes-questions sont générées selon le cycle choisi.</p>
  <div class="row" style="margin-bottom:12px"><button class="btn ghost sm" data-act="tab" data-tab="apq-maths">Défis APQ maths (à projeter)</button><button class="btn ghost sm" data-act="tab" data-tab="apq-ang">Défis APQ anglais</button></div>
  <div class="kfilt"><span><b>Cycle</b>${['', 'mat', 'c2', 'c3', 'c4'].map(k => `<button class="chip ${z.cyc === k ? 'on' : ''}" data-act="kf" data-k="cyc" data-v="${k}">${k ? CYC_S[k] : 'Tous'}</button>`).join('')}</span></div>
  <div class="klist">${L.map(k => { const cy = z.cyc && k.cyc.includes(z.cyc) ? z.cyc : k.cyc[Math.min(1, k.cyc.length - 1)], cards = ui.kf.open === k.id ? kitCards(k.gen, cy, 8, z.seed) : [];
    const f = Object.assign({}, k, {n: 'Classe en équipes', dur: '15 à 25 min', but: k.mat2 + ' · ' + k.but, va: k.va});
    return ficheCard(f, cards.length ? `<p><b>Exemples de cartes (${CYC_S[cy]})</b> <button class="link" data-act="kf-seed">autres cartes</button></p><div class="kcards">${cards.map(c => `<span class="kq">${esc(c.q)}<small>${esc(c.r)}</small></span>`).join('')}</div>` : ''); }).join('')}</div>`;
}
function viewMat(){
  const z = ui.kf, L = MATF.filter(m => !z.niv || m.niv.includes(z.niv));
  return `<p class="muted" style="margin:0 0 12px;max-width:80ch">Fiches pour la maternelle (PS, MS, GS) en lien avec les domaines du programme, autour du sport et de la santé.</p>
  <div class="kfilt"><span><b>Niveau</b>${['', 'PS', 'MS', 'GS'].map(k => `<button class="chip ${z.niv === k ? 'on' : ''}" data-act="kf" data-k="niv" data-v="${k}">${k || 'Tous'}</button>`).join('')}</span></div>
  <div class="row" style="margin:8px 0 12px"><button class="btn ghost sm" data-act="kf-matall">Télécharger les fiches affichées (Word)</button></div>
  <div class="klist">${L.map(m => ficheCard({id: m.id, t: m.t, cyc: ['mat'], esp: 'tous', n: 'Classe ou groupe', dur: '20 à 30 min', mat: 'Selon la fiche', but: MAT_DOM[m.dom] + ' · ' + m.but, dep: m.dep, va: [m.prol]}, `<p class="muted">Niveaux : ${m.niv.join(', ')}</p>`)).join('')}</div>`;
}
function viewSensib(){
  const z = ui.kf, k = z.open && SENSIB[z.open] ? z.open : '';
  if (!k) return `<p class="muted" style="margin:0 0 12px;max-width:80ch">Des kits prêts à l’emploi pour sensibiliser les élèves : messages clés par cycle, activités en classe, défi à faire en famille et affiche à imprimer.</p>
    <div class="thgrid">${Object.entries(SENSIB).map(([id, S]) => `<button class="thcard" data-act="kf-open" data-id="${id}" style="--c:${S.col}"><strong>${esc(S.t)}</strong><small>${S.act.length} activités · affiche · défi famille</small></button>`).join('')}</div>`;
  const S = SENSIB[k];
  return `<button class="btn ghost sm" data-act="kf-open" data-id="">‹ Tous les kits</button>
  <section class="panel" style="margin-top:12px;border-top:6px solid ${S.col}"><h2>Kit : ${esc(S.t)}</h2>
  <h3>Messages clés</h3><div class="kmsg">${Object.entries(S.msg).map(([c, m]) => `<div><b>${CYC[c]}</b><ul>${m.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div>
  <h3>Activités en classe</h3><ol>${S.act.map(([t, d]) => `<li><b>${esc(t)}</b> : ${esc(d)}</li>`).join('')}</ol>
  <h3>Défi famille</h3><p>${esc(S.defi)}</p>
  <div class="row"><button class="btn gold" data-act="ks-word" data-id="${k}">Kit complet (Word)</button><button class="btn ghost" data-act="ks-affiche" data-id="${k}">Affiche A4 (PDF)</button>${THEMES_SANTE[S.quiz] ? `<button class="btn ghost" data-act="ks-quiz" data-id="${S.quiz}">Faire le quiz « ${esc(THEMES_SANTE[S.quiz].nom)} »</button>` : ''}<button class="btn ghost" data-act="tab" data-tab="k-tests">Questionnaires et statistiques</button></div></section>`;
}
function sensibDocx(k){
  const S = SENSIB[k], title = 'Kit de sensibilisation : ' + S.t, B = [{t: 'title', text: title}, {t: 'meta', text: footer()}, {t: 'h1', text: 'Messages clés'}];
  for (const [c, m] of Object.entries(S.msg)) B.push({t: 'h3', text: CYC[c]}, {t: 'list', items: m});
  B.push({t: 'h1', text: 'Activités en classe'}); S.act.forEach(([t, d]) => B.push({t: 'h3', text: t}, {t: 'p', runs: [{text: d}]}));
  B.push({t: 'h1', text: 'Défi famille'}, {t: 'p', runs: [{text: S.defi}]}, {t: 'p', runs: [{text: 'Coupon à rapporter : nous avons relevé le défi  ☐ oui  ☐ en partie  ☐ non      Signature : ____________'}]});
  return DOCX.build(B, {title, footer: footer()});
}
function pdfEsc(s){ return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); }
function pdfWrap(s, size, maxW, bold){ const words = String(s).split(/\s+/), lines = []; let cur = ''; for (const w of words){ const t = cur ? cur + ' ' + w : w; if (pdfW(t, size, bold) > maxW && cur){ lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines; }
const hexRgb = h => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map(pdfNum).join(' '); };
function afficheBlob(k){
  const S = SENSIB[k], W = 595.28, H = 841.89, o = [];
  o.push(`${hexRgb(S.col)} rg 0 ${pdfNum(H - 200)} ${pdfNum(W)} 200 re f`);
  const txt = (x, y, sz, b, s, col) => o.push(`${col || '0 0 0'} rg BT /${b ? 'F2' : 'F1'} ${sz} Tf ${pdfNum(x)} ${pdfNum(y)} Td (${pdfEsc(s)}) Tj ET`);
  txt(40, H - 90, 44, true, S.t.toUpperCase(), '1 1 1'); txt(40, H - 140, 18, false, 'Les bons réflexes', '1 1 1');
  let y = H - 260; const all = [...(S.msg.c2 || []), ...(S.msg.c3 || [])].slice(0, 4);
  all.forEach((m, i) => { o.push(`${hexRgb(S.col)} rg 40 ${pdfNum(y - 8)} 30 30 re f`); txt(49, y + 1, 18, true, String(i + 1), '1 1 1');
    pdfWrap(m, 22, W - 130, true).forEach(l => { txt(86, y, 22, true, l); y -= 30; }); y -= 26; });
  o.push(`0.95 0.95 0.95 rg 30 70 ${pdfNum(W - 60)} 110 re f`); txt(46, 150, 14, true, 'Défi famille'); pdfWrap(S.defi, 14, W - 100).forEach((l, i) => txt(46, 128 - i * 18, 14, false, l));
  txt(40, 40, 10, false, footer(), '0.4 0.4 0.4');
  return makePdf([o]);
}
/* Séances prêtes : filtres sport, niveau, matériel */
const NIV_AGE = {PS: 4, MS: 5, GS: 6, CP: 7, CE1: 8, CE2: 9, CM1: 10, CM2: 11, '6e': 12, '5e': 13, '4e': 14, '3e': 15};
ui.kb = {fam: '', niv: 'CM1', dur: 45, lieu: '*', mat: null};
function viewBiblio(){
  const z = ui.kb; if (!z.mat) z.mat = Object.keys(MATERIEL);
  const fams = z.fam ? [z.fam] : Object.keys(FAMILLES), cards = [];
  fams.forEach(fk => Object.entries(FAMILLES[fk].sports).forEach(([sk, sl]) => {
    const o = {fam: fk, sport: sk, age: NIV_AGE[z.niv] || 10, n: 24, dur: z.dur, lieu: z.lieu, obj: 'dec', mat: z.mat.slice(), seed: (hashStr(fk + sk + z.niv) >>> 0) || 7};
    const r = generateSession(o); cards.push({fk, sk, sl, o, r});
  }));
  const ok = cards.filter(c => !c.r.missing.length), part = cards.filter(c => c.r.missing.length);
  const card = c => `<article class="kcard"><div class="khead"><strong>${esc(c.sl)}</strong><span class="ktags"><span class="tag">${esc(FAMILLES[c.fk].nom)}</span><span class="tag">${z.niv}</span><span class="tag">${z.dur} min</span></span><small class="muted">${esc(c.r.plan.map(x => x.a.n).join(' · '))}</small><small class="muted">Matériel : ${esc(c.r.mat.join(', ') || 'aucun')}</small>${c.r.missing.length ? `<small style="color:var(--danger)">Incomplète : ${esc(c.r.missing.join(', '))}</small>` : ''}</div><div class="row" style="padding:0 14px 12px"><button class="btn sm" data-act="kb-open" data-f="${c.fk}" data-s="${c.sk}">Ouvrir la séance</button></div></article>`;
  return `<p class="muted" style="margin:0 0 12px;max-width:80ch">Une séance prête pour chaque sport, filtrée selon le niveau de la classe et le matériel dont vous disposez. Ouvrez-la pour voir les schémas et la télécharger en Word.</p>
  <section class="panel"><div class="fgrid"><label class="fl2">Sport<select class="in" data-kbk="fam"><option value="">Tous les sports</option>${Object.entries(FAMILLES).map(([k, f]) => `<option value="${k}" ${z.fam === k ? 'selected' : ''}>${esc(f.nom)}</option>`).join('')}</select></label>
  <label class="fl2">Niveau de classe<select class="in" data-kbk="niv">${Object.keys(NIV_AGE).map(n => `<option ${z.niv === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
  <label class="fl2">Durée<select class="in" data-kbk="dur">${[30, 45, 60].map(d => `<option value="${d}" ${z.dur === d ? 'selected' : ''}>${d} min</option>`).join('')}</select></label>
  <label class="fl2">Lieu<select class="in" data-kbk="lieu">${[['*', 'Peu importe'], ['int', 'Intérieur'], ['ext', 'Extérieur']].map(([v, l]) => `<option value="${v}" ${z.lieu === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
  <div class="fl2">Matériel disponible <button class="link" data-act="kb-mat" data-v="all">tout</button> · <button class="link" data-act="kb-mat" data-v="none">rien</button></div>
  <div class="nlist mats">${Object.entries(MATERIEL).map(([k, l]) => `<label class="ncheck"><input type="checkbox" data-kbm="${k}" ${z.mat.includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div></section>
  <h2 class="homeh">${ok.length} séance${ok.length > 1 ? 's' : ''} complète${ok.length > 1 ? 's' : ''}</h2><div class="klist">${ok.map(card).join('') || '<p class="muted">Aucune séance complète avec ce matériel.</p>'}</div>
  ${part.length ? `<details style="margin-top:12px"><summary>${part.length} séance(s) incomplète(s) avec ce matériel</summary><div class="klist">${part.map(card).join('')}</div></details>` : ''}`;
}
function hashStr(s){ let h = 2166136261; for (const c of String(s)){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h; }
/* Projet pédagogique */
const PJ_DOM = {eps: 'EPS', sante: 'Éducation à la santé', inter: 'Interdisciplinaire (sport et apprentissages)', challenge: 'Challenge compteur de pas', ap: 'Activité physique quotidienne'};
const PJ_OBJ = {eps: ['Développer sa motricité et apprendre à s’exprimer avec son corps', 'S’approprier par la pratique physique des méthodes et outils', 'Partager des règles, assumer des rôles et des responsabilités', 'Apprendre à entretenir sa santé par une activité physique régulière', 'S’approprier une culture physique sportive et artistique'], sante: ['Connaître les besoins de son corps (sommeil, alimentation, activité)', 'Adopter des comportements favorables à sa santé', 'Développer l’esprit critique face aux écrans et à la publicité', 'Exprimer et gérer ses émotions'], inter: ['Mobiliser des savoirs scolaires dans une situation motrice', 'Coopérer pour résoudre un problème', 'Lire, écrire et calculer en contexte réel'], challenge: ['Augmenter le temps d’activité physique quotidien', 'Mesurer, calculer et représenter des données (pas, distances)', 'Se fixer un objectif et le suivre', 'Mobiliser les familles'], ap: ['Mettre en place 30 minutes d’activité physique quotidienne', 'Améliorer l’attention en classe grâce aux pauses actives', 'Réduire le temps assis']};
ui.pj = {titre: '', classes: '', periode: 'Période 3', dom: 'eps', obj: [], seances: 8, part: '', eval: '', msg: ''};
function viewProjet(){
  const z = ui.pj, saved = (state.prog && state.prog.projets) || [];
  return `<section class="panel"><h2>Projet pédagogique</h2><p class="muted" style="margin:0 0 12px">Remplissez les grandes lignes : le document Word est structuré pour le conseil des maîtres ou l’inspection (contexte, objectifs, organisation, calendrier, évaluation, valorisation).</p>
  <div class="fgrid"><label class="fl2">Titre du projet<input class="in" data-pjk="titre" maxlength="90" value="${esc(z.titre)}" placeholder="ex. Bouger plus pour apprendre mieux"></label>
  <label class="fl2">Classe(s)<input class="in" data-pjk="classes" maxlength="80" value="${esc(z.classes)}" placeholder="ex. CE2 et CM1"></label>
  <label class="fl2">Période<input class="in" data-pjk="periode" maxlength="60" value="${esc(z.periode)}"></label>
  <label class="fl2">Domaine<select class="in" data-pjk="dom">${Object.entries(PJ_DOM).map(([k, l]) => `<option value="${k}" ${z.dom === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
  <label class="fl2">Nombre de séances<input class="in" type="number" min="1" max="30" data-pjk="seances" value="${z.seances}"></label>
  <label class="fl2">Partenaires<input class="in" data-pjk="part" maxlength="120" value="${esc(z.part)}" placeholder="ex. club de handball, USEP, infirmière scolaire"></label></div>
  <div class="fl2">Objectifs</div><div class="nlist">${PJ_OBJ[z.dom].map((o, i) => `<label class="ncheck"><input type="checkbox" data-pjo="${i}" ${z.obj.includes(i) ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>
  <label class="fl2" style="display:block;margin-top:10px">Évaluation prévue<input class="in" data-pjk="eval" maxlength="200" value="${esc(z.eval)}" placeholder="ex. questionnaire santé avant/après, nombre de pas de la classe"></label>
  <div class="row" style="margin-top:12px"><button class="btn gold" data-act="pj-word">Télécharger le projet (Word)</button>${canWrite ? '<button class="btn ghost" data-act="pj-save">Enregistrer</button>' : ''}</div>${z.msg ? `<p class="muted" role="status">${esc(z.msg)}</p>` : ''}</section>
  ${saved.length ? `<section class="panel"><h2>Projets enregistrés</h2>${saved.map((p, i) => `<div class="acct"><div class="who"><strong>${esc(p.titre)}</strong> <span class="muted">${esc(p.classes)} · ${esc(PJ_DOM[p.dom] || '')}</span></div><button class="btn ghost sm" data-act="pj-load" data-i="${i}">Ouvrir</button>${canWrite ? `<button class="btn ghost sm" data-act="pj-del" data-i="${i}">Supprimer</button>` : ''}</div>`).join('')}</section>` : ''}`;
}
function projetDocx(){
  const z = ui.pj, title = z.titre || 'Projet pédagogique', objs = z.obj.map(i => PJ_OBJ[z.dom][i]).filter(Boolean);
  const B = [{t: 'title', text: title}, {t: 'meta', text: [state.prog && state.prog.etab, z.classes, z.periode, PJ_DOM[z.dom]].filter(Boolean).join(' · ')}];
  B.push({t: 'h1', text: '1. Contexte et constat'}, {t: 'p', runs: [{text: 'À compléter : besoins observés chez les élèves (temps assis, condition physique, attention, comportements de santé…).'}]});
  B.push({t: 'h1', text: '2. Objectifs'}, {t: 'list', items: objs.length ? objs : ['À compléter']});
  B.push({t: 'h1', text: '3. Organisation'}, {t: 'table', header: true, widths: [.3, .7], rows: [['Rubrique', 'Contenu'], ['Classe(s)', z.classes || ''], ['Période', z.periode || ''], ['Nombre de séances', String(z.seances)], ['Partenaires', z.part || '—'], ['Outils', (design().nom || KIT.nom) + ' : fiches, séances, vidéos, challenge de pas, questionnaires santé']]});
  B.push({t: 'h1', text: '4. Calendrier'});
  const etapes = ['Lancement et recueil des représentations', 'Découverte', 'Apprentissages', 'Apprentissages', 'Approfondissement', 'Projet des élèves', 'Évaluation', 'Valorisation'];
  B.push({t: 'table', header: true, widths: [.15, .45, .4], rows: [['Séance', 'Contenu', 'Ressource'], ...Array.from({length: z.seances}, (_, i) => [String(i + 1), etapes[Math.min(etapes.length - 1, Math.floor(i * etapes.length / z.seances))], ''])]});
  B.push({t: 'h1', text: '5. Évaluation'}, {t: 'p', runs: [{text: z.eval || 'Questionnaire avant et après le projet (Santé › Tests et statistiques), observation, auto-évaluation des élèves.'}]});
  B.push({t: 'h1', text: '6. Valorisation'}, {t: 'list', items: ['Restitution aux familles', 'Affichage dans l’école', 'Rencontre inter-classes']});
  return DOCX.build(B, {title, footer: footer()});
}

Object.assign(KIT_VIEWS, {'k-recre': viewRecre, 'k-jeux': viewJeux, 'k-kits': viewKits, 'i-mat': viewMat, 'k-sensib': viewSensib, 'k-biblio': viewBiblio, 'k-projet': viewProjet});
const ALL_FICHES = () => [...RECRES, ...JEUX];
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.kfk){ ui.kf[t.dataset.kfk] = t.type === 'checkbox' ? t.checked : t.value; render(); return; }
  if (t.dataset.kbk){ ui.kb[t.dataset.kbk] = t.dataset.kbk === 'dur' ? +t.value : t.value; render(); return; }
  if (t.dataset.kbm){ const m = ui.kb.mat; if (t.checked){ if (!m.includes(t.dataset.kbm)) m.push(t.dataset.kbm); } else ui.kb.mat = m.filter(x => x !== t.dataset.kbm); render(); return; }
  if (t.dataset.pjk){ ui.pj[t.dataset.pjk] = t.dataset.pjk === 'seances' ? Math.max(1, Math.min(30, +t.value || 8)) : t.value; if (t.dataset.pjk === 'dom') ui.pj.obj = []; render(); return; }
  if (t.dataset.pjo != null){ const i = +t.dataset.pjo; ui.pj.obj = t.checked ? [...new Set([...ui.pj.obj, i])] : ui.pj.obj.filter(x => x !== i); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const z = ui.kf;
  switch (t.dataset.act){
    case 'kf': z[t.dataset.k] = t.dataset.v; render(); break;
    case 'kf-open': z.open = z.open === t.dataset.id ? '' : t.dataset.id; render(); break;
    case 'kf-seed': z.seed = (z.seed % 997) + 1; render(); break;
    case 'kf-word': { const f = [...ALL_FICHES(), ...KITS].find(x => x.id === t.dataset.id), m = MATF.find(x => x.id === t.dataset.id);
      if (f){ const ff = f.gen ? Object.assign({}, f, {n: 'Classe en équipes', dur: '15 à 25 min', but: f.mat2 + ' · ' + f.but}) : f;
        await downloadBlob(fileSlug(f.t) + '.docx', fichesDocx(f.t, [ff], f.gen ? (x, B) => { const cy = z.cyc && f.cyc.includes(z.cyc) ? z.cyc : f.cyc[Math.min(1, f.cyc.length - 1)]; B.push({t: 'break'}, {t: 'h1', text: 'Cartes à découper (' + CYC[cy] + ')'}, {t: 'table', header: true, widths: [.6, .4], rows: [['Question', 'Réponse'], ...kitCards(f.gen, cy, 24, z.seed).map(c => [c.q, c.r])]}); } : null)); }
      else if (m) await downloadBlob(fileSlug(m.t) + '.docx', fichesDocx(m.t, [{t: m.t, cyc: ['mat'], esp: 'tous', n: 'Classe ou groupe', dur: '20 à 30 min', mat: 'Selon la fiche', but: MAT_DOM[m.dom] + ' · ' + m.but, dep: m.dep, va: [m.prol]}]));
      break; }
    case 'kf-all': { const list = t.dataset.v === 'Récréations actives' ? RECRES : JEUX; await downloadBlob(fileSlug(t.dataset.v) + '.docx', fichesDocx(t.dataset.v, filtFiches(list))); break; }
    case 'kf-matall': await downloadBlob('fiches-maternelle.docx', fichesDocx('Fiches maternelle', MATF.filter(m => !z.niv || m.niv.includes(z.niv)).map(m => ({t: m.t, cyc: ['mat'], esp: 'tous', n: 'Classe ou groupe', dur: '20 à 30 min', mat: 'Selon la fiche', but: MAT_DOM[m.dom] + ' · ' + m.but, dep: m.dep, va: [m.prol]})))); break;
    case 'ks-word': await downloadBlob('kit-' + fileSlug(SENSIB[t.dataset.id].t) + '.docx', sensibDocx(t.dataset.id)); break;
    case 'ks-affiche': await downloadBlob('affiche-' + fileSlug(SENSIB[t.dataset.id].t) + '.pdf', afficheBlob(t.dataset.id)); break;
    case 'ks-quiz': ui.qz.theme = t.dataset.id; go('sante'); break;
    case 'kb-mat': ui.kb.mat = t.dataset.v === 'all' ? Object.keys(MATERIEL) : []; render(); break;
    case 'kb-open': { const b = ui.kb, s2 = ui.se; Object.assign(s2, {fam: t.dataset.f, sport: t.dataset.s, age: NIV_AGE[b.niv] || 10, n: 24, dur: b.dur, lieu: b.lieu, obj: 'dec', mat: b.mat.slice(), seed: (hashStr(t.dataset.f + t.dataset.s + b.niv) >>> 0) || 7}); seGenerate(false); go('seances'); break; }
    case 'pj-word': await downloadBlob(fileSlug(ui.pj.titre || 'projet-pedagogique') + '.docx', projetDocx()); break;
    case 'pj-save': if (!canWrite) break; state.prog = state.prog || {}; state.prog.projets = (state.prog.projets || []).filter(p => p.titre !== ui.pj.titre).concat([Object.assign({}, ui.pj, {msg: ''})]).slice(-30); touch(); ui.pj.msg = 'Projet enregistré.'; render(); break;
    case 'pj-load': { const p = ((state.prog && state.prog.projets) || [])[+t.dataset.i]; if (p){ Object.assign(ui.pj, p, {msg: ''}); render(); } break; }
    case 'pj-del': if (!canWrite) break; state.prog.projets.splice(+t.dataset.i, 1); touch(); render(); break;
  }
});

/* =====================================================================
   Kit École : questionnaires santé (PDF à cases), lecture automatique
   des feuilles (LAD) depuis une photo ou un scan, statistiques,
   feuilles de saisie des pas lisibles automatiquement.
   Tout se fait dans le navigateur : aucune image n'est envoyée.
   ===================================================================== */
const QUESTIONNAIRES = {
  sed: {t: 'Sédentarité', col: '#6D4C41', qs: [
    ['Hier, combien de temps es-tu resté assis en dehors de l’école ?', ['Moins de 1 h', '1 à 2 h', '2 à 4 h', 'Plus de 4 h']],
    ['Comment viens-tu à l’école le plus souvent ?', ['À pied', 'À vélo ou trottinette', 'En bus', 'En voiture']],
    ['Pendant la récréation, que fais-tu le plus souvent ?', ['Je cours, je joue', 'Je marche', 'Je reste assis', 'Ça dépend']],
    ['Le soir, combien de temps passes-tu assis devant un écran ?', ['Pas du tout', 'Moins de 1 h', '1 à 2 h', 'Plus de 2 h']],
    ['Le mercredi ou le week-end, sors-tu jouer dehors ?', ['Presque toujours', 'Souvent', 'Rarement', 'Jamais']],
    ['Prends-tu les escaliers quand c’est possible ?', ['Toujours', 'Parfois', 'Jamais']],
    ['Quand tu restes longtemps assis, te lèves-tu pour bouger ?', ['Oui, souvent', 'Parfois', 'Non']],
    ['Comment te sens-tu après une longue journée assis ?', ['En forme', 'Un peu fatigué', 'Très fatigué', 'Je ne sais pas']]],
    ind: [['Plus de 2 h assis hors école', 0, [2, 3]], ['Trajet actif (pied, vélo)', 1, [0, 1]], ['Plus de 2 h d’écran le soir', 3, [3]]]},
  ap: {t: 'Activité physique', col: '#43A047', qs: [
    ['Hier, combien de temps as-tu bougé (courir, jouer, faire du vélo…) ?', ['Moins de 30 min', '30 min à 1 h', '1 à 2 h', 'Plus de 2 h']],
    ['Combien de jours par semaine bouges-tu au moins 1 heure ?', ['0 ou 1 jour', '2 ou 3 jours', '4 ou 5 jours', '6 ou 7 jours']],
    ['Après avoir couru, comment est ton cœur ?', ['Il bat plus vite', 'Il bat moins vite', 'Il ne change pas', 'Je ne sais pas']],
    ['Aimes-tu faire du sport ?', ['Beaucoup', 'Un peu', 'Pas trop', 'Pas du tout']],
    ['Fais-tu de l’activité physique avec ta famille ?', ['Souvent', 'Parfois', 'Jamais']],
    ['Que bois-tu pendant l’effort ?', ['De l’eau', 'Une boisson sucrée', 'Rien']],
    ['Après le sport, que fais-tu ?', ['Je m’étire et je bois', 'Je bois seulement', 'Rien de spécial']],
    ['Te sens-tu essoufflé quand tu montes un étage ?', ['Jamais', 'Parfois', 'Souvent']]],
    ind: [['Au moins 1 h hier', 0, [2, 3]], ['6 ou 7 jours actifs par semaine', 1, [3]], ['Boit de l’eau à l’effort', 5, [0]]]},
  sport: {t: 'Pratique sportive', col: '#1E88E5', qs: [
    ['Fais-tu partie d’un club de sport ?', ['Oui, un club', 'Oui, plusieurs', 'Non, mais j’aimerais', 'Non']],
    ['Combien de fois par semaine fais-tu du sport en club ou en association ?', ['Jamais', '1 fois', '2 fois', '3 fois ou plus']],
    ['Quel type de sport préfères-tu ?', ['Collectif', 'Individuel', 'Raquettes', 'Danse ou gym']],
    ['Participes-tu au sport scolaire (USEP, UNSS) ?', ['Oui', 'Non', 'Je ne connais pas']],
    ['Qu’est-ce qui t’empêche de faire plus de sport ?', ['Le temps', 'Le prix', 'Pas de club près', 'Rien']],
    ['Sais-tu nager ?', ['Oui, bien', 'Un peu', 'Non']],
    ['Sais-tu faire du vélo ?', ['Oui, dans la rue', 'Oui, mais pas dans la rue', 'Non']],
    ['As-tu envie de découvrir un nouveau sport ?', ['Oui', 'Peut-être', 'Non']]],
    ind: [['Licencié en club', 0, [0, 1]], ['Sait nager', 5, [0]], ['Sait rouler à vélo', 6, [0, 1]]]},
  sommeil: {t: 'Sommeil', col: '#5C6BC0', qs: [
    ['À quelle heure t’es-tu couché hier soir ?', ['Avant 20 h 30', '20 h 30 à 21 h 30', '21 h 30 à 22 h 30', 'Après 22 h 30']],
    ['À quelle heure t’es-tu levé ce matin ?', ['Avant 6 h 30', '6 h 30 à 7 h', '7 h à 7 h 30', 'Après 7 h 30']],
    ['Regardes-tu un écran juste avant de dormir ?', ['Jamais', 'Parfois', 'Souvent', 'Tous les soirs']],
    ['As-tu un écran (télé, console, téléphone) dans ta chambre ?', ['Non', 'Oui, un', 'Oui, plusieurs']],
    ['Te réveilles-tu la nuit ?', ['Jamais', 'Parfois', 'Souvent']],
    ['Comment te sens-tu le matin en arrivant à l’école ?', ['En forme', 'Un peu fatigué', 'Très fatigué']],
    ['T’arrive-t-il de t’endormir en classe ?', ['Jamais', 'Parfois', 'Souvent']],
    ['Le week-end, te couches-tu beaucoup plus tard ?', ['Non', 'Un peu plus tard', 'Beaucoup plus tard']]],
    ind: [['Coucher après 21 h 30', 0, [2, 3]], ['Écran dans la chambre', 3, [1, 2]], ['Fatigué le matin', 5, [1, 2]]]},
  ecrans: {t: 'Utilisation des écrans', col: '#00897B', qs: [
    ['Hier, combien de temps as-tu passé devant les écrans (hors école) ?', ['Moins de 1 h', '1 à 2 h', '2 à 3 h', 'Plus de 3 h']],
    ['As-tu ton propre téléphone ?', ['Non', 'Oui, sans internet', 'Oui, avec internet']],
    ['Regardes-tu un écran pendant les repas ?', ['Jamais', 'Parfois', 'Souvent', 'Toujours']],
    ['Le matin avant l’école, utilises-tu un écran ?', ['Jamais', 'Parfois', 'Souvent', 'Tous les jours']],
    ['Que fais-tu le plus sur les écrans ?', ['Vidéos', 'Jeux', 'Réseaux sociaux', 'Devoirs ou lecture']],
    ['Un adulte fixe-t-il des règles sur ton temps d’écran ?', ['Oui', 'Parfois', 'Non']],
    ['T’arrive-t-il d’être énervé quand on arrête ton écran ?', ['Jamais', 'Parfois', 'Souvent']],
    ['Aimerais-tu passer moins de temps sur les écrans ?', ['Oui', 'Peut-être', 'Non']]],
    ind: [['Plus de 2 h hier', 0, [2, 3]], ['Écran au repas (souvent, toujours)', 2, [2, 3]], ['Écran le matin', 3, [1, 2, 3]]]}
};
/* ---------- Géométrie commune à l'impression et à la lecture ---------- */
const PW = 595.28, PH = 841.89, MK = 20, MKC = [[38, 38], [PW - 38, 38], [38, PH - 38], [PW - 38, PH - 38]];
const CODE_BITS = 24, codeBit = i => [130 + i * 14, 34];   // centre de chaque case du code (repère haut-gauche)
function encodeCode(id){ const b = []; for (let i = 0; i < 20; i++) b.push((id >> i) & 1); const ck = (id ^ (id >> 4) ^ (id >> 8) ^ (id >> 12) ^ (id >> 16) ^ 0xA) & 15; for (let i = 0; i < 4; i++) b.push((ck >> i) & 1); return b; }
function decodeCode(b){ let id = 0; for (let i = 0; i < 20; i++) id |= (b[i] ? 1 : 0) << i; let ck = 0; for (let i = 0; i < 4; i++) ck |= (b[20 + i] ? 1 : 0) << i; return ck === ((id ^ (id >> 4) ^ (id >> 8) ^ (id >> 12) ^ (id >> 16) ^ 0xA) & 15) ? id : -1; }
const BR = 6.2;   // rayon d'une case ronde
function qLayout(Q){
  const out = []; let y = 150;
  Q.qs.forEach(([txt, ch]) => {
    const lines = pdfWrap(txt, 11, PW - 110, true), h = lines.length * 14;
    const xs = [], cw = (PW - 110) / Math.max(3, ch.length);
    ch.forEach((c, i) => xs.push([66 + i * cw, y + h + 4]));
    out.push({y, lines, choices: ch.map((c, i) => ({x: xs[i][0], y: xs[i][1], label: c}))});
    y += h + 42;
  });
  return out;
}
const STEP_ROWS = 20, stepRowY = i => 168 + i * 31, stepBubX = (g, d) => 168 + g * 132 + d * 12.4;
/* ---------- Écriture PDF ---------- */
const PD = {
  rect: (x, y, w, h, fill) => `${pdfNum(x)} ${pdfNum(PH - y - h)} ${pdfNum(w)} ${pdfNum(h)} re ${fill ? 'f' : 'S'}`,
  circ: (x, y, r) => { const k = .5523 * r, Y = PH - y; return `${pdfNum(x + r)} ${pdfNum(Y)} m ${pdfNum(x + r)} ${pdfNum(Y + k)} ${pdfNum(x + k)} ${pdfNum(Y + r)} ${pdfNum(x)} ${pdfNum(Y + r)} c ${pdfNum(x - k)} ${pdfNum(Y + r)} ${pdfNum(x - r)} ${pdfNum(Y + k)} ${pdfNum(x - r)} ${pdfNum(Y)} c ${pdfNum(x - r)} ${pdfNum(Y - k)} ${pdfNum(x - k)} ${pdfNum(Y - r)} ${pdfNum(x)} ${pdfNum(Y - r)} c ${pdfNum(x + k)} ${pdfNum(Y - r)} ${pdfNum(x + r)} ${pdfNum(Y - k)} ${pdfNum(x + r)} ${pdfNum(Y)} c S`; },
  txt: (x, y, sz, b, s, col) => `${col || '0 0 0'} rg BT /${b ? 'F2' : 'F1'} ${sz} Tf ${pdfNum(x)} ${pdfNum(PH - y)} Td (${pdfEsc(s)}) Tj ET`
};
function frameOps(id, title, sub){
  const o = ['0 0 0 rg'];
  MKC.forEach(([cx, cy]) => o.push(PD.rect(cx - MK / 2, cy - MK / 2, MK, MK, true)));
  o.push('0.6 0.6 0.6 RG 0.5 w');
  encodeCode(id).forEach((bit, i) => { const [x, y] = codeBit(i); o.push(bit ? '0 0 0 rg ' + PD.rect(x - 5, y - 5, 10, 10, true) : PD.rect(x - 5, y - 5, 10, 10, false)); });
  o.push(PD.txt(130, 56, 7, false, 'Code de la feuille : ne pas écrire ici · n° ' + id, '0.45 0.45 0.45'));
  o.push(PD.txt(62, 88, 17, true, title), PD.txt(62, 106, 10, false, sub, '0.3 0.3 0.3'));
  o.push('0 0 0 RG 1 w');
  return o;
}
function ladReg(){ state.prog = state.prog || {}; const L = state.prog.lad = state.prog.lad || {seq: 0, s: {}}; L.s = L.s || {}; return L; }
function ladNew(meta){ const L = ladReg(); L.seq = ((L.seq || 0) % 1000000) + 1; let id = L.seq; while (L.s[id]) id = (id % 1000000) + 1; L.seq = id; L.s[id] = Object.assign({at: todayISO()}, meta);
  const keys = Object.keys(L.s); if (keys.length > 3000) keys.sort((a, b) => (L.s[a].at || '').localeCompare(L.s[b].at || '')).slice(0, keys.length - 3000).forEach(k => delete L.s[k]); return id; }
function questionnairePdf(qk, group, count, d){
  const Q = QUESTIONNAIRES[qk], lay = qLayout(Q), pages = [];
  for (let n = 1; n <= count; n++){
    const id = ladNew({k: 'q', q: qk, g: group, n, d});
    const o = frameOps(id, 'Questionnaire : ' + Q.t, `${group ? 'Groupe : ' + group + ' · ' : ''}Feuille n° ${n} · ${d.split('-').reverse().join('/')} · anonyme`);
    o.push(PD.txt(62, 126, 9.5, false, 'Noircis complètement UNE seule case par question, avec un crayon foncé. Ne plie pas la feuille.', '0.2 0.2 0.2'));
    lay.forEach((q, i) => { q.lines.forEach((l, j) => o.push(PD.txt(62, q.y + j * 14, 11, true, (j ? '' : (i + 1) + '. ') + l)));
      q.choices.forEach(c => { o.push('0 0 0 RG 1 w', PD.circ(c.x, c.y, BR), PD.txt(c.x + BR + 5, c.y + 3.5, 9.5, false, c.label)); }); });
    o.push(PD.txt(62, PH - 20, 7.5, false, footer(), '0.5 0.5 0.5'));
    pages.push(o);
  }
  return makePdf(pages);
}
function stepsPdf(tid, dates){
  const team = state.teams.find(t => t.id === tid), ps = state.players.filter(p => !tid || inTeam(p, tid)).sort((a, b) => byName(a.name, b.name)), pages = [];
  for (const d of dates) for (let s = 0; s < Math.max(1, ps.length); s += STEP_ROWS){
    const chunk = ps.slice(s, s + STEP_ROWS), id = ladNew({k: 'p', t: tid, d, p: chunk.map(p => p.id)});
    const o = frameOps(id, 'Relevé des pas du ' + d.split('-').reverse().join('/'), (team ? team.name + ' · ' : '') + 'Noircir un chiffre par colonne (arrondi à la centaine). Exemple : 8 400 pas = 0 · 8 · 4');
    ['Dizaines de mille', 'Milliers', 'Centaines'].forEach((h, g) => { o.push(PD.txt(stepBubX(g, 0) - 4, 140, 8, true, h)); for (let k = 0; k < 10; k++) o.push(PD.txt(stepBubX(g, k) - 2.2, 154, 7, false, String(k), '0.4 0.4 0.4')); });
    chunk.forEach((p, i) => { const y = stepRowY(i); o.push('0.85 0.85 0.85 RG 0.5 w', `40 ${pdfNum(PH - y - 13)} m ${pdfNum(PW - 40)} ${pdfNum(PH - y - 13)} l S`, '0 0 0 RG 0.8 w');
      o.push(PD.txt(44, y + 3, 9.5, true, (p.name.length > 22 ? p.name.slice(0, 21) + '…' : p.name)));
      for (let g = 0; g < 3; g++) for (let k = 0; k < 10; k++) o.push(PD.circ(stepBubX(g, k), y, 4.4)); });
    o.push(PD.txt(62, PH - 20, 7.5, false, footer(), '0.5 0.5 0.5'));
    pages.push(o);
  }
  return makePdf(pages);
}
/* ---------- Lecture d'une image ---------- */
function solveH(src, dst){   // homographie page -> image (4 points)
  const A = [], b = [];
  for (let i = 0; i < 4; i++){ const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
  for (let c = 0; c < 8; c++){ let m = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
    [A[c], A[m]] = [A[m], A[c]]; [b[c], b[m]] = [b[m], b[c]]; const pv = A[c][c]; if (Math.abs(pv) < 1e-12) return null;
    for (let r = 0; r < 8; r++) if (r !== c){ const f = A[r][c] / pv; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } }
  const h = b.map((v, i) => v / A[i][i]); return (x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
}
async function imageGray(file){
  const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const W = Math.round(bmp.width * k), H = Math.round(bmp.height * k), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d', {willReadFrequently: true}); c.drawImage(bmp, 0, 0, W, H);
  const d = c.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  // seuil local : comparaison à la moyenne d'un voisinage (image intégrale) pour résister aux ombres
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++){ let s = 0; for (let x = 0; x < W; x++){ s += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; } }
  const R = Math.max(8, Math.round(Math.min(W, H) / 16)), bin = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R), y0 = Math.max(0, y - R), y1 = Math.min(H, y + R);
    const m = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    bin[y * W + x] = g[y * W + x] < m * .72 && g[y * W + x] < 160 ? 1 : 0; }
  return {W, H, g, bin};
}
function findMarkers(im){
  const {W, H, bin} = im, seen = new Uint8Array(W * H), cands = [], md = Math.min(W, H), stack = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++){
    if (!bin[i] || seen[i]) continue;
    let sp = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, sx = 0, sy = 0; stack[sp++] = i; seen[i] = 1;
    while (sp){ const j = stack[--sp], x = j % W, y = (j - x) / W; n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && bin[j - 1] && !seen[j - 1]){ seen[j - 1] = 1; stack[sp++] = j - 1; } if (x < W - 1 && bin[j + 1] && !seen[j + 1]){ seen[j + 1] = 1; stack[sp++] = j + 1; }
      if (y > 0 && bin[j - W] && !seen[j - W]){ seen[j - W] = 1; stack[sp++] = j - W; } if (y < H - 1 && bin[j + W] && !seen[j + W]){ seen[j + W] = 1; stack[sp++] = j + W; } }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < md * .012 || h < md * .012 || w > md * .09 || h > md * .09) continue;
    const ar = w / h, fill = n / (w * h);
    if (ar < .55 || ar > 1.8 || fill < .62) continue;
    cands.push({x: sx / n, y: sy / n, s: Math.sqrt(n)});
  }
  if (cands.length < 4) return null;
  // les 4 candidats les plus proches des coins de l'image, de taille semblable
  const corners = [[0, 0], [W, 0], [0, H], [W, H]], pick = corners.map(([cx, cy]) => cands.slice().sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]);
  if (new Set(pick).size < 4) return null;
  const sz = pick.map(p => p.s), mx = Math.max(...sz), mn = Math.min(...sz); if (mn < mx * .5) return null;
  return pick;   // ordre image : haut-gauche, haut-droit, bas-gauche, bas-droit
}
function sampler(im, Hm, unit){
  const {W, H, g} = im;
  // niveau de blanc local autour des marqueurs pour normaliser
  return (px, py, r) => {
    let dark = 0, tot = 0, sum = 0; const N = 7;
    for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++){ const dx = i / N * r, dy = j / N * r; if (dx * dx + dy * dy > r * r) continue;
      const [u, v] = Hm(px + dx, py + dy), x = Math.round(u), y = Math.round(v); if (x < 0 || y < 0 || x >= W || y >= H) continue;
      tot++; sum += g[y * W + x]; }
    let bg = 0, bn = 0; for (let a = 0; a < 12; a++){ const [u, v] = Hm(px + Math.cos(a / 12 * 6.283) * r * 2.2, py + Math.sin(a / 12 * 6.283) * r * 2.2), x = Math.round(u), y = Math.round(v); if (x >= 0 && y >= 0 && x < W && y < H){ bg += g[y * W + x]; bn++; } }
    if (!tot || !bn) return 0;
    const m = sum / tot, b2 = bg / bn; return Math.max(0, Math.min(1, (b2 - m) / Math.max(40, b2)));
  };
}
async function readSheet(file){
  const im = await imageGray(file), mk = findMarkers(im);
  if (!mk) return {err: 'Les 4 carrés noirs des coins sont introuvables : photographie la feuille entière, à plat, bien éclairée.'};
  // essais d'orientation : normale, retournée (180°), et les deux sens paysage
  const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1], [1, 3, 0, 2]];
  for (const o of orders){
    const Hm = solveH(MKC, o.map(i => [mk[i].x, mk[i].y])); if (!Hm) continue;
    const S = sampler(im, Hm), bits = Array.from({length: CODE_BITS}, (_, i) => { const [x, y] = codeBit(i); return S(x, y, 3.2) > .35 ? 1 : 0; });
    const id = decodeCode(bits); if (id < 0 || id === 0) continue;
    const meta = ladReg().s[id];
    if (!meta) return {err: 'Feuille n° ' + id + ' inconnue : elle a peut-être été imprimée depuis une autre école ou une autre base.', id};
    return Object.assign({id, meta}, meta.k === 'q' ? readQ(meta, S) : meta.k === 'r' ? readR(meta, S) : meta.k === 'm' ? readM(meta, S) : readP(meta, S));
  }
  return {err: 'Le code de la feuille est illisible : reprends la photo plus nette et sans reflet.'};
}
function pickOne(vals){
  const s = vals.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  if (s[0][0] < .28) return {v: null, st: 'vide'};
  if (s[1] && s[1][0] > .28 && s[0][0] - s[1][0] < .18) return {v: s[0][1], st: 'doute'};
  return {v: s[0][1], st: 'ok'};
}
function readQ(meta, S){
  const Q = QUESTIONNAIRES[meta.q]; if (!Q) return {err: 'Questionnaire inconnu.'};
  const ans = qLayout(Q).map(q => pickOne(q.choices.map(c => S(c.x, c.y, BR * .62))));
  return {kind: 'q', ans};
}
function readP(meta, S){
  const rows = (meta.p || []).map((pid, i) => { const y = stepRowY(i), dg = [0, 1, 2].map(g => pickOne(Array.from({length: 10}, (_, k) => S(stepBubX(g, k), y, 2.8))));
    const val = dg.every(x => x.v == null) ? null : dg.reduce((s, x, g) => s + (x.v || 0) * [10000, 1000, 100][g], 0);
    return {pid, val, st: dg.some(x => x.st === 'doute') ? 'doute' : dg.every(x => x.st === 'vide') ? 'vide' : dg.some(x => x.st === 'vide') ? 'doute' : 'ok'}; });
  return {kind: 'p', rows};
}
/* ---------- Vues ---------- */
ui.lad = {q: 'sed', group: '', count: 25, date: '', busy: false, items: [], msg: '', sg: '', sq: 'sed', tid: '', days: 1, man: null};
const testsList = () => (state.prog && Array.isArray(state.prog.tests)) ? state.prog.tests : [];
function ladDropZone(){
  const z = ui.lad;
  return `<section class="panel"><h2>Lire des feuilles remplies</h2><p class="muted" style="margin:0 0 10px">Photographiez chaque feuille à plat (téléphone ou scanner), en entier, avec les 4 carrés noirs visibles. Les images sont lues sur cet appareil : rien n’est envoyé.</p>
  <label class="btn gold">${z.busy ? 'Lecture en cours…' : 'Choisir des photos ou des scans'}<input type="file" accept="image/*" multiple data-ladfile hidden ${z.busy ? 'disabled' : ''}></label>
  <label class="btn ghost">Prendre une photo<input type="file" accept="image/*" capture="environment" data-ladfile hidden></label>
  ${z.items.length ? ladReview() : ''}${z.msg ? `<p class="muted" role="status">${esc(z.msg)}</p>` : ''}</section>`;
}
function ladReview(){
  const z = ui.lad, ok = z.items.filter(it => !it.err && !it.saved);
  return `<div class="ladlist">${z.items.map((it, n) => { if (it.err) return `<div class="ladit err"><b>${esc(it.name)}</b> : ${esc(it.err)}</div>`;
    if (it.kind === 'q'){ const Q = QUESTIONNAIRES[it.meta.q]; return `<div class="ladit ${it.saved ? 'saved' : ''}"><b>${esc(Q.t)}</b> · ${esc(it.meta.g || 'sans groupe')} · feuille ${it.meta.n}${it.dup ? ' <span class="tag">déjà lue</span>' : ''}${it.saved ? ' <span class="tag ok">enregistrée</span>' : ''}
      <div class="ladans">${it.ans.map((a, i) => `<label class="${a.st}">${i + 1}. <select class="in" data-ladq="${n}" data-i="${i}">${['—', ...Q.qs[i][1]].map((c, j) => `<option value="${j - 1}" ${(a.v == null ? -1 : a.v) === j - 1 ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`).join('')}</div></div>`; }
    if (it.kind === 'r'){ const Qz = libItem(it.meta.quiz); return `<div class="ladit ${it.saved ? 'saved' : ''}"><b>${esc(Qz ? Qz.t : 'Quiz')}</b> · ${esc(it.meta.g || 'sans groupe')} · feuille ${it.meta.n}${it.dup ? ' <span class="tag">déjà lue</span>' : ''}${it.saved ? ' <span class="tag ok">enregistrée</span>' : ''}
      <div class="ladans">${it.ans.map((a, i) => `<label class="${a.st}">${i + 1}. <select class="in" data-ladq="${n}" data-i="${i}">${['—', 'A', 'B', 'C', 'D'].slice(0, ((Qz && Qz.qs[i] && Qz.qs[i].c.length) || 4) + 1).map((c, j) => `<option value="${j - 1}" ${(a.v == null ? -1 : a.v) === j - 1 ? 'selected' : ''}>${c}</option>`).join('')}</select></label>`).join('')}</div></div>`; }
    if (it.kind === 'm'){ const Tt = libItem(it.meta.test); return `<div class="ladit ${it.saved ? 'saved' : ''}"><b>${esc(Tt ? Tt.t : 'Test')}</b> · ${esc(it.meta.g || 'sans groupe')}${it.dup ? ' <span class="tag">déjà lue</span>' : ''}${it.saved ? ' <span class="tag ok">enregistrée</span>' : ''}<div class="ladans">${it.rows.map((r, i) => `<label class="${r.st}">n° ${r.n} <input class="in num" data-ladp="${n}" data-i="${i}" value="${r.val == null ? '' : r.val}" inputmode="numeric" style="width:80px"></label>`).join('')}</div></div>`; }
    return `<div class="ladit ${it.saved ? 'saved' : ''}"><b>Pas du ${esc(it.meta.d.split('-').reverse().join('/'))}</b>${it.dup ? ' <span class="tag">déjà lue</span>' : ''}${it.saved ? ' <span class="tag ok">enregistrée</span>' : ''}<div class="ladans">${it.rows.map((r, i) => { const p = pById(r.pid); return p ? `<label class="${r.st}">${esc(p.name)} <input class="in num" data-ladp="${n}" data-i="${i}" value="${r.val == null ? '' : r.val}" inputmode="numeric" style="width:90px"></label>` : ''; }).join('')}</div></div>`; }).join('')}</div>
  <p class="muted" style="font-size:12.5px">Les réponses <span class="doute">orange</span> sont incertaines (deux cases noircies ou trait léger) : vérifiez-les avant d’enregistrer.</p>
  <div class="row"><button class="btn gold" data-act="lad-save" ${ok.length && canWrite ? '' : 'disabled'}>Enregistrer ${ok.length} feuille${ok.length > 1 ? 's' : ''}</button><button class="btn ghost" data-act="lad-clear">Vider la liste</button></div>`;
}
function viewTests(){
  const z = ui.lad; if (!z.date) z.date = todayISO();
  const groups = state.teams.map(t => t.name);
  return `<p class="muted" style="margin:0 0 12px;max-width:80ch">Questionnaires anonymes sur la sédentarité, l’activité physique, le sport, le sommeil et les écrans. Imprimez-les en PDF (une feuille par élève, cases à noircir), puis faites lire les feuilles remplies par l’application : les réponses alimentent les statistiques.</p>
  <section class="panel"><h2>Imprimer un questionnaire</h2><div class="fgrid">
  <label class="fl2">Questionnaire<select class="in" data-ladk="q">${Object.entries(QUESTIONNAIRES).map(([k, Q]) => `<option value="${k}" ${z.q === k ? 'selected' : ''}>${esc(Q.t)}</option>`).join('')}</select></label>
  <label class="fl2">Groupe ou classe<input class="in" data-ladk="group" list="lad-groups" maxlength="40" value="${esc(z.group)}" placeholder="ex. CM1 A"><datalist id="lad-groups">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist></label>
  <label class="fl2">Nombre de feuilles<input class="in" type="number" min="1" max="60" data-ladk="count" value="${z.count}"></label>
  <label class="fl2">Date<input class="in" type="date" data-ladk="date" value="${esc(z.date)}"></label></div>
  <div class="row" style="margin-top:10px"><button class="btn gold" data-act="lad-qpdf" ${canWrite ? '' : 'disabled'}>Créer le PDF</button><button class="btn ghost" data-act="lad-man">Saisir des réponses à la main</button><button class="btn ghost" data-act="tab" data-tab="k-stats">Voir les statistiques</button></div>
  <details style="margin-top:10px"><summary>Questions du questionnaire « ${esc(QUESTIONNAIRES[z.q].t)} »</summary><ol>${QUESTIONNAIRES[z.q].qs.map(([q, c]) => `<li>${esc(q)} <span class="muted">(${esc(c.join(' / '))})</span></li>`).join('')}</ol></details></section>
  ${z.man ? manualForm() : ''}${ladDropZone()}`;
}
function manualForm(){
  const z = ui.lad, Q = QUESTIONNAIRES[z.q];
  return `<section class="panel"><h2>Saisie à la main · ${esc(Q.t)}</h2><div class="ladans">${Q.qs.map(([q, c], i) => `<label>${i + 1}. ${esc(q)}<select class="in" data-ladm="${i}">${['—', ...c].map((x, j) => `<option value="${j - 1}" ${z.man[i] === j - 1 ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`).join('')}</div>
  <div class="row"><button class="btn gold" data-act="lad-mansave" ${canWrite ? '' : 'disabled'}>Enregistrer cette réponse</button><button class="btn ghost" data-act="lad-man">Fermer</button></div></section>`;
}
function viewStats(){
  const z = ui.lad, Q = QUESTIONNAIRES[z.sq], all = testsList().filter(r => r.q === z.sq), groups = [...new Set(all.map(r => r.g || ''))].sort();
  const L = all.filter(r => !z.sg || (r.g || '') === z.sg), N = L.length;
  const pct = (qi, cs) => { const v = L.filter(r => r.a[qi] != null); return v.length ? Math.round(v.filter(r => cs.includes(r.a[qi])).length / v.length * 100) : null; };
  return `<section class="panel"><h2>Statistiques</h2><div class="fgrid"><label class="fl2">Questionnaire<select class="in" data-ladk="sq">${Object.entries(QUESTIONNAIRES).map(([k, X]) => `<option value="${k}" ${z.sq === k ? 'selected' : ''}>${esc(X.t)} (${testsList().filter(r => r.q === k).length})</option>`).join('')}</select></label>
  <label class="fl2">Groupe<select class="in" data-ladk="sg"><option value="">Tous les groupes</option>${groups.map(g => `<option value="${esc(g)}" ${z.sg === g ? 'selected' : ''}>${esc(g || 'Sans groupe')}</option>`).join('')}</select></label></div>
  <p><b>${N}</b> réponse${N > 1 ? 's' : ''} ${N ? `· du ${L.map(r => r.d).sort()[0].split('-').reverse().join('/')} au ${L.map(r => r.d).sort().slice(-1)[0].split('-').reverse().join('/')}` : ''}</p>
  ${N ? `<div class="kpis">${Q.ind.map(([l, qi, cs]) => { const p = pct(qi, cs); return `<div class="kpi" style="--c:${Q.col}"><b>${p == null ? '—' : p + ' %'}</b><span>${esc(l)}</span></div>`; }).join('')}</div>
  ${Q.qs.map(([q, c], i) => { const v = L.filter(r => r.a[i] != null), n = v.length; return `<div class="qstat"><p><b>${i + 1}. ${esc(q)}</b> <span class="muted">(${n} réponse${n > 1 ? 's' : ''})</span></p>${c.map((x, j) => { const k = v.filter(r => r.a[i] === j).length, p = n ? Math.round(k / n * 100) : 0; return `<div class="sbar"><span class="sl">${esc(x)}</span><span class="st"><i style="width:${p}%;background:${Q.col}"></i></span><span class="sv">${p} % <small>(${k})</small></span></div>`; }).join('')}</div>`; }).join('')}
  <div class="row"><button class="btn ghost" data-act="lad-csv">Exporter en CSV (tableur)</button>${canWrite && isGest() ? `<button class="btn danger ${armed === 'lad-wipe' ? 'armed' : ''}" data-act="lad-wipe">${armed === 'lad-wipe' ? 'Confirmer la suppression' : 'Supprimer ces réponses'}</button>` : ''}</div>`
  : '<div class="empty"><strong>Aucune réponse</strong>Imprimez un questionnaire puis lisez les feuilles remplies, ou saisissez des réponses à la main.</div>'}</section>`;
}
function viewFeuilles(){
  const z = ui.lad; if (!z.date) z.date = todayISO();
  return `<p class="muted" style="margin:0 0 12px;max-width:80ch">Imprimez une feuille de relevé par groupe et par jour. Chaque élève (ou l’adulte) noircit les chiffres lus sur le podomètre ; une photo de la feuille suffit ensuite pour saisir tous les pas.</p>
  <section class="panel"><h2>Imprimer les feuilles de relevé</h2><div class="fgrid">
  <label class="fl2">Groupe<select class="in" data-ladk="tid"><option value="">Tous les élèves</option>${state.teams.map(t => `<option value="${t.id}" ${z.tid === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
  <label class="fl2">À partir du<input class="in" type="date" data-ladk="date" value="${esc(z.date)}"></label>
  <label class="fl2">Nombre de jours<select class="in" data-ladk="days">${[1, 2, 3, 4, 5, 7].map(n => `<option value="${n}" ${+z.days === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
  <div class="row" style="margin-top:10px"><button class="btn gold" data-act="lad-ppdf" ${canWrite && state.players.length ? '' : 'disabled'}>Créer le PDF</button></div></section>${ladDropZone()}`;
}
Object.assign(KIT_VIEWS, {'k-tests': viewTests, 'k-stats': viewStats, 'k-feuilles': viewFeuilles});
document.addEventListener('change', async e => {
  const t = e.target; if (!t || !t.dataset) return; const z = ui.lad;
  if (t.dataset.ladk){ z[t.dataset.ladk] = t.dataset.ladk === 'count' ? Math.max(1, Math.min(60, +t.value || 1)) : t.value; if (t.dataset.ladk === 'q' && z.man) z.man = QUESTIONNAIRES[z.q].qs.map(() => -1); render(); return; }
  if (t.dataset.ladm != null){ z.man[+t.dataset.ladm] = +t.value; return; }
  if (t.dataset.ladq != null){ const a = z.items[+t.dataset.ladq].ans[+t.dataset.i]; a.v = +t.value < 0 ? null : +t.value; a.st = 'ok'; return; }
  if (t.dataset.ladp != null){ const r = z.items[+t.dataset.ladp].rows[+t.dataset.i], v = t.value.replace(/\D/g, ''); r.val = v === '' ? null : Math.min(200000, +v); r.st = 'ok'; return; }
  if (t.hasAttribute && t.hasAttribute('data-ladfile')){
    const files = Array.from(t.files || []); if (!files.length) return; z.busy = true; z.msg = ''; render();
    const done = new Set([...testsList(), ...((state.prog && state.prog.quizres) || []), ...((state.prog && state.prog.mesures) || [])].map(r => r.sid).filter(Boolean)), doneP = new Set(((state.prog && state.prog.lad && state.prog.lad.read) || []));
    for (const f of files){ let r; try { r = await readSheet(f); } catch(err){ r = {err: 'Image illisible.'}; } r.name = f.name;
      if (!r.err && z.items.some(x => x.id === r.id && !x.err)) continue;
      if (!r.err) r.dup = r.kind === 'p' ? doneP.has(r.id) : done.has(r.id);
      z.items.push(r); }
    z.busy = false; render();
  }
});
function csvTests(){
  const z = ui.lad, Q = QUESTIONNAIRES[z.sq], L = testsList().filter(r => r.q === z.sq && (!z.sg || (r.g || '') === z.sg));
  const q = s => '"' + String(s).replace(/"/g, '""') + '"', head = ['date', 'groupe', 'feuille', ...Q.qs.map((x, i) => 'Q' + (i + 1))];
  return '﻿' + [head.map(q).join(';'), ...L.map(r => [r.d, r.g || '', r.n || '', ...Q.qs.map((x, i) => r.a[i] == null ? '' : Q.qs[i][1][r.a[i]])].map(q).join(';'))].join('\r\n');
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const z = ui.lad;
  switch (t.dataset.act){
    case 'lad-qpdf': { if (!canWrite) break; const b = questionnairePdf(z.q, z.group.trim(), z.count, z.date || todayISO()); touch(); z.msg = await downloadBlob('questionnaire-' + fileSlug(QUESTIONNAIRES[z.q].t + ' ' + z.group) + '.pdf', b) || 'PDF créé.'; render(); break; }
    case 'lad-ppdf': { if (!canWrite) break; const ds = Array.from({length: +z.days || 1}, (_, i) => addDays(z.date || todayISO(), i)); const b = stepsPdf(z.tid, ds); touch(); z.msg = await downloadBlob('releve-pas-' + (z.date || todayISO()) + '.pdf', b) || 'PDF créé.'; render(); break; }
    case 'lad-man': z.man = z.man ? null : QUESTIONNAIRES[z.q].qs.map(() => -1); render(); break;
    case 'lad-mansave': { if (!canWrite) break; state.prog = state.prog || {}; state.prog.tests = testsList().concat([{q: z.q, g: z.group.trim(), d: z.date || todayISO(), a: z.man.map(v => v < 0 ? null : v), src: 'main'}]); touch(); z.man = QUESTIONNAIRES[z.q].qs.map(() => -1); z.msg = 'Réponse enregistrée.'; render(); break; }
    case 'lad-clear': z.items = []; z.msg = ''; render(); break;
    case 'lad-save': {
      if (!canWrite) break; let nq = 0, np = 0; state.prog = state.prog || {};
      for (const it of z.items){ if (it.err || it.saved) continue;
        if (it.kind === 'q'){ state.prog.tests = testsList().filter(r => r.sid !== it.id).concat([{sid: it.id, q: it.meta.q, g: it.meta.g || '', n: it.meta.n, d: it.meta.d, a: it.ans.map(a => a.v), src: 'lad'}]); nq++; }
        else if (it.kind === 'r'){ const Qz = libItem(it.meta.quiz), a = it.ans.map(x => x.v); state.prog.quizres = (state.prog.quizres || []).filter(r => r.sid !== it.id).concat([{sid: it.id, quiz: it.meta.quiz, g: it.meta.g || '', n: it.meta.n, d: it.meta.d, a, score: Qz ? a.filter((v, i) => Qz.qs[i] && v === Qz.qs[i].a).length : 0}]); nq++; }
        else if (it.kind === 'm'){ state.prog.mesures = (state.prog.mesures || []).filter(r => r.sid !== it.id).concat([{sid: it.id, test: it.meta.test, g: it.meta.g || '', d: it.meta.d, vals: it.rows.map(r => r.val).filter(v => v != null)}]); nq++; }
        else { it.rows.forEach(r => { if (r.val != null && pById(r.pid) && allowedPlayer(pById(r.pid))) setSteps(r.pid, it.meta.d, r.val); }); const L = ladReg(); L.read = (L.read || []).concat([it.id]).slice(-3000); np++; }
        it.saved = true; }
      touch(); z.msg = `${nq + np} feuille(s) enregistrée(s).`; render(); break; }
    case 'lad-csv': await downloadBlob('statistiques-' + fileSlug(QUESTIONNAIRES[z.sq].t) + '.csv', new Blob([csvTests()], {type: 'text/csv'})); break;
    case 'lad-wipe': if (armed !== 'lad-wipe'){ arm('lad-wipe'); render(); break; } armed = null; state.prog.tests = testsList().filter(r => !(r.q === z.sq && (!z.sg || (r.g || '') === z.sg))); touch(); render(); break;
  }
});
window.__kitLad = {qLayout: k => qLayout(QUESTIONNAIRES[k]), stepRowY, stepBubX};

/* =====================================================================
   Kit École : accès « utilisateur » par identifiant et mot de passe
   (comme l'outil Compteur de pas) : élève = sa page, ses pas, les
   classements ; parent = seulement la saisie des pas de son enfant.
   ===================================================================== */
ui.ua = {rows: null, shown: {}, msg: '', busy: false};
ui.k.tab = ui.k.tab || 'code';
const UA_KIND = {eleve: 'Élève', parent: 'Parent'};
async function sha256(s){ const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join(''); }
function genPw(){ const a = 'abcdefghjkmnpqrstuvwxyz23456789', b = new Uint8Array(8); crypto.getRandomValues(b); return Array.from(b, x => a[x % a.length]).join(''); }
const userBase = n => (norm(n).replace(/[^a-z0-9]+/g, '') || 'eleve').slice(0, 30);
async function uaLoad(){
  if (isLocal){ ui.ua.rows = Object.entries((state.prog && state.prog.logins) || {}).map(([pid, l]) => ({player_id: pid, username: l.u, kind: l.k, must_change: !!l.d})); return; }
  const r = await sb.rpc('logins_list'); ui.ua.rows = r.error ? [] : (r.data || []); render();
}
async function uaSet(pid, kind, reset){
  if (isLocal){
    state.prog = state.prog || {}; state.prog.logins = state.prog.logins || {}; const cur = state.prog.logins[pid], p = pById(pid);
    if (cur && !reset){ cur.k = kind || cur.k; touch(); return {ok: true, username: cur.u}; }
    let u = cur ? cur.u : userBase(p.name), i = 2; const used = new Set(Object.entries(state.prog.logins).filter(([k]) => k !== pid).map(([, l]) => l.u)); const b0 = u; while (used.has(u) || u === 'cc2sdev') u = b0 + (i++);
    const pw = genPw(), s = genPw(); state.prog.logins[pid] = {u, s, h: await sha256(s + pw), k: kind || (cur && cur.k) || 'eleve', d: 1}; touch();
    return {ok: true, username: u, password: pw};
  }
  const r = await sb.rpc('login_set', {p_player: pid, p_kind: kind || null, p_reset: !!reset});
  if (r.error) throw r.error; return r.data;
}
async function uaDel(pid){ if (isLocal){ if (state.prog && state.prog.logins) delete state.prog.logins[pid]; touch(); return; } const r = await sb.rpc('login_delete', {p_player: pid}); if (r.error) throw r.error; }
function viewAcces(){
  const z = ui.ua; if (z.rows == null){ z.rows = []; uaLoad().then(render); }
  const by = new Map((z.rows || []).map(r => [r.player_id, r])), ps = entryPool().slice().sort((a, b) => byName(a.name, b.name)), w = canWrite;
  const missing = ps.filter(p => !by.has(p.id));
  return `<section class="panel"><h2>Accès utilisateurs <small>${by.size} sur ${ps.length}</small></h2>
  <p class="muted" style="margin:0 0 12px;max-width:85ch">Chaque élève peut avoir un accès par <b>identifiant et mot de passe</b> (en plus du code à 6 chiffres) : utile à la maison sur le téléphone des parents. <b>Élève</b> : sa page, ses pas, les classements et le podium. <b>Parent</b> : seulement la saisie des pas de son enfant ; il peut changer son mot de passe. Le mot de passe n’est affiché qu’une fois, au moment de sa création : imprimez les cartes tout de suite.</p>
  <div class="row" style="margin-bottom:12px">${w ? `<button class="btn" data-act="ua-gen" ${missing.length && !z.busy ? '' : 'disabled'}>Créer les accès manquants${missing.length ? ' (' + missing.length + ')' : ''}</button>` : ''}<button class="btn ghost" data-act="ua-cards" ${Object.keys(z.shown).length ? '' : 'disabled'}>Cartes à découper (PDF) des nouveaux mots de passe</button></div>
  ${z.msg ? `<div class="svmsg" role="status">${esc(z.msg)}</div>` : ''}
  <div class="scroll"><table class="pintbl"><thead><tr><th>Élève</th><th>Identifiant</th><th>Type</th><th>Mot de passe</th><th></th></tr></thead><tbody>${ps.map(p => { const r = by.get(p.id), pw = z.shown[p.id];
    return `<tr><td class="nm">${esc(p.name)}</td><td>${r ? `<code>${esc(r.username)}</code>` : '<span class="muted">–</span>'}</td>
    <td>${r ? `<select class="in" data-uakind="${p.id}" ${w ? '' : 'disabled'}>${Object.entries(UA_KIND).map(([k, l]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}</td>
    <td>${pw ? `<span class="pin">${esc(pw)}</span>` : r ? `<span class="muted">${r.must_change ? 'non encore changé' : 'choisi par l’utilisateur'}</span>` : ''}</td>
    <td style="text-align:right;white-space:nowrap">${w ? (r ? `<button class="btn ghost sm" data-act="ua-reset" data-id="${p.id}">Nouveau mot de passe</button> <button class="btn danger sm ${armed === 'ua' + p.id ? 'armed' : ''}" data-act="ua-del" data-id="${p.id}">${armed === 'ua' + p.id ? 'Confirmer ?' : 'Retirer'}</button>` : `<button class="btn ghost sm" data-act="ua-new" data-id="${p.id}">Créer l’accès</button>`) : ''}</td></tr>`; }).join('')}</tbody></table></div></section>`;
}
function uaCardsPdf(){
  const z = ui.ua, by = new Map((z.rows || []).map(r => [r.player_id, r])), list = Object.entries(z.shown).map(([pid, pw]) => ({p: pById(pid), r: by.get(pid), pw})).filter(x => x.p && x.r);
  const url = location.origin + location.pathname + (CFG.client && CFG.client !== 'demo' ? '?client=' + encodeURIComponent(CFG.client) : ''), pages = [];
  for (let i = 0; i < list.length; i += 10){
    const o = ['0.6 0.6 0.6 RG 0.5 w'];
    list.slice(i, i + 10).forEach((x, j) => { const cx = 40 + (j % 2) * 262, cy = 40 + Math.floor(j / 2) * 152;
      o.push(PD.rect(cx, cy, 250, 140, false), PD.txt(cx + 12, cy + 24, 12, true, design().nom || KIT.nom), PD.txt(cx + 12, cy + 44, 11, true, x.p.name),
        PD.txt(cx + 12, cy + 68, 10, false, 'Identifiant : ' + x.r.username), PD.txt(cx + 12, cy + 86, 10, false, 'Mot de passe : ' + x.pw),
        PD.txt(cx + 12, cy + 104, 8.5, false, 'Accès ' + UA_KIND[x.r.kind].toLowerCase() + ' · bouton « Identifiant » sur la page de connexion', '0.35 0.35 0.35'), PD.txt(cx + 12, cy + 122, 7.5, false, url.slice(0, 70), '0.35 0.35 0.35')); });
    pages.push(o);
  }
  return makePdf(pages);
}
/* ---- Connexion : onglets « Code » et « Identifiant » ---- */
viewKiosk = (f => () => {
  const k = ui.k, tabs = `<div class="seg ktabs" role="tablist"><button data-act="k-tab" data-v="code" aria-pressed="${k.tab !== 'id'}">Code élève</button><button data-act="k-tab" data-v="id" aria-pressed="${k.tab === 'id'}">Identifiant</button></div>`;
  if (k.tab !== 'id') return f().replace('<h2>Espace élève</h2>', '<h2>Espace élève</h2>' + tabs);
  return `<section class="panel kiosk">${bibLogo}<h2>Connexion</h2>${tabs}
    <p class="muted" style="margin:0">Entre l’identifiant et le mot de passe donnés par l’école.</p>
    <form id="ua-form" autocomplete="on" novalidate>
      <label>Identifiant<input class="in" id="ua-u" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(k.who || '')}"></label>
      <label>Mot de passe<input class="in" id="ua-p" type="password" autocomplete="current-password"></label>
      <label class="chk" style="font-weight:500;display:flex"><input type="checkbox" id="ua-remember"> Rester connecté sur cet appareil</label>
      <p class="kerr" role="alert">${esc(k.err)}</p>
      <button class="btn big gold" type="submit" ${k.busy ? 'disabled' : ''}>${k.busy ? 'Connexion…' : 'Se connecter'}</button></form>
    <div class="kexit"><button class="link" data-act="go-staff">Connexion encadrant</button></div></section>`;
})(viewKiosk);
async function uaLogin(){
  const k = ui.k; if (k.busy) return;
  const u = (($('#ua-u') || {}).value || '').trim().toLowerCase(), pw = ($('#ua-p') || {}).value || '', rem = !!(($('#ua-remember') || {}).checked);
  k.who = u; if (!u || !pw){ k.err = 'Écris ton identifiant et ton mot de passe.'; render(); return; }
  k.busy = true; k.err = ''; render();
  let r; try { r = await sb.rpc('user_login', {p_user: u, p_pass: pw, p_days: rem ? 30 : 1}); } catch(e){ r = {error: e}; }
  k.busy = false; const d = r && r.data;
  if (r.error || !d){ k.err = 'Connexion impossible pour le moment.'; render(); return; }
  if (!d.ok){ k.err = d.reason === 'locked' ? 'Trop d’essais : attends 15 minutes.' : 'Identifiant ou mot de passe incorrect.'; render(); return; }
  setToken(d.token, rem); ui.k.tab = 'id';
  if (!(await enterStudent(d.token, rem))){ k.err = 'Connexion impossible pour le moment.'; render(); return; }
  if (d.must_change && d.kind === 'parent'){ ui.ua.pwmsg = 'Choisis ton propre mot de passe (8 caractères au moins).'; render(); }
}
/* ---- Changement de mot de passe (parent ou élève connecté par identifiant) ---- */
viewMe = (f => () => {
  let h = f();
  if (studentMode() && student && student.login && student.token){
    h += `<section class="panel"><h2>Mon mot de passe</h2><form id="ua-pw" class="addrow" autocomplete="off" novalidate>
      <input class="in" id="ua-old" type="password" placeholder="Mot de passe actuel" autocomplete="current-password" aria-label="Mot de passe actuel">
      <input class="in" id="ua-new1" type="password" placeholder="Nouveau (8 caractères au moins)" autocomplete="new-password" aria-label="Nouveau mot de passe">
      <input class="in" id="ua-new2" type="password" placeholder="Confirmer" autocomplete="new-password" aria-label="Confirmer le mot de passe">
      <button class="btn sm" type="submit">Changer</button></form>${ui.ua.pwmsg ? `<p class="muted" role="status"><strong>${esc(ui.ua.pwmsg)}</strong></p>` : ''}</section>`;
  }
  return h;
})(viewMe);
Object.assign(KIT_VIEWS, {'k-acces': viewAcces});
document.addEventListener('submit', async e => {
  if (e.target.id === 'ua-form'){ e.preventDefault(); uaLogin(); }
  else if (e.target.id === 'ua-pw'){ e.preventDefault();
    const o = ($('#ua-old') || {}).value || '', a = ($('#ua-new1') || {}).value || '', b = ($('#ua-new2') || {}).value || '';
    if (a.length < 8) ui.ua.pwmsg = 'Le mot de passe doit faire au moins 8 caractères.'; else if (a !== b) ui.ua.pwmsg = 'Les deux mots de passe ne sont pas identiques.';
    else { const r = await sb.rpc('user_change_password', {p_token: student.token, p_old: o, p_new: a}); ui.ua.pwmsg = r.error ? 'Changement impossible pour le moment.' : r.data && r.data.ok ? 'Mot de passe modifié.' : (r.data && r.data.reason === 'ancien') ? 'Le mot de passe actuel est incorrect.' : 'Changement impossible.'; }
    render(); }
});
document.addEventListener('change', async e => {
  const t = e.target; if (!t || !t.dataset || !t.dataset.uakind || !canWrite) return;
  try { await uaSet(t.dataset.uakind, t.value, false); ui.ua.msg = 'Type d’accès modifié.'; } catch(err){ ui.ua.msg = 'Modification impossible.'; }
  await uaLoad(); render();
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const z = ui.ua, id = t.dataset.id;
  switch (t.dataset.act){
    case 'k-tab': ui.k.tab = t.dataset.v; ui.k.err = ''; render(); break;
    case 'ua-new': case 'ua-reset': { if (!canWrite) break; try { const d = await uaSet(id, null, true); if (d && d.password) z.shown[id] = d.password; z.msg = 'Accès de ' + (pById(id) || {}).name + ' : identifiant ' + d.username + '.'; } catch(err){ z.msg = 'Création impossible : ' + (err.message || ''); } await uaLoad(); render(); break; }
    case 'ua-gen': { if (!canWrite) break; z.busy = true; render(); const have = new Set((z.rows || []).map(r => r.player_id)); let n = 0;
      for (const p of entryPool()) if (!have.has(p.id)){ try { const d = await uaSet(p.id, 'eleve', true); if (d && d.password){ z.shown[p.id] = d.password; n++; } } catch(err){} }
      z.busy = false; z.msg = n + ' accès créé' + (n > 1 ? 's' : '') + '. Imprimez maintenant les cartes : les mots de passe ne seront plus affichés.'; await uaLoad(); render(); break; }
    case 'ua-del': if (!canWrite) break; if (armed !== 'ua' + id){ arm('ua' + id); render(); break; } armed = null; try { await uaDel(id); delete z.shown[id]; z.msg = 'Accès retiré.'; } catch(err){ z.msg = 'Suppression impossible.'; } await uaLoad(); render(); break;
    case 'ua-cards': await downloadBlob('acces-utilisateurs.pdf', uaCardsPdf()); break;
  }
});

/* =====================================================================
   Kit École : nouveau format de fiche (validation) — une page :
   en-tête, 1 schéma, 1 consigne, les variables (plus facile / plus difficile)
   Pour l'instant, une seule fiche par bibliothèque.
   ===================================================================== */
const SV = (() => {   // petits outils de dessin, même style que les schémas EPS
  const C = {ink: '#0F2231', b: '#1E4FD8', r: '#E4572E', v: '#14A38B', l: '#8E5BD0', o: '#FF8A1F', y: '#F5B700', g: '#4A5E6E', line: '#9FB4C5'};
  const pl = (x, y, c, t) => `<circle cx="${x}" cy="${y}" r="10" fill="${c}" stroke="#fff" stroke-width="2.5"/>${t ? `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">${t}</text>` : ''}`;
  const ar = (x1, y1, x2, y2, k = 0, c = C.ink, dash) => { const mx = (x1 + x2) / 2 - k * (y2 - y1) / 100, my = (y1 + y2) / 2 + k * (x2 - x1) / 100; return `<path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" fill="none" stroke="${c}" stroke-width="2.2" ${dash ? 'stroke-dasharray="6 4"' : ''} marker-end="url(#fl)"/>`; };
  const tx = (x, y, t, s = 12, c = C.g, w = 700, a = 'middle') => `<text x="${x}" y="${y}" text-anchor="${a}" font-size="${s}" font-weight="${w}" fill="${c}">${t}</text>`;
  const plot = (x, y) => `<path d="M${x} ${y - 9} L${x + 8} ${y + 6} L${x - 8} ${y + 6}Z" fill="${C.o}"/>`;
  const ball = (x, y) => `<circle cx="${x}" cy="${y}" r="5.5" fill="${C.y}" stroke="#8a6a00" stroke-width="1"/>`;
  const hoop = (x, y, r = 16, c = C.v) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${c}" stroke-width="3.5"/>`;
  const svg = (inner, legend, H = 300) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 ${H + 34}" font-family="Arial, Helvetica, sans-serif"><defs><marker id="fl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${C.ink}"/></marker></defs><rect x="4" y="4" width="552" height="${H - 8}" rx="14" fill="#EAF4EC" stroke="#9BC7A4" stroke-width="2"/>${inner}<g transform="translate(14 ${H + 18})">${legend.map((l, i) => `<g transform="translate(${i * 136} 0)">${l[0]}<text x="18" y="4" font-size="11.5" fill="${C.ink}">${l[1]}</text></g>`).join('')}</g></svg>`;
  const L = {
    eleve: [pl(6, 0, C.b).replace(/r="10"/, 'r="7"'), 'Élève'], autre: [pl(6, 0, C.r).replace(/r="10"/, 'r="7"'), 'Élève (équipe 2)'], chasseur: [pl(6, 0, C.l).replace(/r="10"/, 'r="7"'), 'Chasseur'],
    plot: [plot(6, 2).replace(/9|8|6/g, m => String(Math.round(m * .7))), 'Plot'], balle: [ball(6, 0), 'Balle'], cerceau: [hoop(6, 0, 7), 'Cerceau'], fleche: [`<path d="M-4 0H14" stroke="${C.ink}" stroke-width="2" marker-end="url(#fl)"/>`, 'Déplacement']
  };
  return {C, pl, ar, tx, plot, ball, hoop, svg, L};
})();

const FICHES1 = {
  apq: {id: 'n-relais-apq', t: 'Le relais main à main', lib: 'Fiche APQ · Activité physique quotidienne', cyc: ['c2', 'c3', 'c4'], lieu: 'Cour, préau ou couloir large', n: 'Équipes de 5 ou 6', dur: '10 à 15 min',
    mat: '1 plot de couleur de départ et 1 d’arrivée par équipe, 1 objet à relayer par équipe (témoin, balle, foulard…)', but: 'Courir vite, transmettre sans faire tomber, coopérer.',
    dispo: ['Les équipes en colonne, chacune entre son plot de départ et son plot d’arrivée de la même couleur.', '5 m entre chaque équipier ; la ligne d’arrivée est 5 m après le dernier équipier.', 'Un capitaine par équipe compte les points : 1 point à l’équipe qui franchit la ligne la première.', 'Le premier relayeur tient l’objet.'],
    consigne: 'Cours donner l’objet dans la main du suivant. Le dernier franchit la ligne, puis revient se placer en premier.',
    vjeu: [['Déplacement', ['course avant', 'pas chassés', 'cloche-pied', 'sauts pieds joints', 'talons-fesses', 'montées de genoux', 'à reculons (en marchant)']], ['Objet à relayer', ['témoin', 'balle', 'foulard', 'sac lesté', 'ballon de basket', 'cerceau']], ['Avant de transmettre', ['faire passer l’objet autour de la taille', 'le passer sous une jambe', '3 rebonds du ballon', 's’asseoir et se relever', 'dire un nombre de la table de 3']]],
    vreg: ['L’équipe qui a le plus de points recule son premier relayeur de 2 m.', 'L’équipe qui a le moins de points avance son premier relayeur de 2 m.'],
    defi: 'Un tour complet, chaque relayeur passé une fois, sans faire tomber l’objet (5 s de pénalité par chute). Le capitaine chronomètre : battre son temps au 2e essai.',
    secu: 'Couloirs séparés d’au moins 3 m ; on donne l’objet dans la main, on ne le lance pas.',
    schema: () => { const {pl, ar, tx, plot, C} = SV; const lanes = [70, 150, 230], cols = [C.b, C.r, C.v], xs = [80, 160, 240, 320], fin = 400;
      return SV.svg(lanes.map((y, i) => `<path d="M${xs[0] - 34} ${y - 9} l8 15 h-16z" fill="${cols[i]}"/>` + `<path d="M${fin + 30} ${y - 9} l8 15 h-16z" fill="${cols[i]}"/>`
          + `<line x1="${fin}" y1="${y - 26}" x2="${fin}" y2="${y + 26}" stroke="#fff" stroke-width="5"/>`
          + xs.map(x => pl(x, y, cols[i])).join('') + `<circle cx="${xs[0] + 13}" cy="${y - 9}" r="5" fill="${C.y}" stroke="#8a6a00"/>`
          + [0, 1, 2].map(j => ar(xs[j] + 12, y - 4, xs[j + 1] - 13, y - 4, 0)).join('') + ar(xs[3] + 12, y - 4, fin - 4, y - 4, 0)
          + `<path d="M${fin - 6} ${y + 14} Q${(fin + xs[0]) / 2} ${y + 40} ${xs[0] - 14} ${y + 16}" fill="none" stroke="${C.ink}" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#fl)"/>`
          + pl(500, y, cols[i], 'C')).join('')
        + `${tx(120, 26, '5 m', 11)}${tx(200, 26, '5 m', 11)}${tx(280, 26, '5 m', 11)}${tx(360, 26, '5 m', 11)}${tx(fin, 282, 'ligne d’arrivée', 11)}${tx(46, 282, 'départ', 11)}${tx(500, 282, 'capitaine', 11)}${tx(240, 282, 'le dernier revient en premier', 10.5, C.g, 400)}`,
        [SV.L.eleve, [`<circle cx="6" cy="0" r="5" fill="${C.y}" stroke="#8a6a00"/>`, 'Objet'], SV.L.fleche, [`<path d="M-4 0H14" stroke="${C.ink}" stroke-width="2" stroke-dasharray="4 3"/>`, 'Retour au départ']]); }},
  recre: {id: 'n-mur', t: 'Balle au mur', lib: 'Récréation active', cyc: ['c2', 'c3', 'c4'], lieu: 'Cour, contre un mur sans fenêtre', n: '2 à 6 en autonomie', dur: 'Toute la récré',
    mat: 'Balles de tennis ou balles en mousse, craie', but: 'Lancer, rattraper, réagir vite.',
    dispo: ['Une ligne de lancer tracée à la craie, à 2 à 4 m d’un mur sans fenêtre.', 'Les joueurs en file derrière la ligne, une balle pour la file.', 'Les 5 défis numérotés affichés sur le mur.'],
    consigne: 'Lance contre le mur, laisse rebondir une fois, rattrape. Réussi : défi suivant. Raté : au suivant.',
    vjeu: [['Balle', ['grosse balle en mousse', 'balle de tennis', 'balle rebondissante']], ['Lancer', ['à deux mains', 'main droite', 'main gauche', 'par en dessous']], ['Avant de rattraper', ['taper dans les mains', 'tourner sur soi', 'toucher le sol']]],
    vreg: ['Celui qui réussit tout recule d’un pas ; celui qui rate souvent s’avance.', 'Un rebond autorisé pour les plus jeunes, aucun pour les plus habiles.'],
    defi: 'Enchaîner les 5 défis sans faire tomber la balle.',
    secu: 'Mur éloigné des vitres, des portes et des passages.',
    schema: () => { const {pl, ar, tx, ball, C} = SV; return SV.svg(
      `<rect x="40" y="26" width="480" height="22" rx="4" fill="#C9A27E" stroke="#8D6B4C"/>${tx(280, 42, 'MUR', 12, '#fff')}`
      + `<line x1="90" y1="170" x2="470" y2="170" stroke="#fff" stroke-width="5" stroke-dasharray="14 8"/>${tx(486, 175, 'ligne', 11, C.g, 700, 'start')}`
      + `${pl(280, 200, C.b)}${ball(298, 190)}${ar(290, 186, 300, 54, -8)}${ar(310, 54, 340, 130, 6, C.ink, true)}<circle cx="340" cy="136" r="4" fill="${C.ink}"/>${tx(360, 132, 'rebond', 11, C.g, 700, 'start')}${ar(342, 142, 296, 192, 10, C.ink, true)}`
      + `${pl(280, 250, C.b)}${pl(250, 250, C.b)}${pl(220, 250, C.b)}${tx(150, 255, 'la file attend', 11)}${tx(280, 282, '2 à 4 m', 11)}`,
      [SV.L.eleve, SV.L.balle, SV.L.fleche, [`<path d="M-4 0H14" stroke="${C.ink}" stroke-width="2" stroke-dasharray="4 3"/>`, 'Trajet de la balle']]); }},
  jeux: {id: 'n-epervier', t: 'L’épervier', lib: 'Jeu traditionnel sportif', cyc: ['c2', 'c3', 'c4'], lieu: 'Cour ou gymnase', n: 'Classe entière (10 à 30)', dur: '15 min',
    mat: '4 plots ou une craie pour les deux camps', but: 'Courir, esquiver, coopérer.',
    dispo: ['Deux camps de 3 m de profondeur aux deux bouts, marqués par des plots, 15 à 25 m entre eux.', 'Tous les joueurs dans le camp A ; l’épervier au centre.'],
    consigne: 'Au signal, traverse sans te faire toucher. Touché : tu deviens épervier.',
    vjeu: [['Déplacement', ['en courant', 'en pas chassés', 'à cloche-pied', 'à quatre pattes (maternelle)']], ['Éperviers au départ', ['1', '2', '3']], ['Pour attraper', ['toucher le dos', 'prendre le foulard accroché à la ceinture']]],
    vreg: ['Les éperviers attrapent trop vite : on élargit le terrain. Trop lentement : on le rétrécit.', 'Quand les éperviers sont nombreux, ils se tiennent la main et forment une chaîne.'],
    defi: 'Toute la classe traverse 3 fois de suite avec moins de 5 joueurs touchés.',
    secu: 'Toucher l’épaule ou le dos, sans pousser ni tirer. Zone dégagée de tout obstacle.',
    schema: () => { const {pl, ar, tx, plot, C} = SV; const ys = [70, 110, 150, 190, 230];
      return SV.svg(`<rect x="24" y="24" width="80" height="244" fill="#fff" opacity=".55"/><rect x="456" y="24" width="80" height="244" fill="#fff" opacity=".55"/>${tx(64, 44, 'CAMP A', 11)}${tx(496, 44, 'CAMP B', 11)}`
        + `${plot(104, 24)}${plot(104, 266)}${plot(456, 24)}${plot(456, 266)}<line x1="104" y1="24" x2="104" y2="268" stroke="#fff" stroke-width="4"/><line x1="456" y1="24" x2="456" y2="268" stroke="#fff" stroke-width="4"/>`
        + ys.map((y, i) => pl(64, y, C.b) + (i % 2 ? '' : ar(78, y, 440, y + (i - 2) * 6, i === 2 ? 0 : (i ? 8 : -8)))).join('')
        + `${pl(280, 150, C.l, 'É')}${ar(268, 140, 232, 104, 4, C.l)}${tx(280, 182, 'l’épervier', 11)}${tx(280, 290, '15 à 25 m', 11)}`,
        [SV.L.eleve, SV.L.chasseur, SV.L.plot, SV.L.fleche]); }},
  kits: {id: 'n-relais', t: 'Relais-réponses', lib: 'Défi sportif + apprentissage', cyc: ['c2', 'c3', 'c4'], lieu: 'Cour ou gymnase', n: 'Équipes de 4 à 6', dur: '15 à 20 min',
    mat: '1 plot et 1 pile de cartes-questions par équipe, 1 ardoise et 1 feutre par équipe', but: 'Calculer juste et vite, courir en relais, coopérer.', gen: 'calc',
    dispo: ['Équipes de 4 à 6 en colonne derrière la ligne de départ, une ardoise par équipe.', 'Un plot à 10 à 20 m en face de chaque équipe, avec une pile de cartes-questions retournées.'],
    consigne: 'Cours au plot, lis une carte, reviens écrire la réponse, tape dans la main du suivant.',
    vjeu: [['Déplacement', ['course', 'pas chassés', 'sautillé', 'en dribblant un ballon']], ['Cartes', ['additions', 'tables de multiplication', 'petits problèmes', 'mots en anglais']], ['Réponse', ['écrite sur l’ardoise', 'dite à l’arbitre', 'mimée']]],
    vreg: ['L’équipe qui mène recule son plot de 2 m.', 'L’équipe qui mène pioche dans les cartes rouges, plus difficiles.'],
    defi: '10 bonnes réponses en 5 minutes pour toute l’équipe.',
    secu: 'Couloirs séparés d’au moins 2 m ; on revient par le côté.',
    schema: () => { const {pl, ar, tx, plot, C} = SV; const lanes = [80, 150, 220], cols = [C.b, C.r, C.v];
      return SV.svg(`<line x1="120" y1="30" x2="120" y2="262" stroke="#fff" stroke-width="5"/>${tx(120, 280, 'DÉPART', 11)}`
        + lanes.map((y, i) => [0, 1, 2, 3].map(j => pl(92 - j * 22, y, cols[i])).join('') + `<rect x="128" y="${y - 12}" width="26" height="20" rx="3" fill="#fff" stroke="${C.ink}"/>` + plot(450, y) + `<rect x="466" y="${y - 10}" width="30" height="20" rx="3" fill="#fff" stroke="${C.ink}" stroke-width="1.2"/>` + ar(104, y - 14, 438, y - 14, 0) + ar(440, y + 14, 160, y + 14, 0, C.ink, true)).join('')
        + `${tx(141, 46, 'ardoise', 10.5)}${tx(482, 46, 'cartes', 10.5)}${tx(290, 280, '10 à 20 m', 11)}`,
        [SV.L.eleve, SV.L.plot, SV.L.fleche, [`<path d="M-4 0H14" stroke="${C.ink}" stroke-width="2" stroke-dasharray="4 3"/>`, 'Retour']]); }},
  mat: {id: 'n-animaux', t: 'Le parcours des animaux', lib: 'Maternelle · Agir, s’exprimer, comprendre à travers l’activité physique', cyc: ['mat'], lieu: 'Salle de motricité ou préau', n: 'Groupe de 6 à 12', dur: '20 à 30 min',
    mat: '1 tapis, 4 cerceaux, 1 banc bas, des plots, des images d’animaux', but: 'Se déplacer de différentes façons, enchaîner des actions.',
    dispo: ['4 ateliers en boucle : tapis (serpent), 4 cerceaux (grenouille), banc bas (ours), plots en slalom (cheval).', 'Une image de l’animal à chaque atelier ; un enfant à la fois par atelier.'],
    consigne: 'Fais comme l’animal de l’image pour traverser chaque atelier.',
    vjeu: [['Animaux', ['serpent', 'grenouille', 'ours', 'cheval', 'kangourou', 'crabe']], ['Obstacles', ['cerceaux serrés ou écartés', 'banc au sol ou un peu plus haut', 'plots plus ou moins serrés']], ['Rythme', ['à son rythme', 'en musique', 'on s’arrête quand la musique s’arrête']]],
    vreg: ['3 ateliers pour commencer, 5 quand les enfants sont à l’aise.', 'L’adulte montre chaque animal, puis les images seules guident.'],
    defi: 'Faire tout le parcours sans toucher les plots ni sortir des cerceaux.',
    secu: 'Tapis sous le banc ; un seul enfant à la fois par atelier.',
    schema: () => { const {pl, ar, tx, hoop, plot, C} = SV;
      return SV.svg(`<rect x="40" y="60" width="110" height="60" rx="6" fill="#9FB4C5" opacity=".6" stroke="#6F8597"/>${tx(95, 50, '1 · SERPENT', 11)}${tx(95, 140, 'ramper', 10.5, C.g, 400)}`
        + `${hoop(210, 90)}${hoop(250, 90)}${hoop(290, 90)}${hoop(330, 90)}${tx(270, 50, '2 · GRENOUILLE', 11)}${tx(270, 140, 'sauter pieds joints', 10.5, C.g, 400)}`
        + `<rect x="400" y="80" width="120" height="18" rx="4" fill="#C9A27E" stroke="#8D6B4C"/>${tx(460, 50, '3 · OURS', 11)}${tx(460, 140, '4 pattes sur le banc', 10.5, C.g, 400)}`
        + `${plot(440, 230)}${plot(370, 210)}${plot(300, 240)}${plot(230, 210)}${tx(335, 196, '4 · CHEVAL', 11)}${tx(335, 278, 'galoper en slalom', 10.5, C.g, 400)}`
        + `${pl(40, 232, C.b)}${pl(70, 232, C.b)}${tx(60, 262, 'départ', 10.5)}${ar(60, 214, 60, 128, 0)}${ar(150, 90, 186, 90)}${ar(352, 90, 392, 90)}${ar(500, 106, 470, 218, -8)}${ar(210, 222, 90, 232, -4)}`,
        [SV.L.eleve, SV.L.cerceau, SV.L.plot, SV.L.fleche]); }}
};
const F1_LIBS = {'k-apqf': 'apq', 'k-recre': 'recre', 'k-jeux': 'jeux', 'k-kits': 'kits', 'i-mat': 'mat'};
function fiche1HTML(f){
  const tags = [f.cyc.map(c => CYC_S[c]).join(' · '), f.n, f.dur].map(t => `<span class="f1tag">${esc(t)}</span>`).join('');
  return `<article class="fiche1" id="f1-${f.id}"><header class="f1head"><div><small>${esc(f.lib)}</small><h2>${esc(f.t)}</h2><p class="f1but">${esc(f.but)}</p></div><div class="f1tags">${tags}</div></header>
  <div class="f1grid"><figure class="f1schema">${f.schema()}</figure>
  <div class="f1right"><section class="f1dispo"><h3><span class="f1n">1</span>Disposition</h3><ul>${f.dispo.map(d => `<li>${esc(d)}</li>`).join('')}</ul><p class="f1mat"><b>Lieu :</b> ${esc(f.lieu)} · <b>Matériel :</b> ${esc(f.mat)}</p></section>
  <section class="f1cons"><h3><span class="f1n">2</span>Consigne</h3><p>${esc(f.consigne)}</p></section></div></div>
  <section class="f1vars"><h3><span class="f1n">3</span>Variables</h3><div class="f1vgrid"><div><h4>Variables de jeu</h4><dl>${f.vjeu.map(([k, opts]) => `<dt>${esc(k)}</dt><dd>${opts.map(o => `<span class="f1opt">${esc(o)}</span>`).join('')}</dd>`).join('')}</dl></div>
    <div><h4>Variables de régulation</h4><ul class="f1reg">${f.vreg.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div></div></section>
  <div class="f1bottom"><section class="f1defi"><h3><span class="f1n">4</span>Défi</h3><p>${esc(f.defi)}</p></section>${f.secu ? `<p class="f1secu"><b>Sécurité :</b> ${esc(f.secu)}</p>` : ''}</div>
  ${f.gen ? `<p class="f1cards"><b>Exemples de cartes :</b> ${kitCards(f.gen, ui.kf.cyc && f.cyc.includes(ui.kf.cyc) ? ui.kf.cyc : 'c3', 6, ui.kf.seed).map(c => `<span>${esc(c.q)} = ${esc(c.r)}</span>`).join('')}</p>` : ''}
  <footer class="f1foot">${esc(footer())}</footer></article>`;
}
function viewFiche1(lib){
  const f = FICHES1[lib];
  return `<div class="f1note" role="note"><b>Nouveau format en validation.</b> Une seule fiche est affichée dans cette bibliothèque le temps de valider la présentation : une page avec 1. la disposition (schéma + explications), 2. une consigne simple, 3. les variables de jeu et de régulation, 4. un défi. Les autres fiches seront mises au même format ensuite.</div>
  <div class="row" style="margin:0 0 12px"><button class="btn gold" data-act="f1-print" data-lib="${lib}">Imprimer la fiche</button><button class="btn ghost" data-act="f1-word" data-lib="${lib}">Télécharger en Word</button>${lib === 'kits' ? '<button class="btn ghost" data-act="tab" data-tab="apq-maths">Défis APQ maths</button><button class="btn ghost" data-act="tab" data-tab="apq-ang">Défis APQ anglais</button>' : ''}</div>
  ${fiche1HTML(f)}`;
}
async function fiche1Docx(f){
  const png = await svgToPng(f.schema(), 560, 334), B = [];
  B.push({t: 'meta', text: f.lib}, {t: 'title', text: f.t});
  B.push({t: 'p', runs: [{text: f.cyc.map(c => CYC[c]).join(', ') + ' · ' + f.n + ' · ' + f.dur, b: true}, {text: '   Objectif : ', b: true}, {text: f.but}]});
  B.push({t: 'h3', text: '1. Disposition'});
  if (png) B.push({t: 'img', png, w: 380, h: 226, alt: 'Schéma : ' + f.t});
  B.push({t: 'list', items: f.dispo}, {t: 'p', runs: [{text: 'Lieu : ', b: true}, {text: f.lieu + '   '}, {text: 'Matériel : ', b: true}, {text: f.mat}]});
  B.push({t: 'h3', text: '2. Consigne'}, {t: 'p', runs: [{text: f.consigne, b: true}]});
  B.push({t: 'h3', text: '3. Variables'}, {t: 'table', header: true, widths: [.25, .75], rows: [['Variables de jeu', 'Propositions'], ...f.vjeu.map(([k, o]) => [k, o.join(' · ')])]});
  B.push({t: 'p', runs: [{text: 'Variables de régulation : ', b: true}, {text: f.vreg.join(' ')}]});
  B.push({t: 'h3', text: '4. Défi'}, {t: 'p', runs: [{text: f.defi}]});
  if (f.secu) B.push({t: 'p', runs: [{text: 'Sécurité : ', b: true, color: 'C2362B'}, {text: f.secu}]});
  return DOCX.build(B, {title: f.t, footer: footer()});
}
for (const [page, lib] of Object.entries(F1_LIBS)) KIT_VIEWS[page] = () => viewFiche1(lib);
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.dataset.act === 'f1-word'){ const f = FICHES1[t.dataset.lib]; await downloadBlob(fileSlug(f.t) + '.docx', await fiche1Docx(f)); }
  else if (t.dataset.act === 'f1-print'){ const el = document.querySelector('.fiche1'); if (!el) return; el.classList.add('printme'); document.body.classList.add('printing'); const done = () => { el.classList.remove('printme'); document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); }; window.addEventListener('afterprint', done); window.print(); }
});

/* =====================================================================
   Kit École v2 : familles (menu de gauche), sous-familles (onglets),
   rubriques (onglets en dessous), accueil convivial
   ===================================================================== */
SECTIONS.splice(0, SECTIONS.length,
  {id: 'home', label: 'Accueil', short: 'Accueil', pages: [['accueil', 'Accueil']]},
  {id: 'sed', label: 'Sédentarité', short: 'Sédentarité', pages: [
    ['s-routines', 'Routines & pauses actives'],
    ['u-teams', 'Challenge pas', null, 'Choix des équipes'], ['u-compose', 'Composer les équipes', 'u-teams'], ['p-challenges', 'Paramétrage des challenges', 'u-teams'], ['pas', 'Saisie des pas', 'u-teams'], ['k-feuilles', 'Feuilles à lecture automatique', 'u-teams'], ['classement', 'Résultats', 'u-teams'], ['podium', 'Animations et vidéo MP4', 'u-teams'], ['historique', 'Historique', 'u-teams'], ['medailles', 'Médailles', 'u-teams']]},
  {id: 'apqs', label: 'APQ & sports', short: 'APQ & sports', pages: [
    ['a-recre', 'Récrés actives'], ['a-apq', 'Séances APQ'], ['apq', 'Générateur APQ', 'a-apq'], ['apq-videos', 'Vidéos minutes actives', 'a-apq'],
    ['a-sport', 'Séances sport'], ['seances', 'Générateur de séances', 'a-sport'], ['a-cycles', 'Cycles complets'], ['cycles', 'Planificateur de cycle', 'a-cycles'], ['srav', 'Savoir rouler à vélo', 'a-cycles']]},
  {id: 'prev', label: 'Prévention santé', short: 'Santé', pages: [
    ['h-tests', 'Tests', null, 'Bibliothèque de tests'], ['h-tests-imp', 'Impression et lecture', 'h-tests'], ['h-tests-res', 'Résultats', 'h-tests'],
    ['h-nutri', 'Nutrition', null, 'Fiches leçons et exercices'], ['h-nutri-q', 'Quiz', 'h-nutri'], ['h-nutri-r', 'Compilation des résultats', 'h-nutri'],
    ['h-sed', 'Sédentarité', null, 'Fiches leçons et exercices'], ['h-sed-q', 'Quiz', 'h-sed'], ['h-sed-r', 'Compilation des résultats', 'h-sed'],
    ['h-ecran', 'Addiction aux écrans', null, 'Fiches leçons et exercices'], ['h-ecran-q', 'Quiz', 'h-ecran'], ['h-ecran-r', 'Compilation des résultats', 'h-ecran'],
    ['h-mental', 'Santé mentale', null, 'Fiches leçons et exercices'], ['h-mental-q', 'Quiz', 'h-mental'], ['h-mental-r', 'Compilation des résultats', 'h-mental']]},
  {id: 'defi', label: 'Défis & challenges', short: 'Défis', pages: [
    ['d-pas', 'Challenge pas'], ['d-cal', 'Défis calendrier'], ['d-coop', 'Défis coopération'],
    ['d-inter', 'Défis inter-écoles', null, 'Choix des défis'], ['d-inter-r', 'Résultats et badges', 'd-inter'],
    ['d-cc2s', 'Défi CC2S', null, 'Inscription'], ['d-cc2s-r', 'Résultats en cours', 'd-cc2s']]},
  {id: 'inter', label: 'Interdisciplinaires', short: 'Interdisc.', pages: [
    ['routines', 'Routines école'], ['i-jeux', 'Jeux interdisciplinaires & AP'], ['apq-maths', 'Défis maths à projeter', 'i-jeux'], ['apq-ang', 'Défis anglais à projeter', 'i-jeux'],
    ['i-lecons', 'Leçons interdisciplinaires AP', null, 'Bibliothèque'], ['i-fr', 'Générateurs par discipline', 'i-lecons'], ['i-maths', 'Mathématiques', 'i-lecons'], ['i-ang', 'Anglais', 'i-lecons'], ['i-svt', 'SVT', 'i-lecons'], ['i-hist', 'Histoire', 'i-lecons'], ['i-geo', 'Géographie', 'i-lecons'], ['i-emc', 'EMC', 'i-lecons'], ['i-arts', 'Arts', 'i-lecons'], ['i-mus', 'Musique', 'i-lecons']]},
  {id: 'admin', label: 'Administration', short: 'Admin.', pages: [
    ['u-players', 'Gestion utilisateurs', null, 'Élèves'], ['comptes', 'Comptes et codes', 'u-players'], ['k-acces', 'Accès utilisateurs', 'u-players'], ['m-physio', 'Données physio et tests (anonymes)', 'u-players'],
    ['k-design', 'Interface', null, 'Logo et couleurs'], ['r-boutons', 'Boutons d’accès rapide', 'k-design'], ['params', 'Réglages', 'k-design'], ['programmes', 'Programmes scolaires', 'k-design'],
    ['sauv', 'Sauvegarde & restauration'], ['rgpd', 'RGPD et sécurité', null, 'Données personnelles'], ['securite', 'Sécurité', 'rgpd'], ['confid', 'Confidentialité', 'rgpd'],
    ['m-valid', 'Validation des fiches'], ['m-deploy', 'Environnements', null, 'Test, recette, production'], ['k-dev', 'Clients et modules', 'm-deploy']]}
);
ALL_PAGES.splice(0, ALL_PAGES.length, ...SECTIONS.flatMap(sc => sc.pages.map(p => p[0])), 'moi', 'profil');
const V2_SHARED = ['s-routines', 'a-recre', 'a-apq', 'a-sport', 'a-cycles', 'h-tests', 'h-tests-res', 'h-nutri', 'h-nutri-q', 'h-sed', 'h-sed-q', 'h-ecran', 'h-ecran-q', 'h-mental', 'h-mental-q', 'd-pas', 'd-cal', 'd-coop', 'd-inter-r', 'd-cc2s-r', 'i-jeux', 'i-lecons'];
ALLOW.referent.push(...V2_SHARED, 'h-tests-imp', 'h-nutri-r', 'h-sed-r', 'h-ecran-r', 'h-mental-r');
ALLOW.lecteur.push(...V2_SHARED);
Object.assign(IC, {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  sed: '<circle cx="12" cy="4" r="2"/><path d="M12 7v6l4 7M12 13l-4 7M7 10h10"/>',
  apqs: '<circle cx="14" cy="4.5" r="2"/><path d="M9 21l3-6 3 2v4M7 12l3-4 4 1 3 3M12 15l-2-4"/>',
  prev: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M7 12h3l1.5-2.5 2 4.5 1.5-2h2"/>',
  defi: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
  inter: '<path d="M4 5h7v14H4zM13 5h7v14h-7"/><circle cx="16.5" cy="12" r="2.5"/>',
  admin: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'
});
Object.assign(SEC_COL, {home: '#1E4FD8', sed: '#8E5BD0', apqs: '#FF8A1F', prev: '#E5486B', defi: '#F5B700', inter: '#14A38B', admin: '#4A5E6E'});
Object.assign(MODULES, {sed: 'Sédentarité', apqs: 'APQ & sports', prev: 'Prévention santé', defi: 'Défis & challenges', inter: 'Interdisciplinaires'});
['ap', 'eps', 'challenge', 'sante'].forEach(k => delete MODULES[k]);
ADMIN_ONLY.push('m-valid', 'm-deploy', 'rgpd', 'sauv');
const DEV_PAGES = ['k-dev', 'm-deploy', 'm-valid'];
tabsFor = (f => () => { let t = f(); if (OFFLINE) t = t.filter(x => OFF_PAGES.includes(x[0])); if (!studentMode() && !isDev()) t = t.filter(x => !DEV_PAGES.includes(x[0])); return t; })(tabsFor);

/* ---- Accueil ---- */
const FAM_DESC = {sed: 'Routines, pauses actives, challenge de pas', apqs: 'Récrés actives, séances APQ et sport, cycles', prev: 'Tests, nutrition, écrans, santé mentale', defi: 'Calendrier, coopération, inter-écoles, CC2S', inter: 'Routines école, jeux et leçons', admin: 'Utilisateurs, interface, sauvegardes'};
function chFrameSchool(){
  const tt = allTeamTotals().filter(x => x.n).sort((a, b) => b.coef - a.coef), max = Math.max(1, ...tt.map(x => x.coef));
  if (!tt.length) return `<div class="hframe"><h2>Challenge de pas</h2><p class="muted">Aucune équipe pour l’instant.</p><button class="btn ghost sm" data-act="tab" data-tab="u-teams">Créer les équipes</button></div>`;
  return `<div class="hframe"><h2>Challenge de pas <small class="muted">classement des équipes</small></h2><ol class="hrank">${tt.slice(0, 6).map((x, i) => `<li><span class="hpos p${i + 1}">${i + 1}</span><span class="hname">${esc(x.t.name)}</span><span class="hbar"><i style="width:${(x.coef / max * 100).toFixed(1)}%;background:${esc(x.t.color || '#6F93FF')}"></i></span><b>${fi(x.coef)}</b></li>`).join('')}</ol>
  <div class="row"><button class="btn sm" data-act="tab" data-tab="pas">Saisir les pas</button><button class="btn ghost sm" data-act="tab" data-tab="classement">Tous les résultats</button></div></div>`;
}
function chFrameCC2S(){
  const d = (typeof cc2sHome === 'function') ? cc2sHome() : null;
  return `<div class="hframe"><h2>Challenge des écoles <small class="muted">défi CC2S</small></h2>${d || '<p class="muted">L’école n’est inscrite à aucun défi CC2S pour l’instant.</p><button class="btn ghost sm" data-act="tab" data-tab="d-cc2s">Voir les défis proposés</button>'}</div>`;
}
viewLauncher = (f => () => {
  if (studentMode()) return f();
  const tabs = new Set(tabsFor().map(t => t[0]));
  const fams = SECTIONS.filter(sc => sc.id !== 'home').map(sc => { const pg = sc.pages.find(p => tabs.has(p[0])); if (!pg) return '';
    return `<button class="famtile" data-act="sec" data-sec="${sc.id}" style="--c:${SEC_COL[sc.id]}"><span class="famic"><svg viewBox="0 0 24 24" aria-hidden="true">${IC[sc.id]}</svg></span><strong>${esc(sc.label)}</strong><small>${esc(FAM_DESC[sc.id] || '')}</small></button>`; }).join('');
  return `${OFFLINE ? '<div class="offbar">Mode hors ligne : accès rapide, bibliothèques et fiches enregistrées sur cet appareil.</div>' : ''}
  <div class="hgrid"><section class="hbox hquick">${quickBar() || '<h2>Accès rapide</h2><p class="muted">Réglez vos boutons dans Administration › Interface.</p>'}</section>
  <section class="hbox hfam"><h2>Les familles</h2><div class="famgrid">${fams}</div></section>
  ${OFFLINE ? '' : `<section class="hbox">${chFrameSchool()}</section><section class="hbox">${chFrameCC2S()}</section>`}</div>`;
})(viewLauncher);
/* cadre de couleur de la famille autour de l'onglet actif et de son contenu */
function applyFam(){
  const app = $('#app'), sub = $('#subtabs'); if (!app || !sub) return;
  const sc = SECTIONS.find(s => s.pages.some(p => p[0] === ui.tab)), on = !studentMode() && !sub.hidden && sub.children.length > 0;
  app.style.setProperty('--fam', (sc && SEC_COL[sc.id]) || 'var(--accent)');
  app.classList.toggle('framed', on);
  const first = sub.querySelector('[data-tab]'); app.classList.toggle('first-on', !!(on && first && first.getAttribute('aria-current') === 'page'));
}
render = (f => (...a) => { const r = f(...a); try { applyFam(); } catch(e){} return r; })(render);

/* =====================================================================
   Bibliothèques : barre de recherche, filtres (pastilles avec ×), tri,
   liste à gauche, fiche détaillée à droite, validation, hors ligne
   ===================================================================== */
const NIVS = ['PS', 'MS', 'GS', 'CP', 'CE1', 'CE2', 'CM1', 'CM2', '6e', '5e', '4e', '3e'];
const CYC_NIVS = {mat: ['PS', 'MS', 'GS'], c2: ['CP', 'CE1', 'CE2'], c3: ['CM1', 'CM2', '6e'], c4: ['5e', '4e', '3e']};
const nivsOf = it => it.niv || (it.cyc || []).flatMap(c => CYC_NIVS[c] || []);
const MAT_TAGS = {aucun: 'Sans matériel', plots: 'Plots', balles: 'Balles, ballons', cerceaux: 'Cerceaux', craie: 'Craie', foulards: 'Foulards', cordes: 'Cordes', bancs: 'Bancs, tapis', ardoises: 'Ardoises, cartes', chrono: 'Chronomètre', velo: 'Vélos'};
const LIEUX = {classe: 'Classe', cour: 'Cour', salle: 'Salle, préau', gymnase: 'Gymnase', exterieur: 'Extérieur'};
const LIB_TYPES = {routine: 'Routine / pause active', recre: 'Récré active', apq: 'Séance APQ', sport: 'Séance sport', cycle: 'Cycle complet', test: 'Test', lecon: 'Fiche leçon et exercices', quiz: 'Quiz', coop: 'Défi coopération', ijeu: 'Jeu interdisciplinaire & AP', ilecon: 'Leçon interdisciplinaire AP'};
const LIB = [];   // rempli par data.js
const libItem = id => LIB.find(x => x.id === id);

/* ---- Validation (base interface, sinon local) ---- */
let VALID = {};
try { VALID = JSON.parse(localStorage.getItem('kit-valid-cache') || '{}'); } catch(e){}
const isValid = id => !!(VALID[id] && VALID[id].v);
function setValidLocal(map){ VALID = map; try { localStorage.setItem('kit-valid-cache', JSON.stringify(map)); } catch(e){} }

/* ---- Fiches enregistrées pour le hors ligne ---- */
const offList = () => { try { return JSON.parse(localStorage.getItem('kit-offline-fiches') || '[]'); } catch(e){ return []; } };
const offSave = l => { try { localStorage.setItem('kit-offline-fiches', JSON.stringify(l)); } catch(e){} };

/* ---- Vue bibliothèque générique ---- */
ui.lb = {};
const SORTS = {az: 'Titre A → Z', dur: 'Durée croissante', valid: 'Validées d’abord'};
function lbState(key, preset){ return ui.lb[key] = ui.lb[key] || Object.assign({q: '', f: {}, sort: 'valid', sel: ''}, preset || {}); }
function viewLibrary(key, o){
  const z = lbState(key, o.preset), types = o.types, all = LIB.filter(it => types.includes(it.type) && (!o.theme || it.theme === o.theme) && (!OFFLINE || offList().includes(it.id)));
  if (OFFLINE && !all.length) return '<div class="empty"><strong>Aucune fiche enregistrée pour le hors ligne</strong>Une fois en ligne, ouvrez une fiche et cliquez sur « Enregistrer hors ligne ».</div>';
  const q = norm(z.q || ''), F = z.f;
  let L = all.filter(it => (!F.type || it.type === F.type) && (!F.niv || nivsOf(it).includes(F.niv)) && (!F.mat || (F.mat === 'aucun' ? (it.mats || []).every(m => m === 'aucun' || m === 'craie') : (it.mats || []).includes(F.mat))) && (!F.lieu || (it.lieux || []).includes(F.lieu)) && (!F.dur || (it.min || 0) <= +F.dur)
    && (!q || norm([it.t, it.resume, it.consigne, (it.dispo || []).join(' ')].join(' ')).includes(q)));
  L.sort((a, b) => z.sort === 'az' ? a.t.localeCompare(b.t, 'fr') : z.sort === 'dur' ? (a.min || 0) - (b.min || 0) : (isValid(b.id) - isValid(a.id)) || a.t.localeCompare(b.t, 'fr'));
  if (!z.sel || !L.some(x => x.id === z.sel)) z.sel = (L[0] || {}).id || '';
  const sel = libItem(z.sel), typeSet = [...new Set(all.map(x => x.type))], mats = [...new Set(all.flatMap(x => x.mats || []))], lieux = [...new Set(all.flatMap(x => x.lieux || []))];
  const opt = (k, v, l) => `<option value="${v}" ${String(F[k] || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
  const chips = Object.entries(F).filter(([, v]) => v).map(([k, v]) => `<span class="fchip">${esc(k === 'type' ? LIB_TYPES[v] : k === 'mat' ? MAT_TAGS[v] : k === 'lieu' ? LIEUX[v] : k === 'dur' ? '≤ ' + v + ' min' : v)}<button data-act="lb-unf" data-key="${key}" data-k="${k}" aria-label="Retirer ce filtre">×</button></span>`).join('');
  return `${o.intro ? `<p class="muted lbintro">${o.intro}</p>` : ''}
  <div class="lbbar" role="search"><input class="in lbq" type="search" data-lbq="${key}" placeholder="Rechercher une fiche…" value="${esc(z.q)}" aria-label="Rechercher">
    ${typeSet.length > 1 ? `<select class="in" data-lbf="${key}" data-k="type" aria-label="Type">${opt('type', '', 'Tous les types')}${typeSet.map(t => opt('type', t, LIB_TYPES[t])).join('')}</select>` : ''}
    <select class="in" data-lbf="${key}" data-k="niv" aria-label="Niveau de classe">${opt('niv', '', 'Tous niveaux')}${NIVS.map(n => opt('niv', n, n)).join('')}</select>
    ${mats.length ? `<select class="in" data-lbf="${key}" data-k="mat" aria-label="Matériel">${opt('mat', '', 'Tout matériel')}${['aucun', ...mats.filter(m => m !== 'aucun')].map(m => opt('mat', m, MAT_TAGS[m] || m)).join('')}</select>` : ''}
    ${lieux.length > 1 ? `<select class="in" data-lbf="${key}" data-k="lieu" aria-label="Lieu">${opt('lieu', '', 'Tous lieux')}${lieux.map(l => opt('lieu', l, LIEUX[l] || l)).join('')}</select>` : ''}
    <select class="in" data-lbf="${key}" data-k="dur" aria-label="Durée">${opt('dur', '', 'Toute durée')}${[5, 10, 20, 45].map(d => opt('dur', d, '≤ ' + d + ' min')).join('')}</select>
    <select class="in" data-lbs="${key}" aria-label="Trier">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}" ${z.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  ${chips ? `<div class="fchips">${chips}<button class="link" data-act="lb-clear" data-key="${key}">Tout effacer</button></div>` : ''}
  <p class="muted lbcount">${L.length} fiche${L.length > 1 ? 's' : ''}${all.some(x => !isValid(x.id)) ? ' · version de démonstration : 3 fiches par bibliothèque, à valider' : ''}</p>
  <div class="lbwrap"><ul class="lblist" role="listbox" aria-label="Fiches">${L.map(it => { const ok = isValid(it.id); return `<li><button class="lbrow ${z.sel === it.id ? 'on' : ''} ${ok ? '' : 'nv'}" data-act="lb-sel" data-key="${key}" data-id="${it.id}" role="option" aria-selected="${z.sel === it.id}">
      <span class="lbtop"><strong>${esc(it.t)}</strong>${ok ? '<span class="vok">Validée</span>' : '<span class="vno">Non validée</span>'}</span><span class="lbres">${esc(it.resume || '')}</span>
      <span class="ktags"><span class="tag">${esc(LIB_TYPES[it.type])}</span>${(it.cyc || []).map(c => `<span class="tag">${CYC_S[c]}</span>`).join('')}${it.min ? `<span class="tag">${it.min} min</span>` : ''}${offList().includes(it.id) ? '<span class="tag off">hors ligne</span>' : ''}</span></button></li>`; }).join('') || '<li class="empty"><strong>Aucune fiche</strong>Changez la recherche ou les filtres.</li>'}</ul>
  <div class="lbdetail">${sel ? libDetail(sel) : ''}</div></div>`;
}
function libDetail(it){
  const ok = isValid(it.id), saved = offList().includes(it.id);
  const actions = `<div class="row lbact"><button class="btn gold sm" data-act="lb-print">Imprimer</button><button class="btn ghost sm" data-act="lb-word" data-id="${it.id}">Word</button>
    ${it.type === 'quiz' ? `<button class="btn ghost sm" data-act="lq-pdf" data-id="${it.id}">Quiz PDF</button><button class="btn ghost sm" data-act="qz-rep" data-id="${it.id}">Fiches réponses (PDF)</button>` : ''}
    ${it.type === 'test' ? `<button class="btn ghost sm" data-act="ts-pdf" data-id="${it.id}">Feuilles PDF</button>` : ''}
    ${it.type === 'coop' ? `<button class="btn ghost sm" data-act="cp-pdf" data-id="${it.id}">Consigne + feuille de score (PDF)</button>` : ''}
    <button class="btn ghost sm" data-act="lb-off" data-id="${it.id}" aria-pressed="${saved}">${saved ? '✓ Disponible hors ligne' : 'Enregistrer hors ligne'}</button>
    ${isDev() && !OFFLINE ? `<button class="btn ${ok ? 'ghost' : 'gold'} sm" data-act="lb-valid" data-id="${it.id}">${ok ? 'Retirer la validation' : 'Valider cette fiche'}</button>` : ''}</div>`;
  return `<div class="${ok ? '' : 'nvd'}">${ok ? '' : '<div class="nvbanner">Non validée : en attente de validation par l’administrateur</div>'}${actions}${ficheBody(it)}</div>`;
}
function ficheBody(it){
  if (it.type === 'quiz') return quizHTML(it);
  if (it.type === 'test') return testHTML(it);
  if (it.type === 'cycle') return cycleHTML(it);
  return fiche1HTML(Object.assign({lib: LIB_TYPES[it.type], n: it.n || '', dur: it.dur || (it.min ? it.min + ' min' : ''), lieu: it.lieu || (it.lieux || []).map(l => LIEUX[l]).join(', '), mat: it.mat || (it.mats || []).map(m => MAT_TAGS[m]).join(', '), but: it.but || it.resume, cyc: it.cyc || []}, it));
}
async function ficheDocx(it){
  if (it.type === 'quiz') return quizDocx(it);
  if (it.type === 'test') return testDocx(it);
  if (it.type === 'cycle') return cycleDocx(it);
  return fiche1Docx(Object.assign({lib: LIB_TYPES[it.type], n: it.n || '', dur: it.dur || (it.min ? it.min + ' min' : ''), lieu: it.lieu || (it.lieux || []).map(l => LIEUX[l]).join(', '), mat: it.mat || (it.mats || []).map(m => MAT_TAGS[m]).join(', '), but: it.but || it.resume, cyc: it.cyc || []}, it));
}
document.addEventListener('input', e => { const t = e.target; if (t && t.dataset && t.dataset.lbq){ ui.lb[t.dataset.lbq].q = t.value; clearTimeout(ui.lbT); ui.lbT = setTimeout(() => { const pos = t.selectionStart; render(); const n = document.querySelector(`[data-lbq="${t.dataset.lbq}"]`); if (n){ n.focus(); try { n.setSelectionRange(pos, pos); } catch(err){} } }, 250); } });
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.lbf){ ui.lb[t.dataset.lbf].f[t.dataset.k] = t.value; render(); }
  else if (t.dataset.lbs){ ui.lb[t.dataset.lbs].sort = t.value; render(); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const d = t.dataset;
  switch (d.act){
    case 'lb-sel': ui.lb[d.key].sel = d.id; render(); if (innerWidth < 900){ const el = document.querySelector('.lbdetail'); if (el) el.scrollIntoView({behavior: 'smooth'}); } break;
    case 'lb-unf': ui.lb[d.key].f[d.k] = ''; render(); break;
    case 'lb-clear': ui.lb[d.key].f = {}; ui.lb[d.key].q = ''; render(); break;
    case 'lb-word': { const it = libItem(d.id); await downloadBlob(fileSlug(it.t) + '.docx', await ficheDocx(it)); break; }
    case 'lb-print': { const el = document.querySelector('.lbdetail .fiche1'); if (!el) break; el.classList.add('printme'); document.body.classList.add('printing'); const done = () => { el.classList.remove('printme'); document.body.classList.remove('printing'); removeEventListener('afterprint', done); }; addEventListener('afterprint', done); print(); break; }
    case 'lb-off': { const l = offList(); offSave(l.includes(d.id) ? l.filter(x => x !== d.id) : [...l, d.id]); render(); break; }
    case 'lb-valid': await toggleValid(d.id); render(); break;
  }
});

/* =====================================================================
   Contenu des bibliothèques (version de démonstration : 3 fiches par
   bibliothèque) + modèles de schémas
   ===================================================================== */
const SCH2 = (() => {
  const {pl, ar, tx, plot, ball, hoop, C} = SV, L = SV.L;
  const desk = (x, y) => `<rect x="${x - 26}" y="${y - 12}" width="52" height="24" rx="4" fill="#D9C2A3" stroke="#A8865F"/>`;
  const board = `<rect x="150" y="18" width="260" height="20" rx="3" fill="#2E4A3C"/>${tx(280, 33, 'TABLEAU', 11, '#fff')}`;
  return {
    classe: (o = {}) => { let s = board; const rows = [90, 160, 230], cols = [110, 230, 350, 470];
      rows.forEach(y => cols.forEach(x => { s += desk(x, y); if (o.pairs) s += pl(x - 14, y + 24, C.b) + pl(x + 14, y + 24, C.r) + `<path d="M${x - 4} ${y + 24}h8" stroke="${C.ink}" stroke-width="2"/>`; else s += pl(x, y + 25, C.b); }));
      if (o.meneur) s += pl(280, 58, C.l, 'M');
      if (o.corners) { const cs = [[40, 60], [520, 60], [40, 270], [520, 270]]; o.corners.forEach((l, i) => { s += `<rect x="${cs[i][0] - 30}" y="${cs[i][1] - 16}" width="60" height="32" rx="8" fill="${[C.b, C.r, C.v, C.o][i]}" opacity=".85"/>` + tx(cs[i][0], cs[i][1] + 4, l, 10.5, '#fff'); }); s += ar(230, 186, 70, 252, 6) + ar(350, 186, 490, 76, -6); }
      return SV.svg(s, o.pairs ? [L.eleve, L.autre, [desk(6, 0).replace(/x="-20" y="-12" width="52" height="24"/, ''), 'Table']] : [L.eleve, ...(o.meneur ? [L.chasseur.slice(0, 1).concat(['Meneur'])] : []), ...(o.corners ? [L.fleche] : [])]); },
    cercle: (o = {}) => { let s = ''; const n = 12; for (let i = 0; i < n; i++){ const a = i / n * 6.283; s += pl(280 + Math.cos(a) * 170, 150 + Math.sin(a) * 105, C.b); } s += pl(280, 150, C.l, 'M') + tx(280, 182, o.centre || 'meneur', 11);
      if (o.ballon) s += ball(296, 140); return SV.svg(s, [L.eleve, [L.chasseur[0], 'Meneur']]); },
    marelle: () => { let s = ''; const sq = (x, y, n) => `<rect x="${x}" y="${y}" width="44" height="44" fill="#fff" stroke="${C.g}" stroke-width="2"/>` + tx(x + 22, y + 28, n, 14, C.ink);
      s += sq(250, 220, 1) + sq(250, 176, 2) + sq(250, 132, 3) + sq(228, 88, 4) + sq(272, 88, 5) + sq(250, 44, 6) + `<path d="M250 44 a22 22 0 0 1 44 0" fill="#fff" stroke="${C.g}" stroke-width="2"/>` + tx(272, 36, 'CIEL', 10.5);
      s += pl(272, 286, C.b) + ar(272, 274, 272, 236) + ball(320, 150) + tx(360, 154, 'palet', 11, C.g, 700, 'start') + ar(300, 270, 316, 160, -6, C.ink, true);
      s += pl(130, 260, C.b) + pl(100, 260, C.b) + tx(115, 286, 'la file', 11) + `<path d="M410 60 q40 60 0 120 q-40 60 0 100" fill="none" stroke="${C.g}" stroke-width="2" stroke-dasharray="6 5"/>` + tx(460, 50, 'marelle escargot', 10.5, C.g, 400);
      return SV.svg(s, [L.eleve, [ball(6, 0), 'Palet'], L.fleche, [`<path d="M-4 0H14" stroke="${C.ink}" stroke-width="2" stroke-dasharray="4 3"/>`, 'Lancer']]); },
    ateliers: (names) => { const pos = [[95, 80], [280, 80], [465, 80], [465, 215], [280, 215], [95, 215]].slice(0, names.length); let s = '';
      pos.forEach(([x, y], i) => { s += `<rect x="${x - 70}" y="${y - 34}" width="140" height="68" rx="10" fill="#fff" stroke="${[C.b, C.r, C.v, C.o, C.l, C.y][i]}" stroke-width="3"/>` + tx(x, y - 6, (i + 1) + ' · ' + names[i][0], 11.5, C.ink) + tx(x, y + 12, names[i][1], 10.5, C.g, 400) + pl(x - 48, y + 22, C.b).replace(/r="10"/, 'r="7"');
        if (i < pos.length - 1){ const [x2, y2] = pos[i + 1]; s += x2 !== x ? ar(x + (x2 > x ? 72 : -72), y, x2 + (x2 > x ? -72 : 72), y2) : ar(x, y + 36, x2, y2 - 36); } });
      return SV.svg(s, [L.eleve, L.fleche, [`<rect x="0" y="-6" width="14" height="12" rx="2" fill="#fff" stroke="${C.b}" stroke-width="2"/>`, 'Atelier']]); },
    zone: (o = {}) => { let s = `<rect x="40" y="30" width="480" height="236" rx="6" fill="none" stroke="#fff" stroke-width="4"/>`; const pts = [[110, 80], [200, 120], [300, 70], [420, 100], [470, 200], [360, 220], [250, 200], [140, 210], [90, 150], [330, 150]];
      pts.forEach(([x, y], i) => { s += pl(x, y, o.teams && i % 2 ? C.r : C.b); if (o.hoops) s += SV.hoop(x + 26, y + 10, 13); });
      (o.chasers || []).forEach(([x, y]) => s += pl(x, y, C.l, 'C'));
      if (o.ball) s += ball(214, 110) + ar(214, 110, 286, 80, -10, C.ink, true) + ar(300, 80, 410, 96, -8, C.ink, true);
      if (o.capt) s += `<rect x="40" y="118" width="40" height="60" fill="${C.b}" opacity=".2"/><rect x="480" y="118" width="40" height="60" fill="${C.r}" opacity=".2"/>` + pl(60, 148, C.b, 'C') + pl(500, 148, C.r, 'C');
      return SV.svg(s, [L.eleve, ...(o.teams ? [L.autre] : []), ...(o.chasers ? [L.chasseur] : []), ...(o.hoops ? [L.cerceau] : []), ...(o.ball ? [L.balle] : [])]); }
  };
})();
const FI2 = (o) => Object.assign({cyc: ['c2', 'c3'], mats: ['aucun'], lieux: ['classe'], min: 10, vjeu: [], vreg: [], dispo: []}, o);
const FROM1 = (k, o) => FI2(Object.assign({}, FICHES1[k], {resume: FICHES1[k].but}, o));
LIB.push(
  /* --- Sédentarité › routines & pauses actives --- */
  FI2({id: 'rt-meteo', type: 'routine', t: 'La météo du corps', resume: 'Pause active de 3 minutes debout à côté de sa chaise, guidée par la météo.', cyc: ['mat', 'c2', 'c3'], min: 3, n: 'Classe entière', dur: '3 min', but: 'Se remettre en mouvement après un temps assis.',
    dispo: ['Chaque élève debout à côté de sa chaise, chaise rentrée.', 'L’enseignant face à la classe annonce la météo.'], consigne: 'Écoute la météo et fais le geste : soleil, pluie, vent ou orage.',
    vjeu: [['Météo', ['soleil : s’étirer bras en l’air', 'pluie : tapoter les cuisses', 'vent : moulinets de bras', 'orage : sauter sur place', 'neige : s’accroupir tout doucement']], ['Rythme', ['lent', 'rapide', 'enchaînement de 3 météos']], ['Meneur', ['l’enseignant', 'un élève', 'une carte tirée au sort']]],
    vreg: ['Classe agitée : finir par le soleil et 3 grandes respirations.', 'Classe endormie : enchaîner orage et vent.'], defi: 'Enchaîner 5 météos annoncées très vite sans se tromper de geste.', secu: 'Espace dégagé autour de chaque élève, sacs rangés.', schema: () => SCH2.classe()}),
  FI2({id: 'rt-miroir', type: 'routine', t: 'Le miroir à deux', resume: 'Par deux face à face, l’un fait des gestes lents, l’autre les reproduit.', cyc: ['mat', 'c2', 'c3', 'c4'], min: 3, n: 'Binômes', dur: '3 min', but: 'Bouger en douceur, se concentrer, coopérer.',
    dispo: ['Les élèves par deux, debout face à face entre les tables.', 'Un élève « guide », l’autre « miroir » ; on échange au signal.'], consigne: 'Fais les mêmes gestes que ton camarade, au même moment, comme dans un miroir.',
    vjeu: [['Gestes', ['bras seulement', 'bras et jambes', 'tout le corps', 'sur une jambe']], ['Vitesse', ['très lente', 'normale']], ['Musique', ['sans', 'calme', 'rythmée']]], vreg: ['Le miroir n’arrive pas à suivre : le guide ralentit.', 'Binôme trop à l’aise : on ajoute l’équilibre sur un pied.'],
    defi: 'Garder le miroir parfait pendant 1 minute sans un mot.', schema: () => SCH2.classe({pairs: true})}),
  FI2({id: 'rt-coins', type: 'routine', t: 'Les 4 coins de la classe', resume: 'Chaque coin de la classe correspond à un exercice ; on change de coin au signal.', cyc: ['c2', 'c3', 'c4'], min: 5, mats: ['ardoises'], n: 'Classe en 4 groupes', dur: '5 min', but: 'Renforcer ses muscles et accélérer son cœur en 5 minutes.',
    dispo: ['Une affiche par coin : squats, sauts, gainage, montées de genoux.', 'La classe en 4 groupes, un groupe par coin.', 'Toutes les 45 secondes, chaque groupe tourne d’un coin.'], consigne: 'Fais l’exercice de ton coin jusqu’au signal, puis va au coin suivant.',
    vjeu: [['Exercices', ['10 squats', '10 sauts écarts', '20 s de gainage', '20 montées de genoux', 'chaise contre le mur']], ['Temps', ['30 s', '45 s', '1 min']], ['Choix du coin', ['dans l’ordre', 'au dé']]], vreg: ['Élève fatigué : il fait la moitié des répétitions.', 'Groupe en avance : il ajoute 5 répétitions.'],
    defi: 'Faire les 4 coins deux fois de suite sans s’arrêter.', secu: 'Chemin libre entre les tables ; pas de course dans la classe.', lieux: ['classe'], schema: () => SCH2.classe({corners: ['SQUATS', 'SAUTS', 'GAINAGE', 'GENOUX']})}),
  /* --- APQ & sports › récrés actives --- */
  FROM1('recre', {id: 'rc-mur', type: 'recre', mats: ['balles', 'craie'], lieux: ['cour'], min: 15}),
  FI2({id: 'rc-marelle', type: 'recre', t: 'Marelles géantes', resume: 'Marelle classique et marelle escargot tracées à la craie, en autonomie.', cyc: ['mat', 'c2', 'c3'], mats: ['craie'], lieux: ['cour'], min: 15, n: '2 à 6 par marelle', dur: 'Toute la récré', but: 'Sauter à cloche-pied, viser, compter.',
    dispo: ['Une marelle de 1 à 6 (plus le ciel) et une marelle escargot tracées à la craie.', 'Un palet (sac lesté) par marelle ; les joueurs en file.'], consigne: 'Lance le palet dans la bonne case, saute jusqu’au ciel et reviens sans marcher sur les lignes.',
    vjeu: [['Sauts', ['cloche-pied', 'pieds joints', 'en alternant les pieds']], ['Cases', ['nombres', 'tables de 2', 'mots en anglais']], ['Palet', ['sac lesté', 'caillou plat', 'bouchon']]], vreg: ['Petits : on peut poser les deux pieds dans les doubles cases.', 'Grands : interdit de poser le palet de la main, on le pousse du pied.'],
    defi: 'Faire toute la marelle de 1 à 6 sans erreur.', schema: () => SCH2.marelle()}),
  FI2({id: 'rc-cerceaux', type: 'recre', t: 'Défis cerceaux', resume: 'Zone de cerceaux en libre-service avec des défis de plus en plus difficiles.', cyc: ['mat', 'c2', 'c3'], mats: ['cerceaux'], lieux: ['cour'], min: 10, n: 'En autonomie', dur: '10 min et plus', but: 'Coordination, rythme, persévérance.',
    dispo: ['Une caisse de cerceaux près d’une zone délimitée.', 'Une affiche avec 4 défis numérotés.'], consigne: 'Choisis un défi, réussis-le 3 fois, puis passe au défi suivant.',
    vjeu: [['Défi', ['faire tourner le cerceau à la taille', 'au bras', 'le faire rouler et courir à côté', 'sauter dans des cerceaux au sol']], ['Cerceau', ['grand', 'petit']], ['À deux', ['seul', 'se passer le cerceau en roulant']]], vreg: ['Trop dur : on commence par le cerceau au bras.', 'Trop facile : on compte les tours (record).'],
    defi: 'Garder le cerceau 20 tours à la taille.', schema: () => SCH2.zone({hoops: true})}),
  /* --- APQ --- */
  FROM1('apq', {id: 'aq-relais', type: 'apq', mats: ['plots', 'balles'], lieux: ['cour', 'salle'], min: 15}),
  FI2({id: 'aq-parcours', type: 'apq', t: 'Le parcours express', resume: '5 ateliers courts enchaînés pour bouger 10 minutes sans temps mort.', cyc: ['c2', 'c3', 'c4'], mats: ['plots', 'cerceaux', 'cordes'], lieux: ['cour', 'salle'], min: 10, n: '5 groupes', dur: '10 min', but: 'Enchaîner des efforts courts et variés.',
    dispo: ['5 ateliers en boucle, un groupe par atelier.', 'Changement d’atelier toutes les 2 minutes au signal.'], consigne: 'Fais l’atelier jusqu’au signal, puis va à l’atelier suivant.',
    vjeu: [['Ateliers', ['slalom entre les plots', 'sauts dans les cerceaux', 'corde à sauter', 'gainage', 'course aller-retour']], ['Temps', ['1 min', '2 min']], ['Musique', ['sans', 'en musique, on change quand elle s’arrête']]], vreg: ['Groupe en difficulté : moins de plots, cerceaux plus serrés.', 'Groupe à l’aise : on compte les passages réussis.'],
    defi: 'Faire le tour complet des 5 ateliers deux fois.', schema: () => SCH2.ateliers([['SLALOM', 'entre les plots'], ['CERCEAUX', 'pieds joints'], ['CORDE', 'sauts'], ['GAINAGE', '20 s'], ['ALLER-RETOUR', 'en courant']])}),
  FI2({id: 'aq-jacques', type: 'apq', t: 'Jacques a dit sportif', resume: 'Consignes motrices données par un meneur : on n’obéit que si « Jacques a dit ».', cyc: ['mat', 'c2', 'c3'], mats: ['aucun'], lieux: ['classe', 'cour', 'salle'], min: 5, n: 'Classe entière', dur: '5 min', but: 'Bouger, écouter, réagir.',
    dispo: ['Les élèves en cercle ou dispersés, face au meneur.', 'Chacun a assez de place pour lever les bras sans toucher son voisin.'], consigne: 'Fais le geste seulement si le meneur dit « Jacques a dit ».',
    vjeu: [['Gestes', ['sauter', 'toucher ses pieds', 'tourner', 's’asseoir', 'cloche-pied']], ['Langue', ['français', 'anglais : Simon says']], ['Meneur', ['adulte', 'élève']]], vreg: ['Celui qui se trompe fait 3 sauts et revient dans le jeu.', 'Les plus rapides deviennent meneurs.'],
    defi: 'Rester dans le jeu pendant 10 consignes de suite.', schema: () => SCH2.cercle()}),
  /* --- séances sport --- */
  FROM1('jeux', {id: 'sp-epervier', type: 'sport', mats: ['plots'], lieux: ['cour', 'gymnase'], min: 15}),
  FI2({id: 'sp-capitaines', type: 'sport', t: 'La balle aux capitaines', resume: 'Jeu collectif de passes : on marque en passant le ballon à son capitaine.', cyc: ['c2', 'c3', 'c4'], mats: ['balles', 'plots'], lieux: ['cour', 'gymnase'], min: 20, n: '2 équipes de 5 à 8', dur: '20 min', but: 'Faire des passes, se démarquer, défendre sans contact.',
    dispo: ['Terrain de 20 × 15 m, une zone de 2 × 3 m à chaque bout.', 'Un capitaine dans la zone de chaque équipe ; les autres joueurs sur le terrain.'], consigne: 'Fais des passes à ton équipe pour donner le ballon au capitaine dans sa zone : 1 point.',
    vjeu: [['Ballon', ['ballon mousse', 'ballon de handball taille 1', 'frisbee']], ['Déplacement', ['sans marcher avec le ballon', '3 pas autorisés', 'dribble autorisé']], ['Zone', ['grande', 'petite']]], vreg: ['L’équipe qui mène de 3 points joue avec un joueur de moins.', 'Le capitaine qui marque revient sur le terrain : un autre joueur le remplace.'],
    defi: 'Marquer après au moins 5 passes réussies.', secu: 'Ballon mousse ; aucun contact, on intercepte seulement le ballon.', schema: () => SCH2.zone({teams: true, capt: true, ball: true})}),
  FI2({id: 'sp-passes10', type: 'sport', t: 'Passes à 10', resume: 'Réussir 10 passes de suite sans que l’autre équipe intercepte.', cyc: ['c2', 'c3', 'c4'], mats: ['balles'], lieux: ['cour', 'gymnase'], min: 15, n: '2 équipes de 4 à 6', dur: '15 min', but: 'Se démarquer, coopérer, faire des passes précises.',
    dispo: ['Une zone de 15 × 15 m par match.', 'Deux équipes avec chasubles ; un ballon.'], consigne: 'Faites 10 passes de suite dans votre équipe sans que le ballon tombe ou soit pris.',
    vjeu: [['Passes', ['à la main', 'au pied', 'en rebond']], ['Règle', ['interdit de rendre au passeur', 'tout le monde doit toucher le ballon']], ['Zone', ['grande', 'petite']]], vreg: ['Équipe qui gagne trop : 12 passes au lieu de 10.', 'Équipe en difficulté : 6 passes suffisent.'],
    defi: 'Réussir 3 fois les 10 passes dans le match.', secu: 'Ballon mousse ; pas de contact.', schema: () => SCH2.zone({teams: true, ball: true})}),
  /* --- défis coopération --- */
  FI2({id: 'cp-velo', type: 'coop', t: '1 heure de vélo dans la semaine', resume: 'Toute la classe cumule 1 heure de vélo (ou de vélo d’appartement) en une semaine.', cyc: ['c2', 'c3', 'c4'], mats: ['velo', 'chrono'], lieux: ['exterieur', 'cour'], min: 60, n: 'La classe', dur: '1 semaine', but: 'Coopérer pour un objectif commun, bouger hors de l’école.',
    dispo: ['Objectif de la classe : 60 minutes au total (ou plus selon l’effectif).', 'Une feuille de score affichée en classe ; chaque élève y note ses minutes.', 'À l’école, la cour sert de piste (vélo ou draisienne en maternelle).'], consigne: 'Fais du vélo et note tes minutes : tous ensemble, on atteint l’objectif de la classe.',
    vjeu: [['Activité', ['vélo', 'trottinette', 'roller', 'marche rapide']], ['Objectif', ['60 min', '2 h', '1 min par élève et par jour']], ['Lieu', ['à la maison', 'à l’école', 'les deux']]], vreg: ['Maximum 15 minutes comptées par élève et par jour : tout le monde contribue.', 'Objectif ajusté au milieu de la semaine si la classe est très en avance.'],
    defi: 'Atteindre l’objectif avant vendredi midi.', secu: 'Casque obligatoire ; à la maison sous la responsabilité des parents.', schema: () => SCH2.ateliers([['LUNDI', '… min'], ['MARDI', '… min'], ['JEUDI', '… min'], ['VENDREDI', 'total classe']])}),
  FI2({id: 'cp-squats', type: 'coop', t: 'Les 1000 squats de la classe', resume: 'La classe cumule 1000 squats, au maximum 20 par passage.', cyc: ['c2', 'c3', 'c4'], mats: ['ardoises'], lieux: ['classe', 'cour'], min: 10, n: 'La classe', dur: '1 à 5 jours', but: 'Renforcer les jambes, coopérer, compter.',
    dispo: ['Un « poste squat » dans la classe avec la feuille de score.', 'Chaque passage : au maximum 20 squats, notés aussitôt.', 'Un élève « compteur » par jour vérifie et additionne.'], consigne: 'Fais tes squats au poste (20 au plus), note-les, et aide la classe à atteindre 1000.',
    vjeu: [['Exercice', ['squats', 'sauts', 'montées de genoux', 'pompes contre le mur']], ['Objectif', ['500', '1000', '2000']], ['Passage', ['10 max', '20 max']]], vreg: ['Un élève fatigué peut faire des demi-squats qui comptent pour 1.', 'Le maximum par passage baisse à 10 si quelques élèves font tout.'],
    defi: 'Atteindre 1000 en une seule journée.', schema: () => SCH2.classe({corners: ['POSTE', 'SCORE', '', '']})}),
  FI2({id: 'cp-gainage', type: 'coop', t: 'Le gainage géant', resume: 'La classe cumule 30 minutes de gainage, au maximum 1 minute par passage.', cyc: ['c3', 'c4'], mats: ['chrono', 'bancs'], lieux: ['salle', 'gymnase'], min: 15, n: 'La classe', dur: '1 séance', but: 'Renforcer les muscles du tronc, coopérer.',
    dispo: ['4 tapis ; un élève chronométreur par tapis.', 'Chaque passage dure 1 minute au plus ; le temps est noté sur la feuille de score.'], consigne: 'Tiens le gainage le plus longtemps possible, jusqu’à 1 minute : chaque seconde compte pour la classe.',
    vjeu: [['Position', ['planche sur les avant-bras', 'sur les genoux', 'planche de côté']], ['Objectif', ['15 min', '30 min']], ['Musique', ['sans', 'avec']]], vreg: ['Difficulté : gainage sur les genoux, le temps compte pareil.', 'Facilité : on passe à la planche de côté.'],
    defi: 'Atteindre l’objectif avant la fin de la séance.', schema: () => SCH2.ateliers([['TAPIS 1', 'chrono'], ['TAPIS 2', 'chrono'], ['TAPIS 3', 'chrono'], ['TAPIS 4', 'chrono']])}),
  /* --- interdisciplinaires --- */
  FROM1('kits', {id: 'ij-relais', type: 'ijeu', mats: ['plots', 'ardoises'], lieux: ['cour', 'gymnase'], min: 20}),
  FI2({id: 'ij-tables', type: 'ijeu', t: 'La course des tables', resume: 'On annonce une multiplication, les élèves courent sur la carte-résultat.', cyc: ['c2', 'c3'], mats: ['ardoises'], lieux: ['cour', 'salle'], min: 15, n: '2 à 4 équipes', dur: '15 min', but: 'Mémoriser les tables en se déplaçant.', gen: 'tables',
    dispo: ['Des cartes-résultats posées au sol, éparpillées dans la zone.', 'Les équipes en file derrière une ligne.'], consigne: 'Écoute la multiplication et cours poser le pied sur la bonne carte.',
    vjeu: [['Opérations', ['tables de 2 à 5', 'tables de 6 à 9', 'divisions']], ['Déplacement', ['course', 'pas chassés', 'cloche-pied']], ['Langue', ['français', 'anglais']]], vreg: ['Équipe qui mène : son coureur part 2 m derrière.', 'Élève en difficulté : il a droit à son aide-mémoire.'],
    defi: 'Toute l’équipe trouve 10 résultats sans erreur.', schema: () => SCH2.zone({teams: true})}),
  FI2({id: 'ij-bingo', type: 'ijeu', t: 'Bingo bouge (anglais)', resume: 'Grille de 9 actions en anglais : on fait l’action tirée et on coche.', cyc: ['c2', 'c3', 'c4'], mats: ['ardoises'], lieux: ['classe'], min: 10, n: 'Classe entière', dur: '10 min', but: 'Comprendre des consignes en anglais en bougeant.',
    dispo: ['Chaque élève debout à côté de sa table avec sa grille de bingo.', 'L’enseignant tire les actions au hasard.'], consigne: 'Fais l’action annoncée en anglais ; si elle est sur ta grille, coche-la.',
    vjeu: [['Actions', ['jump', 'clap your hands', 'turn around', 'touch your toes', 'hop on one foot']], ['Nombre', ['once', 'three times', 'ten times']], ['Meneur', ['enseignant', 'élève']]], vreg: ['Débutants : l’action est montrée en même temps.', 'Avancés : pas de geste, seulement la parole.'],
    defi: 'Le premier qui complète une ligne fait la ligne entière en anglais.', schema: () => SCH2.classe({meneur: true})}),
  FI2({id: 'il-coeur', type: 'ilecon', t: 'Mon cœur à l’effort (SVT, maths)', resume: 'Mesurer son pouls au repos, après l’effort et après la récupération, puis tracer un graphique.', cyc: ['c3', 'c4'], mats: ['chrono'], lieux: ['classe', 'cour'], min: 45, n: 'Classe en binômes', dur: '45 min', but: 'Comprendre l’effet de l’effort sur le cœur ; lire et tracer un graphique.',
    dispo: ['Binômes : un élève mesure, l’autre court.', '3 mesures de 15 secondes : au repos, après 1 minute de course, après 2 minutes de repos.'], consigne: 'Compte les battements pendant 15 secondes, multiplie par 4, et note le résultat dans le tableau.',
    vjeu: [['Effort', ['marche rapide', 'course', 'sauts']], ['Mesure', ['au poignet', 'au cou']], ['Trace écrite', ['tableau', 'graphique en barres', 'courbe']]], vreg: ['Élève en difficulté de calcul : multiplier par 4 avec la calculatrice.', 'Élève avancé : calculer l’écart entre repos et effort.'],
    defi: 'Prévoir son pouls après 2 minutes de course, puis vérifier.', schema: () => SCH2.classe({pairs: true})}),
  FI2({id: 'il-vitesse', type: 'ilecon', t: 'Calculer sa vitesse (maths)', resume: 'Courir 30 m chronométrés puis calculer sa vitesse en m/s et en km/h.', cyc: ['c3', 'c4'], mats: ['plots', 'chrono'], lieux: ['cour'], min: 45, n: 'Groupes de 3', dur: '45 min', but: 'Relier distance, durée et vitesse ; convertir des unités.',
    dispo: ['Une piste de 30 m entre deux plots.', 'Groupes de 3 : un coureur, un chronométreur, un secrétaire.'], consigne: 'Cours 30 m, note ton temps, puis calcule ta vitesse : distance ÷ temps.',
    vjeu: [['Distance', ['20 m', '30 m', '50 m']], ['Déplacement', ['course', 'marche', 'cloche-pied']], ['Calcul', ['m/s', 'km/h']]], vreg: ['Calcul difficile : tableau de proportionnalité fourni.', 'Avancés : comparer trois déplacements.'],
    defi: 'Trouver quel déplacement est 2 fois plus lent que la course.', schema: () => FICHES1.apq.schema()}),
  FI2({id: 'il-regle', type: 'ilecon', t: 'Écrire la règle d’un jeu (français)', resume: 'Après avoir joué, les élèves rédigent la règle pour une autre classe.', cyc: ['c2', 'c3'], mats: ['aucun'], lieux: ['classe', 'cour'], min: 45, n: 'Groupes de 4', dur: '2 × 45 min', but: 'Écrire un texte prescriptif clair : but, matériel, déroulement.',
    dispo: ['Séance 1 : jouer à « L’épervier » dans la cour.', 'Séance 2 : en classe, groupes de 4 autour d’une table.'], consigne: 'Écris la règle du jeu pour qu’une autre classe puisse y jouer sans explication.',
    vjeu: [['Texte', ['liste numérotée', 'texte avec schéma', 'affiche']], ['Jeu', ['épervier', 'balle aux capitaines', 'jeu inventé']], ['Relecture', ['par un autre groupe', 'par l’enseignant']]], vreg: ['Groupe en difficulté : plan fourni (but, matériel, déroulement, fin du jeu).', 'Groupe avancé : ajouter les variantes.'],
    defi: 'Une autre classe joue avec votre règle sans poser de question.', schema: () => SCH2.classe()})
);
/* --- cycles complets --- */
LIB.push(
  {id: 'cy-hand', type: 'cycle', t: 'Handball, cycle 3 (6 séances)', resume: 'Du jeu de passes au match à effectif réduit.', cyc: ['c3'], mats: ['balles', 'plots'], lieux: ['gymnase', 'cour'], min: 45, dur: '6 × 45 min', n: 'Classe', but: 'Conserver le ballon, progresser vers la cible, marquer.',
    seances: [['Passes à 10', 'Conserver le ballon'], ['Balle aux capitaines', 'Faire progresser le ballon'], ['Le tir dans la zone', 'Tirer de loin, sans entrer dans la zone'], ['Le gardien', 'Défendre son but'], ['Match 4 contre 4', 'Appliquer les règles'], ['Tournoi', 'Jouer et arbitrer']],
    ref: 'Match à 4 contre 4 sur un demi-terrain, avec but et zone.', evalu: ['Je fais une passe à un partenaire démarqué.', 'Je me déplace vers le but adverse.', 'Je respecte la zone et l’arbitre.'], schema: () => SCH2.zone({teams: true, capt: true, ball: true})},
  {id: 'cy-course', type: 'cycle', t: 'Course longue, cycle 2 (6 séances)', resume: 'Courir de plus en plus longtemps à son allure.', cyc: ['c2'], mats: ['plots', 'chrono'], lieux: ['cour', 'exterieur'], min: 30, dur: '6 × 30 min', n: 'Classe', but: 'Courir longtemps sans s’arrêter, à allure régulière.',
    seances: [['Le tour du parcours', 'Découvrir le parcours'], ['Courir 4 minutes', 'Ne pas s’arrêter'], ['L’allure régulière', 'Courir avec un camarade'], ['Courir 6 minutes', 'Gérer son effort'], ['Courir 8 minutes', 'Se fixer un objectif'], ['Le défi de la classe', 'Battre son record']],
    ref: 'Courir 8 à 10 minutes sans s’arrêter sur une boucle de plots.', evalu: ['Je cours sans m’arrêter le temps prévu.', 'Je sais si je suis allé trop vite.', 'J’encourage mes camarades.'], schema: () => SCH2.ateliers([['DÉPART', 'plot vert'], ['VIRAGE 1', 'plot'], ['VIRAGE 2', 'plot'], ['ARRIVÉE', 'plot rouge']])},
  {id: 'cy-oppo', type: 'cycle', t: 'Jeux d’opposition, maternelle (5 séances)', resume: 'Pousser, tirer, retourner, sans faire mal.', cyc: ['mat'], mats: ['bancs'], lieux: ['salle'], min: 30, dur: '5 × 30 min', n: 'Classe', but: 'S’opposer à un camarade en respectant les règles et l’adversaire.',
    seances: [['Les déménageurs', 'Transporter et tirer'], ['La tortue', 'Retourner un camarade'], ['Les crocodiles', 'Ramper et attraper'], ['Le gardien du trésor', 'Défendre un objet'], ['Le petit tournoi', 'Respecter le salut et les règles']],
    ref: 'Deux enfants à genoux sur un tapis : retourner la « tortue » en 20 secondes.', evalu: ['Je salue mon partenaire.', 'J’arrête quand on dit stop.', 'Je joue sans faire mal.'], schema: () => SCH2.zone({teams: true})}
);
/* --- tests (résultats anonymes) --- */
LIB.push(
  {id: 'ts-sed', type: 'test', kind: 'qcm', q: 'sed', t: 'Questionnaire sédentarité', resume: '8 questions sur le temps assis, les trajets et la récréation.', cyc: ['c2', 'c3', 'c4'], min: 10, mats: ['aucun'], lieux: ['classe']},
  {id: 'ts-sommeil', type: 'test', kind: 'qcm', q: 'sommeil', t: 'Questionnaire sommeil', resume: '8 questions sur les horaires, les écrans du soir et la fatigue.', cyc: ['c2', 'c3', 'c4'], min: 10, mats: ['aucun'], lieux: ['classe']},
  {id: 'ts-chaise', type: 'test', kind: 'mesure', t: 'Test de la chaise (secondes)', unite: 's', digits: 3, resume: 'Tenir la position assise contre un mur le plus longtemps possible.', cyc: ['c3', 'c4'], min: 20, mats: ['chrono'], lieux: ['salle', 'classe'],
    protocole: ['Dos contre le mur, cuisses à l’horizontale, genoux à angle droit.', 'Bras le long du corps, sans appui sur les cuisses.', 'On arrête le chronomètre quand l’élève se relève ou glisse.'], secu: 'Arrêter en cas de douleur au genou.'}
);
/* --- prévention santé : leçons par thème --- */
const LEC = (theme, id, t, resume, cyc, dispo, consigne, vjeu, vreg, defi) => FI2({id, type: 'lecon', theme, t, resume, cyc, min: 45, n: 'Classe', dur: '45 min', but: resume, dispo, consigne, vjeu, vreg, defi, mats: ['aucun'], lieux: ['classe'], schema: () => SCH2.classe(id.endsWith('2') ? {pairs: true} : {})});
LIB.push(
  LEC('nutri', 'ln-1', 'Les familles d’aliments', 'Trier des aliments en familles et composer un repas équilibré.', ['c2', 'c3'], ['Groupes de 4, une enveloppe d’images d’aliments par groupe.', 'Au tableau : les 7 familles d’aliments.'], 'Classe chaque aliment dans sa famille, puis compose un repas avec une famille de chaque.', [['Support', ['images', 'emballages vides', 'menus de la cantine']], ['Production', ['affiche', 'assiette dessinée']]], ['Aide : une liste de mots par famille.', 'Approfondissement : calculer le nombre de fruits et légumes du repas.'], 'Proposer le menu idéal de la cantine pour une journée.'),
  LEC('nutri', 'ln-2', 'Le petit déjeuner des champions', 'Comprendre le rôle du petit déjeuner et le composer.', ['mat', 'c2'], ['Binômes, un set de table dessiné par élève.', 'Images d’aliments du matin.'], 'Pose sur ton set un petit déjeuner avec une boisson, un produit céréalier, un laitage et un fruit.', [['Support', ['images', 'vrais aliments (goûter)']], ['Restitution', ['photo', 'dessin']]], ['Maternelle : 2 familles seulement.', 'CE : expliquer pourquoi chaque aliment est utile.'], 'Prendre un petit déjeuner complet 5 matins de suite.'),
  LEC('nutri', 'ln-3', 'Le sucre caché', 'Estimer et mesurer le sucre contenu dans des boissons courantes.', ['c3', 'c4'], ['Groupes de 4 avec 3 étiquettes de boissons.', 'Des morceaux de sucre (4 g chacun).'], 'Lis l’étiquette, calcule le nombre de morceaux de sucre, et pose-les devant la boisson.', [['Calcul', ['avec la calculatrice', 'de tête']], ['Boissons', ['soda', 'jus', 'sirop', 'eau']]], ['Aide : tableau de conversion grammes → morceaux.', 'Avancés : sucre pour 1 litre.'], 'Remplacer une boisson sucrée par de l’eau pendant une semaine.'),
  LEC('sed', 'ls-1', 'Assis, debout, actif', 'Distinguer sédentarité et activité physique, estimer son temps assis.', ['c2', 'c3', 'c4'], ['Classe entière, debout pour le jeu, puis assise pour la trace écrite.'], 'Écoute l’activité : si elle est assise, assieds-toi ; si elle fait bouger, lève-toi.', [['Activités', ['télé', 'vélo', 'devoirs', 'jeu de ballon']], ['Trace', ['tableau', 'frise de la journée']]], ['Aide : images des activités.', 'Avancés : calculer ses heures assis sur une journée.'], 'Se lever et bouger 2 minutes toutes les heures pendant une journée.'),
  LEC('sed', 'ls-2', 'Ma journée en mouvement', 'Construire une frise de sa journée et repérer les moments pour bouger.', ['c2', 'c3'], ['Binômes, une frise de 7 h à 21 h par élève.'], 'Colorie en rouge les moments assis et en vert les moments où tu bouges.', [['Support', ['frise papier', 'tableau']], ['Échelle', ['heure par heure', 'demi-heure']]], ['Aide : frise avec repères dessinés.', 'Avancés : calculer le pourcentage du temps actif.'], 'Ajouter 3 moments verts dans sa journée de demain.'),
  LEC('sed', 'ls-3', 'Inventer une pause active', 'Créer une pause active de 2 minutes et la faire faire à la classe.', ['c3', 'c4'], ['Groupes de 4 ; chaque groupe présente sa pause à la fin.'], 'Invente 4 mouvements faciles à faire dans la classe et enseigne-les aux autres.', [['Thème', ['animaux', 'sport', 'danse']], ['Durée', ['1 min', '2 min']]], ['Aide : cartes de mouvements à choisir.', 'Avancés : ajouter une musique et un comptage.'], 'Faire adopter sa pause active par une autre classe.'),
  LEC('ecran', 'le-1', 'Mon temps d’écran', 'Mesurer son temps d’écran et le comparer aux repères.', ['c2', 'c3', 'c4'], ['Classe entière, carnet de bord individuel sur 3 jours.'], 'Note chaque jour ton temps d’écran, puis compare avec les repères de la classe.', [['Écrans', ['télé', 'console', 'tablette', 'téléphone']], ['Restitution', ['graphique', 'tableau anonyme']]], ['Aide : carnet avec des cases à cocher par demi-heure.', 'Avancés : calculer la moyenne de la semaine.'], 'Une soirée sans écran en famille.'),
  LEC('ecran', 'le-2', 'Les 4 pas', 'Découvrir la règle des 4 pas : pas d’écran le matin, au repas, avant de dormir, dans la chambre.', ['mat', 'c2', 'c3'], ['Binômes, 4 cartes « pas » et des images de situations.'], 'Associe chaque situation à la bonne règle des 4 pas.', [['Support', ['images', 'petites histoires']], ['Restitution', ['affiche de classe', 'mime']]], ['Maternelle : 2 règles seulement.', 'Avancés : inventer une 5e règle.'], 'Respecter les 4 pas pendant 3 jours.'),
  LEC('ecran', 'le-3', 'Pourquoi c’est dur d’arrêter ?', 'Comprendre comment les applications captent l’attention.', ['c3', 'c4'], ['Groupes de 4 ; un exemple d’application par groupe (vidéo, jeu, réseau).'], 'Repère dans l’application ce qui donne envie de continuer : notifications, récompenses, vidéos qui s’enchaînent.', [['Support', ['captures d’écran', 'description de l’enseignant']], ['Production', ['liste des pièges', 'conseils à afficher']]], ['Aide : liste de mots-clés.', 'Avancés : débat argumenté.'], 'Désactiver une notification avec l’accord de ses parents.'),
  LEC('mental', 'lm-1', 'La météo des émotions', 'Reconnaître et nommer ses émotions.', ['mat', 'c2', 'c3'], ['Cercle de parole ; une affiche météo (soleil, nuage, pluie, orage).'], 'Place ton étiquette sur la météo qui ressemble à ton humeur et dis un mot si tu veux.', [['Support', ['météo', 'visages', 'couleurs']], ['Moment', ['matin', 'retour de récré']]], ['Maternelle : 3 émotions.', 'Avancés : dire ce qui aide à changer de météo.'], 'Chaque soir, dire à quelqu’un un moment agréable de la journée.'),
  LEC('mental', 'lm-2', 'La respiration du ballon', 'Apprendre à se calmer par la respiration.', ['mat', 'c2', 'c3', 'c4'], ['Chaque élève assis, dos droit, une main sur le ventre.'], 'Inspire en gonflant le ventre comme un ballon, souffle doucement pour le dégonfler. 5 fois.', [['Support', ['ballon de baudruche montré', 'image']], ['Durée', ['1 min', '3 min']]], ['Élèves agités : on compte à voix haute.', 'Avancés : allonger l’expiration (4 temps / 6 temps).'], 'Utiliser la respiration du ballon avant une évaluation.'),
  LEC('mental', 'lm-3', 'Le harcèlement : je parle, j’aide', 'Repérer une situation de harcèlement et savoir qui alerter.', ['c3', 'c4'], ['Groupes de 4 avec une petite histoire chacun.'], 'Lis l’histoire : est-ce du harcèlement ? Qui peut aider ? Que peux-tu faire ?', [['Support', ['histoires', 'BD']], ['Restitution', ['jeu de rôle', 'affiche']]], ['Aide : questions guidées.', 'Avancés : écrire une suite qui se termine bien.'], 'Connaître par cœur le numéro 3018 et les adultes à qui parler.')
);
/* --- prévention santé : quiz (questions reprises des quiz santé) --- */
const QZ_THEMES = {nutri: 'nutrition', sed: 'activite', ecran: 'ecrans', mental: 'mental'};
for (const [th, src] of Object.entries(QZ_THEMES)){
  const T = THEMES_SANTE[src]; if (!T) continue; const qs = T.qs.slice();
  [['Découverte', ['c2'], 0], ['Approfondissement', ['c3'], 1], ['Expert', ['c4'], 2]].forEach(([nm, cyc, k]) => {
    const pick = qs.filter((_, i) => i % 3 === k).concat(qs.filter((_, i) => i % 3 !== k)).slice(0, 8);
    LIB.push({id: `qz-${th}-${k + 1}`, type: 'quiz', theme: th, t: `Quiz ${T.nom.toLowerCase()} : ${nm.toLowerCase()}`, resume: `${pick.length} questions à choix multiples, avec fiche réponse lisible par photo.`, cyc, min: 15, mats: ['aucun'], lieux: ['classe'], qs: pick});
  });
}

/* =====================================================================
   Prévention santé : quiz (PDF + fiche réponse lisible par photo),
   compilation des résultats, tests (résultats anonymes), cycles
   ===================================================================== */
const ABCD = ['A', 'B', 'C', 'D'];
function quizHTML(it){
  return `<article class="fiche1"><header class="f1head"><div><small>Quiz · ${esc(it.cyc.map(c => CYC[c]).join(', '))}</small><h2>${esc(it.t)}</h2><p class="f1but">${esc(it.resume)}</p></div></header>
  <div class="qzlist"><ol>${it.qs.map(q => `<li><b>${esc(q.q)}</b><div>${q.c.map((c, j) => `<span class="qzc ${j === q.a ? 'ok' : ''}">${ABCD[j]}. ${esc(c)}</span>`).join('')}</div></li>`).join('')}</ol>
  <p class="muted" style="font-size:12.5px">En vert : la bonne réponse (corrigé enseignant). Imprimez le quiz pour les élèves et une fiche réponse par élève ; les fiches remplies se lisent ensuite par photo dans « Compilation des résultats ».</p></div><footer class="f1foot">${esc(footer())}</footer></article>`;
}
function quizDocx(it){
  const B = [{t: 'meta', text: 'Quiz · ' + it.cyc.map(c => CYC[c]).join(', ')}, {t: 'title', text: it.t}, {t: 'p', runs: [{text: 'Nom ou n° de feuille : ____________   Groupe : ____________'}]}];
  it.qs.forEach((q, i) => B.push({t: 'p', runs: [{text: (i + 1) + '. ' + q.q, b: true}]}, {t: 'p', runs: [{text: q.c.map((c, j) => ABCD[j] + '. ' + c).join('     ')}]}));
  B.push({t: 'break'}, {t: 'h2', text: 'Corrigé'}, {t: 'table', header: true, widths: [.1, .3, .6], rows: [['N°', 'Réponse', 'Explication'], ...it.qs.map((q, i) => [String(i + 1), ABCD[q.a] + '. ' + q.c[q.a], q.e || ''])]});
  return DOCX.build(B, {title: it.t, footer: footer()});
}
function quizPdf2(it){
  const o = [PD.txt(50, 60, 9, false, 'Quiz · ' + it.cyc.map(c => CYC[c]).join(', '), '0.4 0.4 0.4'), PD.txt(50, 84, 17, true, it.t), PD.txt(50, 104, 10, false, 'Réponds sur ta fiche réponse : noircis la case de la lettre choisie.', '0.3 0.3 0.3')];
  let y = 136; it.qs.forEach((q, i) => { pdfWrap((i + 1) + '. ' + q.q, 11.5, PW - 100, true).forEach(l => { o.push(PD.txt(50, y, 11.5, true, l)); y += 15; });
    q.c.forEach((c, j) => { o.push(PD.txt(68, y, 11, false, ABCD[j] + '.  ' + c)); y += 14; }); y += 10; });
  o.push(PD.txt(50, PH - 24, 7.5, false, footer(), '0.5 0.5 0.5'));
  return makePdf([o]);
}
/* Fiche réponse générique (lisible par photo) : 20 questions maximum, A à D */
const rPos = i => ({x: i < 10 ? 110 : 340, y: 210 + (i % 10) * 44});
const rBub = (i, j) => { const p = rPos(i); return [p.x + 40 + j * 34, p.y]; };
function reponsesPdf(it, group, count, d){
  const pages = [];
  for (let n = 1; n <= count; n++){
    const id = ladNew({k: 'r', quiz: it.id, g: group, n, d});
    const o = frameOps(id, 'Fiche réponse', `${it.t}${group ? ' · ' + group : ''} · feuille n° ${n}`);
    o.push(PD.txt(62, 130, 9.5, false, 'Noircis complètement UNE case par question avec un crayon foncé. Ne plie pas la feuille.', '0.2 0.2 0.2'));
    o.push(PD.txt(62, 150, 10, false, 'Nom ou initiales (facultatif) : _______________________', '0.2 0.2 0.2'));
    it.qs.forEach((q, i) => { const p = rPos(i); o.push(PD.txt(p.x, p.y + 4, 11, true, (i + 1) + '.')); q.c.forEach((c, j) => { const [bx, by] = rBub(i, j); o.push('0 0 0 RG 1 w', PD.circ(bx, by, BR), PD.txt(bx - 3.4, by + 3.6, 8.5, false, ABCD[j], '0.55 0.55 0.55')); }); });
    o.push(PD.txt(62, PH - 20, 7.5, false, footer(), '0.5 0.5 0.5'));
    pages.push(o);
  }
  return makePdf(pages);
}
function readR(meta, S){
  const Qz = libItem(meta.quiz); if (!Qz) return {err: 'Quiz inconnu.'};
  return {kind: 'r', ans: Qz.qs.map((q, i) => pickOne(q.c.map((c, j) => { const [x, y] = rBub(i, j); return S(x, y, BR * .55); })))};
}
/* Feuille de mesures anonyme (3 chiffres par ligne) */
function mesuresPdf(it, group, count, d){
  const pages = [];
  for (let s = 0; s < count; s += STEP_ROWS){
    const nb = Math.min(STEP_ROWS, count - s), id = ladNew({k: 'm', test: it.id, g: group, d, n0: s + 1, c: nb});
    const o = frameOps(id, it.t, `${group ? group + ' · ' : ''}${d.split('-').reverse().join('/')} · anonyme : un numéro par élève · unité : ${it.unite}`);
    ['Centaines', 'Dizaines', 'Unités'].forEach((h, g) => { o.push(PD.txt(stepBubX(g, 0) - 4, 140, 8, true, h)); for (let k = 0; k < 10; k++) o.push(PD.txt(stepBubX(g, k) - 2.2, 154, 7, false, String(k), '0.4 0.4 0.4')); });
    for (let i = 0; i < nb; i++){ const y = stepRowY(i); o.push('0.85 0.85 0.85 RG 0.5 w', `40 ${pdfNum(PH - y - 13)} m ${pdfNum(PW - 40)} ${pdfNum(PH - y - 13)} l S`, '0 0 0 RG 0.8 w', PD.txt(48, y + 3, 10, true, 'Élève n° ' + (s + i + 1)));
      for (let g = 0; g < 3; g++) for (let k = 0; k < 10; k++) o.push(PD.circ(stepBubX(g, k), y, 4.4)); }
    o.push(PD.txt(62, PH - 20, 7.5, false, footer(), '0.5 0.5 0.5'));
    pages.push(o);
  }
  return makePdf(pages);
}
function readM(meta, S){
  const rows = Array.from({length: meta.c || 0}, (_, i) => { const y = stepRowY(i), dg = [0, 1, 2].map(g => pickOne(Array.from({length: 10}, (_, k) => S(stepBubX(g, k), y, 2.8))));
    const val = dg.every(x => x.v == null) ? null : dg.reduce((s2, x, g) => s2 + (x.v || 0) * [100, 10, 1][g], 0);
    return {n: (meta.n0 || 1) + i, val, st: dg.every(x => x.st === 'vide') ? 'vide' : dg.some(x => x.st !== 'ok') ? 'doute' : 'ok'}; });
  return {kind: 'm', rows: rows.filter(r => r.st !== 'vide')};
}
function testHTML(it){
  const Q = it.kind === 'qcm' ? QUESTIONNAIRES[it.q] : null;
  return `<article class="fiche1"><header class="f1head"><div><small>Test · résultats anonymes</small><h2>${esc(it.t)}</h2><p class="f1but">${esc(it.resume)}</p></div></header><div class="qzlist">
  ${Q ? `<ol>${Q.qs.map(([q, c]) => `<li><b>${esc(q)}</b><div>${c.map(x => `<span class="qzc">${esc(x)}</span>`).join('')}</div></li>`).join('')}</ol>` : `<h3>Protocole</h3><ol>${it.protocole.map(p => `<li>${esc(p)}</li>`).join('')}</ol><p><b>Résultat noté :</b> en ${esc(it.unite)}, de 0 à 999, sur une feuille anonyme (un numéro par élève).</p>${it.secu ? `<p class="f1secu"><b>Sécurité :</b> ${esc(it.secu)}</p>` : ''}`}
  <p class="muted" style="font-size:12.5px">Les résultats sont enregistrés de façon anonyme, par groupe : aucun nom n’est conservé.</p></div><footer class="f1foot">${esc(footer())}</footer></article>`;
}
function testDocx(it){
  const Q = it.kind === 'qcm' ? QUESTIONNAIRES[it.q] : null, B = [{t: 'meta', text: 'Test · résultats anonymes'}, {t: 'title', text: it.t}, {t: 'p', runs: [{text: it.resume}]}];
  if (Q) Q.qs.forEach(([q, c], i) => B.push({t: 'p', runs: [{text: (i + 1) + '. ' + q, b: true}]}, {t: 'p', runs: [{text: c.map(x => '☐ ' + x).join('    ')}]}));
  else B.push({t: 'h3', text: 'Protocole'}, {t: 'list', items: it.protocole}, {t: 'p', runs: [{text: 'Sécurité : ', b: true}, {text: it.secu || ''}]});
  return DOCX.build(B, {title: it.t, footer: footer()});
}
function cycleHTML(it){
  return `<article class="fiche1"><header class="f1head"><div><small>Cycle complet · ${esc(it.dur)}</small><h2>${esc(it.t)}</h2><p class="f1but">${esc(it.but)}</p></div><div class="f1tags">${it.cyc.map(c => `<span class="f1tag">${CYC_S[c]}</span>`).join('')}</div></header>
  <div class="f1grid"><figure class="f1schema">${it.schema()}<figcaption><b>Situation de référence :</b> ${esc(it.ref)}</figcaption></figure>
  <div class="f1right"><section class="f1vars"><h3>Les séances</h3><table><thead><tr><th>N°</th><th>Situation</th><th>Objectif</th></tr></thead><tbody>${it.seances.map((s2, i) => `<tr><th>${i + 1}</th><td>${esc(s2[0])}</td><td>${esc(s2[1])}</td></tr>`).join('')}</tbody></table></section>
  <section class="f1defi" style="margin-top:12px"><h3>Évaluation : je sais…</h3><ul class="f1reg">${it.evalu.map(e => `<li>${esc(e)}</li>`).join('')}</ul></section></div></div><footer class="f1foot">${esc(footer())}</footer></article>`;
}
async function cycleDocx(it){
  const png = await svgToPng(it.schema(), 560, 334), B = [{t: 'meta', text: 'Cycle complet · ' + it.dur}, {t: 'title', text: it.t}, {t: 'p', runs: [{text: 'Objectif : ', b: true}, {text: it.but}]}];
  if (png) B.push({t: 'img', png, w: 380, h: 226, alt: it.ref});
  B.push({t: 'p', runs: [{text: 'Situation de référence : ', b: true}, {text: it.ref}]}, {t: 'table', header: true, widths: [.1, .45, .45], rows: [['N°', 'Situation', 'Objectif'], ...it.seances.map((s2, i) => [String(i + 1), s2[0], s2[1]])]}, {t: 'h3', text: 'Évaluation : je sais…'}, {t: 'list', items: it.evalu});
  return DOCX.build(B, {title: it.t, footer: footer()});
}
/* ---- Vues santé ---- */
const H_THEMES = {nutri: 'Nutrition', sed: 'Sédentarité', ecran: 'Addiction aux écrans', mental: 'Santé mentale'};
ui.hq = {group: '', count: 25, date: '', quiz: '', msg: ''};
function viewQuizLib(th){
  return viewLibrary('q-' + th, {types: ['quiz'], theme: th, intro: `Quiz « ${H_THEMES[th]} » à imprimer en PDF, avec une <b>fiche réponse</b> par élève. Les fiches remplies se lisent par photo dans « Compilation des résultats ».`}) + quizPrintPanel(th);
}
function quizPrintPanel(th){
  const z = ui.hq, sel = (ui.lb['q-' + th] || {}).sel; if (!z.date) z.date = todayISO();
  return `<section class="panel" style="margin-top:14px"><h2>Préparer les fiches réponses</h2><div class="fgrid"><label class="fl2">Groupe ou classe<input class="in" data-hqk="group" maxlength="40" value="${esc(z.group)}" list="lad-groups"></label><label class="fl2">Nombre de fiches<input class="in" type="number" min="1" max="60" data-hqk="count" value="${z.count}"></label><label class="fl2">Date<input class="in" type="date" data-hqk="date" value="${esc(z.date)}"></label></div>
  <datalist id="lad-groups">${state.teams.map(t => `<option value="${esc(t.name)}">`).join('')}</datalist>
  <p class="muted" style="font-size:12.5px">Le bouton « Fiches réponses (PDF) » de la fiche sélectionnée utilise ces réglages. Chaque fiche porte un code : elle ne peut être lue que dans cette école.</p>${z.msg ? `<p role="status" class="muted">${esc(z.msg)}</p>` : ''}</section>`;
}
function viewCompil(th){
  const quizzes = LIB.filter(x => x.type === 'quiz' && x.theme === th), res = ((state.prog && state.prog.quizres) || []).filter(r => quizzes.some(q => q.id === r.quiz));
  const z = ui.hq; if (!z.quizPicked || !quizzes.some(q => q.id === z.quiz)) z.quiz = (quizzes.find(q => res.some(r => r.quiz === q.id)) || quizzes[0] || {}).id;
  const Qz = libItem(z.quiz), R = res.filter(r => r.quiz === z.quiz), groups = [...new Set(R.map(r => r.g))].sort(), RG = R.filter(r => !z.cg || r.g === (z.cg === '__none' ? '' : z.cg));
  const avg = RG.length ? RG.reduce((s2, r) => s2 + r.score, 0) / RG.length : 0;
  return `<p class="muted lbintro">Sélectionnez une ou plusieurs photos de fiches réponses : elles sont lues sur cet appareil, puis vous vérifiez et enregistrez. Les résultats sont anonymes (groupe et numéro de feuille).</p>
  ${ladDropZone()}
  <section class="panel"><h2>Résultats</h2><div class="fgrid"><label class="fl2">Quiz<select class="in" data-hqk="quiz">${quizzes.map(q => `<option value="${q.id}" ${z.quiz === q.id ? 'selected' : ''}>${esc(q.t)} (${res.filter(r => r.quiz === q.id).length})</option>`).join('')}</select></label>
  <label class="fl2">Groupe<select class="in" data-hqk="cg"><option value="">Tous</option>${groups.map(g => `<option value="${esc(g || '__none')}" ${z.cg === (g || '__none') ? 'selected' : ''}>${esc(g || 'Sans groupe')}</option>`).join('')}</select></label></div>
  ${RG.length && Qz ? `<div class="kpis"><div class="kpi" style="--c:#14A38B"><b>${RG.length}</b><span>fiches lues</span></div><div class="kpi" style="--c:#1E4FD8"><b>${avg.toFixed(1)} / ${Qz.qs.length}</b><span>score moyen</span></div><div class="kpi" style="--c:#F5B700"><b>${Math.round(RG.filter(r => r.score >= Qz.qs.length / 2).length / RG.length * 100)} %</b><span>au moins la moitié juste</span></div></div>
  ${Qz.qs.map((q, i) => { const v = RG.filter(r => r.a[i] != null), ok = v.filter(r => r.a[i] === q.a).length, p = v.length ? Math.round(ok / v.length * 100) : 0; return `<div class="sbar"><span class="sl">${i + 1}. ${esc(q.q.length > 60 ? q.q.slice(0, 58) + '…' : q.q)}</span><span class="st"><i style="width:${p}%;background:${p >= 70 ? '#14A38B' : p >= 40 ? '#F5B700' : '#E5486B'}"></i></span><span class="sv">${p} % juste</span></div>`; }).join('')}
  <div class="row" style="margin-top:10px"><button class="btn ghost" data-act="hq-csv">Export détaillé (CSV)</button></div>` : '<div class="empty"><strong>Aucune fiche lue pour ce quiz</strong>Ajoutez des photos de fiches réponses ci-dessus.</div>'}</section>`;
}
function csvQuiz(){
  const z = ui.hq, Qz = libItem(z.quiz), R = ((state.prog && state.prog.quizres) || []).filter(r => r.quiz === z.quiz && (!z.cg || r.g === z.cg)), q = s2 => '"' + String(s2).replace(/"/g, '""') + '"';
  return '\ufeff' + [['date', 'groupe', 'feuille', 'score', ...Qz.qs.map((_, i) => 'Q' + (i + 1)), ...Qz.qs.map((_, i) => 'Q' + (i + 1) + ' juste')].map(q).join(';'), ...R.map(r => [r.d, r.g, r.n, r.score, ...r.a.map(v => v == null ? '' : ABCD[v]), ...r.a.map((v, i) => v === Qz.qs[i].a ? 1 : 0)].map(q).join(';'))].join('\r\n');
}
function viewTestsRes(){
  const M = (state.prog && state.prog.mesures) || [], tests = LIB.filter(x => x.type === 'test' && x.kind === 'mesure');
  const blocks = tests.map(t => { const rows = M.filter(m => m.test === t.id); if (!rows.length) return ''; const byG = {}; rows.forEach(r => (byG[r.g || 'Sans groupe'] = byG[r.g || 'Sans groupe'] || []).push(...r.vals));
    return `<h3>${esc(t.t)}</h3><table class="tbl"><tr><th>Groupe</th><th>Élèves</th><th>Moyenne</th><th>Min</th><th>Max</th></tr>${Object.entries(byG).map(([g, v]) => `<tr><td>${esc(g)}</td><td>${v.length}</td><td>${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} ${esc(t.unite)}</td><td>${Math.min(...v)}</td><td>${Math.max(...v)}</td></tr>`).join('')}</table>`; }).join('');
  ui.lad.sq = ui.lad.sq || 'sed';
  return viewStats() + `<section class="panel"><h2>Tests physiques (anonymes)</h2>${blocks || '<p class="muted">Aucun résultat de test physique pour l’instant.</p>'}</section>`;
}
function viewTestsImp(){
  const tests = LIB.filter(x => x.type === 'test'), z = ui.hq; if (!z.date) z.date = todayISO(); z.test = z.test || tests[0].id;
  return `<section class="panel"><h2>Imprimer des feuilles de test</h2><div class="fgrid"><label class="fl2">Test<select class="in" data-hqk="test">${tests.map(t => `<option value="${t.id}" ${z.test === t.id ? 'selected' : ''}>${esc(t.t)}</option>`).join('')}</select></label>
  <label class="fl2">Groupe ou classe<input class="in" data-hqk="group" maxlength="40" value="${esc(z.group)}" list="lad-groups"></label><label class="fl2">Nombre d’élèves<input class="in" type="number" min="1" max="60" data-hqk="count" value="${z.count}"></label><label class="fl2">Date<input class="in" type="date" data-hqk="date" value="${esc(z.date)}"></label></div>
  <datalist id="lad-groups">${state.teams.map(t => `<option value="${esc(t.name)}">`).join('')}</datalist>
  <div class="row" style="margin-top:10px"><button class="btn gold" data-act="ts-pdf" data-id="${z.test}" ${canWrite ? '' : 'disabled'}>Créer le PDF</button></div>${z.msg ? `<p role="status" class="muted">${esc(z.msg)}</p>` : ''}</section>${ladDropZone()}`;
}
/* Données physio : saisie anonyme par groupe */
ui.phy = {test: '', g: '', d: '', vals: '', msg: ''};
function viewPhysio(){
  const z = ui.phy, tests = LIB.filter(x => x.type === 'test' && x.kind === 'mesure'); z.test = z.test || (tests[0] || {}).id; if (!z.d) z.d = todayISO();
  return `<div class="f1note"><b>Données anonymes.</b> Les mesures physiologiques et les résultats des tests sont des données de santé : elles sont enregistrées <b>sans nom</b>, par groupe, pour produire des statistiques. Rien n’est rattaché au profil d’un élève.</div>
  <section class="panel"><h2>Saisir des résultats</h2><div class="fgrid"><label class="fl2">Test ou mesure<select class="in" data-phyk="test">${tests.map(t => `<option value="${t.id}" ${z.test === t.id ? 'selected' : ''}>${esc(t.t)}</option>`).join('')}</select></label>
  <label class="fl2">Groupe<input class="in" data-phyk="g" maxlength="40" value="${esc(z.g)}" list="lad-groups"></label><label class="fl2">Date<input class="in" type="date" data-phyk="d" value="${esc(z.d)}"></label></div>
  <datalist id="lad-groups">${state.teams.map(t => `<option value="${esc(t.name)}">`).join('')}</datalist>
  <label class="fl2" style="display:block;margin-top:8px">Valeurs (une par élève, séparées par des espaces ou des retours à la ligne)<textarea class="in" rows="3" data-phyk="vals" placeholder="45 62 38 71 …">${esc(z.vals)}</textarea></label>
  <div class="row" style="margin-top:8px"><button class="btn gold" data-act="phy-save" ${canWrite ? '' : 'disabled'}>Enregistrer</button><button class="btn ghost" data-act="tab" data-tab="h-tests-imp">Imprimer des feuilles à lecture automatique</button></div>${z.msg ? `<p role="status" class="muted">${esc(z.msg)}</p>` : ''}</section>${viewTestsRes().replace(/^[\s\S]*?(<section class="panel"><h2>Tests physiques)/, '$1')}`;
}
Object.assign(KIT_VIEWS, {
  'h-tests': () => viewLibrary('h-tests', {types: ['test'], intro: 'Bibliothèque de tests : questionnaires et tests physiques. Les résultats sont <b>anonymes</b>, par groupe.'}),
  'h-tests-imp': viewTestsImp, 'h-tests-res': viewTestsRes, 'm-physio': viewPhysio
});
for (const th of Object.keys(H_THEMES)){
  KIT_VIEWS['h-' + th] = () => viewLibrary('h-' + th, {types: ['lecon'], theme: th, intro: `Fiches leçons et exercices « ${H_THEMES[th]} » : une page, prête à l’emploi.`});
  KIT_VIEWS['h-' + th + '-q'] = () => viewQuizLib(th);
  KIT_VIEWS['h-' + th + '-r'] = () => viewCompil(th);
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.hqk){ if (t.dataset.hqk === 'quiz') ui.hq.quizPicked = true; ui.hq[t.dataset.hqk] = t.dataset.hqk === 'count' ? Math.max(1, Math.min(60, +t.value || 1)) : t.value; render(); }
  else if (t.dataset.phyk){ ui.phy[t.dataset.phyk] = t.value; if (t.tagName === 'SELECT') render(); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const d = t.dataset, z = ui.hq;
  switch (d.act){
    case 'lq-pdf': { const it = libItem(d.id); await downloadBlob('quiz-' + fileSlug(it.t) + '.pdf', quizPdf2(it)); break; }
    case 'qz-rep': { if (!canWrite){ z.msg = 'Lecture seule.'; render(); break; } const it = libItem(d.id); const b = reponsesPdf(it, z.group.trim(), z.count, z.date || todayISO()); touch(); z.msg = await downloadBlob('fiches-reponses-' + fileSlug(it.t) + '.pdf', b) || 'PDF créé.'; render(); break; }
    case 'ts-pdf': { if (!canWrite) break; const it = libItem(d.id);
      if (it.kind === 'qcm'){ const b = questionnairePdf(it.q, z.group.trim(), z.count, z.date || todayISO()); touch(); z.msg = await downloadBlob('test-' + fileSlug(it.t) + '.pdf', b) || 'PDF créé.'; }
      else { const b = mesuresPdf(it, z.group.trim(), z.count, z.date || todayISO()); touch(); z.msg = await downloadBlob('test-' + fileSlug(it.t) + '.pdf', b) || 'PDF créé.'; }
      render(); break; }
    case 'hq-csv': await downloadBlob('resultats-' + fileSlug((libItem(z.quiz) || {}).t || 'quiz') + '.csv', new Blob([csvQuiz()], {type: 'text/csv'})); break;
    case 'phy-save': { if (!canWrite) break; const p = ui.phy, vals = p.vals.split(/[\s;,]+/).map(x => parseFloat(x.replace(',', '.'))).filter(x => isFinite(x) && x >= 0 && x < 100000);
      if (!vals.length){ p.msg = 'Aucune valeur.'; render(); break; } state.prog = state.prog || {}; state.prog.mesures = (state.prog.mesures || []).concat([{test: p.test, g: p.g.trim(), d: p.d, vals}]); touch(); p.vals = ''; p.msg = vals.length + ' valeur(s) enregistrée(s), sans nom.'; render(); break; }
  }
});

/* =====================================================================
   Défis & challenges : calendrier individuel, coopération,
   inter-écoles et CC2S (bases de défis séparées), badges
   ===================================================================== */
/* ---------- Défis calendrier (5 minutes) ---------- */
const DEF5 = {
  renfo: {nom: 'Renforcement', col: '#E4572E', l: [['gainage', 'Gainage planche', '5 × 20 s'], ['squats', 'Squats', '5 × 10'], ['pompes', 'Pompes contre le mur', '5 × 8'], ['chaise', 'Chaise contre le mur', '5 × 20 s'], ['fentes', 'Fentes avant', '5 × 8 par jambe'], ['pont', 'Pont fessier', '5 × 12']]},
  equil: {nom: 'Équilibre', col: '#14A38B', l: [['flamant', 'Le flamant rose', '30 s sur chaque pied'], ['arbre', 'L’arbre', '30 s sur chaque pied'], ['ligne', 'Marcher sur une ligne', 'talon-pointe, 5 allers'], ['yeux', 'Équilibre yeux fermés', '3 × 15 s'], ['avion', 'L’avion', '20 s sur chaque pied']]},
  cardio: {nom: 'Cardio', col: '#1E4FD8', l: [['sauts', 'Sauts écarts', '5 × 20'], ['genoux', 'Montées de genoux', '5 × 30 s'], ['corde', 'Corde à sauter', '5 × 30 s']]},
  soupl: {nom: 'Souplesse', col: '#8E5BD0', l: [['pieds', 'Toucher ses pieds', '5 × 15 s'], ['chat', 'Le chat et la vache', '10 fois'], ['papillon', 'Le papillon', '5 × 20 s']]}
};
const D5 = id => { for (const [c, C] of Object.entries(DEF5)){ const x = C.l.find(y => y[0] === id); if (x) return {c, col: C.col, id: x[0], t: x[1], dose: x[2]}; } return null; };
const JSEM7 = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
ui.cal = null;
function calCfg(){ if (!ui.cal){ const s0 = (state.prog && state.prog.cal) || {}; ui.cal = Object.assign({debut: todayISO(), fin: addDays(todayISO(), 13), jours: [1, 1, 1, 1, 1, 0, 0], defis: ['gainage', 'flamant', 'squats', 'arbre', 'sauts'], tid: '', msg: ''}, s0); } return ui.cal; }
function calDays(z){ const out = []; let d = z.debut; for (let i = 0; i < 120 && d <= z.fin; i++, d = addDays(d, 1)){ const wd = (parseISO(d).getDay() + 6) % 7; if (z.jours[wd]) out.push(d); } return out; }
function calPlan(z){ const ds = calDays(z); return ds.map((d, i) => ({d, x: D5(z.defis[i % Math.max(1, z.defis.length)])})).filter(e => e.x); }
function viewCal(){
  const z = calCfg(), plan = calPlan(z);
  return `<p class="muted lbintro">Un défi de 5 minutes par jour pendant une période : renforcement, équilibre, cardio, souplesse. Chaque élève reçoit son calendrier à cocher.</p>
  <section class="panel"><h2>1. Période</h2><div class="fgrid"><label class="fl2">Du<input class="in" type="date" data-calk="debut" value="${z.debut}"></label><label class="fl2">Au<input class="in" type="date" data-calk="fin" value="${z.fin}"></label>
  <label class="fl2">Pour<select class="in" data-calk="tid"><option value="">Tous les élèves</option>${state.teams.map(t => `<option value="${t.id}" ${z.tid === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label></div>
  <div class="row" style="margin-top:8px">${JSEM7.map((j, i) => `<label class="chk2"><input type="checkbox" data-calj="${i}" ${z.jours[i] ? 'checked' : ''}> ${j}</label>`).join('')}</div></section>
  <section class="panel"><h2>2. Choix des défis 5 minutes</h2>${Object.entries(DEF5).map(([c, C]) => `<div class="d5cat"><b style="color:${C.col}">${C.nom}</b><div class="d5row">${C.l.map(([id, t, dose]) => `<button class="d5 ${z.defis.includes(id) ? 'on' : ''}" data-act="cal-def" data-id="${id}" style="--c:${C.col}" aria-pressed="${z.defis.includes(id)}">${esc(t)}<small>${esc(dose)}</small></button>`).join('')}</div></div>`).join('')}
  <p class="muted" style="font-size:12.5px">Les défis choisis s’enchaînent dans l’ordre de sélection, un par jour.</p></section>
  <section class="panel"><h2>3. Calendrier <small class="muted">${plan.length} jour${plan.length > 1 ? 's' : ''}</small></h2><div class="calgrid">${plan.map(e => `<div class="calday" style="--c:${e.x.col}"><small>${esc(dayLabel(e.d).replace(/ \d{4}$/, ''))}</small><b>${esc(e.x.t)}</b><span>${esc(e.x.dose)}</span></div>`).join('') || '<p class="muted">Aucun jour : vérifiez la période et les jours cochés.</p>'}</div>
  <div class="row" style="margin-top:12px"><button class="btn gold" data-act="cal-pdf" ${plan.length ? '' : 'disabled'}>Calendriers individuels (PDF, 1 page par élève)</button>${canWrite ? '<button class="btn ghost" data-act="cal-save">Enregistrer ce calendrier</button>' : ''}</div>${z.msg ? `<p role="status" class="muted">${esc(z.msg)}</p>` : ''}</section>`;
}
function calPdf(z){
  const plan = calPlan(z), ps = state.players.filter(p => !z.tid || inTeam(p, z.tid)).sort((a, b) => byName(a.name, b.name)), who = ps.length ? ps : [{name: '____________________'}], pages = [];
  for (const p of who){
    const o = [PD.txt(50, 60, 9, false, design().nom || KIT.nom, '0.4 0.4 0.4'), PD.txt(50, 86, 18, true, 'Mon calendrier de défis 5 minutes'), PD.txt(50, 108, 12, false, p.name + '   ·   du ' + z.debut.split('-').reverse().join('/') + ' au ' + z.fin.split('-').reverse().join('/'))];
    const cols = 3, cw = (PW - 100) / cols, ch = 64; plan.slice(0, 33).forEach((e, i) => { const x = 50 + (i % cols) * cw, y = 130 + Math.floor(i / cols) * (ch + 8);
      o.push(`${hexRgb(e.x.col)} RG 1.2 w`, PD.rect(x, y, cw - 8, ch, false), PD.txt(x + 8, y + 16, 9, false, dayLabel(e.d).replace(/ \d{4}$/, ''), '0.35 0.35 0.35'), PD.txt(x + 8, y + 34, 11, true, e.x.t), PD.txt(x + 8, y + 50, 9.5, false, e.x.dose, '0.3 0.3 0.3'), '0.3 0.3 0.3 RG 1 w', PD.rect(x + cw - 32, y + 22, 16, 16, false)); });
    o.push(PD.txt(50, PH - 40, 9.5, false, 'Coche la case quand tu as relevé le défi du jour.', '0.3 0.3 0.3'), PD.txt(50, PH - 24, 7.5, false, footer(), '0.5 0.5 0.5'));
    pages.push(o);
  }
  return makePdf(pages);
}
/* ---------- Défis coopération ---------- */
ui.coop = {tid: '', passages: 10};
function viewCoop(){
  return viewLibrary('d-coop', {types: ['coop'], intro: 'Défis où toute la classe additionne ses efforts. Imprimez la consigne et la feuille de score.'})
    + `<section class="panel" style="margin-top:14px"><h2>Feuille de score</h2><div class="fgrid"><label class="fl2">Élèves de<select class="in" data-coopk="tid"><option value="">Tous les élèves</option>${state.teams.map(t => `<option value="${t.id}" ${ui.coop.tid === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label><label class="fl2">Passages par élève<select class="in" data-coopk="passages">${[5, 8, 10].map(n => `<option ${+ui.coop.passages === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div></section>`;
}
function coopPdf(it){
  const p1 = [PD.txt(50, 60, 9, false, 'Défi coopération', '0.4 0.4 0.4'), PD.txt(50, 88, 20, true, it.t), PD.txt(50, 112, 11, false, it.resume, '0.3 0.3 0.3')];
  let y = 150; const sec = (h, lines, bold) => { p1.push(PD.txt(50, y, 13, true, h)); y += 20; lines.forEach(l => pdfWrap(l, 11.5, PW - 110, bold).forEach((w, j) => { p1.push(PD.txt(j ? 66 : 54, y, 11.5, !!bold, (j ? '' : '• ') + w)); y += 16; })); y += 10; };
  sec('Organisation', it.dispo); sec('Consigne', [it.consigne], true); sec('Variables de régulation', it.vreg); sec('Défi', [it.defi], true); if (it.secu) sec('Sécurité', [it.secu]);
  p1.push(PD.txt(50, PH - 24, 7.5, false, footer(), '0.5 0.5 0.5'));
  const ps = state.players.filter(p => !ui.coop.tid || inTeam(p, ui.coop.tid)).sort((a, b) => byName(a.name, b.name)), names = ps.length ? ps.map(p => p.name) : Array(25).fill(''), np = +ui.coop.passages || 10, pages = [p1];
  for (let s = 0; s < names.length; s += 26){
    const o = [PD.txt(50, 50, 15, true, 'Feuille de score · ' + it.t), PD.txt(50, 68, 9.5, false, 'Une case par passage ; total en fin de ligne.', '0.35 0.35 0.35'), '0.5 0.5 0.5 RG 0.6 w'];
    const x0 = 50, nw = 140, cw = (PW - 100 - nw - 60) / np, y0 = 84, rh = 26;
    o.push(PD.txt(x0 + 4, y0 + 16, 9.5, true, 'Élève')); for (let k = 0; k < np; k++) o.push(PD.txt(x0 + nw + k * cw + cw / 2 - 3, y0 + 16, 9, true, String(k + 1))); o.push(PD.txt(x0 + nw + np * cw + 12, y0 + 16, 9.5, true, 'Total'));
    names.slice(s, s + 26).forEach((n, i) => { const y = y0 + rh * (i + 1); o.push(PD.rect(x0, y, nw + np * cw + 60, rh, false), PD.txt(x0 + 4, y + 17, 9.5, false, n.slice(0, 26))); for (let k = 0; k <= np; k++) o.push(`${pdfNum(x0 + nw + k * cw)} ${pdfNum(PH - y)} m ${pdfNum(x0 + nw + k * cw)} ${pdfNum(PH - y - rh)} l S`); });
    o.push(PD.txt(50, PH - 24, 7.5, false, footer(), '0.5 0.5 0.5')); pages.push(o);
  }
  return makePdf(pages);
}
/* ---------- Bases de défis (inter-écoles, CC2S) ---------- */
const DB_DEFIS = (CFG.defis || []).filter(b => b.url && b.anonKey && !/VOTRE/.test(b.url));
const _dc = {};
function defiClient(key){ const b = DB_DEFIS.find(x => x.key === key); if (!b || !window.supabase) return null; return _dc[key] = _dc[key] || window.supabase.createClient(b.url, b.anonKey, {auth: {storageKey: 'kit-defi-' + key, persistSession: true, autoRefreshToken: true}}); }
ui.df = {list: {}, res: {}, msg: '', busy: false, code: {}, sel: {}, login: {}, form: null};
const myDefis = () => (state.prog && state.prog.defis) || {};
async function loadDefis(type){
  for (const b of DB_DEFIS.filter(x => x.type === type)){ if (ui.df.list[b.key]) continue; ui.df.list[b.key] = 'load';
    try { const c = defiClient(b.key), r = await c.rpc('defis_list', {p_client: CFG.client || 'demo'}); ui.df.list[b.key] = r.error ? [] : (r.data || []); } catch(e){ ui.df.list[b.key] = []; } render(); }
}
async function loadRes(key, id){ const k = key + ':' + id; if (ui.df.res[k] === 'load') return; ui.df.res[k] = 'load';
  try { const r = await defiClient(key).rpc('defi_results', {p_defi: id}); ui.df.res[k] = r.error ? null : r.data; } catch(e){ ui.df.res[k] = null; } render(); }
const mesureLbl = m => ({pas: 'pas', minutes: 'minutes', points: 'points', km: 'km'}[m] || m);
function viewDefisChoix(type){
  if (!DB_DEFIS.some(b => b.type === type)) return `<div class="empty"><strong>Aucune base de ${type === 'cc2s' ? 'défis CC2S' : 'défis inter-écoles'} configurée</strong>Le développeur la déclare dans config.js (rubrique « defis »). Voir le LISEZMOI.</div>`;
  loadDefis(type);
  const blocks = DB_DEFIS.filter(b => b.type === type).map(b => { const L = ui.df.list[b.key];
    if (L === 'load' || !L) return '<p class="muted">Chargement des défis…</p>';
    return (isDev() ? defiAdmin(b) : '') + (L.length ? L.map(d => defiCard(b, d)).join('') : '<p class="muted">Aucun défi ouvert pour votre école pour l’instant.</p>'); }).join('');
  return `<p class="muted lbintro">${type === 'cc2s' ? 'Les défis CC2S sont lancés par l’administrateur CC2S. Inscrivez l’école, choisissez les équipes, puis envoyez les scores.' : 'Défis proposés aux écoles autorisées. Choisissez un défi, les équipes qui y participent, puis envoyez les scores.'}</p>
  <div class="f1note">Les scores envoyés comprennent le <b>prénom et l’initiale</b> de chaque élève (ou son numéro de dossard si vous cochez « pseudonymes »), son équipe et sa valeur. Ils sont visibles par les autres écoles du défi.</div>${blocks}${ui.df.msg ? `<p role="status" class="muted">${esc(ui.df.msg)}</p>` : ''}`;
}
function defiCard(b, d){
  const k = b.key + ':' + d.id, me = myDefis()[k], sel = ui.df.sel[k] = ui.df.sel[k] || (me ? me.teams.slice() : []);
  return `<section class="panel dfcard"><h2>${esc(d.nom)} <small class="muted">${d.debut ? 'du ' + d.debut.split('-').reverse().join('/') : ''}${d.fin ? ' au ' + d.fin.split('-').reverse().join('/') : ''} · ${esc(mesureLbl(d.mesure))}</small></h2>${d.description ? `<p>${esc(d.description)}</p>` : ''}
  <div class="fl2">Équipes de l’école qui participent</div><div class="row">${state.teams.map(t => `<label class="chk2"><input type="checkbox" data-dft="${k}" value="${t.id}" ${sel.includes(t.id) ? 'checked' : ''} ${canWrite && isGest() ? '' : 'disabled'}> ${esc(t.name)}</label>`).join('') || '<span class="muted">Créez d’abord des équipes (Sédentarité › Challenge pas).</span>'}</div>
  ${me ? `<p class="muted">✓ École inscrite${me.sent ? ' · scores envoyés le ' + new Date(me.sent).toLocaleString('fr-FR') : ''}.</p>
    <label class="chk2"><input type="checkbox" data-dfpseudo="${k}" ${me.pseudo ? 'checked' : ''} ${canWrite && isGest() ? '' : 'disabled'}> Pseudonymes (numéro de dossard au lieu du prénom)</label>
    ${d.mesure !== 'pas' ? `<p class="muted" style="font-size:12.5px">Mesure « ${esc(mesureLbl(d.mesure))} » : saisissez les valeurs des élèves dans la feuille de score, puis envoyez.</p>${defiManual(k, sel)}` : `<p class="muted" style="font-size:12.5px">Les pas saisis dans le challenge entre le début et la fin du défi sont additionnés automatiquement.</p>`}
    <div class="row"><button class="btn gold" data-act="df-send" data-k="${k}" ${canWrite && isGest() && sel.length ? '' : 'disabled'}>Envoyer les scores</button><button class="btn ghost" data-act="tab" data-tab="${b.type === 'cc2s' ? 'd-cc2s-r' : 'd-inter-r'}">Voir les résultats</button></div>`
  : `<div class="row" style="margin-top:8px"><input class="in" data-dfcode="${k}" placeholder="Code d’inscription" value="${esc(ui.df.code[k] || '')}" style="max-width:220px" autocomplete="off"><button class="btn gold" data-act="df-join" data-k="${k}" ${canWrite && isGest() && sel.length ? '' : 'disabled'}>Inscrire l’école</button></div>${isGest() ? '' : '<p class="muted" style="font-size:12.5px">L’inscription est faite par le gestionnaire de l’école.</p>'}`}</section>`;
}
function defiManual(k, sel){
  const me = myDefis()[k], ps = state.players.filter(p => sel.some(t => inTeam(p, t))).sort((a, b) => byName(a.name, b.name));
  return `<div class="dfman">${ps.map(p => `<label>${esc(p.name)} <input class="in num" data-dfv="${k}" data-pid="${p.id}" inputmode="decimal" value="${me && me.vals && me.vals[p.id] != null ? me.vals[p.id] : ''}" style="width:80px"></label>`).join('')}</div>`;
}
function defiRows(k, d){
  const me = myDefis()[k], rows = [];
  for (const tid of me.teams){ const t = state.teams.find(x => x.id === tid); if (!t) continue;
    for (const p of state.players.filter(x => inTeam(x, tid))){
      let v = 0; if (d.mesure === 'pas'){ for (const [day, n] of Object.entries(state.steps[p.id] || {})) if ((!d.debut || day >= d.debut) && (!d.fin || day <= d.fin)) v += n; } else v = +((me.vals || {})[p.id] || 0);
      rows.push({eleve: me.pseudo ? 'Dossard ' + (p.bib || '?') : p.name, equipe: t.name, valeur: v}); } }
  return rows;
}
function defiAdmin(b){
  const c = defiClient(b.key); let lg = ui.df.login[b.key];
  if (!lg){ lg = ui.df.login[b.key] = {}; c.auth.getSession().then(r => { if (r.data && r.data.session){ ui.df.login[b.key].ok = true; render(); } }).catch(() => {}); }
  if (!lg || !lg.ok) return `<section class="panel dfadmin"><h2>Administration CC2S · ${esc(b.nom)}</h2><p class="muted">Connectez-vous à la base de défis pour lancer ou fermer un défi.</p><div class="row"><input class="in" data-dflog="${b.key}" data-f="u" placeholder="Identifiant ou e-mail" autocomplete="username" style="max-width:220px"><input class="in" type="password" data-dflog="${b.key}" data-f="p" placeholder="Mot de passe" autocomplete="current-password" style="max-width:200px"><button class="btn" data-act="df-login" data-key="${b.key}">Se connecter</button></div>${lg && lg.err ? `<p class="kerr">${esc(lg.err)}</p>` : ''}</section>`;
  const f = ui.df.form = ui.df.form || {nom: '', type: b.type, mesure: 'pas', unite: '', description: '', debut: todayISO(), fin: addDays(todayISO(), 27), code: '', autorises: '', ouvert: true};
  return `<section class="panel dfadmin"><h2>Lancer un défi · ${esc(b.nom)}</h2><div class="fgrid"><label class="fl2">Nom<input class="in" data-dff="nom" value="${esc(f.nom)}" maxlength="80"></label>
  <label class="fl2">Mesure<select class="in" data-dff="mesure">${['pas', 'minutes', 'points', 'km'].map(m => `<option ${f.mesure === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
  <label class="fl2">Début<input class="in" type="date" data-dff="debut" value="${f.debut}"></label><label class="fl2">Fin<input class="in" type="date" data-dff="fin" value="${f.fin}"></label>
  <label class="fl2">Code d’inscription<input class="in" data-dff="code" value="${esc(f.code)}" placeholder="donné aux écoles"></label>
  <label class="fl2">Écoles autorisées<input class="in" data-dff="autorises" value="${esc(f.autorises)}" placeholder="vide = toutes ; sinon identifiants séparés par des virgules"></label></div>
  <label class="fl2" style="display:block">Description<input class="in" data-dff="description" value="${esc(f.description)}" maxlength="300"></label>
  <div class="row" style="margin-top:8px"><button class="btn gold" data-act="df-save" data-key="${b.key}">Lancer le défi</button><button class="btn ghost" data-act="df-logout" data-key="${b.key}">Se déconnecter</button></div></section>`;
}
/* ---------- Résultats et badges ---------- */
const BADGES = {or: ['🥇', 'Première école'], argent: ['🥈', 'Deuxième école'], bronze: ['🥉', 'Troisième école'], moyenne: ['⭐', 'Meilleure moyenne par élève'], nombre: ['👥', 'Plus grand nombre de participants'], champion: ['🏆', 'École du meilleur score individuel'], fidele: ['🎯', 'Plus de 20 participants']};
function badgesOf(R){
  const out = {}, add = (e, b) => (out[e] = out[e] || []).push(b), E = (R.ecoles || []).slice();
  E.slice().sort((a, b) => b.total - a.total).slice(0, 3).forEach((e, i) => add(e.nom, ['or', 'argent', 'bronze'][i]));
  const bm = E.slice().sort((a, b) => b.moyenne - a.moyenne)[0]; if (bm) add(bm.nom, 'moyenne');
  const bn = E.slice().sort((a, b) => b.n - a.n)[0]; if (bn) add(bn.nom, 'nombre');
  const top = (R.eleves || [])[0]; if (top) add(top.ecole, 'champion');
  E.filter(e => e.n >= 20).forEach(e => add(e.nom, 'fidele'));
  return out;
}
function viewDefisRes(type){
  const defs = DB_DEFIS.filter(b => b.type === type); if (!defs.length) return viewDefisChoix(type);
  loadDefis(type);
  const items = defs.flatMap(b => Array.isArray(ui.df.list[b.key]) ? ui.df.list[b.key].map(d => ({b, d})) : []);
  if (!items.length) return '<p class="muted">Aucun défi en cours.</p>';
  ui.df.cur = items.some(x => x.b.key + ':' + x.d.id === ui.df.cur) ? ui.df.cur : items[0].b.key + ':' + items[0].d.id;
  const [key, id] = ui.df.cur.split(':'), it = items.find(x => x.b.key === key && x.d.id === id), R = ui.df.res[ui.df.cur];
  if (R === undefined) loadRes(key, id);
  const mine = (design().nom || CFG.clientNom || ''), bd = R && R !== 'load' ? badgesOf(R) : {}, max = R && R.ecoles && R.ecoles.length ? Math.max(1, ...R.ecoles.map(e => e.total)) : 1;
  return `<div class="row" style="margin-bottom:10px"><select class="in" data-dfcur style="max-width:360px">${items.map(x => `<option value="${x.b.key}:${x.d.id}" ${ui.df.cur === x.b.key + ':' + x.d.id ? 'selected' : ''}>${esc(x.d.nom)}</option>`).join('')}</select><button class="btn ghost sm" data-act="df-reload">Actualiser</button></div>
  ${!R || R === 'load' ? '<p class="muted">Chargement des résultats…</p>' : `<div class="hgrid"><section class="hbox"><h2>Classement des écoles</h2><ol class="hrank">${(R.ecoles || []).slice().sort((a, b) => b.total - a.total).map((e, i) => `<li class="${e.nom === mine ? 'me' : ''}"><span class="hpos p${i + 1}">${i + 1}</span><span class="hname">${esc(e.nom)}${type === 'inter' && bd[e.nom] ? ' ' + bd[e.nom].map(b => `<span title="${esc(BADGES[b][1])}">${BADGES[b][0]}</span>`).join('') : ''}</span><span class="hbar"><i style="width:${(e.total / max * 100).toFixed(1)}%"></i></span><b>${fi(e.total)}</b></li>`).join('') || '<li class="muted">Aucun score envoyé.</li>'}</ol></section>
  <section class="hbox"><h2>Meilleurs élèves</h2><ol class="hrank">${(R.eleves || []).slice(0, 10).map((e, i) => `<li><span class="hpos p${i + 1}">${i + 1}</span><span class="hname">${esc(e.eleve)} <small class="muted">${esc(e.ecole)} · ${esc(e.equipe || '')}</small></span><b>${fi(e.valeur)}</b></li>`).join('') || '<li class="muted">—</li>'}</ol></section></div>
  ${type === 'inter' ? `<section class="panel"><h2>Badges</h2><div class="badges">${Object.entries(BADGES).map(([k, [ic, l]]) => { const who = Object.entries(bd).filter(([, v]) => v.includes(k)).map(([e]) => e); return `<div class="badge ${who.includes(mine) ? 'mine' : ''}"><span class="bic">${ic}</span><b>${esc(l)}</b><small>${esc(who.join(', ') || '—')}</small></div>`; }).join('')}</div></section>` : ''}`}`;
}
function cc2sHome(){
  const ks = Object.keys(myDefis()).filter(k => (DB_DEFIS.find(b => b.key === k.split(':')[0]) || {}).type === 'cc2s'); if (!ks.length) return null;
  const k = ks[0], R = ui.df.res[k]; if (R === undefined){ const [key, id] = k.split(':'); loadRes(key, id); }
  if (!R || R === 'load') return '<p class="muted">Chargement…</p>';
  const E = (R.ecoles || []).slice().sort((a, b) => b.total - a.total), mine = design().nom || CFG.clientNom || '', pos = E.findIndex(e => e.nom === mine), max = Math.max(1, ...E.map(e => e.total));
  return `<p><b>${esc(R.defi ? R.defi.nom : '')}</b>${pos >= 0 ? ` · votre école est <b>${pos + 1}<sup>e</sup></b> sur ${E.length}` : ''}</p><ol class="hrank">${E.slice(0, 5).map((e, i) => `<li class="${e.nom === mine ? 'me' : ''}"><span class="hpos p${i + 1}">${i + 1}</span><span class="hname">${esc(e.nom)}</span><span class="hbar"><i style="width:${(e.total / max * 100).toFixed(1)}%"></i></span><b>${fi(e.total)}</b></li>`).join('')}</ol><button class="btn ghost sm" data-act="tab" data-tab="d-cc2s-r">Tous les résultats</button>`;
}
function viewDPas(){
  return `<p class="muted lbintro">Le challenge de pas de l’école (le même que dans la famille Sédentarité).</p><div class="hgrid"><section class="hbox">${chFrameSchool()}</section><section class="hbox"><h2>Rubriques</h2><div class="famgrid">${[['u-teams', 'Choix des équipes'], ['p-challenges', 'Paramétrage des challenges'], ['pas', 'Saisie des pas'], ['classement', 'Résultats'], ['podium', 'Animations et vidéo MP4']].map(([k, l]) => `<button class="famtile sm" data-act="tab" data-tab="${k}" style="--c:${SEC_COL.sed}"><strong>${l}</strong></button>`).join('')}</div></section></div>`;
}
Object.assign(KIT_VIEWS, {'d-pas': viewDPas, 'd-cal': viewCal, 'd-coop': viewCoop, 'd-inter': () => viewDefisChoix('inter'), 'd-inter-r': () => viewDefisRes('inter'), 'd-cc2s': () => viewDefisChoix('cc2s'), 'd-cc2s-r': () => viewDefisRes('cc2s')});
document.addEventListener('input', e => { const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.dfcode) ui.df.code[t.dataset.dfcode] = t.value;
  else if (t.dataset.dff) ui.df.form[t.dataset.dff] = t.value;
  else if (t.dataset.dflog){ const l = ui.df.login[t.dataset.dflog] = ui.df.login[t.dataset.dflog] || {}; l[t.dataset.f] = t.value; }
  else if (t.dataset.dfv){ const me = myDefis()[t.dataset.dfv]; if (me){ me.vals = me.vals || {}; me.vals[t.dataset.pid] = Math.max(0, Math.min(1e7, parseFloat(t.value.replace(',', '.')) || 0)); clearTimeout(ui.dfT); ui.dfT = setTimeout(touch, 600); } } });
document.addEventListener('change', e => { const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.calk){ calCfg()[t.dataset.calk] = t.value; render(); }
  else if (t.dataset.calj != null){ calCfg().jours[+t.dataset.calj] = t.checked ? 1 : 0; render(); }
  else if (t.dataset.coopk){ ui.coop[t.dataset.coopk] = t.value; }
  else if (t.dataset.dft){ const k = t.dataset.dft, s2 = ui.df.sel[k] || []; ui.df.sel[k] = t.checked ? [...new Set([...s2, t.value])] : s2.filter(x => x !== t.value); const me = myDefis()[k]; if (me && canWrite){ me.teams = ui.df.sel[k].slice(); touch(); } render(); }
  else if (t.dataset.dfpseudo){ const me = myDefis()[t.dataset.dfpseudo]; if (me && canWrite){ me.pseudo = t.checked; touch(); } }
  else if (t.dataset.dfcur != null){ ui.df.cur = t.value; render(); } });
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const d = t.dataset;
  switch (d.act){
    case 'cal-def': { const z = calCfg(); z.defis = z.defis.includes(d.id) ? z.defis.filter(x => x !== d.id) : [...z.defis, d.id]; render(); break; }
    case 'cal-pdf': await downloadBlob('calendriers-defis.pdf', calPdf(calCfg())); break;
    case 'cal-save': { if (!canWrite) break; const z = calCfg(); state.prog = state.prog || {}; state.prog.cal = {debut: z.debut, fin: z.fin, jours: z.jours.slice(), defis: z.defis.slice(), tid: z.tid}; touch(); z.msg = 'Calendrier enregistré.'; render(); break; }
    case 'cp-pdf': { const it = libItem(d.id); await downloadBlob('defi-' + fileSlug(it.t) + '.pdf', coopPdf(it)); break; }
    case 'df-join': { const k = d.k, [key, id] = k.split(':'), code = (ui.df.code[k] || '').trim(); if (!code){ ui.df.msg = 'Saisissez le code d’inscription.'; render(); break; }
      const r = await defiClient(key).rpc('defi_register', {p_defi: id, p_code: code, p_client: CFG.client || 'demo', p_nom: design().nom || CFG.clientNom || 'École'});
      if (r.error || !r.data || !r.data.ok){ ui.df.msg = r.data && r.data.reason === 'locked' ? 'Trop d’essais : réessayez dans 15 minutes.' : r.data && r.data.reason === 'non_autorise' ? 'Votre école n’est pas autorisée pour ce défi.' : 'Code incorrect ou défi fermé.'; render(); break; }
      state.prog = state.prog || {}; state.prog.defis = Object.assign({}, state.prog.defis || {}, {[k]: {token: r.data.token, teams: (ui.df.sel[k] || []).slice(), pseudo: false, vals: {}}}); touch(); ui.df.msg = 'École inscrite : vous pouvez envoyer les scores.'; render(); break; }
    case 'df-send': { const k = d.k, [key, id] = k.split(':'), me = myDefis()[k], def = (ui.df.list[key] || []).find(x => x.id === id); if (!me || !def) break;
      const rows = defiRows(k, def), r = await defiClient(key).rpc('defi_submit', {p_token: me.token, p_rows: rows});
      if (r.error || !r.data || !r.data.ok){ ui.df.msg = 'Envoi impossible' + (r.data && r.data.reason ? ' (' + r.data.reason + ')' : '') + '.'; render(); break; }
      me.sent = Date.now(); touch(); delete ui.df.res[k]; ui.df.msg = rows.length + ' score(s) envoyé(s).'; render(); break; }
    case 'df-reload': delete ui.df.res[ui.df.cur]; render(); break;
    case 'df-login': { const key = d.key, l = ui.df.login[key] = ui.df.login[key] || {}; let em = (l.u || '').trim(); if (em && !em.includes('@')) em = em.toLowerCase() + '@' + (CFG.devDomain || 'kit-ecole.local');
      const r = await defiClient(key).auth.signInWithPassword({email: em, password: l.p || ''}); l.ok = !r.error; l.err = r.error ? 'Identifiants incorrects.' : ''; l.p = ''; render(); break; }
    case 'df-logout': await defiClient(d.key).auth.signOut(); ui.df.login[d.key] = {}; render(); break;
    case 'df-save': { const f = ui.df.form, b = DB_DEFIS.find(x => x.key === d.key); if (!f.nom.trim() || f.code.trim().length < 4){ ui.df.msg = 'Nom et code (4 caractères au moins) obligatoires.'; render(); break; }
      const r = await defiClient(d.key).rpc('defi_save', {p_id: null, p_nom: f.nom.trim(), p_type: b.type, p_mesure: f.mesure, p_unite: f.unite || null, p_description: f.description || null, p_debut: f.debut || null, p_fin: f.fin || null, p_code: f.code.trim(), p_autorises: f.autorises.trim() ? f.autorises.split(',').map(x => x.trim()).filter(Boolean) : null, p_ouvert: true});
      ui.df.msg = r.error ? 'Création impossible : ' + r.error.message : 'Défi lancé.'; if (!r.error){ ui.df.form = null; delete ui.df.list[d.key]; } render(); break; }
  }
});

/* =====================================================================
   Administration v2 : validation des fiches (base interface),
   environnements test / recette / production, mode hors ligne
   ===================================================================== */
const DB_I = CFG.interface && CFG.interface.url && !/VOTRE/.test(CFG.interface.url) ? CFG.interface : null;
let _ic = null;
const iClient = () => DB_I && window.supabase ? (_ic = _ic || window.supabase.createClient(DB_I.url, DB_I.anonKey, {auth: {storageKey: 'kit-interface', persistSession: true, autoRefreshToken: true}})) : null;
ui.iv = {ok: false, u: '', p: '', err: '', msg: '', checked: false};
async function loadValid(){
  const c = iClient(); if (!c) return;
  try { const r = await c.from('fiches_statut').select('id,valide'); if (!r.error && r.data){ const m = {}; r.data.forEach(x => m[x.id] = {v: !!x.valide}); setValidLocal(m); render(); } } catch(e){}
  try { const s = await c.auth.getSession(); ui.iv.ok = !!(s.data && s.data.session); } catch(e){}
}
async function toggleValid(id){
  const now = !isValid(id), c = iClient();
  if (c && !isLocal){
    if (!ui.iv.ok){ ui.iv.msg = 'Connectez-vous à la base interface (Administration › Validation des fiches).'; go('m-valid'); return; }
    const r = await c.from('fiches_statut').upsert([{id, valide: now, par: me.email || 'admin', at: new Date().toISOString()}]);
    if (r.error){ ui.iv.msg = 'Validation refusée par la base interface : ' + r.error.message; return; }
  }
  setValidLocal(Object.assign({}, VALID, {[id]: {v: now}}));
}
function viewValid(){
  const c = iClient(), z = ui.iv, byType = {};
  LIB.forEach(it => (byType[it.type] = byType[it.type] || []).push(it));
  const nOk = LIB.filter(it => isValid(it.id)).length;
  return `<p class="muted lbintro">Les fiches non validées apparaissent grisées, avec la mention « Non validée », pour tous les utilisateurs. La validation est enregistrée dans la <b>base interface</b>, commune à toutes les écoles.</p>
  ${c && !isLocal && !z.ok ? `<section class="panel"><h2>Connexion à la base interface</h2><div class="row"><input class="in" data-ivk="u" placeholder="Identifiant (cc2sdev) ou e-mail" autocomplete="username" value="${esc(z.u)}" style="max-width:240px"><input class="in" type="password" data-ivk="p" placeholder="Mot de passe" autocomplete="current-password" style="max-width:200px"><button class="btn gold" data-act="iv-login">Se connecter</button></div>${z.err ? `<p class="kerr">${esc(z.err)}</p>` : ''}</section>` : ''}
  ${!c && !isLocal ? '<div class="f1note">Aucune base interface déclarée dans config.js : la validation est seulement enregistrée sur cet appareil.</div>' : ''}
  <section class="panel"><h2>${nOk} fiche${nOk > 1 ? 's' : ''} validée${nOk > 1 ? 's' : ''} sur ${LIB.length}</h2>${z.msg ? `<p role="status" class="muted">${esc(z.msg)}</p>` : ''}
  ${Object.entries(byType).map(([t, L]) => `<h3>${esc(LIB_TYPES[t])} <button class="link" data-act="iv-all" data-t="${t}">tout valider</button></h3><div class="ivlist">${L.map(it => `<label class="ivrow ${isValid(it.id) ? 'ok' : ''}"><input type="checkbox" data-ivid="${it.id}" ${isValid(it.id) ? 'checked' : ''}> ${esc(it.t)}</label>`).join('')}</div>`).join('')}</section>`;
}
/* ---- Environnements ---- */
const ENVS = [['test', 'Test', 'test/'], ['recette', 'Recette', 'recette/'], ['prod', 'Production', '']];
function viewDeploy(){
  const repo = CFG.depot || '', root = location.origin + (location.pathname.replace(/\/(test|recette)\/.*$/, '/').replace(/[^/]*$/, ''));
  const wf = repo ? `https://github.com/${repo}/actions/workflows/promouvoir.yml` : '';
  return `<p class="muted lbintro">Trois environnements, chacun avec sa propre version du site (une branche GitHub) et ses propres bases : <b>test</b> pour développer, <b>recette</b> pour faire valider, <b>production</b> pour les écoles.</p>
  <div class="envgrid">${ENVS.map(([k, l, p], i) => `<section class="envbox ${KIT_ENV === k ? 'cur' : ''}"><h2>${l}${KIT_ENV === k ? ' <small>(vous êtes ici)</small>' : ''}</h2><p class="muted">Branche <code>${k === 'prod' ? 'main' : k}</code></p><p><a href="${esc(root + p)}" target="_blank" rel="noopener">${esc(root + p)}</a></p>
    ${i < 2 ? `<a class="btn ${i ? 'gold' : ''}" ${wf ? `href="${esc(wf)}" target="_blank" rel="noopener"` : 'aria-disabled="true"'}>Déployer vers ${ENVS[i + 1][1].toLowerCase()} →</a>` : ''}</section>`).join('')}</div>
  <section class="panel"><h2>Comment déployer</h2><ol><li>Cliquez sur « Déployer vers… » : la page GitHub de l’action <b>Promouvoir</b> s’ouvre.</li><li><b>Run workflow</b>, choisissez <code>test → recette</code> ou <code>recette → production</code>, puis <b>Run workflow</b>.</li><li>Après 1 à 2 minutes, la nouvelle version est en ligne dans l’environnement choisi. Rechargez la page.</li></ol>
  <p class="muted" style="font-size:12.5px">Aucun jeton GitHub n’est stocké dans le site : le déploiement se fait depuis votre compte GitHub. ${repo ? '' : 'Renseignez <code>depot</code> dans config.js (ex. « cc2spourtous/kitEcole ») pour activer les boutons.'}</p>
  <p class="muted" style="font-size:12.5px">Si la nouvelle version modifie les bases, relancez les scripts SQL dans les bases de l’environnement concerné avant de déployer.</p></section>
  <section class="panel"><h2>Bases de l’environnement « ${esc(KIT_ENV)} »</h2><table class="tbl"><tr><th>Base</th><th>Adresse</th></tr><tr><td>École (${esc(CFG.clientNom || CFG.client || '')})</td><td>${esc(isLocal ? 'mode local' : (CFG.supabaseUrl || '—'))}</td></tr><tr><td>Interface</td><td>${esc(DB_I ? DB_I.url : 'non déclarée')}</td></tr>${(CFG.defis || []).map(b => `<tr><td>Défis : ${esc(b.nom)} (${esc(b.type)})</td><td>${esc(b.url || 'non déclarée')}</td></tr>`).join('')}</table></section>`;
}
/* ---- Mode hors ligne ---- */
const OFF_PAGES = ['accueil', 's-routines', 'a-recre', 'a-apq', 'a-sport', 'a-cycles', 'apq-videos', 'routines', 'i-jeux', 'i-lecons', 'h-nutri', 'h-sed', 'h-ecran', 'h-mental', 'd-coop', 'confid'];
viewKiosk = (f => () => f() + `<div class="offlink"><button class="link" data-act="off-on">Utiliser hors ligne (accès rapide et fiches enregistrées)</button></div>`)(viewKiosk);
async function videoOffline(id, on){
  const c = await caches.open('kit-media'), urls = ['videos/' + id + '.mp4', 'videos/' + id + '.jpg'];
  if (on){ for (const u of urls){ const r = await fetch(u); if (r.ok) await c.put(u, r); } } else for (const u of urls) await c.delete(u);
}
async function videoCached(id){ try { const c = await caches.open('kit-media'); return !!(await c.match('videos/' + id + '.mp4')); } catch(e){ return false; } }
openVideo = (f => id => { f(id); videoCached(id).then(async ok => { if (!ok) return; const r = await (await caches.open('kit-media')).match('videos/' + id + '.mp4'); const v = document.querySelector('.vpvid'); if (v && r){ v.src = URL.createObjectURL(await r.blob()); v.play().catch(() => {}); } }); })(openVideo);
ui.voff = null;
apqVideosView = (f => () => {
  if (ui.voff == null){ ui.voff = {}; Promise.all(APQ_LIB.map(v => videoCached(v.id).then(ok => ui.voff[v.id] = ok))).then(render); }
  return f() + `<section class="panel"><h2>Vidéos disponibles hors ligne</h2><p class="muted" style="margin-top:0">Enregistrez sur cet appareil les vidéos à utiliser sans connexion (2 à 5 Mo chacune).</p><div class="ivlist">${APQ_LIB.map(v => `<label class="ivrow ${ui.voff[v.id] ? 'ok' : ''}"><input type="checkbox" data-voff="${v.id}" ${ui.voff[v.id] ? 'checked' : ''} ${OFFLINE ? 'disabled' : ''}> ${esc(v.t)} <small class="muted">${DUR_LBL[v.d] || ''}</small></label>`).join('')}</div></section>`;
})(apqVideosView);
Object.assign(KIT_VIEWS, {'m-valid': viewValid, 'm-deploy': viewDeploy});
document.addEventListener('input', e => { const t = e.target; if (t && t.dataset && t.dataset.ivk) ui.iv[t.dataset.ivk] = t.value; });
document.addEventListener('change', async e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.ivid){ await toggleValid(t.dataset.ivid); render(); }
  else if (t.dataset.voff){ t.disabled = true; try { await videoOffline(t.dataset.voff, t.checked); ui.voff[t.dataset.voff] = t.checked; } catch(err){ t.checked = !t.checked; } render(); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  switch (t.dataset.act){
    case 'iv-login': { const z = ui.iv; let em = z.u.trim(); if (em && !em.includes('@')) em = em.toLowerCase() + '@' + (CFG.devDomain || 'kit-ecole.local');
      const r = await iClient().auth.signInWithPassword({email: em, password: z.p}); z.ok = !r.error; z.err = r.error ? 'Identifiants incorrects pour la base interface.' : ''; z.p = ''; render(); break; }
    case 'iv-all': for (const it of LIB.filter(x => x.type === t.dataset.t && !isValid(x.id))) await toggleValid(it.id); render(); break;
    case 'off-on': try { sessionStorage.setItem('kit-offline', '1'); } catch(err){} location.reload(); break;
    case 'off-off': try { sessionStorage.removeItem('kit-offline'); } catch(err){} location.reload(); break;
  }
});
if (OFFLINE){ document.documentElement.classList.add('offline'); document.addEventListener('DOMContentLoaded', () => document.body.insertAdjacentHTML('afterbegin', '<div class="offtop">Mode hors ligne <button class="link" data-act="off-off">Revenir en ligne</button></div>')); }
setTimeout(loadValid, 300);
/* bibliothèques : vues */
Object.assign(KIT_VIEWS, {
  's-routines': () => viewLibrary('s-routines', {types: ['routine'], intro: 'Routines et pauses actives de 2 à 5 minutes, à faire en classe.'}),
  'a-recre': () => viewLibrary('seances', {types: ['recre', 'apq', 'sport'], preset: {f: {type: 'recre'}}, intro: 'Bibliothèque des séances : récrés actives, séances APQ et séances sport. Le filtre « Type » change de sous-famille.'}),
  'a-apq': () => viewLibrary('seances', {types: ['recre', 'apq', 'sport'], intro: 'Bibliothèque des séances : récrés actives, séances APQ et séances sport.'}),
  'a-sport': () => viewLibrary('seances', {types: ['recre', 'apq', 'sport'], intro: 'Bibliothèque des séances : récrés actives, séances APQ et séances sport.'}),
  'a-cycles': () => viewLibrary('cycles', {types: ['cycle'], intro: 'Cycles complets : progression de séances, situation de référence et évaluation.'}),
  'i-jeux': () => viewLibrary('i-jeux', {types: ['ijeu'], intro: 'Jeux qui font apprendre et bouger en même temps.'}),
  'i-lecons': () => viewLibrary('i-lecons', {types: ['ilecon'], intro: 'Leçons des disciplines (maths, français, SVT…) construites autour de l’activité physique.'})
});
/* le type de la bibliothèque « séances » suit l'onglet de sous-famille */
const SEANCE_TAB = {'a-recre': 'recre', 'a-apq': 'apq', 'a-sport': 'sport'};
go = (f => (k, ...a) => { if (ui.lad && Array.isArray(ui.lad.items)) ui.lad.items = ui.lad.items.filter(i => !i.saved); if (SEANCE_TAB[k]) lbState('seances').f.type = SEANCE_TAB[k]; return f(k, ...a); })(go);


applyLocalView = (f => v => {
  const m = /^(dev|prof)$/.exec(v), par = /^parent:(.+)$/.exec(v);
  f(m ? 'admin' : par ? 'eleve:' + par[1] : v);
  realRole = m ? v : role === 'eleve' ? 'eleve' : role;
  if (student) student.kind = par ? 'parent' : 'eleve';
  if (m || par){ localView = v; try { localStorage.setItem(RKEY, v); } catch(e){} }
  render();
})(applyLocalView);

/* ---------- Événements ---------- */
document.addEventListener('click', e => {
  const stage = e.target.closest('#stage');
  if (stage && ui.pod.manual && ctl.wake && !e.target.closest('[data-act]')){ ctl.wake(); return; }
  if (e.target.id === 'next'){ ctl.wake && ctl.wake(); return; }
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, id = t.dataset.id;
  switch (a){
    case 'tab': if (ui.tab !== t.dataset.tab) go(t.dataset.tab); break;
    case 'color': { const tm = teamOf(id); if (!tm) break; tm.color = PALETTE[(PALETTE.indexOf(tm.color) + 1) % PALETTE.length]; touch(); render(); break; }
    case 'del': {
      const key = t.dataset.kind + id;
      if (armed !== key){ arm(key); render(); break; }
      armed = null;
      if (t.dataset.kind === 'team'){ state.teams = state.teams.filter(x => x.id !== id); state.players.forEach(p => { p.teamIds = (p.teamIds || []).filter(x => x !== id); }); }
      else if (t.dataset.kind === 'challenge'){
        const last = state.challenges.length < 2;
        const gone = new Set(last ? [] : state.teams.filter(x => chIdsOf(x).length === 1 && inChal(x, id)).map(x => x.id));
        if (state.teams.some(x => inChal(x, id)) && state.players.length) putVersion(newVersion('Avant suppression du challenge')).catch(() => {});
        state.teams.forEach(x => { if (!gone.has(x.id) && inChal(x, id)){ x.challengeIds = chIdsOf(x).filter(k => k !== id); x.challengeId = x.challengeIds[0] || ''; } });
        state.teams = state.teams.filter(x => !gone.has(x.id)); state.players.forEach(p => { p.teamIds = (p.teamIds || []).filter(x => !gone.has(x)); });
        state.challenges = state.challenges.filter(x => x.id !== id); if (ui.ch === id) ui.ch = ''; ui.rank.team = 'all'; ui.pod.team = 'all';
      }
      else { state.players = state.players.filter(x => x.id !== id); delete state.steps[id]; if (ui.sel && ui.sel.pid === id) ui.sel = null; }
      touch(); render(); break;
    }
    case 'wipe': {
      const key = t.dataset.key;
      if (armed !== key){ arm(key); render(); break; }
      armed = null;
      if (state.players.length || state.teams.length) putVersion(newVersion('Avant effacement')).catch(() => {});
      state = keepAccess(emptyState()); touch(); render(); break;
    }
    case 'entry-mode': ui.entry.mode = t.dataset.mode; ui.imp = null; render(); break;
    case 'sv-restore': {
      if (!canWrite) break; const v = versions.find(x => x.id === id); if (!v) break;
      if (armed !== 'vr' + id){ arm('vr' + id); render(); break; }
      armed = null;
      svRun(async () => {
        await putVersion(newVersion('Avant restauration de « ' + v.name + ' »'));
        state = keepAccess(normalize(JSON.parse(JSON.stringify(v.state)))); touch();
        svMsg('Version « ' + v.name + ' » restaurée. Les données précédentes ont été gardées dans une version « Avant restauration ».');
      }); break;
    }
    case 'sv-del': {
      if (!canWrite) break;
      if (armed !== 'vd' + id){ arm('vd' + id); render(); break; }
      armed = null; svRun(async () => { await removeVersion(id); svMsg('Version supprimée.'); }); break;
    }
    case 'sv-export': exportOneVersion(id); break;
    case 'bk-export': exportBackup(); break;
    case 'bk-cancel': ui.sv.imp = null; svMsg(''); render(); break;
    case 'bk-add': {
      if (!canWrite || !ui.sv.imp) break; const imp = ui.sv.imp;
      svRun(async () => {
        await putVersion(newVersion(imp.label || ('Import de ' + imp.fileName), imp.state));
        const n = imp.withHist ? await mergeImportedVersions(imp) : 0;
        ui.sv.imp = null; svMsg('Ajouté à l’historique' + (n ? ' avec ' + n + ' version' + (n > 1 ? 's' : '') + ' du fichier' : '') + '. Les données actuelles n’ont pas changé.');
      }); break;
    }
    case 'bk-apply': {
      if (!canWrite || !ui.sv.imp) break;
      if (armed !== 'bk-apply'){ arm('bk-apply'); render(); break; }
      armed = null; const imp = ui.sv.imp;
      svRun(async () => {
        await putVersion(newVersion('Avant import de ' + imp.fileName));
        state = keepAccess(imp.state); touch();
        const n = imp.withHist ? await mergeImportedVersions(imp) : 0;
        ui.sv.imp = null; svMsg('Sauvegarde importée' + (n ? ' (' + n + ' version' + (n > 1 ? 's' : '') + ' ajoutée' + (n > 1 ? 's' : '') + ' à l’historique)' : '') + '. Les données précédentes sont dans la version « Avant import ».');
      }); break;
    }
    case 'wk-preset': { if (!canWrite) break; const p = weekPlayer(), n = +t.dataset.n, cur = (state.steps[p.id]||{})[t.dataset.date]; setSteps(p.id, t.dataset.date, cur === n ? null : n); refreshWeek(); break; }
    case 'wk-clear': { if (!canWrite) break; setSteps(weekPlayer().id, t.dataset.date, null); refreshWeek(); break; }
    case 'wk-fill': { if (!canWrite) break; const p = weekPlayer(), n = +t.dataset.n; weekDates().forEach(d => { if ((state.steps[p.id]||{})[d] == null) setSteps(p.id, d, n); }); refreshWeek(); break; }
    case 'wk-week': ui.entry.wdate = addDays(weekStartOf(ui.entry.wdate, state.weekStart), 7 * +t.dataset.n); render(); break;
    case 'pdf-open': ui.entry.pdf = !ui.entry.pdf; ui.entry.pdfMsg = ''; render(); break;
    case 'pdf-go': pdfGo(); break;
    case 'wk-fclear': ui.entry.fG = ui.entry.fT = ui.entry.fC = ''; render(); break;
    case 'wk-today': ui.entry.wdate = todayISO(); render(); break;
    case 'wk-pl': { const fo = t.dataset.focus; weekPlayerStep(+t.dataset.n); render(); if (fo) focusWeekInput(); break; }
    case 'day': ui.entry.date = addDays(ui.entry.date, +t.dataset.n); render(); break;
    case 'day-today': ui.entry.date = todayISO(); render(); break;
    case 'preset': { if (!canWrite) break; const n = +t.dataset.n; const cur = (state.steps[id]||{})[ui.entry.date]; setSteps(id, ui.entry.date, cur === n ? null : n); refreshRow(id); break; }
    case 'clear': setSteps(id, ui.entry.date, null); refreshRow(id); break;
    case 'import-go': applyImport(); break;
    case 'import-cancel': ui.imp = null; render(); break;
    case 'template': saveFile('modele-pas.csv', 'Nom;Équipe;Date;Pas\nMarie Dupont;Les Foulées;' + todayISO() + ';8500\nKarim Benali;Les Foulées;' + todayISO() + ';12300\n'); break;
    case 'per-clear': ui.period = {from:'', to:''}; render(); break;
    case 'basis': ui.basis = t.dataset.b; render(); break;
    case 'rank-team': ui.rank.team = id; render(); break;
    case 'export': {
      const rows = rankedPlayers(ui.rank.team).map((x,i) => [i+1, x.p.bib, x.p.name, (teamIn(x.p)||{name:''}).name, x.days, x.total].map(csvCell).join(';'));
      saveFile('classement-pas.csv', ['Rang;Dossard;Joueur;Équipe;Jours;Total ' + (isM() ? 'en mètres' : 'des pas'), ...rows].join('\n') + '\n'); break;
    }
    case 'logo-del': { if (!canWrite) break; const tm = teamOf(id); if (tm){ delete tm.logo; touch(); render(); } break; }
    case 'pod-scope': ui.pod.scope = t.dataset.s; render(); break;
    case 'w-add': {
      if (!canWrite) break; const w = ensureWorld(); if (w.cities.length >= 16) break;
      const v = $('#w-pick').value, c = CITY_DB.find(x => x[0] === v);
      w.cities.push(c ? {name:c[0], lat:c[1], lon:c[2]} : {name:'Étape ' + (w.cities.length + 1), lat:0, lon:0});
      touch(); render(); break;
    }
    case 'w-del': { if (!canWrite) break; const w = ensureWorld(); if (w.cities.length > 2){ w.cities.splice(+id, 1); touch(); render(); } break; }
    case 'w-up': case 'w-down': {
      if (!canWrite) break; const w = ensureWorld(), i = +id, j = a === 'w-up' ? i - 1 : i + 1;
      if (j >= 0 && j < w.cities.length){ [w.cities[i], w.cities[j]] = [w.cities[j], w.cities[i]]; touch(); render(); } break;
    }
    case 'ch-tab': ui.ch = id; ui.sel = null; ui.rank.team = 'all'; ui.pod.team = 'all'; render(); break;
    case 'pick-player': { const f = t.dataset.from || '';
      if (ui.sel && canWrite && ui.sel.pid !== id && f !== ui.sel.from){ movePlayer(ui.sel.pid, ui.sel.from, f, ui.sel.copy); ui.sel = null; touch(); render(); break; } ui.sel = (ui.sel && ui.sel.pid === id && ui.sel.from === f) ? null : {pid: id, from: f, copy: !!(ui.sel && ui.sel.copy)}; render(); break; }
    case 'sel-mode': if (ui.sel){ ui.sel.copy = t.dataset.m === 'copy'; render(); } break;
    case 'list-pick': ui.setup.list = t.dataset.l || ''; render(); break;
    case 'gs-clear': { if (!canWrite) break; const g = t.dataset.g; state.players.forEach(p => { if (p.list === g) p.list = ''; }); if (ui.setup.list === g) ui.setup.list = ''; touch(); render(); break; }
    case 'gs-del': { if (!canWrite) break; const g = t.dataset.g, key = 'gs' + g;
      if (armed !== key){ arm(key); render(); break; }
      armed = null; const gone = new Set(state.players.filter(p => p.list === g).map(p => p.id));
      if (gone.size) putVersion(newVersion('Avant suppression du groupe-source ' + g)).catch(() => {});
      state.players = state.players.filter(p => !gone.has(p.id)); gone.forEach(id2 => delete state.steps[id2]); if (ui.setup.list === g) ui.setup.list = ''; touch(); render(); break; }
    case 'sel-del': { if (!canWrite) break; if (armed !== 'selpl'){ arm('selpl'); render(); break; }
      armed = null; const gone = new Set(Object.keys(ui.setup.selp || {}));
      if (gone.size) putVersion(newVersion('Avant suppression de joueurs')).catch(() => {});
      state.players = state.players.filter(p => !gone.has(p.id)); gone.forEach(id2 => delete state.steps[id2]); ui.setup.selp = {}; touch(); render(); break; }
    case 'sel-none': ui.setup.selp = {}; armed = null; render(); break;
    case 'sel-cancel': ui.sel = null; ui.selT = null; render(); break;
    case 'setup-sub': ui.setup.sub = t.dataset.sub; ui.sel = null; ui.selT = null; render(); break;
    case 'pick-team': { const f = t.dataset.from || ''; ui.selT = (ui.selT && ui.selT.id === id && ui.selT.from === f) ? null : {id, from: f, copy: !!(ui.selT && ui.selT.copy)}; render(); break; }
    case 'selt-mode': if (ui.selT){ ui.selT.copy = t.dataset.m === 'copy'; render(); } break;
    case 'ch-col': { if (!ui.selT || !canWrite) break; moveTeam(ui.selT.id, ui.selT.from, t.dataset.cid || '', ui.selT.copy); ui.selT = null; touch(); render(); break; }
    case 'col-drop': {
      if (!ui.sel || !canWrite || e.target.closest('input,select,textarea,label,summary,form')) break;
      movePlayer(ui.sel.pid, ui.sel.from, t.dataset.tid || '', ui.sel.copy); ui.sel = null; touch(); render(); break;
    }
    case 'presets-reset': { if (!canWrite) break; state.presets = DEFAULT_PRESETS.slice(); touch(); render(); break; }
    case 'w-reset':
      if (!canWrite) break;
      if (armed !== 'w-reset'){ arm('w-reset'); render(); break; }
      armed = null; state.world = defaultWorld(); touch(); render(); break;
    case 'play': if (curScene().id === 'podium') play(); else playScene(); break;
    case 'anim': ui.pod.anim = id; render(); break;
    case 'export-video': exportVideo(); break;
    case 'exp-cancel': expRun++; { const b = $('#exp'); if (b) b.innerHTML = ''; } break;
    case 'exp-save': saveVideo(); break;
    case 'skip': ctl.skip = true; ctl.wake && ctl.wake(); break;
  }
});
document.addEventListener('change', e => {
  const t = e.target.closest('[data-chg]'); if (!t) return;
  const k = t.dataset.chg, id = t.dataset.id, val = t.value;
  switch (k){
    case 'team-ch': { if (!canWrite) break; const tm = teamOf(id); if (tm && chOf(val)){ tm.challengeId = val; touch(); render(); } break; }
    case 'pl-sel': { const m = ui.setup.selp = ui.setup.selp || {}; if (t.checked) m[id] = 1; else delete m[id]; armed = null; render(); break; }
    case 'pl-selall': { const m = ui.setup.selp = ui.setup.selp || {}; const q = norm(ui.setup.plq || ''); const lf = ui.setup.list; $$('#pl-rows .prow:not([hidden]) [data-chg=pl-sel]').forEach(c => { if (t.checked) m[c.dataset.id] = 1; else delete m[c.dataset.id]; }); armed = null; render(); break; }
    case 'gs-rename': { if (!canWrite) break; const nv = val.trim().slice(0, 40); state.players.forEach(p => { if (p.list === id) p.list = nv; }); if (ui.setup.list === id) ui.setup.list = nv; touch(); render(); break; }
    case 'wk-f': ui.entry[t.dataset.k] = val; if (t.dataset.k === 'fC' && ui.entry.fT){ const tm = teamOf(ui.entry.fT); if (val && tm && !inChal(tm, val)) ui.entry.fT = ''; } render(); break;
    case 'hide-placed': ui.setup.hidePlaced = t.checked; render(); break;
    case 'team-name': { const tm = teamOf(id); if (tm && val.trim()){ tm.name = val.trim(); touch(); } else if (tm) t.value = tm.name; break; }
    case 'player-name': { const p = state.players.find(x => x.id === id); if (p && val.trim()){ p.name = val.trim(); touch(); } else if (p) t.value = p.name; break; }
    case 'player-team': {
      if (!canWrite) break; const p = state.players.find(x => x.id === id), tid = t.dataset.tid; if (!p || !tid) break;
      const set = new Set(p.teamIds || []); if (t.checked) set.add(tid); else set.delete(tid);
      p.teamIds = state.teams.filter(x => set.has(x.id)).map(x => x.id); touch();
      const sm = $('#pt-' + id + ' summary'); if (sm) sm.textContent = pTeamsOf(p).map(x => x.name).join(', ') || 'Sans équipe'; break;
    }
    case 'player-list': { if (!canWrite) break; const p = state.players.find(x => x.id === id); if (p){ p.list = val.trim().slice(0, 40); touch(); render(); } break; }
    case 'team-ch': { if (!canWrite) break; const tm = teamOf(id); if (tm && chOf(val)){ tm.challengeId = val; touch(); render(); } break; }
    case 'ch-name': { const c = chOf(id); if (c && val.trim()){ c.name = val.trim(); touch(); } else if (c) t.value = c.name; break; }
    case 'ch-pick': ui.ch = val; ui.rank.team = 'all'; ui.pod.team = 'all'; render(); break;
    case 'steps': {
      const prev = (state.steps[id]||{})[ui.entry.date];
      if (!val.trim()){ setSteps(id, ui.entry.date, null); }
      else { const n = parseSteps(val); if (n == null){ refreshRow(id); break; } setSteps(id, ui.entry.date, n); }
      refreshRow(id); break;
    }
    case 'bk-hist': ui.sv.withHist = t.checked; break;
    case 'bk-imp-hist': if (ui.sv.imp) ui.sv.imp.withHist = t.checked; break;
    case 'wk-steps': {
      if (!canWrite) break; const p = weekPlayer(), date = t.dataset.date;
      if (!val.trim()) setSteps(p.id, date, null);
      else { const n = parseSteps(val); if (n != null) setSteps(p.id, date, n); }
      refreshWeek(); t.value = ((state.steps[p.id]||{})[date] != null) ? fmt(state.steps[p.id][date]) : ''; break;
    }
    case 'wk-player': ui.entry.pid = val; render(); break;
    case 'pdf-scope': ui.entry.pdfScope = val; ui.entry.pdfMsg = ''; render(); break;
    case 'maxp': { if (!canWrite) break; const n = Math.round(+String(val).replace(',', '.')); if (n >= 1 && n <= 99){ state.maxPlayers = n; touch(); } render(); break; }
    case 'presets': { if (!canWrite) break; const pr = cleanPresets(String(val).split(/[;\n]+/).map(x => parseSteps(x.trim().replace(/,/g, '.'))).filter(n => n != null)); if (pr){ state.presets = pr; touch(); } render(); break; }
    case 'basis-def': { if (!canWrite) break; state.basis = val === 'avg' || val === 'total' ? val : 'coef'; ui.basis = state.basis; touch(); render(); break; }
    case 'unit': { if (!canWrite) break; state.unit = val === 'm' ? 'm' : 'pas'; touch(); render(); break; }
    case 'wk-start': if (!canWrite) break; state.weekStart = +val; touch(); render(); break;
    case 'ent-date': if (val) { ui.entry.date = val; render(); } break;
    case 'ent-team': ui.entry.team = val; render(); break;
    case 'per-from': ui.period.from = val; render(); break;
    case 'per-to': ui.period.to = val; render(); break;
    case 'pod-team': ui.pod.team = val; render(); break;
    case 'pod-manual': ui.pod.manual = t.checked; break;
    case 'w-name': case 'w-lat': case 'w-lon': {
      if (!canWrite) break; const w = ensureWorld(), c = w.cities[+id]; if (!c) break;
      if (k === 'w-name'){ if (val.trim()) c.name = val.trim().slice(0, 40); }
      else { const x = parseFloat(String(val).replace(',', '.')), lim = k === 'w-lat' ? 90 : 180; if (isFinite(x) && Math.abs(x) <= lim) c[k === 'w-lat' ? 'lat' : 'lon'] = x; }
      touch(); render(); break;
    }
    case 'w-mode': { if (!canWrite) break; ensureWorld().mode = val === 'metres' ? 'metres' : 'ratio'; touch(); render(); break; }
    case 'w-ref': case 'w-pct': case 'w-m': {
      if (!canWrite) break; const x = parseFloat(String(val).replace(',', '.')), w = ensureWorld();
      if (isFinite(x) && x > 0){ if (k === 'w-ref') w.refSteps = Math.round(x); else if (k === 'w-pct') w.refPct = x; else w.m = x; w.mode = k === 'w-m' ? 'metres' : 'ratio'; touch(); }
      render(); break;
    }
    case 'imp-date': if (ui.imp && val) ui.imp.date = val; render(); break;
    case 'imp-mode': if (ui.imp) ui.imp.mode = val; break;
    case 'imp-create': if (ui.imp){ ui.imp.create = t.checked; render(); } break;
    case 'imp-team': if (ui.imp) ui.imp.teamId = val; break;
  }
});
document.addEventListener('toggle', e => { if (e.target.id === 'gs-mgr') ui.setup.mgr = e.target.open; }, true);
document.addEventListener('change', e => {
  if (e.target.id === 'file-in' && e.target.files[0]) handleFile(e.target.files[0]);
  if (e.target.id === 'bk-in' && e.target.files[0]) readBackupFile(e.target.files[0]);
  if (e.target.dataset && e.target.dataset.logo && e.target.files[0]) setTeamLogo(e.target.dataset.logo, e.target.files[0]);
});
document.addEventListener('click', e => { $$('.tsel[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.tsel[open]').forEach(d => { d.open = false; }); });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.id === 'bk-in-lbl'){ e.preventDefault(); const f = $('#bk-in'); if (f) f.click(); } });
document.addEventListener('input', e => {
  if (e.target.dataset && e.target.dataset.input === 'pool-q'){ const q = norm(e.target.value); $$('#pool-body .pchip').forEach(c => { c.hidden = !!q && !c.dataset.name.includes(q); }); }
  if (e.target.dataset && e.target.dataset.input === 'pl-q'){ ui.setup.plq = e.target.value; const q = norm(e.target.value); $$('#pl-rows .prow').forEach(c => { c.hidden = !!q && !c.dataset.name.includes(q); }); }
  if (e.target.dataset && e.target.dataset.input === 'ent-q'){ ui.entry.q = e.target.value; applyEntryFilter(); }
});
document.addEventListener('focusin', e => { const t = e.target; if (t && t.matches && t.matches('input[data-chg="wk-steps"]')) { const v0 = t.value; try { t.select(); } catch(_){} setTimeout(() => { if (t.value === v0 && document.activeElement === t){ try { t.select(); } catch(_){} } }, 0); } });
document.addEventListener('keydown', e => {
  const t = e.target;
  if (e.key !== 'Enter' || !t || !t.matches || !t.matches('input[data-chg="wk-steps"]')) return;
  e.preventDefault();
  const ins = $$('.wrow input'), i = ins.indexOf(t);
  if (i < ins.length - 1){ ins[i + 1].focus(); ins[i + 1].select(); }
  else { t.blur(); const b = $('#wk-next'); if (b) b.focus(); }
});
/* ---------- Glisser-déposer : constitution des équipes ---------- */
let drag = null;
document.addEventListener('dragstart', e => {
  const c = e.target.closest && e.target.closest('[data-drag]'); if (!c || !canWrite) return;
  drag = {kind: c.dataset.drag, id: c.dataset.id, from: c.dataset.from || ''};
  try { e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/plain', drag.kind + ':' + drag.id); } catch(_){}
  c.classList.add('dragging');
});
document.addEventListener('dragend', () => { drag = null; $$('.over').forEach(x => x.classList.remove('over')); $$('.dragging').forEach(x => x.classList.remove('dragging')); });
const dropOK = (z, d) => d && z && ((d.kind === 'player' && (z.dataset.drop === 'team' || z.dataset.drop === 'pool' || z.dataset.drop === 'list')) || (d.kind === 'team' && (z.dataset.drop === 'ch' || z.dataset.drop === 'chpool')));
document.addEventListener('dragover', e => {
  if (!drag) return; const z = e.target.closest && e.target.closest('[data-drop]'); if (!dropOK(z, drag)) return;
  e.preventDefault(); try { e.dataTransfer.dropEffect = (drag.kind === 'player' && z.dataset.drop === 'team' && (e.altKey || e.ctrlKey || e.metaKey)) ? 'copy' : 'move'; } catch(_){}
  $$('.over').forEach(x => { if (x !== z) x.classList.remove('over'); }); z.classList.add('over');
});
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('[data-drop]'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('over'); });
document.addEventListener('drop', e => {
  if (!drag) return; const z = e.target.closest && e.target.closest('[data-drop]'); if (!dropOK(z, drag)) return;
  e.preventDefault(); const d = drag; drag = null; if (!canWrite) return;
  if (d.kind === 'player' && z.dataset.drop === 'list'){ const p = state.players.find(x => x.id === d.id); if (p) p.list = z.dataset.lv || ''; }
  else if (d.kind === 'player') movePlayer(d.id, d.from, z.dataset.drop === 'team' ? z.dataset.id : '', e.altKey || e.ctrlKey || e.metaKey);
  else moveTeam(d.id, d.from, z.dataset.drop === 'ch' ? z.dataset.id : '', e.altKey || e.ctrlKey || e.metaKey);
  ui.sel = null; touch(); render();
});
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault(); if (!canWrite) return;
  const kind = f.dataset.form;
  if (kind === 'team'){
    const name = $('#new-team').value.trim(); if (!name) return;
    const cs = $('#new-team-ch'); state.teams.push({id: uid('t'), name, color: PALETTE[state.teams.length % PALETTE.length], challengeId: cs && chOf(cs.value) ? cs.value : newTeamCh(), challengeIds: cs && chOf(cs.value) ? [cs.value] : newTeamChs()});
    touch(); render(); $('#new-team') && $('#new-team').focus();
  } else if (kind === 'challenge'){
    const name = $('#new-ch').value.trim(); if (!name) return;
    const c = normCh({id: uid('c'), name}); state.challenges.push(c); if (state.challenges.length === 1) state.teams.forEach(tm => { tm.challengeIds = [c.id]; tm.challengeId = c.id; }); ui.ch = c.id; ui.rank.team = 'all'; ui.pod.team = 'all';
    touch(); render(); $('#new-ch') && $('#new-ch').focus();
  } else if (kind === 'player'){
    const name = $('#new-player').value.trim(); if (!name) return;
    { const sl = $('#new-player-team'); ui.setup.lastTeam = sl ? sl.value : ''; }
    const ls = $('#new-player-list'); state.players.push({id: uid('p'), name, teamIds: [], bib: state.nextBib++, list: ls ? ls.value.trim().slice(0, 40) : curListName()});
    touch(); render(); $('#new-player') && $('#new-player').focus();
  } else if (kind === 'version'){
    const name = ($('#sv-name').value.trim() || defaultVersionName()).slice(0, 80);
    svRun(async () => { await putVersion(newVersion(name)); svMsg('Version « ' + name + ' » enregistrée.'); });
  } else if (kind === 'bulk'){
    const names = $('#bulk-names').value.split(/\r?\n/).map(s => s.split(/[;\t]/)[0].trim()).filter(Boolean);
    if (!names.length) return;
    const bl = $('#bulk-list'), grp = bl ? bl.value.trim().slice(0, 40) : curListName();
    names.forEach(n => state.players.push({id: uid('p'), name: n, teamIds: ui.setup.lastTeam ? [ui.setup.lastTeam] : [], bib: state.nextBib++, list: grp}));
    touch(); render();
  }
});
document.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('#drop'); if (z){ e.preventDefault(); z.classList.add('over'); } });
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('#drop'); if (z) z.classList.remove('over'); });
document.addEventListener('drop', e => {
  const z = e.target.closest && e.target.closest('#drop'); if (!z) return;
  e.preventDefault(); z.classList.remove('over');
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
});

/* ---------- Démarrage ---------- */
/* Crochet de rendu hors ligne (utilisé pour fabriquer les vidéos côté serveur) */
window.__oiscl = {mods: () => ({EXOS, generateSheet, generateSession, ACTIVITES, FAMILLES, filterActs, MATERIEL, schemaSVG, FIG}), VW, VH, SCENES, drawVideoFrame, podiumItems, ui, makeEvents, preloadLogos, load: d => { state = normalize(d); }};
(async function boot(){
  const h = (location.hash || '').replace('#','');
  if (ALL_PAGES.includes(h)) ui.tab = h; else if (h === 'equipes') ui.tab = 'u-players';
  render();
  await bootSb();
})();
})();
