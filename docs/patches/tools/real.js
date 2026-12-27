// real.js <case>: the real film in the real demo page, with the internet of the case
const {chromium,devices}=require('playwright');
const net={fast:[50,20],home:[12,40],mobile:[4,80],slow:[1.3,150],drop:[12,40]};
(async()=>{const [kase,lang='en',dev='big']=process.argv.slice(2);const [mb,lat]=net[kase];
const b=await chromium.launch({args:['--host-resolver-rules=MAP myplatform-films.pages.dev 127.0.0.1:8121']});
const o=dev==='big'?{viewport:{width:1920,height:970}}:devices[dev];const {defaultBrowserType,...q}=o;
const c=await b.newContext(q);const p=await c.newPage();
// the page asks the https address; send it to the local stand-in, through the throttled network
await p.addInitScript(()=>{const m=(u)=>String(u).replace('https://myplatform-films.pages.dev/','http://127.0.0.1:8121/');const op=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(a,u,...r){return op.call(this,a,m(u),...r)};const f=window.fetch;window.fetch=(u,i)=>f(typeof u==='string'?m(u):new Request(m(u.url),u),i)});
const asked=[];p.on('request',r=>{const m=r.url().match(/8121\/(.*)/);if(m)asked.push(m[1])});
await p.goto('http://127.0.0.1:8111/index.html');if(lang==='es')await p.getByRole('button',{name:'ES',exact:true}).click();
const s=await c.newCDPSession(p);await s.send('Network.enable');const set=(m,off=false)=>s.send('Network.emulateNetworkConditions',{offline:off,latency:lat,downloadThroughput:m*125000,uploadThroughput:m*125000});await set(mb);
await p.evaluate(()=>{const v=document.querySelector('#demo-film video');window.L={wait:[],size:[],t0:0,first:0};const n=()=>+((performance.now()-L.t0)/1000).toFixed(1);
v.addEventListener('playing',()=>{if(!L.first)L.first=n()});v.addEventListener('waiting',()=>{if(L.first)L.wait.push(n())});v.addEventListener('resize',()=>L.size.push([n(),v.videoHeight]))});
await p.evaluate(()=>{L.t0=performance.now()});await p.click('#demo-film-play');
if(kase==='drop'){await p.waitForTimeout(12000);await set(0,true);await p.waitForTimeout(8000);await set(1.5);await p.waitForTimeout(18000)}else await p.waitForTimeout(32000);
const mid=await p.evaluate(()=>{const v=document.querySelector('#demo-film video');const q=v.getVideoPlaybackQuality();return {at:+v.currentTime.toFixed(1),paused:v.paused,h:v.videoHeight,buffered:v.buffered.length?+v.buffered.end(v.buffered.length-1).toFixed(1):0,dropped:q.droppedVideoFrames+'/'+q.totalVideoFrames,...L}});
await p.evaluate(()=>{const v=document.querySelector('#demo-film video');window.s0=performance.now();v.addEventListener('seeked',()=>{window.sk=+((performance.now()-s0)/1000).toFixed(1)},{once:true});v.currentTime=150});
await p.waitForTimeout(8000);
const end=await p.evaluate(()=>{const v=document.querySelector('#demo-film video');return {jump:window.sk,at:+v.currentTime.toFixed(1),sound:v.webkitAudioDecodedByteCount}});
await p.screenshot({path:`${__dirname}/shot-${kase}-${lang}-${dev.replace(/ /g,'')}.png`});
const cnt={};asked.forEach(a=>{const k=a.split('/').slice(0,-1).join('/');cnt[k]=(cnt[k]||0)+1});console.log(kase,lang,dev,JSON.stringify(mid),JSON.stringify(end),JSON.stringify(cnt),asked[0]);await b.close()})().catch(e=>{console.log('FAIL',process.argv.slice(2),e.message);process.exit(1)})
