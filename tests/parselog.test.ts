import { describe, expect, it } from "vitest";
import { parseLog } from "../web/src/parseLog.js";

const L = (o: unknown) => JSON.stringify(o) + "\n";
describe("run output parser", () => {
  it("turns stream-json into readable events, with denials in the summary", () => {
    const raw =
      L({ type: "system", subtype: "init", model: "claude-sonnet-5-5" }) +
      L({ type: "assistant", message: { content: [{ type: "text", text: "Fixing it" }, { type: "tool_use", name: "Edit", input: { file_path: "a.ts", old_string: "x", new_string: "y" } }, { type: "tool_use", name: "Bash", input: { command: "ls" } }] } }) +
      L({ type: "result", subtype: "success", is_error: false, result: "Done", num_turns: 3, total_cost_usd: 0.19, duration_ms: 4000, permission_denials: [{ tool_name: "Bash", tool_input: { command: "cat x" } }] }) +
      '{"type":"assistant","mess'; // partial last line ignored
    const e = parseLog(raw);
    expect(e.map((x) => x.kind)).toEqual(["system", "text", "edit", "tool", "result"]);
    expect(e[2]).toMatchObject({ file: "a.ts", oldText: "x", newText: "y" });
    expect(e[4]).toMatchObject({ ok: true, turns: 3, seconds: 4, denials: [{ tool: "Bash", detail: "cat x" }] });
  });
  it("keeps non-JSON lines as raw", () => { expect(parseLog("oops\n")).toEqual([{ kind: "raw", text: "oops" }]); });
});
