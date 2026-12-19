import { adjacency, project, pageTree, PAGE_SIZE } from './tree.mjs';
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
$('direction').onchange=()=>{document.querySelector('label[for="breadth"]').textContent=$('direction').value==='citing'?'Retrieve citing papers per paper':'Retrieve references per paper';const opt=[...$('provider').options].find(o=>o.value==='Crossref');opt.disabled=$('direction').value==='citing';if(opt.disabled&&$('provider').value==='Crossref')$('provider').value='auto'};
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
// A vertical tree shows one ranked page of siblings per parent. Zoom and page
// state are local to each comparison panel.
function renderPanelTree(svg, projection, nodes, shared, minus, plus, focusRoot) {
  const pages = new Map();
  const layer = svg.append('g');
  // The totals rail stays at a readable screen size as the tree zooms and pans.
  const railWidth = 150;
  const rail = svg.append('g').attr('class', 'level-totals');
  const railBackground = rail.append('rect').attr('class', 'level-totals-background')
    .attr('x', 0).attr('y', 0).attr('width', railWidth);
  const railRows = rail.selectAll('g.level-total')
    .data(projection.levelSummaries, level => level.depth).join('g')
    .attr('class', 'level-total').attr('data-depth', level => level.depth)
    .attr('data-citation-sum', level => level.citationSum)
    .attr('data-paper-count', level => level.papers)
    .attr('data-unknown-count', level => level.unknown)
    .attr('role', 'group')
    .attr('aria-label', level => 'Level ' + level.depth + ': ' + level.papers
      + ' distinct papers, ' + level.citationSum + ' known indexed citations, '
      + level.unknown + ' paper citation counts unavailable');
  railRows.append('text').attr('class', 'level-name').attr('x', 12).attr('y', -16)
    .text(level => level.depth === 0 ? 'ROOT · LEVEL 0' : 'LEVEL ' + level.depth);
  railRows.append('text').attr('class', 'level-sum').attr('x', 12).attr('y', 0)
    .text(level => !level.known && level.unknown ? '— citations' : number(level.citationSum) + ' citations');
  railRows.append('text').attr('class', 'level-meta').attr('x', 12).attr('y', 15)
    .text(level => level.papers + (level.papers === 1 ? ' paper' : ' papers')
      + (level.unknown ? ' · ' + level.unknown + ' unknown' : ''));
  railRows.append('title').text(level => 'Sum of indexed citation counts for distinct papers at '
    + 'their shortest depth, including hidden pages. ' + level.unknown
    + ' paper(s) have unknown counts. This is not a count of distinct citing articles.');

  const layout = D.tree().nodeSize([158, 112]);
  const cardWidth = 142;
  const cardHeight = 66;
  let bounds, hierarchy;
  const verticalLink = D.linkVertical().x(point => point.x).y(point => point.y);
  function updateRail(transform, gap) {
    railBackground.attr('height', svg.node().clientHeight || 510);
    railRows.attr('transform', level => 'translate(0,' + (transform.y + level.depth * gap * transform.k) + ')');
  }
  function semanticZoom(scale, transform = D.zoomTransform(svg.node())) {
    const compact = scale < 0.65;
    layer.classed('compact-tree', compact);
    // In an overview the horizontal scale can be very small. Retain a useful
    // vertical gap so levels and links don't collapse into one narrow strip.
    const gap = Math.max(112, 65 / scale);
    updateRail(transform, gap);
    layer.selectAll('g.node').attr('transform', node =>
      'translate(' + node.x + ',' + node.depth * gap + ')');
    layer.selectAll('path.link').attr('d', link => verticalLink({
      source: { x: link.source.x, y: link.source.depth * gap + cardHeight / 2 },
      target: { x: link.target.x, y: link.target.depth * gap - cardHeight / 2 }
    }));
    layer.selectAll('.node-rank')
      .attr('x', compact ? 0 : -cardWidth / 2 + 8)
      .attr('y', compact ? Math.min(13, 3 / scale) : -17)
      .attr('text-anchor', compact ? 'middle' : 'start')
      .style('font-size', compact ? Math.min(11 / scale, 45) + 'px' : null);
    layer.selectAll('.pager-symbol')
      .attr('y', compact ? Math.min(13, 3 / scale) : -4)
      .style('font-size', compact ? Math.min(20 / scale, 56) + 'px' : null);
  }
  const zoom = D.zoom().scaleExtent([0.015, 4]).on('zoom', event => {
    layer.attr('transform', event.transform);
    semanticZoom(event.transform.k, event.transform);
  });
  svg.call(zoom);
  minus.onclick = () => svg.call(zoom.scaleBy, 1 / 1.35);
  plus.onclick = () => svg.call(zoom.scaleBy, 1.35);
  focusRoot.onclick = () => {
    const width = svg.node().clientWidth || 500;
    // Root-centered readable detail; Fit view restores the ranked overview.
    svg.call(zoom.transform, D.zoomIdentity.translate(railWidth + (width - railWidth) / 2, 52).scale(1));
  };

  function render(anchorKey) {
    const old = hierarchy?.descendants().find(node => node.data.key === anchorKey);
    const transform = D.zoomTransform(svg.node());
    hierarchy = D.hierarchy(pageTree(projection.top, pages));
    layout(hierarchy);
    const descendants = hierarchy.descendants();
    bounds = {
      left: D.min(descendants, node => node.x) - cardWidth / 2 - 18,
      right: D.max(descendants, node => node.x) + cardWidth / 2 + 18,
      top: -cardHeight / 2 - 18,
      bottom: D.max(descendants, node => node.y) + cardHeight / 2 + 18
    };
    layer.selectAll('path.link').data(hierarchy.links(), link => link.target.data.key)
      .join('path')
      .attr('class', link => 'link' + (link.target.data.repeat || link.target.data.pager ? ' repeat' : ''))
      .attr('d', link => verticalLink({
        source: { x: link.source.x, y: link.source.y + cardHeight / 2 },
        target: { x: link.target.x, y: link.target.y - cardHeight / 2 }
      }));

    function activate(node) {
      if (node.data.pager) {
        pages.set(node.data.parentKey, node.data.page);
        render(node.data.parentKey);
        // Put the first newly shown ranked paper where keyboard users can find it.
        const next = layer.selectAll('g.node').filter(d =>
          d.parent?.data.key === node.data.parentKey && !d.data.pager).node();
        next?.focus({ preventScroll: true });
      } else {
        details(nodes.get(node.data.id), shared.has(node.data.id), node.data.repeat);
      }
    }
    function label(node) {
      if (node.data.pager) return (node.data.direction === 'next' ? 'Next' : 'Previous')
        + ' ' + Math.min(PAGE_SIZE, node.data.remaining) + ' papers, '
        + node.data.remaining + ' in this direction';
      const paper = nodes.get(node.data.id).paper;
      return (node.data.ordinal ? 'Rank ' + node.data.ordinal + ': ' : '') + paper.title
        + (paper.citations == null ? ', citation count unknown' : ', ' + number(paper.citations) + ' citations');
    }
    const groups = layer.selectAll('g.node').data(descendants, node => node.data.key)
      .join('g')
      .attr('class', node => {
        if (node.data.pager) return 'node pager';
        const record = nodes.get(node.data.id);
        return 'node paper-node' + (node.depth === 0 ? ' root-node' : '')
          + (shared.has(node.data.id) ? ' shared-node' : '')
          + (node.data.repeat ? ' repeated-node' : '')
          + (!['expanded', 'no indexed links'].includes(record.status) ? ' limited-node' : '');
      })
      .attr('data-rank', node => node.data.ordinal || null)
      .attr('data-paper-id', node => node.data.id || null)
      .attr('data-page-direction', node => node.data.pager ? node.data.direction : null)
      .attr('transform', node => 'translate(' + node.x + ',' + node.y + ')')
      .attr('tabindex', 0).attr('role', 'button').attr('aria-label', label)
      .on('click', (event, node) => { event.stopPropagation(); activate(node); })
      .on('keydown', (event, node) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activate(node);
        }
      });

    groups.each(function(node) {
      const group = D.select(this);
      group.selectAll('*').remove();
      group.append('rect').attr('class', 'node-card').attr('x', -cardWidth / 2)
        .attr('y', -cardHeight / 2).attr('width', cardWidth).attr('height', cardHeight).attr('rx', 8);
      group.append('title').text(label(node));
      if (node.data.pager) {
        group.append('text').attr('class', 'pager-symbol').attr('text-anchor', 'middle')
          .attr('y', -4).text('…');
        group.append('text').attr('class', 'node-meta').attr('text-anchor', 'middle')
          .attr('y', 14).text(node.data.direction === 'next'
            ? 'Next ' + Math.min(PAGE_SIZE, node.data.remaining) + ' · ' + node.data.remaining + ' left'
            : 'Previous ' + Math.min(PAGE_SIZE, node.data.remaining));
        return;
      }
      const record = nodes.get(node.data.id);
      const paper = record.paper;
      group.append('text').attr('class', 'node-rank').attr('x', -cardWidth / 2 + 8).attr('y', -17)
        .text(node.data.ordinal ? '#' + node.data.ordinal : 'ROOT');
      group.append('text').attr('class', 'node-count').attr('x', cardWidth / 2 - 8)
        .attr('text-anchor', 'end').attr('y', -17)
        .text(paper.citations == null ? 'Citations —' : number(paper.citations) + ' cited');
      const words = paper.title.split(/\s+/);
      const lines = [''];
      for (const word of words) {
        const line = lines[lines.length - 1];
        if ((line + ' ' + word).trim().length <= 23) {
          lines[lines.length - 1] = (line + ' ' + word).trim();
        } else if (!line) {
          lines[lines.length - 1] = short(word, 23);
        } else if (lines.length < 2) {
          lines.push(short(word, 23));
        } else {
          lines[1] = short(lines[1] + ' ' + word, 23);
          break;
        }
      }
      group.append('text').attr('class', 'node-title').attr('x', 0)
        .attr('text-anchor', 'middle').attr('y', -2)
        .selectAll('tspan').data(lines).join('tspan')
        .attr('x', 0).attr('dy', (_, index) => index === 0 ? 0 : 12).text(line => line);
      const status = node.data.repeat ? 'Repeated' : shared.has(node.data.id) ? 'Shared'
        : record.status === 'expanded' || record.status === 'no indexed links' ? '' : record.status;
      group.append('text').attr('class', 'node-meta').attr('text-anchor', 'middle').attr('y', 26)
        .text(short([paper.year, status].filter(Boolean).join(' · '), 26));
    });

    semanticZoom(transform.k);
    // Keep the parent fixed on screen when its sibling page changes.
    if (old) {
      const current = descendants.find(node => node.data.key === anchorKey);
      if (current) svg.call(zoom.transform, D.zoomIdentity
        .translate(transform.x + (old.x - current.x) * transform.k,
          transform.y + (old.y - current.y) * transform.k).scale(transform.k));
    }
  }
  render();
  const dimensions = () => ({
    width: svg.node().clientWidth || 500, height: svg.node().clientHeight || 510,
    treeWidth: bounds.right - bounds.left, treeHeight: bounds.bottom - bounds.top
  });
  const measure = () => {
    const { width, height, treeWidth, treeHeight } = dimensions();
    return Math.max(0.015, Math.min(1, (width - railWidth - 12) / treeWidth, (height - 28) / treeHeight));
  };
  const fit = scale => {
    const { width, treeWidth } = dimensions();
    svg.call(zoom.transform, D.zoomIdentity
      .translate(railWidth + (width - railWidth - treeWidth * scale) / 2 - bounds.left * scale, Math.max(33, 6 - bounds.top * scale))
      .scale(scale));
  };
  fitters.push({ measure, fit });
}
function renderGraph(){
 $('detail').hidden=true;const g=graph, nodes=new Map(g.nodes.map(n=>[n.id,n])),adj=adjacency(g),projections=g.roots.map(id=>project(id,adj,nodes,g.options.depth)),occ=new Map();
 projections.forEach(p=>p.seen.forEach(id=>occ.set(id,(occ.get(id)||0)+1)));
 g.levelSummaries=projections.map((p,index)=>({root:g.roots[index],levels:p.levelSummaries}));
 const shared=new Set([...occ].filter(([,v])=>v>1).map(([id])=>id));
 $('viewTitle').textContent=g.roots.length>1?'Citation comparison':'Citation map';
 $('viewSubtitle').textContent=(demo?'Synthetic example · ':'')+(g.options.direction==='citing'?'Incoming citations (cited by)':'Outgoing citations (references)')+' · '+g.options.depth+' levels max · '+g.options.breadth+' retrieved per paper · ranked by citation count · level totals include hidden pages';
 const capped=g.nodes.filter(n=>['branch limit','node limit','unavailable','partial index'].includes(n.status)).length;
 let notes=[];if(demo)notes.push('Illustrative dataset only. Search for a paper to retrieve live scholarly data.');else if(capped||g.warnings.length)notes.push('Partial coverage: '+capped+' papers limited or unavailable. '+g.warnings.join(' · '));if(g.options.provider==='combined')notes.push('Combined sources are deduplicated where identifiers match; missing identifiers can cause duplicates.');
 notice(notes.join('\n'));
 $('stats').hidden=false;$('stats').replaceChildren();const stats=[[g.nodes.length,'Unique papers'],[g.links.length,'Citation links'],[Math.max(...projections.map(p=>p.deepest)),'Observed depth'],[g.roots.length>1?shared.size:projections[0].width,g.roots.length>1?'Shared papers':'Widest level']];
 for(const [value,label] of stats){const cell=make('div','stat');cell.append(make('b','',number(value)),make('span','',label));$('stats').append(cell)}
 const host=$('graphs');host.replaceChildren();host.style.setProperty('--cols',g.roots.length>2?2:g.roots.length);fitters=[];
 for(let i=0;i<projections.length;i++){
  const p=projections[i],rootNode=nodes.get(g.roots[i]),panel=make('div','graphPanel'),head=make('div','panelHead');const title=make('strong','',rootNode.paper.title);title.title=rootNode.paper.title;const meta=make('div');for(const t of [p.seen.size+' papers',p.deepest+' levels','Breadth '+p.width])meta.append(make('span','',t));const panelInfo=make('div','panelInfo');panelInfo.append(title,meta);const zoomBtns=make('div','zoomButtons');const minus=make('button','outline','−'),plus=make('button','outline','+'),focusRoot=make('button','outline','Root');focusRoot.setAttribute('aria-label','Focus root at readable zoom for '+rootNode.paper.title);minus.setAttribute('aria-label','Zoom out '+rootNode.paper.title);plus.setAttribute('aria-label','Zoom in '+rootNode.paper.title);zoomBtns.append(focusRoot,minus,plus);head.append(panelInfo,zoomBtns);panel.append(head);host.append(panel);
  const svg=D.select(panel).append('svg').attr('class','chart').attr('role','img').attr('aria-label','Interactive citation tree for '+rootNode.paper.title);
  renderPanelTree(svg, p, nodes, shared, minus, plus, focusRoot);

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
