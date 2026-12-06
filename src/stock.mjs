export const size = 8;
export const area = size * size;
export const seed = Object.freeze([
  '00011110', '00110000', '01000000', '11011101',
  '01011001', '00010000', '01010001', '00000000',
].join('').split('').map(Number));
export const modes = Object.freeze({even: [0, 1], odd: [1, 1], crew: [0, 5]});
export const turns = Object.freeze({D: [0, 1, 2, -1, 0], T: [0, -1, 0, 1, 0]});
export const docks = Object.freeze({
  Aligned: {serial:'SB-A18', phases:[0,1,0,1,0]},
  Skew: {serial:'SB-S83', phases:[0,1,0,1,1]},
  Covered: {serial:'SB-C54', phases:[0,1,0,1,null]},
});
export const legalLimits = ({fee, neighbors}) => Number.isInteger(fee) && fee >= 0 && fee <= 4
  && Number.isInteger(neighbors) && neighbors >= 0 && neighbors <= 42;
export const defaults = Object.freeze({fee:4, neighbors:42});
