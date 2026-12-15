import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubLocalStorage } from "./helpers";
import { EMPTY_BOARD, localBoardStorage } from "../src/state/boardStorage";

const KEY = "vizworks.board.v1";
beforeEach(() => vi.unstubAllGlobals());

describe("localBoardStorage", () => {
  it("starts empty", () => {
    stubLocalStorage();
    expect(localBoardStorage.load()).toEqual(EMPTY_BOARD);
  });
  it("starts empty when storage is corrupted", () => {
    stubLocalStorage({ [KEY]: "not json" });
    expect(localBoardStorage.load()).toEqual(EMPTY_BOARD);
  });
  it("turns old Idea/Change/Ask notes into hints and keeps text boxes", () => {
    stubLocalStorage({ [KEY]: JSON.stringify({ ...EMPTY_BOARD, notes: [{ id: "a", intent: "idea" }, { id: "b", intent: "ask" }, { id: "c", intent: "text" }] }) });
    expect(localBoardStorage.load().notes.map((n) => n.intent)).toEqual(["hint", "hint", "text"]);
  });
  it("adds missing removals and history to a very old board", () => {
    stubLocalStorage({ [KEY]: JSON.stringify({ context: "c", strokes: [], notes: [], design: null }) });
    const b = localBoardStorage.load();
    expect(b.context).toBe("c");
    expect(b.removals).toEqual([]);
    expect(b.history).toEqual([]);
  });
  it("round-trips a saved board", () => {
    stubLocalStorage();
    const b = { ...EMPTY_BOARD, context: "keep me" };
    localBoardStorage.save(b);
    expect(localBoardStorage.load().context).toBe("keep me");
  });
  it("does not throw when storage is unavailable", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } });
    expect(() => localBoardStorage.save(EMPTY_BOARD)).not.toThrow();
    expect(localBoardStorage.load()).toEqual(EMPTY_BOARD);
  });
});
