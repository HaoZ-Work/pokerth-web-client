// Launched by agent-secret with just the selected provider's credential.
import { json } from 'node:stream/consumers';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { coachOptions, matchesCoach, models } from '../public/lab/coach-options.mjs';

const schema = JSON.parse(readFileSync(new URL('./coach.schema.json', import.meta.url), 'utf8'));

export function buildRequest(options, prompt, facts) {
  const { model, effort } = coachOptions(options);
  const input = JSON.stringify(facts);
  const limit = effort === 'max' ? 16384 : 8192;
  if (models[model].provider === 'OpenAI') {
    return {
      url: 'https://api.openai.com/v1/responses',
      body: {
        model,
        instructions: prompt,
        input,
        store: false,
        reasoning: { effort },
        max_output_tokens: limit,
        text: { format: { type: 'json_schema', name: 'review', schema, strict: true } },
      },
    };
  }
  return {
    url: 'https://api.anthropic.com/v1/messages',
    body: {
      model,
      system: prompt,
      messages: [{ role: 'user', content: input }],
      max_tokens: limit,
      output_config: { effort, format: { type: 'json_schema', schema } },
    },
  };
}

export function readResult(options, result) {
  const { model, effort } = options;
  // OpenAI may resolve a public model ID to its dated snapshot.
  const openai = models[model].provider === 'OpenAI';
  if (
    result.model !== model &&
    !(
      openai &&
      new RegExp('^' + model.replaceAll('.', '\\.') + '-[0-9]{4}-[0-9]{2}-[0-9]{2}$').test(result.model)
    )
  )
    throw Error('unexpected model');
  let text;
  if (openai) {
    if (result.status !== 'completed' || (result.reasoning?.effort && result.reasoning.effort !== effort))
      throw Error('incomplete response');
    text = result.output.flatMap((item) => item.content || []).filter((c) => c.type === 'output_text');
  } else {
    if (result.stop_reason !== 'end_turn') throw Error('incomplete response');
    text = result.content.filter((c) => c.type === 'text');
  }
  const { spot, review, practice } = JSON.parse(text.map((c) => c.text).join(''));
  const answer = { model, effort, spot, review, practice };
  if (!matchesCoach(answer, options)) throw Error('invalid review');
  return answer;
}

async function run() {
  const { options, prompt, facts } = await json(process.stdin);
  const { url, body } = buildRequest(options, prompt, facts);
  const headers =
    models[body.model].provider === 'OpenAI'
      ? { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY }
      : { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' };
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(170000),
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error('provider unavailable');
  const answer = readResult(options, await response.json());
  process.stdout.write(JSON.stringify(answer));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run().catch(() => {
    process.exitCode = 1;
  });
