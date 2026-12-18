import { Command } from '@langchain/langgraph';
import { graph } from './graph.js';

/** Streams {event, data} objects. Pass `resume` to continue a paused run. */
export async function* runAgent({ userId, goal, runId, resume }) {
  const config = { configurable: { thread_id: runId }, streamMode: 'updates' };
  const input = resume !== undefined
    ? new Command({ resume })
    : { userId, goal, plan: [], idx: 0, replans: 0, asks: 0, failures: [], needReplan: false };

  for await (const chunk of await graph.stream(input, config)) {
    if (chunk.__interrupt__) {
      yield { event: 'interrupt', data: chunk.__interrupt__[0].value };
      continue;
    }
    for (const update of Object.values(chunk)) {
      for (const t of update?.trace ?? []) yield { event: 'trace', data: t };
      if (update?.final) yield { event: 'final', data: { text: update.final } };
    }
  }
}
