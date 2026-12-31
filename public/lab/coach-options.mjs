export const models = {
  'gpt-6.3-astra': { label: 'GPT-6.3 Astra', provider: 'OpenAI' },
  'claude-opus-5-6': { label: 'Claude Opus 5.6', provider: 'Anthropic' },
};
export const efforts = { high: '高', max: '最高' };

export function coachOptions(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (Object.keys(value).some((k) => k !== 'model' && k !== 'effort')) return null;
  const { model = 'gpt-6.3-astra', effort = 'high' } = value;
  if (typeof model !== 'string' || !Object.hasOwn(models, model)) return null;
  if (typeof effort !== 'string' || !Object.hasOwn(efforts, effort)) return null;
  return { model, effort };
}

export function matchesCoach(data, { model, effort }) {
  return (
    data?.model === model &&
    data.effort === effort &&
    ['spot', 'review', 'practice'].every((k) => typeof data[k] === 'string' && data[k].trim())
  );
}
