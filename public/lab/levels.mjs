// Opponent levels. `expert` can no longer be chosen, but old hands still show it.
export const levels = {
  pro: {
    name: '主力训练',
    desc: '默认用这一档。打到河牌只剩两人时，由求解器计算下注、诈唬和跟注的比例，其余按规则打。',
  },
  master: {
    name: '规则版',
    desc: '主力训练的上一版，全程按规则打，没有求解器，水平较低。暂时不用来训练。',
  },
  expert: {
    name: '旧版',
  },
};
