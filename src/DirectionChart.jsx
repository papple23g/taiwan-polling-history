import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Hand, MouseSimple } from '@phosphor-icons/react';
import { useCursorTooltip } from './ChartTooltip.jsx';
import { publisherShortLabel } from './chart-model.mjs';
import { ternaryWeights, touchViewport, zoomTernary } from './chart-viewport.mjs';
import { DIRECTION_PARTIES, DIRECTION_REGIONS, formatDirectionError, projectDirectionPosition, visibleDirectionPosition } from './error-direction.mjs';
import { partyLogoData } from './party-logo-data.mjs';

const initialView = kind => kind === 'three' ? { kind: 'ternary', min: [0, 0, 0] } : { kind: 'strip', x: [0, 100], y: [-1, 1] };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const axisNumber = value => Math.abs(value) < 0.005 ? '0' : `${value > 0 ? '+' : '−'}${Number(Math.abs(value).toFixed(2))}`;
const zeroLines = [
  [[100 / 6, 200 / 3], [500 / 6, 200 / 3]],
  [[100 / 3, 100 / 3], [200 / 3, 100]],
  [[200 / 3, 100 / 3], [100 / 3, 100]],
];

function PartyLabel({ party, index, className = '' }) {
  return <div className={`direction-party ${className}`}><span className="direction-party-logo"><img src={partyLogoData[index].src} alt="" /></span><strong>{party.short}</strong></div>;
}

function pointerSample(pointers) {
  const points = [...pointers.entries()].sort(([a], [b]) => a - b).slice(0, 2).map(([, point]) => point);
  if (!points.length) return null;
  return points.length === 1 ? { ...points[0], distance: 0 } : {
    x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2,
    distance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y),
  };
}

export function DirectionChart({ kind, rows, limit, onOpenBrand }) {
  const plot = useRef(null);
  const { controls: cursorTooltip, tooltip: floatingTooltip } = useCursorTooltip(plot);
  const viewportRef = useRef(initialView(kind));
  const gesture = useRef(null);
  const pointers = useRef(new Map());
  const suppressClick = useRef(false);
  const pointerType = useRef('mouse');
  const lastPoint = useRef(null);
  const clipId = `direction-clip-${useId().replaceAll(':', '')}`;
  const [viewport, setViewportState] = useState(viewportRef.current);
  const [hover, setHover] = useState(null);
  const parties = DIRECTION_PARTIES.slice(0, kind === 'two' ? 2 : 3);
  const visible = useMemo(() => rows.flatMap(row => {
    const position = visibleDirectionPosition(row.errors, kind, limit, viewport);
    return position ? [{ row, position }] : [];
  }), [rows, kind, limit, viewport]);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const updateViewport = value => { viewportRef.current = value; setViewportState(value); };
  const clearHover = () => { lastPoint.current = null; setHover(null); cursorTooltip.clear(); };

  const nearestPoint = (x, y, radius = 22) => {
    const bounds = plot.current?.getBoundingClientRect();
    if (!bounds) return null;
    const hits = visibleRef.current.map((point, index) => ({ ...point, index,
      distance: Math.hypot(x - bounds.left - point.position.x * bounds.width / 100, y - bounds.top - point.position.y * bounds.height / 100) }))
      .filter(point => point.distance <= radius)
      .sort((a, b) => a.distance - b.distance || Number(b.row.institutionId === lastPoint.current) - Number(a.row.institutionId === lastPoint.current) || b.index - a.index);
    return hits[0] || null;
  };
  const regionAt = (x, y) => {
    const bounds = plot.current?.getBoundingClientRect();
    if (!bounds || x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
    if (kind === 'two') {
      const value = viewportRef.current.x[0] + (x - bounds.left) / bounds.width * (viewportRef.current.x[1] - viewportRef.current.x[0]);
      return Math.abs(value - 50) < 1e-9 ? null : value < 50 ? 'green' : 'blue';
    }
    const weights = ternaryWeights(bounds, x, y);
    if (!weights) return null;
    const min = viewportRef.current.min;
    const span = 100 - min.reduce((sum, value) => sum + value, 0);
    const values = weights.map((weight, index) => min[index] + weight * span);
    const maximum = Math.max(...values);
    return values.filter(value => Math.abs(value - maximum) < 1e-9).length === 1 ? ['white', 'green', 'blue'][values.indexOf(maximum)] : null;
  };
  const tooltipItem = (row, region) => row
    ? { title: row.brand, date: `採計 ${row.points.length} 場`,
      lines: parties.map(party => `${party.short} ${formatDirectionError(row.errors[party.id])} 百分點`) }
    : { title: `${DIRECTION_PARTIES.find(party => party.id === region).short}相對高估最多區`, lines: [] };
  const openHover = (row, region, anchor) => {
    const key = row ? `point:${row.institutionId}` : `region:${region}`;
    const shown = cursorTooltip.show(key, anchor, () => tooltipItem(row, region), { onDismiss: () => setHover(null) });
    setHover(shown ? { row, region } : null);
  };
  const showHover = (event, radius = 22) => {
    const point = nearestPoint(event.clientX, event.clientY, radius);
    // Same as the poll charts: moving toward an open point tooltip keeps it.
    if (!point && event.type === 'pointermove' && hover?.row && cursorTooltip.retain(event)) return;
    lastPoint.current = point?.row.institutionId || null;
    const region = point ? null : regionAt(event.clientX, event.clientY);
    if (point || region) openHover(point?.row || null, region, event);
    else clearHover();
  };

  useEffect(() => {
    const element = plot.current;
    if (!element) return;
    const wheel = event => {
      const bounds = element.getBoundingClientRect();
      const weights = kind === 'three' ? ternaryWeights(bounds, event.clientX, event.clientY) : null;
      if (kind === 'three' && !weights) return;
      event.preventDefault();
      clearHover();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1);
      const next = kind === 'three' ? zoomTernary(viewportRef.current, weights, delta)
        : touchViewport(viewportRef.current, bounds, { x: event.clientX, y: event.clientY, distance: 1 },
          { x: event.clientX, y: event.clientY, distance: Math.exp(-clamp(delta, -240, 240) / 1000) });
      updateViewport(next);
    };
    const move = event => {
      if (!pointers.current.has(event.pointerId) || !gesture.current) return;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const current = pointerSample(pointers.current), state = gesture.current;
      if (!current) return;
      if (!state.moved && (pointers.current.size > 1 || Math.hypot(current.x - state.start.x, current.y - state.start.y) >= 6)) state.moved = true;
      if (!state.moved) return;
      clearHover();
      updateViewport(touchViewport(state.viewport, state.bounds, state.start, current));
    };
    const end = event => {
      if (!pointers.current.has(event.pointerId) || !gesture.current) return;
      pointers.current.delete(event.pointerId);
      if (pointers.current.size) {
        gesture.current = { ...gesture.current, moved: true, start: pointerSample(pointers.current), viewport: viewportRef.current };
      } else {
        suppressClick.current = gesture.current.moved || event.type === 'pointercancel';
        gesture.current = null;
      }
    };
    const dismiss = event => { if (!element.contains(event.target)) clearHover(); };
    const resize = () => { clearHover(); pointers.current.clear(); gesture.current = null; };
    let claimedTouch = false;
    const touchStart = event => {
      if (kind !== 'three') return;
      if (event.touches.length === event.changedTouches.length) claimedTouch = false;
      const bounds = element.getBoundingClientRect();
      claimedTouch ||= [...event.changedTouches].some(touch => ternaryWeights(bounds, touch.clientX, touch.clientY) || nearestPoint(touch.clientX, touch.clientY));
      if (claimedTouch && event.touches.length > 1 && event.cancelable) event.preventDefault();
    };
    const touchMove = event => { if (claimedTouch && event.cancelable) event.preventDefault(); };
    element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('touchstart', touchStart, { passive: false });
    element.addEventListener('touchmove', touchMove, { passive: false });
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('resize', resize);
    document.addEventListener('pointerdown', dismiss, true);
    return () => {
      element.removeEventListener('wheel', wheel);
      element.removeEventListener('touchstart', touchStart);
      element.removeEventListener('touchmove', touchMove);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('resize', resize);
      document.removeEventListener('pointerdown', dismiss, true);
      pointers.current.clear();
      gesture.current = null;
    };
  }, [kind]);
  useEffect(() => { clearHover(); }, [rows, limit]);

  const start = event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const bounds = plot.current.getBoundingClientRect();
    if (kind === 'three' && !ternaryWeights(bounds, event.clientX, event.clientY) && !nearestPoint(event.clientX, event.clientY)) return;
    pointerType.current = event.pointerType || 'mouse';
    if (!pointers.current.size) suppressClick.current = false;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    gesture.current = { bounds, start: pointerSample(pointers.current), viewport: viewportRef.current,
      moved: pointers.current.size > 1 || Boolean(gesture.current?.moved) };
    // Keep lastPoint so the following click resolves overlapping dots the same way as the hover did.
    setHover(null);
    cursorTooltip.clear();
  };
  const click = event => {
    if (!event.detail) return;
    if (suppressClick.current || event.detail > 1) {
      event.preventDefault(); event.stopPropagation(); suppressClick.current = false; return;
    }
    const hit = nearestPoint(event.clientX, event.clientY);
    if (hit) { event.preventDefault(); event.stopPropagation(); onOpenBrand(hit.row.institutionId); }
    else if (event.target.closest('.direction-dot')) { event.preventDefault(); event.stopPropagation(); }
    else if (pointerType.current === 'touch') showHover(event);
  };
  const reset = event => { event.preventDefault(); event.stopPropagation(); clearHover(); updateViewport(initialView(kind)); };
  const pointButtons = visible.map(({ row, position }) => <button key={row.institutionId} type="button"
    className={'direction-dot' + (hover?.row?.institutionId === row.institutionId ? ' is-hover' : '')}
    style={{ left: `${position.x}%`, top: `${position.y}%` }}
    aria-label={`${row.brand}，採計 ${row.points.length} 場，${parties.map(party => `${party.short} ${formatDirectionError(row.errors[party.id])}`).join('、')} 百分點`}
    onFocus={event => {
      const button = event.currentTarget;
      if (!button.matches(':focus-visible')) return;
      // Focusing may scroll the dot into view, and scrolling dismisses tooltips; show it after that.
      requestAnimationFrame(() => {
        if (document.activeElement !== button) return;
        const box = button.getBoundingClientRect();
        lastPoint.current = row.institutionId;
        openHover(row, null, { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 });
      });
    }}
    onBlur={clearHover} onClick={() => onOpenBrand(row.institutionId)}><span>{publisherShortLabel(row.brand)}</span></button>);
  const interactions = { ref: plot, onPointerDown: start, onClickCapture: click, onDoubleClick: reset,
    onPointerMove: event => { if (event.pointerType === 'mouse' && !event.buttons && !gesture.current) showHover(event); },
    onPointerLeave: event => { if (event.pointerType === 'mouse' && !gesture.current && !cursorTooltip.retain(event)) clearHover(); } };
  const project = ([x, y]) => projectDirectionPosition({ x, y }, viewport);
  const pointString = points => points.map(point => { const value = project(point); return `${value.x},${value.y}`; }).join(' ');
  const linePath = zeroLines.map(([start, end]) => { const a = project(start), b = project(end); return `M ${a.x} ${a.y} L ${b.x} ${b.y}`; }).join(' ');
  const center = kind === 'three' ? project([50, 200 / 3]) : null;
  const zero = kind === 'two' ? projectDirectionPosition({ x: 50, y: 50 }, viewport).x : null;

  return <>
    <div className="direction-gesture-hint"><span className="direction-mouse-hint"><MouseSimple size={14} aria-hidden="true" />滾輪放大／縮小</span><span className="direction-touch-hint"><Hand size={14} aria-hidden="true" />雙指縮放</span><span>拖曳平移 · 雙擊還原</span></div>
    {kind === 'three' ? <div className="direction-chart-wrap three"><PartyLabel party={parties[2]} index={2} className="top" /><div className="direction-plot triangle" {...interactions}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id={clipId}><polygon points="0,100 100,100 50,0" /></clipPath></defs><polygon points="0,100 100,100 50,0" fill="#fff" /><g clipPath={`url(#${clipId})`}>{DIRECTION_REGIONS.map(region => <polygon key={region.id} className={'direction-region' + (hover?.region === region.id ? ' is-active' : '')} points={pointString(region.points)} fill={DIRECTION_PARTIES.find(party => party.id === region.id).color} stroke="#fff" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}<path className="direction-zero-lines" d={linePath} fill="none" stroke="#aab9c8" strokeDasharray="1 1" strokeWidth="0.3" /><circle className="direction-zero-lines" cx={center.x} cy={center.y} r="0.9" fill="#263e58" /></g><polygon className="direction-zero-lines" points="0,100 100,100 50,0" fill="none" stroke="#aab9c8" strokeWidth="0.35" /></svg>
      {pointButtons}</div><div className="direction-corners"><PartyLabel party={parties[0]} index={0} /><PartyLabel party={parties[1]} index={1} /></div></div>
      : <div className="direction-chart-wrap two"><div className="direction-plot strip" {...interactions}><div className={'direction-strip-region green' + (hover?.region === 'green' ? ' is-active' : '')} aria-hidden="true" style={{ width: `${clamp(zero, 0, 100)}%` }} /><div className={'direction-strip-region blue' + (hover?.region === 'blue' ? ' is-active' : '')} aria-hidden="true" style={{ width: `${100 - clamp(zero, 0, 100)}%` }} /><div className="direction-strip-line" />{zero >= 0 && zero <= 100 && <><div className="direction-zero" style={{ left: `${zero}%` }} /><span className="direction-zero-label" style={{ left: `${zero}%` }}>0</span></>}{pointButtons}</div><div className="direction-corners"><PartyLabel party={parties[0]} index={0} /><PartyLabel party={parties[1]} index={1} /></div><div className="direction-axis-labels"><span style={{ visibility: zero > 0 ? 'visible' : 'hidden' }}>相對高估民進黨</span><span style={{ visibility: zero < 100 ? 'visible' : 'hidden' }}>相對高估國民黨</span></div><div className="direction-axis-labels"><span>{axisNumber((viewport.x[0] / 50 - 1) * limit)}</span><span>國民黨誤差（百分點）</span><span>{axisNumber((viewport.x[1] / 50 - 1) * limit)}</span></div></div>}
    <p className="direction-chart-note">{kind === 'three' ? `背景顏色表示相對高估最多的政黨，交界為誤差相同。虛線為各黨零誤差線；完整視野的中心為零，每個頂點代表該黨 +${2 * limit}、其餘兩黨各 −${limit} 百分點。` : '背景顏色表示相對高估的政黨；兩人正規化誤差大小相等、方向相反。'}</p>
    {floatingTooltip}
  </>;
}
