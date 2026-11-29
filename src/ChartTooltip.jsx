import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tooltipPosition, towardTooltip } from './chart-tooltip-position.mjs';

export function ChartTooltip({ item, id, floatingRef }) {
  return <div className={floatingRef ? 'chart-tooltip chart-tooltip-floating' : 'chart-tooltip'} ref={floatingRef}
    id={id} role="tooltip" tabIndex={!floatingRef && item.lines.length ? 0 : undefined}>
    <div className="chart-tooltip-heading">
      <strong>{item.title}</strong>{item.date && <span>{item.date}</span>}
    </div>
    {item.lines.length > 0 && <div className="chart-tooltip-values">
      {item.lines.map((line, index) => <span key={index}>{line}</span>)}
    </div>}
  </div>;
}

export function useCursorTooltip(surface) {
  const id = useId();
  const element = useRef(null);
  const active = useRef(null);
  const dismissed = useRef(null);
  const [item, setItem] = useState(null);
  const controls = useMemo(() => {
    function place(measure = false) {
      const panel = element.current;
      const current = active.current;
      if (!panel || !current) return;
      if (measure) {
        const { width, height } = panel.getBoundingClientRect();
        current.size = { width, height };
      }
      if (!current.size) return;
      const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
      const box = tooltipPosition(current.anchor, current.size, viewport);
      current.box = box;
      panel.style.transform = `translate(${box.left}px, ${box.top}px)`;
      panel.style.visibility = 'visible';
    }
    function clear() {
      dismissed.current = null;
      const current = active.current;
      if (!current) return;
      active.current = null;
      setItem(null);
      current.onDismiss?.();
    }
    function show(key, event, getItem, { follow = true, onDismiss } = {}) {
      if (key === dismissed.current) return false;
      dismissed.current = null;
      const anchor = { x: event.clientX, y: event.clientY };
      if (key === active.current?.key) {
        if (follow) { active.current.anchor = anchor; place(); }
        return true;
      }
      const next = getItem();
      if (!next) { clear(); return false; }
      active.current = { key, anchor, onDismiss };
      setItem(next);
      return true;
    }
    function retain(event) {
      const current = active.current;
      if (current?.box && towardTooltip(current.anchor, current.box, { x: event.clientX, y: event.clientY })) return true;
      clear();
      return false;
    }
    function replace(key, next) {
      if (active.current?.key !== key) return;
      if (next) setItem(next); else clear();
    }
    return { clear, show, retain, replace, place };
  }, []);

  useLayoutEffect(() => { if (item) controls.place(true); }, [item, controls]);
  useEffect(() => {
    const outside = event => {
      if (event.pointerType === 'mouse' && !surface.current?.contains(event.target)) controls.retain(event);
    };
    const escape = event => {
      if (event.key !== 'Escape' || !active.current) return;
      const key = active.current.key;
      controls.clear();
      dismissed.current = key;
      event.preventDefault();
    };
    document.addEventListener('pointermove', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', controls.clear);
    window.addEventListener('blur', controls.clear);
    window.addEventListener('scroll', controls.clear, true);
    return () => {
      document.removeEventListener('pointermove', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', controls.clear);
      window.removeEventListener('blur', controls.clear);
      window.removeEventListener('scroll', controls.clear, true);
    };
  }, [controls, surface]);
  const tooltip = item ? createPortal(<ChartTooltip id={id} item={item} floatingRef={element} />, document.body) : null;
  return { controls, tooltip, id };
}
