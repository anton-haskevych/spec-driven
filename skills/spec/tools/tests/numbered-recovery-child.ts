import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inspectNumberedPair, type PairReader } from "../launch/numbered-pair-recovery";

const file = join(homedir(), "paired-observation.json");
const reader: PairReader = { async read() { return JSON.parse(readFileSync(file, "utf8")); } };
console.log(JSON.stringify(await inspectNumberedPair(process.argv.slice(2), existsSync(file) ? reader : undefined)));
