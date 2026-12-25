const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || '';
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || '';
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'alyaman_verify_2026';

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_DB = { tickets: [], trips: [], sessions: {} };

function readDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2));
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { tickets: [], trips: [], sessions: {} }; }
}

function writeDb(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('ar-SY', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fmtDuration(ms) {
  const s = Math.max(1, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts = [];
  if (h) parts.push(`${h} ساعة`);
  if (m) parts.push(`${m} دقيقة`);
  if (sec || !parts.length) parts.push(`${sec} ثانية`);
  return parts.join(' و ');
}

async function sendWA(payload) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) return;
  await fetch(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).catch(console.error);
}

const sendText = (to, body) => sendWA({ messaging_product: 'whatsapp', to, type: 'text', text: { body } });

const sendButtons = (to, text, buttons) => sendWA({
  messaging_product: 'whatsapp',
  to,
  type: 'interactive',
  interactive: {
    type: 'button',
    body: { text },
    action: { buttons: buttons.map(b => ({ type: 'reply', reply: { id: b.id, title: b.title } })) }
  }
});

async function handleMsg(from, text, btnId) {
  const db = readDb();
  const input = (btnId || text || '').trim();
  const lower = input.toLowerCase();
  const s = db.sessions[from];

  if (input === 'menu_new' || /^(جديد|عميل جديد|تركيب)$/.test(lower)) {
    db.sessions[from] = { flow: 'new', step: 'name', data: {} };
    writeDb(db);
    return sendText(from, 'أهلاً بك في شركة اليمان 🌟\nأرسل *الاسم الكامل* من فضلك:');
  }

  if (input === 'menu_maint' || /^(صيانة|طلب صيانة|عطل)$/.test(lower)) {
    db.sessions[from] = { flow: 'maint', step: 'name', data: {} };
    writeDb(db);
    return sendText(from, 'نأسف لوجود مشكلة 🛠️\nأرسل *اسم الاشتراك* من فضلك:');
  }

  if (input === 'menu_tech' || /^(خروج|خروج فني|فني|انطلاق)$/.test(lower)) {
    db.sessions[from] = { flow: 'tech', step: 'techName', data: {} };
    writeDb(db);
    return sendText(from, '🚚 تسجيل خروج فريق الصيانة\nأرسل *اسم الفني* من فضلك:');
  }

  if (input.startsWith('finish_') || /^(انتهاء|انتهيت|خلصت)$/.test(lower)) {
    const id = input.startsWith('finish_') ? input.replace('finish_', '') : null;
    const trip = db.trips.find(t => !t.endTs && (id ? t.id === id : t.from === from));
    if (trip) {
      trip.endTs = Date.now();
      trip.duration = fmtDuration(trip.endTs - trip.startTs);
      writeDb(db);
      return sendText(from, `✅ تم انتهاء الصيانة (${trip.id})\n• الفني: ${trip.techName}\n• العنوان: ${trip.address}\n• الخروج: ${fmtTime(trip.startTs)}\n• الانتهاء: ${fmtTime(trip.endTs)}\n• *الوقت الكلي:* ${trip.duration}`);
    }
  }

  if (s && s.flow === 'new') {
    if (s.step === 'name') { s.data.name = input; s.step = 'phone'; writeDb(db); return sendText(from, 'أرسل *رقم الهاتف للتواصل*:'); }
    if (s.step === 'phone') { s.data.phone = input; s.step = 'router'; writeDb(db); return sendText(from, 'ما *نوع الراوتر* المطلوب؟ (TP-Link / MikroTik / نانو / فايبر)'); }
    if (s.step === 'router') { s.data.router = input; s.step = 'address'; writeDb(db); return sendText(from, 'أرسل *المنطقة والعنوان التفصيلي*:'); }
    if (s.step === 'address') {
      const id = 'YM-' + (1000 + db.tickets.length + 1);
      db.tickets.unshift({ id, type: 'عميل جديد', ...s.data, address: input, status: 'جديد', time: 
       delete db.sessions[from]; writeDb(db);
      return sendText(from, `✅ تم تسجيل طلبك الجديد!\n• الرقم: *${id}*\n• الاسم: ${s.data.name}\n• الراوتر: ${s.data.router}\n• العنوان: ${input}`);
    }
  }

  if (s && s.flow === 'maint') {
    if (s.step === 'name') { s.data.name = input; s.step = 'address'; writeDb(db); return sendText(from, 'أرسل *عنوان البيت والمنطقة*:'); }
    if (s.step === 'address') { s.data.address = input; s.step = 'phone'; writeDb(db); return sendText(from, 'أرسل *رقم الهاتف للتواصل*:'); }
    if (s.step === 'phone') { s.data.phone = input; s.step = 'fault'; writeDb(db); return sendText(from, 'ما *نوع العطل وحالة لمبات الراوتر*؟'); }
    if (s.step === 'fault') {
      const id = 'MT-' + (2000 + db.tickets.length + 1);
      db.tickets.unshift({ id, type: 'صيانة', ...s.data, fault: input, status: 'جديد', time: fmtTime(Date.now()) });
      delete db.sessions[from]; writeDb(db);
      return sendText(from, `✅ تم تسجيل بلاغ الصيانة!\n• الرقم: *${id}*\n• الاشتراك: ${s.data.name}\n• العنوان: ${s.data.address}\n• العطل: ${input}\n\n💡 افصل الكهرباء عن الراوتر 30 ثانية وأعد تشغيله لحين التواصل معك.`);
    }
  }

  if (s && s.flow === 'tech') {
    if (s.step === 'techName') { s.data.techName = input; s.step = 'address'; writeDb(db); return sendText(from, 'أرسل *عنوان العميل أو رقم طلب الصيانة*:'); }
    if (s.step === 'address') {
      const trip = { id: 'TR-' + (4000 + db.trips.length + 1), techName: s.data.techName, address: input, startTs: Date.now(), endTs: null, from };
      db.trips.unshift(trip); delete db.sessions[from]; writeDb(db);
      return sendButtons(from, `⏱️ بدأ عداد الصيانة (${trip.id})\n• الفني: ${trip.techName}\n• العنوان: ${trip.address}\n• وقت الخروج: ${fmtTime(trip.startTs)}\n\nعند الانتهاء اضغط الزر أو أرسل *انتهاء*:`, [
        { id: `finish_${trip.id}`, title: 'انتهاء من الصيانة' }
      ]);
    }
  }

  return sendButtons(from, 'أهلاً وسهلاً بك، معك *شركة اليمان* 🌟\nحالياً أنا مشغول، تفضل باختيار الخدمة المطلوبة:', [
    { id: 'menu_new', title: 'عميل جديد / تركيب' },
    { id: 'menu_maint', title: 'طلب صيانة' },
    { id: 'menu_tech', title: 'خروج فني صيانة' }
  ]);
}

app.get('/', (_req, res) => {
  const db = readDb();
  res.send(`<html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>شركة اليمان - بوت واتساب</title></head><body style="font-family:sans-serif;max-width:720px;margin:24px auto;padding:16px"><h2>✅ خادم بوت واتساب لشركة اليمان يعمل الآن</h2><p>الطلبات المسجلة: <b>${db.tickets.length}</b> | رحلات الصيانة: <b>${db.trips.length}</b></p><p><a href="/api/state">عرض جميع البيانات (JSON)</a></p></body></html>`);
});

app.get('/api/state', (_req, res) => res.json(readDb()));

app.get('/webhook', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === VERIFY_TOKEN) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  return res.sendStatus(403);
});

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  try {
    const msg = req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!msg) return;
    const text = msg.text?.body || '';
    const btnId = msg.interactive?.button_reply?.id || '';
    await handleMsg(msg.from, text, btnId);
  } catch (e) { console.error(e); }
});

app.listen(PORT, () => console.log('Al-Yaman Bot running on port', PORT));
       
