import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { writtenLaterWords } from "@/lib/feed/words";
import type { Job } from "./useWriting";

const FEW = 60;
const startOf = (note: string) => (note.trim().length > FEW ? `${note.trim().slice(0, FEW).trimEnd()}…` : note.trim());

/** What became of a draft, or of a note for one, whose own form is not open any more. */
export function JobNotice({ job, account, onAgain, onForget, onRead, onReopen }: {
  job: Job;
  /** Whose draft it is, when another account is on the screen. */
  account?: string;
  onAgain: () => void; onForget: () => void;
  onRead?: () => void; onReopen?: () => void;
}) {
  const draft = `The draft about “${job.title}”`;
  switch (job.state) {
    case "unsent": return <Notice title={account} action={<>
      {onReopen && <Button size="sm" variant="secondary" onClick={onReopen}>Go on writing</Button>}
      <Button size="sm" variant="ghost" onClick={onForget}>Throw it away</Button>
    </>}>You typed “{startOf(job.left.note!)}” for a post{job.title && ` about “${job.title}”`}, and did not order it. It is kept until you leave this page.</Notice>;
    case "writing": return <Notice title={account}>{draft} is being written. This can take a minute or two.</Notice>;
    case "written": return <Notice tone="success" title={account} action={onRead && <Button size="sm" variant="secondary" onClick={onRead}>Read it</Button>}>
      {writtenLaterWords({ title: job.title, wanted: job.args.day, dated: job.dated })}</Notice>;
    default: {
      const unclear = job.state === "unclear";
      const { note } = job.args;
      return <Notice tone="attention" title={account} action={<>
        {unclear ? <Button size="sm" variant="secondary" onClick={onAgain}>Try again</Button>
          : onReopen && <Button size="sm" variant="secondary" onClick={onReopen}>Open it again</Button>}
        <Button size="sm" variant="ghost" onClick={onForget}>Leave it</Button>
      </>}>{draft}{note.trim() && `, with your note “${startOf(note)}”`}: {job.problem}
        {job.left?.changed && " You changed something in its form after that. It is kept until you leave this page."}</Notice>;
    }
  }
}
