"use strict";

const id = "cluster-2026-12-10";
const date = "2026-12-10";
const startTime = "00:00";
const endTime = "24:00";
const order = { number: "253", date: "2026-12-01" };

// The December edition has one question sequence. Each participant still gets
// independently shuffled answer choices, match cards and ingredients.
const sequence = {
  T1: [5, 8, 2, 10, 3, 7, 1, 9, 4, 6],
  T2: [3, 5, 1, 4, 2],
  T3: [4, 8, 1, 6, 10, 3, 9, 5, 2, 7],
  T4: [4, 1, 8, 2, 6, 3, 7, 5],
  T5: [2, 3, 1]
};

function appliesTo(run) {
  return run?.edition === id;
}

function eligible(attempt) {
  return appliesTo(attempt?.variant) && ["reviewed", "expired"].includes(attempt.status) &&
    !attempt.demonstration && !attempt.previousAttemptId && !attempt._storyRun?.protocolExclusions?.[attempt.id];
}

module.exports = { id, date, startTime, endTime, order, sequence, appliesTo, eligible };
