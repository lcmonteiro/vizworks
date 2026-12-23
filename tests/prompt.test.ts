import { describe, expect, it } from "vitest";
import { describeBoard, describeForNaming, DESIGN_INSTRUCTIONS, JSON_FORMAT } from "../src/domain/prompt";
import type { DesignRequest } from "../src/domain/types";

const base = { width: 800, height: 600, brief: "", notes: [], removals: [], image: "x", previous: null } as unknown as DesignRequest;
const note = (o: object) => ({ id: "i", n: 1, x: 10, y: 20, text: "hello", intent: "hint", ...o });

describe("describeBoard", () => {
  it("states the image size and that there are no items", () => {
    const t = describeBoard(base);
    expect(t).toContain("W=800, H=600");
    expect(t).toContain("There are no text items on the board.");
  });
  it("includes the board instructions only when present", () => {
    expect(describeBoard(base)).not.toContain("Instructions for this board");
    expect(describeBoard({ ...base, brief: "  A bakery site, playful  " })).toContain("Instructions for this board (standing context and expectations; apply them to every change): A bakery site, playful");
  });
  it("describes text boxes and hints, with typography and area", () => {
    const t = describeBoard({ ...base, notes: [note({ intent: "text", typography: "bold serif" }), note({ n: 2, area: { x: 1, y: 2, w: 3, h: 4 }, text: " " })] } as never);
    expect(t).toContain("#1 [TEXT] at (10, 20) (typography: bold serif): hello");
    expect(t).toContain("#2 [HINT] over the area x 1..4, y 2..6: (empty)");
  });
  it("says what a hint points at", () => {
    const t = describeBoard({ ...base, notes: [note({ target: { id: "logo", tag: "circle", parent: "hdr", snippet: "<circle/>" } })] } as never);
    expect(t).toContain('points at element id="logo" (<circle> , inside group "hdr")'.replace("> ,", ">,"));
  });
  it("lists erased elements to remove", () => {
    expect(describeBoard({ ...base, removals: [{ id: "a", tag: "rect", snippet: "<rect/>" }] } as never)).toContain('REMOVE them):\n- id="a" (<rect>): <rect/>');
  });
  it("handles the previous design and the patching rule", () => {
    const previous = { svg: "<svg id='p'/>", x: 1, y: 2, w: 3, h: 4 };
    const patch = describeBoard({ ...base, previous, patchable: true } as never);
    expect(patch).toContain("drawn in the image at x=1, y=2, w=3, h=4");
    expect(patch).toContain("<svg id='p'/>");
    expect(patch).toContain("Patching is allowed");
    expect(describeBoard({ ...base, previous, patchable: false } as never)).toContain("Patching is NOT allowed");
    expect(describeBoard(base)).not.toContain("Patching");
  });
  it("asks for an earlier commit to be applied again", () => {
    const replay = { summary: "Coloured the box", misfits: ["box is not there"], changes: [{ id: "box", parent: "", before: "<rect/>", after: "<rect fill='red'/>" }] };
    const t = describeBoard({ ...base, image: null, previous: { svg: "<svg/>", x: 0, y: 0, w: 1, h: 1 }, patchable: true, replay } as never);
    expect(t).toContain("APPLY AN EARLIER COMMIT AGAIN");
    expect(t).toContain("from: <rect/>");
    expect(t).toContain("box is not there");
    expect(t).not.toContain("No image is attached");
  });
  it("warns when no image is attached", () => {
    expect(describeBoard({ ...base, image: undefined } as never)).toContain("No image is attached");
  });
});

describe("prompt constants", () => {
  it("keep the output contract the parser relies on", () => {
    for (const k of ['"svg"', '"patch"', '"summary"', '"answers"']) {
      expect(DESIGN_INSTRUCTIONS).toContain(k);
      expect(JSON_FORMAT).toContain(k);
    }
  });
});

describe("describeForNaming", () => {
  it("summarises the board, keeping the last 8 commits and cutting a long SVG", () => {
    const history = Array.from({ length: 10 }, (_, i) => ({ summary: `c${i}` }));
    const t = describeForNaming({ name: "N", context: "ctx", notes: [{ text: "hi", intent: "hint" }, { text: " ", intent: "text" }], design: { summary: "S", svg: "z".repeat(7000) }, history });
    expect(t).toContain("Current name: N");
    expect(t).toContain("Current brief: ctx");
    expect(t).toContain("- [hint] hi");
    expect(t).not.toContain("[text]");
    expect(t).not.toContain("- c1\n");
    expect(t).toContain("- c9");
    expect(t).toContain("z".repeat(6000));
    expect(t).not.toContain("z".repeat(6001));
  });
  it("copes with an empty board", () => {
    const t = describeForNaming({ context: "", notes: [], design: null });
    expect(t).toContain("Current name: (none)");
    expect(t).toContain("The board has no design yet.");
  });
});
