/* Harusi website builder: drawn decorations shared by the website and the editor (no copyrighted artwork). */
(function(G){'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function rnd(seed){let s=seed>>>0||1;return()=>((s=(s*1664525+1013904223)>>>0)/4294967296)}
/* baby's-breath sprig: curved stems ending in clusters of tiny florets */
function sprigSVG(seed,flip){const r=rnd(seed);let p='',f='';
  const stems=7+Math.floor(r()*3);
  for(let i=0;i<stems;i++){const x0=20+r()*10,y0=300,cx=30+r()*80,cy=170+r()*70,x1=25+r()*150,y1=30+r()*190;
    p+=`<path d="M${x0} ${y0}Q${cx} ${cy} ${x1} ${y1}"/>`;
    const tw=3+Math.floor(r()*3);
    for(let k=0;k<tw;k++){const t=.55+r()*.45,bx=(1-t)*(1-t)*x0+2*(1-t)*t*cx+t*t*x1,by=(1-t)*(1-t)*y0+2*(1-t)*t*cy+t*t*y1,ex=bx+(r()-.5)*44,ey=by-8-r()*26;
      p+=`<path d="M${bx.toFixed(1)} ${by.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}"/>`;
      const n=3+Math.floor(r()*4);for(let q=0;q<n;q++){const fx=ex+(r()-.5)*13,fy=ey+(r()-.5)*11,rr=2+r()*1.8;
        f+=`<g transform="translate(${fx.toFixed(1)} ${fy.toFixed(1)})"><circle r="${rr.toFixed(1)}" fill="#fffaf4" stroke="#e3d3c2" stroke-width=".5"/><circle r="${(rr*.38).toFixed(1)}" fill="#ead9b5"/></g>`}}}
  return `<svg viewBox="0 0 200 300" aria-hidden="true" ${flip?'style="transform:scaleX(-1)"':''}><g fill="none" stroke="#9c7a5b" stroke-width="1.1" stroke-linecap="round" opacity=".85">${p}</g>${f}</svg>`}
/* burgundy leaf branch */
function leavesSVG(seed,c1='#4a0f1b',c2='#8e2c3a'){const r=rnd(seed);let s='';
  const pts=[[180,10],[140,60],[110,100],[70,150],[30,200]];
  s+=`<path d="M190 0C150 50 90 120 20 210" fill="none" stroke="${c1}" stroke-width="1.4"/>`;
  pts.forEach(([x,y],i)=>{[1,-1].forEach(sd=>{const a=(sd>0?-30:150)+(r()-.5)*40,l=26+r()*20;
    s+=`<g transform="translate(${x} ${y}) rotate(${a.toFixed(0)})"><path d="M0 0C${l*.3} -${l*.28} ${l*.75} -${l*.25} ${l} 0C${l*.75} ${l*.25} ${l*.3} ${l*.28} 0 0Z" fill="url(#lg${seed})"/><path d="M0 0L${l*.9} 0" stroke="rgba(255,220,210,.25)" stroke-width=".7"/></g>`})});
  for(let i=0;i<9;i++){const x=40+r()*140,y=20+r()*170;s+=`<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)})"><circle r="2.6" fill="#fffaf4" stroke="#e3d3c2" stroke-width=".5"/><circle r="1" fill="#ead9b5"/></g>`}
  return `<svg viewBox="0 0 200 220" aria-hidden="true"><defs><linearGradient id="lg${seed}" x1="0" x2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>${s}</svg>`}
/* gold wax seal with scalloped edge */
/* line icons for the programme */
const TLI={
 rings:'<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.2"><circle cx="15" cy="24" r="9"/><circle cx="25" cy="24" r="9"/><path d="M12 13l3-5 3 5M14 9h2"/></svg>',
 glass:'<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M11 6h7l-1 10a3 3 0 0 1-5 0zM14.5 19v12M11 31h7M22 8h7l-1 10a3 3 0 0 1-5 0zM25.5 21v11M22 32h7M15 3l1 2M27 5l1-2"/></svg>',
 cake:'<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 33h24M10 33V25h20v8M13 25v-6h14v6M16 19v-5h8v5M20 14v-4M20 8l.01 0M8 29c2 1 4-1 6 0s4 1 6 0 4-1 6 0 4 1 6 0"/></svg>',
 dress:'<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M16 4l1 6-3 6h12l-3-6 1-6M17 10c2 1 4 1 6 0M14 16L8 35h24l-6-19M20 16v19"/></svg>',
 flower:'<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.2"><circle cx="20" cy="16" r="3"/><path d="M20 13c-2-5 2-7 0-9M20 13c2-5-2-7 0-9M17 16c-5-2-7 2-9 0M23 16c5-2 7 2 9 0M20 19c-1 5-3 8-6 9M20 19v17M20 28c3 0 6-2 7-5"/></svg>',
 gift:'<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="8" y="15" width="24" height="18"/><path d="M6 11h28v4H6zM20 11v22M20 11c-3-6-10-6-8-1M20 11c3-6 10-6 8-1"/></svg>'};
function mapArt(seed){const r=rnd(seed);let s='';
  for(let i=0;i<7;i++){const y=20+i*40+r()*14;s+=`<path d="M-10 ${y.toFixed(0)}C${80+r()*60} ${(y+r()*30-15).toFixed(0)} ${200+r()*60} ${(y+r()*40-20).toFixed(0)} 420 ${(y+r()*30-15).toFixed(0)}"/>`}
  for(let i=0;i<6;i++){const x=20+i*70+r()*20;s+=`<path d="M${x.toFixed(0)} -10C${(x+r()*40-20).toFixed(0)} 100 ${(x+r()*50-25).toFixed(0)} 200 ${(x+r()*30-15).toFixed(0)} 310"/>`}
  return `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d="M-10 230C100 200 160 260 260 220S380 170 420 190" stroke="#d9c2b3" stroke-width="16" fill="none" opacity=".5"/><g stroke="#b8968a" stroke-width="1" fill="none" opacity=".75">${s}</g><g stroke="#cdb3a6" stroke-width="3" fill="none" opacity=".6"><path d="M-10 140C120 120 260 160 420 130"/><path d="M190 -10C210 100 180 200 210 310"/></g><rect x="250" y="40" width="60" height="38" rx="4" fill="#e6d4c6" opacity=".55"/><rect x="60" y="190" width="70" height="44" rx="4" fill="#e6d4c6" opacity=".55"/></svg>`}


/* wax seal in any colour, with the couple's initials */
function mix(h,t,p){const n=h.replace('#','');const c=n.length===3?n.split('').map(x=>x+x).join(''):n.slice(0,6);const a=[0,2,4].map(i=>parseInt(c.slice(i,i+2),16)),b=t==='w'?[255,255,255]:[0,0,0];return '#'+a.map((v,i)=>Math.round(v+(b[i]-v)*p).toString(16).padStart(2,'0')).join('')}
function sealSVG(init,col){col=/^#[0-9a-f]{3,8}$/i.test(col||'')?col:'#c9a54b';const n=16,R=46,pts=[];for(let i=0;i<=n*2;i++){const a=i/(n*2)*Math.PI*2,r=i%2?R:R-3.4;pts.push(`${(50+r*Math.cos(a)).toFixed(2)} ${(50+r*Math.sin(a)).toFixed(2)}`)}
  const [a,b]=String(init||'').split(/\s*[&|+]\s*|\s+/).filter(Boolean),id='sg'+Math.random().toString(36).slice(2,7),ink=mix(col,'k',.55);
  const tx=(x,v)=>`<text x="${x}" y="58" text-anchor="middle" font-family="Cormorant Garamond,Georgia,serif" font-size="22" fill="${ink}">${esc(v)}</text>`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="${id}a" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${mix(col,'w',.55)}"/><stop offset=".45" stop-color="${col}"/><stop offset="1" stop-color="${mix(col,'k',.4)}"/></radialGradient><radialGradient id="${id}b" cx=".6" cy=".7" r=".9"><stop offset="0" stop-color="${mix(col,'k',.15)}"/><stop offset="1" stop-color="${mix(col,'w',.35)}"/></radialGradient></defs>
  <path d="M${pts.join('L')}Z" fill="url(#${id}a)" stroke="${mix(col,'k',.35)}" stroke-width=".6"/><circle cx="50" cy="50" r="33" fill="url(#${id}b)" stroke="${mix(col,'k',.3)}"/><circle cx="50" cy="50" r="29" fill="none" stroke="${mix(col,'w',.5)}" stroke-width=".6" opacity=".8"/>
  ${b?tx(38,a[0])+`<path d="M50 37V63" stroke="${ink}" stroke-width=".9"/>`+tx(62,b[0]):tx(50,a||'♥')}</svg>`}
/* kitenge-inspired geometric band (original pattern) */
function patternURI(c1,c2){const s=`<svg xmlns='http://www.w3.org/2000/svg' width='60' height='60'><rect width='60' height='60' fill='${c1}'/><path d='M0 30L15 15L30 30L15 45Z M30 30L45 15L60 30L45 45Z' fill='${c2}' opacity='.9'/><circle cx='15' cy='30' r='4' fill='${c1}'/><circle cx='45' cy='30' r='4' fill='${c1}'/><path d='M0 0H60M0 60H60' stroke='${c2}' stroke-width='4'/></svg>`;return 'url("data:image/svg+xml,'+encodeURIComponent(s)+'")'}
/* thin gold filigree divider */
const FILIGREE='<svg viewBox="0 0 240 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1"><path d="M0 12H90M150 12H240"/><path d="M90 12c8-10 22-10 30 0c8 10 22 10 30 0"/><path d="M90 12c8 10 22 10 30 0c8-10 22-10 30 0" opacity=".6"/><circle cx="120" cy="12" r="3" fill="currentColor"/></svg>';
G.HarusiArt={sprigSVG,leavesSVG,sealSVG,TLI,mapArt,patternURI,FILIGREE,mix};
})(window);
