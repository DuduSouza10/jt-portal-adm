import { describe, expect, it } from "vitest";
import { idDoYoutube } from "./rules";

describe("E34: link do vídeo", () => {
  it("aceita os formatos do YouTube", () => {
    for (const l of [
      "https://www.youtube.com/watch?v=abcDEF12_-3",
      "https://youtube.com/watch?app=desktop&v=abcDEF12_-3&t=10s",
      "https://m.youtube.com/watch?v=abcDEF12_-3",
      "https://youtu.be/abcDEF12_-3?si=xyz",
      "youtu.be/abcDEF12_-3",
      " https://www.youtube.com/shorts/abcDEF12_-3 ",
      "https://www.youtube.com/embed/abcDEF12_-3",
    ])
      expect(idDoYoutube(l), l).toBe("abcDEF12_-3");
  });
  it("recusa o resto", () => {
    for (const l of ["", "abc", "https://vimeo.com/123", "https://youtube.com.exemplo.com/watch?v=abcDEF12_-3", "https://www.youtube.com/@canal", "https://youtu.be/curto", "javascript:alert(1)"]) expect(idDoYoutube(l), l).toBeNull();
  });
});
