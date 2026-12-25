const express = require('express');
const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.WHATSAPP_TOKEN || '';
const PHONE_ID = process.env.PHONE_NUMBER_ID || '';
const VERIFY = process.env.VERIFY_TOKEN || 'alyaman_verify_2026';

const db = { tickets: [], trips: [], sessions: {} };
const fmtTime = (t) => new Date(t).toLocaleTimeString('ar-SY', { hour: '2-digit', minute: '2-digit' });
const fmtDur = (ms) => {
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
  return m ? `${m} دقيقة و ${s} ثانية` : `${s} ثانية`;
};

const sendWA = (body) => TOKEN && PHONE_ID && fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
  method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).catch(console.error);
const sendText = (to, text) => sendWA({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } });
const sendBtns = (to, text, btns) => sendWA({
  messaging_product: 'whatsapp', to, type: 'interactive',
  interactive: { type: 'button', body: { text }, action: { buttons: btns.map(([id, title]) => ({ type: 'reply', reply: { id, title } })) } }
});

app.get('/', (_, res) => res.send(`<html dir="rtl"><meta charset="utf-8"><h2>✅ بوت شركة اليمان يعمل الآن</h2><p>الطلبات: ${db.tickets.length} | رحلات الصيانة: ${db.trips.length}</p><a href="/api">عرض البيانات</a></html>`));
app.get('/api', (_, res) => res.json(db));
app.get('/webhook', (q, r) => (q.query['hub.verify_token'] === VERIFY ? r.send(q.query['hub.challenge']) : r.sendStatus(403)));

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  const msg = req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
  if (!msg) return;
  const from = msg.from, input = (msg.interactive?.button_reply?.id || msg.text?.body || '').trim();
  const s = db.sessions[from];

  if (input === 'm_new' || input === 'جديد') { db.sessions[from] = { f: 'new', d: {} }; return sendText(from, 'أهلاً بك في شركة اليمان! أرسل: الاسم، الهاتف، نوع الراوتر، المنطقة والعنوان.'); }
  if (input === 'm_mnt' || input === 'صيانة') { db.sessions[from] = { f: 'mnt', d: {} }; return sendText(from, 'طلب صيانة: أرسل اسم الاشتراك، عنوان البيت، الهاتف، ونوع العطل.'); }
  if (input === 'm_tech' || input === 'خروج') { db.sessions[from] = { f: 'tech' }; return sendText(from, 'أرسل اسم الفني والعنوان لبدء عداد الصيانة:'); }

  if (input.startsWith('end_') || input === 'انتهاء') {
    const tr = db.trips.find((t) => !t.endTs && t.from === from);
    if (tr) { tr.endTs = Date.now(); tr.duration = fmtDur(tr.endTs - tr.startTs); return sendText(from, `✅ انتهت الصيانة\nالخروج: ${fmtTime(tr.startTs)}\nالانتهاء: ${fmtTime(tr.endTs)}\nالمدة الكلية: *${tr.duration}*`); }
  }
  if (s?.f === 'new') { const id = 'YM-' + (1001 + db.tickets.length); db.tickets.unshift({ id, type: 'عميل جديد', details: input, time: fmtTime(Date.now()) }); delete db.sessions[from]; return sendText(from, `✅ تم تسجيل طلبك الجديد برقم *${id}*`); }
  if (s?.f === 'mnt') { const id = 'MT-' + (2001 + db.tickets.length); db.tickets.unshift({ id, type: 'صيانة', details: input, time: fmtTime(Date.now()) }); delete db.sessions[from]; return sendText(from, `✅ تم تسجيل بلاغ الصيانة برقم *${id}*\n💡 افصل الراوتر 30 ثانية وأعد تشغيله.`); }
  if (s?.f === 'tech') { const tr = { id: 'TR-' + (4001 + db.trips.length), info: input, startTs: Date.now(), from }; db.trips.unshift(tr); delete db.sessions[from]; return sendBtns(from, `⏱️ بدأ العداد (${fmtTime(tr.startTs)}) لـ: ${input}`, [['end_' + tr.id, 'انتهاء من الصيانة']]); }

  return sendBtns(from, 'أهلاً وسهلاً بك، معك *شركة اليمان* 🌟 كيف أساعدك؟', [['m_new', 'عميل جديد / راوتر'], ['m_mnt', 'طلب صيانة'], ['m_tech', 'خروج فني صيانة']]);
});

app.listen(PORT, () => console.log('Running on', PORT));

