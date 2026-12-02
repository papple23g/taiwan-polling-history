import { formatVoteCount, officialResultSummary } from './result-model.mjs';

export const SITE_ORIGIN = 'https://taiwan-election-liubowen.papple23g.com';
const HOME_ELECTION_ID = '2026-taipei';

export function homeElection(elections) {
  return elections.find(item => item.id === HOME_ELECTION_ID)
    || elections.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
}

const SITE_NAME = '台灣選情劉伯溫';

export function electionPath(electionId) {
  return '/elections/' + encodeURIComponent(electionId);
}

export function publicSourceUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function declaredProductTypes(poll) {
  return [poll?.productType, poll?.product_type, poll?.provenance?.product_type]
    .filter(value => value !== undefined && value !== null);
}

export function pollRecordCategory(poll) {
  const types = declaredProductTypes(poll);
  if (types.includes('nonprobability_street_interview')) return 'street_interview';
  if (types.some(type => type !== 'voting_intention_poll')) return 'other_record';
  return 'voting_intention_poll';
}

export function summarizePollRecords(polls, electionId = null) {
  const records = (Array.isArray(polls) ? polls : [])
    .filter(poll => electionId === null || poll.electionId === electionId);
  let votingPolls = 0;
  let streetInterviews = 0;
  let otherRecords = 0;
  let verified = 0;
  let pending = 0;
  let otherStatus = 0;
  let verifiedWithPublicSource = 0;
  for (const poll of records) {
    const category = pollRecordCategory(poll);
    if (category === 'voting_intention_poll') votingPolls += 1;
    else if (category === 'street_interview') streetInterviews += 1;
    else otherRecords += 1;
    if (poll.status === 'verified') {
      verified += 1;
      if ([poll.source, ...(poll.sources || [])].some(source => publicSourceUrl(source?.url))) {
        verifiedWithPublicSource += 1;
      }
    } else if (poll.status === 'pending') {
      pending += 1;
    } else {
      otherStatus += 1;
    }
  }
  return {
    total: records.length,
    votingPolls,
    streetInterviews,
    otherRecords,
    verified,
    pending,
    otherStatus,
    verifiedWithPublicSource,
  };
}

export function formatCategoryCounts(summary) {
  const parts = [];
  if (summary.votingPolls > 0) parts.push(`${formatVoteCount(summary.votingPolls)} 筆投票意向民調`);
  if (summary.streetInterviews > 0) parts.push(`${formatVoteCount(summary.streetInterviews)} 筆非機率街訪`);
  if (summary.otherRecords > 0) parts.push(`${formatVoteCount(summary.otherRecords)} 筆其他類別紀錄`);
  return parts.join('、');
}

export function finalResultSummary(election) {
  if ((election?.phase ?? 'completed') !== 'completed' || election?.result?.status !== 'verified') return null;
  const { votes, validVotes, countProgress } = election.result;
  if (countProgress?.totalStations > 0 && countProgress.reportedStations !== countProgress.totalStations) return null;
  if (validVotes != null && !Number.isSafeInteger(validVotes)) return null;
  if (!election.candidates?.every(({ id }) => Number.isSafeInteger(votes?.[id]) && votes[id] >= 0)) return null;
  const summary = officialResultSummary(election);
  return summary.complete && Number.isSafeInteger(summary.total) ? summary : null;
}

export function structuredDataJson(value) {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function updatePageMetadata(document, metadata) {
  document.title = metadata.title;
  for (const [attribute, key, value] of [
    ['name', 'description', metadata.description],
    ['property', 'og:title', metadata.title],
    ['property', 'og:description', metadata.description],
    ['property', 'og:url', metadata.canonical],
  ]) {
    let tag = document.head.querySelector('meta[' + attribute + '="' + key + '"]');
    if (!tag) {
      tag = document.createElement('meta');
      tag.setAttribute(attribute, key);
      document.head.append(tag);
    }
    tag.content = value;
  }
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.append(canonical);
  }
  canonical.href = metadata.canonical;

  let script = document.head.querySelector('#route-structured-data');
  if (!metadata.structuredData) {
    script?.remove();
    return;
  }
  if (!script) {
    script = document.createElement('script');
    script.id = 'route-structured-data';
    script.type = 'application/ld+json';
    document.head.append(script);
  }
  script.textContent = structuredDataJson(metadata.structuredData);
}

export function pageMetadata(mode, election, polls = null) {
  if (mode === 'direction') {
    return {
      title: `跨場民調誤差方向｜${SITE_NAME}`,
      description: '比較本站收錄民調品牌在指定政黨候選人組合中的平均正負誤差方向。各品牌採計場次可能不同，誤差不能用來判定政治立場或操弄意圖。',
      canonical: SITE_ORIGIN + '/error-direction',
    };
  }

  if (mode === 'comparison') {
    return {
      title: `台灣民調品牌歷史誤差比較｜${SITE_NAME}`,
      description: '比較本站收錄民調品牌在已完成選舉中的平均絕對誤差（MAE），查看採計場次、誤差分佈、逐場結果與公開來源。各品牌採計場次可能不同。',
      canonical: SITE_ORIGIN + '/comparison',
    };
  }

  if (!election?.id || !election?.label) {
    return {
      title: `台灣民調資料與歷史準確度｜${SITE_NAME}`,
      description: '查閱台灣歷史選舉民調、公開來源與平均絕對誤差（MAE）計算。本站保留資料缺漏與查核限制，不提供未來選情預測。',
      canonical: SITE_ORIGIN + electionPath(HOME_ELECTION_ID),
    };
  }

  const preResult = election.phase === 'pre_result';
  const progress = preResult && election.result?.countProgress;
  const final = finalResultSummary(election);
  const summary = Array.isArray(polls) ? summarizePollRecords(polls, election.id) : null;
  const hasRecords = summary ? summary.total > 0 : true;
  const hasVotingPolls = summary ? summary.votingPolls > 0 : true;
  const hasNonVoting = Boolean(summary && (summary.streetInterviews > 0 || summary.otherRecords > 0));
  const nonVotingNote = summary?.streetInterviews > 0 ? '（非機率街訪不列入正式民調準確度比較）' : '';

  let titleSuffix;
  if (!hasRecords) {
    titleSuffix = progress ? '開票進度與來源' : final ? '開票結果與來源' : '選舉資訊與來源';
  } else if (!hasVotingPolls && summary.streetInterviews > 0 && summary.otherRecords === 0) {
    titleSuffix = progress ? '開票進度與非機率街訪' : final ? '開票結果與非機率街訪' : '非機率街訪與來源';
  } else {
    titleSuffix = progress ? '開票進度與民調' : final ? '開票結果與民調' : '民調與來源';
  }
  const title = election.label + titleSuffix + '｜' + SITE_NAME;

  let description;
  if (!hasRecords) {
    if (progress) {
      description = `查閱${election.label}的開票進度與公開來源；本站目前未收錄本場次民調。`;
    } else if (preResult) {
      description = `查閱${election.label}的選舉資訊與公開來源；本站目前未收錄本場次民調，不提供選舉結果或勝率預測。`;
    } else if (final) {
      const winners = election.candidates.filter(candidate => candidate.elected === true);
      const winner = winners.length === 1 ? winners[0] : null;
      const share = winner && final.totalFrom === 'published' ? '以 ' + final.rawPercent[winner.id].toFixed(2) + '% ' : '';
      const outcome = winner ? winner.name + share + '當選。' : '';
      description = `${election.label}：${outcome}本站目前僅提供中選會完整開票結果與公開來源，尚未收錄本場次民調。`;
    } else {
      description = `查閱${election.label}的選舉資訊與公開來源；本站目前未收錄本場次民調。`;
    }
  } else if (progress) {
    description = hasNonVoting
      ? `查閱${election.label}的開票進度、${formatCategoryCounts(summary)}與公開來源${nonVotingNote}。`
      : `查閱${election.label}的開票進度、民調與公開來源。`;
  } else if (preResult) {
    description = hasNonVoting
      ? `查閱${election.label}已公開的 ${formatCategoryCounts(summary)}、來源與查核資訊${nonVotingNote}。選前資料不提供選舉結果或勝率預測。`
      : `查閱${election.label}已公開的民調、來源與查核資訊。選前資料不提供選舉結果或勝率預測。`;
  } else if (final) {
    const winners = election.candidates.filter(candidate => candidate.elected === true);
    const winner = winners.length === 1 ? winners[0] : null;
    const share = winner && final.totalFrom === 'published' ? '以 ' + final.rawPercent[winner.id].toFixed(2) + '% ' : '';
    const outcome = winner ? winner.name + share + '當選。' : '';
    if (hasNonVoting) {
      description = `${election.label}：${outcome}查看中選會完整開票結果；本站收錄 ${formatCategoryCounts(summary)}${nonVotingNote}。`
        + (hasVotingPolls ? '各機構 MAE 僅計可比較場次，本站未涵蓋所有民調。' : '');
    } else {
      description = election.label + '：' + outcome + '查看中選會完整開票結果與歷史民調。各機構 MAE 僅計可比較場次，本站未涵蓋所有民調。';
    }
  } else {
    description = hasNonVoting
      ? `查閱${election.label}已公開的 ${formatCategoryCounts(summary)}、來源與查核資訊${nonVotingNote}。`
      : `查閱${election.label}已公開的民調、來源與查核資訊。`;
  }
  const canonical = SITE_ORIGIN + electionPath(election.id);

  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Dataset',
        name: election.label + '公開資料',
        description,
        url: canonical,
        distribution: [
          { '@type': 'DataDownload', name: hasRecords ? '單場民調與來源' : '單場選舉與來源資料', encodingFormat: 'application/json',
            contentUrl: SITE_ORIGIN + '/data' + electionPath(election.id) + '.json' },
          { '@type': 'DataDownload', name: '選舉結果與民調索引', encodingFormat: 'application/json',
            contentUrl: SITE_ORIGIN + '/data/app-index.json' },
        ],
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: SITE_ORIGIN + '/' },
          { '@type': 'ListItem', position: 2, name: election.label, item: canonical },
        ],
      },
    ],
  };
  return { title, description, canonical, structuredData };
}

export function searchAssets(elections) {
  if (!Array.isArray(elections)) throw new TypeError('Election index must be an array.');
  const ids = elections.map(election => election?.id);
  if (ids.some(id => typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id))) {
    throw new Error('Election index contains an invalid route ID.');
  }
  if (new Set(ids).size !== ids.length) throw new Error('Election index contains duplicate route IDs.');

  const routes = [...ids.map(electionPath), '/comparison', '/error-direction'];
  const xmlEscape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...routes.map(route => `  <url><loc>${xmlEscape(SITE_ORIGIN + route)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
  const robots = `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
  return { robots, sitemap, routes };
}
