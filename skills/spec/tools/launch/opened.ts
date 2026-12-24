// What became of a new session, in one line for whoever asked for it.
export interface Opened {
  line: string;
  // Nothing opened and nothing will, so its place can be given back.
  notStarted?: string;
}
