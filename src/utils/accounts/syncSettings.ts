import { atomWithStorage } from "jotai/utils";
import { KEEP_RECENT, type KeepLimit } from "./retention";

/**
 * Per-account sync setting, stored in localStorage by `${type}:${name}`.
 * - `keep`: how many of the most recent games the account keeps (null = all).
 * - `fetched`: how deep the last sync fetched (null = all). When `keep` grows past
 *   it, the next sync downloads the newest `keep` games again to fill in the older
 *   ones (games already stored are skipped).
 */
export interface AccountSyncSetting {
    keep: KeepLimit;
    fetched: KeepLimit;
}

export const DEFAULT_SYNC_SETTING: AccountSyncSetting = {
    keep: null,
    fetched: KEEP_RECENT,
};

export const accountSyncSettingsAtom = atomWithStorage<Record<string, AccountSyncSetting>>(
    "account-sync-settings",
    {},
    undefined,
    // The startup sync reads it right away and must not fall back to the default.
    { getOnInit: true },
);

export const accountSyncKey = (type: "lichess" | "chesscom", name: string) =>
    `${type}:${name.toLowerCase()}`;
