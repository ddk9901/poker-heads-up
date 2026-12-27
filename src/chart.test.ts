import { describe, expect, it } from "vitest";
import { chartHtml, handAt, type StackHistory } from "./chart";

describe("stack chart", () => {
  const history: StackHistory = [[400, 400], [420, 380], [390, 410]];

  it("finds the nearest played hand", () => {
    expect(handAt(history, 0)).toBe(0);
    expect(handAt(history, 1)).toBe(2);
    const long: StackHistory = Array.from({ length: 41 }, () => [400, 400]);
    expect(handAt(long, 1)).toBe(40);
  });

  it("lists every hand with the player's change", () => {
    const html = chartHtml(history, 1, true);
    expect(html).toContain("<td>21,000</td><td>19,000</td><td>+1,000</td>");
    expect(html).toContain("<td>19,500</td><td>20,500</td><td>−1,500</td>");
    expect(html).toContain("あなたの増減 +1,000");
  });
});
