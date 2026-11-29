import { calculatePollError } from './domain.mjs';

export const DIRECTION_PARTIES = [
  { id: 'green', name: '民主進步黨', short: '民進黨', color: '#008C45' },
  { id: 'blue', name: '中國國民黨', short: '國民黨', color: '#255BDB' },
  { id: 'white', name: '台灣民眾黨', short: '民眾黨', color: '#00AFCD' },
];

// Each region contains the points where its party has the largest signed error.
export const DIRECTION_REGIONS = [
  { id: 'green', points: [[0, 100], [25, 50], [50, 200 / 3], [50, 100]] },
  { id: 'blue', points: [[100, 100], [50, 100], [50, 200 / 3], [75, 50]] },
  { id: 'white', points: [[50, 0], [75, 50], [50, 200 / 3], [25, 50]] },
];

const partyId = name => DIRECTION_PARTIES.find(party => party.name === name || party.id === 'white' && name === '臺灣民眾黨')?.id;
export const formatDirectionError = value => Math.abs(value) < 0.005 ? '0.00' : `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}`;

export function directionComparison(data, comparison, kind = 'three') {
  const required = kind === 'two' ? ['green', 'blue'] : ['green', 'blue', 'white'];
  const elections = new Map(data.elections.map(election => [election.id, election]));
  const polls = new Map(data.polls.map(poll => [poll.id, poll]));
  const rows = comparison.rows.flatMap(row => {
    const points = row.availablePerElection.flatMap(point => {
      const election = elections.get(point.electionId);
      const poll = polls.get(point.pollId);
      if (!election || !poll || election.phase === 'pre_result' || election.result?.status !== 'verified') return [];
      const ids = election.comparisonCandidateIds || election.candidates.map(candidate => candidate.id);
      if (ids.length !== required.length) return [];
      const candidates = ids.map(id => election.candidates.find(candidate => candidate.id === id));
      const parties = candidates.map(candidate => partyId(candidate?.party));
      if (required.some(id => parties.filter(party => party === id).length !== 1)) return [];
      const calculation = calculatePollError(poll, election);
      if (!calculation.calculable) return [];
      const errors = Object.fromEntries(required.map(party => {
        const id = ids[parties.indexOf(party)];
        return [party, calculation.pollNormalized[id] - calculation.resultNormalized[id]];
      }));
      return [{ ...point, election, poll, errors }];
    });
    if (!points.length) return [];
    const errors = Object.fromEntries(required.map(party => [party, points.reduce((sum, point) => sum + point.errors[party], 0) / points.length]));
    return [{ institutionId: row.institutionId, brand: row.brand, points, errors }];
  }).sort((a, b) => a.brand.localeCompare(b.brand, 'zh-Hant'));
  return { rows, electionCount: new Set(rows.flatMap(row => row.points.map(point => point.electionId))).size,
    pollCount: rows.reduce((total, row) => total + row.points.length, 0) };
}

export function directionLimit(comparison) {
  const largest = Math.max(0, ...comparison.rows.flatMap(row => Object.values(row.errors).map(Math.abs)));
  return Math.max(5, Math.ceil(largest / 5) * 5);
}

export function directionPosition(errors, kind, limit) {
  if (kind === 'two') return { x: 50 + errors.blue / limit * 50, y: 50 };
  const weights = Object.fromEntries(['green', 'blue', 'white'].map(id => [id, (errors[id] + limit) / (3 * limit)]));
  return { x: (weights.blue + weights.white / 2) * 100, y: (1 - weights.white) * 100 };
}

export function projectDirectionPosition(position, viewport) {
  if (viewport.kind === 'strip') {
    return { x: (position.x - viewport.x[0]) * 100 / (viewport.x[1] - viewport.x[0]), y: position.y };
  }
  const white = 100 - position.y;
  const blue = position.x - white / 2;
  const span = 100 - viewport.min.reduce((sum, value) => sum + value, 0);
  const projectedWhite = (white - viewport.min[0]) * 100 / span;
  const projectedBlue = (blue - viewport.min[2]) * 100 / span;
  return { x: projectedBlue + projectedWhite / 2, y: 100 - projectedWhite };
}

export function visibleDirectionPosition(errors, kind, limit, viewport) {
  const position = directionPosition(errors, kind, limit);
  if (kind === 'two') {
    if (position.x < viewport.x[0] - 1e-9 || position.x > viewport.x[1] + 1e-9) return null;
  } else {
    const white = 100 - position.y;
    const blue = position.x - white / 2;
    const green = 100 - white - blue;
    if ([white, green, blue].some((value, index) => value < viewport.min[index] - 1e-9)) return null;
  }
  return projectDirectionPosition(position, viewport);
}
