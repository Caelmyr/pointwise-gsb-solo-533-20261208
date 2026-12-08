import {
  SHIP_FORMAT, DEFAULT_SHIP_LIMITS,
  createLevel, restoreLevel, replayLevel,
  actTurn, actTake, actSetLimits, actSetPreference, actSettle,
  planContinuation, buildPackage,
} from './ship.mjs';
import {drawEntityBoard} from './entity-canvas.mjs';

const $ = id => document.getElementById(id);
const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
// 仅用于插值全部为引擎产出的整数/枚举的受信模板（实体号、拍数、固定文案）。
const html = (tag, markup) => { const n = document.createElement(tag); n.innerHTML = markup; return n; };
const msg = (text, ok = false) => { const m = $('ship-message'); m.textContent = text; m.className = `ship-msg${ok ? ' ok' : ''}`; };

function download(payload, type, name) {
  const url = URL.createObjectURL(payload instanceof Blob ? payload : new Blob([payload], {type}));
  const a = el('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const shipFileName = doc => `${doc.origin?.session?.lot ?? 'SB-SHIP'}-出货关档.json`;
const packageFileName = doc => `${doc.origin?.session?.lot ?? 'SB-SHIP'}-送件包.json`;

let doc = null;          // 事件溯源关档
let reviewIndex = -1;   // -1 = 当前实盘；否则为 view.snapshots 下标
let busy = false;

function view() { return doc ? replayLevel(doc) : null; }

function renderPlanCard(v) {
  const card = $('plan-card');
  card.replaceChildren();
  if (!doc || !v) {
    card.append(el('p', '接入原档后，引擎从当前真实现场有限搜索全部合规续局，声明默认取舍并可立即实走下一步；手动 D/T/取货始终可用，偏离后按真实现场重排，不重置新盘。'));
    return null;
  }
  const plan = planContinuation(doc);
  if (v.settled) {
    card.append(html('p', `本案已明确结算并锁定：<b>${v.verdict.win ? '真实达标赢局' : '真实未达标'}</b>，实交 ${v.verdict.count}/${doc.limits.need} 枚，首次交付拍 ${v.verdict.firstBeat ?? '—'}。续局搜索不再推进；关档与送件包均由事件复演生成。`));
    return plan;
  }
  const prefName = doc.preference === 'max' ? '备选「总量优先」' : '默认「首件优先」';
  card.append(html('p', `已声明取舍：<b>${prefName}</b>。搜索共 ${plan.compliant.length} 条合规续局（总拍≤${doc.limits.beats}、T费≤${doc.limits.fee}、实交≥${doc.limits.need}），非劣损益前沿如下；采用方案会立即执行真实下一步，而非只给候选。`));
  const meta = el('div', 'plan-metrics');
  if (plan.adopted) {
    const p = plan.adopted;
    meta.append(
      el('span', `预计首交拍 ${p.firstBeat ?? '—'}`),
      el('span', `预计总交 ${p.total} 枚`),
      el('span', `预计 T 费 ${p.fee}`),
      el('span', `方案动作 ${p.steps.length} 步`),
    );
    card.append(meta);
    card.append(Object.assign(el('code', p.label), {className: 'route-code', title: '取=该转拍后取走口上实体'}));
    card.append(el('p', `下一步：${describeStep(p.steps[0])}`));
  } else {
    meta.append(el('span', '无合规续局'));
    card.append(meta);
    card.append(el('p', '当前真实前缀在该限界下没有合规续案：现场保留，可手动逐拍 D/T 与取货后明确结算（真实数量决定达标），或在不低于已发生拍/费的前提下调整限界。'));
  }
  if (plan.frontier.length) {
    const table = el('table'); table.className = 'frontier';
    const thead = el('thead');
    const hr = el('tr');
    for (const h of ['首交拍', '总交', '代表路线', 'T费']) hr.append(el('th', h));
    thead.append(hr); table.append(thead);
    const tbody = el('tbody');
    for (const f of plan.frontier.slice(0, 8)) {
      const tr = el('tr');
      if (plan.adopted && f.label === plan.adopted.label && f.firstBeat === plan.adopted.firstBeat && f.total === plan.adopted.total) tr.className = 'adopted-row';
      tr.append(el('td', String(f.firstBeat ?? '—')), el('td', String(f.total)), el('td', f.label), el('td', String(f.fee)));
      tbody.append(tr);
    }
    table.append(tbody);
    card.append(table);
  }
  return plan;
}

function describeStep(s) {
  if (!s) return '（方案已走完，可结算）';
  return s.k === 'turn' ? `真实打一拍 ${s.rule}` : `取走口上 #${s.id} 并立即交付`;
}

function renderTimeline(v) {
  const box = $('timeline');
  box.replaceChildren();
  v.snapshots.forEach((snap, i) => {
    const b = el('button', `${i === 0 ? '来料' : `#${i}`} ${snap.label.replace(/^第 \d+ 拍实转 /, '').replace(/ · 相位.*$/, '')}`);
    b.className = `ev-${snap.kind}${reviewIndex === i ? ' active' : ''}`;
    b.title = snap.label;
    b.onclick = () => { reviewIndex = i; render(); };
    box.append(b);
  });
}

function renderReview(v) {
  const canvas = $('review-grid');
  const cap = $('review-caption');
  const list = $('review-delivered');
  list.replaceChildren();
  if (reviewIndex < 0) {
    drawEntityBoard(canvas, v.board, {phase: v.nextPhase});
    cap.textContent = `当前实盘 · 公共拍 ${v.clock} · 下一相位 ${v.nextPhase}（点上方事件回看历史）`;
    fillDelivered(list, v.delivered);
    return;
  }
  const snap = v.snapshots[reviewIndex];
  drawEntityBoard(canvas, snap.board, {phase: snap.usedPhase ?? 0});
  cap.textContent = `${snap.label} · 该时点剩余 ${snap.board.filter(e => e !== null).length} 枚`;
  fillDelivered(list, snap.delivered);
}

function fillDelivered(list, delivered) {
  list.replaceChildren();
  if (!delivered.length) { list.append(el('li', '尚无实交')); list.firstChild.className = 'empty-li'; return; }
  for (const d of delivered) {
    const li = el('li');
    li.append(document.createTextNode(`#${d.id}`));
    const b = el('span', `首次交付拍 ${d.beat}`); b.className = 'beat';
    li.append(b);
    list.append(li);
  }
}

function render() {
  const v = view();
  const has = !!doc && !!v;
  $('level-save').disabled = !has;
  $('lim-apply').disabled = !has || v.settled;
  $('source-status').textContent = has
    ? `原号 ${v.session.lot} · Shift 首 D 已复演 · 原格 ${v.session.rows[0].grid.reduce((a, b) => a + b, 0)} 粒`
    : '尚未接入';
  $('lim-beats').value = doc?.limits.beats ?? DEFAULT_SHIP_LIMITS.beats;
  $('lim-fee').value = doc?.limits.fee ?? DEFAULT_SHIP_LIMITS.fee;
  $('lim-need').value = doc?.limits.need ?? DEFAULT_SHIP_LIMITS.need;
  $('pref').value = doc?.preference ?? 'early';
  $('pref').disabled = !has || v.settled;

  if (!has) {
    $('clock-status').textContent = '等待来料';
    $('grid-caption').textContent = '棋盘待接入。';
    drawEntityBoard($('ship-grid'), Array(64).fill(null), {phase: 0});
    $('outlet-status').textContent = '空';
    $('outlet-box').classList.remove('occupied');
    fillDelivered($('delivered-list'), []);
    $('verdict-box').hidden = true;
    $('do-d').disabled = true; $('do-t').disabled = true; $('take-btn').disabled = true;
    $('plan-step').disabled = true; $('plan-run').disabled = true; $('settle').disabled = true;
    $('package-save').disabled = true;
    $('timeline').replaceChildren();
    renderReview({board: Array(64).fill(null), nextPhase: 0, clock: 0, snapshots: [], delivered: []});
    renderPlanCard(null);
    return;
  }

  $('clock-status').textContent = `公共拍 ${v.clock}/${doc.limits.beats}（含来料首 D）· 下一实相 ${v.nextPhase} · T 费 ${v.fee}/${doc.limits.fee} · 实交 ${v.delivered.length}/${doc.limits.need}`;
  const remain = v.board.filter(e => e !== null).length;
  $('grid-caption').textContent = `${v.session.lot} · 盘内剩余带号实体 ${remain} 枚 · 出口 (0,0) 现持 ${v.outlet === null ? '空' : `#${v.outlet}`}`;
  drawEntityBoard($('ship-grid'), v.board, {phase: v.nextPhase});
  $('outlet-status').textContent = v.outlet === null ? '空（本拍后口上无粒）' : `#${v.outlet}`;
  $('outlet-box').classList.toggle('occupied', v.outlet !== null);
  $('take-btn').textContent = v.outlet === null ? '取走口上粒并立即交付' : `取走 #${v.outlet} 并立即交付`;
  fillDelivered($('delivered-list'), v.delivered);

  const atCap = v.clock >= doc.limits.beats;
  $('do-d').disabled = v.settled || atCap;
  $('do-t').disabled = v.settled || atCap || v.fee >= doc.limits.fee;
  $('take-btn').disabled = v.settled || v.outlet === null;
  $('settle').disabled = v.settled;
  $('package-save').disabled = !(v.settled && v.verdict?.win);

  const vb = $('verdict-box');
  if (v.settled && v.verdict) {
    vb.hidden = false;
    vb.className = `verdict-box ${v.verdict.win ? 'win' : 'lose'}`;
    vb.replaceChildren();
    vb.append(el('h3', v.verdict.win ? `✅ 真实达标赢局（${v.verdict.count}/${v.verdict.need} 枚）` : `❌ 未达标（实交 ${v.verdict.count} < 最低 ${v.verdict.need}）`));
    vb.append(el('div', `实际结算：总拍 ${v.verdict.beats}/${doc.limits.beats} · T 费 ${v.verdict.fee}/${doc.limits.fee} · 首次交付拍 ${v.verdict.firstBeat ?? '—'} · 实交原号 ${v.verdict.delivered.map(d => `#${d.id}`).join('、') || '无'}`));
    vb.append(el('div', v.verdict.win ? '现在可下载赢局送件包，到独立接台逐枚实际接收。' : '已保实际已交实物与现场；结案后不可再转、再取、改限或重复结算。'));
  } else {
    vb.hidden = true;
  }

  const plan = renderPlanCard(v);
  const noPlan = !plan || !plan.adopted;
  $('plan-step').disabled = v.settled || noPlan;
  $('plan-run').disabled = v.settled || noPlan;

  renderTimeline(v);
  renderReview(v);
}

function guard(fn) {
  return (...args) => {
    if (busy) return;
    try { fn(...args); render(); }
    catch (error) { msg(`原子拒绝：${error.message}`); render(); }
  };
}

$('source-open').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const next = createLevel(parsed, {preference: doc?.preference ?? 'early'});
    doc = next; reviewIndex = -1;
    msg(`普通首 D 原档 ${next.origin.session.lot} 已接入独立副本；原班文件未被修改。已按默认取舍生成合规续局，点「按方案实走下一步」开始真实动作。`, true);
    render();
  } catch (error) { msg(`接入被拒：${error.message} 当前有效关档现场保持不变。`); }
};

$('level-open').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const restored = restoreLevel(await file.text());
    doc = restored; reviewIndex = -1;
    const v = replayLevel(doc);
    msg(`关档冷恢复完成：${v.session.lot} · 实拍 ${v.clock} · 实费 ${v.fee} · 已交 ${v.delivered.length} 枚${v.settled ? ` · 已结算（${v.verdict.win ? '赢' : '未达标'}）` : ''}；全部事件已复演。`, true);
    render();
  } catch (error) { msg(`冷开被拒：${error.message} 当前有效关档现场保持不变。`); }
};

$('level-save').onclick = guard(() => {
  if (!doc) throw new Error('还没有接入关。');
  download(JSON.stringify(doc, null, 2) + '\n', 'application/json', shipFileName(doc));
  msg('本关关档已下载：含普通原源与全部真实转拍/取货/结算事件，可在独立 390px 页面冷开续局。', true);
});

$('lim-apply').onclick = guard(() => {
  const next = {beats: $('lim-beats').valueAsNumber, fee: $('lim-fee').valueAsNumber, need: $('lim-need').valueAsNumber};
  doc = actSetLimits(doc, next);
  msg(`关限已按当前真实前缀更新为 总拍 ${doc.limits.beats} / T费 ${doc.limits.fee} / 最低交 ${doc.limits.need}；实拍、实费、已交实物均保留。`, true);
});

$('do-d').onclick = guard(() => { doc = actTurn(doc, 'D'); const after = view(); const used = after.snapshots.at(-1).usedPhase; msg(`第 ${after.clock} 拍 D 已真实转拍（本拍相位 ${used}，下一实相 ${after.nextPhase}）；出口现为 ${after.outlet === null ? '空' : `#${after.outlet}`}。`); });
$('do-t').onclick = guard(() => { doc = actTurn(doc, 'T'); const after = view(); const used = after.snapshots.at(-1).usedPhase; msg(`第 ${after.clock} 拍 T 已真实转拍（本拍相位 ${used}），实费 ${after.fee}；出口现为 ${after.outlet === null ? '空' : `#${after.outlet}`}。`); });
$('take-btn').onclick = guard(() => { const id = view().outlet; doc = actTake(doc); msg(`已真正取走 #${id} 并立即交付（不另过钟、不翻相位、不付 T 费）；该粒已从后续盘面永久删除，下拍各块按剩余真粒数查原表。`, true); });

$('pref').onchange = guard(() => {
  doc = actSetPreference(doc, $('pref').value);
  const plan = planContinuation(doc);
  msg(`已切换为${doc.preference === 'max' ? '「总量优先」' : '「首件优先」'}取舍并从真实现场重排；采用方案下一步：${plan.adopted ? describeStep(plan.adopted.steps[0]) : '无合规续局'}。`, true);
});

function autoStep() {
  const plan = planContinuation(doc);
  if (!plan.adopted) throw new Error('当前没有合规续局方案。');
  const step = plan.adopted.steps[0];
  if (step.k === 'turn') doc = actTurn(doc, step.rule);
  else doc = actTake(doc, step.id);
  return step;
}
$('plan-step').onclick = guard(() => {
  const step = autoStep();
  msg(`自动取舍已实走下一步：${describeStep(step)}。` + (step.k === 'take' ? ' 已交实物入账。' : ''), true);
});
$('plan-run').onclick = guard(() => {
  let count = 0;
  for (let i = 0; i < 80; i++) {
    const plan = planContinuation(doc);
    if (!plan.adopted || plan.adopted.steps.length === 0) break;
    autoStep(); count++;
  }
  const v = view();
  msg(`方案已连续真实执行 ${count} 个微动作；当前公共拍 ${v.clock}/${doc.limits.beats}，已交 ${v.delivered.length} 枚。可继续手动取货或明确结算。`, true);
});

$('settle').onclick = guard(() => {
  if (!window.confirm('明确结算后本关将锁定：不可再转、再取、改限或重复结算。确定现在结算吗？')) return;
  doc = actSettle(doc);
  const v = view();
  msg(v.verdict.win ? `结算完成：真实达标，实交 ${v.verdict.count} 枚。可下载送件包。` : `结算完成：真实未达标，已保实际交付 ${v.verdict.count} 枚；不能凭候选签赢。`, v.verdict.win);
});

$('package-save').onclick = guard(() => {
  const pkg = buildPackage(doc);
  download(JSON.stringify(pkg, null, 2) + '\n', 'application/json', packageFileName(doc));
  msg(`赢局送件包已下载：同一普通原源 + 关限 + 真实动作 + 逐枚出货表 ${pkg.items.map(i => `#${i.id}@${i.beat}`).join(' ')}。请到独立接台另装首 D 原档后装入。`, true);
});

$('review-live').onclick = () => { reviewIndex = -1; render(); };

// 初始空盘
drawEntityBoard($('ship-grid'), Array(64).fill(null), {phase: 0});
drawEntityBoard($('review-grid'), Array(64).fill(null), {phase: 0});
render();
