const {chromium}=require('playwright');const [,,mode,a,b,step]=process.argv;
(async()=>{const br=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});const p=await br.newPage({viewport:{width:1920,height:1080}});p.on('console',m=>/error|warn/.test(m.type())&&console.log(m.text().slice(0,600)));p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('http://localhost:8133/g.html');await p.waitForFunction('window.ready',null,{timeout:90000});
if(mode=='t')for(const t of a.split(',')){const s=Date.now();await p.evaluate(t=>frame(+t),t);await p.screenshot({path:`t${t}.jpg`,type:'jpeg',quality:92});console.log(t,Date.now()-s)}
else for(let f=+a;f<+b;f+=+step){await p.evaluate(t=>frame(t),f/30);await p.screenshot({path:`f/${String(f).padStart(4,'0')}.jpg`,type:'jpeg',quality:96})}
await br.close()})()
