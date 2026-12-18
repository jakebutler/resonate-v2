import {
  blogEditorialFingerprint,
  type BlogEditorialPost,
} from "./blogContract";
import { postScheduleVersion, socialReleaseVersion } from "./socialPayload";

type Schedule = Parameters<typeof postScheduleVersion>[0];
type Post = BlogEditorialPost &
  Parameters<typeof socialReleaseVersion>[0] &
  Schedule & {
    approvalState: string;
    status: string;
  };
type Intent = Schedule & {
  approvalState?: string;
  activeBufferClaimKey?: string;
};

/** Compare only saved editorial and dispatch fields. Audit timestamps can change independently. */
export function postSaveVersion({
  post,
  intent,
}: {
  post: Post;
  intent: Intent | null;
}) {
  return JSON.stringify([
    socialReleaseVersion(post),
    postScheduleVersion(post),
    intent && postScheduleVersion(intent),
    post.channelId === "corvo-blog" ? blogEditorialFingerprint(post) : null,
    post.approvalState,
    intent?.approvalState,
    post.status,
    intent?.activeBufferClaimKey,
  ]);
}
