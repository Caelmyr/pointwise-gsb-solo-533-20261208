// 独立实体接台 · 引擎（与发件页完全分离，只通过文件交换；事件溯源 + 逐枚实物确认）
import {restore as restoreOrigin} from './archive.mjs';
import {
  RECEIVER_FORMAT, admitSource, sourceEntityBoard, rotateEntities,
  validShipLimits, stableStringify, hashValue, sealDoc, verifySeal,
  verifyPackage,
} from './ship.mjs';

const stripSeal = doc => { const {seal, ...core} = doc; return core; };
const signHash = doc => hashValue({
  format: RECEIVER_FORMAT,
  packageSeal: doc.package?.seal ?? null,
  originKey: hashValue(stableStringify(doc.originSession ?? doc.origin)),
  cursor: doc.cursor,
  receipts: doc.receipts,
});

// 接台先另装一份普通首 D 原档；再装送件包时核同源原号与原格。
export function createReceiver(originDoc, pkg) {
  const origin = admitSource(originDoc); // 本台自己的源盘
  const {session: pkgSession} = verifyPackage(pkg);
  const localKey = stableStringify(origin.session);
  const pkgKey = stableStringify(pkgSession);
  if (localKey !== pkgKey) {
    throw new Error('送件包的普通原源与本台所装首 D 原档不同源（原号或原格不符）：原子拒收，本台盘/钟/托盘保持。');
  }
  const doc = {
    format: RECEIVER_FORMAT,
    kind: 'receiver',
    origin: originDoc,
    package: pkg,
    cursor: 0,            // 已处理的包内事件数（转拍事件执行、取件事件确认后各 +1）
    receipts: [],        // 现场逐枚确认进入托盘的实物 {id,beat,seq}
    status: 'pending',
    sign: null,
    seal: null,
  };
  return sealDoc(doc);
}

// 纯复演到 cursor：转拍真实转动本台源盘；取件门必须有对应收据且三重相符。
export function replayReceiver(doc) {
  if (!doc || doc.format !== RECEIVER_FORMAT || doc.kind !== 'receiver') {
    throw new Error('不是接台档。');
  }
  const origin = admitSource(doc.origin);
  const {session: pkgSession} = verifyPackage(doc.package);
  if (stableStringify(origin.session) !== stableStringify(pkgSession)) {
    throw new Error('接台档内原源与送件包不同源。');
  }
  const pkg = doc.package;
  if (!validShipLimits(pkg.limits)) throw new Error('送件包限界无效。');
  if (!Number.isInteger(doc.cursor) || doc.cursor < 0 || doc.cursor > pkg.events.length) {
    throw new Error('接台进度游标非法。');
  }
  const board = sourceEntityBoard(origin.session);
  let clock = origin.session.rows.length; // 公共钟从来料首 D 的 1 起
  let fee = origin.session.fee;
  const tray = [];
  let receiptIndex = 0;
  let gate = null; // 下一个待处理事件为取件时的门状态

  for (let i = 0; i < doc.cursor; i++) {
    const ev = pkg.events[i];
    if (ev.k === 'turn') {
      const usedPhase = clock % 2;
      board.splice(0, board.length, ...rotateEntities(board, usedPhase, ev.rule));
      clock += 1;
      fee += ev.rule === 'T' ? 1 : 0;
    } else if (ev.k === 'take') {
      const rec = doc.receipts[receiptIndex];
      if (!rec || rec.seq !== receiptIndex) throw new Error('接台收据顺序断裂。');
      if (rec.id !== ev.id) {
        throw new Error(`第 ${receiptIndex + 1} 项原取号 #${ev.id} 与托盘记录 #${rec.id} 不符：伪托盘/错序，拒收。`);
      }
      if (board[0] !== rec.id) {
        throw new Error(`重放到第 ${receiptIndex + 1} 个实际取件处：本台口上实为 #${board[0]}，与该项原取号 #${ev.id} 不符；不能信原交数。`);
      }
      if (rec.beat !== clock) throw new Error('收据交付拍与本台公共钟不符。');
      board[0] = null;
      tray.push({...rec});
      receiptIndex += 1;
    } else {
      throw new Error('送件包含未知事件。');
    }
  }

  const nextEvent = pkg.events[doc.cursor] ?? null;
  if (nextEvent?.k === 'take') {
    gate = {
      eventIndex: doc.cursor,
      expectedId: nextEvent.id,
      outlet: board[0],
      beat: clock,
      seq: tray.length,
    };
  }
  const allTakeCount = pkg.events.filter(e => e.k === 'take').length;
  const complete = doc.cursor === pkg.events.length && tray.length === pkg.items.length && receiptIndex === allTakeCount;
  const signed = doc.status === 'signed';
  if (signed) {
    if (!complete) throw new Error('接台标记已签但实物/事件未齐：伪签，拒绝冷开。');
    if (!doc.sign || doc.sign.hash !== signHash(doc)) throw new Error('签收哈希不符：伪签，拒绝。');
    pkg.items.forEach((item, i) => {
      if (tray[i]?.id !== item.id || tray[i]?.beat !== item.beat) {
        throw new Error('签收时逐枚原表不一致。');
      }
    });
  }
  if (doc.status !== 'pending' && doc.status !== 'signed') throw new Error('接台状态非法。');

  return {
    origin, session: origin.session, pkgSession, package: pkg, board, clock, fee, tray,
    cursor: doc.cursor, nextEvent, gate, complete, signed,
    totalItems: pkg.items.length, eventCount: pkg.events.length,
    items: pkg.items,
    progressLabel: `已收 ${tray.length}/${pkg.items.length} · 事件 ${doc.cursor}/${pkg.events.length}`,
  };
}

export function restoreReceiver(raw) {
  const doc = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!doc || doc.format !== RECEIVER_FORMAT || doc.kind !== 'receiver') {
    throw new Error('请打开本接台的接台档 JSON。');
  }
  verifySeal(doc); // 外层封印覆盖游标/收据/签收/原源/送件包
  replayReceiver(doc); // 全链重放，伪托盘/伪签/错原号在此被拒
  return doc;
}

// 推进一个转拍事件：只推进本地公共钟一次；取件门未确认前不能越过。
export function advanceTurn(doc) {
  const view = replayReceiver(doc);
  if (view.signed) throw new Error('已签收，不能再推进。');
  const ev = view.nextEvent;
  if (!ev) throw new Error('包内动作已全部处理。');
  if (ev.k !== 'turn') throw new Error('下一动作是现场取件确认，请先输入并确认本次送入的实体号。');
  return sealDoc({...doc, cursor: doc.cursor + 1});
}

// 现场输入/确认本次送入的实体号：三重相符才真实移出本台盘面进入托盘。
export function confirmReceive(doc, enteredId) {
  const view = replayReceiver(doc);
  if (view.signed) throw new Error('已签收，重复动作不改到账。');
  const ev = view.nextEvent;
  if (!ev || ev.k !== 'take') throw new Error('当前不是取件确认点。');
  const id = typeof enteredId === 'string' ? Number(enteredId.trim()) : enteredId;
  if (!Number.isInteger(id) || id < 1 || id > 64) {
    throw new Error('请输入有效的实体号（1–64 的整数）；非法输入原子拒绝。');
  }
  if (doc.receipts.some(r => r.id === id)) {
    throw new Error(`#${id} 此前已收，不得重复入账：原子拒绝。`);
  }
  if (view.board[0] !== id) {
    throw new Error(`本台此刻出口 (0,0) 实有 #${view.board[0]}，口上没有 #${id}：原子拒收，本地盘/钟/托盘保持。`);
  }
  if (id !== ev.id) {
    throw new Error(`本次原取项应为 #${ev.id}，现场送入 #${id} 与原取号不符：原子拒收，本地盘/钟/托盘保持。`);
  }
  const receipt = {id, beat: view.clock, seq: doc.receipts.length};
  return sealDoc({
    ...doc,
    cursor: doc.cursor + 1,
    receipts: [...doc.receipts, receipt],
  });
}

// 全部依原序入托盘且逐枚原表一致后，才允许显式签收。
export function signReceiver(doc) {
  const view = replayReceiver(doc);
  if (view.signed) throw new Error('本台已签收，不能重复签收。');
  if (!view.complete) {
    throw new Error(`缺步/缺实物（${view.progressLabel}），仍为待验，不能签收。`);
  }
  const signed = {...doc, status: 'signed', sign: null};
  signed.sign = {hash: signHash(signed)};
  return sealDoc(signed);
}

export function receiverFileName(doc) {
  return `${doc?.origin?.session?.lot ?? 'SB-RECV'}-receive.json`;
}
