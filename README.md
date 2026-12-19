# Citation Atlas

A local single-page research citation explorer. It uses a plain Node.js HTTP server, vanilla browser JavaScript, and D3.js v7.9.0 (bundled locally). No runtime package installation, frontend framework, database, CDN, Python, or build step is required.

## Run locally

1. Install **Node.js 20.12 or newer** (a current LTS release is recommended).
2. Clone the repository and open a terminal in the `citation-atlas` directory.
3. Run:

   ```sh
   npm start
   ```

   Or simply run `node server.mjs`.
4. Open **http://localhost:8080** in a browser. Click **Load example** for a synthetic offline demonstration of the graph.

The server listens only on loopback (127.0.0.1). Internet access is required for uncached scholarly queries. Press Ctrl+C to stop the server.

## API configuration (optional, recommended)

Copy `.env.example` to `.env`, then fill in the keys you have. The server loads this file when started from the project directory. Restart after changing it.

| Variable | Purpose |
| --- | --- |
| `OPENALEX_API_KEY` | Higher query budget; [OpenAlex API](https://help.openalex.org/api/) |
| `SEMANTIC_SCHOLAR_API_KEY` | Authenticated access; [API key information](https://www.semanticscholar.org/product/api) |
| `CROSSREF_MAILTO` | Contact email for Crossref requests; [Crossref REST API](https://api.crossref.org/swagger-ui/index.html) |
| `PORT` | Change the listening port (default 8080) |
| `CITATION_ATLAS_CACHE_DIR` | Optional custom directory for JSON snapshots (default: project `data/cache/`) |

API keys stay on the Node server; do not share the .env file. Keys and service quotas are managed by the respective providers. Successful requests and individual paper snapshots are cached on disk for 365 days. Unauthenticated calls may be heavily throttled.

## Explore

- Enter a DOI (e.g., `10.1038/nature14539`), paper title, bibliographic citation, or supported article URL. DOI links, OpenAlex IDs, Semantic Scholar IDs, arXiv IDs/links and PubMed IDs/links have specific resolution paths. Other publisher URLs are best-effort; if they fail, use the article's DOI/title.
- Select the matching article from the search results. A title search may return several plausible matches.
- Choose **References · backward** to map papers cited by the root paper and then papers cited by those papers. Or choose **Cited by · forward** to map papers that cite the root, then papers citing those papers.
- Set recursion depth (1–5), maximum links per expanded paper (1–100) and the global unique-paper budget (10–600 via API; 50–600 in UI). Start small. Click **Build citation tree**.
- The root is at the top of the vertical tree. Siblings are ranked by indexed citation count (highest first, unknown counts last). Each parent shows up to 15 papers at a time; select the ellipsis for the next or previous page. Ranking and pagination operate on the retrieved graph, independently of its retrieval limits. Each depth row shows the sum of available indexed citation counts and the number of distinct papers at their shortest distance from the root, including papers on hidden pages. Repeated papers and cycles do not add to the totals. Missing counts are shown separately; these sums count citation incidences, not distinct citing articles. The JSON export includes per-root level summaries. Drag to pan, scroll to zoom, or click **Fit view**. Select a node for a long-form paper analysis and publisher/DOI/open-access links when available. Google Scholar is offered as a search link, not a scraped data source.
- Export the full returned graph, root IDs, papers, links, expansion statuses and limits as JSON.

## Paper analysis

Select a paper node (or **View analysis** on a search result) to open a full-length report without losing the tree position. The sections cover citation impact, annual citation dynamics, field-normalized impact, observed network structure, author/research relationships, citation context, transparency, and original provider records.

- Citation counts remain separate by provider. Citation counts per calendar year use the provider count divided by inclusive calendar years from publication through retrieval; partial years are included. OpenAlex provides normalized impact, percentile, and available annual counts. The annual change is the difference between the last two complete available consecutive years; a missing year is unknown. Semantic Scholar provides influential-citation counts and shares where available.
- Local graph metrics describe unique citing/cited neighbors, reachability in the selected traversal direction, maximum shortest-path depth, maximum level width, and PageRank (citing-to-cited edges, damping 0.85, 60 iterations). They are recomputed from the current bounded graph, not treated as global statistics.
- OpenAlex institution/topic classifications, open access and retraction flags, Semantic Scholar publication types and Crossref deposited updates are surfaced when returned. These do not establish research rigor or quality. Citation intent, self-citation, disciplinary propagation, betweenness, replication, data/code and full-text assessment are not implemented.
- Each metric has expandable **Formula & inputs** with original provider values, methodology and limitations. Provider-defined metrics such as FWCI cannot be independently reproduced from a single work response because the reference population is not exposed. Links to provider methodology, raw JSON, timestamps and report JSON export are provided. Null and zero remain distinct. There is no composite quality score.
- **Look up missing or expired indexes** explicitly requests provider records that are not already fresh, if identifiers permit; a fresh provider record is never requested again simply because the report was opened.

## Local JSON cache

No database is required. The default directory is `data/cache/` (ignored by Git).

- `requests/`: successful scholarly API response snapshots keyed by the request URL without API keys or contact email. Citation-list and search results are separate cache entries because their parameters affect contents.
- `papers/`: individual provider snapshots indexed by DOI, OpenAlex ID or Semantic Scholar ID as available. Each JSON file contains `key`, UTC ISO 8601 `retrievedAt`, and `value` (provider, normalized paper, raw provider record, calculated metrics and formulas). Aliases can share duplicate snapshots.
- A snapshot is fresh for exactly **365 × 24 hours** after retrieval. Fresh entries survive server restarts and are read without network access. Reads do not advance the timestamp. Expired entries trigger a refresh on demand; if a paper refresh fails, its previous snapshot is shown as expired. Uncached queries and citation-list parameters still require network access. Successful empty responses are cached; failures are not.
- Cache writes use temporary files and atomic renames. There is no automatic pruning; stop the server and remove the cache directory to clear stored data. The cache may grow with large searches; it contains research queries and scholarly data, not service credentials. Do not commit or share it inadvertently.
- Graph-local calculated metrics use the current graph rather than a separate one-year lifetime; graph and report JSON exports preserve those inputs and values.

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
- `scholarly.mjs` — scholarly adapters, record normalization, snapshot lookup, graph traversal
- `cache.mjs`, `metrics.mjs` — persistent JSON storage and provider-specific metric definitions
- `public/profile.js`, `public/network.mjs` — paper report and graph-local metrics
- `public/index.html`, `public/style.css`, `public/app.js` — vanilla SPA and D3 tree views
- `public/vendor/` — bundled D3 distribution and its license
- `public/demo.json` — clearly labeled synthetic sample graph
- `test/graph.test.mjs` — Node built-in automated tests

Run `npm test` or `node --test` to check normalization, recursion, shared roots, repeated/cyclic references, traversal limits, ranking, pagination and provider failures. No external API calls are required for these tests.

## API endpoints

- `GET /api/search?q=<DOI-or-query>`: returns matching normalized records and provider warnings.
- `GET /api/paper?doi=<doi>` (or `oa` / `ss`): returns per-provider raw snapshots, metric definitions and retrieval timestamps. Optional `includeMissing=true` queries missing/expired applicable providers.
- `POST /api/graph`: accepts `roots` (one to four search records), `depth`, `breadth`, `maxNodes`, `direction` (`references` or `citing`), `provider` (`auto`, `combined`, `OpenAlex`, `Crossref`, or `Semantic Scholar`). Returns graph data and coverage status.

D3.js distribution is included under its ISC license; see `public/vendor/D3-LICENSE.txt`.
