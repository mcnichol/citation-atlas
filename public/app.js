const $=id=>document.getElementById(id);
const D=d3;
let mode='single',selected=[],graph=null,demo=false,controller=null,searchController=null,fitters=[];
function fitAll(){if(!fitters.length)return;const scale=Math.min(...fitters.map(f=>f.measure()));fitters.forEach(f=>f.fit(scale))}
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const number=n=>n==null?'—':Number(n).toLocaleString();
const short=(s,n=28)=>s.length>n?s.slice(0,n-1)+'…':s;
const safe=s=>{try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}};
const rootMax=()=>mode==='single'?1:4;
function setMode(next){mode=next;$('single').classList.toggle('active',next==='single');$('compare').classList.toggle('active',next==='compare');if(next==='single'&&selected.length>1)selected=selected.slice(0,1);renderSelection()}
$('single').onclick=()=>setMode('single');$('compare').onclick=()=>setMode('compare');
function renderSelection(){
 $('rootCount').textContent=selected.length+' / '+rootMax();$('selected').replaceChildren();
 for(const p of selected){const row=make('div','picked'),content=make('div');content.append(make('strong','',p.title),make('small','',[p.year,p.sources?.join(' / ')].filter(Boolean).join(' · ')));const x=make('button','close','×');x.setAttribute('aria-label','Remove '+p.title);x.onclick=()=>{selected=selected.filter(s=>s.id!==p.id);renderSelection()};row.append(content,x);$('selected').append(row)}
 $('build').disabled=!!controller||selected.length<(mode==='single'?1:2)||selected.some(p=>p.id.startsWith('demo:'));
 $('build').firstChild.textContent=mode==='single'?'Build citation tree ':'Compare citation trees ';
}
$('depth').oninput=()=>$('depthValue').textContent=$('depth').value+' levels';$('breadth').oninput=()=>$('breadthValue').textContent=$('breadth').value;
$('direction').onchange=()=>{document.querySelector('label[for="breadth"]').textContent=$('direction').value==='citing'?'Citing papers per paper':'References per paper';const opt=[...$('provider').options].find(o=>o.value==='Crossref');opt.disabled=$('direction').value==='citing';if(opt.disabled&&$('provider').value==='Crossref')$('provider').value='auto'};
async function api(path,opts){const res=await fetch(path,opts);const data=await res.json();if(!res.ok)throw Error(data.error||'Request failed');return data}
$('searchForm').onsubmit=async e=>{
 e.preventDefault();const query=$('query').value.trim();if(!query)return;
 searchController?.abort();const local=new AbortController();searchController=local;
 $('results').replaceChildren();$('searchStatus').textContent='Searching scholarly indexes…';$('searchStatus').classList.add('working');
 try{
  const data=await api('/api/search?q='+encodeURIComponent(query),{signal:local.signal});
  if(local.signal.aborted)return;
  $('searchStatus').textContent=data.papers.length?data.papers.length+' matches. Select the correct article.'+(data.warnings.length?' Some indexes were unavailable.':''):'No matches. Try the DOI or full article title.'; 
  if(data.warnings.length)$('searchStatus').title=data.warnings.join('\n');
  for(const p of data.papers){const row=make('div','result');row.append(make('strong','',p.title),make('small','',[p.year,p.authors?.slice(0,2).join(', '),p.sources.join(' / ')].filter(Boolean).join(' · ')));if(p.doi)row.append(make('small','',p.doi));const btn=make('button','', 'Select paper');btn.onclick=()=>{
   if(selected.some(x=>x.id.startsWith('demo:')))selected=[];
   if(mode==='single')selected=[p];else if(!selected.some(x=>x.id===p.id)&&selected.length<4)selected.push(p);else if(selected.length>=4){$('searchStatus').textContent='Select at most four papers. Remove one to add another.';return}
   renderSelection();$('results').replaceChildren();$('searchStatus').textContent='Paper selected.';$('query').value='';
  };row.append(btn);$('results').append(row)}
 }catch(err){if(err.name!=='AbortError')$('searchStatus').textContent=err.message}
 finally{if(searchController===local){$('searchStatus').classList.remove('working');searchController=null}}
};
function notice(s){$('notice').hidden=!s;$('notice').textContent=s||''}
$('build').onclick=async()=>{
 if(controller)return;const local=new AbortController();controller=local;renderSelection();$('cancel').hidden=false;notice('Retrieving citation links… This may take a few minutes.');$('graphStatus').textContent='Building…';
 const options={roots:selected,depth:+$('depth').value,breadth:+$('breadth').value,maxNodes:+$('budget').value,direction:$('direction').value,provider:$('provider').value};
 try{const data=await api('/api/graph',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(options),signal:local.signal});if(local.signal.aborted)return;graph=data;demo=false;renderGraph()}
 catch(err){notice(err.name==='AbortError'?'Search cancelled.':err.message);$('graphStatus').textContent=err.name==='AbortError'?'Cancelled':'Request failed'}
 finally{if(controller===local){controller=null;renderSelection();$('cancel').hidden=true}}
};
$('cancel').onclick=()=>controller?.abort();
function adjacency(g){const m=new Map();for(const e of g.links){if(!m.has(e.source))m.set(e.source,[]);m.get(e.source).push(e.target)}return m}
function project(root,adj,nodes,limit){
 const seen=new Set(),levels=new Map();let deepest=0;
 // Breadth-first projection ensures the first occurrence is at shortest root distance.
 const top={id:root,depth:0,children:[]},queue=[top];seen.add(root);levels.set(0,1);
 for(let i=0;i<queue.length;i++){
  const n=queue[i];if(n.depth>=limit)continue;
  for(const id of adj.get(n.id)||[]){if(!nodes.has(id))continue;const repeat=seen.has(id);const c={id,depth:n.depth+1,repeat,children:[]};n.children.push(c);if(!repeat){seen.add(id);queue.push(c);levels.set(c.depth,(levels.get(c.depth)||0)+1);deepest=Math.max(deepest,c.depth)}}
 }
 return {top,seen,deepest,width:Math.max(1,...levels.values())};
}
function details(n,shared,repeat){
 $('detail').hidden=false;const p=n.paper;const body=$('detailBody');body.replaceChildren(make('h3','',p.title));
 const meta=[p.year,p.venue].filter(Boolean).join(' · ');if(meta)body.append(make('p','',meta));
 if(p.authors?.length)body.append(make('p','',p.authors.join(', ')));
 body.append(make('p','', 'Indexed citations: '+number(p.citations)+' · References: '+number(p.references)),make('p','', 'Sources: '+(p.sources?.join(', ')||'Unknown')),make('p','', 'Expansion: '+n.status+(n.knownChildren!=null?' · '+number(n.knownChildren)+' known links':'')));
 if(shared)body.append(make('p','','This paper appears in multiple root networks.'));
 if(repeat)body.append(make('p','','Repeated occurrence; expanded only once per tree.'));
 if(p.doi)body.append(make('p','','DOI: '+p.doi));
 if(p.unresolved)body.append(make('p','','Incomplete reference metadata; a reading link may be unavailable.'));
 const links=make('div','detailsLinks');
 for(const [name,url] of [['Read open-access version ↗',p.openUrl],['Open paper / publisher ↗',p.url],['DOI resolver ↗',p.doi?'https://doi.org/'+p.doi:null],['Find on Google Scholar ↗',demo?null:'https://scholar.google.com/scholar?q='+encodeURIComponent(p.title)]]){if(!safe(url))continue;const a=make('a','',name);a.href=safe(url);a.target='_blank';a.rel='noopener noreferrer';links.append(a)}
 if(demo)body.append(make('p','','Example data is synthetic, not a real bibliographic record.'));body.append(links);
}
$('closeDetail').onclick=()=>$('detail').hidden=true;
function renderGraph(){
 $('detail').hidden=true;const g=graph, nodes=new Map(g.nodes.map(n=>[n.id,n])),adj=adjacency(g),projections=g.roots.map(id=>project(id,adj,nodes,g.options.depth)),occ=new Map();
 projections.forEach(p=>p.seen.forEach(id=>occ.set(id,(occ.get(id)||0)+1)));
 const shared=new Set([...occ].filter(([,v])=>v>1).map(([id])=>id));
 $('viewTitle').textContent=g.roots.length>1?'Citation comparison':'Citation map';
 $('viewSubtitle').textContent=(demo?'Synthetic example · ':'')+(g.options.direction==='citing'?'Incoming citations (cited by)':'Outgoing citations (references)')+' · '+g.options.depth+' levels max · '+g.options.breadth+' links per paper';
 const capped=g.nodes.filter(n=>['branch limit','node limit','unavailable','partial index'].includes(n.status)).length;
 let notes=[];if(demo)notes.push('Illustrative dataset only. Search for a paper to retrieve live scholarly data.');else if(capped||g.warnings.length)notes.push('Partial coverage: '+capped+' papers limited or unavailable. '+g.warnings.join(' · '));if(g.options.provider==='combined')notes.push('Combined sources are deduplicated where identifiers match; missing identifiers can cause duplicates.');
 notice(notes.join('\n'));
 $('stats').hidden=false;$('stats').replaceChildren();const stats=[[g.nodes.length,'Unique papers'],[g.links.length,'Citation links'],[Math.max(...projections.map(p=>p.deepest)),'Observed depth'],[g.roots.length>1?shared.size:projections[0].width,g.roots.length>1?'Shared papers':'Widest level']];
 for(const [value,label] of stats){const cell=make('div','stat');cell.append(make('b','',number(value)),make('span','',label));$('stats').append(cell)}
 const host=$('graphs');host.replaceChildren();host.style.setProperty('--cols',g.roots.length>2?2:g.roots.length);fitters=[];
 for(let i=0;i<projections.length;i++){
  const p=projections[i],rootNode=nodes.get(g.roots[i]),panel=make('div','graphPanel'),head=make('div','panelHead');const title=make('strong','',rootNode.paper.title);title.title=rootNode.paper.title;const meta=make('div');for(const t of [p.seen.size+' papers',p.deepest+' levels','Breadth '+p.width])meta.append(make('span','',t));const panelInfo=make('div','panelInfo');panelInfo.append(title,meta);const zoomBtns=make('div','zoomButtons');const minus=make('button','outline','−'),plus=make('button','outline','+');minus.setAttribute('aria-label','Zoom out '+rootNode.paper.title);plus.setAttribute('aria-label','Zoom in '+rootNode.paper.title);zoomBtns.append(minus,plus);head.append(panelInfo,zoomBtns);panel.append(head);host.append(panel);
  const svg=D.select(panel).append('svg').attr('class','chart').attr('role','img').attr('aria-label','Interactive citation tree for '+rootNode.paper.title);
  const layer=svg.append('g');const hierarchy=D.hierarchy(p.top);D.tree().nodeSize([45,195])(hierarchy);
  const desc=hierarchy.descendants(),minX=D.min(desc,d=>d.x),maxX=D.max(desc,d=>d.x),maxY=D.max(desc,d=>d.y),maxLabel=178;
  const zoom=D.zoom().scaleExtent([.02,4]).on('zoom',e=>layer.attr('transform',e.transform));svg.call(zoom);minus.onclick=()=>svg.call(zoom.scaleBy,1/1.35);plus.onclick=()=>svg.call(zoom.scaleBy,1.35);
  const measure=()=>{const width=svg.node().clientWidth||500,height=svg.node().clientHeight||510,bw=maxY+maxLabel+35,bh=Math.max(65,maxX-minX+70);return Math.max(.02,Math.min(1,(width-20)/bw,(height-16)/bh))};const fit=scale=>{const width=svg.node().clientWidth||500,height=svg.node().clientHeight||510,bw=maxY+maxLabel+35,bh=Math.max(65,maxX-minX+70),x=(width-bw*scale)/2+16*scale,y=(height-bh*scale)/2+(35-minX)*scale;svg.call(zoom.transform,D.zoomIdentity.translate(x,y).scale(scale))};fitters.push({measure,fit});
  layer.selectAll('path').data(hierarchy.links()).join('path').attr('class',d=>'link'+(d.target.data.repeat?' repeat':'')).attr('d',D.linkHorizontal().x(d=>d.y).y(d=>d.x));
  const gs=layer.selectAll('g.node').data(desc).join('g').attr('class','node').attr('transform',d=>'translate('+d.y+','+d.x+')').attr('tabindex',0).attr('role','button').attr('aria-label',d=>nodes.get(d.data.id).paper.title).on('click',(e,d)=>{e.stopPropagation();details(nodes.get(d.data.id),shared.has(d.data.id),d.data.repeat)}).on('keydown',(e,d)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();details(nodes.get(d.data.id),shared.has(d.data.id),d.data.repeat)}});
  gs.append('circle').attr('r',d=>d.depth===0?8:5.5).attr('fill',d=>d.depth===0?'#19786f':d.data.repeat?'white':shared.has(d.data.id)?'#fff4e2':nodes.get(d.data.id).status==='expanded'||nodes.get(d.data.id).status==='no indexed links'?'#e2f1ed':'#e9eeee').attr('stroke',d=>d.depth===0?'#19786f':d.data.repeat?'#98a5ac':shared.has(d.data.id)?'#a65a20':nodes.get(d.data.id).status==='expanded'||nodes.get(d.data.id).status==='no indexed links'?'#75aaa2':'#a3aeae').attr('stroke-width',2).attr('stroke-dasharray',d=>d.data.repeat?'2 2':null);
  gs.append('text').attr('x',12).attr('y',-4).attr('font-weight',d=>d.depth===0?700:500).text(d=>short(nodes.get(d.data.id).paper.title,29));
  gs.append('text').attr('class','year').attr('x',12).attr('y',10).text(d=>{const n=nodes.get(d.data.id);return [n.paper.year,d.data.repeat?'Repeated':shared.has(n.id)?'Shared':n.status==='depth limit'?'Depth limit':n.status==='node limit'?'Node limit':n.status==='branch limit'?'Branch limit':n.status==='unavailable'?'Unavailable':n.status==='partial index'?'Partial index':null].filter(Boolean).join(' · ')});
  gs.append('title').text(d=>nodes.get(d.data.id).paper.title+' · '+nodes.get(d.data.id).status);
 }
 fitAll();
 $('export').disabled=false;$('reset').disabled=false;$('graphStatus').textContent=demo?'Example data':capped?'Partial result':'Graph ready';
}
$('reset').onclick=()=>fitAll();
$('export').onclick=()=>{if(!graph)return;const url=URL.createObjectURL(new Blob([JSON.stringify(graph,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='citation-atlas-graph.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>fitAll(),150)});
async function loadDemo(){
 controller?.abort();searchController?.abort();
 try{const sample=await api('/demo.json');graph=sample;demo=true;$('depth').value=sample.options.depth;$('depth').oninput();$('breadth').value=sample.options.breadth;$('breadth').oninput();setMode('compare');selected=sample.roots.map(id=>sample.nodes.find(n=>n.id===id).paper);$('results').replaceChildren();$('searchStatus').textContent='Example papers selected. Search to replace them.';renderSelection();renderGraph()}catch(e){notice(e.message)}
}
$('demo').onclick=loadDemo;$('emptyDemo').onclick=loadDemo;renderSelection();
