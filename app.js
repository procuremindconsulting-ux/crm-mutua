/* CRM Mutua – web app installabile.
   Dati: IndexedDB sul dispositivo; sincronizzazione con un repository GitHub privato (file contatti.json):
   per ogni contatto vince la modifica più recente (campo "agg"), le eliminazioni restano come "eliminati".
   Piano: telefonate pianificate giorno per giorno (campo "piano"), follow-up con data (campo "quando"). */
(function(){
"use strict";

/* ---------- costanti ---------- */
const COLS={"1":"Chiamo io","2":"Non chiamo","3":"Li chiama Paolo","4":"Li chiama Silvio"};
const STATI=["Da chiamare","Chiamato","Appuntamento fissato","Incontrato","Proposta fatta","Sottoscritto","Non interessato","Sostituito"];
const INCORSO=["Chiamato","Appuntamento fissato","Incontrato","Proposta fatta"];
const CHIUSI=["Non interessato","Sostituito","Sottoscritto"];
const TIPI=["Telefonata","WhatsApp","Mail","Incontro","Nota"];
const WD=["Dom","Lun","Mar","Mer","Gio","Ven","Sab"];
const DEFCFG={quota:30,giorni:[2,3,4,5],esclusi:["2026-12-25","2027-01-01","2027-01-06","2027-04-25","2027-05-01","2027-06-02","2027-08-15","2027-11-01","2027-12-08","2027-12-25"],agg:""};
const REPO_DEF="procuremindconsulting-ux/crm-mutua-dati";
const FILE="contatti.json";

const S={all:new Map(),cfg:Object.assign({},DEFCFG),tomb:{},tab:"oggi",q:"",col:"*",st:"*",cer:"*",sort:"ord",shown:80,skip:new Set(),scer:"*",open:null,edit:false,del:false,showDone:false,loaded:false,lastCall:null,qtipo:"Telefonata",per:"sett"};
try{const t=localStorage.getItem("crm.tab");if(t)S.tab=t}catch(e){}

/* ---------- utilità ---------- */
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad=n=>String(n).padStart(2,"0");
const iso=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const today=()=>iso(new Date());
const parse=s=>{const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d)};
const addDays=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return iso(d)};
const fs=s=>{if(!s)return"";const p=s.split("-");return p[2]+"/"+p[1]};
const fl=s=>s?parse(s).toLocaleDateString("it-IT",{weekday:"short",day:"numeric",month:"short"}):"";
const days=s=>Math.round((parse(today())-parse(s))/864e5);
const now=()=>new Date().toISOString();
function toast(t){const el=$("toast");el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>{el.hidden=true},3200)}
const arr=()=>[...S.all.values()];
/* nello storico ci sono anche i prossimi passi: "Prossimo passo" = da fare, "Fatto" = archiviato. Non sono contatti avvenuti. */
const PP="Prossimo passo",PF="Fatto";
const isPasso=e=>e.tipo===PP||e.tipo===PF;
const last=c=>(c.log||[]).find(e=>!isPasso(e))||null;
const isAg=c=>c.canale==="agenzie";
function badge(c){if(isAg(c)&&!c.col)return '<span class="badge b0">Agenzia</span>';const k=c.col||"0";return '<span class="badge b'+k+'">'+(c.col?esc(c.col+" · "+COLS[c.col]):"Da decidere")+'</span>'}
function firstTel(c){const t=String(c.tel||"").split("/")[0].replace(/whatsapp/i,"").trim();let d=t.replace(/[^\d+]/g,"");if(d.startsWith("+"))d=d.slice(1);else if(d.startsWith("00"))d=d.slice(2);else if(/^3\d{8,9}$/.test(d))d="39"+d;return {raw:t,dial:t.replace(/[^\d+]/g,""),wa:d}}
function firstMail(c){return String(c.email||"").split("/")[0].trim()}

/* ---------- archivio locale (IndexedDB) ---------- */
const IDB={db:null};
function req(r){return new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
IDB.open=()=>new Promise((res,rej)=>{const r=indexedDB.open("crm-mutua",1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore("c",{keyPath:"id"});d.createObjectStore("meta")};r.onsuccess=()=>{IDB.db=r.result;res()};r.onerror=()=>rej(r.error)});
IDB.all=()=>req(IDB.db.transaction("c").objectStore("c").getAll());
IDB.get=k=>req(IDB.db.transaction("meta").objectStore("meta").get(k));
IDB.set=(k,v)=>req(IDB.db.transaction("meta","readwrite").objectStore("meta").put(v,k));
IDB.write=(put,del)=>new Promise((res,rej)=>{const tx=IDB.db.transaction("c","readwrite"),s=tx.objectStore("c");(put||[]).forEach(c=>s.put(c));(del||[]).forEach(id=>s.delete(id));tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error)});

/* ---------- scrittura ---------- */
function saveErr(e){toast("Non salvato sul dispositivo: "+((e&&e.message)||"errore"))}
function upd(id,patch,quiet){
  const c=S.all.get(id);if(!c)return;
  const n=Object.assign({},c,patch,{agg:now()});S.all.set(id,n);
  IDB.write([n]).catch(saveErr);dirty();if(!quiet)renderData();
}
function updMany(list){ // [[id,patch],...]
  const t=now(),out=[];
  list.forEach(([id,p])=>{const c=S.all.get(id);if(!c)return;const n=Object.assign({},c,p,{agg:t});S.all.set(id,n);out.push(n)});
  if(out.length){IDB.write(out).catch(saveErr);dirty()}
  renderData();return out.length;
}
function create(c){c.agg=now();S.all.set(c.id,c);IDB.write([c]).catch(saveErr);dirty();renderData()}
function removeC(id){S.all.delete(id);S.tomb[id]=now();IDB.write([],[id]).catch(saveErr);IDB.set("tomb",S.tomb);dirty();renderData()}
function setCfg(p){S.cfg=Object.assign({},S.cfg,p,{agg:now()});IDB.set("cfg",S.cfg);dirty();renderData()}

/* ---------- piano delle telefonate ---------- */
const closed=c=>CHIUSI.includes(c.stato)||c.col==="2"||c.col==="3"||c.col==="4";
const isCallDay=d=>S.cfg.giorni.includes(parse(d).getDay())&&!S.cfg.esclusi.includes(d);
function nextCallDay(from,incl){let d=incl?from:addDays(from,1);for(let i=0;i<400;i++){if(isCallDay(d))return d;d=addDays(d,1)}return d}
const fatta=c=>!!c.piano&&(c.log||[]).some(e=>!isPasso(e)&&(e.d||"")>=c.piano);
const pending=c=>!!c.piano&&!fatta(c)&&!closed(c);
const followDue=c=>!!c.quando&&!closed(c);
function prio(c){const m=/Priorità ([ABC])/.exec(c.note||"");const p=/potenziale (\d+)/.exec(c.note||"");return [m?"ABC".indexOf(m[1]):3,p?-+p[1]:0]}
const hasTel=c=>!!firstTel(c).dial;
function inPool(c){return hasTel(c)&&!c.piano&&!c.quando&&!closed(c)&&(!c.stato||c.stato==="Da chiamare")&&(c.col==="1"||(isAg(c)&&!c.col))}
function poolSorted(){
  const P=arr().filter(inPool);
  return P.sort((a,b)=>{const ga=a.col==="1"?0:1,gb=b.col==="1"?0:1;if(ga!==gb)return ga-gb;if(ga===1){const pa=prio(a),pb=prio(b);if(pa[0]!==pb[0])return pa[0]-pb[0];if(pa[1]!==pb[1])return pa[1]-pb[1]}return (a.ord||0)-(b.ord||0)});
}
function ripianifica(){
  if(!S.cfg.giorni.length){toast("Scegli almeno un giorno per le telefonate");return}
  const t=today(),A=arr(),ch=[];
  // 1. follow-up scaduti: al primo giorno di telefonate da oggi
  const first=nextCallDay(t,true);
  A.filter(c=>followDue(c)&&c.quando<t).forEach(c=>ch.push([c.id,{quando:first}]));
  const fq={};A.forEach(c=>{if(!followDue(c))return;const q=c.quando<t?first:c.quando;fq[q]=(fq[q]||0)+1});
  const doneToday=A.filter(c=>c.piano===t&&fatta(c)).length;
  // 2. coda: prima le non fatte dei giorni passati, poi quelle già in piano, poi i nuovi (colonna 1, poi agenzie)
  const byPlan=(a,b)=>a.piano<b.piano?-1:a.piano>b.piano?1:(a.pianoN||0)-(b.pianoN||0);
  const Q=A.filter(c=>pending(c)&&c.piano<t).sort(byPlan).concat(A.filter(c=>pending(c)&&c.piano>=t).sort(byPlan),poolSorted());
  let d=first,i=0,n=0;
  for(let guard=0;i<Q.length&&guard<2000;guard++){
    let cap=S.cfg.quota-(fq[d]||0)-(d===t?doneToday:0);
    for(let k=0;k<cap&&i<Q.length;k++){const c=Q[i++];if(c.piano!==d||c.pianoN!==k){ch.push([c.id,{piano:d,pianoN:k}])}n++}
    d=nextCallDay(d,false);
  }
  const m=new Map();ch.forEach(([id,p])=>m.set(id,Object.assign(m.get(id)||{},p)));
  updMany([...m.entries()]);
  const ld=lastPlanDay();
  toast(n?"Pianificate "+n+" telefonate"+(ld?", fino a "+fl(ld):""):"Niente da pianificare");
}
function lastPlanDay(){let m="";arr().forEach(c=>{if(pending(c)&&c.piano>m)m=c.piano});return m}
function agenda(){
  const t=today(),lim=addDays(t,14),A=arr();
  const callsToday=A.filter(c=>c.piano===t&&!closed(c)).sort((a,b)=>(a.pianoN||0)-(b.pianoN||0));
  return {
    t,
    late:A.filter(c=>pending(c)&&c.piano<t).sort((a,b)=>a.piano<b.piano?-1:a.piano>b.piano?1:(a.pianoN||0)-(b.pianoN||0)),
    lateF:A.filter(c=>followDue(c)&&c.quando<t).sort((a,b)=>a.quando<b.quando?-1:1),
    folToday:A.filter(c=>followDue(c)&&c.quando===t),
    todo:callsToday.filter(c=>!fatta(c)),
    done:callsToday.filter(fatta),
    next:A.filter(c=>followDue(c)&&c.quando>t&&c.quando<=lim).sort((a,b)=>a.quando<b.quando?-1:1),
    open:A.filter(c=>!c.quando&&!c.piano&&INCORSO.includes(c.stato)&&!closed(c)).sort((a,b)=>((last(a)||{}).d||"")<((last(b)||{}).d||"")?-1:1),
    planned:A.some(c=>c.piano)
  };
}

/* ---------- statistiche ----------
   Una telefonata = un contatto con almeno una riga "Telefonata" in quel giorno (due righe lo stesso giorno contano una volta).
   L'esito è quello della riga migliore del giorno: gli esiti rapidi si riconoscono dall'inizio del testo. */
const ESITI=[["ap","Appuntamento fissato"],["in","Interessato"],["rc","Da richiamare"],["al","Altro, scritto a mano"],["ni","Non interessato"],["nr","Non risponde"]];
const ERANK={ap:0,in:1,rc:2,al:3,ni:4,nr:5};
function esito(t){const s=String(t||"");for(const [k,l] of ESITI)if(k!=="al"&&s.startsWith(l))return k;return "al"}
function callsByDay(){
  const D={};
  S.all.forEach(c=>{
    const per={};
    (c.log||[]).forEach(e=>{if(e.tipo!=="Telefonata"||!e.d)return;const k=esito(e.t),p=per[e.d];per[e.d]=p&&ERANK[p]<=ERANK[k]?p:k});
    Object.keys(per).forEach(d=>{const k=per[d],x=D[d]||(D[d]={n:0,ris:0,app:0,es:{}});x.n++;if(k!=="nr")x.ris++;if(k==="ap")x.app++;x.es[k]=(x.es[k]||0)+1});
  });
  return D;
}
const ESHORT={ap:"Appuntamento",in:"Interessato",rc:"Da richiamare",al:"",ni:"Non interessato",nr:"Non risponde"};
function callsOn(d){ // contatti con una telefonata registrata quel giorno, i più recenti prima
  const out=[];
  S.all.forEach(c=>{const L=(c.log||[]).filter(e=>e.tipo==="Telefonata"&&e.d===d);if(!L.length)return;let k="nr";L.forEach(e=>{const x=esito(e.t);if(ERANK[x]<ERANK[k])k=x});out.push({c,k,txt:L.map(e=>e.t).join(" · ")})});
  return out.sort((a,b)=>(b.c.agg||"")>(a.c.agg||"")?1:-1);
}
function callsListHTML(d,emptyT){
  const L=callsOn(d);if(!L.length)return '<div class="list"><div class="empty">'+(emptyT||"Nessuna telefonata registrata.")+'</div></div>';
  return '<div class="list">'+L.map(x=>{const c=x.c;return rowHTML(c,(ESHORT[x.k]?'<span class="st'+(x.k==="ap"||x.k==="in"?" ok":"")+'">'+ESHORT[x.k]+'</span>':'')+(c.piano===d?'<span class="st">del piano</span>':''),"",x.txt)}).join("")+'</div>';
}
const weekStart=s=>addDays(s,-((parse(s).getDay()+6)%7));
function sumDays(D,from,to){const r={n:0,ris:0,app:0,es:{},giorni:0};Object.keys(D).forEach(d=>{if(d<from||d>to)return;const x=D[d];r.n+=x.n;r.ris+=x.ris;r.app+=x.app;Object.keys(x.es).forEach(k=>{r.es[k]=(r.es[k]||0)+x.es[k]})});for(let d=from;d<=to;d=addDays(d,1))if(isCallDay(d))r.giorni++;return r}
const pct=(a,b)=>b?Math.round(a/b*100)+"%":"–";
const plural=(n,one,many)=>n+" "+(n===1?one:many);

/* ---------- viste ---------- */
function rowHTML(c,right,cls,txt){
  const l=last(c);
  const tx=txt!=null?txt:[c.azienda,c.prossimo||(l?l.t:"")].filter(Boolean).join(" · ");
  return '<div class="row'+(cls?" "+cls:"")+'" data-id="'+esc(c.id)+'" tabindex="0" role="button"><span class="nm">'+esc(c.nome||"Senza nome")+'</span><span class="rt">'+(right||"")+'</span><span class="tx">'+esc(tx)+'</span></div>';
}
function listHTML(L,right,emptyT,cls){return L.length?'<div class="list">'+L.map(c=>rowHTML(c,right?right(c):badge(c),cls)).join("")+'</div>':'<div class="list"><div class="empty">'+emptyT+'</div></div>'}
function callBtn(c){const t=firstTel(c);return t.dial?'<a class="call" href="tel:'+esc(t.dial)+'" data-call="'+esc(c.id)+'">Chiama</a>':'<span class="st">senza numero</span>'}
const sec=(h,n,body,extra)=>'<div class="sec"><div class="sech"><h2>'+h+'</h2><small>'+n+'</small></div>'+(extra||"")+body+'</div>';
function viewOggi(){
  const g=agenda(),t=g.t,tot=g.todo.length+g.done.length;
  let h="";
  if(!g.planned){
    const p=arr().filter(inPool),n1=p.filter(c=>c.col==="1").length;
    h+='<div class="hero ac"><div class="big">Pianifica le telefonate</div><div class="sub">'+p.length+' contatti da chiamare: '+n1+' della colonna 1, poi '+(p.length-n1)+' agenzie. '+S.cfg.quota+' al giorno, '+S.cfg.giorni.map(x=>WD[x]).join(" ")+'.</div><div><button class="btn pr" type="button" data-act="plan">Pianifica</button></div></div>';
  }else if(isCallDay(t)){
    const x=callsByDay()[t]||{n:0,ris:0,app:0},q=S.cfg.quota;
    h+='<div class="hero"><div class="cntr"><div class="big"><span class="num">'+x.n+'</span> di '+q+' telefonate oggi</div><button class="lnk" type="button" data-act="stat">Statistiche</button></div><div class="bar" role="progressbar" aria-label="Telefonate di oggi" aria-valuenow="'+x.n+'" aria-valuemin="0" aria-valuemax="'+q+'"><i style="width:'+Math.min(100,Math.round(x.n/q*100))+'%"></i></div><div class="sub">'+(x.n?plural(x.ris,"risposta","risposte")+' · '+plural(x.app,"appuntamento","appuntamenti")+'<br>':'')+(g.todo.length||g.folToday.length?'Ancora da fare oggi: '+[g.todo.length?plural(g.todo.length,"telefonata del piano","telefonate del piano"):"",g.folToday.length?plural(g.folToday.length,"follow-up","follow-up"):""].filter(Boolean).join(" e "):'Niente altro in programma per oggi')+'</div>'+(x.n?'<div><button class="btn sm" type="button" data-act="seedone" aria-expanded="'+S.showDone+'">'+(S.showDone?'Nascondi le telefonate fatte':'Vedi '+(x.n===1?'la telefonata fatta':'le '+x.n+' telefonate fatte'))+'</button></div>':'')+'</div>'+(x.n&&S.showDone?'<div class="sec" id="fatte"><div class="sech"><h2>Telefonate fatte oggi</h2><small>'+x.n+'</small></div>'+callsListHTML(t)+'</div>':'');
  }else{
    const x=callsByDay()[t];
    h+='<div class="hero"><div class="big">Oggi niente telefonate in piano</div><div class="sub">'+(x&&x.n?'Ne hai fatte comunque '+x.n+'. ':'')+'Il prossimo giorno di telefonate è '+fl(nextCallDay(t,false))+'.</div></div>';
  }
  if(g.late.length||g.lateF.length){
    const lr=c=>'<span class="dt late">'+(c.piano&&pending(c)&&c.piano<t?"prevista "+fs(c.piano):"follow-up "+fs(c.quando))+'</span>'+callBtn(c);
    h+='<div class="hero warn"><div class="big">'+(g.late.length+g.lateF.length)+' da controllare</div><div class="sub">Telefonate non segnate come fatte nei giorni scorsi'+(g.lateF.length?' e follow-up scaduti':'')+'. Aggiorna quelle già fatte o chiamale, poi premi Ripianifica: le altre passano ai prossimi giorni.</div><div><button class="btn pr" type="button" data-act="plan">Ripianifica</button></div></div>';
    h+=listHTML(g.lateF.concat(g.late),lr,"");
  }
  if(g.folToday.length)h+=sec("Follow-up di oggi",g.folToday.length,listHTML(g.folToday,c=>((c.log||[]).some(e=>e.d===t&&e.tipo==="Telefonata")?'<span class="st">già sentito oggi</span>':'<span class="dt">oggi</span>')+callBtn(c),""));
  if(g.planned&&(g.todo.length||g.done.length))h+=sec("Telefonate di oggi",g.todo.length+" da fare",listHTML(g.todo,c=>callBtn(c)+badge(c),'<b>Fatte tutte</b>Ottimo lavoro.'));
  h+=sec("Follow-up nei prossimi 14 giorni",g.next.length,listHTML(g.next,c=>'<span class="dt">'+fl(c.quando)+'</span>','Nessun follow-up con data nelle prossime due settimane.'));
  h+=sec("In corso, senza data",g.open.length+" · prima chi senti da più tempo",listHTML(g.open,c=>{const l=last(c);return '<span class="st">'+esc(c.stato)+(l&&l.d?" · "+days(l.d)+" gg fa":"")+'</span>'},'Nessun contatto in corso senza data.'));
  return h;
}
function viewPiano(){
  const t=today(),A=arr(),by={};
  A.forEach(c=>{if(pending(c)&&c.piano>=t)(by[c.piano]=by[c.piano]||{c:[],f:[]}).c.push(c);if(followDue(c)&&c.quando>=t)(by[c.quando]=by[c.quando]||{c:[],f:[]}).f.push(c)});
  const ds=Object.keys(by).sort(),nC=A.filter(c=>pending(c)&&c.piano>=t).length,late=A.filter(c=>pending(c)&&c.piano<t).length,pool=A.filter(inPool).length,ld=lastPlanDay(),noTel=A.filter(c=>!hasTel(c)&&!c.piano&&!c.quando&&!closed(c)&&(!c.stato||c.stato==="Da chiamare")&&(c.col==="1"||(isAg(c)&&!c.col))).length;
  let h='<div class="hero ac"><div class="big">'+nC+' telefonate in piano'+(ld?' fino a '+fl(ld):'')+'</div><div class="sub">'+S.cfg.quota+' al giorno · '+S.cfg.giorni.map(x=>WD[x]).join(" ")+(late?' · '+late+' non fatte dei giorni scorsi':'')+(pool?' · '+pool+' ancora da pianificare':'')+(noTel?' · '+noTel+' senza numero, fuori dal piano: completali per inserirli':'')+'</div><div class="btns" style="justify-content:flex-start"><button class="btn pr" type="button" data-act="plan">'+(A.some(c=>c.piano)?"Ripianifica":"Pianifica")+'</button><button class="btn" type="button" data-act="settings">Giorni e quantità</button></div></div>';
  if(!ds.length)return h+'<div class="list"><div class="empty"><b>Nessun giorno in piano</b>Premi Pianifica per distribuire le telefonate nei prossimi giorni.</div></div>';
  h+='<div class="days">'+ds.slice(0,120).map(d=>{const x=by[d];x.c.sort((a,b)=>(a.pianoN||0)-(b.pianoN||0));
    return '<details class="day"'+(d===t?" open":"")+'><summary><b>'+(d===t?"Oggi, ":"")+fl(d)+'</b><span>'+(x.c.length?x.c.length+" telefonate":"")+(x.c.length&&x.f.length?" + ":"")+(x.f.length?x.f.length+" follow-up":"")+'</span></summary>'+listHTML(x.f.concat(x.c),c=>(x.f.includes(c)?'<span class="dt">follow-up</span>':'')+badge(c),"")+'</details>'}).join("")+'</div>';
  return h;
}
function filtered(){
  let L=arr();
  if(S.col==="ag")L=L.filter(isAg);else if(S.col==="none")L=L.filter(c=>!c.col&&!isAg(c));else if(S.col!=="*")L=L.filter(c=>(c.col||"")===S.col);
  if(S.st!=="*")L=L.filter(c=>S.st==="none"?!c.stato:c.stato===S.st);
  if(S.cer!=="*")L=L.filter(c=>c.cerchia===S.cer);
  if(S.q){const k=S.q.toLowerCase().trim(),kd=k.replace(/\D/g,"");L=L.filter(c=>(c.nome+" "+c.azienda+" "+c.note+" "+c.prossimo+" "+c.email+" "+c.cerchia).toLowerCase().includes(k)||(kd.length>=4&&String(c.tel||"").replace(/\D/g,"").includes(kd)))}
  const by={ord:(a,b)=>(a.ord||0)-(b.ord||0),nome:(a,b)=>(a.nome||"").localeCompare(b.nome||"","it"),ultimo:(a,b)=>(((last(b)||{}).d||"")>((last(a)||{}).d||"")?1:-1)};
  return L.sort(by[S.sort]||by.ord);
}
function renderHdr(){
  const el=$("hdr");if(S.tab!=="contatti"||!S.all.size){el.innerHTML="";return}
  const all=arr(),A=all.filter(c=>!isAg(c)),n=k=>A.filter(c=>(c.col||"")===k).length,nag=all.length-A.length;
  const n1=n("1"),n3=n("3");
  const K=[["1","Chiamo io","k1"],["2","Non chiamo",""],["3","Li chiama Paolo","k3"],["4","Li chiama Silvio","k4"],["","Da decidere",""]];
  el.innerHTML='<div class="ctrs">'+K.map(k=>'<button class="ctr '+k[2]+'" type="button" data-col="'+(k[0]||"none")+'"><b>'+n(k[0])+'</b><span>'+(k[0]?k[0]+" · ":"")+k[1]+'</span></button>').join("")+(nag?'<button class="ctr" type="button" data-col="ag"><b>'+nag+'</b><span>Agenzie</span></button>':'')+'</div>'+
  '<div class="goal" style="margin-top:8px"><span>Colonne 1 e 3: <b>'+(n1+n3)+'</b> su 100</span><div class="bar" role="progressbar" aria-valuenow="'+(n1+n3)+'" aria-valuemin="0" aria-valuemax="100"><i style="width:'+Math.min(100,n1+n3)+'%"></i></div></div>';
}
function toolsContatti(){
  const cer=[...new Set(arr().map(c=>c.cerchia).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"it"));
  const C=[["*","Tutti"],["1","1 · Chiamo io"],["2","2 · Non chiamo"],["3","3 · Paolo"],["4","4 · Silvio"],["none","Da decidere"],["ag","Agenzie"]];
  return '<div class="tools"><input type="search" id="q" placeholder="Cerca nome, azienda, nota, numero" value="'+esc(S.q)+'" aria-label="Cerca"></div>'+
  '<div class="chips" style="margin-top:8px">'+C.map(x=>'<button class="chip" type="button" aria-pressed="'+(S.col===x[0])+'" data-fcol="'+x[0]+'">'+x[1]+'</button>').join("")+'</div>'+
  '<div class="tools" style="margin-top:8px"><select id="fst" aria-label="Stato"><option value="*">Ogni stato</option><option value="none"'+(S.st==="none"?" selected":"")+'>Senza stato</option>'+STATI.map(s=>'<option'+(S.st===s?" selected":"")+'>'+esc(s)+'</option>').join("")+'</select>'+
  '<select id="fcer" aria-label="Cerchia"><option value="*">Ogni cerchia</option>'+cer.map(s=>'<option'+(S.cer===s?" selected":"")+'>'+esc(s)+'</option>').join("")+'</select>'+
  '<select id="fsort" aria-label="Ordine"><option value="ord"'+(S.sort==="ord"?" selected":"")+'>Ordine della lista</option><option value="nome"'+(S.sort==="nome"?" selected":"")+'>Nome</option><option value="ultimo"'+(S.sort==="ultimo"?" selected":"")+'>Ultimo contatto</option></select>'+
  '<button class="btn sm" type="button" id="csv">Copia CSV</button></div>';
}
function viewContatti(){
  const L=filtered();
  const right=c=>(c.quando?'<span class="dt'+(c.quando<today()?" late":"")+'">'+fs(c.quando)+'</span>':c.piano&&pending(c)?'<span class="st">in piano '+fs(c.piano)+'</span>':(c.stato?'<span class="st">'+esc(c.stato)+'</span>':""))+badge(c);
  return '<div class="sech"><small>'+L.length+' contatti</small></div>'+listHTML(L.slice(0,S.shown),right,'<b>Nessun contatto</b>Cambia filtro o cerca altro.')+(L.length>S.shown?'<div class="more"><button class="btn sm" type="button" id="more">Mostra altri ('+(L.length-S.shown)+')</button></div>':'');
}
function queue(){return arr().filter(c=>!c.col&&!isAg(c)&&!S.skip.has(c.id)&&(S.scer==="*"||c.cerchia===S.scer)).sort((a,b)=>(a.ord||0)-(b.ord||0))}
function toolsSmista(){
  const cer=[...new Set(arr().filter(c=>!c.col&&!isAg(c)).map(c=>c.cerchia).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"it"));
  return '<div class="tools"><select id="scer" aria-label="Cerchia da smistare"><option value="*">Tutte le cerchie</option>'+cer.map(s=>'<option'+(S.scer===s?" selected":"")+'>'+esc(s)+'</option>').join("")+'</select>'+(S.skip.size?'<button class="btn sm" type="button" id="unskip">Riprendi i '+S.skip.size+' saltati</button>':'')+'</div>';
}
function viewSmista(){
  const Q=queue(),c=Q[0];
  if(!c)return '<div class="list"><div class="empty"><b>Niente da smistare qui</b>'+(S.skip.size?"Restano solo i nomi saltati.":"Ogni nome di questa cerchia ha la sua colonna.")+'</div></div>';
  const l=last(c);
  return '<div class="sech"><small>'+Q.length+' da decidere'+(S.scer!=="*"?" in "+esc(S.scer):"")+'</small></div><div class="card"><div class="big">'+esc(c.nome)+'</div>'+
  '<dl class="kv">'+[["Azienda",c.azienda],["Cerchia",c.cerchia],["Telefono",c.tel],["Email",c.email],["Note",c.note],["Ultimo",l?l.t:""]].filter(x=>x[1]).map(x=>'<dt>'+x[0]+'</dt><dd>'+esc(x[1])+'</dd>').join("")+'</dl>'+
  '<div class="f"><label for="smot">Motivo o nota (facoltativo)</label><input id="smot" type="text" autocomplete="off"></div>'+
  '<div class="pick">'+["1","2","3","4"].map(k=>'<button type="button" class="b'+k+'" data-pick="'+k+'"><b>'+k+'</b>'+COLS[k]+'</button>').join("")+'</div>'+
  '<div class="btns"><button class="btn sm" type="button" data-open="'+esc(c.id)+'">Apri scheda</button><button class="btn sm" type="button" id="skip">Salta</button></div></div>';
}
function viewAltro(){
  const sc=syncCfg()||{},cfg=S.cfg;
  return '<div class="box set" id="settings"><h2>Piano delle telefonate</h2>'+
   '<div class="row2"><label for="quota">Telefonate al giorno</label><input id="quota" type="number" min="1" max="200" value="'+esc(cfg.quota)+'"></div>'+
   '<div><div class="hint" style="margin-bottom:6px">Giorni in cui chiami</div><div class="wd">'+[1,2,3,4,5,6,0].map(d=>'<button class="chip" type="button" data-wd="'+d+'" aria-pressed="'+cfg.giorni.includes(d)+'">'+WD[d]+'</button>').join("")+'</div></div>'+
   '<div><div class="hint" style="margin-bottom:6px">Giorni esclusi (festivi, ferie, impegni)</div><div class="wd">'+cfg.esclusi.filter(d=>d>=today()).sort().map(d=>'<span class="dchip">'+fl(d)+'<button type="button" data-unex="'+d+'" aria-label="Togli '+fl(d)+'">×</button></span>').join("")+'</div>'+
   '<div class="row2" style="margin-top:8px"><input id="exd" type="date" style="width:auto"><button class="btn sm" type="button" id="exadd">Aggiungi giorno escluso</button></div></div>'+
   '<div class="hint">Dopo una modifica premi Ripianifica nella scheda Piano.</div></div>'+
  '<div class="box set"><h2>Sincronizzazione</h2><div class="hint">I dati stanno su questo dispositivo e, con la sincronizzazione attiva, nel repository GitHub privato: così telefono e computer vedono gli stessi contatti.</div>'+
   '<div class="f"><label for="srepo">Repository (utente/nome)</label><input id="srepo" type="text" value="'+esc(sc.repo||REPO_DEF)+'" autocomplete="off" autocapitalize="off"></div>'+
   '<div class="f"><label for="stok">Token GitHub (permesso Contents: Read and write su quel repository)</label><input id="stok" type="password" value="'+(sc.token?"••••••••":"")+'" autocomplete="off"></div>'+
   '<div class="st">'+esc(SY.msg||"")+(SY.last?" · ultima "+new Date(SY.last).toLocaleString("it-IT",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"")+'</div>'+
   '<div class="btns" style="justify-content:flex-start"><button class="btn pr" type="button" id="scon">'+(sc.token?"Salva e sincronizza":"Collega")+'</button>'+(sc.token?'<button class="btn" type="button" id="snow">Sincronizza ora</button><button class="btn dg" type="button" id="soff">Scollega</button>':'')+'</div></div>'+
  '<div class="box set"><h2>Dati</h2><div class="hint">'+S.all.size+' contatti su questo dispositivo.</div>'+
   '<div class="btns" style="justify-content:flex-start"><button class="btn" type="button" id="bexp">Scarica una copia (JSON)</button><label class="btn" style="display:inline-flex;align-items:center">Carica una copia<input id="bimp" type="file" accept=".json,application/json" hidden></label><button class="btn pr" type="button" id="paste">Ricevi dal CRM in Claude</button></div></div>'+
  '<div class="box set"><h2>Installare sul telefono</h2><div class="hint">iPhone: apri questa pagina in Safari, tocca Condividi e poi “Aggiungi alla schermata Home”. Android: in Chrome, menu ⋮ e “Installa app”. Si apre a tutto schermo e funziona anche senza rete.</div></div>';
}
function viewStat(){
  const t=today(),D=callsByDay(),q=S.cfg.quota,A=arr();
  const oggi=D[t]||{n:0,ris:0,app:0,es:{}};
  const ws=weekStart(t),sett=sumDays(D,ws,addDays(ws,6)),ms=t.slice(0,8)+"01",d0=parse(t),mese=sumDays(D,ms,iso(new Date(d0.getFullYear(),d0.getMonth()+1,0)));
  const p30=sumDays(D,addDays(t,-29),t),p28=sumDays(D,addDays(t,-28),addDays(t,-1));
  const tile=(lab,val,sub)=>'<div class="tile"><span class="tl">'+lab+'</span><b>'+val+'</b><span class="ts">'+sub+'</span></div>';
  let h='<div class="hero ac"><div class="big"><span class="num">'+oggi.n+'</span> '+(oggi.n===1?"telefonata":"telefonate")+' oggi</div>'+
   (isCallDay(t)?'<div class="bar" role="progressbar" aria-label="Telefonate di oggi" aria-valuenow="'+oggi.n+'" aria-valuemin="0" aria-valuemax="'+q+'"><i style="width:'+Math.min(100,Math.round(oggi.n/q*100))+'%"></i></div>':'')+
   '<div class="sub">'+(isCallDay(t)?'Obiettivo '+q+(oggi.n>=q?': raggiunto':': ne mancano '+(q-oggi.n)):'Oggi non è un giorno di telefonate')+(oggi.n?' · '+plural(oggi.ris,"risposta","risposte")+' · '+plural(oggi.app,"appuntamento","appuntamenti"):'')+'</div></div>';
  h+='<div class="tiles">'+
   tile("Questa settimana",sett.n,"obiettivo "+(sett.giorni*q)+" · "+plural(sett.app,"appuntamento","appuntamenti"))+
   tile("Questo mese",mese.n,"obiettivo "+(mese.giorni*q)+" · "+plural(mese.app,"appuntamento","appuntamenti"))+
   tile("Media al giorno",p28.giorni?(Math.round(p28.n/p28.giorni*10)/10).toLocaleString("it-IT"):"–","nei giorni di telefonate delle ultime 4 settimane, oggi escluso")+
   tile("Rispondono",pct(p30.ris,p30.n),p30.n?p30.ris+" su "+p30.n+" negli ultimi 30 giorni":"nessuna telefonata negli ultimi 30 giorni")+
   '</div>';
  // telefonate al giorno: gli ultimi 20 giorni di telefonate (più quelli in cui hai chiamato fuori piano)
  const first=Object.keys(D).sort()[0]||t; // prima telefonata registrata: niente colonne vuote prima
  const ds=[];for(let d=t,i=0;ds.length<20&&i<200&&d>=first;i++,d=addDays(d,-1))if(isCallDay(d)||D[d])ds.unshift(d);
  const max=Math.max(q,...ds.map(d=>(D[d]||{n:0}).n)),top=Math.ceil(max/10)*10;
  const rd=d=>{const x=D[d]||{n:0,ris:0,app:0};return fl(d)+": "+plural(x.n,"telefonata","telefonate")+(x.n?", "+plural(x.ris,"risposta","risposte")+", "+plural(x.app,"appuntamento","appuntamenti"):"")+(isCallDay(d)?" · obiettivo "+q:" · giorno fuori piano")};
  h+='<div class="sec"><div class="sech"><h2>Telefonate al giorno</h2><small>ultimi '+ds.length+' giorni di telefonate</small></div><div class="chart"><div class="plot"><span class="yl" style="bottom:100%">'+top+'</span><span class="yl" style="bottom:0">0</span><div class="ql" style="bottom:'+(q/top*100)+'%"><span>obiettivo '+q+'</span></div><div class="cols">'+
   ds.map(d=>{const n=(D[d]||{n:0}).n;return '<button type="button" class="cb'+(d===t?" now":"")+'" data-cd="'+d+'" aria-label="'+esc(rd(d))+'"><i style="height:'+(n/top*100)+'%"></i></button>'}).join("")+
   '</div></div><div class="xl">'+ds.map(d=>'<span'+(d===t?' class="now"':'')+'>'+(+d.slice(8))+'</span>').join("")+'</div><div class="ro" id="chro" aria-live="polite">'+esc(rd(ds[ds.length-1]||t))+'</div></div><div id="chlist" data-d="'+(ds[ds.length-1]||t)+'">'+callsListHTML(ds[ds.length-1]||t,"Nessuna telefonata registrata in questo giorno.")+'</div></div>';
  // settimane
  const W=[];for(let w=ws,i=0;i<8;i++,w=addDays(w,-7)){const r=sumDays(D,w,addDays(w,6));if(addDays(w,6)<first)break;W.push([w,r])}
  h+='<div class="sec"><div class="sech"><h2>Settimane</h2><small>dal lunedì</small></div><div class="list"><table class="tab2"><thead><tr><th>Settimana</th><th>Telefonate</th><th>Obiettivo</th><th>Risposte</th><th>Appunt.</th></tr></thead><tbody>'+
   W.map(([w,r])=>'<tr'+(w===ws?' class="now"':'')+'><td>'+(w===ws?"Questa":"dal "+fs(w))+'</td><td>'+r.n+'</td><td>'+(r.giorni*q)+'</td><td>'+r.ris+'</td><td>'+r.app+'</td></tr>').join("")+
   '</tbody></table></div></div>';
  // esiti nel periodo scelto
  const P={oggi:["Oggi",t,t],sett:["Settimana",ws,t],mese:["Mese",ms,t],tutto:["Tutto","0000",t]},pr=P[S.per]?S.per:"sett",E=sumDays(D,P[pr][1],P[pr][2]);
  const hbar=(lab,n,tot)=>'<div class="hb"><span class="hl">'+esc(lab)+'</span><span class="ht"><i style="width:'+(tot?n/tot*100:0)+'%"></i></span><b>'+n+'</b></div>';
  h+='<div class="sec"><div class="sech"><h2>Com\'è andata</h2><small>'+plural(E.n,"telefonata","telefonate")+'</small></div><div class="chips">'+Object.keys(P).map(k=>'<button class="chip" type="button" data-per="'+k+'" aria-pressed="'+(k===pr)+'">'+P[k][0]+'</button>').join("")+'</div>'+
   '<div class="box">'+(E.n?ESITI.map(([k,l])=>hbar(l,E.es[k]||0,E.n)).join(""):'<div class="st">Nessuna telefonata registrata in questo periodo.</div>')+'</div></div>';
  // la lista: avanzamento e stati
  const L=A.filter(c=>c.col==="1"||(isAg(c)&&!c.col)),chiamati=L.filter(c=>(c.log||[]).some(e=>e.tipo==="Telefonata")).length,ld=lastPlanDay();
  const st={};L.forEach(c=>{const k=c.stato||"Senza stato";st[k]=(st[k]||0)+1});
  h+='<div class="sec"><div class="sech"><h2>La tua lista</h2><small>colonna 1 e agenzie · '+L.length+' contatti</small></div><div class="box">'+
   '<div class="goal"><span>Chiamati almeno una volta: <b>'+chiamati+'</b> su '+L.length+' ('+pct(chiamati,L.length)+')</span></div><div class="bar"><i style="width:'+(L.length?chiamati/L.length*100:0)+'%"></i></div>'+
   (ld?'<div class="st" style="white-space:normal">Con il piano attuale finisci le telefonate '+fl(ld)+'.</div>':'')+
   ["Senza stato"].concat(STATI).filter(k=>st[k]).map(k=>hbar(k,st[k],L.length)).join("")+'</div></div>';
  return h;
}
function renderTools(){
  document.querySelectorAll(".tab").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.t===S.tab)));
  $("tools").innerHTML=!S.all.size?"":S.tab==="contatti"?toolsContatti():S.tab==="smista"?toolsSmista():"";
}
function renderView(){
  const v=$("view");
  if(!S.loaded){v.innerHTML='<div class="list"><div class="empty"><b>Carico i contatti…</b></div></div>';return}
  if(!S.all.size&&S.tab!=="altro"){v.innerHTML='<div class="hero ac"><div class="big">Nessun contatto su questo dispositivo</div><div class="sub">Collega la sincronizzazione GitHub per scaricare i contatti, oppure incolla quelli copiati dal CRM in Claude.</div><div><button class="btn pr" type="button" data-act="settings">Vai alle impostazioni</button></div></div>';return}
  v.innerHTML=S.tab==="contatti"?viewContatti():S.tab==="smista"?viewSmista():S.tab==="piano"?viewPiano():S.tab==="altro"?viewAltro():S.tab==="stat"?viewStat():viewOggi();
}
function renderData(){
  renderHdr();
  if(S.all.size){$("n-smista").textContent=" "+arr().filter(c=>!c.col&&!isAg(c)).length;const x=callsByDay()[today()];$("cntpill").querySelector("b").textContent=x?x.n:0;$("cntpill").querySelector("small").textContent=isCallDay(today())?"/"+S.cfg.quota:"";$("cntpill").hidden=false}
  const ae=document.activeElement;
  if(ae&&ae.closest&&ae.closest("#view")&&/INPUT|TEXTAREA|SELECT/.test(ae.tagName))return; // non interrompere chi scrive
  renderView();
}
function setTab(t){S.tab=t;S.shown=80;try{localStorage.setItem("crm.tab",t)}catch(e){}renderTools();renderHdr();renderView();window.scrollTo(0,0)}

/* ---------- scheda contatto ---------- */
function openSheet(id,isNew,tipo){S.open=id;S.edit=!!isNew;S.del=false;S.qtipo=tipo||"Telefonata";renderSheet()}
function closeSheet(){S.open=null;$("layer").innerHTML=""}
function fld(id,lab,v,type,w){return '<div class="f'+(w?" w":"")+'"><label for="'+id+'">'+lab+'</label>'+(type==="area"?'<textarea id="'+id+'">'+esc(v)+'</textarea>':'<input id="'+id+'" type="'+(type||"text")+'" value="'+esc(v)+'" autocomplete="off">')+'</div>'}
const QUICK=[["nr","Non risponde",""],["rc","Da richiamare",""],["in","Interessato","yes"],["ap","Appuntamento fissato","yes"],["ni","Non interessato","no"]];
const DRAFT=["l_t","l_d","p_t","p_d"];
const isDraft=id=>{const el=$(id);return !!el&&el.value!==el.defaultValue};
function renderSheet(saved){
  const c=S.all.get(S.open);if(!c){closeSheet();return}
  const sh=document.querySelector(".sh[data-id]"),keep={};
  if(sh&&sh.dataset.id===c.id)DRAFT.forEach(id=>{if(isDraft(id)&&!(saved||[]).includes(id))keep[id]=$(id).value});
  const tel=firstTel(c),mail=firstMail(c),t=today();
  const acts=(tel.dial?'<a href="tel:'+esc(tel.dial)+'" data-call="'+esc(c.id)+'">Chiama<small>'+esc(tel.raw)+'</small></a>':'')+(tel.wa.length>=11?'<a href="https://wa.me/'+esc(tel.wa)+'" target="_blank" rel="noopener">WhatsApp<small>apre la chat</small></a>':'')+(mail?'<a href="mailto:'+esc(mail)+'">Mail<small>'+esc(mail)+'</small></a>':'');
  const seg=[["1","1 · Io"],["2","2 · No"],["3","3 · Paolo"],["4","4 · Silvio"],["","Da decidere"]].map(k=>'<button type="button" class="k'+(k[0]||"0")+'" aria-pressed="'+((c.col||"")===k[0])+'" data-scol="'+k[0]+'">'+k[1]+'</button>').join("");
  const log=(c.log||[]).map((e,i)=>'<div class="ev'+(e.tipo===PP?" pp":e.tipo===PF?" pf":"")+'"><span class="d">'+(e.d?fs(e.d):"–")+'</span><span class="t">'+(isPasso(e)?'<button type="button" class="ckb" data-ck="'+i+'" aria-pressed="'+(e.tipo===PF)+'" aria-label="Passo fatto"><i class="ck">'+(e.tipo===PF?"✓":"")+'</i></button>':'')+esc(e.t)+(e.tipo&&e.tipo!=="Nota"&&e.tipo!==PF?' <small>· '+esc(e.tipo)+'</small>':'')+'</span><button type="button" data-dlog="'+i+'" aria-label="Togli questa riga">×</button></div>').join("");
  const plan=c.piano&&!closed(c)?'<div class="st">'+(fatta(c)?"Telefonata in piano il "+fs(c.piano)+": fatta":"In piano per "+fl(c.piano))+'</div>':'';
  const dati=S.edit?'<div class="box"><h2>Dati</h2><div class="g2">'+fld("e_nome","Nome",c.nome,"text",true)+fld("e_az","Azienda / ruolo",c.azienda)+fld("e_cer","Cerchia",c.cerchia)+fld("e_tel","Telefono",c.tel,"tel")+fld("e_mail","Email",c.email,"email")+fld("e_mot","Motivo (colonna 2) / nota breve",c.motivo,"text",true)+fld("e_note","Note",c.note,"area",true)+'</div><div class="btns"><button class="btn" type="button" id="ecanc">Annulla</button><button class="btn pr" type="button" id="esave">Salva dati</button></div></div>'
   :'<div class="box"><div class="sech"><h2>Dati</h2><button class="btn sm" type="button" id="eopen">Modifica</button></div><dl class="kv">'+[["Telefono",c.tel],["Email",c.email],["Cerchia",c.cerchia],["Motivo",c.motivo],["Note",c.note]].filter(x=>x[1]).map(x=>'<dt>'+x[0]+'</dt><dd>'+esc(x[1])+'</dd>').join("")+'</dl></div>';
  $("layer").innerHTML='<div class="ov" id="ov"><div class="sh" data-id="'+esc(c.id)+'" role="dialog" aria-modal="true" aria-label="'+esc(c.nome)+'">'+
  '<div class="shh"><div><div class="big">'+esc(c.nome||"Nuovo contatto")+'</div><div class="sub">'+esc([c.azienda,c.cerchia].filter(Boolean).join(" · "))+'</div>'+plan+'</div><button class="x" type="button" id="close" aria-label="Chiudi">×</button></div>'+
  (acts?'<div class="acts">'+acts+'</div>':'')+
  '<div class="box"><h2>Com\'è andata</h2><div class="quick">'+QUICK.map(q=>'<button type="button" class="'+q[2]+'" data-quick="'+q[0]+'">'+q[1]+'</button>').join("")+'</div>'+
  '<div class="chips" id="tipi">'+TIPI.map(x=>'<button class="chip" type="button" aria-pressed="'+(x===S.qtipo)+'" data-tipo="'+x+'">'+x+'</button>').join("")+'</div>'+
  '<div class="g2">'+fld("l_t","Dettagli (facoltativo per gli esiti rapidi)","","area",true)+'<div class="f"><label for="l_d">Data</label><input id="l_d" type="date" value="'+t+'"></div>'+
  '<div class="f"><label for="l_st">Stato dopo il contatto</label><select id="l_st" style="width:100%"><option value="">Lascia «'+esc(c.stato||"nessuno")+'»</option>'+STATI.map(s=>'<option>'+esc(s)+'</option>').join("")+'</select></div></div>'+
  '<div class="btns"><button class="btn pr" type="button" id="lsave">Registra</button></div></div>'+
  '<div class="box"><h2>Prossimo passo (follow-up)</h2><div class="g2">'+fld("p_t","Cosa fare",c.prossimo,"area",true)+'<div class="f"><label for="p_d">Quando</label><input id="p_d" type="date" value="'+esc(c.quando||"")+'"></div>'+
  '<div class="f"><label for="p_st">Stato</label><select id="p_st" style="width:100%"><option value="">Nessuno</option>'+STATI.map(s=>'<option'+(c.stato===s?" selected":"")+'>'+esc(s)+'</option>').join("")+'</select></div></div>'+
  '<div class="btns">'+(c.prossimo||c.quando?'<button class="btn" type="button" id="pdone">Fatto, archivia</button>':'')+'<button class="btn pr" type="button" id="psave">Salva</button></div></div>'+
  '<div class="box"><h2>Colonna</h2><div class="seg">'+seg+'</div></div>'+
  '<div class="box"><h2>Storico</h2>'+(log?'<div class="log">'+log+'</div>':'<div class="st">Nessun contatto registrato.</div>')+'</div>'+
  dati+
  '<div class="btns"><button class="btn dg" type="button" id="del">'+(S.del?"Conferma: elimina "+esc(c.nome):"Elimina contatto")+'</button></div>'+
  '</div></div>';
  Object.keys(keep).forEach(id=>{$(id).value=keep[id]});
}
function val(id){const el=$(id);return el?el.value.trim():""}
function addLog(c,e){return [e].concat(c.log||[]).sort((a,b)=>(b.d||"")>(a.d||"")?1:(b.d||"")<(a.d||"")?-1:0)}
/* ---------- prossimo passo nello storico ---------- */
const passo=s=>String(s||"").replace(/^(Richiamare \(non rispondeva\) · )+/,"").trim();
const passoAuto=s=>/^(Richiamare( \(non rispondeva\))?)?$/.test(s);
const passoRiga=e=>e.t.replace(/ \(per il \d\d\/\d\d\)$/,"");
const passoTesto=(x,q)=>x+(q?" (per il "+fs(q)+")":"");
const passoIdx=(log,x)=>log.findIndex(e=>e.tipo===PP&&passoRiga(e)===x);
function logPasso(log,x,quando){ // stesso testo: aggiorna la data; testo ritoccato in giornata: corregge la riga; altrimenti riga nuova
  let i=passoIdx(log,x);
  if(i<0)i=log.findIndex(e=>{if(e.tipo!==PP||e.d!==today())return false;const r=passoRiga(e);return x.includes(r)||r.includes(x)});
  const t=passoTesto(x,quando);
  if(i<0)return addLog({log},{d:today(),tipo:PP,t});
  const n=log.slice();n[i]={d:n[i].d,tipo:PP,t};return n;
}
function keepPasso(c){const log=c.log||[],x=passo(c.prossimo);return passoAuto(x)||passoIdx(log,x)>=0?log:logPasso(log,x,c.quando)}
function savePasso(c){
  const testo=val("p_t"),quando=val("p_d"),x=passo(testo),old=passo(c.prossimo);
  let log=old&&x.includes(old)?c.log||[]:keepPasso(c);
  if(x)log=logPasso(log,x,quando);
  upd(c.id,{prossimo:testo,quando,stato:val("p_st"),log});renderSheet(["p_t","p_d"]);toast(x?"Salvato, anche nello storico":"Salvato");
}
function archiviaPasso(c){
  const scritto=val("p_t"),usa=!c.prossimo||scritto.includes(c.prossimo)?scritto:c.prossimo,x=passo(usa);
  let log=c.log||[];
  if(x){
    let i=passoIdx(log,x);if(i<0)i=passoIdx(log,passo(c.prossimo));
    const t=passoTesto(x,c.quando)+" · fatto il "+fs(today());
    if(i<0)log=addLog({log},{d:today(),tipo:PF,t});else{log=log.slice();log[i]={d:log[i].d,tipo:PF,t}}
  }
  upd(c.id,{prossimo:"",quando:"",log});renderSheet(["p_t","p_d"]);
  if(scritto&&scritto!==usa){$("p_t").value=scritto;toast("Archiviato. Ora salva il nuovo passo")}else toast(x?"Archiviato nello storico":"Follow-up chiuso");
}
function spuntaPasso(c,i){ // casella nello storico; se è il passo attuale lo chiude anche nella scheda
  const log=(c.log||[]).slice(),e=log[i];if(!e||!isPasso(e))return;
  const p={log};
  if(e.tipo===PP){
    if(passoRiga(e)===passo(c.prossimo)){p.prossimo="";p.quando=""}
    log[i]={d:e.d,tipo:PF,t:e.t+" · fatto il "+fs(today())};
  }else log[i]={d:e.d,tipo:PP,t:e.t.replace(/ · fatto il \d\d\/\d\d$/,"")};
  upd(c.id,p);renderSheet();toast(e.tipo===PP?"Segnato come fatto":"Rimesso da fare nello storico");
}
function quick(c,k){
  const t=today(),d=val("l_d")||t,extra=val("l_t"),tipo=(document.querySelector('#tipi [aria-pressed=true]')||{}).dataset.tipo||"Telefonata";
  const q=QUICK.find(x=>x[0]===k);const txt=q[1]+(extra?" – "+extra:"");
  const p={log:addLog({log:k==="rc"||k==="ni"?keepPasso(c):c.log},{d,tipo,t:txt})};
  const nx=nextCallDay(t,false);
  if(k==="nr"){p.stato=c.stato&&c.stato!=="Da chiamare"?c.stato:"Da chiamare";const x=passo(c.prossimo);p.prossimo="Richiamare (non rispondeva)"+(passoAuto(x)?"":" · "+x);p.quando=nx}
  else if(k==="rc"){p.stato=INCORSO.includes(c.stato)?c.stato:"Chiamato";p.prossimo=extra||"Richiamare";p.quando=c.quando&&c.quando>t?c.quando:nx}
  else if(k==="in"){p.stato=INCORSO.includes(c.stato)?c.stato:"Chiamato"}
  else if(k==="ap"){p.stato="Appuntamento fissato"}
  else if(k==="ni"){p.stato="Non interessato";p.quando="";p.prossimo="";if(!c.motivo)p.motivo="Non interessato"+(extra?": "+extra:"")}
  upd(c.id,p);
  if(k==="ap"||k==="rc"){renderSheet(["l_t","l_d"]);const el=$("p_d");if(el){el.focus();el.scrollIntoView({block:"center"})}toast(k==="ap"?"Segna data e luogo nel prossimo passo":"Richiamo il "+fs(p.quando)+": cambia la data se serve");return}
  if(isDraft("p_t")&&val("p_t")){renderSheet(["l_t","l_d"]);$("p_t").scrollIntoView({block:"center"});toast("Registrato. Ora salva il prossimo passo");return}
  if(k==="nr")toast("Non risponde: lo richiami "+fl(nx));else toast("Registrato");
  closeSheet();
}
function sheetClick(e){
  if(!S.open)return;
  const c=S.all.get(S.open);if(!c)return;
  if(e.target.closest("a[data-call]")){S.lastCall={id:c.id,t:Date.now()};return}
  const b=e.target.closest("button");
  if(e.target.id==="ov"){closeSheet();return}
  if(!b)return;
  if(b.id==="close"){closeSheet();return}
  if(b.dataset.quick){quick(c,b.dataset.quick);return}
  if(b.dataset.scol!==undefined){upd(c.id,{col:b.dataset.scol});renderSheet();toast(b.dataset.scol?"Colonna "+b.dataset.scol:"Da decidere");return}
  if(b.dataset.tipo){document.querySelectorAll("#tipi .chip").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));return}
  if(b.id==="lsave"){
    const t=val("l_t"),d=val("l_d")||today(),st=val("l_st"),tipo=(document.querySelector('#tipi [aria-pressed=true]')||{}).dataset.tipo||"Nota";
    if(!t){toast("Scrivi com'è andata, o usa un esito rapido");return}
    const p={log:addLog(c,{d,tipo,t})};
    if(st)p.stato=st;else if((tipo==="Telefonata"||tipo==="Incontro")&&(!c.stato||c.stato==="Da chiamare"))p.stato=tipo==="Incontro"?"Incontrato":"Chiamato";
    upd(c.id,p);renderSheet(["l_t","l_d"]);toast("Registrato");return}
  if(b.dataset.ck!==undefined){spuntaPasso(c,+b.dataset.ck);return}
  if(b.dataset.dlog!==undefined){const log=(c.log||[]).slice();log.splice(+b.dataset.dlog,1);upd(c.id,{log});renderSheet();return}
  if(b.id==="psave"){savePasso(c);return}
  if(b.id==="pdone"){archiviaPasso(c);return}
  if(b.id==="eopen"){S.edit=true;renderSheet();return}
  if(b.id==="ecanc"){S.edit=false;renderSheet();return}
  if(b.id==="esave"){upd(c.id,{nome:val("e_nome")||c.nome,azienda:val("e_az"),cerchia:val("e_cer"),tel:val("e_tel"),email:val("e_mail"),motivo:val("e_mot"),note:val("e_note")});S.edit=false;renderSheet();toast("Dati salvati");return}
  if(b.id==="del"){if(!S.del){S.del=true;renderSheet();return}closeSheet();removeC(c.id);toast("Contatto eliminato");return}
}

/* ---------- importazioni ---------- */
const KEYS=["nome","col","motivo","stato","prossimo","quando","note","azienda","cerchia","tel","email","canale","piano"];
function clean(c){const o={id:String(c.id),ord:+c.ord||0,pianoN:+c.pianoN||0,agg:typeof c.agg==="string"?c.agg:""};KEYS.forEach(k=>{o[k]=String(c[k]==null?"":c[k])});o.log=Array.isArray(c.log)?c.log.filter(x=>x&&x.t).map(x=>({d:String(x.d||""),tipo:String(x.tipo||"Nota"),t:String(x.t)})):[];return o}
async function importData(data){
  const list=Array.isArray(data)?data:data&&Array.isArray(data.contatti)?data.contatti:null;
  if(!list)throw new Error("Formato non riconosciuto");
  const t=now(),put=[];let add=0,upn=0;
  list.filter(c=>c&&typeof c.id==="string"&&/^[A-Za-z0-9_\-.~:@+]{1,120}$/.test(c.id)&&c.nome).forEach(c=>{
    const n=clean(c),o=S.all.get(n.id);
    if(!o){if(!n.agg)n.agg=t;put.push(n);add++}
    else if(n.agg&&n.agg>(o.agg||"")){put.push(n);upn++}
  });
  if(data&&data.cfg&&(data.cfg.agg||"")>(S.cfg.agg||"")){S.cfg=Object.assign({},DEFCFG,data.cfg);await IDB.set("cfg",S.cfg)}
  put.forEach(c=>S.all.set(c.id,c));await IDB.write(put);if(put.length)dirty();renderTools();renderData();
  return {add,upn};
}
async function openPaste(){
  try{const t=navigator.clipboard&&navigator.clipboard.readText?await navigator.clipboard.readText():"";if(t&&/^\s*[\[{]/.test(t)){const r=await importData(JSON.parse(t));toast(r.add||r.upn?"Dal CRM in Claude: "+r.add+" nuovi, "+r.upn+" aggiornati":"Nessuna novità dal CRM in Claude");return}}catch(e){}
  $("layer").innerHTML='<div class="ov" id="pov"><div class="sh" role="dialog" aria-modal="true" aria-label="Incolla contatti"><div class="shh"><div><div class="big">Incolla contatti</div><div class="sub">Nel CRM in Claude premi “Sincronizza con l’app”, poi incolla qui. Aggiunge i contatti nuovi e aggiorna quelli cambiati là più di recente che qui.</div></div><button class="x" type="button" id="pclose" aria-label="Chiudi">×</button></div><textarea id="ptxt" style="min-height:180px" aria-label="Testo da importare"></textarea><div id="pinfo" class="st"></div><div class="btns"><button class="btn pr" type="button" id="pgo">Importa</button></div></div></div>';
  $("pclose").onclick=e=>{e.stopPropagation();$("layer").innerHTML=""};
  $("pgo").onclick=async e=>{e.stopPropagation();const info=$("pinfo");
    try{const r=await importData(JSON.parse($("ptxt").value));info.textContent="Fatto: "+r.add+" contatti aggiunti"+(r.upn?", "+r.upn+" aggiornati":"")+".";toast("Importati "+r.add+" contatti")}
    catch(x){info.textContent="Il testo non è nel formato giusto: ricopialo dal CRM in Claude."}};
}
function snapshot(){return {versione:1,cfg:S.cfg,eliminati:S.tomb,contatti:arr().sort((a,b)=>(a.ord||0)-(b.ord||0)||(a.id<b.id?-1:1))}}

/* ---------- sincronizzazione GitHub ---------- */
const SY={st:"off",msg:"",last:localStorage.getItem("sync.last")||"",running:null,again:false,timer:null};
function syncCfg(){try{const c=JSON.parse(localStorage.getItem("sync.cfg")||"null");return c&&c.token&&c.repo?Object.assign({api:"https://api.github.com",file:FILE},c):null}catch(e){return null}}
function setSy(st,msg){SY.st=st;SY.msg=msg;const p=$("syncpill");if(p){p.className="sync "+({ok:"ok",wait:"wait",err:"err",run:"run"}[st]||"");p.querySelector("span").textContent={ok:"Sincronizzato",wait:"Da caricare",err:"Errore sync",run:"Sincronizzo…",off:"Solo locale"}[st]||msg}if(S.tab==="altro"&&!S.open){const ae=document.activeElement;if(!(ae&&/INPUT|TEXTAREA/.test(ae.tagName)))renderView()}}
function dirty(){localStorage.setItem("sync.dirty","1");if(!syncCfg())return;if(SY.st!=="run")setSy("wait","Modifiche da caricare");clearTimeout(SY.timer);SY.timer=setTimeout(()=>sync(),2000)}
class SyncErr extends Error{constructor(m,t){super(m);this.tipo=t}}
const b64e=s=>{const b=new TextEncoder().encode(s);let o="";for(let i=0;i<b.length;i+=0x8000)o+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));return btoa(o)};
const b64d=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,"")),c=>c.charCodeAt(0)));
async function gh(cfg,path,init){
  init=init||{};
  try{return await fetch(cfg.api+"/repos/"+cfg.repo+path,{method:init.method||"GET",body:init.body,cache:"no-store",headers:Object.assign({Authorization:"Bearer "+cfg.token,Accept:init.raw?"application/vnd.github.raw+json":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},init.body?{"Content-Type":"application/json"}:{})})}
  catch(e){throw new SyncErr("Nessuna connessione","rete")}
}
async function httpErr(r){
  if(r.status===401)return new SyncErr("Token non valido o scaduto","auth");
  if(r.status===403)return new SyncErr("Il token non ha il permesso di scrittura sul repository","auth");
  if(r.status===409||r.status===412)return new SyncErr("Conflitto","conflitto");
  if(r.status===422){const t=await r.text().catch(()=>"");return /sha/i.test(t)?new SyncErr("Conflitto","conflitto"):new SyncErr("GitHub: "+t.slice(0,120),"altro")}
  return new SyncErr("GitHub ha risposto "+r.status,"altro");
}
async function download(cfg){
  const p="/contents/"+encodeURIComponent(cfg.file);
  const r=await gh(cfg,p);
  if(r.status===404){const rr=await gh(cfg,"");if(!rr.ok)throw new SyncErr("Repository "+cfg.repo+" non trovato, o il token non ha accesso","auth");return {d:null,sha:null}}
  if(!r.ok)throw await httpErr(r);
  const j=await r.json();let txt=j.content?b64d(j.content):"";
  if(!txt&&j.size>0){const raw=await gh(cfg,p,{raw:true});if(!raw.ok)throw await httpErr(raw);txt=await raw.text()}
  const d=txt?JSON.parse(txt):null;
  return {d:d?{cfg:d.cfg||null,eliminati:d.eliminati||{},contatti:(d.contatti||[]).map(clean)}:null,sha:j.sha};
}
function serialize(d){return '{"versione":1,"aggiornatoIl":'+JSON.stringify(now())+',\n"cfg":'+JSON.stringify(d.cfg)+',\n"eliminati":'+JSON.stringify(d.eliminati)+',\n"contatti":[\n'+d.contatti.map(c=>JSON.stringify(c)).join(",\n")+'\n]}\n'}
function fp(d){return JSON.stringify([d.cfg,Object.keys(d.eliminati).sort().map(k=>[k,d.eliminati[k]]),d.contatti.slice().sort((a,b)=>a.id<b.id?-1:1)])}
function merge(L,R){
  if(!R)return L;
  const m=new Map();R.contatti.forEach(c=>m.set(c.id,c));
  L.contatti.forEach(c=>{const r=m.get(c.id);if(!r||(c.agg||"")>(r.agg||""))m.set(c.id,c)});
  const el=Object.assign({},R.eliminati);Object.entries(L.eliminati).forEach(([k,v])=>{if(!el[k]||v>el[k])el[k]=v});
  Object.entries(el).forEach(([id,t])=>{const c=m.get(id);if(c){if((c.agg||"")<=t)m.delete(id);else delete el[id]}});
  const cfg=!R.cfg?L.cfg:!L.cfg?R.cfg:((L.cfg.agg||"")>=(R.cfg.agg||"")?L.cfg:R.cfg);
  return {cfg:Object.assign({},DEFCFG,cfg),eliminati:el,contatti:[...m.values()].sort((a,b)=>(a.ord||0)-(b.ord||0)||(a.id<b.id?-1:1))};
}
async function applyLocal(M){
  const put=[],del=[],ids=new Set();
  M.contatti.forEach(c=>{ids.add(c.id);const o=S.all.get(c.id);if(!o||JSON.stringify(clean(o))!==JSON.stringify(c))put.push(c)});
  S.all.forEach((c,id)=>{if(!ids.has(id))del.push(id)});
  put.forEach(c=>S.all.set(c.id,c));del.forEach(id=>S.all.delete(id));
  S.tomb=M.eliminati;S.cfg=M.cfg;
  await IDB.write(put,del);await IDB.set("tomb",S.tomb);await IDB.set("cfg",S.cfg);
  if(put.length||del.length){renderTools();renderData();if(S.open&&!S.edit&&!document.querySelector(".sh :focus"))renderSheet()}
}
function sync(){
  if(SY.running){SY.again=true;return SY.running}
  SY.running=run().finally(()=>{SY.running=null;if(SY.again){SY.again=false;sync()}});
  return SY.running;
}
async function run(){
  const cfg=syncCfg();
  if(!cfg){setSy("off","Sincronizzazione non attiva");return}
  if(!navigator.onLine){setSy("wait","Offline: carico appena torna la rete");return}
  setSy("run","Sincronizzazione…");
  try{
    for(let k=0;;k++){
      const {d:R,sha}=await download(cfg);
      const L=Object.assign({},snapshot(),{contatti:arr().map(clean)});
      const M=merge(L,R);
      await applyLocal(M);
      if(!R||fp(M)!==fp(R)){
        const r=await gh(cfg,"/contents/"+encodeURIComponent(cfg.file),{method:"PUT",body:JSON.stringify({message:"Sync "+now().slice(0,16).replace("T"," ")+" · "+M.contatti.length+" contatti",content:b64e(serialize(M)),...(sha?{sha}:{})})});
        if(!r.ok){const e=await httpErr(r);if(e.tipo==="conflitto"&&k<4)continue;throw e}
      }
      localStorage.setItem("sync.dirty","0");SY.last=now();localStorage.setItem("sync.last",SY.last);
      setSy("ok",M.contatti.length+" contatti sincronizzati");return;
    }
  }catch(e){
    if(e instanceof SyncErr&&e.tipo==="rete")setSy("wait","Offline: carico appena torna la rete");
    else setSy("err",(e&&e.message)||"Errore");
  }
}

/* ---------- eventi ---------- */
$("tabs").addEventListener("click",e=>{const b=e.target.closest(".tab");if(b)setTab(b.dataset.t)});
$("syncpill").addEventListener("click",()=>{if(syncCfg())sync();setTab("altro")});
$("hdr").addEventListener("click",e=>{const b=e.target.closest("[data-col]");if(!b)return;S.col=b.dataset.col;S.st="*";S.q="";setTab("contatti")});
$("newc").addEventListener("click",()=>{
  if(!S.loaded)return;
  const id="n"+Date.now().toString(36);const mx=Math.max(0,...arr().map(c=>c.ord||0));
  create({id,nome:"Nuovo contatto",col:"",motivo:"",stato:"",prossimo:"",quando:"",note:"",azienda:"",cerchia:"",tel:"",email:"",canale:"",piano:"",pianoN:0,log:[],ord:mx+1});openSheet(id,true);
});
$("tools").addEventListener("input",e=>{if(e.target.id==="q"){S.q=e.target.value;S.shown=80;renderView()}});
$("tools").addEventListener("change",e=>{const id=e.target.id;
  if(id==="fst")S.st=e.target.value;else if(id==="fcer")S.cer=e.target.value;else if(id==="fsort")S.sort=e.target.value;else if(id==="scer")S.scer=e.target.value;else return;S.shown=80;renderView()});
$("tools").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.dataset.fcol){S.col=b.dataset.fcol;S.shown=80;renderTools();renderView()}
  else if(b.id==="unskip"){S.skip.clear();renderTools();renderView()}
  else if(b.id==="csv"){const L=filtered(),q=v=>'"'+String(v==null?"":v).replace(/"/g,'""')+'"';
    const txt=[["Nome","Colonna","Stato","Prossimo passo","Quando","In piano","Ultimo contatto","Note","Azienda","Cerchia","Telefono","Email"].map(q).join(";")].concat(L.map(c=>{const l=last(c);return [c.nome,c.col?c.col+" · "+COLS[c.col]:"",c.stato,c.prossimo,c.quando,c.piano,l?(l.d?fs(l.d)+" ":"")+l.t:"",c.note,c.azienda,c.cerchia,c.tel,c.email].map(q).join(";")})).join("\n");
    navigator.clipboard.writeText(txt).then(()=>toast(L.length+" contatti copiati: incollali in Excel")).catch(()=>toast("Copia non riuscita"))}});
$("view").addEventListener("click",e=>{
  const a=e.target.closest("a[data-call]");if(a){S.lastCall={id:a.dataset.call,t:Date.now()};return}
  const b=e.target.closest("button");
  if(b){
    const act=b.dataset.act;
    if(act==="plan"){ripianifica();return}
    if(act==="seedone"){S.showDone=!S.showDone;renderView();return}
    if(act==="settings"){setTab("altro");return}
    if(act==="stat"){setTab("stat");return}
    if(b.dataset.per){S.per=b.dataset.per;renderView();return}
    if(b.dataset.cd){chartRead(b.dataset.cd);return}
    if(b.id==="more"){S.shown+=80;renderView();return}
    if(b.dataset.open){openSheet(b.dataset.open);return}
    if(b.dataset.pick){const c=queue()[0];if(!c)return;const m=val("smot");const p={col:b.dataset.pick};if(m)p[b.dataset.pick==="2"?"motivo":"note"]=b.dataset.pick==="2"?m:[c.note,m].filter(Boolean).join(" · ");upd(c.id,p);toast(c.nome+" → "+b.dataset.pick);return}
    if(b.id==="skip"){const c=queue()[0];if(c){S.skip.add(c.id);renderTools();renderView()}return}
    if(b.dataset.wd!==undefined){const d=+b.dataset.wd,g=S.cfg.giorni.includes(d)?S.cfg.giorni.filter(x=>x!==d):S.cfg.giorni.concat(d).sort();setCfg({giorni:g});return}
    if(b.dataset.unex){setCfg({esclusi:S.cfg.esclusi.filter(x=>x!==b.dataset.unex)});return}
    if(b.id==="exadd"){const d=val("exd");if(!d){toast("Scegli una data");return}if(!S.cfg.esclusi.includes(d))setCfg({esclusi:S.cfg.esclusi.concat(d).sort()});return}
    if(b.id==="scon"){const repo=val("srepo"),tk=val("stok"),old=syncCfg();const token=tk&&!/^•+$/.test(tk)?tk:old&&old.token;if(!repo||!token){toast("Servono repository e token");return}
      localStorage.setItem("sync.cfg",JSON.stringify({repo,token}));sync().then(()=>renderView());return}
    if(b.id==="snow"){sync();return}
    if(b.id==="soff"){localStorage.removeItem("sync.cfg");setSy("off","Sincronizzazione non attiva");renderView();toast("Scollegato: i dati restano su questo dispositivo");return}
    if(b.id==="paste"){openPaste();return}
    if(b.id==="bexp"){const blob=new Blob([serialize(snapshot())],{type:"application/json"});const u=URL.createObjectURL(blob);const l=document.createElement("a");l.href=u;l.download="crm-mutua-"+today()+".json";document.body.appendChild(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);return}
  }
  const r=e.target.closest(".row");if(r)openSheet(r.dataset.id);
});
$("view").addEventListener("change",async e=>{
  if(e.target.id==="quota"){const n=Math.max(1,Math.min(200,Math.round(+e.target.value||30)));setCfg({quota:n});toast(n+" telefonate al giorno")}
  if(e.target.id==="bimp"&&e.target.files[0]){try{const r=await importData(JSON.parse(await e.target.files[0].text()));toast("Copia caricata: "+r.add+" aggiunti, "+r.upn+" aggiornati")}catch(x){toast("File non valido")}}
});
function chartRead(d){const el=$("chro"),b=document.querySelector('.cb[data-cd="'+d+'"]');if(!el||!b)return;el.textContent=b.getAttribute("aria-label");const li=$("chlist");if(li&&li.dataset.d!==d){li.dataset.d=d;li.innerHTML=callsListHTML(d,"Nessuna telefonata registrata in questo giorno.")}document.querySelectorAll(".cb.sel").forEach(x=>x.classList.remove("sel"));b.classList.add("sel")}
$("view").addEventListener("pointerover",e=>{const b=e.target.closest(".cb");if(b)chartRead(b.dataset.cd)});
$("view").addEventListener("focusin",e=>{const b=e.target.closest(".cb");if(b)chartRead(b.dataset.cd)});
$("cntpill").addEventListener("click",()=>setTab("stat"));
$("view").addEventListener("keydown",e=>{if(e.key==="Enter"){const r=e.target.closest(".row");if(r)openSheet(r.dataset.id)}});
$("layer").addEventListener("click",sheetClick);
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&S.open)closeSheet()});
// tornando dall'app Telefono si apre la scheda di chi hai appena chiamato, pronta per l'esito
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState!=="visible")return;
  if(syncCfg())sync();
  const lc=S.lastCall;
  if(lc&&Date.now()-lc.t<3*3600e3&&Date.now()-lc.t>3000){S.lastCall=null;if(S.open!==lc.id)openSheet(lc.id,false,"Telefonata");const el=document.querySelector(".quick");if(el)el.scrollIntoView({block:"center"})}
});
window.addEventListener("online",()=>sync());
setInterval(()=>{if(document.visibilityState==="visible"&&syncCfg())sync()},120000);
// a mezzanotte la vista "Oggi" deve cambiare giorno
let lastDay=today();setInterval(()=>{if(today()!==lastDay){lastDay=today();renderData()}},60000);

/* ---------- avvio ---------- */
(async()=>{
  try{
    await IDB.open();
    if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
    const [list,cfg,tomb]=await Promise.all([IDB.all(),IDB.get("cfg"),IDB.get("tomb")]);
    list.forEach(c=>S.all.set(c.id,c));if(cfg)S.cfg=Object.assign({},DEFCFG,cfg);if(tomb)S.tomb=tomb;
  }catch(e){toast("Archivio del dispositivo non disponibile: "+((e&&e.message)||""))}
  S.loaded=true;renderTools();renderData();
  if(syncCfg()){setSy(localStorage.getItem("sync.dirty")==="1"?"wait":"ok","");sync()}else setSy("off","Sincronizzazione non attiva");
})();
if("serviceWorker" in navigator&&location.protocol==="https:")navigator.serviceWorker.register("sw.js").catch(()=>{});
window.CRM={S,ripianifica,merge,agenda,importData,sync};
})();
