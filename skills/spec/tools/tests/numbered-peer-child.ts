import { readNumberedPeer } from "../launch/numbered-peer";

console.log(JSON.stringify(await readNumberedPeer(process.argv.slice(2))));
