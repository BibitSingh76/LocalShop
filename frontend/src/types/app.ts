/** Application-level runtime metadata exposed via AppContext. */
export interface AppContextValue {
  appName: string;
  apiBaseUrl: string;
  isReady: boolean;
}
