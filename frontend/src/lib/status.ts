import * as React from "react";

export type Status = {
  has_data: boolean;
  source: string | null;
  last_sync: string | null;
  range: [string, string] | null;
  counts: { activities: number; runs: number; days: number; pending: number };
  recomputing: boolean;
  settings: Record<string, any>;
  garmin: Record<string, any>;
};

export const StatusContext = React.createContext<{ status?: Status; reload: () => void }>({ reload: () => {} });
