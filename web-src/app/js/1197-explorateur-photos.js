/* ================= explorateur de photos : une carte mémoire ou un dossier, sans rien importer =================
   La photothèque montre ici le contenu d'une carte (app de bureau : src-tauri/src/carte.rs, lecture par morceaux avec
   carte_plage) ou d'un dossier choisi (navigateur et app : showDirectoryPicker, sinon <input webkitdirectory>).
   Vignettes : la miniature EXIF d'un JPEG, l'aperçu JPEG rangé dans un RAW (CR2, CR3, NEF, ARW, DNG, RAF, ORF…), lus
   sans charger tout le fichier ; puis, si l'option est active, une vignette nette tirée de la photo complète.
   Visionneuse : zoom à la molette ou au pincement, 100 %, déplacement, pellicule, infos de prise de vue, histogramme,
   diaporama. Réglages dans PREF 'explorateur'. Rien n'est écrit ni effacé sur la carte. */
(()=>{
const en=()=>document.documentElement.lang==='en';
const tr=(fr,e)=>en()?e:fr;
const nf=n=>new Intl.NumberFormat(en()?'en':'fr-FR').format(n);
const sz=b=>{b=+b||0;const u=b>=1e12?['To','TB',1e12]:b>=1e9?['Go','GB',1e9]:b>=1e6?['Mo','MB',1e6]:['Ko','KB',1e3],v=b/u[2];
  return new Intl.NumberFormat(en()?'en':'fr-FR',{maximumFractionDigits:v<10?1:0}).format(v)+' '+(en()?u[1]:u[0])};
const pl=(n,one,many)=>`${nf(n)} ${n>1?many:one}`;
const base=p=>p.split('/').pop();
const dirOf=p=>{const a=p.split('/');a.pop();return a.join('/')};
const stem=p=>base(p).replace(/\.[^.]+$/,'').toUpperCase();
const ext=p=>(/\.([^./]+)$/.exec(p)||['',''])[1].toUpperCase();
const dayKey=ms=>{const d=new Date(ms);return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const dayLabel=k=>{const[y,m,d]=k.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString(en()?'en-GB':'fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'})};
const when=ms=>ms?new Date(ms).toLocaleString(en()?'en-GB':'fr-FR',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'';

/* même classement que src-tauri/src/carte.rs : 0 photo, 1 RAW, 2 vidéo */
const PHOTO=/\.(jpe?g|png|tiff?|heic|heif|hif|avif|webp|jxl|bmp|psd)$/i,VIDEO=/\.(mp4|mov|mts|m2ts|avi|mxf|insv|lrv|mkv)$/i;
const kindOf=n=>PHOTO.test(n)?0:RAW_EXT.test(n)?1:VIDEO.test(n)?2:-1;
const isJpeg=p=>/\.jpe?g$/i.test(p);
const decodable=p=>/\.(jpe?g|png|webp|avif|bmp|gif)$/i.test(p);

const DEF={size:170,sort:'date',group:'day',kind:'all',pairs:true,names:true,badges:true,fill:false,hq:true,bg:'dark',info:true,film:true,delay:4,pairImport:'raw'};
const P=()=>Object.assign({},DEF,PREF.get('explorateur',{})||{});
const setP=o=>PREF.set('explorateur',Object.assign(P(),o));

const X={src:null,active:false,dir:'',q:'',items:[],sel:new Set(),anchor:-1,focus:-1,gen:0,seen:null};
window.PrismExplorer={openCard,openFolder:pickFolder,current:()=>X.active&&X.src&&X.src.mount||'',active:()=>X.active,close:closeExplorer};

/* ---------------- sources ---------------- */
function cardSource(v,det){const d=window.PRISM_DESKTOP;
  return{type:'carte',name:v.name,mount:v.mount,vol:v,det,files:(det.files||[]).slice(),
    read:async f=>new Uint8Array(await d.invoke('carte_lire',{mount:v.mount,path:f.p})),
    slice:async(f,start,len)=>new Uint8Array(await d.invoke('carte_plage',{mount:v.mount,path:f.p,start,len}))}}
function folderSource(name,list){
  return{type:'dossier',name,files:list,read:async f=>new Uint8Array(await f.file.arrayBuffer()),
    slice:async(f,start,len)=>new Uint8Array(await f.file.slice(start,start+len).arrayBuffer())}}
const fileEntry=(file,rel)=>{const k=kindOf(file.name);return k<0?null:{p:rel,s:file.size,m:file.lastModified||0,k,file}};
const hidden=rel=>rel.split('/').some(s=>s.startsWith('.')||s==='System Volume Information'||s==='$RECYCLE.BIN'||s==='RECYCLER');

async function pickFolder(){
  if(window.showDirectoryPicker){let h;try{h=await window.showDirectoryPicker({id:'prism-explorateur',mode:'read'})}catch(e){if(e&&e.name==='AbortError')return;h=null}
    if(h){busy(true,tr('Lecture du dossier…','Reading the folder…'),null);const out=[];
      try{const walk=async(dh,rel,depth)=>{for await(const[n,e]of dh.entries()){const r=rel?rel+'/'+n:n;if(hidden(r)||out.length>50000)continue;
            if(e.kind==='directory'){if(depth<8)await walk(e,r,depth+1)}else if(kindOf(n)>=0){try{const fe=fileEntry(await e.getFile(),r);if(fe)out.push(fe)}catch(err){}}}};
        await walk(h,'',0)}finally{busy(false)}
      return showSource(folderSource(h.name,out))}}
  const inp=document.createElement('input');inp.type='file';inp.webkitdirectory=true;inp.multiple=true;inp.style.display='none';document.body.appendChild(inp);
  inp.onchange=()=>{const fs=[...inp.files];inp.remove();if(!fs.length)return;const root=(fs[0].webkitRelativePath||'').split('/')[0]||tr('Dossier','Folder');
    const list=fs.map(f=>{const r=(f.webkitRelativePath||f.name).split('/').slice(1).join('/')||f.name;return hidden(r)?null:fileEntry(f,r)}).filter(Boolean);showSource(folderSource(root,list))};
  inp.click()}

async function openCard(mount){const C=window.PrismCartes,v=C&&C.list().find(x=>x.mount===mount);if(!v)return;
  if(X.active&&X.src&&X.src.mount===mount){mountUI();return}
  X.active=true;X.src={type:'carte',name:v.name,mount,vol:v,files:[],loading:true};X.dir='';X.q='';X.sel.clear();mountUI();
  try{const det=await window.PRISM_DESKTOP.invoke('carte_details',{mount});if(!X.src||X.src.mount!==mount)return;showSource(cardSource(det.volume||v,det))}
  catch(e){toast(tr('Carte illisible : ','Card unreadable: ')+(e&&e.message||e),6000);closeExplorer()}}

function showSource(src){if(!src.files.length&&src.type==='dossier'){toast(tr('Aucune photo dans ce dossier','No photos in this folder'));return}
  X.src=src;X.active=true;X.dir='';X.q='';X.sel.clear();X.anchor=X.focus=-1;X.gen++;
  X.seen=src.type==='carte'&&window.PrismCartes&&window.PrismCartes.seen?window.PrismCartes.seen(src.vol):null;
  if(!LIB.open){openLibrary();return}mountUI()}

function closeExplorer(){X.active=false;X.gen++;$('#cmx')?.remove();$('#library')?.classList.remove('cmx-on');closeViewer();
  document.querySelectorAll('#lbCartes .lb-nav.on').forEach(b=>b.classList.remove('on'))}

/* la photothèque se reconstruit parfois (import, retour) : l'explorateur revient à sa place */
const _ol=openLibrary;openLibrary=async function(){const r=await _ol.apply(this,arguments);if(X.active&&X.src)mountUI();return r};
/* fermer la photothèque garde l'explorateur pour le retour ; une carte retirée entre-temps le ferme (mountUI) */
const _cl=closeLibrary;closeLibrary=function(){closeViewer();$('#cmxPrefs')?.remove();return _cl.apply(this,arguments)};
/* un autre choix dans la barre latérale quitte l'explorateur */
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('#lbSide .lb-nav,#lbSide button');if(!b||!X.active)return;
  if(b.matches('[data-carte],[data-cmx-pick]'))return;closeExplorer()},true);
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-cmx-pick]');if(!b)return;e.preventDefault();e.stopPropagation();pickFolder()},true);
window.addEventListener('prism-cartes',e=>{if(!X.active||!X.src||X.src.type!=='carte')return;if(!e.detail.some(v=>v.mount===X.src.mount)){closeExplorer();toast(tr('La carte a été retirée','The card was removed'))}
  else{const v=e.detail.find(v=>v.mount===X.src.mount);if(X.src.vol&&v.free!==X.src.vol.free){X.src.vol=v;const h=$('#cmx .cmx-sub');if(h)h.innerHTML=subHTML()}}});

/* ---------------- liste affichée ---------------- */
function buildItems(){const p=P(),src=X.src,q=X.q.trim().toLowerCase();let files=src.files||[];
  if(X.dir)files=files.filter(f=>dirOf(f.p)===X.dir);
  if(q)files=files.filter(f=>f.p.toLowerCase().includes(q));
  let items=[];
  if(p.pairs){const raws=new Map();for(const f of files)if(f.k===1)raws.set(dirOf(f.p)+'/'+stem(f.p),f);
    const used=new Set();
    for(const f of files)if(f.k===0&&isJpeg(f.p)){const r=raws.get(dirOf(f.p)+'/'+stem(f.p));if(r&&!used.has(r)){used.add(r);items.push({f:r,jpg:f,t:'pair'})}else items.push({f,t:'img'})}
      else if(f.k===0)items.push({f,t:'img'});else if(f.k===2)items.push({f,t:'vid'});
    for(const f of files)if(f.k===1&&!used.has(f))items.push({f,t:'raw'})}
  else items=files.map(f=>({f,t:f.k===1?'raw':f.k===2?'vid':'img'}));
  if(p.kind==='photo')items=items.filter(it=>it.t==='img'||it.t==='pair');
  else if(p.kind==='raw')items=items.filter(it=>it.t==='raw'||it.t==='pair');
  else if(p.kind==='video')items=items.filter(it=>it.t==='vid');
  const by={date:(a,b)=>b.f.m-a.f.m||a.f.p.localeCompare(b.f.p),old:(a,b)=>a.f.m-b.f.m||a.f.p.localeCompare(b.f.p),name:(a,b)=>base(a.f.p).localeCompare(base(b.f.p),undefined,{numeric:true}),
    size:(a,b)=>(b.f.s+(b.jpg?b.jpg.s:0))-(a.f.s+(a.jpg?a.jpg.s:0)),type:(a,b)=>ext(a.f.p).localeCompare(ext(b.f.p))||a.f.m-b.f.m};
  items.sort(by[p.sort]||by.date);
  items.forEach((it,i)=>{it.i=i;it.key=it.f.p});X.items=items;return items}
const groupOf=(it,g)=>g==='day'?(it.f.m?dayKey(it.f.m):'0'):g==='folder'?dirOf(it.f.p)||'/':'';

/* ---------------- interface ---------------- */
const IC={
  grid:'<path d="M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z"/>',
  tune:'<path d="M4 6h8M15 6h1M4 14h2M9 14h7"/><circle cx="13.5" cy="6" r="1.6"/><circle cx="7.5" cy="14" r="1.6"/>',
  info:'<circle cx="10" cy="10" r="7"/><path d="M10 9v5M10 6.5v.01"/>',
  folder:'<path d="M3 6.5V15a1 1 0 001 1h12a1 1 0 001-1V8a1 1 0 00-1-1h-6L8.5 5H4a1 1 0 00-1 1.5z"/>',
  eject:'<path d="M10 4l6 7H4zM4 15h12"/>',refresh:'<path d="M15.5 8A6 6 0 104 12M15.5 4v4h-4"/>',
  play:'<path d="M7 5l8 5-8 5z"/>',close:'<path d="M5 5l10 10M15 5L5 15"/>',left:'<path d="M12.5 4l-6 6 6 6"/>',right:'<path d="M7.5 4l6 6-6 6"/>',
  fit:'<path d="M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4"/>',rot:'<path d="M5 9a6 6 0 1111 4M5 4v5h5"/>',full:'<path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4"/>',
  film:'<path d="M3 5h14v10H3zM6 5v10M14 5v10"/>',check:'<path d="M4.5 10.5l3.5 3.5 7.5-8"/>',edit:'<path d="M4 16l1-4 8-8 3 3-8 8zM11.5 5.5l3 3"/>',down:'<path d="M10 3.5v9M6 9l4 4 4-4M4 16.5h12"/>'};
const svg=k=>`<svg viewBox="0 0 20 20" aria-hidden="true">${IC[k]}</svg>`;

function subHTML(){const s=X.src,files=s.files||[],c=[0,0,0];files.forEach(f=>c[f.k]++);
  const parts=[c[0]?pl(c[0],'photo','photos'):'',c[1]?nf(c[1])+' RAW':'',c[2]?pl(c[2],tr('vidéo','video'),tr('vidéos','videos')):''].filter(Boolean);
  let bar='';if(s.vol&&s.vol.total){const used=1-s.vol.free/s.vol.total,low=s.vol.free<s.vol.total/10;
    bar=`<span class="cmx-space${low?' low':''}" title="${esc(tr(`${sz(s.vol.free)} libres sur ${sz(s.vol.total)}`,`${sz(s.vol.free)} free of ${sz(s.vol.total)}`))}"><i style="width:${(used*100).toFixed(1)}%"></i></span><span>${tr(`${sz(s.vol.free)} libres sur ${sz(s.vol.total)}`,`${sz(s.vol.free)} free of ${sz(s.vol.total)}`)}</span>`}
  return `<span>${s.loading?tr('Lecture de la carte…','Reading the card…'):parts.join(' · ')||tr('Aucune photo','No photos')}</span>${bar}`}

function mountUI(){const lib=$('#library'),body=lib&&lib.querySelector('.lb-body');if(!body||!X.src)return;
  if(X.src.type==='carte'&&!X.src.loading&&window.PrismCartes&&window.PrismCartes.list().length&&!window.PrismCartes.list().some(v=>v.mount===X.src.mount)){closeExplorer();return}
  lib.classList.add('cmx-on');let el=$('#cmx');if(!el){el=document.createElement('section');el.id='cmx';el.className='cmx';el.setAttribute('aria-label',tr('Explorateur de photos','Photo explorer'));body.appendChild(el);wire(el)}
  document.querySelectorAll('#lbCartes .lb-nav').forEach(b=>b.classList.toggle('on',!!(X.src.mount&&b.dataset.carte===X.src.mount)));
  const s=X.src,p=P(),card=s.type==='carte',mac=/Mac/.test(navigator.platform),win=/Win/.test(navigator.platform);
  const dirs=new Map();(s.files||[]).forEach(f=>{const d=dirOf(f.p);dirs.set(d,(dirs.get(d)||0)+(f.k!==2||1))});
  const dl=[...dirs].sort((a,b)=>a[0].localeCompare(b[0]));
  el.innerHTML=`<header class="cmx-top">
      <div class="cmx-id">${svg(card?'grid':'folder')}<div><b>${esc(s.name)}</b><div class="cmx-sub">${subHTML()}</div></div></div>
      <span class="lb-sp"></span>
      ${card?`<button class="btn sm" data-x="infos">${svg('info')}<span>${tr('Infos de la carte','Card details')}</span></button>
        <button class="btn sm" data-x="os" title="${esc(mac?tr('Afficher dans le Finder','Show in Finder'):win?tr('Ouvrir dans l’Explorateur','Open in Explorer'):tr('Ouvrir le dossier','Open folder'))}">${svg('folder')}</button>
        <button class="btn sm" data-x="eject" title="${esc(tr('Éjecter','Eject'))}">${svg('eject')}</button>`:`<button class="btn sm" data-x="pick">${svg('folder')}<span>${tr('Autre dossier…','Other folder…')}</span></button>`}
      <button class="btn sm primary" data-x="import" ${s.loading?'disabled':''}>${svg('down')}<span class="cmx-imp-l">${tr('Importer…','Import…')}</span></button>
      <button class="ib" data-x="close" aria-label="${esc(tr('Fermer l’explorateur','Close the explorer'))}">${svg('close')}</button></header>
    <div class="cmx-bar">
      <div class="cmx-seg" role="group" aria-label="${esc(tr('Type','Type'))}">${[['all',tr('Tout','All')],['photo',tr('Photos','Photos')],['raw','RAW'],['video',tr('Vidéos','Videos')]].map(([k,l])=>`<button data-kind="${k}" aria-pressed="${p.kind===k}">${l}</button>`).join('')}</div>
      ${dl.length>1?`<select data-x="dir" aria-label="${esc(tr('Dossier','Folder'))}"><option value="">${tr('Tous les dossiers','All folders')}</option>${dl.map(([d,n])=>`<option value="${esc(d)}"${X.dir===d?' selected':''}>${esc(d||'/')} (${nf(n)})</option>`).join('')}</select>`:''}
      <input type="search" data-x="q" placeholder="${esc(tr('Nom de fichier…','File name…'))}" value="${esc(X.q)}" aria-label="${esc(tr('Chercher un nom','Search a name'))}">
      <span class="lb-sp"></span>
      <select data-x="sort" aria-label="${esc(tr('Trier','Sort'))}">${[['date',tr('Plus récentes','Newest')],['old',tr('Plus anciennes','Oldest')],['name',tr('Nom','Name')],['size',tr('Taille','Size')],['type',tr('Type de fichier','File type')]].map(([k,l])=>`<option value="${k}"${p.sort===k?' selected':''}>${l}</option>`).join('')}</select>
      <select data-x="group" aria-label="${esc(tr('Grouper','Group'))}">${[['day',tr('Par jour','By day')],['folder',tr('Par dossier','By folder')],['none',tr('Sans groupes','No groups')]].map(([k,l])=>`<option value="${k}"${p.group===k?' selected':''}>${l}</option>`).join('')}</select>
      <input type="range" data-x="size" min="90" max="420" step="10" value="${p.size}" aria-label="${esc(tr('Taille des vignettes','Thumbnail size'))}" title="${esc(tr('Taille des vignettes','Thumbnail size'))}">
      <button class="ib" data-x="prefs" aria-label="${esc(tr('Personnaliser','Customize'))}" title="${esc(tr('Personnaliser','Customize'))}">${svg('tune')}</button></div>
    <div class="cmx-grid" tabindex="0" role="listbox" aria-multiselectable="true" aria-label="${esc(tr('Photos','Photos'))}"></div>
    <footer class="cmx-foot"><span class="cmx-count"></span><span class="lb-sp"></span><span class="muted cmx-keys">${tr('Double-clic ou Entrée : ouvrir · Maj / Ctrl : sélection · Ctrl+A : tout','Double-click or Enter: open · Shift / Ctrl: select · Ctrl+A: all')}</span></footer>`;
  el.style.setProperty('--cmx',p.size+'px');el.classList.toggle('fill',!!p.fill);el.classList.toggle('nonames',!p.names);el.classList.toggle('nobadges',!p.badges);
  renderGrid()}

function renderGrid(){const el=$('#cmx');if(!el)return;const grid=$('.cmx-grid',el);if(X.src.loading){grid.innerHTML=`<div class="cmx-empty">${tr('Lecture de la carte…','Reading the card…')}</div>`;return}
  const p=P(),items=buildItems();X.gen++;thumbQ.length=0;
  if(!items.length){grid.innerHTML=`<div class="cmx-empty">${X.q||X.dir||p.kind!=='all'?tr('Aucun fichier avec ces filtres.','No files match these filters.'):tr('Aucune photo ici.','No photos here.')}</div>`;updFoot();return}
  const groups=[];let cur=null;for(const it of items){const g=groupOf(it,p.group);if(!cur||cur.k!==g){cur={k:g,items:[]};groups.push(cur)}cur.items.push(it)}
  const gl=g=>p.group==='day'?(g.k==='0'?tr('Date inconnue','Unknown date'):dayLabel(g.k)):g.k;
  grid.innerHTML=groups.map(g=>`<div class="cmx-grp" style="contain-intrinsic-size:auto ${Math.ceil(g.items.length/Math.max(1,Math.floor((grid.clientWidth||1000)/(p.size+10))))*(p.size+(p.names?34:10))+(p.group==='none'?0:40)}px">
      ${p.group==='none'?'':`<h3><span>${esc(gl(g))}</span><small>${pl(g.items.length,tr('fichier','file'),tr('fichiers','files'))}</small><button type="button" class="cmx-gsel" data-gsel="${g.items[0].i}-${g.items[g.items.length-1].i}">${tr('Tout choisir','Select all')}</button></h3>`}
      <div class="cmx-tiles">${g.items.map(tileHTML).join('')}</div></div>`).join('');
  observe(grid);updFoot()}

function tileHTML(it){const f=it.f,on=X.sel.has(it.i),seen=X.seen&&window.PrismCartes&&X.seen.has(window.PrismCartes.fkey(f));
  const badge=it.t==='pair'?'RAW+JPEG':it.t==='vid'?ext(f.p):ext(f.p);const c=thumbCache.get(thumbKey(it));
  return `<div class="cmx-t${on?' sel':''}${it.i===X.focus?' foc':''}" data-i="${it.i}" role="option" aria-selected="${on}" title="${esc(base(f.p)+(it.jpg?' + '+base(it.jpg.p):'')+'\n'+when(f.m)+' · '+sz(f.s+(it.jpg?it.jpg.s:0)))}">
    <div class="cmx-im">${c?`<img src="${c.url}" alt="">`:it.t==='vid'?svg('play'):'<i class="cmx-ph"></i>'}<span class="cmx-b cmx-${it.t}">${badge}</span>${seen?`<span class="cmx-seen" title="${esc(tr('Déjà dans la photothèque','Already in the library'))}">${svg('check')}</span>`:''}<span class="cmx-ck">${svg('check')}</span></div>
    <div class="cmx-n">${esc(base(f.p).replace(/\.[^.]+$/,''))}</div></div>`}

function updFoot(){const el=$('#cmx');if(!el)return;const n=X.sel.size,items=X.items;let bytes=0;X.sel.forEach(i=>{const it=items[i];if(it)bytes+=it.f.s+(it.jpg?it.jpg.s:0)});
  $('.cmx-count',el).textContent=n?tr(`${pl(n,'élément choisi','éléments choisis')} · ${sz(bytes)}`,`${nf(n)} selected · ${sz(bytes)}`):pl(items.length,tr('élément','item'),tr('éléments','items'));
  const imp=$('.cmx-imp-l',el);if(imp){const k=importable([...X.sel].map(i=>items[i]).filter(Boolean)).length;imp.textContent=n?(k?tr(`Importer ${pl(k,'photo','photos')}`,`Import ${nf(k)} photo${k>1?'s':''}`):tr('Rien à importer','Nothing to import')):X.src.type==='carte'?tr('Importer…','Import…'):tr('Tout importer','Import all')}}

function setSel(i,mode){const items=X.items;if(!items[i])return;
  if(mode==='range'&&X.anchor>=0){const[a,b]=[Math.min(X.anchor,i),Math.max(X.anchor,i)];for(let k=a;k<=b;k++)X.sel.add(k)}
  else if(mode==='toggle'){X.sel.has(i)?X.sel.delete(i):X.sel.add(i);X.anchor=i}
  else{X.sel.clear();X.sel.add(i);X.anchor=i}
  X.focus=i;paintSel()}
function paintSel(){const el=$('#cmx');if(!el)return;el.querySelectorAll('.cmx-t').forEach(t=>{const i=+t.dataset.i,on=X.sel.has(i);t.classList.toggle('sel',on);t.setAttribute('aria-selected',on);t.classList.toggle('foc',i===X.focus)});updFoot()}

function wire(el){
  el.addEventListener('click',e=>{const t=e.target;let b;e.stopPropagation();
    if(b=t.closest('[data-kind]')){setP({kind:b.dataset.kind});X.sel.clear();mountUI();return}
    if(b=t.closest('[data-gsel]')){const[a,z]=b.dataset.gsel.split('-').map(Number);for(let k=a;k<=z;k++)X.sel.add(k);paintSel();return}
    if(b=t.closest('[data-x]')){const x=b.dataset.x;
      if(x==='close')closeExplorer();else if(x==='pick')pickFolder();else if(x==='prefs')prefsPop(b);else if(x==='import')importSel();
      else if(x==='infos')window.PrismCartes&&window.PrismCartes.dialog(X.src.mount);
      else if(x==='os')window.PRISM_DESKTOP.invoke('carte_ouvrir',{mount:X.src.mount}).catch(err=>toast(String(err&&err.message||err)));
      else if(x==='eject')window.PrismCartes.eject(X.src.vol);return}
    const tile=t.closest('.cmx-t');if(tile){const i=+tile.dataset.i;setSel(i,e.shiftKey?'range':(e.ctrlKey||e.metaKey)?'toggle':'one');return}
    if(t.closest('.cmx-grid')&&!t.closest('h3')){X.sel.clear();paintSel()}});
  el.addEventListener('dblclick',e=>{const tile=e.target.closest('.cmx-t');if(tile){e.stopPropagation();openViewer(+tile.dataset.i)}});
  el.addEventListener('change',e=>{const x=e.target.dataset.x;e.stopPropagation();if(x==='sort'||x==='group'){setP({[x]:e.target.value});X.sel.clear();renderGrid()}if(x==='dir'){X.dir=e.target.value;X.sel.clear();renderGrid()}if(x==='size'){setP({size:+e.target.value});renderGrid()}});
  el.addEventListener('input',e=>{const x=e.target.dataset.x;e.stopPropagation();
    if(x==='size'){el.style.setProperty('--cmx',e.target.value+'px')}
    if(x==='q'){X.q=e.target.value;clearTimeout(X.qt);X.qt=setTimeout(()=>{X.sel.clear();renderGrid()},150)}});
  el.addEventListener('keydown',e=>{e.stopPropagation();if(e.target.matches('input,select,textarea'))return;const k=e.key,n=X.items.length;if(!n)return;
    if((e.ctrlKey||e.metaKey)&&k.toLowerCase()==='a'){e.preventDefault();X.items.forEach(it=>X.sel.add(it.i));paintSel();return}
    if(k==='Enter'||k===' '){e.preventDefault();openViewer(X.focus>=0?X.focus:X.items[0].i);return}
    if(k==='Escape'){if(X.sel.size){X.sel.clear();paintSel()}else closeExplorer();return}
    const nx=navTarget(k);if(nx==null)return;e.preventDefault();setSel(nx,e.shiftKey?'range':'one');const t=el.querySelector(`.cmx-t[data-i="${nx}"]`);t&&t.scrollIntoView({block:'nearest'})});
  el.addEventListener('contextmenu',e=>{if(e.target.closest('.cmx-t'))e.stopPropagation()},true)}

/* flèches : la vignette la plus proche dans la direction voulue, groupes compris */
function navTarget(k){const el=$('#cmx');const cur=X.focus>=0?X.focus:-1;
  if(k==='Home')return X.items.length?0:null;if(k==='End')return X.items.length-1;
  if(cur<0)return/^Arrow/.test(k)?X.items[0].i:null;
  if(k==='ArrowRight')return Math.min(X.items.length-1,cur+1);if(k==='ArrowLeft')return Math.max(0,cur-1);
  if(k!=='ArrowDown'&&k!=='ArrowUp')return null;
  const tiles=[...el.querySelectorAll('.cmx-t')],me=tiles.find(t=>+t.dataset.i===cur);if(!me)return null;const r0=me.getBoundingClientRect(),cx=r0.left+r0.width/2;
  let best=null,bd=Infinity;for(const t of tiles){const r=t.getBoundingClientRect();const dy=k==='ArrowDown'?r.top-r0.bottom:r0.top-r.bottom;if(dy<-2)continue;const d=dy*4+Math.abs(r.left+r.width/2-cx);if(d<bd){bd=d;best=t}}
  return best?+best.dataset.i:null}

/* ---------------- réglages ---------------- */
function prefsPop(anchor){$('#cmxPrefs')?.remove();const p=P(),pop=document.createElement('div');pop.id='cmxPrefs';pop.className='cmx-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',tr('Personnaliser','Customize'));
  const ck=(k,l)=>`<label><input type="checkbox" data-p="${k}"${p[k]?' checked':''}> ${l}</label>`;
  const sel=(k,l,opts)=>`<label class="cmx-row">${l}<select data-p="${k}">${opts.map(([v,t])=>`<option value="${v}"${String(p[k])===String(v)?' selected':''}>${t}</option>`).join('')}</select></label>`;
  pop.innerHTML=`<h4>${tr('Grille','Grid')}</h4>
    ${ck('pairs',tr('RAW + JPEG d’une même vue : une seule vignette','RAW + JPEG of one shot: a single thumbnail'))}
    ${ck('names',tr('Noms de fichiers','File names'))}${ck('badges',tr('Type de fichier sur la vignette','File type on the thumbnail'))}
    ${ck('fill',tr('Vignettes carrées (photo recadrée)','Square thumbnails (cropped)'))}
    ${ck('hq',tr('Vignettes nettes (lit la photo entière, plus lent)','Sharp thumbnails (reads the whole photo, slower)'))}
    <h4>${tr('Visionneuse','Viewer')}</h4>
    ${sel('bg',tr('Fond','Background'),[['dark',tr('Noir','Black')],['gray',tr('Gris','Grey')],['light',tr('Clair','Light')]])}
    ${ck('info',tr('Infos de prise de vue et histogramme','Shooting details and histogram'))}${ck('film',tr('Pellicule en bas','Filmstrip at the bottom'))}
    ${sel('delay',tr('Diaporama','Slideshow'),[[2,'2 s'],[4,'4 s'],[6,'6 s'],[10,'10 s']])}
    <h4>${tr('Import','Import')}</h4>
    ${sel('pairImport',tr('RAW + JPEG','RAW + JPEG'),[['raw',tr('RAW seul','RAW only')],['jpg',tr('JPEG seul','JPEG only')],['both',tr('Les deux','Both')]])}
    <div class="cmx-pop-f"><button class="btn sm" data-reset>${tr('Valeurs d’origine','Defaults')}</button></div>`;
  document.body.appendChild(pop);const r=anchor.getBoundingClientRect();pop.style.top=(r.bottom+6)+'px';pop.style.right=Math.max(8,innerWidth-r.right)+'px';
  pop.addEventListener('change',e=>{const k=e.target.dataset.p;if(!k)return;const v=e.target.type==='checkbox'?e.target.checked:(k==='delay'?+e.target.value:e.target.value);setP({[k]:v});
    if(k==='hq'){thumbCache.forEach(c=>{if(c.lq)c.stale=1})}if(['pairs','names','badges','fill','hq'].includes(k)){X.sel.clear();mountUI()}});
  pop.querySelector('[data-reset]').onclick=()=>{PREF.set('explorateur',{});pop.remove();mountUI()};
  pop.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){pop.remove();anchor.focus()}});
  setTimeout(()=>{const off=e=>{if(!pop.contains(e.target)&&!anchor.contains(e.target)){pop.remove();document.removeEventListener('pointerdown',off,true)}};document.addEventListener('pointerdown',off,true)});
  pop.querySelector('input,select').focus()}

/* ---------------- import ---------------- */
function importable(items){const how=P().pairImport,out=[];
  for(const it of items){if(it.t==='vid')continue;if(it.t==='pair'){if(how!=='jpg')out.push(it.f);if(how!=='raw')out.push(it.jpg)}else out.push(it.f)}return out}
async function importSel(){const s=X.src;if(!s||s.loading)return;
  if(!X.sel.size&&s.type==='carte'){window.PrismCartes.dialog(s.mount);return}
  const items=X.sel.size?[...X.sel].map(i=>X.items[i]).filter(Boolean):X.items,list=importable(items);
  if(!list.length){toast(tr('Rien à importer : les vidéos restent sur la carte','Nothing to import: videos stay on the card'));return}
  if(s.type==='carte'){await window.PrismCartes.import(s.vol,list);X.seen=window.PrismCartes.seen(s.vol)}
  else for(let i=0;i<list.length;i+=40){if(list.length>40)toast(tr(`Lot ${i/40+1} sur ${Math.ceil(list.length/40)}`,`Batch ${i/40+1} of ${Math.ceil(list.length/40)}`),2500);
    await importToLibrary(list.slice(i,i+40).map(f=>f.file))}
  /* une seule photo importée s'ouvre dans l'éditeur : on revient ici, la photo reste prête dans la photothèque */
  if(!X.active)return;if(!LIB.open)await openLibrary();else renderGrid();
  toast(tr(`${pl(list.length,'photo importée','photos importées')} dans la photothèque`,`${nf(list.length)} photo${list.length>1?'s':''} imported into the library`))}

/* ---------------- aperçus rangés dans les fichiers ---------------- */
/* un flux JPEG qui commence en i : dimensions (SOF) et fin (EOI) ; end=-1 si le morceau lu s'arrête avant */
function jpegAt(u8,i){if(u8[i]!==0xFF||u8[i+1]!==0xD8||u8[i+2]!==0xFF)return null;let p=i+2,w=0,h=0,sof=0;
  while(p+3<u8.length){if(u8[p]!==0xFF)return null;const m=u8[p+1];if(m===0xFF){p++;continue}
    if(m===0xD8||m===0x01||(m>=0xD0&&m<=0xD7)){p+=2;continue}if(m===0xD9)return w&&h&&sof?{start:i,end:p+2,w,h}:null;
    const len=(u8[p+2]<<8)|u8[p+3];if(len<2)return null;
    if(m>=0xC0&&m<=0xCF&&m!==0xC4&&m!==0xC8&&m!==0xCC){if(m===0xC3||m===0xC7||m===0xCB||m===0xCF)return null;/* JPEG sans perte : les données RAW elles-mêmes */
      if(p+9>=u8.length)return null;h=(u8[p+5]<<8)|u8[p+6];w=(u8[p+7]<<8)|u8[p+8];sof=m}
    if(m===0xDA){let q=p+2+len,hit=false;while(q+1<u8.length){if(u8[q]===0xFF){const n=u8[q+1];if(n===0||(n>=0xD0&&n<=0xD7)){q+=2;continue}if(n===0xFF){q++;continue}hit=true;break}q++}
      if(!hit)return w&&h&&sof?{start:i,end:-1,w,h}:null;p=q;continue}
    p+=2+len}
  return w&&h&&sof?{start:i,end:-1,w,h}:null}
function scanJpegs(u8,from=0){const out=[];for(let i=from;i+3<u8.length;i++){if(u8[i]!==0xFF||u8[i+1]!==0xD8||u8[i+2]!==0xFF)continue;const j=jpegAt(u8,i);if(!j)continue;out.push(j);if(j.end<0)break;i=j.end-1}return out}
const tiffAt=(u8,o)=>{try{if(o+8>u8.length)return null;const a=u8[o],b=u8[o+1];if(!((a===0x49&&b===0x49)||(a===0x4D&&b===0x4D)))return null;return tiffRead(u8,o)}catch(e){return null}};
const find4=(u8,s,lim)=>{const c=[...s].map(x=>x.charCodeAt(0)),n=Math.min(u8.length-4,lim||u8.length);for(let i=0;i<n;i++)if(u8[i]===c[0]&&u8[i+1]===c[1]&&u8[i+2]===c[2]&&u8[i+3]===c[3])return i;return -1};

/* ce que dit l'en-tête d'un fichier : TIFF/EXIF (JPEG, CR2, NEF, ARW, DNG…), CMT1/CMT2 (CR3), en-tête RAF ; aperçus annoncés */
function headInfo(u8,f){const o={orient:1,tiffs:[],refs:[],thumb:null};
  if(u8[0]===0xFF&&u8[1]===0xD8){let p=2;while(p+4<u8.length&&u8[p]===0xFF){const m=u8[p+1],len=(u8[p+2]<<8)|u8[p+3];
      if(m===0xE1&&u8[p+4]===0x45&&u8[p+5]===0x78&&u8[p+6]===0x69&&u8[p+7]===0x66){const T=tiffAt(u8,p+10);if(T){o.tiffs.push(T);const i1=T.ifds[1];
          if(i1){const off=T.val(i1,0x0201),n=T.val(i1,0x0202);if(off&&n&&T.base+off+n<=u8.length)o.thumb=u8.subarray(T.base+off,T.base+off+n)}}}
      if(m===0xDA||m===0xD9)break;p+=2+len}
    const j=jpegAt(u8,0);if(j){o.w=j.w;o.h=j.h}}
  else if(String.fromCharCode(...u8.subarray(0,8))==='FUJIFILM'){const v=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);if(u8.length>92)o.refs.push({start:v.getUint32(84),len:v.getUint32(88),own:true})}
  else{const T=tiffAt(u8,0);if(T){o.tiffs.push(T);const ifds=[...T.ifds];
      for(const d of T.ifds){const sub=T.arr(d,0x014A);if(sub)for(const so of sub){try{if(so<u8.length)ifds.push(T.readIFD(so))}catch(e){}}}
      for(const d of ifds){const off=T.val(d,0x0201),n=T.val(d,0x0202);if(off&&n>1000)o.refs.push({start:off,len:n});
        const c=T.val(d,0x0103),ph=T.val(d,0x0106),so=T.arr(d,0x0111),sc=T.arr(d,0x0117);
        if((c===6||c===7)&&ph!==32803&&ph!==34892&&so&&sc&&so.length===1&&sc[0]>1000)o.refs.push({start:so[0],len:sc[0]})}}
    else{const c1=find4(u8,'CMT1',200000);if(c1>0){const T=tiffAt(u8,c1+4);if(T)o.tiffs.push(T)}
      const c2=find4(u8,'CMT2',200000);if(c2>0){const T=tiffAt(u8,c2+4);if(T)o.tiffs.push(Object.assign(T,{exifRoot:true}))}}}
  for(const T of o.tiffs)if(!T.exifRoot){const v=T.val(T.ifds[0],0x0112);if(v>=1&&v<=8){o.orient=v;break}}
  return o}

/* les champs de prise de vue, quel que soit l'endroit où le fichier les range */
function shotMeta(info){const m={};for(const T of info.tiffs){const i0=T.ifds[0];if(!i0)continue;
    const ex=T.exifRoot?i0:(()=>{const p=T.val(i0,0x8769);try{return p?T.readIFD(p):null}catch(e){return null}})();
    if(!T.exifRoot){m.make=m.make||T.str(i0,0x010F);m.model=m.model||T.str(i0,0x0110)}
    if(ex){const g=id=>T.val(ex,id);m.exp=m.exp||g(0x829A);m.fn=m.fn||g(0x829D);m.iso=m.iso||g(0x8827);m.date=m.date||T.str(ex,0x9003);m.focal=m.focal||g(0x920A);
      m.f35=m.f35||g(0xA405);m.bias=m.bias??g(0x9204);m.lens=m.lens||T.str(ex,0xA434);m.flash=m.flash??g(0x9209);m.prog=m.prog||g(0x8822);m.wb=m.wb??g(0xA403);
      m.pw=m.pw||g(0xA002);m.ph=m.ph||g(0xA003)}}
  return m}

const heads=new Map();
async function readHead(f,n){const k=f.p+'|'+n;if(heads.has(k))return heads.get(k);const p=X.src.slice(f,0,n).catch(()=>new Uint8Array(0));heads.set(k,p);if(heads.size>400)heads.delete(heads.keys().next().value);return p}

/* le meilleur aperçu rangé : le plus petit assez grand pour `want` px, sinon le plus grand ; null si aucun */
async function embedded(f,want,full){const src=X.src,raw=f.k===1;let u8=await readHead(f,raw?1<<20:128<<10);if(!u8.length)return null;
  const info=headInfo(u8,f);let cands=[];
  if(!raw&&info.thumb){const j=jpegAt(info.thumb,0);if(j)cands.push({bytes:info.thumb,w:j.w,h:j.h,orient:info.orient})}
  if(raw){for(const j of scanJpegs(u8,16))if(j.end>0)cands.push({bytes:u8.subarray(j.start,j.end),w:j.w,h:j.h,own:false});else cands.push({start:j.start,w:j.w,h:j.h,open:true});
    for(const r of info.refs){if(r.start+r.len<=u8.length){const j=jpegAt(u8,r.start);if(j)cands.push({bytes:u8.subarray(r.start,r.start+r.len),w:j.w,h:j.h,own:r.own})}
      else{const hd=await src.slice(f,r.start,Math.min(r.len,65536)).catch(()=>null);const j=hd&&jpegAt(hd,0);if(j)cands.push({ref:r,w:j.w,h:j.h,own:r.own})}}}
  cands=cands.filter(c=>c.w>=64&&c.h>=48);if(!cands.length)return{info,c:null};
  cands.sort((a,b)=>a.w*a.h-b.w*b.h);
  const ok=c=>c.bytes||c.ref||full;let c=full?cands.filter(ok).pop():cands.find(c=>ok(c)&&Math.max(c.w,c.h)>=want)||cands.filter(ok).pop();if(!c)return{info,c:null};
  if(c.ref&&!c.bytes)c.bytes=await src.slice(f,c.ref.start,c.ref.len);
  else if(c.open){const all=await src.read(f);const j=jpegAt(all,c.start);if(!j||j.end<0)return{info,c:null};c.bytes=all.subarray(j.start,j.end)}
  /* un aperçu qui porte sa propre orientation EXIF est tourné par le navigateur */
  c.orient=c.own||jpegOwnOrient(c.bytes)?1:info.orient;return{info,c}}
function jpegOwnOrient(b){const h=headInfo(b.subarray(0,Math.min(b.length,65536)));return h.tiffs.some(T=>T.val(T.ifds[0],0x0112)>1)}

/* ---------------- vignettes ---------------- */
const thumbCache=new Map(),thumbQ=[];let thumbRun=0;
const thumbKey=it=>(it.jpg||it.f).p+'|'+(it.jpg||it.f).s;
async function bitmap(bytes,max){const blob=bytes instanceof Blob?bytes:new Blob([bytes],{type:'image/jpeg'});
  try{return await createImageBitmap(blob,max?{resizeWidth:max,resizeQuality:'medium'}:undefined)}catch(e){}
  return await createImageBitmap(blob)}
/* dessine en tenant compte de l'orientation EXIF ; le résultat tient dans un carré de `max` px */
function oriented(bmp,o,max){const sw=o>=5,w0=bmp.width,h0=bmp.height,W=sw?h0:w0,H=sw?w0:h0,k=Math.min(1,max/Math.max(W,H)),cw=Math.max(1,Math.round(W*k)),ch=Math.max(1,Math.round(H*k));
  const c=document.createElement('canvas');c.width=cw;c.height=ch;const g=c.getContext('2d');g.imageSmoothingQuality='high';
  const M={2:[-1,0,0,1,cw,0],3:[-1,0,0,-1,cw,ch],4:[1,0,0,-1,0,ch],5:[0,1,1,0,0,0],6:[0,1,-1,0,cw,0],7:[0,-1,-1,0,cw,ch],8:[0,-1,1,0,0,ch]}[o];if(M)g.setTransform(...M);
  g.drawImage(bmp,0,0,sw?ch:cw,sw?cw:ch);return c}
const toURL=c=>new Promise(r=>c.toBlob(b=>r(b?URL.createObjectURL(b):''),'image/jpeg',.86));
function cachePut(k,v){const old=thumbCache.get(k);if(old&&old.url!==v.url)URL.revokeObjectURL(old.url);thumbCache.delete(k);thumbCache.set(k,v);
  while(thumbCache.size>2500){const[k0,v0]=thumbCache.entries().next().value;URL.revokeObjectURL(v0.url);thumbCache.delete(k0)}}

async function makeThumb(it,px,hq){const f=it.jpg||it.f;let url='',lq=true;
  if(hq&&decodable(f.p)){const all=await X.src.read(f);const bmp=await bitmap(all,0);const c=oriented(bmp,1,px);bmp.close&&bmp.close();url=await toURL(c);lq=false}
  else if(f.k===0&&!isJpeg(f.p)&&decodable(f.p)&&f.s<15e6){const all=await X.src.read(f);const bmp=await bitmap(all,0);url=await toURL(oriented(bmp,1,px));bmp.close&&bmp.close();lq=false}
  else{const e=await embedded(f,px,false);if(e&&e.c){const bmp=await bitmap(e.c.bytes,0);url=await toURL(oriented(bmp,e.c.orient,px));bmp.close&&bmp.close();lq=Math.max(e.c.w,e.c.h)<px*.9}
    else if(f.k===0&&decodable(f.p)&&f.s<40e6){const all=await X.src.read(f);const bmp=await bitmap(all,0);url=await toURL(oriented(bmp,1,px));bmp.close&&bmp.close();lq=false}}
  return url?{url,lq,px}:null}

function observe(grid){X.io&&X.io.disconnect();X.io=new IntersectionObserver(es=>{for(const e of es){const i=+e.target.dataset.i;if(e.isIntersecting)want(i);else{const k=thumbQ.indexOf(i);if(k>=0)thumbQ.splice(k,1)}}},{root:grid,rootMargin:'400px 0px'});
  grid.querySelectorAll('.cmx-t').forEach(t=>X.io.observe(t))}
function want(i){const it=X.items[i];if(!it||it.t==='vid')return;const c=thumbCache.get(thumbKey(it)),px=tilePx();if(c&&!c.stale&&(c.px>=px*.9||!c.lq&&!P().hq)&&!(P().hq&&c.lq&&decodable((it.jpg||it.f).p)))return;
  if(c&&c.busy)return;if(!thumbQ.includes(i))thumbQ.push(i);pump()}
const tilePx=()=>Math.min(1024,Math.ceil(P().size*Math.min(2,devicePixelRatio||1)/64)*64);
function pump(){const max=X.src&&X.src.type==='carte'?3:4;while(thumbRun<max&&thumbQ.length){const i=thumbQ.shift(),it=X.items[i];if(!it)continue;const gen=X.gen,k=thumbKey(it),prev=thumbCache.get(k);
    thumbRun++;const px=tilePx(),p=P();
    /* d'abord l'aperçu rangé (rapide) ; la vignette nette suit si l'option est active */
    const hq=p.hq&&!!prev&&!prev.stale&&prev.lq&&decodable((it.jpg||it.f).p);
    makeThumb(it,px,hq).then(r=>{if(!r)return;cachePut(k,r);if(gen!==X.gen)return;const t=document.querySelector(`#cmx .cmx-t[data-i="${i}"] .cmx-im`);if(!t)return;
        let im=t.querySelector('img');if(!im){t.querySelector('.cmx-ph')?.remove();im=document.createElement('img');im.alt='';t.prepend(im)}im.src=r.url;
        if(r.lq&&p.hq&&decodable((it.jpg||it.f).p))setTimeout(()=>{if(gen===X.gen)want(i)},50)})
      .catch(e=>{console.warn('vignette',it.f.p,e)}).finally(()=>{thumbRun--;pump()})}}

/* ---------------- visionneuse ---------------- */
const V={i:-1,s:1,tx:0,ty:0,W:0,H:0,rot:0,show:null,timer:0,token:0};
function openViewer(i){if(!X.items[i])return;closeViewer();const p=P();X.focus=i;paintSel();
  const v=document.createElement('div');v.id='cmxView';v.className='cmxv bg-'+p.bg+(p.info?' info':'')+(p.film?' film':'');v.setAttribute('role','dialog');v.setAttribute('aria-label',tr('Visionneuse','Viewer'));v.tabIndex=-1;
  v.innerHTML=`<header class="cmxv-top"><div class="cmxv-name"><b></b><small></small></div><span class="lb-sp"></span>
      <span class="cmxv-z" aria-live="polite"></span>
      <button class="ib" data-v="fit" title="${esc(tr('Ajuster (0)','Fit (0)'))}">${svg('fit')}</button>
      <button class="ib cmxv-100" data-v="100" title="${esc(tr('Taille réelle (1)','Actual size (1)'))}">1:1</button>
      <button class="ib" data-v="rot" title="${esc(tr('Pivoter l’affichage (R)','Rotate the view (R)'))}">${svg('rot')}</button>
      <button class="ib" data-v="info" title="${esc(tr('Infos (I)','Details (I)'))}" aria-pressed="${p.info}">${svg('info')}</button>
      <button class="ib" data-v="film" title="${esc(tr('Pellicule (G)','Filmstrip (G)'))}" aria-pressed="${p.film}">${svg('film')}</button>
      <button class="ib" data-v="play" title="${esc(tr('Diaporama (P)','Slideshow (P)'))}">${svg('play')}</button>
      <button class="ib" data-v="full" title="${esc(tr('Plein écran (F)','Full screen (F)'))}">${svg('full')}</button>
      <button class="btn sm" data-v="pick" title="${esc(tr('Choisir pour l’import (S)','Select for import (S)'))}">${svg('check')}<span></span></button>
      <button class="btn sm" data-v="edit">${svg('edit')}<span>${tr('Retoucher','Edit')}</span></button>
      <button class="ib" data-v="close" aria-label="${esc(tr('Fermer (Échap)','Close (Esc)'))}">${svg('close')}</button></header>
    <div class="cmxv-mid"><div class="cmxv-stage"><div class="cmxv-pic"><img alt=""></div><div class="cmxv-msg"></div>
        <button class="cmxv-nav l" data-v="prev" aria-label="${esc(tr('Précédente','Previous'))}">${svg('left')}</button><button class="cmxv-nav r" data-v="next" aria-label="${esc(tr('Suivante','Next'))}">${svg('right')}</button></div>
      <aside class="cmxv-info"></aside></div>
    <div class="cmxv-film" role="listbox" aria-label="${esc(tr('Pellicule','Filmstrip'))}"></div>`;
  document.body.appendChild(v);wireViewer(v);filmHTML();show(i);v.focus()}
function closeViewer(){const v=$('#cmxView');if(!v)return;clearInterval(V.timer);V.timer=0;if(document.fullscreenElement===v)document.exitFullscreen().catch(()=>{});
  if(V.url)URL.revokeObjectURL(V.url);V.url='';v.remove();document.removeEventListener('keydown',viewKey,true);
  const t=document.querySelector(`#cmx .cmx-t[data-i="${X.focus}"]`);if(t){t.scrollIntoView({block:'nearest'});$('#cmx .cmx-grid')?.focus({preventScroll:true})}}

function filmHTML(){const v=$('#cmxView'),fm=v&&$('.cmxv-film',v);if(!fm)return;
  fm.innerHTML=X.items.map(it=>{const c=thumbCache.get(thumbKey(it));return`<button class="cmxv-ft" data-fi="${it.i}" role="option" aria-label="${esc(base(it.f.p))}">${c?`<img src="${c.url}" alt="">`:it.t==='vid'?svg('play'):''}</button>`}).join('');
  const io=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){const i=+e.target.dataset.fi,it=X.items[i],c=it&&thumbCache.get(thumbKey(it));if(c&&!e.target.firstChild){e.target.innerHTML=`<img src="${c.url}" alt="">`}else if(!c)want(i)}},{root:fm,rootMargin:'0px 300px'});
  fm.querySelectorAll('.cmxv-ft').forEach(b=>io.observe(b));V.fio=io}

async function show(i){const v=$('#cmxView');if(!v)return;const n=X.items.length;i=(i+n)%n;const it=X.items[i];V.i=i;X.focus=i;V.rot=0;V.W=0;V.low=undefined;const tok=++V.token;
  $('.cmxv-name b',v).textContent=base(it.f.p)+(it.jpg?' + '+ext(it.jpg.p):'');$('.cmxv-name small',v).textContent=`${nf(i+1)} / ${nf(n)}`;
  const pick=$('[data-v="pick"]',v);pick.classList.toggle('on',X.sel.has(i));pick.querySelector('span').textContent=X.sel.has(i)?tr('Choisie','Selected'):tr('Choisir','Select');
  $('[data-v="edit"]',v).hidden=it.t==='vid';
  v.querySelectorAll('.cmxv-ft').forEach(b=>{const on=+b.dataset.fi===i;b.classList.toggle('on',on);b.setAttribute('aria-selected',on);if(on)b.scrollIntoView({inline:'center',block:'nearest'})});
  const img=$('.cmxv-pic img',v),msg=$('.cmxv-msg',v);msg.textContent='';
  const info=$('.cmxv-info',v);info.innerHTML=infoHTML(it,null,null);
  if(it.t==='vid'){img.removeAttribute('src');img.hidden=true;msg.innerHTML=`${svg('play')}<span>${tr('Vidéo : ouvrez-la avec le lecteur de votre ordinateur.','Video: open it with your computer’s player.')}</span>`;$('.cmxv-z',v).textContent='';return}
  img.hidden=false;
  /* la vignette s'affiche tout de suite, l'image complète la remplace */
  const c=thumbCache.get(thumbKey(it));if(c){setImg(img,c.url,0,1,true)}else{img.removeAttribute('src');want(i)}
  try{const r=await fullImage(it);if(tok!==V.token)return;if(!r){msg.textContent=tr('Aperçu impossible pour ce fichier.','No preview for this file.');return}
    if(V.url)URL.revokeObjectURL(V.url);V.url=r.url;setImg(img,r.url,r.orient,1,false,r);info.innerHTML=infoHTML(it,r.meta,r);histo(img,info,tok)}
  catch(e){if(tok===V.token)msg.textContent=tr('Lecture impossible : ','Could not read: ')+(e&&e.message||e)}
  /* la suivante se prépare pendant qu'on regarde celle-ci */
  const nx=X.items[(i+1)%n];if(nx&&nx.t!=='vid'&&!V.pre){V.pre=fullImage(nx).then(r=>{V.pre=null;V.preR={it:nx,r}}).catch(()=>{V.pre=null})}}

async function fullImage(it){if(V.preR&&V.preR.it===it){const r=V.preR.r;V.preR=null;return r}
  const f=it.jpg||it.f,p=P();
  if(decodable(f.p)){const all=await X.src.read(f);const info=headInfo(all.subarray(0,Math.min(all.length,256<<10)),f);
    return{url:URL.createObjectURL(new Blob([all],{type:isJpeg(f.p)?'image/jpeg':''})),orient:1,meta:shotMeta(info),w:info.w,h:info.h,from:f}}
  const e=await embedded(f,4000,p.hq);if(!e||!e.c){if(f.k===0&&!decodable(f.p))return null;return null}
  return{url:URL.createObjectURL(new Blob([e.c.bytes],{type:'image/jpeg'})),orient:e.c.orient,meta:shotMeta(e.info),w:e.c.w,h:e.c.h,preview:true,from:f}}

/* orientation EXIF puis rotation demandée : matrice CSS de l'image vers la zone W×H */
function setImg(img,url,orient,_,low,r){const v=$('#cmxView');if(!v)return;const pic=$('.cmxv-pic',v);
  const apply=()=>{const w=img.naturalWidth,h=img.naturalHeight;if(!w)return;const o=orient||1,sw=o>=5;let W=sw?h:w,H=sw?w:h;
    const M={1:[1,0,0,1,0,0],2:[-1,0,0,1,W,0],3:[-1,0,0,-1,W,H],4:[1,0,0,-1,0,H],5:[0,1,1,0,0,0],6:[0,1,-1,0,W,0],7:[0,-1,-1,0,W,H],8:[0,-1,1,0,0,H]}[o];
    let m=M;for(let k=0;k<V.rot;k++){/* un quart de tour : x' = H − y, y' = x */const[a,b,c,d,e,f]=m;m=[-b,a,-d,c,H-f,e];[W,H]=[H,W]}
    img.style.width=w+'px';img.style.height=h+'px';img.style.transform=`matrix(${m.join(',')})`;pic.style.width=W+'px';pic.style.height=H+'px';
    /* la vignette laisse place à l'image complète : le zoom en cours est gardé */
    const keep=V.W&&V.low&&!low&&V.s>V.fitS*1.01,oldW=V.W;V.orient=o;V.W=W;V.H=H;V.low=low;V.real=r&&r.w?Math.max(r.w,r.h)/Math.max(w,h):1;
    if(keep){const st=$('.cmxv-stage',v).getBoundingClientRect();V.s*=oldW/W;V.fitS=Math.min(st.width/W,st.height/H);place()}else fit()};
  if(img.getAttribute('src')===url&&img.complete)apply();else{img.onload=apply;img.src=url}}
function fit(){const v=$('#cmxView');if(!v||!V.W)return;const st=$('.cmxv-stage',v).getBoundingClientRect();V.fitS=Math.min(st.width/V.W,st.height/V.H);V.s=V.fitS;V.tx=(st.width-V.W*V.s)/2;V.ty=(st.height-V.H*V.s)/2;place()}
function zoomAt(s,cx,cy){const v=$('#cmxView');if(!v||!V.W)return;const st=$('.cmxv-stage',v).getBoundingClientRect();if(cx==null){cx=st.width/2;cy=st.height/2}
  s=Math.max(Math.min(V.fitS,.05),Math.min(16,s));const k=s/V.s;V.tx=cx-(cx-V.tx)*k;V.ty=cy-(cy-V.ty)*k;V.s=s;place()}
function place(){const v=$('#cmxView');if(!v)return;if(!V.W){$('.cmxv-z',v).textContent='';v.classList.remove('zoomed');return}const st=$('.cmxv-stage',v).getBoundingClientRect(),w=V.W*V.s,h=V.H*V.s;
  /* l'image ne part pas hors de la zone ; plus petite que la zone, elle reste au centre */
  V.tx=w<=st.width?(st.width-w)/2:Math.min(0,Math.max(st.width-w,V.tx));V.ty=h<=st.height?(st.height-h)/2:Math.min(0,Math.max(st.height-h,V.ty));
  $('.cmxv-pic',v).style.transform=`translate(${V.tx}px,${V.ty}px) scale(${V.s})`;
  const pct=Math.round(V.s/(V.real||1)*100);$('.cmxv-z',v).textContent=V.low?'':pct+' %';v.classList.toggle('zoomed',V.s>V.fitS*1.01)}
const real100=()=>(V.real||1);

function wireViewer(v){const stage=$('.cmxv-stage',v);let drag=null;const pts=new Map();
  v.addEventListener('click',e=>{const b=e.target.closest('[data-v],[data-fi]');if(!b)return;e.stopPropagation();if(b.dataset.fi!=null){stopShow();show(+b.dataset.fi);return}vAct(b.dataset.v)});
  stage.addEventListener('wheel',e=>{e.preventDefault();const r=stage.getBoundingClientRect();const k=Math.exp(-e.deltaY*(e.ctrlKey?.01:.0018));zoomAt(V.s*k,e.clientX-r.left,e.clientY-r.top)},{passive:false});
  stage.addEventListener('dblclick',e=>{if(e.target.closest('button'))return;const r=stage.getBoundingClientRect();if(V.s>V.fitS*1.01)fit();else zoomAt(real100(),e.clientX-r.left,e.clientY-r.top)});
  stage.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});stage.setPointerCapture(e.pointerId);
    if(pts.size===1)drag={x:e.clientX,y:e.clientY,tx:V.tx,ty:V.ty,moved:false};else{drag=null;const[a,b]=[...pts.values()];V.pinch={d:Math.hypot(a.x-b.x,a.y-b.y),s:V.s}}});
  stage.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId))return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pts.size===2&&V.pinch){const[a,b]=[...pts.values()],r=stage.getBoundingClientRect();zoomAt(V.pinch.s*Math.hypot(a.x-b.x,a.y-b.y)/V.pinch.d,(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top);return}
    if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>4)drag.moved=true;
    if(V.s>V.fitS*1.01){V.tx=drag.tx+dx;V.ty=drag.ty+dy;place();stage.classList.add('grab')}});
  const up=e=>{pts.delete(e.pointerId);if(pts.size<2)V.pinch=null;stage.classList.remove('grab');
    /* sans zoom, un glissé horizontal passe à la photo voisine (écran tactile) */
    if(drag&&drag.moved&&V.s<=V.fitS*1.01&&Math.abs(e.clientX-drag.x)>60)show(V.i+(e.clientX<drag.x?1:-1));drag=null};
  stage.addEventListener('pointerup',up);stage.addEventListener('pointercancel',up);
  document.addEventListener('keydown',viewKey,true);
  new ResizeObserver(()=>{if(V.s<=(V.fitS||0)*1.01)fit();else place()}).observe(stage)}
function viewKey(e){const v=$('#cmxView');if(!v){document.removeEventListener('keydown',viewKey,true);return}if(e.target.matches&&e.target.matches('input,select,textarea'))return;
  const map={Escape:'close',ArrowRight:'next',ArrowLeft:'prev',PageDown:'next',PageUp:'prev','0':'fit','1':'100','+':'in','=':'in','-':'out',r:'rot',R:'rot',i:'info',I:'info',g:'film',G:'film',p:'play',P:'play',f:'full',F:'full',s:'pick',S:'pick',' ':'next',Home:'first',End:'last'};
  if(e.ctrlKey||e.metaKey||e.altKey)return;const a=map[e.key];if(!a)return;e.preventDefault();e.stopPropagation();if(a==='close'&&document.fullscreenElement){document.exitFullscreen().catch(()=>{});return}vAct(a)}
function stopShow(){if(V.timer){clearInterval(V.timer);V.timer=0;$('#cmxView [data-v="play"]')?.classList.remove('on')}}
function vAct(a){const v=$('#cmxView');if(!v)return;const p=P();
  if(a!=='play'&&a!=='full'&&a!=='info'&&a!=='film')stopShow();
  if(a==='close')closeViewer();else if(a==='next')show(V.i+1);else if(a==='prev')show(V.i-1);else if(a==='first')show(0);else if(a==='last')show(X.items.length-1);
  else if(a==='fit')fit();else if(a==='100')zoomAt(real100());else if(a==='in')zoomAt(V.s*1.25);else if(a==='out')zoomAt(V.s/1.25);
  else if(a==='rot'){V.rot=(V.rot+1)%4;const img=$('.cmxv-pic img',v);V.W=0;setImg(img,img.getAttribute('src'),V.orient,0,V.low,null)}
  else if(a==='info'||a==='film'){const on=!p[a];setP({[a]:on});v.classList.toggle(a,on);$(`[data-v="${a}"]`,v).setAttribute('aria-pressed',on);requestAnimationFrame(fit)}
  else if(a==='full'){if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else v.requestFullscreen&&v.requestFullscreen().catch(()=>{})}
  else if(a==='play'){if(V.timer){stopShow();return}$('[data-v="play"]',v).classList.add('on');V.timer=setInterval(()=>show(V.i+1),p.delay*1000)}
  else if(a==='pick'){X.sel.has(V.i)?X.sel.delete(V.i):X.sel.add(V.i);X.anchor=V.i;paintSel();const b=$('[data-v="pick"]',v);b.classList.toggle('on',X.sel.has(V.i));b.querySelector('span').textContent=X.sel.has(V.i)?tr('Choisie','Selected'):tr('Choisir','Select')}
  else if(a==='edit')editCurrent()}
/* l'orientation utilisée par setImg lors d'une rotation demandée */
Object.defineProperty(V,'orient',{get(){return V._o||1},set(x){V._o=x}});

async function editCurrent(){const it=X.items[V.i];if(!it||it.t==='vid')return;const f=it.f;
  busy(true,tr('Lecture du fichier…','Reading the file…'),null);let file;try{const b=await X.src.read(f);file=new File([b],base(f.p),{lastModified:f.m||Date.now()})}catch(e){busy(false);toast(tr('Lecture impossible : ','Could not read: ')+(e&&e.message||e));return}busy(false);
  closeViewer();closeLibrary();$('#empty')&&($('#empty').hidden=true);await openBlob(file)}

function infoHTML(it,m,r){const f=it.f,row=(k,v)=>v?`<div><span>${k}</span><b>${esc(String(v))}</b></div>`:'';m=m||{};
  let cam=m.model||'';if(m.make&&cam&&!cam.toLowerCase().startsWith(m.make.split(' ')[0].toLowerCase()))cam=m.make.split(' ')[0].replace(/^NIKON$/,'Nikon').replace(/^SONY$/,'Sony').replace(/^CANON$/,'Canon').replace(/^FUJIFILM$/,'Fujifilm')+' '+cam;
  const exp=m.exp?(m.exp>=1?(+m.exp.toFixed(1))+' s':'1/'+Math.round(1/m.exp)+' s'):'';
  const taken=m.date?(()=>{const x=/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(m.date);return x?when(new Date(+x[1],x[2]-1,+x[3],+x[4],+x[5],+x[6]).getTime()):''})():'';
  const[dw,dh]=r&&r.orient>=5?[r.h,r.w]:[r&&r.w,r&&r.h];const dims=r&&r.w?`${nf(dw)} × ${nf(dh)} px${r.preview?' '+tr('(aperçu du RAW)','(RAW preview)'):''}${r.w*r.h>2e6?' · '+(r.w*r.h/1e6).toFixed(1)+' Mpx':''}`:'';
  const seen=X.seen&&window.PrismCartes&&X.seen.has(window.PrismCartes.fkey(f));
  return `<h4>${tr('Prise de vue','Shot')}</h4>
    ${m.exp||m.fn||m.iso?`<div class="cmxv-exp">${[exp,m.fn?'f/'+(+m.fn.toFixed(1)):'',m.iso?'ISO '+m.iso:'',m.focal?Math.round(m.focal)+' mm':''].filter(Boolean).map(x=>`<span>${x}</span>`).join('')}</div>`:''}
    ${row(tr('Appareil','Camera'),cam)}${row(tr('Objectif','Lens'),m.lens)}${row(tr('Éq. 24×36','35 mm eq.'),m.f35&&m.f35!==Math.round(m.focal||0)?m.f35+' mm':'')}
    ${row(tr('Correction','Exposure comp.'),m.bias?(m.bias>0?'+':'')+(+m.bias.toFixed(2))+' EV':'')}${row(tr('Flash','Flash'),m.flash!=null?(m.flash&1?tr('Déclenché','Fired'):tr('Non','No')):'')}
    ${row(tr('Prise le','Taken'),taken||when(f.m))}
    <div class="cmxv-hist"><canvas width="256" height="80" aria-label="${esc(tr('Histogramme','Histogram'))}"></canvas></div>
    <h4>${tr('Fichier','File')}</h4>
    ${row(tr('Nom','Name'),base(f.p))}${it.jpg?row('JPEG',base(it.jpg.p)):''}${row(tr('Dossier','Folder'),dirOf(f.p)||'/')}
    ${row(tr('Taille','Size'),sz(f.s)+(it.jpg?' + '+sz(it.jpg.s):''))}${row(tr('Dimensions','Dimensions'),dims)}
    ${seen?`<p class="cmxv-ok">${svg('check')} ${tr('Déjà dans la photothèque','Already in the library')}</p>`:''}`}

/* histogramme de l'image affichée : rouge, vert, bleu et luminance */
function histo(img,info,tok){const cv=info.querySelector('.cmxv-hist canvas');if(!cv)return;
  const go=()=>{if(tok!==V.token||!img.naturalWidth)return;const k=Math.min(1,320/Math.max(img.naturalWidth,img.naturalHeight)),w=Math.max(1,Math.round(img.naturalWidth*k)),h=Math.max(1,Math.round(img.naturalHeight*k));
    const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0,w,h);let d;try{d=g.getImageData(0,0,w,h).data}catch(e){return}
    const R=new Uint32Array(256),G=new Uint32Array(256),B=new Uint32Array(256);for(let i=0;i<d.length;i+=4){R[d[i]]++;G[d[i+1]]++;B[d[i+2]]++}
    let mx=1;for(let i=2;i<254;i++)mx=Math.max(mx,R[i],G[i],B[i]);const x=cv.getContext('2d');x.clearRect(0,0,256,80);x.globalCompositeOperation='lighter';
    for(const[a,col]of[[R,'rgba(235,80,80,.75)'],[G,'rgba(80,200,110,.75)'],[B,'rgba(80,130,240,.75)']]){x.fillStyle=col;x.beginPath();x.moveTo(0,80);for(let i=0;i<256;i++)x.lineTo(i,80-Math.min(80,a[i]/mx*76));x.lineTo(255,80);x.fill()}
    x.globalCompositeOperation='source-over'};
  if(img.complete&&img.naturalWidth)go();else img.addEventListener('load',go,{once:true})}

/* ---------------- style ---------------- */
const st=document.createElement('style');st.textContent=`
#library.cmx-on .lb-main,#library.cmx-on .lb-info{display:none}
.lb-body{position:relative}
.cmx{grid-column:2/-1;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;--cmx:170px}
body.atelier .cmx{border:1px solid var(--line);border-radius:var(--r-l);background:var(--chrome)}
.cmx svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;flex:none}
.cmx-top{display:flex;align-items:center;gap:8px;padding:12px 14px 10px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.cmx-top .btn{display:inline-flex;align-items:center;gap:6px}
.cmx-id{display:flex;align-items:center;gap:10px;min-width:0}.cmx-id>svg{width:22px;height:22px;color:var(--fg-2)}.cmx-id>div{min-width:0}
.cmx-id b{display:block;font-size:15px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:40vw}
.cmx-sub{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--fg-2);flex-wrap:wrap}
.cmx-space{display:inline-block;width:90px;height:5px;border-radius:3px;background:var(--line-2);overflow:hidden}.cmx-space i{display:block;height:100%;background:var(--accent)}.cmx-space.low i{background:var(--warn)}
.cmx-bar{display:flex;align-items:center;gap:8px;padding:8px 14px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.cmx-bar select,.cmx-bar input[type=search]{height:30px;font-size:12.5px;max-width:230px}.cmx-bar input[type=search]{width:170px}
.cmx-bar input[type=range]{width:110px}
.cmx-seg{display:inline-flex;border:1px solid var(--line-2);border-radius:8px;overflow:hidden}
.cmx-seg button{border:0;background:none;padding:0 11px;height:28px;font-size:12.5px;color:var(--fg-2);cursor:pointer}.cmx-seg button+button{border-left:1px solid var(--line-2)}
.cmx-seg button[aria-pressed="true"]{background:var(--accent-soft);color:var(--fg);font-weight:600}
.cmx-grid{flex:1;overflow:auto;padding:4px 14px 18px;outline:none;min-height:0}
.cmx-grid:focus-visible{box-shadow:inset 0 0 0 2px var(--accent)}
.cmx-empty{padding:60px 0;text-align:center;color:var(--fg-2)}
.cmx-grp{content-visibility:auto}
.cmx-grp h3{position:sticky;top:-4px;z-index:2;display:flex;align-items:baseline;gap:10px;margin:0;padding:12px 2px 8px;font-size:13.5px;font-weight:600;background:var(--bg-0,var(--chrome))}
.cmx-grp h3 span::first-letter{text-transform:uppercase}.cmx-grp h3 small{font-weight:400;color:var(--fg-3);font-size:12px}
.cmx-gsel{margin-left:auto;border:0;background:none;color:var(--accent);font-size:12px;cursor:pointer;opacity:0;transition:opacity .12s}.cmx-grp:hover .cmx-gsel,.cmx-gsel:focus-visible{opacity:1}
.cmx-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--cmx),1fr));gap:8px}
.cmx-t{border-radius:10px;padding:5px;cursor:default;user-select:none;-webkit-user-select:none;outline:none}
.cmx-t:hover{background:var(--hover)}.cmx-t.sel{background:var(--accent-soft)}.cmx-t.foc{box-shadow:inset 0 0 0 2px var(--accent)}
.cmx-im{position:relative;aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:7px;overflow:hidden;color:var(--fg-3)}
.cmx-im img{max-width:100%;max-height:100%;display:block;border-radius:3px;box-shadow:0 1px 3px rgba(0,0,0,.18)}
.cmx.fill .cmx-im{background:var(--line)}.cmx.fill .cmx-im img{width:100%;height:100%;max-width:none;max-height:none;object-fit:cover;border-radius:0;box-shadow:none}
.cmx-im>svg{width:34px;height:34px;stroke-width:1.2}
.cmx-ph{width:62%;height:46%;border-radius:4px;background:var(--line);animation:cmxp 1.4s ease-in-out infinite alternate}@keyframes cmxp{to{opacity:.45}}
.cmx-b{position:absolute;left:6px;bottom:6px;font:600 9.5px/1 var(--ui);letter-spacing:.04em;padding:3px 5px;border-radius:4px;background:rgba(20,20,24,.72);color:#fff}
.cmx-b.cmx-pair{background:rgba(92,72,210,.85)}.cmx-b.cmx-raw{background:rgba(120,100,235,.85)}.cmx-b.cmx-vid{background:rgba(214,110,80,.9)}
.cmx.nobadges .cmx-b{display:none}
.cmx-seen{position:absolute;right:6px;bottom:6px;width:18px;height:18px;border-radius:50%;background:rgba(40,150,90,.9);color:#fff;display:flex;align-items:center;justify-content:center}.cmx-seen svg{width:12px;height:12px;stroke-width:2.2}
.cmx-ck{position:absolute;left:6px;top:6px;width:20px;height:20px;border-radius:50%;background:var(--accent);color:#fff;display:none;align-items:center;justify-content:center;box-shadow:0 0 0 2px #fff}.cmx-ck svg{width:13px;height:13px;stroke-width:2.4}
.cmx-t.sel .cmx-ck{display:flex}
.cmx-n{font-size:11.5px;color:var(--fg-2);text-align:center;padding-top:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cmx.nonames .cmx-n{display:none}
.cmx-foot{display:flex;align-items:center;gap:10px;padding:7px 14px;border-top:1px solid var(--line);font-size:12px}.cmx-keys{font-size:11.5px}
@media (max-width:900px){.cmx{grid-column:1/-1;grid-row:1}.cmx-keys{display:none}.cmx-bar input[type=search]{width:120px}}
.cmx-pop{position:fixed;z-index:70;width:300px;max-height:75vh;overflow:auto;background:var(--chrome);border:1px solid var(--line-2);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:6px 14px 12px;font-size:12.5px}
.cmx-pop h4{margin:12px 0 6px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--fg-3)}
.cmx-pop label{display:flex;gap:8px;align-items:flex-start;padding:4px 0;line-height:1.35}.cmx-pop label input{margin-top:2px}
.cmx-pop .cmx-row{align-items:center;justify-content:space-between}.cmx-pop .cmx-row select{height:28px;font-size:12.5px}
.cmx-pop-f{margin-top:10px;display:flex;justify-content:flex-end}
.cmxv{position:fixed;inset:0;z-index:65;display:flex;flex-direction:column;--vb:#0d0d10;--vf:#e8e8ec;--vl:rgba(255,255,255,.1);background:var(--vb);color:var(--vf);outline:none}
.cmxv.bg-gray{--vb:#3b3c40;--vf:#f2f2f4;--vl:rgba(255,255,255,.12)}.cmxv.bg-light{--vb:#f1f1f3;--vf:#1d1d22;--vl:rgba(0,0,0,.1)}
.cmxv svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.cmxv .ib{color:var(--vf);width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;background:none;border:0;cursor:pointer;opacity:.85}
.cmxv .ib:hover{background:var(--vl);opacity:1}.cmxv .ib[aria-pressed="true"],.cmxv .ib.on{background:var(--vl);color:var(--vf);opacity:1}
.cmxv-100{font:600 11.5px var(--ui)}
.cmxv .btn{display:inline-flex;align-items:center;gap:6px;background:var(--vl);color:var(--vf);border:1px solid var(--vl);box-shadow:none}.cmxv .btn:hover{filter:brightness(1.25)}.cmxv .btn.on{background:var(--accent);border-color:var(--accent);color:#fff}
.cmxv-top{display:flex;align-items:center;gap:4px;padding:8px 10px 8px 16px;border-bottom:1px solid var(--vl)}
.cmxv-name{min-width:0}.cmxv-name b{display:block;font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cmxv-name small{font-size:11.5px;opacity:.65}
.cmxv-z{font:12px var(--num,var(--ui));opacity:.7;min-width:52px;text-align:right;margin-right:6px}
.cmxv-mid{flex:1;display:flex;min-height:0}
.cmxv-stage{position:relative;flex:1;overflow:hidden;touch-action:none;cursor:zoom-in}.cmxv.zoomed .cmxv-stage{cursor:grab}.cmxv-stage.grab{cursor:grabbing}
.cmxv-pic{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform}
.cmxv-pic img{position:absolute;left:0;top:0;max-width:none;max-height:none;transform-origin:0 0;image-rendering:auto;user-select:none;-webkit-user-drag:none}
.cmxv.zoomed .cmxv-pic img{image-rendering:-webkit-optimize-contrast}
.cmxv-msg{position:absolute;inset:0;display:flex;flex-direction:column;gap:10px;align-items:center;justify-content:center;font-size:13px;opacity:.75;pointer-events:none}.cmxv-msg:empty{display:none}.cmxv-msg svg{width:42px;height:42px;stroke-width:1.1}
.cmxv-nav{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:64px;border:0;border-radius:10px;background:rgba(0,0,0,.28);color:#fff;cursor:pointer;opacity:0;transition:opacity .15s;display:flex;align-items:center;justify-content:center}
.cmxv-nav.l{left:12px}.cmxv-nav.r{right:12px}.cmxv-stage:hover .cmxv-nav{opacity:.8}.cmxv-nav:hover{opacity:1!important}.cmxv-nav svg{width:22px;height:22px}
.cmxv-info{display:none;width:270px;flex:none;overflow:auto;border-left:1px solid var(--vl);padding:4px 16px 16px;font-size:12.5px}.cmxv.info .cmxv-info{display:block}
.cmxv-info h4{margin:14px 0 8px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;opacity:.6}
.cmxv-info>div:not(.cmxv-exp):not(.cmxv-hist){display:grid;grid-template-columns:88px minmax(0,1fr);gap:8px;padding:3px 0}.cmxv-info>div>span{opacity:.62}.cmxv-info>div>b{font-weight:500;overflow-wrap:anywhere}
.cmxv-exp{display:grid;grid-template-columns:repeat(4,auto);justify-content:space-between;gap:6px;padding:8px 10px;border:1px solid var(--vl);border-radius:8px;font:600 12.5px var(--num,var(--ui));margin-bottom:6px}
.cmxv-hist{margin:10px 0 0}.cmxv-hist canvas{width:100%;height:80px;display:block;border-radius:6px;background:var(--vl)}
.cmxv-ok{display:flex;gap:6px;align-items:center;color:#3cbf7a;margin:10px 0 0}
.cmxv-film{display:none;flex:none;gap:4px;padding:6px 10px;overflow-x:auto;border-top:1px solid var(--vl);scrollbar-width:thin}.cmxv.film .cmxv-film{display:flex}
.cmxv-ft{flex:none;width:64px;height:52px;border:2px solid transparent;border-radius:6px;padding:0;background:var(--vl);cursor:pointer;overflow:hidden;display:flex;align-items:center;justify-content:center;opacity:.65}
.cmxv-ft img{max-width:100%;max-height:100%;display:block}.cmxv-ft:hover{opacity:1}.cmxv-ft.on{border-color:var(--accent);opacity:1}
@media (max-width:760px){.cmxv-info{position:absolute;right:0;top:49px;bottom:0;background:var(--vb);z-index:2}.cmxv-top .btn span{display:none}}`;
document.head.appendChild(st);
})();
