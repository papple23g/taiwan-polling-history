import { calendarDay } from './domain.mjs';

// Only the single-election view may compare polls with an unfinished count.
export function interimCountElection(election) {
  const interim = election?.result?.interim;
  if (election?.phase !== 'pre_result' || !interim?.votes || !Number.isSafeInteger(interim.validVotes) || interim.validVotes <= 0
    || !(election.result.countProgress?.reportedStations > 0) || calendarDay(election.result.countProgress.countUpdatedAt) === null) return null;
  const candidates = election.candidates.filter(candidate => Number.isInteger(candidate.ballot_number));
  if (candidates.some(candidate => !Number.isSafeInteger(interim.votes[candidate.id]) || interim.votes[candidate.id] < 0)) return null;
  const comparison = { ...election, phase: 'counting', candidates,
    result: { ...election.result, votes: interim.votes, validVotes: interim.validVotes, status: 'interim' } };
  return candidates.length === Object.keys(interim.votes).length && officialResultSummary(comparison).complete ? comparison : null;
}

export function officialResultSummary(election) {
  const result=election?.result || {};
  const ids=(election?.candidates || []).map(c=>c.id);
  const valid=value=>typeof value==='number' && Number.isFinite(value) && value>=0;
  const complete=ids.length>0 && ids.every(id=>valid(result.votes?.[id]));
  const sum=complete?ids.reduce((total,id)=>total+result.votes[id],0):null;
  const supplied=result.validVotes !== null && result.validVotes !== undefined;
  const providedValid=valid(result.validVotes) && result.validVotes>0;
  const consistent=!complete || !supplied || providedValid && Math.abs(sum-result.validVotes)<=Math.max(1,sum,result.validVotes)*Number.EPSILON*8;
  const total=supplied ? providedValid && consistent ? result.validVotes : null : sum>0 ? sum : null;
  return { total, complete: complete && total!==null && consistent, totalFrom: supplied?'published':'candidate-sum', rawPercent:Object.fromEntries(ids.map(id=>[id,valid(result.votes?.[id]) && total>0 ? result.votes[id]/total*100 : null])) };
}
export function formatVoteCount(value) { return typeof value==='number' && Number.isFinite(value) && value>=0 ? value.toLocaleString('zh-TW') : '—'; }

export function leadingSupport(values) {
  if (!values.length || values.some(value => !Number.isFinite(value) || value < 0 || value > 100)) return null;
  const maximum = Math.max(...values);
  return maximum > 0 ? maximum : null;
}
