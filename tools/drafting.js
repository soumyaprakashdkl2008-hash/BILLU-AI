import { z } from 'zod';
import { createTool } from './_factory.js';

const GROUP = 'Drafting';

export const draftingTools = [
  createTool(GROUP, {
    name: 'draft_email_template',
    description: 'Use when generating a structured email draft with subject, greeting, body points, and sign-off.',
    parameters: z.object({
      recipientName: z.string().min(1),
      subject: z.string().min(1),
      purpose: z.string().min(1),
      tone: z.enum(['formal', 'friendly', 'concise']).optional(),
      senderName: z.string().optional(),
    }),
    execute: ({ recipientName, subject, purpose, tone = 'formal', senderName = 'Soumya' }) => {
      const greeting = tone === 'friendly' ? `Hi ${recipientName},` : `Dear ${recipientName},`;
      const closing = tone === 'friendly' ? 'Best,' : 'Sincerely,';
      const draft = [
        `Subject: ${subject}`,
        '',
        greeting,
        '',
        tone === 'concise'
          ? purpose
          : `I hope you are doing well. I am writing regarding ${purpose}.`,
        '',
        tone === 'concise' ? 'Please let me know what works best.' : 'Please let me know if you need any further details or have questions.',
        '',
        closing,
        senderName,
      ].join('\n');
      return { status: 'success', result: draft };
    },
  }),

  createTool(GROUP, {
    name: 'rewrite_tone_helper',
    description: 'Use when transforming a message between formal and informal phrasing cleanly.',
    parameters: z.object({
      text: z.string().min(1),
      targetTone: z.enum(['formal', 'informal']),
    }),
    execute: ({ text, targetTone }) => {
      let out = text.trim();
      if (targetTone === 'formal') {
        out = out
          .replace(/\bcan't\b/gi, 'cannot')
          .replace(/\bwon't\b/gi, 'will not')
          .replace(/\bdon't\b/gi, 'do not')
          .replace(/\bi'm\b/gi, 'I am')
          .replace(/\bhey\b/gi, 'Hello')
          .replace(/\bthanks\b/gi, 'Thank you');
      } else {
        out = out
          .replace(/\bcannot\b/gi, "can't")
          .replace(/\bdo not\b/gi, "don't")
          .replace(/\bI am\b/g, "I'm")
          .replace(/\bDear [^,\n]+,/i, 'Hi there,');
      }
      return { status: 'success', result: { targetTone, rewritten: out } };
    },
  }),

  createTool(GROUP, {
    name: 'draft_meeting_agenda',
    description: 'Use when building a timed meeting agenda template from topic items and duration.',
    parameters: z.object({
      meetingTitle: z.string().min(1),
      topics: z.array(z.string().min(1)).min(1),
      totalMinutes: z.number().int().min(10).max(240).optional(),
    }),
    execute: ({ meetingTitle, topics, totalMinutes = 30 }) => {
      const perTopic = Math.max(5, Math.floor(totalMinutes / topics.length));
      const lines = [
        `# Agenda: ${meetingTitle} (${totalMinutes} mins)`,
        ...topics.map((t, i) => `${i + 1}. **${t}** — ${perTopic} min`),
        `${topics.length + 1}. Action Items & Next Steps`,
      ];
      return { status: 'success', result: lines.join('\n') };
    },
  }),

  createTool(GROUP, {
    name: 'draft_cover_letter_outline',
    description: 'Use when creating a tailored cover letter outline for a job or internship application.',
    parameters: z.object({
      role: z.string().min(1),
      company: z.string().min(1),
      keySkills: z.array(z.string().min(1)).min(1),
      candidateName: z.string().optional(),
    }),
    execute: ({ role, company, keySkills, candidateName = 'Applicant' }) => ({
      status: 'success',
      result: [
        `## Cover Letter Outline — ${role} at ${company}`,
        `1. **Opening Hook**: Express interest in ${role} at ${company} and why their work aligns with your goals.`,
        `2. **Core Skills & Proof**: Highlight hands-on projects demonstrating ${keySkills.join(', ')}.`,
        `3. **Impact & Culture Fit**: Explain how you solve problems simply and collaborate with teams.`,
        `4. **Closing**: Thank the hiring team and request a conversation. — ${candidateName}`,
      ].join('\n\n'),
    }),
  }),

  createTool(GROUP, {
    name: 'draft_thank_you_note',
    description: 'Use when writing a warm thank-you note after an interview, help, or mentorship.',
    parameters: z.object({
      recipientName: z.string().min(1),
      reason: z.string().min(1),
      senderName: z.string().optional(),
    }),
    execute: ({ recipientName, reason, senderName = 'Soumya' }) => ({
      status: 'success',
      result: `Dear ${recipientName},\n\nThank you so much for ${reason}. I genuinely appreciate your time and support, and it made a real difference.\n\nWarm regards,\n${senderName}`,
    }),
  }),
];
