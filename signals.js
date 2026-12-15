// Společná logika signálů (svíčkové formace + RSI, EMA, MACD).
// Používá ji aplikace v prohlížeči (window.KS) i hlídač na serveru (require).
(function(root){
const ema=(a,k)=>{const m=2/(k+1);let e=a[0];return a.map(v=>e=v*m+e*(1-m))};
function rsiOf(cl,k=14){
  if(cl.length<=k)return null;let g=0,l=0;
  for(let i=1;i<=k;i++){const d=cl[i]-cl[i-1];g+=Math.max(d,0);l+=Math.max(-d,0)}g/=k;l/=k;
  for(let i=k+1;i<cl.length;i++){const d=cl[i]-cl[i-1];g=(g*(k-1)+Math.max(d,0))/k;l=(l*(k-1)+Math.max(-d,0))/k}
  return l===0?100:100-100/(1+g/l);
}
function detect(cs,em){
  return cs.map((x,i)=>{
    const out=[],b=Math.abs(x.c-x.o),r=(x.h-x.l)||1e-12,up=x.h-Math.max(x.o,x.c),lo=Math.min(x.o,x.c)-x.l,bull=x.c>x.o;
    const dn=i>=6&&x.o<em[i-1]&&em[i-1]<em[i-6],upT=i>=6&&x.o>em[i-1]&&em[i-1]>em[i-6];
    const p=cs[i-1],q=cs[i-2];
    if(b<=.1*r)out.push(['Doji',0,'nerozhodnost trhu']);
    else if(lo>=2*b&&up<=.15*r){if(dn)out.push(['Kladivo',2,'odmítnutí nižších cen po poklesu']);else if(upT)out.push(['Oběšenec',-1,'slábnoucí růst'])}
    else if(up>=2*b&&lo<=.15*r){if(upT)out.push(['Padající hvězda',-2,'odmítnutí vyšších cen po růstu']);else if(dn)out.push(['Obrácené kladivo',1,'možný obrat po poklesu'])}
    if(p){const pb=Math.abs(p.c-p.o);
      if(bull&&p.c<p.o&&x.c>=p.o&&x.o<=p.c&&b>pb)out.push(['Býčí pohlcení',2,'kupci převzali kontrolu']);
      if(!bull&&p.c>p.o&&x.o>=p.c&&x.c<=p.o&&b>pb)out.push(['Medvědí pohlcení',-2,'prodejci převzali kontrolu'])}
    if(p&&q){const qb=Math.abs(q.c-q.o),pb=Math.abs(p.c-p.o),mid=(q.o+q.c)/2,big=qb>=.5*(q.h-q.l);
      if(big&&pb<=.3*qb&&q.c<q.o&&bull&&x.c>mid)out.push(['Ranní hvězda',3,'silný signál obratu nahoru']);
      if(big&&pb<=.3*qb&&q.c>q.o&&!bull&&x.c<mid)out.push(['Večerní hvězda',-3,'silný signál obratu dolů']);
      const s3=[q,p,x],strong=s3.every(k=>Math.abs(k.c-k.o)>=.5*(k.h-k.l));
      if(strong&&s3.every(k=>k.c>k.o)&&x.c>p.c&&p.c>q.c&&x.o>p.o&&p.o>q.o)out.push(['Tři bílí vojáci',2,'vytrvalý nákupní tlak']);
      if(strong&&s3.every(k=>k.c<k.o)&&x.c<p.c&&p.c<q.c&&x.o<p.o&&p.o<q.o)out.push(['Tři černé vrány',-2,'vytrvalý prodejní tlak'])}
    return out});
}
function analyze(cs){
  const cl=cs.map(x=>x.c),n=cs.length,e20=ema(cl,20),e50=n>=50?ema(cl,50):null,pats=detect(cs,e20),why=[];
  [1,.7,.5].forEach((w,k)=>{const i=n-1-k;if(i<0)return;
    for(const[nm,sc,d]of pats[i])why.push([sc*w,`${nm} ${k?`(před ${k} ${k===1?'svíčkou':'svíčkami'})`:'(poslední svíčka)'}`,d])});
  const rsi=rsiOf(cl);
  if(rsi!=null)why.push(rsi<30?[1,`RSI ${rsi.toFixed(0)}`,'přeprodáno, prostor k odrazu']:rsi>70?[-1,`RSI ${rsi.toFixed(0)}`,'překoupeno, riziko korekce']:[0,`RSI ${rsi.toFixed(0)}`,'neutrální pásmo']);
  const P=cl.at(-1),a20=P>e20.at(-1),a50=e50?P>e50.at(-1):a20;
  why.push(a20&&a50?[1,e50?'Cena nad EMA 20 i 50':'Cena nad EMA 20','krátkodobý trend nahoru']:!a20&&!a50?[-1,e50?'Cena pod EMA 20 i 50':'Cena pod EMA 20','krátkodobý trend dolů']:[0,'Cena mezi EMA 20 a 50','trend se láme']);
  if(n>=35){const m=ema(cl,12).map((v,i)=>v-ema(cl,26)[i]),sg=ema(m,9),h=m.map((v,i)=>v-sg[i]),h1=h.at(-1),h0=h.at(-2);
    why.push(h1>0&&h0<=0?[1.5,'MACD překřížil signál nahoru','nástup růstové hybnosti']:h1<0&&h0>=0?[-1.5,'MACD překřížil signál dolů','nástup poklesové hybnosti']:h1>0?[.5,'MACD nad signálem','hybnost spíš nahoru']:[-.5,'MACD pod signálem','hybnost spíš dolů'])}
  const score=why.reduce((s,w)=>s+w[0],0);
  return {score,why,pats,e20,verdict:score>=2?['KOUPIT','var(--up)']:score<=-2?['PRODAT','var(--red)']:['DRŽET','#6b747c']};
}

const KS={ema,rsiOf,detect,analyze};
if(typeof module!=='undefined'&&module.exports)module.exports=KS;else root.KS=KS;
})(typeof window!=='undefined'?window:globalThis);
