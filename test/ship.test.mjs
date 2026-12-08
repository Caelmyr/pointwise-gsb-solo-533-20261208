import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults} from '../src/stock.mjs';
import {fresh, pulse} from '../src/journal.mjs';
import {save} from '../src/archive.mjs';
import {
  createLevel, restoreLevel, replayLevel,
  actTurn, actTake, actSetLimits, actSetPreference, actSettle,
  planContinuation, buildPackage, verifyPackage, sealDoc,
} from '../src/ship.mjs';
import {
  createReceiver, restoreReceiver, replayReceiver,
  advanceTurn, confirmReceive, signReceiver,
} from '../src/intake.mjs';

// 与真实首页操作同构：Shift 新领 → 真打首 D → 下载班档（save 的 state 形状同 app.mjs）。
function docFromSession(session) {
  const state = {session, limits: {...defaults}, runs: [], selected: null, adopted: null, examples: []};
  return JSON.parse(save(state));
}
function originDoc(lot = 'SB-SHIPFIX01') {
  return docFromSession(pulse(fresh('crew', lot), 'D'));
}
const roundTrip = value => JSON.parse(JSON.stringify(value));
function drive(doc, tokens) {
  for (const [kind, arg] of tokens) {
    if (kind === 'turn') doc = actTurn(doc, arg);
    else if (kind === 'take') doc = actTake(doc, arg);
    else if (kind === 'settle') doc = actSettle(doc);
  }
  return doc;
}
const ROUTE_A = [
  ['turn', 'D'], ['take', 56],
  ['turn', 'T'],
  ['turn', 'D'], ['take', 4],
  ['turn', 'D'],
  ['turn', 'T'], ['take', 26],
  ['turn', 'D'], ['take', 18],
  ['turn', 'D'],
];
const ROUTE_B = [
  ['turn', 'T'],
  ['turn', 'D'], ['take', 18],
  ['turn', 'D'], ['take', 50],
  ['turn', 'T'],
  ['turn', 'D'], ['take', 44],
  ['turn', 'T'], ['take', 52],
  ['turn', 'D'], ['take', 40],
];
const ids = doc => replayLevel(doc).delivered.map(d => d.id);
const beats = doc => replayLevel(doc).delivered.map(d => d.beat);

test('ship-intake: 只接恰好完成首 D 的 Shift 原档，其他来料一律拒', () => {
  assert.ok(createLevel(originDoc()));
  const evenOne = pulse(fresh('even', 'SB-EVEN0001'), 'D');
  assert.throws(() => createLevel(docFromSession(evenOne)), /Shift/);
  const two = pulse(pulse(fresh('crew', 'SB-TWOBEAT1'), 'D'), 'D');
  assert.throws(() => createLevel(docFromSession(two)), /首拍 D/);
  const empty = fresh('crew', 'SB-ZEROBEAT');
  assert.throws(() => createLevel(docFromSession(empty)), /首拍 D/);
  const tampered = originDoc();
  tampered.session.rows[0].grid[0] ^= 1; // 改格
  assert.throws(() => createLevel(tampered), /无法复演/);
});

test('ship-core: 先做一笔新增 —— D 后取 56 再 T，26 实际到 (1,0) 而 (1,1) 空', () => {
  let doc = createLevel(originDoc());
  let v = replayLevel(doc);
  assert.equal(v.board[63], 56);   // 首 D 后 56 在 (7,7)
  assert.equal(v.board[17], 26);    // 首 D 后 26 在 (1,2)
  doc = actTurn(doc, 'D');          // 总第 2 拍，相位 1
  v = replayLevel(doc);
  assert.equal(v.clock, 2); assert.equal(v.nextPhase, 0);
  assert.equal(v.board[0], 56);     // 56 真到唯一出口 (0,0)
  doc = actTake(doc);               // 取走 56
  v = replayLevel(doc);
  assert.equal(v.board[0], null);
  assert.deepEqual(v.delivered, [{id: 56, beat: 2}]);
  doc = actTurn(doc, 'T');          // 总第 3 拍，相位 0
  v = replayLevel(doc);
  assert.equal(v.board[1], 26);     // 26 实际到 (1,0)
  assert.equal(v.board[9], null);   // (1,1) 空：若 56 留盘参与轮转则会到 9
});

test('ship-routes: 预表 A 从同一原件真实走完，真交 56/4/26/18，首交拍 2 总 4', () => {
  const doc = drive(createLevel(originDoc('SB-ROUTEA1')), ROUTE_A);
  const v = replayLevel(doc);
  assert.deepEqual(ids(doc), [56, 4, 26, 18]);
  assert.deepEqual(beats(doc), [2, 4, 6, 7]);
  assert.equal(v.clock, 8); assert.equal(v.fee, 2);
  assert.equal(v.delivered[0].beat, 2);
  // 已取粒确实从最终盘面消失，未取粒按剩余真粒改道
  assert.equal(v.board.includes(56), false);
  assert.equal(v.board.filter(e => e !== null).length, 17); // 21 - 4
  const settled = actSettle(doc);
  const sv = replayLevel(settled);
  assert.equal(sv.settled, true);
  assert.equal(sv.verdict.win, true);
  assert.equal(sv.verdict.count, 4);
});

test('ship-routes: 预表 B 从同一原件真实走完，真交 18/50/44/52/40，首交拍 3 总 5', () => {
  const doc = drive(createLevel(originDoc('SB-ROUTEB1')), ROUTE_B);
  const v = replayLevel(doc);
  assert.deepEqual(ids(doc), [18, 50, 44, 52, 40]);
  assert.deepEqual(beats(doc), [3, 4, 6, 7, 8]);
  assert.equal(v.clock, 8); assert.equal(v.fee, 3);
  assert.equal(v.board.filter(e => e !== null).length, 16); // 21 - 5
  const settled = actSettle(doc);
  assert.equal(replayLevel(settled).verdict.win, true);
});

test('ship-planner: 完整枚举确认损益承诺 —— 首交@2 最多 4，总最多 5 且唯一路线即 B', () => {
  const doc = createLevel(originDoc('SB-PLANNER1'));
  const plan = planContinuation(doc, 'early');
  const canonicalA = plan.compliant.find(p => p.label === 'D取56TD取4DT取26D取18D');
  assert.ok(canonicalA);
  assert.equal(canonicalA.firstBeat, 2); assert.equal(canonicalA.total, 4); assert.equal(canonicalA.fee, 2);
  const first2 = plan.compliant.filter(p => p.firstBeat === 2);
  assert.equal(Math.max(...first2.map(p => p.total)), 4);
  const maxTotal = Math.max(...plan.compliant.map(p => p.total));
  assert.equal(maxTotal, 5);
  const maxRoutes = plan.compliant.filter(p => p.total === 5);
  assert.equal(maxRoutes.length, 1);
  assert.equal(maxRoutes[0].label, 'TD取18D取50TD取44T取52D取40');
  const maxPlan = planContinuation(doc, 'max');
  assert.equal(maxPlan.adopted.label, 'TD取18D取50TD取44T取52D取40');
  assert.deepEqual(maxPlan.adopted.ids, [18, 50, 44, 52, 40]);
  // 默认早交取舍采用的方案必为非劣（首件最早档）
  assert.equal(plan.adopted.firstBeat, 2);
  assert.equal(plan.adopted.total, 4);
  // 前沿同时给出两种相反承诺
  const points = plan.frontier.map(p => [p.firstBeat, p.total]);
  assert.ok(points.some(([f, t]) => f === 2 && t === 4));
  assert.ok(points.some(([f, t]) => f === 3 && t === 5));
});

test('ship-tight: 总拍2/T费0/至少交2 无合规续案；手动 D 取 56 结算只交 1 判未达标', () => {
  const doc = createLevel(originDoc('SB-TIGHT01'), {limits: {beats: 2, fee: 0, need: 2}});
  const plan = planContinuation(doc);
  assert.equal(plan.adopted, null);
  assert.equal(plan.compliant.length, 0);
  let d = actTurn(doc, 'D');           // 唯一允许的第 2 拍
  assert.throws(() => actTurn(d, 'D'), /总拍上限/);
  d = actTake(d);                       // 口上 56
  assert.deepEqual(ids(d), [56]);
  const settled = actSettle(d);
  const v = replayLevel(settled);
  assert.equal(v.verdict.win, false);
  assert.equal(v.verdict.count, 1);
  assert.equal(v.verdict.need, 2);
});

test('ship-atomic: 空口取/超拍/T超费/非法限/错号取均原子拒绝且现场保持', () => {
  const fresh = createLevel(originDoc('SB-ATOMIC1'));
  assert.throws(() => actTake(fresh), /无粒/);
  assert.equal(replayLevel(fresh).delivered.length, 0);
  const oneBeat = createLevel(originDoc('SB-ATOMIC2'), {limits: {beats: 1, fee: 4, need: 1}});
  assert.throws(() => actTurn(oneBeat, 'D'), /总拍上限/);
  const zeroFee = createLevel(originDoc('SB-ATOMIC3'), {limits: {beats: 8, fee: 0, need: 1}});
  assert.throws(() => actTurn(zeroFee, 'T'), /T 费/);
  assert.throws(() => actSetLimits(fresh, {beats: 9, fee: 4, need: 1}), /整数/);
  assert.throws(() => actSetLimits(fresh, {beats: 8, fee: 5, need: 1}), /整数/);
  assert.throws(() => actSetLimits(fresh, {beats: 8, fee: 4, need: 22}), /整数/);
  // 实拍两拍后，新上限不得低于已发生拍/费
  let d = drive(fresh, [['turn', 'D'], ['turn', 'T']]); // clock3 fee1（第2拍D、第3拍T）
  assert.equal(replayLevel(d).clock, 3);
  assert.throws(() => actSetLimits(d, {beats: 2, fee: 4, need: 1}), /低于已经真实发生的 3 拍/);
  assert.throws(() => actSetLimits(d, {beats: 8, fee: 0, need: 1}), /低于已经实费 1/);
  assert.doesNotThrow(() => actSetLimits(d, {beats: 3, fee: 1, need: 1}));
  // 错号取：第2拍 D 后口上是 56
  let d2 = actTurn(createLevel(originDoc('SB-ATOMIC4')), 'D');
  const eventsBefore = d2.events.length;
  assert.throws(() => actTake(d2, 4), /实有 #56/);
  assert.equal(d2.events.length, eventsBefore);
});

test('ship-lock: 结算后不可再转/再取/改限/重复结算', () => {
  let d = drive(createLevel(originDoc('SB-LOCK001')), ROUTE_A);
  d = actSettle(d);
  assert.throws(() => actTurn(d, 'D'), /已结案/);
  assert.throws(() => actTake(d), /已结案/);
  assert.throws(() => actSetLimits(d, {beats: 7, fee: 4, need: 1}), /结案后/);
  assert.throws(() => actSetPreference(d, 'max'), /锁定/);
  assert.throws(() => actSettle(d), /重复结算/);
});

test('ship-archive: 关档冷开全量复演；改取号/重封后语义复演仍拒', () => {
  let d = drive(createLevel(originDoc('SB-COLD001')), [['turn', 'D'], ['take', 56]]);
  const json = JSON.stringify(d);
  const cold = restoreLevel(json);
  const v = replayLevel(cold);
  assert.equal(v.clock, 2);
  assert.deepEqual(v.delivered, [{id: 56, beat: 2}]);
  assert.equal(v.board[0], null);
  // 冷开后按现场续完 A 余路并结算
  const rest = ROUTE_A.slice(2);
  d = drive(cold, rest);
  d = actSettle(d);
  assert.deepEqual(ids(d), [56, 4, 26, 18]);
  assert.equal(replayLevel(d).verdict.win, true);
  // 直接改事件里的取货号（不重封）→ 封印拒
  const tampered = JSON.parse(json);
  tampered.events[1].id = 4; // 口上实为 56，用范围内错号以到达取件校验
  assert.throws(() => restoreLevel(JSON.stringify(tampered)), /封印不符/);
  // 即使重算封印，语义复演在不符的实际取件处拒
  const resealed = sealDoc(tampered);
  assert.throws(() => restoreLevel(JSON.stringify(resealed)), /与此刻出口/);
  // 改原拍源格 → 原档复演拒
  const srcTamper = roundTrip(d);
  srcTamper.origin.session.rows[0].grid[3] ^= 1;
  assert.throws(() => restoreLevel(JSON.stringify(sealDoc(srcTamper))), /无法复演|复演格不符/);
});

test('ship-package: 只有赢局结算可导出；包内原源/限界/事件/逐枚表一致', () => {
  const d = drive(createLevel(originDoc('SB-PKG0001')), ROUTE_A);
  assert.throws(() => buildPackage(d), /结算/);
  const won = actSettle(d);
  const pkg = buildPackage(won);
  assert.equal(pkg.format, 'stagger-delivery-v1');
  assert.deepEqual(pkg.items.map(i => i.id), [56, 4, 26, 18]);
  assert.deepEqual(pkg.items.map(i => i.beat), [2, 4, 6, 7]);
  const checked = verifyPackage(roundTrip(pkg));
  assert.equal(checked.session.lot, 'SB-PKG0001');
  // 未达标结算不能出包
  const tight = actSettle(drive(createLevel(originDoc('SB-PKG0002'), {limits: {beats: 2, fee: 0, need: 2}}), [['turn', 'D'], ['take', 56]]));
  assert.throws(() => buildPackage(tight), /未达/);
});

test('intake-happy: 接台装同源档+赢局包，错号原子拒收，真 56 入托，中档冷开续完全齐签收', () => {
  const origin = originDoc('SB-RECV001');
  const won = actSettle(drive(createLevel(origin), ROUTE_A));
  const pkg = buildPackage(won);

  let r = createReceiver(origin, pkg);
  // 先推进第 2 拍 D，到达首个取件门（口上 56）
  r = advanceTurn(r);
  let v = replayReceiver(r);
  assert.equal(v.nextEvent.k, 'take'); assert.equal(v.gate.expectedId, 56); assert.equal(v.gate.outlet, 56);
  // 第一枚本应 56，故意送另一号 4：原子拒收，盘/钟/托盘不变
  assert.throws(() => confirmReceive(r, 4), /口上没有 #4|原取号/);
  v = replayReceiver(r);
  assert.equal(v.cursor, 1); assert.equal(v.tray.length, 0); assert.equal(v.board[0], 56); assert.equal(v.clock, 2);
  // 送真 56
  r = confirmReceive(r, '56');
  v = replayReceiver(r);
  assert.deepEqual(v.tray.map(x => x.id), [56]);
  assert.equal(v.tray[0].beat, 2);
  // 下载接台中档并在独立冷页面恢复
  const midJson = JSON.stringify(r);
  let cold = restoreReceiver(midJson);
  assert.equal(replayReceiver(cold).tray[0].id, 56);
  // 冷开后逐项继续：转拍推进、取件按本台口上实有与原取号确认
  let guard = 0;
  for (;;) {
    const cv = replayReceiver(cold);
    if (cv.signed || !cv.nextEvent) break;
    const ev = cv.nextEvent;
    if (ev.k === 'turn') cold = advanceTurn(cold);
    else cold = confirmReceive(cold, ev.id);
    assert.ok(++guard < 30);
  }
  assert.equal(replayReceiver(cold).complete, true);
  cold = signReceiver(cold);
  const finalJson = JSON.stringify(cold);
  const finalDoc = restoreReceiver(finalJson);
  const fv = replayReceiver(finalDoc);
  assert.equal(fv.signed, true);
  assert.deepEqual(fv.tray.map(x => x.id), [56, 4, 26, 18]);
  assert.deepEqual(fv.tray.map(x => x.beat), [2, 4, 6, 7]);
  assert.match(finalDoc.sign.hash, /^SHP-[0-9A-F]{8}$/);
  // 已签再办/重复签收/重复入账均拒且不改账
  assert.throws(() => signReceiver(finalDoc), /已签收/);
  assert.throws(() => advanceTurn(finalDoc), /已签收/);
  assert.throws(() => confirmReceive(finalDoc, 56), /已签收/);
});

test('intake-source: 错原号源档装入送件包原子拒收', () => {
  const originA = originDoc('SB-SRCAAAA');
  const won = actSettle(drive(createLevel(originA), ROUTE_A));
  const pkg = buildPackage(won);
  const originB = originDoc('SB-SRCBBBB');
  assert.throws(() => createReceiver(originB, pkg), /不同源/);
});

test('intake-forged: 删掉首次取 56 仍申报后来实物，独立重放于不符取件处拒收', () => {
  const origin = originDoc('SB-FORGE01');
  const won = actSettle(drive(createLevel(origin), ROUTE_A));
  const pkg = buildPackage(won);
  const forged = roundTrip(pkg);
  forged.events = forged.events.filter(e => !(e.k === 'take' && e.id === 56));
  forged.items = forged.items.slice(1); // 仍申报后来那批 4/26/18
  const forgedSealed = sealDoc(forged);
  // 未重封的假件先被信封校验拒
  assert.throws(() => createReceiver(origin, forged), /封印/);
  // 即使假件带了自算封印，本台独立重放也会在第一个实际取件处发现口上已不同
  let r = createReceiver(origin, forgedSealed);
  r = advanceTurn(r); // 第2拍 D
  r = advanceTurn(r); // 第3拍 T（56 未被移除，仍参与轮转）
  r = advanceTurn(r); // 第4拍 D，到达原应取 #4 的门
  const gv = replayReceiver(r);
  assert.equal(gv.nextEvent.k, 'take');
  assert.equal(gv.gate.expectedId, 4);
  assert.equal(gv.gate.outlet, null); // 后继口上已不同
  assert.throws(() => confirmReceive(r, 4), /口上没有 #4/);
  assert.equal(replayReceiver(r).tray.length, 0); // 保本地盘/钟/托盘
});

test('intake-archive: 伪托盘/伪签冷开均拒，重放不改当前有效接台', () => {
  const origin = originDoc('SB-SEAL001');
  const won = actSettle(drive(createLevel(origin), ROUTE_A));
  const pkg = buildPackage(won);
  let r = createReceiver(origin, pkg);
  for (const ev of pkg.events) {
    const v = replayReceiver(r);
    if (v.nextEvent?.k === 'turn') r = advanceTurn(r);
    else r = confirmReceive(r, v.nextEvent.id);
  }
  r = signReceiver(r);
  // 伪造签收哈希但重算外层封印 → 签收哈希校验拒
  const fakeSign = roundTrip(r);
  fakeSign.sign.hash = '00000000';
  assert.throws(() => restoreReceiver(JSON.stringify(sealDoc(fakeSign))), /签收哈希不符/);
  // 篡改托盘收据 → 外层封印拒
  const fakeTray = roundTrip(r);
  fakeTray.receipts[0].id = 99;
  assert.throws(() => restoreReceiver(JSON.stringify(fakeTray)), /封印不符/);
});
