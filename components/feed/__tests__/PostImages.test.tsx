import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { imagesSeen, PostImages, takeImagesWords } from "../PostImages";

type Props = Parameters<typeof PostImages>[0];
type Image = NonNullable<Props["images"]["list"]>[number];
const image = (n: number, over: Partial<Image> = {}) => ({
  id: `image-${n}`, fileName: `photo-${n}.png`, altText: `Harbor ${n}`, decorative: false, width: 40, height: 50, url: `https://files.example.com/${n}`, ...over,
}) as Image;
const show = (list: Image[] | null, over: Partial<Props> = {}) => render(
  <PostImages images={{ count: list?.length ?? 2, problem: null, list }} editor="/?postId=one" unsent byHand={false} gone={false} {...over} />);
afterEach(() => vi.unstubAllGlobals());

it("shows every image in its order, whole, with its description, and opens it in full size", () => {
  // What was typed before it was marked is kept, and not sent.
  show([image(1), image(2, { altText: "An old description", decorative: true })]);
  expect(screen.getByRole("heading")).toHaveTextContent("2 images, in this order");
  const [first, second] = screen.getAllByRole("listitem");
  expect(within(first).getByText("1 of 2")).toBeVisible();
  expect(within(first).getByRole("img", { name: "Harbor 1" })).toHaveAttribute("src", "https://files.example.com/1");
  expect(within(first).getByRole("link", { name: "Open image 1 in full size" })).toHaveAttribute("href", "https://files.example.com/1");
  expect(first).toHaveTextContent("Description: Harbor 1");
  expect(second).toHaveTextContent("Marked as decorative, so it goes out without a description.");
  expect(second.querySelector("img")).toHaveAttribute("alt", "");
  expect(screen.queryByRole("button")).toBeNull();
});

it("says when there is none, and where to add one while that is possible", () => {
  const ui = show([]);
  expect(screen.getByText(/This post has no image\./)).toBeVisible();
  expect(screen.getByRole("link", { name: "Add one in the editor" })).toHaveAttribute("href", "/?postId=one");
  ui.unmount();
  const sent = show([], { unsent: false });
  expect(screen.getByText("This post has no image.")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
  sent.unmount();
  // It may have been posted with one that nobody here knows about.
  expect(show([], { unsent: false, gone: true }).container).toBeEmptyDOMElement();
});

it("points at an image without a description, or without its file, also far down the list", () => {
  const ui = show([...[1, 2, 3, 4, 5].map((n) => image(n)), image(6, { altText: null })]);
  const last = screen.getAllByRole("listitem")[5];
  expect(last).toHaveTextContent("This image has no description.");
  expect(within(last).getByRole("link", { name: "Describe it, or mark it as decorative" })).toHaveAttribute("href", "/?postId=one");
  ui.unmount();
  show([image(1, { url: null })]);
  expect(screen.getByText(/The file of this image is gone\./)).toBeVisible();
  expect(screen.queryByRole("img")).toBeNull();
});

it("starts with four of many images, and shows the rest when asked", () => {
  show([1, 2, 3, 4, 5, 6].map((n) => image(n)));
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "Show all 6 images" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
  expect(screen.queryByRole("button")).toBeNull();
});

it("says when an image does not load, and tries again when asked", () => {
  show([image(1)]);
  fireEvent.error(screen.getByRole("img"));
  expect(screen.getByRole("status")).toHaveTextContent("This image could not be loaded.");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByRole("img")).toHaveAttribute("src", "https://files.example.com/1");
});

it("tells someone who can only read how many there are, and no more", () => {
  const ui = show(null);
  expect(screen.getByText("This post has 2 images. Only editors of this account can see them.")).toBeVisible();
  ui.unmount();
  show(null, { images: { count: 0, problem: null, list: null } });
  expect(screen.getByText("This post has no image.")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
});

it("gives the file and the description to someone who posts by hand", async () => {
  const saved: string[] = [];
  const fetched = vi.fn().mockResolvedValueOnce(new Response("bytes")).mockResolvedValueOnce(new Response("no", { status: 404 }));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:one", revokeObjectURL: () => {} }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push(`${this.download} from ${this.href}`); });
  show([image(1), image(2)], { byHand: true });
  fireEvent.click(screen.getByRole("button", { name: "Save image 1" }));
  expect(await screen.findByText("The download has started.")).toBeVisible();
  // The number keeps them in order in a folder.
  expect(saved).toEqual(["1-photo-1.png from blob:one"]);
  fireEvent.click(screen.getByRole("button", { name: "Save image 2" }));
  expect(await screen.findByRole("link", { name: "Open the image" })).toHaveAttribute("href", "https://files.example.com/2");
  expect(fetched.mock.calls.map(([url]) => url)).toEqual(["https://files.example.com/1", "https://files.example.com/2"]);
  fireEvent.click(screen.getAllByRole("button", { name: "Copy the description" })[0]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Copied" })).toBeVisible());
  expect(writeText).toHaveBeenCalledExactlyOnceWith("Harbor 1");
  click.mockRestore();
});

it("says that something is copied at one button only, the last one", async () => {
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: vi.fn(async () => {}) } }));
  show([image(1), image(2)], { byHand: true });
  const [first, second] = screen.getAllByRole("listitem").map((item) => within(item));
  fireEvent.click(first.getByRole("button", { name: "Copy the description" }));
  await waitFor(() => expect(first.getByRole("button", { name: "Copied" })).toBeVisible());
  fireEvent.click(second.getByRole("button", { name: "Copy the description" }));
  await waitFor(() => expect(second.getByRole("button", { name: "Copied" })).toBeVisible());
  expect(first.getByRole("button", { name: "Copy the description" })).toBeVisible();
});

it("says what to do with the images of a post that is posted by hand", () => {
  const words = (...urls: (string | null)[]) => takeImagesWords(urls.map((url) => ({ url })));
  expect(words()).toBeNull();
  expect(words("a")).toBe("This post has an image. Save it above, and add it on LinkedIn.");
  expect(words("a", "b")).toBe("This post has 2 images. Save them above, and add them in the same order on LinkedIn.");
  expect(words(null)).toBe("The file of its image is gone. Add it again in the editor before you post this.");
  expect(words("a", null)).toBe("The file of one of its images is gone. Add it again in the editor before you post this.");
  expect(words(null, "a", null)).toBe("The file of 2 of its images is gone. Add them again in the editor before you post this.");
});

it("counts another image, order or description as a change, and another address not", () => {
  const seen = (list: Image[]) => JSON.stringify(imagesSeen({ count: list.length, problem: null, list }));
  const before = seen([image(1), image(2)]);
  expect(seen([image(1, { url: "https://files.example.com/moved" }), image(2)])).toBe(before);
  for (const other of [[image(1)], [image(2), image(1)], [image(1), image(3)], [image(1, { altText: "Other" }), image(2)], [image(1, { decorative: true }), image(2)]])
    expect(seen(other)).not.toBe(before);
});
