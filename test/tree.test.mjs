import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adjacency, project, pageTree, comparePapersByCitations, PAGE_SIZE } from '../public/tree.mjs';
import { buildGraph } from '../scholarly.mjs';

const paper = (id, citations) => ({ id, title: id, citations, sources: [], raw: {} });

function fixture() {
  const nodes = new Map([['root', { paper: paper('root', 999) }]]);
  const links = [];
  for (let i = 0; i < 34; i++) {
    const id = 'p' + i;
    nodes.set(id, { paper: paper(id, i === 33 ? null : i * 10) });
    links.push({ source: 'root', target: id });
  }
  nodes.set('grandchild', { paper: paper('grandchild', 8) });
  links.push({ source: 'p32', target: 'grandchild' }, { source: 'grandchild', target: 'root' });
  return { nodes, links };
}

test('ranked sibling sets use descending citations and unknown counts last', () => {
  const { nodes, links } = fixture();
  const result = project('root', adjacency({ links }), nodes, 3);
  assert.equal(result.top.children[0].id, 'p32');
  assert.equal(result.top.children[0].ordinal, 1);
  assert.equal(result.top.children.at(-1).id, 'p33');
  assert.equal(result.top.children.at(-1).ordinal, 34);
  assert.equal(result.top.children[0].children[0].children[0].repeat, true);
  assert.equal(comparePapersByCitations(paper('a', 0), paper('b', null)), -1);
});

test('independent pages show at most 15 papers with next/previous ellipses', () => {
  const { nodes, links } = fixture();
  const result = project('root', adjacency({ links }), nodes, 3);
  const first = pageTree(result.top);
  assert.equal(first.children.filter(n => !n.pager).length, PAGE_SIZE);
  assert.equal(first.children.at(-1).remaining, 19);
  const second = pageTree(result.top, new Map([['root', 1]]));
  assert.equal(second.children[0].direction, 'previous');
  assert.equal(second.children[1].ordinal, 16);
  assert.equal(second.children.at(-2).ordinal, 30);
  assert.equal(second.children.at(-1).remaining, 4);
  const last = pageTree(result.top, new Map([['root', 2]]));
  assert.equal(last.children.filter(n => !n.pager).length, 4);
  assert.equal(last.children.at(-1).ordinal, 34);
  assert.equal(result.seen.size, 36);
});

test('node budget gives precedence to more-cited siblings', async () => {
  const root = paper('root', 100);
  const children = [paper('low', 1), paper('unknown', null), paper('high', 1000)];
  const graph = await buildGraph([root], { depth: 1, breadth: 50, maxNodes: 2 }, undefined,
    async r => ({ self: r, items: children, total: children.length, ok: true, warnings: [] }));
  assert.deepEqual(graph.nodes.map(n => n.id), ['root', 'high']);
  assert.equal(graph.nodes[0].status, 'node limit');
});

test('OpenAlex requests citation order before the outgoing reference cap', async () => {
  const { neighbors, fromOA } = await import('../scholarly.mjs');
  const originalFetch = globalThis.fetch;
  const originalCache = process.env.CITATION_ATLAS_CACHE_DIR;
  const directory = await mkdtemp(join(tmpdir(),'atlas-tree-test-'));
  process.env.CITATION_ATLAS_CACHE_DIR = directory;
  const root = fromOA({
    id: 'https://openalex.org/W999991',
    display_name: 'Test root',
    referenced_works: Array.from({ length: 40 }, (_, i) => 'https://openalex.org/W' + (910000 + i)),
    referenced_works_count: 40
  });
  let requested;
  globalThis.fetch = async url => {
    requested = new URL(url);
    return new Response(JSON.stringify({
      results: [
        { id: 'https://openalex.org/W910002', display_name: 'Low', cited_by_count: 5 },
        { id: 'https://openalex.org/W910001', display_name: 'High', cited_by_count: 90 }
      ],
      meta: { count: 40 }
    }));
  };
  try {
    const result = await neighbors(root, 'references', 20, 'OpenAlex');
    assert.equal(requested.searchParams.get('filter'), 'cited_by:W999991');
    assert.equal(requested.searchParams.get('sort'), 'cited_by_count:desc');
    assert.equal(requested.searchParams.get('per_page'), '20');
    assert.deepEqual(result.items.map(p => p.title), ['High', 'Low']);
    assert.equal(result.limited, true);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCache === undefined) delete process.env.CITATION_ATLAS_CACHE_DIR;
    else process.env.CITATION_ATLAS_CACHE_DIR = originalCache;
    await rm(directory,{recursive:true,force:true});
  }
});

test('level totals sum distinct papers at their shortest depth, including hidden pages', () => {
  const { nodes, links } = fixture();
  const result = project('root', adjacency({ links }), nodes, 3);
  assert.deepEqual(result.levelSummaries, [
    { depth: 0, papers: 1, known: 1, unknown: 0, citationSum: 999 },
    { depth: 1, papers: 34, known: 33, unknown: 1, citationSum: 5280 },
    { depth: 2, papers: 1, known: 1, unknown: 0, citationSum: 8 },
    { depth: 3, papers: 0, known: 0, unknown: 0, citationSum: 0 }
  ]);
  const before = JSON.stringify(result.levelSummaries);
  pageTree(result.top, new Map([['root', 2]]));
  assert.equal(JSON.stringify(result.levelSummaries), before);
});

test('a shared or repeated paper is counted once per root', () => {
  const nodes = new Map([
    ['root', { paper: paper('root', 0) }],
    ['a', { paper: paper('a', 20) }],
    ['b', { paper: paper('b', 15) }],
    ['shared', { paper: paper('shared', 500) }]
  ]);
  const links = [
    { source: 'root', target: 'a' }, { source: 'root', target: 'b' },
    { source: 'a', target: 'shared' }, { source: 'b', target: 'shared' },
    { source: 'shared', target: 'a' }
  ];
  const summaries = project('root', adjacency({ links }), nodes, 3).levelSummaries;
  assert.equal(summaries[2].papers, 1);
  assert.equal(summaries[2].citationSum, 500);
  assert.equal(summaries[3].citationSum, 0);
});
