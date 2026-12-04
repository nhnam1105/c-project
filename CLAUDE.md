# CLAUDE.md

## Workflow: plan with the main model, implement with the `implementer` subagent

The main session (Opus) is the **planner/reviewer**. The `implementer` subagent (Sonnet, defined in `.claude/agents/implementer.md`) is the **coder**.

For any development request that changes code:

1. **Think & plan (main session):** read the relevant code, decide the approach, and write a concrete plan — which files to change, what exactly to change, edge cases, and how to verify (build/test commands).
2. **Delegate (always):** hand the full plan to the `implementer` subagent via the Agent tool (`subagent_type: "implementer"`). Do not write the code yourself in the main session. The subagent cannot see this conversation, so the prompt must be self-contained.
3. **Review:** read the implementer's report and check the diff (`git diff`). If something is wrong or incomplete, send a follow-up to the same implementer agent with specific corrections.
4. **Report** the result to the user.

Exceptions (main session may act directly): answering questions, reading/exploring code, trivial one-line edits, and editing config/docs like this file.
