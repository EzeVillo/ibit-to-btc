/** Text of a failure for the logs. */
export const errorReason = (error: unknown): string => error instanceof Error ? error.message : 'Unknown error';
