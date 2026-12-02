const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createOlympiadServer } = require('../olympiad-server');
const runs = require('../src/story-runs');
const store = require('../src/store');
const cluster = require('../src/cluster-edition');
const { availableDiploma } = require('../src/participant-certificate');

test('December awards follow the published score thresholds for eligible attempts without a quota', () => {
  const attempt = { id: 'attempt_test', status: 'reviewed', variant: { edition: cluster.id }, _storyRun: { publishedAt: '2026-12-11' } };
  for (const [score, degree] of [[0, null], [89, null], [90, 'III'], [109, 'III'], [110, 'II'], [129, 'II'], [130, 'I'], [150, 'I']]) {
    assert.equal(availableDiploma(attempt, {totalFinalScore:score}), degree);
  }
  for (const extra of [{ demonstration:true }, { previousAttemptId:'another' }, { _storyRun:{publishedAt:'2026-12-11',protocolExclusions:{[attempt.id]:'Решение жюри'}} }, { _storyRun:{publishedAt:null} }]) {
    assert.equal(availableDiploma({...attempt,...extra}, {totalFinalScore:150}), null);
  }
});

test('December SQLite route preserves the scheduled window, one attempt and confirmed answers', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'olympiad-cluster-'));
  const password = 'synthetic-cluster-admin-password';
  const {server, db} = createOlympiadServer({
    dbPath:path.join(directory,'event.sqlite'), adminPassword:password,
    attemptIdSecret:'synthetic-cluster-test-identity-secret', storyEnabled:'true'
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, {recursive:true, force:true});
  });
  let cookie = '';
  async function api(url, {method='GET', body, token, admin=false}={}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}` + url, {
      method, headers:{'Content-Type':'application/json',...(token?{'X-Attempt-Token':token}:{}),...(admin?{cookie}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    });
    if (url.endsWith('/login')) cookie = response.headers.get('set-cookie').split(';')[0];
    const data = response.headers.get('content-type').includes('text/csv') ? await response.text() : (await response.json()).data;
    return {status:response.status,data};
  }
  const original = await runs.createRun('2026-10-16');
  const run = await runs.createRun(cluster.date);
  await runs.selectRun(run.id);
  assert.equal(run.entryStartsAt, '2026-12-09T21:00:00.000Z');
  assert.equal(run.entryEndsAt, '2026-12-10T21:00:00.000Z');
  assert.equal(runs.entryOpen(run, Date.parse(run.entryStartsAt) - 1), false);
  assert.equal(runs.entryOpen(run, Date.parse(run.entryStartsAt)), true);
  assert.equal(runs.entryOpen(run, Date.parse(run.entryEndsAt)), false);
  await assert.rejects(runs.rescheduleRun(original.id, run), /отдельного проведения/);
  const meta = (await api('/api/public/olympiad')).data;
  assert.equal(meta.story.id, run.id);
  assert.equal(meta.durationMinutes, 18.75);
  assert.deepEqual(meta.tours.map(tour => tour.timeLimitMinutes), [5, 2.5, 5, 4, 2.25]);

  // Use actual SQLite's clock against a temporary window on this isolated fixture.
  function setWindow(startsAt, endsAt) {
    db.prepare('UPDATE olympiad_story_runs SET entry_starts_at=?,entry_ends_at=?,payload_json=? WHERE id=?')
      .bind(startsAt,endsAt,JSON.stringify({...run,entryStartsAt:startsAt,entryEndsAt:endsAt}),run.id).run();
  }
  const now = Date.now();
  setWindow(new Date(now - 60000).toISOString(), new Date(now + 60000).toISOString());
  const profile = { fullName:'Первый Учебный Участник', institution:'Тестовый колледж', groupName:'ПК-26', specialty:'43.01.09 Повар, кондитер' };
  const oneToken = 'synthetic_cluster_owned_attempt_token_one';
  const twoToken = 'synthetic_cluster_owned_attempt_token_two';
  const start = (participant, token, acceptedRules=true, retakeOf) => api('/api/public/attempts/start', {
    method:'POST', token, body:{participant,acceptedRules,tourBriefings:true,stationPauses:true,...(retakeOf?{retakeOf}:{})}
  });
  assert.equal((await api('/api/public/register', {method:'POST', body:{...profile,specialty:''}})).status, 400);
  assert.equal((await api('/api/public/register', {method:'POST', body:profile})).data.participant.specialty, profile.specialty);
  assert.equal((await start(profile, oneToken, false)).status, 400);
  const starts = await Promise.all([start(profile, oneToken), start(profile, oneToken)]);
  assert.equal(starts.filter(result => result.status === 201).length, 1);
  const one = starts[0].data;
  assert.equal(starts[1].data.id, one.id);
  assert.equal(one.timing.questionLimitSeconds, 30);
  assert.equal(Date.parse(one.expiresAt) - Date.parse(one.startedAt), 1125000);
  assert.equal(one.autoSaveDrafts, false);
  assert.equal(one.tourBriefing, null);

  const two = (await start({...profile,fullName:'Второй Учебный Участник'},twoToken)).data;
  const savedOne = await store.loadAttemptById(one.id);
  const savedTwo = await store.loadAttemptById(two.id);
  assert.deepEqual(savedOne.variant.issuedQuestionIds, savedTwo.variant.issuedQuestionIds);
  assert.notDeepEqual(savedOne.variant.optionOrderLog, savedTwo.variant.optionOrderLog);
  assert.equal(savedOne.variant.issuedQuestionIds[0], 'T1-A05');
  assert.deepEqual(savedOne.variant.issuedQuestionIds.slice(-3), ['t5-photo-2','t5-photo-3','t5-photo-1']);

  const prefix = id => `/api/public/attempts/${id}`;
  assert.equal((await api(prefix(two.id)+'/draft', {method:'POST',token:twoToken,body:{questionId:two.currentQuestion.id,answerPayload:{selectedOptionId:two.currentQuestion.options[0].id}}})).status, 409);
  const firstQuestion = savedTwo.variant.questions[0];
  const firstLog = savedTwo.questionLog[firstQuestion.id];
  firstLog.availableAt = firstLog.presentedAt = new Date(Date.now() - 31000).toISOString();
  await store.upsertAttempt(savedTwo);
  const expiredStep = await api(prefix(two.id)+'/current', {token:twoToken});
  assert.equal(expiredStep.data.currentStepIndex, 1);
  assert.equal(expiredStep.data.progress.answeredCount, 0);
  await api(prefix(two.id)+'/finish', {method:'POST',token:twoToken});
  assert.equal((await start({...profile,fullName:'Второй Учебный Участник'},twoToken,true,two.id)).status, 409);

  for (const question of savedOne.variant.questions) {
    let answerPayload;
    if (question.type==='single_choice') answerPayload={selectedOptionId:question.options.find(o=>o.isCorrect).id};
    if (question.type==='bucket_sort') answerPayload={buckets:question.correctBuckets};
    if (question.type==='dish_detective') answerPayload={text:question.answerPolicy.canonical};
    if (question.type==='final_kitchen') {
      const dish = question.dishes[0];
      assert.equal((await api(prefix(one.id)+'/dish-selection',{method:'POST',token:oneToken,body:{questionId:question.id,dishId:dish.id}})).status, 200);
      answerPayload={dishId:dish.id,selectedIngredientIds:dish.correctIngredientIds};
    }
    const answered = await api(prefix(one.id)+'/answer',{method:'POST',token:oneToken,body:{questionId:question.id,answerPayload}});
    assert.equal(answered.status, 200, question.sourceId);
    assert.equal(answered.data.answerReceipt.saved, true, question.sourceId);
  }
  const certificate = prefix(one.id)+'/certificate';
  assert.equal((await api(certificate,{token:twoToken})).status, 401);
  assert.deepEqual((await api(certificate,{token:oneToken})).data.summary, {totalFinalScore:150,totalMaxScore:150});
  assert.deepEqual((await api(certificate,{token:oneToken})).data.certificateOrder, cluster.order);
  assert.equal((await api(certificate+'?document=diploma',{token:oneToken})).status, 409);
  assert.equal((await api(prefix(one.id)+'/story-result',{token:oneToken})).data.history, undefined);

  await api('/api/admin/login',{method:'POST',body:{password}});
  const protocolRoute = `/api/admin/attempts/${two.id}/protocol`;
  assert.equal((await api(protocolRoute,{method:'PATCH',admin:true,body:{reason:'Пробная попытка'}})).status, 200);
  setWindow(new Date(now - 60000).toISOString(), new Date(now - 1000).toISOString());
  // Keep the decision while moving the fixture window to its closing boundary.
  await api(protocolRoute,{method:'PATCH',admin:true,body:{reason:'Пробная попытка'}});
  const protocol = (await api(`/api/admin/exports/csv/download?runId=${run.id}&protocol=1`,{admin:true})).data;
  assert.match(protocol,/Первый Учебный Участник/);
  assert.doesNotMatch(protocol,/Второй Учебный Участник/);
  const publish = `/api/admin/story-runs/${run.id}/publish`;
  assert.equal((await api(publish,{method:'POST',admin:true,body:{}})).status, 409);
  assert.equal((await api(publish,{method:'POST',admin:true,body:{approvedProtocol:true}})).status, 200);
  assert.equal((await api(protocolRoute,{method:'PATCH',admin:true,body:{reason:null}})).status, 409);
  assert.equal((await api(certificate+'?document=diploma',{token:oneToken})).data.diplomaDegree, 'I');
  assert.equal((await api(prefix(one.id)+'/story-result',{token:oneToken})).data.history.length, 5);
  assert.equal((await runs.getRun(original.id)).publishedAt, null);
});
