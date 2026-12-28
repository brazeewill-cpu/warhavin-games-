// Reproducible examples from the live battle renderer. No saved games needed.
import { mkdir, writeFile, lstat, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { createLevel, placeTower, applyTerrainEdit, quoteTerrainEdit, startWave, tick } from '../src/engine.js';
import { battlefieldOverview, battlefieldScene } from '../src/diorama.js';
import { sectorGlb } from './export-models.mjs';

export function sampleSectors() {
  const meadow=createLevel(1,'campaign',4);
  meadow.coins=15000;
  for(const [type,x,y] of [['medic',6,10],['relay',5,7],['terraform',7,7],['foundry',8,8],
    ['barracks',7,9],['barrier',4,8],['barrier',4,9],['barrier',4,10],
    ['mortar',13,1],['bolt',14,0],['frost',9,2],['arc',13,3]]) {
    if(!placeTower(meadow,type,x,y).ok)throw Error('Invalid sample placement: '+type);
  }
  // Raise the rear of the citadel through the normal terrain transaction.
  const works=meadow.towers.find(t=>t.type==='terraform');
  for (const [delta,points] of [[80,[[5,7],[6,7],[7,7],[8,7],[6,8],[7,8],[8,8]]],
    [140,[[6,5],[7,5],[8,5],[6,6],[7,6],[8,6]]]]) {
    const positions=points.map(([x,y])=>({x,y}));
    const quote=quoteTerrainEdit(meadow,works.id,positions,delta);
    if(!applyTerrainEdit(meadow,works.id,positions,delta,quote.transactionId).ok)
      throw Error('Failed sample terrain transaction');
  }
  startWave(meadow);
  tick(meadow,.6);
  const basin=createLevel(90,'campaign',4);
  return {
    'meadow-home':battlefieldScene(meadow,meadow.core),
    'meadow-flood':battlefieldScene(meadow,meadow.flood),
    'silverwater-shore':battlefieldScene(createLevel(15,'campaign',4),{x:92,y:8}),
    'frost-basin':battlefieldScene(basin,basin.flood),
  };
}

// Keep just one full battlefield in memory when exporting the campaign.
function* selectedMaps([flag,value,...extra]) {
  if(flag===undefined){
    yield* Object.entries(sampleSectors());
    return;
  }
  if(flag!=='--full' || !/^(?:[1-9][0-9]?|100|all)$/.test(value) || extra.length)
    throw Error('Usage: node scripts/export-maps.mjs [--full LEVEL] (1–100 or all)');
  const first=value==='all'?1:Number(value), last=value==='all'?100:first;
  for(let level=first;level<=last;level++)
    yield ['campaign-'+level,battlefieldOverview(createLevel(level))];
}

if(import.meta.main) {
  const release=path.resolve(import.meta.dirname,'../release');
  const maps=path.join(release,'maps');
  for(const dir of [release,maps]) {
    await mkdir(dir,{recursive:true});
    if(!(await lstat(dir)).isDirectory())throw Error('Expected a regular output directory');
  }
  const stage=await mkdtemp(path.join(maps,'.map-export-'));
  try {
    for(const [name,scene] of selectedMaps(process.argv.slice(2))) {
      const data=sectorGlb(scene);
      const file=name+'.glb';
      await writeFile(path.join(stage,file),data,{flag:'wx'});
      await rename(path.join(stage,file),path.join(maps,file));
      console.log(name,scene.description,data.length);
    }
  } finally {
    await rm(stage,{recursive:true,force:true});
  }
}
