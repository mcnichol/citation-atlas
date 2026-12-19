# Citation Atlas

A local single-page research citation explorer. It uses a plain Node.js HTTP server, vanilla browser JavaScript, and D3.js v7.9.0 (bundled locally). No runtime package installation, frontend framework, database, CDN, Python, or build step is required.

## Run locally

1. Install **Node.js 20.12 or newer** (a current LTS release is recommended).
2. Unzip the archive and open a terminal in the `citation-atlas` directory.
3. Run:

   ```sh
   npm start
   ```

   Or simply run `node server.mjs`.
4. Open **http://localhost:8080** in a browser. Click **Load example** for a synthetic offline demonstration of the graph.

The server listens only on loopback (127.0.0.1). Internet access is required for live scholarly queries. Press Ctrl+C to stop the server.

## API configuration (optional, recommended)

Copy `.env.example` to `.env`, then fill in the keys you have. The server loads this file when started from the project directory. Restart after changing it.

| Variable | Purpose |
| --- | --- |
| `OPENALEX_API_KEY` | Higher query budget; [OpenAlex API](https://help.openalex.org/api/) |
| `SEMANTIC_SCHOLAR_API_KEY` | Authenticated access; [API key information](https://www.semanticscholar.org/product/api) |
| `CROSSREF_MAILTO` | Contact email for Crossref requests; [Crossref REST API](https://api.crossref.org/swagger-ui/index.html) |
| `PORT` | Change the listening port (default 8080) |

API keys stay on the Node server; do not share the .env file. Keys and service quotas are managed by the respective providers. The app also caches successful requests in memory for 30 minutes. Unauthenticated calls may be heavily throttled.

## Explore

- Enter a DOI (e.g., `10.1038/nature14539`), paper title, bibliographic citation, or supported article URL. DOI links, OpenAlex IDs, Semantic Scholar IDs, arXiv IDs/links and PubMed IDs/links have specific resolution paths. Other publisher URLs are best-effort; if they fail, use the article's DOI/title.
- Select the matching article from the search results. A title search may return several plausible matches.
- Choose **References · backward** to map papers cited by the root paper and then papers cited by those papers. Or choose **Cited by · forward** to map papers that cite the root, then papers citing those papers.
- Set recursion depth (1–5), maximum links per expanded paper (1–100) and the global unique-paper budget (10–600 via API; 50–600 in UI). Start small. Click **Build citation tree**.
- The root is at the top of the vertical tree. Siblings are ranked by indexed citation count (highest first, unknown counts last). Each parent shows up to 15 papers at a time; select the ellipsis for the next or previous page. Ranking and pagination operate on the retrieved graph, independently of its retrieval limits. Each depth row shows the sum of available indexed citation counts and the number of distinct papers at their shortest distance from the root, including papers on hidden pages. Repeated papers and cycles do not add to the totals. Missing counts are shown separately; these sums count citation incidences, not distinct citing articles. The JSON export includes per-root level summaries. Drag to pan, scroll to zoom, or click **Fit view**. Select a node for paper metadata and publisher/DOI/open-access links when available. Google Scholar is offered as a search link, not a scraped data source.
- Export the full returned graph, root IDs, papers, links, expansion statuses and limits as JSON.

## Compare

Switch to **Compare**, search for and select 2–4 papers, and choose **Compare citation trees**. The panels use the same depth and per-paper branching settings and initially share a common display scale. Each panel reports unique reachable papers, deepest observed level and widest level (maximum distinct papers at a shortest-path level). Shared papers are marked in amber. The top summary counts the union of unique papers and edges across roots.

The node budget is shared among all roots and applied breadth-first, so a capped graph is not a complete or perfectly balanced sample of each paper's literature. Increase the budget for broader comparisons. A repeated work is expanded only once per root view; subsequent occurrences remain visible as dashed terminal nodes to avoid cycles and exponential visual duplication.

## Sources and limitations

- **Automatic fallback:** prioritize OpenAlex, fall back to Crossref for references and Semantic Scholar for either direction if no indexed links are obtained. Search combines results from available sources. Automatic mode is not an exhaustive union.
- **Combine available indexes:** query all applicable sources for each expanded work and deduplicate known identifiers. This is slower and can consume more API quota. Each provider is limited to the selected fan-out; the merged set is then capped globally per paper.
- **Specific providers:** choose OpenAlex, Semantic Scholar, or Crossref. Crossref only returns deposited references, not lists of papers citing a target.
- OpenAlex lists indexed references and supports a citing-work filter. For both directions, OpenAlex requests descending citation count before applying the branch cap. Other providers may return a bounded subset without citation counts for every reference; retrieved records are sorted and unknown counts appear last.
- Bibliographic records with missing DOI/IDs may be shown as unresolved references. For Crossref references with a known article title but no ID, the server attempts exact normalized title matching with year checks. Some papers remain unidentified; matching is best-effort. It is not a PDF reference parser.
- No scholarly service indexes every reference. Citation counts can differ among providers and may be missing. Displayed depth and breadth represent **observed, bounded coverage**, not definitive research impact. DOI/OpenAlex/Semantic Scholar IDs are used for deduplication when available; aliases learned late or lacking IDs may still produce duplicates.
- Providers may return incomplete pages, throttle requests, require keys, or be offline. The app flags unavailable/limited branches and keeps the partial data. The request timeout is three minutes; reduce settings or configure keys if requests time out. A missing reading URL does not mean a work does not exist. Publisher links may lead to paywalled articles; open-access links are included when indexed.
- Google Scholar is not crawled or scraped; the application uses documented scholarly APIs and provides a Scholar search link for manual discovery.
- No uploaded PDFs are parsed, and arbitrary publisher pages are not fetched/scraped.

## Files

- `server.mjs` — local HTTP API and static asset server
- `scholarly.mjs` — scholarly adapters, record normalization, cache, graph traversal
- `public/index.html`, `public/style.css`, `public/app.js` — vanilla SPA and D3 tree views
- `public/vendor/` — bundled D3 distribution and its license
- `public/demo.json` — clearly labeled synthetic sample graph
- `test/graph.test.mjs` — Node built-in automated tests

Run `npm test` or `node --test` to check normalization, recursion, shared roots, repeated/cyclic references, traversal limits, ranking, pagination and provider failures. No external API calls are required for these tests.

## API endpoints

- `GET /api/search?q=<DOI-or-query>`: returns matching normalized records and provider warnings.
- `POST /api/graph`: accepts `roots` (one to four search records), `depth`, `breadth`, `maxNodes`, `direction` (`references` or `citing`), `provider` (`auto`, `combined`, `OpenAlex`, `Crossref`, or `Semantic Scholar`). Returns graph data and coverage status.

D3.js distribution is included under its ISC license; see `public/vendor/D3-LICENSE.txt`.
