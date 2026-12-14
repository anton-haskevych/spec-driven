import { bindBoardInvocation, boardWriterSelection } from "./board-invocation";
import { bindBoardWriter } from "./paired-board-writer";

export const nativeJoinPorts = { bindBoardInvocation, boardWriterSelection, bindBoardWriter };
export type JoinPorts = typeof nativeJoinPorts;
