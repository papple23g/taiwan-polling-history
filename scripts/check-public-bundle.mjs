import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative, extname } from 'node:path';
import { candidatePortraits } from '../src/candidate-portraits.mjs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { strict as assert } from 'node:assert';
import { runtimeArtifacts } from './build-runtime-data.mjs';
import { electionPath, homeElection, pageMetadata, searchAssets } from '../src/seo-metadata.mjs';
const root=resolve('dist/client');
async function files(directory) { const entries=await readdir(directory,{withFileTypes:true}); return (await Promise.all(entries.map(e=>e.isDirectory()?files(resolve(directory,e.name)):[resolve(directory,e.name)]))).flat(); }
const paths=await files(root);
let compressedManifest = [];
try { compressedManifest = JSON.parse(await readFile('.sites-data/manifest.json', 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const compressedFiles = new Map(compressedManifest.filter(entry => entry.file.startsWith('public/'))
  .map(entry => [resolve(root, entry.file.slice(7) + '.gz'), entry]));
const assetText = async path => {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT' || !compressedFiles.has(path + '.gz')) throw error; return gunzipSync(await readFile(path + '.gz')).toString('utf8'); }
};
const forbidden=['QA-ONLY','測試候選人','libfile_','completion_token','download_url','library_file_transfer','C:\\Users\\','餘弦'];
const portraitPaths = new Map(candidatePortraits.map(portrait => [resolve(root, '.' + portrait.src), portrait]));
for(const path of paths) {
  if (relative(root, path) === 'repository-snapshot.tar.xz') {
    const manifest = JSON.parse(await readFile('.github/published-snapshot.json', 'utf8'));
    const bytes = await readFile(path);
    assert.equal(bytes.length, manifest.bytes, 'Public snapshot size differs');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.sha256, 'Public snapshot hash differs');
    continue;
  }
  const portrait = portraitPaths.get(path);
  if (portrait && /^\/candidate-portraits\/(?:q\d+|candidate-[a-z0-9]+(?:-[a-z0-9]+)*)\.(jpg|png)$/.test(portrait.src)) {
    const bytes = await readFile(path);
    const valid = extname(path) === '.png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!valid || createHash('sha256').update(bytes).digest('hex') !== portrait.sha256) throw new Error(`Invalid portrait image: ${relative(root, path)}`);
    continue;
  }
  const compressed = compressedFiles.get(path);
  if(!compressed && !['.html','.css','.js','.json','.txt','.xml'].includes(extname(path))) throw new Error(`Unexpected bundle asset: ${relative(root,path)}`);
  const bytes = compressed ? gunzipSync(await readFile(path)) : await readFile(path);
  if (compressed) {
    assert.equal(bytes.length, compressed.bytes, 'Compressed asset size differs');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), compressed.sha256, 'Compressed asset hash differs');
  }
  const content=bytes.toString('utf8');
  for(const marker of forbidden) if(content.includes(marker)) throw new Error(`Non-public marker ${marker} in ${relative(root,path)}`);
}
for (const path of portraitPaths.keys()) if (!paths.includes(path)) throw new Error(`Missing portrait: ${relative(root, path)}`);
const data=JSON.parse(await assetText(resolve(root,'data/verified.json')));
const source=JSON.parse(await assetText(resolve(root,'data/verified-source.json')));
const runtime = runtimeArtifacts(data);
const search = searchAssets(runtime.index.elections);
assert.equal(await readFile(resolve(root, 'robots.txt'), 'utf8'), search.robots, 'robots.txt differs from current site configuration');
assert.equal(await readFile(resolve(root, 'sitemap.xml'), 'utf8'), search.sitemap, 'sitemap.xml differs from current election routes');
assert.deepEqual(JSON.parse(await assetText(resolve(root, 'data/app-index.json'))), runtime.index, 'Runtime index differs from full public data');
const metadataRoutes = runtime.index.elections.map(election => [electionPath(election.id), pageMetadata('single', election)]);
metadataRoutes.push(['/comparison', pageMetadata('comparison')], ['/error-direction', pageMetadata('direction')],
  ['/index', pageMetadata('single', homeElection(runtime.index.elections))]);
for (const [route, meta] of metadataRoutes) {
  const html = await readFile(resolve(root, route.slice(1) + '.html'), 'utf8');
  assert.ok(html.includes('<title>' + meta.title + '</title>') && html.includes('rel="canonical" href="' + meta.canonical + '"')
    && html.includes('property="og:url" content="' + meta.canonical + '"'), 'Missing page metadata: ' + route);
}
const electionFiles = await readdir(resolve(root, 'data/elections'));
assert.deepEqual(electionFiles.map(file => file.replace(/\.gz$/, '')).sort(), runtime.elections.map(election => election.electionId + '.json').sort(), 'Unexpected or missing election chunks');
for (const election of runtime.elections) assert.deepEqual(JSON.parse(await assetText(resolve(root, 'data/elections', election.electionId + '.json'))), election, 'Election evidence or revision differs: ' + election.electionId);
if(data.elections.length!==(source.scope.total_contests??source.scope.official_contests_verified) || source.contests.length!==data.elections.length || data.elections.filter(e=>e.result.status==='verified').length!==source.scope.official_contests_verified || data.polls.length!==(source.scope.total_poll_records??source.scope.verified_poll_records) || source.polls.length!==data.polls.length) throw new Error('Bundle has incorrect authentic-data coverage.');
if(data.polls.filter(p=>p.status==='verified').length!==source.scope.verified_poll_records || data.polls.filter(p=>p.status==='pending').length!==source.scope.indexed_poll_records) throw new Error('Bundle verification tiers are inconsistent.');
if(data.score!=='normalized_mae_pp') throw new Error('Incorrect primary score.');
console.log(JSON.stringify({files:paths.length,elections:data.elections.length,polls:data.polls.length,privateMarkersFound:0}));
