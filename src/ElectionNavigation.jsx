import { useId } from 'react';
import { CaretRight } from '@phosphor-icons/react';
import { electionNavigationItems } from './election-navigation.mjs';
import { electionPath } from './seo-metadata.mjs';

export function ElectionNavigation({ elections, electionId, active, expandedYears, onToggleYear, onSelect }) {
  const prefix = useId();
  const electionLink = (election, presidential = false) => <a key={election.id} href={electionPath(election.id)}
    className={'election-item' + (presidential ? ' presidential-election' : '') + (active && election.id === electionId ? ' active' : '')}
    aria-current={active && election.id === electionId ? 'page' : undefined} onClick={event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onSelect(election.id);
    }}>
    {presidential ? `${election.year} 總統選舉` : `${election.region}長選舉`}
  </a>;
  return <nav className="election-navigation" aria-label="選舉清單">
    {electionNavigationItems(elections).map(item => {
      if (item.kind === 'president') return electionLink(item.election, true);
      const selected = active && item.elections.find(election => election.id === electionId);
      const expanded = expandedYears.has(item.year);
      const id = `${prefix}-elections-${item.year}`;
      const yearLabel = `${item.year} 地方選舉`;
      const beforeCounting = item.preResult && !item.elections.some(election => election.result?.countProgress);
      return <div className="election-year" key={item.year}>
        <button className={'election-year-toggle' + (item.preResult ? ' pre-result-year' : '') + (selected ? ' current-year' : '')}
          aria-expanded={expanded} aria-controls={id}
          aria-label={`${yearLabel}${beforeCounting ? '，（選前）' : ''}，${item.elections.length}場${selected ? `，目前選取${selected.region}長選舉` : ''}`}
          onClick={() => onToggleYear(item.year)}>
          <CaretRight size={14} aria-hidden="true" /><span className={'election-year-label' + (beforeCounting ? ' pre-result' : '')}><span className="election-year-name">{yearLabel}</span>{beforeCounting && <span className="election-year-status">（選前）</span>}</span><small>{item.elections.length}場</small>
        </button>
        <div className="election-year-items" id={id} hidden={!expanded} inert={!expanded}>
          {item.elections.map(election => electionLink(election))}
        </div>
      </div>;
    })}
    {!elections.length && <p className="sidebar-empty">收錄資料後逐筆列出。</p>}
  </nav>;
}
