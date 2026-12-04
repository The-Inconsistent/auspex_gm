export const ADMIN_TABS = ["USERS", "GAMES"] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];
