// Music provider adapters ported from the supplied Studio 4.3.
function cloudAdapters(storage, DownloadManager) {
 const diagnostics = async () => {};
  const CONFIG = Object.freeze({
    comet: { name: 'CometAPI Suno', base: 'https://api.cometapi.com', models: ['chirp-hawk','chirp-crow','chirp-bluejay','chirp-auk','chirp-v4'] },
    aimusic: { name: 'AI Music API', base: 'https://api.aimusicapi.ai/api/v1', models: ['chirp-v6','chirp-v6-mini','chirp-v6-wild'] },
    musicgpt: { name: 'MusicGPT', base: 'https://api.musicgpt.com/api/public', models: ['v6','v6-pro','v7','v7-pro'] },
    sunor: { name: 'Sunor', base: 'https://sunor.cc/api/v1', models: ['v6'] },
    crun: { name: 'Crun', base: 'https://api.crun.ai/api/v1/client', models: ['v6','v6_mini','v6_wild'] }
  });
  function config(provider) {
    const c = CONFIG[provider];
    if (!c) throw Error('ผู้ให้บริการนี้ไม่รองรับ API เพลง');
    return c;
  }
  function mediaUrl(value) {
    if (typeof value !== 'string' || !value) return '';
    try { const u = new URL(value); return u.protocol === 'https:' ? value : ''; } catch { return ''; }
  }
  async function request(provider, key, path, body) {
    const c = config(provider);
    if (!key?.trim()) throw Error(`ใส่ ${c.name} API Key ก่อน`);
    const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
    headers[['musicgpt','aimusic','comet'].includes(provider) ? 'Authorization' : 'x-api-key'] = ['aimusic','comet'].includes(provider) ? 'Bearer ' + key.trim() : key.trim();
    await diagnostics('info',provider,body?'ส่งคำขอ API':'ตรวจสถานะ API',{endpoint:c.base+path,method:body?'POST':'GET'});
    let response;
    try {
      response = await fetch(c.base + path, { method: body ? 'POST' : 'GET', headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
        credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(25000) });
    } catch {
      throw Error(`${c.name}: ติดต่อ API ไม่สำเร็จ${body ? ' — หากส่งคำขอแล้ว ห้ามกดสร้างซ้ำจนกว่าจะเช็กประวัติในเว็บค่าย' : ' — ลองดึง Task เดิมอีกครั้ง'}`);
    }
    let data;
    try { data = JSON.parse(await response.text()); }
    catch { throw Error(`${c.name}: HTTP ${response.status} ตอบกลับไม่ใช่ JSON`); }
    // Sunor returns HTTP 202 AND code 202 for successful submission.
    await diagnostics('info',provider,'API ตอบกลับ',{endpoint:c.base+path,httpStatus:response.status,response:data});
    const code = data.code == null || (provider === 'comet' && data.code === 'success') ? null : Number(data.code);
    if (!response.ok || data.success === false || (code !== null && ![0,200,201,202].includes(code))) {
      const reason = data.message || data.msg || data.error?.message || data.error || 'API ปฏิเสธคำขอ';
      throw Error(`${c.name}: HTTP ${response.status} ${String(reason).slice(0,400)}`);
    }
    return { ...data, _httpStatus: response.status };
  }
  function build(input) {
    const c = config(input.provider);
    if (!c.models.includes(input.model)) throw Error(`โมเดลไม่รองรับโดย ${c.name}`);
    if (!['mp3','wav'].includes(input.format)) throw Error('เลือกรูปแบบ MP3 หรือ WAV');
    if (!['musicgpt','aimusic','comet'].includes(input.provider) && input.format === 'wav') throw Error(`${c.name} ยังไม่มี WAV endpoint ที่ยืนยันได้ในรุ่นนี้ — เลือก MP3`);
    if (!input.title?.trim()) throw Error('ใส่ชื่อเพลงก่อน');
    if (!input.style?.trim()) throw Error('ใส่ Style ก่อน');
    if (!input.instrumental && !input.prompt?.trim()) throw Error('ใส่เนื้อเพลงก่อน');
    if (input.style.length > 1000) throw Error('Style ต้องไม่เกิน 1000 ตัวอักษร');
    if (input.provider === 'comet') {
      const body = {generation_type:'TEXT',metadata:{create_mode:'custom'},mv:input.model,
        title:input.title,tags:input.style,prompt:input.instrumental?'':input.prompt,
        make_instrumental:Boolean(input.instrumental)};
      if(input.negativeTags) body.negative_tags=input.negativeTags;
      return {path:'/suno/submit/music',body};
    }
    if (input.provider === 'aimusic') {
      if (input.title.length > 80) throw Error('AI Music API: ชื่อเพลงไม่เกิน 80 ตัวอักษร');
      if (!input.instrumental && input.prompt.length > 5000) throw Error('AI Music API: เนื้อเพลงไม่เกิน 5000 ตัวอักษร');
      const body = { task_type: 'create_music', custom_mode: true, mv: input.model,
        title: input.title, tags: input.style, make_instrumental: Boolean(input.instrumental), use_suno_cdn: false };
      if (!input.instrumental) body.prompt = input.prompt;
      if (input.negativeTags) body.negative_tags = input.negativeTags;
      if (input.vocalGender) body.vocal_gender = input.vocalGender;
      if (Number.isFinite(input.duration)) body.duration = Math.max(10,Math.min(360,Math.round(input.duration)));
      for (const [from,to] of [['styleWeight','style_weight'],['weirdnessConstraint','weirdness_constraint']]) {
        if (Number.isFinite(input[from])) body[to] = Math.max(0,Math.min(1,input[from]));
      }
      return { path: '/sonic/create', body };
    }
    if (input.provider === 'musicgpt') {
      const body = { model: input.model, title: input.title, music_style: input.style,
        lyrics: input.instrumental ? '' : input.prompt, make_instrumental: Boolean(input.instrumental),
        generate_album_cover: false };
      if (input.vocalGender) body.gender = input.vocalGender === 'm' ? 'male' : 'female';
      if (input.voiceId) body.voice_id = input.voiceId;
      return { path: '/v2/MusicAI', body };
    }
    if (input.provider === 'sunor') {
      const params = { model_version: 'v6', title: input.title, tags: input.style,
        make_instrumental: Boolean(input.instrumental) };
      if (!input.instrumental) params.prompt = input.prompt;
      if (input.negativeTags) params.negative_tags = input.negativeTags;
      return { path: '/task', body: { model: 'suno', task_type: 'music', audio_format: 'mp3', input: params } };
    }
    if (input.title.length > 100) throw Error('Crun: ชื่อเพลงไม่เกิน 100 ตัวอักษร');
    if (!input.instrumental && input.prompt.length > 5000) throw Error('Crun: เนื้อเพลงไม่เกิน 5000 ตัวอักษร');
    const params = { mode: 'custom', model: input.model, instrumental: Boolean(input.instrumental), title: input.title, tags: input.style };
    if (!input.instrumental) params.lyrics = input.prompt;
    if (input.voiceId) params.persona_id = input.voiceId;
    if (input.vocalGender) params.vocal_gender = input.vocalGender;
    if (input.negativeTags) params.negative_tags = input.negativeTags.slice(0,200);
    for (const [from,to] of [['styleWeight','style_weight'],['weirdnessConstraint','weirdness_constraint']]) {
      if (typeof input[from] === 'number') params[to] = Math.max(0,Math.min(1,input[from]));
    }
    if (Number.isFinite(input.duration)) params.duration = Math.max(1,Math.min(360,Math.round(input.duration)));
    if (Number.isFinite(input.variety)) params.variety = Math.max(0,Math.min(4,Math.round(input.variety)));
    return { path: '/job/CreateTask', body: { model: 'suno/music-generate', input: params } };
  }
  async function saveJob(job) {
    await storage.set({ ['music_latest_' + job.provider]: job });
  }
  async function submit(input) {
    const spec = build(input);
    const result = await request(input.provider,input.apiKey,spec.path,spec.body);
    const taskId = (input.provider === 'comet' && typeof result.data === 'string' ? result.data : '') || result.task_id || result.data?.task_id || result.data?.taskId;
    if (!taskId) throw Error(`${config(input.provider).name}: ไม่ได้รับ Task ID — เช็กประวัติค่ายก่อนกดสร้างซ้ำ`);
    const job = { provider: input.provider, taskId, title: input.title, format: input.format,lyrics:input.instrumental?'':(input.lyrics||input.prompt||''),style:input.style||'',instrumental:!!input.instrumental,
      clientWorkflowId:input.clientWorkflowId||'',channelName: input.channelName || '', createdAt: new Date().toISOString(), status: 'pending' };
    await saveJob(job);
    return job;
  }
  function normalize(provider,data) {
    let status, reason, tracks;
    if (provider === 'comet') {
      const d=data.data||{}; status=d.status; reason=d.fail_reason;
      tracks=(Array.isArray(d.data)?d.data:[]).map(t=>({id:t.clip_id||t.id||'',title:t.title||'',url:mediaUrl(t.audio_url),duration:t.duration})).filter(t=>t.url);
    } else if (provider === 'aimusic') {
      const clips = Array.isArray(data.data) ? data.data : [];
      const failed = clips.find(t=>['failed','failure','error'].includes(String(t.state).toLowerCase()));
      if (failed) throw Object.assign(Error('AI Music API: ' + (failed.error_message || failed.error || 'สร้างเพลงไม่สำเร็จ')), {terminal:true});
      const complete = clips.length > 0 && clips.every(t=>t.state === 'succeeded' && mediaUrl(t.audio_url));
      return { status: complete ? 'succeeded' : 'running', complete,
        tracks: complete ? clips.map(t=>({id:t.clip_id || '',title:t.title || '',url:mediaUrl(t.audio_url),duration:t.duration})) : [] };
    }
    if (provider === 'comet') { /* normalized above */
    } else if (provider === 'musicgpt') {
      const c = data.conversion || data.data?.conversion || {};
      status = c.status; reason = c.message;
      tracks = [1,2].map(i => ({ id: c['conversion_id_'+i] || '', title: c['title_'+i] || '',
        url: mediaUrl(c['conversion_path_'+i]), wavUrl: mediaUrl(c['conversion_path_wav_'+i]),
        duration: c['conversion_duration_'+i] })).filter(t => t.url || t.wavUrl);
    } else if (provider === 'sunor') {
      const d = data.data || {}; status = d.status; reason = d.error || d.output?.fail_reason;
      const items = d.output?.result;
      tracks = (Array.isArray(items) ? items : []).map(t => ({ id: t.id || '', title: t.title || '',
        url: mediaUrl(t.audio_url), duration: t.metadata?.duration })).filter(t => t.url);
    } else {
      const d = data.data || data;
      const result = d.result || d.output || d.data?.result || d;
      status = d.status || d.state || result.status || result.state;
      reason = d.message || d.error || result.message || result.error;
      const items = result.suno_data || result.tracks || result.audios || result.media_urls || result.audio_urls;
      const candidates = Array.isArray(items) ? items : items ? [items] : [];
      tracks = candidates.map((item,index) => {
        if (typeof item === 'string') return { id: '', title: '', url: mediaUrl(item), index };
        const url = mediaUrl(item?.suno_audio_url || item?.audio_url || item?.audioUrl || item?.download_url || item?.downloadUrl || item?.url || item?.file_url || item?.fileUrl);
        return { id: item?.suno_id || item?.audio_id || item?.clip_id || item?.id || '', title: item?.title || item?.name || '',
          url, duration: item?.duration ?? item?.metadata?.duration, index };
      }).filter(t => t.url);
    }
    status = String(status || 'pending').toLowerCase();
    if (['failure','failed','error','timeout','cancelled','canceled'].includes(status)) {
      throw Object.assign(Error(`${config(provider).name}: ${reason || status}`), {terminal:true});
    }
    const complete = ['success','completed','complete','succeeded'].includes(status);
    if (complete && !tracks.length) throw Error(`${config(provider).name}: งานเสร็จแต่ไม่พบ URL เสียง — ดึง Task เดิมอีกครั้ง ไม่ต้องสร้างใหม่`);
    return { status, complete, tracks: complete ? tracks : [] };
  }
  async function status(input) {
    config(input.provider);
    if (!input.taskId?.trim()) throw Error('ใส่ Task ID ก่อน');
    const id = encodeURIComponent(input.taskId.trim());
    const path = input.provider === 'comet' ? `/suno/fetch/${id}` : input.provider === 'musicgpt' ? `/v1/byId?conversionType=MUSIC_AI&task_id=${id}` :
      input.provider === 'sunor' ? `/task/${id}` : input.provider === 'aimusic' ? `/sonic/task/${id}` : `/job/TaskInfo?task_id=${id}`;
    const result = normalize(input.provider,await request(input.provider,input.apiKey,path));
    const key = 'music_latest_' + input.provider;
    const stored = (await storage.get(key))[key];
    if (stored?.taskId === input.taskId) await saveJob({ ...stored, status: result.status });
    return { ...result, taskId: input.taskId, provider: input.provider };
  }
  async function credit(input) {
    if(input.provider==='comet') return {credits:null,message:'ดูยอดเครดิต CometAPI ที่ cometapi.com/console — การสร้างเพลงมีค่าใช้จ่ายตามค่าย'};
    if (input.provider === 'musicgpt') return { credits: null, message: 'MusicGPT ยังไม่มี public balance endpoint ในเอกสารที่ตรวจ — ดูยอดที่ musicgpt.com/api' };
    const path = input.provider === 'aimusic' ? '/get-credits' : '/account/balance';
    const result = await request(input.provider,input.apiKey,path);
    const credits = input.provider === 'sunor' ? result.data?.available : input.provider === 'aimusic' ? result.credits : result.data?.balance;
    if (credits == null) throw Error('API ไม่ส่งยอดเครดิตกลับมา');
    return { credits, message: input.provider === 'sunor' ? `ใช้ได้ ${credits} • จองไว้ ${result.data?.frozen ?? 'ไม่ทราบ'} เครดิต` : `${credits} credits` };
  }
  // Check actual MIME type when available, especially Sunor's documented source-format fallback.
  async function extension(url) {
    try {
      const r = await fetch(url,{ method: 'HEAD', credentials: 'omit', signal: AbortSignal.timeout(10000) });
      const type = (r.headers.get('Content-Type') || '').split(';')[0].toLowerCase();
      if (['audio/wav','audio/x-wav','audio/wave','audio/vnd.wave'].includes(type)) return 'wav';
      if (['audio/mp4','video/mp4','audio/x-m4a'].includes(type)) return 'm4a';
      if (type === 'audio/ogg' || type === 'application/ogg') return 'ogg';
      if (type === 'audio/mpeg' || type === 'audio/mp3') return 'mp3';
    } catch { /* CDN may not allow HEAD. Use only the URL's own extension. */ }
    return new URL(url).pathname.match(/\.(mp3|wav|m4a|ogg|opus|mp4|flac)$/i)?.[1]?.toLowerCase() || 'audio';
  }
  async function downloadResult(input) {
    const result = await status(input);
    if (!result.complete) return { ...result, message: 'งานยังไม่เสร็จ', tracks: [] };
    // AI Music API's conversion endpoint costs 2 credits/clip. Reuse successful
    // conversions across preparation polls so a ready clip is never billed twice.
    if (input.provider === 'aimusic') {
      const cacheKey = 'music_files_aimusic_' + input.taskId + '_' + input.format;
      const cache = (await storage.get(cacheKey))[cacheKey] || {};
      let pending = false;
      for (const track of result.tracks) {
        if (!track.id) throw Error('AI Music API: ไม่พบ clip_id สำหรับดาวน์โหลด');
        if (!cache[track.id]) {
          const prepared = await request('aimusic',input.apiKey,'/sonic/download',{clip_id:track.id,formats:[input.format]});
          if (prepared._httpStatus === 202) { pending = true; continue; }
          const file = prepared.data?.files?.find(f=>f.format === input.format && mediaUrl(f.file_url));
          if (!file) throw Error('AI Music API: ค่ายไม่ส่งไฟล์รูปแบบที่ขอ');
          cache[track.id] = file.file_url;
          await storage.set({[cacheKey]:cache});
        }
        track.url = cache[track.id];
        if (input.format === 'wav') track.wavUrl = cache[track.id];
      }
      if (pending) return { ...result, complete:false, preparing:true, tracks:[], message:'ค่ายกำลังเตรียมไฟล์เสียง' };
    }
    if(input.provider==='comet' && input.format==='wav') {
      const cacheKey='music_files_comet_'+input.taskId+'_wav';
      const cache=(await storage.get(cacheKey))[cacheKey]||{};
      let pending=false;
      for(const t of result.tracks) {
        if(!t.id) throw Error('CometAPI: ไม่พบ clip_id สำหรับ WAV');
        if(!cache[t.id]) {
          const r=await request('comet',input.apiKey,'/suno/act/wav/'+encodeURIComponent(t.id));
          const url=mediaUrl(r.wav_file_url);
          if(!url){pending=true;continue;}
          cache[t.id]=url; await storage.set({[cacheKey]:cache});
        }
        t.wavUrl=cache[t.id];
      }
      if(pending) return {...result,complete:false,preparing:true,tracks:[],message:'CometAPI กำลังเตรียม WAV — ดึงงานเดิมต่อได้ ไม่ต้องสร้างใหม่'};
    }
    const saved = [], notes = [];
    for (let i=0;i<result.tracks.length;i++) {
      const t = result.tracks[i], wantedWav = input.format === 'wav';
      const url = wantedWav && t.wavUrl ? t.wavUrl : (t.url || t.wavUrl);
      const ext = await extension(url);
      if(input.provider==='comet' && wantedWav && ext!=='wav') throw Error('CometAPI: ไฟล์ที่ส่งมายังยืนยันว่าเป็น WAV ไม่ได้ — ไม่ดาวน์โหลดเป็น MP3 แทน');
      if (wantedWav && ext !== 'wav') notes.push(`แทร็ก ${i+1}: ค่ายไม่มี WAV ส่งไฟล์ ${ext} ตามจริง`);
      const title = input.title || t.title || 'GHOSTING_TRACK';
      const safe = x => String(x).replace(/[^\p{L}\p{N}\p{M}._-]+/gu,'_').slice(0,80);
      const filename = `${safe(title)}_${i+1}_${input.provider.toUpperCase()}.${ext}`;
      const downloadKey=input.provider+':'+input.taskId+':'+(t.id||i)+':'+input.format;
      const file=await DownloadManager.start({key:downloadKey,url,filename,provider:input.provider,taskId:input.taskId,title:input.title||t.title,trackIndex:i});
      saved.push({ ...t, title, url, previewUrl:t.url||t.wavUrl,filename,downloadKey,downloadId:file.downloadId,downloadState:file.state,downloaded:file.state==='complete',error:file.error||'' });
    }
    const pending=saved.some(x=>['starting','in_progress'].includes(x.downloadState)),allDownloaded=saved.every(x=>x.downloaded);
    return { ...result, complete:!pending,preparing:pending,allDownloaded,tracks:saved,message:(pending?'กำลังดาวน์โหลดไฟล์':allDownloaded?'ดาวน์โหลดสำเร็จ '+saved.length+' ไฟล์':'ไฟล์พร้อม แต่ดาวน์โหลดไม่ครบ ดู Log')+(notes.length?'\n'+notes.join('\n'):'') };
  }

const KieJobs=(()=>{
 const idOf=d=>d?.data?.taskId||d?.data?.task_id||d?.taskId||d?.task_id;
 const needId=x=>{if(typeof x!=='string'||!x.trim()||['undefined','null'].includes(x.trim()))throw Error('Task ID ว่าง กรุณาใส่ Task ID จาก Logs ของ KIE');return x.trim();};
 const url=x=>{try{const u=new URL(x);return u.protocol==='https:'?u.href:'';}catch{return '';}};
 const clean=x=>String(x||'GHOSTING').replace(/[\\/:*?"<>|\r\n]/g,'_').slice(0,90);
 let mutations=Promise.resolve();const lock=f=>{const p=mutations.then(f);mutations=p.catch(()=>{});return p;};
 async function jobUpdate(taskId,patch){return lock(async()=>{const key='kie_job_'+taskId,old=(await storage.get(key))[key]||{provider:'kie',taskId,createdAt:Date.now()};const job={...old,...patch,updatedAt:Date.now()};await storage.set({[key]:job});const data=await storage.get('kie_job_history'),ids=data.kie_job_history||[];await storage.set({kie_job_history:[taskId,...ids.filter(x=>x!==taskId)].slice(0,100)});return job;});}
 async function stored(taskId){return (await storage.get('kie_job_'+taskId))['kie_job_'+taskId]||null;}
 async function request(key,path,body){if(!key?.trim())throw Error('ใส่ KIE API Key ก่อน');const endpoint='https://api.kie.ai'+path;await diagnostics('info','kie',body?'ส่งคำขอ KIE':'ตรวจสถานะ KIE',{endpoint,method:body?'POST':'GET',request:body?{model:body.model,taskId:body.input?.task_id,audioId:body.input?.audio_id}:undefined});let r,data;
  try{r=await fetch(endpoint,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key.trim(),Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(25000)});const text=await r.text();try{data=JSON.parse(text);}catch{throw Error('KIE ตอบกลับไม่ใช่ JSON (HTTP '+r.status+')');}}
  catch(e){await diagnostics('error','kie','ติดต่อ KIE ไม่สำเร็จ',{endpoint,error:e.message});const err=Error(e.message+(body?' — คำขออาจถึง KIE แล้ว ตรวจ Logs ก่อนส่งซ้ำ':''));err.ambiguous=Boolean(body);throw err;}
  await diagnostics(!r.ok||Number(data.code)!==200?'error':'info','kie','KIE ตอบกลับ',{endpoint,httpStatus:r.status,code:data.code,response:data});
  if(!r.ok||Number(data.code)!==200){const e=Error('KIE: '+(data.msg||data.message||'HTTP '+r.status));e.code=Number(data.code)||r.status;e.ambiguous=Boolean(body&&(r.status>=500||e.code>=500));throw e;}return data;
 }
 function parsed(d){let result=d.resultJson??d.result_json??{};if(typeof result==='string'){if(!result.trim())return {};try{result=JSON.parse(result);}catch{throw Error('KIE ส่ง resultJson ที่อ่านไม่ได้ เปิด Log เพื่อดูรายละเอียด');}}return result||{};}
 function tracksOf(d){const p=d.response?.data||d.response?.sunoData?{}:parsed(d);let list=(Array.isArray(p)?p:null)||d.response?.sunoData||d.response?.data||d.sunoData||p.response?.sunoData||p.response?.data||p.sunoData||p.data||p.resultObject?.sunoData||p.resultObject?.data||p.resultUrls||[];if(!Array.isArray(list)){list=list?.sunoData||list?.data||list?.tracks||[];}return (Array.isArray(list)?list:[]).map(t=>typeof t==='string'?{id:'',url:url(t),title:''}:{id:t.id||t.audio_id||t.audioId||t.clip_id||'',url:url(t.audio_url||t.audioUrl||t.sunoAudioUrl||t.sourceAudioUrl),wavUrl:url(t.audio_wav_url||t.audioWavUrl||t.wav_url),title:t.title||'',imageUrl:url(t.image_url||t.imageUrl),duration:t.duration}).filter(t=>t.url||t.wavUrl);}
 function wavOf(d){const p=parsed(d);return url(d.response?.audioWavUrl||d.response?.audio_wav_url||d.audioWavUrl||d.audio_wav_url||d.response?.data?.audioWavUrl||d.response?.data?.audio_wav_url||p.data?.audioWavUrl||p.data?.audio_wav_url||p.audio_wav_url||p.audioWavUrl||p.wav_url||p.resultUrls?.[0]||p.resultObject?.audio_wav_url);}
 async function record(key,taskId){needId(taskId);try{return (await request(key,'/api/v1/jobs/recordInfo?taskId='+encodeURIComponent(taskId))).data;}catch(e){if(![400,404,422].includes(e.code))throw e;await diagnostics('warn','kie','กำลังตรวจงานเก่าด้วย endpoint รุ่นเดิม',{taskId});return (await request(key,'/api/v1/generate/record-info?taskId='+encodeURIComponent(taskId))).data;}}
 function failure(d){const s=String(d.state||d.status||'').toLowerCase();if(['fail','failed','create_task_failed','generate_audio_failed','sensitive_word_error','callback_exception'].includes(s))throw Object.assign(Error('KIE: '+(d.failMsg||d.errorMessage||d.failCode||s)),{terminal:true});return s;}
 async function status(input){const taskId=needId(input.taskId),d=await record(input.apiKey,taskId),s=failure(d),tracks=['success','succeeded','complete','completed'].includes(s)?tracksOf(d):[],complete=['success','succeeded','complete','completed'].includes(s);await jobUpdate(taskId,{status:s||'running',...(tracks.length?{tracks}:{}),title:input.title||undefined,format:input.format||'mp3'});if(complete&&!tracks.length&&wavOf(d))return {provider:'kie',taskId,status:s,complete:true,kind:'wav',tracks:[{id:taskId,title:input.title||'KIE WAV',url:wavOf(d),wavUrl:wavOf(d)}]};if(complete&&!tracks.length)throw Error('KIE สร้างสำเร็จ แต่ไม่พบ URL เสียง เปิด Log แล้วคัดลอกส่งตรวจได้ ไม่ต้องสร้างเพลงใหม่');return {provider:'kie',taskId,status:s,complete,tracks:complete?tracks:[]};}
 async function submit(input){const spec=await buildMusicBody(input);const result=await request(input.apiKey,'/api/v1/jobs/createTask',spec);const taskId=idOf(result);if(!taskId)throw Error('KIE รับงานแล้วแต่ไม่ส่ง Task ID ตรวจ Logs ก่อนสร้างซ้ำ');const job=await jobUpdate(taskId,{title:input.title,lyrics:input.instrumental?'':(input.lyrics||input.prompt||''),style:input.style||'',channelName:input.channelName||input.channel||'',instrumental:!!input.instrumental,clientWorkflowId:input.clientWorkflowId||'',format:input.format,kind:'music',status:'pending'});await storage.set({music_latest_kie:job});await diagnostics('info','kie','บันทึก Task ID แล้ว กลับมาดึงงานเดิมได้',{taskId});return job;}
 async function buildMusicBody(input){if(!input.title?.trim())throw Error('ใส่ชื่อเพลงก่อน');if((input.style||'').length>1000)throw Error('Style เกิน 1000 ตัวอักษร');if((input.prompt||input.lyrics||'').length>5000)throw Error('เนื้อเพลงเกิน 5000 ตัวอักษร');if(!input.instrumental&&!input.prompt?.trim()&&!input.lyrics?.trim())throw Error('ใส่เนื้อเพลงก่อน');const p={custom_mode:true,instrumental:!!input.instrumental,model:input.model||'V6',title:input.title.trim().slice(0,80),style:input.style||''};if(input.prompt||input.lyrics)p.lyrics=input.lyrics||input.prompt;for(const [a,b]of [['negativeTags','negative_tags'],['voiceId','persona_id'],['vocalGender','vocal_gender'],['styleWeight','style_weight'],['weirdnessConstraint','weirdness_constraint'],['audioWeight','audio_weight'],['variety','variety'],['duration','duration']])if(input[a]!==undefined&&input[a]!=='')p[b]=input[a];const body={model:'ai-music-api/generate',input:p};if(input.callbackUrl&&!input.callbackUrl.includes('example.com'))body.callBackUrl=input.callbackUrl;return body;}
 async function ensureWav(input,track){const taskId=needId(input.taskId);if(!track.id)throw Error('KIE ไม่ส่ง Audio ID จึงยังแปลง WAV ไม่ได้ ใช้ MP3 หรือเปิด Log');
  // Serialize before storing the sentinel: repeated polls/tabs cannot charge conversion twice.
  return lock(async()=>{const key='kie_wav_'+taskId+'_'+track.id,cached=(await storage.get(key))[key];if(cached?.taskId)return cached;if(cached?.state==='submitting'||cached?.state==='uncertain')throw Error('คำขอ WAV ก่อนหน้ายังยืนยันไม่ได้ ตรวจ Logs ของ KIE แล้วใส่ WAV Task ID เอง เพื่อกันหักเครดิตซ้ำ');await storage.set({[key]:{state:'submitting',at:Date.now()}});try{const body={model:'ai-music-api/convert-to-wav-format',input:{task_id:taskId,audio_id:track.id}};if(input.callbackUrl&&!input.callbackUrl.includes('example.com'))body.callBackUrl=input.callbackUrl;const res=await request(input.apiKey,'/api/v1/jobs/createTask',body),id=idOf(res);if(!id)throw Object.assign(Error('ไม่พบ WAV Task ID หลังส่งงาน ตรวจ Logs ก่อนส่งซ้ำ'),{ambiguous:true});const saved={taskId:id,state:'pending',sourceTaskId:taskId,audioId:track.id};await storage.set({[key]:saved});return saved;}catch(e){if(e.ambiguous)await storage.set({[key]:{state:'uncertain',at:Date.now()}});else await storage.remove(key);throw e;}});
 }
 async function wavStatus(input,id){needId(id);let d;try{d=(await request(input.apiKey,'/api/v1/jobs/recordInfo?taskId='+encodeURIComponent(id))).data;}catch(e){if(![400,404,422].includes(e.code))throw e;d=(await request(input.apiKey,'/api/v1/wav/record-info?taskId='+encodeURIComponent(id))).data;}const s=failure(d),url=wavOf(d),flag=String(d.successFlag??'');return {taskId:id,complete:!!url&&(['success','succeeded','complete','completed'].includes(s)||flag==='1'||!s),url};}

 async function downloadResult(input){const result=await status(input);if(!result.complete)return result;const output=[];let pending=false;for(let i=0;i<result.tracks.length;i++){const track=result.tracks[i];let target=track.url||track.wavUrl,wavTaskId;
  if(input.format==='wav'&&!track.wavUrl){const conv=await ensureWav(input,track);wavTaskId=conv.taskId;const state=await wavStatus(input,conv.taskId);if(!state.complete){pending=true;continue;}target=state.url;}else if(input.format==='wav')target=track.wavUrl;
  const filename=clean(input.title||track.title||'KIE')+'_'+(i+1)+(input.format==='wav'?'.wav':/\.wav(?:$|\?)/i.test(target)?'.wav':'.mp3');const key='kie:'+input.taskId+':'+(track.id||i)+':'+input.format;
  const file=await DownloadManager.start({key,url:target,filename,provider:'kie',taskId:input.taskId,title:input.title||track.title,trackIndex:i});if(['starting','in_progress'].includes(file.state))pending=true;output.push({...track,url:target,filename,downloadKey:key,downloadId:file.downloadId,downloadState:file.state,downloaded:file.state==='complete',error:file.error||'',wavTaskId});}
  await jobUpdate(input.taskId,{files:output,status:pending?'preparing':'ready'});const failed=output.filter(x=>!x.downloaded&&!['starting','in_progress'].includes(x.downloadState));return {...result,complete:!pending,preparing:pending,tracks:output,allDownloaded:!pending&&!failed.length&&output.length===result.tracks.length,message:pending?'กำลังเตรียม WAV / ดาวน์โหลดไฟล์':failed.length?'เพลงพร้อม แต่ดาวน์โหลดไม่ครบ กดลองโหลดไฟล์เดิมใน Log':'ดาวน์โหลดสำเร็จ '+output.length+' ไฟล์'};
 }
 async function convert(input){if(input.fetchOnly){const state=await wavStatus(input,needId(input.wavTaskId));return state;}needId(input.taskId);if(!input.audioId?.trim())throw Error('กรุณาใส่ Audio ID ก่อนแปลง WAV');const j=await ensureWav(input,{id:input.audioId.trim()});return {taskId:j.taskId,complete:false};}
 return {submit,status,downloadResult,request,tracksOf,wavOf,convert,wavStatus,stored,jobUpdate};
})();

return {kie:KieJobs,others:{submit,status,downloadResult}};
}

function mapProgress(rawStatus, tracks) {
  const s = String(rawStatus || '').toUpperCase();
  if (['SUCCESS', 'SUCCEEDED', 'COMPLETE', 'COMPLETED'].includes(s)) {
    return { percent: 100, label: 'สร้างเพลงเสร็จสมบูรณ์!', complete: true, failed: false };
  }
  if (['FAILED', 'FAIL', 'ERROR', 'CREATE_TASK_FAILED', 'GENERATE_AUDIO_FAILED', 'SENSITIVE_WORD_ERROR', 'CALLBACK_EXCEPTION'].includes(s)) {
    return { percent: 100, label: `สร้างเพลงไม่สำเร็จ (${s})`, complete: false, failed: true };
  }
  if (s === 'FIRST_SUCCESS') {
    return { percent: 78, label: 'ได้เพลงแทร็กแรกแล้ว กำลังเรนเดอร์แทร็กที่ 2...', complete: false, failed: false };
  }
  if (s === 'TEXT_SUCCESS') {
    return { percent: 55, label: 'วางโครงสร้างเนื้อเพลงและทำนองแล้ว กำลังสร้างไฟล์เสียง...', complete: false, failed: false };
  }
  if (['GENERATING', 'PROCESSING', 'RUNNING', 'IN_PROGRESS'].includes(s)) {
    return { percent: 60, label: 'กำลังสร้างดนตรีและเสียงร้อง...', complete: false, failed: false };
  }
  if (['PENDING', 'QUEUED', 'WAITING', 'SUBMITTED'].includes(s)) {
    return { percent: 30, label: 'อยู่ในคิวรอสร้างเพลง...', complete: false, failed: false };
  }

  return { percent: 35, label: s ? `กำลังประมวลผล (${s})...` : 'กำลังตรวจสอบสถานะงาน...', complete: false, failed: false };
}

// Vercel Serverless Function: Proxy สำหรับเรียก API ค่ายเพลง (แก้ปัญหา CORS และปลอดภัยกว่ายิงจากหน้าเว็บตรงๆ)

const PROVIDERS = {
  kie: {
    name: 'KIE.AI',
    base: 'https://api.kie.ai',
    creditPath: '/api/v1/chat/credit',
    createPath: '/api/v1/generate',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` })
  },
  comet: {
    name: 'CometAPI',
    base: 'https://api.cometapi.com',
    createPath: '/suno/submit/music',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` })
  },
  aimusic: {
    name: 'AI Music API',
    base: 'https://api.aimusicapi.ai/api/v1',
    createPath: '/sonic/create',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` })
  },
  musicgpt: {
    name: 'MusicGPT',
    base: 'https://api.musicgpt.com/api/public',
    createPath: '/v1/MusicAI',
    authHeader: (key) => ({ Authorization: key })
  },
  sunor: {
    name: 'Sunor.cc',
    base: 'https://sunor.cc/api/v1',
    createPath: '/generate',
    authHeader: (key) => ({ 'x-api-key': key })
  },
  crun: {
    name: 'Crun.ai',
    base: 'https://api.crun.ai/api/v1/client',
    createPath: '/generate',
    authHeader: (key) => ({ 'x-api-key': key })
  }
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const { action, provider, apiKey, payload } = req.body || {};
    const cfg = PROVIDERS[provider];
    if (!cfg) return res.status(400).json({ ok: false, error: 'ไม่รองรับค่ายเพลงนี้' });
    if (!apiKey || !apiKey.trim()) return res.status(400).json({ ok: false, error: `กรุณาใส่ API Key ของ ${cfg.name} ก่อน` });

    const headers = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...cfg.authHeader(apiKey.trim())
    };

    if (action === 'credit') {
      if (!cfg.creditPath) {
        return res.status(200).json({ ok: true, data: { message: `${cfg.name} ไม่มี API เช็กเครดิตอัตโนมัติ (เช็กได้ที่หน้าเว็บค่าย)` } });
      }
      const r = await fetch(cfg.base + cfg.creditPath, { method: 'GET', headers });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(r.status).json({ ok: false, error: data.msg || data.message || `HTTP ${r.status}`, data });
      if (Number(data.code) !== 200) return res.status(502).json({ok:false, error:data.msg || 'KIE.AI ไม่ยืนยันยอด'});
      const raw = data.data;
      const balance = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
      if (!Number.isFinite(balance)) return res.status(502).json({ok:false, error:'ค่ายไม่ได้ส่งยอดเครดิต'});
      return res.status(200).json({ok:true, balance});
    }

    const mem = new Map();
    const storage = {get:async k=>({[k]:mem.get(k)}),set:async v=>Object.entries(v).forEach(([k,x])=>mem.set(k,x)),remove:async k=>mem.delete(k)};
    const adapters=cloudAdapters(storage,{});
    const api=provider==='kie'?adapters.kie:adapters.others;
    const input={...payload,provider,apiKey,format:'mp3',callbackUrl:undefined};
    if (provider==='kie' && action==='wav') {
      const result=await api.convert(input);
      return res.status(200).json({ok:true,wavTaskId:result.taskId});
    }
    if (provider==='kie' && action==='wavStatus') {
      const result=await api.wavStatus(input,input.wavTaskId);
      return res.status(200).json({ok:true,complete:result.complete,wavUrl:result.url});
    }
    if (action==='create') {
      const job=await api.submit(input);
      return res.status(200).json({ok:true,taskId:job.taskId});
    }
    if (action==='status') {
      try {
        const result=await api.status(input);
        const tracks=result.tracks.map(t=>({id:t.id,title:t.title,audioUrl:t.url,wavUrl:t.wavUrl,duration:t.duration}));
        const progress=mapProgress(result.status,tracks);
        return res.status(200).json({...progress,ok:true,complete:result.complete,tracks,rawStatus:result.status});
      } catch(e) {
        if(e.terminal) return res.status(200).json({ok:true,failed:true,label:e.message,tracks:[]});
        throw e;
      }
    }
    return res.status(400).json({ ok: false, error: 'action ไม่ถูกต้อง' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Server error' });
  }
}
