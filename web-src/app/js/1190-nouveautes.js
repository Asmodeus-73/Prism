/* ================= nouveautés après une mise à jour =================
   Au premier lancement d'une nouvelle version, Prism montre ce qui a changé : une page par nouveauté, avec une courte vidéo
   ou une illustration. Une seule fois par version (PREF 'newsSeen') ; Aide › Nouveautés la rouvre.
   Première ouverture de Prism sur l'appareil : rien ne s'affiche (la visite guidée s'en charge), la version est notée comme vue.
   Les vidéos sont dans web/media/nouveautes/ : WebM (VP9) puis MP4 (H.264) pour WebKit, quelques centaines de Ko chacune.
   Pour une nouvelle version : ajouter une entrée en tête de NEWS. Une nouveauté avec when() ne s'affiche que si when() répond vrai. */
(()=>{
const en=()=>document.documentElement.lang==='en';
const MEDIA='media/nouveautes/';
/* l'espace libre de la carte mémoire n'existe que dans l'app, et seulement si elle connaît la commande carte_volume */
async function hasCarte(){const T=window.__TAURI__;if(!T||!T.core||!T.core.invoke)return false;
  try{await T.core.invoke('carte_volume',{mount:''});return true}catch(e){return false}}
function cardIllustration(){const free=en()?'24.6 GB free':'24,6 Go libres';
  return `<div class="nw-ill nw-sd" aria-hidden="true">
    <svg class="nw-card" viewBox="0 0 64 80"><path d="M14 4h30l16 16v52a4 4 0 01-4 4H14a4 4 0 01-4-4V8a4 4 0 014-4z"/><path d="M22 4v14M30 4v14M38 4v14M46 8v10" class="nw-pins"/><text x="35" y="58" text-anchor="middle">SD</text></svg>
    <div class="nw-bar"><span>lac.jpg · 4000 × 3000 px</span><span class="nw-chip">EOS_DIGITAL · ${free}</span><span class="nw-v">Prism</span></div></div>`}
async function hasCartes(){const T=window.__TAURI__;if(!T||!T.core||!T.core.invoke)return false;
  try{await T.core.invoke('cartes_liste');return true}catch(e){return false}}
function cardsIllustration(){const L=en()?['Memory cards','Catalogue','All photos','Last 7 days','28.4 GB']:['Cartes mémoire','Catalogue','Toutes les photos','Importées ces 7 jours','28,4 Go'];
  return `<div class="nw-ill nw-cartes" aria-hidden="true"><div class="nw-side"><b>${L[0]}</b><span class="nw-cd">EOS_DIGITAL<small>${L[4]}</small><i></i></span><b>${L[1]}</b><span>${L[2]}</span><span>${L[3]}</span></div>
    <div class="nw-grid">${'<i></i>'.repeat(8)}</div></div>`}
/* l'explorateur : une carte ou un dossier parcouru sans import, et sa visionneuse */
function explorerIllustration(){const L=en()?['Memory cards','Browse a folder…','Thursday 18 December','RAW+JPEG']:['Cartes mémoire','Parcourir un dossier…','Jeudi 18 décembre','RAW+JPEG'];
  return `<div class="nw-ill nw-cartes nw-expl" aria-hidden="true"><div class="nw-side"><b>${L[0]}</b><span class="nw-cd">EOS_DIGITAL<small>24,6 Go</small><i></i></span><span>${L[1]}</span></div>
    <div class="nw-ex"><div class="nw-ex-h">${L[2]}</div><div class="nw-grid">${'<i></i>'.repeat(7)}<i class="nw-sel"><em>${L[3]}</em></i></div>
      <div class="nw-view"><span class="nw-z">100 %</span><div class="nw-pic"></div><div class="nw-film">${'<i></i>'.repeat(9)}</div></div></div></div>`}
const NEWS=[
  {v:'1.0.5',items:[
    {t:'Explorateur de photos',d:en()?'Click a memory card in the library to browse it without importing: thumbnails read from the RAW files, days and folders, a viewer with zoom, 100%, filmstrip, shooting details and histogram. In a browser, “Browse a folder…” opens a card or any folder. The settings button changes the grid and the viewer.':'Un clic sur une carte mémoire, dans la photothèque, la parcourt sans rien importer : vignettes tirées des RAW, jours et dossiers, visionneuse avec zoom, 100 %, pellicule, infos de prise de vue et histogramme. Dans le navigateur, « Parcourir un dossier… » ouvre une carte ou un dossier. Le bouton des réglages change la grille et la visionneuse.',
      html:explorerIllustration}]},
  {v:'1.0.4',items:[
    {t:'Manette de jeu',d:'Une manette Xbox, PlayStation ou Switch Pro pilote Prism. Le stick gauche déplace un pointeur, A clique. A maintenu peint ou glisse un curseur ; LB et RB changent d’outil.',
      video:'manette',act:{label:'Voir les boutons',fn:()=>window.gamepadDialog&&gamepadDialog()}},
    {t:'Espace libre de la carte mémoire',d:'Une photo ouverte depuis une carte SD affiche l’espace qui reste sur la carte. L’indication reste dans la barre d’état tant que la carte est branchée.',
      html:cardIllustration,when:hasCarte},
    {t:'Cartes mémoire dans la photothèque',d:'Les cartes SD et disques externes branchés apparaissent en haut de la barre latérale de la photothèque. Un clic ouvre leur fiche : espace par type de fichier, photos qui tiennent encore, appareils, jours de prise de vue. On y importe tout, les nouvelles ou certains jours, puis on éjecte la carte.',
      html:cardsIllustration,when:hasCartes}]}];

const num=v=>String(v||'0').split(/[.+-]/).slice(0,3).map(n=>parseInt(n,10)||0);
const cmp=(a,b)=>{const x=num(a),y=num(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];return 0};
const cur=()=>window.PRISM_VERSION||'';
async function keep(items){const out=[];for(const it of items){if(it.when){let ok=false;try{ok=await it.when()}catch(e){}if(!ok)continue}out.push(it)}return out}
/* les nouveautés des versions après `seen`, jusqu'à la version installée : une version sautée montre aussi celles d'avant (3 versions au plus) */
async function since(seen,now){const vs=NEWS.filter(n=>cmp(n.v,seen)>0&&cmp(n.v,now)<=0).slice(0,3);
  return {v:vs.length?vs[0].v:now,items:await keep(vs.flatMap(n=>n.items))}}

function media(it){
  if(it.video){const still=document.documentElement.classList.contains('no-anim')||matchMedia('(prefers-reduced-motion: reduce)').matches;
    return `<video class="nw-media" muted loop playsinline preload="metadata" poster="${MEDIA+it.video}.jpg" ${still?'controls':'data-auto'} aria-label="${esc(it.t)}">
      <source src="${MEDIA+it.video}.webm" type="video/webm"><source src="${MEDIA+it.video}.mp4" type="video/mp4"></video>`}
  if(it.html)return it.html();
  return ''}
function play(dl,i){dl.querySelectorAll('.nw-page').forEach((p,k)=>{p.hidden=k!==i;const v=p.querySelector('video[data-auto]');if(!v)return;
  if(k===i){v.currentTime=0;const r=v.play();if(r&&r.catch)r.catch(()=>{})}else v.pause()})}

function show(pack){if(!pack||!pack.items.length)return false;
  const items=pack.items,n=items.length;let i=0,dl=null;
  const body=`<p class="muted nw-ver">Prism ${esc(pack.v)}</p>${items.map((it,k)=>`<section class="nw-page"${k?' hidden':''}>
      <div class="nw-frame">${media(it)}</div><h4>${esc(it.t)}</h4><p>${esc(it.d)}</p>
      ${it.act?`<button class="btn sm nw-act" type="button" data-k="${k}">${esc(it.act.label)}</button>`:''}</section>`).join('')}
    ${n>1?`<div class="nw-dots" role="tablist">${items.map((it,k)=>`<button type="button" role="tab" data-i="${k}" aria-label="${esc(it.t)}"${k?'':' aria-selected="true"'}></button>`).join('')}</div>`:''}`;
  const go=k=>{if(!dl||!dl.isConnected)return;i=Math.max(0,Math.min(n-1,k));play(dl,i);
    dl.querySelectorAll('.nw-dots button').forEach((b,j)=>b.setAttribute('aria-selected',j===i?'true':'false'));
    const f=dl.querySelectorAll('.foot .btn');if(f[0])f[0].style.visibility=i?'':'hidden';if(f[1])f[1].textContent=i===n-1?'Fermer':'Suivant'};
  const buttons=n>1?[{label:'Précédent',onClick:()=>{if(dl&&dl.isConnected&&i>0)go(i-1);return false}},{label:'Suivant',primary:true,onClick:()=>{if(i<n-1){go(i+1);return false}}}]:[{label:'Fermer',primary:true}];
  const onKey=e=>{if(!dl||!dl.isConnected){removeEventListener('keydown',onKey,true);return}
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){if(e.target&&e.target.closest&&e.target.closest('input,textarea,select'))return;e.preventDefault();e.stopPropagation();go(i+(e.key==='ArrowRight'?1:-1))}};
  dl=dialog({title:'Nouveautés',body,buttons,onOpen:el=>{el.classList.add('nw');
    el.addEventListener('click',e=>{const d=e.target.closest('.nw-dots button');if(d){go(+d.dataset.i);return}
      const a=e.target.closest('.nw-act');if(a){const it=items[+a.dataset.k];closeDialog();setTimeout(()=>it.act.fn(),0)}})}});
  /* Échap ou clic à côté : la fenêtre se ferme, quelle que soit la page */
  const s=document.getElementById('scrim');if(s)s._cancel=()=>closeDialog();
  addEventListener('keydown',onKey,true);go(0);
  const f=dl.querySelector('.foot .btn.primary');if(f)try{f.focus({preventScroll:true})}catch(e){}
  return true}

/* Aide › Nouveautés : la version installée, ou la plus récente décrite */
async function open(){const now=cur(),e=NEWS.find(x=>cmp(x.v,now)<=0)||NEWS[0];
  const pack={v:e.v,items:await keep(e.items)};if(!show(pack))toast('Rien de nouveau à montrer pour cette version')}

/* après une mise à jour : une seule fois, quand rien d'autre n'est ouvert */
async function check(opts={}){const now=opts.version||cur();if(!now)return false;
  const seen=PREF.get('newsSeen',null);
  if(seen===null&&PREF_NEW&&!opts.force){PREF.set('newsSeen',now);return false}   // première ouverture de Prism : rien à comparer
  if(seen!==null&&cmp(now,seen)<=0)return false;
  const pack=await since(seen===null?'0':seen,now);PREF.set('newsSeen',now);
  if(!pack.items.length)return false;
  return show(pack)}
function busy(){return !!(document.getElementById('scrim')||document.getElementById('tour')||document.getElementById('pop')||(typeof LIB!=='undefined'&&LIB.open)||document.hidden)}
function later(tries){if(tries<=0)return;setTimeout(()=>{if(busy()){later(tries-1);return}check().catch(e=>console.warn('Nouveautés :',e))},tries===15?2200:2000)}
if(!navigator.webdriver)later(15);
else{const s=PREF.get('newsSeen',null);if(s===null&&cur())PREF.set('newsSeen',cur())}

window.PrismNews={NEWS,check,open,show,since,cmp};
{const H=MENU2.help,_h=H.items;H.items=function(){const a=_h.apply(this,arguments),i=a.findIndex(x=>x&&x.label==='Visite guidée');a.splice(i<0?0:i+1,0,MI('Nouveautés',{icon:'info',fn:open}));return a}}
if(typeof LANG_EN2!=='undefined')Object.assign(LANG_EN2,{'Nouveautés':'What’s new','Précédent':'Previous','Suivant':'Next','Voir les boutons':'See the buttons',
  'Rien de nouveau à montrer pour cette version':'Nothing new to show for this version',
  'Une manette Xbox, PlayStation ou Switch Pro pilote Prism. Le stick gauche déplace un pointeur, A clique. A maintenu peint ou glisse un curseur ; LB et RB changent d’outil.':'An Xbox, PlayStation or Switch Pro controller drives Prism. The left stick moves a pointer, A clicks. Hold A to paint or drag a slider; LB and RB change tools.',
  'Espace libre de la carte mémoire':'Free space on the memory card',
  'Une photo ouverte depuis une carte SD affiche l’espace qui reste sur la carte. L’indication reste dans la barre d’état tant que la carte est branchée.':'A photo opened from an SD card shows the space left on the card. It stays in the status bar while the card is plugged in.'});
})();
