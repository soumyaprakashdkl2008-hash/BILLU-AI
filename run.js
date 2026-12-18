import 'dotenv/config';
import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  InMemoryRunner,
  isFinalResponse,
  loadDotenvForAgent,
  stringifyContent,
} from '@google/adk';
import { rootAgent } from './agent.js';

loadDotenvForAgent(fileURLToPath(import.meta.url));

const USER_ID = 'local-user';
const SESSION_ID = `session-${Date.now()}`;

async function runTurn(runner, text) {
  for await (const event of runner.runAsync({
    userId: USER_ID,
    sessionId: SESSION_ID,
    newMessage: { role: 'user', parts: [{ text }] },
  })) {
    if (event.errorMessage || event.errorCode) {
      console.error(
        `Error (${event.errorCode ?? 'unknown'}): ${event.errorMessage ?? 'Request failed'}`
      );
      continue;
    }
    if (isFinalResponse(event)) {
      const reply = stringifyContent(event).trim();
      if (reply) {
        console.log(`\nBILLU AI 🐱: ${reply}\n`);
      }
    }
  }
}

async function main() {
  const runner = new InMemoryRunner({
    agent: rootAgent,
    appName: 'mentor-agent',
  });

  await runner.sessionService.createSession({
    appName: runner.appName,
    userId: USER_ID,
    sessionId: SESSION_ID,
  });

  const cliPrompt = process.argv.slice(2).join(' ').trim();
  if (cliPrompt) {
    try {
      await runTurn(runner, cliPrompt);
    } finally {
      await runner.close();
    }
    return;
  }

  const rl = readline.createInterface({ input, output });
  console.log('BILLU AI 🐱 ready. Type "exit" to quit.\n');
  try {
    while (true) {
      const line = (await rl.question('You: ')).trim();
      if (!line) continue;
      if (line.toLowerCase() === 'exit' || line.toLowerCase() === 'quit') break;
      await runTurn(runner, line);
    }
  } finally {
    rl.close();
    await runner.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
