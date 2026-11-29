import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChartBar, ClockCounterClockwise, Info, List, Table, WarningCircle, X } from '@phosphor-icons/react';
import { evaluatePoll, filterAndSortRows, normalizePollSupport, selectSingleElectionPolls } from './domain.mjs';
import { compareInstitutionBrands, filterComparisonBrands } from './institution-model.mjs';
import { electionBrandOptions, filterPublisherRows, publisherBrand, publisherBrandId } from './publisher-brand.mjs';
import { executorSearchName } from './executor-identity.mjs';
import { InstitutionFilter } from './InstitutionFilter.jsx';
import { loadDataset } from './load-data.mjs';
import { defaultView, readView, validateView, writeViewHistory } from './view-state.mjs';
import { Comparison } from './Comparison.jsx';
import { ComparisonFilters } from './ComparisonFilters.jsx';
import { comparisonElections, comparisonMinimum } from './comparison-scope.mjs';
import { ErrorDirection } from './ErrorDirection.jsx';
import { InformationDialog } from './InformationDialog.jsx';
import { Inspector } from './Inspector.jsx';
import { PollChart } from './PollChart.jsx';
import { PollPlayback, PollPlaybackDetails } from './PollPlayback.jsx';
import { makeChartModel } from './chart-model.mjs';
import { makePlaybackTimeline, playbackChartModel, playbackDay, playbackResultVisible, playbackSnapshot } from './playback-model.mjs';
import { usePollPlayback } from './use-poll-playback.mjs';
import { PollTable } from './PollTable.jsx';
import { ChartOutcome, CountProgress } from './OfficialResult.jsx';
import { ElectionNavigation } from './ElectionNavigation.jsx';
import { IconButton } from './ui.jsx';
import { interimCountElection, officialResultSummary } from './result-model.mjs';
import { GitHubLinks } from './GitHubLinks.jsx';
import { SiteFooter } from './SiteInformation.jsx';
import { playbackScrollDelta, workspaceNeedsFlow } from './panel-layout.mjs';
import { electionPath, pageMetadata } from './seo-metadata.mjs';

const EMPTY = { version: '—', updatedAt: '—', elections: [], institutions: [], polls: [], corrections: [] };
const NO_ROWS = [];
const shortTitle = e => !e ? '歷史民調資料' : e.id.endsWith('president') ? e.year + ' 總統選舉' : e.year + ' ' + e.region + '長選舉';

function scrollRowIntoContainer(container, row) {
  const bounds = container.getBoundingClientRect();
  const header = container.querySelector('thead');
  const top = Math.max(bounds.top, header?.getBoundingClientRect().bottom || bounds.top);
  const rect = row.getBoundingClientRect();
  if (rect.top < top) container.scrollTop += rect.top - top;
  else if (rect.bottom > bounds.bottom) container.scrollTop += rect.bottom - bounds.bottom;
}

export function App() {
  const [data, setData] = useState(EMPTY);
  const [phase, setPhase] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState(() => defaultView(EMPTY));
  const viewRef = useRef(view);
  const { electionId, mode, within30Days, minimumFiveElections, comparisonYears, comparisonRegion, pollView, showNormalized, showTrajectory, chartMode, directionKind, query, brandIds, sort, selection } = view;
  const selectedId = selection?.kind === 'poll' ? selection.pollId : '';
  const officialSelected = selection?.kind === 'official';
  const [chartFocusRequest, setChartFocusRequest] = useState(null);
  const [tableHover, setTableHover] = useState(null);
  const [showNames, setShowNames] = useState(true);
  const [motionPending, setMotionPending] = useState(false);
  const [information, setInformation] = useState('');
  const [mobileNav, setMobileNav] = useState(false);
  const [desktopNavOpen, setDesktopNavOpen] = useState(true);
  const [expandedNavYears, setExpandedNavYears] = useState(() => new Set());
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [workspaceFlow, setWorkspaceFlow] = useState(true);
  const isMobile = viewportWidth <= 760;
  const navigationVisible = !isMobile && desktopNavOpen;
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const navRef = useRef(null);
  const menuRef = useRef(null);
  const mobileDialogRef = useRef(null);
  const informationReturnFocus = useRef(null);
  const workspace = useRef(null);
  const tableScroll = useRef(null);
  const chartSection = useRef(null);
  const previousPlayback = useRef({ active: false, playing: false });

  function updateView(patch, action = 'push', dataset = data) {
    const next = validateView(dataset, { ...viewRef.current, ...patch });
    viewRef.current = next; setView(next);
    writeViewHistory(next, window.history, window.location, action);
    if (!next.selection) setChartFocusRequest(null);
  }
  const setWithin30Days = value => { playback.pause(); updateView({ within30Days: value }); };
  const setPollView = value => { if (value !== 'history') playback.close(); updateView({ pollView: value }); };
  const setShowNormalized = value => updateView({ showNormalized: value });
  const setQuery = value => { playback.pause(); updateView({ query: value }, 'replace'); };
  const setBrandIds = value => { playback.pause(); updateView({ brandIds: value }); };
  const setChartMode = value => { playback.pause(); setChartFocusRequest(null); setTableHover(null); updateView({ chartMode: value }); };
  const setSort = value => updateView({ sort: typeof value === 'function' ? value(viewRef.current.sort) : value });
  const setSelection = value => updateView({ selection: value });

  async function reload() {
    setPhase('loading'); setLoadError('');
    try {
      const result = await loadDataset();
      setData(result.data);
      const next = readView(window.location, window.history.state, result.data);
      updateView(next, 'replace', result.data);
      setChartFocusRequest(null);
      setPhase('ready');
    } catch (error) { setLoadError(error.message); setPhase('error'); }
  }
  useEffect(() => { reload(); }, []);
  useEffect(() => {
    if (phase !== 'ready') return;
    const restore = event => {
      playback.close();
      const next = readView(window.location, event.state, data);
      updateView(next, 'replace');
      setChartFocusRequest(null); setMobileNav(false);
      setInspectorOpen(false);
      const destination = data.elections.find(item => item.id === next.electionId);
      if (destination && !destination.id.endsWith('president')) setExpandedNavYears(current => new Set([...current, destination.year]));
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [data, phase]);
  useEffect(() => {
    const navigationMedia = matchMedia('(max-width: 760px)');
    const update = () => setViewportWidth(window.innerWidth);
    const updateNav = () => { if (!navigationMedia.matches) { const hadFocus = navRef.current?.contains(document.activeElement); setMobileNav(false); if (hadFocus) requestAnimationFrame(() => document.getElementById('main-content')?.focus()); } };
    window.addEventListener('resize', update);
    navigationMedia.addEventListener('change', updateNav);
    return () => { window.removeEventListener('resize', update); navigationMedia.removeEventListener('change', updateNav); };
  }, []);
  useEffect(() => { if (mobileNav) { mobileDialogRef.current?.showModal(); navRef.current?.querySelector('button')?.focus(); } }, [mobileNav]);
  useEffect(() => {
    const previous = document.body.style.overflow;
    if (mobileNav || information || inspectorOpen && mode === 'single') document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [mobileNav, information, inspectorOpen, mode]);

  const election = data.elections.find(e => e.id === electionId);
  useEffect(() => {
    if (phase !== 'ready') return;
    const metadata = pageMetadata(mode, election);
    document.title = metadata.title;
    const description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute('content', metadata.description);
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.append(canonical);
    }
    canonical.href = metadata.canonical;
    for (const [key, value] of Object.entries({ title: metadata.title, description: metadata.description, url: metadata.canonical })) {
      document.querySelector(`meta[property="og:${key}"]`)?.setAttribute('content', value);
    }
  }, [phase, mode, election]);
  const preResult = election?.phase === 'pre_result';
  const latestTaipei = election?.id === '2022-taipei'
    ? data.elections.filter(item => item.region === election.region && item.year > election.year && item.result?.countProgress)
      .sort((left, right) => right.year - left.year)[0] : null;
  const collectionCoverage = data.scope?.local_history_collection?.coverage?.find(item => item.year === election?.year && item.region === election?.region);
  const visibleCandidates = election ? (election.comparisonCandidateIds || election.candidates.map(c => c.id)).map(id => election.candidates.find(c => c.id === id)).filter(Boolean) : [];
  const institutions = useMemo(() => new Map(data.institutions.map(i => [i.id, i])), [data]);
  const interimElection = useMemo(() => interimCountElection(election), [election]);
  const tableSelection = useMemo(() => election ? selectSingleElectionPolls(data.polls, election, { view: pollView, within30Days,
    institutionKey: poll => publisherBrandId(publisherBrand(poll, institutions.get(poll.institutionId))) })
    : { rows: [], unresolvedCounts: { undatedInstitutionCount: 0, supportConflictInstitutionCount: 0 }, dateUnknownCount: 0, unfilteredCount: 0 },
  [data.polls, election, institutions, pollView, within30Days]);
  const baseRows = useMemo(() => tableSelection.rows
    .map(row => ({ ...row, evaluation: interimElection ? evaluatePoll(row.poll, interimElection, { within30Days: false }) : row.evaluation, brand: publisherBrand(row.poll, institutions.get(row.poll.institutionId)),
      originalBrand: institutions.get(row.poll.institutionId)?.brand,
      executorSearchName: executorSearchName(row.poll, institutions.get(row.poll.institutionId)) })), [tableSelection, institutions, interimElection]);
  const brandOptions = useMemo(() => electionBrandOptions(data, electionId), [data, electionId]);
  const rows = useMemo(() => filterAndSortRows(filterPublisherRows(baseRows, brandIds, institutions), { query, sortKey: sort.key, direction: sort.direction }), [baseRows, brandIds, institutions, query, sort]);
  const officialResult = useMemo(() => interimElection || (election?.phase !== 'pre_result' && election?.result?.status === 'verified')
    ? officialResultSummary(interimElection || election) : null, [election, interimElection]);
  const comparisonScope = useMemo(() => comparisonElections(data.elections, { years: comparisonYears, region: comparisonRegion }), [data, comparisonYears, comparisonRegion]);
  // Brand statistics take hundreds of milliseconds, so each scope and date window is computed once, only where shown.
  const statisticsCache = useMemo(() => new Map(), [data]);
  const brandStatistics = (scopeKey, elections) => {
    const key = JSON.stringify([scopeKey, within30Days]);
    if (!statisticsCache.has(key)) statisticsCache.set(key, compareInstitutionBrands(scopeKey ? { ...data, elections } : data, { within30Days }));
    return statisticsCache.get(key);
  };
  const scopeKey = comparisonYears || comparisonRegion ? JSON.stringify([comparisonYears, comparisonRegion]) : '';
  const scopedStatistics = phase === 'ready' && mode === 'comparison' ? brandStatistics(scopeKey, comparisonScope) : null;
  const directionStatistics = phase === 'ready' && mode === 'direction' ? brandStatistics('') : null;
  const minimumElections = comparisonMinimum(comparisonScope.length);
  const comparison = useMemo(() => scopedStatistics && filterComparisonBrands(scopedStatistics, { minimumFiveElections, minimum: minimumElections }), [scopedStatistics, minimumFiveElections, minimumElections]);
  const fullChartModel = useMemo(() => makeChartModel(election, rows, selectedId, chartMode), [election, rows, selectedId, chartMode]);
  const playbackFullModel = useMemo(() => makeChartModel(election, rows, '', chartMode), [election, rows, chartMode]);
  const playbackBaseModel = useMemo(() => playbackChartModel(playbackFullModel, NO_ROWS, false, ''), [playbackFullModel]);
  const timeline = useMemo(() => makePlaybackTimeline(election, rows, playbackFullModel), [election, rows, playbackFullModel]);
  const playbackScope = JSON.stringify([electionId, within30Days, brandIds, query, playbackFullModel?.kind, playbackFullModel?.candidateIds]);
  const playback = usePollPlayback(timeline, playbackScope);
  const requestedDay = playbackDay(playback.position ?? timeline.start);
  const snapshot = useMemo(() => playbackSnapshot(timeline, requestedDay), [timeline, requestedDay]);
  const resultVisible = !playback.active || playbackResultVisible(timeline, requestedDay);
  const hideResult = playback.active && !resultVisible;
  const effectiveSort = hideResult && sort.key === 'mae' ? { key: 'date', direction: 'desc' } : sort;
  const visibleRows = playback.active ? snapshot : rows;
  useEffect(() => { setTableHover(null); }, [visibleRows, electionId, mode]);
  const selected = visibleRows.find(row => row.poll.id === selectedId) || null;
  const shownOfficialSelected = officialSelected && resultVisible;
  const chartModel = playback.active ? playbackBaseModel : fullChartModel;
  const chartTitle = chartModel?.kind === 'strip' ? '兩人比例一維散點圖' : chartModel?.kind === 'ternary' ? '三人比例三角圖' : '候選人比例對照';

  useEffect(() => {
    if (!playback.active || playback.position === null) return;
    if (selection?.kind === 'poll' && !visibleRows.some(row => row.poll.id === selection.pollId) || selection?.kind === 'official' && !resultVisible) {
      updateView({ selection: null }, 'replace');
      setChartFocusRequest(null);
    }
  }, [playback.active, playback.position, visibleRows, selection, resultVisible]);
  useEffect(() => { if (!playback.active) setMotionPending(false); }, [playback.active]);

  useLayoutEffect(() => {
    const main = workspace.current;
    if (phase !== 'ready' || mode !== 'single' || !main) return;
    const measure = () => {
      const style = getComputedStyle(main);
      const width = main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setWorkspaceFlow(workspaceNeedsFlow(width, main.clientHeight));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    measure();
    return () => observer.disconnect();
  }, [phase, mode]);

  useLayoutEffect(() => {
    const entered = !previousPlayback.current.active && playback.active;
    const started = playback.active && !previousPlayback.current.playing && playback.playing;
    previousPlayback.current = { active: playback.active, playing: playback.playing };
    if (!entered && !started) return;
    const playbackEl = chartSection.current?.querySelector('.poll-playback');
    const chartEl = chartSection.current?.querySelector('.chart-surface');
    if (!playbackEl || !chartEl) return;
    const playbackRect = playbackEl.getBoundingClientRect();
    const chartRect = chartEl.getBoundingClientRect();
    if (isMobile) {
      const headerBottom = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0;
      const delta = playbackScrollDelta({ viewportTop: headerBottom, viewportBottom: window.innerHeight, playbackTop: playbackRect.top, chartTop: chartRect.top, chartBottom: chartRect.bottom });
      if (delta) window.scrollTo(0, Math.max(0, window.scrollY + delta));
      return;
    }
    const container = workspaceFlow ? workspace.current : chartSection.current;
    const box = container?.getBoundingClientRect();
    const delta = box ? playbackScrollDelta({ viewportTop: box.top, viewportBottom: box.bottom, playbackTop: playbackRect.top, chartTop: chartRect.top, chartBottom: chartRect.bottom }) : 0;
    if (delta) container.scrollTop = Math.max(0, container.scrollTop + delta);
  }, [playback.active, playback.playing, isMobile, workspaceFlow]);

  useEffect(() => {
    let gesture = null;
    const startGesture = event => { gesture = { x: event.clientX, y: event.clientY, moved: false }; };
    const trackGesture = event => { if (gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= 6) gesture.moved = true; };
    const cancelFromBackground = event => {
      if (gesture?.moved || mode !== 'single' || !selection || !(event.target instanceof Element)) return;
      if (event.target.closest('button, a, input, select, textarea, label, summary, [role="button"], [role="separator"], [role="dialog"], [contenteditable="true"], [data-poll-id], .poll-extra-shares-row, .official-result-row, .official-all-candidates-row, .chart-section, .detail, .detail-empty, .official-result, .inspector-heading h2, .inspector-heading p, dialog')) return;
      clearSelection();
    };
    document.addEventListener('pointerdown', startGesture, true);
    document.addEventListener('pointermove', trackGesture, true);
    document.addEventListener('click', cancelFromBackground);
    return () => { document.removeEventListener('pointerdown', startGesture, true); document.removeEventListener('pointermove', trackGesture, true); document.removeEventListener('click', cancelFromBackground); };
  }, [mode, selection]);

  // A newly opened page starts at the top; history traversal keeps the browser's own position.
  function scrollToPageStart(pollId = '') {
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      workspace.current?.scrollTo(0, 0);
      const container = tableScroll.current;
      if (!container) return;
      container.scrollTop = 0;
      const row = pollId && container.querySelector(`[data-poll-id="${CSS.escape(pollId)}"]`);
      if (row && container.scrollHeight > container.clientHeight) scrollRowIntoContainer(container, row);
    });
  }
  function handleElection(id, pollId = '', { revealNavigation = true } = {}) {
    playback.close();
    if (id !== electionId || mode !== 'single' || pollId) scrollToPageStart(pollId);
    const nextElection = data.elections.find(item => item.id === id);
    const nextPreResult = nextElection?.phase === 'pre_result';
    if (revealNavigation && nextElection && !nextElection.id.endsWith('president')) setExpandedNavYears(current => new Set([...current, nextElection.year]));
    updateView({ ...defaultView(data, id), within30Days: nextPreResult ? false : within30Days,
      pollView: pollId || nextPreResult ? 'history' : 'closing', selection: pollId ? { kind: 'poll', pollId } : null });
    setMobileNav(false);
    setChartFocusRequest(null); setAnnouncement('');
    setInspectorOpen(false);
    if (mobileNav) requestAnimationFrame(() => document.getElementById('main-content')?.focus());
  }
  function handleMode(value) {
    playback.close();
    if (value !== mode) scrollToPageStart();
    updateView({ mode: value, ...(['comparison', 'direction'].includes(value) && mode !== value ? { within30Days: true, minimumFiveElections: true, comparisonYears: null, comparisonRegion: '', directionKind: 'three', selection: null } : {}) });
    setMobileNav(false); setInspectorOpen(false);
    if (mobileNav) requestAnimationFrame(() => document.getElementById('main-content')?.focus());
  }
  function revealTableRow(selector, matchesSelection) {
    if (workspaceFlow) return;
    requestAnimationFrame(() => {
      const container = tableScroll.current;
      const row = container?.querySelector(selector);
      if (!row || !matchesSelection(viewRef.current.selection)) return;
      scrollRowIntoContainer(container, row);
    });
  }
  function handleSelect(id, fromTable = false, { openDetails = false } = {}) {
    playback.pause();
    setSelection({ kind: 'poll', pollId: id });
    if (openDetails) setInspectorOpen(true);
    if (!fromTable && !openDetails) revealTableRow(`[data-poll-id="${CSS.escape(id)}"]`, selection => selection?.kind === 'poll' && selection.pollId === id);
    setChartFocusRequest(previous => fromTable ? { kind: 'poll', pollId: id, electionId, sequence: (previous?.sequence || 0) + 1 } : null);
    setAnnouncement('已同步選取民調，圖表與詳情已更新。');
  }
  function handleSelectOfficial(fromTable = false, { openDetails = false } = {}) {
    playback.pause();
    if (!officialResult || !resultVisible) return;
    setSelection({ kind: 'official' });
    if (openDetails) setInspectorOpen(true);
    if (!fromTable && !openDetails) revealTableRow('.official-result-row', selection => selection?.kind === 'official');
    setChartFocusRequest(previous => fromTable && !chartModel?.resultHidden ? { kind: 'official', electionId, sequence: (previous?.sequence || 0) + 1 } : null);
    setAnnouncement('已選取大選結果。');
  }
  function clearSelection() {
    setSelection(null); setChartFocusRequest(null);
    setAnnouncement('已取消選取；圖表範圍保持不變。');
  }
  function handleSort(key) { if (hideResult && key === 'mae') return; playback.pause(); setSort(current => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' })); }
  function handleSortChange(value) { if (hideResult && value.key === 'mae') return; playback.pause(); setSort(value); }
  function openPlayback() {
    if (pollView !== 'history') updateView({ pollView: 'history' });
    setInspectorOpen(false);
    playback.open();
  }
  function closeNav() { setMobileNav(false); requestAnimationFrame(() => menuRef.current?.focus()); }
  function toggleNavigation() { if (isMobile) setMobileNav(value => !value); else setDesktopNavOpen(value => !value); }
  function toggleNavYear(year) { setExpandedNavYears(current => { const next = new Set(current); if (next.has(year)) next.delete(year); else next.add(year); return next; }); }
  function closeInspector() { setInspectorOpen(false); }
  function openInformation(kind) { informationReturnFocus.current = mobileNav ? menuRef.current : document.activeElement; setMobileNav(false); setInformation(kind); }
  function navKeyDown(event) {
    if (event.key === 'Escape') { event.preventDefault(); closeNav(); }
    if (event.key !== 'Tab') return;
    const items = [...event.currentTarget.querySelectorAll('button:not(:disabled), a[href], summary')].filter(item => item.getClientRects().length);
    if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
    else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0]?.focus(); }
  }

  const otherCatalogueCount = (data.catalogueCounts?.[electionId]?.historicalContexts || 0) + (data.catalogueCounts?.[electionId]?.heldRecords || 0);
  const hasActiveTableFilters = Boolean(query || brandIds !== null || within30Days);
  const closingIssueParts = [
    tableSelection.unresolvedCounts.undatedInstitutionCount > 0 && `調查日期全未知 ${tableSelection.unresolvedCounts.undatedInstitutionCount} 家`,
    tableSelection.unresolvedCounts.supportConflictInstitutionCount > 0 && `最新波次支持度衝突 ${tableSelection.unresolvedCounts.supportConflictInstitutionCount} 家`,
  ].filter(Boolean);
  const shownShare = (row, id) => {
    if (!showNormalized) return row.poll.shares?.[id];
    if (preResult) return normalizePollSupport(row.poll, election).values?.[id];
    if (row.evaluation.eligible) return row.evaluation.pollNormalized?.[id];
    const values = visibleCandidates.map(c => row.poll.shares?.[c.id]);
    const total = values.every(Number.isFinite) ? values.reduce((a, b) => a + b, 0) : 0;
    return total > 0 ? row.poll.shares?.[id] / total * 100 : null;
  };
  const nav = <>
    <ElectionNavigation elections={data.elections} electionId={electionId} active={mode === 'single'} expandedYears={expandedNavYears}
      onToggleYear={toggleNavYear} onSelect={id => handleElection(id, '', { revealNavigation: false })} />
    <div className="sidebar-secondary"><a className={mode === 'comparison' ? 'active' : ''} href="/comparison" aria-current={mode === 'comparison' ? 'page' : undefined} onClick={event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      handleMode('comparison');
    }}><ChartBar size={19} />跨場比較</a><a className={mode === 'direction' ? 'active' : ''} href="/error-direction" aria-current={mode === 'direction' ? 'page' : undefined} onClick={event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      handleMode('direction');
    }}><ChartBar size={19} />誤差方向</a><button onClick={() => openInformation('method')}><BookOpen size={19} />方法與來源</button><button onClick={() => openInformation('version')}><ClockCounterClockwise size={19} />版本與更正</button></div>
    <p className="sidebar-footnote">收錄 {data.polls.length} 筆民調<br />不代表完整民調資料庫</p>
  </>;

  return <>
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>跳至主要內容</a>
    <header className="app-header"><div className="brand"><button ref={menuRef} className="icon-button navigation-toggle" aria-label={(isMobile ? mobileNav : desktopNavOpen) ? '收合選舉導覽' : '展開選舉導覽'} title="展開／收合選舉導覽" aria-expanded={isMobile ? mobileNav : desktopNavOpen} aria-controls={isMobile ? 'mobile-election-navigation' : 'election-navigation'} onClick={toggleNavigation}><List size={23} /></button><h1>台灣選情劉伯溫</h1><p>台灣民調資料與歷史準確度</p></div><GitHubLinks /></header>
    <div className={['app-shell', !navigationVisible ? 'navigation-collapsed' : '', mode === 'comparison' ? 'comparison-mode' : ''].join(' ')}>
      <aside id="election-navigation" className="sidebar" aria-label="選舉導覽" hidden={!navigationVisible}>{nav}</aside>
      {mobileNav && <dialog ref={mobileDialogRef} className="mobile-nav-overlay" aria-label="選舉導覽選單" onCancel={event => { event.preventDefault(); closeNav(); }} onClick={event => { if (event.target === event.currentTarget) closeNav(); }}><aside id="mobile-election-navigation" ref={navRef} className="mobile-nav" onKeyDown={navKeyDown}><div className="mobile-nav-heading"><strong>台灣選情劉伯溫</strong><IconButton label="關閉選舉導覽" onClick={closeNav}><X size={22} /></IconButton></div>{nav}</aside></dialog>}
      <main ref={workspace} id="main-content" className={['main-content', mode === 'single' && phase === 'ready' ? 'single-workspace' : '', workspaceFlow ? 'workspace-flow' : 'workspace-columns', playback.active ? 'playback-mode' : ''].join(' ')} tabIndex="-1">
        <div className="workspace-top"><div><h2>{mode === 'single' ? shortTitle(election) : mode === 'direction' ? '誤差方向' : '跨場比較'}</h2>
          {phase === 'ready' && mode === 'single' && <CountProgress result={election?.result} interim={Boolean(interimElection)} concealed={hideResult} />}
        </div>
          {mode === 'single' && latestTaipei && !playback.active && <a className="text-link latest-election-link" href={electionPath(latestTaipei.id)} onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            handleElection(latestTaipei.id);
          }}>查看 {latestTaipei.year} 臺北市長{latestTaipei.phase === 'completed' ? '結果' : '開票'}</a>}
        </div>
        {phase === 'loading' ? <div className="page-state" role="status"><h3>正在讀取民調資料</h3><p>每筆附來源與調查資訊。</p></div> : phase === 'error' ? <div className="page-state error-state" role="alert"><WarningCircle size={32} /><h3>資料暫時無法載入</h3><p>{loadError}</p><button type="button" className="button primary" onClick={reload}>重新讀取</button></div> : <>
          {mode === 'direction' ? <ErrorDirection data={data} comparison={directionStatistics} kind={directionKind} within30Days={within30Days} onKindChange={value => updateView({ directionKind: value })} onWithin30DaysChange={setWithin30Days} onOpenElection={handleElection} /> : mode === 'comparison' ? <><ComparisonFilters elections={data.elections} years={comparisonYears} region={comparisonRegion} within30Days={within30Days} minimumFiveElections={minimumFiveElections} minimum={minimumElections} scopeCount={comparisonScope.length} shownCount={comparison.rows.length} totalCount={scopedStatistics.rows.length} onScopeChange={scope => updateView({ comparisonYears: scope.years, comparisonRegion: scope.region })} onWithin30DaysChange={setWithin30Days} onMinimumChange={value => updateView({ minimumFiveElections: value })} /><Comparison data={data} comparison={comparison} onOpenElection={handleElection} onShowAll={comparison.rows.length < scopedStatistics.rows.length ? () => updateView({ minimumFiveElections: false }) : null} /></> : <>
            <div className="single-analysis-grid">
            <aside className="chart-filters" aria-label="單場民調篩選">
              <div className="segmented poll-scope-toggle" role="group" aria-label="單場民調範圍"><button type="button" aria-pressed={pollView === 'closing'} onClick={() => setPollView('closing')}>封關</button><button type="button" aria-pressed={pollView === 'history'} onClick={() => setPollView('history')}>歷史</button></div>
              {pollView === 'history' && ['ternary', 'strip'].includes(chartModel?.kind) && <label className="window-toggle trajectory-toggle"><input type="checkbox" checked={showTrajectory} disabled={playback.active} onChange={e => updateView({ showTrajectory: e.target.checked })} />歷程路線{playback.active && '（播放器啟用時隱藏）'}</label>}
              {['ternary', 'strip'].includes(chartModel?.kind) && <label className="window-toggle"><input type="checkbox" checked={showNames} onChange={event => setShowNames(event.target.checked)} />顯示名稱</label>}
              <fieldset className="time-filter"><legend>時間篩選</legend><label className="window-toggle"><input type="checkbox" checked={within30Days} onChange={e => setWithin30Days(e.target.checked)} />選前 30 天</label><button className="text-link" aria-label="查看選前30天規則" onClick={() => openInformation('method')}><Info size={16} />篩選說明</button></fieldset>
              {playback.active && <div className="playback-institution-filter"><InstitutionFilter key={electionId} options={brandOptions} brandIds={brandIds} onChange={setBrandIds} /></div>}
            </aside>
            <section ref={chartSection} className="chart-section workspace-chart" aria-label="民調與大選結果圖表">
              <ChartOutcome key={electionId + '-' + playback.active} election={interimElection || election} summary={officialResult} concealed={hideResult} />
              <p className="chart-kicker">{chartTitle} · 正規化比例（%）</p>
              {chartModel?.candidateModes && <div className="chart-mode-controls"><div className="segmented chart-mode-toggle" role="group" aria-label="比較候選人數">
                <button type="button" aria-pressed={chartModel.kind === 'strip'} onClick={() => setChartMode('two')}>兩人（{chartModel.candidateModes.two} 筆）</button>
                <button type="button" aria-pressed={chartModel.kind === 'ternary'} onClick={() => setChartMode('three')}>三人（{chartModel.candidateModes.three} 筆）</button>
              </div>{chartModel.kind === 'strip' ? <p>圖上比例以這兩人的支持度合計為分母。</p> : !preResult && <p>圖上比例以三人合計為分母。主表 MAE 以{visibleCandidates.map(candidate => candidate.name).join('、')}兩人比較。</p>}</div>}
              <PollPlayback election={election} timeline={timeline} playback={{ ...playback, settling: motionPending }} onOpen={openPlayback} /><div className="playback-chart-wrap"><PollChart model={chartModel} election={election} rows={playback.active ? NO_ROWS : visibleRows} selectedId={playback.active ? '' : selected?.poll.id} officialSelected={!playback.active && shownOfficialSelected} showNames={showNames} showTrajectory={!playback.active && pollView === 'history' && showTrajectory} hoveredPoint={tableHover} focusRequest={playback.active ? null : chartFocusRequest} onSelect={handleSelect} onSelectOfficial={handleSelectOfficial} onClearSelection={clearSelection} playbackActive={playback.active} playbackModel={playbackFullModel} playbackTimeline={timeline} playback={playback} playbackSelectedId={selected?.poll.id} revealPlaybackResult={resultVisible} onPlaybackReady={playback.markReady} onPlaybackError={playback.pause} onMotionStatusChange={setMotionPending} /></div><PollPlaybackDetails election={election} resultComplete={officialResult?.complete} model={chartModel} timeline={timeline} playback={{ ...playback, settling: motionPending }} /></section>
            {!playback.active && <div className="single-table-workspace">
            <div className="display-toolbar"><fieldset className="ratio-options"><legend>顯示數值</legend><label className={showNormalized ? '' : 'active'}><input type="radio" name="display-ratio" checked={!showNormalized} onChange={() => setShowNormalized(false)} />原始支持度</label><label className={showNormalized ? 'active' : ''}><input type="radio" name="display-ratio" checked={showNormalized} onChange={() => setShowNormalized(true)} />正規化比例</label></fieldset><button className="icon-button help-button" aria-label="查看比例與平均絕對誤差（MAE） 計算方法" onClick={() => openInformation('method')}><Info size={18} /></button></div>
            <div className="table-toolbar"><InstitutionFilter key={electionId} options={brandOptions} brandIds={brandIds} onChange={setBrandIds} /></div>
            {query && <div className="active-search"><span>搜尋條件：{query}</span><button type="button" className="icon-button" aria-label="清除搜尋條件" onClick={() => setQuery('')}><X size={17} /></button></div>}
            {pollView === 'closing' && closingIssueParts.length > 0 && <p className="small muted" role="status">有 {closingIssueParts.join('；')}，未納入封關民調。</p>}
            {within30Days && tableSelection.dateUnknownCount > 0 && <p className="small muted">另有 {tableSelection.dateUnknownCount} 筆調查結束日未知，未套入 30 天範圍。<button className="inline-link" onClick={() => setWithin30Days(false)}>取消 30 天篩選</button></p>}
            <section className="data-panel" aria-label="單場民調資料">
              <div ref={tableScroll} className="data-table-scroll" tabIndex="0" role="region" aria-label="民調資料表">
                <PollTable election={election} title={shortTitle(election)} rows={visibleRows} candidates={visibleCandidates} officialResult={resultVisible ? officialResult : null} showNormalized={showNormalized} shownShare={shownShare} selectedId={selected?.poll.id} officialSelected={shownOfficialSelected} sort={effectiveSort} onSort={handleSort} onSortChange={handleSortChange} onSelect={handleSelect} onSelectOfficial={handleSelectOfficial} onHover={setTableHover} hideResult={hideResult} />
                {!visibleRows.length && <div className="table-empty"><Table size={32} />
                  {brandOptions.length ? <>
                    <h3>目前沒有符合條件的民調</h3>
                    <p>{pollView === 'closing' && tableSelection.unfilteredCount === 0 ? '已收錄品牌在「封關」條件下均無可納入波次（可能因調查結束日未知或最新支持度衝突）。' : '請調整機構、搜尋關鍵字或選前 30 天時間篩選條件。'}</p>
                    <div className="table-empty-actions">
                      {hasActiveTableFilters && <button type="button" className="button primary" onClick={() => { updateView({ query: '', brandIds: null, within30Days: false }); }}>重設機構與時間篩選</button>}
                      {pollView === 'closing' && <button type="button" className="button" onClick={() => setPollView('history')}>切換為歷史全部波次</button>}
                      {otherCatalogueCount > 0 && <button type="button" className="button" onClick={() => openInformation('catalogue')}>查看其他題目與來源（{otherCatalogueCount} 筆）</button>}
                    </div>
                  </> : otherCatalogueCount > 0 ? <>
                    <h3>主表尚無可比民調，來源目錄另有 {otherCatalogueCount} 筆其他題組</h3>
                    <p>這些紀錄為不同候選情境或非投票意向題，不併入主表比較。{collectionCoverage?.recordsFound === 0 ? '本場已檢查公開索引與來源，主表未收錄可比民調，不表示當年沒有進行民調。' : ''}</p>
                    <div className="table-empty-actions">
                      <button type="button" className="button primary" onClick={() => openInformation('catalogue')}>查看其他題目與來源（{otherCatalogueCount} 筆）</button>
                    </div>
                  </> : <>
                    <h3>本站尚未收錄這場選舉的民調</h3>
                    <p>{collectionCoverage?.recordsFound === 0 ? '本場已檢查公開索引與來源，但未查得可收錄的民調，不表示當年沒有進行民調。' : '目前資料集尚未收錄本場次的公開民調，不表示當年沒有進行民調。'}</p>
                    <div className="table-empty-actions">
                      <button type="button" className="button" onClick={() => openInformation('catalogue')}>查看來源目錄</button>
                    </div>
                  </>}
                </div>}
              </div>
              <footer className="table-footer"><span>{playback.active ? '播放日期前各品牌最新可繪波次' : pollView === 'closing' ? '各民調品牌取最新' : '顯示全部調查波次'}；共 {visibleRows.length} 筆{within30Days ? '（已套用選前 30 天）' : ''}{!preResult && resultVisible && '；大選結果列在首筆'}</span></footer>
            </section>
            <p className="score-note"><Info size={15} />{interimElection ? '暫計 MAE 依目前候選人票數計算，完整核對後才納入跨場比較。' : preResult ? '完整開票結果核對後才計算 MAE。' : playback.active ? '播放至投票日可查看官方結果。' : '切換表格比例不改圖表或分數。'}<button className="inline-link" onClick={() => openInformation('method')}>方法與來源</button><button className="inline-link" onClick={() => openInformation('catalogue')}>其他題目與來源</button></p>
            </div>}
            </div>
          </>}
        </>}
        <SiteFooter data={data} onOpenInformation={openInformation} />
      </main>
      {mode === 'single' && phase === 'ready' && <Inspector data={data} open={inspectorOpen} election={election} row={selected} officialSelected={shownOfficialSelected} institution={institutions.get(selected?.poll.institutionId)} onClearSelection={clearSelection} onClose={closeInspector} hideResult={hideResult} />}
    </div>
    <span className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
    {information && <InformationDialog kind={information} data={data} electionId={electionId} returnFocus={informationReturnFocus.current} onClose={() => setInformation('')} />}
  </>;
}


