import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonCache, CACHE_YEAR_MS } from '../cache.mjs';
import { paperMetrics } from '../metrics.mjs';
import { searchPapers, paperProfile, neighbors } from '../scholarly.mjs';
import { networkMetrics } from '../public/network.mjs';

test('disk cache survives reinstantiation; 365-day boundary expires; corrupt entries miss', async t => {
 const directory = await mkdtemp(join(tmpdir(),'atlas-cache-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 let now = Date.parse('2026-01-01T00:00:00Z');
 let calls=0;
 const fetcher=async()=>({count:++calls});
 const cache = new JsonCache(directory,()=>now);
 assert.equal((await cache.getOrFetch('requests','test',fetcher)).value.count,1);
 now += CACHE_YEAR_MS-1;
 const reopened = new JsonCache(directory,()=>now);
 assert.equal((await reopened.getOrFetch('requests','test',fetcher)).value.count,1);
 now++;
 assert.equal(await reopened.read('requests','test'),null);
 assert.equal((await reopened.read('requests','test',{allowExpired:true})).expired,true);
 assert.equal((await reopened.getOrFetch('requests','test',fetcher)).value.count,2);
 await writeFile(reopened.filename('requests','test'),'{');
 assert.equal(await reopened.read('requests','test'),null);
});

test('metrics retain zero, unknown, separate source and retrieval-time formulas',()=>{
 const result = paperMetrics('OpenAlex',{publication_year:2020,cited_by_count:70,fwci:0,citation_normalized_percentile:{value:.9},counts_by_year:[{year:2024,cited_by_count:3},{year:2025,cited_by_count:0},{year:2026,cited_by_count:99}],is_retracted:false},'2026-06-01T00:00:00Z');
 const values=Object.fromEntries(Object.values(result.groups).flat().map(m=>[m.label,m.value]));
 assert.equal(values['Citations / calendar year'],10);
 assert.equal(values['Indexed references'],null);
 assert.equal(values['Field-weighted citation impact'],0);
 assert.equal(values['Citation percentile'],90);
 assert.equal(values['Annual citation change'],-3);
 assert.equal(values['Peak observed complete year'],2024);
 assert.equal(values['Retraction flag'],false);
 const missing=paperMetrics('OpenAlex',{counts_by_year:[{year:2025,cited_by_count:0}]},'2026-06-01T00:00:00Z');
 assert.equal(missing.groups['Citation dynamics'][1].value,null);
});

test('profile reads stored provider snapshots by alias without network; missing-source enrichment and expired fallback',async t=>{
 const directory = await mkdtemp(join(tmpdir(),'atlas-profile-'));
 const previous=process.env.CITATION_ATLAS_CACHE_DIR, oldFetch=globalThis.fetch;
 const oldKey=process.env.OPENALEX_API_KEY;
 process.env.CITATION_ATLAS_CACHE_DIR=directory;
 process.env.OPENALEX_API_KEY='test-secret-not-for-disk';
 t.after(async()=>{
  globalThis.fetch=oldFetch;
  if(previous===undefined)delete process.env.CITATION_ATLAS_CACHE_DIR;else process.env.CITATION_ATLAS_CACHE_DIR=previous;
  if(oldKey===undefined)delete process.env.OPENALEX_API_KEY;else process.env.OPENALEX_API_KEY=oldKey;
  await rm(directory,{recursive:true,force:true});
 });
 const doi='10.9999/atlasfixture';
 const raw={id:'https://openalex.org/W123456789',doi:'https://doi.org/'+doi,title:'Fixture',publication_year:2020,cited_by_count:7,referenced_works_count:0,referenced_works:[],fwci:1.25};
 const calls=[];
 globalThis.fetch=async url=>{
  calls.push(String(url));
  if(String(url).includes('openalex'))return new Response(JSON.stringify(raw));
  if(String(url).includes('crossref'))return new Response(JSON.stringify({message:{DOI:doi,title:['Fixture'],'is-referenced-by-count':5}}));
  return new Response(JSON.stringify({paperId:'a'.repeat(40),externalIds:{DOI:doi},title:'Fixture',citationCount:9,influentialCitationCount:2}));
 };
 const first=await searchPapers('W123456789');
 assert.equal(first.papers[0].citations,7);
 assert.equal(calls.length,1);
 const cached=await paperProfile({doi});
 assert.equal(calls.length,1);
 assert.equal(cached.snapshots[0].raw.fwci,1.25);
 assert.equal(cached.snapshots[0].metrics.groups['Citation impact'][0].value,7);
 assert.equal(cached.snapshots[0].expired,false);
 assert.equal((await searchPapers(doi)).papers[0].title,'Fixture');
 await neighbors(first.papers[0],'references',20,'OpenAlex');
 assert.equal(calls.length,1);
 const enriched=await paperProfile({doi},undefined,true);
 assert.equal(calls.length,3);
 assert.equal(enriched.snapshots.length,3);
 await paperProfile({doi},undefined,true);
 assert.equal(calls.length,3);
 for(const folder of ['requests','papers']) for(const file of await readdir(join(directory,folder))){
  const full=join(directory,folder,file);
  const data=await readFile(full,'utf8');
  assert(!data.includes('test-secret-not-for-disk'));
  const entry=JSON.parse(data);
  entry.retrievedAt='2000-01-01T00:00:00.000Z';
  await writeFile(full,JSON.stringify(entry));
 }
 globalThis.fetch=async()=>{throw Error('fetch failed')};
 const expired=await paperProfile({doi});
 assert.equal(expired.snapshots.length,3);
 assert(expired.snapshots.every(s=>s.expired));
 assert(expired.warnings.length);
});

test('network calculations count unique papers, respect link orientation and conserve PageRank',()=>{
 const nodes=['a','b','c','d'].map(id=>({id}));
 const links=[{source:'a',target:'b'},{source:'a',target:'c'},{source:'b',target:'d'},{source:'c',target:'d'},{source:'d',target:'a'}];
 const graph={nodes,links,options:{direction:'references'}};
 const m=networkMetrics(graph,'a');
 assert.deepEqual(m.cited,['b','c']);assert.deepEqual(m.citing,['d']);
 assert.equal(m.depth,2);assert.equal(m.breadth,2);assert.equal(m.reachable.length,3);
 assert(Math.abs(nodes.reduce((sum,n)=>sum+networkMetrics(graph,n.id).pageRank,0)-1)<1e-9);
 const forward=networkMetrics({...graph,links:links.map(e=>({source:e.target,target:e.source})),options:{direction:'citing'}},'a');
 assert.equal(forward.pageRank,m.pageRank);
});
