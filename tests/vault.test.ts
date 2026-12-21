import { describe, expect, it } from "vitest";
import { fileNameFor, snakeCase } from "../src/state/vault";

describe("vault file names", () => {
  it("uses the board name in snake case", () => {
    expect(snakeCase("My Board: v2")).toBe("my_board_v2");
    expect(snakeCase("  Café  Ideas! ")).toBe("cafe_ideas");
    expect(snakeCase("???")).toBe("untitled_board");
    expect(fileNameFor("Untitled board")).toBe("untitled_board.vizworks.json");
  });
});
