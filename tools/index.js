import { memoryTools } from './memory.js';
import { notesTools } from './notes.js';
import { timeTools } from './time.js';
import { mathTools } from './math.js';
import { unitTools } from './units.js';
import { textTools } from './text.js';
import { fileTools } from './files.js';
import { dataTools } from './data.js';
import { studyTools } from './study.js';
import { productivityTools } from './productivity.js';
import { financeTools } from './finance.js';
import { devTools } from './dev.js';
import { webTools } from './web.js';
import { draftingTools } from './drafting.js';
import { wellnessTools } from './wellness.js';
import { knowledgeTools } from './knowledge.js';
import { systemTools } from './system.js';

/** Grouped map of all 17 specialist tool categories (200 tools total). */
export const toolGroups = {
  'Memory & Profile': memoryTools,
  'Notes & To-Do': notesTools,
  'Time & Reminders': timeTools,
  Math: mathTools,
  'Unit Conversion': unitTools,
  'Text Utilities': textTools,
  'Files (Workspace)': fileTools,
  'Data & CSV/JSON': dataTools,
  'Study & Learning': studyTools,
  'Productivity & Planning': productivityTools,
  Finance: financeTools,
  'Developer Utilities': devTools,
  'Web & Research': webTools,
  Drafting: draftingTools,
  Wellness: wellnessTools,
  'Knowledge Base': knowledgeTools,
  'System Info': systemTools,
};

/** Flat array of all 200 FunctionTool instances. */
export const allTools = Object.values(toolGroups).flat();

/** Registry listing name, group, and one-sentence description for every tool. */
export const toolRegistry = Object.entries(toolGroups).flatMap(([group, list]) =>
  list.map((tool) => ({
    name: tool.name,
    group: tool.group || group,
    description: tool.description,
  }))
);

export const EXPECTED_TOOL_COUNT = 200;
