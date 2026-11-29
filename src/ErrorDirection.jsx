import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { compareInstitutionBrands } from './institution-model.mjs';
import { DIRECTION_PARTIES, directionComparison, directionLimit, formatDirectionError } from './error-direction.mjs';
import { DirectionChart } from './DirectionChart.jsx';
import { firstPublicSource, IconButton, pollStatusLabel, SourceLink, trapDialogFocus } from './ui.jsx';
import { useElectionDetails } from './use-election-details.mjs';
import './error-direction.css';

const signed = formatDirectionError;

function DirectionElection({ data, point, parties, onOpenElection }) {
  const evidence = useElectionDetails(data, point.electionId, point.poll.status !== 'verified');
  const fullPoll = evidence.details?.polls.find(poll => poll.id === point.pollId);
  const record = fullPoll || point.poll;
  return <li>
    <div className="comparison-election-heading"><h4>{point.election.label}</h4><button type="button" className="text-link" onClick={() => onOpenElection(point.electionId, point.pollId)}>查看這筆民調</button></div>
    <p className="direction-values">{parties.map(party => <span key={party.id}>{party.short} <strong>{signed(point.errors[party.id])}</strong></span>)}<small>百分點</small></p>
    <dl><div><dt>調查結束日</dt><dd>{point.poll.fieldworkEnd || '未知'}</dd></div><div><dt>核實狀態</dt><dd>{point.poll.status === 'verified' || fullPoll ? pollStatusLabel(record) : evidence.error ? '核實狀態暫時無法讀取' : '載入核實狀態…'}</dd></div></dl>
    {evidence.error && <div role="alert"><p>{evidence.error}</p><button type="button" className="button" onClick={evidence.retry}>重試核實資料</button></div>}
    <SourceLink source={firstPublicSource(record)}>查看來源</SourceLink>
  </li>;
}

function DirectionDetails({ data, row, parties, onClose, onOpenElection }) {
  const dialog = useRef(null);
  const heading = useRef(null);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    heading.current.focus({ preventScroll: true });
    return () => {
      if (dialog.current?.open) dialog.current.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={dialog} className="inspector-dialog comparison-dialog" aria-labelledby="direction-detail-title" onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={trapDialogFocus} onClick={event => { if (event.target === event.currentTarget && event.detail < 2) onClose(); }}>
    <header className="inspector-heading"><div><p className="eyebrow">平均誤差方向</p><h2 id="direction-detail-title" ref={heading} tabIndex="-1">{row.brand}</h2></div><IconButton label="關閉機構詳情" onClick={onClose}><X size={22} /></IconButton></header>
    <div className="comparison-detail-body"><p>採計 {row.points.length} 場；正值代表相對高估，負值代表相對低估。</p>
      <p className="direction-values">{parties.map(party => <span key={party.id}>{party.short} <strong>{signed(row.errors[party.id])}</strong></span>)}<small>百分點</small></p>
      <p className="muted">平均數可能因不同場次的正負誤差互相抵銷。</p>
      <section className="comparison-election-section"><h3>逐場採計明細</h3><ul className="comparison-election-list">{row.points.map(point => <DirectionElection key={point.pollId} data={data} point={point} parties={parties} onOpenElection={onOpenElection} />)}</ul></section>
    </div>
  </dialog>;
}

export function ErrorDirection({ data, comparison, kind, within30Days, onKindChange, onWithin30DaysChange, onOpenElection }) {
  const [brandId, setBrandId] = useState(null);
  const result = useMemo(() => directionComparison(data, comparison, kind), [data, comparison, kind]);
  const otherDates = useMemo(() => compareInstitutionBrands(data, { within30Days: !within30Days }), [data, within30Days]);
  const limit = useMemo(() => Math.max(directionLimit(result), directionLimit(directionComparison(data, otherDates, kind))), [data, result, otherDates, kind]);
  const parties = DIRECTION_PARTIES.slice(0, kind === 'two' ? 2 : 3);
  const selected = result.rows.find(row => row.institutionId === brandId);
  useEffect(() => { setBrandId(null); }, [kind, within30Days]);
  useEffect(() => { const close = () => setBrandId(null); window.addEventListener('popstate', close); return () => window.removeEventListener('popstate', close); }, []);
  return <div className="direction-page">
    <div className="direction-controls"><div className="segmented" role="group" aria-label="誤差方向圖型"><button type="button" aria-pressed={kind === 'three'} onClick={() => onKindChange('three')}>藍綠白偏差</button><button type="button" aria-pressed={kind === 'two'} onClick={() => onKindChange('two')}>藍綠偏差</button></div><label><input type="checkbox" checked={within30Days} onChange={event => onWithin30DaysChange(event.target.checked)} />選前 30 天</label></div>
    <p className="direction-intro">每點為品牌在各自採計場次的平均誤差方向。正值代表相對高估，負值代表相對低估，單位為百分點。</p>
    <p className="direction-disclosure">目前共 {result.electionCount} 場選舉、{result.rows.length} 個品牌、{result.pollCount} 筆民調。各品牌場次可能不同，正負誤差可能互相抵銷；少量場次不能用來判定政治立場。</p>
    <div className="direction-layout"><section className="direction-visual" aria-label={kind === 'three' ? '藍綠白平均誤差方向三角圖' : '藍綠平均誤差方向兩人圖'}>
      <DirectionChart key={kind} kind={kind} rows={result.rows} limit={limit} onOpenBrand={setBrandId} />
      {!result.rows.length && <p className="compact-empty">目前沒有符合條件的民調。</p>}
    </section><section className="direction-list" aria-label="品牌平均誤差清單"><h3>品牌平均 <small>{result.rows.length} 家</small></h3><p>點選品牌查看逐場明細。</p><ul>{result.rows.map(row => <li key={row.institutionId}><button type="button" onClick={() => setBrandId(row.institutionId)}><span><strong>{row.brand}</strong><small>{row.points.length} 場</small></span><span className="direction-list-values">{parties.map(party => <span key={party.id}>{party.short} {signed(row.errors[party.id])}</span>)}</span></button></li>)}</ul></section></div>
    <p className="direction-method">各品牌使用各自可採計的選舉，每場等權。選取明示封關民調優先，否則採用較新的可計算民調；來源尚待核實者仍可能納入。調查時間、候選人、方法及調查後選情變化均可能影響差距。</p>
    {selected && <DirectionDetails data={data} row={selected} parties={parties} onClose={() => setBrandId(null)} onOpenElection={onOpenElection} />}
  </div>;
}
