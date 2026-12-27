/** What happened on one day. A split of IBIT and a new CEDEAR ratio on the same day are a single event. */
export interface SplitEvent {
  /** First day traded in the new units, as YYYY-MM-DD in Argentina. */
  date: string;
  /** IBIT shares after and before: '2:1' turns each share into two, '1:1' leaves them as they were. */
  ibit: string;
  /** CEDEAR ratio (CEDEARs:shares) from that day on, even if it did not change. */
  cedearRatio: string;
  /**
   * Lowest and highest price in USD since the previous event, or since the start, in the units before this one.
   * For the CEDEAR, considering both MEP and CCL. They tell which average prices cannot come from before the split.
   */
  priceBefore: Record<'cedear' | 'ibit', readonly [lowest: string, highest: string]>;
}

/** IBIT CEDEAR ratio (CEDEARs:shares) until the first event. */
export const FIRST_CEDEAR_RATIO = '10:1';

/**
 * Splits of IBIT and changes of the CEDEAR ratio, oldest first. Kept by hand: see docs/gateway-deployment.md.
 * They can be added before their date, and start to apply on their own when it comes.
 */
export const SPLITS: SplitEvent[] = [];
