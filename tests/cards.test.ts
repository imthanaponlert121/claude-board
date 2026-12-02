import { describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("cards", () => {
  it("lists the 9 columns in order", async () => {
    const app = createApp(openDb(":memory:"));
    const cols = await (await app.request("/api/columns")).json();
    expect(cols).toHaveLength(9);
    expect(cols[0]).toBe("Todolist");
    expect(cols[8]).toBe("Done");
  });

  it("creates a card in Todolist", async () => {
    const app = createApp(openDb(":memory:"));
    const res = await app.request("/api/cards", json({ title: "A", prompt: "p" }));
    expect(res.status).toBe(201);
    const card = await res.json();
    expect(card).toMatchObject({ title: "A", column: "Todolist" });
  });

  it("rejects an empty title", async () => {
    const app = createApp(openDb(":memory:"));
    const res = await app.request("/api/cards", json({ title: " " }));
    expect(res.status).toBe(400);
  });

  it("moves a card manually and persists the move", async () => {
    const db = openDb(":memory:");
    const app = createApp(db);
    const card = await (await app.request("/api/cards", json({ title: "A" }))).json();
    const res = await app.request(`/api/cards/${card.id}/move`, json({ column: "Send-To-Claude" }));
    expect(res.status).toBe(200);
    const list = await (await createApp(db).request("/api/cards")).json();
    expect(list[0].column).toBe("Send-To-Claude");
  });

  it("blocks manual moves into automated columns", async () => {
    const app = createApp(openDb(":memory:"));
    const card = await (await app.request("/api/cards", json({ title: "A" }))).json();
    for (const column of ["Planning", "Working", "Checking"]) {
      const res = await app.request(`/api/cards/${card.id}/move`, json({ column }));
      expect(res.status).toBe(400);
    }
  });

  it("404s on unknown card", async () => {
    const app = createApp(openDb(":memory:"));
    const res = await app.request("/api/cards/999/move", json({ column: "Done" }));
    expect(res.status).toBe(404);
  });

  it("PATCH card edits title and prompt, rejects blank title", async () => {
    const app = createApp(openDb(":memory:"));
    const j = { "content-type": "application/json" };
    const card = await (await app.request("/api/cards", { method: "POST", headers: j, body: JSON.stringify({ title: "A" }) })).json();
    const ok = await app.request(`/api/cards/${card.id}`, { method: "PATCH", headers: j, body: JSON.stringify({ prompt: "do x" }) });
    expect(await ok.json()).toMatchObject({ title: "A", prompt: "do x" });
    expect((await app.request(`/api/cards/${card.id}`, { method: "PATCH", headers: j, body: JSON.stringify({ title: " " }) })).status).toBe(400);
    expect((await app.request("/api/cards/99", { method: "PATCH", headers: j, body: "{}" })).status).toBe(404);
  });
});

describe("folder picker", () => {
  it("lists only sub-directories and rejects files and bad paths", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const root = mkdtempSync(join(tmpdir(), "fsdirs-"));
    mkdirSync(join(root, "b")); mkdirSync(join(root, "a")); mkdirSync(join(root, ".hidden")); writeFileSync(join(root, "f.txt"), "x");
    const app = createApp(openDb(":memory:"));
    const j = await (await app.request(`/api/fs/dirs?path=${encodeURIComponent(root)}`)).json();
    expect(j.dirs).toEqual(["a", "b"]);
    expect(j.parent).toBeTruthy();
    expect((await app.request(`/api/fs/dirs?path=${encodeURIComponent(join(root, "f.txt"))}`)).status).toBe(400);
    expect((await app.request(`/api/fs/dirs?path=${encodeURIComponent(join(root, "nope"))}`)).status).toBe(400);
  });
});

describe("card delete", () => {
  it("DELETE removes the card and its runs, 404 when missing", async () => {
    const db = openDb(":memory:");
    const app = createApp(db);
    const card = await (await app.request("/api/cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "A" }) })).json();
    db.prepare("INSERT INTO runs (card_id, status) VALUES (?, 'done')").run(card.id);
    expect((await app.request(`/api/cards/${card.id}`, { method: "DELETE" })).status).toBe(200);
    expect(await (await app.request("/api/cards")).json()).toEqual([]);
    expect(db.prepare("SELECT count(*) n FROM runs").get()).toEqual({ n: 0 });
    expect((await app.request(`/api/cards/${card.id}`, { method: "DELETE" })).status).toBe(404);
  });
});
