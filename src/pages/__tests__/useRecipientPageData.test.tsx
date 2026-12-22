import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamRecord } from "../../data/streamRecords";

const ADDRESS = "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN";

const mockRefetch = vi.fn();

const mockRecipientStreams: {
  streams: StreamRecord[];
  loading: boolean;
  error: string | null;
  retryCount: number;
  refetch: ReturnType<typeof vi.fn>;
} = {
  streams: [],
  loading: false,
  error: null,
  retryCount: 0,
  refetch: mockRefetch,
};

vi.mock("../../components/treasuryOverviewPage/useTreasury", () => ({
  useRecipientStreams: () => mockRecipientStreams,
}));

import { useRecipientPageData } from "../useRecipientPageData";

function makeStream(overrides: Partial<StreamRecord> = {}): StreamRecord {
  return {
    id: "1",
    name: "Engineering Grant",
    recipientName: "Alice",
    recipientAddress: ADDRESS,
    treasuryName: "Protocol Treasury",
    treasuryAddress: ADDRESS,
    asset: "USDC",
    status: "Active",
    monthlyRate: 5000,
    depositAmount: 20000,
    streamedAmount: 10000,
    withdrawableAmount: 4000,
    remainingAmount: 10000,
    progress: 50,
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    summary: "Test stream",
    health: "Healthy",
    healthNote: "",
    auditNote: "",
    tags: [],
    timeline: [],
    ...overrides,
  };
}

describe("useRecipientPageData", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockRecipientStreams.streams = [];
    mockRecipientStreams.loading = false;
    mockRecipientStreams.error = null;
    mockRecipientStreams.retryCount = 0;
    mockRefetch.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("demo mode OFF", () => {
    beforeEach(() => {
      vi.stubEnv("VITE_DEMO_MODE", "false");
    });

    it("computes real totals when live streams are present", () => {
      mockRecipientStreams.streams = [
        makeStream({
          id: "1",
          status: "Active",
          streamedAmount: 10000,
          withdrawableAmount: 4000,
        }),
        makeStream({
          id: "2",
          status: "Paused",
          streamedAmount: 5000,
          withdrawableAmount: 1500,
        }),
      ];

      const { result } = renderHook(() =>
        useRecipientPageData({ address: ADDRESS, connected: true }),
      );

      expect(result.current.hasLiveStreams).toBe(true);
      expect(result.current.hasStreams).toBe(true);
      expect(result.current.balance).toBe(5500);
      expect(result.current.activeStreams).toBe(1);
      expect(result.current.totalAccrued).toBe(15000);
      expect(result.current.totalWithdrawn).toBe(9500);
      expect(result.current.error).toBeNull();
    });

    it("returns zero totals and hasStreams=false when streams are empty", () => {
      mockRecipientStreams.streams = [];

      const { result } = renderHook(() =>
        useRecipientPageData({ address: ADDRESS, connected: true }),
      );

      expect(result.current.hasLiveStreams).toBe(false);
      expect(result.current.hasStreams).toBe(false);
      expect(result.current.balance).toBe(0);
      expect(result.current.activeStreams).toBe(0);
      expect(result.current.totalAccrued).toBe(0);
      expect(result.current.totalWithdrawn).toBe(0);
      expect(result.current.error).toBeNull();
    });

    it("exposes error with zero totals and hasStreams=false on fetch error", () => {
      mockRecipientStreams.streams = [];
      mockRecipientStreams.error = "Failed to load streams";

      const { result } = renderHook(() =>
        useRecipientPageData({ address: ADDRESS, connected: true }),
      );

      expect(result.current.hasLiveStreams).toBe(false);
      expect(result.current.hasStreams).toBe(false);
      expect(result.current.balance).toBe(0);
      expect(result.current.activeStreams).toBe(0);
      expect(result.current.totalAccrued).toBe(0);
      expect(result.current.totalWithdrawn).toBe(0);
      expect(result.current.error).toBe("Failed to load streams");
    });
  });

  describe("demo mode ON", () => {
    beforeEach(() => {
      vi.stubEnv("VITE_DEMO_MODE", "true");
    });

    it("uses real totals when live streams are present", () => {
      mockRecipientStreams.streams = [
        makeStream({
          id: "1",
          status: "Active",
          streamedAmount: 8000,
          withdrawableAmount: 3000,
        }),
      ];

      const { result } = renderHook(() =>
        useRecipientPageData({ address: ADDRESS, connected: true }),
      );

      expect(result.current.hasLiveStreams).toBe(true);
      expect(result.current.hasStreams).toBe(true);
      expect(result.current.balance).toBe(3000);
      expect(result.current.activeStreams).toBe(1);
      expect(result.current.totalAccrued).toBe(8000);
      expect(result.current.totalWithdrawn).toBe(5000);
      expect(result.current.error).toBeNull();
    });

    it("falls back to demo figures when streams are empty", () => {
      mockRecipientStreams.streams = [];

      const { result } = renderHook(() =>
        useRecipientPageData({ address: ADDRESS, connected: true }),
      );

      expect(result.current.hasLiveStreams).toBe(false);
      expect(result.current.hasStreams).toBe(true);
      expect(result.current.balance).toBe(22600);
      expect(result.current.activeStreams).toBe(2);
      expect(result.current.totalAccrued).toBe(43250);
      expect(result.current.totalWithdrawn).toBe(20650);
      expect(result.current.error).toBeNull();
    });

    it("exposes error with zero totals and does not mix in demo figures on error", () => {
      mockRecipientStreams.streams = [];
      mockRecipientStreams.error = "RPC unavailable";

      const { result } = renderHook(() =>
        useRecipientPageData({ address: ADDRESS, connected: true }),
      );

      expect(result.current.hasLiveStreams).toBe(false);
      expect(result.current.hasStreams).toBe(false);
      expect(result.current.balance).toBe(0);
      expect(result.current.activeStreams).toBe(0);
      expect(result.current.totalAccrued).toBe(0);
      expect(result.current.totalWithdrawn).toBe(0);
      expect(result.current.error).toBe("RPC unavailable");
    });
  });

  describe("refetch", () => {
    it("awaits recipientStreams.refetch() without artificial delay", async () => {
      let resolveRefetch!: () => void;
      mockRefetch.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveRefetch = resolve;
          }),
      );

      const { result } = renderHook(() =>
        useRecipientPageData({ address: ADDRESS, connected: true }),
      );

      let refetchPromise!: Promise<void>;
      act(() => {
        refetchPromise = result.current.refetch();
      });

      expect(result.current.pageRefetchState).toBe("retrying");
      expect(mockRefetch).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveRefetch();
        await refetchPromise;
      });

      expect(result.current.pageRefetchState).toBe("idle");
    });
  });
});
