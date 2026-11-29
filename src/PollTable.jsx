import { Fragment, useEffect, useState } from 'react';
import { fmt, pct, scoreValue, SortHeading } from './ui.jsx';
import { candidateRegions } from './chart-model.mjs';
import { formatCalendarDay } from './domain.mjs';
import { formatVoteCount, interimCountElection, leadingSupport } from './result-model.mjs';
import './ux-fixes.css';

export function PollTable({ election, title, rows, candidates, officialResult, showNormalized, shownShare, selectedId, officialSelected, sort, onSort, onSortChange, onSelect, onSelectOfficial, onHover, hideResult = false }) {
  const [allCandidatesOpen, setAllCandidatesOpen] = useState(false);
  useEffect(() => { setAllCandidatesOpen(false); }, [election?.id]);
  const preResult = election.phase === 'pre_result';
  const interim = interimCountElection(election);
  const counted = interim || election;
  const resultLabel = interim ? '暫計結果' : '大選結果';
  const maeLabel = interim ? '暫計誤差(MAE)' : '誤差(MAE)';
  const hoverHandlers = point => ({
    onPointerEnter: event => { if (event.pointerType !== 'touch') onHover?.(point); },
    onPointerLeave: () => onHover?.(null),
    onFocusCapture: event => { if (event.target.matches(':focus-visible')) onHover?.(point); },
    onBlurCapture: event => { if (!event.currentTarget.contains(event.relatedTarget)) onHover?.(null); },
  });
  const officialVotes = candidates.map(candidate => counted.result?.votes?.[candidate.id]);
  const officialTotal = officialVotes.every(Number.isFinite) ? officialVotes.reduce((sum, value) => sum + value, 0) : null;
  const allBallotCandidates = counted.candidates;
  const hasExcludedCandidates = allBallotCandidates.length > candidates.length;
  const regions = candidateRegions(election, candidates.map(candidate => candidate.id));
  const candidateCells = (values, originalValues = values) => {
    const maximum = leadingSupport(originalValues) === null ? null : leadingSupport(values);
    return candidates.map((candidate, index) => {
      const leading = maximum !== null && values[index] === maximum;
      return <td className={'number candidate-cell' + (leading ? ' leading-support' : '')} role="cell" key={candidate.id} style={leading ? { backgroundColor: regions[index].fill } : undefined}><span className="compact-cell-label">{candidate.name}</span><span className="cell-value">{fmt(values[index])}<span className="compact-value-unit">%</span></span>{leading && <span className="sr-only">（本列所列候選人中支持度最高）</span>}</td>;
    });
  };
  const maeCell = value => <td className="number mae-cell" role="cell" title="平均絕對誤差（MAE），單位百分點"><span className="compact-cell-label">{maeLabel}</span><span className="cell-value">{fmt(value)}<small className="compact-value-unit">百分點</small></span></td>;
  const extraQuestionIds = row => {
    if (showNormalized) return [];
    const ids = new Set([...(row.poll.questionCandidateSet || []), ...Object.keys(row.poll.shares || {})]);
    for (const candidate of candidates) ids.delete(candidate.id);
    return [...ids];
  };
  const totalColumns = 5 + candidates.length;
  return <>
    <div className="compact-table-sort" role="group" aria-label="民調排序">
      <label>排序<select aria-label="民調排序欄位" value={sort.key} onChange={event => onSortChange({ ...sort, key: event.target.value })}><option value="brand">機構</option><option value="date">調查日期</option><option value="mae" disabled={hideResult}>{maeLabel}</option></select></label>
      <button type="button" aria-label={sort.direction === 'asc' ? '改為降冪排序' : '改為升冪排序'} onClick={() => onSortChange({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}>{sort.direction === 'asc' ? '升冪 ↑' : '降冪 ↓'}</button>
    </div>
    <table className="poll-table" role="table" style={{ '--poll-index-width': `${Math.max(2, String(rows.length).length)}ch` }}>
      <caption className="sr-only">{title}{interim ? '民調與暫計結果，暫計誤差以百分點表示。' : preResult ? '選前民調資料；完整開票結果尚待核對，MAE 留空。' : '民調資料，平均絕對誤差（MAE）是正規化比例的平均絕對誤差，單位百分點。'}</caption>
      <colgroup><col className="index-column" /><col className="institution-column" /><col className="date-column" />{candidates.map(candidate => <col key={candidate.id} />)}<col className="mae-column" /><col className="source-column" /></colgroup>
      <thead role="rowgroup"><tr role="row"><th className="row-index" scope="col">#</th><SortHeading label="機構" name="brand" sort={sort} onSort={onSort} /><SortHeading label="調查日期" name="date" sort={sort} onSort={onSort} />{candidates.map(candidate => <th className="candidate-heading" scope="col" key={candidate.id}>{candidate.name}<small>(%)</small></th>)}<SortHeading label={maeLabel} name="mae" sort={sort} onSort={onSort} disabled={hideResult} /><th scope="col">詳情</th></tr></thead>
      <tbody role="rowgroup">
        {officialResult && <><tr role="row" {...hoverHandlers({ actual: true })} className={'official-result-row' + (officialSelected ? ' selected-row' : '')} data-testid="official-result-row" onClick={() => onSelectOfficial(true)}>
          <td className="row-index" role="cell">—</td>
          <th className="institution-cell" scope="row" role="rowheader">
            <button className="row-select official-result-label" aria-pressed={officialSelected} aria-label={"選取" + resultLabel}>{resultLabel}</button>
            {hasExcludedCandidates && <div className="official-denominator-meta">
              <span className="official-denominator-note">分母：{showNormalized ? `此 ${candidates.length} 人合計` : '全體有效票'}</span>
              <button type="button" className="inline-link official-all-candidates-toggle" aria-expanded={allCandidatesOpen} onClick={event => { event.stopPropagation(); setAllCandidatesOpen(open => !open); }}>{allCandidatesOpen ? '收合全體候選人' : `完整 ${allBallotCandidates.length} 人`}</button>
            </div>}
          </th>
          <td className="date-cell" role="cell"><span className="compact-cell-label">投票日期</span><span>{election.date}</span></td>
          {candidateCells(candidates.map((candidate, index) => !Number.isFinite(officialVotes[index]) ? null : showNormalized ? officialTotal > 0 ? officialVotes[index] / officialTotal * 100 : null : officialResult.rawPercent[candidate.id]))}
          {maeCell(null)}
          <td className="source-cell" role="cell"><button className="row-details text-link" aria-label={"查看" + resultLabel + "詳情與來源"} aria-haspopup="dialog" onClick={event => { event.stopPropagation(); onSelectOfficial(false, { openDetails: true }); }}>詳情</button></td>
        </tr>
        {hasExcludedCandidates && allCandidatesOpen && <tr role="row" className="official-all-candidates-row">
          <td colSpan={totalColumns}>
            <p className="official-all-candidates-summary">全體候選人得票與有效票比例（分母：{interim ? '目前候選人得票合計' : '有效票'} {formatVoteCount(officialResult.total)} 票）</p>
            <ul className="official-all-candidates-list">
              {allBallotCandidates.map(candidate => {
                const votes = counted.result?.votes?.[candidate.id];
                return <li key={candidate.id}><strong>{candidate.name}</strong>{!interim && candidate.elected === true && <span className="candidate-elected">當選</span>}<span>{formatVoteCount(votes)} 票（{pct(officialResult.rawPercent[candidate.id])}）</span></li>;
              })}
            </ul>
          </td>
        </tr>}</>}
        {rows.map((row, index) => {
          const start = formatCalendarDay(row.poll.fieldworkStart);
          const extraIds = extraQuestionIds(row);
          const selectedRow = row.poll.id === selectedId;
          const stripe = (index + (officialResult ? 1 : 0)) % 2 ? 'even-row' : 'odd-row';
          return <Fragment key={row.poll.id}>
            <tr role="row" {...hoverHandlers({ pollId: row.poll.id })} data-poll-id={row.poll.id} onClick={() => onSelect(row.poll.id, true)} className={stripe + (selectedRow ? ' selected-row' : '') + (extraIds.length ? ' has-extra-shares' : '')}>
              <td className="row-index" role="cell">{preResult ? '—' : index + 1}</td>
              <th className="institution-cell" scope="row" role="rowheader"><button className="row-select" aria-pressed={selectedRow} aria-label={row.brand + '，' + (start || '日期未知') + '，定位圖表資料點'}>{row.brand}</button></th>
              <td className="date-cell" role="cell" title={!start ? row.poll.indexDate || row.poll.sourceDateText || undefined : undefined}><span className="compact-cell-label">調查日期</span><span>{start || '日期未知'}{!start && (row.poll.indexDate || row.poll.sourceDateText) && <small>索引 {row.poll.indexDate || row.poll.sourceDateText}</small>}</span></td>
              {candidateCells(candidates.map(candidate => shownShare(row, candidate.id)), candidates.map(candidate => row.poll.shares?.[candidate.id]))}
              {maeCell(hideResult ? null : scoreValue(row.evaluation))}
              <td className="source-cell" role="cell"><button className="row-details text-link" aria-label={'查看' + row.brand + '民調詳情與來源'} aria-haspopup="dialog" onClick={event => { event.stopPropagation(); onSelect(row.poll.id, false, { openDetails: true }); }}>詳情</button></td>
            </tr>
            {extraIds.length > 0 && <tr role="row" className={'poll-extra-shares-row ' + stripe + (selectedRow ? ' selected-extra-row' : '')} onClick={() => onSelect(row.poll.id, true)}>
              <td colSpan={totalColumns}>
                <span className="poll-extra-shares-label">原題另列：</span>
                {extraIds.map((id, itemIndex) => {
                  const name = election.candidates.find(candidate => candidate.id === id)?.name || id;
                  const value = row.poll.shares?.[id];
                  return <span key={id} className="poll-extra-share-item">{itemIndex > 0 ? '、' : ''}{name} {Number.isFinite(value) ? `${fmt(value)}%` : fmt(value)}</span>;
                })}
              </td>
            </tr>}
          </Fragment>;
        })}
      </tbody>
    </table>
  </>;
}
