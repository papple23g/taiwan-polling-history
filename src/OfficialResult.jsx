import { pct, SourceLink } from './ui.jsx';
import { formatVoteCount, interimCountElection, officialResultSummary } from './result-model.mjs';

const taiwanTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function CountTime({ value }) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? <time dateTime={value}>{taiwanTime.format(date)}</time> : '時間未知';
}

export function CountProgress({ result, interim = false, details = false, concealed = false }) {
  const progress = result?.countProgress;
  if (!progress) return null;
  const { reportedStations, totalStations, checkedAt, countUpdatedAt, summaryUpdatedAt } = progress;
  const status = result.status === 'verified' ? '開票完成' : !(totalStations > 0) ? '開票進度待確認'
    : reportedStations < totalStations ? '開票中' : '全數送達，票數待核對';
  return <div className="count-progress" data-concealed={concealed || undefined} inert={concealed}>
    <p><strong>{interim ? '暫計結果 · ' : ''}{status}</strong><span>已送達 {formatVoteCount(reportedStations)}／{formatVoteCount(totalStations)} 個投開票所</span>
      {!details && interim && countUpdatedAt && <span>票數更新 <CountTime value={countUpdatedAt} /></span>}{!details && checkedAt && <span>本站核對 <CountTime value={checkedAt} /></span>}
      {!details && <SourceLink source={result.source}>中選會計票</SourceLink>}
    </p>
    {details && <p>{countUpdatedAt && <span>候選人票數更新 <CountTime value={countUpdatedAt} /></span>}{summaryUpdatedAt && <span>選舉概況更新 <CountTime value={summaryUpdatedAt} /></span>}{checkedAt && <span>本站核對 <CountTime value={checkedAt} />（臺灣時間）</span>}</p>}
  </div>;
}

export function ChartOutcome({ election, summary, concealed }) {
  if (!summary?.complete) return null;
  const { candidates, result } = election;
  const counting = election.phase === 'counting';
  const highest = Math.max(...candidates.map(candidate => result.votes[candidate.id]));
  const leaders = counting ? candidates.filter(candidate => result.votes[candidate.id] === highest)
    : candidates.filter(candidate => candidate.elected === true);
  return <details key={concealed ? 'reserved' : 'result'} className="chart-outcome" style={{ visibility: concealed ? 'hidden' : 'visible' }}
    data-concealed={concealed || undefined} inert={concealed} aria-hidden={concealed || undefined}>
    <summary><strong>{counting ? '暫計結果' : '大選結果'}</strong>{leaders.map(candidate =>
      <span key={candidate.id}>{candidate.name}{counting ? '領先' : '當選'}　{formatVoteCount(result.votes[candidate.id])} 票（{pct(summary.rawPercent[candidate.id])}）</span>)}</summary>
    <p>{counting ? '目前已開票數' : '全體有效票'} {formatVoteCount(summary.total)} 票</p>
    <ul>{candidates.map(candidate => <li key={candidate.id}>{candidate.name}　{formatVoteCount(result.votes[candidate.id])} 票（{pct(summary.rawPercent[candidate.id])}）</li>)}</ul>
  </details>;
}

export function OfficialResult({ election }) {
  const counting = interimCountElection(election);
  if (!counting && (election?.phase === 'pre_result' || election?.result?.status !== 'verified')) return null;
  election = counting || election;
  const result = election.result;
  const summary = officialResultSummary(election);
  const ids = election.comparisonCandidateIds || election.candidates.map(c => c.id);
  const selected = ids.map(id => election.candidates.find(c => c.id === id)).filter(Boolean);
  return <section className="official-result">
    <header className="section-heading"><h3>{counting ? '暫計結果' : summary.complete ? '大選結果' : '大選結果（資料不完整）'}</h3></header>
    <CountProgress result={result} interim={Boolean(counting)} details />
    <p className="small muted">{counting ? '目前候選人得票合計' : '有效票'}{summary.totalFrom === 'candidate-sum' ? '（由候選人票數加總）' : ''} {formatVoteCount(summary.total)} 票</p>
    <table className="official-result-table">
      <thead><tr><th>候選人</th><th>得票數</th><th>{counting ? '暫計得票率' : '有效票 %'}</th></tr></thead>
      <tbody>{election.candidates.map(candidate => <tr key={candidate.id}>
        <th scope="row">{candidate.name}{!counting && candidate.elected === true && '（當選）'}</th>
        <td className="number">{formatVoteCount(result.votes?.[candidate.id])}</td>
        <td className="number">{pct(summary.rawPercent[candidate.id])}</td>
      </tr>)}</tbody>
    </table>
    <p className="small muted">本資料比較集合：{selected.map(candidate => candidate.name).join('、')}。比例由官方整數票數重算，缺值不補零。</p>
    {election.notes?.map((note, i) => <p key={i} className="small result-note">{note}</p>)}
    {(result.sources || [result.source]).map((source, i) => <div className="source-item" key={i}><strong>{source?.title}</strong><SourceLink source={source}>{source?.url}</SourceLink></div>)}
  </section>;
}
