// 带号实体棋盘绘制（ship.html 与 receive.html 共用；仅用 Canvas 2D 浏览器 API）
import {size} from './stock.mjs';
import {partition} from './blocks.mjs';

export function drawEntityBoard(canvas, board, options = {}) {
  const c = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const phase = options.phase === 0 || options.phase === 1 ? options.phase : 0;
  const showAxis = options.axis !== false;
  const pad = showAxis ? 22 : 6;
  const step = Math.floor(Math.min(w - pad * 2, h - pad * 2) / size);
  const ox = Math.floor((w - step * size) / 2);
  const oy = Math.floor((h - step * size) / 2);
  c.clearRect(0, 0, w, h);
  c.fillStyle = '#121c24';
  c.fillRect(0, 0, w, h);

  const blocks = partition(phase);
  const blockOf = new Map();
  blocks.forEach((ids, bi) => ids.forEach(i => blockOf.set(i, bi)));

  // 坐标（x 向右、y 向下，均从 0 始）
  if (showAxis) {
    c.fillStyle = '#8fa3a0';
    c.font = `600 ${Math.max(10, Math.floor(step * 0.26))}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < size; i++) {
      c.fillText(String(i), ox + i * step + step / 2, oy - pad / 2);
      c.fillText(String(i), ox - pad / 2, oy + i * step + step / 2);
    }
  }

  for (let i = 0; i < size * size; i++) {
    const x = ox + (i % size) * step;
    const y = oy + Math.floor(i / size) * step;
    const bi = blockOf.get(i) ?? -1;
    const shade = (Math.floor(bi / 4) + bi % 4) % 2 === 0;
    c.fillStyle = shade ? '#243b44' : '#2c4650';
    c.fillRect(x + 1, y + 1, step - 2, step - 2);
    // 分块描边
    c.strokeStyle = 'rgba(214,163,91,0.28)';
    c.lineWidth = 1;
    c.strokeRect(x + 1.5, y + 1.5, step - 3, step - 3);
  }

  // 唯一出口 (0,0) 高亮
  const ox0 = ox, oy0 = oy;
  c.save();
  c.strokeStyle = '#e0a44a';
  c.lineWidth = Math.max(2.5, step * 0.07);
  c.setLineDash([step * 0.18, step * 0.12]);
  c.strokeRect(ox0 + 2, oy0 + 2, step - 4, step - 4);
  c.restore();
  c.fillStyle = '#e0a44a';
  c.font = `700 ${Math.max(9, Math.floor(step * 0.2))}px system-ui, sans-serif`;
  c.textAlign = 'left';
  c.textBaseline = 'top';
  c.fillText('口', ox0 + 3, oy0 + 2);

  // 带固定实体号的剩余粒
  for (let i = 0; i < size * size; i++) {
    const id = board?.[i];
    if (id === null || id === undefined) continue;
    const cx = ox + (i % size) * step + step / 2;
    const cy = oy + Math.floor(i / size) * step + step / 2 + (i === 0 ? step * 0.05 : 0);
    const r = step * 0.36;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = '#f1c576';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = '#7a5420';
    c.stroke();
    c.fillStyle = '#1a2a31';
    c.font = `800 ${Math.floor(step * 0.42)}px ui-monospace, "SF Mono", Menlo, monospace`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(id), cx, cy + 1);
  }
  return {step, ox, oy};
}
