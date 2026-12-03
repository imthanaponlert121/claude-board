import { describe, expect, it } from "vitest";
import { Runner } from "../server/runner.js";
import { FAKE, col, post, req, setup } from "./helpers.js";

/** A run left "running" by a crash or restart, with no process behind it. */
function stuck(db: ReturnType<typeof setup>["db"], id: number, column = "Working") {
  db.prepare('UPDATE cards SET "column" = ? WHERE id = ?').run(column, id);
  return Number(db.prepare("INSERT INTO runs (card_id, kind) VALUES (?, 'work')").run(id).lastInsertRowid);
}
const status = (db: ReturnType<typeof setup>["db"], run: number) => (db.prepare("SELECT status FROM runs WHERE id = ?").get(run) as any).status;

describe("stuck (orphaned) runs", () => {
  it("are failed and the card moved to Failed when the server starts", async () => {
    const { db, mk } = setup();
    const id = await mk();
    const run = stuck(db, id);
    new Runner(db, FAKE);
    expect(status(db, run)).toBe("failed");
    expect(col(db, id)).toBe("Failed");
  });

  it("can be cleared with Stop", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    const run = stuck(db, id, "Planning");
    expect((await post(app, `/api/cards/${id}/stop`)).status).toBe(200);
    expect(status(db, run)).toBe("failed");
    expect(col(db, id)).toBe("Failed");
    expect((await post(app, `/api/cards/${id}/stop`)).status).toBe(409);
  });

  it("can be removed with DELETE", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    stuck(db, id);
    expect((await app.request(`/api/cards/${id}`, req("DELETE"))).status).toBe(200);
    expect(db.prepare("SELECT count(*) n FROM cards WHERE id = ?").get(id)).toEqual({ n: 0 });
  });
});
