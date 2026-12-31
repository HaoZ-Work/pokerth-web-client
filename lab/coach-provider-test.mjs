import assert from 'node:assert/strict';
import { buildRequest, readResult } from './coach-provider.mjs';
import { coachOptions, matchesCoach } from '../public/lab/coach-options.mjs';

const astra = 'gpt-6.3-astra',
  opus = 'claude-opus-5-6';
assert.deepEqual(coachOptions({}), { model: astra, effort: 'high' });
for (const value of [
  false,
  null,
  [],
  'high',
  { model: 'gpt-6.2-sol' },
  { model: '__proto__' },
  { effort: 'low' },
  { effort: ['high'] },
  { effort: 'constructor' },
  { prompt: 'override' },
])
  assert.equal(coachOptions(value), null);

const facts = { hero: 1, bb: 100 };
const sample = { spot: 'a', review: 'b', practice: 'c' };
const text = JSON.stringify(sample);
for (const model of [astra, opus]) {
  for (const effort of ['high', 'max']) {
    const options = { model, effort };
    const { url, body } = buildRequest(options, 'Review', facts);
    assert.equal(body.model, model);
    const openai = model === astra;
    if (openai) {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(body.store, false);
      assert.equal(body.reasoning.effort, effort);
      assert.equal(body.text.format.strict, true);
      assert.deepEqual(JSON.parse(body.input), facts);
    } else {
      assert.equal(url, 'https://api.anthropic.com/v1/messages');
      assert.equal(body.output_config.effort, effort);
      assert.equal(body.output_config.format.type, 'json_schema');
      assert.deepEqual(JSON.parse(body.messages[0].content), facts);
    }
    const result = openai
      ? {
          model: model + '-2026-12-01',
          status: 'completed',
          reasoning: { effort },
          output: [{ type: 'reasoning' }, { content: [{ type: 'output_text', text }] }],
        }
      : { model, stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text }] };
    const answer = readResult(options, result);
    assert.deepEqual(answer, { ...options, ...sample });
    assert(!matchesCoach(answer, { model, effort: effort === 'max' ? 'high' : 'max' }));
    assert(!matchesCoach(answer, { model: openai ? opus : astra, effort }));
    assert.throws(() => readResult(options, { ...result, model: 'unexpected' }));
    assert.throws(() => readResult(options, { ...result, status: 'incomplete', stop_reason: 'max_tokens' }));
    assert.throws(() => readResult(options, { ...result, output: [], content: [] }));
  }
}
console.log('PASS: both providers, high/max request formats, validation and result isolation');
