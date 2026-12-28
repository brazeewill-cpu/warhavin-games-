import { wallLoad } from './physics.js';
import { mountGallery } from './gallery.js';
import * as game from './engine.js';
import { createRenderer } from './view.js';
import { createCamera, configureCamera, frameMission, screenToWorld, worldToScreen, panCamera, zoomCamera, resetCamera, focusCamera, followCamera } from './camera.js';
import { openSaveStore, encodeState, decodeState } from './storage.js';
import { restoreState } from './validate.js';
import { clearFloodDepth } from './flood.js';
import { createCheckpointScheduler } from './checkpoints.js';
import { createPointerController } from './input.js';
import { createOperationScope } from './operations.js';
import { getMission, getAssaultArmorProfile, canPlayCampaignLevel, getCampaignContinuation, getKnownRunSeed } from './campaign.js';
import { createBattleDebrief } from './debrief.js';
import { captureSupply, createSupplyReport, projectDraftNodeAddition, projectDraftNodeUpgrade } from './supply.js';
import { encodePortableSave, encodePortableSlotSnapshot, decodePortableSave, MAX_PORTABLE_SAVE_BYTES } from './portable.js';
import { createRenderGate } from './paint.js';
import { createTrainingReport } from './training.js';
import { soldierEdge } from './navigation.js';
import { createTileReport, createFloodReport, formatFloodCoverage, sourceArmorText, sourceReturnSeconds, createLandmarkTargets, createFlagRecovery, placementNeedsResources } from './inspection.js';
import { createDefenseReport, filterDefenseRoster } from './intelligence.js';
import { EXPEDITIONS, ENDLESS_EXPEDITIONS, getExpedition, createCustomExpedition, scoreExpedition } from './expeditions.js';

const $ = selector => document.querySelector(selector);
const systemMotion=matchMedia('(prefers-reduced-motion: reduce)');
const canvas = $('#battlefield'), renderer = createRenderer(canvas), store = await openSaveStore();
const defensesPanel=$('#defenses-panel'),basePanel=$('#base-panel');
const pulsePreviewStatus=$('#pulse-preview-status');
const wardPreviewStatus=$('#ward-preview-status');
const rallyColumn=$('#rally-column'),rallyRow=$('#rally-row'),rallyPreviewStatus=$('#rally-preview-status');
const rallySet=$('#rally-set'),rallyFocus=$('#focus-rally-preview');
const rallyMapPick=$('#rally-map-pick'),rallyMapStatus=$('#rally-map-pick-status'),rallyReview=$('#review-rally-draft');
const defaults = { physicalCombat:false,models:true,planBuild:false,audio:false,volume:40,quality:720,highContrast:false,largeText:false,reducedMotion:false,hideFlashes:false,announcements:true,palette:'default' };
let settings = { ...defaults, ...await store.readSettings() };
settings.planBuild=settings.planBuild===true;
settings.volume = Math.max(0,Math.min(100,Number(settings.volume)||0));
if (![144,240,360,480,540,720,900,1080].includes(Number(settings.quality))) settings.quality=720;
let campaignHistory = await store.readCampaignProgress();
let progress = campaignHistory.progress || { completed:[] }, campaignRevision=0;
function campaignHistoryAvailable(){return ['ready','missing'].includes(campaignHistory.status);}
function adoptCampaignHistory(inspection){
  campaignHistory={status:inspection.status,reason:inspection.reason||null};
  if(campaignHistoryAvailable())progress={completed:[...inspection.progress.completed]};
  campaignRevision++;
}
let state = game.createLevel(1), paused = false, speed=1, selectedType='bolt', selectedTower=null, selectedNode=1;
let pulseMode=false, editTower=null, deployTower=null, pending=null, menuPage='main', previousFocus=null, endHandled=false;
let scoutPreview=null;
let targetPreviewPriority=null;
let pulsePreviewKey=[];
let wardPreviewKey=[];
let rallyPreviewKey=[],rallyPreviewResult=null;
let rallyMapTower=null,rallyMapRevision=0;
let follow='free', smoothing=.15, last=0, uiTime=0, saveTime=0, audioContext, toastTimer;
let battleFrameReady=false;
let runEpoch=0, faulted=false, uiDirty=true, settingsDirty=false, appliedQuality=null, lastBeep=-Infinity;
let completion={epoch:-1,status:'idle',error:null};
let checkpointClock=Date.now(), geometryDirty=true, canvasBounds=null, layoutEpoch=0, cameraRevision=0, commandPanelEpoch=0;
let checkpointRevision=0, durableAutosave=null, checkingAutosave=false;
let selectionPage=0, nodePage=0, selectionDirty=false, pendingNotice=null, pendingAnnouncement=null, announcementAt=0;
let wheelDelta=0, wheelAnchor=null, selectionVersion=0, terrainChange=0, terrainQuoteCache=null;
let atlasChapter=1,atlasLevel=1,rallyInputOwner=null,priorityIntent=null;
let expeditionChapter=1,expeditionSelection=null,expeditionSeed=73491;
let expeditionRecords={version:1,best:{}};
let buildPlan=null,buildPlanVersion=0,displayedBuildPlan=null,buildPlanSuggestion=null;
let buildPlanSuggestionLost=false;
let towerPlanCache=null;
let rosterFrame=null;
const rosterDraft={type:'all',status:'all',sort:'position',query:'',page:0};
const rosterStats={captures:0,renders:0,filterRequests:0,filterFlushes:0,maxRows:0};
const portableStats={exports:0,inspections:0,loads:0,failures:0};
const PORTABLE_WORKER_MIN_CODE_UNITS=96*1024;
const portablePreview=createPortableWorker('./portable-preview-worker.js',data=>data?.decoded?.state&&data.decoded.summary);
const portableExport=createPortableWorker('./portable-export-worker.js',data=>typeof data?.code==='string'&&Number.isSafeInteger(data.bytes)&&data.bytes>0);
let portableLifecycle=0;
const renderGate=createRenderGate();
let worldRevision=0,mapRevision=0,coverageValue=null,flagStatus=null;
let trainingVisible=true,trainingLesson=null,trainingFocusRequest=null,trainingLayoutKey=[];
const trainingStats={focusRequests:0,focusFlushes:0,focusCoalesced:0,focusCanceled:0,maxPending:1};
let inspectionReport=null,inspectionDirty=true,inspectionAnnounce=false,inspectionKey=[],mapFocusRequest=null,mapFocusGeneration=0;
const inspectionStats={refreshes:0,focusRequests:0,focusFlushes:0,focusCoalesced:0,focusCanceled:0,maxPending:1};
let supplyReport=null,supplyOwner=null,placementSupplyCache=null,supplyReviewDraft=null;
const supplyStats={captures:0};
let debriefReport=null,debriefOwner=null,debriefRevision=-1,debriefPhase=null,debriefCheats=-1;
const debriefStats={captures:0};
const BUILD_TYPES=['bolt','frost','mortar','barracks','barrier','foundry','terraform','arc','medic','relay'];
let customDraft={region:1,objective:'survive',durationSeconds:120,pressure:1,seed:73491,allowedTowers:[...BUILD_TYPES]};
const DEFENSE_GUIDE={
  bolt:'Fast single-target fire. Protect the home approach or focus a dangerous Flood cell.',
  frost:'Slowing area fire buys time for your line. Chilled Flood cells cannot expand until the slow expires.',
  mortar:'Heavy area fire clears clustered Flood. Its long interval rewards careful placement.',
  barracks:'25 soldiers with 100 HP each deploy five seconds apart and individually respawn after 100 seconds. Rally orders hold a reachable point within four tiles.',
  barrier:`A barrier starts at 500 HP and blocks one tile while supplied at ${game.TOWER_TYPES.barrier.upkeep} points per active second. It becomes unpowered when supplies run out.`,
  foundry:'Craft up to 100 stored charges at 50 points each. Deploy each as a 500-HP ward with no ongoing upkeep.',
  terraform:'Raise or lower selected terrain after reviewing the total cost. Every 10 height units costs 30 points per tile; cliffs also affect soldiers and Flood pressure.',
  arc:'Chains lightning through 3 distinct Flood cells at level 1 and gains one target per upgrade, up to 13. Each jump reaches 2.25 tiles and retains 65% of the previous hit’s damage.',
  medic:'Repairs living nearby defenses and soldiers, choosing those with the lowest health. Pays 0.4 points per HP actually restored. It cannot repair the home, itself or defeated units.',
  relay:`Consumes ${game.TOWER_TYPES.relay.upkeep} points per active second to speed nearby combat defenses and soldiers. The strongest signal applies; overlapping spires do not multiply their bonuses.`,
};
const input=createPointerController(),menuScope=createOperationScope();
const selectionPoints=new Map(),towerButtons=new Map(),nodeButtons=new Map(),selectionButtons=new Map();
const uiCounters={requests:0,renders:0,notices:0,noticeFlushes:0,wheelEvents:0,wheelFlushes:0,quoteBuilds:0,towerPlanQuotes:0,wardPreviewQuotes:0};
const autosaves=createCheckpointScheduler({write:async({snapshot,revision})=>{
  const saved=await store.saveAuto(snapshot);
  return {...saved,revision};
},onSettled:result=>{
  if(result.tag!==runEpoch||faulted)return;
  const saved=result.result;
  durableAutosave=result.ok&&saved?.ok===true&&saved.durable===true&&typeof saved.receipt==='string'
    ?{epoch:result.tag,revision:saved.revision,receipt:saved.receipt}:null;
  if(result.error?.name==='InvalidGameStateError'){protectCheckpoint(result.error);return;}
  writeText('#save-status',result.ok?'Checkpoint saved on this device':'Checkpoint could not be saved');
  if(!result.ok)notify(`Save failed: ${result.error?.message||'Storage unavailable'}`);
}});
const slotLoads=createCheckpointScheduler({write:job=>{
  if(!job.isCurrent())return null;
  if(job.exportSnapshot)return store.loadSlotSnapshot(job.index);
  return job.recoverMetadata?store.recoverSlot(job.index):store.loadSlot(job.index);
},delay:0,maxWait:0});
const recordReads=createCheckpointScheduler({write:job=>job.isCurrent()?store.readExpeditionRecords():null,delay:0,maxWait:0});
const campaignReads=createCheckpointScheduler({write:job=>job.isCurrent()?store.readCampaignProgress():null,delay:0,maxWait:0});
const recoveryReads=createCheckpointScheduler({write:job=>job.isCurrent()?store.inspectExpeditionRecovery():null,delay:0,maxWait:0});
const preferences=createCheckpointScheduler({write:value=>store.writeSettings(value),onSettled:result=>{
  if(!result.ok)notify(`Settings apply now, but could not be saved: ${result.error?.message||'Storage unavailable'}`);
}});
const view = { effects:[],camera:createCamera(200,100), hover:null, inspect:false, selectedTower:null, targetPreviewPoint:null, pulsePreview:null, wardPreview:null, rallyPreview:null, suggestedBuildSite:null, selectedTiles:[],delta:10,showHeights:false,pan:false,hideFlashes:false,palette:'default',selectionKeys:selectionPoints };
let resumed=false, hasRun=false, startupReady=false;
const restored=restoreState(await store.loadAuto());
const canResume=candidate=>['build','wave','won'].includes(candidate.phase)||candidate.mode==='expedition'&&candidate.phase==='lost';
if (restored) { state=restored;resumed=canResume(state);paused=resumed;hasRun=resumed;speed=state.session?.speed===2?2:1; }
try {
  const emergency=JSON.parse(localStorage.getItem('slimewar-emergency'));
  if(emergency?.snapshot && (!restored?.checkpointAt||emergency.savedAt>restored.checkpointAt)) {
    const candidate=restoreState(decodeState(emergency.snapshot));
    if(candidate&&canResume(candidate)){state=candidate;paused=true;resumed=true;hasRun=true;speed=state.session?.speed===2?2:1;}
  }
} catch {/* A malformed emergency record never replaces validated gameplay. */}

if(resumed)game.reinforceBarracks(state);
atlasChapter=getMission(state.level).chapter;atlasLevel=state.level;expeditionChapter=atlasChapter;

if(Number.isSafeInteger(state.checkpointAt)&&state.checkpointAt<Number.MAX_SAFE_INTEGER)checkpointClock=Math.max(checkpointClock,state.checkpointAt);
const writeText=(selector,text)=>{const node=$(selector);if(node.textContent!==String(text))node.textContent=String(text);};
function notify(message){uiCounters.notices++;pendingNotice=String(message);if(faulted)flushFeedback(performance.now());}
const pulseAimNotice='Aim at a Flood patch. Hold on touch to preview, then release to cast. Press Enter to cast at the cursor.';
const wardAimNotice='Aim at clear ground. Hold on touch to preview, then release to deploy. Press Enter to deploy at the cursor.';
const wardPlanNotice='Choose a tile to stage a prepaid ward, then confirm the deployment.';
const advanceNotice='The Flood is advancing.';
function dismissNotice(message){
  if(message===undefined||pendingNotice===message)pendingNotice=null;
  if(pendingAnnouncement===message)pendingAnnouncement=null;
  const notice=$('#notification');
  if(message===undefined||notice.textContent===message){
    clearTimeout(toastTimer);notice.classList.remove('visible');
    if(message!==undefined)notice.textContent='';
  }
}
function flushFeedback(now){
  if(pendingNotice!==null){
    const message=pendingNotice,notice=$('#notification');
    pendingNotice=null;uiCounters.noticeFlushes++;
    writeText('#notification',message);
    // Manual aiming already shows the instructions beside the map.
    notice.classList.toggle('aim-instructions',message===pulseAimNotice||message===wardAimNotice||message===wardPlanNotice);
    notice.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>notice.classList.remove('visible'),4000);
    pendingAnnouncement=message;
  }
  if(pendingAnnouncement!==null&&now-announcementAt>=250){if(settings.announcements)writeText('#screen-reader',pendingAnnouncement);pendingAnnouncement=null;announcementAt=now;}
}
function node(tag,text,attributes={}) { const element=document.createElement(tag);if(text!==undefined)element.textContent=text;for(const [name,value]of Object.entries(attributes))element.setAttribute(name,String(value));return element; }
function button(label,action,className=''){
  const b=node('button',label,{type:'button',class:className});let busy=false;
  b.addEventListener('click',()=>{
    if(busy||b.disabled||!b.isConnected)return;busy=true;const epoch=runEpoch;
    const failed=error=>{if(epoch!==runEpoch)return;if(error?.name==='InvalidGameStateError')protectCheckpoint(error);else notify(error?.message||String(error||'This action could not be completed.'));};
    try{const result=action();if(result&&typeof result.then==='function'){b.disabled=true;Promise.resolve(result).catch(failed).finally(()=>{busy=false;if(b.isConnected)b.disabled=false;});}else busy=false;}
    catch(error){busy=false;failed(error);}
  });return b;
}
// Bind a costly action to the target/cost shown when its press began.
function bindIntent(selector,action,extraContext=()=>[]){
  const control=$(selector),contacts=new Map();let ambiguous=false,released=null,keyIntent=null;
  const panel=control.closest('#defenses-panel, #base-panel');
  const canPress=()=>!control.disabled&&!panel?.hidden&&!faulted&&!document.hidden&&!$('#menu').open;
  const context=()=>{const tower=chosen();return[runEpoch,commandPanelEpoch,selectedTower,tower?.level,tower?.targetPriority,tower?.rallyTarget?.x,tower?.rallyTarget?.y,rallyColumn.value,rallyRow.value,selectedNode,state.resourceNodes.find(n=>n.id===selectedNode)?.level,editTower,deployTower,pending,paused,state.phase,selectedType,settings.planBuild,buildPlan,state.cheats.enabled,state.cheats.infiniteResources,...extraContext()];};
  const same=(a,b)=>a&&a.length===b.length&&a.every((value,index)=>Object.is(value,b[index]));
  function expireKeyIntent(intent){
    // Microtasks can run before the browser's native click. Expire a canceled
    // activation in the next task without clearing a newer press.
    if(intent)setTimeout(()=>{if(keyIntent===intent)keyIntent=null;},0);
  }
  function cancelKeyIntent(){
    if(!keyIntent?.context)return;
    // Refocusing the same button during Enter can still produce a click.
    // Keep the cancellation distinguishable from an independent assistive click.
    keyIntent.context=null;
    expireKeyIntent(keyIntent);
  }
  control.addEventListener('keydown',event=>{
    if(![' ','Enter'].includes(event.key)||event.ctrlKey||event.altKey||event.metaKey||!canPress())return;
    if(event.repeat){event.preventDefault();return;}
    keyIntent={key:event.key,context:context()};
  });
  control.addEventListener('keyup',event=>{
    if(![' ','Enter'].includes(event.key))return;
    if(event.ctrlKey||event.altKey||event.metaKey||!canPress()){keyIntent=null;event.preventDefault();return;}
    const intent=keyIntent;
    if(event.key===' '&&(!intent||intent.key!==event.key||!same(intent.context,context()))){
      event.preventDefault();keyIntent=null;if(intent)notify('The selection changed. Press the action again.');return;
    }
    expireKeyIntent(intent);
  });
  control.addEventListener('blur',cancelKeyIntent);
  control.addEventListener('pointerdown',event=>{
    if(event.button!==0||!canPress())return;
    released=false;
    ambiguous=contacts.size>0;
    if(contacts.size>=32){ambiguous=true;return;}
    contacts.set(event.pointerId,context());try{control.setPointerCapture(event.pointerId);}catch{}
  });
  control.addEventListener('pointerup',event=>{
    const original=contacts.get(event.pointerId);contacts.delete(event.pointerId);const bounds=control.getBoundingClientRect();
    const valid=original&&!ambiguous&&event.button===0&&event.buttons===0&&same(original,context())
      &&event.clientX>=bounds.left&&event.clientX<=bounds.right&&event.clientY>=bounds.top&&event.clientY<=bounds.bottom;
    released=valid?{id:event.pointerId,context:original}:false;
    if(!contacts.size)ambiguous=false;
  });
  for(const type of['pointercancel','lostpointercapture'])control.addEventListener(type,event=>{if(contacts.has(event.pointerId)){contacts.delete(event.pointerId);released=false;}if(!contacts.size)ambiguous=false;});
  window.addEventListener('blur',()=>{contacts.clear();ambiguous=false;released=false;cancelKeyIntent();});
  control.addEventListener('click',event=>{
    // The panel can change after pointerup, before the browser activates
    // the button. Consume each release once. Keyboard and assistive clicks
    // with no pointer keep their independent activation path.
    const fromPointer=event.detail>0;
    const intent=fromPointer?released:keyIntent;
    released=null;keyIntent=null;
    if(!canPress()||!control.isConnected)return;
    const wrongPointer=fromPointer&&event.pointerType&&intent?.id!==event.pointerId;
    if(intent===false||wrongPointer||(intent&&!same(intent.context,context()))){
      notify('The selection changed. Press the action again.');return;
    }
    try{action(event);}catch(error){protectCheckpoint(error);}
  });
}
function beep(){const now=performance.now();if(!settings.audio||settings.volume<=0||now-lastBeep<50)return;lastBeep=now;try{audioContext??=new(window.AudioContext||window.webkitAudioContext)();void audioContext.resume().catch(()=>{});const oscillator=audioContext.createOscillator(),gain=audioContext.createGain();oscillator.frequency.value=520;gain.gain.value=settings.volume/100*.025;oscillator.connect(gain);gain.connect(audioContext.destination);oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};oscillator.start();oscillator.stop(audioContext.currentTime+.06);}catch{/* Visual feedback remains available. */}}
// Deferred wheel input belongs to the current view just like an active pointer.
function cancelViewInput(){input.cancel();wheelDelta=0;wheelAnchor=null;}
function cancelTrainingFocus(){if(trainingFocusRequest){trainingStats.focusCanceled++;trainingFocusRequest=null;}}
// Refit the opening composition on rotation until the player moves the camera.
// Pointer pans do not advance cameraRevision during a gesture.
let openingRevision=null;
function resizeBattlefield(){
  cancelViewInput();layoutEpoch++;geometryDirty=true;
  const {width,height}=renderer.resize(Number(settings.quality));
  configureCamera(view.camera,state.width,state.height,width,height);
  if(openingRevision===cameraRevision)frameMission(view.camera,state);
  cameraUI();
}
function configureView(){
  // A cursor belongs to one run. Enter must never target an older map's tile.
  coverageValue=null;flagStatus=null;
  view.targetPreviewPoint=null;targetPreviewPriority=null;
  view.hover=null;view.inspect=false;inspectionReport=null;inspectionKey=[];inspectionDirty=true;inspectionAnnounce=false;cancelMapFocus();
  canvas.setAttribute('aria-label',`Battlefield. Home at column ${state.core.x+1}, row ${state.core.y+1}. Arrow keys move the tile cursor; Enter selects.`);
  openingRevision=cameraRevision;
  resizeBattlefield();
  $('#jump-column').value=String(state.core.x+1);$('#jump-row').value=String(state.core.y+1);
}
function applySettings(){
  view.reducedMotion=!!settings.reducedMotion;
  view.models=settings.models!==false&&!settings.highContrast;
  document.body.classList.toggle('high-contrast',!!settings.highContrast);document.body.classList.toggle('large-text',!!settings.largeText);document.body.classList.toggle('reduced-motion',!!settings.reducedMotion);view.hideFlashes=!!settings.hideFlashes;view.palette=settings.palette;$('#notification').setAttribute('aria-live','off');$('#screen-reader').setAttribute('aria-live',settings.announcements?'polite':'off');if(appliedQuality!==Number(settings.quality)){appliedQuality=Number(settings.quality);renderer.resize(appliedQuality);invalidateScene();}geometryDirty=true;settingsDirty=false;}
function persistSettings(){settingsDirty=true;return preferences.request(()=>({...settings}));}
function nextCheckpointTime(){checkpointClock=Math.max(Date.now(),checkpointClock+1);return checkpointClock;}
function checkpointSnapshot(source=state){if(!game.validateState(source)){const error=new Error('The current game state cannot be saved safely.');error.name='InvalidGameStateError';throw error;}source.session={speed,paused};source.checkpointAt=nextCheckpointTime();return{...source,events:[]};}
function isExpedition(){return state.mode==='expedition';}
function terminal(){return ['won','lost'].includes(state.phase);}
function currentExpeditionResult(){return isExpedition()?scoreExpedition(state):null;}
function needsCampaignCommit(){return state.phase==='won'&&['campaign','replay'].includes(state.mode)&&(!campaignHistoryAvailable()||!progress.completed.includes(state.level)||completion.epoch===runEpoch&&['saving','failed'].includes(completion.status));}
function needsExpeditionCommit(){return isExpedition()&&terminal()&&!!currentExpeditionResult()?.eligible&&!(completion.epoch===runEpoch&&completion.status==='saved');}
function needsCompletionCommit(){return needsCampaignCommit()||needsExpeditionCommit();}
function emergencySave(){if(!startupReady||faulted||!hasRun||!['build','wave'].includes(state.phase)&&!needsCompletionCommit())return;try{const snapshot=checkpointSnapshot();localStorage.setItem('slimewar-emergency',JSON.stringify({savedAt:snapshot.checkpointAt,snapshot:encodeState(snapshot)}));}catch{/* The last durable checkpoint is preserved when synchronous fallback is full. */}}
function canCheckpoint(){return startupReady&&!faulted&&hasRun&&(state.phase==='build'||state.phase==='wave');}
function requestCheckpoint(urgent=false){
  if(!canCheckpoint())return Promise.resolve({ok:false,canceled:true});
  const source=state;
  return autosaves.request(()=>({snapshot:checkpointSnapshot(source),revision:checkpointRevision}),{tag:runEpoch,urgent});
}
function checkpoint(urgent=false){
  checkpointRevision++;
  return requestCheckpoint(urgent);
}
async function periodicCheckpoint(simulating){
  if(!canCheckpoint())return;
  const confirmed=durableAutosave,queue=autosaves.getStats();
  if(simulating||checkingAutosave||confirmed?.epoch!==runEpoch||confirmed.revision!==checkpointRevision||queue.pending||queue.inFlight||queue.queuedResets){
    void requestCheckpoint();return;
  }
  // A different tab can replace or clear the automatic record after our write.
  checkingAutosave=true;
  let present=false;
  try{present=await store.hasAutoReceipt(confirmed.receipt);}
  catch{/* Retry the save when durable storage cannot confirm the old record. */}
  finally{checkingAutosave=false;}
  if(confirmed!==durableAutosave||confirmed.epoch!==runEpoch)return;
  if(!present||confirmed.revision!==checkpointRevision)void requestCheckpoint();
}
function pause(value=!paused){
  if(faulted)return;
  const restoreFocus=!value&&scoutPreview&&document.activeElement===$('#resume-button');
  const returningFlag=!value&&scoutPreview?.type==='flag-pulse';
  const returningWard=!value&&isBuildPreviewFocus(scoutPreview?.type)&&currentWardPlan();
  if(paused!==!!value){
    commandPanelEpoch++;battleFrameReady=false;
    if(value)dismissNotice(advanceNotice);
    if(buildPlan)buildPlanVersion++;
  }
  paused=!!value;setRallyMapPicker();cancelViewInput();
  if(!paused)setScoutPreview();
  if(restoreFocus)canvas.focus({preventScroll:true});
  if((returningWard&&canAimWard())||(returningFlag&&canAimPulse())){
    // Restore the compact caption before positioning the map. The scout
    // instructions and Resume button can be taller than the viewport.
    if(returningFlag)refreshPulsePreview();else refreshWardPreview();
    canvas.scrollIntoView({block:'center',behavior:'instant'});
  }
  update();void checkpoint(true);
}
function isBuildPreviewFocus(type){return type==='nearby-build-site'||type==='staged-build-site';}
function clearSupplyReview(){
  if(!supplyReviewDraft)return;
  supplyReviewDraft=null;
  const control=$('#return-to-build-draft');
  control.hidden=control.disabled=true;
  $('#supply-draft-forecast').hidden=true;
  writeText('#supply-draft-forecast','');
}
function clearBuildPlan(){
  clearSupplyReview();
  if(isBuildPreviewFocus(scoutPreview?.type))setScoutPreview();
  buildPlan=null;displayedBuildPlan=null;buildPlanSuggestion=null;buildPlanSuggestionLost=false;towerPlanCache=null;buildPlanVersion++;
  placementSupplyCache=null;
  view.buildPlan=null;view.suggestedBuildSite=null;invalidateScene();
}
function stageBuildPlan(type,x,y,foundryId=null){
  cancelViewInput();setCursor({x,y});
  buildPlan={epoch:runEpoch,type,x,y,foundryId};buildPlanVersion++;update();
}
function clearSelection(){setScoutPreview();clearBuildPlan();setRallyMapPicker();terrainQuoteCache=null;cancelViewInput();pulseMode=false;editTower=null;deployTower=null;selectionPoints.clear();view.selectedTiles=[];selectionDirty=false;selectionPage=0;pending=null;}
function syncSelection(){if(selectionDirty){view.selectedTiles=[...selectionPoints.values()];selectionVersion++;selectionDirty=false;}}
function adoptRun(next,{resuming=false}={}){
  if(needsCompletionCommit()){
    notify(isExpedition()?'Save this expedition result before starting or loading another run.':'Save the completed level before starting or loading another run.');
    if(!endHandled)void finish();else openMenu('result');
    return false;
  }
  if(resuming)game.reinforceBarracks(next);
  if(!resuming&&settings.physicalCombat===true)game.setPhysicalCombat(next,true);
  battleFrameReady=false;
  void autosaves.invalidate();void slotLoads.invalidate();void recordReads.invalidate();void recoveryReads.invalidate();void campaignReads.invalidate();runEpoch++;completion={epoch:runEpoch,status:'idle',error:null};cancelViewInput();state=next;debriefReport=null;debriefOwner=null;debriefRevision=-1;debriefPhase=null;debriefCheats=-1;supplyReport=null;supplyOwner=null;cancelTrainingFocus();trainingVisible=true;trainingLesson=null;hasRun=true;faulted=false;$('#recovery-overlay').hidden=true;paused=!!resuming;speed=resuming&&state.session?.speed===2?2:1;endHandled=false;selectedType=resuming?null:next.mode==='expedition'?next.expedition.allowedTowers[0]:'bolt';selectedTower=null;selectedNode=state.resourceNodes[0]?.id||1;nodePage=0;atlasChapter=getMission(state.level).chapter;atlasLevel=state.level;expeditionChapter=atlasChapter;rallyInputOwner=null;priorityIntent=null;clearSelection();configureView();closeMenu();update();void checkpoint(true);return true;
}
function launch(level,mode='campaign',seed){if(needsCompletionCommit())return adoptRun(null);if(!adoptRun(game.createLevel(level,mode,seed)))return false;notify(`Level ${level}. ${state.objective.type==='capture'?'Capture and hold the neutral node.':'Destroy the Flood core.'}`);return true;}
function launchExpedition(profile,seed=73491){
  if(needsCompletionCommit())return adoptRun(null);
  if(!Number.isInteger(seed)||seed<0||seed>4294967295)throw new Error('Choose a whole seed from 0 through 4,294,967,295.');
  const next=game.createExpedition(profile,seed);
  if(!adoptRun(next))return false;
  expeditionSeed=seed;notify(`${next.expedition.title}. ${actualObjective()}`);return true;
}
function restartRun(){return isExpedition()?launchExpedition(state.expedition,state.seed):launch(state.level,state.mode,getKnownRunSeed(state)??undefined);}
function allowsTower(type){return !isExpedition()||state.expedition.allowedTowers.includes(type);}
function markExpeditionPractice(){if(isExpedition())state.usedCheats=true;}
function action(result,message,{mapChanged=false}={}){
  if(!result?.ok){notify(result?.reason||'Unable to complete that action.');return false;}
  hasRun=true;markWorldChanged();
  const terrainEdited=Array.isArray(result.changes);
  if(terrainEdited){terrainChange++;terrainQuoteCache=null;}
  if(mapChanged||terrainEdited)markMapChanged();
  if(message)notify(message);
  beep();update();void checkpoint();return true;
}
function chosen(){return state.towers.find(tower=>tower.id===selectedTower);}
function currentMission(){
  if(isExpedition())return{...state.mission,title:state.expedition.title,briefing:state.expedition.briefing};
  if(state.mission)return state.mission;
  const profile=getMission(state.level);
  return state.level<=10?profile:{id:`legacy-${state.level}`,chapter:profile.chapter,regionId:'legacy',regionName:'Legacy mission layout',title:`Level ${String(state.level).padStart(3,'0')} · preserved expedition`,briefing:'This checkpoint keeps its original terrain and encounter positions. New expeditions from the atlas use the regional layouts.'};
}
function missionSummary(){const mission=currentMission();return{id:mission.id,level:state.level,chapter:mission.chapter,regionId:mission.regionId,regionName:mission.regionName,title:mission.title,briefing:mission.briefing};}
function nextCampaignLevel(){return getCampaignContinuation(progress.completed,state.level).nextCampaignLevel;}
function missionUnlocked(level){return campaignHistoryAvailable()&&canPlayCampaignLevel(level,progress.completed,hasRun?state:null);}
function missionObjective(level){return level%2?`Capture and continuously hold for ${30+5*(level-1)} seconds.`:'Destroy the 1,000-HP Flood source.';}
function actualObjective(){
  if(state.objective.type==='capture')return `Capture and continuously hold for ${state.objective.holdRequired} seconds.`;
  if(state.objective.type==='survive')return state.expedition.endless?'Survive as long as possible; end the expedition to bank a local result.':`Keep the home standing for ${state.objective.holdRequired} active seconds.`;
  return 'Destroy the 1,000-HP Flood source.';
}
function* nearbyTiles(point,radius){
  const span=Math.floor(radius);
  for(let y=Math.max(0,point.y-span);y<=Math.min(state.height-1,point.y+span);y++){
    for(let x=Math.max(0,point.x-span);x<=Math.min(state.width-1,point.x+span);x++){
      if(Math.hypot(x-point.x,y-point.y)<=radius)yield state.tiles[y*state.width+x];
    }
  }
}
function isPulsePatch(tile){
  return tile?.slime>0&&(tile.x!==state.flood.x||tile.y!==state.flood.y);
}
function pulsePatchNear(point){
  if(point)for(const tile of nearbyTiles(point,game.PULSE_RADIUS)){
    if(isPulsePatch(tile))return {x:tile.x,y:tile.y};
  }
  return null;
}
function hasPulseTarget(){return state.flood.hp>0&&!!pulsePatchNear(state.flood);}
function readTrainingReport(){
  const ready=state.mode==='tutorial'&&state.phase==='wave'&&game.getPulseCooldown(state)===0;
  const target=ready?(pulsePatchNear(state.flood)||pulsePatchNear(state.neutral)||pulsePatchNear(state.core)):null;
  return createTrainingReport(state,target);
}
function assaultBuildSite(type){
  const mortar=type==='mortar';
  const goal=state.flood;
  const radius=game.TOWER_TYPES[type].range;
  const objectiveDistance=site=>Math.hypot(site.x-goal.x,site.y-goal.y);
  const homeDistance=site=>Math.hypot(site.x-state.core.x,site.y-state.core.y);
  const sites=[...nearbyTiles(goal,radius)].filter(site=>!mortar||objectiveDistance(site)>game.TOWER_TYPES.bolt.range);
  sites.sort((a,b)=>{
    const homeOrder=homeDistance(a)-homeDistance(b);
    return mortar?(objectiveDistance(b)-objectiveDistance(a)||homeOrder):homeOrder;
  });
  for(const {x,y} of sites){
    const quote=game.quoteTowerPlacement(state,type,x,y);
    if(quote.ok||placementNeedsResources(quote))return {x,y,quote};
  }
  return null;
}
function resourceShortfall(cost){
  const needed=cost-game.getWholeResources(state.coins);
  return `${formatAmount(needed)} more ${needed===1?'resource':'resources'}`;
}
function reservePaymentIssue(cost){
  const reason=game.purchasePaymentError(state,cost);
  return reason===`You need ${cost} resources.`?null:reason;
}
function scoutShortfall(quote){return resourceShortfall(quote.cost);}
function assaultBriefingPlan(){
  const cannon=assaultBuildSite('bolt'),mortar=assaultBuildSite('mortar');
  const pulseTarget=hasPulseTarget(),cooldown=Math.ceil(game.getPulseCooldown(state));
  const pulseReady=pulseTarget&&state.phase==='wave'&&cooldown===0;
  const recommended=cannon?.quote.ok?'bolt':mortar?.quote.ok?'mortar':pulseReady?'pulse':cannon?'bolt':mortar?'mortar':'home';
  const cannonStatus=!cannon?'No clear cannon site reaches the core.'
    :cannon.quote.ok?'A clear cannon site can reach the core.':`The cannon needs ${scoutShortfall(cannon.quote)}.`;
  const mortarStatus=!mortar?'No clear mortar site reaches the core from beyond cannon range.'
    :mortar.quote.ok?'A clear mortar site can reach the core.':`The mortar needs ${scoutShortfall(mortar.quote)}.`;
  const pulseStatus=!pulseTarget?'The ground around the core is clear of Flood.'
    :state.phase==='build'?'Start defending to use Nature’s pulse.'
    :cooldown>0?`Nature’s pulse recharges in ${cooldown} active ${cooldown===1?'second':'seconds'}.`
    :'Nature’s pulse is ready to clear Flood around the core.';
  return {recommended,summary:`${cannonStatus} ${mortarStatus} ${pulseStatus}`};
}
function focusBattlefield(scrollTarget=canvas){
  canvas.focus({preventScroll:true});
  scrollTarget.scrollIntoView({block:'center',behavior:'instant'});
}
function scoutGuidance({type,x,y}){
  if(!['build','wave'].includes(state.phase))return null;
  if(type==='flag-pulse')return pulseMode==='flag'&&createFlagRecovery(state)?.pulse
    ?'Resume, then tap the flag or press Enter to cast Nature’s pulse.':null;
  if(type==='capture-zone'){
    const flag=state.neutral;
    if(state.objective.type!=='capture'||!flag||Math.hypot(x-flag.x,y-flag.y)>game.CAPTURE_RADIUS)return null;
    return state.tiles[y*state.width+x].slime>0
      ?'Flood here contests the flag. Inspect the tile below the map.'
      :'This tile is inside the flag ring. Inspect its details below the map.';
  }
  if(type==='attack-target')return 'The ring marks the attack preview. Resume to continue playing.';
  if(type==='rally-route')return rallyPreviewStatus.textContent;
  if(type==='nearby-build-site')return 'The diamond marks the suggested tile. Resume to use it.';
  if(type==='staged-build-site')return 'The outline marks your staged tile. Resume to change or use the draft.';
  if(type==='practice-pulse')return state.phase==='wave'&&game.getPulseCooldown(state)===0&&isPulsePatch(state.tiles[y*state.width+x])
    ?'Resume, choose Nature’s pulse and tap the marked tile.':null;
  if(type==='home')return 'Resume to place defenses on clear ground around home.';
  if(type==='pulse'){
    if(!hasPulseTarget())return null;
    if(state.phase==='build')return 'Resume and start defending to use Nature’s pulse.';
    if(game.getPulseCooldown(state)>0)return 'Resume and wait for Nature’s pulse to recharge.';
    return 'Resume, choose Nature’s pulse and tap the marked tile.';
  }
  const quote=game.quoteTowerPlacement(state,type,x,y);
  if(quote.ok&&settings.planBuild)
    return 'Resume and select the marked tile. Confirm the draft in Orders to build.';
  if(quote.ok)return 'Resume to build on the marked tile.';
  if(!placementNeedsResources(quote))return null;
  return `${state.phase==='build'?'Resume and start defending':'Resume'} to earn ${scoutShortfall(quote)}.`;
}
function setScoutPreview(target=null){
  if(!target&&!scoutPreview)return;
  cancelViewInput();
  scoutPreview=target;
  $('#pause-overlay').classList.toggle('scout-preview',!!target);
  const placement=isBuildPreviewFocus(target?.type);
  canvas.closest('.battlefield-frame').classList.toggle('compact-scout',!!target);
  if(placement)setAimLayout('aiming-ward',false);
  geometryDirty=true;
  $('#scout-target').hidden=$('#scout-guidance').hidden=!target;
  if(target){
    const {type,x,y}=target;
    const label=({'capture-zone':'Capture zone','flag-pulse':'Flag pulse target',home:'Home defenses',pulse:'Nature’s pulse target','practice-pulse':'Practice pulse target','attack-target':'Previewed attack target','rally-route':'Proposed Barracks rally','nearby-build-site':'Nearby placement suggestion','staged-build-site':'Staged placement'})[type]||`${game.TOWER_TYPES[type].name} site`;
    writeText('#scout-target',`${label}. Column ${x+1}, row ${y+1}.`);
    canvas.setAttribute('aria-describedby','scout-target scout-guidance');
  }else{
    writeText('#scout-target','');writeText('#scout-guidance','');
    canvas.removeAttribute('aria-describedby');
  }
}
function refreshScoutGuidance(){
  if(!scoutPreview)return;
  const guidance=scoutGuidance(scoutPreview);
  if(guidance===null)setScoutPreview();
  else writeText('#scout-guidance',guidance);
}
function focusScoutTarget({x,y},type){
  focusTile(x,y);
  setScoutPreview({type,x,y});refreshScoutGuidance();
  dismissNotice();
  // A briefing can close before the next paint. Include the pause instructions
  // when centering, but keep the map in view if the whole preview cannot fit.
  $('#pause-overlay').hidden=!paused;
  canvas.focus({preventScroll:true});
  frameScoutPreview();
}
function frameScoutPreview(){
  canvas.closest('.battlefield-frame').scrollIntoView({block:'center',behavior:'instant'});
  canvas.scrollIntoView({block:'nearest',behavior:'instant'});
  if(!scoutPreview||!paused)return;
  // The caption can shrink the map after focusTile clamps an edge target.
  const bounds=canvas.getBoundingClientRect();
  if(!bounds.width||!bounds.height)return;
  configureCamera(view.camera,state.width,state.height,bounds.width,bounds.height);
  const {x,y}=scoutPreview;
  focusCamera(view.camera,x+.5,y+.5,view.camera.zoom);
  const resumeOverflow=Math.ceil($('#resume-button').getBoundingClientRect().bottom-window.innerHeight);
  const mapClearance=bounds.top-$('.battle-bar').getBoundingClientRect().bottom;
  // Use any extra gap above the map to reveal Resume without hiding the target.
  if(resumeOverflow>0&&resumeOverflow<=mapClearance)
    window.scrollBy({top:resumeOverflow,behavior:'instant'});
}
// Match the simulation's whole-second boundary tolerance in the displayed clock.
function wholeSeconds(seconds){return Math.max(0,Math.floor(seconds+1e-8));}
function clock(seconds){const whole=wholeSeconds(seconds);return `${Math.floor(whole/60)}:${String(whole%60).padStart(2,'0')}`;}
function defenseStats(type,definition){
  const range=definition.range?`Starting range ${definition.range} tiles. `:'';
  if(type==='medic')return`${range}${definition.maxHp} starting HP. Starts at 18 HP for 3 targets every 1.5 seconds. Each upgrade adds 9 HP per repair and one target, and shortens the interval.`;
  if(type==='relay')return`${range}${definition.maxHp} starting HP. Attack speed starts at ×1.15 and gains ×0.10 per upgrade, up to ×2.15. Upkeep ${definition.upkeep} points per second.`;
  return`${range}${definition.damage?`${definition.damage} base damage${definition.interval?` every ${definition.interval} seconds`:''}. `:''}${definition.maxHp} starting HP.`;
}
function chooseTower(type){if(!allowsTower(type))return notify('This defense is outside the expedition loadout.');view.inspect=false;cameraUI();clearSelection();selectedType=type;selectedTower=null;showPanel('defenses');update();}
function cancelSupplyReviewInput(){
  buildPlanVersion++;
  cancelMapFocus();cancelTrainingFocus();setScoutPreview();cancelViewInput();
  $('#build-plan-confirm').disabled=true;
}
function showPanel(which,{reviewDraft=false}={}){
  const changed=basePanel.hidden!==(which!=='base');
  defensesPanel.hidden=which!=='defenses';basePanel.hidden=which!=='base';
  $('#defenses-tab').setAttribute('aria-selected',String(which==='defenses'));$('#base-tab').setAttribute('aria-selected',String(which==='base'));
  if(which==='base'&&!reviewDraft)clearSelection();
  if(which==='defenses'&&supplyReviewDraft){clearSupplyReview();cancelSupplyReviewInput();}
  if(changed){commandPanelEpoch++;cancelViewInput();cancelMapFocus();update(false);}
}
function activate(x,y){
  try{
  if(faulted||$('#menu').open||scoutPreview||supplyReviewDraft)return;
  if(view.inspect){setCursor({x,y},{announce:true});inspectionDirty=true;return;}
  const defensesOpen=!defensesPanel.hidden;
  const canPlace=defensesOpen&&!!selectedType;
  if(canPlace&&settings.planBuild&&!pulseMode&&!editTower&&!deployTower&&['build','wave'].includes(state.phase)){
    stageBuildPlan(selectedType,x,y);return;
  }
  if(paused)return notify('Resume before changing your defenses.');
  if(!['build','wave'].includes(state.phase))return;
  setCursor({x,y});
  if(defensesOpen&&rallyMapTower!==null){
    const tower=chosen();
    if(tower?.id!==rallyMapTower||view.pan||!canPickRally(tower)){setRallyMapPicker();return;}
    cancelViewInput();
    rallyColumn.value=String(x+1);rallyRow.value=String(y+1);
    update(false);return;
  }
  if(defensesOpen&&pulseMode){
    const flagCast=pulseMode==='flag';
    if(flagCast&&(state.neutral?.x!==x||state.neutral?.y!==y))
      return notify('Tap the flag to cast. Cancel targeting in Orders to aim elsewhere.');
    if(flagCast&&!createFlagRecovery(state)?.pulse){
      pulseMode=false;cancelViewInput();update();
      return notify('The flag no longer needs this pulse. Check Mission briefing.');
    }
    const result=game.usePurge(state,x,y);
    if(action(result,null,{mapChanged:true})){
      pulseMode=false;
      if(!flagCast){
        if(!result.affected)notify(`Pulse hit no Flood. Recharging for ${game.PULSE_RECHARGE}s.`);
        else if(result.cleared<result.affected)notify(`Pulse hit ${result.affected} Flood ${result.affected===1?'tile':'tiles'} and cleared ${result.cleared}.`);
        else notify(`Pulse cleared ${result.cleared} Flood ${result.cleared===1?'tile':'tiles'}.`);
      }else{
        const zone=game.createCaptureZoneReport(state);
        if(zone.contested)notify('Flood still contests the flag. Clear the remaining tiles before the hold can start.');
        else if(!zone.friendly)notify('Flag cleared. Use Help to scout a cannon position inside the ring.');
        else notify('Flag cleared. Keep a defender inside the ring to hold it.');
      }
    }
    update();return;
  }
  if(defensesOpen&&editTower){const key=y*state.width+x;if(selectionPoints.has(key))selectionPoints.delete(key);else selectionPoints.set(key,{x,y});selectionDirty=true;pending=null;update();return;}
  if(defensesOpen&&deployTower!==null){
    if(!canAimWard())return;
    if(settings.planBuild)stageBuildPlan('ward',x,y,deployTower);
    else deployWardAt(deployTower,x,y);
    return;
  }
  const tower=state.towers.find(t=>t.x===x&&t.y===y);
  if(tower){selectedTower=tower.id;selectedType=null;showPanel('defenses');update();return;}
  const soldier=state.soldiers.find(s=>s.alive&&Math.round(s.x)===x&&Math.round(s.y)===y);
  if(soldier){selectedTower=soldier.towerId;selectedType=null;showPanel('defenses');update();return;}
  if(x===state.core.x&&y===state.core.y){showPanel('base');update();return;}
  if(state.neutral?.x===x&&state.neutral?.y===y)return notify(`Keep a friendly defense within 1.5 tiles and hold for ${state.objective.holdRequired} seconds without nearby Flood.`);
  if(x===state.flood.x&&y===state.flood.y)return notify(state.flood.hp>0?`Flood core: ${Math.ceil(state.flood.hp)} / 1,000 HP.`:createFloodReport(state).detail);
  if(canPlace)action(game.placeTower(state,selectedType,x,y));
  }catch(error){protectCheckpoint(error);}
}
function cameraUI(){if(inspectionKey[5]!==view.inspect||inspectionKey[6]!==view.pan)inspectionDirty=true;invalidateScene();$('#inspect-button').setAttribute('aria-pressed',String(view.inspect));$('#tile-inspection').hidden=!view.inspect;canvas.classList.toggle('inspecting',view.inspect);writeText('#zoom-value',`${Math.round(view.camera.zoom/28*100)}%`);$('#pan-button').setAttribute('aria-pressed',String(view.pan));$('#heights-button').setAttribute('aria-pressed',String(view.showHeights));canvas.classList.toggle('panning',view.pan);$('#pause-overlay').classList.toggle('pan-enabled',view.pan||view.inspect||settings.planBuild);}
function stopFollow(){follow='free';$('#follow-target').value='free';}
function pan(dx,dy,fromPointer=false){openingRevision=null;if(!fromPointer){setScoutPreview();cancelViewInput();cameraRevision++;}stopFollow();panCamera(view.camera,dx,dy);cameraUI();}
function focusTile(x,y){setScoutPreview();cancelMapFocus();cancelViewInput();cameraRevision++;stopFollow();focusCamera(view.camera,x+.5,y+.5,28);setCursor({x,y},{announce:true});cameraUI();}
function showOverview(){
  cancelMapFocus();cancelTrainingFocus();
  setScoutPreview();cancelViewInput();cameraRevision++;stopFollow();resetCamera(view.camera);cameraUI();
}
function togglePan(){setScoutPreview();setRallyMapPicker();view.inspect=false;cancelViewInput();view.pan=!view.pan;cameraUI();}
let boundsViewportHeight=0;
function refreshBounds(){
  const next=canvas.getBoundingClientRect();
  if(!canvasBounds||['width','height'].some(key=>Math.abs(canvasBounds[key]-next[key])>.1))invalidateScene();
  if(canvasBounds&&['left','top','width','height'].some(key=>Math.abs(canvasBounds[key]-next[key])>.1)){layoutEpoch++;cancelViewInput();}
  canvasBounds=next;boundsViewportHeight=window.innerHeight;geometryDirty=false;
}
function pointerPosition(event){const bounds=canvasBounds||(canvasBounds=canvas.getBoundingClientRect());return{x:event.clientX-bounds.left,y:event.clientY-bounds.top};}
function inputToken(){return`${runEpoch}|${layoutEpoch}|${cameraRevision}|${paused}|${faulted}|${view.pan}|${selectedType}|${selectedTower}|${editTower}|${deployTower}|${pulseMode}|${settings.planBuild}|${buildPlanVersion}|${rallyMapRevision}`;}
function pointerSample(event){const point=pointerPosition(event);return{pointerId:event.pointerId,x:point.x,y:point.y,pointerType:event.pointerType,button:event.button,buttons:event.buttons,isPrimary:event.isPrimary};}
function tileFromPoint(point){const world=screenToWorld(view.camera,point),x=Math.floor(world.x),y=Math.floor(world.y);return x>=0&&y>=0&&x<state.width&&y<state.height?{x,y}:null;}
function applyPointer(result){
  if(scoutPreview){
    // Keep the initial inspection pinned until a deliberate tap, never a hover.
    if(scoutPreview.type!=='capture-zone'||!view.inspect||!result.tap)return;
    setScoutPreview();
  }
  if(result.pan.x||result.pan.y)pan(result.pan.x,result.pan.y,true);
  if(result.hover)setCursor(tileFromPoint(result.hover));
  if(result.tap){
    const tile=tileFromPoint(result.tap);
    if(tile){if(view.camera.zoom<8)focusTile(tile.x,tile.y);else activate(tile.x,tile.y);}
  }
}
canvas.addEventListener('pointerdown',event=>{
  if(faulted||$('#menu').open)return;refreshBounds();
  const sample=pointerSample(event),result=input.down(sample,{pan:view.pan,token:inputToken()});
  if(result.accepted){stopFollow();if(event.pointerType==='touch'&&(canAimPulse()||canAimWard()))setCursor(tileFromPoint(sample));}
  if(result.preventDefault)event.preventDefault();if(result.capture)try{canvas.setPointerCapture(event.pointerId);}catch{}
});
canvas.addEventListener('pointermove',event=>{
  const coalesced=event.getCoalescedEvents?.()||[];
  for(const sample of coalesced)input.move(pointerSample(sample),{token:inputToken()});
  const sample=pointerSample(event),result=input.move(sample,{token:inputToken()});
  if(result.accepted&&event.pointerType==='touch'&&(canAimPulse()||canAimWard()))setCursor(tileFromPoint(sample));
  if(result.preventDefault)event.preventDefault();
});
canvas.addEventListener('pointerup',event=>{refreshBounds();const result=input.up(pointerSample(event),{token:inputToken()});if(result.preventDefault)event.preventDefault();applyPointer(result);});
for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,event=>input.cancel(event.pointerId));
canvas.addEventListener('wheel',event=>{
  if(faulted||$('#menu').open||!view.pan||event.ctrlKey||event.metaKey||!Number.isFinite(event.deltaY)||event.deltaY===0)return;
  event.preventDefault();input.cancel();cameraRevision++;uiCounters.wheelEvents++;
  const units=event.deltaMode===1?16:event.deltaMode===2?(canvasBounds?.height||600):1;
  wheelDelta=Math.max(-2000,Math.min(2000,wheelDelta+event.deltaY*units));wheelAnchor=pointerPosition(event);
},{passive:false});
window.addEventListener('blur',()=>{cancelViewInput();suspendForLifecycle();});
window.addEventListener('scroll',()=>{cancelViewInput();geometryDirty=true;},{passive:true,capture:true});
canvas.addEventListener('keydown',event=>{
  if(faulted||$('#menu').open||event.ctrlKey||event.altKey||event.metaKey)return;
  const key=event.key;
  if(event.repeat&&['p','P','i','I','Enter'].includes(key)){event.preventDefault();return;}
  if(key==='Home'){event.preventDefault();showOverview();return;}
  if(['+','=','-'].includes(key)){event.preventDefault();cancelViewInput();cameraRevision++;zoomCamera(view.camera,view.camera.zoom*(key==='-'?.8:1.25));cameraUI();return;}
  if(key.toLowerCase()==='i'){event.preventDefault();toggleInspection();return;}
  if(key.toLowerCase()==='p'){togglePan();return;}
  if(key.startsWith('Arrow')){
    event.preventDefault();
    setScoutPreview();
    if(view.pan){pan(key==='ArrowLeft'?60:key==='ArrowRight'?-60:0,key==='ArrowUp'?60:key==='ArrowDown'?-60:0);return;}
    const point=view.hover||state.core;
    setCursor({x:Math.max(0,Math.min(state.width-1,point.x+(key==='ArrowRight'?1:key==='ArrowLeft'?-1:0))),y:Math.max(0,Math.min(state.height-1,point.y+(key==='ArrowDown'?1:key==='ArrowUp'?-1:0)))},{announce:true});
    const screen=worldToScreen(view.camera,{x:view.hover.x+.5,y:view.hover.y+.5});
    if(screen.x<20||screen.y<20||screen.x>view.camera.viewportWidth-20||screen.y>view.camera.viewportHeight-20)focusTile(view.hover.x,view.hover.y);
    return;
  }
  if(key==='Enter'){
    event.preventDefault();if(scoutPreview)return;
    // Zooming or panning can leave the keyboard cursor outside the map view.
    // Reveal it first. A separate key press is required to act on that tile.
    const tile=view.hover||state.core,camera=view.camera;
    if(camera.zoom<8||!targetInView({x:tile.x+.5,y:tile.y+.5})){
      focusTile(tile.x,tile.y);return;
    }
    if(!view.pan)activate(tile.x,tile.y);
  }
});
document.addEventListener('keydown',event=>{if(event.repeat&&[' ','Enter'].includes(event.key)&&event.target instanceof Element&&event.target.closest('#view-map,#view-orders,#pause-button,#resume-button,#objective-help,#briefing-resume,#pan-button,#heights-button,#speed-button,#training-toggle,#training-next,#training-reference,#inspect-button,#focus-home,#focus-objective,#focus-source'))event.preventDefault();},{capture:true});
$('#build-planning').addEventListener('change',event=>{if(defensesPanel.hidden){update(false);return;}settings.planBuild=event.target.checked;clearSelection();cameraUI();void persistSettings();update();});
$('#build-plan-cancel').addEventListener('click',()=>{if($('#defenses-panel').hidden)return;clearBuildPlan();cancelViewInput();update();});
bindIntent('#build-plan-suggestion',()=>{
  const plan=buildPlan,suggestion=buildPlanSuggestion;
  if(faulted||paused||$('#menu').open||$('#defenses-panel').hidden||!settings.planBuild||!plan||plan!==displayedBuildPlan||!suggestion)return;
  if(plan!==(plan.type==='ward'?currentWardPlan():currentTowerPlan()))return;
  const current=nearbySiteForPlan(plan);
  if(!current||current.x!==suggestion.x||current.y!==suggestion.y){
    notify('The nearby placement changed. Review the updated preview.');update(false);return;
  }
  cancelTrainingFocus();cancelMapFocus();
  stageBuildPlan(plan.type,current.x,current.y,plan.foundryId);
},()=>[buildPlanVersion,buildPlanSuggestion?.x,buildPlanSuggestion?.y]);
bindIntent('#build-plan-confirm',()=>{
  if(faulted||paused||$('#menu').open||$('#defenses-panel').hidden||!settings.planBuild||!buildPlan)return;
  const plan=buildPlan;if(plan.epoch!==runEpoch)return;
  // A different tile can be staged before the next frame displays it.
  if(plan!==displayedBuildPlan){
    update(false);
    notify(plan.type==='ward'?'Review the updated ward preview before deploying.':'Review the updated build preview before confirming.');
    return;
  }
  if(plan.type==='ward'){
    if(currentWardPlan()!==plan)return;
    if(deployWardAt(plan.foundryId,plan.x,plan.y))clearBuildPlan();
    else update();
    return;
  }
  if(plan.type!==selectedType)return;
  const quote=game.quoteTowerPlacement(state,plan.type,plan.x,plan.y);
  if(!quote.ok){notify(quote.reason);update();return;}
  clearBuildPlan();action(game.placeTower(state,plan.type,plan.x,plan.y),'Defense built.');
},()=>[buildPlanVersion]);
// Only move focus and the document. Keep the player's camera, tool, active
// command panel and any draft intact, even when these jumps arrive in a burst.
function visitBattleSection(map){
  if(!startupReady||faulted||document.hidden||$('#menu').open)return;
  cancelMapFocus();cancelTrainingFocus();cancelViewInput();
  commandPanelEpoch++;
  if(map&&paused&&scoutPreview){
    canvas.focus({preventScroll:true});
    frameScoutPreview();
  }else if(map)focusBattlefield();
  else{
    const tab=defensesPanel.hidden?$('#base-tab'):$('#defenses-tab');
    tab.focus({preventScroll:true});
    $('#commands').scrollIntoView({block:'start',behavior:'instant'});
  }
}
$('#view-map').addEventListener('click',()=>visitBattleSection(true));
$('#view-orders').addEventListener('click',()=>visitBattleSection(false));
$('#menu-button').addEventListener('click',()=>openMenu('main'));
$('#mission-briefing-button').addEventListener('click',()=>openMenu('briefing'));
$('#objective-help').addEventListener('click',()=>{
  if(canOpenObjectiveHelp()&&!$('#menu').open&&!document.hidden)openMenu('briefing');
});
$('#save-button').addEventListener('click',()=>openMenu('saves'));
$('#pause-button').addEventListener('click',()=>pause());$('#resume-button').addEventListener('click',()=>pause(false));
$('#start-button').addEventListener('click',()=>{
  if(paused){pause(false);return;}
  const result=game.startWave(state);
  if(result.ok)battleFrameReady=false;
  action(result,advanceNotice);
});
$('#speed-button').addEventListener('click',()=>{speed=speed===1?2:1;update();void checkpoint();});
$('#zoom-in').addEventListener('click',()=>{cancelViewInput();cameraRevision++;zoomCamera(view.camera,view.camera.zoom*1.25);cameraUI();});$('#zoom-out').addEventListener('click',()=>{cancelViewInput();cameraRevision++;zoomCamera(view.camera,view.camera.zoom*.8);cameraUI();});
$('#overview-button').addEventListener('click',showOverview);
$('#pan-button').addEventListener('click',togglePan);$('#heights-button').addEventListener('click',()=>{view.showHeights=!view.showHeights;cameraUI();});
for(const button of document.querySelectorAll('[data-pan]'))button.addEventListener('click',()=>{const direction=button.dataset.pan;pan(direction==='left'?60:direction==='right'?-60:0,direction==='up'?60:direction==='down'?-60:0);});
$('#follow-target').addEventListener('change',event=>{setScoutPreview();cancelViewInput();cameraRevision++;follow=event.target.value;});$('#follow-smoothing').addEventListener('input',event=>{const value=Number(event.target.value);if(Number.isFinite(value))smoothing=Math.max(0,Math.min(1,value));});
$('#jump-button').addEventListener('click',()=>{const x=Number($('#jump-column').value)-1,y=Number($('#jump-row').value)-1;if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=200||y>=100)return notify('Choose column 1–200 and row 1–100.');focusTile(x,y);});
$('#defenses-tab').addEventListener('click',()=>showPanel('defenses'));$('#base-tab').addEventListener('click',()=>{if(!supplyReviewDraft)showPanel('base');});
bindIntent('#review-draft-supply',()=>{
  if($('#defenses-panel').hidden||!canReviewDraftSupply())return;
  supplyReviewDraft=buildPlan;cancelSupplyReviewInput();showPanel('base',{reviewDraft:true});
  const control=$('#return-to-build-draft');
  control.hidden=control.disabled=false;
  control.focus({preventScroll:true});control.scrollIntoView({block:'center',behavior:'instant'});
},()=>[buildPlanVersion,document.hidden,$('#defenses-panel').hidden]);
bindIntent('#return-to-build-draft',()=>{
  if($('#base-panel').hidden||supplyReviewDraft!==buildPlan||!canReviewDraftSupply())return;
  showPanel('defenses');
  const control=$('#review-draft-supply');
  control.focus({preventScroll:true});control.scrollIntoView({block:'center',behavior:'instant'});
},()=>[buildPlanVersion,document.hidden,$('#base-panel').hidden]);
bindIntent('#pulse-button',()=>{
  if(faulted||$('#menu').open||$('#defenses-panel').hidden)return;
  if(pulseMode){
    pulseMode=false;setScoutPreview();cancelViewInput();update();notify('Pulse targeting canceled.');return;
  }
  if(paused||state.phase!=='wave'||game.getPulseCooldown(state)>0)return;
  clearSelection();view.inspect=false;view.pan=false;
  pulseMode='manual';selectedType=null;selectedTower=null;
  setCursor(view.hover||state.core);
  cameraUI();update();refreshPulsePreview();focusBattlefield();
  notify(pulseAimNotice);
},()=>[pulseMode,buildPlanVersion,$('#defenses-panel').hidden]);
$('#squad').addEventListener('toggle',()=>{if($('#squad').open)update();});
bindIntent('#upgrade-button',()=>{
  if(paused||faulted)return;
  const result=game.upgradeTower(state,selectedTower);
  action(result,'Tower upgraded.');
  const tower=result.tower||chosen();
  if(tower)renderTowerProgression(tower);
});
bindIntent('#sell-button',()=>{if(!paused&&action(game.sellTower(state,selectedTower),'Tower recycled.')){selectedTower=null;clearSelection();update();}});
const priorityContext=()=>({epoch:runEpoch,panelEpoch:commandPanelEpoch,id:selectedTower,level:chosen()?.level});
for(const type of['focus','pointerdown'])$('#target-priority').addEventListener(type,()=>{if(!defensesPanel.hidden)priorityIntent=priorityContext();});
$('#target-priority').addEventListener('change',event=>{
  const intent=priorityIntent||priorityContext();
  if(defensesPanel.hidden||intent.panelEpoch!==commandPanelEpoch){update(false);return;}
  priorityIntent=null;
  if(paused||!game.TARGET_PRIORITIES.includes(event.target.value)||intent.epoch!==runEpoch||intent.id!==selectedTower||intent.level!==chosen()?.level){notify('The selection changed. Choose the priority again.');update();return;}
  action(game.setTargetPriority(state,selectedTower,event.target.value),'Target priority updated.');
});
for(const field of [rallyColumn,rallyRow])field.addEventListener('input',()=>{
  if(rallyMapTower!==null)cancelViewInput();
  update(false);
});
bindIntent('#rally-map-pick',()=>{
  if(rallyMapTower!==null){setRallyMapPicker();return;}
  const tower=chosen();if(!canPickRally(tower))return;
  cancelTrainingFocus();view.pan=false;setRallyMapPicker(tower.id);
  focusTile(tower.x,tower.y);refreshInspection();focusBattlefield();
},()=>[rallyMapRevision]);
bindIntent('#review-rally-draft',()=>{
  if(rallyMapTower!==selectedTower||!canPickRally(chosen()))return;
  cancelViewInput();
  rallyColumn.focus({preventScroll:true});rallyColumn.scrollIntoView({block:'center',behavior:'instant'});
},()=>[rallyMapRevision]);
bindIntent('#rally-set',()=>{
  const tower=chosen();
  if(paused||!canPreviewRally(tower))return;
  const point=rallyDraft();
  if(!rallyPreviewResult?.ok||!rallyDraftKey(tower,point).every((value,index)=>Object.is(value,rallyPreviewKey[index]))){
    update(false);notify('Review the updated rally route, then choose Set rally point.');return;
  }
  if(action(game.setBarracksRally(state,tower.id,point),'Squad rally point set.'))setRallyMapPicker();
},()=>[mapRevision,rallyMapRevision,$('#defenses-panel').hidden]);
bindIntent('#rally-clear',()=>{
  if(!paused&&action(game.setBarracksRally(state,selectedTower,null),'Squad patrol resumed.'))setRallyMapPicker();
},()=>[rallyMapRevision]);
function craftFoundryCharges(count,message){
  if(paused)return;
  const result=game.craftBarrierCharge(state,selectedTower,count);
  if(action(result,message))renderFoundry(result.tower);
}
function deployWardAt(foundryId,x,y){
  cancelViewInput();
  if(!action(game.deployBarrierCharge(state,foundryId,x,y),'500-HP barrier deployed.'))return false;
  if(!chosen()?.charges)deployTower=null;
  return true;
}
bindIntent('#craft-one',()=>craftFoundryCharges(1,'One charge stored.'));
bindIntent('#craft-ten',()=>craftFoundryCharges(10,'Ten charges stored.'));
bindIntent('#deploy-button',()=>{
  if(paused||faulted||$('#menu').open||!['build','wave'].includes(state.phase))return;
  if(deployTower!==null){deployTower=null;clearBuildPlan();cancelViewInput();update();notify('Deployment canceled.');return;}
  const tower=chosen();
  if(tower?.type!=='foundry'||tower.hp<=0||!(tower.charges>0)||!allowsTower('foundry'))return;
  cancelTrainingFocus();clearSelection();view.inspect=false;view.pan=false;deployTower=tower.id;
  setCursor(view.hover||tower);cameraUI();update();refreshWardPreview();focusBattlefield();
  notify(settings.planBuild?wardPlanNotice:wardAimNotice);
},()=>[deployTower,chosen()?.charges]);
$('#terrain-select').addEventListener('click',()=>{if(paused||defensesPanel.hidden)return;view.inspect=false;cancelViewInput();editTower=editTower?null:selectedTower;selectionPoints.clear();selectionDirty=false;selectionPage=0;view.selectedTiles=[];pending=null;deployTower=null;view.showHeights=true;view.pan=false;cameraUI();update();});$('#terrain-delta').addEventListener('input',event=>{if(defensesPanel.hidden)return;view.delta=Number(event.target.value);pending=null;update();});$('#terrain-clear').addEventListener('click',()=>{if(defensesPanel.hidden)return;selectionPoints.clear();selectionDirty=false;view.selectedTiles=[];pending=null;update();});$('#terrain-cancel').addEventListener('click',()=>{if(defensesPanel.hidden)return;pending=null;update();});
bindIntent('#terrain-review',()=>{
  if(paused)return;
  syncSelection();
  const quote=game.quoteTerrainEdit(state,editTower,view.selectedTiles,view.delta);
  if(!quote.ok)return notify(quote.reason);
  pending={tower:editTower,positions:view.selectedTiles.map(p=>({...p})),delta:view.delta,quote};
  writeText('#terrain-preview',quote.changes.map(c=>`(${c.x+1},${c.y+1}) ${c.before} → ${c.after}`).join('; ')+`. Total ${quote.cost} resources.`);
  update();
});
bindIntent('#terrain-confirm',()=>{
  if(paused||!pending)return;
  const saved=pending,current=game.quoteTerrainEdit(state,saved.tower,saved.positions,saved.delta);
  if(!current.ok||current.transactionId!==saved.quote.transactionId||JSON.stringify(current.changes)!==JSON.stringify(saved.quote.changes)){
    pending=null;notify('Terrain changed. Review the current heights first.');update();return;
  }
  if(!current.affordable){notify(reservePaymentIssue(current.cost)??`Need ${resourceShortfall(current.cost)} to confirm.`);update();return;}
  pending=null;
  if(action(game.applyTerrainEdit(state,saved.tower,saved.positions,saved.delta,saved.quote.transactionId),'Terrain edit committed.')){
    selectionPoints.clear();selectionDirty=false;view.selectedTiles=[];
  }
  update();
});
function canChangeSupply(){return !paused&&!faulted&&!$('#menu').open&&!$('#base-panel').hidden;}
const supplyIntent=()=>[buildPlanVersion,$('#base-panel').hidden];
bindIntent('#upgrade-node',()=>{if(canChangeSupply())action(game.upgradeResourceNode(state,selectedNode),'Node output increased by 20%.');},supplyIntent);
bindIntent('#add-node',()=>{if(canChangeSupply())action(game.addResourceNode(state),'Resource node added.');},supplyIntent);
document.addEventListener('keydown',event=>{
  if(!startupReady)return;
  // Native controls own their keyboard behavior, including Space/Enter activation.
  // Check ancestors too: a button's label or an editable descendant can be the target.
  const editing=element=>element instanceof Element&&(element.isContentEditable||!!element.closest('input,select,textarea'));
  const activatesControl=element=>element instanceof Element&&!!element.closest('button,a[href],summary,[role="button"]');
  if(event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey)return;
  if(event.key==='Escape'&&!$('#menu').open&&rallyMapTower!==null){
    event.preventDefault();if(!event.repeat)setRallyMapPicker();return;
  }
  if(editing(event.target)||editing(document.activeElement))return;
  if([' ','Enter'].includes(event.key)&&(activatesControl(event.target)||activatesControl(document.activeElement)))return;
  if($('#menu').open)return;
  if(event.repeat&&[' ','m','M','c','C','F5','Escape'].includes(event.key)){event.preventDefault();return;}
  if(event.key===' '){event.preventDefault();pause();}
  if(event.key==='F5'){event.preventDefault();openMenu('saves');}
  if(event.key.toLowerCase()==='m')openMenu('main');
  if(event.key.toLowerCase()==='c')openMenu('cheats');
  const index=event.key==='0'?9:Number(event.key)-1;
  if(/^[0-9]$/.test(event.key)&&BUILD_TYPES[index])chooseTower(BUILD_TYPES[index]);
  if(event.key==='Escape'){clearSelection();selectedTower=null;selectedType=null;view.pan=false;cameraUI();update();}
});
// Backgrounding freezes the simulation immediately, before any asynchronous write.
// The native shell sends the same lifecycle signal even when WebView visibility lags.
function suspendForLifecycle(){
  dismissNotice(advanceNotice);
  commandPanelEpoch++;portableLifecycle++;
  cancelPortableWork();
  cancelMapFocus();cancelTrainingFocus();clearBuildPlan();setRallyMapPicker();view.effects=[];state.events=[];
  cancelViewInput();last=0;battleFrameReady=false;
  if(hasRun&&['build','wave'].includes(state.phase))paused=true;
  if(audioContext)void audioContext.suspend().catch(()=>{});
  emergencySave();void checkpoint(true);void preferences.flush();update();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspendForLifecycle();else{last=0;geometryDirty=true;update();}});
window.addEventListener('slimewar:native-pause',suspendForLifecycle);
window.addEventListener('slimewar:native-back',()=>{
  if(!startupReady)return;
  last=0;openMenu('main');emergencySave();
  if(audioContext)void audioContext.suspend().catch(()=>{});
});
window.addEventListener('pagehide',suspendForLifecycle);
window.addEventListener('beforeunload',suspendForLifecycle);
function targetInView(point){
  const camera=view.camera,screen=worldToScreen(camera,point);
  return screen.x>=0&&screen.y>=0&&screen.x<camera.viewportWidth&&screen.y<camera.viewportHeight;
}
window.addEventListener('resize',()=>{
  const proposal=currentWardPlan(),reviewing=reviewingWard(proposal);
  const scouting=paused&&!!scoutPreview;
  const aiming=scouting||reviewing||canAimPulse()||canAimWard();
  // A scout can mark a different tile from the current draft or cursor.
  const tile=scouting?scoutPreview:aiming&&(pulseMode==='flag'?state.neutral:proposal||view.hover);
  const point=tile&&{x:tile.x+.5,y:tile.y+.5};
  const visibleTarget=point&&targetInView(point);
  resizeBattlefield();
  if(!aiming)return;
  // Touch release after a rotation can leave focus on the document body.
  // Use the last rendered viewport to avoid scrolling away from Orders.
  const center=canvasBounds&&canvasBounds.top+canvasBounds.height/2;
  const mapWasVisible=center>0&&center<boundsViewportHeight;
  const active=document.activeElement;
  const pauseControl=(reviewing||scouting)&&(active===$('#pause-button')||active===$('#resume-button'));
  if(mapWasVisible&&(active===canvas||active===document.body||pauseControl)){
    // Keep a previously visible target on the map without changing the zoom.
    if(visibleTarget&&!targetInView(point))focusCamera(view.camera,point.x,point.y,view.camera.zoom);
    const surface=scouting?canvas.closest('.battlefield-frame'):canvas;
    surface.scrollIntoView({block:'center',behavior:'instant'});
  }
});

function invalidateScene(){renderGate.invalidate();}
function markWorldChanged(){flagStatus=null;worldRevision=(worldRevision+1)%Number.MAX_SAFE_INTEGER;invalidateScene();}
function markMapChanged(){mapRevision=(mapRevision+1)%Number.MAX_SAFE_INTEGER;coverageValue=null;}
function update(visual=true){uiCounters.requests++;uiDirty=true;if(visual)invalidateScene();}
function keyedButtons(container,items,cache,keyOf,create,refresh){
  const keys=new Set(items.map(keyOf));
  for(const[key,element]of cache)if(!keys.has(key)){element.remove();cache.delete(key);}
  items.forEach((item,index)=>{const key=keyOf(item);let element=cache.get(key);if(!element){element=create(item);cache.set(key,element);}refresh(element,item);const at=container.children[index];if(at!==element)container.insertBefore(element,at||null);});
}
function pageItems(items,page){const count=Math.max(1,Math.ceil(items.length/64));page=Math.max(0,Math.min(page,count-1));return{page,items:items.slice(page*64,(page+1)*64),start:page*64,end:Math.min(items.length,(page+1)*64),total:items.length,count};}
function pageControls(prefix,page){$(`#${prefix}-prev`).disabled=page.page===0;$(`#${prefix}-next`).disabled=page.page+1>=page.count;$(`#${prefix}-pagination`).hidden=page.total<=64;writeText(`#${prefix}-page`,`${page.start+1}–${page.end} of ${page.total}`);}
$('#selection-prev').addEventListener('click',()=>{selectionPage=Math.max(0,selectionPage-1);update();});
$('#selection-next').addEventListener('click',()=>{selectionPage=Math.min(Math.max(0,Math.ceil(selectionPoints.size/64)-1),selectionPage+1);update();});
$('#node-prev').addEventListener('click',()=>{nodePage=Math.max(0,nodePage-1);update();});
$('#node-next').addEventListener('click',()=>{nodePage=Math.min(Math.max(0,Math.ceil(state.resourceNodes.length/64)-1),nodePage+1);update();});
function currentTerrainQuote(){
  if(!editTower||!view.selectedTiles.length)return null;
  const key=`${editTower}|${view.delta}|${selectionVersion}|${terrainChange}|${state.phase}`;
  if(!terrainQuoteCache||terrainQuoteCache.state!==state||terrainQuoteCache.key!==key){terrainQuoteCache={state,key,quote:game.quoteTerrainEdit(state,editTower,view.selectedTiles,view.delta)};uiCounters.quoteBuilds++;}
  const quote=terrainQuoteCache.quote;
  return quote.ok?{...quote,affordable:game.canAffordPurchase(state,quote.cost)}:quote;
}
function formatAmount(value,digits=0){return Math.abs(value)>=1e12?value.toExponential(3):digits?value.toFixed(digits):Math.floor(value).toLocaleString();}
function formatResourceBank(value){return Number.isFinite(value)?formatAmount(game.getWholeResources(value)):'Unavailable';}
function canAimPulse(){return pulseMode&&!defensesPanel.hidden&&!paused&&!faulted&&!$('#menu').open&&!scoutPreview&&!view.pan&&!view.inspect
  &&state.phase==='wave'&&game.getPulseCooldown(state)===0;}
function setAimLayout(name,active){
  if(document.body.classList.contains(name)===active)return;
  document.body.classList.toggle(name,active);
  geometryDirty=true;
}
function refreshPulsePreview(){
  const aiming=canAimPulse(),status=pulsePreviewStatus;
  if(!aiming&&status.hidden&&!pulsePreviewKey.length)return;
  const point=aiming?(pulseMode==='flag'?state.neutral:view.hover):null;
  if(point){
    const key=[state,worldRevision,state.elapsed,point.x,point.y];
    if(key.some((value,index)=>!Object.is(value,pulsePreviewKey[index]))){
      pulsePreviewKey=key;view.pulsePreview=game.previewPulse(state,point.x,point.y);
    }
  }else if(pulsePreviewKey.length){pulsePreviewKey=[];view.pulsePreview=null;}
  if(status.hidden===aiming)status.hidden=!aiming;
  const manual=aiming&&pulseMode==='manual';
  setAimLayout('aiming-pulse',!!aiming);
  const description=canvas.getAttribute('aria-describedby');
  if(aiming&&description!==status.id)canvas.setAttribute('aria-describedby',status.id);
  else if(!aiming&&description===status.id)canvas.removeAttribute('aria-describedby');
  if(!aiming)return;
  const preview=view.pulsePreview,count=preview?.affected.length||0;
  for(const [id,value] of [['affected',count],['column',preview?preview.x+1:''],['row',preview?preview.y+1:'']]){
    if(status.dataset[id]!==String(value))status.dataset[id]=String(value);
  }
  const detail=pulseMode==='flag'?'Tap the flag to cast. Cancel targeting in Orders to aim elsewhere.'
    :count?`${count} Flood ${count===1?'tile':'tiles'} in range.`:`No Flood here. Casting still takes ${game.PULSE_RECHARGE}s to recharge.`;
  const hint=manual?' Hold to preview. Release or press Enter to cast.':'';
  writeText('#pulse-preview-status',(preview?`Pulse preview. Column ${preview.x+1}, row ${preview.y+1}. ${detail}`:'Aim at a tile to see the pulse area.')+hint);
}
function wardDeploymentOpen(){return deployTower!==null&&selectedTower===deployTower&&!faulted&&!$('#menu').open
  &&(!scoutPreview||paused&&isBuildPreviewFocus(scoutPreview.type)&&buildPlan?.type==='ward')
  &&!view.inspect&&['build','wave'].includes(state.phase);}
function canAimWard(){return !defensesPanel.hidden&&!paused&&!view.pan&&wardDeploymentOpen();}
function currentWardPlan(){
  return settings.planBuild&&buildPlan?.type==='ward'&&buildPlan.epoch===runEpoch&&buildPlan.foundryId===deployTower
    &&wardDeploymentOpen()?buildPlan:null;
}
function reviewingWard(proposal){
  return paused&&!!proposal&&!scoutPreview&&!defensesPanel.hidden&&!view.pan;
}
function refreshWardPreview(){
  const proposal=currentWardPlan(),aiming=canAimWard(),showing=!!proposal||aiming,status=wardPreviewStatus;
  if(!showing&&status.hidden&&!wardPreviewKey.length)return false;
  let stagedQuoteChanged=false;
  const point=proposal||(showing?view.hover:null);
  if(point){
    // Flood can wet a tile and combat can remove a tower between player actions.
    const tile=state.tiles[point.y*state.width+point.x];
    const key=[state,state.towers,worldRevision,deployTower,point.x,point.y,tile.terrain,tile.slime>0];
    if(key.some((value,index)=>!Object.is(value,wardPreviewKey[index]))){
      wardPreviewKey=key;view.wardPreview=game.previewBarrierDeployment(state,deployTower,point.x,point.y);
      uiCounters.wardPreviewQuotes++;
      stagedQuoteChanged=!!proposal;
      // Losing the selected Foundry also requires clearing its inspector and orders.
      if(stagedQuoteChanged&&view.wardPreview.charges===null)update(false);
    }
  }else if(wardPreviewKey.length){wardPreviewKey=[];view.wardPreview=null;}
  if(status.hidden===showing)status.hidden=!showing;
  // A paused draft still needs space for its read-only status. The scout
  // overlay provides its own layout when focusing a suggested or staged tile.
  setAimLayout('aiming-ward',aiming||reviewingWard(proposal));
  const description=canvas.getAttribute('aria-describedby');
  if(showing&&!scoutPreview&&description!==status.id)canvas.setAttribute('aria-describedby',status.id);
  else if(!showing&&description===status.id)canvas.removeAttribute('aria-describedby');
  if(!showing)return false;
  const preview=view.wardPreview,charges=preview?.charges??null;
  for(const [id,value] of [['eligible',preview?.ok??''],['column',preview?preview.x+1:''],['row',preview?preview.y+1:''],['charges',charges??'']]){
    if(status.dataset[id]!==String(value))status.dataset[id]=String(value);
  }
  if(proposal&&preview){
    writeText('#ward-preview-status',`Ward staged. Column ${preview.x+1}, row ${preview.y+1}. ${preview.ok?'Review the placement under Defenses.':preview.reason}`);
    return stagedQuoteChanged;
  }
  const stock=charges===null?'':` ${charges} stored ${charges===1?'charge':'charges'}.`;
  const details=preview?` Column ${preview.x+1}, row ${preview.y+1}. ${preview.maxHp} HP.${stock} ${preview.ok?'Ready to deploy.':preview.reason}`:' Aim at a tile to see if it can hold a ward.';
  const hint=settings.planBuild?' Stage a tile, then confirm in Orders.':' Hold to preview. Release or press Enter to deploy.';
  writeText('#ward-preview-status',`Prepaid ward preview.${details}${hint}`);
  return false;
}
function renderTargetPreview(id){
  const preview=game.previewTowerTarget(state,id),element=$('#target-preview');
  const target=preview?.target,fallback=preview?.fallback||'';
  view.targetPreviewPoint=target?{x:target.x,y:target.y}:null;
  targetPreviewPriority=preview?.priority||null;
  $('#focus-target-preview').disabled=!target;
  const kind=target?.kind||'none';
  if(element.dataset.kind!==kind)element.dataset.kind=kind;
  if(element.dataset.fallback!==fallback)element.dataset.fallback=fallback;
  if(!preview){writeText('#target-preview','Target preview is unavailable.');return;}
  const destination=target?`${kind==='source'?'Flood core':'Flood tile'} at column ${target.x+1}, row ${target.y+1} · ${formatAmount(Math.max(0,Math.ceil(target.health)))} HP.`:'No Flood in range.';
  const reason=fallback==='source-out-of-range'?' Flood core is out of range. Using Nearest the home.'
    :fallback==='source-defeated'?' Flood core is defeated. Using Nearest the home.':'';
  const armor=kind==='source'?sourceArmorText(state):'';
  const hit=target?` Primary hit: ${Number(preview.primaryDamage.toFixed(2)).toLocaleString('en-US')} damage.`:'';
  const path=preview.trajectory;
  const flight=!path?'':path.blocked?` Terrain intercept at column ${path.x+1}, row ${path.y+1}.`
    :` Flight time ${path.seconds.toFixed(2)} s.`;
  writeText('#target-preview',`Target preview. ${destination}${reason} Attack range ${preview.range.toFixed(2)} tiles.${hit}${flight}${armor?' '+armor+'.':''}`);
}
function currentTargetPreviewPoint(){
  if(!view.targetPreviewPoint||document.hidden||$('#defenses-panel').hidden||view.selectedTower!==selectedTower
    ||!['build','wave'].includes(state.phase))return null;
  const tower=chosen();
  return tower?.hp>0&&(tower.targetPriority||'home')===targetPreviewPriority?view.targetPreviewPoint:null;
}
function rallyDraft(){return{x:rallyColumn.valueAsNumber-1,y:rallyRow.valueAsNumber-1};}
function rallyDraftKey(tower,point){return[state,mapRevision,tower.id,point.x,point.y];}
function rallyPointOnMap({x,y}){return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<state.width&&y<state.height;}
function canPreviewRally(tower){
  return tower?.type==='barracks'&&tower.hp>0&&['build','wave'].includes(state.phase)&&!faulted
    &&!$('#defenses-panel').hidden&&!$('#menu').open&&(!scoutPreview||scoutPreview.type==='rally-route');
}
function canPickRally(tower){
  return !paused&&!document.hidden&&!scoutPreview&&!view.inspect&&!pulseMode&&!editTower&&!deployTower
    &&selectedType===null&&canPreviewRally(tower);
}
function setRallyMapPicker(towerId=null){
  if(rallyMapTower===towerId)return;
  rallyMapTower=towerId;rallyMapRevision=(rallyMapRevision+1)%Number.MAX_SAFE_INTEGER;
  cancelViewInput();inspectionDirty=true;geometryDirty=true;
  const armed=towerId!==null;
  rallyMapPick.setAttribute('aria-pressed',String(armed));
  rallyMapStatus.hidden=rallyReview.hidden=!armed;
  update(false);
}
function currentRallyPreviewPoint(){
  if(document.hidden||!canPreviewRally(chosen()))return null;
  const point=rallyDraft();return rallyPointOnMap(point)?point:null;
}
function refreshRallyPreview(tower){
  if(!canPreviewRally(tower)){
    if(rallyPreviewStatus.hidden&&!rallyPreviewKey.length)return;
    rallyPreviewKey=[];rallyPreviewResult=null;view.rallyPreview=null;rallyPreviewStatus.hidden=true;
    rallySet.disabled=true;rallyFocus.disabled=true;
    if(scoutPreview?.type==='rally-route')setScoutPreview();
    return;
  }
  const point=rallyDraft(),onMap=rallyPointOnMap(point),key=rallyDraftKey(tower,point);
  if(key.some((value,index)=>!Object.is(value,rallyPreviewKey[index]))){
    rallyPreviewKey=key;rallyPreviewResult=game.previewBarracksRally(state,tower.id,point);
  }
  const preview=rallyPreviewResult,steps=preview?.ok?preview.path.length-1:null;
  view.rallyPreview=onMap?preview:null;
  rallyPreviewStatus.hidden=false;rallySet.disabled=paused||!preview?.ok;rallyFocus.disabled=!onMap;
  for(const [name,value] of [['column',onMap?point.x+1:''],['row',onMap?point.y+1:''],['reachable',!!preview?.ok],['steps',steps??'']]){
    if(rallyPreviewStatus.dataset[name]!==String(value))rallyPreviewStatus.dataset[name]=String(value);
  }
  const location=onMap?`Column ${point.x+1}, row ${point.y+1}. `:'';
  const detail=preview?.ok?`${steps} ${steps===1?'step':'steps'} from the barracks.`:preview?.reason||'Choose a tile on the map.';
  writeText('#rally-preview-status',`Route preview. ${location}${detail}`);
  if(scoutPreview?.type==='rally-route'){
    if(!onMap||point.x!==scoutPreview.x||point.y!==scoutPreview.y)setScoutPreview();
    else refreshScoutGuidance();
  }
}
function progressionStats(tower,nextLevel){
  const now=game.towerStats(tower);
  const next=nextLevel?game.towerStats({type:tower.type,level:nextLevel}):null;
  const change=(key,places=0)=>now[key].toFixed(places)+(next?' → '+next[key].toFixed(places):'');
  if(now.armor!==undefined)return 'Flood damage reduction '+change('armor')+'%.';
  if(tower.type==='barracks')return next?'25 soldiers keep 100 HP each.':'Soldier attack interval '+change('interval',2)+'s.';
  const parts=['Range '+change('range',2)+' tiles'];
  if(now.rate)parts.push('Attack speed ×'+change('rate',2));
  if(now.repair)parts.push('Repair '+change('repair')+' HP','Pulse '+change('interval',2)+'s');
  if(now.damage)parts.push('Base damage '+change('damage',2));
  if(now.targets>1)parts.push('Targets '+change('targets'));
  if(!next&&now.damage)parts.push('Attack interval '+change('interval',2)+'s');
  return parts.join(' · ')+'.';
}
function renderTowerProgression(tower){
  const quote=game.quoteTowerUpgrade(state,tower.id),hasPrice=Number.isSafeInteger(quote.cost);
  const button=$('#upgrade-button');
  const pressure=state.physics&&(tower.type==='barrier'||tower.type==='ward')
    ?` · Flood load ${(wallLoad(state,tower)/1000).toFixed(1)} kN`:'';
  writeText('#tower-details',`${Math.ceil(tower.hp)} / ${tower.maxHp} HP · Level ${tower.level}${pressure} · Upgrades ${tower.level-1}/${game.MAX_TOWER_LEVEL-1}`);
  writeText('#upgrade-button',hasPrice?`Upgrade · ${formatAmount(quote.cost)} resources`:'Upgrade');
  button.disabled=paused||faulted||!quote.ok;
  if(!hasPrice){
    const maxed=tower.level===game.MAX_TOWER_LEVEL&&tower.hp>0;
    writeText('#upgrade-quote',maxed?'Maximum level. '+progressionStats(tower):quote.reason);
    return;
  }
  const details=[`Level ${quote.level} → ${quote.nextLevel} · ${formatAmount(quote.currentMaxHp)} → ${formatAmount(quote.nextMaxHp)} max HP.`];
  if(Number.isFinite(quote.currentAttackInterval)&&Number.isFinite(quote.nextAttackInterval)){
    const label=tower.type==='barracks'?'Soldier attack interval':'Base attack interval';
    details.push(`${label} ${quote.currentAttackInterval.toFixed(2)}s → ${quote.nextAttackInterval.toFixed(2)}s.`);
  }
  details.push(progressionStats(tower,quote.nextLevel),'Fully restores tower HP.');
  if(!quote.affordable)details.push(reservePaymentIssue(quote.cost)??`${resourceShortfall(quote.cost)} needed.`);
  else if(paused)details.push('Resume to upgrade.');
  writeText('#upgrade-quote',details.join(' '));
}
function renderFoundry(tower){
  const active=['build','wave'].includes(state.phase);
  writeText('#charge-value',`${tower.charges} / 100 charges · 50 resources each`);
  for(const [element,count] of [['#craft-one',1],['#craft-ten',10]]){
    const quote=game.quoteBarrierCharge(state,tower.id,count);
    const space=quote.remainingSpace;
    const note=quote.ok?'':quote.affordable===false?(reservePaymentIssue(quote.cost)??`Need ${resourceShortfall(quote.cost)}.`)
      :space===0?'Storage is full.'
      :Number.isInteger(space)?`Only ${space} charge ${space===1?'space':'spaces'} left.`:quote.reason;
    $(element).disabled=paused||!quote.ok;
    writeText(`${element}-quote`,note);
  }
  $('#deploy-button').disabled=paused||!active||tower.hp<=0||!tower.charges||!allowsTower('foundry');
  $('#deploy-button').setAttribute('aria-pressed',String(deployTower===tower.id));
}
function trackTrainingLayout(key){
  if(key.length!==trainingLayoutKey.length||key.some((value,index)=>!Object.is(value,trainingLayoutKey[index]))){trainingLayoutKey=key;geometryDirty=true;}
}
const trainingLessons=report=>[...report.goals,...report.optionalGoals];
const trainingBuildLabels={foundry:'Find a Foundry site',terraform:'Find a Terrain works site',barracks:'Find a Barracks site'};
function renderTrainingUI(){
  const report=readTrainingReport(),active=!!report;
  $('#training-toggle').hidden=!active;
  $('#training-panel').hidden=!active||!trainingVisible;
  $('#training-toggle').setAttribute('aria-expanded',String(active&&trainingVisible));
  writeText('#training-toggle',trainingVisible?'Hide guidance':'Show guidance');
  if(!report){trackTrainingLayout([false]);return;}
  const lessons=trainingLessons(report);
  if(!lessons.some(goal=>goal.id===trainingLesson))trainingLesson=report.recommendedId||report.goals.at(-1).id;
  const goal=lessons.find(item=>item.id===trainingLesson),select=$('#training-step');
  for(const item of lessons){const option=select.querySelector(`[value="${item.id}"]`);if(option){const title=`${item.status==='complete'?'✓ ':item.status==='blocked'?'— ':''}${item.title}`;if(option.textContent!==title)option.textContent=title;}}
  if(select.value!==trainingLesson)select.value=trainingLesson;
  writeText('#training-summary',report.summary);
  writeText('#training-title',goal.title);writeText('#training-copy',goal.copy);writeText('#training-status',goal.detail);
  const focusLabel=({build:trainingBuildLabels[goal.buildType]||'Find a clear building tile',defense:'Show defense controls',start:'Show start control',home:'Inspect home supplies',objective:'Focus practice objective','pulse-patch':'Find a Flood patch','pulse-control':'Show pulse control',reference:'Open tutorial guide'})[goal.target];
  writeText('#training-focus',focusLabel);
  trackTrainingLayout(trainingVisible?[true,report.summary,goal.title,goal.copy,goal.detail,focusLabel]:[true,false]);
}
function requestTrainingFocus(){
  if(state.mode!=='tutorial'||!trainingVisible||$('#menu').open||faulted)return;
  cancelMapFocus();trainingStats.focusRequests++;if(trainingFocusRequest)trainingStats.focusCoalesced++;
  trainingFocusRequest={epoch:runEpoch,lessonId:trainingLesson};
}
function flushTrainingFocus(){
  const request=trainingFocusRequest;trainingFocusRequest=null;
  if(!request||request.epoch!==runEpoch||request.lessonId!==trainingLesson||state.mode!=='tutorial'||!trainingVisible||$('#menu').open||faulted)return;
  const goal=trainingLessons(readTrainingReport()).find(item=>item.id===request.lessonId);if(!goal)return;
  trainingStats.focusFlushes++;
  if(goal.target==='build'){
    const type=goal.buildType||'bolt';
    chooseTower(type);let point=null;
    // At most 80 nearby cells are quoted, only on a coalesced navigation request.
    for(let radius=1;radius<=4&&!point;radius++)for(let dy=-radius;dy<=radius&&!point;dy++)for(let dx=-radius;dx<=radius;dx++){
      if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
      const x=state.core.x+dx,y=state.core.y+dy,quote=game.quoteTowerPlacement(state,type,x,y);
      if(quote.ok||placementNeedsResources(quote)){point={x,y};break;}
    }
    if(point)focusTile(point.x,point.y);else focusTile(state.core.x,state.core.y);
    update();canvas.focus();canvas.scrollIntoView({block:'center',behavior:'instant'});
    const next=settings.planBuild?'Choose the tile to preview the proposal, then confirm it.':'Review the tile, then tap or press Enter to build.';
    notify(point?`${game.TOWER_TYPES[type].name} selected. ${next} Resume first if paused.`:'No clear nearby tile is available. Pan to inspect another position; guidance does not change the map.');
  }else if(goal.target==='defense'){
    const tower=state.towers.find(item=>item.id===goal.towerId);
    if(!tower)return;
    if(selectedTower!==tower.id)clearSelection();
    selectedType=null;selectedTower=tower.id;view.inspect=false;view.pan=false;
    showPanel('defenses');focusTile(tower.x,tower.y);update();
    let selector='#inspector',rallyPoint=null;
    if(goal.id==='set-target-priority')selector='#target-priority';
    else if(tower.type==='foundry')selector=goal.id==='deploy-ward'&&tower.charges>0?'#deploy-button':'#craft-one';
    else if(tower.type==='terraform')selector=pending?'#terrain-confirm':editTower===tower.id&&selectionPoints.size?'#terrain-review':'#terrain-select';
    else if(tower.type==='barracks'){
      selector=goal.id==='rally-barracks'?'#rally-column':'#upgrade-button';
      if(goal.id==='rally-barracks'&&!paused&&!tower.rallyTarget){
        // A traversable neighbor gives the player a useful route to try.
        for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
          const point={x:tower.x+dx,y:tower.y+dy};
          if(soldierEdge(state,tower,point).ok){rallyPoint=point;break;}
        }
      }
    }
    notify(paused?'Resume before changing your defenses.':goal.detail);
    return {towerId:tower.id,selector,rallyPoint};
  }else if(goal.target==='pulse-patch'){
    showPanel('defenses');
    if(paused)focusScoutTarget(goal.point,'practice-pulse');
    else{focusTile(goal.point.x,goal.point.y);focusBattlefield();notify('Choose Nature’s pulse, then tap the marked Flood patch.');}
  }else if(goal.target==='pulse-control'){
    showPanel('defenses');
    const control=$('#pulse-button');
    control.scrollIntoView({block:'center',behavior:'instant'});
    (control.disabled?$('#defenses-tab'):control).focus({preventScroll:true});notify(goal.detail);
  }else if(goal.target==='start'){
    const control=paused||state.phase!=='build'?$('#pause-button'):$('#start-button');
    control.scrollIntoView({block:'center',behavior:'instant'});control.focus();
    notify(state.phase!=='build'?'Defense has already started. Use Pause or Resume to control active time.':paused?'Resume when ready, then start defending.':'Start defending when your line is ready.');
  }else if(goal.target==='home'){
    showPanel('base');focusTile(state.core.x,state.core.y);update();$('#base-tab').focus();$('#base-panel').scrollIntoView({block:'center',behavior:'instant'});
  }else if(goal.target==='objective'){
    const point=state.objective.type==='capture'&&state.neutral?state.neutral:state.flood;
    focusTile(point.x,point.y);update();canvas.focus();canvas.scrollIntoView({block:'center',behavior:'instant'});notify(goal.detail);
  }else openMenu('tutorial');
}
$('#training-toggle').addEventListener('click',()=>{if(state.mode!=='tutorial')return;trainingVisible=!trainingVisible;cancelTrainingFocus();cancelViewInput();geometryDirty=true;update(false);});
$('#training-step').addEventListener('change',event=>{if(state.mode!=='tutorial')return;cancelTrainingFocus();cancelViewInput();trainingLesson=event.target.value;update(false);const goal=trainingLessons(readTrainingReport()).find(item=>item.id===trainingLesson);if(goal)notify(`${goal.title}. ${goal.detail}`);});
$('#training-next').addEventListener('click',()=>{if(state.mode!=='tutorial')return;const goals=trainingLessons(readTrainingReport()),index=goals.findIndex(goal=>goal.id===trainingLesson);cancelTrainingFocus();cancelViewInput();trainingLesson=goals[(index+1)%goals.length].id;update(false);$('#training-step').focus();});
bindIntent('#training-focus',requestTrainingFocus,()=>[trainingLesson,trainingVisible]);
$('#training-reference').addEventListener('click',()=>{if(state.mode==='tutorial')openMenu('tutorial');});
function setCursor(point,{announce=false}={}){
  const next=point&&Number.isInteger(point.x)&&Number.isInteger(point.y)&&point.x>=0&&point.y>=0&&point.x<state.width&&point.y<state.height?{x:point.x,y:point.y}:null;
  if(view.hover?.x!==next?.x||view.hover?.y!==next?.y){view.hover=next;inspectionDirty=true;}
  if(announce){inspectionAnnounce=true;inspectionDirty=true;}
}
// Freeze controls can change the source description without advancing battle time.
function invalidateSourceInspection(){
  if(inspectionReport?.node!=='source')return;
  if(pendingAnnouncement===canvas.getAttribute('aria-label'))pendingAnnouncement=null;
  inspectionDirty=true;
}
function refreshInspection(force=false){
  const point=view.hover||state.core,key=[state,worldRevision,state.elapsed,point.x,point.y,view.inspect,view.pan];
  const changed=key.some((value,index)=>!Object.is(value,inspectionKey[index]));
  if(!inspectionDirty&&(!force||!changed))return;
  inspectionKey=key;inspectionDirty=false;inspectionReport=createTileReport(state,point);inspectionStats.refreshes++;
  if(!inspectionReport)return;
  const instruction=rallyMapTower!==null?'Rally draft mode. Enter drafts this tile. Escape stops picking.':view.inspect?'Inspection mode. Enter reads this tile. Choose a defense to return to building.':view.pan?'Pan view. Arrow keys move the camera. Turn off Pan view to select a tile.':'Enter selects. I toggles tile inspection.';
  const description=`${inspectionReport.description} ${instruction}`;
  canvas.setAttribute('aria-label',description);
  if(inspectionAnnounce&&settings.announcements)pendingAnnouncement=description;inspectionAnnounce=false;
  writeText('#inspection-title',`Column ${inspectionReport.column}, row ${inspectionReport.row}`);
  writeText('#inspection-summary',inspectionReport.description);
  for(const path of inspectionReport.paths)writeText(`#inspection-paths [data-path="${path.direction}"]`,`${path.direction[0].toUpperCase()+path.direction.slice(1)}: ${path.open?'Open':'Blocked'} · ${path.reason}`);
}
function cancelMapFocus(){mapFocusGeneration=(mapFocusGeneration+1)%Number.MAX_SAFE_INTEGER;if(mapFocusRequest){mapFocusRequest=null;inspectionStats.focusCanceled++;}}
function mapPreviewPoint(type){
  if(type==='attack-target')return currentTargetPreviewPoint();
  if(type==='rally-route')return currentRallyPreviewPoint();
  const plan=buildPlan;
  if(!plan||plan!==displayedBuildPlan||terminal()||document.hidden||$('#defenses-panel').hidden)return null;
  if(plan!==(plan.type==='ward'?currentWardPlan():currentTowerPlan()))return null;
  return type==='staged-build-site'?plan:buildPlanSuggestion;
}
function requestMapFocus(id){
  if(faulted||$('#menu').open)return;
  const previewType=({'target-preview':'attack-target','rally-preview':'rally-route','build-site':'nearby-build-site','build-draft':'staged-build-site'})[id]||null;
  const point=previewType?mapPreviewPoint(previewType):null;
  if(previewType&&!point)return;
  cancelTrainingFocus();inspectionStats.focusRequests++;if(mapFocusRequest)inspectionStats.focusCoalesced++;
  mapFocusRequest=point?{epoch:runEpoch,id,point,towerId:selectedTower,previewType}:{epoch:runEpoch,id};
  if(isBuildPreviewFocus(previewType)){
    mapFocusRequest.plan=buildPlan;mapFocusRequest.planVersion=buildPlanVersion;
  }
}
function flushMapFocus(){
  const request=mapFocusRequest;mapFocusRequest=null;
  if(!request||request.epoch!==runEpoch||faulted||$('#menu').open)return;
  if(request.previewType){
    const point=mapPreviewPoint(request.previewType);
    if(!point||request.towerId!==selectedTower||request.point.x!==point.x||request.point.y!==point.y)return;
    if(request.previewType==='attack-target'){
      // A shot can change the target between HUD draws.
      const live=game.previewTowerTarget(state,request.towerId)?.target;
      if(live?.x!==point.x||live?.y!==point.y){inspectionStats.focusCanceled++;update(false);return;}
    }
    if(isBuildPreviewFocus(request.previewType)){
      if(request.plan!==buildPlan||request.planVersion!==buildPlanVersion)return;
      if(request.previewType==='nearby-build-site'){
        const live=nearbySiteForPlan(request.plan);
        if(!live||live.x!==point.x||live.y!==point.y){update(false);return;}
      }
    }else clearBuildPlan();
    inspectionStats.focusFlushes++;
    if(paused)focusScoutTarget(point,request.previewType);
    else{focusTile(point.x,point.y);focusBattlefield();}
    return;
  }
  const target=createLandmarkTargets(state).find(item=>item.id===request.id);if(!target?.point)return;
  inspectionStats.focusFlushes++;clearBuildPlan();focusTile(target.point.x,target.point.y);
  canvas.focus();canvas.scrollIntoView({block:'center',behavior:'instant'});
}
function setInspection(enabled){
  cancelMapFocus();cancelTrainingFocus();clearSelection();selectedType=null;selectedTower=null;view.inspect=enabled;
  if(enabled)view.pan=false;
  inspectionDirty=true;inspectionAnnounce=enabled;
}
function toggleInspection(){
  if(faulted||$('#menu').open)return;
  const enabled=!view.inspect;setInspection(enabled);cameraUI();update();notify(enabled?'Inspection on. Tap a tile or use arrow keys and Enter. Details appear below the map.':'Inspection off. Choose a defense to build.');
}
bindIntent('#inspect-button',toggleInspection,()=>[view.inspect,mapFocusGeneration]);
for(const id of ['home','objective','source'])bindIntent(`#focus-${id}`,()=>requestMapFocus(id),()=>[mapFocusGeneration]);
bindIntent('#focus-target-preview',()=>requestMapFocus('target-preview'),()=>[
  view.targetPreviewPoint?.x,view.targetPreviewPoint?.y,document.hidden,$('#defenses-panel').hidden,mapFocusGeneration,
]);
bindIntent('#focus-rally-preview',()=>requestMapFocus('rally-preview'),()=>[
  document.hidden,$('#defenses-panel').hidden,mapFocusGeneration,
]);
bindIntent('#focus-build-site',()=>requestMapFocus('build-site'),()=>[
  buildPlanVersion,buildPlanSuggestion?.x,buildPlanSuggestion?.y,document.hidden,$('#defenses-panel').hidden,mapFocusGeneration,
]);
bindIntent('#focus-build-draft',()=>requestMapFocus('build-draft'),()=>[
  buildPlanVersion,document.hidden,$('#defenses-panel').hidden,mapFocusGeneration,
]);
function renderInspectionUI(){
  for(const target of createLandmarkTargets(state)){
    const button=$(`#focus-${target.id}`);button.disabled=!target.point;
    const label=target.point?`Focus ${target.label}, column ${target.point.x+1}, row ${target.point.y+1}`:`${target.label} unavailable`;
    button.setAttribute('aria-label',label);button.title=label;
  }
  $('#tile-inspection').hidden=!view.inspect;
  refreshInspection(view.inspect);
}
function supplyAmount(value,capped=false){
  if(!Number.isFinite(value))return 'Unavailable';
  if(capped)return `At least ${value.toExponential()}`;
  const magnitude=Math.abs(value);
  return magnitude>0&&magnitude<.1?value.toExponential(3):formatAmount(value,1);
}
function renderHomeSupply(){
  supplyReport=createSupplyReport(state,selectedNode);supplyOwner=state;supplyStats.captures++;
  const report=supplyReport,quote=report.quote;
  writeText('#economy-summary',`${report.nodes} nodes · ${supplyAmount(report.income,report.incomeCapped)} points / active second`);
  writeText('#credits-value',`${state.defeatCredits} upgrade credits · ${state.resourceDefeats%10} / 10 defeats toward the next credit`);
  writeText('#supply-income',`${supplyAmount(report.income,report.incomeCapped)} / active second`);
  writeText('#supply-upkeep',`${supplyAmount(report.fixedUpkeep)} / active second`);
  writeText('#supply-balance',`${supplyAmount(report.netBeforeRepairs,report.netCapped)} / active second before repairs`);
  writeText('#supply-bank',`${formatResourceBank(report.bank)} points`);
  $('#supply-panel').dataset.balance=!report.netKnown?'unknown':report.netBeforeRepairs<0?'deficit':'funded';
  const timing=state.phase==='build'?(paused?'Resume, then start defending to update supply.':'Start defending to update supply.'):state.phase==='wave'?(paused?'Resume defending to refresh supply.':'Supply updates while defending.'):'This mission has ended.';
  writeText('#supply-state',`${report.outages} barriers or relays marked unsupplied. ${report.unknownSupply} have an unknown supply status. ${timing}${report.unlimitedResources?' Unlimited resources active: point spending is disabled; node upgrades still need credits.':''}`);
  const draftDefense=supplyReviewDraft&&game.TOWER_TYPES[supplyReviewDraft.type];
  const reviewedUpkeep=draftDefense&&supplyReviewDraft===buildPlan&&canReviewDraftSupply()?draftDefense.upkeep:0;
  $('#supply-draft-forecast').hidden=!draftDefense;
  if(draftDefense)writeText('#supply-draft-forecast',`${draftDefense.name}.${formatSupplyForecast(report,draftDefense.upkeep)}`);
  let proposal='Select a resource node to review its +20% upgrade.';
  if(report.selectedNode){
    const unavailable=quote.productionLimited?'beyond the production limit':'unavailable';
    const next=quote.nextOutput===null?unavailable:`${supplyAmount(quote.nextOutput)} points per active second`;
    const total=quote.nextIncome===null?`The proposed total is ${unavailable}.`:`Total node output would be ${supplyAmount(quote.nextIncome)} points per active second.`;
    proposal=`Node ${report.selectedNode.id}: ${supplyAmount(report.selectedNode.output)} → ${next}. ${total} Cost: ${quote.creditCost} upgrade credit. ${!['build','wave'].includes(state.phase)?'This mission has ended.':!quote.ok?quote.reason:paused?'Resume before upgrading.':'Ready to upgrade.'}`;
    if(reviewedUpkeep){
      const impact=projectDraftNodeUpgrade(report,reviewedUpkeep);
      proposal+=impact?` Draft balance before repairs would change from ${supplyAmount(impact.before)} to ${supplyAmount(impact.after)} resources per active second.`:' Draft upgrade forecast unavailable.';
    }
  }
  if(reviewedUpkeep){
    const addition=projectDraftNodeAddition(report,reviewedUpkeep);
    proposal+=addition?` Adding a node for one credit would put the draft at ${supplyAmount(addition.after)} resources per active second before repairs.`:' New node forecast unavailable.';
  }
  writeText('#node-upgrade-quote',proposal);
  const nodes=pageItems(state.resourceNodes,nodePage);nodePage=nodes.page;pageControls('node',nodes);
  keyedButtons($('#node-list'),nodes.items,nodeButtons,n=>n.id,n=>button('',()=>{selectedNode=n.id;update();}),(b,n)=>{const text=`Node ${n.id} · ${formatAmount(n.output,1)}/sec`;if(b.textContent!==text)b.textContent=text;b.setAttribute('aria-pressed',String(selectedNode===n.id));});
  $('#upgrade-node').disabled=paused||!quote.ok;
  const addNode=$('#add-node');
  addNode.disabled=paused||!['build','wave'].includes(state.phase)||state.defeatCredits<1;
  if(reviewedUpkeep)addNode.setAttribute('aria-describedby','node-upgrade-quote');
  else addNode.removeAttribute('aria-describedby');
}
function placementSupplyForecast(upkeep){
  // Commands advance worldRevision and combat replaces the towers array on losses.
  if(placementSupplyCache?.revision!==worldRevision||placementSupplyCache.towers!==state.towers){
    placementSupplyCache={revision:worldRevision,towers:state.towers,rates:captureSupply(state)};
  }
  return formatSupplyForecast(placementSupplyCache.rates,upkeep);
}
function formatSupplyForecast({income,fixedUpkeep,netBeforeRepairs,netKnown,netCapped},upkeep){
  if(!netKnown)return ' Full-supply balance unavailable.';
  const projected=income-(fixedUpkeep+upkeep);
  let guidance='';
  if(state.cheats.enabled&&state.cheats.infiniteResources)guidance=' Unlimited resources waive upkeep.';
  else if(!netCapped){
    if(projected<0)guidance=` Projected shortfall of ${supplyAmount(-projected)} resources per active second.`;
    else if(projected===0)guidance=' Break-even before repairs.';
  }
  return ` Full-supply balance before repairs. ${supplyAmount(netBeforeRepairs,netCapped)} → ${supplyAmount(projected,netCapped)} resources per active second.${guidance}`;
}
function towerPlanningSelected(){return settings.planBuild&&!!selectedType&&!pulseMode&&!editTower&&!deployTower;}
function currentTowerPlan(){
  return buildPlan?.epoch===runEpoch&&buildPlan.type===selectedType&&towerPlanningSelected()?buildPlan:null;
}
function canReviewDraftSupply(){
  const plan=currentTowerPlan();
  return !faulted&&!terminal()&&!document.hidden&&!$('#menu').open&&plan===displayedBuildPlan&&!!game.TOWER_TYPES[plan?.type]?.upkeep;
}
function refreshTowerPlanQuote(){
  const plan=currentTowerPlan();
  if(!plan){towerPlanCache=null;return false;}
  const tile=state.tiles[plan.y*state.width+plan.x];
  const paymentIssue=game.purchasePaymentError(state,game.TOWER_TYPES[plan.type].cost);
  // Combat replaces the towers array when a defense falls. Player actions advance worldRevision.
  const key=[plan,state.phase,worldRevision,state.towers,state.nextTowerId,tile.terrain,tile.slime>0,paymentIssue];
  if(plan.type==='barracks')key.push(state.soldiers,state.nextSoldierId);
  if(towerPlanCache&&key.every((value,index)=>Object.is(value,towerPlanCache.key[index])))return false;
  towerPlanCache={plan,key,placement:game.quoteTowerPlacement(state,plan.type,plan.x,plan.y)};
  uiCounters.towerPlanQuotes++;
  return true;
}
function nearbySiteForPlan(plan){return game.suggestNearbyBuildSite(state,plan.type,plan.x,plan.y,plan.foundryId);}
function suggestedBuildSiteFlooded(){
  const site=buildPlanSuggestion;
  return !!site&&state.tiles[site.y*state.width+site.x].slime>0;
}
function renderBuildPlanSuggestion(plan,quote){
  const button=$('#build-plan-suggestion'),focus=$('#focus-build-site');
  const suggestion=plan&&quote&&!quote.ok?nearbySiteForPlan(plan):null;
  const sameBlockedDraft=plan===displayedBuildPlan&&quote?.ok===false;
  const supplied=plan?.type==='ward'?quote?.charges>0:quote?.affordable===true;
  buildPlanSuggestionLost=sameBlockedDraft&&supplied&&!suggestion&&!faulted&&['build','wave'].includes(state.phase)
    &&(buildPlanSuggestionLost||suggestedBuildSiteFlooded());
  displayedBuildPlan=plan;
  buildPlanSuggestion=suggestion;
  view.suggestedBuildSite=suggestion;
  button.hidden=!suggestion;button.disabled=paused||faulted||!suggestion;
  focus.hidden=!suggestion;focus.disabled=faulted||!suggestion;
  if(suggestion)writeText('#build-plan-suggestion',`Use nearby tile · Column ${suggestion.x+1}, row ${suggestion.y+1}`);
  if(scoutPreview?.type==='nearby-build-site'&&(suggestion?.x!==scoutPreview.x||suggestion?.y!==scoutPreview.y))setScoutPreview();
}
function renderBuildPlanning(){
  $('#build-planning').checked=settings.planBuild;
  const wardPlanning=settings.planBuild&&wardDeploymentOpen(),wardPlan=currentWardPlan();
  const planning=wardPlanning||towerPlanningSelected();
  const proposal=wardPlanning?null:currentTowerPlan();
  const placement=proposal&&towerPlanCache?.plan===proposal?towerPlanCache.placement:null;
  view.buildPlan=placement;$('#build-plan-panel').hidden=!planning;
  const ward=wardPlan?view.wardPreview:null;
  renderBuildPlanSuggestion(ward?wardPlan:placement?proposal:null,ward||placement);
  const focusDraft=$('#focus-build-draft'),hasDraft=!!displayedBuildPlan&&!terminal();
  focusDraft.hidden=!hasDraft;focusDraft.disabled=!hasDraft||faulted;
  const definition=placement?game.TOWER_TYPES[placement.type]:null;
  const reviewSupply=$('#review-draft-supply');
  reviewSupply.hidden=!(hasDraft&&definition?.upkeep);reviewSupply.disabled=reviewSupply.hidden||faulted;
  const defensesHidden=$('#defenses-panel').hidden;
  if(!hasDraft&&scoutPreview?.type==='staged-build-site')setScoutPreview();
  const nearbyStatus=buildPlanSuggestionLost?' The Flood covered the nearby suggestion. Choose another tile.':'';
  writeText('#build-plan-confirm',wardPlanning?'Confirm deployment':'Confirm build');
  writeText('#build-plan-help',wardPlanning?'Choose a tile to stage the ward. Confirm to use one stored charge.':'Tap a tile or press Enter on the map to review it. Previewing spends nothing. Confirm checks the current tile and supplies. Radius shows reach; terrain can still block soldiers.');
  if(wardPlanning){
    $('#build-plan-confirm').disabled=paused||faulted||defensesHidden||!ward?.ok;$('#build-plan-cancel').disabled=!wardPlan;
    if(ward){
      const stock=ward.charges===null?'Stock unavailable':`${ward.charges} stored ${ward.charges===1?'charge':'charges'}`;
      const guidance=!ward.ok?ward.reason:paused?'Resume before confirming.':'Ready. Confirm to deploy here.';
      writeText('#build-plan-status',`Prepaid ward · Column ${ward.x+1}, row ${ward.y+1} · 1 charge · ${ward.maxHp} HP · ${stock}. ${guidance}${nearbyStatus}`);
    }else writeText('#build-plan-status','Choose a tile to review the ward before spending a charge.');
    return;
  }
  $('#build-plan-confirm').disabled=paused||faulted||defensesHidden||!placement?.ok;$('#build-plan-cancel').disabled=!proposal;
  const radius=placement?.range||0,role=selectedType==='barracks'?'Patrol':selectedType==='medic'?'Repair':selectedType==='relay'?'Signal':'Attack';
  const price=placement?`${placement.cost} resources${definition.upkeep?` to build · ${definition.upkeep} per active second`:''}`:'';
  const forecast=hasDraft&&!faulted&&!defensesHidden&&definition?.upkeep?placementSupplyForecast(definition.upkeep):'';
  writeText('#build-plan-status',placement?`${definition.name} · Column ${proposal.x+1}, row ${proposal.y+1} · ${price} · ${placement.maxHp} HP · ${radius?`${role} radius ${radius} tiles`:'No attack radius'}. ${!placement.ok?placement.reason:paused?'Resume before confirming.':'Ready. Confirm to build here.'}${forecast}${nearbyStatus}`:'Choose a tile to preview its cost, health and range.');
}
function captureStatus(contested,friendly,holdTime){
  return contested?'Contested':!friendly?'Unoccupied':holdTime>0?'Holding':'Ready';
}
function canOpenObjectiveHelp(){
  return hasRun&&!faulted&&['campaign','replay'].includes(state.mode)&&['build','wave'].includes(state.phase);
}
function renderObjective(){
  $('#objective-help').hidden=!canOpenObjectiveHelp();
  const {type,holdTime,holdRequired}=state.objective;
  const progress=$('#objective-progress');
  $('#flag-icon').toggleAttribute('hidden',type!=='capture');
  if(type==='capture'){
    // Loads and commands can change the ring before the next simulation tick.
    // Read it once in that case. Running battles already know who holds it.
    if(flagStatus===null){
      const zone=game.createCaptureZoneReport(state);
      flagStatus=captureStatus(zone.contested,zone.friendly,holdTime);
    }
    writeText('#objective-title','Capture and hold the neutral node');
    writeText('#objective-value',`${wholeSeconds(holdTime)} / ${holdRequired} seconds · ${flagStatus}`);
    progress.value=holdTime/holdRequired*100;
  }else if(type==='survive'){
    const endless=state.expedition.endless;
    writeText('#objective-title',`${endless?'Endless survival':'Survival trial'} · ${state.core.hp>0?'Keep the home standing':'Home lost'}`);
    writeText('#objective-value',`Survived ${clock(state.elapsed)}${endless?'':` / ${clock(holdRequired)}`}`);
    progress.value=endless?0:Math.min(100,state.elapsed/holdRequired*100);
  }else{
    writeText('#objective-title','Destroy the Flood core');
    writeText('#objective-value',`${Math.ceil(state.flood.hp)} / 1,000 core HP`);
    progress.value=(1-state.flood.hp/1000)*100;
  }
}
function renderUI(){
  renderTrainingUI();renderInspectionUI();
  uiDirty=false;uiCounters.renders++;syncSelection();
  const tower=chosen();
  if(selectedTower&&!tower){selectedTower=null;clearSelection();refreshWardPreview();}
  view.selectedTower=selectedTower;
  renderBuildPlanning();
  const mission=currentMission();writeText('#mission-region',`${mission.regionName} · Chapter ${mission.chapter} / 10`);writeText('#mission-name',mission.title+(state.physics?' · Physical combat':''));writeText('#mission-briefing',mission.briefing);
  writeText('#run-badge',isExpedition()?'EXPEDITIONS · LOCAL RECORDS':state.mode==='tutorial'?'TUTORIAL · PRACTICE':state.mode==='replay'?'CAMPAIGN REPLAY':'100 LEVEL CAMPAIGN');writeText('#run-kind-label',isExpedition()?'REGION':'LEVEL');
  writeText('#level-value',isExpedition()?String(getMission(state.level).chapter).padStart(2,'0'):String(state.level).padStart(3,'0'));writeText('#health-value',Math.ceil(state.core.hp).toLocaleString());writeText('#resources-value',formatResourceBank(state.coins));
  renderObjective();
  $('#expedition-controls').hidden=!isExpedition();$('#end-expedition-button').disabled=terminal()||faulted;
  const source=createFloodReport(state);
  if(isExpedition()){
    const status=source.countdown??(state.objective.type==='survive'?`Resurgences ${state.expedition.resurgences}`:'Source assault');
    writeText('#expedition-status',`Seed ${state.seed} · Pressure ×${state.expedition.pressure} · ${state.expedition.allowedTowers.length} defenses · ${status} · ${state.expedition.kind==='custom'||state.usedCheats?'Practice · no local record':'Local medals available'}`);
  }
  const coverage=coverageValue??=game.getCoverage(state);
  const label=formatFloodCoverage(coverage),bar=$('#coverage-progress');
  writeText('#coverage-value',`Flood coverage ${label}`);
  const description=`${label} of the meadow covered. Defeat at ${bar.max}%.`;
  if(bar.getAttribute('aria-valuetext')!==description)bar.setAttribute('aria-valuetext',description);
  if(bar.value!==coverage)bar.value=coverage;
  writeText('#flood-value',source.detail);
  $('#pause-overlay').hidden=!paused;$('#pause-button').setAttribute('aria-pressed',String(paused));writeText('#pause-button',paused?'Resume':'Pause');writeText('#speed-button',`${speed}× speed`);writeText('#start-button',paused?'Resume defense':state.phase==='build'?'Start defending':state.phase==='wave'?'Defense underway':'Mission ended');$('#start-button').disabled=!paused&&state.phase!=='build';
  const pulseButton=$('#pulse-button'),pulseCooldown=game.getPulseCooldown(state);
  pulseButton.disabled=!pulseMode&&(paused||state.phase!=='wave'||pulseCooldown>0);
  pulseButton.setAttribute('aria-pressed',String(!!pulseMode));
  writeText('#pulse-button',pulseMode?'Cancel pulse targeting':pulseCooldown>0?`Nature’s pulse · ${Math.ceil(pulseCooldown)}s`:'Nature’s pulse');
  const definitions=BUILD_TYPES.filter(type=>game.TOWER_TYPES[type]).map(type=>[type,game.TOWER_TYPES[type]]);
  keyedButtons($('#tower-grid'),definitions,towerButtons,([type])=>type,([type,definition])=>{const b=button('',()=>chooseTower(type),'tower-card');b.dataset.type=type;b.append(node('strong',definition.name),node('small',`${definition.cost} resources`));return b;},(b,[type,definition])=>{b.setAttribute('aria-pressed',String(selectedType===type));b.classList.toggle('unaffordable',!game.canAffordPurchase(state,definition.cost));b.disabled=!allowsTower(type);b.querySelector('small').textContent=allowsTower(type)?`${definition.cost} resources`:'Outside expedition loadout';});
  writeText('#selection-info',view.inspect?'Inspect mode: taps and Enter read tiles. Choose a defense to build.':pulseMode==='flag'?'Nature’s pulse is aimed at the flag. Cancel targeting to aim elsewhere.':pulseMode?'Choose a Flood patch for Nature’s pulse.':editTower?'Select terrain tiles, then review the change.':deployTower?'Choose clear ground for a prepaid barrier.':selectedType?`${game.TOWER_TYPES[selectedType].name} selected`:tower?'Defense selected':'Choose a defense or a map tile.');
  $('#inspector').hidden=!tower;$('#foundry-panel').hidden=tower?.type!=='foundry';$('#terrain-panel').hidden=tower?.type!=='terraform';
  const hasTargeting=game.supportsTargetPriority(tower?.type);
  $('#targeting-panel').hidden=!hasTargeting;$('#rally-panel').hidden=tower?.type!=='barracks';
  $('#target-priority').disabled=paused||!hasTargeting||!['build','wave'].includes(state.phase);$('#target-priority').value=tower?.targetPriority||'home';
  if(hasTargeting&&!$('#defenses-panel').hidden)renderTargetPreview(tower.id);
  else{view.targetPreviewPoint=null;targetPreviewPriority=null;$('#focus-target-preview').disabled=true;}
  const rallyOwner=tower?.type==='barracks'?`${runEpoch}:${tower.id}`:null;
  if(rallyInputOwner!==rallyOwner){rallyInputOwner=rallyOwner;const point=tower?.rallyTarget||tower;if(point){rallyColumn.value=String(point.x+1);rallyRow.value=String(point.y+1);}}
  const canPick=canPickRally(tower);
  rallyMapPick.disabled=!canPick;
  if(rallyMapTower!==null&&(!canPick||tower.id!==rallyMapTower||view.pan))setRallyMapPicker();
  refreshRallyPreview(tower);
  $('#rally-clear').disabled=paused||!tower?.rallyTarget||!['build','wave'].includes(state.phase);
  writeText('#rally-status',tower?.rallyTarget?`Holding column ${tower.rallyTarget.x+1}, row ${tower.rallyTarget.y+1}. Maximum patrol radius: four tiles.`:'No rally order. Soldiers patrol for reachable Flood within four tiles.');
  if(tower){
    writeText('#tower-name',game.TOWER_TYPES[tower.type].name);
    writeText('#tower-ability',tower.type==='relay'?`${tower.powered?'Signal active':'Signal offline'} · ${game.TOWER_TYPES.relay.upkeep} points per second · strongest nearby bonus only`:tower.type==='medic'?'Repairs living nearby defenders · 0.4 points per HP restored':tower.type==='arc'?`${tower.level+2} chain targets · 65% damage retained per jump`:DEFENSE_GUIDE[tower.type]||'');
    renderTowerProgression(tower);
    $('#sell-button').disabled=paused;
  }
  if(tower?.type==='foundry')renderFoundry(tower);
  const squad=$('#squad');
  squad.hidden=tower?.type!=='barracks';
  if(!squad.hidden){
    const soldiers=state.soldiers.filter(s=>s.towerId===tower.id);
    const alive=soldiers.filter(s=>s.alive).length;
    const waiting=soldiers.filter(s=>!s.deployed).length;
    writeText('#squad-status',`Squad · ${alive}/${soldiers.length} active · ${waiting} deploying · ${soldiers.length-alive-waiting} respawning`);
    if(squad.open)writeText('#soldier-details',soldiers.map(s=>`Soldier ${s.slot+1}: ${s.alive?`${Math.ceil(s.hp)} / 100 HP`:s.deployed?`${Math.ceil(s.respawnRemaining)}s to respawn`:`deploys in ${Math.ceil(s.deploymentRemaining)}s`}`).join(' · '));
  }
  const quote=currentTerrainQuote();
  const tileCount=view.selectedTiles.length;
  const terrainPayment=quote?.ok&&!quote.affordable?` · ${reservePaymentIssue(quote.cost)??`${resourceShortfall(quote.cost)} needed`}`:'';
  writeText('#terrain-summary',!tileCount?'No tiles selected.':quote?.ok?`${tileCount} ${tileCount===1?'tile':'tiles'} · ${quote.cost} resources${terrainPayment}`:quote?.reason||'Review the selection.');
  $('#terrain-select').setAttribute('aria-pressed',String(!!editTower));$('#terrain-select').disabled=paused;$('#terrain-review').disabled=paused||!quote?.ok;$('#terrain-confirm').disabled=paused||!pending||!quote?.affordable||quote.transactionId!==pending.quote.transactionId;$('#terrain-confirmation').hidden=!pending;
  const selection=pageItems(view.selectedTiles,selectionPage);selectionPage=selection.page;pageControls('selection',selection);
  keyedButtons($('#terrain-selection'),selection.items,selectionButtons,p=>p.y*state.width+p.x,p=>{const key=p.y*state.width+p.x;return button('',()=>{selectionPoints.delete(key);selectionDirty=true;pending=null;update();});},(b,p)=>{const text=`${p.x+1},${p.y+1} ×`;if(b.textContent!==text)b.textContent=text;b.setAttribute('aria-label',`Remove selected column ${p.x+1}, row ${p.y+1}`);});
  if(!$('#base-panel').hidden)renderHomeSupply();
}
// Only one slot listing is active; rapid view changes retain one latest target.
let slotRequest=null,slotReader=null;
const slotReadStats={requests:0,reads:0,commits:0,skipped:0,maxInFlight:0};
function queueSlotList(task){
  slotReadStats.requests++;slotRequest=task;
  if(slotReader)return;
  slotReader=(async()=>{
    while(slotRequest){
      const target=slotRequest;slotRequest=null;
      if(!target.isCurrent()){slotReadStats.skipped++;continue;}
      slotReadStats.reads++;slotReadStats.maxInFlight=1;
      try{
        const slots=await store.listSlots();
        if(target.isCurrent()&&!slotRequest){target.render(slots);slotReadStats.commits++;}
        else slotReadStats.skipped++;
      }catch(error){if(target.isCurrent())notify(error?.message||String(error));}
    }
  })().catch(error=>notify(error?.message||String(error))).finally(()=>{slotReader=null;if(slotRequest)queueSlotList(slotRequest);});
}
function cancelRosterInput(){if(rosterFrame!==null){cancelAnimationFrame(rosterFrame);rosterFrame=null;}}
let menuScout=null;
function closeMenu(){
  update();cancelRosterInput();cancelPortableWork();menuScope.invalidate();slotRequest=null;
  void slotLoads.invalidate();void recordReads.invalidate();void recoveryReads.invalidate();void campaignReads.invalidate();
  cancelViewInput();
  if($('#menu').open)$('#menu').close();
  if(previousFocus?.isConnected)previousFocus.focus?.();
  // A dialog can change the guidance, text size or viewport before closing.
  // Preserve the prior control's focus and never resurrect a dismissed scout.
  if(paused&&menuScout&&menuScout===scoutPreview){
    if(settingsDirty)applySettings();
    frameScoutPreview();
  }
  menuScout=null;
}
function heading(title,description){const h=node('h2',title,{id:'menu-title',tabindex:'-1'});$('#menu-content').append(h);if(description)$('#menu-content').append(node('p',description,{class:'muted'}));return h;}
function openMenu(page='main'){
  dismissNotice(advanceNotice);
  commandPanelEpoch++;cancelMapFocus();cancelTrainingFocus();clearBuildPlan();setRallyMapPicker();
  if(['build','wave'].includes(state.phase)){paused=true;battleFrameReady=false;}
  cancelViewInput();
  if(!$('#menu').open){
    previousFocus=document.activeElement;
    // The same paused scout can be open while the player is reading Orders.
    if(scoutPreview&&!previousFocus?.closest('#commands')){
      const map=canvas.getBoundingClientRect(),center=map.top+map.height/2;
      if(center>$('.battle-bar').getBoundingClientRect().bottom&&center<window.innerHeight)menuScout=scoutPreview;
    }
    $('#menu').showModal();
  }
  void renderMenu(page).catch(error=>notify(error?.message||String(error)));
  update();void checkpoint();
}
$('#defense-roster-button').addEventListener('click',()=>openMenu('roster'));
$('#end-expedition-button').addEventListener('click',()=>{if(isExpedition()&&!terminal())openMenu('end-expedition');});
$('#menu-close').addEventListener('click',closeMenu);$('#menu-back').addEventListener('click',()=>void renderMenu('main'));
$('#menu').addEventListener('cancel',event=>{event.preventDefault();closeMenu();});
function debriefCheatKey(){
  const cheats=state.cheats||{};
  return (state.usedCheats===true?1:0)|(cheats.enabled?2:0)|(cheats.invincible?4:0)|(cheats.infiniteResources?8:0)|(cheats.freezeFlood?16:0)|(cheats.instantBuild?32:0);
}
function captureBattleDebrief(){
  if(!['won','lost'].includes(state.phase))return null;
  if(debriefOwner!==state||debriefRevision!==worldRevision||debriefPhase!==state.phase||debriefCheats!==debriefCheatKey()){
    debriefReport=createBattleDebrief(state);debriefOwner=state;debriefRevision=worldRevision;debriefPhase=state.phase;debriefCheats=debriefCheatKey();debriefStats.captures++;
  }
  return debriefReport;
}
function renderBattleDebrief(content){
  const report=captureBattleDebrief();if(!report)return;
  const section=node('section',undefined,{id:'battle-debrief',class:'battle-debrief','aria-label':'Battle debrief'});
  section.append(node('h3',report.title),node('p',`${report.outcomeLabel} · ${report.cause}`,{id:'debrief-outcome'}));
  const value=(amount,digits=0)=>Number.isFinite(amount)?formatAmount(amount,digits):'Unavailable';
  const objective=report.objective;
  const objectiveText=objective.type==='capture'
    ? `Hold progress: ${value(objective.holdTime,1)} / ${value(objective.holdRequired,1)} active seconds. ${objective.contested?'Flag contested.':objective.captured?'Flag secure.':'Flag not secured.'}`
    :objective.type==='survive'
      ? `Survived ${clock(report.elapsed)}${objective.endless?' in endless survival':` / ${clock(objective.holdRequired)}`}.`
      :`Flood source: ${value(report.source.hp,1)} / ${value(report.source.maxHp)} HP.`;
  section.append(node('p',objectiveText,{id:'debrief-objective'}));
  const metrics=node('dl',undefined,{id:'debrief-metrics',class:'debrief-metrics'});
  for(const[label,text]of [
    ['Active time',clock(report.elapsed)],['Wave',value(report.wave)],
    ['Home health',`${value(report.home.hp,1)} / ${value(report.home.maxHp)} HP`],
    ['Flood source health',`${value(report.source.hp,1)} / ${value(report.source.maxHp)} HP`],
    ['Flood coverage',formatFloodCoverage(report.coverage,1)],
    ['Cell defeats',value(report.defeats.kills)],['Cells cleared',value(report.defeats.cleared)],
    ['Defenses remaining',`${value(report.defenses.alive)} alive · ${value(report.defenses.damaged)} damaged`],
    ['Soldiers',`${value(report.soldiers.alive)} alive · ${value(report.soldiers.deploying)} deploying · ${value(report.soldiers.respawning)} respawning`],
    ['Resources remaining',`${formatResourceBank(report.resources.bank)} points`],['Resource nodes',value(report.resources.nodes)],
    ['Node output',`${report.resources.incomeCapped?'At least ':''}${value(report.resources.income,1)} / active second`],
    ['Unused upgrade credits',value(report.resources.credits)],
    ['Mode',({campaign:'Campaign',replay:'Campaign replay',tutorial:'Tutorial',expedition:'Expedition'})[report.mode]||report.mode],
  ]){const row=node('div');row.append(node('dt',label),node('dd',text));metrics.append(row);}
  section.append(metrics,node('p',report.seed===null
    ?'The original seed is unavailable. Retry generates a fresh map using the standard seed and current mission layout.'
    :`Seed ${report.seed}. Retry keeps this seed and uses the current mission layout. Terrain edits and battle progress reset.`,{id:'debrief-seed',class:'muted'}));
  const cheats=report.cheats;
  section.append(node('p',`${cheats.historyRecorded?'Saved cheat history is present.':'No cheat history is recorded.'}${cheats.enabled?' Cheat controls are enabled.':''}${cheats.effects.length?` Enabled effects: ${cheats.effects.join(', ')}.`:''}`,{id:'debrief-cheats',class:'muted'}));
  content.append(section);
}
function renderExpeditionResult(content, menuButton){
  const result=currentExpeditionResult(),profile=state.expedition;
  heading('Expedition result',profile.title);
  if(!result){content.append(node('p','This result cannot be read safely. Reload the last checkpoint.'));return;}
  content.append(node('p',`${result.completed?'Objective complete':profile.retired?'Run ended by commander':'The home defense ended'} · ${clock(result.elapsed)} · ${result.kills} Flood cells defeated · ${Math.ceil(result.homeHp)} home HP`));
  content.append(node('p',`Score ${formatAmount(result.score)} · ${result.eligible?`Medal: ${result.medal}`:'Practice · no personal-best record'}`,{class:'result-score'}));
  if(needsExpeditionCommit()){
    content.append(node('p',completion.status==='saving'?'Saving local best…':'Expedition result has not been saved yet.',{role:'status'}));
    if(completion.error)content.append(node('p',completion.error,{class:'error'}));
    const retry=menuButton('Retry saving result',()=>finish(),'primary');retry.disabled=completion.status==='saving';content.append(retry,menuButton('Record recovery',()=>renderMenu('record-recovery')));
  }else{
    content.append(node('p',result.eligible?'Local personal best is up to date.':'Custom and cheat-assisted runs are practice. Campaign progress is independent.',{class:'muted'}));
    content.append(menuButton('Replay expedition',()=>restartRun(),'primary'));
  }
  content.append(menuButton('Expeditions',()=>renderMenu('expeditions')),menuButton('Main menu',()=>renderMenu('main')));
}
async function renderExpeditionPages(page,content,menuButton,isCurrent){
  if(page==='expeditions'){
    heading('Expeditions','Thirty challenge contracts, ten endless defenses and seeded custom battles. Personal bests stay on this device.');
    const grid=node('div',undefined,{class:'menu-grid'});
    for(const [label,destination]of[['Challenge contracts','contracts'],['Endless survival','endless'],['Custom expedition','custom-expedition'],['Personal bests','bests'],['Record recovery','record-recovery']])grid.append(menuButton(label,()=>renderMenu(destination)));
    content.append(grid,node('p','All regions are available here. Expeditions do not unlock campaign levels. Survival sources reform after 20 active, unfrozen seconds. Cheat-assisted and custom battles are practice.',{class:'muted'}));
  }
  if(['contracts','endless','bests'].includes(page)){
    heading(page==='contracts'?'Challenge contracts':page==='endless'?'Endless survival':'Personal bests','Choose a region. Medals and scores are local personal records, independent of campaign progress.');
    const region=node('select',undefined,{'aria-label':'Expedition region'});
    for(let chapter=1;chapter<=10;chapter++)region.append(node('option',getMission((chapter-1)*10+1).regionName,{value:chapter}));
    region.value=String(expeditionChapter);region.addEventListener('change',()=>{if(isCurrent()){expeditionChapter=Number(region.value);void renderMenu(page);}});content.append(region);
    let records=expeditionRecords;
    if(page==='bests'){
      const loading=node('p','Loading local records…',{role:'status'});content.append(loading);
      try{const response=await recordReads.request(()=>({isCurrent}),{urgent:true});if(!isCurrent())return;records=response.result;expeditionRecords=records;loading.remove();}
      catch(error){if(isCurrent())loading.textContent=`Records could not be read: ${error.message}`;return;}
      if(store.lastExpeditionReadError)content.append(node('p',store.lastExpeditionReadError,{class:'muted'}));
    }
    const profiles=(page==='contracts'?EXPEDITIONS:page==='endless'?ENDLESS_EXPEDITIONS:[...EXPEDITIONS,...ENDLESS_EXPEDITIONS]).filter(profile=>profile.baseLevel===(expeditionChapter-1)*10+1);
    const cards=node('div',undefined,{class:'expedition-list'});
    for(const profile of profiles){
      const card=node('article',undefined,{'data-expedition-id':profile.id});card.append(node('h3',profile.title),node('p',profile.briefing));
      const best=records.best[profile.id];
      card.append(node('p',best?`Best: ${best.medal} · ${formatAmount(best.score)} points · ${clock(best.elapsed)}`:'No local record yet.',{class:'muted'}));
      if(page==='bests'&&best){
        card.append(node('p',`Best seed: ${best.seed}. Replay uses the current expedition rules.`,{class:'muted'}));
        const replay=menuButton('Replay best seed',()=>launchExpedition(profile,best.seed),'primary');replay.setAttribute('aria-label',`Replay best seed for ${profile.title}`);card.append(replay);
      }
      const preview=menuButton('View expedition',()=>{expeditionSelection=profile.id;return renderMenu('expedition-preview');});preview.setAttribute('aria-label',`View ${profile.title}`);card.append(preview);cards.append(card);
    }
    content.append(cards,menuButton('Record recovery',()=>renderMenu('record-recovery')),menuButton('Expedition hub',()=>renderMenu('expeditions')));
  }
  if(page==='expedition-preview'){
    const profile=getExpedition(expeditionSelection);if(!profile){heading('Choose an expedition','Return to the expedition hub.');return;}
    heading(profile.title,profile.briefing);
    content.append(node('p',`Pressure ×${profile.pressure}. ${profile.endless?'Endless survival':profile.objective==='destroy'?'Destroy the source':`${profile.objective==='capture'?'Continuous hold':'Survive'}: ${profile.durationSeconds} seconds`}.`));
    content.append(node('p',`Loadout: ${profile.allowedTowers.map(type=>game.TOWER_TYPES[type].name).join(', ')}.`,{class:'muted'}));
    const seed=node('input',undefined,{id:'expedition-seed',type:'number',min:0,max:4294967295,step:1,'aria-label':'Expedition seed'});seed.value=String(expeditionSeed);const label=node('label','Seed',{class:'form-row'});label.append(seed);content.append(label,menuButton('Start expedition',()=>launchExpedition(profile,Number(seed.value)),'primary'));
  }
  if(page==='custom-expedition'){
    heading('Custom expedition','Choose a reproducible seed, pressure, objective and loadout. Custom expeditions are practice.');
    const form=node('form',undefined,{class:'custom-expedition'});
    const field=(label,id,options)=>{const wrapper=node('label',label),select=node('select',undefined,{id});for(const [value,text]of options)select.append(node('option',text,{value}));wrapper.append(select);form.append(wrapper);return select;};
    const region=field('Region','custom-region',Array.from({length:10},(_,index)=>[index+1,getMission(index*10+1).regionName]));region.value=String(expeditionChapter);
    const objective=field('Objective','custom-objective',[['survive','Survive a fixed time'],['capture','Capture and hold'],['destroy','Destroy source'],['endless','Endless survival']]);
    const duration=node('input',undefined,{id:'custom-duration',type:'number',min:30,max:600,step:1,required:'required'});duration.value='120';const durationLabel=node('label','Duration / continuous hold (seconds)');durationLabel.append(duration);form.append(durationLabel);
    objective.addEventListener('change',()=>{duration.disabled=['destroy','endless'].includes(objective.value);});
    const pressure=field('Flood pressure','custom-pressure',[[.5,'0.5×'],[.75,'0.75×'],[1,'1×'],[1.25,'1.25×'],[1.5,'1.5×'],[2,'2×'],[3,'3×']]);pressure.value='1';
    const seed=node('input',undefined,{id:'custom-seed',type:'number',min:0,max:4294967295,step:1,required:'required'});seed.value=String(expeditionSeed);const seedLabel=node('label','Seed');seedLabel.append(seed);form.append(seedLabel);
    const loadout=node('fieldset');loadout.append(node('legend','Available defenses'));
    for(const type of BUILD_TYPES){const wrapper=node('label',undefined,{class:'loadout-option'}),input=node('input',undefined,{type:'checkbox','data-loadout-type':type});input.checked=true;wrapper.append(input,node('span',game.TOWER_TYPES[type].name));loadout.append(wrapper);}form.append(loadout);
    const error=node('p','',{id:'custom-error',role:'alert',class:'error'});form.append(error,node('button','Launch custom expedition',{type:'submit',class:'primary'}));
    form.addEventListener('submit',event=>{event.preventDefault();if(!isCurrent())return;try{
      const profile=createCustomExpedition({region:Number(region.value),objective:objective.value==='endless'?'survive':objective.value,endless:objective.value==='endless',durationSeconds:Number(duration.value),pressure:Number(pressure.value),allowedTowers:[...loadout.querySelectorAll('input:checked')].map(input=>input.dataset.loadoutType)});
      launchExpedition(profile,Number(seed.value));
    }catch(problem){error.textContent=problem.message;}});content.append(form);
  }
  if(page==='end-expedition'){
    heading('End this expedition?','This ends the active run and checks its local personal best. Manual saves remain available.');
    content.append(menuButton('Confirm end expedition',()=>{if(action(game.endExpedition(state),'Expedition ended.'))return finish();},'danger'),menuButton('Keep defending',()=>closeMenu()));
  }
}

async function renderRecordRecovery(page,content,menuButton,isCurrent,inspection){
  if(page==='record-recovery'){
    heading('Record recovery','Inspect and repair local expedition bests. Game saves, campaign progress and settings are preserved.');
    const status=node('p','Inspecting local records…',{id:'record-recovery-status',role:'status'});content.append(status);
    const response=await recoveryReads.request(()=>({isCurrent}),{urgent:true});
    if(!isCurrent())return;
    inspection=response.result;
    if(!inspection){status.textContent='Inspection could not be completed. Reopen this page to retry.';return;}
    status.textContent=['unsupported','unavailable'].includes(inspection.status)?'These records are read-only. The original data is preserved.':inspection.status==='healthy'?`${inspection.validCount} valid local records. No repair is needed.`:inspection.status==='archived'?`${inspection.validCount} valid local records. The original recovery archive is retained.`:`${inspection.validCount} recoverable records · ${inspection.invalidCount} damaged entries.`;
    if(inspection.reason)content.append(node('p',inspection.reason,{class:'muted'}));
    const showJSON=(id,title,value)=>{
      if(value===null)return;
      const field=node('textarea',undefined,{id,readonly:'readonly',rows:6,spellcheck:'false','aria-label':title});field.value=value;
      const label=node('label',title,{class:'record-json'});label.append(field);content.append(label);
      content.append(menuButton(`Copy ${title.toLowerCase()}`,async()=>{
        try{if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');await navigator.clipboard.writeText(field.value);if(isCurrent())notify('Record data copied.');}
        catch{if(isCurrent()){field.focus();field.select();notify('Record data selected. Use your device’s Copy command.');}}
      }));
    };
    showJSON('record-original','Current record data',inspection.rawJSON);
    showJSON('record-archive','Original recovery archive',inspection.archiveJSON);
    if(inspection.canRepair)content.append(menuButton('Review repair',()=>renderMenu('record-repair',inspection),'primary'));
    if(inspection.canDiscardArchive)content.append(menuButton('Review archive removal',()=>renderMenu('record-discard',inspection)));
    content.append(menuButton('Refresh inspection',()=>renderMenu('record-recovery')));
  }else{
    if(!inspection){return renderMenu('record-recovery');}
    const repair=page==='record-repair';
    heading(repair?'Repair local records?':'Remove recovery archive?',repair?`Keep ${inspection.validCount} valid records and set aside ${inspection.invalidCount} damaged entries. The exact original data will be retained in one recovery archive.`:'This permanently removes only the original recovery archive. Copy it first if you need it. Your active personal bests and saved games are preserved.');
    const status=node('p','This preview applies only while the inspected records remain unchanged.',{id:'record-action-status',role:'status'});content.append(status);
    content.append(menuButton(repair?'Confirm repair':'Confirm archive removal',async()=>{
      try{
        const outcome=await(repair?store.repairExpeditionRecords(inspection.revision):store.discardExpeditionArchive(inspection.revision));
        if(!outcome?.ok||!outcome.durable)throw new Error('The record update was not confirmed.');
        if(!isCurrent())return;
        expeditionRecords=outcome.records;return renderMenu('record-recovery');
      }catch(error){if(isCurrent())status.textContent=`Records were not changed: ${error.message}`;}
    },repair?'primary':'danger'),menuButton('Refresh inspection',()=>renderMenu('record-recovery')),menuButton('Cancel',()=>renderMenu('record-recovery')));
  }
  if(needsExpeditionCommit())content.append(menuButton('Return to expedition result',()=>renderMenu('result'),'primary'));
  content.append(menuButton('Personal bests',()=>renderMenu('bests')),menuButton('Main menu',()=>renderMenu('main')));
}

function renderDefenseRoster(content,menuButton,isCurrent){
  heading('Defense roster','Review defenses and supplies while the game is paused. Inspect a defender to find it on the map.');
  if(faulted){content.append(node('p','Reload your last checkpoint before inspecting this run.'));return;}
  const report=createDefenseReport(state),summary=report.summary;rosterStats.captures++;
  const overview=node('section',undefined,{id:'roster-summary',class:'roster-summary','aria-label':'Defense and supply summary'});
  overview.append(node('p',`${summary.towerCount} defenses · ${summary.damagedCount} damaged · ${summary.unpoweredCount} without supply at last update`),node('p',`${summary.incomeCapped?'At least ':''}${formatAmount(summary.income,1)} income / second · ${formatAmount(summary.fixedUpkeep)} fixed demand / second · ${summary.incomeCapped?'at least ':''}${formatAmount(summary.netBeforeRepairs,1)} net before repairs / second`),node('p',`${summary.soldiersAlive} soldiers alive · ${summary.soldiersWaiting} deploying or respawning`),node('p',`Next Flood escalation in ${clock(summary.nextGrowthIn)} active time: +${summary.nextGrowthIncrement.toFixed(1)} to its multiplier.`),node('small','Fixed demand assumes all barriers and signal spires are supplied. Mender repairs cost extra only when healing. Supply indicators show the last update or initial construction status; timers stop while paused.'));content.append(overview);
  const controls=node('div',undefined,{class:'roster-controls'});
  const field=(title,id,options,value)=>{const wrapper=node('label',title),select=node('select',undefined,{id});for(const [key,text]of options)select.append(node('option',text,{value:key}));select.value=value;wrapper.append(select);controls.append(wrapper);return select;};
  const type=field('Defense type','roster-type',[['all','All defenses'],...Object.entries(game.TOWER_TYPES).map(([key,value])=>[key,value.name])],rosterDraft.type);
  const status=field('Status','roster-status',[['all','All statuses'],['damaged','Damaged'],['unpowered','Without supply at last update'],['squads','Barracks squads']],rosterDraft.status);
  const sort=field('Order','roster-sort',[['position','Map position'],['health','Lowest health first'],['type','Defense name']],rosterDraft.sort);
  const search=node('input',undefined,{id:'roster-search',type:'search',maxlength:64,placeholder:'Name, #ID or column / row'});search.value=rosterDraft.query;const searchLabel=node('label','Find a defense');searchLabel.append(search);controls.append(searchLabel);content.append(controls);
  const result=node('p','',{id:'roster-results',role:'status'}),list=node('div',undefined,{id:'roster-list',class:'defense-roster'});
  const paging=node('div',undefined,{class:'actions roster-paging'});
  const previous=menuButton('Previous defenses',()=>requestRows(false,-1)),next=menuButton('Next defenses',()=>requestRows(false,1));previous.id='roster-prev';next.id='roster-next';paging.append(previous,next);content.append(result,list,paging);
  function inspectDefense(id){
    const tower=state.towers.find(item=>item.id===id);if(!tower)return notify('That defender is no longer available. Refresh the roster.');
    clearSelection();selectedTower=id;selectedType=null;showPanel('defenses');closeMenu();focusTile(tower.x,tower.y);update();canvas.focus();canvas.scrollIntoView({block:'center',behavior:'instant'});notify(`${game.TOWER_TYPES[tower.type].name} selected at column ${tower.x+1}, row ${tower.y+1}. Resume to issue orders.`);
  }
  function renderRows(){
    if(!isCurrent())return;
    const page=filterDefenseRoster(report,rosterDraft);rosterDraft.page=page.page;rosterStats.renders++;rosterStats.maxRows=Math.max(rosterStats.maxRows,page.rows.length);
    result.textContent=page.total?`Showing ${page.page*64+1}–${page.page*64+page.rows.length} of ${page.total} defenses · Page ${page.page+1} / ${page.pages}`:'No defenses match these filters.';
    previous.disabled=page.page===0;next.disabled=page.page+1>=page.pages;list.replaceChildren();
    for(const row of page.rows){
      const card=node('article',undefined,{'data-defense-id':row.id});card.append(node('h3',`${row.name} #${row.id}`),node('p',`Column ${row.x+1}, row ${row.y+1} · Level ${row.level} · ${Math.ceil(row.hp)} / ${Math.ceil(row.maxHp)} HP`));
      if(row.upkeep)card.append(node('p',`${row.upkeep} fixed resources / second · ${row.unpowered?'Without supply at last update':'Supplied at last update'}`,{class:'muted'}));
      if(row.squad){const squad=row.squad;card.append(node('p',`${squad.alive} alive · ${squad.deploying} deploying${squad.nextDeployment!==null?` (next in ${clock(squad.nextDeployment)})`:''} · ${squad.respawning} respawning${squad.nextRespawn!==null?` (next in ${clock(squad.nextRespawn)})`:''}`,{class:'muted'}));card.append(node('p',row.rally?`Rally: column ${row.rally.x+1}, row ${row.rally.y+1}`:'Squad on patrol.',{class:'muted'}));}
      const inspect=menuButton('Inspect on map',()=>inspectDefense(row.id));inspect.setAttribute('aria-label',`Inspect ${row.name} #${row.id}`);card.append(inspect);list.append(card);
    }
  }
  function requestRows(reset=true,step=0){
    rosterStats.filterRequests++;rosterDraft.page=reset?0:rosterDraft.page+step;
    if(rosterFrame!==null)return;
    rosterFrame=requestAnimationFrame(()=>{rosterFrame=null;if(!isCurrent())return;rosterStats.filterFlushes++;Object.assign(rosterDraft,{type:type.value,status:status.value,sort:sort.value,query:search.value.slice(0,64)});renderRows();});
  }
  for(const select of[type,status,sort])select.addEventListener('change',()=>{if(isCurrent())requestRows();});
  search.addEventListener('input',()=>{if(isCurrent())requestRows();});
  content.append(menuButton('Refresh roster',()=>renderMenu('roster')),menuButton('Main menu',()=>renderMenu('main')));renderRows();
}

function cancelPortableWork(){portablePreview.cancel();portableExport.cancel();}
function createPortableWorker(path,accepts){
  let active=null;
  return {
    cancel(){active?.();},
    request(input){
      active?.();
      return new Promise(resolve=>{
        let worker;
        try{worker=new Worker(new URL(path,import.meta.url),{type:'module'});}
        catch{resolve(undefined);return;}
        const finish=result=>{
          if(active!==cancel)return;
          active=null;
          clearTimeout(timer);
          worker.onmessage=worker.onerror=worker.onmessageerror=null;
          worker.terminate();resolve(result);
        };
        const cancel=()=>finish(null);
        const unavailable=()=>finish(undefined);
        const timer=setTimeout(unavailable,30000);
        active=cancel;
        worker.onmessage=({data})=>{
          if(accepts(data)||typeof data?.error==='string')finish(data);
          else unavailable();
        };
        worker.onerror=event=>{event.preventDefault();unavailable();};
        worker.onmessageerror=unavailable;
        try{worker.postMessage(input);}catch{unavailable();}
      });
    },
  };
}

function renderPortableSaves(content,menuButton,isCurrent){
  heading('Portable checkpoints','Back up one run as a save code. Importing replaces the current run after preview and confirmation; manual slots, progress, settings and local records are preserved.');
  const status=node('p','Codes contain the whole map and may be large. Keep your original save until the backup has been checked.',{id:'portable-status',role:'status','aria-live':settings.announcements?'polite':'off'});
  const source=node('select',undefined,{id:'portable-source','aria-label':'Checkpoint to export'});
  const current=node('option','Current run',{value:'current'});current.disabled=!hasRun||faulted;source.append(current);
  for(let index=0;index<10;index++)source.append(node('option',`Manual slot ${index+1}`,{value:index}));source.value=hasRun&&!faulted?'current':'0';
  const label=node('label','Checkpoint to back up',{class:'portable-field'});label.append(source);
  const output=node('textarea',undefined,{id:'portable-code',readonly:'readonly',rows:5,wrap:'off',spellcheck:'false',autocapitalize:'off',autocomplete:'off','aria-label':'Exported save code'});
  const input=node('textarea',undefined,{id:'portable-input',rows:6,wrap:'off',spellcheck:'false',autocapitalize:'off',autocomplete:'off',maxlength:MAX_PORTABLE_SAVE_BYTES,'aria-label':'Save code to import'});
  const preview=node('section',undefined,{id:'portable-preview','aria-label':'Validated checkpoint preview'});
  let exportRevision=0,importRevision=0,statusRevision=0,prepared=null,preparedCode=null;
  function ownStatus(){
    const revision=++statusRevision;
    return (message,error=false)=>{
      if(!isCurrent()||revision!==statusRevision)return false;
      status.classList.toggle('error',error);status.textContent=message;
      return true;
    };
  }
  source.addEventListener('change',()=>{if(!isCurrent())return;exportRevision++;portableExport.cancel();output.value='';ownStatus()('Choose Create save code to back up this checkpoint.');});
  const create=menuButton('Create save code',async()=>{
    const revision=exportRevision,choice=source.value,current=()=>isCurrent()&&revision===exportRevision&&source.value===choice;
    const lifecycle=portableLifecycle;
    const report=ownStatus();report('Creating save code…');
    try{
      let code,bytes;
      if(choice==='current'){
        if(!hasRun||faulted)throw new Error('Start or recover a run before exporting it.');
        const candidate={...state,session:{speed,paused:true},checkpointAt:nextCheckpointTime(),events:[]};
        portableStats.exports++;code=encodePortableSave(candidate);
      }else{
        const loaded=await slotLoads.request(()=>({index:Number(choice),isCurrent:current,exportSnapshot:true}),{urgent:true});
        if(!current())return;
        const snapshot=loaded.result;
        let result;
        if(lifecycle!==portableLifecycle)result=null;
        else if(snapshot!=null)result=await portableExport.request(snapshot);
        if(!current())return;
        if(result===null){report('Export interrupted. Create the save code again.');return;}
        if(result?.error!==undefined)throw new Error(result.error);
        if(result===undefined)code=encodePortableSlotSnapshot(snapshot);
        else ({code,bytes}=result);
        portableStats.exports++;
      }
      if(!current())return;
      output.value=code;
      report(`Save code created (${formatAmount(bytes??new TextEncoder().encode(code).length)} bytes). Copy the entire code and keep it outside this installation.`);
    }catch(error){if(current()){portableStats.failures++;report(error.message,true);}}
  },'primary');
  const copy=menuButton('Copy save code',async()=>{
    const report=ownStatus();
    const code=output.value;if(!code){report('Create a save code first.');return;}
    report('Copying save code…');
    try{if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');await navigator.clipboard.writeText(code);if(output.value===code)report('Save code copied. Keep the complete code outside this installation.');}
    catch{if(output.value===code&&report('Save code selected. Use your device’s Copy command.')){output.focus();output.select();}}
  });
  const invalidate=()=>{importRevision++;portablePreview.cancel();prepared=null;preparedCode=null;preview.replaceChildren();};
  input.addEventListener('input',()=>{if(isCurrent()){invalidate();ownStatus()('Code changed. Preview it before loading.');}});
  const inspect=menuButton('Preview save code',async()=>{
    const report=ownStatus();
    if(prepared&&preparedCode===input.value){report('This code is already validated. Review the checkpoint before loading.');return;}
    invalidate();
    const revision=importRevision,code=input.value,current=()=>isCurrent()&&importRevision===revision&&input.value===code;
    report('Validating save code…');
    try{
      portableStats.inspections++;
      // Compact codes finish quickly without the worker startup and result handoff.
      const result=code.length>PORTABLE_WORKER_MIN_CODE_UNITS?await portablePreview.request(code):undefined;
      if(!current())return;
      if(result===null){report('Preview interrupted. Preview the code again before loading.');return;}
      if(result?.error!==undefined)throw new Error(result.error);
      // Use the same decoder for compact codes and when the worker is unavailable.
      const decoded=result===undefined?decodePortableSave(code):result.decoded;
      prepared=decoded;preparedCode=code;const summary=decoded.summary;
      preview.append(node('h3',summary.title),node('p',`${({campaign:'Campaign',replay:'Campaign replay',tutorial:'Tutorial',expedition:'Expedition'})[summary.mode]} · Level ${summary.level} · ${({build:'Preparation',wave:'Defending',won:'Won',lost:'Ended'})[summary.phase]} · ${clock(summary.elapsed)} active time`),node('p',`${summary.towerCount} defenses · ${summary.soldierCount} soldiers · Home ${Math.ceil(decoded.state.core.hp)} / 1,000 HP · ${summary.seed===null?'Legacy seed unavailable':`Seed ${summary.seed}`}`),node('p',summary.cheated?'This run has saved cheat history or active cheat effects.':'No saved cheat history.',{class:'muted'}),node('p','Load only when ready to replace the current run. Loading starts paused. Completed checkpoints use normal result saving. A pending current result must be saved first.'));
      preview.append(menuButton('Load this checkpoint',()=>{
        if(prepared!==decoded||!current()){invalidate();ownStatus()('The code changed. Preview it again before loading.',true);return;}
        if(!adoptRun(decoded.state,{resuming:true}))return;
        portableStats.loads++;notify('Portable checkpoint loaded. Resume when ready.');
      },'primary'),menuButton('Keep current run',()=>{invalidate();ownStatus()('Import canceled. The current run is unchanged.');}));
      report(`Validated checkpoint (${formatAmount(summary.bytes)} bytes). Review its details before loading.`);
    }catch(error){if(current()){portableStats.failures++;report(error.message,true);}}
  },'primary');
  const exportSection=node('section',undefined,{class:'portable-section'});exportSection.append(node('h3','Back up a checkpoint'),node('p','Portable codes have an 8 MiB limit. Very large armies can keep using the ten local slots.',{class:'muted'}),label,create,output,copy);
  const importSection=node('section',undefined,{class:'portable-section'});importSection.append(node('h3','Restore a checkpoint'),node('p','Paste the entire save code. Previewing does not load it or change any saved game.',{class:'muted'}),input,inspect,menuButton('Clear pasted code',()=>{input.value='';invalidate();ownStatus()('Pasted code cleared. The current run is unchanged.');}),preview);
  content.append(status,exportSection,importSection,menuButton('Save & load slots',()=>renderMenu('saves')),menuButton('Main menu',()=>renderMenu('main')));
}

function renderCampaignHistory(content,menuButton,isCurrent,page){
  const known=campaignHistoryAvailable();
  const message=known?`${progress.completed.length} / 100 campaign levels completed.`
    :`${campaignHistory.reason||'Campaign history could not be read.'} Completion count unknown. Refresh campaign history to retry.`;
  content.append(node('p',message,{id:'campaign-history-status',class:'muted',role:'status'}));
  const refresh=menuButton('Refresh campaign history',async()=>{
    const revision=campaignRevision,current=()=>isCurrent()&&campaignRevision===revision;
    const result=await campaignReads.request(()=>({isCurrent:current}),{urgent:true});
    if(!current())return;
    adoptCampaignHistory(result.result);await renderMenu(page);
  });refresh.id='campaign-history-refresh';content.append(refresh);
}

function renderFlagOrders(card,menuButton,{zone,pulse,pulseClears,sourceContests,cooldown,site}){
  const orders=node('section',undefined,{id:'flag-orders','aria-label':'Flag orders'});
  const guidance=node('p',undefined,{id:'flag-guidance',role:'status'});
  const next=[];
  if(zone.floodTiles>Number(sourceContests)){
    if(state.phase==='build')next.push('Start defending to use Nature’s pulse on the flag.');
    else if(cooldown)next.push(`Nature’s pulse recharges in ${cooldown} active ${cooldown===1?'second':'seconds'}. Resume to recharge.`);
    else if(pulse){
      const remaining=zone.floodTiles-pulseClears;
      if(remaining===0)next.push('Nature’s pulse can clear the flag ring now.');
      else if(pulseClears>0)next.push(`Nature’s pulse can clear ${pulseClears} of ${zone.floodTiles} Flood tiles in the ring. The rest will still contest the flag.`);
      else next.push('Nature’s pulse can damage Flood in the ring, but it will leave the flag contested.');
      next.push('Aim at the flag, then resume and tap it to cast.');
    }else next.push('Use your defenses to clear the Flood inside the ring.');
  }
  if(sourceContests)next.push('The Flood source resists Nature’s pulse. Target it with your defenses.');
  if(!zone.friendly){
    if(site)next.push(site.quote.ok
      ?`A Sprout cannon inside the ring costs ${site.quote.cost} resources.`
      :`Scout a clear site now. Earn ${scoutShortfall(site.quote)} to build.`);
    else if(pulse)next.push('After clearing ground, use Help to scout a cannon site.');
    else next.push('No cannon site is available. Move a soldier into the ring or clear more grass.');
  }
  if(!next.length&&!site)return;
  guidance.textContent=next.join(' ');
  orders.append(guidance);
  const addOrder=(id,label,recommended,select)=>{
    const control=menuButton(label,()=>{
      if(!paused||faulted||document.hidden)return;
      select();
    },recommended?'primary':'');
    control.id=id;control.setAttribute('aria-describedby',guidance.id);
    orders.append(control);
  };
  if(pulse)addOrder('flag-pulse','Aim pulse at flag',true,()=>{
    const live=createFlagRecovery(state)?.pulse;
    if(!live||live.x!==pulse.x||live.y!==pulse.y){
      guidance.textContent='The flag has changed. Reopen Mission briefing to check the ring.';return;
    }
    closeMenu();clearSelection();selectedType=null;selectedTower=null;view.inspect=false;view.pan=false;
    showPanel('defenses');pulseMode='flag';focusScoutTarget(live,'flag-pulse');update();
  });
  if(site)addOrder('flag-cannon','Scout a cannon position',!pulse&&!zone.friendly,()=>{
    const live=createFlagRecovery(state)?.site;
    if(!live||live.x!==site.x||live.y!==site.y){
      guidance.textContent='The site has changed. Reopen Mission briefing to check the ring.';return;
    }
    closeMenu();view.pan=false;chooseTower('bolt');focusScoutTarget(live,'bolt');
  });
  if(next.length)card.before(orders);
  else card.after(orders);
}

function renderCaptureZone(content,menuButton,zone=game.createCaptureZoneReport(state),before=null){
  if(!zone)return;
  const {holdTime,holdRequired}=state.objective;
  const status=captureStatus(zone.contested,zone.friendly,holdTime);
  const section=node('section',undefined,{id:'capture-zone','aria-labelledby':'capture-zone-title'});
  const header=node('div',undefined,{class:'zone-header'});
  header.append(node('h3','Capture zone',{id:'capture-zone-title'}),node('strong',status,{id:'capture-zone-status','data-status':status}));
  const summary=node('div',undefined,{class:'zone-summary'});
  const counts=[[zone.defenses,'defense'],[zone.soldiers,'soldier'],[zone.floodTiles,'Flood tile']]
    .map(([n,label])=>n+' '+label+(n===1?'':'s')).join(' · ');
  const advice=zone.contested
    ?zone.friendly?'Clear the Flood inside the ring.':'Clear the Flood and bring a defense or soldier inside the ring.'
    :!zone.friendly?'Place a defense or send a soldier into the ring.'
    :holdTime>0?'Keep the ring clear and a friendly unit inside.':'The hold starts when the battle runs.';
  const reset=holdTime>0&&(!zone.friendly||zone.contested)?' The hold resets if this persists when play resumes.':'';
  summary.append(header,node('strong',`Hold time · ${wholeSeconds(holdTime)} / ${holdRequired} seconds`),
    node('p',counts),node('p',advice+reset),node('p','Choose a tile to inspect it while paused.',{class:'zone-tip'}));
  const grid=node('div',undefined,{id:'capture-zone-grid',role:'group','aria-label':'Inspect a tile in the capture zone'});
  for(const cell of zone.cells){
    const {x,y,terrain,slime,neutral,defenseType}=cell;
    const kind=slime>0?'Flood':neutral?'Flag':defenseType?'Defense':terrain[0].toUpperCase()+terrain.slice(1);
    const label=[`Column ${x+1}, row ${y+1}`,neutral?'Neutral flag':'',defenseType?'Defense · '+game.TOWER_TYPES[defenseType].name:'',
      terrain,slime>0?`Flood with ${Math.ceil(slime)} health`:''].filter(Boolean).join('. ');
    const tile=menuButton(undefined,()=>{
      closeMenu();setInspection(true);focusScoutTarget(cell,'capture-zone');update();
    });
    tile.setAttribute('aria-label',label+'. Inspect tile.');
    Object.assign(tile.dataset,{x,y,kind});
    // Keep the flag centered even when a legacy map clips a row or column.
    tile.style.gridColumn=String(x-zone.x+2);tile.style.gridRow=String(y-zone.y+2);
    tile.append(node('span',neutral&&slime>0?'Flag + Flood':kind),node('small',`${x+1}, ${y+1}`));
    grid.append(tile);
  }
  section.append(summary,grid);content.insertBefore(section,before);
}

async function renderMenu(page,detail=null){
  cancelRosterInput();cancelPortableWork();menuScope.invalidate();void recordReads.invalidate();void recoveryReads.invalidate();void campaignReads.invalidate();
  const owner=menuScope.capture(),epoch=runEpoch;
  const isCurrent=()=>owner.isCurrent()&&$('#menu').open&&epoch===runEpoch;
  const guard=action=>(...args)=>isCurrent()?action(...args):undefined;
  const menuButton=(label,action,className='')=>button(label,guard(action),className);
  const menuToggle=(label,value,change,disabled=false)=>toggle(label,value,guard(change),disabled);
  const menuNumber=(label,value,min,max,step,change)=>numberField(label,value,min,max,step,guard(change));
  menuPage=page;const content=$('#menu-content');content.replaceChildren();$('#menu-back').hidden=page==='main';
  if(page==='portable'){renderPortableSaves(content,menuButton,isCurrent);if(isCurrent())content.querySelector('#menu-title')?.focus();return;}
  if(page==='roster'){renderDefenseRoster(content,menuButton,isCurrent);if(isCurrent())content.querySelector('#menu-title')?.focus();return;}
  if(['record-recovery','record-repair','record-discard'].includes(page)){
    await renderRecordRecovery(page,content,menuButton,isCurrent,detail);if(isCurrent())content.querySelector('#menu-title')?.focus();return;
  }
  if(['expeditions','contracts','endless','bests','expedition-preview','custom-expedition','end-expedition'].includes(page)){
    await renderExpeditionPages(page,content,menuButton,isCurrent);if(isCurrent())content.querySelector('#menu-title')?.focus();return;
  }
  if(page==='main'){
    heading('Hold the Flood.','A 100-level campaign across twenty thousand tiles per map.');
    renderCampaignHistory(content,menuButton,isCurrent,page);
    const grid=node('div',undefined,{class:'menu-grid'}),continueButton=menuButton('Continue current level',()=>{closeMenu();pause(false);},'primary');
    continueButton.disabled=!hasRun||!['build','wave'].includes(state.phase);
    const campaign=menuButton('Main campaign',()=>{if(!campaignHistoryAvailable())return;const next=nextCampaignLevel();if(next===null)renderMenu('atlas');else launch(next);});
    campaign.id='main-campaign';campaign.disabled=!campaignHistoryAvailable();
    grid.append(continueButton,campaign,menuButton('Tutorial',()=>{if(launch(1,'tutorial'))openMenu('tutorial');}),menuButton('Expeditions',()=>renderMenu('expeditions')),menuButton('Campaign atlas',()=>renderMenu('atlas')),menuButton('Mission briefing',()=>renderMenu('briefing')),menuButton('Defense roster',()=>renderMenu('roster')),menuButton('Field guide',()=>renderMenu('guide')),menuButton('3D model gallery',()=>renderMenu('models')),menuButton('Battle physics',()=>renderMenu('physics')),menuButton('Replay completed levels',()=>renderMenu('replay')),menuButton('Save & load · 10 slots',()=>renderMenu('saves')),menuButton('Backup & restore',()=>renderMenu('portable')),menuButton('Options',()=>renderMenu('options')),menuButton('Cheat codes',()=>renderMenu('cheats')),menuButton(isExpedition()?'Restart expedition':'Restart this level',()=>renderMenu('restart')));
    if(hasRun)grid.append(menuButton('3D battlefield',()=>renderMenu('diorama')));
    if(['won','lost'].includes(state.phase))grid.append(menuButton('Battle report',()=>renderMenu('result')));
    content.append(grid);
  }
  if(page==='restart'){heading('Restart this level?',`Your manual saves remain available. A fresh map replaces the current run. ${getKnownRunSeed(state)===null?'The original seed is unavailable; restarting uses the standard seed and current mission layout.':`Seed ${getKnownRunSeed(state)} is retained with the current mission layout.`} Terrain edits and battle progress reset.`);content.append(menuButton('Confirm restart',()=>restartRun(),'danger'),menuButton('Cancel',()=>renderMenu('main')));}
  if(page==='replay'){heading('Return to the line.','Replay any level you have completed.');renderCampaignHistory(content,menuButton,isCurrent,page);const grid=node('div',undefined,{class:'menu-grid'});for(let level=1;level<=100;level++){const b=menuButton(`Level ${String(level).padStart(3,'0')}`,()=>launch(level,'replay'));b.disabled=!campaignHistoryAvailable()||!progress.completed.includes(level);grid.append(b);}content.append(grid);}
  if(page==='atlas'){
    heading('Campaign atlas','Ten regions, one hundred expeditions. Preview every mission; start completed levels, your current expedition or the next campaign level.');
    renderCampaignHistory(content,menuButton,isCurrent,page);
    const regions=node('div',undefined,{class:'atlas-regions',role:'group','aria-label':'Campaign regions'});
    for(let chapter=1;chapter<=10;chapter++){
      const profile=getMission((chapter-1)*10+1),completed=campaignHistoryAvailable()?progress.completed.filter(level=>Math.ceil(level/10)===chapter).length:'?';
      const b=menuButton(`Chapter ${chapter} · ${profile.regionName}`,()=>{atlasChapter=chapter;return renderMenu('atlas');});
      b.dataset.chapter=String(chapter);b.setAttribute('aria-pressed',String(atlasChapter===chapter));b.append(node('small',`${completed} / 10 missions complete`));regions.append(b);
    }
    content.append(regions,node('h3',`Chapter ${atlasChapter} · ${getMission((atlasChapter-1)*10+1).regionName}`));
    const missions=node('div',undefined,{class:'atlas-missions',id:'atlas-missions'});
    for(let level=(atlasChapter-1)*10+1;level<=atlasChapter*10;level++){
      const profile=getMission(level),card=node('article',undefined,{'data-level':level});
      card.append(node('div',!campaignHistoryAvailable()?'Campaign history unavailable':progress.completed.includes(level)?'Completed':missionUnlocked(level)?'Available expedition':'Locked · complete the earlier campaign levels',{class:'mission-status'}),node('h3',`Level ${String(level).padStart(3,'0')} · ${profile.title}`),node('p',missionObjective(level)));
      const preview=menuButton('Preview briefing',()=>{atlasLevel=level;return renderMenu('atlas-mission');});preview.setAttribute('aria-label',`Briefing for level ${level}`);card.append(preview);missions.append(card);
    }
    content.append(missions);
  }
  if(page==='atlas-mission'){
    const profile=getMission(atlasLevel);heading(`Mission ${String(atlasLevel).padStart(3,'0')}`,`${profile.regionName} · Chapter ${profile.chapter}`);
    const card=node('section',undefined,{class:'briefing-card'});card.append(node('h3',profile.title),node('p',profile.briefing),node('p',missionObjective(atlasLevel)),node('p',`Home: column ${profile.home.x+1}, row ${profile.home.y+1}. Flood source: column ${profile.flood.x+1}, row ${profile.flood.y+1}.${profile.neutral?` Neutral node: column ${profile.neutral.x+1}, row ${profile.neutral.y+1}.`:''}`),node('p','This previews a new expedition. Existing saved games keep their own terrain and encounter positions.',{class:'muted'}));content.append(card);
    const armor=getAssaultArmorProfile(atlasLevel);
    if(armor)card.append(node('p',`Opening armor absorbs ${100-armor.damagePercent}% of source damage for ${armor.until} active seconds.`));
    const start=menuButton(`Start level ${atlasLevel}`,()=>launch(atlasLevel,progress.completed.includes(atlasLevel)?'replay':'campaign'),'primary');start.disabled=!missionUnlocked(atlasLevel);content.append(start,menuButton('Back to campaign atlas',()=>renderMenu('atlas')));renderCampaignHistory(content,menuButton,isCurrent,page);
  }
  if(page==='briefing'){
    const mission=currentMission();heading('Mission briefing',`${mission.regionName} · Chapter ${mission.chapter}`);
    if(hasRun&&!faulted&&paused&&state.phase==='wave'){
      const resume=menuButton('Resume battle',()=>{
        if(!hasRun||faulted||!paused||state.phase!=='wave'||document.hidden)return;
        closeMenu();pause(false);visitBattleSection(true);
      },'primary');
      resume.id='briefing-resume';content.append(resume);
    }
    const card=node('section',undefined,{class:'briefing-card'});
    card.append(node('h3',mission.title),node('p',mission.briefing));
    const active=hasRun&&!faulted&&['build','wave'].includes(state.phase);
    const recovery=active&&createFlagRecovery(state);
    // The capture report already shows the live objective and exact required hold.
    if(!recovery)card.append(node('p',actualObjective()));
    const armor=active&&sourceArmorText(state);
    if(armor)card.append(node('p',armor+'.', {id:'assault-armor'}));
    card.append(node('p',`Home: column ${state.core.x+1}, row ${state.core.y+1}. Flood source: column ${state.flood.x+1}, row ${state.flood.y+1}.${state.neutral?` Neutral node: column ${state.neutral.x+1}, row ${state.neutral.y+1}.`:''}`));content.append(card);
    if(active&&['campaign','replay'].includes(state.mode)){
      const capture=state.objective.type==='capture';
      if(capture?state.neutral:state.objective.type==='destroy'&&state.flood.hp>0){
        const feedback=node('p',undefined,{role:'status',class:'muted'});
        function scout(type){
          const site=assaultBuildSite(type);
          if(!site){
            feedback.textContent=type==='bolt'?'No clear cannon position is available within range of the Flood source.':'No clear mortar position is available beyond cannon range.';
            return;
          }
          closeMenu();view.pan=false;chooseTower(type);focusScoutTarget(site,type);
        }
        if(capture){
          card.append(node('p','Keep a defense or soldier inside the 1.5-tile ring and keep Flood outside it.'));
          if(recovery)renderFlagOrders(card,menuButton,recovery);
        }
        else{
          const {recommended,summary}=assaultBriefingPlan();
          if(recommended==='bolt')card.append(node('p','Build within cannon range of the core, then choose Flood source first under Target priority.'));
          if(recommended==='mortar')card.append(node('p','After building the mortar, choose Flood source first under Target priority.'));
          const guidance=node('p',summary,{id:'assault-guidance'});
          function review(target,type){
            closeMenu();clearSelection();selectedType=null;selectedTower=null;view.inspect=false;view.pan=false;
            focusScoutTarget(target,type);update();
          }
          const actions=[
            ['bolt','Scout a cannon position',()=>scout('bolt')],
            ['mortar','Scout a mortar position',()=>scout('mortar')],
            ['pulse','Show pulse target',()=>{
              if(!hasPulseTarget()){feedback.textContent='The ground around the core is clear. Use a defense to damage the core.';return;}
              review(state.flood,'pulse');
            }],
          ];
          if(recommended==='home')actions.unshift(['home','Review home defenses',()=>review(state.core,'home')]);
          const first=actions.findIndex(([type])=>type===recommended);
          const [,label,select]=actions.splice(first,1)[0];
          const next=menuButton(label,select,'primary');
          next.dataset.recommended='true';next.setAttribute('aria-describedby','assault-guidance');
          card.before(guidance,next);
          content.append(...actions.map(([,label,select])=>menuButton(label,select)));
        }
        content.append(feedback);
      }
    }
    if(active&&state.objective.type==='capture')renderCaptureZone(content,menuButton,recovery?.zone,recovery?card:null);
    content.append(menuButton('View campaign atlas',()=>{atlasChapter=getMission(state.level).chapter;return renderMenu('atlas');}),menuButton('Open field guide',()=>renderMenu('guide')));
    if(hasRun&&['build','wave'].includes(state.phase))content.append(menuButton('Return to planning',()=>closeMenu(),'primary'));
  }
  if(page==='guide'){
    heading('Field guide','Ten defenses with different roles. Combine direct fire, slowing, support and terrain rather than relying on a single line.');
    const guide=node('div',undefined,{class:'field-guide'});
    BUILD_TYPES.filter(type=>game.TOWER_TYPES[type]).forEach((type,index)=>{
      const definition=game.TOWER_TYPES[type],card=node('article',undefined,{'data-guide-type':type});
      card.append(node('h3',definition.name),node('p',DEFENSE_GUIDE[type]),node('small',`${definition.cost} construction points · key ${index===9?'0':index+1}`),node('small',defenseStats(type,definition)));guide.append(card);
    });content.append(guide,node('p','Target priorities: home protects the nearest approach, strongest or weakest chooses by current Flood health, and source favors the central node when it is in range. Barracks rally orders use reachable grass within four tiles and do not teleport soldiers. Mender repair and Signal upkeep stop when resources are unavailable. All support, combat and resource timers freeze while paused.',{class:'muted'}));
  }
  if(page==='saves'){
    heading('Ten places to return.','Each save keeps all 20,000 tiles, soldiers, charges, resources and terrain edits. Loading begins paused.');
    content.append(menuButton('Backup & restore',()=>renderMenu('portable')),menuButton('Refresh save slots',()=>renderMenu('saves')));
    const loading=node('p','Loading save slots…',{role:'status'});content.append(loading);
    queueSlotList({isCurrent,render(slots){
      if(!isCurrent())return;
      loading.remove();const list=node('div',undefined,{class:'save-list'});
      for(const slot of slots){
        const status=['empty','saved','damaged','unsupported','unavailable'].includes(slot.status)?slot.status:'unavailable';
        const label=status==='saved'?(slot.expeditionTitle||`Level ${slot.level}`):({empty:'Empty',damaged:'Damaged save details',unsupported:'Unrecognized save',unavailable:'Unavailable'})[status];
        const row=node('article',undefined,{'data-slot-index':slot.index,'data-slot-status':status});row.append(node('strong',`Slot ${slot.index+1} · ${label}`));
        if(status==='saved')row.append(node('p',`${clock(slot.elapsed)} active · ${slot.phase} · ${new Date(slot.savedAt).toLocaleString()}`,{class:'muted'}));
        else if(status==='unavailable')row.append(node('p','This slot could not be read. Refresh the slots before saving, loading or deleting here.',{class:'muted'}));
        else if(status==='unsupported')row.append(node('p','This save uses a format this version cannot open. Its data is unchanged.',{class:'muted'}));
        else if(status==='damaged')row.append(node('p',slot.canRecover?'Its saved details are damaged. Recover checkpoint checks the saved battle without changing this slot.':'Its saved details are damaged and no checkpoint can be recovered here. The original record is unchanged.',{class:'muted'}));
        const actions=node('div',undefined,{class:'actions'});
        if(status==='empty')actions.append(menuButton('Save',()=>saveSlotNow(slot.index,owner)));
        else if(status!=='unavailable'){
          const damaged=status!=='saved';
          actions.append(menuButton(damaged?'Replace save':'Overwrite',()=>confirmDialog(damaged?`Replace save in slot ${slot.index+1}?`:`Overwrite slot ${slot.index+1}?`,async intent=>{
            if(!hasRun||faulted)return notify('Start or recover a level before saving.');
            await store.saveSlot(slot.index,checkpointSnapshot(intent.source));
            if(!intent.isCurrent())return;
            notify('Manual checkpoint saved.');await renderMenu('saves');
          },damaged?'The original contents of this slot will be replaced by your current run. Recover or back up the old checkpoint first if possible.':undefined)));
          if(status==='saved'||status==='damaged'&&slot.canRecover)actions.append(menuButton(status==='saved'?'Load':'Recover checkpoint',()=>confirmDialog(status==='saved'?`Load slot ${slot.index+1}?`:`Recover slot ${slot.index+1}?`,async intent=>{
            const recovering=status==='damaged';
            const result=await slotLoads.request(()=>({index:slot.index,recoverMetadata:recovering,isCurrent:intent.isCurrent}),{urgent:true});
            if(!intent.isCurrent())return;
            const loaded=restoreState(result.result);
            if(!loaded)throw new Error('This save is incomplete. The current run is unchanged.');
            if(!adoptRun(loaded,{resuming:true}))return;
            notify(recovering?'Recovered checkpoint loaded. The original slot is unchanged. Save to another slot to keep a healthy copy.':'Checkpoint loaded. Resume when ready.');
          },status==='damaged'?'Check and load the saved battle while keeping the original slot unchanged. Loading begins paused; save to another slot to keep a healthy copy.':undefined)));
          actions.append(menuButton('Delete',()=>confirmDialog(`Delete slot ${slot.index+1}?`,async intent=>{
            await store.deleteSlot(slot.index);
            if(intent.isCurrent())await renderMenu('saves');
          }),'danger'));
        }
        row.append(actions);list.append(row);
      }
      if(isCurrent())content.append(list);
    }});
  }
  if(page==='physics'){
    heading('Battle physics','Choose your rules before starting a wave. Saved battles keep their own rules.');
    const preparing=hasRun&&state.phase==='build';
    const status=node('p',undefined,{'aria-live':'polite',id:'physics-status'});
    const describe=()=>{
      const mode=state.physics?'Physical combat':'Classic combat';
      status.textContent=hasRun?mode+' · '+(preparing?'Preparing defenses':'Locked for this battle'):'Choose the default for your next battle.';
    };
    describe();
    content.append(status);
    if(preparing)content.append(menuToggle('Physical combat in this battle',!!state.physics,enabled=>{
      if(state.phase!=='build'||!game.setPhysicalCombat(state,enabled).ok)return;
      describe();markWorldChanged();update();void checkpoint(true);
    }));
    content.append(menuToggle('Physical combat for new battles',settings.physicalCombat===true,value=>{
      settings.physicalCombat=value;void persistSettings();
    }),node('h3','Aim over high ground'),
      node('p','Cannon, frost and mortar shots travel under gravity and air resistance. Raised ground can intercept a shot. Select a tower to check its flight time or find the obstruction. Mortars can arc over lower ridges.'),
      node('h3','Protect the walls'),
      node('p','Deeper Flood water pushes harder on barriers and wards. Select a wall to check its load. Guards move more slowly uphill and through deep Flood.'),
      node('p','Classic combat keeps instant hits and uniform contact damage. Both modes use the same Flood flow and campaign goals.',{class:'muted'}));
  }
  if(page==='diorama'&&hasRun){
    heading('3D battlefield','Select Full map to see the battlefield, or inspect a paused 7 × 7 sector.');
    const map=view.hover??{x:view.camera.x-.5,y:view.camera.y-.5};
    mountGallery(content,{node,menuButton,isCurrent},{state,map});
  }
  if(page==='models'){
    heading('3D model gallery');
    mountGallery(content,{node,menuButton,isCurrent});
  }
  if(page==='options'){heading('Make it yours.','Audio, rendering resolution and accessibility controls.');content.append(menuToggle('Sound enabled',settings.audio,value=>{settings.audio=value;void persistSettings();}),menuNumber('Master volume',settings.volume,0,100,1,value=>{settings.volume=value;void persistSettings();}));const quality=node('select',undefined,{'aria-label':'Battlefield resolution'});for(const value of[144,240,360,480,540,720,900,1080]){const option=node('option',`${value}p`,{value});quality.append(option);}quality.value=String(settings.quality);quality.addEventListener('change',()=>{if(!isCurrent())return;settings.quality=Number(quality.value);void persistSettings();});const label=node('label','Rendering resolution',{class:'form-row'});label.append(quality);content.append(label,
    menuButton('Battle physics',()=>renderMenu('physics')),
    menuToggle('3D battlefield models',settings.models!==false,value=>{settings.models=value;void persistSettings();}),
    node('p','High contrast, elevation labels and distant views use tactical symbols.',{class:'muted'}),
    menuButton('Accessibility accommodations',()=>renderMenu('accessibility'),'primary'),menuButton('Record recovery',()=>renderMenu('record-recovery')));}
  if(page==='accessibility'){heading('Accessibility.','Controls persist on this device. All essential actions support buttons or keyboard alternatives.');for(const[key,label]of[['highContrast','High contrast'],['largeText','Larger text and controls'],['reducedMotion','Reduce motion'],['hideFlashes','Disable combat flashes'],['announcements','Screen-reader announcements']])content.append(menuToggle(label,settings[key],value=>{settings[key]=value;void persistSettings();}));const palettes=node('select',undefined,{'aria-label':'Color vision palette'});for(const value of['default','deuteranopia','protanopia','tritanopia'])palettes.append(node('option',value,{value}));palettes.value=settings.palette;palettes.addEventListener('change',()=>{if(!isCurrent())return;settings.palette=palettes.value;void persistSettings();});content.append(palettes,node('p','Keyboard: 1–9 and 0 choose ten towers, arrows move, Enter selects, Space pauses, M opens the menu, F5 saves, C opens cheats. Pan buttons replace dragging. Pause while reading or planning.',{class:'muted'}));}
  if(page==='tutorial'){heading('Learn the defense.','Practice uses a separate tutorial run and does not unlock campaign levels.');const steps=[['Mission','Odd levels capture a neutral node: keep a defense or soldier within 1.5 tiles and Flood outside that radius. Hold 30 seconds on level 1, plus 5 per level. Even levels destroy the 1,000-HP Flood core.'],['Economy','Your 1,000-HP home supplies ten nodes, each producing 10 resources per active second. Ten defeated Flood cells earn one credit: add a node or upgrade a node by 20%.'],['Defenses','Cannons fire quickly, Frost slows the Flood, and Mortars deal area damage. Barriers have 500 HP and cost 10 resources per second to block one tile.'],['Barracks','25 soldiers have 100 HP each. They initially deploy five seconds apart and individually respawn 100 seconds after defeat. Upgrades improve attack rate, not soldier health.'],['Tower upgrades','Select a defense and choose Upgrade. All towers and deployed wards start at level 1 and can be upgraded ten times. Each purchase adds 35 maximum HP and fully repairs the structure. Review its next stats and price before buying.'],['Nature’s pulse','After starting defense, choose Nature’s pulse and tap a Flood patch on the map. The pulse clears Flood within 2.2 tiles and recharges in 25 active seconds. Towers still need to hit the core. Choose Cancel pulse targeting to put the pulse away without casting.'],['Tactical orders','Select a cannon, Frost beacon, mortar or Storm coil to choose home, strongest, weakest or source target priority. Select a barracks and enter a reachable rally column/row within four tiles. Clear the order to resume patrol.'],['Support network','Storm coils chain through clustered Flood. Mender stations spend points only on actual repairs to living nearby defenders. Signal spires consume 12 points per second for a nonstacking attack-speed boost. They cannot resurrect soldiers or heal your home.'],['Campaign atlas','The one hundred levels span ten regions with distinct layouts and encounter positions. Preview any briefing in the atlas; completed levels and the next campaign expedition are available. Legacy saves keep their original terrain.'],['Foundry','Store up to 100 charges at 50 resources each. Deploy each charge as a 500-HP barrier with no ongoing upkeep.'],['Terrain','Terrain works previews selected tiles, then confirms one atomic change. Raising and lowering cost 30 points per 10 units per tile; heights stay between −1000 and +1000. Your home starts at +100 and its neighbors at zero. Soldiers need height steps of at most 10 units; water, rock and cliffs block their routes.'],['Flood pressure','The Flood spends 500 points per orthogonal expansion. Its multiplier gains +0.1, then +0.2, then +0.3 every 15 active seconds. Flood flows down connected terrain. Raised ground holds it until water overtops it; depth and health are separate. Pause stops all simulation timers.'],['Control and recovery','Overview fits all 20,000 tiles. Tap it to focus or use column/row navigation. Pan view prevents accidental placement. Ten manual slots and a separate automatic checkpoint preserve your state.']];steps.push(['Expeditions','Challenge contracts and endless survival have local medals and best records. Custom seeded battles and cheat-assisted runs are practice. Survival sources reform after 20 active, unfrozen seconds. End an expedition explicitly to check its local best; these runs do not unlock campaign levels.']);for(const[title,copy]of steps){const section=node('section',undefined,{class:'tutorial-step'});section.append(node('h3',title),node('p',copy));content.append(section);}content.append(menuButton('Start practice',()=>{closeMenu();pause(false);},'primary'));}
  if(page==='cheats'){
    heading('Bend the rules.','Toggle cheats during any level. Granted resources or completed progress remain when cheats are disabled.');
    content.append(menuToggle('Enable cheats',state.cheats.enabled,value=>{setCheatOption('enabled',value);void renderMenu('cheats');}));
    for(const[key,label]of[['invincible','Invincible defenders'],['infiniteResources','Unlimited resources'],['freezeFlood','Freeze Flood expansion and damage'],['instantBuild','Instant initial soldier deployment']]){
      content.append(menuToggle(label,state.cheats[key],value=>setCheatOption(key,value),!state.cheats.enabled));
    }
    const input=node('input',undefined,{id:'cheat-code',placeholder:'SEEDBANK','aria-label':'Cheat code'});input.disabled=!state.cheats.enabled;
    const form=node('form');form.append(input,node('button','Activate',{type:'submit'}));
    form.addEventListener('submit',event=>{event.preventDefault();if(isCurrent())activateCode(input.value);});content.append(form);
    for(const[code,description]of[['SEEDBANK','+1,000 resources'],['SECONDWIND','Heal defenders'],['LOWTIDE','Clear Flood outside its core'],['OPENROAD','Complete this objective']]){
      const b=menuButton(`${code} · ${description}`,()=>activateCode(code));b.disabled=!state.cheats.enabled;content.append(b);
    }
  }
  if(page==='result'&&isExpedition())renderExpeditionResult(content,menuButton);
  if(page==='result'&&!isExpedition()){
    const pendingProgress=needsCampaignCommit();
    const description=state.phase!=='won'?'Rebuild your line or load a manual checkpoint.':state.mode==='tutorial'?'Tutorial complete.':pendingProgress?`Level ${state.level} complete. ${completion.status==='saving'?'Saving campaign progress…':'Campaign progress has not been saved yet.'}`:`Level ${state.level} complete. Your progress is saved.`;
    heading(state.phase==='won'?'Grove secured.':'The Flood broke through.',description);
    if(!campaignHistoryAvailable())renderCampaignHistory(content,menuButton,isCurrent,page);
    renderBattleDebrief(content);
    if(pendingProgress){
      if(completion.error)content.append(node('p',completion.error,{class:'muted'}));
      const retry=menuButton('Retry saving progress',()=>finish(),'primary');retry.disabled=completion.status==='saving';content.append(retry);
    }else{
      const plan=getCampaignContinuation(progress.completed,state.level);
      const campaignChoices=campaignHistoryAvailable()&&(state.mode==='replay'||state.mode==='campaign'&&state.phase==='won');
      if(campaignChoices){
        if(plan.allCompleted)content.append(node('p','All 100 campaign levels are completed. Choose a completed level in the atlas or keep replaying.',{id:'campaign-complete'}));
        else if(plan.nextCampaignLevel!==null){
          const target=plan.nextCampaignLevel;
          content.append(node('p',`Next unfinished campaign mission: Level ${String(target).padStart(3,'0')}.`,{id:'result-next-level'}));
          const next=menuButton(state.mode==='replay'?'Continue campaign':'Next campaign level',()=>{
            if(!missionUnlocked(target))return notify('Campaign availability changed. Reopen the battle report.');
            return launch(target,'campaign');
          },'primary');next.id='result-continue-campaign';content.append(next);
        }
        if(state.mode==='replay'&&plan.nextReplayLevel!==null){
          const target=plan.nextReplayLevel,replay=menuButton('Replay next completed level',()=>{
            if(!campaignHistoryAvailable()||!progress.completed.includes(target))return notify('That mission is not in the completed campaign record.');
            return launch(target,'replay');
          });replay.id='result-replay-next';replay.setAttribute('aria-label',`Replay next completed level · ${String(target).padStart(3,'0')}`);content.append(replay);
        }
      }
      const retry=menuButton('Retry level',()=>restartRun());retry.id='result-retry';content.append(retry);
      const atlas=menuButton('Campaign atlas',()=>renderMenu('atlas'));atlas.id='result-atlas';content.append(atlas);
    }
    content.append(menuButton('Main menu',()=>renderMenu('main')));
  }
  if(isCurrent())content.querySelector('#menu-title')?.focus();
}
function saveSlotNow(index,owner=menuScope.capture()){
  if(!hasRun||faulted)return notify('Start or recover a campaign, expedition or tutorial before saving.');
  const source=state,epoch=runEpoch;
  const current=()=>owner.isCurrent()&&$('#menu').open&&state===source&&runEpoch===epoch;
  return owner.runOnce(`save:${index}`,async()=>{
    await store.saveSlotIfEmpty(index,checkpointSnapshot(source));
    if(!current())return;
    notify('Manual checkpoint saved.');await renderMenu('saves');
  }).catch(error=>{
    if(current()){void renderMenu('saves');throw error;}
  });
}
function confirmDialog(title,callback,description='Confirm this action or return to your saves.'){
  menuScope.invalidate();slotRequest=null;
  const owner=menuScope.capture(),source=state,epoch=runEpoch;
  const current=()=>owner.isCurrent()&&$('#menu').open&&state===source&&runEpoch===epoch;
  $('#menu-content').replaceChildren();heading(title,description);
  const confirm=button('Confirm',()=>{
    if(!current())return;
    return owner.runOnce('confirm',()=>callback({isCurrent:current,source,runEpoch:epoch})).catch(error=>{
      if(current()){void renderMenu('saves');throw error;}
    });
  },'primary');
  const cancel=button('Cancel',()=>current()?renderMenu('saves'):undefined);
  $('#menu-content').append(confirm,cancel);$('#menu-content #menu-title')?.focus();
}
function toggle(label,value,change,disabled=false){const wrapper=node('label',undefined,{class:'form-row'}),input=node('input',undefined,{type:'checkbox'});input.checked=!!value;input.disabled=disabled;input.addEventListener('change',()=>change(input.checked));wrapper.append(input,node('span',label));return wrapper;}
function numberField(label,value,min,max,step,change){const wrapper=node('label',label,{class:'form-row'}),input=node('input',undefined,{type:'number',min,max,step});input.value=String(value);input.addEventListener('input',()=>{const next=Number(input.value);if(Number.isFinite(next)&&next>=min&&next<=max)change(next);});wrapper.append(input);return wrapper;}
function setCheatOption(key,value){
  state.cheats[key]=value;
  if(key==='freezeFlood'||key==='enabled')invalidateSourceInspection();
  if(value)markExpeditionPractice();
  refreshScoutGuidance();void checkpoint();
}
function activateCode(raw){
  if(faulted)return notify('Reload the last checkpoint before continuing.');
  if(!state.cheats.enabled)return notify('Enable cheats first.');
  const code=raw.trim().toUpperCase();
  if(code==='SEEDBANK')state.coins+=1000;
  else if(code==='SECONDWIND'){
    state.core.hp=state.core.maxHp;
    for(const tower of state.towers)tower.hp=tower.maxHp;
    for(const soldier of state.soldiers)if(soldier.alive)soldier.hp=100;
  }else if(code==='LOWTIDE'){
    for(const tile of state.tiles)if(tile.x!==state.flood.x||tile.y!==state.flood.y){tile.slime=0;clearFloodDepth(state,tile);}
    markMapChanged();
  }else if(code==='OPENROAD')state.phase='won';
  else return notify('Unknown code. Choose one of the four listed codes.');
  state.usedCheats=true;markWorldChanged();refreshScoutGuidance();notify(`${code} activated.`);update();void checkpoint();
}
async function finish(){
  const finished=state,epoch=runEpoch;
  if(faulted||!['won','lost'].includes(finished.phase)||completion.epoch===epoch&&completion.status==='saving')return;
  const current=()=>state===finished&&runEpoch===epoch&&!faulted;
  const expedition=isExpedition(),result=expedition?currentExpeditionResult():null;
  if(expedition&&!result){protectCheckpoint(new Error('The expedition result is incomplete.'));return;}
  endHandled=true;paused=true;setScoutPreview();cancelViewInput();update();
  completion={epoch,status:needsCompletionCommit()?'saving':'saved',error:null};
  emergencySave();openMenu('result');
  try{
    if(needsCompletionCommit()){
      // Journal either a campaign victory or eligible expedition result before
      // its separate durable record. Recovered terminal states retry this step.
      await autosaves.invalidate({after:()=>current()?store.saveAuto(checkpointSnapshot(finished)):undefined});
      if(!current())return;
      if(expedition){
        const saved=await store.recordExpeditionResult(result);
        if(!saved?.ok||!saved.durable)throw new Error('The expedition record was not confirmed.');
        if(!current())return;
        expeditionRecords=saved.records;
      }else{
        const saved=await store.completeCampaignLevel(finished.level);
        if(!saved?.ok||!saved.durable||!Array.isArray(saved.progress?.completed))throw new Error('Campaign progress was not confirmed.');
        if(!current())return;
        adoptCampaignHistory({status:'ready',progress:saved.progress,reason:null});
      }
      completion={epoch,status:'saved',error:null};
      writeText('#save-status',expedition?'Local best saved on this device':'Campaign progress saved on this device');
      openMenu('result');
    }
    await autosaves.invalidate({after:()=>current()?store.clearAuto():undefined});
    if(!current())return;
    localStorage.removeItem('slimewar-emergency');
  }catch(error){
    if(!current())return;
    if(error?.name==='InvalidGameStateError'){protectCheckpoint(error);return;}
    const pendingCommit=needsCompletionCommit();
    completion={epoch,status:pendingCommit?'failed':'saved',error:String(error?.message||error).slice(0,300)};
    writeText('#save-status',pendingCommit?(expedition?'Expedition result has not been saved':'Campaign progress has not been saved'):expedition?'Checkpoint cleanup needs another attempt':'Progress saved; checkpoint cleanup needs another attempt');
    notify(pendingCommit?(expedition?'Expedition result could not be saved. Keep the game open and retry.':'Campaign progress could not be saved. Keep the game open and retry.'):`Checkpoint cleanup failed: ${completion.error}`);
    openMenu('result');
  }
}
function protectCheckpoint(error){
  if(faulted)return;faulted=true;paused=true;setScoutPreview();setRallyMapPicker();closeMenu();cancelViewInput();
  if(buildPlan?.type==='ward'||supplyReviewDraft)clearBuildPlan();
  void autosaves.invalidate();
  $('#recovery-overlay').hidden=false;$('#recover-button').focus();
  writeText('#save-status','Game paused to protect your last checkpoint');
  // Diagnostics are bounded and stay on the device; never continue a partial tick.
  lastFault=String(error?.message||error).slice(0,300);
}
let lastFault=null;
$('#recover-button').addEventListener('click',event=>{event.currentTarget.disabled=true;location.reload();});
function renderSignature(){
  const camera=view.camera,plan=view.buildPlan,target=view.targetPreviewPoint,pulse=view.pulsePreview,suggestion=view.suggestedBuildSite;
  return[state,worldRevision,state.elapsed,state.phase,camera.x,camera.y,camera.zoom,camera.viewportWidth,camera.viewportHeight,
    canvas.width,canvas.height,view.hover?.x,view.hover?.y,view.selectedTower,selectionVersion,view.delta,view.showHeights,view.pan,
    view.models,view.reducedMotion,view.palette,view.hideFlashes,view.inspect,plan?.type,plan?.x,plan?.y,plan?.range,plan?.cost,plan?.ok,plan?.affordable,target?.x,target?.y,pulse?.x,pulse?.y,view.rallyPreview,view.wardPreview,suggestion?.x,suggestion?.y];
}
canvas.addEventListener('contextrestored',()=>{markWorldChanged();markMapChanged();geometryDirty=true;update();});
function frame(now){
  requestAnimationFrame(frame);if(faulted)return;
  if(document.hidden){last=0;battleFrameReady=false;renderGate.needsDraw({hidden:true,signature:[]});return;}
  try{
    const dt=Math.min(.1,Math.max(0,(now-(last||now))/1000));last=now;
    if(settingsDirty)applySettings();if(geometryDirty||input.active)refreshBounds();
    const trainingControl=flushTrainingFocus();flushMapFocus();
    applyPointer(input.flush({token:inputToken()}));
    if(wheelDelta&&wheelAnchor){zoomCamera(view.camera,view.camera.zoom*Math.exp(-wheelDelta*.002),wheelAnchor);wheelDelta=0;wheelAnchor=null;uiCounters.wheelFlushes++;cameraUI();}
    syncSelection();
    const menuOpen=$('#menu').open;
    let pulseRecharged=false;
    // Start with a fresh frame so a partial interval before Start or Resume
    // cannot advance the battle. Camera and UI still use the full frame delta.
    if(battleFrameReady&&!paused&&!menuOpen&&state.phase==='wave'&&dt>0){
      const pulseWasCooling=game.getPulseCooldown(state)>0;
      const sourceAlive=state.flood.hp>0;
      const armor=game.getSourceArmor(state);
      const countdown=sourceReturnSeconds(state);
      coverageValue=null;checkpointRevision++;
      coverageValue=game.tick(state,dt*speed);
      // Paint source transitions with the map instead of waiting for the periodic HUD update.
      if(sourceAlive!==(state.flood.hp>0)||armor!==game.getSourceArmor(state)||countdown!==sourceReturnSeconds(state)){
        invalidateSourceInspection();update(false);
      }
      const objective=state.objective;
      if(objective.type==='capture')flagStatus=captureStatus(objective.contested,objective.captured,objective.holdTime);
      pulseRecharged=pulseWasCooling&&game.getPulseCooldown(state)===0;
    }
    const simulating=!paused&&!menuOpen&&state.phase==='wave';
    battleFrameReady=simulating;
    const target=!menuOpen?(follow==='home'?state.core:follow==='selected'?chosen():null):null;
    if(target&&!input.active)followCamera(view.camera,{x:target.x+.5,y:target.y+.5},dt,{reducedMotion:settings.reducedMotion||systemMotion.matches,smoothing});
    for(const event of state.events)if(['impact','shot','repair','clear','build'].includes(event.type)&&Number.isFinite(event.x)&&Number.isFinite(event.y))view.effects.push({...event,age:0});
    for(const effect of view.effects)effect.age+=dt;
    if(view.effects.length)view.effects=settings.reducedMotion||systemMotion.matches||settings.hideFlashes?[]:view.effects.filter(effect=>effect.age<.15).slice(-100);
    if(state.events.length)state.events=[];
    uiTime+=dt;saveTime+=dt;
    const hudDue=uiTime>=.2;
    if(hudDue)uiTime=0;
    if(pulseRecharged||hudDue&&simulating)update(false);
    refreshPulsePreview();
    const wardPlanChanged=refreshWardPreview();
    const towerPlanChanged=refreshTowerPlanQuote();
    // Derive selected ranges and build-plan visuals before deciding what to paint.
    if(uiDirty)renderUI();
    else{
      // The staged tile can stay blocked while the Flood reaches its suggestion.
      if(towerPlanChanged||wardPlanChanged||(simulating&&suggestedBuildSiteFlooded()))renderBuildPlanning();
      refreshInspection();
    }
    if(trainingControl&&trainingControl.towerId===selectedTower&&!menuOpen){
      const control=$(trainingControl.selector);
      if(!control.closest('[hidden]')){
        if(trainingControl.rallyPoint&&rallyMapTower===null&&!rallySet.disabled){
          const tower=chosen();
          if(rallyColumn.value===String(tower.x+1)&&rallyRow.value===String(tower.y+1)){
            rallyColumn.value=String(trainingControl.rallyPoint.x+1);rallyRow.value=String(trainingControl.rallyPoint.y+1);
            refreshRallyPreview(tower);
            notify(`Suggested reachable rally at column ${rallyColumn.value}, row ${rallyRow.value}. Choose Set rally point to give the order.`);
          }
        }
        control.scrollIntoView({block:'center',behavior:'instant'});
        (paused||control.disabled?$('#inspector'):control).focus({preventScroll:true});
      }
    }
    if(geometryDirty)refreshBounds();
    view.worldRevision=worldRevision;view.mapRevision=mapRevision;view.simulating=simulating;
    const effects=view.effects.length>0,signature=renderSignature();
    if(renderGate.needsDraw({active:simulating,effects,signature})){
      renderer.draw(state,view);
      // Drawing can resize/configure the camera, so commit its resulting key.
      renderGate.commit({signature:renderSignature(),effects});
    }
    flushFeedback(now);
    if(saveTime>=5){saveTime=0;void periodicCheckpoint(simulating);}
    if(['won','lost'].includes(state.phase)&&!endHandled)void finish();
  }catch(error){protectCheckpoint(error);}
}
applySettings();configureView();renderUI();writeText('#save-status',store.durable?'Saves stay on this device':'Persistent storage is unavailable');
if(!resumed)openMenu('main');
// A partially initialized page may still receive lifecycle events during retry.
startupReady=true;
if(resumed)void checkpoint();
// A native pause can arrive while startup is awaiting durable storage. The shell
// records that signal before dispatch, so the first frame also honors it.
if(window.__slimewarNativePaused===true)suspendForLifecycle();
requestAnimationFrame(frame);
// Native assets are already bundled offline; a worker could preserve obsolete APK files.
if(location.origin!=='https://appassets.androidplatform.net'&&'serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

// Read-only instrumentation for reproducible browser acceptance checks.
export function getViewStats(){return renderer.getStats();}
export function getRuntimeStats(){return{campaignHistory:{status:campaignHistory.status,available:campaignHistoryAvailable(),completed:campaignHistoryAvailable()?[...progress.completed]:null,reason:campaignHistory.reason||null,revision:campaignRevision,reads:campaignReads.getStats()},debrief:{...debriefStats,available:['won','lost'].includes(state.phase),report:debriefOwner===state&&debriefRevision===worldRevision&&debriefPhase===state.phase&&debriefCheats===debriefCheatKey()&&debriefReport?structuredClone(debriefReport):null},supply:{...supplyStats,visible:!$('#base-panel').hidden,report:supplyOwner===state&&supplyReport?structuredClone(supplyReport):null},inspection:{...inspectionStats,enabled:view.inspect,report:inspectionReport?structuredClone(inspectionReport):null},training:{...trainingStats,visible:state.mode==='tutorial'&&trainingVisible,lessonId:trainingLesson,report:readTrainingReport()},render:renderGate.getStats(),elapsed:state.elapsed,phase:state.phase,portable:{...portableStats},planning:{enabled:settings.planBuild,proposal:buildPlan?{type:buildPlan.type,x:buildPlan.x,y:buildPlan.y}:null},ui:{...uiCounters},pointer:input.getStats(),autosave:autosaves.getStats(),preferences:preferences.getStats(),roster:{...rosterStats},recordReads:recordReads.getStats(),recoveryReads:recoveryReads.getStats(),slotLoads:slotLoads.getStats(),menu:menuScope.getStats(),slotReads:{...slotReadStats},camera:{x:view.camera.x,y:view.camera.y,zoom:view.camera.zoom},cursor:view.hover?{x:view.hover.x,y:view.hover.y}:null,completion:{status:completion.status,error:completion.error,pending:needsCompletionCommit()},paused,faulted,runEpoch,lastFault,resources:state.coins,level:state.level,mode:state.mode,expedition:isExpedition()?{...structuredClone(state.expedition),result:currentExpeditionResult()?{...currentExpeditionResult()}:null}:null,recordCount:Object.keys(expeditionRecords.best).length,mission:missionSummary(),selectedTower:chosen()?{id:chosen().id,type:chosen().type,targetPriority:chosen().targetPriority||'home',rallyTarget:chosen().rallyTarget?{x:chosen().rallyTarget.x,y:chosen().rallyTarget.y}:null,powered:chosen().powered}:null,atlas:{chapter:atlasChapter,level:atlasLevel},selectionCount:selectionPoints.size};}
