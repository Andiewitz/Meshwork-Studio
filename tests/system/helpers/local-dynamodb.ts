/** Guard destructive DynamoDB system fixtures against nonlocal endpoints. */
export function assertLocalDynamoEndpoint(endpoint: string): void {
  const url = new URL(endpoint);
  if (
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "::1"].includes(url.hostname)
  ) {
    throw new Error(
      `DynamoDB system tests require a local HTTP endpoint, got ${url.origin}`,
    );
  }
}
