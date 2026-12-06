import {area, size, turns} from './stock.mjs';

export const valid = grid => Array.isArray(grid) && grid.length === area && grid.every(v => v === 0 || v === 1);
export const count = grid => grid.reduce((n, bit) => n + bit, 0);
const cell = (x,y) => (y % size) * size + (x % size);

export function partition(phase) {
  if (phase !== 0 && phase !== 1) throw new Error('真实格栅相位须为 0 或 1。');
  const spans = [];
  for (let y=phase; y<size; y+=2) for (let x=phase; x<size; x+=2) {
    spans.push([cell(x,y), cell(x+1,y), cell(x+1,y+1), cell(x,y+1)]);
  }
  return spans;
}

export function conduct(grid, phase, relay, inverse = false) {
  if (!valid(grid) || !Object.hasOwn(turns,relay)) throw new Error('原真格或转表无效。');
  const result = Array(area).fill(0);
  for (const indices of partition(phase)) {
    const local = indices.map(i => grid[i]);
    const rotation = turns[relay][count(local)] * (inverse ? -1 : 1);
    for (let i=0;i<4;i++) result[indices[(i+rotation+4)%4]] = local[i];
  }
  return result;
}

export function neighbors(grid) {
  let pairs = 0;
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    if (grid[cell(x,y)]) pairs += grid[cell(x+1,y)] + grid[cell(x,y+1)];
  }
  return pairs;
}

export const difference = (a,b) => a.flatMap((value,i)=>value===b[i] ? [] : [i]);
