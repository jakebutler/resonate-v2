"use client";
import { useMutation } from "convex/react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useSave } from "./useSave";

/** Stands where an archived post is opened. Nothing else can be done with it until it is back. */
export function ArchivedPost({ postId, canEdit = true, blocked = false, onBusy }: {
  postId: Id<"v2Posts">; canEdit?: boolean; blocked?: boolean; onBusy?: (busy: boolean) => void;
}) {
  const restore = useMutation(api.postArchive.restore);
  const { busy, problem, save } = useSave(onBusy);
  return <Notice title="This post is archived" action={canEdit &&
    <Button size="sm" variant="secondary" loading={busy} disabled={blocked} onClick={() => void save(() => restore({ postId }))}>Restore</Button>}>
    It stays out of your queue and is not sent, until {canEdit ? "you restore it" : "an editor restores it"}.
    {problem && <span role="alert" className="block text-rs-danger">{problem}</span>}
  </Notice>;
}
