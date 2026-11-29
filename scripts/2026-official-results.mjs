import { evaluatePoll, formatCalendarDay } from '../src/domain.mjs';
import { calculate, commonComparisonRecords } from './import-historical-polls.mjs';
import { adaptSourceData } from './import-verified-data.mjs';

const electionDate = '2026-11-28';
const additionalCounties = new Map([
  ['2026-miaoli', '苗栗縣'], ['2026-nantou', '南投縣'], ['2026-pingtung', '屏東縣'], ['2026-lienchiang', '連江縣'],
]);
const nonnegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const text = value => typeof value === 'string' && value.trim().length > 0;
const officialUrl = value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && (url.hostname === 'cec.gov.tw' || url.hostname.endsWith('.cec.gov.tw')) && !url.username && !url.password;
};

function buildContest(record, previous, complete, snapshotTime) {
  const fail = message => { throw new Error(`Invalid official result ${record.id}: ${message}`); };
  const { region, office, reportedStations, totalStations, validVotes } = record;
  const checkedAt = record.checkedAt ?? snapshotTime;
  const checkedDay = formatCalendarDay(checkedAt);
  if (!checkedDay || checkedDay < electionDate) fail('invalid observation date');
  for (const timestamp of [record.countUpdatedAt, record.summaryUpdatedAt]) {
    if (timestamp != null && (!formatCalendarDay(timestamp) || Date.parse(timestamp) > Date.parse(checkedAt))) fail('invalid official update time');
  }
  if (previous ? previous.election_date !== electionDate || previous.geography !== region || previous.office !== office
    : !additionalCounties.has(record.id) || additionalCounties.get(record.id) !== region || office !== '縣長') fail('election, geography or office mismatch');
  if (!nonnegativeInteger(reportedStations) || !nonnegativeInteger(totalStations) || !totalStations
    || reportedStations > totalStations || complete && reportedStations !== totalStations) fail('polling station totals do not match the result status');
  if (!Array.isArray(record.sources) || !record.sources.length || record.sources.some(source =>
    !officialUrl(source.url) || !text(source.title) || !text(source.locator) || !text(source.kind))) fail('missing official source or locator');
  if (record.browserUrl && !officialUrl(record.browserUrl)) fail('invalid official browser URL');
  if (!Array.isArray(record.candidates) || !record.candidates.length) fail('missing ballot');
  const names = new Set();
  const numbers = new Set();
  const sources = record.sources.map(source => ({ ...source, checked_at: source.checked_at ?? checkedAt }));
  const ballotSource = sources.find(source => source.kind === 'official_election_data');
  const statisticsSource = sources.find(source => source.kind === 'official_election_statistics');
  if (!ballotSource || !statisticsSource || ballotSource.url === statisticsSource.url) fail('candidate and statistics sources are both required');
  const officialCandidates = record.candidates.map(candidate => {
    const { name, ballotNumber, party, votes } = candidate;
    if (!text(name) || names.has(name) || !nonnegativeInteger(ballotNumber) || !ballotNumber || numbers.has(ballotNumber)
      || party != null && !text(party)) fail('invalid or duplicate candidate identity');
    names.add(name);
    numbers.add(ballotNumber);
    if (complete ? !nonnegativeInteger(votes) : votes != null) fail('unexpected candidate votes');
    if (candidate.elected != null && (typeof candidate.elected !== 'boolean' || !complete)) fail('invalid elected indicator');
    if (candidate.reportedPercent != null && (!complete || !Number.isFinite(candidate.reportedPercent)
      || candidate.reportedPercent < 0 || candidate.reportedPercent > 100)) fail('invalid reported vote percentage');
    return { name, party: party ?? null, ballot_number: ballotNumber, votes: votes ?? null,
      elected: candidate.elected ?? null, party_source: party == null ? null : {
        url: ballotSource.url, locator: `${ballotSource.locator}，${ballotNumber}號${name}`, evidence_level: 'official', checked_at: checkedDay,
      }, ...(complete ? { official_reported_percent: candidate.reportedPercent ?? null, valid_vote_percent: votes / validVotes * 100 } : {}) };
  });
  const selected = previous?.selected_candidates ?? officialCandidates.map(candidate => candidate.name);
  if (selected.some(name => !names.has(name))) fail(`comparison candidate absent from the official ballot: ${selected.filter(name => !names.has(name)).join(', ')}`);
  if (complete ? !nonnegativeInteger(validVotes) || !validVotes || officialCandidates.reduce((sum, c) => sum + c.votes, 0) !== validVotes
    : validVotes != null) fail('invalid valid-vote total');
  const countProgress = { reportedStations, totalStations, checkedAt,
    countUpdatedAt: record.countUpdatedAt ?? null, summaryUpdatedAt: record.summaryUpdatedAt ?? null };
  const interim = record.interim;
  if (interim != null && (complete || !reportedStations || !record.countUpdatedAt || !interim.votes
    || Object.keys(interim.votes).length !== names.size || [...names].some(name => !nonnegativeInteger(interim.votes[name]))
    || !nonnegativeInteger(interim.summaryValidVotes) || !nonnegativeInteger(interim.validVotes) || !interim.validVotes
    || Object.values(interim.votes).reduce((sum, votes) => sum + votes, 0) !== interim.validVotes)) fail('invalid interim candidate snapshot');
  const pollCandidates = previous?.pre_result_candidates ?? (previous && !previous.count_progress ? previous.candidates : null);
  const candidates = complete || !pollCandidates ? officialCandidates : [...officialCandidates, ...pollCandidates.filter(candidate => !names.has(candidate.name))];
  return { ...(previous ?? { id: record.id, title: `2026年${region}長選舉`, election_date: electionDate, geography: region,
    office, verified_poll_count: 0, priority_poll_scope: false, notes: [] }),
    phase: complete ? 'completed' : 'pre_result', official_status: complete ? 'CEC_count_complete' : 'CEC_count_pending',
    valid_votes: complete ? validVotes : null, selected_candidates: selected,
    selected_candidate_votes: complete ? officialCandidates.filter(c => selected.includes(c.name)).reduce((sum, c) => sum + c.votes, 0) : null,
    candidates,
    ...(pollCandidates ? { pre_result_candidates: pollCandidates } : {}),
    candidate_list_note: complete || !pollCandidates ? '候選人、號次及推薦政黨依中選會計票資料。' : '含中選會候選人及已收錄選前問卷中的其他人選。',
    interim_result: interim ?? null, count_progress: countProgress, sources: [ballotSource, ...sources.filter(source => source !== ballotSource),
      ...(previous?.sources ?? []).filter(s => !sources.some(official => official.url === s.url))],
    official_browser_url: record.browserUrl ?? ballotSource.url };
}

export function apply2026OfficialResults(raw, snapshot) {
  if (!formatCalendarDay(snapshot?.checkedAt) || !Array.isArray(snapshot.elections) || !Array.isArray(snapshot.pending)) throw new Error('Invalid official election snapshot');
  const contests = new Map(raw.contests.map(contest => [contest.id, contest]));
  const records = new Set();
  for (const [rows, complete] of [[snapshot.elections, true], [snapshot.pending, false]]) {
    for (const record of rows) {
      if (!/^2026-[a-z-]+$/.test(record.id) || records.has(record.id)) throw new Error(`Duplicate or invalid official election ID: ${record.id}`);
      records.add(record.id);
      contests.set(record.id, buildContest(record, contests.get(record.id), complete, snapshot.checkedAt));
    }
  }
  for (const id of [...contests.keys(), ...additionalCounties.keys()]) {
    if (id.startsWith('2026-') && !records.has(id)) throw new Error(`Missing official election progress: ${id}`);
  }
  const result = { ...raw, contests: [...contests.values()], scope: { ...raw.scope },
    verified_at: [raw.verified_at, formatCalendarDay(snapshot.checkedAt)].sort().at(-1) };
  result.scope.total_contests = result.contests.length;
  result.scope.pre_result_contests = result.contests.filter(c => c.phase === 'pre_result').length;
  result.scope.official_contests_verified = result.contests.length - result.scope.pre_result_contests;
  result.scope.coverage_statement = `已核實官方結果${result.scope.official_contests_verified}場。2026 年地方首長選舉已完成計票核對${snapshot.elections.length}場，待核對最終票數${snapshot.pending.length}場。全站收錄公開民調${raw.polls.length}筆，來源與欄位完整程度逐筆保留。`;
  const adapted = adaptSourceData(result);
  const elections = new Map(adapted.elections.map(election => [election.id, election]));
  result.polls = raw.polls.map((poll, index) => {
    const contest = contests.get(poll.contest_id);
    if (contest.official_status === 'CEC_count_pending' && (poll.calculation != null || poll.primary_mae_pp != null
      || poll.aggregate_source_eligible || poll.default_aggregate_eligible)) {
      return { ...poll, calculation: null, primary_mae_pp: null, aggregate_source_eligible: false, default_aggregate_eligible: false };
    }
    if (contest.official_status !== 'CEC_count_complete') return poll;
    const evaluation = evaluatePoll(adapted.polls[index], elections.get(contest.id), { within30Days: false });
    const calculation = evaluation.calculation.calculable ? calculate(poll.raw_support_percent, poll.candidate_set, contest, {}, evaluation.calculation) : null;
    if (calculation) calculation.is_provisional = !evaluation.eligible;
    return { ...poll, calculation, primary_mae_pp: evaluation.mae, aggregate_source_eligible: evaluation.eligible,
      default_aggregate_eligible: evaluation.eligible && evaluation.daysBefore >= 1 && evaluation.daysBefore <= 30 };
  });
  result.common_contest_comparisons = commonComparisonRecords(adapted, result.polls, raw.common_contest_comparisons);
  return result;
}
