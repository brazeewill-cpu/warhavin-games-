const CACHE='slimewar-rebuild-101';
const scope=new URL(self.registration.scope);
const manifestUrl=new URL('integrity.json',scope).href;
const scopedCachePrefix=scope.pathname==='/'?'':`slimewar-scope:${encodeURIComponent(scope.pathname)}:`;
const cacheName=scopedCachePrefix+CACHE;
const releaseCacheName=/^slimewar-rebuild-\d+$/;
const installOptions={cache:'no-store',mode:'same-origin',redirect:'error'};
const assetPath=/^(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*$/i;
const startupFiles=['index.html','styles.css','manifest.webmanifest','sw.js','src/local-launch-help.js','src/main.js'];
let installedFiles, inventoryRead, installedDigest, repair;

async function sha256(bytes){
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(hash,value=>value.toString(16).padStart(2,'0')).join('');
}

// One verified manifest digest per scope, independent of CacheStorage and saves.
// If this optional store is unavailable the existing installation still works.
function releasePin(digest){
  return new Promise(resolve=>{
    let finished=false;
    const finish=value=>{finished=true;clearTimeout(timer);resolve(value);};
    const timer=setTimeout(()=>finish(null),2000);
    let open;
    try{open=indexedDB.open('slimewar-offline-v1',1);}catch{return finish(null);}
    open.onblocked=open.onerror=()=>finish(null);
    open.onupgradeneeded=()=>open.result.createObjectStore('releases');
    open.onsuccess=()=>{
      const db=open.result;
      try{
        if(finished)return;
        const tx=db.transaction('releases',digest?'readwrite':'readonly');
        const store=tx.objectStore('releases');
        const request=digest?store.put({cacheName,digest},scope.href):store.get(scope.href);
        tx.onabort=()=>finish(null);
        tx.oncomplete=()=>{
          if(digest)return finish(digest);
          const entry=request.result;
          const valid=entry?.cacheName===cacheName&&typeof entry.digest==='string'&&/^[a-f0-9]{64}$/.test(entry.digest);
          finish(valid?entry.digest:null);
        };
      }catch{finish(null);}
      finally{db.close();}
    };
  });
}

function releaseFiles(manifest){
  if(!Array.isArray(manifest?.files)||!Number.isSafeInteger(manifest.totalBytes))throw new Error('Invalid offline release manifest.');
  const files=new Map();
  let bytes=0;
  for(const file of manifest.files){
    const path=file?.path;
    if(typeof path!=='string'||!assetPath.test(path)||path==='integrity.json'||files.has(path)||
      !Number.isSafeInteger(file.bytes)||file.bytes<0||typeof file.sha256!=='string'||!/^[a-f0-9]{64}$/.test(file.sha256)){
      throw new Error('Invalid offline release file record.');
    }
    files.set(path,file);
    bytes+=file.bytes;
  }
  if(bytes!==manifest.totalBytes||startupFiles.some(path=>!files.has(path)))throw new Error('Incomplete offline release manifest.');
  return files;
}

async function verifyAsset(response,file){
  if(response.status!==200)throw new Error(`Could not verify offline file ${file.path}.`);
  const bytes=await response.clone().arrayBuffer();
  if(bytes.byteLength!==file.bytes||await sha256(bytes)!==file.sha256)throw new Error(`Offline file differs from its manifest: ${file.path}.`);
  if(file.path==='sw.js'){
    const generation=new TextDecoder().decode(bytes).split(/\r?\n/,1)[0];
    if(generation!=="const CACHE='"+CACHE+"';")throw new Error('Offline release belongs to a different service worker generation.');
  }
}

async function downloadAsset(url,file){
  const response=await fetch(url,installOptions);
  await verifyAsset(response,file);
  return [url,response];
}

async function cacheRelease(expectedDigest){
  const response=await fetch(manifestUrl,installOptions);
  if(response.status!==200)throw new Error('Could not download the offline release manifest.');
  const bytes=await response.clone().arrayBuffer();
  const digest=await sha256(bytes);
  if(expectedDigest&&expectedDigest!==digest)throw new Error('The offered inventory differs from the installed release.');
  const manifest=new TextDecoder().decode(bytes);
  const files=releaseFiles(JSON.parse(manifest));
  const installed=await caches.match(manifestUrl,{cacheName});
  if(installed){
    if(await installed.text()!==manifest)throw new Error('Offline release changed without a new cache generation.');
    installedFiles=files;
    installedDigest=digest;
    return;
  }
  if(scopedCachePrefix){
    const legacy=await caches.match(manifestUrl,{cacheName:CACHE});
    if(legacy&&await legacy.text()!==manifest)throw new Error('Offline release changed without a new cache generation.');
  }
  const downloads=Array.from(files.values(),file=>downloadAsset(new URL(file.path,scope).href,file));
  downloads.push(downloadAsset(scope.href,files.get('index.html')));
  const assets=await Promise.all(downloads);
  const existing=await caches.has(cacheName);
  try{
    const cache=await caches.open(cacheName);
    for(const [url,asset] of assets)await cache.put(url,asset);
    // The manifest marks the complete cache after every asset has been saved.
    await cache.put(manifestUrl,response);
  }catch(error){
    // A quota failure during repair must not erase surviving offline files.
    if(!existing)await caches.delete(cacheName);
    throw error;
  }
  installedFiles=files;
  installedDigest=digest;
}

async function activateRelease(){
  // Activation can run in a new worker process after installation.
  if(!installedDigest){
    const response=await caches.match(manifestUrl,{cacheName});
    if(response)installedDigest=await sha256(await response.arrayBuffer());
  }
  if(installedDigest)await releasePin(installedDigest);
  await retireReleaseCaches();
  await self.clients.claim();
}

function repairInventory(){
  if(!repair)repair=(async()=>{
    if(await caches.match(manifestUrl,{cacheName}))return;
    const digest=installedDigest||await releasePin();
    // A cold worker with no local proof must never adopt the server's inventory.
    if(digest)await cacheRelease(digest);
  })().finally(()=>{repair=null;});
  return repair;
}

async function retireReleaseCaches(){
  await Promise.all((await caches.keys()).map(async name=>{
    if(name===cacheName)return;
    if(scopedCachePrefix&&name.startsWith(scopedCachePrefix)&&releaseCacheName.test(name.slice(scopedCachePrefix.length))){
      await caches.delete(name);
      return;
    }
    // Older workers shared a generation key across all scopes on the origin.
    if(!releaseCacheName.test(name)||!await caches.match(manifestUrl,{cacheName:name}))return;
    const legacy=await caches.open(name);
    const hasOtherManifest=(await legacy.keys()).some(request=>
      request.url!==manifestUrl&&new URL(request.url).pathname.endsWith('/integrity.json'));
    if(!hasOtherManifest)await caches.delete(name);
  }));
}

function readInstalledFiles(){
  if(!inventoryRead)inventoryRead=caches.match(manifestUrl,{cacheName}).then(async response=>{
    if(response)installedFiles=releaseFiles(await response.json());
    return installedFiles;
  }).catch(()=>null).finally(()=>{inventoryRead=null;});
  return inventoryRead;
}

async function refillCache(request,response,file){
  if(await caches.match(request,{cacheName})||!await caches.match(manifestUrl,{cacheName}))return;
  await verifyAsset(response,file);
  const cache=await caches.open(cacheName);
  await cache.put(request,response);
}

self.addEventListener('install',event=>event.waitUntil(releasePin().then(cacheRelease).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(activateRelease()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname)||
    url.href!==url.origin+url.pathname)return;
  const path=url.pathname.slice(scope.pathname.length)||'index.html';
  const isManifest=url.href===manifestUrl;
  if(!isManifest&&(!assetPath.test(path)||installedFiles&&!installedFiles.has(path)))return;
  const network=fetch(request).catch(()=>null);
  // Only a successful game navigation may start a full, coalesced repair.
  // Do not delay the response or interfere with Retry on a failed launch.
  if(request.mode==='navigate'&&path==='index.html'){
    event.waitUntil(network.then(response=>{
      if(response?.status===200&&!response.redirected)return repairInventory();
    }).catch(()=>{}));
  }
  // A restarted worker reloads the installed inventory, never the offered one.
  const files=installedFiles?Promise.resolve(installedFiles):isManifest?null:readInstalledFiles();
  event.waitUntil(network.then(response=>{
    if(!response?.ok||isManifest||response.redirected)return;
    const copy=response.clone();
    return files.then(inventory=>{
      const file=inventory?.get(path);
      if(file)return refillCache(request,copy,file);
    }).finally(()=>{
      if(!copy.bodyUsed)return copy.body?.cancel();
    });
  }).catch(()=>{}));
  event.respondWith(network.then(async response=>{
    if(response&&!(response.status>=500&&response.status<=599))return response;
    const allowed=isManifest||(await files)?.has(path);
    const cached=allowed?await caches.match(request,{cacheName}).catch(()=>null):null;
    return cached||response||Response.error();
  }));
});
