export type Capability = {value:"supported"|"unsupported"|"unknown";source:"provider-observation"|"operator-confirmed"|"unknown";checkedAt:number;evidence:string};
export type BufferDestination = {channelId:string;organizationId:string;displayName:string;handle:string;accountType:string;profileUrl?:string;disconnected:boolean;locked:boolean;queuePaused:boolean;flagsVerified:boolean;checkedAt:number;firstComment:Capability};
export const DESTINATION_MAX_AGE_MS=15*60*1000;
export const CAPABILITY_MAX_AGE_MS=24*60*60*1000;
export function destinationIdentity(d:Pick<BufferDestination,"channelId"|"organizationId">){return JSON.stringify([d.organizationId,d.channelId]);}
export function destinationHold(d:BufferDestination|null|undefined,requiresComment:boolean,now=Date.now()):string|null{
  if(!d)return "Destination is unverified; refresh Connections.";
  if(now-d.checkedAt>DESTINATION_MAX_AGE_MS||d.checkedAt>now+60000)return "Destination verification is stale; refresh Connections.";
  if(!d.flagsVerified)return "Destination connection flags are unknown.";
  if(d.disconnected)return "Reconnect the destination in Buffer.";
  if(d.locked)return "Destination is locked in Buffer.";
  if(d.queuePaused)return "Destination queue is paused in Buffer.";
  return requiresComment ? firstCommentHold(d.firstComment, now) : null;
}
export function firstCommentHold(comment: Capability, now=Date.now()) {
  if(comment.value!=="supported"||now-comment.checkedAt>CAPABILITY_MAX_AGE_MS)
    return `First-comment entitlement is ${comment.value}; explicitly review a body-link alternative or confirm entitlement.`;
  return null;
}
export function safeLinkedInUrl(value:unknown):string|undefined {try{const url=new URL(String(value));if(url.protocol==="https:"&&["linkedin.com","www.linkedin.com"].includes(url.hostname)&&!url.username&&!url.password)return url.href;}catch{/* unknown URL omitted */}return undefined;}
export const ACTIVE_BUFFER_STATES=["submitted","queued","publishing","cancel-requested","cancel-intent-recorded","provider-draft","needs-review"] as const;
const HOUR = 3_600_000;
/**
 * When the hourly check asks Buffer about a post: first, after the others, or
 * not at all. One that waits only changes when its time comes. Asking about ten
 * of them every hour would use more than twice the requests of a month. One that
 * was taken back is asked about every hour for a day: some never settle, and
 * those would use up the requests of all the others.
 */
export function askTurn(
  state: { status: string; dueAt?: string; lastCheckedAt?: number; lastReadError?: string; cancelRequestedAt?: number },
  /** Its last send: when that was, and for when. */
  send: { at: number; dueAt: number | null } | null,
  now: number,
): "first" | "later" | null {
  const last = state.lastCheckedAt ?? 0;
  // Settled from what is saved, without asking Buffer.
  if (state.status === "cancel-intent-recorded") return "first";
  if (state.status === "cancel-requested" && now - (state.cancelRequestedAt ?? now) < 24 * HOUR) return "first";
  const read = state.dueAt ? Date.parse(state.dueAt) : NaN;
  const due = Number.isNaN(read) ? (send?.dueAt ?? NaN) : read;
  // Its time, and for one that is not just waiting, the moment it was sent.
  const changes = state.status === "queued" || !send ? [due] : [due, send.at];
  // A read that failed is no answer, so it goes on for a while longer.
  const until = (state.lastReadError ? 12 : 6) * HOUR;
  if (changes.some((at) => at <= now && last < at + until)) return "first";
  return now - last >= 23 * HOUR ? "later" : null;
}
export const TERMINAL_BUFFER_STATES=["published","cancelled","removed"] as const;
export function mayApplyDelivery(current:string,next:string):boolean{
  if(current==="removed"||current==="cancelled")return next===current;
  if(current==="published")return next==="published"||next==="removed";
  if(current==="publishing"&&["queued","submitted","provider-draft"].includes(next))return false;
  return true;
}
export class BufferRequestBudgetError extends Error {constructor(public backoffUntil?:number){super("Buffer read budget exhausted; wait for the next explicit check.");}}
export type BufferRequestBudget={
  remaining:number;
  backoffUntil?:number;
  /** Requests made with this budget, counted even when Buffer reports nothing back. */
  requests?:number;
  /** Stop before the 30-day allowance falls below this, so sending keeps working. */
  monthlyReserve?:number;
  observedWindows?:{policy:string;remaining:number;resetsAt:number}[];
};
/** Buffer has called this window "30d" and "3000-in-30days". */
export function monthlyWindow(budget:Pick<BufferRequestBudget,"observedWindows">){
  return budget.observedWindows?.find(w=>/(?:^|\D)30\s?-?d/i.test(w.policy));
}
/** What one finished run learned about Buffer's limits. */
export function pollResult(token: string, budget: BufferRequestBudget) {
  const monthly = monthlyWindow(budget);
  return {
    token,
    backoffUntil: budget.backoffUntil,
    requests: budget.requests ?? 0,
    monthly: monthly && { remaining: monthly.remaining, resetsAt: monthly.resetsAt },
  };
}
/** Count a request before it is sent, also against every limit Buffer last reported. */
export function spendBufferRequest(budget:BufferRequestBudget){
  budget.remaining-=1;
  budget.requests=(budget.requests??0)+1;
  budget.observedWindows=budget.observedWindows?.map(w=>({...w,remaining:Math.max(0,w.remaining-1)}));
}
export function observeBufferRateLimit(response:Response,budget:BufferRequestBudget,now=Date.now()){
  const headers=response.headers;const retry=headers?.get?.("retry-after");
  const seconds=Number(retry);const date=retry?Date.parse(retry):NaN;
  if(retry&&((seconds>0)||Number.isFinite(date)))budget.backoffUntil=Math.max(budget.backoffUntil??0,seconds>0?now+seconds*1000:date);
  const reported:NonNullable<BufferRequestBudget["observedWindows"]>=[];
  for(const policy of (headers?.get?.("ratelimit")??"").split(/,\s*(?=")/)){const remaining=policy.match(/(?:^|;)\s*r\s*=\s*(\d+)/);const reset=policy.match(/(?:^|;)\s*t\s*=\s*(\d+)/);if(remaining){reported.push({policy:policy.match(/"([^"]+)"/)?.[1]??"unknown",remaining:Number(remaining[1]),resetsAt:now+Number(reset?.[1]??0)*1000});budget.remaining=Math.min(budget.remaining,Number(remaining[1]));if(Number(remaining[1])===0&&reset)budget.backoffUntil=Math.max(budget.backoffUntil??0,now+Number(reset[1])*1000);}}
  // A window this answer does not mention keeps its counted-down number. When a
  // reserve must be kept, a repeated old number does not give requests back.
  const before=budget.observedWindows??[];
  if(reported.length)budget.observedWindows=[...before.filter(w=>!reported.some(r=>r.policy===w.policy)),...reported.map(r=>{
    const old=budget.monthlyReserve===undefined?undefined:before.find(w=>w.policy===r.policy&&w.resetsAt>now);
    return old?{...r,remaining:Math.min(r.remaining,old.remaining)}:r;
  })];
  const monthly=monthlyWindow(budget);
  if(monthly&&budget.monthlyReserve!==undefined)budget.remaining=Math.min(budget.remaining,monthly.remaining-budget.monthlyReserve);
  if(response.status===429){budget.remaining=0;budget.backoffUntil=Math.max(budget.backoffUntil??0,now+60000);}
}
