import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { getFunctionName } from 'convex/server';
import type { Id } from '@/convex/_generated/dataModel';
import { PostMediaEditor } from '../PostMediaEditor';
/* eslint-disable @typescript-eslint/no-explicit-any */
const fx = vi.hoisted(() => ({ rows: [] as any[], mutation: vi.fn(), upload: vi.fn() }));
vi.mock('@/components/ConvexClientProvider', () => ({ usePostMediaToken: () => vi.fn() }));
vi.mock('convex/react', () => ({ useQuery: vi.fn(() => fx.rows), useMutation: (ref: any) => (args: any) => fx.mutation(getFunctionName(ref), args) }));
vi.mock('@/lib/uploadPostMedia', () => ({ uploadPostMedia: (...args: any[]) => fx.upload(...args) }));
const row = (n: number) => ({ _id: `image-${n}`, order: n-1, url: null, fileName: `Harbor ${n}.png`, altText: '', decorative: false });
let flush: (() => Promise<void>) | null;
const run = vi.fn(async (edits: any[]) => { for (const edit of edits) await edit({ expectedSaveVersion: 'v1' }); return true; });
function show(readOnly = false) { return render(<PostMediaEditor postId={'invented-post' as Id<'v2Posts'>} readOnly={readOnly} canEdit run={run} onDirty={vi.fn()} registerFlush={fn => { flush = fn; }} />); }
beforeEach(() => { fx.rows = []; vi.clearAllMocks(); fx.mutation.mockResolvedValue({ changed: true, saveVersion: 'v2' }); fx.upload.mockResolvedValue({ changed: true, saveVersion: 'v2' }); });
it('keeps the empty section small and offers a file picker', () => { show(); expect(screen.getByRole('heading', {name:'Media'})).toBeVisible(); expect(screen.getByLabelText('Add images')).toHaveAttribute('multiple'); });
it('labels descriptions, keeps decorative descriptions and states missing descriptions in place', async () => { fx.rows = [row(1), row(2), {...row(3), decorative:true, altText:'Saved harbor'}]; show(); expect(screen.getByLabelText('Alt text for image 2')).toHaveAttribute('maxLength','1000'); expect(screen.getAllByText('Add alt text or mark this image as decorative.')).toHaveLength(2); expect(screen.getByLabelText('Alt text for image 3')).toBeDisabled(); expect(screen.getByLabelText('Alt text for image 3')).toHaveValue('Saved harbor'); fireEvent.blur(screen.getByLabelText('Alt text for image 2')); expect(run).not.toHaveBeenCalled(); });
it('flushes only changed alt text before review', async () => { fx.rows=[row(1)]; show(); fireEvent.change(screen.getByLabelText('Alt text for image 1'), {target:{value:'A quiet harbor'}}); await act(async () => { await flush?.(); }); expect(fx.mutation).toHaveBeenCalledWith('postMedia:setAltText', expect.objectContaining({altText:'A quiet harbor',expectedSaveVersion:'v1'})); fireEvent.blur(screen.getByLabelText('Alt text for image 1')); expect(run).toHaveBeenCalledTimes(1); });
it('reorders and removes with named keyboard controls and announces the result', async () => { fx.rows=[row(1),row(2),row(3)]; show(); fireEvent.click(screen.getByRole('button',{name:'Move image 2 earlier'})); await waitFor(()=>expect(fx.mutation).toHaveBeenCalledWith('postMedia:reorder',expect.objectContaining({mediaIds:['image-2','image-1','image-3']}))); expect(screen.getByRole('status')).toHaveTextContent('Image 2 moved earlier.'); fireEvent.click(screen.getByRole('button',{name:'Remove image 1'})); await waitFor(()=>expect(fx.mutation).toHaveBeenCalledWith('postMedia:remove',expect.objectContaining({mediaId:'image-1'}))); });
it('rejects invalid type, size and cap before transport', async () => { show(); const big=new File(['x'],'large.png',{type:'image/png'}); Object.defineProperty(big,'size',{value:10000001}); fireEvent.change(screen.getByLabelText('Add images'),{target:{files:[big,new File(['x'],'bad.gif',{type:'image/gif'})]}}); expect(await screen.findByText('This image is over 10 MB.')).toBeVisible(); expect(screen.getByText('This file is not a readable JPG, PNG or WebP image.')).toBeVisible(); expect(fx.upload).not.toHaveBeenCalled(); });
it('uploads sequentially, preserves successes and offers individual retries', async () => { fx.upload.mockRejectedValueOnce(new Error('The upload connection failed. Try again.')).mockResolvedValue({changed:true,saveVersion:'v2'}); show(); fireEvent.change(screen.getByLabelText('Add images'),{target:{files:[new File(['x'],'one.png',{type:'image/png'}),new File(['x'],'two.png',{type:'image/png'})]}}); await screen.findByText('The upload connection failed. Try again.'); await waitFor(()=>expect(fx.upload).toHaveBeenCalledTimes(2)); fireEvent.click(screen.getByRole('button',{name:'Retry one.png'})); await waitFor(()=>expect(fx.upload).toHaveBeenCalledTimes(3)); });
it('aborts an active upload on unmount', async () => { let signal: AbortSignal; fx.upload.mockImplementation((args:any)=>{signal=args.signal;return new Promise(()=>{});}); const ui=show(); fireEvent.change(screen.getByLabelText('Add images'),{target:{files:[new File(['x'],'one.png',{type:'image/png'})]}}); await waitFor(()=>expect(fx.upload).toHaveBeenCalled()); ui.unmount(); expect(signal!.aborted).toBe(true); });
it('makes sent media read only', () => {fx.rows=[row(1)];show(true); expect(screen.getByLabelText('Alt text for image 1')).toBeDisabled(); expect(screen.queryByLabelText('Add images')).toBeNull();});
it('rejects a twenty-first image without a request', async () => {fx.rows=Array.from({length:20},(_,i)=>row(i+1));show();fireEvent.change(screen.getByLabelText('Add images'),{target:{files:[new File(['x'],'extra.png',{type:'image/png'})]}});expect(await screen.findByText('This post already has 20 images.')).toBeVisible();expect(fx.upload).not.toHaveBeenCalled();});
it('skips the media query for viewers', async () => {const {useQuery}=await import('convex/react');render(<PostMediaEditor postId={'invented-post' as Id<'v2Posts'>} canEdit={false} readOnly run={run} onDirty={vi.fn()} registerFlush={vi.fn()} />);expect(useQuery).toHaveBeenLastCalledWith(expect.anything(),'skip');});
it('shows individual progress and supports cancellation without touching other files', async () => {fx.upload.mockImplementation(async(args:any)=>{args.onProgress({loaded:50,total:100});await new Promise((_,reject)=>args.signal.addEventListener('abort',()=>reject(new Error('Image upload cancelled.'))));});show();fireEvent.change(screen.getByLabelText('Add images'),{target:{files:[new File(['x'],'one.png',{type:'image/png'})]}});expect(await screen.findByText('50% uploaded')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Cancel one.png'}));expect(await screen.findByText('Image upload cancelled.')).toBeVisible();});
it('captures the edit version when typing starts and saves after a pause', async () => {
 vi.useFakeTimers(); fx.rows=[row(1)]; const begin=vi.fn();
 const ui=render(<PostMediaEditor postId={'invented-post' as Id<'v2Posts'>} canEdit readOnly={false} run={run} onBeginEdit={begin} onDirty={vi.fn()} registerFlush={vi.fn()} />);
 fireEvent.change(screen.getByLabelText('Alt text for image 1'),{target:{value:'A quiet harbor'}});expect(begin).toHaveBeenCalledOnce();expect(run).not.toHaveBeenCalled();
 await act(async()=>{await vi.advanceTimersByTimeAsync(800);});expect(fx.mutation).toHaveBeenCalledWith('postMedia:setAltText',expect.objectContaining({altText:'A quiet harbor'}));ui.unmount();vi.useRealTimers();
});
it('finishes an upload only after the new image appears, so the next edit is not out of date', async () => {
  fx.upload.mockResolvedValue({ mediaId: 'image-1', changed: true, saveVersion: 'v2' }); let finished = false;
  run.mockImplementationOnce(async (edits: any[]) => { for (const edit of edits) await edit({ expectedSaveVersion: 'v1' }); finished = true; return true; });
  const view = () => <PostMediaEditor postId={'invented-post' as Id<'v2Posts'>} canEdit readOnly={false} run={run} onDirty={vi.fn()} registerFlush={vi.fn()} />;
  const ui = render(view()); fireEvent.change(screen.getByLabelText('Add images'), { target: { files: [new File(['x'], 'one.png', { type: 'image/png' })] } });
  await waitFor(() => expect(fx.upload).toHaveBeenCalled()); await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)); }); expect(finished).toBe(false);
  fx.rows = [row(1)]; ui.rerender(view()); await waitFor(() => expect(finished).toBe(true));
});
it('lets the server decide when the browser reports no file type', async () => { show(); fireEvent.change(screen.getByLabelText('Add images'), { target: { files: [new File(['x'], 'harbor.webp')] } }); await waitFor(() => expect(fx.upload).toHaveBeenCalledOnce()); });
it('offers a retry when the person keeps the approval', async () => { run.mockResolvedValueOnce(false); show(); fireEvent.change(screen.getByLabelText('Add images'), { target: { files: [new File(['x'], 'one.png', { type: 'image/png' })] } }); expect(await screen.findByText('This image was not added. Try again.')).toBeVisible(); });

/** Runs edits one at a time, as the composer does. */
function queue(answer = async (edits: any[]) => { for (const edit of edits) await edit({ expectedSaveVersion: 'v' }); return true; }) {
  let last: Promise<unknown> = Promise.resolve();
  return vi.fn((edits: any[]) => { const result = last.then(() => answer(edits)); last = result; return result; });
}
const editor = (props: Record<string, unknown> = {}) => <PostMediaEditor postId={'invented-post' as Id<'v2Posts'>} canEdit readOnly={false} run={run} onDirty={vi.fn()} registerFlush={vi.fn()} {...props} />;
const alt = (n: number) => screen.getByLabelText(`Alt text for image ${n}`);
const descriptions = () => fx.mutation.mock.calls.filter(call => call[0] === 'postMedia:setAltText').map(call => call[1].altText);
it('drops typed descriptions on Reload instead of saving them over another change', async () => {
  vi.useFakeTimers(); fx.rows = [row(1)]; const ui = render(editor());
  fireEvent.change(alt(1), { target: { value: 'local draft' } });
  ui.rerender(editor({ readOnly: true })); fx.rows = [{ ...row(1), altText: 'other tab text' }]; ui.rerender(editor({ readOnly: true }));
  expect(alt(1)).toHaveValue('local draft');
  ui.rerender(editor({ reloads: 1 })); expect(alt(1)).toHaveValue('other tab text');
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); }); expect(descriptions()).toEqual([]);
  ui.unmount(); vi.useRealTimers();
});
it('shows a description changed somewhere else after a local one was saved', async () => {
  fx.rows = [row(1)]; const ui = render(editor()); fireEvent.change(alt(1), { target: { value: 'mine' } }); fireEvent.blur(alt(1));
  await waitFor(() => expect(descriptions()).toEqual(['mine'])); expect(alt(1)).toHaveValue('mine');
  fx.rows = [{ ...row(1), altText: 'mine' }]; ui.rerender(editor()); expect(alt(1)).toHaveValue('mine');
  fx.rows = [{ ...row(1), altText: 'theirs' }]; ui.rerender(editor()); expect(alt(1)).toHaveValue('theirs');
});
it('keeps a trailing space while the person is still typing', async () => {
  vi.useFakeTimers(); fx.rows = [row(1)]; const ui = render(editor()); act(() => alt(1).focus()); fireEvent.change(alt(1), { target: { value: 'A quiet ' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(800); }); expect(descriptions()).toEqual(['A quiet']);
  fx.rows = [{ ...row(1), altText: 'A quiet' }]; ui.rerender(editor()); expect(alt(1)).toHaveValue('A quiet '); ui.unmount(); vi.useRealTimers();
});
it('ignores a second move until the first one is saved', async () => {
  let finish!: (value: unknown) => void; fx.mutation.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fx.rows = [row(1), row(2), row(3)]; const ui = render(editor({ run: queue() })); const second = screen.getByRole('button', { name: 'Move image 2 earlier' });
  fireEvent.click(screen.getByRole('button', { name: 'Move image 3 earlier' })); fireEvent.click(second); fireEvent.click(screen.getByRole('button', { name: 'Remove image 1' }));
  await waitFor(() => expect(finish).toBeDefined()); expect(second).toHaveAttribute('aria-disabled', 'true'); expect(screen.getByText('Saving…')).toBeVisible();
  fx.rows = [row(1), row(3), row(2)]; ui.rerender(editor()); await act(async () => { finish({ changed: true, saveVersion: 'v2' }); });
  expect(fx.mutation.mock.calls.map(call => call[1].mediaIds)).toEqual([['image-1', 'image-3', 'image-2']]);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Move image 2 earlier' })).toHaveFocus());
  fireEvent.click(screen.getByRole('button', { name: 'Move image 2 earlier' })); await waitFor(() => expect(fx.mutation).toHaveBeenCalledTimes(2)); expect(fx.mutation.mock.calls[1][1].mediaIds).toEqual(['image-3', 'image-1', 'image-2']);
});
it('moves an image within the order that an upload ahead of it just changed', async () => {
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; }); fx.rows = [row(1), row(2)];
  const later = queue(async edits => { await gate; for (const edit of edits) await edit({ expectedSaveVersion: 'v' }); return true; }); const ui = render(editor({ run: later }));
  fireEvent.click(screen.getByRole('button', { name: 'Move image 2 earlier' })); fx.rows = [row(1), row(2), row(3)]; ui.rerender(editor({ run: later })); await act(async () => { release(); });
  await waitFor(() => expect(fx.mutation).toHaveBeenCalledWith('postMedia:reorder', expect.objectContaining({ mediaIds: ['image-2', 'image-1', 'image-3'] })));
});
it('asks about approval once per description and not again after the person keeps it', async () => {
  vi.useFakeTimers(); fx.rows = [row(1)]; const ask = queue(async () => { await new Promise(resolve => setTimeout(resolve, 3000)); return false; }); const ui = render(editor({ run: ask }));
  fireEvent.change(alt(1), { target: { value: 'harbor' } }); await act(async () => { await vi.advanceTimersByTimeAsync(300); }); fireEvent.blur(alt(1));
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); }); fireEvent.blur(alt(1)); await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(ask).toHaveBeenCalledTimes(1); expect(alt(1)).toHaveValue('harbor');
  fireEvent.change(alt(1), { target: { value: 'harbor wall' } }); await act(async () => { await vi.advanceTimersByTimeAsync(10000); }); expect(ask).toHaveBeenCalledTimes(2); ui.unmount(); vi.useRealTimers();
});
it('saves a typed description by itself once an archived post is back', async () => {
  vi.useFakeTimers(); fx.rows = [row(1)]; let archived = false; const save = queue(async edits => { if (archived) return false; for (const edit of edits) await edit({ expectedSaveVersion: 'v' }); return true; });
  const ui = render(editor({ run: save })); fireEvent.change(alt(1), { target: { value: 'A quiet harbor' } });
  // It is archived elsewhere, and the refusal comes before this page knows.
  archived = true; await act(async () => { await vi.advanceTimersByTimeAsync(800); }); expect(save).toHaveBeenCalledTimes(1);
  ui.rerender(editor({ run: save, readOnly: true })); await act(async () => { await vi.advanceTimersByTimeAsync(5000); }); expect(save).toHaveBeenCalledTimes(1);
  archived = false; ui.rerender(editor({ run: save })); expect(alt(1)).toHaveValue('A quiet harbor');
  await act(async () => { await vi.advanceTimersByTimeAsync(800); }); expect(descriptions()).toEqual(['A quiet harbor']); expect(screen.queryByText(/not saved yet/)).toBeNull();
  ui.unmount(); vi.useRealTimers();
});
it('stops every upload of a post that is archived, also those that wait, and offers each of them again', async () => {
  fx.upload.mockImplementation((args: any) => new Promise((_, reject) => args.signal.addEventListener('abort', () => reject(new Error('Image upload cancelled.')))));
  const one = queue(), ui = render(editor({ run: one }));
  fireEvent.change(screen.getByLabelText('Add images'), { target: { files: ['one.png', 'two.png'].map(name => new File(['x'], name, { type: 'image/png' })) } });
  await waitFor(() => expect(fx.upload).toHaveBeenCalledOnce());
  expect(screen.getByText('Waiting to upload')).toBeVisible();
  ui.rerender(editor({ run: one, readOnly: true }));
  await waitFor(() => expect(screen.getAllByRole('alert').map(item => item.textContent)).toEqual(['Image upload cancelled.', 'Image upload cancelled.']));
  fx.upload.mockClear(); fx.upload.mockResolvedValue({ changed: true, saveVersion: 'v2' });
  ui.rerender(editor({ run: one })); fireEvent.click(screen.getByRole('button', { name: 'Retry two.png' }));
  await waitFor(() => expect(screen.queryByText('two.png')).toBeNull());
  expect(fx.upload.mock.calls.map(([args]) => args.file.name)).toEqual(['two.png']);
});
it('says an image was not added when the person keeps the approval, and lets them dismiss it', async () => {
  const { ConvexError } = await import('convex/values'); fx.upload.mockRejectedValue(new ConvexError({ code: 'SAVE_NEEDS_ACKNOWLEDGEMENT' }));
  render(editor({ run: queue(async edits => { await edits[0]({ expectedSaveVersion: 'v' }).catch(() => {}); return false; }) }));
  fireEvent.change(screen.getByLabelText('Add images'), { target: { files: [new File(['x'], 'one.png', { type: 'image/png' })] } });
  expect(await screen.findByText('This image was not added. Try again.')).toBeVisible(); expect(screen.queryByText(/The post changed/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss one.png' })); expect(screen.queryByText('one.png')).toBeNull();
});
it('keeps other images and an unsaved description when an upload fails', async () => {
  fx.rows = [row(1)]; fx.upload.mockRejectedValue(new Error('The upload connection failed. Try again.')); render(editor());
  fireEvent.change(alt(1), { target: { value: 'typed before' } }); fireEvent.change(screen.getByLabelText('Add images'), { target: { files: [new File(['x'], 'one.png', { type: 'image/png' })] } });
  expect(await screen.findByText('The upload connection failed. Try again.')).toBeVisible(); expect(alt(1)).toHaveValue('typed before'); expect(screen.getByRole('button', { name: 'Remove image 1' })).toBeEnabled();
});
it('does not say access is missing while it is still being checked', () => { render(editor({ canEdit: undefined })); expect(screen.queryByText(/Editor access is needed/)).toBeNull(); });

it.each([['v1', 'v2'], ['someone-else', 'v1']])('after an upload that started from %s, the next save uses %s', async (previousSaveVersion, next) => {
  fx.upload.mockResolvedValue({ changed: true, saveVersion: 'v2', previousSaveVersion }); const results: any[] = [];
  render(editor({ run: queue(async edits => { for (const edit of edits) results.push(await edit({ expectedSaveVersion: 'v1' })); return true; }) }));
  fireEvent.change(screen.getByLabelText('Add images'), { target: { files: [new File(['x'], 'one.png', { type: 'image/png' })] } });
  await waitFor(() => expect(results).toHaveLength(1)); expect(results[0]).toMatchObject({ changed: true, saveVersion: next });
});
it('keeps typed descriptions while the image list is briefly unavailable', async () => {
  let finish!: (value: unknown) => void; fx.mutation.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })); fx.rows = [row(1), row(2)]; const ui = render(editor());
  fireEvent.change(alt(1), { target: { value: 'first' } }); fireEvent.blur(alt(1)); await waitFor(() => expect(finish).toBeDefined()); fireEvent.change(alt(2), { target: { value: 'second' } });
  const rows = fx.rows; fx.rows = undefined as any; ui.rerender(editor()); await act(async () => { finish({ changed: true, saveVersion: 'v2' }); }); fx.rows = rows; ui.rerender(editor()); expect(alt(2)).toHaveValue('second');
});
it('saves an undo made while the earlier text was saving', async () => {
  vi.useFakeTimers(); let finish!: (value: unknown) => void; fx.mutation.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })); fx.rows = [{ ...row(1), altText: 'old' }]; const ui = render(editor());
  fireEvent.change(alt(1), { target: { value: 'mine' } }); await act(async () => { await vi.advanceTimersByTimeAsync(800); }); fireEvent.change(alt(1), { target: { value: 'old' } }); fireEvent.blur(alt(1));
  fx.rows = [{ ...row(1), altText: 'mine' }]; ui.rerender(editor()); await act(async () => { finish({ changed: true, saveVersion: 'v2' }); }); expect(alt(1)).toHaveValue('old');
  await act(async () => { await vi.advanceTimersByTimeAsync(800); }); expect(descriptions()).toEqual(['mine', 'old']); ui.unmount(); vi.useRealTimers();
});
it('shows what the server holds when another tab puts the old text straight back', async () => {
  vi.useFakeTimers(); fx.rows = [{ ...row(1), altText: 'old' }]; const ui = render(editor()); fireEvent.change(alt(1), { target: { value: 'mine' } }); fireEvent.blur(alt(1));
  await act(async () => { await vi.advanceTimersByTimeAsync(100); }); expect(alt(1)).toHaveValue('mine'); await act(async () => { await vi.advanceTimersByTimeAsync(2500); }); expect(alt(1)).toHaveValue('old'); ui.unmount(); vi.useRealTimers();
});

it('moves an image right after another one is marked decorative, and leaves focus where the person went', async () => {
  let finish!: (value: unknown) => void; fx.mutation.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })); fx.rows = [row(1), row(2)]; render(editor({ run: queue() }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Image 1: Decorative, no description needed' })); fireEvent.click(screen.getByRole('button', { name: 'Move image 2 earlier' })); act(() => alt(1).focus());
  await waitFor(() => expect(finish).toBeDefined()); await act(async () => { finish({ changed: true, saveVersion: 'v2' }); });
  await waitFor(() => expect(fx.mutation).toHaveBeenCalledWith('postMedia:reorder', expect.objectContaining({ mediaIds: ['image-2', 'image-1'] })));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); }); expect(alt(1)).toHaveFocus();
});
