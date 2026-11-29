export const SITE_ORIGIN = 'https://taiwan-election-liubowen.papple23g.com';
const HOME_ELECTION_ID = '2026-taipei';

export function homeElection(elections) {
  return elections.find(item => item.id === HOME_ELECTION_ID)
    || elections.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
}

const SITE_NAME = '台灣選情劉伯溫';

export function electionPath(electionId) {
  return '/elections/' + encodeURIComponent(electionId);
}

export function pageMetadata(mode, election) {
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
  if (election.result?.countProgress) {
    return {
      title: `${election.label}${preResult ? '開票進度與民調' : '開票結果與民調誤差'}｜${SITE_NAME}`,
      description: preResult
        ? `查閱${election.label}的中選會開票進度、資料時間與選前民調。已送達的候選人票數可用於單場暫計誤差，完整核對後納入跨場比較。`
        : `查閱${election.label}的中選會完整開票結果、候選人得票數及有效票數，並與本站收錄的歷史民調比較平均絕對誤差（MAE）。`,
      canonical: SITE_ORIGIN + electionPath(election.id),
    };
  }
  return {
    title: preResult
      ? `${election.label}民調與來源｜${SITE_NAME}`
      : `${election.label}民調與歷史誤差｜${SITE_NAME}`,
    description: preResult
      ? `查閱${election.label}已公開的民調、來源與查核資訊。選前資料不提供選舉結果或勝率預測。`
      : `查閱${election.label}的歷史民調、公開來源與平均絕對誤差（MAE）比較。本站保留資料缺漏與查核限制，不代表完整民調資料庫。`,
    canonical: SITE_ORIGIN + electionPath(election.id),
  };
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
