import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const publicationPolicy = Object.freeze({
  timezone: 'Asia/Taipei',
  announcementAt: '2026-08-20T00:00:00+08:00',
  blackoutStart: '2026-11-18T00:00:00+08:00',
  blackoutEnd: '2026-11-28T16:00:00+08:00',
  law: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=D0020010&flno=53',
  electionSchedule: 'https://web.cec.gov.tw/central/article/63642',
});

export function publicationState(now = new Date()) {
  const timestamp = now.getTime();
  if (!Number.isFinite(timestamp)) throw new Error('Invalid publication time');
  return {
    checkedAt: now.toISOString(), timezone: publicationPolicy.timezone,
    blackout: timestamp >= Date.parse(publicationPolicy.blackoutStart) && timestamp < Date.parse(publicationPolicy.blackoutEnd),
    disclosureRequired: timestamp >= Date.parse(publicationPolicy.announcementAt) && timestamp < Date.parse(publicationPolicy.blackoutEnd),
  };
}

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
export const contentHash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
export function waveHash({ collectedAt, indexAsOf, ...record }) { return contentHash(record); }

const hasValue = value => value != null && String(value).trim() !== '' && !/未知|不詳|未揭露|未載明|待確認|推定|依過往|先標記/.test(String(value));
const hasEvidence = evidence => /^https:\/\//.test(evidence?.url ?? '') && hasValue(evidence?.locator)
  && ['primary_report', 'primary_questionnaire', 'primary_fulltext', 'primary_verified', 'primary_partial'].includes(evidence?.evidenceLevel);
export const disclosureFields = ['organization', 'director', 'fieldwork', 'sampling', 'population', 'sampleSize', 'marginOfError', 'funding'];

export function validatePublicationReview(review, now = new Date()) {
  if (publicationState(now).blackout) throw new Error('Current-election publication is paused during the blackout');
  if (review?.independentReread !== true || !Number.isFinite(Date.parse(review.checkedAt))) throw new Error('Independent source reread is required');
  if (publicationState(now).disclosureRequired) {
    for (const field of disclosureFields) {
      if (!hasValue(review.disclosures?.[field]?.value) || !hasEvidence(review.disclosures[field])) {
        throw new Error(`Required disclosure evidence is missing: ${field}`);
      }
    }
    const populationCount = review.disclosures?.populationCount;
    if (!Number.isSafeInteger(populationCount?.value) || populationCount.value <= 0 || !hasEvidence(populationCount)) {
      throw new Error('Required disclosure evidence is missing: populationCount');
    }
  }
  for (const field of ['shares', 'candidateSet', 'fieldworkEnd', 'publishedAt', 'executor', 'sampleSize', 'method']) {
    if (!hasEvidence(review.fieldEvidence?.[field])) throw new Error(`Source evidence is missing: ${field}`);
  }
  return true;
}

export function validateReviewedRecord(record, now = new Date()) {
  if (!record.auditId || !record.electionId || !record.sourceUrl || !record.shares) throw new Error('Incomplete reviewed record');
  if (record.electionId.startsWith('2026-')) validatePublicationReview(record.publicationReview, now);
  const percentages = Object.values(record.shares);
  if (!percentages.length || percentages.some(value => !Number.isFinite(value) || value < 0 || value > 100)) throw new Error('Invalid reported support');
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && Number.isFinite(Date.parse(value + 'T00:00:00Z'))
    && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
  if (![record.fieldworkEnd, record.publishedAt].every(validDate) || record.fieldworkEnd > record.publishedAt) throw new Error('Survey/publication dates need review');
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Usage: node scripts/poll-publication.mjs --check');
  const state = publicationState();
  console.log(JSON.stringify({ ...state, status: state.blackout ? 'blackout' : 'publication_allowed' }));
  if (state.blackout) process.exitCode = 2;
}
