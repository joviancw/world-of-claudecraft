/** Rows per page of the friend-award inbox and realm activity feeds (oldest first). The server
 *  SQL and the client catch-up loop both read this, so a full page means "ask for more". */
export const CUSTOM_AWARD_FEED_PAGE_SIZE = 50;
