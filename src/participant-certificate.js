"use strict";

const { diplomaByScore, summarizeAttempt } = require('./scoring');
const { scoresVisible } = require('./story-runs');
const clusterEdition = require('./cluster-edition');

function certificateAvailable(attempt, settings) {
  return Boolean(attempt && attempt.status !== 'in_progress' &&
    attempt.participant?.fullName && Number.isFinite(Date.parse(attempt.finishedAt)) &&
    (attempt.storyRunId || scoresVisible(attempt, settings)) &&
    (!clusterEdition.appliesTo(attempt.variant) || clusterEdition.eligible(attempt)));
}

function certificateOrderFor(olympiad, attempt) {
  return clusterEdition.appliesTo(attempt?.variant) ? clusterEdition.order : olympiad.certificateOrder || null;
}

function availableDiploma(attempt, summary) {
  if (!clusterEdition.eligible(attempt) || !attempt._storyRun?.publishedAt) return null;
  return diplomaByScore(summary.totalFinalScore).match(/^Диплом (I{1,3}) степени$/)?.[1] || null;
}

// Only identity, order and the saved aggregate score belong in this document.
// Question keys, per-question verdicts and unpublished collections never do.
function buildParticipantCertificate(olympiad, attempt, settings, document) {
  if (!certificateAvailable(attempt, settings)) return null;
  const summary = summarizeAttempt(olympiad, attempt);
  const cluster = clusterEdition.appliesTo(attempt.variant);
  const degree = document === 'diploma' ? availableDiploma(attempt, summary) : null;
  if (document === 'diploma' && !degree) return null;
  return {
    id: attempt.id, status: attempt.status, finishedAt: attempt.finishedAt,
    demonstration: Boolean(attempt.demonstration),
    ...(attempt.demonstration && attempt.teacherDemo ? { teacherDemo: true } : {}),
    participant: { fullName: attempt.participant.fullName, mentorName: attempt.participant.mentorName || '' },
    certificateOrder: certificateOrderFor(olympiad, attempt),
    ...(cluster ? {
      eventDate: clusterEdition.date,
      institution: attempt.participant.institution,
      ...(degree ? { diplomaDegree: degree } : {})
    } : {}),
    story: attempt.storyRunId ? { runId: attempt.storyRunId } : null,
    summary: { totalFinalScore: summary.totalFinalScore, totalMaxScore: summary.totalMaxScore }
  };
}

module.exports = { availableDiploma, certificateAvailable, certificateOrderFor, buildParticipantCertificate };
