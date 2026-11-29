import { calendarDay, formatCalendarDay, normalizeDistribution } from './domain.mjs';
import { publisherBrandId } from './publisher-brand.mjs';
import { interimCountElection, officialResultSummary } from './result-model.mjs';
import publisherLabels from './publisher-labels.mjs';

const POLL_AGE_STEPS = [
  { days: 7, opacity: 1, label: '1–7 天' },
  { days: 14, opacity: 0.8, label: '8–14 天' },
  { days: 30, opacity: 0.6, label: '15–30 天' },
  { days: Infinity, opacity: 0.4, label: '超過 30 天' },
];
export const SELECTED_TRAJECTORY_COLOR = '#a02073';

function resultStar(election, ids, kind) {
  const counting = interimCountElection(election);
  if (!counting && (election.phase === 'pre_result' || election.result?.status !== 'verified')) return null;
  const summary = officialResultSummary(counting || election);
  const normalized = summary.complete && normalizeDistribution(summary.rawPercent, ids);
  if (!normalized?.ok) return null;
  const values = ids.map(id => normalized.values[id]);
  const name = counting ? '暫計結果' : '實際結果';
  const ternary = kind === 'ternary';
  return { uid: 'official-result', type: ternary ? 'scatterternary' : 'scatter', mode: 'markers', name,
    ...(ternary ? { a: [values[0]], b: [values[1]], c: [values[2]] } : { x: [values[0]], y: [0] }),
    candidateIds: [ternary ? null : ids[0]], marker: { size: 17, color: '#d65359', opacity: 1,
      symbol: counting ? 'star-open' : 'star', line: counting ? { color: '#d65359', width: 2 } : { color: '#fff', width: 1 } },
    hovertemplate: name + '<br>' + (ternary ? ids.map((id, i) => id + '：%{' + ['a','b','c'][i] + ':.2f}%').join('<br>') : '%{x:.2f}%（正規化）') + '<extra></extra>' };
}

// Completed contests keep the ballot in `candidates`; `surveyCandidates` restores original questions for viewing only.
function surveyRosterElection(election) {
  const ballot = new Set(election.candidates.map(candidate => candidate.id));
  const extras = (election.surveyCandidates || []).filter(candidate => !ballot.has(candidate.id));
  return election.phase === 'pre_result' || !extras.length ? election : { ...election, candidates: [...election.candidates, ...extras] };
}

// People named by the original question who are not on the ballot. Such waves are never comparable with official votes.
function offBallotIds(election, poll) {
  const roster = surveyRosterElection(election);
  if (roster === election || !poll) return [];
  const extras = new Set(roster.candidates.slice(election.candidates.length).map(candidate => candidate.id));
  const referenced = [poll.questionCandidateSet, poll.question_candidate_set, poll.provenance?.question_candidate_set,
    poll.candidateSet, poll.candidate_set, poll.provenance?.candidate_set, Object.keys(poll.shares || {})]
    .flatMap(set => Array.isArray(set) ? set : []);
  return [...new Set(referenced)].filter(id => extras.has(id));
}

function candidateName(election, id) {
  return surveyRosterElection(election).candidates.find(candidate => candidate.id === id)?.name || id;
}

// Marks survey-context points by outline only: the playback overlay and hollow-date styling rely on circle symbols.
function withSurveyContext(election, model, rows) {
  const plotted = new Set(model.pollIds);
  const context = rows.filter(row => plotted.has(row.poll.id)).flatMap(row => {
    const ids = offBallotIds(election, row.poll);
    return ids.length ? [{ pollId: row.poll.id, ids }] : [];
  });
  if (!context.length) return model;
  const contextIds = new Set(context.map(item => item.pollId));
  const resultHidden = !model.data.some(trace => trace.uid === 'official-result');
  const names = [...new Set(context.flatMap(item => item.ids))].map(id => candidateName(election, id));
  const contextNote = `深色外框的 ${context.length} 筆民調原題包含未列入選票的${names.join('、')}，不計 MAE。`;
  const resultNote = resultHidden && model.candidateIds.some(id => !election.candidates.some(candidate => candidate.id === id))
    ? '圖軸含未列入選票的人選，無法定位結果星號。' : '';
  const data = model.data.map(trace => {
    if (trace.uid === 'official-result') return trace;
    const flags = trace.customdata.map(id => contextIds.has(id));
    const color = Array.isArray(trace.marker.line.color) ? trace.marker.line.color : flags.map(() => trace.marker.line.color);
    return { ...trace, marker: { ...trace.marker, line: {
      color: flags.map((flag, index) => flag ? '#172b4d' : color[index]),
      width: flags.map(flag => flag ? 2.5 : trace.marker.line.width) } } };
  });
  return { ...model, data, surveyContextPollIds: [...contextIds], resultHidden, contextNote, note: `${contextNote}${resultNote}${model.note}`,
    layout: { ...model.layout, datarevision: JSON.stringify([model.layout.datarevision, [...contextIds].sort(), resultHidden]) } };
}

export function makeChartModel(election, rows, selectedId, chartMode = null) {
  if (!election) return null;
  const comparisonIds = election.comparisonCandidateIds || election.candidates.map(candidate => candidate.id);
  if (election.phase === 'pre_result' && !(comparisonIds.length !== 2 && interimCountElection(election))) {
    if (!Array.isArray(election.comparisonCandidateIds) || comparisonIds.length !== 2 || new Set(comparisonIds).size !== 2 || comparisonIds.some(id => !election.candidates.some(candidate => candidate.id === id))) return { kind: 'unavailable', reason: '選前圖需要明確指定兩位主要比較候選人。' };
    if (comparisonIds.length === 2) {
      const third = thresholdCandidate(election, comparisonIds, rows);
      const pair = makeOneDimensionalChart(election, comparisonIds, rows, selectedId);
      if (!third) return pair;
      const trio = makePreResultTernary(election, [...comparisonIds, third.id], rows, selectedId);
      const counts = { two: pair.pollIds.length, three: trio.pollIds.length };
      const usePair = chartMode === 'two' || chartMode !== 'three' && counts.two > counts.three;
      return { ...(usePair ? pair : trio), candidateModes: counts };
    }
  }
  if (comparisonIds.length === 2) {
    const pair = makeOneDimensionalChart(election, comparisonIds, rows, selectedId);
    const roster = surveyRosterElection(election);
    // A third-person view is offered only when a visible wave needs the original survey roster.
    const third = roster !== election && rows.some(row => offBallotIds(election, row.poll).length)
      && thresholdCandidate(roster, comparisonIds, rows);
    if (!third) return withSurveyContext(election, pair, rows);
    const trio = makePreResultTernary(election, [...comparisonIds, third.id], rows, selectedId, comparisonIds);
    const counts = { two: pair.pollIds.length, three: trio.pollIds.length };
    const thirdOnBallot = election.candidates.some(candidate => candidate.id === third.id);
    const usePair = chartMode === 'two' || chartMode !== 'three' && (counts.two > counts.three
      || counts.two === counts.three && !thirdOnBallot && pair.data.some(trace => trace.uid === 'official-result'));
    return { ...withSurveyContext(election, usePair ? pair : trio, rows), candidateModes: counts };
  }
  const selected = rows.find(r => r.poll.id === selectedId);
  const calculable = rows.filter(r => r.evaluation.eligible || Number.isFinite(r.evaluation.provisionalMae));
  const ids = comparisonIds.length === 3 || !selected ? comparisonIds : selected.evaluation.candidateIds;
  const names = ids.map(id => election.candidates.find(c => c.id === id)?.name || id);
  const counting = interimCountElection(election);
  const official = officialResultSummary(counting || election);
  const normalized = (counting || election.result?.status === 'verified') && official.complete && normalizeDistribution(official.rawPercent, ids);
  const result = normalized?.ok ? normalized.values : null;
  const color = '#3279cb';
  if (ids.length === 3) {
    const star = resultStar(election, ids, 'ternary');
    if (!star) return { kind: 'unavailable', reason: '官方票數資料不足，無法繪製目前候選人集合的結果。' };
    const points = calculable.filter(r => r.evaluation.candidateIds?.length === 3
      && ids.every(id => r.evaluation.candidateIds.includes(id) && Number.isFinite(r.evaluation.pollNormalized?.[id])));
    const regions = candidateRegions(election, ids);
    const backgroundData = ternaryBackground(regions);
    const shares = names.map((name, index) => `${name}：%{${['a', 'b', 'c'][index]}:.2f}%`).join('<br>');
    const data = [{ uid: 'polls', type: 'scatterternary', mode: 'markers+text', name: '民調',
      a: points.map(r => r.evaluation.pollNormalized[ids[0]]), b: points.map(r => r.evaluation.pollNormalized[ids[1]]), c: points.map(r => r.evaluation.pollNormalized[ids[2]]),
      customdata: points.map(r => r.poll.id), candidateIds: points.map(() => null), text: points.map(r => publisherShortLabel(r.brand || r.poll.id)), textposition: 'middle center',
      hovertext: points.map(r => `${r.brand || r.poll.id}<br>調查開始 ${formatCalendarDay(r.poll.fieldworkStart) || '未知'}`),
      textfont: { size: 8, color: points.map(r => pollDaysBefore(election, r.poll) > 0 ? '#fff' : '#3279cb') },
      marker: pollMarker(election, points.map(row => row.poll)), hovertemplate: `%{hovertext}<br>${shares}<extra></extra>` },
      star];
    return { kind: 'ternary', candidateIds: [...ids], legends: candidateLegends(election, ids), ageLegend: POLL_AGE_STEPS, selectedId: selected?.poll.id || '', pollIds: points.map(row => row.poll.id), regions, backgroundData,
      note: !points.length ? '目前篩選沒有可計算的民調，僅顯示大選結果。' : selected && !points.includes(selected) ? '所選紀錄無可繪製點；其他民調與大選結果仍顯示。' : '',
      data, layout: { dragmode: 'pan', uirevision: viewportRevision(election, 'ternary', ids), datarevision: chartRevision(election, 'ternary', ids, data), ternary: { sum: 100, bgcolor: '#fff', aaxis: axis(), baxis: axis(), caxis: axis() }, margin: { l: 32, r: 32, t: 100, b: 77 } } };
  }
  const plottedPoll = selected && calculable.includes(selected) ? selected : null;
  const barResult = result || (!election.result && plottedPoll?.evaluation.eligible ? plottedPoll.evaluation.resultNormalized : null);
  if (!barResult) return selected && !plottedPoll ? null : { kind: 'unavailable', reason: '官方票數資料不足，無法繪製目前候選人集合的結果。' };
  const resultLabel = counting ? '暫計結果' : '實際結果';
  const data = [];
  if (plottedPoll) data.push({ type: 'bar', orientation: 'h', name: '選取民調', x: ids.map(id => plottedPoll.evaluation.pollNormalized[id]),
    y: names, marker: { color }, customdata: ids.map(() => plottedPoll.poll.id), hovertemplate: '%{y} %{x:.2f}%<extra>選取民調</extra>' });
  data.push({ type: 'bar', orientation: 'h', name: resultLabel, x: ids.map(id => barResult[id]), y: names, marker: { color: '#c96c73' },
    hovertemplate: `%{y} %{x:.2f}%<extra>${resultLabel}</extra>` });
  return { kind: 'bar', selectedId: selected?.poll.id || '', note: selected && !plottedPoll ? unplottableBarNote(election, ids, selected.poll) : '', data,
    layout: { barmode: 'group', xaxis: { range: [0, 100], ticksuffix: '%', gridcolor: '#e3e9f1', zeroline: false }, yaxis: { automargin: true, autorange: 'reversed' }, margin: { l: 102, r: 20, t: 10, b: 30 } } };
}

function unplottableBarNote(election, ids, poll) {
  const extras = offBallotIds(election, poll).map(id => candidateName(election, id));
  const missing = ids.filter(id => !Number.isFinite(poll.shares?.[id])).map(id => candidateName(election, id));
  const reasons = [extras.length && `原題含非選票人選${extras.join('、')}`, missing.length && `缺少${missing.join('、')}的支持度`].filter(Boolean);
  return `所選紀錄無法繪製：${reasons.join('；') || '候選情境、題目或支持度輸入不符合計算條件'}。圖表僅顯示大選結果。`;
}

export function makeChartTrajectories(model, rows) {
  if (!['ternary', 'strip'].includes(model?.kind)) return [];
  const points = model.data.find(trace => trace.uid === 'polls');
  if (!points?.customdata) return [];
  const byId = new Map(rows.map(row => [row.poll.id, row]));
  const brands = new Map();
  points.customdata.forEach((id, index) => {
    const row = byId.get(id);
    const brand = typeof row?.brand === 'string' ? row.brand.trim() : '';
    const day = calendarDay(row?.poll.fieldworkStart);
    const coordinates = (model.kind === 'ternary' ? ['a', 'b', 'c'] : ['x']).map(axis => points[axis]?.[index]);
    if (!brand || day === null || !coordinates.every(Number.isFinite)) return;
    const brandId = publisherBrandId(brand);
    if (!brands.has(brandId)) brands.set(brandId, new Map());
    const days = brands.get(brandId);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push({ id, coordinates });
  });
  return [...brands].sort(([left], [right]) => compareText(left, right)).flatMap(([brandId, dates]) => {
    const days = [...dates].sort(([left], [right]) => left - right)
      .map(([, entries]) => entries.sort((left, right) => compareText(left.id, right.id)));
    const segments = [];
    for (let i = 1; i < days.length; i++) for (const from of days[i - 1]) for (const to of days[i]) {
      if (from.coordinates.every((value, index) => value === to.coordinates[index])) continue;
      segments.push({ from, to });
    }
    return segments.length ? [{ brandId, segments, selected: segments.some(({ from, to }) => from.id === model.selectedId || to.id === model.selectedId) }] : [];
  });
}

export function chartTrajectoryTraces(trajectories, kind = 'ternary', xSpan = 100) {
  const hasSelection = trajectories.some(route => route.selected);
  return trajectories.map(({ segments, selected }, index) => {
    const coordinates = kind === 'strip' ? [[], []] : [[], [], []], size = [];
    for (const { from, to } of segments) {
      if (kind === 'strip') {
        const start = from.coordinates[0], end = to.coordinates[0];
        const height = Math.sign(end - start) * Math.max(0.02, 0.14 * Math.min(1, Math.abs(end - start) / (xSpan * 0.18)));
        for (const step of [0, 0.25, 0.5, 0.75, 1]) {
          coordinates[0].push(start + (end - start) * step);
          coordinates[1].push(step === 0 || step === 1 ? 0 : height * 4 * step * (1 - step));
        }
        coordinates[0].push(null); coordinates[1].push(null);
        size.push(0, 0, selected ? 12 : 7, 0, 0, 0);
      } else {
        for (let axis = 0; axis < 3; axis++) {
          coordinates[axis].push(from.coordinates[axis], from.coordinates[axis] * 0.4 + to.coordinates[axis] * 0.6, to.coordinates[axis], null);
        }
        size.push(0, selected ? 12 : 7, 0, 0);
      }
    }
    const color = selected ? SELECTED_TRAJECTORY_COLOR : hasSelection ? 'rgba(87, 111, 140, 0.18)' : 'rgba(87, 111, 140, 0.48)';
    return { uid: `trajectory-${index}`, type: kind === 'strip' ? 'scatter' : 'scatterternary', mode: 'lines+markers',
      ...(kind === 'strip' ? { x: coordinates[0], y: coordinates[1] } : { a: coordinates[0], b: coordinates[1], c: coordinates[2] }),
      line: { color, width: selected ? 3.4 : 1.2, ...(kind === 'strip' ? { shape: 'spline', smoothing: 0.7 } : {}) },
      marker: { symbol: 'arrow', angleref: 'previous', size, color, opacity: selected ? 1 : 0.7,
        line: { color: '#fff', width: selected ? 1.2 : 0 } },
      hoverinfo: 'skip', showlegend: false };
  });
}

export function makeChartTooltip(election, model, rows, { pollId, actual = false, regionId, traceUid, pointIndex, candidateId } = {}) {
  if (!model || !['ternary', 'strip'].includes(model.kind)) return null;
  if (regionId) {
    const region = model.regions?.find(item => item.id === regionId);
    return region ? { title: `${region.name}${election.phase === 'pre_result' || model.resultHidden ? '支持度領先區' : '勝選區'}`, lines: [] } : null;
  }
  actual ||= traceUid === 'official-result';
  const sourceUid = traceUid === 'polls-foreground' ? 'polls' : traceUid;
  const traces = traceUid === 'polls-foreground' ? model.data : traceUid ? chartRenderTraces(model) : model.data;
  const trace = traces.find(item => (!sourceUid || item.uid === sourceUid)
    && (actual ? item.uid === 'official-result' : item.customdata?.some((id, index) => id === pollId && (!candidateId || item.candidateIds?.[index] === candidateId))));
  if (!trace) return null;
  const matches = index => actual
    ? (!candidateId || trace.candidateIds?.[index] === candidateId)
    : trace.customdata?.[index] === pollId && (!candidateId || trace.candidateIds?.[index] === candidateId);
  const length = (trace.x || trace.a || []).length;
  const index = Number.isInteger(pointIndex) && pointIndex >= 0 && pointIndex < length && matches(pointIndex)
    ? pointIndex : Array.from({ length }, (_, i) => i).find(matches) ?? -1;
  const partial = actual && election.phase === 'pre_result' && Boolean(election.result?.interim);
  const resultLabel = partial ? '暫計結果' : '大選結果';
  const updated = election.result?.countProgress?.countUpdatedAt;
  const resultDate = partial && updated ? '中選會更新 ' + new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(updated)) : election.date;
  const row = actual ? null : rows.find(item => item.poll.id === pollId);
  if (index < 0 || (!actual && !row)) return null;
  const ids = model.candidateIds || election.comparisonCandidateIds || election.candidates.map(candidate => candidate.id);
  const name = id => candidateName(election, id);
  const values = model.kind === 'strip' ? [trace.x[index], 100 - trace.x[index]] : [trace.a[index], trace.b[index], trace.c[index]];
  if (model.kind === 'strip' && !Number.isFinite(values[0])) return null;
  const lines = ids.flatMap((id, i) => Number.isFinite(values[i]) ? [`${name(id)}：${values[i].toFixed(2)}%`] : []);
  if (actual) {
    const ballotCount = partial ? Object.keys(election.result.interim.votes).length : election.candidates.length;
    if (ids.length < ballotCount) lines.push(`圖上比例以這 ${ids.length} 人得票合計為 100%。`);
  } else {
    lines.push(pollAgeLabel(election, row.poll), ...surveyContextLines(election, row.poll));
  }
  return { title: actual ? resultLabel : row.brand || row.poll.id, date: actual ? resultDate : `調查開始 ${formatCalendarDay(row.poll.fieldworkStart) || '未知'}`, lines };
}

function surveyContextLines(election, poll) {
  const extras = offBallotIds(election, poll);
  if (!extras.length) return [];
  return [`問卷情境：原題含非選票人選${extras.map(id => candidateName(election, id)).join('、')}`,
    `原題支持度：${Object.entries(poll.shares || {}).filter(([, value]) => Number.isFinite(value)).map(([id, value]) => `${candidateName(election, id)} ${value}%`).join('、') || '未載'}`,
    '不與大選結果比較，不計 MAE'];
}

export function chartPollPoint(model, pollId, actual = false) {
  return chartPollPoints(model, pollId, actual)[0] || null;
}

export function chartPollPoints(model, pollId, actual = false) {
  if (!model) return [];
  const keys = model.kind === 'ternary' ? ['a', 'b', 'c'] : ['x', 'y'];
  const ids = model.candidateIds || [];
  return model.data.flatMap((trace, traceIndex) => {
    if (actual ? trace.uid !== 'official-result' : !Array.isArray(trace.customdata)) return [];
    return (trace[keys[0]] || []).flatMap((_, index) => {
      if (!actual && trace.customdata[index] !== pollId) return [];
      const point = keys.map(key => trace[key]?.[index]);
      if (!point.every(Number.isFinite)) return [];
      const candidateIndex = ids.indexOf(trace.candidateIds?.[index]);
      return [{ point, order: candidateIndex < 0 ? ids.length : candidateIndex, traceIndex, index }];
    });
  }).sort((a, b) => a.order - b.order || a.traceIndex - b.traceIndex || a.index - b.index).map(item => item.point);
}

export function chartRenderTraces(model, { touch = false, foregroundPollIds = new Set() } = {}) {
  if (!['ternary', 'strip'].includes(model.kind)) return model.data;
  const subset = (source, indices, suffix = '') => {
    const trace = { ...source, uid: `${source.uid}${suffix}`, marker: { ...source.marker } };
    for (const key of ['x', 'y', 'a', 'b', 'c', 'customdata', 'candidateIds', 'text', 'hovertext']) if (Array.isArray(source[key])) trace[key] = indices.map(i => source[key][i]);
    for (const key of ['size', 'color', 'symbol', 'opacity']) if (Array.isArray(source.marker?.[key])) trace.marker[key] = indices.map(i => source.marker[key][i]);
    if (Array.isArray(source.textfont?.color)) trace.textfont = { ...source.textfont, color: indices.map(i => source.textfont.color[i]) };
    if (touch) trace.marker.size = 18;
    trace.marker.line = { ...source.marker?.line };
    for (const key of ['color', 'width']) if (Array.isArray(source.marker?.line?.[key])) trace.marker.line[key] = indices.map(i => source.marker.line[key][i]);
    return trace;
  };
  const ordinary = [], foreground = [], selected = [], official = [];
  for (const trace of model.data) {
    if (!Array.isArray(trace.customdata) || trace.uid === 'official-result') { official.push(trace); continue; }
    const ordinaryIndices = [], foregroundIndices = [], selectedIndices = [];
    trace.customdata.forEach((id, index) => (id === model.selectedId ? selectedIndices : foregroundPollIds.has(id) ? foregroundIndices : ordinaryIndices).push(index));
    ordinary.push(subset(trace, ordinaryIndices));
    if (foregroundIndices.length) foreground.push(subset(trace, foregroundIndices, '-foreground'));
    if (selectedIndices.length) selected.push(subset(trace, selectedIndices, '-selected'));
  }
  return [...ordinary, ...official, ...foreground, ...selected];
}

export function chartRenderLayers(model, rows, { touch = false, showTrajectory = false } = {}) {
  if (!model || model.kind === 'unavailable') return { points: [], plot: [], highlighted: false };
  const trajectories = showTrajectory ? makeChartTrajectories(model, rows) : [];
  const range = model.layout?.xaxis?.range;
  const routeTraces = chartTrajectoryTraces(trajectories, model.kind, range ? range[1] - range[0] : 100);
  const selectedIndex = trajectories.findIndex(route => route.selected);
  const selectedBrandId = trajectories[selectedIndex]?.brandId;
  const foregroundPollIds = new Set(selectedBrandId ? rows.filter(row => {
    const brand = typeof row.brand === 'string' ? row.brand.trim() : '';
    return brand && publisherBrandId(brand) === selectedBrandId;
  }).map(row => row.poll.id) : []);
  const pointChart = ['ternary', 'strip'].includes(model.kind);
  const points = pointChart ? chartRenderTraces(model, { touch, foregroundPollIds }).map(trace => ({ ...trace, hovertemplate: null, hoverinfo: 'none' })) : model.data;
  const foreground = points.filter(trace => trace.uid === 'polls-foreground');
  const selected = points.filter(trace => trace.uid === 'polls-selected');
  const ordinary = points.filter(trace => trace.uid !== 'polls-foreground' && trace.uid !== 'polls-selected');
  const selectedRoute = selectedIndex < 0 ? null : routeTraces[selectedIndex];
  const halo = selectedRoute && { ...selectedRoute, uid: 'trajectory-halo', mode: 'lines', line: { ...selectedRoute.line, color: 'rgba(255, 255, 255, 0.95)', width: 7 }, marker: {} };
  return { points, highlighted: Boolean(selectedRoute), plot: [...(model.backgroundData || []), ...routeTraces.filter((_, index) => index !== selectedIndex),
    ...ordinary, ...foreground, ...(selectedRoute ? [halo, selectedRoute] : []), ...selected] };
}

function pollDaysBefore(election, poll) {
  const end = calendarDay(poll.fieldworkEnd), day = calendarDay(election.date);
  return end === null || day === null ? null : (day - end) / 86400000;
}

function pollAgeLabel(election, poll) {
  const days = pollDaysBefore(election, poll);
  return days === null ? '距選舉日：日期未知或無效' : days > 0 ? `調查結束於選前 ${days} 天` : days === 0 ? '調查結束於選舉當日' : `調查結束於選後 ${-days} 天`;
}

function pollMarker(election, polls) {
  const days = polls.map(poll => pollDaysBefore(election, poll));
  return { size: 18, color: '#3279cb', opacity: days.map(day => day > 0 ? POLL_AGE_STEPS.find(step => day <= step.days).opacity : 1),
    symbol: days.map(day => day > 0 ? 'circle' : 'circle-open'), line: { color: days.map(day => day > 0 ? '#fff' : '#3279cb'), width: 0.75 } };
}

export function publisherShortLabel(value) {
  return Object.hasOwn(publisherLabels, value) ? publisherLabels[value] : Array.from(String(value || '').trim())[0] || '？';
}

function makeOneDimensionalChart(election, ids, rows, selectedId) {
  const roster = surveyRosterElection(election);
  const legends = candidateLegends(election, ids);
  const regions = candidateRegions(election, [ids[1], ids[0]]);
  const points = rows.flatMap(row => {
    const values = chartSupport(roster, ids, row.poll);
    return values ? [{ row, values }] : [];
  });
  const result = resultStar(election, ids, 'strip');
  const data = [{ uid: 'polls', type: 'scatter', mode: 'markers+text', name: '民調',
    x: points.map(point => point.values[ids[0]]), y: points.map(() => 0), customdata: points.map(point => point.row.poll.id),
    candidateIds: points.map(() => ids[0]), text: points.map(point => publisherShortLabel(point.row.brand || point.row.poll.id)), textposition: 'middle center',
    hovertext: points.map(point => `${point.row.brand || point.row.poll.id}<br>調查開始 ${formatCalendarDay(point.row.poll.fieldworkStart) || '未知'}`),
    textfont: { size: 8, color: points.map(point => pollDaysBefore(election, point.row.poll) > 0 ? '#fff' : '#3279cb') },
    marker: pollMarker(election, points.map(point => point.row.poll)),
    hovertemplate: '%{hovertext}<br>%{x:.2f}%（正規化）<extra></extra>' }];
  if (result) data.push(result);
  const unplotted = rows.length - points.length;
  const supports = [50, ...data.flatMap(trace => trace.x)];
  const min = Math.min(...supports), max = Math.max(...supports);
  const padding = Math.max(3, (max - min) * 0.12);
  return { kind: 'strip', candidateIds: [...ids], legends, regions, ageLegend: POLL_AGE_STEPS, selectedId: rows.some(row => row.poll.id === selectedId) ? selectedId : '',
    pollIds: points.map(point => point.row.poll.id), data,
    note: `${!result && election.phase !== 'pre_result' ? '官方結果未完整核實，暫不顯示結果星號。' : ''}${unplotted ? `另有 ${unplotted} 筆支持度缺漏、候選情境不符或輸入衝突，僅列於表格。` : ''}${!points.length ? '目前篩選沒有可繪製民調。' : ''}`,
    layout: { dragmode: 'pan', uirevision: viewportRevision(election, 'strip', ids), datarevision: chartRevision(election, 'strip', ids, data),
      xaxis: { type: 'linear', title: { text: `${legends[0].name}正規化支持度（%）` }, range: [Math.max(0, min - padding), Math.min(100, max + padding)], minallowed: 0, maxallowed: 100, ticksuffix: '%', gridcolor: '#e3e9f1', zeroline: false },
      yaxis: { range: [-1, 1], visible: false, fixedrange: true },
      shapes: [...regions.map((region, index) => ({ type: 'rect', name: region.id, xref: 'x', yref: 'paper', x0: index * 50, x1: (index + 1) * 50, y0: 0, y1: 1, fillcolor: region.fill, line: { width: 0 }, layer: 'below' })),
        { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 0, y1: 0, line: { color: '#c8d4e4', width: 1 }, layer: 'below' },
        { type: 'line', xref: 'x', x0: 50, x1: 50, yref: 'y', y0: -0.1, y1: 0.1, line: { color: '#a7b8cf', width: 1, dash: 'dot' }, layer: 'below' }],
      annotations: [{ x: 50, y: 0.22, xref: 'x', yref: 'y', text: '50% 平手', showarrow: false, font: { color: '#6c7e96', size: 11 } }],
      margin: { l: 35, r: 25, t: 42, b: 58 } } };
}

function ternaryBackground(regions) {
  return regions.map((region, index) => {
      const vertex = [0, 0, 0];
      vertex[index] = 100;
      const midpoints = regions.flatMap((_, other) => {
        if (other === index) return [];
        const midpoint = [0, 0, 0];
        midpoint[index] = midpoint[other] = 50;
        return [midpoint];
      });
      const polygon = [vertex, midpoints[0], [100 / 3, 100 / 3, 100 / 3], midpoints[1]];
      return { type: 'scatterternary', mode: 'lines', name: `${region.name}領先區域`, a: polygon.map(point => point[0]), b: polygon.map(point => point[1]), c: polygon.map(point => point[2]), fill: 'toself', fillcolor: region.fill, line: { color: '#fff', width: 1 }, hoverinfo: 'skip', showlegend: false };
    });
}

function makePreResultTernary(election, ids, rows, selectedId, mainIds) {
  const roster = surveyRosterElection(election);
  const regions = candidateRegions(roster, ids);
  const points = rows.flatMap(row => {
    // A completed contest's third-person view keeps the survey-time rule: recorded comparison sets need only the main pair.
    const values = chartSupport(roster, ids, row.poll, mainIds);
    return values && (election.phase !== 'pre_result' || chartDate(row.poll.fieldworkEnd) !== null) ? [{ row, values }] : [];
  });
  const data = [{ uid: 'polls', type: 'scatterternary', mode: 'markers+text', name: '民調',
    a: points.map(point => point.values[ids[0]]), b: points.map(point => point.values[ids[1]]), c: points.map(point => point.values[ids[2]]),
    customdata: points.map(point => point.row.poll.id), candidateIds: points.map(() => null),
    text: points.map(point => publisherShortLabel(point.row.brand || point.row.poll.id)), textposition: 'middle center',
    hovertext: points.map(point => `${point.row.brand || point.row.poll.id}<br>調查開始 ${formatCalendarDay(point.row.poll.fieldworkStart) || '未知'}`),
    textfont: { size: 8, color: points.map(point => pollDaysBefore(election, point.row.poll) > 0 ? '#fff' : '#3279cb') },
    marker: pollMarker(election, points.map(point => point.row.poll)) }];
  const star = resultStar(election, ids, 'ternary');
  if (star) data.push(star);
  return { kind: 'ternary', candidateIds: [...ids], legends: candidateLegends(roster, ids), ageLegend: POLL_AGE_STEPS, selectedId: rows.some(row => row.poll.id === selectedId) ? selectedId : '',
    pollIds: [...new Set(points.map(point => point.row.poll.id))], regions, backgroundData: ternaryBackground(regions), data,
    note: `${rows.length > points.length ? `另有 ${rows.length - points.length} 筆${election.phase === 'pre_result' ? '日期或' : ''}支持度不完整、候選情境不符或輸入衝突，僅列於表格。` : ''}${!points.length ? `目前篩選沒有${election.phase === 'pre_result' ? '日期及' : ''}三人支持度${election.phase === 'pre_result' ? '皆' : ''}完整的調查；未知值不補零。` : ''}`,
    layout: { dragmode: 'pan', uirevision: viewportRevision(election, 'ternary', ids), datarevision: chartRevision(election, 'ternary', ids, data), ternary: { sum: 100, bgcolor: '#fff', aaxis: axis(), baxis: axis(), caxis: axis() }, margin: { l: 32, r: 32, t: 100, b: 77 } } };
}

function thresholdCandidate(election, mainIds, rows) {
  const candidates = rows.flatMap(row => {
    if (!interpretableSupport(election, mainIds, row.poll)) return [];
    return election.candidates.flatMap(candidate => {
      const share = row.poll.shares?.[candidate.id];
      return !mainIds.includes(candidate.id) && Number.isFinite(share) && share >= 5
        ? [{ id: candidate.id, share, end: chartDate(row.poll.fieldworkEnd), publication: chartDate(row.poll.publishedAt) }] : [];
    });
  });
  const newest = (a, b) => a === b ? 0 : a === null ? 1 : b === null ? -1 : b - a;
  return candidates.sort((a, b) => b.share - a.share || newest(a.end, b.end) || newest(a.publication, b.publication) || compareText(a.id, b.id))[0] || null;
}

function chartSupport(election, ids, poll, mainIds) {
  if (!interpretableSupport(election, ids, poll, mainIds)) return null;
  const result = normalizeDistribution(poll.shares, ids);
  return result.ok ? result.values : null;
}

function interpretableSupport(election, ids, poll, mainIds) {
  if (!poll || poll.electionId && poll.electionId !== election.id || !poll.shares || typeof poll.shares !== 'object' || Array.isArray(poll.shares)) return false;
  const allIds = election.candidates.map(candidate => candidate.id);
  const blockers = [poll.calculationBlocker, poll.verification_review?.calculation_blocker, poll.verificationReview?.calculationBlocker];
  const blocked = /historical_candidate_context|non[_ -]?voting|non[_ -]?candidate|different_candidate_context|candidate_scenario_mismatch|support question.{0,40}(?:not.{0,10}identified|unidentified|unclear)|題目.*候選(?:人)?(?:姓)?名不一致|黨名題|(?:經濟建設能力|福利政策).*題|(?:不可|不能).{0,12}(?:直接)?(?:納|當|用|作).{0,12}(?:投票支持度|候選人MAE|MAE)|尚未裁定|未裁定|互異|不一致|未任選|不任選|未證明為同一波|衝突未解|unresolved.{0,24}(?:support|input|conflict)|(?:support|input).{0,24}conflict/i;
  if (blockers.some(value => value !== undefined && value !== null && value !== false && (typeof value !== 'string' || blocked.test(value)))) return false;
  const products = [poll.productType, poll.product_type, poll.provenance?.product_type].filter(value => value !== undefined && value !== null);
  if (products.some(value => !['voting_intention_poll', 'nonprobability_street_interview'].includes(value))) return false;
  const comparisonSets = [poll.candidateSet, poll.candidate_set, poll.provenance?.candidate_set];
  const questionSets = [poll.questionCandidateSet, poll.question_candidate_set, poll.provenance?.question_candidate_set];
  const comparisonIds = election.phase === 'pre_result' ? election.comparisonCandidateIds : mainIds || ids;
  const invalidSet = (set, requiredIds) => set != null && (!Array.isArray(set) || !set.length || new Set(set).size !== set.length || set.some(id => !allIds.includes(id)) || requiredIds.some(id => !set.includes(id)));
  if (comparisonSets.some(set => invalidSet(set, comparisonIds)) || questionSets.some(set => invalidSet(set, ids))) return false;
  if (Object.entries(poll.shares).some(([id, value]) => !allIds.includes(id) || value != null && (!Number.isFinite(value) || value < 0 || value > 100))) return false;
  if (Object.values(poll.shares).reduce((sum, value) => sum + (value ?? 0), 0) > 100.5) return false;
  return true;
}

function chartDate(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/.exec(value);
  if (!match) return null;
  const day = Date.parse(`${match[1]}T00:00:00Z`);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) return null;
  if (match[2] !== undefined && (Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] || 0) > 59)) return null;
  const result = match[2] === undefined ? day : Date.parse(value);
  return Number.isFinite(result) ? result : null;
}

function viewportRevision(election, kind, ids) { return JSON.stringify([election.id, kind, 'linear', ids]); }

function chartRevision(election, kind, ids, data) {
  const axes = kind === 'ternary' ? ['a', 'b', 'c'] : ['x', 'y'];
  const points = data.flatMap(trace => (trace[axes[0]] || []).map((_, index) => [trace.uid === 'official-result' ? 'official-result' : trace.customdata?.[index], trace.candidateIds?.[index] ?? null, trace.text?.[index] ?? null, ...axes.map(key => trace[key][index])]))
    .sort((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)));
  return JSON.stringify([election.id, kind, 'linear', ids, points]);
}

function candidateLegends(election, ids) {
  return candidateRegions(election, ids).map(candidate => ({ id: candidate.id, name: candidate.name, party: candidate.party, color: candidate.regionColor }));
}

function compareText(a, b) { return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0; }

export function candidateRegions(election, ids, fillOpacity = 0.22) {
  const regionColors = { 民主進步黨: [0, 140, 69], 中國國民黨: [37, 91, 219], 台灣民眾黨: [0, 175, 205], 臺灣民眾黨: [0, 175, 205], 親民黨: [232, 123, 16] };
  return ids.map(id => {
    const candidate = election.candidates.find(item => item.id === id);
    const party = candidate?.party || '黨籍未載明';
    const regionColor = regionColors[party] || [125, 135, 149];
    return { id, name: candidate?.name || id, party, fill: `rgba(${regionColor.join(', ')}, ${fillOpacity})`, hoverFill: `rgba(${regionColor.join(', ')}, 0.32)`, regionColor: `rgb(${regionColor.join(', ')})`, color: `rgb(${regionColor.join(', ')})` };
  });
}
function axis() { return { title: { text: '', font: { size: 11, color: '#253c60' } }, min: 0, dtick: 20, showticklabels: false, ticks: '', tickfont: { size: 9, color: '#6c7e96' }, gridcolor: '#e3e9f1', linecolor: '#d5deeb', linewidth: 1, ticklen: 2 }; }


