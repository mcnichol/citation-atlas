import {comparePapersByCitations} from './public/tree.mjs';
import {JsonCache} from './cache.mjs';
import {paperMetrics} from './metrics.mjs';
const OA='https://api.openalex.org/works', CR='https://api.crossref.org/works', SS='https://api.semanticscholar.org/graph/v1/paper';
const SF='paperId,externalIds,title,year,authors,venue,url,openAccessPdf,citationCount,referenceCount,influentialCitationCount,isOpenAccess,publicationTypes';
const localCache = () => new JsonCache();
const norm=s=>String(s||'').trim();
export const doiOf=s=>{let t=norm(s);try{t=decodeURIComponent(t)}catch{};return (t.match(/10\.\d{4,9}\/[\w.()/:;+-]+/i)?.[0]||'').replace(/[.,;]+$/,'').toLowerCase()};
const oaId=s=>norm(s).match(/(?:^|\/)W\d+(?=$|[/?#])/i)?.[0].replace('/','').toUpperCase();
const safeURL=s=>{try{const u=new URL(s);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}};
const asArray=v=>Array.isArray(v)?v:[];
let lastSS=0, ssQueue=Promise.resolve();
async function get(base,path='',params={},signal){
 const url=new URL(base+path);
 for(const [k,v] of Object.entries(params))if(v!==undefined&&v!==null&&v!=='')url.searchParams.set(k,v);
 // Cache keys describe the scholarly query, never credentials or contact email.
 url.searchParams.sort();
 const key=url.href;
 const store=localCache();
 const cached=await store.read('requests',key);
 if(cached)return cached.value;
 if(base===OA&&process.env.OPENALEX_API_KEY)url.searchParams.set('api_key',process.env.OPENALEX_API_KEY);
 if(base===CR&&process.env.CROSSREF_MAILTO)url.searchParams.set('mailto',process.env.CROSSREF_MAILTO);
 if(base===SS){const previous=ssQueue;let release;ssQueue=new Promise(r=>release=r);await previous;try{await new Promise(r=>setTimeout(r,Math.max(0,1050-(Date.now()-lastSS))));lastSS=Date.now()}finally{release()}}
 const headers={'Accept':'application/json','User-Agent':'CitationAtlas/1.0'+(process.env.CROSSREF_MAILTO?' (mailto:'+process.env.CROSSREF_MAILTO+')':'')};
 if(base===SS&&process.env.SEMANTIC_SCHOLAR_API_KEY)headers['x-api-key']=process.env.SEMANTIC_SCHOLAR_API_KEY;
 const host=base===OA?'OpenAlex':base===CR?'Crossref':'Semantic Scholar';
 try {
  const resp=await fetch(url,{headers,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000)});
  if(!resp.ok)throw new Error(resp.status===429?host+' rate limit reached':host+' returned HTTP '+resp.status);
  const value=await resp.json();
  const retrievedAt=new Date().toISOString();
  await storePaperSnapshots(store,host,value,retrievedAt);
  await store.write('requests',key,value,retrievedAt);
  return value;
 }catch(e){if(signal?.aborted)throw signal.reason;throw new Error(e.message==='fetch failed'?host+' is unreachable':e.name==='TimeoutError'?host+' timed out':e.message)}
}
function record({doi,oa,ss,title,year,authors,venue,url,openUrl,citations,references,source,raw,unresolved=false}){
 doi=doiOf(doi);title=norm(title)||'Untitled work';
 return {id:doi?'doi:'+doi:oa?'oa:'+oa:ss?'ss:'+ss:'ref:'+title.toLowerCase().replace(/\s+/g,' ')+'|'+(year||''),doi:doi||null,oa:oa||null,ss:ss||null,title,year:year||null,authors:asArray(authors).filter(Boolean).slice(0,5),venue:venue||null,url:safeURL(url)||(doi?'https://doi.org/'+doi:oa?'https://openalex.org/'+oa:ss?'https://www.semanticscholar.org/paper/'+ss:null),openUrl:safeURL(openUrl),citations:Number.isFinite(citations)?citations:null,references:Number.isFinite(references)?references:null,sources:[source],unresolved,raw:raw||{}};
}
export function fromOA(w){return record({doi:w.doi,oa:oaId(w.id),title:w.display_name||w.title,year:w.publication_year,authors:asArray(w.authorships).map(a=>a.author?.display_name),venue:w.primary_location?.source?.display_name,url:w.primary_location?.landing_page_url,openUrl:w.best_oa_location?.pdf_url||w.best_oa_location?.landing_page_url,citations:w.cited_by_count,references:w.referenced_works_count,source:'OpenAlex',raw:{oa:w.referenced_works}})}
export function fromCR(w){return record({doi:w.DOI,title:w.title?.[0],year:(w.published||w.issued)?.['date-parts']?.[0]?.[0],authors:asArray(w.author).map(a=>a.name||[a.given,a.family].filter(Boolean).join(' ')),venue:w['container-title']?.[0],url:w.URL,citations:w['is-referenced-by-count'],references:w['references-count'],source:'Crossref',raw:{cr:w.reference}})}
export function fromSS(w){return record({doi:w.externalIds?.DOI,ss:w.paperId,title:w.title,year:w.year,authors:asArray(w.authors).map(a=>a.name),venue:w.venue,url:w.url,openUrl:w.openAccessPdf?.url,citations:w.citationCount,references:w.referenceCount,source:'Semantic Scholar'})}
const clean=r=>{const {raw,...rest}=r;return rest};
export function merge(a,b){if(!a)return b;if(!b)return a;return {...a,...Object.fromEntries(Object.entries(b).filter(([k,v])=>!['id','raw','sources','unresolved'].includes(k)&&(a[k]==null||a[k]===''||(Array.isArray(a[k])&&!a[k].length)|| (k==='title'&&a.unresolved&&!b.unresolved))&&v!=null)),sources:[...new Set([...a.sources,...b.sources])],raw:{...a.raw,...b.raw},unresolved:a.unresolved&&b.unresolved}}
function ids(r){return [r.doi&&'doi:'+r.doi,r.oa&&'oa:'+r.oa,r.ss&&'ss:'+r.ss,r.id].filter(Boolean)}
// Index each retrieved work by its known identifiers, including works discovered
// in citation lists. The snapshot retains the original provider object and metrics.
const adapters = { OpenAlex: fromOA, Crossref: fromCR, 'Semantic Scholar': fromSS };
async function storePaperSnapshots(store, source, response, retrievedAt) {
 const records = source === 'OpenAlex' ? (response.results ?? [response])
  : source === 'Crossref' ? (response.message?.items ?? [response.message])
  : Array.isArray(response.data) ? response.data.map(row => row.citingPaper ?? row.citedPaper ?? row)
  : [response];
 for (const raw of records) {
  if (!raw || !(source === 'OpenAlex' ? raw.id : source === 'Crossref' ? raw.DOI : raw.paperId)) continue;
  const paper = clean(adapters[source](raw));
  const value = {source,paper,raw,metrics:paperMetrics(source,raw,retrievedAt)};
  for (const id of new Set(ids(paper))) {
   const key = source + ':' + id;
   const previous = await store.read('papers',key,{allowExpired:true});
   if (!previous || previous.retrievedAt < retrievedAt) {
    await store.write('papers',key,value,retrievedAt);
   }
  }
 }
}
async function readPaperSnapshots(paper, allowExpired=false) {
 const store = localCache(), pending = [...new Set(ids(paper))], seen = new Set(), found = new Map();
 while (pending.length) {
  const id = pending.shift();
  if (seen.has(id)) continue;
  seen.add(id);
  for (const source of Object.keys(adapters)) {
   const entry = await store.read('papers',source+':'+id,{allowExpired});
   if (!entry) continue;
   if (!found.has(source) || found.get(source).retrievedAt < entry.retrievedAt) found.set(source,entry);
   for (const alias of ids(entry.value.paper)) if (!seen.has(alias)) pending.push(alias);
  }
 }
 return [...found.values()].map(({value,retrievedAt,expired}) => ({...value,retrievedAt,expired}));
}
export async function paperProfile(paper, signal, includeMissing=false) {
 let snapshots = await readPaperSnapshots(paper);
 const warnings = [];
 if (includeMissing) {
  const known = new Set(snapshots.map(s=>s.source));
  const identity = Object.assign({},paper);
  for (const snapshot of snapshots) for (const key of ['doi','oa','ss']) identity[key] ||= snapshot.paper[key];
  const tasks = [];
  if (!known.has('OpenAlex') && (identity.oa || identity.doi)) tasks.push(oaGet(identity.oa || 'https://doi.org/'+identity.doi,signal));
  if (!known.has('Crossref') && identity.doi) tasks.push(crGet(identity.doi,signal));
  if (!known.has('Semantic Scholar') && (identity.ss || identity.doi)) tasks.push(ssGet(identity.ss || 'DOI:'+identity.doi,signal));
  const results = await Promise.allSettled(tasks);
  warnings.push(...results.filter(r=>r.status==='rejected').map(r=>shortErr(r.reason)));
  snapshots = await readPaperSnapshots(identity);
 }
 if (!snapshots.length && !includeMissing) {
  const query = paper.doi || paper.oa || paper.ss;
  if (query) {
   const result = await searchPapers(query,signal);
   warnings.push(...result.warnings);
   snapshots = await readPaperSnapshots(paper);
  }
 }
 // Retain historical data when a refresh is unavailable, clearly marked expired.
 if (!snapshots.length) snapshots = await readPaperSnapshots(paper,true);
 return {snapshots,warnings};
}
function uniq(list){const out=[],lookup=new Map();for(const r of list){const old=ids(r).map(k=>lookup.get(k)).find(x=>x!==undefined);if(old===undefined){const i=out.push(r)-1;ids(r).forEach(k=>lookup.set(k,i))}else{out[old]=merge(out[old],r);ids(out[old]).forEach(k=>lookup.set(k,old))}}return out}
async function cachedWork(source, identity, fetchWork) {
 const snapshots = await readPaperSnapshots(identity);
 const hit = snapshots.find(snapshot => snapshot.source === source);
 return hit ? adapters[source](hit.raw) : fetchWork();
}
const oaGet=(id,s)=>cachedWork('OpenAlex',{oa:oaId(id),doi:doiOf(id)},()=>get(OA,'/'+encodeURIComponent(id),{},s).then(fromOA));
const crGet=(doi,s)=>cachedWork('Crossref',{doi:doiOf(doi)},()=>get(CR,'/'+encodeURIComponent(doi),{},s).then(x=>fromCR(x.message)));
const ssGet=(id,s)=>cachedWork('Semantic Scholar',{doi:doiOf(id),ss:/^[a-f0-9]{40}$/i.test(id)?id:null},()=>get(SS,'/'+encodeURIComponent(id),{fields:SF},s).then(fromSS));
const shortErr=e=>String(e?.message||e).slice(0,180);
export async function searchPapers(query,signal){
 const q=norm(query), doi=doiOf(q), oa=oaId(q), ss=q.match(/(?:semanticscholar\.org\/paper\/[^?#]*\/|^)([a-f0-9]{40})(?:[?#]|$)/i)?.[1];
 const arxiv=q.match(/(?:arxiv\.org\/(?:abs|pdf)\/|^arxiv:)([\w.\/-]+?)(?:\.pdf|[?#]|$)/i)?.[1]?.replace(/v\d+$/,'');
 const pmid=q.match(/(?:pubmed\.ncbi\.nlm\.nih\.gov\/|^pmid:)(\d+)/i)?.[1];
 if(doi||oa||ss){
  const snapshots=await readPaperSnapshots({doi,oa,ss});
  if(snapshots.length)return {papers:uniq(snapshots.map(x=>x.paper)).map(clean),warnings:[]};
 }
 let tasks;
 if(doi)tasks=[oaGet('https://doi.org/'+doi,signal),crGet(doi,signal),ssGet('DOI:'+doi,signal)];
 else if(oa)tasks=[oaGet(oa,signal)];
 else if(ss)tasks=[ssGet(ss,signal)];
 else if(arxiv)tasks=[ssGet('ARXIV:'+arxiv,signal)];
 else if(pmid)tasks=[oaGet('pmid:'+pmid,signal),ssGet('PMID:'+pmid,signal)];
 else {
  const isUrl=/^https?:\/\//i.test(q);
  tasks=isUrl?[ssGet('URL:'+q,signal),get(CR,'',{'query.bibliographic':q,rows:5},signal).then(x=>x.message.items.map(fromCR))]:
   [get(OA,'',{search:q,per_page:6},signal).then(x=>x.results.map(fromOA)),get(CR,'',{'query.bibliographic':q,rows:5},signal).then(x=>x.message.items.map(fromCR)),get(SS,'/search',{query:q,limit:5,fields:SF},signal).then(x=>x.data.map(fromSS))];
 }
 const results=await Promise.allSettled(tasks);const warnings=results.filter(x=>x.status==='rejected').map(x=>shortErr(x.reason));
 const papers=uniq(results.filter(x=>x.status==='fulfilled').flatMap(x=>x.value)).slice(0,12).map(clean);
 return {papers,warnings};
}
async function oaNeighbors(r,direction,cap,s){
 let w=r.oa&&r.raw?.oa!==undefined?r:await oaGet(r.oa||'https://doi.org/'+r.doi,s);
 if(direction==='citing'){
  const x=await get(OA,'',{filter:'cites:'+w.oa,per_page:cap,sort:'cited_by_count:desc'},s);
  return {self:w,items:x.results.map(fromOA),total:x.meta?.count??w.citations};
 }
 const refs=asArray(w.raw.oa);
 if(!refs.length)return {self:w,items:[],total:w.references??0};
 // Ask OpenAlex to rank the complete indexed reference set before applying
 // the retrieval cap, rather than selecting an arbitrary prefix of IDs.
 const result=await get(OA,'',{filter:'cited_by:'+w.oa,per_page:cap,sort:'cited_by_count:desc'},s);
 return {self:w,items:result.results.map(fromOA),total:Math.max(refs.length,w.references||0,result.meta?.count||0)};
}
async function crNeighbors(r,direction,cap,s){
 if(direction==='citing')throw new Error('Crossref does not provide citing-paper lists');
 const w=r.raw?.cr!==undefined?r:await crGet(r.doi,s);
 const refs=asArray(w.raw.cr);
 return {self:w,total:Math.max(w.references||0,refs.length),items:refs.slice(0,cap).map(x=>record({doi:x.DOI,title:x['article-title']||x['volume-title']||x.unstructured||x['journal-title']||(x.DOI?'DOI '+x.DOI:'Unidentified reference '+(x.key||'')),year:parseInt(x.year)||null,authors:x.author?[x.author]:[],source:'Crossref',raw:{crTitle:x['article-title']||x['volume-title']},unresolved:true}))};
}
async function ssNeighbors(r,direction,cap,s){
 const id=r.ss||'DOI:'+r.doi;const endpoint=direction==='citing'?'citations':'references',field=direction==='citing'?'citingPaper':'citedPaper';
 const x=await get(SS,'/'+encodeURIComponent(id)+'/'+endpoint,{fields:SF,limit:cap},s);
 const items=asArray(x.data).map(x=>x[field]).filter(x=>x?.paperId||x?.externalIds?.DOI).map(fromSS);
 return {self:r,items,total:direction==='citing'?r.citations:r.references,more:x.next!=null};
}
export async function neighbors(r,direction,cap,provider,signal){
 const methods=[];
 // Crossref sometimes includes a title but no resolvable identifier. Only accept
 // an exact normalized title match; otherwise preserve the unresolved reference.
 if(!r.oa&&!r.doi&&!r.ss&&r.raw?.crTitle){
  const canonical=x=>norm(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  try{
   const hit=await get(CR,'',{'query.bibliographic':r.raw.crTitle,rows:5},signal);
   const match=hit.message.items.map(fromCR).find(x=>x.doi&&canonical(x.title)===canonical(r.raw.crTitle)&&(!r.year||!x.year||Math.abs(r.year-x.year)<=1));
   if(match)r=merge(r,match);
  }catch(e){if(signal?.aborted)throw signal.reason}
 }
 if(r.oa||r.doi)methods.push(['OpenAlex',oaNeighbors]);
 if(r.doi&&direction==='references')methods.push(['Crossref',crNeighbors]);
 if(r.ss||r.doi)methods.push(['Semantic Scholar',ssNeighbors]);
 const warnings=[],results=[];
 for(const [name,fn] of methods){
  if(provider!=='auto'&&provider!=='combined'&&provider!==name)continue;
  try{const val=await fn(r,direction,cap,signal);results.push(val);r=merge(r,val.self);if(provider!=='combined'&&val.items.length)break}
  catch(e){if(signal?.aborted)throw signal.reason;warnings.push(shortErr(e))}
 }
 const all=uniq(results.flatMap(x=>x.items)).sort(comparePapersByCitations);
 const total=Math.max(all.length,...results.map(x=>x.total||0));
 return {self:r,items:all.slice(0,cap),total,limited:total>cap||all.length>cap||results.some(x=>x.more),incomplete:total>all.length&&all.length<cap,warnings,ok:results.length>0};
}
export async function buildGraph(roots,options,signal,fetchNeighbors=neighbors){
 const {depth=2,breadth=50,maxNodes=150,direction='references',provider='auto'}=options;
 const nodes=[],links=[],aliases=new Map(),edgeIds=new Set(),warnings=new Set(),q=[];
 const add=(r,level)=>{
  const old=ids(r).map(k=>aliases.get(k)).find(Boolean);
  if(old){old.paper=merge(old.paper,r);ids(old.paper).forEach(k=>aliases.set(k,old));return old}
  if(nodes.length>=maxNodes)return null;
  const node={id:r.id,paper:r,level,status:level>=depth?'depth limit':'pending',knownChildren:null};nodes.push(node);ids(r).forEach(k=>aliases.set(k,node));q.push(node);return node;
 };
 const rootIds=roots.map(r=>add(r,0)?.id).filter(Boolean);
 let cursor=0;
 while(cursor<q.length){
  if(signal?.aborted)throw signal.reason;
  const batch=q.slice(cursor,cursor+4);cursor+=batch.length;
  const res=await Promise.all(batch.map(async n=>{
   if(n.level>=depth)return null;
   return fetchNeighbors(n.paper,direction,breadth,provider,signal);
  }));
  for(let i=0;i<batch.length;i++){
   const n=batch[i],x=res[i];if(!x)continue;
   n.paper=merge(n.paper,x.self);ids(n.paper).forEach(k=>aliases.set(k,n));n.knownChildren=x.total;
   x.warnings.forEach(w=>warnings.add(w));
   n.status=!x.ok?'unavailable':x.limited?'branch limit':x.incomplete?'partial index':x.items.length?'expanded':'no indexed links';
   for(const child of [...x.items].sort(comparePapersByCitations)){const c=add(child,n.level+1);if(!c){n.status='node limit';continue}const k=n.id+'\0'+c.id;if(!edgeIds.has(k)){links.push({source:n.id,target:c.id});edgeIds.add(k)}}
  }
 }
 return {roots:rootIds,nodes:nodes.map(n=>({...n,paper:clean(n.paper)})),links,warnings:[...warnings],options:{depth,breadth,maxNodes,direction,provider}};
}
