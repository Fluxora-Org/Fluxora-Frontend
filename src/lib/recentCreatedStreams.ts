export interface RecentCreatedStream {
  streamId: string;
  streamUrl: string;
  createdAt: string;
}

export function rememberCreatedStream(
  stream: Omit<RecentCreatedStream, "createdAt">,
): RecentCreatedStream {
  return { ...stream, createdAt: new Date().toISOString() };
}
