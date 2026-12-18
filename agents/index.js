import { memorySpecialist } from './memory.js';
import { notesSpecialist } from './notes.js';
import { timeSpecialist } from './time.js';
import { mathSpecialist } from './math.js';
import { unitsSpecialist } from './units.js';
import { textSpecialist } from './text.js';
import { filesSpecialist } from './files.js';
import { dataSpecialist } from './data.js';
import { studySpecialist } from './study.js';
import { productivitySpecialist } from './productivity.js';
import { financeSpecialist } from './finance.js';
import { devSpecialist } from './dev.js';
import { webSpecialist } from './web.js';
import { draftingSpecialist } from './drafting.js';
import { wellnessSpecialist } from './wellness.js';
import { knowledgeSpecialist } from './knowledge.js';
import { systemSpecialist } from './system.js';

/** All 17 specialist LlmAgents, one per tool group. */
export const specialistAgents = [
  memorySpecialist,
  notesSpecialist,
  timeSpecialist,
  mathSpecialist,
  unitsSpecialist,
  textSpecialist,
  filesSpecialist,
  dataSpecialist,
  studySpecialist,
  productivitySpecialist,
  financeSpecialist,
  devSpecialist,
  webSpecialist,
  draftingSpecialist,
  wellnessSpecialist,
  knowledgeSpecialist,
  systemSpecialist,
];
