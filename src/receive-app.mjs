import {
  createReceiver, restoreReceiver, replayReceiver,
  advanceTurn, confirmReceive, signReceiver, receiverFileName,
} from './intake.mjs';
import {admitSource, verifyPackage} from './ship.mjs';
import {drawEntityBoard} from './entity-canvas.mjs';

const $ = id => document.getElementById(id);
const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
// 仅用于插值全部为引擎产出的整数/固定文案的受信模板。
const html = (tag, markup) => { const n = document.createElement(tag); n.innerHTML = markup; return n; };
const msg = (text, ok = false) => { const m = $('recv-msg'); m.textContent = text; m.className = `recv-msg${ok ? ' ok' : ''}`; };

function download(payload, type, name) {
  const url = URL.createObjectURL(payload instanceof Blob ? payload : new Blob([payload], {type}));
  const a = el('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

let sourceRaw = null; // 本台另装的普通首 D 原档（解析对象）
let rdoc = null;      // 接台档（事件溯源）

function renderGate(v) {
  const gate = $('gate-panel');
  gate.replaceChildren();
  const h = el('h3', '接收门');
  gate.append(h);
  if (!rdoc) {
    gate.append(el('p', '装好源档与送件包后，先逐项推进真实转拍；到取件点须现场输入本次送入的实体号。'));
    return;
  }
  if (v.signed) {
    gate.classList.remove('take-gate');
    gate.append(el('p', `本台已签收，签收哈希 ${rdoc.sign.hash}。重复动作与重装同件都不会抹进度或重复入账。`));
    return;
  }
  const ev = v.nextEvent;
  if (!ev) {
    gate.classList.remove('take-gate');
    gate.append(el('p', `包内全部 ${v.eventCount} 个动作已处理，托盘 ${v.tray.length}/${v.totalItems}；请核对逐枚原表后点「签收」。`));
    return;
  }
  if (ev.k === 'turn') {
    gate.classList.remove('take-gate');
    gate.append(el('p', `下一动作是真实转拍：第 ${v.clock + 1} 拍 ${ev.rule}（本拍相位 ${v.clock % 2}）。转拍只推进本地公共钟一次，取货不另过钟。`));
    const row = el('div', 'recv-input-row');
    const btn = el('button', `推进：实打 ${ev.rule}（第 ${v.clock + 1} 拍）`);
    btn.className = 'primary'; btn.id = 'advance-btn';
    btn.onclick = () => action(() => { rdoc = advanceTurn(rdoc); return `本地第 ${replayReceiver(rdoc).clock} 拍 ${ev.rule} 已真实转动。`; }, true);
    row.append(btn);
    gate.append(row);
    return;
  }
  // 取件确认门
  gate.classList.add('take-gate');
  const item = v.items[v.gate.seq];
  gate.append(html('p', `本次出货原表第 ${item.seq + 1} 项：原取号 <b>#${ev.id}</b>（原交付拍 ${item.beat}）。本台此刻出口 (0,0) 实持 <b>${v.gate.outlet === null ? '空' : `#${v.gate.outlet}`}</b>。请现场输入/确认本次真正送入的实体号：`));
  const row = el('div', 'recv-input-row');
  const input = el('input');
  input.type = 'number'; input.min = '1'; input.max = '64'; input.step = '1'; input.placeholder = '实体号';
  input.id = 'recv-id';
  const btn = el('button', '确认送入该号');
  btn.className = 'primary'; btn.id = 'confirm-btn';
  const submit = () => action(() => {
    const entered = input.value;
    rdoc = confirmReceive(rdoc, entered);
    const nv = replayReceiver(rdoc);
    return `#${entered} 经三重相符，已真实移出本台盘面进入接收托盘（本地第 ${nv.tray.at(-1).beat} 拍）。`, true;
  });
  btn.onclick = submit;
  input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  row.append(input, btn);
  gate.append(row);
}

function renderManifest(v) {
  const body = $('manifest-body');
  body.replaceChildren();
  if (!rdoc) {
    const tr = el('tr'); const td = el('td', '尚未装入送件包'); td.colSpan = 4; tr.append(td); body.append(tr);
    return;
  }
  v.items.forEach((item, i) => {
    const tr = el('tr');
    const rec = v.tray[i];
    const isCurrent = v.gate?.seq === i && v.nextEvent?.k === 'take';
    if (rec) tr.className = 'done';
    else if (isCurrent) tr.className = 'current';
    tr.append(
      el('td', String(i + 1)),
      el('td', `#${item.id}`),
      el('td', String(item.beat)),
      el('td', rec ? `已收 #${rec.id}@${rec.beat}` : isCurrent ? '待现场确认' : '待步'),
    );
    body.append(tr);
  });
}

function renderTray(v) {
  const box = $('tray-list');
  box.replaceChildren();
  if (!v || !v.tray.length) { const li = el('li', '托盘为空'); li.className = 'empty-li'; box.append(li); return; }
  for (const r of v.tray) {
    const li = el('li');
    li.append(document.createTextNode(`#${r.id}`));
    const b = el('span', `第 ${r.beat} 拍入托`); b.className = 'beat';
    li.append(b); box.append(li);
  }
}

function render() {
  const canvas = $('recv-grid');
  if (!rdoc) {
    drawEntityBoard(canvas, Array(64).fill(null), {phase: 0});
    $('recv-clock').textContent = sourceRaw ? '源档已装，待装送件包' : '等待装台';
    $('recv-source-status').textContent = sourceRaw ? `源盘 ${sourceRaw.session?.lot ?? '?'} 已装（已复演首 D）` : '源盘未装';
    $('recv-caption').textContent = '本台盘面将从所装首 D 原档独立复演。';
    $('recv-save').disabled = true;
    $('sign-btn').disabled = true;
    $('sign-badge').hidden = true;
    renderGate(null); renderManifest(null); renderTray(null);
    return;
  }
  const v = replayReceiver(rdoc);
  drawEntityBoard(canvas, v.board, {phase: v.nextEvent?.k === 'take' ? v.clock % 2 : v.clock % 2});
  $('recv-source-status').textContent = `同源 ${v.session.lot} · 原格已核 · 公共钟 ${v.clock}`;
  $('recv-clock').textContent = `${v.progressLabel} · 本地公共拍 ${v.clock}`;
  $('recv-caption').textContent = `本台自有源盘实演 · 盘内剩余 ${v.board.filter(e => e !== null).length} 枚 · 出口 (0,0) 持 ${v.board[0] === null ? '空' : `#${v.board[0]}`}`;
  $('recv-save').disabled = false;
  $('sign-btn').disabled = v.signed || !v.complete;
  $('sign-badge').hidden = !v.signed;
  renderGate(v); renderManifest(v); renderTray(v);
}

function action(fn, ok) {
  try {
    const result = fn();
    if (typeof result === 'string') msg(result, ok !== false);
    else if (Array.isArray(result)) msg(result[0], result[1]);
    render();
  } catch (error) {
    msg(`原子拒收：${error.message} 本地盘/钟/托盘保持。`);
    render();
  }
}

$('recv-source').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const origin = admitSource(parsed); // 本台自己的源盘必须是真首 D 原档
    sourceRaw = parsed;
    msg(`普通首 D 原档 ${origin.session.lot} 已装入本台源盘（首 D 真格已复演）。再装入送件包时核同源原号与原格。`, true);
    render();
  } catch (error) { msg(`源档装入被拒：${error.message} 当前接台现场保持。`); }
};

$('recv-package').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const pkg = JSON.parse(await file.text());
    verifyPackage(pkg);
    // 冷开的接台档已带同源源档；否则要求先装源档。
    const originForCheck = sourceRaw ?? rdoc?.origin;
    if (!originForCheck) throw new Error('请先在本台另装一份普通首 D 原档，再装送件包。');
    if (rdoc && rdoc.package?.seal === pkg.seal) {
      msg('同一送件包已在本台装过：既有进度与托盘保留，不抹进度、不重复入账。', true);
      render(); return;
    }
    rdoc = createReceiver(originForCheck, pkg);
    sourceRaw = originForCheck;
    msg('送件包已装入并通过封印/原表校验，仅算待验。请逐项推进转拍，并在每个取件门现场确认实体号。', true);
    render();
  } catch (error) { msg(`送件包装入被拒：${error.message} 当前接台盘/钟/托盘保持。`); render(); }
};

$('recv-archive').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const restored = restoreReceiver(await file.text());
    rdoc = restored; sourceRaw = restored.origin;
    const v = replayReceiver(rdoc);
    msg(`接台档冷恢复：${v.progressLabel}${v.signed ? ' · 已签收' : ' · 待续'}；伪托盘/伪签/错原号复演均已核。`, true);
    render();
  } catch (error) { msg(`接台档冷开被拒：${error.message} 当前有效接台保持不变。`); }
};

$('recv-save').onclick = () => {
  if (!rdoc) return;
  download(JSON.stringify(rdoc, null, 2) + '\n', 'application/json', receiverFileName(rdoc));
  msg('接台档已下载（含源档、送件包、游标、逐枚收据与签收状态），可在独立 390px 页面冷开继续。', true);
};

$('sign-btn').onclick = () => action(() => {
  rdoc = signReceiver(rdoc);
  const v = replayReceiver(rdoc);
  return [`签收完成：${v.tray.length} 枚实物全部依原序入托盘且逐枚原表一致，签收哈希 ${rdoc.sign.hash}。重复动作不改到账。`, true];
});

drawEntityBoard($('recv-grid'), Array(64).fill(null), {phase: 0});
render();
