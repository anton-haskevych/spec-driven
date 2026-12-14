import { numberedApproval } from "../launch/numbered-approval";

const [step, ...args] = process.argv.slice(2);
if (step !== "prepare" && step !== "first" && step !== "second") throw Error("unknown step");
console.log(JSON.stringify(await numberedApproval(step, args)));
