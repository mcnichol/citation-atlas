// Provider values remain separate: no cross-index sums or inferred quality scores.
const finite = value => Number.isFinite(value) ? value : null;
const bool = value => typeof value === 'boolean' ? value : null;
const array = value => Array.isArray(value) ? value : null;
const text = value => typeof value === 'string' && value ? value : null;

export function paperMetrics(source, raw, retrievedAt) {
  const groups = {};
  function add(group, label, value, formula, inputs, note = '') {
    (groups[group] ??= []).push({ label, value: value ?? null, formula, inputs, note });
  }
  const oa = source === 'OpenAlex';
  const ss = source === 'Semantic Scholar';
  const countField = oa ? 'cited_by_count' : ss ? 'citationCount' : 'is-referenced-by-count';
  const referenceField = oa ? 'referenced_works_count' : ss ? 'referenceCount' : 'references-count';
  const year = finite(oa ? raw.publication_year : ss ? raw.year :
    (raw.published || raw.issued)?.['date-parts']?.[0]?.[0]);
  const citations = finite(raw[countField]);
  const retrievalYear = new Date(retrievedAt).getUTCFullYear();
  const years = year !== null && year <= retrievalYear ? retrievalYear - year + 1 : null;
  add('Citation impact', 'Indexed citations', citations, 'Provider field: ' + countField, { [countField]: citations });
  add('Citation impact', 'Indexed references', finite(raw[referenceField]), 'Provider field: ' + referenceField, { [referenceField]: raw[referenceField] ?? null });
  add('Citation impact', 'Citations / calendar year', years && citations !== null ? citations / years : null,
    'Indexed citations ÷ (retrieval UTC year − publication year + 1)', { citations, retrievalYear, publicationYear: year, years },
    'Includes partial publication and retrieval years; not field normalized.');
  if (ss) {
    const influential = finite(raw.influentialCitationCount);
    add('Citation impact', 'Influential citations', influential, 'Provider field: influentialCitationCount', { influentialCitationCount: influential }, 'Semantic Scholar model classification, not a quality score.');
    add('Citation impact', 'Influential citation share', citations > 0 && influential !== null ? 100 * influential / citations : null,
      '100 × influential citations ÷ indexed citations', { citations, influential }, 'Percentage.');
  }
  if (oa) {
    const percentile = finite(raw.citation_normalized_percentile?.value);
    add('Normalized impact', 'Field-weighted citation impact', finite(raw.fwci),
      'OpenAlex: citations received ÷ expected citations for the same type, year and subfield', { fwci: raw.fwci ?? null, type: raw.type ?? null, year, subfield: raw.primary_topic?.subfield ?? null },
      'Provider-computed; expected count and cohort are not returned. See OpenAlex methodology.');
    add('Normalized impact', 'Citation percentile', percentile === null ? null : percentile * 100,
      '100 × OpenAlex citation_normalized_percentile.value', { citation_normalized_percentile: raw.citation_normalized_percentile ?? null },
      'Normalized cohort; underlying cohort records are not returned.');
    const history = array(raw.counts_by_year)?.filter(row => Number.isInteger(row.year) && Number.isFinite(row.cited_by_count)).sort((a,b) => a.year-b.year) ?? null;
    const byYear = new Map((history || []).map(row => [row.year,row.cited_by_count]));
    const recent = byYear.get(retrievalYear - 1) ?? null;
    const previous = byYear.get(retrievalYear - 2) ?? null;
    add('Citation dynamics', 'Last complete year citations', recent, 'Indexed citations in retrieval UTC year − 1', { year: retrievalYear-1, count: recent }, 'Omitted years are unknown, not zero.');
    add('Citation dynamics', 'Annual citation change', recent !== null && previous !== null ? recent - previous : null,
      'Last complete year count − preceding year count', { recent, previous, years: [retrievalYear-1,retrievalYear-2] });
    const peak = history?.filter(row => row.year < retrievalYear).sort((a,b) => b.cited_by_count-a.cited_by_count || a.year-b.year)[0];
    add('Citation dynamics', 'Peak observed complete year', peak?.year ?? null, 'Year with highest available complete-year citation count (earliest on ties)', { history }, 'Only available years, not necessarily lifetime coverage.');
    const authors = array(raw.authorships);
    const institutions = authors ? [...new Set(authors.flatMap(a => (a.institutions || []).map(i => i.id).filter(Boolean)))].sort() : null;
    add('Author and research relationships', 'Indexed institutions', institutions?.length, 'Count of distinct institution IDs in authorships', { institutions }, 'Affiliations of this paper, not citing-paper concentration.');
    add('Author and research relationships', 'Indexed topic labels', array(raw.topics)?.map(t => t.display_name).filter(Boolean).join(', ') || null, 'Provider field: topics[].display_name', { topics: raw.topics ?? null }, 'Paper classification, not downstream disciplinary reach.');
    add('Research transparency', 'Open access', bool(raw.open_access?.is_oa), 'Provider field: open_access.is_oa', { open_access: raw.open_access ?? null });
    add('Research transparency', 'Retraction flag', bool(raw.is_retracted), 'Provider field: is_retracted', { is_retracted: raw.is_retracted ?? null }, 'False is not proof of absence of misconduct.');
    add('Research transparency', 'Work type', text(raw.type), 'Provider field: type', { type: raw.type ?? null });
    return { groups, history, retrievalYear };
  }
  if (ss) {
    add('Research transparency', 'Open access', bool(raw.isOpenAccess), 'Provider field: isOpenAccess', { isOpenAccess: raw.isOpenAccess ?? null });
    add('Research transparency', 'Publication types', array(raw.publicationTypes)?.join(', ') || null, 'Provider field: publicationTypes', { publicationTypes: raw.publicationTypes ?? null });
  } else {
    add('Research transparency', 'Work type', text(raw.type), 'Provider field: type', { type: raw.type ?? null });
    const updates = array(raw['update-to']);
    add('Research transparency', 'Deposited update relationships', updates?.length, 'Count of Crossref update-to records', { 'update-to': updates }, 'Not a complete correction/retraction history.');
  }
  return { groups, history: null, retrievalYear };
}
