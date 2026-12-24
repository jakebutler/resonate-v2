import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { writtenLaterWords } from "@/lib/feed/words";
import type { Job } from "./useWriting";

/** What became of a draft whose own form is not open any more. */
export function JobNotice({ job, account, onAgain, onForget, onRead, onReopen }: {
  job: Job;
  /** Whose draft it is, when another account is on the screen. */
  account?: string;
  onAgain: () => void; onForget: () => void;
  onRead?: () => void; onReopen?: () => void;
}) {
  const draft = `The draft about “${job.title}”`;
  switch (job.state) {
    case "writing": return <Notice title={account}>{draft} is being written. This can take a minute or two.</Notice>;
    case "written": return <Notice tone="success" title={account} action={onRead && <Button size="sm" variant="secondary" onClick={onRead}>Read it</Button>}>
      {writtenLaterWords({ title: job.title, wanted: job.args.day, dated: job.dated })}</Notice>;
    default: {
      const unclear = job.state === "unclear";
      return <Notice tone="attention" title={account} action={<>
        {unclear ? <Button size="sm" variant="secondary" onClick={onAgain}>Try again</Button>
          : onReopen && <Button size="sm" variant="secondary" onClick={onReopen}>Open it again</Button>}
        <Button size="sm" variant="ghost" onClick={onForget}>Leave it</Button>
      </>}>{draft}: {job.problem}</Notice>;
    }
  }
}
