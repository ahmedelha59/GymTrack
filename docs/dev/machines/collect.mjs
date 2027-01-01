import fs from 'node:fs'; import zlib from 'node:zlib'
const T0=Date.now(), LEFT=()=>52000-(Date.now()-T0), UA='Mozilla/5.0 (compatible; catalogue-reader)'
const B={technogym:'https://www.technogym.com/sitemap.xml',matrix:'https://world.matrixfitness.com/sitemap.xml',precor:'https://www.precor.com/sitemap.xml',hoist:'https://www.hoistfitness.com/sitemap.xml',nautilus:'https://www.corehandf.com/sitemap.xml',arsenal:'https://www.myarsenalstrength.com/sitemap.xml',prime:'https://www.primefitnessusa.com/sitemap.xml',watson:'https://watsongym.co.uk/sitemap_index.xml',atlantis:'https://atlantisstrength.com/sitemap.xml',bh:'https://bhfitness.com/sitemap_index.xml',gymleco:'https://gymleco.com/sitemap.xml',gym80:'https://www.gym80.de/sitemap.xml',dhz:'https://www.dhzfitness.com/sitemap.xml',booty:'https://bootybuilder.com/sitemap_index.xml',keiser:'https://www.keiser.com/sitemap.xml'}
const get=async u=>{if(LEFT()<2000)return null;try{const r=await fetch(u,{headers:{'user-agent':UA},signal:AbortSignal.timeout(Math.min(12000,LEFT()))});if(!r.ok)return null;let b=Buffer.from(await r.arrayBuffer());if(b[0]===0x1f)b=zlib.gunzipSync(b);return b.toString()}catch{return null}}
const locs=x=>[...x.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map(m=>m[1].replace(/&amp;/g,'&'))
const out={},notes={}
await Promise.all(Object.entries(B).map(async([k,u])=>{const x=await get(u);if(!x){notes[k]='illisible';return}
  let l=locs(x);if(/<sitemapindex/.test(x)){let kids=l.filter(s=>!/blog|post|image|video|category|tag|author|page-site|collections/i.test(s));
    if(k==='technogym')kids=(kids.filter(s=>/en-(INT|US|GB)|\/en\//i.test(s)));kids=kids.slice(0,8);l=[];for(let i=0;i<kids.length;i+=3){for(const y of await Promise.all(kids.slice(i,i+3).map(get)))if(y){let m=locs(y);if(/<sitemapindex/.test(y)){const zs=await Promise.all(m.filter(s=>/product/i.test(s)).slice(0,3).map(get));m=zs.filter(Boolean).flatMap(locs)}l.push(...m)}}}
  out[k]=[...new Set(l)];notes[k]=out[k].length}))
fs.writeFileSync('urls.json',JSON.stringify(out));console.log(notes)
for(const[k,l]of Object.entries(out)){const p={};for(const u of l){try{const s=new URL(u).pathname.split('/').slice(1,-1).join('/');p[s]=(p[s]||0)+1}catch{}}console.log(k,Object.entries(p).sort((a,b)=>b[1]-a[1]).slice(0,5).map(x=>x.join(':')).join('  '),'| ex',l[Math.floor(l.length/2)])}
