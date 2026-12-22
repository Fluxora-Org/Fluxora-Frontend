import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadBlob } from "../downloadBlob";

describe("downloadBlob", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("clicks a hidden anchor and defers URL revocation by 1000 ms", () => {
    vi.useFakeTimers();

    const createObjectURL = vi.fn().mockReturnValue("blob:mock-download-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });

    let capturedAnchor: HTMLAnchorElement | null = null;
    let wasConnectedDuringClick = false;
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = realCreateElement(tag);
      if (tag === "a") {
        capturedAnchor = el as HTMLAnchorElement;
        el.click = vi.fn(() => {
          wasConnectedDuringClick = document.body.contains(el);
        });
      }
      return el;
    });

    const blob = new Blob(["hello"], { type: "text/plain" });
    downloadBlob(blob, "example.txt");

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(capturedAnchor).not.toBeNull();
    expect(capturedAnchor!.href).toBe("blob:mock-download-url");
    expect(capturedAnchor!.download).toBe("example.txt");
    expect(capturedAnchor!.style.display).toBe("none");
    expect(capturedAnchor!.click).toHaveBeenCalledTimes(1);
    expect(wasConnectedDuringClick).toBe(true);
    expect(document.body.contains(capturedAnchor)).toBe(false);

    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(999);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-download-url");
  });
});
