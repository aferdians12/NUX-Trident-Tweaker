# PROJECT: TridentAI
An AI-powered editor and tone-matching assistant for the NUX Trident guitar
multi-effects/amp modeler. Stack: TypeScript, React, Vite, Tailwind, Zustand,
Tauri (desktop). Optional Python (FastAPI) service for heavy audio analysis.

# GLOBAL RULES
- Never invent MIDI/SysEx addresses, parameter ranges or enum values. Every device fact
  must come from /docs/protocol/ (evidence-backed) or be marked UNVERIFIED.
- All device I/O goes through a `DeviceAdapter` interface. A `MockDeviceAdapter` must
  always exist so the app runs without hardware.
- Validate all LLM output with zod. No unvalidated parameter may reach the device.
- Always back up the current preset before any write to the device.
- API keys only in server-side env vars. Never in client code or the repo.
- Architecture: /core /device /analysis /research /matching /ui /docs /tests
- Each task: produce a Plan artifact first, wait for approval for large changes, then
  implement, run tests, verify UI via browser screenshots, and end with a summary of
  results, assumptions and open issues.
- Be honest in the UI: tone matching is an approximation, never an exact clone.
