import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChartScatter, Circle, Hand, MouseSimple, Square, Star, WarningCircle } from '@phosphor-icons/react';
import { chartPollPoints, chartRenderLayers, makeChartModel, makeChartTooltip, SELECTED_TRAJECTORY_COLOR } from './chart-model.mjs';
import { focusViewport, initialViewport, readViewportChange, resolveChartViewport, sameViewport, ternaryWeights, touchViewport, viewportLayout, viewportRelayout, zoomTernary } from './chart-viewport.mjs';
import { CandidateAvatar } from './CandidateAvatar.jsx';
import { ChartTooltip, useCursorTooltip } from './ChartTooltip.jsx';
import { candidateScaleGeometry, polygonPath, regionHoverGeometry } from './chart-hover.mjs';
import { PollPlaybackOverlay } from './PollPlaybackOverlay.jsx';
import { interimCountElection } from './result-model.mjs';
export function PollChart({ election, rows, model: providedModel, selectedId, officialSelected = false, showTrajectory = false, showNames = true, hoveredPoint = null, focusRequest, onSelect, onSelectOfficial, onClearSelection, playbackActive = false, playbackModel, playbackTimeline, playback, playbackSelectedId, revealPlaybackResult = false, onPlaybackReady, onPlaybackError, onMotionStatusChange }) {
  const target = useRef(null);
  const surface = useRef(null);
  const { controls: cursorTooltip, tooltip: floatingTooltip, id: cursorTooltipId } = useCursorTooltip(surface);
  const plotApi = useRef(null);
  const operations = useRef(Promise.resolve());
  const viewport = useRef({ scope: null, value: null, applied: null, customized: false, playbackActive: false, revision: 0 });
  const inputHandlers = useRef({});
  const renderScope = useRef(null);
  const handledFocus = useRef(null);
  const clipId = useId();
  const regionMove = useRef(null);
  const inputPointer = useRef('mouse');
  const pointer = useRef(null);
  const callback = useRef(onSelect);
  const officialCallback = useRef(onSelectOfficial);
  const clearCallback = useRef(onClearSelection);
  const gesture = useRef(null);
  const touchGesture = useRef(null);
  const touchTooltip = useRef(null);
  const lastTouchTap = useRef(null);
  const candidateGuide = useRef(null);
  const guideSync = useRef(null);
  const guidePress = useRef(null);
  const tableHover = useRef(null);
  const tableHoverSync = useRef(null);
  const playbackReady = useRef(onPlaybackReady);
  const playbackError = useRef(onPlaybackError);
  tableHover.current = hoveredPoint;
  callback.current = onSelect;
  officialCallback.current = onSelectOfficial;
  clearCallback.current = onClearSelection;
  playbackReady.current = onPlaybackReady;
  playbackError.current = onPlaybackError;
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [hover, setHover] = useState(null);
  const [tooltipSlot, setTooltipSlot] = useState(null);
  const [outline, setOutline] = useState(null);
  const [plotArea, setPlotArea] = useState(null);
  const [guideId, setGuideId] = useState('');
  const [coarsePointer, setCoarsePointer] = useState(() => matchMedia('(any-pointer: coarse)').matches);
  useEffect(() => {
    const media = matchMedia('(any-pointer: coarse)');
    const update = () => setCoarsePointer(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const model = useMemo(() => providedModel ?? makeChartModel(election, rows, selectedId), [providedModel, election, rows, selectedId]);
  const plotNames = playbackActive || showNames;
  const layers = useMemo(() => {
    const result = chartRenderLayers(model, rows, { touch: coarsePointer, showTrajectory });
    if (plotNames) return result;
    const hideNames = trace => trace.uid?.startsWith('polls') ? { ...trace, mode: 'markers' } : trace;
    return { ...result, points: result.points.map(hideNames), plot: result.plot.map(hideNames) };
  }, [model, rows, showTrajectory, coarsePointer, plotNames]);
  const selectionKey = JSON.stringify([officialSelected, model?.selectedId || '']);
  const playbackHasResult = playbackActive && playbackModel?.data?.some(trace => trace.uid === 'official-result');
  const interim = useMemo(() => Boolean(interimCountElection(election)), [election]);
  const hasOfficialResult = model?.data?.some(trace => trace.uid === 'official-result') || model?.kind === 'bar' && (interim || election?.result?.status === 'verified')
    || playbackHasResult && revealPlaybackResult;
  const pointChart = ['ternary', 'strip'].includes(model?.kind);
  const zoomPlayback = useCallback(event => inputHandlers.current.wheel?.(event), []);
  const touchPlayback = useCallback((event, playbackInput) => inputHandlers.current.touch?.(event, playbackInput), []);
  const playbackInteractive = playbackActive && !playback?.playing;
  const scope = model?.layout?.uirevision || `${election?.id}:${model?.kind}`;
  const dataScope = model?.layout?.datarevision || scope;
  useLayoutEffect(() => { tableHoverSync.current?.(); }, [hoveredPoint, scope, dataScope]);
  renderScope.current = dataScope;
  const clearGuide = () => {
    if (!candidateGuide.current) return;
    candidateGuide.current = null;
    setGuideId('');
    guideSync.current?.();
  };
  const activateGuide = (id, mode) => {
    inputHandlers.current.clearHover?.();
    candidateGuide.current = { id, mode, scope, dataScope };
    setGuideId(id);
    guideSync.current?.();
  };
  useLayoutEffect(() => {
    const guide = candidateGuide.current;
    if (guide && (guide.scope !== scope || guide.dataScope !== dataScope || error)) clearGuide();
  }, [scope, dataScope, error]);
  useLayoutEffect(() => {
    touchGesture.current = null;
    lastTouchTap.current = null;
  }, [playbackActive, playbackInteractive]);
  const missingScoreSelection = rows.some(row => row.poll.id === selectedId && !row.evaluation.eligible && !Number.isFinite(row.evaluation.provisionalMae));
  const chartLabel = playbackActive ? '民調時間回放圖。點圖表暫停，暫停後可查看圓點的民調提示。移動只表示視覺轉場。'
    : model?.kind === 'strip' ? `兩人比例一維散點圖。每筆民調以發布機構縮寫標在圓點內，同在水平線上；${model.legends[0].name}正規化支持度向右增加。${hasOfficialResult ? interim ? '空心紅星為暫計結果。' : '星號為官方結果。可計分民調與星號的水平距離等於 MAE。' : ''}${showTrajectory ? '歷程路線依調查開始日連接同品牌的可見民調，同日分岔，開始日未知不連線；向右的箭頭上彎，向左的箭頭下彎。' : ''}越接近選舉日越不透明，日期未知或非選前以空心點表示。滾輪或雙指水平縮放，拖曳平移，雙擊還原。重疊點可由表格逐筆選取。` : model?.kind === 'ternary' ? `三位候選人正規化比例三角圖。民調以發布機構縮寫標在圓點內，深色外框標示含非選票人選的原題。${hasOfficialResult ? interim ? '空心紅星為暫計結果。' : '星號為實際結果。' : ''}${showTrajectory ? '歷程路線依調查開始日連接同品牌的可見民調，同日分岔，開始日未知不連線。' : ''}滾輪或雙指縮放，拖曳平移，雙擊還原完整三角形。手機單點可看提示。${model.regions?.length ? (election.phase === 'pre_result' || model.resultHidden ? '點支持度領先區另顯示外框。' : '點勝選區另顯示外框。') : ''}點圖表底色可取消選取。表格可用鍵盤逐筆選取。`
      : `候選人民調與${interim ? '暫計' : '實際'}結果正規化比例對照圖。完整數值列於計算詳情。`;
  useEffect(() => {
    const element = target.current;
    if (!element) return;
    const wheel = event => inputHandlers.current.wheel?.(event);
    const touch = event => inputHandlers.current.touch?.(event);
    const dismissTouchTooltip = event => {
      if (touchTooltip.current && !element.contains(event.target) && !event.target.closest('.chart-tooltip-slot')) inputHandlers.current.clearHover?.();
      if (!element.parentElement.contains(event.target)) clearGuide();
    };
    const dismissGuide = event => {
      if (event.key !== 'Escape') return;
      if (candidateGuide.current) { event.preventDefault(); event.stopPropagation(); clearGuide(); }
      else if (touchTooltip.current) inputHandlers.current.clearHover?.();
    };
    element.addEventListener('wheel', wheel, { passive: false });
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) element.addEventListener(type, touch, { capture: true, passive: false });
    document.addEventListener('pointerdown', dismissTouchTooltip, true);
    document.addEventListener('keydown', dismissGuide, true);
    return () => {
      element.removeEventListener('wheel', wheel);
      for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) element.removeEventListener(type, touch, true);
      document.removeEventListener('pointerdown', dismissTouchTooltip, true);
      document.removeEventListener('keydown', dismissGuide, true);
      touchGesture.current = null;
      touchTooltip.current = null;
      lastTouchTap.current = null;
      inputHandlers.current = {};
      operations.current = operations.current.catch(() => {}).then(() => plotApi.current?.purge(element));
    };
  }, [model?.kind]);
  useEffect(() => {
    let active = true;
    let plot;
    let observer;
    let geometryObserver;
    let geometryFrame;
    let resizeFrame;
    let pendingViewport = null;
    let viewportBusy = false;
    let resizing = false;
    let hoveredMarker;
    let hoveredRegion;
    let focusedMarkers = [];
    const element = target.current;
    if (!element || !model || model.kind === 'unavailable') return;
    const initial = initialViewport(model);
    const reportError = () => {
      if (!active) return;
      setError(true);
      if (playbackActive) playbackError.current?.();
    };
    const runPlot = task => {
      operations.current = operations.current.catch(() => {}).then(() => { if (active && element.isConnected) return task(); });
      operations.current.catch(reportError);
      return operations.current;
    };
    // Input remains available while selection redraws wait in the Plotly queue.
    const runInput = task => {
      operations.current = operations.current.catch(() => {}).then(() => {
        if (target.current === element && renderScope.current === dataScope && viewport.current.scope === scope) return task();
      });
      operations.current.catch(reportError);
      return operations.current;
    };
    const scheduleViewport = (next, customized = true) => {
      viewport.current.value = next;
      viewport.current.customized = customized;
      pendingViewport = next;
      if (viewportBusy) return;
      viewportBusy = true;
      const flush = () => {
        if (!active || !pendingViewport) { viewportBusy = false; return; }
        const value = pendingViewport;
        pendingViewport = null;
        runInput(async () => {
          if (!active) return;
          await plot.relayout(element, viewportRelayout(value));
          if (active) viewport.current.applied = value;
        }).then(flush, () => { viewportBusy = false; });
      };
      flush();
    };
    const decorateMarker = marker => {
      if (marker === hoveredMarker) return;
      hoveredMarker?.classList.remove('chart-point-hover');
      hoveredMarker = marker;
      if (marker) {
        const base = marker.transform.baseVal.numberOfItems ? marker.transform.baseVal.getItem(0).matrix : new DOMMatrix();
        const matrix = new DOMMatrix([base.a, base.b, base.c, base.d, base.e, base.f]);
        // Emphasis retains the marker's actual size and data-point translation.
        element.parentElement.style.setProperty('--marker-hover-transform', matrix.toString());
        marker.classList.add('chart-point-hover');
      }
    };
    const decorateFocus = () => {
      if (!active) return;
      const markers = officialSelected ? [...element.querySelectorAll('.traceofficial-result .point')] : [];
      element.querySelectorAll('.chart-point-focused').forEach(point => { if (!markers.includes(point)) point.classList.remove('chart-point-focused'); });
      focusedMarkers = markers;
      markers.forEach(marker => {
        const base = marker.transform.baseVal.numberOfItems ? marker.transform.baseVal.getItem(0).matrix : new DOMMatrix();
        const matrix = new DOMMatrix([base.a, base.b, base.c, base.d, base.e, base.f]);
        marker.style.setProperty('--marker-focus-transform', matrix.toString());
        marker.classList.add('chart-point-focused');
      });
    };
    const clearRegion = () => {
      if (!hoveredRegion) return;
      const { path, fill, opacity, stroke, strokeOpacity, width, clipPath, clip } = hoveredRegion;
      path.style.fill = fill; path.style.fillOpacity = opacity; path.style.stroke = stroke; path.style.strokeOpacity = strokeOpacity; path.style.strokeWidth = width;
      path.style.clipPath = clipPath;
      clip.remove();
      path.classList.remove('chart-region-raised');
      hoveredRegion = null;
    };
    const clearHover = () => {
      decorateMarker(null);
      clearRegion();
      touchTooltip.current = null;
      setHover(null);
      setOutline(null);
      cursorTooltip.clear();
    };
    let guideGroup;
    let guideSignature;
    const syncGuide = () => {
      if (!active) return;
      const guide = candidateGuide.current;
      const index = model.legends?.findIndex(candidate => candidate.id === guide?.id);
      const background = element.querySelector('.ternarylayer .plotbg');
      const original = background?.querySelector(':scope > path');
      const valid = guide?.scope === scope && guide.dataScope === dataScope && model.kind === 'ternary' && index >= 0 && original;
      element.classList.toggle('chart-candidate-guide-active', Boolean(valid));
      if (!valid) { element.querySelectorAll('.chart-candidate-guide').forEach(group => group.remove()); guideGroup = null; guideSignature = null; return; }
      const box = original.getBBox();
      const geometry = candidateScaleGeometry({ left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height }, viewport.current.value, index);
      if (!geometry) return;
      const color = model.legends[index].color;
      const signature = JSON.stringify([geometry, color, original.getAttribute('d')]);
      if (guideGroup?.isConnected && guideSignature === signature) return;
      if (!guideGroup?.isConnected) {
        background.querySelectorAll('.chart-candidate-guide').forEach(group => group.remove());
        guideGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        guideGroup.setAttribute('class', 'chart-candidate-guide');
        guideGroup.setAttribute('pointer-events', 'none');
        guideGroup.setAttribute('aria-hidden', 'true');
        background.append(guideGroup);
      }
      const svg = (tag, attributes, text) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
        if (text !== undefined) node.textContent = text;
        return node;
      };
      const gradientId = `${clipId}-candidate-guide`;
      const { gradient } = geometry;
      const fill = svg('linearGradient', { id: gradientId, gradientUnits: 'userSpaceOnUse', x1: gradient.from[0], y1: gradient.from[1], x2: gradient.to[0], y2: gradient.to[1] });
      fill.append(svg('stop', { offset: 0, 'stop-color': color, 'stop-opacity': gradient.startOpacity }), svg('stop', { offset: 1, 'stop-color': color, 'stop-opacity': gradient.endOpacity }));
      const definitions = svg('defs', {});
      definitions.append(fill);
      const nodes = [definitions, svg('path', { class: 'chart-guide-background', d: original.getAttribute('d'), fill: `url(#${gradientId})` })];
      for (const tick of geometry.ticks) {
        const [start, end] = tick.points;
        nodes.push(svg('line', { class: 'chart-guide-line', x1: start[0], y1: start[1], x2: end[0], y2: end[1] }));
        for (const label of tick.labels) {
          if (label.point) nodes.push(svg('line', { class: 'chart-guide-tick', x1: label.point[0], y1: label.point[1], x2: label.end[0], y2: label.end[1] }));
          nodes.push(svg('text', { class: 'chart-guide-label', x: label.x, y: label.y, 'text-anchor': label.anchor, 'dominant-baseline': 'middle' }, tick.label));
        }
      }
      guideGroup.replaceChildren(...nodes);
      guideSignature = signature;
    };
    guideSync.current = syncGuide;
    if (touchTooltip.current?.scope !== dataScope || touchTooltip.current?.selectionKey !== selectionKey) touchTooltip.current = null;
    if (touchGesture.current?.scope !== dataScope) touchGesture.current = null;
    setHover(touchTooltip.current);
    setOutline(null);
    cursorTooltip.clear();
    setError(false);
    import('plotly.js-dist-min').then(async module => {
      if (!active) return;
      plot = module.default;
      plotApi.current = plot;
      // HTML labels stay within the chart when its workspace scrolls.
      const htmlTooltip = pointChart;
      const traces = layers.points;
      const syncTableHover = () => {
        element.querySelectorAll('.chart-point-table-hover').forEach(point => point.classList.remove('chart-point-table-hover'));
        const hit = tableHover.current;
        if (!active || !htmlTooltip || !hit) return;
        traces.forEach(trace => {
          element.querySelectorAll(`.trace${CSS.escape(trace.uid || '')} .point`).forEach((point, index) => {
            if (hit.actual ? trace.uid === 'official-result' : trace.uid !== 'official-result' && trace.customdata?.[index] === hit.pollId) point.classList.add('chart-point-table-hover');
          });
        });
      };
      tableHoverSync.current = syncTableHover;
      const decorateOpenPoints = () => traces.forEach(trace => {
        element.querySelectorAll(`.trace${CSS.escape(trace.uid || '')} .point`).forEach((point, index) => {
          point.classList.toggle('chart-point-open', trace.marker?.symbol?.[index] === 'circle-open');
        });
      });
      const decoratePointHalos = () => {
        element.querySelectorAll('.chart-selection-halo, .chart-route-point-halo').forEach(halo => {
          const owner = halo.classList.contains('chart-selection-halo') ? '.tracepolls-selected' : '.tracepolls-foreground';
          if (!halo.nextElementSibling?.classList.contains('point') || !halo.closest(owner)) halo.remove();
        });
        const syncHalo = (point, className) => {
          let halo = point.previousElementSibling;
          if (!halo?.classList.contains(className)) {
            halo = point.cloneNode(false);
            halo.setAttribute('class', className);
            halo.removeAttribute('style');
            halo.setAttribute('aria-hidden', 'true');
            point.before(halo);
          }
          for (const attribute of ['d', 'transform']) {
            const value = point.getAttribute(attribute);
            if (value === null) halo.removeAttribute(attribute);
            else if (halo.getAttribute(attribute) !== value) halo.setAttribute(attribute, value);
          }
        };
        element.querySelectorAll('.tracepolls-foreground .point').forEach(point => syncHalo(point, 'chart-route-point-halo'));
        const selectedPoint = element.querySelector('.tracepolls-selected .point');
        if (selectedPoint) syncHalo(selectedPoint, 'chart-selection-halo');
      };
      const chartHeight = () => Math.max(385, element.parentElement.clientHeight);
      await runPlot(async () => {
        viewport.current = resolveChartViewport(viewport.current, { scope, initial, playbackActive });
        const applied = viewport.current.value;
        const layout = viewportLayout(model.layout, applied);
        const uirevision = layout.uirevision ? `${layout.uirevision}:${viewport.current.revision}` : layout.uirevision;
        // Selection moves points between traces even when their coordinates do not change.
        await plot.react(element, layers.plot, { ...layout, uirevision, datarevision: JSON.stringify([layout.datarevision, selectionKey, showTrajectory, plotNames]), autosize: false, width: Math.max(1, element.parentElement.clientWidth), height: chartHeight(), paper_bgcolor: '#fff', font: { family: 'Noto Sans TC, Microsoft JhengHei, sans-serif', color: '#526580', size: 11 }, showlegend: false, hovermode: 'closest' }, { responsive: false, displayModeBar: false, scrollZoom: false, showAxisRangeEntryBoxes: false, doubleClick: htmlTooltip ? false : 'reset+autosize', locale: 'zh-TW' });
        if (active) viewport.current.applied = applied;
      });
      if (!active) return;
      decorateOpenPoints(); decorateFocus(); decoratePointHalos(); syncTableHover();
      element.removeAllListeners?.('plotly_click');
      element.removeAllListeners?.('plotly_hover');
      element.removeAllListeners?.('plotly_unhover');
      element.removeAllListeners?.('plotly_relayout');
      element.removeAllListeners?.('plotly_relayouting');
      element.removeAllListeners?.('plotly_afterplot');
      const rememberViewport = change => {
        if (!active) return;
        if (!viewportBusy && !resizing) {
          const previous = viewport.current.value;
          const next = readViewportChange(previous, change, initial);
          viewport.current.value = next;
          viewport.current.applied = next;
          if (change['xaxis.autorange'] === true) viewport.current.customized = false;
          else if (!sameViewport(previous, next)) viewport.current.customized = true;
        }
        clearHover();
        clearGuide();
      };
      element.on('plotly_relayout', rememberViewport);
      element.on('plotly_relayouting', rememberViewport);
      const triangleBounds = () => element.querySelector('.ternarylayer .plotbg > path')?.getBoundingClientRect();
      const plotBounds = () => model.kind === 'ternary' ? triangleBounds() : element.querySelector('.nsewdrag')?.getBoundingClientRect();
      const insidePlot = (bounds, x, y) => model.kind === 'ternary' ? Boolean(ternaryWeights(bounds, x, y))
        : bounds && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
      const regionPaths = () => !model.regions?.length ? [] : model.kind === 'ternary' ? [...element.querySelectorAll('.ternarylayer path.js-fill')]
        : model.regions.map((_, index) => element.querySelector(`.shapelayer path[data-index="${index}"]`));
      const regionIndexAt = event => {
        const position = new DOMPoint(event.clientX, event.clientY);
        return regionPaths().findIndex(path => { const matrix = path?.getScreenCTM(); return matrix && path.isPointInFill(position.matrixTransform(matrix.inverse())); });
      };
      const updatePlotArea = () => {
        if (!active || !htmlTooltip) return;
        const area = model.kind === 'ternary' ? triangleBounds() : element.querySelector('.nsewdrag')?.getBoundingClientRect();
        if (!area || area.width <= 0 || area.height <= 0) return;
        const bounds = element.getBoundingClientRect();
        const next = { scope, left: area.left - bounds.left, right: area.right - bounds.left, top: area.top - bounds.top, bottom: area.bottom - bounds.top, width: bounds.width };
        setPlotArea(previous => previous && Object.keys(next).every(key => previous[key] === next[key]) ? previous : next);
        if (playbackActive) playbackReady.current?.();
      };
      geometryObserver = new MutationObserver(() => {
        if (geometryFrame) return;
        geometryFrame = requestAnimationFrame(() => { geometryFrame = null; updatePlotArea(); });
      });
      const geometryRoot = element.querySelector('.ternarylayer .plotbg') || element.querySelector('.draglayer');
      if (geometryRoot) geometryObserver.observe(geometryRoot, { attributes: true, childList: true, subtree: true, attributeFilter: ['d', 'transform', 'width', 'height'] });
      element.on('plotly_afterplot', () => { decorateOpenPoints(); decorateFocus(); decoratePointHalos(); syncTableHover(); syncGuide(); requestAnimationFrame(updatePlotArea); });
      updatePlotArea();
      syncGuide();
      const wheel = event => {
        if (!['ternary', 'strip'].includes(model.kind)) return;
        const bounds = plotBounds();
        if (!insidePlot(bounds, event.clientX, event.clientY)) return;
        event.preventDefault();
        clearHover();
        clearGuide();
        const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1);
        const anchor = model.kind === 'ternary' ? ternaryWeights(bounds, event.clientX, event.clientY) : { bounds, x: event.clientX, y: event.clientY };
        const next = model.kind === 'ternary' ? zoomTernary(viewport.current.value, anchor, delta)
          : touchViewport(viewport.current.value, anchor.bounds, { ...anchor, distance: 1 }, { ...anchor, distance: Math.exp(-Math.max(-240, Math.min(240, delta)) / 1000) });
        if (!sameViewport(viewport.current.value, next)) scheduleViewport(next);
      };
      const reset = () => {
        if (!initial || renderScope.current !== dataScope) return;
        clearHover();
        clearGuide();
        scheduleViewport(initial, false);
      };
      const markerMatrix = marker => {
        const parent = marker?.parentNode.getScreenCTM();
        return parent && (marker.transform.baseVal.numberOfItems ? parent.multiply(marker.transform.baseVal.getItem(0).matrix) : parent);
      };
      const markerBox = marker => {
        const matrix = markerMatrix(marker);
        if (!matrix) return null;
        const box = marker.getBBox();
        const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
        const left = Math.min(...corners.map(point => point.x));
        const top = Math.min(...corners.map(point => point.y));
        const center = new DOMPoint(0, 0).matrixTransform(matrix);
        return { left, top, centerX: center.x, centerY: center.y, width: Math.max(...corners.map(point => point.x)) - left, height: Math.max(...corners.map(point => point.y)) - top };
      };
      inputHandlers.current = { wheel: event => { clearHover(); wheel(event); }, clearHover,
        unhighlight: () => { decorateMarker(null); clearRegion(); setOutline(null); },
        reset: event => { if (insidePlot(plotBounds(), event.clientX, event.clientY)) reset(); }, clearFromBackground: event => {
        if (!htmlTooltip) return;
        const hit = pointHitsAt(event, 4)[0];
        if (hit) {
          if (hit.actual) officialCallback.current?.();
          else if (hit.pollId) callback.current(hit.pollId, false, { openDetails: false });
          event.stopPropagation();
          return;
        }
        const bounds = model.kind === 'ternary' ? triangleBounds() : element.querySelector('.nsewdrag')?.getBoundingClientRect();
        const inside = model.kind === 'ternary' ? ternaryWeights(bounds, event.clientX, event.clientY)
          : bounds && event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
        if (!inside && (!element.contains(event.target) || event.target.closest?.('text'))) { clearGuide(); return; }
        clearGuide(); clearHover(); clearCallback.current?.();
      } };
      const tracePoints = uid => element.querySelectorAll(`.trace${CSS.escape(uid)} .point`);
      const markerForHit = hit => hit && tracePoints(hit.traceUid)[hit.pointIndex];
      const plotlyHit = point => {
        if (!point?.data?.uid) return null;
        const pointIndex = point.pointNumber ?? point.pointIndex;
        return { pollId: point.customdata, actual: point.data.uid === 'official-result', traceUid: point.data.uid, pointIndex, candidateId: point.data.candidateIds?.[pointIndex] };
      };
      const pointHitsAt = (event, padding = 5, minimumRadius = 0) => {
        if (!Number.isFinite(event?.clientX) || !Number.isFinite(event?.clientY)) return [];
        return traces.flatMap(trace => [...tracePoints(trace.uid)].flatMap((point, index) => {
          const box = markerBox(point);
          if (!box?.width) return [];
          const distance = Math.hypot(event.clientX - box.centerX, event.clientY - box.centerY);
          const direct = point.isPointInFill(new DOMPoint(event.clientX, event.clientY).matrixTransform(markerMatrix(point).inverse()));
          return direct || distance <= Math.max(Math.max(box.width, box.height) / 2 + padding, minimumRadius) ? [{ pollId: trace.customdata?.[index], actual: trace.uid === 'official-result', traceUid: trace.uid, pointIndex: index, candidateId: trace.candidateIds?.[index], selected: trace.uid === 'selected-poll' || trace.uid.endsWith('-selected') || officialSelected && trace.uid === 'official-result', direct, distance }] : [];
        })).reverse().sort((a, b) => Number(b.direct) - Number(a.direct) || a.distance - b.distance || Number(b.selected) - Number(a.selected));
      };
      const getTouchHit = (event, playbackInput) => playbackInput ? playbackInput.hit(event) : pointHitsAt(event, 0, 22)[0];
      const touchTap = (event, playbackInput) => {
        const hit = getTouchHit(event, playbackInput);
        if (!hit && !insidePlot(plotBounds(), event.clientX, event.clientY)) return;
        if (!hit && candidateGuide.current) { clearGuide(); clearHover(); clearCallback.current?.(); return; }
        const regionId = !hit ? model.regions?.[regionIndexAt(event)]?.id : null;
        const tapTarget = hit?.key ?? JSON.stringify(hit?.actual ? ['official', hit.candidateId] : hit?.pollId ? ['poll', hit.pollId, hit.candidateId] : ['region', regionId]);
        const previous = lastTouchTap.current;
        const now = performance.now();
        if (previous?.scope === dataScope && previous.target === tapTarget && now - previous.time < 300 && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 20) {
          lastTouchTap.current = null;
          reset();
          return;
        }
        lastTouchTap.current = { scope: dataScope, target: tapTarget, time: now, x: event.clientX, y: event.clientY };
        if (playbackInput) { playbackInput.tap(hit); return; }
        const contents = makeChartTooltip(election, model, rows, hit || { regionId });
        if (!contents) { clearCallback.current?.(); return; }
        const next = { ...contents, scope: dataScope, regionId, selectionKey: JSON.stringify([Boolean(hit?.actual), hit?.actual ? '' : hit?.pollId || '']) };
        touchTooltip.current = next;
        setHover(next);
        if (hit?.actual) officialCallback.current?.();
        else if (hit?.pollId) callback.current(hit.pollId, false, { openDetails: false });
        else if (regionId) {
          drawRegion(model.regions.findIndex(region => region.id === regionId));
          clearCallback.current?.();
        }
      };
      const touchSample = touches => {
        const points = [...touches].sort((a, b) => a.identifier - b.identifier);
        if (!points.length || points.length > 2) return null;
        return { x: points.reduce((value, point) => value + point.clientX, 0) / points.length, y: points.reduce((value, point) => value + point.clientY, 0) / points.length,
          distance: points.length === 2 ? Math.hypot(points[0].clientX - points[1].clientX, points[0].clientY - points[1].clientY) : 0,
          ids: points.map(point => point.identifier).join(':') };
      };
      inputHandlers.current.touch = (event, playbackInput) => {
        if (!htmlTooltip || playbackActive !== Boolean(playbackInput)) return;
        const sample = touchSample(event.touches);
        let state = touchGesture.current;
        if (!state) {
          const bounds = plotBounds();
          if (event.type !== 'touchstart' || !sample || !bounds || !insidePlot(bounds, sample.x, sample.y) && !getTouchHit({ clientX: sample.x, clientY: sample.y }, playbackInput)) return;
          state = { scope: dataScope, bounds, viewport: viewport.current.value, value: viewport.current.value, start: sample, tap: sample, moved: sample.distance > 0 };
          touchGesture.current = state;
        }
        // Plotly tracks one changed touch as a mouse drag; own the entire touch sequence to avoid competing updates.
        event.preventDefault();
        event.stopPropagation();
        inputPointer.current = 'touch';
        clearHover();
        playbackInput?.clear();
        gesture.current = { moved: true, touchHandled: true };
        if (event.type === 'touchcancel') { clearGuide(); touchGesture.current = null; lastTouchTap.current = null; return; }
        if (sample?.distance > 0) clearGuide();
        if (!event.touches.length) {
          touchGesture.current = null;
          const end = event.changedTouches[0];
          if (!state.moved && end && Math.hypot(end.clientX - state.tap.x, end.clientY - state.tap.y) < 6) touchTap(end, playbackInput);
          else lastTouchTap.current = null;
          return;
        }
        if (!sample || sample.ids !== state.start?.ids) {
          clearGuide();
          state.moved = true;
          state.start = sample;
          state.viewport = state.value;
          return;
        }
        if (event.type !== 'touchmove') return;
        if (Math.hypot(sample.x - state.tap.x, sample.y - state.tap.y) >= 6 || sample.distance > 0) state.moved = true;
        if (!state.moved) return;
        clearGuide();
        const next = touchViewport(state.viewport, state.bounds, state.start, sample);
        state.value = next;
        if (!sameViewport(viewport.current.value, next)) scheduleViewport(next);
      };
      const drawRegion = index => {
        if (candidateGuide.current) return false;
        const bounds = element.getBoundingClientRect();
        const plotArea = plotBounds();
        const paths = regionPaths();
        const path = paths[index];
        const region = model.regions?.[index];
        if (!plotArea || !path || !region) { clearRegion(); setOutline(null); return false; }
        if (hoveredRegion?.path !== path) {
          clearRegion(); decorateMarker(null);
          const clip = document.createElementNS('http://www.w3.org/2000/svg', 'clipPath');
          clip.id = `${clipId}-region`;
          clip.setAttribute('clipPathUnits', 'userSpaceOnUse');
          const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          shape.setAttribute('d', path.getAttribute('d'));
          clip.append(shape);
          path.parentNode.append(clip);
          const markerMask = [...element.querySelectorAll('.scatterlayer .point')].map(point => {
            const box = point.getBoundingClientRect();
            if (!box.width || box.right < bounds.left || box.left > bounds.right || box.bottom < bounds.top || box.top > bounds.bottom) return '';
            const left = box.left - bounds.left - 2;
            const right = box.right - bounds.left + 2;
            const top = box.top - bounds.top - 2;
            const bottom = box.bottom - bounds.top + 2;
            return polygonPath([[left, top], [right, top], [right, bottom], [left, bottom]]);
          }).join('');
          hoveredRegion = { path, fill: path.style.fill, opacity: path.style.fillOpacity, stroke: path.style.stroke, strokeOpacity: path.style.strokeOpacity, width: path.style.strokeWidth, clipPath: path.style.clipPath, clip, markerMask };
          path.classList.add('chart-region-raised');
          path.style.fill = region.regionColor;
          path.style.fillOpacity = '0.32';
          path.style.stroke = region.regionColor;
          path.style.strokeOpacity = '1';
          path.style.strokeWidth = '2px';
          path.style.clipPath = `url(#${clip.id})`;
        }
        const area = { left: plotArea.left - bounds.left, right: plotArea.right - bounds.left, top: plotArea.top - bounds.top, bottom: plotArea.bottom - bounds.top };
        const geometry = regionHoverGeometry(model.kind, area, viewport.current.value, index);
        setOutline(geometry ? { ...geometry, color: region.regionColor, fill: model.kind === 'strip' ? 'none' : region.hoverFill, markerMask: hoveredRegion.markerMask } : null);
        return true;
      };
      const showHover = event => {
        if (event.buttons || gesture.current?.moved && !gesture.current.released) { clearHover(); return; }
        if (touchTooltip.current) { touchTooltip.current = null; setHover(null); }
        pointer.current = { clientX: event.clientX, clientY: event.clientY };
        const inside = insidePlot(plotBounds(), event.clientX, event.clientY);
        const hit = inside ? pointHitsAt(event, 0)[0] : null;
        if (hit) {
          decorateMarker(markerForHit(hit));
          clearRegion();
          setOutline(null);
          cursorTooltip.show(`point:${hit.traceUid}:${hit.pointIndex}`, event, () => makeChartTooltip(election, model, rows, hit), { onDismiss: () => inputHandlers.current.unhighlight?.() });
          return;
        }
        decorateMarker(null);
        if (cursorTooltip.retain(event)) return;
        if (candidateGuide.current) return;
        const index = inside ? regionIndexAt(event) : -1;
        if (!drawRegion(index)) { clearRegion(); setOutline(null); return; }
        const regionId = model.regions[index].id;
        cursorTooltip.show(`region:${regionId}`, event, () => makeChartTooltip(election, model, rows, { regionId }), { follow: false, onDismiss: () => inputHandlers.current.unhighlight?.() });
      };
      if (htmlTooltip) regionMove.current = showHover;
      element.on('plotly_click', event => {
        if (gesture.current?.moved) return;
        const point = event.points?.[0];
        const position = event.event || pointer.current;
        const hit = pointHitsAt(position, 4)[0] || (!position ? plotlyHit(point) : null);
        if (gesture.current) gesture.current.pointHit = Boolean(hit);
        if (!hit) { clearGuide(); clearHover(); clearCallback.current?.(); return; }
        if (hit.actual) officialCallback.current?.();
        else if (hit.pollId) callback.current(hit.pollId, false, { openDetails: false });
      });
      if (focusRequest && handledFocus.current !== focusRequest) {
        const matchesSelection = focusRequest.kind === 'official' ? officialSelected : focusRequest.pollId === model.selectedId;
        if (focusRequest.electionId === election.id && matchesSelection && initial) {
          await runPlot(async () => {
            const current = viewport.current.value;
            const next = focusViewport(current, initial, chartPollPoints(model, focusRequest.pollId, focusRequest.kind === 'official'));
            if (next === current) return;
            viewport.current.value = next;
            viewport.current.customized = true;
            await plot.relayout(element, viewportRelayout(next));
            if (active) viewport.current.applied = next;
          });
          if (active) handledFocus.current = focusRequest;
        }
      }
      if (!active) return;
      if (touchTooltip.current?.regionId) drawRegion(model.regions.findIndex(region => region.id === touchTooltip.current.regionId));
      let previousSize = `${element.parentElement.clientWidth}:${chartHeight()}`;
      observer = new ResizeObserver(() => {
        if (!active || !element.isConnected || resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
          resizeFrame = null;
          if (!element.parentElement.clientWidth) return;
          updatePlotArea();
          const height = chartHeight();
          const size = `${element.parentElement.clientWidth}:${height}`;
          if (size === previousSize) return;
          previousSize = size;
          touchGesture.current = null;
          lastTouchTap.current = null;
          clearHover();
          clearGuide();
          runPlot(async () => {
            resizing = true;
            try {
              await plot.relayout(element, { width: element.parentElement.clientWidth, height, ...(viewport.current.value ? viewportRelayout(viewport.current.value) : {}) });
            } finally {
              resizing = false;
            }
            requestAnimationFrame(updatePlotArea);
          });
        });
      });
      observer.observe(element.parentElement);
      const svgContainer = element.querySelector('.svg-container');
      if (svgContainer) observer.observe(svgContainer);
    }).catch(reportError);
    return () => { active = false; pendingViewport = null; decorateMarker(null); tableHoverSync.current = null; element.querySelectorAll('.chart-point-table-hover').forEach(point => point.classList.remove('chart-point-table-hover')); focusedMarkers.forEach(marker => marker.classList.remove('chart-point-focused')); clearRegion(); guideGroup?.remove(); element.classList.remove('chart-candidate-guide-active'); if (guideSync.current === syncGuide) guideSync.current = null; regionMove.current = null; observer?.disconnect(); geometryObserver?.disconnect(); if (resizeFrame) cancelAnimationFrame(resizeFrame); if (geometryFrame) cancelAnimationFrame(geometryFrame); };
  }, [election, rows, model, selectedId, officialSelected, focusRequest, retry, coarsePointer, layers, showTrajectory, playbackActive, cursorTooltip]);
  if (!model || model.kind === 'unavailable') return <div className="chart-empty"><ChartScatter size={34} weight="light" aria-hidden="true" /><strong>{model?.reason || (missingScoreSelection ? '這筆資料缺少可計算的支持度' : election ? '目前沒有足夠資料繪製圖表' : '請先選取一場選舉')}</strong><p>{missingScoreSelection ? '查看來源與備註，確認題目及候選人支持度。' : election ? '大選結果與每筆來源仍可由表格的「詳情」查閱。' : '選取民調後查看候選人比例與實際結果。'}</p></div>;
  return <>
    {!error && model.kind === 'strip' && <div className="chart-binary-candidates" aria-label="候選人圖例">{[...model.legends].reverse().map(item => <span key={item.id} className="chart-candidate-legend"><CandidateAvatar candidate={item} />{item.name}</span>)}</div>}
    <div className="chart-interaction">
    <div ref={surface} className={'chart-surface' + (pointChart ? ' point-chart' : '') + (model.kind === 'strip' ? ' strip-chart' : '') + (model.kind === 'ternary' ? ' ternary-chart' : '')} style={{ '--trajectory-color': SELECTED_TRAJECTORY_COLOR }}
      onPointerDownCapture={event => { if (playbackActive) return; inputPointer.current = event.pointerType || 'mouse'; if (event.target.closest('.chart-candidate')) { gesture.current = null; return; } inputHandlers.current.clearHover?.(); gesture.current = event.button === 0 ? { x: event.clientX, y: event.clientY, moved: false } : null; }}
      onPointerMoveCapture={event => {
        if (playbackActive) return;
        inputPointer.current = event.pointerType || inputPointer.current;
        if (guidePress.current && event.buttons && Math.hypot(event.clientX - guidePress.current.x, event.clientY - guidePress.current.y) >= 6) { guidePress.current.moved = true; clearGuide(); }
        if (gesture.current && !event.buttons) gesture.current.released = true;
        if (gesture.current && !gesture.current.released && Math.hypot(event.clientX - gesture.current.x, event.clientY - gesture.current.y) >= 6) { gesture.current.moved = true; clearGuide(); }
      }}
      onPointerUpCapture={() => { if (!playbackActive && gesture.current) gesture.current.released = true; }}
      onPointerCancel={() => { if (playbackActive) return; gesture.current = null; guidePress.current = { moved: true }; clearGuide(); }}
      onClickCapture={event => {
        if (playbackActive) return;
        if (event.target.closest('.chart-candidate')) return;
        const start = gesture.current;
        gesture.current = null;
        if (start?.touchHandled) { event.stopPropagation(); return; }
        // Plotly suppresses native dblclick; the second click still carries the browser's click count.
        if (event.detail === 2 && !start?.moved) { inputHandlers.current.reset?.(event); return; }
        if (start && !start.moved && !start.pointHit && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) inputHandlers.current.clearFromBackground?.(event);
      }}
      onPointerMove={event => {
        if (event.pointerType !== 'mouse') return;
        if (!playbackActive && !event.target.closest('.chart-candidate')) regionMove.current?.(event);
        else if (playbackActive && !event.target.closest('.playback-overlay')) cursorTooltip.retain(event);
      }}
      onPointerLeave={event => { if (!playbackActive && event.pointerType === 'mouse' && !touchTooltip.current) inputHandlers.current.unhighlight?.(); }}>
      <div className="plot" ref={target} hidden={error} role="img" aria-label={(showNames ? chartLabel : chartLabel.replace('以發布機構縮寫標在圓點內', '以圓點表示')) + (!playbackActive && model.kind === 'ternary' ? '越接近選舉日越不透明，日期未知或非選前以空心點表示。選取與滑過保留點的大小及深淺。' : '')} data-testid="poll-chart" />
      {!error && playbackActive && playback?.ready && <PollPlaybackOverlay election={election} model={playbackModel} timeline={playbackTimeline} position={playback.position}
        playing={playback.playing} speed={playback.speed} seekVersion={playback.seekVersion} area={plotArea?.scope === scope ? plotArea : null}
        viewportRef={viewport} showNames={showNames} selectedId={playbackSelectedId} onPause={playback.pause} onMotionStatusChange={onMotionStatusChange}
        onWheelZoom={playbackInteractive ? zoomPlayback : null} onTouchGesture={playbackInteractive ? touchPlayback : null}
        tooltipSlot={tooltipSlot} cursorTooltip={cursorTooltip} cursorTooltipId={cursorTooltipId} />}
      {!error && pointChart && !playbackActive && <div className="chart-gesture-hint"><span className="chart-mouse-hint"><MouseSimple size={14} aria-hidden="true" />滾輪放大／縮小</span><span className="chart-touch-hint"><Hand size={14} aria-hidden="true" />雙指縮放 · 單點看提示</span><span><Hand size={14} aria-hidden="true" />拖曳平移</span></div>}
      {!error && model.kind === 'ternary' && model.legends?.length > 0 && plotArea?.scope === scope && <div className="chart-candidates" aria-label="候選人位置">{model.legends.map((candidate, index) => {
        const top = model.kind === 'ternary' && index > 0 ? plotArea.bottom + 10 : plotArea.top - 70;
        const x = model.kind === 'ternary' ? index === 0 ? (plotArea.left + plotArea.right) / 2 : index === 1 ? plotArea.left : plotArea.right : index === 0 ? plotArea.left : plotArea.right;
        return <button key={candidate.id} type="button" className="chart-candidate" disabled={playbackActive} style={{ left: Math.max(32, Math.min(x, plotArea.width - 32)), top, '--candidate-color': candidate.color }} title={`${candidate.name} · ${candidate.party}`}
          aria-label={playbackActive ? candidate.name : `查看${candidate.name}的正規化支持度刻度`} aria-pressed={playbackActive ? undefined : guideId === candidate.id} aria-describedby={playbackActive ? undefined : `${clipId}-guide-help`}
          onPointerEnter={event => { if (!playbackActive && event.pointerType === 'mouse' && !event.buttons) activateGuide(candidate.id, 'pointer'); }}
          onPointerLeave={() => { if (candidateGuide.current?.id === candidate.id && candidateGuide.current.mode === 'pointer') clearGuide(); }}
          onPointerDown={event => { guidePress.current = { x: event.clientX, y: event.clientY, moved: false }; }}
          onFocus={event => { if (event.target.matches(':focus-visible')) activateGuide(candidate.id, 'keyboard'); }}
          onBlur={() => { if (candidateGuide.current?.id === candidate.id && candidateGuide.current.mode === 'keyboard') clearGuide(); }}
          onKeyDown={event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); if (candidateGuide.current?.id === candidate.id) clearGuide(); else activateGuide(candidate.id, 'keyboard'); } }}
          onClick={event => {
            event.stopPropagation();
            if (guidePress.current?.moved) return;
            guidePress.current = null;
            if (inputPointer.current === 'touch' || inputPointer.current === 'pen' || event.detail === 0) {
              if (candidateGuide.current?.id === candidate.id) clearGuide(); else activateGuide(candidate.id, event.detail === 0 ? 'keyboard' : 'touch');
            }
          }}><CandidateAvatar candidate={candidate} /><span>{candidate.name}</span></button>;
      })}</div>}
      {!error && outline && <svg className="chart-region-effect" aria-hidden="true"><defs><mask id={clipId} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%"><rect width="100%" height="100%" fill="white" /><path d={outline.clip} fill="black" /><path d={outline.markerMask} fill="black" /></mask></defs><g mask={`url(#${clipId})`}><path d={outline.d} fill={outline.fill} stroke={outline.color} strokeWidth="1.5" /></g></svg>}
    </div>
    {!error && pointChart && <div className="chart-tooltip-slot" ref={setTooltipSlot} onBlur={event => {
      if (!playbackActive && !touchTooltip.current && !event.currentTarget.parentElement.contains(event.relatedTarget)) inputHandlers.current.clearHover?.();
    }}>
      {!playbackActive && hover && <ChartTooltip item={hover} />}
    </div>}
    {!error && pointChart && floatingTooltip}
    </div>
    {error && <div className="chart-empty" role="alert"><WarningCircle size={28} /><strong>圖表暫時無法載入</strong><p>比例表仍可查看完整數值。</p><button className="button" onClick={() => setRetry(value => value + 1)}>重新載入圖表</button></div>}
    <div className="chart-controls">
    {!error && <div className="chart-legend"><span className="chart-poll-legend"><Circle size={9} weight="fill" />民調</span>{(hasOfficialResult || playbackHasResult) && <span className="chart-result-legend" data-concealed={!hasOfficialResult || undefined}>{model.kind === 'bar' ? <Square size={10} weight="fill" /> : <Star size={14} weight={interim ? "bold" : "fill"} />}{interim ? "暫計結果" : "實際結果"}</span>}{layers.highlighted && <span style={{ color: SELECTED_TRAJECTORY_COLOR }}><ArrowRight size={15} weight="bold" aria-hidden="true" />選取路線</span>}</div>}
    {!error && model.ageLegend && <div className="chart-legend chart-age-legend" aria-label="民調日期深淺圖例"><span>選前天數</span>{model.ageLegend.map(step => <span key={step.label}><i aria-hidden="true" style={{ opacity: step.opacity }} />{step.label}</span>)}<span><i className="unknown-date" aria-hidden="true" />日期未知／非選前</span></div>}
    {!error && !playbackActive && model.kind === 'ternary' && <p className="chart-guide-hint" id={`${clipId}-guide-help`}>指向或點按頭像，查看支持度刻度<span className="sr-only">。亦可用鍵盤聚焦頭像，按 Escape 關閉。背景越深表示該候選人的正規化支持度越高，同一條輔助線上的支持度相同。</span></p>}
    {model.note && <p className="chart-note" role="status">{model.note}</p>}
    </div>
  </>;
}

