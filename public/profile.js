import { networkMetrics } from './network.mjs';

const dialog = document.getElementById('paperProfile');
const content = document.getElementById('profileContent');
const status = document.getElementById('profileStatus');
let request, exportData, previousFocus;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function display(value) {
  if (value == null) return 'Not available';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return value.toLocaleString(undefined, {maximumFractionDigits: 4});
  return String(value);
}
function link(label, value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const a = el('a', 'outline', label);
    a.href = url.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  } catch { return null; }
}
function disclosure(label, data) {
  const details = el('details', 'profileDisclosure');
  details.append(el('summary', '', label), el('pre', '', JSON.stringify(data, null, 2)));
  return details;
}
function section(id, title, note) {
  const node = el('section', 'profileSection');
  node.id = 'profile-' + id;
  node.append(el('h2', '', title));
  if (note) node.append(el('p', 'profileNote', note));
  return node;
}
const groupNames = [
  ['impact', 'Citation impact'], ['dynamics', 'Citation dynamics'],
  ['normalized', 'Normalized impact'], ['network', 'Network structure'],
  ['relationships', 'Author and research relationships'], ['context', 'Citation context'],
  ['transparency', 'Research transparency'], ['data', 'Sources and raw data']
];
function metricCard(metric, source, retrievedAt) {
  const card = el('article', 'metricCard');
  card.append(el('div', 'metricLabel', metric.label), el('div', 'metricValue', display(metric.value)),
    el('p', 'metricSource', [source, retrievedAt ? retrievedAt.slice(0,10)+' UTC' : 'Current graph'].join(' · ')));
  const details = el('details', 'profileDisclosure');
  details.append(el('summary', '', 'Formula & inputs'), el('p', '', metric.formula));
  if (metric.note) details.append(el('p', 'profileNote', metric.note));
  details.append(el('pre', '', JSON.stringify(metric.inputs, null, 2)));
  card.append(details);
  return card;
}
function appendMetricGrid(target, metrics) {
  const grid = el('div', 'metricGrid');
  for (const m of metrics) grid.append(metricCard(m.metric, m.source, m.retrievedAt));
  target.append(grid);
}
function historyChart(parent, snapshot) {
  const rows = snapshot.metrics.history;
  if (!rows?.length) return;
  const chart = el('div', 'historyChart');
  chart.append(el('h3', '', 'Annual indexed citations'), el('p', 'profileNote', 'OpenAlex · available years only. The retrieval year may be incomplete.'));
  const width = 690, height = 225, margin = {left: 55, right: 15, top: 15, bottom: 37};
  const svg = d3.select(chart).append('svg').attr('viewBox', [0,0,width,height])
    .attr('role', 'img').attr('aria-label', 'Bar chart of annual indexed citations from OpenAlex');
  const x = d3.scaleBand().domain(rows.map(r => r.year)).range([margin.left,width-margin.right]).padding(.22);
  const y = d3.scaleLinear().domain([0,Math.max(1,d3.max(rows,r=>r.cited_by_count))]).nice().range([height-margin.bottom,margin.top]);
  svg.append('g').attr('transform', 'translate(0,'+(height-margin.bottom)+')').call(d3.axisBottom(x).tickValues(x.domain().filter((_,i)=>i%Math.ceil(rows.length/12)===0)));
  svg.append('g').attr('transform','translate('+margin.left+',0)').call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('~s')));
  svg.selectAll('rect').data(rows).join('rect').attr('x',r=>x(r.year)).attr('y',r=>y(r.cited_by_count))
    .attr('width',x.bandwidth()).attr('height',r=>y(0)-y(r.cited_by_count))
    .attr('fill',r=>r.year===snapshot.metrics.retrievalYear?'#a6c7c1':'#19786f')
    .append('title').text(r=>r.year+': '+r.cited_by_count+' citations');
  chart.append(disclosure('Annual counts as JSON', rows));
  parent.append(chart);
}
function graphCards(network, graph) {
  if (!network) return [];
  const names = new Map(graph.nodes.map(n => [n.id, n.paper.title]));
  const records = ids => ids.map(id => ({id,title:names.get(id)}));
  const item = (label,value,formula,inputs,note='') => ({metric:{label,value,formula,inputs,note},source:'Observed graph'});
  return [
    item('Observed citing papers',network.citing.length,'Count of unique citing neighbors (excluding self-loops)',records(network.citing)),
    item('Observed cited papers',network.cited.length,'Count of unique referenced neighbors (excluding self-loops)',records(network.cited)),
    item('Reachable papers',network.reachable.length,'Count of unique reachable papers in traversal direction, excluding selected paper',records(network.reachable),network.direction==='citing'?'Forward citations':'Backward references'),
    item('Observed depth',network.depth,'Maximum shortest-path distance from paper',network.levels),
    item('Observed breadth',network.breadth,'Largest number of distinct papers at one shortest-path depth',network.levels),
    item('PageRank',network.pageRank,'60 iterations, damping 0.85; rank flows from citing to cited papers, redistributing dangling rank uniformly', {nodes:network.nodes,edges:network.edges,direction:network.direction,damping:network.damping,iterations:network.iterations},'Computed on this bounded graph only.')
  ];
}
function render(paper, record, graph, demo, response, network) {
  content.replaceChildren();
  const snapshots = response.snapshots || [];
  const header = el('header', 'profileHero');
  header.append(el('p','profileKicker', demo ? 'Synthetic example' : 'Paper analysis'),
    el('h1','',paper.title), el('p','profileMeta',[paper.year,paper.venue,paper.doi].filter(Boolean).join(' · ')));
  if (paper.authors?.length) header.append(el('p','profileAuthors',paper.authors.join(', ')));
  const links = el('div','profileLinks');
  for (const [name,url] of [['Read open access',paper.openUrl],['Publisher / paper',paper.url],['DOI resolver',paper.doi?'https://doi.org/'+paper.doi:null],['Google Scholar',!demo?'https://scholar.google.com/scholar?q='+encodeURIComponent(paper.title):null]]) {
    const a = link(name,url);
    if (a) links.append(a);
  }
  header.append(links);
  const stats = el('div','profileStats');
  for (const [value,label] of [[paper.citations,graph?'Graph citation count':'Selected record citations'],[paper.references,graph?'Graph reference count':'Selected record references'],[network?.depth,'Observed depth'],[network?.reachable.length,'Reachable papers']]) {
    const block = el('div','profileStat');
    block.append(el('strong','',display(value)),el('span','',label));
    stats.append(block);
  }
  header.append(stats,el('p','profileNote',graph?'Graph counts reflect the selected record at graph creation; provider snapshots below can differ.':'Counts above reflect the search result; individual provider snapshots below can differ.'));
  content.append(header);
  const nav = el('nav','profileNav');
  nav.setAttribute('aria-label','Paper report sections');
  for (const [id,title] of groupNames) {
    const a = el('a','',title);
    a.href = '#profile-'+id;
    a.onclick = e => { e.preventDefault(); document.getElementById('profile-'+id)?.scrollIntoView({behavior:'smooth',block:'start'}); };
    nav.append(a);
  }
  content.append(nav);
  const unavailable = {
    impact:'No indexed provider snapshot is available. Counts on the graph may be incomplete.',
    dynamics:'Annual citation history is not available from the saved provider records.',
    normalized:'No field-normalized citation metrics are available from the saved provider records.',
    relationships:'Authorship relationships and topic classifications are not available from the saved records.',
    context:'Supporting, contrasting, mentioning, replication and methodological-use classifications are not retrieved. Influential citation counts do not establish citation intent.',
    transparency:'No transparency metadata is available from the saved records. Full-text rigor, reproducibility, data/code availability and conflicts of interest require separate evidence.'
  };
  for (const [id,title] of groupNames) {
    const area = section(id,title,id==='network'?'Statistics describe this retrieved graph, not the entire citation universe.':undefined);
    const metrics = snapshots.flatMap(s => (s.metrics?.groups?.[title] || []).map(metric=>({metric,source:s.source+(s.expired?' (expired)':''),retrievedAt:s.retrievedAt})));
    if (id==='network') {
      if (network) {
        appendMetricGrid(area,graphCards(network,graph));
        area.append(el('p','profileNote','Betweenness, disciplinary diversity, co-citation and bibliographic coupling are not calculated in this version.'));
      } else area.append(el('p','profileNote','Build a citation tree to calculate observed network statistics.'));
    } else if (id==='data') {
      area.append(el('p','profileNote',demo?'This example never makes a provider request.':'Successful provider responses are saved locally for 365 days; viewing a fresh paper snapshot does not trigger a new network request. Expired snapshots are labeled if refresh fails.'));
      if (record) area.append(disclosure('Selected graph record',record));
      for (const s of snapshots) {
        const wrap = el('article','sourceCard');
        wrap.append(el('h3','',s.source),el('p','profileNote','Retrieved '+s.retrievedAt+(s.expired?' · Expired':' · Within cache window')),disclosure('Full provider record (JSON)',s.raw),disclosure('Metric values, formulas and inputs (JSON)',s.metrics));
        const docs = link('Provider methodology',s.source==='OpenAlex'?'https://help.openalex.org/data/works/citations/':s.source==='Semantic Scholar'?'https://api.semanticscholar.org/api-docs/':'https://api.crossref.org/swagger-ui/index.html');
        if (docs) wrap.append(docs);
        area.append(wrap);
      }
      const identities = [paper,...snapshots.map(s=>s.paper)];
      const known = new Set(snapshots.filter(s=>!s.expired).map(s=>s.source));
      const canLookup = identities.some(p=>p.doi) ? known.size<3
        : identities.some(p=>p.oa) && !known.has('OpenAlex') || identities.some(p=>p.ss) && !known.has('Semantic Scholar');
      if (!demo && canLookup) {
        const lookup = el('button','outline','Look up missing or expired indexes');
        lookup.onclick = () => openProfile(paper,{record,graph,demo,includeMissing:true});
        area.append(lookup,el('p','profileNote','Only indexes without a fresh snapshot are contacted.'));
      }
      if (!snapshots.length) area.append(el('p','profileNote','No provider snapshots found.'));
      if (graph && network) area.append(disclosure('Graph inputs: nodes, links, direction and limits',{nodes:graph.nodes,links:graph.links,options:graph.options}));
    } else {
      if (id==='dynamics') for (const s of snapshots.filter(s=>s.metrics?.history?.length)) historyChart(area,s);
      if (metrics.length) appendMetricGrid(area,metrics);
      else area.append(el('p','profileNote',unavailable[id] || 'Not available.'));
      if (id==='relationships') area.append(el('p','profileNote','Self-citation rates, recurring co-authorship and citing-institution concentration are not computed.'));
      if (id==='transparency' && metrics.length) area.append(el('p','profileNote','Study rigor, reproducibility, data/code, preregistration and conflicts of interest are not assessed by these bibliographic flags.'));
    }
    content.append(area);
  }
  exportData = {paper,record,snapshots,network,graphMetrics:graphCards(network,graph),graphOptions:graph?.options ?? null,demo,warnings:response.warnings || []};
  document.getElementById('profileExport').disabled = false;
}
export async function openProfile(paper, {record=null,graph=null,demo=false,includeMissing=false}={}) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  if (!dialog.open) { previousFocus = document.activeElement; dialog.showModal(); }
  const network = networkMetrics(graph,paper.id);
  render(paper,record,graph,demo,{snapshots:[]},network);
  dialog.scrollTop = 0;
  status.textContent = demo?'Example data · no network requests': 'Checking local paper snapshots…';
  if (demo || !(paper.doi||paper.oa||paper.ss)) {
    status.textContent = demo?'Synthetic example · network metrics only':'Unresolved paper · no indexed ID';
    return;
  }
  try {
    const params = new URLSearchParams();
    for (const key of ['doi','oa','ss']) if (paper[key]) params.set(key,paper[key]);
    if (includeMissing) params.set('includeMissing','true');
    const result = await fetch('/api/paper?'+params,{signal:controller.signal});
    const response = await result.json();
    if (!result.ok) throw Error(response.error||'Paper profile unavailable');
    if (controller.signal.aborted) return;
    // Keep the existing scroll position if the user started reading while loading.
    const scroll = dialog.scrollTop;
    render(paper,record,graph,demo,response,network);
    dialog.scrollTop = scroll;
    status.textContent = response.snapshots.length ? response.snapshots.length+' provider snapshot(s)'+(response.snapshots.some(s=>s.expired)?' · Expired data':' · Within 365-day cache window') : 'No provider snapshots available';
    if (response.warnings.length) status.textContent += ' · '+response.warnings.join(' · ');
  } catch (error) {
    if (!controller.signal.aborted) status.textContent = error.message;
  }
}
document.getElementById('profileClose').onclick = () => dialog.close();
dialog.addEventListener('close',()=>{
  request?.abort();
  previousFocus?.focus();
});
document.getElementById('profileExport').onclick = () => {
  if (!exportData) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportData,null,2)],{type:'application/json'}));
  const a = el('a'); a.href=url; a.download='citation-atlas-paper.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
