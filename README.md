# BILLU AI 🐱 — Interactive 3D AI Universe (200 Tools + 17 Specialist Agents)

A personalized Node.js + `@google/adk` assistant built with a **One Central Brain + 17 Specialist Agents** architecture, persistent per-user SQLite memory, a local `.txt` / `.md` knowledge base, a sandboxed `workspace/` file system, visible **step-by-step agent & tool traces**, and an interactive **3D Solar System** web interface with 7 specialized planet workspaces.

**Live Deployment:** [https://billu-ai-uik4.onrender.com/](https://billu-ai-uik4.onrender.com/)  
**Demo Video Guide:** See [DEMO_SCRIPT.md](DEMO_SCRIPT.md) for the 3–5 minute presentation walkthrough.

---

## Problem Statement

Students and builders often juggle disconnected tools—one app for chat, another for notes, flashcards, project boards, calculations, and web research—losing personal context, study progress, and visibility into how AI answers are produced. Standard chatbots also hide which tools were used and lack safe confirmation gates before destructive actions.

## Solution Description

**BILLU AI** unifies everyday study, project, research, memory, and creative workflows into **one central `@google/adk` AI brain** accessed through an interactive **3D Solar System** (`Three.js`):

- **7 Dedicated Planet Workspaces** sharing one user identity, memory, and SQLite conversation history:
  - `1` **Mercury** — *Quick Intelligence Center* (concise 1–3 sentence answers, quick math/units/rewrite/translate)
  - `2` **Venus** — *Personal Intelligence Center* (profile, learning preferences, live AI tone & explanation depth)
  - `3` **Earth** — *Study Intelligence Center* (subjects & exam countdowns, study timetable, spaced-repetition flashcards, quizzes, Pomodoro)
  - `4` **Mars** — *Project & Coding Center* (projects, To-Do/Doing/Done Kanban board, static Python/Java/Web coding help)
  - `5` **Jupiter** — *Knowledge & Research Center* (local `knowledge/` note citations + verified DuckDuckGo web search)
  - `6` **Saturn** — *AI Memory Center* (categorized real memory matrix + Knowledge Notes Vault)
  - `7` **Neptune** — *Creative Intelligence Center* (pinned idea board, brainstorming modes, Send-to-Mars)
  - **Sun, Asteroid Belt, Uranus** — clickable 3D info cards (*workspace coming soon*)
- **200 Real Tools across 17 Specialist Agents**: Delegated dynamically via ADK `transfer_to_agent` (calculator, unit converter, sandboxed file ops, CSV/JSON analyzer, study/productivity/finance/dev tools, web fetch, knowledge search, memory CRUD).
- **Visible Step-by-Step Agent Trace**: Streams real ADK planning, routing (`transfer_to_agent`), tool calls, and sanitized observations into a collapsible **Agent Trace** panel inside every assistant reply.
- **Safety, Auth & Voice**: Server-only `GEMINI_API_KEY` in `.env`, Zod input validation, confirmation-guarded destructive actions (`confirm: true` + UI modals), `scrypt` hashed auth + `httpOnly` cookies, strict CORS & CSP headers, Light/Dark/System + Night Mode themes, and Web Speech + Gemini `/voice/transcribe` fallback.

---

## First-Time Setup (Windows PowerShell)

1. Open PowerShell in the project folder:
   ```powershell
   cd C:\Users\SOUMYA\Downloads\mentor
   ```
2. Install dependencies:
   ```powershell
   npm install
   ```
3. Configure `.env` (copy `.env.example` to `.env` and add your `GEMINI_API_KEY`):
   ```powershell
   Copy-Item .env.example .env
   ```
4. Run all tests (verifies memory, knowledge base, security sandboxes, and exact 200-tool count):
   ```powershell
   npm test
   ```
5. Start the web server or ADK Dev UI:
   ```powershell
   npm start
   # or open ADK web dev UI:
   npm run web
   ```

> **Microphone & Voice Note:** Browser microphone access (`SpeechRecognition` & `getUserMedia`) **requires `http://localhost:3000` (localhost) or `HTTPS`** to work. Use **Chrome** or **Edge** on Windows for Web Speech API speech-to-text, and allow the microphone prompt only when clicking the mic button.

---

## Appearance (Themes, Night Mode & Schedule)

BILLU AI supports **three independent appearance controls** synchronized between the top navigation bar, **Settings → Appearance**, open browser tabs (`storage` event), and keyboard shortcuts (`Ctrl+Shift+L` cycles theme, `Ctrl+Shift+N` toggles Night mode):

1. **Theme (`data-theme="dark" | "light"` or `system`)**:
   - All UI colors, surfaces, borders, text, scrollbars, and shadows live in `public/themes.css`.
   - `public/js/theme-preload.js` runs synchronously inside `<head>` before `themes.css` paints to prevent flash-of-wrong-theme (FOUC) while keeping strict CSP compliance.
   - Selecting **System** listens live to `window.matchMedia('(prefers-color-scheme: dark)')`.
2. **Night Mode (`data-night="off" | "low" | "medium" | "high"`)**:
   - Layers warmer, low-blue, dimmed surface and text tokens on top of either Dark or Light theme (plus subtle warm tone adjustment in the 3D Solar System renderer in `public/js/solar.js`) without any click-blocking overlay.
3. **Optional Schedule**:
   - Auto-enables Night Mode between configurable local times (default `22:00` to `06:00`, supporting overnight ranges), checked on load and once every minute. Manual toggles override the active window until the next boundary.
4. **Adding a New Theme**:
   - Add a `[data-theme="your-theme"]` block in `public/themes.css` defining the standard tokens (`--bg`, `--surface`, `--text`, `--text-muted`, `--border`, `--accent`, `--accent-gradient`, `--success`, `--danger`, `--shadow`, `--glow`), then add `'your-theme'` to the sanitizer in `public/js/themeLogic.js` and selector UI in `public/index.html` / `public/js/settings.js`.

---

## Architecture

```
User (Web UI / CLI / ADK Web)
        │
        ▼
  rootAgent: billu_ai  (agent.js)
   ├── Keeps 10 Memory & Profile tools directly
   └── Delegates via ADK transfer_to_agent to 17 Specialists (agents/)
         ├── memory_specialist       (10 tools)  -> tools/memory.js
         ├── notes_specialist        (15 tools)  -> tools/notes.js
         ├── time_specialist         (15 tools)  -> tools/time.js
         ├── math_specialist         (15 tools)  -> tools/math.js
         ├── units_specialist        (10 tools)  -> tools/units.js
         ├── text_specialist         (20 tools)  -> tools/text.js
         ├── files_specialist        (15 tools)  -> tools/files.js (sandboxed to workspace/)
         ├── data_specialist         (20 tools)  -> tools/data.js
         ├── study_specialist        (15 tools)  -> tools/study.js
         ├── productivity_specialist (10 tools)  -> tools/productivity.js
         ├── finance_specialist      (10 tools)  -> tools/finance.js
         ├── dev_specialist          (15 tools)  -> tools/dev.js
         ├── web_specialist          (10 tools)  -> tools/web.js (http/https + timeouts + SSRF check)
         ├── drafting_specialist     ( 5 tools)  -> tools/drafting.js
         ├── wellness_specialist     ( 5 tools)  -> tools/wellness.js (not medical advice)
         ├── knowledge_specialist    ( 5 tools)  -> tools/knowledge.js (knowledge/ .txt/.md)
         └── system_specialist       ( 5 tools)  -> tools/system.js (read-only)
```

### Safety & Storage Rules
- **No `eval()`, no shell execution**: Math uses a custom recursive-descent parser; ZIP creation uses Node `node:zlib`; system tools are strictly read-only.
- **Confirmation gates**: Destructive actions (delete, clear, overwrite) require `confirm: true`.
- **Sandboxed files**: File tools only allow relative paths inside `workspace/` and block `..`, absolute paths, and `.env`.
- **App data separation**: Persistent JSON files live in `data/` (git-ignored), separate from source code.
- **Secret safety**: `.env` and API keys are never read or returned by any tool.

---

## Tool Groups Summary (17 Groups, 200 Tools)

| # | Group | Count |
|---|-------|------:|
| 1 | Memory & Profile | 10 |
| 2 | Notes & To-Do | 15 |
| 3 | Time & Reminders | 15 |
| 4 | Math | 15 |
| 5 | Unit Conversion | 10 |
| 6 | Text Utilities | 20 |
| 7 | Files (Workspace) | 15 |
| 8 | Data & CSV/JSON | 20 |
| 9 | Study & Learning | 15 |
| 10 | Productivity & Planning | 10 |
| 11 | Finance | 10 |
| 12 | Developer Utilities | 15 |
| 13 | Web & Research | 10 |
| 14 | Drafting | 5 |
| 15 | Wellness | 5 |
| 16 | Knowledge Base | 5 |
| 17 | System Info | 5 |
| **Total** | **All Groups** | **200** |

---

## All 200 Tools

| # | Tool Name | Group | What It Does |
|---|-----------|-------|--------------|
| 1 | `save_user_info` | Memory & Profile | Use when saving a new user profile detail such as name, interests, goals, learningStyle, language, or currentProjects. |
| 2 | `get_user_info` | Memory & Profile | Use when reading everything currently saved in the user profile. |
| 3 | `update_user_info` | Memory & Profile | Use when updating or replacing an existing user profile field with a new value. |
| 4 | `delete_user_info` | Memory & Profile | Use when deleting or clearing a specific saved detail from the user profile after confirmation. |
| 5 | `list_profile_keys` | Memory & Profile | Use when listing all profile field names and which ones currently have saved values. |
| 6 | `clear_profile` | Memory & Profile | Use when erasing all saved user profile details after explicit user confirmation. |
| 7 | `export_profile` | Memory & Profile | Use when exporting the current user profile as a formatted JSON string for backup. |
| 8 | `import_profile` | Memory & Profile | Use when importing profile fields from a JSON string after confirming overwrite. |
| 9 | `set_preference` | Memory & Profile | Use when saving a specific user preference such as theme, explanation_depth, or study_time. |
| 10 | `get_preference` | Memory & Profile | Use when reading a previously saved user preference by name. |
| 11 | `add_note` | Notes & To-Do | Use when saving a new quick note with an optional title and tags. |
| 12 | `list_notes` | Notes & To-Do | Use when listing all saved notes. |
| 13 | `edit_note` | Notes & To-Do | Use when updating the title or content of an existing note by ID. |
| 14 | `delete_note` | Notes & To-Do | Use when deleting a saved note by ID after confirming with the user. |
| 15 | `search_notes` | Notes & To-Do | Use when searching saved notes by keyword across titles, content, and tags. |
| 16 | `add_task` | Notes & To-Do | Use when adding a new to-do task with optional priority and due date (YYYY-MM-DD). |
| 17 | `list_tasks` | Notes & To-Do | Use when listing to-do tasks filtered by pending, completed, or all. |
| 18 | `complete_task` | Notes & To-Do | Use when marking a to-do task as completed by ID. |
| 19 | `delete_task` | Notes & To-Do | Use when deleting a to-do task by ID after user confirmation. |
| 20 | `prioritize_task` | Notes & To-Do | Use when changing a to-do task priority to low, medium, or high. |
| 21 | `add_note_tag` | Notes & To-Do | Use when adding a tag label to an existing note. |
| 22 | `list_notes_by_tag` | Notes & To-Do | Use when filtering saved notes that contain a specific tag. |
| 23 | `set_task_due_date` | Notes & To-Do | Use when assigning or updating a due date (YYYY-MM-DD) on a to-do task. |
| 24 | `list_overdue_tasks` | Notes & To-Do | Use when checking which incomplete tasks have a due date earlier than today. |
| 25 | `daily_notes_todo_summary` | Notes & To-Do | Use when generating a daily overview of note counts, pending tasks, high-priority tasks, and overdue tasks. |
| 26 | `get_current_datetime` | Time & Reminders | Use when checking the current local or specified timezone date and time. |
| 27 | `convert_timezone` | Time & Reminders | Use when converting a date/time string into a target IANA timezone. |
| 28 | `date_difference` | Time & Reminders | Use when finding the exact number of days and hours between two dates. |
| 29 | `add_days_to_date` | Time & Reminders | Use when adding or subtracting a number of days from a given date. |
| 30 | `get_weekday` | Time & Reminders | Use when finding which day of the week a specific date falls on. |
| 31 | `countdown_to_date` | Time & Reminders | Use when calculating how many days remain from today until a target date. |
| 32 | `count_working_days` | Time & Reminders | Use when counting Monday-to-Friday working days between two dates (inclusive). |
| 33 | `create_reminder` | Time & Reminders | Use when creating a one-time reminder with text and a due date/time. |
| 34 | `list_reminders` | Time & Reminders | Use when listing all saved one-time reminders sorted by due time. |
| 35 | `delete_reminder` | Time & Reminders | Use when deleting a saved one-time reminder by ID after user confirmation. |
| 36 | `create_recurring_reminder` | Time & Reminders | Use when saving a repeating reminder (daily, weekly, or monthly). |
| 37 | `list_recurring_reminders` | Time & Reminders | Use when listing all repeating reminders. |
| 38 | `delete_recurring_reminder` | Time & Reminders | Use when deleting a repeating reminder by ID after user confirmation. |
| 39 | `get_week_number` | Time & Reminders | Use when finding the ISO week number (1-53) for a date. |
| 40 | `calculate_age` | Time & Reminders | Use when calculating exact age in years, months, and days from a birth date. |
| 41 | `calculate_expression` | Math | Use when evaluating arithmetic expressions with +, -, *, /, %, ^, and parentheses safely. |
| 42 | `calculate_percentage` | Math | Use when computing what percent X is of Y, X% of Y, or percentage change from X to Y. |
| 43 | `simplify_ratio` | Math | Use when simplifying a ratio of integers like 12:18 into simplest form. |
| 44 | `compute_averages` | Math | Use when calculating the mean (average), median, and mode of a list of numbers. |
| 45 | `compute_std_dev` | Math | Use when computing variance and standard deviation (population or sample) of numbers. |
| 46 | `check_prime` | Math | Use when checking whether a positive integer is a prime number. |
| 47 | `compute_gcd` | Math | Use when finding the Greatest Common Divisor (GCD) of integers. |
| 48 | `compute_lcm` | Math | Use when finding the Least Common Multiple (LCM) of integers. |
| 49 | `compute_factorial` | Math | Use when calculating the factorial n! of a non-negative integer (0 to 170). |
| 50 | `compute_power_root` | Math | Use when raising a number to a power or finding its nth root. |
| 51 | `round_number` | Math | Use when rounding a number to a specific decimal precision or nearest integer. |
| 52 | `number_to_words` | Math | Use when spelling an integer out in English words. |
| 53 | `convert_base` | Math | Use when converting an integer between binary, octal, decimal, and hexadecimal (bases 2-36). |
| 54 | `random_number` | Math | Use when generating a cryptographically random integer or decimal in a range. |
| 55 | `solve_quadratic` | Math | Use when solving a quadratic equation ax^2 + bx + c = 0 for real or complex roots. |
| 56 | `convert_length` | Unit Conversion | Use when converting lengths offline between mm, cm, m, km, in, ft, yd, and mi. |
| 57 | `convert_weight` | Unit Conversion | Use when converting mass/weight offline between mg, g, kg, t, oz, and lb. |
| 58 | `convert_temperature` | Unit Conversion | Use when converting temperatures offline between Celsius (C), Fahrenheit (F), and Kelvin (K). |
| 59 | `convert_volume` | Unit Conversion | Use when converting liquid volumes offline between ml, l, gal, qt, pt, and fl_oz. |
| 60 | `convert_speed` | Unit Conversion | Use when converting speeds offline between mps, kmh, mph, and knots. |
| 61 | `convert_area` | Unit Conversion | Use when converting areas offline between sqm, sqkm, sqft, acre, and hectare. |
| 62 | `convert_data_size` | Unit Conversion | Use when converting digital storage units offline between B, KB, MB, GB, and TB (1024-based). |
| 63 | `convert_time_unit` | Unit Conversion | Use when converting durations offline between ms, s, min, hr, day, and week. |
| 64 | `convert_energy` | Unit Conversion | Use when converting energy offline between J, kJ, cal, kcal, Wh, and kWh. |
| 65 | `convert_cooking_measure` | Unit Conversion | Use when converting kitchen measures offline between tsp, tbsp, cup, ml, and fl_oz. |
| 66 | `count_words_chars` | Text Utilities | Use when counting words, characters (with/without spaces), and lines in text. |
| 67 | `count_sentences` | Text Utilities | Use when counting sentences and paragraphs in a piece of text. |
| 68 | `estimate_reading_time` | Text Utilities | Use when estimating how long it takes to read text at a given words-per-minute pace. |
| 69 | `convert_case` | Text Utilities | Use when converting text to UPPERCASE, lowercase, camelCase, snake_case, or kebab-case. |
| 70 | `slugify_text` | Text Utilities | Use when turning a title or sentence into a clean URL slug. |
| 71 | `remove_duplicate_lines` | Text Utilities | Use when removing repeated lines from multi-line text. |
| 72 | `sort_lines` | Text Utilities | Use when sorting lines alphabetically ascending or descending. |
| 73 | `find_replace_text` | Text Utilities | Use when replacing all occurrences of a word or substring in text. |
| 74 | `extract_emails` | Text Utilities | Use when extracting all email addresses found inside text. |
| 75 | `extract_urls` | Text Utilities | Use when extracting all http/https URLs from text. |
| 76 | `extract_numbers` | Text Utilities | Use when extracting all numeric values from text. |
| 77 | `remove_extra_spaces` | Text Utilities | Use when cleaning up multiple spaces, tabs, or blank lines in text. |
| 78 | `reverse_text` | Text Utilities | Use when reversing text character by character or word by word. |
| 79 | `check_palindrome` | Text Utilities | Use when checking whether a word or phrase reads the same forward and backward. |
| 80 | `readability_score` | Text Utilities | Use when computing Flesch Reading Ease and grade level readability for English text. |
| 81 | `keyword_frequency` | Text Utilities | Use when finding the most frequent words in text. |
| 82 | `truncate_text` | Text Utilities | Use when shortening text to a maximum character length with an ellipsis. |
| 83 | `text_diff` | Text Utilities | Use when comparing two multi-line texts to see added and removed lines. |
| 84 | `title_case` | Text Utilities | Use when formatting a heading or sentence in Title Case. |
| 85 | `format_bullet_list` | Text Utilities | Use when converting lines or comma-separated items into a Markdown bullet or numbered list. |
| 86 | `list_workspace_files` | Files (Workspace) | Use when listing files and subfolders inside workspace/ (or a relative subfolder inside workspace/). |
| 87 | `read_workspace_file` | Files (Workspace) | Use when reading the text contents of a file inside workspace/. |
| 88 | `write_workspace_file` | Files (Workspace) | Use when creating or overwriting a file inside workspace/ (overwriting requires confirm: true). |
| 89 | `append_workspace_file` | Files (Workspace) | Use when appending text lines to a file inside workspace/. |
| 90 | `rename_workspace_file` | Files (Workspace) | Use when renaming or moving a file or folder inside workspace/ (overwriting target requires confirm: true). |
| 91 | `copy_workspace_file` | Files (Workspace) | Use when copying a file inside workspace/ to a new relative path. |
| 92 | `delete_workspace_file` | Files (Workspace) | Use when deleting a file inside workspace/ after user confirmation (confirm: true). |
| 93 | `search_files_by_name` | Files (Workspace) | Use when finding files inside workspace/ whose filename contains a search string. |
| 94 | `search_inside_files` | Files (Workspace) | Use when searching for matching text inside files located in workspace/. |
| 95 | `get_file_info` | Files (Workspace) | Use when checking size, modified timestamp, and type of a file or folder inside workspace/. |
| 96 | `create_workspace_folder` | Files (Workspace) | Use when creating a new subfolder inside workspace/. |
| 97 | `preview_workspace_csv` | Files (Workspace) | Use when previewing column headers and the first N rows of a CSV file in workspace/. |
| 98 | `read_workspace_json` | Files (Workspace) | Use when reading and parsing a JSON file stored inside workspace/. |
| 99 | `count_file_lines` | Files (Workspace) | Use when counting lines, non-empty lines, and words in a workspace/ file. |
| 100 | `zip_workspace_folder` | Files (Workspace) | Use when compressing a folder inside workspace/ into a .zip archive inside workspace/. |
| 101 | `load_csv` | Data & CSV/JSON | Use when loading and parsing a CSV string or workspace CSV file into structured rows. |
| 102 | `preview_data` | Data & CSV/JSON | Use when previewing the first N rows of a CSV string, workspace CSV, or JSON array. |
| 103 | `get_column_names` | Data & CSV/JSON | Use when inspecting the column names of a CSV or tabular dataset. |
| 104 | `summary_statistics` | Data & CSV/JSON | Use when computing count, sum, mean, min, and max for every numeric column in a dataset. |
| 105 | `filter_rows` | Data & CSV/JSON | Use when filtering dataset rows where a column matches ==, !=, >, >=, <, <=, or contains. |
| 106 | `sort_rows` | Data & CSV/JSON | Use when sorting dataset rows by a column ascending or descending. |
| 107 | `group_by_aggregate` | Data & CSV/JSON | Use when grouping rows by a category column and computing count, sum, or avg on a metric column. |
| 108 | `pivot_table` | Data & CSV/JSON | Use when creating a 2D pivot summary across a row column and a column-header field. |
| 109 | `find_missing_values` | Data & CSV/JSON | Use when counting blank, null, or missing values per column in a dataset. |
| 110 | `remove_duplicate_rows` | Data & CSV/JSON | Use when removing duplicate records from a dataset (all columns or a subset key). |
| 111 | `compute_correlation` | Data & CSV/JSON | Use when calculating Pearson correlation (-1 to +1) between two numeric dataset columns. |
| 112 | `value_counts` | Data & CSV/JSON | Use when counting how often each unique value appears in a dataset column. |
| 113 | `prepare_chart_data` | Data & CSV/JSON | Use when building labels and values arrays ready to plot bar, line, or pie charts from table data. |
| 114 | `format_validate_json` | Data & CSV/JSON | Use when validating whether a JSON string is valid and pretty-printing it cleanly. |
| 115 | `query_json` | Data & CSV/JSON | Use when extracting a nested property or array element from JSON using dot path like user.items.0.name. |
| 116 | `csv_to_json` | Data & CSV/JSON | Use when converting CSV text (or a workspace CSV file) into JSON objects. |
| 117 | `json_to_csv` | Data & CSV/JSON | Use when converting a JSON array of objects into CSV text. |
| 118 | `merge_csvs` | Data & CSV/JSON | Use when joining two CSV datasets on a shared key column (inner or left join). |
| 119 | `rename_column` | Data & CSV/JSON | Use when renaming a column across all rows of a CSV or JSON table. |
| 120 | `export_data_result` | Data & CSV/JSON | Use when saving processed CSV or JSON records into workspace/ (overwriting requires confirm: true). |
| 121 | `create_flashcard` | Study & Learning | Use when saving a new study flashcard with a subject/deck, question (front), and answer (back). |
| 122 | `list_flashcards` | Study & Learning | Use when listing saved study flashcards, optionally filtered by deck. |
| 123 | `review_flashcard` | Study & Learning | Use when recording a flashcard recall score (easy, medium, hard) to schedule the next review. |
| 124 | `generate_quiz_from_notes` | Study & Learning | Use when generating quick practice quiz questions from provided study text or a knowledge/ note file. |
| 125 | `schedule_spaced_repetition` | Study & Learning | Use when computing optimal spaced-repetition review dates for a topic learned on a given date. |
| 126 | `build_pomodoro_plan` | Study & Learning | Use when creating a structured Pomodoro focus/break session plan for a study duration. |
| 127 | `build_study_timetable` | Study & Learning | Use when allocating daily study hours across subjects weighted by upcoming exam dates. |
| 128 | `exam_countdown` | Study & Learning | Use when calculating days remaining until an exam and classifying urgency. |
| 129 | `manage_topic_checklist` | Study & Learning | Use when adding, completing, or listing syllabus topics in your study checklist. |
| 130 | `formula_sheet_store` | Study & Learning | Use when saving, listing, or searching math/science/data-science formulas. |
| 131 | `manage_glossary` | Study & Learning | Use when storing a new term definition or looking up terms in your personal study glossary. |
| 132 | `summarize_note_text` | Study & Learning | Use when creating an extractive summary (top key sentences and keywords) of a study note. |
| 133 | `build_revision_plan` | Study & Learning | Use when building a multi-day revision schedule before an exam prioritizing weak topics first. |
| 134 | `track_study_progress` | Study & Learning | Use when logging completed study minutes for a subject or viewing total study hours logged. |
| 135 | `calculate_gpa_percentage` | Study & Learning | Use when computing weighted GPA (out of 10 or 4) and overall percentage from course grades. |
| 136 | `track_goal` | Productivity & Planning | Use when adding a personal goal, updating its progress percentage, or listing goals. |
| 137 | `track_habit` | Productivity & Planning | Use when creating a daily habit, checking it off for today to grow a streak, or listing habits. |
| 138 | `create_daily_plan` | Productivity & Planning | Use when saving and structuring top priorities and tasks for today or a target date. |
| 139 | `build_time_blocks` | Productivity & Planning | Use when turning a list of tasks with durations into a timed daily schedule starting at HH:MM. |
| 140 | `generate_weekly_review` | Productivity & Planning | Use when compiling a structured weekly review summary from goals, habits, and focus sessions. |
| 141 | `prioritize_eisenhower_matrix` | Productivity & Planning | Use when sorting tasks into the 4 Eisenhower Matrix quadrants based on urgent and important flags. |
| 142 | `format_meeting_notes` | Productivity & Planning | Use when turning meeting attendees, discussion points, and action items into a clean Markdown note. |
| 143 | `evaluate_decision_matrix` | Productivity & Planning | Use when comparing options against weighted criteria to rank the best choice objectively. |
| 144 | `log_focus_session` | Productivity & Planning | Use when recording a deep-work focus session with activity name and duration in minutes. |
| 145 | `plan_deadlines` | Productivity & Planning | Use when working backward from a project deadline to generate milestone target dates. |
| 146 | `add_expense` | Finance | Use when recording a personal expense with amount, category, and optional description. |
| 147 | `list_expenses` | Finance | Use when listing recorded expenses, optionally filtered by category or YYYY-MM month. |
| 148 | `expense_summary` | Finance | Use when summarizing total spending broken down by category. |
| 149 | `check_budget` | Finance | Use when setting a monthly budget or comparing current spending against the budget. |
| 150 | `calculate_emi` | Finance | Use when calculating monthly loan EMI, total interest, and total repayment. |
| 151 | `calculate_interest` | Finance | Use when calculating simple or compound interest on a principal amount. |
| 152 | `calculate_sip_return` | Finance | Use when estimating Systematic Investment Plan (SIP) maturity value from monthly investments. |
| 153 | `plan_savings_goal` | Finance | Use when calculating how much to save monthly (or months needed) to reach a target savings goal. |
| 154 | `split_bill` | Finance | Use when splitting a bill evenly among people with optional tip percentage. |
| 155 | `convert_currency_offline` | Finance | Use when converting currencies offline using the editable static rates file in data/currency_rates.json (not live rates). |
| 156 | `prettify_json` | Developer Utilities | Use when formatting or minifying JSON with customizable indentation. |
| 157 | `test_regex` | Developer Utilities | Use when testing a regular expression pattern and flags against sample text. |
| 158 | `base64_convert` | Developer Utilities | Use when encoding plain text to Base64 or decoding Base64 back to UTF-8 text. |
| 159 | `url_convert` | Developer Utilities | Use when URL-encoding or URL-decoding strings or query components. |
| 160 | `hash_sha256` | Developer Utilities | Use when generating a SHA-256 (or SHA-512) cryptographic hex digest of text. |
| 161 | `generate_uuid` | Developer Utilities | Use when generating one or more random RFC 4122 v4 UUIDs. |
| 162 | `convert_timestamp` | Developer Utilities | Use when converting between Unix timestamps (seconds or ms) and ISO 8601 dates. |
| 163 | `convert_color` | Developer Utilities | Use when converting colors between HEX (#RRGGBB) and RGB (r, g, b) values. |
| 164 | `explain_cron` | Developer Utilities | Use when translating a 5-field cron expression (e.g. "0 9 * * 1-5") into plain English. |
| 165 | `markdown_to_plain_text` | Developer Utilities | Use when stripping Markdown formatting (headings, links, bold/italic, code fences) into plain text. |
| 166 | `diff_texts` | Developer Utilities | Use when comparing two code snippets or strings line by line to see differences. |
| 167 | `generate_password` | Developer Utilities | Use when generating a strong random password with configurable length and symbol inclusion. |
| 168 | `generate_lorem_ipsum` | Developer Utilities | Use when generating placeholder Lorem Ipsum sentences or paragraphs for UI/mockups. |
| 169 | `compare_semver` | Developer Utilities | Use when comparing two semantic version strings like 1.10.0 and 1.2.3. |
| 170 | `explain_http_status` | Developer Utilities | Use when looking up what an HTTP status code like 201, 404, 429, or 503 means. |
| 171 | `web_search` | Web & Research | Use when searching the web for factual information or topic summaries. |
| 172 | `fetch_page_text` | Web & Research | Use when fetching readable text from a public http/https webpage with timeout and size caps. |
| 173 | `extract_links` | Web & Research | Use when extracting http/https links from a webpage URL or from provided HTML/Markdown text. |
| 174 | `summarize_url` | Web & Research | Use when fetching a public webpage and preparing an extractive key-points digest for summarization. |
| 175 | `check_url_status` | Web & Research | Use when checking whether a public http/https URL is reachable and seeing its HTTP status code. |
| 176 | `save_bookmark` | Web & Research | Use when saving a useful webpage URL with title and optional tags to bookmarks. |
| 177 | `list_bookmarks` | Web & Research | Use when listing all saved web bookmarks. |
| 178 | `search_bookmarks` | Web & Research | Use when searching saved bookmarks by title, URL, or tag keyword. |
| 179 | `format_citation` | Web & Research | Use when formatting an academic or web citation in APA, MLA, or IEEE style. |
| 180 | `create_fact_check_note` | Web & Research | Use when logging a claim verification / fact-check note with status and reference URLs. |
| 181 | `draft_email_template` | Drafting | Use when generating a structured email draft with subject, greeting, body points, and sign-off. |
| 182 | `rewrite_tone_helper` | Drafting | Use when transforming a message between formal and informal phrasing cleanly. |
| 183 | `draft_meeting_agenda` | Drafting | Use when building a timed meeting agenda template from topic items and duration. |
| 184 | `draft_cover_letter_outline` | Drafting | Use when creating a tailored cover letter outline for a job or internship application. |
| 185 | `draft_thank_you_note` | Drafting | Use when writing a warm thank-you note after an interview, help, or mentorship. |
| 186 | `calculate_bmi` | Wellness | Use when calculating Body Mass Index (BMI) from height (cm) and weight (kg). |
| 187 | `track_water_intake` | Wellness | Use when logging daily water intake in ml/glasses or viewing today’s hydration total. |
| 188 | `log_sleep` | Wellness | Use when recording hours slept or summarizing recent sleep duration averages. |
| 189 | `calculate_break_reminder` | Wellness | Use when recommending screen and stretch break intervals for a continuous work or study session. |
| 190 | `daily_journal_prompt` | Wellness | Use when offering a calm, mood-neutral daily reflection prompt. |
| 191 | `search_knowledge_base` | Knowledge Base | Use when searching the user’s .txt and .md notes in knowledge/ for relevant passages. |
| 192 | `list_knowledge_documents` | Knowledge Base | Use when listing all .txt and .md documents stored in the knowledge/ folder. |
| 193 | `add_knowledge_document` | Knowledge Base | Use when saving a new .md or .txt note into knowledge/ (overwriting existing requires confirm: true). |
| 194 | `remove_knowledge_document` | Knowledge Base | Use when deleting a document from knowledge/ after explicit user confirmation (confirm: true). |
| 195 | `get_knowledge_document_summary` | Knowledge Base | Use when reading metadata and the opening summary of a specific document inside knowledge/. |
| 196 | `get_app_version` | System Info | Use when checking the BILLU AI app name, version, Node.js runtime version, and configured model name (never reads secrets). |
| 197 | `list_available_tools` | System Info | Use when listing all registered tool names and total tool count (optionally filtered by search text). |
| 198 | `list_tools_by_group` | System Info | Use when viewing all 17 tool groups and the exact count and tool names in each group. |
| 199 | `get_tool_usage_stats` | System Info | Use when checking how many times each tool has been called. |
| 200 | `system_health_check` | System Info | Use when checking read-only system status: uptime, memory usage, knowledge docs, data files, and tool registry count. |
