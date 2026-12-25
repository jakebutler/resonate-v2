import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { writtenLaterWords } from "@/lib/feed/words";
import type { Job } from "./useWriting";

const FEW = 60;
const startOf = (note: string) => (note.trim().length > FEW ? `${note.trim().slice(0, FEW).trimEnd()}…` : note.trim());

/** Lets go of a draft that was not written. A typed note goes with it, so the owner reads which one first: two notices can look alike. */
function LetGo({ name, title, note, onForget }: { name: string; title: string; note: string; onForget: () => void }) {
  const [asking, setAsking] = useState(false);
  return <>
    <Button size="sm" variant="ghost" onClick={note ? () => setAsking(true) : onForget}>{name}</Button>
    <Dialog open={asking} onOpenChange={setAsking}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Throw this note away?</DialogTitle>
          <DialogDescription>{title ? `You typed it for a post about “${title}”. ` : ""}It cannot be brought back.</DialogDescription>
        </DialogHeader>
        <p tabIndex={0} className="max-h-64 overflow-y-auto rounded-control bg-rs-sunken p-3 break-words whitespace-pre-wrap">{note}</p>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setAsking(false)}>Keep it</Button>
          <Button onClick={onForget}>Throw it away</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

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
      <LetGo name="Throw it away" title={job.title} note={job.left.note!.trim()} onForget={onForget} />
    </>}>You typed “{startOf(job.left.note!)}” for a post{job.title && ` about “${job.title}”`}, and did not order it. It is kept until you leave this page.</Notice>;
    case "writing": return <Notice title={account}>{draft} is being written. This can take a minute or two.</Notice>;
    case "written": return <Notice tone="success" title={account} action={onRead && <Button size="sm" variant="secondary" onClick={onRead}>Read it</Button>}>
      {writtenLaterWords({ title: job.title, wanted: job.args.day, dated: job.dated })}</Notice>;
    default: {
      const unclear = job.state === "unclear";
      const { note } = job.args;
      const edited = job.left?.note?.trim();
      return <Notice tone="attention" title={account} action={<>
        {unclear ? <Button size="sm" variant="secondary" onClick={onAgain}>Try again</Button>
          : onReopen && <Button size="sm" variant="secondary" onClick={onReopen}>Open it again</Button>}
        <LetGo name="Leave it" title={edited ? job.leftTitle ?? "" : job.title} note={edited || note.trim()} onForget={onForget} />
      </>}>{draft}{note.trim() && `, with your note “${startOf(note)}”`}: {job.problem}
        {job.left?.changed && " You changed something in its form after that. It is kept until you leave this page."}</Notice>;
    }
  }
}
