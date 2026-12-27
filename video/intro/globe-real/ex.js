// ex.js dump|under|glow|text page out a b step t0 : per film frame (24 fps), time = t0+f/24
const {chromium}=require('playwright'),fs=require('fs');const [,,mode,page,out,a,b,step,t0]=process.argv;
(async()=>{const br=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});const p=await br.newPage({viewport:{width:1920,height:1080}});p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>/error/.test(m.type())&&console.log(m.text().slice(0,300)));
await p.goto('http://localhost:8134/'+page);await p.waitForFunction('window.ready',null,{timeout:90000});fs.mkdirSync(out,{recursive:true});const D={};
for(let f=+a;f<=+b;f+=+step){const t=+t0+f/24,n=String(f).padStart(4,'0');if(mode=='dump'){D[f]=await p.evaluate(t=>dump(t),t);continue}await p.evaluate(([t,m])=>pass(t,m),[t,mode]);await p.screenshot({path:`${out}/${mode}_${n}.png`,omitBackground:mode=='text'})}
if(mode=='dump')fs.writeFileSync(out+'/dump.json',JSON.stringify(D));await br.close()})()
