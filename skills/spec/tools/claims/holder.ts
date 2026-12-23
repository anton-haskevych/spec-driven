// The person and machine that hold a claim.
export interface Holder {
  user: string;
  host: string;
}

export function sameHolder(first: Holder, second: Holder): boolean {
  return first.host === second.host && first.user === second.user;
}

export function remoteHolderName(remote: { holder: Holder; claim: { sessionName?: string } }): string {
  const who = `${remote.holder.user}@${remote.holder.host}`;
  return remote.claim.sessionName ? `${who} (${remote.claim.sessionName})` : who;
}
