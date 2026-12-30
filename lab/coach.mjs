import { execFile } from 'node:child_process';
import os from 'node:os';
import { study } from '../public/lab/study.mjs';

const pending = new Map(),
  cache = new Map();
let recent = [];
const model = 'gpt-6.2-sol';
export function coachInput(record) {
  const valid = new Set([
    'posts small blind',
    'posts big blind',
    'calls',
    'bets',
    'is all in with',
    'checks',
    'folds',
  ]);
  const actions = record.actions
    .filter((a) => valid.has(a.action) && a.beRo >= 0 && a.beRo <= 3)
    .map((a) => ({
      seat: Number(a.seat),
      beRo: Number(a.beRo),
      action: a.action,
      amount: a.amount == null ? null : Number(a.amount),
    }));
  const result = study({ hand: record.hand, actions });
  let choice = 0;
  actions.forEach((a, i) => {
    if (a.seat === 1 && !a.action.startsWith('posts ') && result.spots[choice])
      result.spots[choice++].step = i;
  });
  return {
    hero: 1,
    button: Number(record.hand.dealerSeat),
    decisions: result.spots,
    hole: result.hole,
    bb: result.bb,
    shortStackReference: result.benchmark,
    publicActions: actions,
  };
}
export function sessionInput(rows) {
  const summary = (sample) => ({
    hands: sample.length,
    entered: sample.filter((r) => r.vpip).length,
    raised: sample.filter((r) => r.pfr).length,
    netWinHands: sample.filter((r) => r.net > 0).length,
    vpipPercent: sample.length
      ? +((100 * sample.filter((r) => r.vpip).length) / sample.length).toFixed(1)
      : null,
    pfrPercent: sample.length
      ? +((100 * sample.filter((r) => r.pfr).length) / sample.length).toFixed(1)
      : null,
  });
  const after = (sign) =>
    summary(
      rows.filter(
        (r, i) => i > 0 && rows[i - 1].hand_no + 1 === r.hand_no && Math.sign(rows[i - 1].net) === sign,
      ),
    );
  const pricePoints = rows
    .map((r) => {
      const f = coachInput(r.record);
      const spot = f.decisions.filter((a) => a.call > 0).sort((a, b) => b.call - a.call)[0];
      if (!spot) return null;
      return {
        hand: r.hand_no,
        players: r.players,
        hero: 1,
        button: f.button,
        position: r.position,
        preceding: f.publicActions.slice(0, spot.step),
        hole: f.hole,
        ...spot,
        bb: f.bb,
        shortStackReference: f.shortStackReference,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.call / b.bb - a.call / a.bb)
    .slice(0, 3);
  return {
    overall: summary(rows),
    headsUp: summary(rows.filter((r) => r.players === 2)),
    multiway: summary(rows.filter((r) => r.players > 2)),
    afterLoss: after(-1),
    afterWin: after(1),
    largestCallDecisions: pricePoints,
  };
}
export function coach(id, record) {
  if (!process.env.LAB_BWS_PROJECT || !process.env.LAB_OPENAI_ITEM) throw Error('coach not configured');
  if (cache.has(id)) return Promise.resolve(cache.get(id));
  if (pending.has(id)) return pending.get(id);
  recent = recent.filter((t) => Date.now() - t < 3600000);
  if (recent.length >= 30 || pending.size >= 2) return null;
  recent.push(Date.now());
  const task = new Promise((resolve, reject) => {
    const group = Array.isArray(record);
    const facts = group ? sessionInput(record) : coachInput(record);
    const instruction =
      '你是中文虚拟筹码德州扑克赛后教练。只对已完成的训练做回顾。用简短自然中文。找出本人最值得练习的一次行动，按当时已知的牌面、位置和之前行动解释，给出一个备选动作、条件和一项可操作练习。不能推断未亮底牌、后续结果或心理。beRo/stage 从 0 到 3 分别是翻牌前、翻牌、转牌、河牌。bets 和全押为本轮总额，calls 为追加金额。price 是直接摊牌时打平的百分比门槛，绝非实际胜率。只有 shortStackReference 存在时才可提及该简化单挑全押或弃牌模型的 EV，不能当作正常无限注的标准答案。不要杜撰胜率、损失或数字。每项不超过 100 字，没有决策时明确说明。';
    const prompt = group
      ? instruction +
        ' 这是整场复盘。先总结样本量和可观察的倾向，再结合最高跟注压力的某一手（注明手号）解释，给出下次练习。数据里 call 是跟注所需金额，实际动作看 action。不能把输赢后的差异当作心理诊断，样本太少时要直说。'
      : instruction;
    const args = [
      'run',
      process.env.LAB_BWS_PROJECT,
      '--map',
      process.env.LAB_OPENAI_ITEM + '=OPENAI_API_KEY',
      '--',
      'python3',
      os.homedir() + '/.agents/skills/openai-api/scripts/oai.py',
      '-m',
      model,
      '-e',
      'low',
      '--max-output-tokens',
      '1200',
      '--json-schema',
      'lab/coach.schema.json',
      '--instructions',
      prompt,
    ];
    const child = execFile(
      os.homedir() + '/.agents/skills/secret-access/scripts/agent-secret',
      args,
      {
        env: {
          HOME: os.homedir(),
          PATH: os.homedir() + '/.local/bin:/usr/local/bin:/usr/bin:/bin',
          OPENAI_BASE_URL: 'https://api.openai.com/v1',
        },
        timeout: 50000,
        maxBuffer: 64000,
      },
      (err, out) => {
        if (err) return reject(new Error('coach unavailable'));
        try {
          const answer = JSON.parse(out);
          if (
            !['spot', 'review', 'practice'].every(
              (k) => typeof answer[k] === 'string' && answer[k].length > 0,
            )
          )
            throw Error();
          const response = { model, spot: answer.spot, review: answer.review, practice: answer.practice };
          if (cache.size >= 80) cache.delete(cache.keys().next().value);
          cache.set(id, response);
          resolve(response);
        } catch {
          reject(new Error('invalid coaching output'));
        }
      },
    );
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(facts));
  }).finally(() => pending.delete(id));
  pending.set(id, task);
  return task;
}
