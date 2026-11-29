import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, X } from '@phosphor-icons/react';
import { playbackAtEnd, playbackDate, playbackDay, playbackDaysUntilElection, playbackResultVisible } from './playback-model.mjs';
import { OfficialResult } from './OfficialResult.jsx';
import { formatVoteCount, interimCountElection, officialResultSummary } from './result-model.mjs';
import { pct } from './ui.jsx';

const DAY = 86_400_000;

function dateClusters(timeline, width) {
  const span = timeline.end - timeline.start;
  const usable = Math.max(1, width - 16);
  const clusters = [];
  for (const date of timeline.dates) {
    const x = span ? (date.day - timeline.start) / span * usable : 0;
    let cluster = clusters.at(-1);
    if (!cluster || x - cluster.x >= 22) { cluster = { x, dates: [], count: 0 }; clusters.push(cluster); }
    cluster.dates.push(date);
    cluster.count += date.count;
  }
  return clusters;
}

export function PollPlayback({ election, timeline, playback, onOpen }) {
  const marksRef = useRef(null);
  const [width, setWidth] = useState(300);
  const hasRange = Number.isFinite(timeline.start) && timeline.end > timeline.start;
  useEffect(() => {
    const element = marksRef.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [playback.active, hasRange]);
  const clusters = useMemo(() => Number.isFinite(timeline.start) ? dateClusters(timeline, width) : [], [timeline, width]);
  if (!playback.active) return <div className="playback-entry"><button type="button" className="button playback-open" onClick={onOpen} disabled={!timeline.supported}><Play size={16} weight="fill" />播放民調變化</button>{!timeline.supported && <span className="small muted">目前圖型不支援播放。</span>}</div>;
  const valid = Number.isFinite(timeline.start);
  const day = playbackDay(playback.position ?? timeline.start);
  const span = valid ? (timeline.end - timeline.start) / DAY : 0;
  const value = valid ? Math.max(0, Math.min(span, (day - timeline.start) / DAY)) : 0;
  const daysUntilElection = valid ? playbackDaysUntilElection(election?.date, day) : null;
  const countdown = daysUntilElection === null ? '' : daysUntilElection < 0 ? `投票後 ${-daysUntilElection} 天` : `選舉倒數 ${daysUntilElection} 天`;
  const label = valid ? [playbackDate(day), countdown].filter(Boolean).join('，') : '沒有可播放日期';
  const singleDay = valid && span === 0;
  const finished = playbackAtEnd(timeline, playback);
  return <section className="poll-playback" aria-label="民調時間播放器" data-testid="poll-playback">
    <div className="playback-controls">
      <button type="button" className="button playback-play" onClick={playback.playing ? playback.pause : playback.play} disabled={!valid || span === 0 || finished && playback.settling}>
        {!singleDay && (playback.playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />)}{singleDay ? '單一日期' : playback.playing ? '暫停' : finished ? '重新播放' : '播放'}
      </button>
      <label className="playback-speed">速度<select aria-label="播放速度" value={playback.speed} disabled={!valid || singleDay} onChange={event => playback.setSpeed(Number(event.target.value))}>{[0.1, 0.25, 0.5, 1, 2, 4].map(speed => <option key={speed} value={speed}>{speed}×</option>)}</select></label>
      <strong className="playback-date"><span data-testid="playback-date">{valid ? playbackDate(day) : '無可播放日期'}</span>{countdown && <span className="playback-countdown" data-testid="playback-countdown">{countdown}</span>}</strong>
      <button type="button" className="icon-button playback-close" aria-label="關閉播放器" title="關閉播放器" onClick={playback.close}><X size={18} /></button>
    </div>
    {hasRange ? <>
      <div ref={marksRef} className="playback-marks" aria-hidden="true">{clusters.map((cluster, index) => <span key={index} className={'playback-mark' + (cluster.count > 3 ? ' grouped' : '')} style={{ left: `${8 + cluster.x}px` }} title={cluster.dates.map(date => `${playbackDate(date.day)}：${date.count} 筆`).join('\n')}>{cluster.count > 3 ? cluster.count : Array.from({ length: cluster.count }, (_, i) => <i key={i} />)}</span>)}</div>
      <input className="playback-range" type="range" aria-label="播放日期" aria-valuetext={label} min="0" max={span} step="1" value={value} onPointerDown={playback.pause} onChange={event => playback.seek(timeline.start + Number(event.target.value) * DAY)} />
      <div className="playback-ends"><span>{playbackDate(timeline.start)}</span><span>{playbackDate(timeline.end)}</span></div>
    </> : null}
  </section>;
}

export function PollPlaybackDetails({ election, model, timeline, playback, resultComplete }) {
  if (!playback.active) return null;
  const valid = Number.isFinite(timeline.start);
  const span = valid ? (timeline.end - timeline.start) / DAY : 0;
  const hasCount = resultComplete && Number.isFinite(timeline.resultDay);
  const showCount = playbackResultVisible(timeline, playbackDay(playback.position ?? timeline.start));
  const settling = !playback.playing && playback.settling;
  const chartIds = model?.candidateIds ?? election?.comparisonCandidateIds ?? [];
  const countedElection = hasCount ? (interimCountElection(election) || election) : null;
  const counted = countedElection?.result;
  const partial = countedElection?.phase === 'counting';
  const summary = countedElection ? officialResultSummary(countedElection) : null;
  const countedCandidates = hasCount ? chartIds
    .map(id => election.candidates.find(candidate => candidate.id === id))
    .filter(candidate => candidate && Number.isFinite(counted.votes[candidate.id])) : [];
  const allBallotCandidates = hasCount ? (countedElection?.candidates || election.candidates)
    .filter(candidate => Number.isFinite(counted.votes[candidate.id])) : [];
  const recordLabel = record => {
    const others = model?.kind === 'strip' && model.candidateModes
      ? (record.row.poll.questionCandidateSet || []).filter(id => !model.candidateIds.includes(id)) : [];
    const names = others.map(id => election?.candidates?.find(candidate => candidate.id === id)?.name || id);
    return `${record.row.brand}（${record.label}${names.length ? `；原題另有${names.join('、')}` : ''}）`;
  };
  return <section className="playback-details" aria-label="民調時間回放說明">
    {hasCount && <section key={showCount ? 'result' : 'reserved'} className="playback-count" style={{ visibility: showCount ? 'visible' : 'hidden' }}
      data-concealed={!showCount || undefined} inert={!showCount} aria-hidden={!showCount || undefined} aria-label={partial ? '暫計結果' : '大選結果'}>
      <strong>{partial ? '暫計結果' : '大選結果'}</strong>
      <p>{allBallotCandidates.map(candidate => `${candidate.name}${!partial && candidate.elected === true ? '（當選）' : ''} ${formatVoteCount(counted.votes[candidate.id])} 票（${pct(summary?.rawPercent?.[candidate.id])}）`).join('、')}</p>
      <p className="playback-count-denominator">{partial ? '已送達候選人得票合計' : '全體有效票'} {formatVoteCount(summary?.total)} 票。{!model?.resultHidden && countedCandidates.length < allBallotCandidates.length && countedCandidates.length === chartIds.length ? `圖表結果星號以比較集合（${countedCandidates.map(candidate => candidate.name).join('、')}）合計為 100% 換算。` : ''}</p>
      {countedCandidates.length < chartIds.length && <p className="playback-note">此民調情境包含未列入選票的人選，無法標出這組人選的結果星號。</p>}
      <details key={showCount ? 'visible' : 'concealed'}><summary>查看完整票數與來源</summary>{showCount && <OfficialResult election={election} />}</details>
    </section>}
    {valid && <div className="playback-status">
      <p className="playback-note" data-concealed={settling || undefined}>暫停或播畢後，可用雙指或滑鼠滾輪縮放圖表。</p>
      <p className="playback-note" data-concealed={!settling || undefined} role="status">日期已暫停，圓點正移至目前日期的最新波次。</p>
    </div>}
    {timeline.dates.length > 0 && <details className="playback-dates"><summary>查看各日期民調筆數與日期類型</summary><div className="playback-date-list">{timeline.dates.map(date => <button type="button" key={date.day} onClick={() => playback.seek(date.day)}>{playbackDate(date.day)}<span>{date.count} 筆：{timeline.records.filter(record => record.day === date.day).map(recordLabel).join('、')}</span></button>)}</div></details>}
    {timeline.dates.length > 0 && span === 0 && <p className="playback-note">只有一個播放日期，無法呈現跨日期變化。</p>}
    {!timeline.records.length && <p className="playback-note" role="status">目前篩選沒有可播放的民調。</p>}
    <p className="playback-note">播放日期依序採用調查結束日、開始日、發布日、索引日；不同日期類型不一定接近調查時間。移動只是視覺轉場，不代表兩次調查之間的支持度。</p>
    {(timeline.missingDateCount > 0 || timeline.unplottableCount > 0) && <p className="playback-note">未排入：{[timeline.missingDateCount > 0 && `播放日期未知 ${timeline.missingDateCount} 筆`, timeline.unplottableCount > 0 && `不符合目前繪圖條件 ${timeline.unplottableCount} 筆`].filter(Boolean).join('；')}。</p>}
  </section>;
}
