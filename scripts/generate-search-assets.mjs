import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { electionPath, homeElection, pageMetadata, searchAssets } from '../src/seo-metadata.mjs';

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function renderRouteHtml(template, metadata) {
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
  return template.replace(/<title>[^<]*<\/title>|<meta name="description"[^>]*>|<link rel="canonical"[^>]*>|<meta property="og:(?:title|description|url)"[^>]*>/g, '')
    .replace('</head>', () => tags.join('\n    ') + '\n  </head>');
}

export async function writeSearchAssets(indexPath = 'public/data/app-index.json', outputDirectory = 'dist/client') {
  const index = JSON.parse(await readFile(resolve(indexPath), 'utf8'));
  const assets = searchAssets(index.elections);
  const output = resolve(outputDirectory);
  await mkdir(output, { recursive: true });
  const template = await readFile(resolve(output, 'index.html'), 'utf8');
  const routes = index.elections.map(election => [electionPath(election.id), pageMetadata('single', election)]);
  routes.push(['/comparison', pageMetadata('comparison')], ['/error-direction', pageMetadata('direction')],
    ['/index', pageMetadata('single', homeElection(index.elections))]);
  await Promise.all([
    ...routes.map(async ([route, metadata]) => {
      const target = resolve(output, route.slice(1) + '.html');
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, renderRouteHtml(template, metadata), 'utf8');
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
