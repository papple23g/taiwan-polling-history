import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { electionPath, finalResultSummary, formatCategoryCounts, homeElection, pageMetadata, publicSourceUrl, searchAssets, structuredDataJson, summarizePollRecords } from '../src/seo-metadata.mjs';
import { formatVoteCount } from '../src/result-model.mjs';

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const root = /<div id="root">(?:<main class="search-summary main-content">[\s\S]*?<\/main>)?<\/div>/;

function resultSourceLinks(result) {
  const links = new Map();
  for (const source of [result?.source, ...(result?.sources || [])]) {
    const url = publicSourceUrl(source?.url);
    if (url && !links.has(url)) links.set(url, source.title || url);
  }
  return [...links].map(([url, title]) => `<li><a href="${escape(url)}">${escape(title)}</a></li>`).join('');
}

function electionContent(election, polls) {
  const summary = summarizePollRecords(polls, election.id);
  const date = election.date
    ? `<p>投票日 <time datetime="${escape(election.date)}">${escape(election.date)}</time></p>`
    : '<p>投票日待確認</p>';
  const final = finalResultSummary(election);
  const progress = election.phase === 'pre_result' && election.result?.countProgress;
  let count;
  if (summary.total === 0) {
    const scope = final ? '中選會完整開票結果與公開來源' : progress ? '開票進度與公開來源' : '選舉資訊與公開來源';
    count = `<p>本站目前未收錄本場次的投票意向民調，僅提供${scope}。</p>`;
  } else {
    const hasNonVoting = summary.streetInterviews > 0 || summary.otherRecords > 0;
    const notes = [];
    if (summary.votingPolls === 0) notes.push('不含投票意向民調');
    if (hasNonVoting && summary.votingPolls > 0) notes.push(`共 ${formatVoteCount(summary.total)} 筆`);
    if (summary.streetInterviews > 0) notes.push('非機率街訪不列入正式民調準確度比較');
    const noteText = notes.length ? `（${notes.join('；')}）` : '';
    count = `<p>本站收錄 ${formatCategoryCounts(summary)}${noteText}，其中 ${formatVoteCount(summary.verified)}`
      + ` 筆已核實、${formatVoteCount(summary.pending)} 筆待核對`
      + (summary.otherStatus ? `、${formatVoteCount(summary.otherStatus)} 筆屬其他狀態` : '')
      + `；已核實且附來源連結的有 ${formatVoteCount(summary.verifiedWithPublicSource)} 筆。</p>`;
  }
  let result = '';
  if (final) {
    const rows = election.candidates.map(({ id, name }) => `<tr><th scope="row">${escape(name)}</th>`
      + `<td>${formatVoteCount(election.result.votes[id])}</td><td>${final.rawPercent[id].toFixed(2)}%</td></tr>`).join('');
    const totalLabel = final.totalFrom === 'published' ? '全體有效票' : '候選人票數合計';
    const shareLabel = final.totalFrom === 'published' ? '有效票得票率' : '占候選人票數合計比例';
    result = `<h2>正式開票結果</h2><p>${totalLabel} ${formatVoteCount(final.total)} 票</p>`
      + `<table><thead><tr><th scope="col">候選人</th><th scope="col">得票數</th><th scope="col">${shareLabel}</th></tr></thead>`
      + `<tbody>${rows}</tbody></table>`;
  } else if (election.phase === 'pre_result' && election.result?.countProgress) {
    const { reportedStations, totalStations } = election.result.countProgress;
    const known = Number.isSafeInteger(reportedStations) && Number.isSafeInteger(totalStations)
      && totalStations > 0 && reportedStations >= 0 && reportedStations <= totalStations;
    if (known) {
      const label = reportedStations === totalStations ? '全數送達，票數待核對' : reportedStations > 0 ? '部分開票' : '尚未有投開票所送達';
      result = `<h2>開票進度</h2><p>${label}，已送達 ${formatVoteCount(reportedStations)}／${formatVoteCount(totalStations)} 個投開票所。</p>`;
    } else result = '<h2>開票進度</h2><p>已送達所數待確認。</p>';
  }
  const links = resultSourceLinks(election.result);
  return date + count + result + (links ? `<h2>選舉資料來源</h2><ul>${links}</ul>` : '');
}

export function renderRouteContent(mode, election, index) {
  const metadata = pageMetadata(mode, election, index?.polls);
  const heading = mode === 'comparison' ? '跨場比較' : mode === 'direction' ? '誤差方向' : election?.label || '台灣選情劉伯溫';
  const content = mode === 'single' && election
    ? electionContent(election, index.polls) : `<p>${escape(metadata.description)}</p>`;
  const dataset = metadata.structuredData?.['@graph'].find(item => item['@type'] === 'Dataset');
  const downloads = dataset?.distribution.map(({ name, contentUrl }) =>
    `<li><a href="${escape(contentUrl)}">${escape(name)}</a></li>`).join('');
  const otherElections = index.elections.filter(item => item.id !== election?.id).map(item =>
    `<li><a href="${escape(electionPath(item.id))}">${escape(item.label)}</a></li>`).join('');
  return `<main class="search-summary main-content"><h1>${escape(heading)}</h1>${content}`
    + (downloads ? `<h2>下載資料</h2><ul>${downloads}</ul>` : '')
    + '<nav aria-label="其他選情資料"><ul><li><a href="/comparison">跨場比較</a></li>'
    + '<li><a href="/error-direction">誤差方向</a></li></ul>'
    + (otherElections ? `<details><summary>其他選舉</summary><ul>${otherElections}</ul></details>` : '')
    + '</nav></main>';
}

export function renderRouteHtml(template, metadata, content) {
  const title = escape(metadata.title);
  const description = escape(metadata.description);
  const canonical = escape(metadata.canonical);
  const tags = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${canonical}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${canonical}" />`,
  ];
  if (metadata.structuredData) {
    tags.push(`<script type="application/ld+json" id="route-structured-data">${structuredDataJson(metadata.structuredData)}</script>`);
  }
  const html = template.replace(/[ \t]*(?:<title>[^<]*<\/title>|<meta name="description"[^>]*>|<link rel="canonical"[^>]*>|<meta property="og:(?:title|description|url)"[^>]*>|<script type="application\/ld\+json" id="route-structured-data">[^<]*<\/script>)[ \t]*(?:\r?\n)?/g, '')
    .replace(/[ \t]*<\/head>/, () => '    ' + tags.join('\n    ') + '\n  </head>');
  if (content === undefined) return html;
  if (!root.test(html)) throw new Error('Search asset template is missing the application root.');
  return html.replace(root, () => `<div id="root">${content}</div>`);
}

export async function writeSearchAssets(indexPath = 'public/data/app-index.json', outputDirectory = 'dist/client') {
  const index = JSON.parse(await readFile(resolve(indexPath), 'utf8'));
  const assets = searchAssets(index.elections);
  const output = resolve(outputDirectory);
  await mkdir(output, { recursive: true });
  const template = await readFile(resolve(output, 'index.html'), 'utf8');
  const routes = index.elections.map(election => [electionPath(election.id), 'single', election]);
  routes.push(['/comparison', 'comparison'], ['/error-direction', 'direction'],
    ['/index', 'single', homeElection(index.elections)]);
  await Promise.all([
    ...routes.map(async ([route, mode, election]) => {
      const target = resolve(output, route.slice(1) + '.html');
      await mkdir(dirname(target), { recursive: true });
      const metadata = pageMetadata(mode, election, index.polls);
      await writeFile(target, renderRouteHtml(template, metadata, renderRouteContent(mode, election, index)), 'utf8');
    }),
    writeFile(resolve(output, 'robots.txt'), assets.robots, 'utf8'),
    writeFile(resolve(output, 'sitemap.xml'), assets.sitemap, 'utf8'),
  ]);
  return { elections: index.elections.length, urls: assets.routes.length, output };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await writeSearchAssets();
  console.log(`Generated robots.txt and sitemap.xml with ${result.urls} URLs for ${result.elections} elections.`);
}
