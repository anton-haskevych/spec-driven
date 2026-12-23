// Told about each move of the branch being pushed: before it is sent, and when origin turned it down.
export interface PushWatch {
  before(from: string, to: string): void;
  refused(from: string, to: string): void;
}
