import type { CardSettings } from "./settings.js";

export type Template = { id: string; name: string; tagline: string; description: string; examples: string[]; settings: Partial<CardSettings> };

/** Built-in presets. Ids stay easy/medium/hard (stored by clients); names and text say what each one is for. Limits stay well under the hard maximums in settings.ts. */
export const TEMPLATES: Template[] = [
  {
    id: "easy", name: "Quick look", tagline: "Read-only, about 5 minutes",
    description: "Claude reads and answers but cannot change any file. Safe for questions, reviews and short reports. Up to 10 turns, 5 minutes, $0.50.",
    examples: ["Explain how login works", "Review this file for bugs", "Summarise last week's commits"],
    settings: { max_budget_usd: 0.5, max_turns: 10, timeout_sec: 300, permission_mode: "plan" },
  },
  {
    id: "medium", name: "Focused change", tagline: "Edits files, about 15 minutes",
    description: "Claude may edit files. Fits one bug fix, a small feature or a test. Up to 30 turns, 15 minutes, $2.",
    examples: ["Fix the date bug on the card form", "Add a unit test for the scheduler", "Rename a function everywhere"],
    settings: { max_budget_usd: 2, max_turns: 30, timeout_sec: 900, permission_mode: "acceptEdits" },
  },
  {
    id: "hard", name: "Deep work", tagline: "Multi-file edits, up to 1 hour",
    description: "Claude may edit files and works for long. Fits a feature across many files, a refactor or in-depth research. Up to 80 turns, 1 hour, $5.",
    examples: ["Build the settings page end to end", "Migrate the API to a new schema", "Research and write a comparison report"],
    settings: { max_budget_usd: 5, max_turns: 80, timeout_sec: 3600, permission_mode: "acceptEdits" },
  },
];
