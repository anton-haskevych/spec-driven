import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { writerInstance } from "../core/writer-instance";
import { sameSession } from "./identity";
import type { SessionRef } from "./sessions";
import type { WriterContext, WriterInstallation } from "./writer-contract";

interface Scope {
  common: string;
  originKey: string;
  spec: string;
  generation: string;
  controller: SessionRef;
  binding: string;
  provision: string[][];
  installations: [WriterInstallation];
}

// This floor can never be opened by ordinary activation, rollback or a paired writer.
export class ExclusiveWriter {
  readonly #instance: string[];
  readonly #scope: Scope;
  readonly #text: string;
  readonly #file: string;
  readonly #current: () => boolean;

  private constructor(scope: Scope, file: string, text: string, current: () => boolean) {
    this.#instance = writerInstance(file);
    this.#scope = structuredClone(scope);
    this.#file = file;
    this.#text = text;
    this.#current = current;
  }

  static bytes(scope: Scope) { return JSON.stringify({ schemaVersion: 2, ...scope }); }

  static read(scope: Scope, current: () => boolean) {
    const { installations, controller, common } = scope;
    if (installations.length !== 1 || !isDeepStrictEqual(installations[0].source, controller.source)
      || !controller.id || !scope.binding || !scope.spec || !scope.provision.length
      || realpathSync.native(stateDirIn(common)) !== stateDirIn(common)) return;
    const file = stateDirIn(scope.common, "writer-floor.json");
    const text = ExclusiveWriter.bytes(scope);
    if (realpathSync.native(file) !== file || lstatSync(file).nlink !== 1) return;
    const floor = new ExclusiveWriter(scope, file, text, current);
    if (floor.current()) return floor;
  }

  get spec() { return this.#scope.spec; }
  get generation() { return this.#scope.generation; }
  get installations() { return structuredClone(this.#scope.installations); }
  get enrollment() { return { generation: this.generation, instance: [...this.#instance] }; }

  current() {
    try {
      return this.#current() && isDeepStrictEqual(writerInstance(this.#file), this.#instance)
        && readIfPresent(this.#file) === this.#text;
    } catch { return false; }
  }

  static permits(writer: ExclusiveWriter, ctx: WriterContext, origin: string | undefined, directory: string) {
    if (!(#scope in writer)) return false;
    const { controller, installations, originKey, common, spec } = writer.#scope;
    const { own, crewWriter } = ctx;
    const { source, candidate } = installations[0];
    const assigned = crewWriter?.handle.reservation;
    if (!isDeepStrictEqual(installations, ctx.installations) || !isDeepStrictEqual(source, own.source)
      || origin !== originKey || directory !== stateDirIn(common)
      || candidate.root !== realpathSync(join(import.meta.dir, "../../../.."))) return false;
    if (assigned ? assigned.target.spec !== spec || assigned.revision !== candidate.revision
      : !sameSession(controller, own) || join(ctx.projectDir, ".git") !== common) return false;
    const observed = ctx.inspectCandidate(candidate.root);
    return observed.ok && isDeepStrictEqual(observed.value, candidate) && writer.current();
  }
}
