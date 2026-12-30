import test from 'node:test';
import assert from 'node:assert/strict';
import {createBatchExportInput} from '../dist/batch-export.js';
import {declaredFontFamilies,waitForFontsReady} from '../dist/font-manager.js';
import {createDefaultProject} from '../dist/project-model.js';
import {legacyProject} from '../dist/project-migration.js';

test('legacy font styles migrate to their bundled or system preset families',()=>{
  const family=style=>legacyProject({version:2,keys:['AT'],presets:{AT:{fontStyle:style}}}).typography.number.family;
  assert.equal(family('mono'),'Consolas');
  assert.equal(family('condensed'),'Impact');
  assert.equal(family('heavy'),'Saira');
});

test('font readiness lets preset system families fall back but still checks user fonts',async()=>{
  const requested=[];
  const fontSet={
    load:async font=>{
      requested.push(font);
      return font.includes('"Custom Missing"')||font.includes('"Consolas"')?[]:[{}];
    },
    ready:Promise.resolve()
  };
  await waitForFontsReady(fontSet,{families:['Consolas','Impact','Saira']});
  assert.deepEqual(requested,[],'system preset families must not be queried as missing FontFace entries');
  await assert.rejects(()=>waitForFontsReady(fontSet,{families:['Custom Missing']}),/尚未加载，已停止导出/);
  // A user font that happens to share a preset family name is still explicit.
  await assert.rejects(()=>waitForFontsReady(fontSet,{families:['Consolas'],declaredFamilies:['Consolas']}),/尚未加载，已停止导出/);
  await waitForFontsReady(fontSet,{families:['Custom Loaded'],declaredFamilies:['Custom Loaded']});
  const typography={
    number:{family:'Consolas'},text:{family:'Custom Loaded'},
    fonts:[{id:'one',family:'Custom Loaded'}]
  };
  assert.deepEqual(declaredFontFamilies(typography),['Custom Loaded']);
});

test('batch export inputs retain an independent snapshot of runtime layer images',()=>{
  const source=createDefaultProject({
    export:{quality:'1080p',fps:30,includeAudio:false},
    layers:[{id:'logo',type:'image',name:'Logo',width:480,height:240}]
  });
  const first={pixels:'first'},second={pixels:'second'};
  const images=new Map([['logo',first]]);
  const input=createBatchExportInput(source,{images});
  assert.notEqual(input.runtimeAssets.images,images);
  images.clear();
  assert.equal(input.runtimeAssets.images.get('logo'),first);
  source.layers[0].name='Changed after enqueue';
  assert.equal(input.project.layers[0].name,'Logo');

  const supplied=new Map([['logo',second]]);
  const explicit=createBatchExportInput(source,{runtimeAssets:{images:supplied}});
  supplied.clear();
  assert.equal(explicit.runtimeAssets.images.get('logo'),second);
  assert.equal(createBatchExportInput(source).runtimeAssets.images.size,0);
});
