/** Whether `/accounts?view=…` shows the accounts themselves instead of the stats. */
export const isManagingAccounts = (view?: string) => view === "manage" || view === "add";
