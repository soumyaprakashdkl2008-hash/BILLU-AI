import { ChatGoogleGenerativeAI } from '@langchain/google-genai';

let model;
const getModel = () =>
  (model ??= new ChatGoogleGenerativeAI({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    apiKey: process.env.GEMINI_API_KEY, // backend env only, never sent to the client
    temperature: 0.3,
  }));

const asText = (r) => (typeof r.content === 'string' ? r.content : r.content.map((c) => c.text || '').join(''));

export async function llmText(prompt) {
  return asText(await getModel().invoke(prompt));
}

export async function llmJSON(prompt) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await llmText(attempt ? prompt + '\n\nIMPORTANT: return ONLY valid JSON, no prose, no code fences.' : prompt);
    try {
      const cleaned = text.replace(/```json|```/g, '');
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch (e) {
      last = e;
    }
  }
  throw new Error('LLM did not return valid JSON: ' + last.message);
}
