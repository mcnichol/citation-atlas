import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildGraph,doiOf,fromOA,merge,fromCR} from '../scholarly.mjs';
const p=(name)=>({id:'oa:'+name,oa:name,title:name,sources:['test'],raw:{}});
const A=p('A'),B=p('B'),C=p('C'),D=p('D');
const data={A:[B,C],B:[D],C:[D],D:[A]};
const fake=async(r)=>({self:r,items:data[r.title]||[],total:(data[r.title]||[]).length,limited:false,warnings:[],ok:true});
test('normalizes DOI and combines identifiers',()=>{
 assert.equal(doiOf('https://doi.org/10.1038/NATURE14539'),'10.1038/nature14539');
 const a=fromOA({id:'https://openalex.org/W123',doi:'https://doi.org/10.1000/xyz',display_name:'Paper',referenced_works:['https://openalex.org/W456']});
 const b=fromCR({DOI:'10.1000/xyz',title:['Paper'],reference:[{DOI:'10.1000/abc'}]});
 const m=merge(a,b);assert.equal(m.id,'doi:10.1000/xyz');assert.deepEqual(m.sources,['OpenAlex','Crossref']);assert.equal(m.raw.cr.length,1);
});
test('traverses with deduplication and preserves cycle edges',async()=>{
 const g=await buildGraph([A],{depth:5,breadth:10,maxNodes:10},undefined,fake);
 assert.equal(g.nodes.length,4);assert.equal(g.links.length,5);assert(g.links.some(e=>e.source===D.id&&e.target===A.id));
});
test('depth cap and overlapping roots',async()=>{
 const g=await buildGraph([A,C],{depth:1,breadth:10,maxNodes:10},undefined,fake);
 assert.deepEqual(g.roots,[A.id,C.id]);assert.equal(g.nodes.length,4);assert.equal(g.links.length,3);assert.equal(g.nodes.find(n=>n.id===D.id).status,'depth limit');
});
test('node cap remains visible',async()=>{
 const g=await buildGraph([A],{depth:3,breadth:10,maxNodes:2},undefined,fake);assert.equal(g.nodes.length,2);assert.equal(g.nodes[0].status,'node limit');
});
test('unavailable provider is not interpreted as no links',async()=>{
 const g=await buildGraph([A],{depth:1,breadth:5,maxNodes:10},undefined,async r=>({self:r,items:[],total:0,warnings:['rate limit'],ok:false}));assert.equal(g.nodes[0].status,'unavailable');assert.deepEqual(g.warnings,['rate limit']);
});
