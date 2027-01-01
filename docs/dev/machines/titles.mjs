import fs from 'node:fs'
const T0=Date.now(),LEFT=()=>80000-(Date.now()-T0),UA='Mozilla/5.0 (compatible; catalogue-reader)',U=JSON.parse(fs.readFileSync('urls.json'))
const get=async u=>{try{const r=await fetch(u,{headers:{'user-agent':UA},signal:AbortSignal.timeout(12000)});return r.ok?await r.text():'!'+r.status}catch{return''}}
const dec=s=>s.replace(/&amp;/g,'&').replace(/&#0?39;|&rsquo;|&#8217;/g,"'").replace(/&ndash;|&#8211;/g,'-').replace(/&[a-z]+;|&#\d+;/g,' ').replace(/\s+/g,' ').trim()
const J={gym80:U.gym80.filter(x=>/\/en\/product\//.test(x)),atlantis:U.atlantis.filter(x=>/com\/gym-equipment\//.test(x)),precor:U.precor.filter(x=>/en-GB\/products\/(?!TRM|AMT|EFX|SCL|RBK|UBK)/.test(x))}
const O=fs.existsSync('titles.json')?JSON.parse(fs.readFileSync('titles.json')):{}
await Promise.all(Object.entries(J).map(async([k,l])=>{O[k]??={};const q=l.filter(u=>!O[k][u]);let bad=0;await Promise.all(Array.from({length:6},async()=>{while(q.length&&LEFT()>0&&bad<8){const u=q.shift(),x=await get(u);if(x[0]==='!'){bad++;continue}const t=(x.match(/og:title" content="([^"]*)/)||x.match(/<title>([^<]*)/)||[])[1],d=(x.match(/(?:og:|name=")description" content="([^"]*)/)||[])[1];if(t)O[k][u]=[dec(t),dec(d||'').slice(0,160)]}}));console.log(k,Object.keys(O[k]).length,'/',l.length,'refus',bad)}))
fs.writeFileSync('titles.json',JSON.stringify(O));for(const k in O)console.log(k,Object.values(O[k]).filter((_,i)=>i%23===3).slice(0,9).map(x=>x.join(' :: ')).join('\n   '))
