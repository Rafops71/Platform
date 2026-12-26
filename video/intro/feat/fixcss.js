const src=require('fs').readFileSync('feat.js','utf8');
const css="@media(max-width:700px){tr.trade-row td{flex-wrap:nowrap} tr.trade-row td::before{flex:none} tr.trade-row td:nth-child(3){flex-wrap:wrap;row-gap:2px} tr.trade-row td:nth-child(3)>*:last-child:not(:first-child){flex-basis:100%;text-align:right}}";
let s=src.replace("await q.click; ","");
const i=s.indexOf('(async()=>{ // phone, buyer, whole path');s=s.slice(0,i)+s.slice(i).replace("await prep(q);","await prep(q);await q.addStyleTag({content:"+JSON.stringify(css)+"});");
const a=s.indexOf('await Promise.all([');s=s.slice(0,a)+'await Promise.all(['+s.slice(s.indexOf('(async()=>{ // phone, buyer'));
s=s.replace("fs.writeFileSync('../feat/pts.json',JSON.stringify(pts))","fs.writeFileSync('../feat/pts.json',JSON.stringify({...JSON.parse(fs.readFileSync('../feat/pts.json')),...pts}))");
require('fs').writeFileSync('feat3.js',s)
