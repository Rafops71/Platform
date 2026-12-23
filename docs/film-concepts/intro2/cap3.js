const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:900},deviceScaleFactor:2});
await p.goto('https://myplatform-demo.pages.dev/index.html');await p.getByText('Enter the demo').first().click();await p.waitForTimeout(4000);
await p.locator('button[data-screen="browse"]').first().click();await p.waitForTimeout(1500);
const s=p.locator('#screen-browse select:visible');const n=await s.count();for(let i=0;i<n;i++)console.log(i,(await s.nth(i).locator('option').allInnerTexts()).slice(0,6).join('|'));
const so=s.nth(n-1);const o=(await so.locator('option').allInnerTexts()).find(t=>/old/i.test(t));if(o){await so.selectOption({label:o});await p.getByRole('button',{name:'Apply'}).first().click();await p.waitForTimeout(1500)}
const t=p.locator('#screen-browse .trade-row').first();const bx=await p.locator('#screen-browse').boundingBox();console.log(bx,await t.innerText());
const card=await p.locator('#screen-browse').evaluateHandle(e=>e.querySelector('.card')||e);const c=await card.boundingBox();await p.evaluate(()=>window.scrollTo(0,0));
await p.screenshot({path:'tex/boardi.png',clip:{x:c.x,y:c.y,width:c.width,height:Math.min(c.height,c.width/1.577)},fullPage:true});
await p.locator('#screen-browse .trade-row').filter({hasText:'Iron Ore'}).first().click();await p.waitForTimeout(1500);
const h=p.getByText(/Origin:/).locator('visible=true').last();console.log(await h.evaluate(e=>{let n=e;while(!/SELL-26-008/.test(n.innerText))n=n.parentElement;n.setAttribute('data-shot','1');return n.className+'|'+n.innerText}));await p.locator('[data-shot]').screenshot({path:'tex/modali.png'});await b.close()})().catch(e=>{console.error(e);process.exit(1)})
