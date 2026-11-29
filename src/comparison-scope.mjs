// Which completed elections the cross-election comparison covers: a set of years and one region choice.
import { sortRegionsForDisplay } from './election-navigation.mjs';

export const COMPARISON_MINIMUM_ELECTIONS = 5;
// A narrow scope asks for half of its elections, so one-off brands do not read as a ranking.
export const comparisonMinimum = scopeCount => Math.min(COMPARISON_MINIMUM_ELECTIONS, Math.ceil(scopeCount / 2));
const METRO_REGIONS = ['臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市'];
const isPresidential = election => election.id.endsWith('president');
const yearOf = election => Number(election.year) || Number(election.date?.slice(0, 4)) || 0;

export const COMPARISON_REGION_GROUPS = [
  { value: 'president', label: '總統大選', test: isPresidential },
  { value: 'local', label: '地方選舉（全部縣市）', test: election => !isPresidential(election) },
  { value: 'metro', label: '六都', test: election => !isPresidential(election) && METRO_REGIONS.includes(election.region) },
];

const completed = elections => elections.filter(election => election.phase !== 'pre_result');

function matchesRegion(election, region) {
  if (!region) return true;
  const group = COMPARISON_REGION_GROUPS.find(item => item.value === region);
  return group ? group.test(election) : !isPresidential(election) && election.region === region;
}

export function comparisonRegionOptions(elections) {
  const list = completed(elections);
  return {
    groups: COMPARISON_REGION_GROUPS.filter(group => list.some(group.test)).map(({ value, label }) => ({ value, label })),
    counties: sortRegionsForDisplay([...new Set(list.filter(election => !isPresidential(election)).map(election => election.region))]),
  };
}

/** Every recorded year, newest first; `available` marks years that have an election for the chosen region. */
export function comparisonYearOptions(elections, region = '') {
  const years = new Map();
  for (const election of completed(elections)) {
    const year = yearOf(election);
    const option = years.get(year) || { year, president: false, local: false, available: false };
    option[isPresidential(election) ? 'president' : 'local'] = true;
    option.available ||= matchesRegion(election, region);
    years.set(year, option);
  }
  return [...years.values()].sort((left, right) => right.year - left.year);
}

/** Repair a stored or requested scope so that it always covers at least one election. */
export function normalizeComparisonScope(elections, { years = null, region = '' } = {}) {
  const regions = comparisonRegionOptions(elections);
  const validRegion = regions.groups.some(group => group.value === region) || regions.counties.includes(region) ? region : '';
  const available = comparisonYearOptions(elections, validRegion).filter(option => option.available).map(option => option.year);
  const chosen = Array.isArray(years) ? available.filter(year => years.includes(year)) : [];
  return { years: chosen.length ? chosen : null, region: validRegion };
}

/** From "all", a year narrows to just that year; further years add or remove it. */
export function toggleComparisonYear(elections, { years, region }, year) {
  const next = !years ? [year] : years.includes(year) ? years.filter(item => item !== year) : [...years, year];
  return normalizeComparisonScope(elections, { years: next, region }).years;
}

export function comparisonElections(elections, { years = null, region = '' } = {}) {
  return completed(elections).filter(election => (!years || years.includes(yearOf(election))) && matchesRegion(election, region));
}
