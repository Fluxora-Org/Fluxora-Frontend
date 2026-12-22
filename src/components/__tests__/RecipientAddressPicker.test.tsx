import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RecipientAddressPicker from "../RecipientAddressPicker";
import {
  ADDRESS_BOOK_STORAGE_KEY,
  MAX_ADDRESS_BOOK_FILE_BYTES,
  addAddressBookEntry,
  readAddressBook,
} from "../../lib/addressBook";
import {
  ACCOUNT_BROWSER_STORAGE_CLEARED_EVENT,
  removeBrowserStorage,
} from "../../lib/browserStorage";

const ADDRESS = "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN";

function openAddressBookManager() {
  fireEvent.click(
    screen.getByRole("button", { name: /manage saved recipients/i }),
  );
}

function uploadAddressBook(file: File) {
  fireEvent.change(screen.getByLabelText("Import address book JSON"), {
    target: { files: [file] },
  });
}

function validAddressBookFile(label = "Imported") {
  const json = JSON.stringify({
    version: 1,
    data: [{ address: ADDRESS, label }],
  });
  return new File([json], "book.json", { type: "application/json" });
}

function PickerHarness() {
  const [value, setValue] = useState("");
  return (
    <RecipientAddressPicker
      id="recipient-address"
      value={value}
      onRecipientChange={setValue}
    />
  );
}

beforeEach(() => {
  localStorage.clear();
  window.dispatchEvent(new Event(ACCOUNT_BROWSER_STORAGE_CLEARED_EVENT));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.dispatchEvent(new Event(ACCOUNT_BROWSER_STORAGE_CLEARED_EVENT));
});

describe("RecipientAddressPicker", () => {
  it("adds, renames, and deletes a labeled recipient without rendering label markup", () => {
    render(<PickerHarness />);
    const input = screen.getByRole("combobox", { name: "" });
    fireEvent.change(input, { target: { value: ADDRESS } });
    fireEvent.click(
      screen.getByRole("button", { name: /save this recipient with a label/i }),
    );

    fireEvent.change(screen.getByLabelText(/label for this address/i), {
      target: { value: "<img src=x>" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save recipient/i }));

    expect(screen.getAllByText("<img src=x>").length).toBeGreaterThan(0);
    expect(document.querySelector("img")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /rename <img src=x>/i }));
    fireEvent.change(screen.getByRole("textbox", { name: /rename <img src=x>/i }), {
      target: { value: "Operations" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save label/i }));
    expect(screen.getAllByText("Operations").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /delete operations/i }));
    expect(screen.queryAllByText("Operations")).toHaveLength(0);
  });

  it("selects saved recipients with the keyboard and ignores selection keys during IME composition", () => {
    addAddressBookEntry(ADDRESS, "Payroll");
    render(<PickerHarness />);
    const input = screen.getByRole("combobox", { name: "" });

    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: "ArrowDown", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(input).toHaveValue("");

    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue(ADDRESS);
    expect(within(screen.getByRole("listbox", { hidden: true })).queryAllByRole("option"))
      .toHaveLength(0);
  });

  it("rejects an oversized address book file before reading it", async () => {
    render(<PickerHarness />);
    openAddressBookManager();

    const file = validAddressBookFile();
    const text = vi.fn(async () => "");
    Object.defineProperty(file, "size", {
      value: MAX_ADDRESS_BOOK_FILE_BYTES + 1,
    });
    Object.defineProperty(file, "text", { value: text });

    uploadAddressBook(file);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "This file is too large to be a Fluxora address book.",
    );
    expect(text).not.toHaveBeenCalled();
  });

  it("rejects malformed import files", async () => {
    render(<PickerHarness />);
    openAddressBookManager();

    uploadAddressBook(
      new File(["{not valid json"], "book.json", {
        type: "application/json",
      }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The selected file is not valid JSON.");
  });

  it("imports a valid address book and announces success", async () => {
    render(<PickerHarness />);
    openAddressBookManager();

    uploadAddressBook(validAddressBookFile("Imported"));

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Address book imported.");
    expect(screen.getAllByText("Imported").length).toBeGreaterThan(0);
    expect(readAddressBook()).toEqual([
      { address: ADDRESS, label: "Imported" },
    ]);
  });

  it("announces when imports cannot be persisted because storage is unavailable", async () => {
    render(<PickerHarness />);
    openAddressBookManager();

    const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("Storage is blocked");
    });

    try {
      uploadAddressBook(validAddressBookFile("Session only"));

      const status = await screen.findByRole("status");
      expect(status).toHaveTextContent(
        "Address book imported for this session; browser storage is unavailable.",
      );
      expect(screen.getAllByText("Session only").length).toBeGreaterThan(0);
      expect(localStorage.getItem(ADDRESS_BOOK_STORAGE_KEY)).toBeNull();
    } finally {
      setItem.mockRestore();
      removeBrowserStorage(ADDRESS_BOOK_STORAGE_KEY, localStorage);
    }
  });

  it("exports the saved address book as JSON", () => {
    addAddressBookEntry(ADDRESS, "Payroll");
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const createObjectURL = vi.fn(() => "blob:address-book");
    const revokeObjectURL = vi.fn();
    const originalCreateObjectURL = Object.getOwnPropertyDescriptor(
      URL,
      "createObjectURL",
    );
    const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(
      URL,
      "revokeObjectURL",
    );
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });

    try {
      render(<PickerHarness />);
      openAddressBookManager();
      fireEvent.click(screen.getByRole("button", { name: "Export JSON" }));

      expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
      expect(anchorClick).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:address-book");
      expect(screen.getByRole("status")).toHaveTextContent(
        "Address book exported.",
      );
    } finally {
      anchorClick.mockRestore();
      if (originalCreateObjectURL) {
        Object.defineProperty(URL, "createObjectURL", originalCreateObjectURL);
      } else {
        Reflect.deleteProperty(URL, "createObjectURL");
      }
      if (originalRevokeObjectURL) {
        Object.defineProperty(URL, "revokeObjectURL", originalRevokeObjectURL);
      } else {
        Reflect.deleteProperty(URL, "revokeObjectURL");
      }
    }
  it("defers object URL revocation when exporting the address book JSON", () => {
    vi.useFakeTimers();

    const createObjectURL = vi.fn().mockReturnValue("blob:mock-address-book");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });

    let capturedAnchor: HTMLAnchorElement | null = null;
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = realCreateElement(tag);
      if (tag === "a") {
        capturedAnchor = el as HTMLAnchorElement;
        el.click = vi.fn();
      }
      return el;
    });

    addAddressBookEntry(ADDRESS, "Treasury");
    render(<PickerHarness />);

    fireEvent.click(
      screen.getByRole("button", { name: /manage saved recipients/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: /export json/i }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(capturedAnchor).not.toBeNull();
    expect(capturedAnchor!.download).toBe("fluxora-address-book.json");
    expect(capturedAnchor!.click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-address-book");
  });
});
