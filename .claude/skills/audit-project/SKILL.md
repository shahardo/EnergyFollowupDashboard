---
name: audit-project
description: Read-only, severity-ranked code review of the whole project (architecture debt, bugs, security, performance). Never edits files; ends with a recommended action plan and waits for approval before any code is written.
disable-model-invocation: true
---

# Audit the project (read-only)

Act as a Principal Software Engineer conducting a comprehensive, read-only code review of this entire project.

**CRITICAL RULE: Do NOT modify, create, or delete any files.** Your only job is to audit the codebase and deliver a
prioritized report. Wait for the user's approval before writing any code.

## 1. What to audit

Scan the repository structure, configuration files, and source code for the following:

1. **Architecture & "Vibe Code" Debt**
   - Bloated files or functions violating the Single Responsibility Principle.
   - Duplicated logic, dead code, unused dependencies, or leftover artifacts from previous bug-fix attempts.
   - Tangled state management or fragile component boundaries.

2. **Bugs, Edge Cases & Error Handling**
   - Unhandled promise rejections, silent failures, or missing `try/catch` blocks.
   - Race conditions, stale closures, or broken async flows.
   - Missing validation for empty states, null/undefined inputs, or unexpected API responses.

3. **Security & Configuration**
   - Hardcoded secrets, API keys, tokens, or environment-specific URLs.
   - Missing authentication/authorization checks on routes, endpoints, or database queries.
   - Injection vulnerabilities (SQL, XSS, command injection) or unsafe file/path handling.

4. **Performance & Maintainability**
   - N+1 database queries, unnecessary re-renders, or memory leaks.
   - Magic numbers/strings and unclear naming conventions.

## 2. How to work

- For a large repository, sweep it with parallel read-only Explore agents split by area (for example: frontend,
  backend and infrastructure, shared engine / config / tests). Tell each agent not to modify anything and to report
  `file:line`, the problem and the smallest fix.
- Verify findings by reading the code. Mark anything you could not confirm as **(uncertain)**.
- Respect the project's own conventions (CLAUDE.md or similar) when judging what counts as debt.

## 3. Output format

Organize findings strictly by severity:

- **🔴 Critical (Blockers):** Security flaws, data loss risks, or crashes that must be fixed immediately.
- **🟡 Major (Should Fix):** Architectural debt, performance bottlenecks, or fragile logic.
- **🔵 Minor (Nits & Cleanup):** Readability improvements, dead code removal, and best practices.

For every issue, provide:

1. **File & Line/Function** reference.
2. **The Problem:** why it is risky or broken (keep it concise).
3. **The Fix:** a brief explanation of the smallest, cleanest solution.

End the response with a **Recommended Action Plan**: a numbered list of the top 3–5 fixes to tackle first, grouped
into small, safe steps. Then stop and wait for the user's approval before writing any code.
