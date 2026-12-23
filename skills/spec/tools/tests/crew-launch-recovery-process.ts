// The launcher that dies. It exits in the middle of sending a message, with every launch below unfinished.
import { join } from "node:path";
import { interruptPreparation } from "./crew-preparation";
import { stopUnsentLaunches } from "./crew-unsent";

const root = process.argv[2]!;
await stopUnsentLaunches(join(root, "unsent"));
await interruptPreparation(root);
