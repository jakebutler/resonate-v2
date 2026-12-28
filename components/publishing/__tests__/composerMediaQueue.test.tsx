import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConvexError } from 'convex/values';
import type { Id } from '@/convex/_generated/dataModel';
import type { MediaEdit, ComposerValues } from '../usePublishingActions';
import type { PersistedCalendarItem } from '../calendarItem';
import { PersistedPostComposer } from '../PostComposer';
const fx=vi.hoisted(()=>({run:null as null|((edits:MediaEdit[])=>Promise<boolean>),onDirty:null as null|((dirty:boolean)=>void),flush:vi.fn(),reloads:undefined as number|undefined}));
vi.mock('@/components/EditorialFigurePanel',()=>({EditorialFigurePanel:()=>null}));
vi.mock('@/components/EditorialVisualPanel',()=>({EditorialVisualPanel:()=>null}));
vi.mock('@/components/LinkedFigureEvidencePanel',()=>({LinkedFigureEvidencePanel:()=>null}));
vi.mock('@/components/WritingFindings',()=>({WritingFindings:()=>null}));
vi.mock('../PostDetail',()=>({Badge:()=>null}));
vi.mock('../PostMediaEditor',()=>({PostMediaEditor:(p:{run:typeof fx.run;onDirty:typeof fx.onDirty;registerFlush:(flush:()=>Promise<void>)=>void;readOnly:boolean;reloads?:number})=>{fx.run=p.run;fx.reloads=p.reloads;fx.onDirty=p.onDirty;p.registerFlush(fx.flush);return <div data-testid="media" data-readonly={p.readOnly}/>;}}));
const client=vi.hoisted(()=>({query:async()=>null}));
vi.mock('convex/react',()=>({useConvex:()=>client,useAction:()=>vi.fn(),useQuery:(_ref:unknown,args:unknown)=>args==='skip'?undefined:({editableBrandIds:['corvo']})}));
const item={saveVersion:'v1',post:{_id:'invented-post' as Id<'v2Posts'>,title:'Harbor',content:'Saved note',brandId:'corvo',channelId:'linkedin',approvalState:'unapproved',status:'draft'},intent:{},route:{kind:'brand-route'}} as PersistedCalendarItem;
beforeEach(()=>{vi.clearAllMocks();fx.flush.mockResolvedValue(undefined);});
function show(onSave:(values:ComposerValues)=>Promise<boolean>,value=item){return render(<PersistedPostComposer item={value} focusContent={false} onContentFocused={vi.fn()} onSave={onSave}/>);}
it('serializes media and text saves, preserves typing during upload and uses its returned version',async()=>{
 let finish!:(value:{changed:boolean;saveVersion:string})=>void;
 const upload:MediaEdit=()=>new Promise(resolve=>{finish=resolve;});
 const save=vi.fn(async(values:ComposerValues)=>{for(const edit of values.mediaEdits??[]){const result=await edit({expectedSaveVersion:values.expectedSaveVersion});values.advanceVersion(result.saveVersion);}return true;});
 show(save);let pending!:Promise<boolean>;act(()=>{pending=fx.run!([upload]);});await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
 const text=screen.getByRole('textbox',{name:'Content',exact:true});expect(text).toBeEnabled();fireEvent.change(text,{target:{value:'Typing during upload'}});
 fireEvent.click(screen.getByRole('button',{name:'Save Composer Changes'}));expect(save).toHaveBeenCalledTimes(1);
 await act(async()=>{finish({changed:true,saveVersion:'image-v2'});await pending;});
 await waitFor(()=>expect(save).toHaveBeenCalledTimes(2));expect(save.mock.calls[1][0]).toMatchObject({content:'Typing during upload',expectedSaveVersion:'image-v2'});expect(text).toHaveValue('Typing during upload');
});
it('flushes alt text when the schedule save action saves an otherwise unchanged post',async()=>{const save=vi.fn().mockResolvedValue(true);show(save);act(()=>fx.onDirty!(true));fireEvent.click(screen.getByRole('button',{name:'Save Composer Changes'}));await waitFor(()=>expect(fx.flush).toHaveBeenCalledOnce());await waitFor(()=>expect(save).toHaveBeenCalledOnce());});
it.each(['queued','published','cancelled','removed'])('leaves text editing as it was before images when delivery is %s',status=>{show(vi.fn(),{...item,providerState:{status}});expect(screen.getByRole('textbox',{name:'Content',exact:true})).toBeEnabled();expect(screen.getByTestId('media')).toHaveAttribute('data-readonly','false');});
it('locks text and media together once a save is refused as sent',async()=>{show(vi.fn().mockRejectedValue(new ConvexError({code:'SAVE_REFUSED_SENT'})));await act(async()=>{await fx.run!([vi.fn()]);});expect(screen.getByRole('textbox',{name:'Content',exact:true})).toBeDisabled();expect(screen.getByTestId('media')).toHaveAttribute('data-readonly','true');});
it('shows the plain message of a refused image edit',async()=>{show(vi.fn().mockRejectedValue(new ConvexError({code:'MEDIA_INVALID_EDIT',message:'Media not found.'})));await act(async()=>{await fx.run!([vi.fn()]);});expect(screen.getByText('Media not found.')).toBeVisible();});
it('does not render LinkedIn media on a blog post',()=>{show(vi.fn(),{...item,post:{...item.post,channelId:'corvo-blog'}});expect(screen.queryByTestId('media')).toBeNull();});

it('does not save an empty title because a description is unsaved',()=>{show(vi.fn());fireEvent.change(screen.getByRole('textbox',{name:'Title'}),{target:{value:''}});act(()=>fx.onDirty!(true));expect(screen.getByRole('button',{name:'Save Composer Changes'})).toBeDisabled();});
it('tells the image editor to drop typed descriptions when the saved post is reloaded',async()=>{show(vi.fn().mockRejectedValue(new ConvexError({code:'SAVE_REFUSED_STALE'})));await act(async()=>{await fx.run!([vi.fn()]);});expect(fx.reloads).toBe(0);fireEvent.click(screen.getByRole('button',{name:'Reload'}));expect(fx.reloads).toBe(1);});
it('still saves text when the person opens another post during an upload',async()=>{
 let finish!:()=>void;const save=vi.fn(async(values:ComposerValues)=>{for(const edit of values.mediaEdits??[])await edit({expectedSaveVersion:values.expectedSaveVersion});return true;});
 const ui=show(save);act(()=>{void fx.run!([()=>new Promise(resolve=>{finish=()=>resolve({changed:false,saveVersion:'v1'});})]);});
 fireEvent.change(screen.getByRole('textbox',{name:'Content',exact:true}),{target:{value:'Saved on the way out'}});fireEvent.click(screen.getByRole('button',{name:'Save Composer Changes'}));await waitFor(()=>expect(fx.flush).toHaveBeenCalled());
 ui.unmount();await act(async()=>{finish();});await waitFor(()=>expect(save).toHaveBeenCalledTimes(2));expect(save.mock.calls[1][0].content).toBe('Saved on the way out');expect(await save.mock.calls[1][0].confirmApprovalReset()).toBe(false);
});
it('says when descriptions are the only unsaved change',()=>{show(vi.fn());act(()=>fx.onDirty!(true));expect(screen.getByText('Image descriptions have unsaved changes.')).toBeVisible();});
