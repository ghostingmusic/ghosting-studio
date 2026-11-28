import { FIREBASE_CONFIG, isFirebaseConfigured } from './firebase-config.js';

const $ = (id) => document.getElementById(id);
const REALISTIC_CHANNELS = new Set(['WATER MUSIC 1987', 'AOMSO MUSIC']);
const STYLE_MAP = {
  'Pixar-inspired 3D': 'ภาพการ์ตูน 3 มิติแนว Pixar (Pixar-inspired 3D animated movie) สีสันสดใส แสงเงาสวยงาม ตัวละครมีอารมณ์ชัดเจน',
  'Sweet big-eyed 3D cartoon': 'ภาพการ์ตูน 3 มิติตาโตน่ารัก (Sweet big-eyed 3D cartoon) สีสันสดใส ละมุน น่ารัก',
  '3D animation': 'ภาพแอนิเมชัน 3 มิติคุณภาพสูง (High-quality 3D animation) รายละเอียดคมชัด แสงเงามีมิติ',
  'Photorealistic': 'ภาพถ่ายสมจริงระดับมืออาชีพ (Photorealistic photography, ultra-realistic lighting, real-world textures, natural skin and environment, strictly NO cartoon or 3D animation look)',
  'Cinematic': 'ภาพสไตล์ภาพยนตร์ฟอร์มยักษ์ (Cinematic live-action movie still, dramatic lighting, shallow depth of field, film color grading, widescreen cinema atmosphere, strictly NO cartoon look)',
  'Anime': 'ภาพวาดสไตล์อนิเมะญี่ปุ่น (Japanese Anime illustration, crisp line art, expressive anime characters, vibrant cel-shaded lighting)',
  'Retro comic': 'ภาพการ์ตูนคอมิกย้อนยุค (Retro pop-art comic book illustration, bold ink outlines, halftone dots, punchy vintage colors)',
  'Watercolor': 'ภาพวาดสีน้ำศิลปะ (Artistic watercolor painting, soft brush strokes, hand-painted paper texture, expressive color washes)',
  'Minimalist': 'ภาพสไตล์มินิมอลเรียบง่าย (Clean minimalist design, strong focal point, generous negative space, refined modern color palette)'
};

let bridgeReady = false;
let bridgeVersion = '';
let selectedCoverImage = null; // { dataUrl, name, mime, size }
let currentUser = null;
let fbAuth = null;
let fbDb = null;
let fbModules = null;
let state = { keys: {}, projects: [] };

// ---------------- Bridge Extension Detection ----------------
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const msg = event.data;
  if (msg?.type === 'GHOSTING_BRIDGE_READY') {
    bridgeReady = true;
    bridgeVersion = msg.version || '1.0.0';
    const badge = $('bridgeBadge');
    badge.textContent = `🟢 Bridge v${bridgeVersion} เชื่อมต่อแล้ว (ยิงรูป + Prompt ได้)`;
    badge.className = 'badge ok';
    $('btnDownloadBridgeTop')?.classList.add('hidden');
  }
  if (msg?.type === 'GHOSTING_PROGRESS' && msg.text) {
    $('coverStatus').textContent = '📡 ' + msg.text;
    return;
  }
  if (msg?.type === 'GHOSTING_BRIDGE_ACK') {
    if (msg.ok) {
      $('coverStatus').textContent = msg.target === 'flow'
        ? (msg.hasImage
          ? '✅ เปิด Google Flow และส่งรูปปก + Motion Prompt ให้แล้ว — รอ Bridge วางเสร็จแล้วพี่กดสร้างคลิปได้เลย!'
          : '✅ เปิด Google Flow และส่ง Motion Prompt ให้แล้ว — กดส่งได้เลย!')
        : '✅ เปิด ChatGPT และยัด Prompt ลงช่องพิมพ์แล้ว — พี่กดส่งได้เลย!';
    } else {
      $('coverStatus').textContent = `⚠️ ส่งผ่าน Bridge ไม่สำเร็จ: ${msg.error || 'ลองใหม่อีกครั้ง'}`;
    }
  }
});
window.postMessage({ type: 'GHOSTING_BRIDGE_PING' }, '*');

function sendViaBridge(target, promptText, options = {}) {
  if (!promptText.trim() && !options.image) {
    $('coverStatus').textContent = 'กรุณาสร้าง Prompt หรือเลือกรูปปกก่อนส่ง';
    return;
  }
  if (bridgeReady) {
    $('coverStatus').textContent = target === 'flow'
      ? (options.image ? 'กำลังเปิด Google Flow พร้อมอัปโหลดรูปปกและยัด Motion Prompt...' : 'กำลังเปิด Google Flow และยัด Motion Prompt...')
      : 'กำลังเปิด ChatGPT และยัด Prompt ลงช่องพิมพ์...';
    window.postMessage({
      type: 'GHOSTING_OPEN_AND_INJECT',
      target,
      prompt: promptText,
      projectUrl: options.projectUrl || '',
      image: options.image || null
    }, '*');
  } else {
    navigator.clipboard?.writeText(promptText).catch(() => {});
    const url = target === 'chatgpt'
      ? 'https://chatgpt.com/'
      : (options.projectUrl && /^https:\/\/labs\.google\//i.test(options.projectUrl) ? options.projectUrl : 'https://labs.google/fx/tools/flow');
    window.open(url, '_blank', 'noopener');
    $('coverStatus').textContent = target === 'flow'
      ? 'คัดลอก Motion Prompt แล้ว (ยังไม่ติดตั้ง Bridge) — อัปโหลดรูปและกดวางในแท็บ Flow ได้เลย'
      : 'คัดลอก Prompt ลงคลิปบอร์ดแล้ว (ยังไม่ติดตั้ง Bridge) — กดวางในแท็บ ChatGPT ได้เลย';
  }
}

// ---------------- Cover Image Upload Handling ----------------
function clearCoverImage() {
  selectedCoverImage = null;
  $('flowCoverFile').value = '';
  $('flowCoverPreview').src = '';
  $('flowCoverPreviewWrap').classList.add('hidden');
  $('flowCoverMeta').textContent = '';
}

$('flowCoverFile').addEventListener('change', () => {
  const file = $('flowCoverFile').files?.[0];
  if (!file) { clearCoverImage(); return; }
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
    $('coverStatus').textContent = '⚠️ รองรับเฉพาะไฟล์ PNG, JPG หรือ WebP ค่ะ';
    clearCoverImage();
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    $('coverStatus').textContent = '⚠️ ไฟล์รูปใหญ่เกิน 15 MB กรุณาย่อขนาดก่อนส่งเข้า Flow';
    clearCoverImage();
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    selectedCoverImage = {
      dataUrl: reader.result,
      name: file.name || 'cover.png',
      mime: file.type || 'image/png',
      size: file.size
    };
    $('flowCoverPreview').src = reader.result;
    $('flowCoverMeta').textContent = `ไฟล์พร้อมส่ง: ${selectedCoverImage.name} (${(file.size / 1024).toFixed(0)} KB)`;
    $('flowCoverPreviewWrap').classList.remove('hidden');
    $('coverStatus').textContent = '✅ โหลดรูปปกพร้อมส่งเข้า Google Flow แล้ว';
  };
  reader.onerror = () => {
    $('coverStatus').textContent = '❌ อ่านไฟล์รูปภาพไม่ได้';
    clearCoverImage();
  };
  reader.readAsDataURL(file);
});

$('btnRemoveCoverImg').addEventListener('click', clearCoverImage);

// ---------------- Navigation ----------------
function showTab(name) {
  document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  ['create', 'cover', 'merge', 'shorts', 'projects', 'settings'].forEach((t) => {
    $('tab-' + t).classList.toggle('hidden', t !== name);
  });
}
document.querySelectorAll('.nav button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ---------------- Prompt Builder (v1.3.3 Strict Channel Separation + Visible Sign Controls) ----------------
const CHANNEL_PROFILES = {
  'Ghosting Music': {
    label: 'Ghosting Music',
    copyright: '© 2026 GHOSTING MUSIC STUDIO',
    defaultStyle: 'Pixar-inspired 3D',
    aliases: ['Ghosting Music', 'Ghosting Music Official', 'Ghosting Music Studio']
  },
  'The Ghost Music Studio': {
    label: 'The Ghost Music Studio',
    copyright: '© 2026 THE GHOST MUSIC STUDIO',
    defaultStyle: 'Pixar-inspired 3D',
    aliases: ['The Ghost Music Studio']
  },
  'WATER MUSIC 1987': {
    label: 'WATER MUSIC 1987',
    copyright: '© 2026 WATER MUSIC 1987',
    defaultStyle: 'Photorealistic',
    aliases: ['WATER MUSIC 1987', 'WATER MUSIC']
  },
  'AOMSO MUSIC': {
    label: 'AOMSO MUSIC',
    copyright: '© 2026 AOMSO MUSIC',
    defaultStyle: 'Photorealistic',
    aliases: ['AOMSO MUSIC', 'ออมมิวสิค']
  },
  'Life ทัชครับ': {
    label: 'Life ทัชครับ',
    copyright: '© 2026 Life ทัชครับ',
    defaultStyle: 'Pixar-inspired 3D',
    aliases: ['Life ทัชครับ']
  },
  'พ่อปู่มิวสิค': {
    label: 'พ่อปู่มิวสิค',
    copyright: '© 2026 พ่อปู่มิวสิค',
    defaultStyle: 'Pixar-inspired 3D',
    aliases: ['พ่อปู่มิวสิค']
  }
};

const KNOWN_CHANNEL_SUFFIX_RE = /\s*[-–—|]\s*(?:ghosting\s*music(?:\s*official|\s*studio)?|the\s*ghost\s*music\s*studio|water\s*music(?:\s*1987)?|aomso\s*music|ออมมิวสิค|life\s*ทัชครับ|พ่อปู่มิวสิค)\s*$/i;
function stripOldChannelSuffix(rawTitle) {
  let title=String(rawTitle || '').trim();
  while (KNOWN_CHANNEL_SUFFIX_RE.test(title)) title=title.replace(KNOWN_CHANNEL_SUFFIX_RE,'').trim();
  return title;
}

function getCopyright(ch) {
  const mode = $('artCopyrightMode')?.value || 'auto';
  if (mode === 'none') return '';
  if (mode === 'custom') return ($('artCopyrightCustom')?.value || '').trim();
  if (!ch) return '';
  return CHANNEL_PROFILES[ch]?.copyright || `© 2026 ${ch}`;
}

function getWarningText() {
  if (!$('artWarningEnabled')?.checked) return '';
  const preset = $('artWarningPreset')?.value || '⚠️ สร้างเพื่อความบันเทิงเท่านั้นนะจ๊ะ';
  if (preset === 'custom') return ($('artWarningCustom')?.value || '').trim();
  return preset;
}

function updateChannelLockBanner() {
  const banner = $('channelLockBanner');
  if (!banner) return;
  const ch = $('coverChannel')?.value || '';
  const warn = getWarningText();
  const copy = getCopyright(ch);
  const style = $('artStyle')?.value || '';
  if (!ch) {
    banner.innerHTML = '🎯 ช่องที่ใช้งานตอนนี้: <strong>ยังไม่ได้เลือกช่อง</strong> — เลือกช่องด้านบนเพื่อแยกแบรนด์ โลโก้ และป้ายลิขสิทธิ์ให้ขาดจากช่องอื่น';
    return;
  }
  banner.textContent = `ช่อง ${ch} · ${style} · คำเตือน: ${warn || 'ปิด'} · ลิขสิทธิ์: ${copy || 'ปิด'}`;

}

function syncWarningUi() {
  const on = Boolean($('artWarningEnabled')?.checked);
  $('btnWarnOn')?.classList.toggle('active-on', on);
  $('btnWarnOff')?.classList.toggle('active-off', !on);
  $('warningOptionsWrap')?.classList.toggle('hidden', !on);
  const isCustomWarn = $('artWarningPreset')?.value === 'custom';
  $('artWarningCustomWrap')?.classList.toggle('hidden', !on || !isCustomWarn);
  const isCustomCopy = $('artCopyrightMode')?.value === 'custom';
  $('artCopyrightCustomWrap')?.classList.toggle('hidden', !isCustomCopy);
  updateChannelLockBanner();
}

$('btnWarnOn')?.addEventListener('click', () => {
  $('artWarningEnabled').checked = true;
  syncWarningUi();
  if ($('artTitle').value.trim() && $('imagePromptOut').value.trim()) buildPrompts();
});
$('btnWarnOff')?.addEventListener('click', () => {
  $('artWarningEnabled').checked = false;
  syncWarningUi();
  if ($('artTitle').value.trim() && $('imagePromptOut').value.trim()) buildPrompts();
});
['artWarningPreset', 'artWarningCustom', 'artCopyrightMode', 'artCopyrightCustom'].forEach((id) => {
  $(id)?.addEventListener('change', () => {
    syncWarningUi();
    if ($('artTitle').value.trim() && $('imagePromptOut').value.trim()) buildPrompts();
  });
  $(id)?.addEventListener('input', () => {
    syncWarningUi();
    if ($('artTitle').value.trim() && $('imagePromptOut').value.trim()) buildPrompts();
  });
});

function buildPrompts() {
  const rawTitle = $('artTitle').value.trim();
  const lyrics = $('artLyrics').value.trim();
  const style = $('artStyle').value;
  const ratio = $('coverRatio').value;
  const channel = $('coverChannel').value;
  if (!rawTitle) {
    $('coverStatus').textContent = 'กรุณาใส่ชื่อเพลงก่อนสร้าง Prompt';
    $('artTitle').focus();
    return null;
  }
  const cleanTitle = stripOldChannelSuffix(rawTitle, channel);
  const displayTitle = channel ? `${cleanTitle} - ${channel}` : cleanTitle;
  const styleDesc = STYLE_MAP[style] || style;
  const is3D = /3D/i.test(style);
  const fontStyle = is3D ? 'ฟอนต์ 3D นูนเคลือบแก้ว สีสันสดใส' : 'ฟอนต์ไทยสวยงามมีมิติ เข้ากับบรรยากาศและแนวภาพที่เลือก';
  const copy = getCopyright(channel);
  const warn = getWarningText();

  const strictChannelRule = channel ? `ใช้ชื่อและโลโก้ของช่อง "${channel}" เพียงช่องเดียว` : '';
  const warnRule = warn
    ? `ป้ายคำเตือนมุมซ้ายล่างพร้อมสัญลักษณ์สามเหลี่ยมตกใจ: "${warn}"`
    : 'ป้ายคำเตือน: ไม่ต้องใส่ (ห้ามวาดป้ายคำเตือนหรือสัญลักษณ์สามเหลี่ยมตกใจลงในภาพเด็ดขาด)';

  const copyRule = copy
    ? `ป้ายลิขสิทธิ์มุมขวาล่างในขอบปลอดภัย: "${copy}"`
    : 'ป้ายลิขสิทธิ์: ไม่ต้องใส่ (ห้ามวาดข้อความลิขสิทธิ์หรือ © ลงในภาพ)';

  const imgPrompt = `[IMAGE PROMPT] ช่วยทำภาพปก YouTube แนว "${style}" (${styleDesc}) ให้สอดคล้องเนื้อเพลง ใส่ชื่อเพลงเด่น ๆ ด้วย${fontStyle} อ่านง่าย โล่งไม่รก ใช้ชื่อเพลงและชื่อช่องจริงด้านล่างเท่านั้น ${channel ? `สร้างโลโก้เฉพาะของช่อง "${channel}" ที่ปรับธีมและองค์ประกอบให้เข้ากับเนื้อเพลงและแนวภาพที่เลือก วางโลโก้ในมุมที่ว่าง (ปกติมุมขวาบน) ห้ามบังใบหน้าหรือชื่อเพลง` : 'ไม่ต้องใส่โลโก้ช่อง'}

ชื่อเพลงและชื่อช่องที่ใช้จริงบนภาพ: "${displayTitle}"
ชื่อช่องที่ใช้บนโลโก้: "${channel || '(ไม่ใส่โลโก้ช่อง)'}"
สัดส่วนภาพ: ${ratio}
สไตล์ภาพที่บังคับใช้: ${style} — ${styleDesc}
เนื้อเพลง / เรื่องราว: ${lyrics || '(ยังไม่ได้ใส่เนื้อเพลง)'}
${warnRule}
${copyRule}
ไม่ใส่โลโก้ YouTube หรือ watermark อื่นที่ไม่ได้สั่ง${strictChannelRule}

After generating the cover image, also provide a section headed "FLOW MOTION PROMPT:" with one detailed English prompt for an 8-second seamless Google Flow video loop matching the exact "${style}" visual style. Keep title${channel ? `, "${channel}" channel logo` : ''}${warn ? `, warning text ${JSON.stringify(warn)}` : ''}${copy ? ', copyright label' : ''} fixed and unchanged.`;

  const motionPrompt = `Animate this ${style} music cover into ONE 8-second seamless loop (${ratio}) with a locked camera and natural environmental movement reflecting the lyrics. Strictly preserve the "${style}" visual style throughout. Keep song title ${JSON.stringify(displayTitle)}${channel ? `, "${channel}" logo lettering` : ''}${warn ? `, warning text ${JSON.stringify(warn)}` : ''}${copy ? `, copyright text ${JSON.stringify(copy)}` : ''} perfectly fixed, sharp and unobstructed for all 8 seconds. Gently animate the logo mascot if present while keeping all lettering fixed; subtle environmental movement, returning smoothly to the opening frame. No cuts, no new text.`;

  $('imagePromptOut').value = imgPrompt;
  $('motionPromptOut').value = motionPrompt;
  $('coverStatus').textContent = `สร้าง Prompt ช่อง "${channel || 'ไม่ระบุ'}" แนว "${style}" เรียบร้อยแล้ว (${warn ? 'ใส่ป้ายเตือน' : 'ไม่ใส่ป้ายเตือน'})`;
  updateChannelLockBanner();
  return { imgPrompt, motionPrompt };
}

$('coverChannel').addEventListener('change', () => {
  const ch = $('coverChannel').value;

  if (ch) {
    $('artStyle').value = CHANNEL_PROFILES[ch]?.defaultStyle || (REALISTIC_CHANNELS.has(ch) ? 'Photorealistic' : 'Pixar-inspired 3D');
  }
  updateChannelLockBanner();
  if ($('artTitle').value.trim() && $('imagePromptOut').value.trim()) buildPrompts();
});
$('artStyle').addEventListener('change', () => {
  updateChannelLockBanner();
  if ($('artTitle').value.trim() && $('imagePromptOut').value.trim()) buildPrompts();
});

syncWarningUi();

for (const id of ['artTitle','artLyrics','coverRatio']) {
  $(id).addEventListener(id === 'coverRatio' ? 'change' : 'input',()=>{
    if ($('imagePromptOut').value || $('motionPromptOut').value) {
      if ($('artTitle').value.trim()) buildPrompts();
      else { $('imagePromptOut').value=''; $('motionPromptOut').value=''; }
    }
  });
}
// ---------------- Clear & Transfer Buttons ----------------
$('btnClearLyrics').addEventListener('click', () => { $('songLyrics').value = ''; $('songLyrics').focus(); });
$('btnClearAllSong').addEventListener('click', () => {
  $('songTitle').value = ''; $('songStyle').value = ''; $('songLyrics').value = '';
  $('songTitle').focus();
});
$('btnClearCoverTitle').addEventListener('click', () => { $('artTitle').value = ''; $('artTitle').focus(); });
$('btnClearCoverLyrics').addEventListener('click', () => { $('artLyrics').value = ''; $('artLyrics').focus(); });
$('btnClearCoverAll').addEventListener('click', () => {
  ['artTitle', 'artLyrics', 'imagePromptOut', 'motionPromptOut'].forEach((id) => { $(id).value = ''; });
  clearCoverImage();
  $('coverStatus').textContent = 'ล้างข้อความเก่าและรูปปกทั้งหมดเรียบร้อยแล้ว';
  $('artTitle').focus();
});

$('btnSendToCover').addEventListener('click', () => {
  const title = $('songTitle').value.trim();
  const lyrics = $('songLyrics').value.trim();
  const ch = $('songChannel').value;
  $('artTitle').value = title;
  $('artLyrics').value = lyrics;
  {
    $('coverChannel').value = ch;
    $('coverChannel').dispatchEvent(new Event('change'));
  }
  showTab('cover');
  if (title) buildPrompts();
  else { $('imagePromptOut').value=''; $('motionPromptOut').value=''; }
});

$('btnBuildPrompt').addEventListener('click', buildPrompts);
$('btnSendChatGPT').addEventListener('click', () => {
  const text = $('imagePromptOut').value.trim() || buildPrompts()?.imgPrompt || '';
  sendViaBridge('chatgpt', text);
});
$('btnSendFlow').addEventListener('click', () => {
  const text = $('motionPromptOut').value.trim() || buildPrompts()?.motionPrompt || '';
  sendViaBridge('flow', text, {
    image: selectedCoverImage,
    projectUrl: $('flowProjectUrl').value.trim()
  });
});
$('btnCopyPrompt').addEventListener('click', async () => {
  const text = $('imagePromptOut').value.trim() || buildPrompts()?.imgPrompt || '';
  if (!text) return;
  await navigator.clipboard?.writeText(text).catch(() => {});
  $('coverStatus').textContent = 'คัดลอก Prompt ลงคลิปบอร์ดแล้ว';
});

// ---------------- Music API via Vercel Serverless Proxy ----------------
async function callMusicApi(action, provider, payload = {}) {
  const apiKey = state.keys[provider] || '';
  const res = await fetch('/api/music', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, provider, apiKey, payload })
  });
  return await res.json();
}

// ---------------- Live Music Progress & Auto-Polling (v1.2) ----------------
let pollEpoch = 0;
let pollTimer = null;
let elapsedTimer = null;

function stopPolling() {
  pollEpoch++;
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
}

function setMusicProgress({ percent = 0, title = '', detail = '', isError = false, raw = null, tracks = null, trackTask = '', trackProvider = '' }) {
  const card = $('musicProgressCard');
  card.classList.remove('hidden');
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  $('musicProgressTitle').textContent = title || 'กำลังทำงาน...';
  $('musicProgressPct').textContent = `${clamped}%`;
  const fill = $('musicProgressFill');
  fill.style.width = `${clamped}%`;
  fill.classList.toggle('error', Boolean(isError));
  if (detail !== undefined) $('musicProgressDetail').textContent = detail;
  if (raw !== null) {
    $('musicRawJson').textContent = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
  }
  if (Array.isArray(tracks)) {
    const list = $('musicTrackList');
    list.replaceChildren();
    tracks.forEach((t, i) => {
      const div = document.createElement('div');
      div.className = 'track-card';
      const url = t.audioUrl || t.wavUrl;
      const head = document.createElement('div');
      head.className = 'track-head';
      head.textContent = '🎵 ' + (t.title || 'แทร็ก '+(i+1)) + (t.duration ? ' · '+Math.round(t.duration)+' วิ' : '');
      div.append(head);
      if (url) {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = url;
        div.append(audio);
        const actions = document.createElement('div');
        actions.className = 'actions';
        actions.style.margin = '4px 0 0';
        const dl = document.createElement('a');
        dl.href = url;
        dl.target = '_blank';
        dl.rel = 'noopener';
        dl.download = `${(t.title || 'ghosting_track_' + (i + 1)).replace(/[\\/:*?"<>|]/g, '_')}.${t.wavUrl===url || /\.wav(?:\?|$)/i.test(url)?'wav':'mp3'}`;
        dl.className = 'btn sm success';
        dl.style.textDecoration = 'none';
        dl.textContent = '⬇️ ดาวน์โหลดเพลง';
        actions.append(dl);
        if (t.wavUrl && t.wavUrl !== url) {
          const dlWav = document.createElement('a');
          dlWav.href = t.wavUrl;
          dlWav.target = '_blank';
          dlWav.rel = 'noopener';
          dlWav.className = 'btn sm primary';
          dlWav.style.textDecoration = 'none';
          dlWav.textContent = '⬇️ ดาวน์โหลด WAV';
          actions.append(dlWav);
        }
        if(trackProvider==='kie' && trackTask && t.id && !t.wavUrl) {
          const button=document.createElement('button');button.type='button';button.className='btn sm primary';button.textContent='แปลงเป็น WAV';
          const key=JSON.stringify(['wav',currentUser?.uid || 'local',trackTask,t.id]);
          button.onclick=async()=>{
            button.disabled=true;
            try {
              let id=localStorage.getItem(key);
              if(id==='pending') throw Error('คำขอก่อนหน้ายังยืนยันไม่ได้ ตรวจประวัติ KIE ก่อนส่งซ้ำ');
              if(!id){
                localStorage.setItem(key,'pending');
                const result=await callMusicApi('wav','kie',{taskId:trackTask,audioId:t.id});
                if(!result.wavTaskId) throw Error(result.error || 'ไม่พบ WAV Task ID');
                id=result.wavTaskId;localStorage.setItem(key,id);
              }
              for(let n=0;n<40;n++){
                button.textContent='กำลังตรวจงาน WAV เดิม';
                const result=await callMusicApi('wavStatus','kie',{wavTaskId:id});
                if(!result.ok) throw Error(result.error);
                if(result.complete && result.wavUrl){
                  const a=document.createElement('a');a.href=result.wavUrl;a.target='_blank';a.rel='noopener';a.textContent='ดาวน์โหลด WAV';button.replaceWith(a);return;
                }
                await new Promise(resolve=>setTimeout(resolve,4000));
              }
              button.textContent='ตรวจงาน WAV เดิมอีกครั้ง';
            } catch(err){button.textContent=err.message;}finally{button.disabled=false;}
          };actions.append(button);
        }
        const sendMergeBtn = document.createElement('button');
        sendMergeBtn.type = 'button';
        sendMergeBtn.className = 'btn sm';
        sendMergeBtn.textContent = '🎬 ส่งไปรวมไฟล์ MV';
        sendMergeBtn.onclick = async () => {
          sendMergeBtn.disabled = true;
          sendMergeBtn.textContent = 'กำลังโหลดเข้าหน้ารวมไฟล์...';
          try {
            const resp = await fetch(t.wavUrl || url);
            const blob = await resp.blob();
            await window.ghostingLoadMediaAudio(blob, (t.title || 'Ghosting_Track') + (t.wavUrl ? '.wav' : '.mp3'));
            showTab('merge');
          } catch {
            alert('เบราว์เซอร์ติด CORS ตอนดึงไฟล์ตรง กรุณากด "ดาวน์โหลดเพลง" แล้วเลือกไฟล์ในหน้ารวมไฟล์ MV ค่ะ');
            showTab('merge');
          } finally {
            sendMergeBtn.disabled = false;
            sendMergeBtn.textContent = '🎬 ส่งไปรวมไฟล์ MV';
          }
        };
        actions.append(sendMergeBtn);
        div.append(actions);
      }
      list.append(div);
    });
  }
}


async function autoConvertTracksToWavIfSelected(provider, taskId, tracks, epoch) {
  const fmt = $('songFormat')?.value || 'wav';
  if (fmt !== 'wav' || provider !== 'kie' || !Array.isArray(tracks) || !tracks.length) return tracks;
  const updated = tracks.map(t => ({ ...t }));
  setMusicProgress({
    percent: 96,
    title: '🔄 สร้างเพลงเสร็จแล้ว — กำลังแปลงไฟล์เป็น WAV อัตโนมัติ (ค่าเริ่มต้น)...',
    detail: `Task ID: ${taskId} • กำลังขอไฟล์ WAV คุณภาพสูงสุดจาก KIE.AI`,
    tracks: updated, trackTask: taskId, trackProvider: provider
  });
  for (let i = 0; i < updated.length; i++) {
    const t = updated[i];
    if (t.wavUrl || !t.id) continue;
    const key = JSON.stringify(['wav', currentUser?.uid || 'local', taskId, t.id]);
    try {
      let wid = localStorage.getItem(key);
      if (!wid || wid === 'pending') {
        localStorage.setItem(key, 'pending');
        const res = await callMusicApi('wav', 'kie', { taskId, audioId: t.id });
        if (!res.ok || !res.wavTaskId) { localStorage.removeItem(key); continue; }
        wid = res.wavTaskId;
        localStorage.setItem(key, wid);
      }
      for (let n = 0; n < 35; n++) {
        if (epoch !== pollEpoch) return updated;
        const st = await callMusicApi('wavStatus', 'kie', { wavTaskId: wid });
        if (st.ok && st.complete && st.wavUrl) {
          updated[i].wavUrl = st.wavUrl;
          updated[i].audioUrl = st.wavUrl;
          break;
        }
        await new Promise(r => setTimeout(r, 3500));
      }
    } catch {}
  }
  return updated;
}

async function downloadFinishedTracks(provider, taskId, tracks, epoch) {
  let skipped = 0;
  for (const [i,t] of tracks.entries()) {
    const storageKey = JSON.stringify(['download', currentUser?.uid || 'local',provider,taskId,t.id || i]);
    if (sessionStorage.getItem(storageKey)) continue;
    try {
      const preferWav = ($('songFormat')?.value || 'wav') === 'wav';
      const dlTargetUrl = preferWav ? (t.wavUrl || t.audioUrl) : (t.audioUrl || t.wavUrl);
      const response = await fetch(dlTargetUrl,{credentials:'omit'});
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (!blob.size || /text|json/i.test(blob.type)) throw Error();
      if (epoch !== pollEpoch) return;
      const a = document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download=(t.title || 'เพลง').replace(/[\\/:*?"<>|]/g,'_')+'_'+(i+1)+(/wav/i.test(blob.type)||/\.wav(?:\?|$)/i.test(dlTargetUrl)?'.wav':'.mp3');
      document.body.append(a);a.click();a.remove();
      sessionStorage.setItem(storageKey,'1');
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    } catch { skipped++; }
  }
  if (skipped && epoch === pollEpoch) $('musicProgressDetail').textContent='Task ID: '+taskId+' · กดดาวน์โหลดใต้แทร็กที่เบราว์เซอร์โหลดอัตโนมัติไม่ได้';
}

async function startPollingTask(provider, taskId, startedAt = Date.now()) {
  stopPolling();
  if ($('resumeTaskId')) $('resumeTaskId').value = taskId;
  const epoch=pollEpoch;
  let smoothPct = 25;

  const updateElapsed = () => {
    const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    $('musicProgressTimer').textContent = `ใช้เวลา ${sec} วินาที`;
  };
  updateElapsed();
  elapsedTimer = setInterval(updateElapsed, 1000);

  let attempt = 0;
  const maxAttempts = 90; // ~7.5 นาที

  async function pollOnce() {
    attempt++;
    try {
      const r = await callMusicApi('status', provider, { taskId });
      if(epoch!==pollEpoch)return;
      if (!r.ok) {
        setMusicProgress({
          percent: smoothPct,
          title: '⚠️ เช็กสถานะชั่วคราวไม่สำเร็จ กำลังลองใหม่...',
          detail: `Task ID: ${taskId} • ${r.error || ''}`,
          raw: r
        });
      } else if (r.failed) {
        stopPolling();
        setMusicProgress({
          percent: 100,
          title: `❌ ${r.label}`,
          detail: `Task ID: ${taskId}`,
          isError: true,
          raw: r.raw || r
        });
        return;
      } else if (r.complete) {
        stopPolling();
        const finalTracks = await autoConvertTracksToWavIfSelected(provider, taskId, r.tracks || [], pollEpoch);
        const isWavMode = ($('songFormat')?.value || 'wav') === 'wav';
        setMusicProgress({
          percent: 100,
          title: `✅ ${r.label} (${finalTracks.length} แทร็ก${isWavMode ? ' · WAV' : ''})`,
          detail: `Task ID: ${taskId} • พร้อมฟังและดาวน์โหลดด้านล่าง`,
          raw: r.raw || r,
          tracks: finalTracks, trackTask:taskId, trackProvider:provider
        });
        await downloadFinishedTracks(provider,taskId,finalTracks,pollEpoch);
        return;
      } else {
        // ขยับ % ให้ลื่นไหลตามสถานะจริงของ API
        smoothPct = Math.min(95, Math.max(smoothPct, r.percent || 30));
        setMusicProgress({
          percent: smoothPct,
          title: `⏳ ${r.label}`,
          detail: `Task ID: ${taskId} • สถานะ API: ${r.rawStatus || 'RUNNING'} (เช็กครั้งที่ ${attempt})`,
          raw: r.raw || r,
          tracks: r.tracks?.length ? r.tracks : undefined
        });
      }
    } catch (e) {
      if(epoch!==pollEpoch)return;
      setMusicProgress({
        percent: smoothPct,
        title: '⚠️ สัญญาณสะดุด กำลังเช็กสถานะต่อ...',
        detail: `Task ID: ${taskId} • ${e.message}`
      });
    }

    if(epoch!==pollEpoch)return;
    if (attempt >= maxAttempts) {
      stopPolling();
      setMusicProgress({
        percent: smoothPct,
        title: '⏱️ รอผลนานกว่าปกติ — กดปุ่ม "เช็กสถานะ / โหลดเพลงเดิม" ด้านล่างได้โดยไม่ต้องสร้างใหม่',
        detail: `Task ID: ${taskId}`
      });
      return;
    }
    pollTimer = setTimeout(pollOnce, 5000);
  }

  pollOnce();
}

$('btnGenerateSong').addEventListener('click', async () => {
  stopPolling();
  const provider = $('musicProvider').value;
  if (!state.keys[provider]) {
    setMusicProgress({
      percent: 0,
      title: `⚠️ ยังไม่ได้ใส่ API Key ของ ${provider}`,
      detail: 'ไปกรอกคีย์ที่แท็บ "6. ตั้งค่าคีย์ API" ก่อนนะคะ',
      isError: true,
      tracks: []
    });
    return;
  }
  const startedAt = Date.now();
  const epoch = pollEpoch;
  $('btnGenerateSong').disabled=true;
  setMusicProgress({
    percent: 12,
    title: `🚀 กำลังส่งคำขอสร้างเพลงไปยัง ${provider.toUpperCase()}...`,
    detail: 'กำลังเชื่อมต่อเซิร์ฟเวอร์ค่ายเพลง',
    raw: '',
    tracks: []
  });
  try {
    const r = await callMusicApi('create', provider, {
      title: $('songTitle').value.trim(),
      style: $('songStyle').value.trim(),
      prompt: $('songLyrics').value.trim(),
      model: $('songModel').value,
      instrumental: $('songInstrumental').checked
    });
    if(epoch!==pollEpoch)return;
    if (!r.ok) {
      setMusicProgress({
        percent: 100,
        title: `❌ ส่งงานไม่สำเร็จ: ${r.error}`,
        detail: 'ตรวจสอบ API Key หรือเครดิตของค่ายที่เลือก',
        isError: true,
        raw: r
      });
      return;
    }
    const taskId = r.taskId || r.data?.data?.taskId || r.data?.taskId || '';
    if (!taskId) {
      setMusicProgress({
        percent: 0,
        title: 'ยืนยันรหัสงานไม่ได้ · ตรวจประวัติค่ายก่อนสร้างซ้ำ',
        detail: 'เปิดดูข้อมูล JSON ดิบด้านล่าง',
        raw: r.data || r
      });
      return;
    }
    setMusicProgress({
      percent: 25,
      title: '✅ รับงานแล้ว! กำลังเข้าคิวสร้างเพลง...',
      detail: `Task ID: ${taskId} • ระบบจะอัปเดต % ให้อัตโนมัติทุก 5 วินาที`,
      raw: r.data || r
    });
    startPollingTask(provider, taskId, startedAt);
  } catch (e) {
    setMusicProgress({
      percent: 100,
      title: '❌ เชื่อมต่อ /api/music ไม่ได้',
      detail: e.message,
      isError: true
    });
  } finally { $('btnGenerateSong').disabled=false; }
});

$('btnCheckTask')?.addEventListener('click', () => {
  const provider = $('musicProvider').value;
  const taskId = $('resumeTaskId').value.trim();
  if (!taskId) {
    setMusicProgress({ percent: 0, title: '⚠️ กรุณาวาง Task ID ก่อนเช็กสถานะ', detail: '', isError: true });
    return;
  }
  if (!state.keys[provider]) {
    setMusicProgress({ percent: 0, title: `⚠️ กรุณาใส่ API Key ของ ${provider} ในแท็บตั้งค่าก่อน`, detail: '', isError: true });
    return;
  }
  setMusicProgress({ percent: 20, title: '🔎 กำลังดึงสถานะงานเดิม...', detail: `Task ID: ${taskId}`, tracks: [] });
  startPollingTask(provider, taskId, Date.now());
});

$('btnCheckCredit').addEventListener('click', async () => {
  const box = $('settingsStatus');
  box.classList.remove('hidden');
  box.textContent = 'กำลังเช็กเครดิต KIE.AI...';
  try {
    const r = await callMusicApi('credit', 'kie');
    box.textContent = r.ok && Number.isFinite(r.balance) ? `เครดิตคงเหลือ KIE.AI · ${r.balance.toLocaleString('th-TH')} เครดิต · ${new Date().toLocaleTimeString('th-TH')}` : `❌ ${r.error}`;
  } catch (e) {
    box.textContent = `❌ ${e.message}`;
  }
});

// ---------------- Storage (Firestore when logged in, localStorage fallback) ----------------
const LOCAL_KEY = 'ghosting_cloud_local_v1';

async function saveState() {
  if (!currentUser) localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
  if (currentUser && fbDb && fbModules) {
    const ref = fbModules.doc(fbDb, 'users', currentUser.uid);
    await fbModules.setDoc(ref, { keys: state.keys, projects: state.projects, updatedAt: Date.now() }, { merge: true });
  }
}

async function loadState() {
  const owner = currentUser?.uid;
  state = {keys:{},projects:[]};
  if (!owner) try {
    const local = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
    if (local) state = { keys: local.keys || {}, projects: local.projects || [] };
  } catch {}
  if (currentUser && fbDb && fbModules) {
    const snap = await fbModules.getDoc(fbModules.doc(fbDb, 'users', currentUser.uid));
    if (currentUser?.uid !== owner) return;
    if (snap.exists()) {
      const d = snap.data();
      state = { keys: d.keys || {}, projects: d.projects || [] };
    }
  }
  ['kie', 'comet', 'musicgpt', 'sunor', 'crun', 'aimusic'].forEach((p) => {
    if ($('key_' + p)) $('key_' + p).value = state.keys[p] || '';
  });
  renderProjects();
}

function renderProjects() {
  const list = $('projectList');
  list.replaceChildren();
  if (!state.projects.length) {
    list.innerHTML = '<p class="hint">ยังไม่มีเพลงที่บันทึกไว้ — กด "บันทึกลงคลังโปรเจกต์" จากหน้าสร้างเพลงได้เลย</p>';
    return;
  }
  state.projects.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'project-item';
    const info = document.createElement('div');
    info.textContent = (p.title || 'ไม่มีชื่อเพลง')+' · '+(p.channel || '')+' · '+new Date(p.savedAt).toLocaleString('th-TH');
    const btns = document.createElement('div');
    btns.className = 'actions';
    btns.style.margin = '0';
    const openBtn = document.createElement('button');
    openBtn.className = 'btn sm primary';
    openBtn.textContent = 'เปิดแก้ไข';
    openBtn.onclick = () => {
      $('songTitle').value = p.title || '';
      $('songChannel').value = p.channel || '';
      $('songStyle').value = p.style || '';
      $('songLyrics').value = p.lyrics || '';
      showTab('create');
    };
    const delBtn = document.createElement('button');
    delBtn.className = 'btn sm danger';
    delBtn.textContent = 'ลบ';
    delBtn.onclick = async () => {
      state.projects.splice(idx, 1);
      await saveState();
      renderProjects();
    };
    btns.append(openBtn, delBtn);
    row.append(info, btns);
    list.append(row);
  });
}

$('btnSaveProject').addEventListener('click', async () => {
  const title = $('songTitle').value.trim();
  if (!title) { alert('กรุณาใส่ชื่อเพลงก่อนบันทึก'); return; }
  state.projects.unshift({
    id: Date.now().toString(36),
    title,
    channel: $('songChannel').value,
    style: $('songStyle').value.trim(),
    lyrics: $('songLyrics').value.trim(),
    savedAt: Date.now()
  });
  await saveState();
  renderProjects();
  setMusicProgress({
    percent: 100,
    title: `💾 บันทึก "${title}" ลงคลังโปรเจกต์เรียบร้อยแล้ว`,
    detail: 'สามารถเปิดแก้ไขย้อนหลังได้ที่แท็บ 5. คลังโปรเจกต์'
  });
});

$('btnSaveKeys').addEventListener('click', async () => {
  const providers = ['kie', 'comet', 'musicgpt', 'sunor', 'crun', 'aimusic'];
  providers.forEach((p) => {
    if ($('key_' + p)) state.keys[p] = $('key_' + p).value.trim();
  });
  await saveState();
  const box = $('settingsStatus');
  box.classList.remove('hidden');
  const activeCount = providers.filter((p) => state.keys[p]).length;
  if (!activeCount) {
    box.textContent = '⚠️ ยังไม่ได้วาง API Key ช่องไหนเลยค่ะ — กดปุ่ม "🔑 รับคีย์ ↗" เพื่อไปเอาคีย์มาวางก่อน';
    return;
  }
  box.textContent = `✅ บันทึกคีย์แล้ว (${activeCount} ค่าย)${state.keys.kie ? ' • กำลังเชื่อมต่อเช็กเครดิต KIE.AI...' : ' พร้อมใช้งานแล้ว!'}`;
  if (state.keys.kie) {
    try {
      const r = await callMusicApi('credit', 'kie');
      if (r.ok && Number.isFinite(r.balance)) {
        box.textContent = `✅ เชื่อมต่อสำเร็จ! บันทึกคีย์ครบ ${activeCount} ค่าย · เครดิต KIE.AI คงเหลือ ${r.balance.toLocaleString('th-TH')} เครดิต`;
      } else {
        box.textContent = `✅ บันทึกคีย์แล้ว (${activeCount} ค่าย) แต่เช็ก KIE.AI ไม่ผ่าน: ${r.error || 'ตรวจคีย์อีกครั้ง'}`;
      }
    } catch (e) {
      box.textContent = `✅ บันทึกคีย์แล้ว (${activeCount} ค่าย) แต่เชื่อมต่อ KIE.AI ไม่ได้: ${e.message}`;
    }
  }
});

$('btnExportProjects').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state.projects, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ghosting-cloud-projects.json';
  a.click();
});

// ---------------- Firebase Auth Initialization ----------------
async function initFirebase() {
  if (!isFirebaseConfigured()) {
    $('userBadge').textContent = 'โหมด Local (ยังไม่ใส่ Firebase Config)';
    $('authActionBtn').textContent = 'วิธีเปิดระบบล็อกอิน';
    $('authActionBtn').onclick = () => alert('ใส่ค่า Firebase Config ในไฟล์ firebase-config.js แล้ว Deploy ขึ้น Vercel เพื่อเปิดระบบล็อกอิน Cloud ฟรี 100% ค่ะ');
    await loadState();
    return;
  }

  const [appMod, authMod, fsMod] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
  ]);
  const app = appMod.initializeApp(FIREBASE_CONFIG);
  fbAuth = authMod.getAuth(app);
  fbDb = fsMod.getFirestore(app);
  fbModules = fsMod;

  const googleProvider = new authMod.GoogleAuthProvider();
  $('googleLoginBtn').onclick = () => authMod.signInWithPopup(fbAuth, googleProvider).catch((e) => { $('authMsg').textContent = e.message; });
  $('emailLoginBtn').onclick = () => authMod.signInWithEmailAndPassword(fbAuth, $('loginEmail').value.trim(), $('loginPass').value).catch((e) => { $('authMsg').textContent = e.message; });
  $('emailSignupBtn').onclick = () => authMod.createUserWithEmailAndPassword(fbAuth, $('loginEmail').value.trim(), $('loginPass').value).catch((e) => { $('authMsg').textContent = e.message; });

  authMod.onAuthStateChanged(fbAuth, async (user) => {
    stopPolling();
    currentUser = user;
    state = {keys:{},projects:[]};
    if (user) {
      $('authView').classList.add('hidden');
      $('appShell').classList.remove('hidden');
      $('userBadge').textContent = `👤 ${user.email || user.displayName}`;
      $('userBadge').className = 'badge ok';
      $('authActionBtn').textContent = 'ออกจากระบบ';
      $('authActionBtn').onclick = () => authMod.signOut(fbAuth);
      await loadState();
    } else {
      $('authView').classList.remove('hidden');
      $('appShell').classList.add('hidden');
      $('userBadge').textContent = 'ยังไม่เข้าสู่ระบบ';
      $('userBadge').className = 'badge warn';
      $('authActionBtn').textContent = 'เข้าสู่ระบบ';
      $('authActionBtn').onclick = () => $('authView').classList.remove('hidden');
    }
  });
}

initFirebase();

const providerModels={kie:['V6','V6_MINI','V6_WILD','V5_5','V4_5'],comet:['chirp-hawk','chirp-crow','chirp-bluejay','chirp-auk','chirp-v4'],aimusic:['chirp-v6','chirp-v6-mini','chirp-v6-wild'],musicgpt:['v6','v6-pro','v7','v7-pro'],sunor:['v6'],crun:['v6','v6_mini','v6_wild']};
const providerKeyUrls={kie:'https://kie.ai/api-key',comet:'https://www.cometapi.com/console/token',musicgpt:'https://musicgpt.com/api-dashboard',sunor:'https://sunor.cc/dashboard',crun:'https://crun.ai/user-api-key',aimusic:'https://aimusicapi.ai/dashboard'};
function syncProviderKeyLink(){
  const link=$('providerKeyLink');
  if(!link) return;
  const p=$('musicProvider').value;
  link.href=providerKeyUrls[p]||providerKeyUrls.kie;
}
$('musicProvider').addEventListener('change',()=>{stopPolling();$('resumeTaskId').value='';$('songModel').replaceChildren(...providerModels[$('musicProvider').value].map(model=>new Option(model,model)));syncProviderKeyLink();});
syncProviderKeyLink();


// ============================================================
// MV MERGE (Mute Original 100% + Fade In/Out) & SMART SHORTS 9:16
// ============================================================
const mediaState = {
  audioBlob: null,
  audioUrl: null,
  audioName: '',
  audioBuffer: null,
  rmsProfile: [],
  videoBlob: null,
  videoUrl: null,
  videoName: '',
  mergedBlob: null,
  mergedUrl: null,
  cutMode: 'auto',
  previewSource: null,
  previewCtx: null
};

function fmtTimeSec(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${rem}`;
}

function computeRms(audioBuffer) {
  const data = audioBuffer.getChannelData(0);
  const step = Math.max(1, Math.floor(audioBuffer.sampleRate * 0.1));
  const out = [];
  for (let i = 0; i < data.length; i += step) {
    let sum = 0;
    const end = Math.min(i + step, data.length);
    for (let j = i; j < end; j++) sum += data[j] * data[j];
    out.push(Math.sqrt(sum / (end - i)));
  }
  mediaState.rmsProfile = out;
}

async function loadMediaAudio(blob, name) {
  if (mediaState.audioUrl) URL.revokeObjectURL(mediaState.audioUrl);
  mediaState.audioBlob = blob;
  mediaState.audioUrl = URL.createObjectURL(blob);
  mediaState.audioName = name || 'audio.wav';
  const ab = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  mediaState.audioBuffer = await ctx.decodeAudioData(ab);
  computeRms(mediaState.audioBuffer);
  ctx.close();
  const dur = mediaState.audioBuffer.duration;
  if ($('mergeAudioStatus')) $('mergeAudioStatus').textContent = `✅ พร้อมใช้งาน: ${mediaState.audioName} (${fmtTimeSec(dur)})`;
  if ($('songDurationLabel')) $('songDurationLabel').textContent = `ความยาวเพลง: ${fmtTimeSec(dur)} (${dur.toFixed(1)} วิ)`;
  drawShortsWaveform();
  analyzeShortsFade();
}
window.ghostingLoadMediaAudio = loadMediaAudio;

function loadMediaVideo(file) {
  if (!file) return;
  if (mediaState.videoUrl) URL.revokeObjectURL(mediaState.videoUrl);
  mediaState.videoBlob = file;
  mediaState.videoUrl = URL.createObjectURL(file);
  mediaState.videoName = file.name;
  if ($('mergeVideoStatus')) $('mergeVideoStatus').textContent = `✅ พร้อมใช้งาน: ${file.name}`;
}

$('mergeAudioFile')?.addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (f) await loadMediaAudio(f, f.name);
});
$('mergeVideoFile')?.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (f) loadMediaVideo(f);
});
$('shortsTextMode')?.addEventListener('change', (e) => {
  $('manualShortTextWrap')?.classList.toggle('hidden', e.target.value !== 'manual');
});

$('btnStartMerge')?.addEventListener('click', async () => {
  if (!mediaState.audioBuffer || !mediaState.videoUrl) {
    alert('กรุณาเลือกทั้ง "ไฟล์เพลง WAV/MP3" และ "คลิปวิดีโอจาก Flow" ก่อนค่ะ');
    return;
  }
  const muteOriginal = $('muteOriginalAudio').checked;
  const loopVideo = $('loopVideoToAudio').checked;
  const resMode = $('videoResolution').value;
  const fadeInSec = $('mergeFadeInEnable').checked ? (parseFloat($('mergeFadeInSec').value) || 0) : 0;
  const fadeOutSec = $('mergeFadeOutEnable').checked ? (parseFloat($('mergeFadeOutSec').value) || 0) : 0;

  const btn = $('btnStartMerge');
  const progText = $('mergeProgressText');
  const progWrap = $('mergeProgressWrap');
  const progBar = $('mergeProgressBar');

  btn.disabled = true;
  progWrap.classList.remove('hidden');
  progText.textContent = '⏳ กำลังเตรียม Canvas & ตัดเสียงคลิปต้นฉบับ...';

  try {
    const video = document.createElement('video');
    video.src = mediaState.videoUrl;
    video.muted = muteOriginal;
    video.loop = loopVideo;
    video.playsInline = true;
    await new Promise((res, rej) => { video.onloadedmetadata = res; video.onerror = rej; });

    const width = resMode === '1080' ? 1920 : (video.videoWidth || 1280);
    const height = resMode === '1080' ? 1080 : (video.videoHeight || 720);
    const totalDur = mediaState.audioBuffer.duration;

    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx2d = canvas.getContext('2d');

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createBufferSource();
    source.buffer = mediaState.audioBuffer;
    const gainNode = audioCtx.createGain();
    const dest = audioCtx.createMediaStreamDestination();
    const now = audioCtx.currentTime;

    if (fadeInSec > 0) { gainNode.gain.setValueAtTime(0.001, now); gainNode.gain.linearRampToValueAtTime(1.0, now + Math.min(fadeInSec, totalDur / 2)); }
    else gainNode.gain.setValueAtTime(1.0, now);
    if (fadeOutSec > 0 && totalDur > fadeOutSec) { gainNode.gain.setValueAtTime(1.0, now + totalDur - fadeOutSec); gainNode.gain.linearRampToValueAtTime(0.001, now + totalDur); }

    source.connect(gainNode); gainNode.connect(dest);
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: resMode === '1080' ? 8000000 : 6000000 });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
    const done = new Promise(r => recorder.onstop = r);

    recorder.start(250);
    await video.play();
    source.start(0);

    const t0 = performance.now();
    function drawFrame() {
      const elapsed = (performance.now() - t0) / 1000;
      if (elapsed >= totalDur) { video.pause(); try { source.stop(); } catch {} recorder.stop(); return; }
      ctx2d.drawImage(video, 0, 0, width, height);
      let alpha = 0;
      if (fadeInSec > 0 && elapsed < fadeInSec) alpha = 1 - (elapsed / fadeInSec);
      else if (fadeOutSec > 0 && elapsed > totalDur - fadeOutSec) alpha = (elapsed - (totalDur - fadeOutSec)) / fadeOutSec;
      if (alpha > 0) { ctx2d.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, alpha))})`; ctx2d.fillRect(0, 0, width, height); }
      const pct = Math.min(99, Math.round((elapsed / totalDur) * 100));
      progBar.style.width = pct + '%';
      progText.textContent = `🎬 กำลังเรนเดอร์ MV: ${pct}% (${fmtTimeSec(elapsed)} / ${fmtTimeSec(totalDur)})`;
      requestAnimationFrame(drawFrame);
    }
    requestAnimationFrame(drawFrame);

    await done;
    audioCtx.close();

    mediaState.mergedBlob = new Blob(chunks, { type: mimeType });
    if (mediaState.mergedUrl) URL.revokeObjectURL(mediaState.mergedUrl);
    mediaState.mergedUrl = URL.createObjectURL(mediaState.mergedBlob);

    progBar.style.width = '100%';
    progText.textContent = '✅ รวมไฟล์ MV เสร็จสมบูรณ์!';
    $('mergedVideoPreview').src = mediaState.mergedUrl;
    const dl = $('downloadMergedBtn');
    dl.href = mediaState.mergedUrl;
    dl.download = `${($('songTitle')?.value.trim() || 'Ghosting-MV')}.webm`;
    $('mergedResultBox').classList.remove('hidden');
  } catch (err) {
    progText.textContent = '❌ รวมไฟล์ไม่สำเร็จ: ' + err.message;
  } finally {
    btn.disabled = false;
  }
});

$('btnMergeToShorts')?.addEventListener('click', () => {
  showTab('shorts');
  drawShortsWaveform();
  analyzeShortsFade();
});

// ---- Smart Shorts 9:16 ----
function setShortsCutMode(mode) {
  mediaState.cutMode = mode;
  $('autoCutPanel')?.classList.toggle('hidden', mode !== 'auto');
  $('modeAutoBtn')?.classList.toggle('primary', mode === 'auto');
  $('modeManualBtn')?.classList.toggle('primary', mode === 'manual');
  analyzeShortsFade();
}
$('modeAutoBtn')?.addEventListener('click', () => setShortsCutMode('auto'));
$('modeManualBtn')?.addEventListener('click', () => setShortsCutMode('manual'));

function estimateHookPos() {
  const lyrics = ($('songLyrics')?.value || $('artLyrics')?.value || '').trim();
  if (!lyrics) return { ratio: 0.30, label: 'ไม่พบเนื้อเพลง (วิเคราะห์จากช่วงพลังงานเสียงพีคสุด)' };
  const lines = lyrics.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const idx = lines.findIndex(l => /\[(chorus|hook|ท่อนฮุก|ฮุก)\]/i.test(l));
  if (idx === -1) return { ratio: 0.32, label: 'ไม่พบแท็ก [Chorus]/[Hook] (ใช้ช่วงพลังงานเสียงพีคสุด)' };
  const ratio = Math.max(0.12, Math.min(0.75, idx / Math.max(1, lines.length)));
  return { ratio, label: `พบท่อนฮุก "${lines[idx]}" บรรทัด ${idx + 1}/${lines.length} (~${Math.round(ratio * 100)}%)` };
}

function findQuietSec(targetSec, winSec = 3.0) {
  const p = mediaState.rmsProfile;
  if (!p.length) return targetSec;
  const s = Math.max(0, Math.floor((targetSec - winSec) * 10));
  const e = Math.min(p.length - 1, Math.floor((targetSec + winSec) * 10));
  let best = Math.min(p.length - 1, Math.max(0, Math.floor(targetSec * 10)));
  let minVal = Infinity;
  for (let i = s; i <= e; i++) { if (p[i] < minVal) { minVal = p[i]; best = i; } }
  return best / 10;
}

$('btnRunAutoHook')?.addEventListener('click', () => {
  if (!mediaState.audioBuffer) return alert('กรุณาอัปโหลดไฟล์เพลงก่อนค่ะ (อัปในหน้ารวมไฟล์ MV หรือด้านบนได้เลย)');
  const dur = mediaState.audioBuffer.duration;
  const targetLen = parseFloat($('autoCutDuration').value) || 30;
  const hook = estimateHookPos();
  const approxStart = dur * hook.ratio;
  const searchMin = Math.max(5, approxStart - 25);
  const searchMax = Math.min(dur - targetLen - 1, approxStart + 25);

  let bestStart = Math.max(0, Math.min(dur - targetLen, approxStart));
  let maxEnergy = -1;
  const winBuckets = Math.floor(targetLen * 10);
  for (let s = Math.floor(searchMin * 10); s <= Math.floor(searchMax * 10); s += 5) {
    let energy = 0;
    for (let k = s; k < Math.min(mediaState.rmsProfile.length, s + winBuckets); k++) energy += mediaState.rmsProfile[k];
    if (energy > maxEnergy) { maxEnergy = energy; bestStart = s / 10; }
  }
  const snappedStart = findQuietSec(bestStart, 3.0);
  const snappedEnd = findQuietSec(Math.min(dur, snappedStart + targetLen), 2.5);
  $('cutStartSec').value = snappedStart.toFixed(1);
  $('cutEndSec').value = Math.max(snappedStart + 5, snappedEnd).toFixed(1);
  onShortsTimeChange(hook.label);
});

function onShortsTimeChange(note = '') {
  const s = parseFloat($('cutStartSec')?.value) || 0;
  const e = parseFloat($('cutEndSec')?.value) || 30;
  if ($('cutStartFmt')) $('cutStartFmt').textContent = fmtTimeSec(s);
  if ($('cutEndFmt')) $('cutEndFmt').textContent = fmtTimeSec(e);
  drawShortsWaveform();
  analyzeShortsFade(note);
}
$('cutStartSec')?.addEventListener('input', () => onShortsTimeChange());
$('cutEndSec')?.addEventListener('input', () => onShortsTimeChange());

function analyzeShortsFade(hookNote = '') {
  if (!mediaState.rmsProfile.length || !$('analysisBody')) return;
  const s = parseFloat($('cutStartSec').value) || 0;
  const e = parseFloat($('cutEndSec').value) || 30;
  const avg = mediaState.rmsProfile.reduce((a, b) => a + b, 0) / mediaState.rmsProfile.length;
  const sRms = mediaState.rmsProfile[Math.min(mediaState.rmsProfile.length - 1, Math.floor(s * 10))] || 0;
  const eRms = mediaState.rmsProfile[Math.min(mediaState.rmsProfile.length - 1, Math.floor(e * 10))] || 0;
  const needIn = sRms > avg * 0.45;
  const needOut = eRms > avg * 0.45;
  $('cutFadeInCheck').checked = needIn;
  $('cutFadeInSec').value = needIn ? '1.2' : '0.3';
  $('cutFadeOutCheck').checked = needOut;
  $('cutFadeOutSec').value = needOut ? '1.8' : '0.5';

  const lines = [];
  if (hookNote) lines.push(`🎯 ท่อนฮุก: ${hookNote}`);
  lines.push(`⏱ ช่วงที่ตัด: ${fmtTimeSec(s)} → ${fmtTimeSec(e)} (ยาว ${(e - s).toFixed(1)} วิ)`);
  lines.push(needIn ? `⚠️ จุดเริ่ม (${fmtTimeSec(s)}): เสียงดังต่อเนื่อง → เปิด Fade In 1.2 วิ อัตโนมัติ` : `✅ จุดเริ่ม (${fmtTimeSec(s)}): ตรงช่วงเงียบพอดี`);
  lines.push(needOut ? `⚠️ จุดจบ (${fmtTimeSec(e)}): เสียงยังไม่เงียบ → เปิด Fade Out 1.8 วิ อัตโนมัติ` : `✅ จุดจบ (${fmtTimeSec(e)}): จบตรงช่วงเงียบพอดี`);
  $('analysisBody').textContent = lines.join('\n');
}

function drawShortsWaveform() {
  const canvas = $('waveformCanvas');
  if (!canvas || !mediaState.rmsProfile.length || !mediaState.audioBuffer) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const dur = mediaState.audioBuffer.duration;
  const s = parseFloat($('cutStartSec').value) || 0;
  const e = parseFloat($('cutEndSec').value) || 30;
  ctx.fillStyle = 'rgba(6, 182, 212, 0.25)';
  ctx.fillRect((s / dur) * w, 0, Math.max(2, ((e - s) / dur) * w), h);
  const maxRms = Math.max(...mediaState.rmsProfile, 0.01);
  const barW = w / mediaState.rmsProfile.length;
  for (let i = 0; i < mediaState.rmsProfile.length; i++) {
    const barH = (mediaState.rmsProfile[i] / maxRms) * (h * 0.85);
    ctx.fillStyle = ((i / 10) >= s && (i / 10) <= e) ? '#22d3ee' : '#334155';
    ctx.fillRect(i * barW, (h - barH) / 2, Math.max(1, barW - 0.5), barH);
  }
}

$('waveformCanvas')?.addEventListener('click', (ev) => {
  if (!mediaState.audioBuffer) return;
  const rect = ev.target.getBoundingClientRect();
  const clicked = ((ev.clientX - rect.left) / rect.width) * mediaState.audioBuffer.duration;
  const curLen = Math.max(5, (parseFloat($('cutEndSec').value) - parseFloat($('cutStartSec').value)) || 30);
  $('cutStartSec').value = clicked.toFixed(1);
  $('cutEndSec').value = Math.min(mediaState.audioBuffer.duration, clicked + curLen).toFixed(1);
  onShortsTimeChange('ตั้งเวลาเริ่มต้นจากการคลิกกราฟ');
});

function stopShortsPreview() {
  try { mediaState.previewSource?.stop(); } catch {}
  try { mediaState.previewCtx?.close(); } catch {}
}
$('btnStopPreviewAudio')?.addEventListener('click', stopShortsPreview);
$('btnPreviewCutAudio')?.addEventListener('click', () => {
  if (!mediaState.audioBuffer) return alert('ยังไม่มีไฟล์เพลงค่ะ');
  stopShortsPreview();
  const s = parseFloat($('cutStartSec').value) || 0;
  const e = parseFloat($('cutEndSec').value) || 30;
  const dur = Math.max(1, e - s);
  const fIn = $('cutFadeInCheck').checked ? (parseFloat($('cutFadeInSec').value) || 0) : 0;
  const fOut = $('cutFadeOutCheck').checked ? (parseFloat($('cutFadeOutSec').value) || 0) : 0;
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createBufferSource();
  src.buffer = mediaState.audioBuffer;
  const gain = ctx.createGain();
  const now = ctx.currentTime;
  if (fIn > 0) { gain.gain.setValueAtTime(0.001, now); gain.gain.linearRampToValueAtTime(1, now + Math.min(fIn, dur / 2)); }
  else gain.gain.setValueAtTime(1, now);
  if (fOut > 0 && dur > fOut) { gain.gain.setValueAtTime(1, now + dur - fOut); gain.gain.linearRampToValueAtTime(0.001, now + dur); }
  src.connect(gain); gain.connect(ctx.destination);
  src.start(0, s, dur);
  mediaState.previewCtx = ctx; mediaState.previewSource = src;
});

$('shortsAudioFile')?.addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (f) await loadMediaAudio(f, f.name);
});
$('shortsVideoFile')?.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (f) loadMediaVideo(f);
});

$('btnRenderShort')?.addEventListener('click', async () => {
  const visualKind = $('visualKind').value;
  const srcVideoUrl = mediaState.mergedUrl || mediaState.videoUrl;
  if (!mediaState.audioBuffer) return alert('กรุณาอัปโหลดไฟล์เพลงก่อนค่ะ');
  if (visualKind === 'clip' && !srcVideoUrl) return alert('เลือกใช้คลิป แต่ยังไม่ได้อัปโหลดคลิปวิดีโอ (หรือเปลี่ยนแหล่งภาพเป็น "ภาพปก")');
  if (visualKind === 'image' && !selectedCoverImage?.dataUrl) return alert('เลือกใช้ภาพปก แต่ยังไม่ได้อัปโหลดรูปปกในหน้า 2');

  const s = parseFloat($('cutStartSec').value) || 0;
  const e = parseFloat($('cutEndSec').value) || 30;
  const clipDur = Math.max(2, e - s);
  const fIn = $('cutFadeInCheck').checked ? (parseFloat($('cutFadeInSec').value) || 0) : 0;
  const fOut = $('cutFadeOutCheck').checked ? (parseFloat($('cutFadeOutSec').value) || 0) : 0;
  const fitMode = $('shortsFit').value;
  const textMode = $('shortsTextMode').value;

  const progText = $('cutProgressText');
  progText.textContent = '✂️ กำลังเรนเดอร์คลิปช็อต 9:16 พร้อม Fade...';

  let mediaEl;
  if (visualKind === 'clip') {
    mediaEl = document.createElement('video');
    mediaEl.src = srcVideoUrl;
    mediaEl.muted = true;
    mediaEl.loop = true;
    await new Promise((res, rej) => { mediaEl.onloadedmetadata = res; mediaEl.onerror = rej; });
  } else {
    mediaEl = new Image();
    mediaEl.src = selectedCoverImage.dataUrl;
    await new Promise((res, rej) => { mediaEl.onload = res; mediaEl.onerror = rej; });
  }

  const cw = 720, ch = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx2d = canvas.getContext('2d');

  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const source = audioCtx.createBufferSource();
  source.buffer = mediaState.audioBuffer;
  const gain = audioCtx.createGain();
  const dest = audioCtx.createMediaStreamDestination();
  const now = audioCtx.currentTime;
  if (fIn > 0) { gain.gain.setValueAtTime(0.001, now); gain.gain.linearRampToValueAtTime(1, now + Math.min(fIn, clipDur / 2)); }
  else gain.gain.setValueAtTime(1, now);
  if (fOut > 0 && clipDur > fOut) { gain.gain.setValueAtTime(1, now + clipDur - fOut); gain.gain.linearRampToValueAtTime(0.001, now + clipDur); }
  source.connect(gain); gain.connect(dest);

  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5000000 });
  const chunks = [];
  recorder.ondataavailable = ev => { if (ev.data.size > 0) chunks.push(ev.data); };
  const done = new Promise(r => recorder.onstop = r);

  recorder.start(250);
  if (visualKind === 'clip') await mediaEl.play();
  source.start(0, s, clipDur);

  const overlayText = textMode === 'auto'
    ? ($('songTitle')?.value.trim() || $('artTitle')?.value.trim() || 'Ghosting Music')
    : (textMode === 'manual' ? ($('manualShortText')?.value.trim() || '') : '');

  const t0 = performance.now();
  function draw9x16() {
    const el = (performance.now() - t0) / 1000;
    if (el >= clipDur) { if (visualKind === 'clip') mediaEl.pause(); try { source.stop(); } catch {} recorder.stop(); return; }
    const vw = visualKind === 'clip' ? (mediaEl.videoWidth || 1280) : mediaEl.naturalWidth;
    const vh = visualKind === 'clip' ? (mediaEl.videoHeight || 720) : mediaEl.naturalHeight;
    const targetRatio = cw / ch, srcRatio = vw / vh;
    ctx2d.clearRect(0, 0, cw, ch);
    if (fitMode === 'fit') {
      ctx2d.save();
      ctx2d.filter = 'blur(24px) brightness(0.45)';
      let bsx = 0, bsy = 0, bsw = vw, bsh = vh;
      if (srcRatio > targetRatio) { bsw = vh * targetRatio; bsx = (vw - bsw) / 2; }
      else { bsh = vw / targetRatio; bsy = (vh - bsh) / 2; }
      ctx2d.drawImage(mediaEl, bsx, bsy, bsw, bsh, 0, 0, cw, ch);
      ctx2d.restore();
      const drawH = cw / srcRatio;
      ctx2d.drawImage(mediaEl, 0, (ch - drawH) / 2, cw, drawH);
    } else {
      let sx = 0, sy = 0, sw = vw, sh = vh;
      if (srcRatio > targetRatio) { sw = vh * targetRatio; sx = (vw - sw) / 2; }
      else { sh = vw / targetRatio; sy = (vh - sh) / 2; }
      ctx2d.drawImage(mediaEl, sx, sy, sw, sh, 0, 0, cw, ch);
    }
    if (overlayText) {
      ctx2d.save();
      ctx2d.font = '700 40px system-ui, Tahoma, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.fillStyle = 'rgba(0,0,0,0.65)';
      ctx2d.fillRect(40, 120, cw - 80, 74);
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fillText(overlayText.slice(0, 32), cw / 2, 170);
      ctx2d.restore();
    }
    let alpha = 0;
    if (fIn > 0 && el < fIn) alpha = 1 - (el / fIn);
    else if (fOut > 0 && el > clipDur - fOut) alpha = (el - (clipDur - fOut)) / fOut;
    if (alpha > 0) { ctx2d.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, alpha))})`; ctx2d.fillRect(0, 0, cw, ch); }
    progText.textContent = `✂️ กำลังตัดช็อต 9:16: ${Math.min(99, Math.round((el / clipDur) * 100))}%`;
    requestAnimationFrame(draw9x16);
  }
  requestAnimationFrame(draw9x16);

  await done;
  audioCtx.close();

  const shortUrl = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
  $('shortVideoPreview').src = shortUrl;
  const dl = $('downloadShortBtn');
  dl.href = shortUrl;
  dl.download = `${($('songTitle')?.value.trim() || 'Ghosting')}-Short-9x16.webm`;
  $('shortResultBox').classList.remove('hidden');
  progText.textContent = '✅ ตัดช็อต 9:16 เสร็จแล้ว!';
});
