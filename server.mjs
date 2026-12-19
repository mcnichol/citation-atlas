import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {searchPapers,buildGraph,doiOf,paperProfile} from './scholarly.mjs';
try{process.loadEnvFile?.('.env')}catch(e){if(e.code!=='ENOENT')console.warn('Could not load .env:',e.message)}
const dir=path.dirname(fileURLToPath(import.meta.url));
const staticFiles={'/':'public/index.html','/app.js':'public/app.js','/tree.mjs':'public/tree.mjs','/profile.js':'public/profile.js','/network.mjs':'public/network.mjs','/style.css':'public/style.css','/d3.js':'public/vendor/d3.min.js','/demo.json':'public/demo.json'};
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8'};
const json=(res,status,data)=>{if(!res.destroyed&&!res.writableEnded){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))}};
async function body(req){let b='';for await(const c of req){b+=c;if(b.length>100000)throw new Error('Request too large')}return JSON.parse(b)}
const int=(x,min,max,def)=>Number.isFinite(+x)?Math.max(min,Math.min(max,Math.round(+x))):def;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');const abort=new AbortController();
 res.on('close',()=>{if(!res.writableEnded)abort.abort(new Error('Client disconnected'))});
 const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(180000)]);
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
 try{
  if(req.method==='GET'&&staticFiles[url.pathname]){const filename=path.join(dir,staticFiles[url.pathname]);res.writeHead(200,{'Content-Type':types[path.extname(filename)],'Cache-Control':'no-cache'});res.end(await fs.readFile(filename));return}
  if(req.method==='GET'&&url.pathname==='/api/search'){
   const q=url.searchParams.get('q')?.trim();if(!q||q.length>1000)return json(res,400,{error:'Enter a DOI, article title, citation or link (up to 1,000 characters).'});
   return json(res,200,await searchPapers(q,signal));
  }
  if(req.method==='GET'&&url.pathname==='/api/paper'){
   const doi=doiOf(url.searchParams.get('doi'));
   const oa=/^W\d+$/.test(url.searchParams.get('oa')||'')?url.searchParams.get('oa'):null;
   const ss=/^[a-f0-9]{40}$/i.test(url.searchParams.get('ss')||'')?url.searchParams.get('ss'):null;
   if(!(doi||oa||ss))return json(res,400,{error:'A DOI or indexed paper ID is required.'});
   return json(res,200,await paperProfile({doi,oa,ss},signal,url.searchParams.get('includeMissing')==='true'));
  }
  if(req.method==='POST'&&url.pathname==='/api/graph'){
   if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'Expected application/json'});
   if(req.headers.origin&&!['http://localhost:'+port,'http://127.0.0.1:'+port].includes(req.headers.origin))return json(res,403,{error:'Local requests only'});
   const b=await body(req);if(!Array.isArray(b.roots)||b.roots.length<1||b.roots.length>4)return json(res,400,{error:'Select 1–4 papers.'});
   const roots=b.roots.map(x=>{const doi=doiOf(x.doi),oa=/^W\d+$/.test(x.oa||'')?x.oa:null,ss=/^[a-f0-9]{40}$/i.test(x.ss||'')?x.ss:null;if(!(doi||oa||ss))throw new Error('Root must have a DOI or indexed paper ID.');return {...x,id:doi?'doi:'+doi:oa?'oa:'+oa:'ss:'+ss,doi:doi||null,oa,ss,raw:{},sources:Array.isArray(x.sources)?x.sources:[]}});
   const options={depth:int(b.depth,1,5,2),breadth:int(b.breadth,1,100,50),maxNodes:int(b.maxNodes,10,600,150),direction:b.direction==='citing'?'citing':'references',provider:['OpenAlex','Crossref','Semantic Scholar','combined'].includes(b.provider)?b.provider:'auto'};
   return json(res,200,await buildGraph(roots,options,signal));
  }
  json(res,404,{error:'Not found'});
 }catch(e){if(!abort.signal.aborted)json(res,e.name==='TimeoutError'?504:400,{error:e.name==='TimeoutError'?'Search timed out. Try a smaller depth, breadth or node budget.':e.message||'Request failed'})}
});
const port=process.env.PORT||8080;server.listen(port,'127.0.0.1',()=>console.log('Citation Atlas: http://localhost:'+port));
