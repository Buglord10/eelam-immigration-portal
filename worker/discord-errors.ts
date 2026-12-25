/** Error thrown for any failed Discord API operation. `status` 0 means a configuration or network failure. */
export class DiscordError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: number,
    /** Explicit retry hint. When omitted, 0/429/5xx are treated as retryable. */
    public retryable?: boolean,
  ) {
    super(message);
    this.name = 'DiscordError';
  }
}

/**
 * Errors that are worth retrying automatically (rate limits, network failures,
 * transient 5xx). Configuration mistakes (missing role mapping, missing token,
 * missing membership, missing permissions) are not retried automatically: an
 * officer fixes the cause and uses "Retry sync".
 */
export function isRetryableDiscordError(error: unknown): boolean {
  if (!(error instanceof DiscordError)) return true;
  if (error.retryable !== undefined) return error.retryable;
  return error.status === 0 || error.status === 429 || error.status >= 500;
}
