// films host stand-in: whole files only (no parts), like Cloudflare Pages
const h=require('http'),fs=require('fs'),p=require('path');const root=p.resolve(process.argv[2]);
h.createServer((q,r)=>{const f=p.join(root,p.normalize(decodeURIComponent(q.url.split('?')[0])));fs.readFile(f,(e,b)=>{if(e){r.writeHead(404);return r.end()}
r.writeHead(200,{'access-control-allow-origin':'*','content-length':b.length,'content-type':f.endsWith('.m3u8')?'application/vnd.apple.mpegurl':'video/iso.segment'});r.end(b)})}).listen(8121,'127.0.0.1');
