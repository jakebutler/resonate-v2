"use client";
import { useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useSave } from "./useSave";

/** Stands where an archived post is opened. Nothing else can be done with it until it is back. */
export function ArchivedPost({ postId, canEdit = true, blocked = false, editing = false, onBusy }: {
  postId: Id<"v2Posts">; canEdit?: boolean; blocked?: boolean; onBusy?: (busy: boolean) => void;
  /** Its editor was open, and is hidden behind this. */
  editing?: boolean;
}) {
  const restore = useMutation(api.postArchive.restore);
  const { busy, problem, save } = useSave(onBusy);
  return <Notice title="This post is archived" action={canEdit &&
    <Button size="sm" variant="secondary" loading={busy} disabled={blocked} onClick={() => void save(() => restore({ postId }))}>Restore</Button>}>
    It stays out of your queue and is not sent, until {canEdit ? "you restore it" : "an editor restores it"}.
    {editing && " Changes you did not save come back with it, unless you open another post first."}
    {problem && <span role="alert" className="block text-rs-danger">{problem}</span>}
  </Notice>;
}

/**
 * An editor, or the notice above when its post is archived. One that was open
 * is only hidden, so what was typed in it comes back together with the post.
 */
export function UnlessArchived({ postId, archived, className, children }: {
  postId: Id<"v2Posts">; archived: boolean; className?: string; children: ReactNode;
}) {
  const [opened, setOpened] = useState(!archived);
  if (!archived && !opened) setOpened(true);
  return <>
    {archived && <ArchivedPost postId={postId} editing={opened} />}
    {opened && <div hidden={archived} className={className}>{children}</div>}
  </>;
}
