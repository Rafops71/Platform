// Records the demo app frame by frame (24 fps, 240 frames): board, slow scroll, one offer opens, back to the top.
const {chromium}=require('playwright'),fs=require('fs');const E=(a,b,x)=>{x=Math.min(1,Math.max(0,(x-a)/(b-a)));return x*x*(3-2*x)};
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:800},deviceScaleFactor:2});
await p.goto('http://localhost:8123/index.html');await p.click('button:has-text("Enter the demo")');await p.waitForURL('**/app.html');await p.waitForTimeout(1000);await p.click('button[data-screen="browse"]');await p.waitForTimeout(1000);
await p.evaluate(()=>{for(const e of document.querySelectorAll('body *')){if(getComputedStyle(e).position==='fixed'&&/DEMO/.test(e.textContent)&&e.textContent.length<80)e.style.display='none'}
const s=document.createElement('style');s.textContent='*{transition:none!important;animation:none!important;scroll-behavior:auto!important} ::-webkit-scrollbar{display:none}';document.head.append(s);
const c=document.createElement('div');c.id='cur';c.innerHTML='<svg width="22" height="30" viewBox="0 0 22 30"><path d="M2 1 L2 23 L7.5 18 L11 27 L15 25.3 L11.4 16.6 L19 16.2 Z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';c.style.cssText='position:fixed;z-index:99999;pointer-events:none;left:0;top:0';document.body.append(c)});
await p.mouse.move(3,450);const max=await p.evaluate(()=>document.documentElement.scrollHeight-innerHeight);let last='',lf='';let open=false,row=null;
for(let f=1;f<=240;f++){const t=f/24;let sc=max*E(2.5,5.1,t)*(1-E(8.35,9.0,t));
 if(!row&&t>5.1){await p.evaluate(y=>scrollTo(0,y),max);row=await p.evaluate(()=>{const r=[...document.querySelectorAll('tr.trade-row')].find(r=>/Iron Ore/.test(r.textContent)).getBoundingClientRect();return[r.x+240,r.y+r.height/2]})}
 if(!open&&t>=5.65&&t<8.3){await p.evaluate(()=>{const r=[...document.querySelectorAll('tr.trade-row')].find(r=>/Iron Ore/.test(r.textContent));(r.querySelector('button,a')||r).click()});await p.waitForTimeout(400);open=true;if(await p.evaluate(()=>document.getElementById('listing-modal').classList.contains('hidden')))console.log('NOT OPEN');console.log('card',await p.evaluate(()=>{const r=document.getElementById('listing-detail').getBoundingClientRect();return[r.x,r.y,r.width,r.height]}))}
 if(open&&t>=8.3){await p.click('[data-close-listing]');await p.mouse.move(3,450);open=false}
 const g=E(4.6,5.5,t),k=E(7.6,8.2,t);const rx=row?row[0]:440,ry=row?row[1]:640;let cx=900+(rx-900)*g,cy=520+(ry-520)*g;if(t>5.6){const xb=await p.evaluate(()=>{const e=document.querySelector('[data-close-listing]');if(!e)return null;const r=e.getBoundingClientRect();return r.width?[r.x+r.width/2,r.y+r.height/2]:null});if(xb)p._x=xb;if(p._x){cx=rx+(p._x[0]-rx)*k;cy=ry+(p._x[1]-ry)*k}}
 const key=[sc.toFixed(1),open,cx.toFixed(1),cy.toFixed(1)].join();const fn=`scr/${String(f).padStart(4,'0')}.png`;
 if(key===last){fs.copyFileSync(lf,fn);continue}
 await p.evaluate(([y,a,c])=>{scrollTo(0,y);const e=document.getElementById('cur');e.style.transform=`translate(${a-2}px,${c-1}px)`},[sc,cx,cy]);await p.screenshot({path:fn});last=key;lf=fn}
console.log(await p.evaluate(()=>document.getElementById('listing-detail').innerText));await b.close()})()
