import { CaretDown, Table } from '@phosphor-icons/react';
import { fmt, pct, reasonLabel, scoreValue, SourceLink } from './ui.jsx';
import { CountProgress, OfficialResult } from './OfficialResult.jsx';
import { interimCountElection } from './result-model.mjs';
import { VerificationEvidence } from './VerificationEvidence.jsx';

export function Detail({ row, election, institution, officialSelected, hideResult = false }) {
  const interim = Boolean(interimCountElection(election));
  const preResult = election?.phase === 'pre_result' && !interim;
  if (officialSelected && !hideResult) return <section className="detail" aria-label="官方選舉結果詳情" data-testid="official-result-detail"><OfficialResult election={election} /></section>;
  if (!row) return <section className="detail" aria-label="民調計算詳情"><div className="detail-empty"><Table size={25} weight="light" /><h3>{preResult ? '選取一筆民調查看調查詳情' : '選取一筆民調查看計算詳情'}</h3>{preResult && <p>完整開票結果核對後才計算平均絕對誤差（MAE）。</p>}<p>點表格中的「詳情」查看調查與來源網址。點列內其他位置可選取並定位圖表資料點。</p></div>{!hideResult && election?.result?.status === 'verified' && <details className="metadata"><summary>官方選舉結果與來源</summary><OfficialResult election={election} /></details>}</section>;
  const { poll, evaluation: ev } = row;
  const matched = ev.candidateIds?.length ? ev.candidateIds : election.comparisonCandidateIds || election.candidates.map(c => c.id);
  const compared = matched.map(id => election.candidates.find(c => c.id === id)).filter(Boolean);
  const excluded = election.candidates.filter(c => !matched.includes(c.id));
  for (const id of poll.questionCandidateSet || []) {
    if (!election.candidates.some(candidate => candidate.id === id) && !excluded.some(candidate => candidate.id === id)) {
      excluded.push({ id, name: id });
    }
  }
  const surveyMetadata = [
    ['民調品牌（歸戶）', row.brand], ['原收錄品牌', institution?.brand],
    ['委託者', poll.commissioner], ['出資者', poll.funder], ['原始執行者', poll.executor], ['設計分析', poll.designAndAnalysis],
    ['原機構 ID', poll.institutionId], ['民調 ID', poll.id],
    ['報告刊載樣本', poll.sampleSize?.toLocaleString('zh-TW')], ['支持題樣本', poll.sampleSizeSupportQuestion?.toLocaleString('zh-TW')],
    ['全調查／跨市總樣本', poll.surveyTotalSampleSize?.toLocaleString('zh-TW')],
    ['其他回答細項', poll.otherResponses && Object.entries(poll.otherResponses).map(([label, value]) => `${label} ${value == null ? '未載' : `${value}%`}`).join('；')],
    ['調查方式', poll.method], ['調查母體', poll.population], ['抽樣框', poll.samplingFrame], ['加權方式', poll.weighting], ['支持度分母', poll.supportDenominator],
    ['報告刊載誤差', poll.reportedMarginOfError == null ? null : `±${poll.reportedMarginOfError} 百分點`],
    ['報告信心水準', poll.reportedConfidenceLevel == null ? null : `${poll.reportedConfidenceLevel * 100}%`],
  ];
  const sum = values => matched.length > 0 && matched.every(id => Number.isFinite(values?.[id])) ? matched.reduce((total, id) => total + values[id], 0) : null;
  const proportionTable = candidates => <table className="calculation-table"><caption className="sr-only">{hideResult ? '民調原始及正規化比例（%）' : '民調與官方結果的原始及正規化比例（%）'}</caption><thead><tr><th>候選人</th><th>民調<br />原始</th><th>民調<br />正規化</th>{!hideResult && <><th>結果<br />原始</th><th>結果<br />正規化</th></>}</tr></thead><tbody>{candidates.map(c => <tr key={c.id}><th scope="row">{c.name}</th><td>{fmt(poll.shares?.[c.id])}</td><td>{fmt(ev.pollNormalized?.[c.id])}</td>{!hideResult && <><td>{fmt(ev.resultRaw?.[c.id])}</td><td>{fmt(ev.resultNormalized?.[c.id])}</td></>}</tr>)}</tbody></table>;
  return <section className="detail" aria-labelledby="detail-title" data-testid="calculation-detail">
    {(preResult || interim) && !hideResult && <CountProgress result={election.result} interim={interim} />}
    <h3 id="detail-title" className="detail-section-title">{preResult ? '調查詳情' : '計算詳情'}</h3>{interim && !hideResult && <p className="small warning-note">暫計誤差採用這批已送達的候選人票數，數值可能隨後續開票改變。</p>}{preResult && <p className="small warning-note">完整開票結果尚待核對，平均絕對誤差（MAE）留空。正規化只換算民調比較集合，不分配未表態。</p>}
    <section className="calculation-step"><h4><span>1</span>同一候選人集合</h4><p className="small muted">{compared.map(c => c.name).join('、') || '候選人集合未知'}；未表態與集合外候選人均不分配。</p><div className="calculation-table-wrap">{proportionTable(compared)}</div><dl className="detail-totals"><div><dt>未表態（原始）</dt><dd>{pct(poll.undecided)}</dd></div><div><dt>其他（原始）</dt><dd>{pct(poll.other)}</dd></div></dl>{excluded.length > 0 && <details className="excluded-details"><summary>被排除的 {excluded.length} 位候選人</summary>{proportionTable(excluded)}</details>}</section>
    <section className="calculation-step"><h4><span>2</span>{preResult || hideResult ? "民調集合正規化為 100%" : "各自正規化為 100%"}</h4><p className="small calculation-line">民調集合合計 {pct(sum(poll.shares))}{!preResult && !hideResult && <><br />官方集合合計 {pct(sum(ev.resultRaw))}</>}<br />各候選人原始比例 ÷ 各自集合合計 × 100</p><p className="small muted">{preResult || hideResult ? "只換算已列明的民調候選集合。" : "分母分別計算。"}缺值顯示「—」，不當作零。</p></section>
    <section className="calculation-step"><h4><span>3</span>{interim ? '暫計' : ''}平均絕對誤差（MAE）</h4>{hideResult ? <p className="small muted">{preResult ? '完整開票結果尚待核對，誤差留空。' : '回放至投票日後顯示官方結果及誤差。'}</p> : <><div className="mae-result"><strong>{fmt(scoreValue(ev))}<small>百分點</small></strong></div>{Number.isFinite(scoreValue(ev)) ? <p className="small calculation-line">{matched.map(id => `|${fmt(ev.pollNormalized[id])} − ${fmt(ev.resultNormalized[id])}|`).join(' + ')}<br />以上合計 ÷ {matched.length} = {fmt(scoreValue(ev))} 百分點<br /><span className="muted">使用未四捨五入數值計算。</span></p> : <p className="small muted">{preResult ? '完整開票結果尚待核對' : reasonLabel(ev.calculationReason || ev.reason)}。缺值不當作零。</p>}{(poll.calculationBlocker || poll.verificationReview?.calculationBlocker || poll.verificationReview?.calculation_blocker) && Number.isFinite(scoreValue(ev)) && <p className="small warning-note">數值依下方列出的支持度計算；請參照來源與備註判讀。</p>}{ev.calculationWarnings?.some(warning => /undecided and other(?: answers)? exceed/i.test(warning)) && <p className="small warning-note">候選支持度、未表態及其他回答合計超過 100.5%；請查看來源確認分母或四捨五入方式。</p>}</>}</section>
    <section className="source-section"><h3 className="detail-section-title">來源與備註</h3><dl className="definition-list compact-definitions">{[['調查期間', `${poll.fieldworkStart || '起日未載明'} 至 ${poll.fieldworkEnd || '日期未知'}`], ['發布日期', poll.publishedAt], ['索引所列日期', poll.indexDate || poll.sourceDateText], ['原始題目／分類', poll.question], ['原問卷候選名單', poll.questionCandidateSet?.join('、')], ['歷史情境', poll.historicalContext]].map(([title,value]) => <div key={title}><dt>{title}</dt><dd>{value || '未載明'}</dd></div>)}</dl>{(poll.sources || [poll.source]).filter(Boolean).map((source,i) => <div className="source-item" key={i}><strong>{source.title}</strong><SourceLink source={source}>{source.url}</SourceLink>{source?.evidence_summary && <p>{source.evidence_summary}</p>}</div>)}{poll.closingEvidence && <div className="source-item"><SourceLink source={poll.closingEvidence} /></div>}{(poll.notes || poll.verificationNote) && <div className="source-item"><strong>備註</strong><p className="small preserved-notes">{[poll.notes, poll.verificationNote].filter(Boolean).join('\n')}</p></div>}</section>
    <VerificationEvidence record={poll} />
    <details className="metadata"><summary>{preResult || hideResult ? "完整調查資訊" : "完整調查資訊與官方結果"}<CaretDown size={14} /></summary><dl className="definition-list">{surveyMetadata.map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value || '未載明'}</dd></div>)}</dl><p className="small muted">民調品牌沿用來源原收錄品牌及有依據的別名、逐筆歸戶規則，可能對應媒體、委託者或執行者，不一概等同發布者或執行機構。委託、出資、原始執行者及設計分析保留各自角色，不額外計權。</p>{poll.rawMeans && <p className="small muted">{poll.rawMeans}</p>}{!poll.latestAvailableGuaranteed && <p className="small muted">資料集未必涵蓋該品牌全部歷次民調。</p>}{!hideResult && <OfficialResult election={election} />}</details>
  </section>;
}
