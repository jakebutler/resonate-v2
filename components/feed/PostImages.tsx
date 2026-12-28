"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { CopyButton } from "./CopyButton";
import { Section } from "./Section";
import type { Detail } from "./usePostDetail";

type Images = NonNullable<Detail["images"]>;
type Image = NonNullable<Images["list"]>[number];
/** With more than this, the rest of the panel would be far away. */
const FIRST = 4;
const undescribed = ({ altText, decorative }: Image) => !altText && !decorative;

/** What the owner decides about when they look at the images. An address can change without the image. */
export const imagesSeen = (images: Detail["images"]) => images?.list?.map(({ id, altText, decorative }) => [id, altText, decorative]) ?? [];

/** What to do with the images of a post that is posted by hand. */
export function takeImagesWords(list: readonly Pick<Image, "url">[]) {
  const gone = list.filter(({ url }) => !url).length;
  if (gone) return `The file of ${list.length === 1 ? "its image" : gone === 1 ? "one of its images" : `${gone} of its images`} is gone. Add ${gone === 1 ? "it" : "them"} again in the editor before you post this.`;
  return !list.length ? null : list.length === 1 ? "This post has an image. Save it above, and add it on LinkedIn."
    : `This post has ${list.length} images. Save them above, and add them in the same order on LinkedIn.`;
}

/** Puts the file where the browser keeps its downloads, for a post that is posted by hand. */
async function saveFile(url: string, name: string) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error("The image could not be read.");
  const local = URL.createObjectURL(await answer.blob());
  const link = Object.assign(document.createElement("a"), { href: local, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(local), 60_000);
}

function SaveButton({ url, name, label }: { url: string; name: string; label: string }) {
  const [state, setState] = useState<"busy" | "started" | "failed">();
  return <>
    <Button size="sm" variant="secondary" aria-label={label} loading={state === "busy"} onClick={() => {
      setState("busy");
      saveFile(url, name).then(() => setState("started"), () => setState("failed"));
    }}>Save image</Button>
    <span role="status" className="order-last basis-full text-rs-sm text-rs-ink-muted empty:hidden">
      {state === "started" ? "The download has started." : state === "failed" ? <>It could not be saved here. <a className="text-rs-action underline" href={url} target="_blank" rel="noreferrer">Open the image</a> and save it from there.</> : null}</span>
  </>;
}

/** The whole image, as large as the panel allows. */
function Picture({ url, image, name }: { url: string; image: Image; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className="flex flex-wrap items-center gap-2 rounded-control bg-rs-sunken p-3">
    <p role="status">This image could not be loaded.</p>
    <Button size="sm" variant="secondary" onClick={() => setFailed(false)}>Try again</Button>
  </div>;
  // Its room is kept while it loads, so that nothing below it moves.
  return <a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${name} in full size`} style={{ aspectRatio: `${image.width} / ${image.height}` }}
    className="relative block max-h-112 w-full overflow-hidden rounded-control border border-rs-line bg-rs-sunken">
    <img src={url} alt={image.decorative ? "" : image.altText ?? ""} width={image.width} height={image.height} loading="lazy" onError={() => setFailed(true)} className="absolute inset-0 size-full object-contain" />
  </a>;
}

/** The images that go out with a post, in their order, with what is said about each of them. */
export function PostImages({ images, editor, unsent, byHand, gone }: {
  images: Images;
  /** Where images are added and described. */
  editor: string;
  /** They can still be changed. */
  unsent: boolean;
  /** The owner posts it on LinkedIn, so they need the files too. */
  byHand: boolean;
  /** It is out. What it was posted with is only known when it has images here. */
  gone: boolean;
}) {
  const { count, list } = images;
  const [open, setOpen] = useState(false);
  if (!count && gone) return null;
  const toEditor = (words: string) => <Link className="text-rs-action underline" target="_blank" href={editor}>{words}</Link>;
  if (!count) return <Section title="Images"><p>This post has no image.{unsent && list && <> {toEditor("Add one in the editor")}</>}</p></Section>;
  if (!list) return <Section title="Images"><p>This post has {count === 1 ? "1 image" : `${count} images`}. Only editors of this account can see {count === 1 ? "it" : "them"}.</p></Section>;
  // One that still needs something is never kept back.
  const all = open || list.length <= FIRST || (unsent && list.slice(FIRST).some((image) => undescribed(image) || !image.url));
  return <Section title={count === 1 ? "Image" : `${count} images, in this order`}>
    <ol className="space-y-4">{(all ? list : list.slice(0, FIRST)).map((image, index) => {
      const name = count === 1 ? "the image" : `image ${index + 1}`;
      return <li key={image.id} className="space-y-1">
        {count > 1 && <p className="text-rs-sm font-medium">{index + 1} of {count}</p>}
        {image.url ? <Picture url={image.url} image={image} name={name} />
          : <p className="rounded-control bg-rs-danger-soft p-3 text-rs-danger">The file of this image is gone.{unsent && <> {toEditor("Add it again in the editor")}</>}</p>}
        {image.altText && !image.decorative ? <p className="break-words"><span className="text-rs-ink-muted">Description: </span>{image.altText}</p>
          : image.decorative ? <p className="text-rs-ink-muted">Marked as decorative, so it goes out without a description.</p>
          : <p className={unsent ? "text-rs-attention" : "text-rs-ink-muted"}>This image has no description.{unsent && <> {toEditor("Describe it, or mark it as decorative")}</>}</p>}
        {byHand && <div className="flex flex-wrap items-center gap-2">
          {image.url && <SaveButton url={image.url} name={count === 1 ? image.fileName : `${index + 1}-${image.fileName}`} label={`Save ${name}`} />}
          {image.altText && !image.decorative && <CopyButton small what="description" text={image.altText} />}
        </div>}
      </li>;
    })}</ol>
    {!all && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Show all {count} images</Button>}
  </Section>;
}
