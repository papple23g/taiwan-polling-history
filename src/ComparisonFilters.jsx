import { comparisonRegionOptions, comparisonYearOptions, normalizeComparisonScope, toggleComparisonYear } from './comparison-scope.mjs';

const kindLabel = option => option.president && option.local ? '全部' : option.president ? '總統' : '地方';

export function ComparisonFilters({ elections, years, region, within30Days, minimumFiveElections, minimum, scopeCount, shownCount, totalCount, onScopeChange, onWithin30DaysChange, onMinimumChange }) {
  const regions = comparisonRegionOptions(elections);
  const scope = { years, region };
  const narrowed = Boolean(years || region);
  const hidden = totalCount - shownCount;
  return <div className="comparison-filters" role="group" aria-label="跨場比較篩選">
    <div className="comparison-filter-years">
      <span className="comparison-filter-label" id="comparison-years-label">年度<small>可複選</small></span>
      <div className="comparison-years" role="group" aria-labelledby="comparison-years-label">
        <button type="button" aria-pressed={!years} onClick={() => onScopeChange({ years: null, region })}>全部</button>
        {comparisonYearOptions(elections, region).map(option => <button key={option.year} type="button" disabled={!option.available}
          aria-pressed={Boolean(years?.includes(option.year))} title={option.available ? undefined : '所選選舉當年沒有舉行'}
          onClick={() => onScopeChange({ years: toggleComparisonYear(elections, scope, option.year), region })}>
          {option.year}<small>{option.available ? kindLabel(option) : '無'}</small></button>)}
      </div>
    </div>
    <div className="comparison-filter-options">
      <label className="comparison-region"><span>選舉</span>
        <select value={region} onChange={event => onScopeChange(normalizeComparisonScope(elections, { years, region: event.target.value }))}>
          <option value="">全部選舉</option>
          <optgroup label="類型">{regions.groups.map(group => <option key={group.value} value={group.value}>{group.label}</option>)}</optgroup>
          <optgroup label="單一縣市">{regions.counties.map(county => <option key={county} value={county}>{county}</option>)}</optgroup>
        </select>
      </label>
      <label><input type="checkbox" checked={within30Days} onChange={event => onWithin30DaysChange(event.target.checked)} />選前 30 天</label>
      <label><input type="checkbox" checked={minimumFiveElections} onChange={event => onMinimumChange(event.target.checked)} />採計至少 {minimum} 場</label>
    </div>
    <p className="comparison-summary">
      <span role="status">共 {scopeCount} 場選舉，列出 {shownCount}／{totalCount} 個機構{hidden > 0 && `（另 ${hidden} 個採計不到 ${minimum} 場）`}
        {scopeCount === 1 && '；只有 1 場時，數字是單場誤差'}</span>
      {narrowed && <span className="comparison-summary-actions">
        {hidden > 0 && <button type="button" className="inline-link" onClick={() => onMinimumChange(false)}>顯示全部機構</button>}
        <button type="button" className="inline-link" onClick={() => onScopeChange({ years: null, region: '' })}>重設範圍</button>
      </span>}
    </p>
  </div>;
}
