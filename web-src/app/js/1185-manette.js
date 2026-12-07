/* ================= manette de jeu =================
   Une manette (Xbox, PlayStation, Switch Pro… : disposition « standard » de l'API Gamepad) pilote Prism, dans l'app comme en ligne.
   Stick gauche : un pointeur à l'écran ; A (croix) : clic, maintenu pour peindre ou glisser un curseur.
   Croix directionnelle : passe d'un bouton ou d'un curseur à l'autre ; ← → règlent le curseur choisi.
   Le pointeur envoie de vrais évènements de pointeur et de souris : chaque outil et chaque panneau réagit comme à la souris.
   Aide › Manette de jeu détaille les boutons. */
(()=>{
if(!navigator.getGamepads)return;
const B={A:0,B:1,X:2,Y:3,LB:4,RB:5,LT:6,RT:7,VIEW:8,MENU:9,L3:10,R3:11,UP:12,DOWN:13,LEFT:14,RIGHT:15};
const PID=41,DZ=0.16;
const GP={pad:null,prev:[],mode:'pointeur',x:innerWidth/2,y:innerHeight/2,down:null,over:null,focus:null,rep:{},last:0,raf:0,shown:false,chg:0};
window.MANETTE=GP;

/* ---- le pointeur affiché ---- */
let cur=null;
function cursorEl(){if(cur&&cur.isConnected)return cur;cur=document.createElement('div');cur.className='gp-cursor';cur.setAttribute('aria-hidden','true');cur.hidden=true;document.body.appendChild(cur);return cur}
function showCursor(on){const c=cursorEl();c.hidden=!on;GP.shown=on;if(on){c.style.transform=`translate(${GP.x}px,${GP.y}px)`;c.classList.toggle('down',!!GP.down)}}
/* la souris reprend la main : le pointeur de la manette s'efface */
addEventListener('mousemove',e=>{if(e.isTrusted&&GP.shown&&!GP.down){showCursor(false);GP.x=e.clientX;GP.y=e.clientY}},{passive:true});

/* ---- évènements de pointeur fabriqués ---- */
/* la capture du pointeur n'existe pas pour un pointeur fabriqué : pendant l'envoi, elle devient sans effet pour lui */
const EP=Element.prototype,_set=EP.setPointerCapture,_rel=EP.releasePointerCapture,_has=EP.hasPointerCapture;
function send(el,type,x,y,buttons,extra){if(!el||!el.isConnected)return true;
  const mv=/move|over|out|enter|leave/.test(type);
  const o={bubbles:!/enter|leave/.test(type),cancelable:true,composed:true,clientX:x,clientY:y,screenX:x,screenY:y,button:mv?(type.startsWith('pointer')?-1:0):0,buttons,
    pointerId:PID,pointerType:'mouse',isPrimary:true,pressure:buttons?0.5:0,width:1,height:1,view:window,detail:type==='click'?1:0,...extra};
  EP.setPointerCapture=function(id){if(id!==PID)return _set.call(this,id)};
  EP.releasePointerCapture=function(id){if(id!==PID)return _rel.call(this,id)};
  EP.hasPointerCapture=function(id){return id===PID?!!GP.down:_has.call(this,id)};
  try{return el.dispatchEvent(type.startsWith('pointer')?new PointerEvent(type,o):new MouseEvent(type,o))}
  catch(e){console.error(e);return true}
  finally{EP.setPointerCapture=_set;EP.releasePointerCapture=_rel;EP.hasPointerCapture=_has}}
function under(x,y){const c=cursorEl(),h=c.hidden;c.hidden=true;const el=document.elementFromPoint(x,y);c.hidden=h;return el}
function common(a,b){if(!a||!b)return null;for(let n=a;n;n=n.parentElement)if(n.contains(b))return n;return null}
const isRange=el=>el&&el.matches&&el.matches('input[type=range]')&&!el.disabled;
const isText=el=>el&&el.matches&&el.matches('textarea,[contenteditable=""],[contenteditable=true],input:not([type]),input[type=text],input[type=search],input[type=number],input[type=email],input[type=url],input[type=password]');

/* un curseur : la valeur suit le pointeur, comme quand on glisse son bouton */
function rangeAt(i,x){const r=i.getBoundingClientRect(),min=+i.min||0,max=i.max===''?100:+i.max,st=+i.step||0,k=Math.min(1,Math.max(0,(x-r.left-7)/Math.max(1,r.width-14)));
  let v=min+k*(max-min);if(st>0)v=Math.round((v-min)/st)*st+min;setRange(i,v)}
function setRange(i,v){const min=+i.min||0,max=i.max===''?100:+i.max;v=Math.min(max,Math.max(min,v));if(+i.value===v)return;i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));
  clearTimeout(GP.chg);GP.chg=setTimeout(()=>i.dispatchEvent(new Event('change',{bubbles:true})),GP.down&&GP.down.range?1e9:350)}
function rangeDone(i){clearTimeout(GP.chg);i.dispatchEvent(new Event('change',{bubbles:true}))}

function hover(){const el=GP.down&&!GP.down.range?GP.down.el:under(GP.x,GP.y),b=GP.down&&!GP.down.range?1:0;
  if(!GP.down&&el!==GP.over){const old=GP.over;GP.over=el;if(old&&old.isConnected){send(old,'pointerout',GP.x,GP.y,0,{relatedTarget:el});send(old,'mouseout',GP.x,GP.y,0,{relatedTarget:el})}
    if(el){send(el,'pointerover',GP.x,GP.y,0,{relatedTarget:old});send(el,'mouseover',GP.x,GP.y,0,{relatedTarget:old})}}
  if(GP.down&&GP.down.range){rangeAt(GP.down.el,GP.x);return}
  if(el){send(el,'pointermove',GP.x,GP.y,b);send(el,'mousemove',GP.x,GP.y,b)}}
function press(){const el=under(GP.x,GP.y);if(!el)return;
  if(isRange(el)){GP.down={el,range:true};el.focus({preventScroll:true});rangeAt(el,GP.x);return}
  GP.down={el,x:GP.x,y:GP.y};
  const go=send(el,'pointerdown',GP.x,GP.y,1)&&send(el,'mousedown',GP.x,GP.y,1);
  if(go){if(isText(el)||el.matches('select'))el.focus();else{const f=el.closest('button,[tabindex],a[href]');if(f&&f.focus&&!view.contains(f))f.focus({preventScroll:true})}}}
function release(){const d=GP.down;if(!d)return;GP.down=null;
  if(d.range){rangeDone(d.el);return}
  const el=under(GP.x,GP.y)||d.el;send(d.el,'pointerup',GP.x,GP.y,0);send(el,'mouseup',GP.x,GP.y,0);
  const c=common(d.el,el);if(c&&c.isConnected){send(c,'click',GP.x,GP.y,0);if(c.matches('select'))stepSelect(c,1)}}
function cancelPress(){const d=GP.down;if(!d)return;GP.down=null;if(d.range){rangeDone(d.el);return}send(d.el,'pointercancel',GP.x,GP.y,0)}

/* ---- la croix : d'un réglage à l'autre ---- */
const FOC='button,[role=button],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=tab],[role=option],a[href],input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"]),.row[data-k] output';
function visible(el){if(el.disabled||el.closest('[hidden],[inert]'))return false;const r=el.getBoundingClientRect();if(r.width<2||r.height<2||r.bottom<0||r.right<0||r.top>innerHeight||r.left>innerWidth)return false;
  const x=Math.min(innerWidth-1,Math.max(0,r.left+r.width/2)),y=Math.min(innerHeight-1,Math.max(0,r.top+r.height/2)),t=under(x,y);return !!t&&(el===t||el.contains(t)||t.contains(el)&&t.matches('label'))}
function scope(){if(inMenu())return MEN.levels[MEN.levels.length-1].el;const s=$('#scrim');return s&&!s.classList.contains('light')?s:document}
function candidates(){return [...scope().querySelectorAll(FOC)].filter(visible)}
function setFocus(el){if(GP.focus&&GP.focus!==el)GP.focus.classList.remove('gp-focus');GP.focus=el;if(!el)return;GP.mode='croix';showCursor(false);
  el.classList.add('gp-focus');el.focus({preventScroll:true});el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();GP.x=r.left+r.width/2;GP.y=r.top+r.height/2}
function current(){const f=GP.focus;if(f&&f.isConnected&&scope().contains(f)&&visible(f))return f;const a=document.activeElement;if(a&&a!==document.body&&scope().contains(a)&&a.matches&&a.matches(FOC)&&visible(a))return a;return null}
function nearest(){let best=null,bd=1e12;for(const el of candidates()){const r=el.getBoundingClientRect(),d=Math.hypot(r.left+r.width/2-GP.x,r.top+r.height/2-GP.y);if(d<bd){bd=d;best=el}}return best}
function step(dir){const c=current();if(!c){const n=nearest();if(n)setFocus(n);return}
  const a=c.getBoundingClientRect();let best=null,bs=1e12;
  for(const el of candidates()){if(el===c||el.contains(c)||c.contains(el))continue;const b=el.getBoundingClientRect();let main,cross;
    if(dir==='r'||dir==='l'){main=dir==='r'?b.left-a.right:a.left-b.right;cross=b.bottom>a.top+2&&b.top<a.bottom-2?0:Math.abs(b.top+b.height/2-a.top-a.height/2)}
    else{main=dir==='d'?b.top-a.bottom:a.top-b.bottom;cross=b.right>a.left+2&&b.left<a.right-2?0:Math.abs(b.left+b.width/2-a.left-a.width/2)}
    if(main<-Math.min(a.width,a.height)/2)continue;const s=Math.max(0,main)+cross*3;if(s<bs){bs=s;best=el}}
  if(best)setFocus(best)}
function stepRange(i,dir,held){const min=+i.min||0,max=i.max===''?100:+i.max,st=+i.step||0,base=Math.max(st||0,(max-min)/200),mul=held>2000?8:held>900?3:1;setRange(i,+i.value+dir*base*mul)}
function stepSelect(s,dir){const o=[...s.options].filter(x=>!x.disabled);if(!o.length)return;const k=o.indexOf(s.selectedOptions[0]),n=o[Math.min(o.length-1,Math.max(0,k+dir))];if(!n||n.selected)return;n.selected=true;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))}
const inMenu=()=>typeof MEN!=='undefined'&&MEN.levels&&MEN.levels.length;
function key(k,el){const t=el||document.activeElement||document.body;t.dispatchEvent(new KeyboardEvent('keydown',{key:k,code:k===' '?'Space':k,bubbles:true,cancelable:true}));t.dispatchEvent(new KeyboardEvent('keyup',{key:k,code:k===' '?'Space':k,bubbles:true,cancelable:true}))}
function dpad(dir,held){
  if(inMenu()){key({u:'ArrowUp',d:'ArrowDown',l:'ArrowLeft',r:'ArrowRight'}[dir]);return}
  const c=current();
  if(c&&(dir==='l'||dir==='r')){if(isRange(c)){GP.mode='croix';stepRange(c,dir==='r'?1:-1,held);return}if(c.matches('select')){stepSelect(c,dir==='r'?1:-1);return}}
  if(held&&isRange(c))return;step(dir)}
function activate(){const c=current();if(!c)return false;
  if(inMenu()){key('Enter',c);return true}
  if(isRange(c))return true;
  if(isText(c)){c.focus();return true}
  if(c.matches('select')){stepSelect(c,1);return true}
  const r=c.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
  send(c,'pointerdown',x,y,1);send(c,'mousedown',x,y,1);send(c,'pointerup',x,y,0);send(c,'mouseup',x,y,0);send(c,'click',x,y,0);return true}

/* ---- vue : déplacer, zoomer ---- */
const onPhoto=()=>{const el=under(GP.x,GP.y);return !!el&&!!S.doc&&(el===view||stage.contains(el))};
function scrollUnder(dx,dy){let el=under(GP.x,GP.y);for(;el&&el!==document.body;el=el.parentElement){const cs=getComputedStyle(el);
    if(dy&&el.scrollHeight>el.clientHeight+1&&/(auto|scroll)/.test(cs.overflowY)){el.scrollTop+=dy;if(dx)el.scrollLeft+=dx;return}
    if(dx&&el.scrollWidth>el.clientWidth+1&&/(auto|scroll)/.test(cs.overflowX)){el.scrollLeft+=dx;return}}}
function vxy(){const r=view.getBoundingClientRect();return onPhoto()&&GP.shown?[GP.x-r.left,GP.y-r.top]:[null,null]}

/* ---- outils : bouton d'épaule précédent / suivant ---- */
function cycleTool(dir){if(!S.doc)return;const bs=[...document.querySelectorAll('#dock [data-tool]')].filter(b=>b.offsetParent!==null&&!b.disabled),ids=[...new Set(bs.map(b=>b.dataset.tool))];if(!ids.length)return;
  let i=ids.indexOf(S.tool);i=i<0?0:(i+dir+ids.length)%ids.length;const t=ids[i];setTool(t);
  const n=(typeof TOOL_NAMES!=='undefined'&&TOOL_NAMES[t])||bs.find(b=>b.dataset.tool===t)?.getAttribute('aria-label')||t;toast(n,1200)}

/* ---- la boucle ---- */
const curve=v=>{const a=Math.abs(v);return a<DZ?0:Math.sign(v)*((a-DZ)/(1-DZ))**2};
function pick(){const ps=[...navigator.getGamepads()].filter(Boolean);if(!ps.length)return null;
  if(GP.pad!=null){const p=ps.find(x=>x.index===GP.pad);if(p)return p}
  const p=ps.find(x=>x.buttons.some(b=>b.pressed)||x.axes.some(a=>Math.abs(a)>0.5))||ps[0];GP.pad=p.index;return p}
function frame(t){GP.raf=0;const p=pick();if(!p){GP.prev=[];return}GP.raf=requestAnimationFrame(frame);
  const dt=Math.min(0.05,GP.last?(t-GP.last)/1000:0.016);GP.last=t;
  const btn=i=>{const b=p.buttons[i];return !!b&&(b.pressed||b.value>0.5)},val=i=>{const b=p.buttons[i];return b?(b.value||(b.pressed?1:0)):0};
  const now=p.buttons.map((_,i)=>btn(i)),hit=i=>now[i]&&!GP.prev[i],up=i=>!now[i]&&GP.prev[i];
  /* une fenêtre de travail ou un champ de texte attend le clavier : la manette ne fait rien */
  const bz=$('#busy');if(bz&&!bz.hidden){GP.prev=now;return}
  /* stick gauche : le pointeur */
  const lx=curve(p.axes[0]||0),ly=curve(p.axes[1]||0);
  if(lx||ly){if(!GP.shown){if(GP.focus){GP.focus.classList.remove('gp-focus');GP.focus=null}GP.mode='pointeur'}const sp=1100;GP.x=Math.min(innerWidth-1,Math.max(0,GP.x+lx*sp*dt));GP.y=Math.min(innerHeight-1,Math.max(0,GP.y+ly*sp*dt));showCursor(true);hover()}
  /* A : clic, ou le bouton choisi à la croix */
  if(hit(B.A)){if(GP.mode==='croix'&&!GP.shown){activate()}else{showCursor(true);press();showCursor(true)}}
  if(up(B.A)&&GP.down){release();showCursor(GP.shown)}
  /* B : Échap (ferme le menu, la fenêtre, annule le recadrage) */
  if(hit(B.B)){if(GP.down)cancelPress();else{const a=document.activeElement;if(isText(a))a.blur();key('Escape',inMenu()?a:document.body)}}
  if(S.doc&&!inMenu()){
    if(hit(B.X))undo();
    if(hit(B.Y))redo();
    if(hit(B.LB))cycleTool(-1);
    if(hit(B.RB))cycleTool(1);
    if(hit(B.L3))fit();
    if(hit(B.R3)){const[x,y]=vxy();zoomAt(1,x,y)}
    /* Affichage maintenu : la photo d'origine, comme la touche \ */
    if(hit(B.VIEW)){S.holdBefore=true;markContent()}
    /* gâchettes : zoom progressif, autour du pointeur s'il est sur la photo */
    const z=val(B.RT)-val(B.LT);if(Math.abs(z)>0.08){const[x,y]=vxy();zoomAt(S.zoom*Math.exp(z*2.4*dt),x,y)}}
  if(up(B.VIEW)&&S.holdBefore){S.holdBefore=false;markContent()}
  /* stick droit : déplace la photo sous le pointeur, sinon fait défiler le panneau */
  const rx=curve(p.axes[2]||0),ry=curve(p.axes[3]||0);
  if(rx||ry){const sp=1400*dt;if(S.doc&&(onPhoto()||!GP.shown&&!current())){S.fitted=false;S.panX-=rx*sp;S.panY-=ry*sp;markContent()}else scrollUnder(rx*sp,ry*sp)}
  /* Menu : ouvre la barre de menus, ou la ferme */
  if(hit(B.MENU)){if(inMenu())closeMenus(true);else{const b=$('#menubar>button');if(b&&b.offsetParent!==null){openBar(b,true);GP.mode='croix';showCursor(false)}else $('#bMenu')?.click()}}
  /* croix : un appui, puis répétition en restant appuyé */
  for(const[i,d]of[[B.UP,'u'],[B.DOWN,'d'],[B.LEFT,'l'],[B.RIGHT,'r']]){
    if(hit(i)){GP.rep[i]={t0:t,next:t+380};dpad(d,0)}
    else if(now[i]&&GP.rep[i]&&t>=GP.rep[i].next){const c=current();GP.rep[i].next=t+(isRange(c)&&(d==='l'||d==='r')?40:110);dpad(d,t-GP.rep[i].t0)}
    else if(!now[i])delete GP.rep[i]}
  GP.prev=now}
function start(){if(!GP.raf)GP.raf=requestAnimationFrame(frame)}
addEventListener('gamepadconnected',e=>{start();toast('Manette connectée. Aide › Manette de jeu pour les boutons.',4200)});
addEventListener('gamepaddisconnected',e=>{if(GP.pad===e.gamepad.index){GP.pad=null;release();showCursor(false);toast('Manette déconnectée')}});
/* une manette déjà branchée au lancement */
try{if([...navigator.getGamepads()].some(Boolean))start()}catch(e){}

/* ---- Aide › Manette de jeu ---- */
const ROWS=[['Stick gauche','Déplace le pointeur'],['A · Croix','Clic. Maintenu : peindre, glisser, régler un curseur'],['B · Rond','Fermer, annuler (Échap)'],
  ['X · Carré','Annuler la dernière action'],['Y · Triangle','Rétablir l’action annulée'],['LB · RB','Outil précédent, outil suivant'],['LT · RT','Zoom arrière, zoom avant'],
  ['Stick droit','Déplace la photo, fait défiler un panneau'],['Croix directionnelle','Passe d’un bouton à l’autre. ← → règlent le curseur choisi'],
  ['Affichage (maintenu)','Photo d’origine'],['Menu','Barre de menus'],['Clic stick gauche','Photo entière'],['Clic stick droit','Taille réelle (100 %)']];
function gamepadDialog(){const n=[...navigator.getGamepads()].filter(Boolean)[0];
  dialog({title:'Manette de jeu',body:`<p class="muted">${n?'Manette détectée : '+esc(n.id.replace(/\s*\(.*$/,'').slice(0,60)):'Aucune manette détectée. Branchez-la ou appairez-la, puis appuyez sur un bouton.'}</p>
    <table class="gp-help"><tbody>${ROWS.map(([k,v])=>`<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`,buttons:[{label:'Fermer',primary:true}]})}
window.gamepadDialog=gamepadDialog;
{const H=MENU2.help,_h=H.items;H.items=function(){const a=_h.apply(this,arguments),i=a.findIndex(x=>x&&x.label==='Personnaliser les raccourcis…');a.splice(i<0?a.length:i+1,0,MI('Manette de jeu',{icon:'keys',fn:gamepadDialog}));return a}}
})();
