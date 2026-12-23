import { type CodexInstallationReader } from "../codex/installation";
import { type ManagedReaderDeps } from "../codex/managed";
import { type ClaudeCaptureDeps } from "./active-capture";

export interface ClaudePairedDeps {
  capture: ClaudeCaptureDeps;
  managed: ManagedReaderDeps;
  codex: CodexInstallationReader;
}

