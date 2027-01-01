export async function bankrollRequest(path = '', data) {
  const request = data === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
  const response = await fetch('/api/bankroll' + path, { ...request, signal: AbortSignal.timeout(8000) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(Error(result.error ?? 'unavailable'), { status: response.status });
  return result;
}

export function requestKey() {
  // The training site can also be served over HTTP on its private tailnet.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return h.replace(/^(........)(....)(....)(....)/, '$1-$2-$3-$4-');
}

const labels = {
  already_open: '这个昵称已有训练账户。',
  already_sitting: '已有一桌正在训练，请先继续或结束该桌。',
  already_started: '这桌已经启动。请用保留存档的浏览器继续。',
  unsynced: '已完成的手牌还没有同步，请联网后重试。',
  insufficient: '账户净值不足。',
  size: '补码后筹码需在 50 至 150 大盲之间。',
  cannot_seal: '请先结束当前牌桌。净值低于 500 才能封存账户。',
  closed: '这桌或账户已结束，请返回账户页。',
  invalid: '请检查填写的内容。',
};
export const bankrollError = (err) => labels[err.message] ?? '暂时无法连接，请联网后重试。';
