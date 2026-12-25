/* Spend helper for the cashier page: what is usually paid on a day, and what each GPay payee is for.
   Pure functions on past VMENU spend lines ({day:[[item,amount],...]}); reads and sends nothing itself. */
(function(root){
  const add=(d,n)=>{ const x=new Date(d+'T12:00:00Z'); x.setUTCDate(x.getUTCDate()+n); return x.toISOString().slice(0,10); };
  const wd=d=>new Date(d+'T12:00:00Z').getUTCDay(), key=n=>String(n||'').trim().toUpperCase().replace(/\s+/g,' ');
  const med=a=>{ if(!a.length) return 0; const b=a.slice().sort((x,y)=>x-y), m=b.length>>1; return b.length%2?b[m]:(b[m-1]+b[m])/2; };
  /* one amount per item per day, newest day last */
  function series(by,day){ const ds=Object.keys(by).filter(d=>d<day&&d>=add(day,-70)&&(by[d]||[]).length).sort(), it={};
    ds.forEach((d,i)=>by[d].forEach(l=>{ const k=key(l[0]), v=+l[1]||0; if(!k||!(v>0)) return; const o=it[k]=it[k]||{n:k,at:{},i:[]}; if(!o.at[d]){ o.at[d]=0; o.i.push(i); } o.at[d]+=v; })); return {ds,it}; }
  /* chance that an item is paid on `day`: how often lately, how often on this weekday, and how often after a gap this long */
  function likely(by,day){ const {ds,it}=series(by,day), N=ds.length, out=[]; if(N<10) return out; const W=wd(day);
    Object.values(it).forEach(o=>{ const has=new Set(o.i), n=o.i.length; if(n<3) return;
      let a=0,b=0,c=0,e=0; ds.forEach((d,i)=>{ const w=Math.pow(.5,(N-1-i)/12); a+=w; if(has.has(i)) b+=w; if(wd(d)===W){ const u=Math.pow(.5,(N-1-i)/28); c+=u; if(has.has(i)) e+=u; } });
      const p1=b/a, p2=(e+p1)/(c+1), gap=N-o.i[n-1];
      let r=0,h=0; for(let j=0;j<n;j++){ const nx=j+1<n?o.i[j+1]:N, g=nx-o.i[j]; if(j+1<n?g>=gap:false){ r++; if(g===gap) h++; } } const p3=(h+p1*2)/(r+2);
      const p=.4*p1+.3*p2+.3*p3, days=Object.keys(o.at).sort(), last=days.slice(-6).map(d=>o.at[d]), sw=days.filter(d=>wd(d)===W).slice(-4).map(d=>o.at[d]);
      const all=med(days.slice(-10).map(d=>o.at[d])), v=sw.length>=3&&(med(sw)>all*1.8||med(sw)<all*.5)?med(sw):med(last);
      const same=last.filter(x=>Math.abs(x-v)<=1).length, L=days[days.length-1];
      out.push({n:o.n,p,v:Math.round(v),fixed:last.length>=4&&same/last.length>=.6,last:Math.round(o.at[L]),lastDay:L,cnt:n}); });
    return out.sort((x,y)=>y.p*y.v-x.p*x.v||y.p-x.p); }
  /* payee on the bank message -> the item it is written as in VMENU: same rupees on the same day (or the day before / after) */
  function learn(pays,by){ const V={}, used={};
    pays.forEach(p=>{ for(const d of [p.day,add(p.day,1),add(p.day,-1)]){ const L=by[d]||[]; const i=L.findIndex((l,j)=>Math.abs((+l[1]||0)-p.amt)<=1&&!used[d+j]); if(i<0) continue; const c=L.filter(l=>Math.abs((+l[1]||0)-p.amt)<=1).length;
        used[d+i]=1; const k=key(p.to), o=V[k]=V[k]||{}; o[key(L[i][0])]=(o[key(L[i][0])]||0)+(c>1?.5:1)*(d===p.day?1:.6); break; } });
    const M={}; Object.entries(V).forEach(([k,o])=>{ const s=Object.entries(o).sort((a,b)=>b[1]-a[1]), t=s.reduce((n,x)=>n+x[1],0); M[k]={n:s[0][0],sure:s[0][1]>=1&&s[0][1]/t>=.6,w:s[0][1]}; }); return M; }
  const api={likely,learn,key,add,med}; if(typeof module!=='undefined'&&module.exports) module.exports=api; else root.SpendNext=api;
})(typeof window!=='undefined'?window:this);
