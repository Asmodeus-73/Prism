/* ================= cartes mémoire dans la photothèque (app de bureau) =================
   La barre latérale de la photothèque liste les cartes SD, clés USB et disques externes branchés (src-tauri/src/carte.rs,
   relus toutes les 4 s tant que la photothèque est ouverte). Un clic ouvre la fiche de la carte : espace occupé par type,
   photos qui tiennent encore, appareils, jours de prise de vue, dossiers, corbeille de la carte ; puis importer, ouvrir
   dans l'Explorateur ou le Finder, éjecter.
   Les photos importées depuis une carte sont notées (PREF 'cartesVues', une empreinte courte par fichier) : « Seulement
   les nouvelles » les saute sans relire leurs octets ; les doublons restent écartés par importToLibrary de toute façon. */
(()=>{
const D=()=>window.PRISM_DESKTOP;
const en=()=>document.documentElement.lang==='en';
const tr=(fr,e)=>en()?e:fr;
const CM={list:[],sig:'',timer:0,ok:null,shown:new Set()};
const sz=b=>{b=+b||0;const u=b>=1e12?['To','TB',1e12]:b>=1e9?['Go','GB',1e9]:b>=1e6?['Mo','MB',1e6]:['Ko','KB',1e3],v=b/u[2];
  return new Intl.NumberFormat(en()?'en':'fr-FR',{maximumFractionDigits:v<10?1:0}).format(v)+' '+(en()?u[1]:u[0])};
const nf=n=>new Intl.NumberFormat(en()?'en':'fr-FR').format(n);
const pl=(n,one,many)=>`${nf(n)} ${n>1?many:one}`;
const base=p=>p.split('/').pop();
const stem=p=>p.replace(/\.[^./]+$/,'').toUpperCase();
const dir=p=>{const a=p.split('/');a.pop();return a.join('/')||'/'};
const dayKey=ms=>{const d=new Date(ms);return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const dayLabel=(k,long)=>{const[y,m,d]=k.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString(en()?'en-GB':'fr-FR',long?{weekday:'long',day:'numeric',month:'long',year:'numeric'}:{day:'numeric',month:'short'})};

/* la commande n'existe que dans une app assez récente */
async function avail(){const d=D();if(!d||!d.invoke)return false;if(CM.ok!=null&&CM.d===d)return CM.ok;CM.d=d;
  try{await d.invoke('cartes_liste');CM.ok=true}catch(e){CM.ok=false}return CM.ok}

/* ---- l'appareil photo, d'après le nom des dossiers (100CANON, 100MSDCF…), des fichiers et l'extension RAW ---- */
const BRAND=[[/CANON|^_?MG_|\.(CR2|CR3|CRW)$/,'Canon'],[/NIKON|^DSC_|\.(NEF|NRW)$/,'Nikon'],[/MSDCF|M4ROOT|^DSC\d|\.(ARW|SRF|SR2)$/,'Sony'],[/_FUJI|^DSCF|\.RAF$/,'Fujifilm'],
  [/OMSYS/,'OM System'],[/OLYMP|\.(ORF|ORI)$/,'Olympus'],[/_PANA|^P\d{7}|\.RW2$/,'Panasonic'],[/PENTX|^IMGP|\.PEF$/,'Pentax'],[/RICOH|^R\d{7}/,'Ricoh'],[/LEICA|^L\d{7}/,'Leica'],
  [/HASBL|\.3FR$/,'Hasselblad'],[/SIGMA|\.X3F$/,'Sigma'],[/GOPRO|^G[OHX]\d{6}/,'GoPro'],[/^DJI_|DJI/,'DJI'],[/APPLE|\.(HEIC)$/,'iPhone'],[/^SAM_|\.SRW$/,'Samsung'],[/INSTA|\.INSV$/,'Insta360']];
function brand(p){const u=p.toUpperCase(),parts=u.split('/'),f=parts.pop(),d=parts.join('/');
  for(const[re,n]of BRAND)if(re.test(d))return n;for(const[re,n]of BRAND)if(re.test(f))return n;return''}

/* ---- empreintes des fichiers déjà importés, par carte ---- */
const cardKey=v=>v.name+'|'+v.total;
const fkey=f=>{let h=2166136261;const s=f.p+'|'+f.s+'|'+Math.round(f.m/2000);for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(36)};
const seenSet=v=>new Set((PREF.get('cartesVues',{})||{})[cardKey(v)]||[]);
function markSeen(v,files){const all=PREF.get('cartesVues',{})||{},k=cardKey(v),s=new Set(all[k]||[]);files.forEach(f=>s.add(fkey(f)));
  all[k]=[...s].slice(-20000);const keys=Object.keys(all);if(keys.length>12)delete all[keys[0]];PREF.set('cartesVues',all)}

/* ---- barre latérale ---- */
const ICON='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 2.5h6.5l3 3V16a1.5 1.5 0 01-1.5 1.5H6A1.5 1.5 0 014.5 16V4A1.5 1.5 0 016 2.5z"/><path d="M8 2.5v3M10.5 2.5v3M13 3.5v2"/></svg>';
/* les cartes branchées (app de bureau), puis un dossier au choix : une carte lue par le lecteur du navigateur, ou tout autre dossier de photos */
function sectionHTML(){const cur=window.PrismExplorer&&window.PrismExplorer.current();
  return `<div class="lb-h">${D()&&CM.list.length?tr('Cartes mémoire','Memory cards'):tr('Cartes et dossiers','Cards and folders')}</div>${CM.list.map(v=>{const low=v.total&&v.free<v.total/10,pc=v.total?Math.round((1-v.free/v.total)*100):0;
    return `<button class="lb-nav lb-carte${low?' low':''}${cur===v.mount?' on':''}" data-carte="${esc(v.mount)}" style="--pc:${pc}%" title="${esc(tr(`${v.name} : ${sz(v.free)} libres sur ${sz(v.total)} (${pc} % occupés)`,`${v.name}: ${sz(v.free)} free of ${sz(v.total)} (${pc}% used)`))}"><span>${esc(v.name)}</span><small>${sz(v.free)}</small></button>`}).join('')}
    <button class="lb-nav lb-pick" data-cmx-pick title="${esc(tr('Parcourir les photos d’une carte ou d’un dossier sans les importer','Browse the photos of a card or folder without importing them'))}"><span>${tr('Parcourir un dossier…','Browse a folder…')}</span></button>`}
const _side=sideHTML;sideHTML=function(){return`<div id="lbCartes">${sectionHTML()}</div>`+_side.apply(this,arguments)};
async function refresh(){const d=D();if(!d||!(await avail()))return;let list;try{list=await d.invoke('cartes_liste')}catch(e){return}
  list=(list||[]).sort((a,b)=>a.name.localeCompare(b.name));const sig=JSON.stringify(list);if(sig===CM.sig)return;
  const before=new Set(CM.list.map(v=>v.mount));CM.list=list;CM.sig=sig;
  const box=document.getElementById('lbCartes');if(box)box.innerHTML=sectionHTML();
  /* une carte branchée pendant que la photothèque est ouverte : un mot, une fois par branchement */
  if(CM.started)list.filter(v=>!before.has(v.mount)).forEach(v=>toast(tr(`Carte « ${v.name} » détectée : ${sz(v.free)} libres. Touchez-la à gauche pour voir son contenu.`,`Card “${v.name}” detected: ${sz(v.free)} free. Click it on the left to see what it holds.`),5000));
  CM.started=true;
  window.dispatchEvent(new CustomEvent('prism-cartes',{detail:list}));
  const open=document.querySelector('.cm-dlg');if(open&&!list.some(v=>v.mount===open.dataset.mount)){closeDialog();toast(tr('La carte a été retirée','The card was removed'))}}
function watch(){clearInterval(CM.timer);CM.timer=setInterval(()=>{if(typeof LIB==='undefined'||!LIB.open){clearInterval(CM.timer);CM.timer=0;CM.started=false;return}if(!document.hidden)refresh()},4000)}
const _ol=openLibrary;openLibrary=async function(){const r=await _ol.apply(this,arguments);if(await avail()){CM.started=false;await refresh();CM.started=true;watch()}return r};
/* une carte de la barre latérale s'ouvre dans l'explorateur (1197) ; la fiche reste à un bouton de là */
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-carte]');if(!b)return;e.preventDefault();e.stopPropagation();
  if(window.PrismExplorer)window.PrismExplorer.openCard(b.dataset.carte);else cardDialog(b.dataset.carte)},true);

/* ---- la fiche de la carte ---- */
function analyse(det,v){const files=det.files||[],seen=seenSet(v);
  const shots=files.filter(f=>f.k!==2),rawStems=new Set(shots.filter(f=>f.k===1).map(f=>dir(f.p)+'/'+stem(base(f.p))));
  const pairs=shots.filter(f=>f.k===0&&rawStems.has(dir(f.p)+'/'+stem(base(f.p)))).length;
  const nShots=shots.length-pairs,shotBytes=det.bytes[0]+det.bytes[1];
  const per=nShots?shotBytes/nShots:0,left=per?Math.floor(v.free/per):0;
  const brands=new Map(),days=new Map(),folders=new Map();let first=Infinity,last=0;
  for(const f of files){const b=brand(f.p);if(b&&f.k!==2)brands.set(b,(brands.get(b)||0)+1);
    if(f.m>0){first=Math.min(first,f.m);last=Math.max(last,f.m);if(f.k!==2){const k=dayKey(f.m);days.set(k,(days.get(k)||0)+1)}}
    const d=dir(f.p),e=folders.get(d)||{n:0,b:0,r:0,v:0};e.n++;e.b+=f.s;if(f.k===1)e.r++;if(f.k===2)e.v++;folders.set(d,e)}
  const fresh=shots.filter(f=>!seen.has(fkey(f))).length;
  return{files,shots,pairs,nShots,per,left,brands,days,folders,first:isFinite(first)?first:0,last,fresh,known:shots.length-fresh}}

function spaceBar(det,v){const used=Math.max(0,v.total-v.free),seg=[['raw',det.bytes[1],tr('RAW','RAW')],['jpg',det.bytes[0],tr('Photos','Photos')],['vid',det.bytes[2],tr('Vidéos','Videos')],
    ['trash',det.trash_bytes,tr('Corbeille de la carte','Card trash')],['oth',Math.max(0,used-det.bytes[0]-det.bytes[1]-det.bytes[2]-det.trash_bytes),tr('Autres et système','Other and system')],['lib',v.free,tr('Libre','Free')]].filter(s=>s[1]>0);
  const t=v.total||1;
  return `<div class="cm-bar" role="img" aria-label="${esc(seg.map(s=>s[2]+' '+sz(s[1])).join(', '))}">${seg.map(s=>`<span class="cm-${s[0]}" style="flex-grow:${Math.max(s[1]/t,.004)}" title="${esc(s[2]+' : '+sz(s[1]))}"></span>`).join('')}</div>
    <div class="cm-leg">${seg.map(s=>`<span><i class="cm-${s[0]}"></i>${esc(s[2])} <b>${sz(s[1])}</b></span>`).join('')}</div>`}

function cardDialog(mount){const v0=CM.list.find(v=>v.mount===mount);if(!v0)return;
  const dl=dialog({title:v0.name,body:`<div class="cm-wait">${tr('Lecture de la carte…','Reading the card…')}</div>`,buttons:[{label:tr('Fermer','Close')}]});
  dl.classList.add('wide','cm-dlg');dl.dataset.mount=mount;
  D().invoke('carte_details',{mount}).then(det=>{if(!dl.isConnected)return;fill(dl,det)}).catch(e=>{if(!dl.isConnected)return;$('.body',dl).innerHTML=`<p>${esc(tr('Carte illisible : ','Card unreadable: ')+(e&&e.message||e))}</p>`})}

function fill(dl,det){const v=det.volume,a=analyse(det,v),pc=v.total?Math.round(v.free/v.total*100):0,low=v.free<v.total/10,mac=/Mac/.test(navigator.platform),win=/Win/.test(navigator.platform);
  const sel=new Set();
  const tile=(n,l,sub)=>`<div class="cm-tile"><b>${n}</b><span>${l}</span>${sub?`<small>${sub}</small>`:''}</div>`;
  const ds=[...a.days].sort((x,y)=>x[0]<y[0]?-1:1),maxD=Math.max(1,...ds.map(d=>d[1]));
  const fo=[...a.folders].sort((x,y)=>y[1].b-x[1].b);
  const kind=det.dcim?tr('Carte d’appareil photo','Camera card'):tr('Support amovible','Removable drive');
  $('.body',dl).innerHTML=`
    <div class="cm-head">${ICON}<div><div class="cm-kind">${esc(kind)}${v.read_only?` <em class="cm-ro">${tr('Lecture seule','Read-only')}</em>`:''}</div>
      <div class="muted">${esc([v.fs,sz(v.total),v.mount].filter(Boolean).join(' · '))}</div></div>
      <div class="cm-free${low?' low':''}"><b>${sz(v.free)}</b><span>${tr(`libres (${pc} %)`,`free (${pc}%)`)}</span></div></div>
    ${spaceBar(det,v)}
    ${low?`<p class="cm-warn">${tr('Moins de 10 % d’espace libre : importez puis videz la carte avant la prochaine sortie.','Under 10% free: import, then clear the card before your next shoot.')}</p>`:''}
    <div class="cm-tiles">
      ${tile(nf(det.count[0]),tr('photos','photos'),det.count[0]?sz(det.bytes[0]):'')}
      ${tile(nf(det.count[1]),'RAW',det.count[1]?sz(det.bytes[1]):'')}
      ${tile(nf(det.count[2]),tr('vidéos','videos'),det.count[2]?sz(det.bytes[2]):'')}
      ${tile(a.left?'≈ '+nf(a.left):'—',tr('photos tiennent encore','more photos fit'),a.per?tr(`à ${sz(a.per)} par vue`,`at ${sz(a.per)} per shot`):'')}
    </div>
    ${a.pairs?`<p class="muted cm-note">${tr(`${pl(a.pairs,'vue est enregistrée','vues sont enregistrées')} en RAW + JPEG.`,`${nf(a.pairs)} shot${a.pairs>1?'s are':' is'} saved as RAW + JPEG.`)}</p>`:''}
    ${a.brands.size?`<div class="cm-sec"><h4>${tr('Appareils','Cameras')}</h4><div class="cm-chips">${[...a.brands].sort((x,y)=>y[1]-x[1]).map(([b,n])=>`<span class="chip">${esc(b)} <small>${nf(n)}</small></span>`).join('')}</div></div>`:''}
    ${ds.length?`<div class="cm-sec"><h4>${tr('Prises de vue','Shots')} <small class="muted">${a.first?esc(dayLabel(dayKey(a.first),true))+(ds.length>1?' → '+esc(dayLabel(dayKey(a.last),true)):''):''} · ${pl(ds.length,tr('jour','day'),tr('jours','days'))}</small></h4>
      <div class="cm-days" role="group" aria-label="${tr('Photos par jour : touchez un jour pour n’importer que celui-là','Photos per day: click a day to import only that one')}">${ds.slice(-60).map(([k,n])=>`<button type="button" class="cm-day" data-day="${k}" aria-pressed="false" title="${esc(dayLabel(k,true)+' : '+pl(n,'photo','photos'))}"><i style="height:${Math.max(6,Math.round(n/maxD*100))}%"></i><span>${esc(dayLabel(k))}</span></button>`).join('')}</div>
      <p class="muted cm-note" id="cmDayNote">${tr('Touchez des jours pour n’importer que ceux-là.','Click days to import only those.')}</p></div>`:''}
    ${fo.length?`<div class="cm-sec"><h4>${tr('Dossiers','Folders')}</h4><div class="cm-fold">${fo.slice(0,12).map(([d,e])=>`<div><span>${esc(d)}</span><span class="muted">${[e.n-e.r-e.v?pl(e.n-e.r-e.v,'photo','photos'):'',e.r?nf(e.r)+' RAW':'',e.v?pl(e.v,tr('vidéo','video'),tr('vidéos','videos')):''].filter(Boolean).join(' · ')}</span><b>${sz(e.b)}</b></div>`).join('')}${fo.length>12?`<div class="muted">${tr(`et ${fo.length-12} autres`,`and ${fo.length-12} more`)}</div>`:''}</div></div>`:''}
    ${det.trash_bytes?`<p class="cm-warn">${tr(`${sz(det.trash_bytes)} dans la corbeille de la carte (${pl(det.trash_files,'fichier','fichiers')}) : ces fichiers occupent encore de la place. Videz la corbeille ${mac?'du Finder':win?'de Windows':'du système'} avec la carte branchée, ou formatez la carte dans l’appareil.`,`${sz(det.trash_bytes)} in the card's trash (${nf(det.trash_files)} file${det.trash_files>1?'s':''}): they still take space. Empty the ${mac?'Finder':'system'} trash with the card plugged in, or format the card in the camera.`)}</p>`:''}
    ${det.partial?`<p class="muted cm-note">${tr('Carte très remplie : les chiffres portent sur les 200 000 premiers fichiers.','Very full card: the numbers cover the first 200,000 files.')}</p>`:''}
    ${a.shots.length?`<div class="cm-sec cm-imp"><h4>${tr('Importer dans la photothèque','Import into the library')}</h4>
      <label><input type="checkbox" id="cmNew" ${a.known?'checked':''}> ${tr(`Seulement les nouvelles (${nf(a.fresh)} sur ${nf(a.shots.length)}, ${nf(a.known)} déjà importées)`,`New ones only (${nf(a.fresh)} of ${nf(a.shots.length)}, ${nf(a.known)} already imported)`)}</label>
      ${a.pairs?`<label><input type="checkbox" id="cmPair" checked> ${tr('RAW + JPEG : importer le RAW seul','RAW + JPEG: import the RAW only')}</label>`:''}</div>`:`<p class="muted">${tr('Aucune photo sur cette carte.','No photos on this card.')}</p>`}`;
  const foot=$('.foot',dl);foot.innerHTML='';
  const btn=(label,fn,cls='')=>{const b=document.createElement('button');b.className='btn'+cls;b.textContent=label;b.onclick=fn;foot.appendChild(b);return b};
  btn(tr('Fermer','Close'),closeDialog);
  btn(mac?tr('Afficher dans le Finder','Show in Finder'):win?tr('Ouvrir dans l’Explorateur','Open in Explorer'):tr('Ouvrir le dossier','Open folder'),()=>D().invoke('carte_ouvrir',{mount:v.mount}).catch(e=>toast(String(e&&e.message||e))));
  btn(tr('Éjecter','Eject'),()=>eject(v));
  const go=a.shots.length?btn('',()=>{const list=pick();if(!list.length){toast(tr('Aucune photo à importer avec ces choix','No photos to import with these choices'));return}closeDialog();importCard(v,list)},' primary'):null;
  function pick(){const onlyNew=$('#cmNew',dl)?.checked,pair=$('#cmPair',dl)?.checked,seen=onlyNew?seenSet(v):null,raws=new Set(a.shots.filter(f=>f.k===1).map(f=>dir(f.p)+'/'+stem(base(f.p))));
    return a.shots.filter(f=>(!sel.size||sel.has(dayKey(f.m)))&&(!seen||!seen.has(fkey(f)))&&!(pair&&f.k===0&&raws.has(dir(f.p)+'/'+stem(base(f.p)))))}
  const upd=()=>{if(!go)return;const n=pick().length;go.textContent=n?tr(`Importer ${pl(n,'photo','photos')}`,`Import ${nf(n)} photo${n>1?'s':''}`):tr('Rien à importer','Nothing to import');go.disabled=!n;
    const note=$('#cmDayNote',dl);if(note)note.textContent=sel.size?tr(`${pl(sel.size,'jour choisi','jours choisis')}. Touchez-les de nouveau pour revenir à tous.`,`${nf(sel.size)} day${sel.size>1?'s':''} chosen. Click again to go back to all.`):tr('Touchez des jours pour n’importer que ceux-là.','Click days to import only those.')};
  dl.querySelectorAll('.cm-day').forEach(b=>b.onclick=()=>{const k=b.dataset.day;sel.has(k)?sel.delete(k):sel.add(k);b.setAttribute('aria-pressed',sel.has(k));upd()});
  dl.querySelectorAll('#cmNew,#cmPair').forEach(c=>c.onchange=upd);upd();
  const days=$('.cm-days',dl);if(days)days.scrollLeft=days.scrollWidth}

async function eject(v){try{await D().invoke('carte_ejecter',{mount:v.mount})}catch(e){toast(tr('Éjection impossible : ','Could not eject: ')+(String(e&&e.message||e)||tr('la carte est peut-être utilisée par une autre app','another app may be using it')),6000);return}
  closeDialog();if(window.PrismExplorer&&window.PrismExplorer.current()===v.mount)window.PrismExplorer.close();toast(tr(`« ${v.name} » éjectée : vous pouvez la retirer`,`“${v.name}” ejected: you can pull it out`),5000);CM.sig='';setTimeout(refresh,1500)}

/* lecture par lots (512 Mo, 40 fichiers) : une carte pleine de RAW ne passe pas en mémoire d'un coup */
async function importCard(v,list){const d=D(),lots=[];let cur=[],b=0;
  for(const f of list){if(cur.length&&(cur.length>=40||b+f.s>512e6)){lots.push(cur);cur=[];b=0}cur.push(f);b+=f.s}if(cur.length)lots.push(cur);
  let done=0,bad=0;
  for(let i=0;i<lots.length;i++){const files=[],from=new Map();
    try{for(const f of lots[i]){busy(true,tr(`Lecture de la carte : ${done+files.length+1} / ${list.length}`,`Reading the card: ${done+files.length+1} / ${list.length}`),(done+files.length)/list.length);
        try{const bytes=new Uint8Array(await d.invoke('carte_lire',{mount:v.mount,path:f.p}));const file=new File([bytes],base(f.p),{lastModified:f.m||Date.now()});
          try{Object.defineProperty(file,'webkitRelativePath',{value:v.name+'/'+base(f.p)})}catch(e){}files.push(file);from.set(file,f)}catch(e){console.warn('carte',f.p,e);bad++}}}
    finally{busy(false)}
    if(!files.length)continue;
    if(lots.length>1)toast(tr(`Lot ${i+1} sur ${lots.length}`,`Batch ${i+1} of ${lots.length}`),2500);
    await importToLibrary(files);
    /* notées comme vues : celles qui sont dans la photothèque après coup (importées, ou déjà là) ; une photo illisible reste à reprendre */
    try{const have=new Set(LIB.items.map(it=>it.lib&&it.lib.fp).filter(Boolean)),ok=[];for(const f of files)if(have.has(await fingerprint(f)))ok.push(from.get(f));markSeen(v,ok)}catch(e){}
    done+=lots[i].length}
  if(bad)toast(tr(`${pl(bad,'photo n’a pas pu être lue','photos n’ont pas pu être lues')} sur la carte`,`${nf(bad)} photo${bad>1?'s':''} could not be read from the card`),6000);
  if(typeof LIB!=='undefined'&&!LIB.open&&list.length>1)openLibrary()}

window.PrismCartes={dialog:cardDialog,refresh,list:()=>CM.list,seen:seenSet,fkey,import:importCard,eject};

const st=document.createElement('style');st.textContent=`
.lb-nav.lb-carte{position:relative;--ic:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23000' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 2.5h6.5l3 3V16a1.5 1.5 0 01-1.5 1.5H6A1.5 1.5 0 014.5 16V4A1.5 1.5 0 016 2.5z'/%3E%3Cpath d='M8 2.5v3M10.5 2.5v3M13 3.5v2'/%3E%3C/svg%3E")}
#lbCartes{display:flex;flex-direction:column;gap:1px}
#lbCartes .lb-nav{width:100%;min-width:0}#lbCartes .lb-nav span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#lbCartes .lb-nav small{flex:none}
.lb-carte::after{content:"";position:absolute;left:36px;right:10px;bottom:3px;height:2px;border-radius:1px;background:linear-gradient(90deg,var(--accent) var(--pc),var(--line-2) 0);opacity:.8}
body:not(.atelier) .lb-carte::after{left:8px;right:8px}
.lb-nav.lb-pick{--ic:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23000' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 6.5V15a1 1 0 001 1h12a1 1 0 001-1V8a1 1 0 00-1-1h-6L8.5 5H4a1 1 0 00-1 1.5z'/%3E%3C/svg%3E");color:var(--fg-3)}
.lb-carte.low::after{background:linear-gradient(90deg,var(--warn) var(--pc),var(--line-2) 0)}.lb-carte.low small{color:var(--warn)}
.cm-head>svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;flex:none}
.cm-wait{padding:30px 0;text-align:center;color:var(--fg-2)}
.cm-head{display:flex;align-items:center;gap:12px}.cm-head>svg{width:34px;height:34px;stroke-width:1.1;color:var(--fg-2)}.cm-head>div:nth-child(2){flex:1;min-width:0}.cm-kind{font-weight:600}
.cm-ro{font-style:normal;font-size:11px;border:1px solid var(--line-2);border-radius:6px;padding:1px 6px;margin-left:4px;color:var(--fg-2)}
.cm-free{text-align:right}.cm-free b{display:block;font-size:20px;font-weight:650;letter-spacing:-.01em}.cm-free span{font-size:12px;color:var(--fg-2)}.cm-free.low b{color:var(--warn)}
.cm-bar{display:flex;height:14px;border-radius:7px;overflow:hidden;background:var(--line);gap:1px}.cm-bar span{flex-basis:0;min-width:2px}
.cm-raw{background:#7d6cf0}.cm-jpg{background:#3fa7d6}.cm-vid{background:#e2795b}.cm-trash{background:var(--bad)}.cm-oth{background:#8a8f99}.cm-lib{background:var(--line-2)}
.cm-leg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--fg-2)}.cm-leg i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:5px;vertical-align:-1px}.cm-leg b{color:var(--fg);font-weight:550}
.cm-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.cm-tile{border:1px solid var(--line);border-radius:var(--r-m,10px);padding:10px 12px;display:grid;gap:1px}
.cm-tile b{font-size:19px;font-weight:650;letter-spacing:-.01em}.cm-tile span{font-size:12.5px}.cm-tile small{font-size:11.5px;color:var(--fg-2)}
.cm-sec h4{margin:0 0 6px;font-size:13px;font-weight:600}.cm-sec h4 small{font-weight:400}.cm-note{margin:0;font-size:12px}
.cm-chips{display:flex;flex-wrap:wrap;gap:6px}.cm-chips small{color:var(--fg-2);margin-left:3px}
.cm-days{display:flex;gap:3px;align-items:flex-end;height:86px;overflow-x:auto;padding-bottom:2px}
.cm-day{flex:1 0 34px;max-width:64px;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;gap:3px;border:0;background:none;padding:0;cursor:pointer;color:var(--fg-2)}
.cm-day i{display:block;background:var(--accent);opacity:.45;border-radius:4px 4px 1px 1px;min-height:4px;transition:opacity .12s}.cm-day span{font-size:10px;text-align:center;white-space:nowrap}
.cm-day:hover i{opacity:.7}.cm-day[aria-pressed="true"] i{opacity:1}.cm-day[aria-pressed="true"] span{color:var(--fg)}
.cm-fold{display:grid;gap:2px;font-size:12.5px}.cm-fold>div{display:grid;grid-template-columns:minmax(0,1fr) auto 70px;gap:10px;padding:3px 0;border-bottom:1px solid var(--line)}.cm-fold>div>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cm-fold b{text-align:right;font-weight:500}
.cm-warn{margin:0;font-size:12.5px;color:var(--warn)}
.cm-imp{display:grid;gap:4px}.cm-imp label{display:flex;gap:6px;align-items:center;font-size:12.5px}
@media (max-width:620px){.cm-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}`;document.head.appendChild(st);
})();
