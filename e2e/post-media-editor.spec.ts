import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { mockSyncFixture } from './test-support/fixtures/registry';
import './test-support/fixtures/scheduleReview.fixture';
import type { ScheduleReviewFixture } from './test-support/fixtures/scheduleReview.fixture';
const evidence = 'docs/verification/reports/evidence/lm-02';
const colors=['#e4f0f1','#efefe9','#fff3e2'];
for (const width of [1360,390]) {
  for (const state of ['empty','three-images','upload-in-progress','failed-upload','schedule-review'] as const) {
    test(`LM-02 ${state} at ${width}px`,async({page})=>{
      await page.setViewportSize({width,height:1000});
      await page.clock.install({time:new Date('2035-01-22T18:00:00Z')});
      const fx=await mockSyncFixture<ScheduleReviewFixture>(page,'schedule-review');
      const bytes=await sharp({create:{width:160,height:100,channels:3,background:colors[0]}}).png().toBuffer();
      await page.route('**/lm02-invented-*.png',async route=>{const n=Number(route.request().url().match(/(\d)\.png/)?.[1] ?? '1'); await route.fulfill({contentType:'image/png',body:await sharp({create:{width:160,height:100,channels:3,background:colors[n-1]}}).png().toBuffer()});});
      if (['three-images','schedule-review'].includes(state)) fx.media=colors.map((_,i)=>({_id:`invented-image-${i+1}`,fileName:`harbor-${i+1}.png`,order:i,url:`/lm02-invented-${i+1}.png`,altText:i===0?'A quiet harbor at dawn.':i===1?'Small boats beside the pier.':'',decorative:state==='schedule-review'&&i===2}));
      if(state==='upload-in-progress')fx.upload='progress';
      if(state==='failed-upload')fx.upload='failed';
      await page.goto('/?postId=schedule-post');
      const editor=page.getByRole('complementary',{name:'Publishing item detail'});
      const media=editor.getByRole('region',{name:'Media',exact:true});
      await expect(media).toBeVisible();
      if(['upload-in-progress','failed-upload'].includes(state)){
        await media.getByLabel('Add images',{exact:true}).setInputFiles({name:'harbor.png',mimeType:'image/png',buffer:bytes});
        if(state==='upload-in-progress')await expect(media.getByRole('progressbar')).toBeVisible();
        else await expect(media.getByText('The upload connection failed. Try again.')).toBeVisible();
        await editor.getByRole('textbox',{name:'Content',exact:true}).fill('Typing while the image uploads.');
        await expect(editor.getByRole('textbox',{name:'Content',exact:true})).toHaveValue('Typing while the image uploads.');
      }
      if(state==='three-images'){
        await expect(media.getByText('Add alt text or mark this image as decorative.')).toBeVisible();
        await media.getByRole('button',{name:'Move image 2 earlier'}).focus();
        await page.keyboard.press('Enter');
        await expect(media.getByLabel('Alt text for image 1')).toHaveValue('Small boats beside the pier.');
        await page.reload();
        await expect(media.getByLabel('Alt text for image 1')).toHaveValue('Small boats beside the pier.');
      }
      if(state==='schedule-review'){
        await media.getByLabel('Alt text for image 1').fill('Dawn beside the harbor wall.');
        await editor.getByRole('button',{name:'Schedule…'}).click();
        const review=editor.getByLabel('Schedule review',{exact:true});
        await expect(review.getByText('Dawn beside the harbor wall.')).toBeVisible();
        await expect(review.getByText('Decorative, no description')).toBeVisible();
      }
      // Expand only the local capture frame so every media row is visible.
      // Capture the editor alone; the surrounding connection fixture includes support identifiers.
      await page.addStyleTag({content:'[aria-label="Publishing item detail"] { max-height: none !important; } [aria-label="Publishing item detail"] > .overflow-y-auto { overflow: visible !important; }'});
      const capture = state === 'schedule-review' ? editor.getByLabel('Schedule review',{exact:true}) : editor.locator('section').filter({has:page.getByRole('heading',{name:'Media',exact:true})}).first();
      if (state === 'schedule-review') await page.addStyleTag({content:'[aria-label="Schedule review"] .overflow-y-auto { max-height: none !important; overflow: visible !important; }'});
      await capture.screenshot({path:`${evidence}/${state}-${width}.png`});
      if(state==='upload-in-progress')fx.release();
    });
  }
}
test('LM-02 adds three images, edits by keyboard and retains media after reload',async({page})=>{
 const fx=await mockSyncFixture<ScheduleReviewFixture>(page,'schedule-review');
 const bytes=await sharp({create:{width:16,height:10,channels:3,background:'#e4f0f1'}}).png().toBuffer();
 await page.route('**/lm02-invented-1.png',r=>r.fulfill({contentType:'image/png',body:bytes}));
 await page.goto('/?postId=schedule-post');
 const media=page.getByRole('region',{name:'Media',exact:true});
 await media.getByLabel('Add images',{exact:true}).setInputFiles([1,2,3].map(n=>({name:`harbor-${n}.png`,mimeType:'image/png',buffer:bytes})));
 await expect.poll(()=>fx.media?.length).toBe(3);
 expect(fx.uploadCalls).toBe(3);
 await page.reload();
 await media.getByLabel('Alt text for image 1').fill('A quiet harbor.');
 await media.getByLabel('Alt text for image 2').fill('A small boat.');
 await media.getByRole('checkbox',{name:'Image 3: Decorative, no description needed'}).focus(); await page.keyboard.press('Space');
 await expect.poll(()=>fx.media?.[2].decorative).toBe(true);
 await media.getByRole('button',{name:'Move image 2 earlier'}).focus();await page.keyboard.press('Enter');
 await expect(media.getByLabel('Alt text for image 1')).toHaveValue('A small boat.');
 await page.reload();
 await expect(media.getByLabel('Alt text for image 1')).toHaveValue('A small boat.');
 await expect(media.getByLabel('Alt text for image 2')).toHaveValue('A quiet harbor.');
 await expect(media.getByRole('checkbox',{name:'Image 3: Decorative, no description needed'})).toBeChecked();
});
