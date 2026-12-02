'use strict';
/* Aren Media — müşteri, iş, görüşme ve finans takibi.
   Tüm veriler bu cihazda (localStorage) tutulur. Ayarlar > Yedek al ile JSON yedek alınır. */

const KEY = 'aren-db-v1';
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => toISO(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return toISO(d); };
const curMonth = () => today().slice(0, 7);
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const fmtMonth = p => { const [y, m] = p.split('-'); return `${MONTHS[+m - 1]} ${y}`; };
const addMonth = (p, n) => { let [y, m] = p.split('-').map(Number); m += n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${pad(m)}`; };
const fmtDate = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${+d} ${MONTHS[+m - 1].slice(0, 3)} ${y !== today().slice(0, 4) ? y : ''}`.trim(); };
const relDate = s => {
  if (!s) return '';
  const t = today();
  if (s === t) return 'Bugün';
  if (s === addDays(t, 1)) return 'Yarın';
  if (s === addDays(t, -1)) return 'Dün';
  return fmtDate(s);
};
const moneyFmt = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
const money = n => moneyFmt.format(+n || 0);
const sum = (arr, k) => arr.reduce((a, x) => a + (+x[k] || 0), 0);
/* KDV + tevkifat: base = KDV hariç tutar, kdv = oran (%), tev = '3/10' gibi */
const KDV_OPTS = [['20', '%20'], ['10', '%10'], ['1', '%1'], ['0', 'KDV yok']];
const TEV_OPTS = [['', 'Tevkifat yok'], ['2/10', '2/10'], ['3/10', '3/10'], ['4/10', '4/10'], ['5/10', '5/10'], ['7/10', '7/10'], ['9/10', '9/10']];
function tax(base, kdv, tev) {
  base = +base || 0;
  const r = (kdv === '' || kdv == null) ? 0 : (+kdv || 0) / 100;
  const [a, b] = String(tev || '').split('/').map(Number);
  const t = a && b ? a / b : 0;
  const kdvAmt = Math.round(base * r * 100) / 100;
  const tevAmt = Math.round(kdvAmt * t * 100) / 100;
  return { base, kdvAmt, total: base + kdvAmt, tevAmt, net: base + kdvAmt - tevAmt };
}
const clientNet = c => tax(c.fee, c.kdv ?? '0', c.tev).net;
function taxLine(base, kdv, tev) {
  const x = tax(base, kdv, tev);
  if (!x.base) return '';
  return `${money(x.base)} + KDV ${money(x.kdvAmt)} = ${money(x.total)}${x.tevAmt ? ` · Tevkifat −${money(x.tevAmt)}` : ''}<br><b>Hesaba yatacak: ${money(x.net)}</b>`;
}
function feeText(c) {
  if (!c.fee) return '';
  return +c.kdv ? `${money(c.fee)} + KDV` : money(c.fee);
}
const parseNum = v => {
  v = String(v ?? '').replace(/\s|₺|TL/gi, '');
  if (!v) return 0;
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  const n = parseFloat(v);
  return isFinite(n) ? n : 0;
};
const initials = s => (s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toLocaleUpperCase('tr-TR');

/* ---------------- sabitler ---------------- */
const STATUS = { aktif: ['good', 'Aktif'], aday: ['blue', 'Aday'], pasif: ['', 'Pasif'] };
const STAGES = [
  ['yeni', 'Yeni aday'],
  ['gorusme', 'Görüşülüyor'],
  ['teklif', 'Teklif verildi'],
  ['anlasma', 'Anlaşıldı'],
  ['kaybedildi', 'Kaybedildi'],
];
const STAGE_L = Object.fromEntries(STAGES);
const PRIO = [['yuksek', 'Yüksek'], ['orta', 'Orta'], ['dusuk', 'Düşük']];
const REPEAT = [['', 'Tekrar yok'], ['daily', 'Her gün'], ['weekdays', 'Hafta içi her gün'], ['weekly', 'Her hafta'], ['monthly', 'Her ay']];
const repLabel = r => (REPEAT.find(x => x[0] === r) || [])[1] || '';
function nextDue(t) {
  const base = t.due && t.due > today() ? t.due : today();
  if (t.repeat === 'monthly') { const d = new Date(base + 'T12:00:00'); d.setMonth(d.getMonth() + 1); return toISO(d); }
  if (t.repeat === 'weekly') return addDays(base, 7);
  let n = addDays(base, 1);
  if (t.repeat === 'weekdays') while ([0, 6].includes(new Date(n + 'T12:00:00').getDay())) n = addDays(n, 1);
  return n;
}
const TASK_ST = [['todo', 'Yapılacak'], ['doing', 'Devam ediyor'], ['done', 'Bitti']];
const MEET_T = [['Yüz yüze', 'Yüz yüze'], ['Telefon', 'Telefon'], ['Online', 'Online toplantı'], ['Mesaj', 'WhatsApp / Mesaj'], ['E-posta', 'E-posta']];
const EXP_CAT = ['Kira', 'Maaş', 'Yazılım / Abonelik', 'Reklam bütçesi', 'Elektrik / İnternet / Telefon', 'Vergi / SGK', 'Muhasebe', 'Ekipman', 'Ulaşım', 'Yemek', 'Diğer'];

const ic = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  msg: '<svg viewBox="0 0 24 24"><path d="M4 20l1.4-4A8 8 0 1 1 8 18.6z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  task: '<svg viewBox="0 0 24 24"><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 9l1.6 1.6L13 7.2M8 15.5h8"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M4 5h16v10H9l-5 4z"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M3 8a2 2 0 0 1 2-2h2.5l1.5-2h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><path d="M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-4v4"/><circle cx="16.5" cy="13.5" r="1.2"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 20V9M7 14l5-5 5 5M5 4h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  alert: '<svg viewBox="0 0 24 24" style="width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:2;flex-shrink:0"><path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
};

/* ---------------- veri ---------------- */
function normalize(d) {
  d = d && typeof d === 'object' ? d : {};
  for (const k of ['clients', 'tasks', 'meetings', 'invoices', 'expenses', 'debts']) if (!Array.isArray(d[k])) d[k] = [];
  d.version = 1;
  return d;
}
const SEEDS = {
  'dedinox-gunluk': d => d.clients.some(c => c.id === 'c-dedinox') && d.tasks.push({ id: 't-dedinox-gunluk', title: 'Dedinox günlük paylaşım', clientId: 'c-dedinox', due: today(), priority: 'yuksek', status: 'todo', repeat: 'daily', notes: '', createdAt: today() }),
  'limon33': d => !d.clients.some(c => /limon\s*33/i.test(c.name)) && d.clients.push({ id: 'c-limon33', name: 'Limon 33 Tantuni Restoranı', status: 'aktif', stage: 'anlasma', services: '', contact: '', phone: '', email: '', fee: 0, kdv: '20', tev: '', billingDay: 5, startDate: '', notes: 'Aylık ücret henüz girilmedi', createdAt: today() }),
  'tornado': d => {
    let c = d.clients.find(x => /tornado/i.test(x.name));
    if (!c) { c = { id: 'c-tornado', name: 'Tornado', status: 'aday', stage: 'yeni', services: 'Pazarlama araştırması', contact: '', phone: '', email: '', fee: 0, kdv: '20', tev: '', billingDay: 5, startDate: '', notes: '', createdAt: today() }; d.clients.push(c); }
    return d.tasks.push({ id: 't-tornado-arastirma', title: 'Tornado pazarlama araştırması', clientId: c.id, due: today(), priority: 'orta', status: 'todo', notes: '', createdAt: today() });
  },
  'salacak-plan-1202': d => {
    if (!d.clients.some(c => c.id === 'c-salacak')) return false;
    const T = (id, title, due, o = {}) => d.tasks.push({ id: 't-sal-' + id, title, clientId: 'c-salacak', due, priority: 'orta', status: 'todo', notes: '', createdAt: today(), ...o });
    T('video', 'Acil video: editle, onaya gönder, paylaş', '2026-12-02', { priority: 'yuksek', notes: '1. Videoyu editle (kurgu, müzik, yazı)\n2. Restorana onaya gönder\n3. Paylaşıma al' });
    T('qrmenu', 'QR kod menü hazırla', '2026-12-09', { priority: 'yuksek', notes: '1. Ürün, fiyat ve kategori listesini restorandan al\n2. Ürün fotoğraflarını hazırla (gerekirse çekim planla)\n3. Dijital menü sayfasını hazırla\n4. QR kod ve masa kartı / sticker tasarımı\n5. Restoranla kontrol et, yayına al' });
    T('reels', 'Çarşamba reels', '2026-12-09', { repeat: 'weekly', notes: 'Her çarşamba 1 reels' });
    T('post2', 'Cuma post', '2026-12-04', { repeat: 'weekly', notes: 'Her cuma 1 post' });
    T('post1', 'Pazartesi post', '2026-12-07', { repeat: 'weekly', notes: 'Her pazartesi 1 post' });
    T('reklamrapor', 'Aylık reklam raporu (geçen ay)', '2027-01-01', { repeat: 'monthly', priority: 'yuksek', notes: 'Toplam reklam harcaması, erişim, tıklama, mesaj/arama. Restorana gönder.' });
    T('sosyalrapor', 'Aylık sosyal medya raporu (geçen ay)', '2027-01-01', { repeat: 'monthly', notes: 'Takipçi artışı, erişim, etkileşim, en iyi paylaşımlar. Restorana gönder.' });
    T('satisrapor', 'Aylık menü satış raporu (geçen ay)', '2027-01-01', { repeat: 'monthly', notes: 'Restorandan kasa/adisyon satış raporunu iste. Toplam satış, en çok ve en az satan ürünler. Restoranla paylaş.' });
    return T('menuopt', 'QR menü optimizasyonu', '2027-01-05', { repeat: 'monthly', notes: 'Satış raporuna göre: az satan ürünleri öne çıkar, yan ürün önerileri ekle (içecek, tatlı, ek porsiyon). Önceki ayla karşılaştır.' });
  },
  'salacak-gunler': d => {
    const set = (id, title, due, notes) => { const t = d.tasks.find(x => x.id === 't-sal-' + id); if (t && t.status !== 'done') Object.assign(t, { title, due, notes }); };
    set('post1', 'Pazartesi post', '2026-12-07', 'Her pazartesi 1 post');
    set('reels', 'Çarşamba reels', '2026-12-09', 'Her çarşamba 1 reels');
    set('post2', 'Cuma post', '2026-12-04', 'Her cuma 1 post');
    return true;
  },
  'vadi-1202': d => {
    if (!d.clients.some(c => c.id === 'c-vadi')) return false;
    const T = (id, title, due, o = {}) => d.tasks.push({ id: 't-vadi-' + id, title, clientId: 'c-vadi', due, priority: 'orta', status: 'todo', notes: '', createdAt: today(), ...o });
    T('mail', 'E-posta hesabı aç (çok acil)', '2026-12-02', { priority: 'yuksek' });
    T('brif', 'Hüseyin Bey ile çekim brifini paylaş', '2026-12-03', { priority: 'yuksek' });
    T('pansiyon', 'Pansiyon hizmeti reklamı hazırla ve yayına al', '2026-12-05', { priority: 'yuksek', notes: '1. Reklam görseli / videosu\n2. Reklam metni ve hedef kitle\n3. Bütçe onayı\n4. Yayına al' });
    return T('web', 'Web sitesi son gelişmeleri takip et', '2026-12-04', { repeat: 'weekly', notes: 'Her hafta web sitesi çalışmasının durumunu kontrol et' });
  },
  'sege-studio': d => {
    let c = d.clients.find(x => /sege/i.test(x.name));
    if (!c) { c = { id: 'c-sege', name: 'Sege Studio', status: 'aktif', stage: 'anlasma', services: 'Logo tasarımı', contact: '', phone: '', email: '', fee: 0, kdv: '20', tev: '', billingDay: 5, startDate: '', notes: 'Ücret henüz girilmedi', createdAt: today() }; d.clients.push(c); }
    return d.tasks.push({ id: 't-sege-logo', title: 'Sege Studio logo tasarımı', clientId: c.id, due: '2026-12-09', priority: 'orta', status: 'todo', notes: '', createdAt: today() });
  },
  'guven-musluk': d => {
    let c = d.clients.find(x => /güven\s*musluk/i.test(x.name));
    if (!c) { c = { id: 'c-guvenmusluk', name: 'Güven Musluk', status: 'aktif', stage: 'anlasma', services: 'Reklam yönetimi', contact: '', phone: '', email: '', fee: 0, kdv: '20', tev: '', billingDay: 5, startDate: '', notes: 'Reklam hesapları kuruldu. Ücret henüz girilmedi.', createdAt: today() }; d.clients.push(c); }
    return d.tasks.push({ id: 't-guven-arama', title: 'Telefon araması reklamı kur ve aktif et', clientId: c.id, due: '2026-12-03', priority: 'yuksek', status: 'todo', notes: 'Reklam hesapları kuruldu.\n1. Arama hedefli kampanyayı kur (telefon numarası, bölge, bütçe)\n2. Reklam metni ve görseli\n3. Reklamları aktif et\n4. İlk günlerde gelen aramaları kontrol et', createdAt: today() });
  },
  'dedinox-haftalik': d => {
    if (!d.clients.some(c => c.id === 'c-dedinox')) return false;
    d.tasks = d.tasks.filter(t => t.id !== 't-dedinox-gunluk');
    const T = (id, title, due, notes) => d.tasks.push({ id: 't-dnx-' + id, title, clientId: 'c-dedinox', due, priority: 'orta', status: 'todo', repeat: 'weekly', notes, createdAt: today() });
    T('video', 'Dedinox çarşamba video', '2026-12-02', 'Her çarşamba 1 video');
    T('post2', 'Dedinox cuma post', '2026-12-04', 'Her cuma 1 post');
    return T('post1', 'Dedinox pazartesi post', '2026-12-07', 'Her pazartesi 1 post');
  },
  'dedinox-aylik': d => {
    if (!d.clients.some(c => c.id === 'c-dedinox')) return false;
    const T = (id, title, notes) => d.tasks.push({ id: 't-dnx-' + id, title, clientId: 'c-dedinox', due: '2027-01-01', priority: 'yuksek', status: 'todo', repeat: 'monthly', notes, createdAt: today() });
    T('reklamrapor', 'Dedinox aylık reklam raporu (geçen ay)', 'Toplam reklam harcaması, erişim, tıklama, satın alma, reklam başına satış maliyeti. Kurumsal rapor formatında hazırla, Dedinox’a gönder.');
    T('sosyalrapor', 'Dedinox aylık sosyal medya raporu (geçen ay)', 'Takipçi artışı, erişim, etkileşim, en iyi paylaşımlar (12 paylaşım: 4 video + 8 post). Kurumsal rapor formatında hazırla.');
    return T('satisrapor', 'Dedinox aylık e-ticaret satış raporu (geçen ay)', 'Shopify: sipariş sayısı, ciro, en çok satan ürünler, yarım kalan ödemeler, 3 taksit kullanımı. Kurumsal rapor formatında hazırla.');
  },
  'tavus-hali': d => {
    let c = d.clients.find(x => /tavus/i.test(x.name));
    if (!c) { c = { id: 'c-tavus', name: 'Tavus Halı', status: 'aktif', stage: 'anlasma', services: 'SEO – web sitesini Google ilk sayfaya çıkarma', contact: '', phone: '', email: '', fee: 0, kdv: '20', tev: '', billingDay: 5, startDate: '', notes: 'Hedef: web sitesini Google aramalarında ilk sayfaya çıkarmak. Ücret henüz girilmedi.', createdAt: today() }; d.clients.push(c); }
    return d.tasks.push({ id: 't-tavus-seo', title: 'Tavus Halı SEO çalışması (Google ilk sayfa)', clientId: c.id, due: '2026-12-09', priority: 'orta', status: 'todo', notes: '1. Web sitesinin mevcut durumunu incele (hız, mobil, teknik hatalar)\n2. Hedef anahtar kelimeleri belirle (ör. bölge + halı türleri)\n3. Google Search Console ve Google İşletme Profili kontrolü\n4. Sayfa başlıkları, açıklamalar ve içerik düzenlemesi\n5. Aylık sıralama takibi', createdAt: today() });
  },
  'mahmut-abi': d => !d.clients.some(x => /mahmut/i.test(x.name)) && d.clients.push({ id: 'c-mahmut', name: 'Mahmut Abi (Afrika)', status: 'aday', stage: 'yeni', services: 'Reklam', contact: 'Mahmut', phone: '', email: '', fee: 0, kdv: '20', tev: '', billingDay: 5, startDate: '', notes: 'Afrika’da iş yapıyor. Reklamlarını çıkacağız. Henüz bir iş yapılmadı, aklımızda olsun.', createdAt: today() }),
  'salacak-cekim-1203': d => d.clients.some(c => c.id === 'c-salacak') && d.tasks.push({ id: 't-salacak-cekim-1203', title: 'Salacak çekim', clientId: 'c-salacak', due: '2026-12-03', priority: 'yuksek', status: 'todo', notes: '', createdAt: today() }),
};
function runSeeds() {
  db.seeds = db.seeds || [];
  let ch = false;
  for (const k in SEEDS) if (!db.seeds.includes(k) && SEEDS[k](db)) { db.seeds.push(k); ch = true; }
  if (ch) { save(); render(); }
}
function load() {
  try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return normalize({}); }
}
let db = load();
function save(fromCloud) {
  if (!fromCloud) db.updatedAt = Date.now();
  if (!fromCloud) cloud.push();
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('Kaydedilemedi! Depolama dolu olabilir.'); }
}
const client = id => db.clients.find(c => c.id === id);
const clientName = id => client(id)?.name || '—';
const byId = (arr, id) => db[arr].find(x => x.id === id);

function invStatus(i) {
  if (i.paid) return ['good', 'Tahsil edildi'];
  if (i.dueDate && i.dueDate < today()) return ['bad', 'Gecikti'];
  return ['warn', 'Bekliyor'];
}
function monthStats(p) {
  const inv = db.invoices.filter(i => i.period === p);
  const exp = db.expenses.filter(e => !e.pending && (e.date || '').startsWith(p));
  const billed = sum(inv, 'amount');
  const collected = sum(inv.filter(i => i.paid), 'amount');
  const spent = sum(exp, 'amount');
  return {
    inv, exp, billed, collected, spent,
    pending: billed - collected,
    overdue: sum(inv.filter(i => !i.paid && i.dueDate && i.dueDate < today()), 'amount'),
    net: collected - spent,
  };
}
const openTasks = () => db.tasks.filter(t => t.status !== 'done');
const followups = () => db.meetings.filter(m => m.nextDate && !m.nextDone).sort((a, b) => a.nextDate.localeCompare(b.nextDate));

/* ---------------- durum ---------------- */
const st = { tab: 'ozet', clientId: null, month: curMonth(), taskF: 'acik', clientF: 'tumu', finF: 'fatura', debtF: 'tumu', q: '' };
try { const t = sessionStorage.getItem('aren-tab'); if (t) st.tab = t; } catch (e) {}

/* ---------------- yardımcı UI ---------------- */
let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200);
}
function badge(kind, text) { return `<span class="badge ${kind}">${esc(text)}</span>`; }
function empty(text) { return `<div class="empty">${esc(text)}</div>`; }
function header(title, sub, actions = '') {
  return `<header class="top"><div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}<h1>${esc(title)}</h1></div><div class="top-actions">${actions}</div></header>`;
}
const addBtn = act => `<button class="icon-btn primary" data-act="${act}" aria-label="Ekle">${ic.plus}</button>`;

/* ---------------- görünümler ---------------- */
function vOzet() {
  const t = today();
  // Ödemesi beklenen faturalar: gecikenler + 30 gün içinde vadesi gelenler (vadesi girilmemişler en sonda)
  const payments = db.invoices
    .filter(i => !i.paid && (!i.dueDate || i.dueDate <= addDays(t, 30)))
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
  const tasks = openTasks().filter(x => x.due && x.due <= addDays(t, 3)).sort((a, b) => a.due.localeCompare(b.due));
  const fu = followups().filter(m => m.nextDate <= addDays(t, 14));
  // Yaklaşan borçlar (30 gün) önce; gecikmiş olanlar kalabalık yapmasın diye sayıyla gösterilir.
  const debtsOpen = db.debts.filter(x => debtLeft(x) > 0 && x.due);
  const debtsLate = debtsOpen.filter(x => x.due < t).length;
  const debtsDue = debtsOpen.filter(x => x.due >= t && x.due <= addDays(t, 30)).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6);
  const now = new Date();
  const dateStr = `${now.getDate()} ${MONTHS[now.getMonth()]}, ${now.toLocaleDateString('tr-TR', { weekday: 'long' })}`;

  let backup = '';
  if (!cloud.user && db.clients.length && (!db.lastBackup || db.lastBackup < addDays(t, -7))) {
    backup = `<button class="notice" data-act="settings">${ic.alert}<span>${db.lastBackup ? 'Son yedek ' + fmtDate(db.lastBackup) + '.' : 'Henüz yedek alınmadı.'} Verilerin yalnızca bu telefonda — yedek almak için dokun.</span></button>`;
  }

  return `
  <header class="top brand">
    <div class="brand-l"><img src="icons/icon-192.png?v=2" alt="Aren Media logosu" class="logo"><div><div class="sub">${esc(dateStr)}</div><h1>Aren Media</h1></div></div>
    <div class="top-actions"><button class="icon-btn" data-act="settings" aria-label="Ayarlar">${ic.gear}</button></div>
  </header>
  ${backup}
  ${cloud.on && !cloud.user ? `<button class="notice blue" data-act="login">${ic.alert}<span>Buluta bağlı değil — giriş yapmak için dokun.</span></button>` : ''}
  <div class="quick">
    <button data-act="newClient">${ic.user}Müşteri</button>
    <button data-act="newTask">${ic.task}İş</button>
    <button data-act="newMeeting">${ic.chat}Görüşme</button>
    <button data-act="uploadReceipt">${ic.camera}Fiş</button>
  </div>

  <h2 class="sec">Yapılacak işler <button data-act="go" data-tab="isler">Tümü</button></h2>
  <div class="list">${tasks.length ? tasks.map(taskRow).join('') : empty('Önümüzdeki 3 gün için iş yok')}</div>

  <h2 class="sec">Firmalardan gelecek ödemeler <button data-act="go" data-tab="finans">Tümü</button></h2>
  <div class="list">${payments.length ? payments.map(i => invRow(i)).join('') : empty('Bekleyen tahsilat yok')}</div>

  ${debtTotal() ? `<button class="card debtsum" data-act="go" data-tab="borclar"><span>Toplam borcun${debtsLate ? ` <small style="color:var(--ink-2)">· ${debtsLate} kalemin vadesi geçmiş</small>` : ''}</span><b>${money(debtTotal())}</b></button>` : ''}
  ${debtsDue.length ? `<h2 class="sec">Yaklaşan borç ödemeleri <button data-act="go" data-tab="borclar">Tümü</button></h2>
  <div class="list">${debtsDue.map(debtRow).join('')}</div>` : ''}

  <h2 class="sec">Takip edilecek görüşmeler <button data-act="go" data-tab="gorusmeler">Tümü</button></h2>
  <div class="list">${fu.length ? fu.map(followRow).join('') : empty('Planlanmış takip yok')}</div>
  `;
}

function vMusteriler() {
  const counts = { tumu: db.clients.length, aktif: 0, aday: 0, pasif: 0 };
  db.clients.forEach(c => counts[c.status] = (counts[c.status] || 0) + 1);
  const monthly = db.clients.filter(c => c.status === 'aktif').reduce((a, c) => a + clientNet(c), 0);
  return `
  ${header('Müşteriler', `${counts.aktif} aktif · aylık ${money(monthly)}`, addBtn('newClient'))}
  <input class="search" type="search" placeholder="Ara: isim, yetkili, telefon…" value="${esc(st.q)}" data-input="q" autocomplete="off">
  <div class="chips">
    ${[['tumu', 'Tümü'], ['aktif', 'Aktif'], ['aday', 'Aday'], ['pasif', 'Pasif']].map(([k, l]) =>
      `<button class="chip ${st.clientF === k ? 'on' : ''}" data-act="clientF" data-v="${k}">${l}<span class="n">${counts[k] || 0}</span></button>`).join('')}
  </div>
  <div class="list" id="clist">${clientList()}</div>`;
}
function clientList() {
  const q = st.q.trim().toLocaleLowerCase('tr-TR');
  const list = db.clients
    .filter(c => st.clientF === 'tumu' || c.status === st.clientF)
    .filter(c => !q || [c.name, c.contact, c.phone, c.email, c.services].join(' ').toLocaleLowerCase('tr-TR').includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  if (!list.length) return empty(db.clients.length ? 'Sonuç yok' : 'Henüz müşteri yok. Sağ üstteki + ile ekle.');
  return list.map(c => {
    const ot = db.tasks.filter(t => t.clientId === c.id && t.status !== 'done').length;
    const unpaid = db.invoices.filter(i => i.clientId === c.id && !i.paid);
    const late = unpaid.some(i => i.dueDate && i.dueDate < today());
    const [k, l] = STATUS[c.status] || STATUS.aktif;
    const sub = c.status === 'aday' ? (STAGE_L[c.stage] || 'Yeni aday') : [c.contact, c.services].filter(Boolean).join(' · ') || '—';
    return `<button class="row" data-act="openClient" data-id="${c.id}">
      <div class="avatar">${esc(initials(c.name))}</div>
      <div class="main"><div class="t">${esc(c.name)}</div><div class="s">${esc(sub)}${ot ? ` · ${ot} açık iş` : ''}</div></div>
      <div class="end">${c.fee ? `<span class="amt">${money(clientNet(c))}</span>` : ''}${late ? badge('bad', 'Ödeme gecikti') : unpaid.length ? badge('warn', unpaid.length + ' bekleyen') : badge(k, l)}</div>
    </button>`;
  }).join('');
}

function vClient() {
  const c = client(st.clientId);
  if (!c) { st.clientId = null; return views[st.tab](); }
  const tasks = db.tasks.filter(t => t.clientId === c.id).sort(taskSort);
  const meets = db.meetings.filter(m => m.clientId === c.id).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const invs = db.invoices.filter(i => i.clientId === c.id).sort((a, b) => b.period.localeCompare(a.period));
  const paid = sum(invs.filter(i => i.paid), 'amount');
  const open = sum(invs.filter(i => !i.paid), 'amount');
  const [k, l] = STATUS[c.status] || STATUS.aktif;
  const tel = (c.phone || '').replace(/[^\d+]/g, '');
  let wa = tel.replace(/^\+/, '');
  if (wa.startsWith('0')) wa = '9' + wa; else if (wa.length === 10) wa = '90' + wa;

  return `
  <button class="back" data-act="back">${ic.back}${esc(tabTitle(st.tab))}</button>
  <div class="card hero">
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
      <h1>${esc(c.name)}</h1>
      <button class="icon-btn" data-act="editClient" data-id="${c.id}" aria-label="Düzenle">${ic.edit}</button>
    </div>
    <div class="meta">${badge(k, l)}${c.stage ? badge('accent', STAGE_L[c.stage]) : ''}${c.services ? badge('', c.services) : ''}</div>
    <div class="contact">
      <a class="${tel ? '' : 'off'}" href="tel:${esc(tel)}">${ic.phone}Ara</a>
      <a class="${tel ? '' : 'off'}" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">${ic.msg}WhatsApp</a>
      <a class="${c.email ? '' : 'off'}" href="mailto:${esc(c.email || '')}">${ic.mail}E-posta</a>
    </div>
    <div class="facts">
      <div><div class="l">Yetkili</div><div class="v">${esc(c.contact || '—')}</div></div>
      <div><div class="l">Aylık ücret</div><div class="v">${c.fee ? feeText(c) : '—'}</div></div>
      ${c.fee && clientNet(c) !== +c.fee ? `<div><div class="l">Hesaba yatan / ay</div><div class="v">${money(clientNet(c))}</div></div>
      <div><div class="l">Ödeme günü</div><div class="v">${c.billingDay ? 'Ayın ' + c.billingDay + '’i' : '—'}</div></div>` : ''}
      <div><div class="l">Tahsil edilen (toplam)</div><div class="v" style="color:var(--good)">${money(paid)}</div></div>
      <div><div class="l">Bekleyen alacak</div><div class="v" style="color:${open ? 'var(--warn)' : 'inherit'}">${money(open)}</div></div>
    </div>
    ${c.notes ? `<div class="notes">${esc(c.notes)}</div>` : ''}
  </div>

  <h2 class="sec">Görüşmeler <button data-act="newMeeting" data-client="${c.id}">+ Ekle</button></h2>
  <div class="list timeline">${meets.length ? meets.map(m => meetRow(m, false)).join('') : empty('Görüşme kaydı yok')}</div>

  <h2 class="sec">İşler <button data-act="newTask" data-client="${c.id}">+ Ekle</button></h2>
  <div class="list">${tasks.length ? tasks.map(taskRow).join('') : empty('İş yok')}</div>

  <h2 class="sec">Faturalar <button data-act="newInvoice" data-client="${c.id}">+ Ekle</button></h2>
  <div class="list">${invs.length ? invs.map(i => invRow(i, true)).join('') : empty('Fatura yok')}</div>
  `;
}

const taskSort = (a, b) => (a.status === 'done') - (b.status === 'done') || (a.due || '9999').localeCompare(b.due || '9999') || PRIO.findIndex(p => p[0] === a.priority) - PRIO.findIndex(p => p[0] === b.priority);
function taskRow(t) {
  const done = t.status === 'done';
  const late = !done && t.due && t.due < today();
  const sub = [t.clientId ? clientName(t.clientId) : '', t.repeat ? '🔁 ' + repLabel(t.repeat) : '', t.status === 'doing' ? 'Devam ediyor' : ''].filter(Boolean).join(' · ');
  return `<div class="row ${done ? 'done' : ''}">
    <button class="check ${done ? 'on' : ''}" data-act="toggleTask" data-id="${t.id}" aria-label="Tamamlandı">${ic.check}</button>
    <button class="main" style="text-align:left" data-act="editTask" data-id="${t.id}">
      <div class="t">${esc(t.title)}</div>
      ${sub ? `<div class="s">${esc(sub)}</div>` : ''}
    </button>
    <div class="end">${t.due ? `<span class="badge ${late ? 'bad' : t.due === today() ? 'warn' : ''}">${esc(relDate(t.due))}</span>` : ''}<span class="dot ${t.priority || 'orta'}" title="Öncelik"></span></div>
  </div>`;
}
function vIsler() {
  const t = today();
  const all = db.tasks;
  const f = {
    acik: x => x.status !== 'done',
    bugun: x => x.status !== 'done' && x.due && x.due <= t,
    hafta: x => x.status !== 'done' && x.due && x.due <= addDays(t, 7),
    biten: x => x.status === 'done',
  };
  const n = k => all.filter(f[k]).length;
  const list = all.filter(f[st.taskF]).sort(taskSort);
  const doing = list.filter(x => x.status === 'doing');
  const rest = list.filter(x => x.status !== 'doing');
  return `
  ${header('İşler', `${n('acik')} açık iş`, addBtn('newTask'))}
  <div class="chips">
    ${[['acik', 'Açık'], ['bugun', 'Bugün / geciken'], ['hafta', 'Bu hafta'], ['biten', 'Biten']].map(([k, l]) =>
      `<button class="chip ${st.taskF === k ? 'on' : ''}" data-act="taskF" data-v="${k}">${l}<span class="n">${n(k)}</span></button>`).join('')}
  </div>
  ${doing.length && st.taskF !== 'biten' ? `<h2 class="sec" style="margin-top:6px">Devam eden</h2><div class="list">${doing.map(taskRow).join('')}</div><h2 class="sec">Sıradaki</h2>` : ''}
  <div class="list">${rest.length ? rest.map(taskRow).join('') : empty(all.length ? 'Bu filtrede iş yok' : 'Henüz iş yok. + ile ekle.')}</div>`;
}

function meetRow(m, showClient = true) {
  const next = m.nextStep || m.nextDate;
  return `<button class="row" data-act="editMeeting" data-id="${m.id}">
    <div class="main">
      <div class="when">${esc(relDate(m.date))}${m.time ? ' ' + esc(m.time) : ''} · ${esc(m.type || '')}</div>
      ${showClient ? `<div class="t">${esc(clientName(m.clientId))}</div>` : ''}
      <div class="s wrap">${esc(m.summary)}</div>
      ${next ? `<div class="next">→ ${esc(m.nextStep || 'Takip')}${m.nextDate ? ' · ' + esc(relDate(m.nextDate)) : ''}${m.nextDone ? ' ✓' : ''}</div>` : ''}
    </div>
  </button>`;
}
function followRow(m) {
  const late = m.nextDate < today();
  return `<div class="row">
    <button class="main" style="text-align:left" data-act="openClient" data-id="${m.clientId}">
      <div class="t">${esc(clientName(m.clientId))}</div>
      <div class="s">${esc(m.nextStep || 'Takip görüşmesi')}</div>
    </button>
    <div class="end"><span class="badge ${late ? 'bad' : m.nextDate === today() ? 'warn' : ''}">${esc(relDate(m.nextDate))}</span>
    <button class="paybtn" data-act="followDone" data-id="${m.id}">Yapıldı</button></div>
  </div>`;
}
function vGorusmeler() {
  const prospects = db.clients.filter(c => c.status === 'aday');
  const cols = STAGES.filter(s => !['anlasma'].includes(s[0]));
  const lastMeet = cid => db.meetings.filter(m => m.clientId === cid).sort((a, b) => b.date.localeCompare(a.date))[0];
  const fu = followups();
  const recent = [...db.meetings].sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).slice(0, 20);
  return `
  ${header('Görüşmeler', `${prospects.length} aday · ${fu.length} takip`, addBtn('newMeeting'))}
  <h2 class="sec" style="margin-top:4px">Satış süreci <button data-act="newProspect">+ Aday</button></h2>
  <div class="pipe">
    ${cols.map(([k, l]) => {
      const items = prospects.filter(c => (c.stage || 'yeni') === k);
      return `<div class="col"><h3>${l}<span>${items.length}</span></h3>
        ${items.length ? items.map(c => {
          const lm = lastMeet(c.id);
          const idx = STAGES.findIndex(s => s[0] === k);
          return `<div class="pcard">
            <button style="text-align:left;width:100%" data-act="openClient" data-id="${c.id}">
              <div class="t">${esc(c.name)}</div>
              <div class="s">${lm ? 'Son görüşme: ' + esc(relDate(lm.date)) : 'Görüşme yok'}${c.fee ? ' · ' + money(clientNet(c)) + '/ay' : ''}</div>
            </button>
            <div class="acts">
              <button data-act="newMeeting" data-client="${c.id}">+ Görüşme</button>
              ${k !== 'kaybedildi' ? `<button data-act="stage" data-id="${c.id}" data-v="${STAGES[idx + 1][0]}">${idx === 2 ? 'Anlaşıldı ✓' : 'İlerlet →'}</button>` : `<button data-act="stage" data-id="${c.id}" data-v="gorusme">Tekrar dene</button>`}
            </div>
          </div>`;
        }).join('') : empty('Boş')}
      </div>`;
    }).join('')}
  </div>

  <h2 class="sec">Takip edilecekler</h2>
  <div class="list">${fu.length ? fu.map(followRow).join('') : empty('Planlanmış takip yok')}</div>

  <h2 class="sec">Son görüşmeler</h2>
  <div class="list timeline">${recent.length ? recent.map(m => meetRow(m)).join('') : empty('Henüz görüşme kaydı yok')}</div>`;
}

function invRow(i, showPeriod = false) {
  const [k, l] = invStatus(i);
  const sub = showPeriod
    ? `${fmtMonth(i.period)}${i.no ? ' · No ' + i.no : ''}`
    : (i.paid ? `Para geldi: ${fmtDate(i.paidDate)}` : i.dueDate ? `Son ödeme: ${fmtDate(i.dueDate)}` : 'Vade girilmedi');
  return `<div class="row">
    <button class="main" style="text-align:left" data-act="editInvoice" data-id="${i.id}">
      <div class="t">${esc(showPeriod ? (i.note || 'Fatura') : clientName(i.clientId))}</div>
      <div class="s">${esc(sub)} ${badge(k, l)}</div>
    </button>
    <div class="end"><span class="amt">${money(i.amount)}</span>
    <button class="paybtn ${i.paid ? 'undo' : ''}" data-act="togglePaid" data-id="${i.id}">${i.paid ? 'Geri al' : 'Geldi olarak işaretle'}</button></div>
  </div>`;
}
function vFinans() {
  const p = st.month;
  const s = monthStats(p);
  const allOpen = db.invoices.filter(i => !i.paid);
  const prevOpen = allOpen.filter(i => i.period < p);
  let body;
  if (st.finF === 'fatura') {
    const inv = [...s.inv].sort((a, b) => a.paid - b.paid || (a.dueDate || '').localeCompare(b.dueDate || ''));
    body = `
    <div class="btn-row">
      <button class="btn soft" data-act="genInvoices">Aylık faturaları oluştur</button>
      <button class="btn" data-act="newInvoice">+ Tek fatura</button>
    </div>
    <div class="list">${inv.length ? inv.map(i => invRow(i)).join('') : empty('Bu ay fatura yok. “Aylık faturaları oluştur” aktif müşterilerin aylık ücretinden fatura açar.')}</div>
    ${prevOpen.length ? `<h2 class="sec">Önceki aylardan ödenmemiş · ${money(sum(prevOpen, 'amount'))}</h2>
    <div class="list">${prevOpen.sort((a, b) => a.period.localeCompare(b.period)).map(i => invRow(i)).join('')}</div>` : ''}`;
  } else {
    const byCat = {};
    s.exp.forEach(e => byCat[e.category || 'Diğer'] = (byCat[e.category || 'Diğer'] || 0) + (+e.amount || 0));
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const max = cats[0]?.[1] || 1;
    const exp = [...s.exp].sort((a, b) => b.date.localeCompare(a.date));
    const pend = pendingReceipts();
    body = `
    <div class="btn-row one"><button class="btn primary" data-act="uploadReceipt">📷 Fiş yükle</button></div>
    ${pend.length ? `<h2 class="sec" style="margin-top:4px">İşlenecek fişler · ${pend.length}</h2>
    <div class="receipts">${pend.map(e => `<button class="rcard" data-act="editExpense" data-id="${e.id}">
      <div class="ph">${e.receiptType === 'pdf' ? '<span>PDF</span>' : `<img alt="Fiş" data-rid="${esc(e.receiptId)}">`}</div>
      <div class="cap">${esc(relDate(e.date))} · <b style="color:var(--accent)">İşle</b></div></button>`).join('')}</div>` : ''}
    <div class="btn-row">
      <button class="btn soft" data-act="copyRecurring">Sabit giderleri ekle</button>
      <button class="btn" data-act="newExpense">+ Gider</button>
    </div>
    ${cats.length ? `<div class="card bars">${cats.map(([c, v]) => `<div class="bar"><div class="top2"><span>${esc(c)}</span><b>${money(v)}</b></div><div class="track"><i style="width:${(v / max) * 100}%"></i></div></div>`).join('')}</div><h2 class="sec">Kalemler</h2>` : ''}
    <div class="list">${exp.length ? exp.map(e => `<button class="row" data-act="editExpense" data-id="${e.id}">
      <div class="main"><div class="t">${esc(e.title)}</div><div class="s">${esc(e.category || 'Diğer')} · ${esc(relDate(e.date))}${e.recurring ? ' · Her ay' : ''}${e.receiptId ? ' · 📎 Fiş' : ''}</div></div>
      <div class="end"><span class="amt" style="color:var(--bad)">−${money(e.amount)}</span></div></button>`).join('') : empty('Bu ay gider yok. “Sabit giderleri ekle” önceki aylarda “Her ay tekrarlar” işaretli giderleri bu aya kopyalar.')}</div>`;
  }
  return `
  ${header('Finans', `Toplam bekleyen alacak ${money(sum(allOpen, 'amount'))}`, addBtn(st.finF === 'fatura' ? 'newInvoice' : 'newExpense'))}
  <div class="monthnav">
    <button data-act="month" data-v="-1" aria-label="Önceki ay">${ic.left}</button>
    <b>${esc(fmtMonth(p))}</b>
    <button data-act="month" data-v="1" aria-label="Sonraki ay">${ic.right}</button>
  </div>
  <div class="kpis" style="margin-bottom:14px">
    <div class="card kpi good"><div class="l">Tahsil edilen</div><div class="v">${money(s.collected)}</div><div class="h">${money(s.billed)} kesildi</div></div>
    <div class="card kpi ${s.overdue ? 'bad' : 'warn'}"><div class="l">Bekleyen</div><div class="v">${money(s.pending)}</div><div class="h">${s.overdue ? money(s.overdue) + ' gecikmiş' : 'gecikme yok'}</div></div>
    <div class="card kpi bad"><div class="l">Giderler</div><div class="v">${money(s.spent)}</div></div>
    <div class="card kpi ${s.net >= 0 ? 'good' : 'bad'}"><div class="l">Net</div><div class="v">${money(s.net)}</div></div>
  </div>
  <button class="btn block" data-act="accountant" data-v="${p}" style="margin-bottom:14px;justify-content:space-between">
    <span>📤 Mali müşavire gönder</span>${db.accSent?.[p] ? badge('good', 'Gönderildi ' + fmtDate(db.accSent[p])) : badge('', 'Gönderilmedi')}
  </button>
  <div class="seg">
    <button class="${st.finF === 'fatura' ? 'on' : ''}" data-act="finF" data-v="fatura">Faturalar · ${s.inv.length}</button>
    <button class="${st.finF === 'gider' ? 'on' : ''}" data-act="finF" data-v="gider">Giderler · ${s.exp.length}</button>
  </div>
  ${body}`;
}

/* ---------------- borçlar (kişi ve şahıslara) ---------------- */
const debtPaid = x => sum(x.payments || [], 'amount');
const debtLeft = x => Math.max(0, (+x.amount || 0) - debtPaid(x));
const debtTotal = () => db.debts.reduce((a, x) => a + debtLeft(x), 0);
// Borç türleri: eski kayıtlarda tür yoksa "kişi / şahıs" sayılır.
const DEBT_CAT = [['kisi', 'Kişi / şahıs'], ['vergi', 'Şirket vergileri'], ['trafik', 'Trafik cezaları'], ['mtv', 'Motorlu Taşıtlar Vergisi'], ['gecis', 'Köprü / otoyol geçişleri'], ['kyk', 'KYK borcu'], ['icra', 'İcra dosyaları'], ['diger', 'Diğer']];
const DEBT_CAT_L = Object.fromEntries(DEBT_CAT);
const debtCat = x => x.cat || 'kisi';
const DEBT_SCOPE = [['', 'Belirtilmedi'], ['sirket', 'Şirket borcu'], ['kisisel', 'Kişisel borç']];
const DEBT_F = [
  ['tumu', 'Tümü', () => true],
  ['sirket', 'Şirket', x => x.scope === 'sirket'],
  ['kisisel', 'Kişisel', x => x.scope === 'kisisel'],
  ['arac', 'Araç', x => !!x.plate],
  ['kisi', 'Kişiler', x => debtCat(x) === 'kisi'],
];
// Bu türlerde borç varken araç muayeneye alınmaz (icra hariç).
const MUAYENE_CATS = ['trafik', 'mtv', 'gecis'];
function debtRow(x) {
  const left = debtLeft(x), done = left <= 0, paid = debtPaid(x);
  const late = !done && x.due && x.due < today();
  const kurum = debtCat(x) !== 'kisi' && x.note;
  const split = x.principal != null && !paid ? `asıl ${money(x.principal)} + ${debtCat(x) === 'icra' ? 'masraf' : 'gecikme/ceza'} ${money(x.penalty)}` : '';
  const sub = [kurum ? x.person : x.note, x.plate, split, paid && !done ? `${money(paid)} ödendi` : '', done && x.payments?.length ? 'Kapandı ' + relDate(x.payments[x.payments.length - 1].date) : ''].filter(Boolean).join(' · ');
  return `<div class="row ${done ? 'done' : ''}">
    <button class="main" style="text-align:left" data-act="editDebt" data-id="${x.id}">
      <div class="t">${esc(kurum ? x.note : x.person)}</div>
      <div class="s">${!done && x.due ? `<span class="badge ${late ? 'bad' : x.due <= addDays(today(), 7) ? 'warn' : ''}">${esc(relDate(x.due))}</span> ` : ''}${esc(sub)}</div>
    </button>
    <div class="end"><span class="amt" style="${done ? '' : 'color:var(--bad)'}">${money(done ? x.amount : left)}</span>
    ${done ? '' : `<button class="paybtn" data-act="payDebt" data-id="${x.id}">Öde</button>`}</div>
  </div>`;
}
const kvRow = (k, v, strong) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:3px 0"><span>${k}</span>${strong ? `<b style="color:var(--bad)">${v}</b>` : `<b>${v}</b>`}</div>`;
function vBorclar() {
  const t = today();
  const allOpen = db.debts.filter(x => debtLeft(x) > 0);
  const flt = (DEBT_F.find(f => f[0] === st.debtF) || DEBT_F[0])[2];
  const open = allOpen.filter(flt).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const closed = db.debts.filter(x => debtLeft(x) <= 0 && flt(x)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const left = arr => arr.reduce((a, x) => a + debtLeft(x), 0);
  const total = left(allOpen);
  const sirket = left(allOpen.filter(x => x.scope === 'sirket')), kisisel = left(allOpen.filter(x => x.scope === 'kisisel'));
  const other = total - sirket - kisisel;

  // Özet kartı: şirket / kişisel ayrımı
  const summary = allOpen.length ? `<div class="card" style="padding:12px 14px;margin-bottom:14px">
    ${sirket ? kvRow('Şirket borçları', money(sirket)) : ''}${kisisel ? kvRow('Kişisel borçlar', money(kisisel)) : ''}${other && (sirket || kisisel) ? kvRow('Diğer', money(other)) : ''}
    <div style="border-top:1px solid var(--line);margin-top:6px;padding-top:6px">${kvRow('Toplam', money(total), true)}</div></div>` : '';

  // Araç muayenesi: plaka başına muayeneye engel borçlar
  const plates = {};
  allOpen.filter(x => x.plate && MUAYENE_CATS.includes(debtCat(x))).forEach(x => { (plates[x.plate] = plates[x.plate] || []).push(x); });
  const muayene = Object.entries(plates).map(([p, arr]) => {
    const soon = arr.filter(x => x.due && x.due >= t && x.due <= addDays(t, 10));
    return `<div class="card" style="padding:12px 14px;margin-bottom:14px">
      <div style="font-weight:700;margin-bottom:4px">${esc(p)} · muayene için ödenmesi gereken</div>
      ${MUAYENE_CATS.map(c => { const v = left(arr.filter(x => debtCat(x) === c)); return v ? kvRow(esc(DEBT_CAT_L[c]), money(v)) : ''; }).join('')}
      <div style="border-top:1px solid var(--line);margin-top:6px;padding-top:6px">${kvRow('Toplam', money(left(arr)), true)}</div>
      ${soon.length ? `<div class="help" style="margin-top:8px">⚠️ ${money(left(soon))} cezasız ödenebilir — son gün ${esc(fmtDate(soon.map(x => x.due).sort()[0]))}. Geç kalırsa ceza eklenir.</div>` : ''}
    </div>`;
  }).join('');

  // Açık borçlar türe göre gruplu
  const groups = DEBT_CAT.map(([k, l]) => [l, open.filter(x => debtCat(x) === k)]).filter(g => g[1].length);
  const counts = Object.fromEntries(DEBT_F.map(([k, , f]) => [k, allOpen.filter(f).length]));
  return `
  ${header('Borçlar', allOpen.length ? `Toplam kalan borç ${money(total)}` : 'Kişi, kurum ve devlete olan borçlar', addBtn('newDebt'))}
  ${summary}
  ${st.debtF === 'tumu' || st.debtF === 'arac' || st.debtF === 'kisisel' ? muayene : ''}
  ${allOpen.length ? `<div class="chips">${DEBT_F.filter(([k]) => k === 'tumu' || counts[k]).map(([k, l]) =>
    `<button class="chip ${st.debtF === k ? 'on' : ''}" data-act="debtF" data-v="${k}">${l}<span class="n">${counts[k]}</span></button>`).join('')}</div>` : ''}
  ${groups.length ? groups.map(([l, arr]) => `<h2 class="sec" style="margin-top:6px">${esc(l)} <span style="font-weight:600;color:var(--ink-2)">${money(left(arr))}</span></h2>
  <div class="list">${arr.map(debtRow).join('')}</div>`).join('') : `<div class="list">${empty('Açık borç yok. + ile ekle.')}</div>`}
  ${closed.length ? `<h2 class="sec">Kapanan borçlar</h2><div class="list">${closed.map(debtRow).join('')}</div>` : ''}`;
}
function debtForm(x) {
  const isNew = !x;
  const pays = x?.payments || [];
  const hist = pays.length ? `<div class="card" style="padding:12px 14px;margin-bottom:14px"><div style="font-weight:700;margin-bottom:6px">Yapılan ödemeler</div>${pays.map((p, i) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0"><span>${esc(fmtDate(p.date))}</span><span><b>${money(p.amount)}</b> <button type="button" class="link" data-delpay="${i}" style="color:var(--bad);margin-left:8px">Sil</button></span></div>`).join('')}<div style="display:flex;justify-content:space-between;border-top:1px solid var(--line);margin-top:6px;padding-top:6px"><span>Kalan</span><b>${money(debtLeft(x))}</b></div></div>` : '';
  const ov = formSheet({
    title: isNew ? 'Yeni borç' : 'Borcu düzenle',
    data: x || { date: today() },
    topHTML: hist,
    fields: [
      { type: 'row', fields: [
        { name: 'cat', label: 'Borç türü', type: 'select', options: DEBT_CAT, def: 'kisi' },
        { name: 'scope', label: 'Kimin borcu', type: 'select', options: DEBT_SCOPE },
      ] },
      { name: 'person', label: 'Kime borçlusun', req: true, ph: 'Ad Soyad veya kurum (örn. Üsküdar Vergi Dairesi)' },
      { type: 'row', fields: [
        { name: 'amount', label: 'Borç tutarı (₺)', type: 'money', req: true },
        { name: 'date', label: 'Alındığı tarih', type: 'date' },
      ] },
      { name: 'due', label: 'Son ödeme / vade tarihi', type: 'date', hint: 'İsteğe bağlı; yaklaşınca Özet’te görünür' },
      { name: 'note', label: 'Açıklama', ph: 'Örn. KDV 2026/09 veya ekipman için borç' },
      { type: 'row', fields: [
        { name: 'plate', label: 'Araç plakası', ph: 'Varsa, örn. 34ABC123' },
        { name: 'ref', label: 'Belge / dosya no', ph: 'İsteğe bağlı' },
      ] },
      CAL_FIELD('Geri ödeme gününde iPhone Takvimi hatırlatır'),
    ],
    onSave(o) {
      const cal = o.cal; delete o.cal;
      let rec = x, msg = 'Kaydedildi';
      o.plate = (o.plate || '').toLocaleUpperCase('tr-TR').replace(/\s+/g, '');
      if (isNew) { rec = { id: uid(), payments: [], ...o }; db.debts.push(rec); msg = 'Borç eklendi'; }
      else Object.assign(x, o);
      if (cal) msg = (rec.due ? calendarAdd([calDebt(rec)]) : 'Takvim için geri ödeme tarihi gir') || msg;
      return msg;
    },
    onDelete: isNew ? null : () => { db.debts = db.debts.filter(y => y.id !== x.id); },
    deleteMsg: 'Bu borç kaydı ve ödemeleri silinsin mi?',
  });
  ov.querySelectorAll('[data-delpay]').forEach(b => b.addEventListener('click', () => {
    if (!confirm('Bu ödeme silinsin mi?')) return;
    x.payments.splice(+b.dataset.delpay, 1); save(); closeSheet(); render(); debtForm(x);
  }));
}
function payDebtForm(x) {
  formSheet({
    title: 'Ödeme yap',
    data: { amount: debtLeft(x), date: today() },
    topHTML: `<div class="help" style="margin-bottom:12px"><b>${esc(x.person)}</b> · kalan borç ${money(debtLeft(x))}. Kısmi ödeme yapıyorsan tutarı değiştir.</div>`,
    fields: [
      { type: 'row', fields: [
        { name: 'amount', label: 'Ödenen tutar (₺)', type: 'money', req: true },
        { name: 'date', label: 'Tarih', type: 'date' },
      ] },
    ],
    onSave(o) {
      x.payments = x.payments || [];
      x.payments.push({ amount: o.amount, date: o.date || today() });
      return debtLeft(x) > 0 ? `${money(o.amount)} ödendi · kalan ${money(debtLeft(x))}` : 'Borç kapandı ✓';
    },
  });
}

const views = { ozet: vOzet, musteriler: vMusteriler, isler: vIsler, gorusmeler: vGorusmeler, borclar: vBorclar, finans: vFinans };
const tabTitle = t => ({ ozet: 'Özet', musteriler: 'Müşteriler', isler: 'İşler', gorusmeler: 'Görüşmeler', borclar: 'Borçlar', finans: 'Finans' }[t]);

function render() {
  $('#main').innerHTML = st.clientId ? vClient() : views[st.tab]();
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
  try { sessionStorage.setItem('aren-tab', st.tab); } catch (e) {}
  updateBadge();
  hydrate($('#main'));
}

/* ---------------- form / sheet ---------------- */
function openSheet(html) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="overlay"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  const ov = root.firstElementChild;
  ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) closeSheet(); });
  
  return ov;
}
function closeSheet() { $('#sheet-root').innerHTML = '';  }

const clientOpts = (emptyLabel) => [...(emptyLabel ? [['', emptyLabel]] : [['', 'Müşteri seç…']]),
  ...[...db.clients].sort((a, b) => a.name.localeCompare(b.name, 'tr')).map(c => [c.id, c.name + (c.status === 'aday' ? ' (aday)' : '')])];

function fieldHTML(f, v) {
  if (f.type === 'row') return `<div class="two">${f.fields.map(x => fieldHTML(x, f.data?.[x.name])).join('')}</div>`;
  if (f.type === 'calc') return `<div class="taxcalc" data-calc="${f.calc.join(',')}"></div>`;
  const id = 'f_' + f.name;
  const val = v ?? f.def ?? '';
  const hint = f.hint ? `<div class="hint">${esc(f.hint)}</div>` : '';
  if (f.type === 'toggle') {
    return `<div class="field toggle"><label for="${id}">${esc(f.label)}</label><span class="switch"><input type="checkbox" id="${id}" name="${f.name}" ${val ? 'checked' : ''}><span></span></span></div>${hint}`;
  }
  let input;
  if (f.type === 'select') {
    input = `<select id="${id}" name="${f.name}">${f.options.map(o => {
      const [ov, ol] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(ov)}" ${String(ov) === String(val) ? 'selected' : ''}>${esc(ol)}</option>`;
    }).join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea id="${id}" name="${f.name}" placeholder="${esc(f.ph || '')}">${esc(val)}</textarea>`;
  } else if (f.type === 'money') {
    input = `<input id="${id}" name="${f.name}" type="text" inputmode="decimal" placeholder="${esc(f.ph || '0')}" value="${val ? esc(String(val).replace('.', ',')) : ''}">`;
  } else {
    const extra = f.type === 'tel' ? 'inputmode="tel" autocomplete="tel"' : f.type === 'email' ? 'inputmode="email" autocomplete="email" autocapitalize="off"' : f.type === 'int' ? 'inputmode="numeric" pattern="[0-9]*"' : '';
    input = `<input id="${id}" name="${f.name}" type="${f.type === 'int' ? 'text' : (f.type || 'text')}" ${extra} placeholder="${esc(f.ph || '')}" value="${esc(val)}">`;
  }
  return `<div class="field ${f.req ? 'req' : ''}"><label for="${id}">${esc(f.label)}</label>${input}${hint}</div>`;
}
function flatFields(fields) { return fields.flatMap(f => f.type === 'row' ? f.fields : f.type === 'calc' ? [] : [f]); }

function formSheet({ title, fields, data = {}, onSave, onDelete, deleteMsg, topHTML = '' }) {
  fields.forEach(f => { if (f.type === 'row') f.data = data; });
  const ov = openSheet(`<form novalidate>
    <div class="sheet-head"><button type="button" class="link" data-close>Vazgeç</button><b>${esc(title)}</b><button class="link strong" type="submit">Kaydet</button></div>
    <div class="sheet-body">${topHTML}${fields.map(f => fieldHTML(f, data[f.name])).join('')}
    ${onDelete ? `<button type="button" class="btn danger block" data-del style="margin-top:8px">Sil</button>` : ''}</div>
  </form>`);
  const form = $('form', ov);
  const calc = $('[data-calc]', ov);
  if (calc) {
    const [b, k, t] = calc.dataset.calc.split(',');
    const upd = () => { const h = taxLine(parseNum(form.elements[b].value), form.elements[k].value, form.elements[t].value); calc.innerHTML = h; calc.hidden = !h; };
    form.addEventListener('input', upd); form.addEventListener('change', upd); upd();
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    const o = {};
    for (const f of flatFields(fields)) {
      const el = form.elements[f.name];
      if (!el) continue;
      o[f.name] = f.type === 'toggle' ? el.checked : f.type === 'money' ? parseNum(el.value) : f.type === 'int' ? (parseInt(el.value, 10) || 0) : el.value.trim();
    }
    const miss = flatFields(fields).find(f => f.req && !o[f.name]);
    if (miss) { toast(`“${miss.label}” zorunlu`); form.elements[miss.name]?.focus(); return; }
    const msg = onSave(o);
    save(); closeSheet(); render();
    if (msg) toast(msg);
  });
  if (onDelete) $('[data-del]', ov).addEventListener('click', () => {
    if (confirm(deleteMsg || 'Bu kayıt silinsin mi?')) { onDelete(); save(); closeSheet(); render(); toast('Silindi'); }
  });
  return ov;
}

/* ---------------- formlar ---------------- */
function clientForm(c, preset = {}) {
  const isNew = !c;
  const data = c ? { kdv: '0', ...c } : { status: 'aktif', billingDay: 5, kdv: '20', ...preset };
  formSheet({
    title: isNew ? (data.status === 'aday' ? 'Yeni aday' : 'Yeni müşteri') : 'Müşteriyi düzenle',
    data,
    fields: [
      { name: 'name', label: 'Firma / müşteri adı', req: true, ph: 'Örn. Kahve Durağı' },
      { type: 'row', fields: [
        { name: 'status', label: 'Durum', type: 'select', options: [['aktif', 'Aktif müşteri'], ['aday', 'Aday (görüşülüyor)'], ['pasif', 'Pasif']] },
        { name: 'stage', label: 'Satış aşaması', type: 'select', options: [['', '—'], ...STAGES] },
      ] },
      { name: 'services', label: 'Verilen hizmet', ph: 'Sosyal medya, reklam, çekim…' },
      { name: 'contact', label: 'Yetkili kişi', ph: 'Ad Soyad' },
      { type: 'row', fields: [
        { name: 'phone', label: 'Telefon', type: 'tel', ph: '05xx xxx xx xx' },
        { name: 'email', label: 'E-posta', type: 'email' },
      ] },
      { type: 'row', fields: [
        { name: 'fee', label: 'Aylık ücret, KDV hariç (₺)', type: 'money' },
        { name: 'billingDay', label: 'Ödeme günü', type: 'int', ph: '5', hint: 'Ayın kaçında ödenir' },
      ] },
      { type: 'row', fields: [
        { name: 'kdv', label: 'KDV', type: 'select', options: KDV_OPTS },
        { name: 'tev', label: 'Tevkifat', type: 'select', options: TEV_OPTS },
      ] },
      { type: 'calc', name: '_calc', calc: ['fee', 'kdv', 'tev'] },
      { name: 'startDate', label: 'Başlangıç tarihi', type: 'date' },
      { name: 'notes', label: 'Notlar', type: 'textarea', ph: 'Sözleşme detayları, tercihler…' },
    ],
    onSave(o) {
      let msg = isNew ? 'Müşteri eklendi' : 'Kaydedildi';
      if (o.stage === 'anlasma' && o.status === 'aday') { o.status = 'aktif'; msg = 'Anlaşıldı — aktif müşterilere taşındı'; }
      if (o.status === 'aday' && !o.stage) o.stage = 'yeni';
      if (isNew) db.clients.push({ id: uid(), createdAt: today(), ...o });
      else Object.assign(c, o);
      return msg;
    },
    onDelete: isNew ? null : () => {
      db.tasks = db.tasks.filter(t => t.clientId !== c.id);
      db.meetings = db.meetings.filter(m => m.clientId !== c.id);
      db.invoices = db.invoices.filter(i => i.clientId !== c.id);
      db.clients = db.clients.filter(x => x.id !== c.id);
      st.clientId = null;
    },
    deleteMsg: 'Müşteri silinsin mi? Bu müşteriye ait tüm iş, görüşme ve fatura kayıtları da silinir.',
  });
}
function taskForm(t, preset = {}) {
  const isNew = !t;
  formSheet({
    title: isNew ? 'Yeni iş' : 'İşi düzenle',
    data: t || { priority: 'orta', status: 'todo', due: today(), ...preset },
    fields: [
      { name: 'title', label: 'Yapılacak iş', req: true, ph: 'Örn. Aralık içerik takvimi' },
      { name: 'clientId', label: 'Müşteri', type: 'select', options: clientOpts('Müşteri yok (genel iş)') },
      { type: 'row', fields: [
        { name: 'due', label: 'Son tarih', type: 'date' },
        { name: 'priority', label: 'Öncelik', type: 'select', options: PRIO },
      ] },
      { name: 'repeat', label: 'Tekrar', type: 'select', options: REPEAT, hint: 'Tekrar eden iş işaretlenince bitmez, bir sonraki güne geçer' },
      { name: 'status', label: 'Durum', type: 'select', options: TASK_ST },
      { name: 'notes', label: 'Notlar', type: 'textarea' },
      CAL_FIELD('Son tarihte iPhone Takvimi hatırlatır'),
    ],
    onSave(o) {
      const cal = o.cal; delete o.cal;
      let rec = t, msg;
      if (isNew) { rec = { id: uid(), createdAt: today(), ...o }; db.tasks.push(rec); msg = 'İş eklendi'; }
      else Object.assign(t, o);
      if (cal) msg = calendarAdd([calTask(rec)]) || msg;
      return msg;
    },
    onDelete: isNew ? null : () => { db.tasks = db.tasks.filter(x => x.id !== t.id); },
  });
}
function meetingForm(m, preset = {}) {
  const isNew = !m;
  if (!db.clients.length) { toast('Önce bir müşteri veya aday ekle'); return clientForm(null, { status: 'aday', stage: 'yeni' }); }
  const now = new Date();
  formSheet({
    title: isNew ? 'Görüşme kaydı' : 'Görüşmeyi düzenle',
    data: m ? { ...m, stage: '' } : { date: today(), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, type: 'Yüz yüze', ...preset },
    fields: [
      { name: 'clientId', label: 'Müşteri / aday', type: 'select', req: true, options: clientOpts() },
      { type: 'row', fields: [
        { name: 'date', label: 'Tarih', type: 'date', req: true },
        { name: 'time', label: 'Saat', type: 'time' },
      ] },
      { name: 'type', label: 'Görüşme şekli', type: 'select', options: MEET_T },
      { name: 'summary', label: 'Ne konuşuldu?', type: 'textarea', req: true, ph: 'Talepler, fiyat, itirazlar, kararlar…' },
      { name: 'nextStep', label: 'Sonraki adım', ph: 'Örn. Teklif gönder, tekrar ara' },
      { name: 'nextDate', label: 'Takip tarihi', type: 'date', hint: 'Özet ekranında hatırlatılır' },
      CAL_FIELD('Takip tarihinde iPhone Takvimi hatırlatır'),
      { name: 'stage', label: 'Müşterinin aşamasını güncelle', type: 'select', options: [['', 'Değiştirme'], ...STAGES] },
    ],
    onSave(o) {
      const stage = o.stage; delete o.stage;
      const cal = o.cal; delete o.cal;
      let msg = isNew ? 'Görüşme kaydedildi' : 'Kaydedildi';
      let rec = m;
      if (isNew) { rec = { id: uid(), nextDone: false, ...o }; db.meetings.push(rec); }
      else { if (o.nextDate !== m.nextDate) o.nextDone = false; Object.assign(m, o); }
      if (stage) msg = setStage(client(o.clientId), stage) || msg;
      if (cal) msg = (rec.nextDate ? calendarAdd([calFollow(rec)]) : 'Takvim için takip tarihi gir') || msg;
      return msg;
    },
    onDelete: isNew ? null : () => { db.meetings = db.meetings.filter(x => x.id !== m.id); },
  });
}
function setStage(c, stage) {
  if (!c) return;
  c.stage = stage;
  if (stage === 'anlasma' && c.status === 'aday') { c.status = 'aktif'; return `${c.name} artık aktif müşteri 🎉`; }
  if (stage === 'kaybedildi') return 'Kaybedildi olarak işaretlendi';
  if (['yeni', 'gorusme', 'teklif'].includes(stage) && c.status === 'pasif') c.status = 'aday';
  return `Aşama: ${STAGE_L[stage]}`;
}
function invoiceForm(i, preset = {}) {
  const isNew = !i;
  const p = st.month;
  const c = preset.clientId && client(preset.clientId);
  formSheet({
    title: isNew ? 'Yeni fatura' : 'Faturayı düzenle',
    data: i ? { base: i.base ?? i.amount, kdv: i.base != null ? (i.kdv ?? '0') : '0', tev: i.tev || '', ...i } : { period: p, issueDate: today(), dueDate: today(), base: c?.fee || '', kdv: c ? (c.kdv ?? '0') : '20', tev: c?.tev || '', ...preset },
    fields: [
      { name: 'clientId', label: 'Müşteri', type: 'select', req: true, options: clientOpts() },
      { type: 'row', fields: [
        { name: 'base', label: 'Tutar, KDV hariç (₺)', type: 'money', req: true },
        { name: 'period', label: 'Dönem (ay)', type: 'month', req: true },
      ] },
      { type: 'row', fields: [
        { name: 'kdv', label: 'KDV', type: 'select', options: KDV_OPTS },
        { name: 'tev', label: 'Tevkifat', type: 'select', options: TEV_OPTS },
      ] },
      { type: 'calc', name: '_calc', calc: ['base', 'kdv', 'tev'] },
      { type: 'row', fields: [
        { name: 'issueDate', label: 'Fatura tarihi', type: 'date' },
        { name: 'dueDate', label: 'Son ödeme', type: 'date' },
      ] },
      { name: 'no', label: 'Fatura no', ph: 'İsteğe bağlı' },
      { name: 'paid', label: 'Para hesaba geldi', type: 'toggle' },
      { name: 'paidDate', label: 'Ödeme tarihi', type: 'date', hint: 'Boş bırakırsan bugün yazılır' },
      { name: 'note', label: 'Açıklama', ph: 'Örn. Aralık sosyal medya yönetimi' },
      CAL_FIELD('Son ödeme gününde iPhone Takvimi hatırlatır'),
    ],
    onSave(o) {
      const cal = o.cal; delete o.cal;
      o.amount = tax(o.base, o.kdv, o.tev).net;
      if (o.paid && !o.paidDate) o.paidDate = today();
      if (!o.paid) o.paidDate = '';
      let rec = i, msg;
      if (isNew) { rec = { id: uid(), ...o }; db.invoices.push(rec); msg = 'Fatura eklendi'; }
      else Object.assign(i, o);
      if (cal) msg = (rec.dueDate ? calendarAdd([calInvoice(rec)]) : 'Takvim için son ödeme tarihi gir') || msg;
      return msg;
    },
    onDelete: isNew ? null : () => { db.invoices = db.invoices.filter(x => x.id !== i.id); },
  });
  // müşteri seçilince aylık ücreti otomatik doldur
  const form = $('#sheet-root form');
  form.elements.clientId.addEventListener('change', e => {
    const cc = client(e.target.value);
    if (!cc) return;
    if (cc.fee && !form.elements.base.value) form.elements.base.value = String(cc.fee).replace('.', ',');
    form.elements.kdv.value = cc.kdv ?? '0'; form.elements.tev.value = cc.tev || '';
    form.dispatchEvent(new Event('change'));
  });
}
function expenseForm(e) {
  const isNew = !e;
  const pending = !!e?.pending;
  const d = st.month === curMonth() ? today() : st.month + '-01';
  let newFile = null; // { id, type }
  const ov = formSheet({
    title: isNew ? 'Yeni gider' : pending ? 'Fişi işle' : 'Gideri düzenle',
    data: e ? { ...e, title: e.title || '', amount: e.amount || '', category: e.category || 'Diğer' } : { date: d, category: 'Diğer' },
    topHTML: `<div class="rprev">
      <div class="ph" id="rprevBox">${e?.receiptId ? receiptThumb(e) : '<span>Fiş yok</span>'}</div>
      <div style="flex:1">
        <div style="font-weight:650">${pending ? 'Fiş bilgilerini gir' : 'Fiş / fatura görseli'}</div>
        <div class="hint" style="font-size:13px;color:var(--ink-3);margin:2px 0 10px">${pending ? 'Tutar, kalem ve tarihi girip kaydet; gider hesaplara eklenir.' : 'Fotoğraf çek ya da PDF seç'}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn soft" id="rpick">${e?.receiptId ? 'Değiştir' : '📷 Fiş ekle'}</button>
        <button type="button" class="btn soft" id="rcrop" ${e?.receiptId && e.receiptType !== 'pdf' ? '' : 'hidden'}>✂️ Kırp</button></div>
        <input type="file" id="rfile" accept="image/*,application/pdf" hidden>
      </div></div>`,
    fields: [
      { name: 'title', label: 'Açıklama', req: true, ph: 'Örn. Ofis kirası' },
      { type: 'row', fields: [
        { name: 'amount', label: 'Tutar (₺)', type: 'money', req: true },
        { name: 'date', label: 'Tarih', type: 'date', req: true },
      ] },
      { name: 'category', label: 'Kategori', type: 'select', options: EXP_CAT },
      { name: 'recurring', label: 'Her ay tekrarlar', type: 'toggle' },
      { name: 'note', label: 'Not', type: 'textarea' },
    ],
    onSave(o) {
      o.pending = false;
      if (newFile) {
        if (e?.receiptId) files.del(e.receiptId).catch(() => {});
        o.receiptId = newFile.id; o.receiptType = newFile.type;
      }
      if (isNew) { db.expenses.push({ id: uid(), ...o }); return 'Gider eklendi'; }
      Object.assign(e, o);
      return pending ? 'Fiş işlendi — gider eklendi ✓' : undefined;
    },
    onDelete: isNew ? null : () => {
      if (e.receiptId) files.del(e.receiptId).catch(() => {});
      db.expenses = db.expenses.filter(x => x.id !== e.id);
    },
    deleteMsg: pending ? 'Bu fiş silinsin mi?' : undefined,
  });
  hydrate(ov);
  const input = $('#rfile', ov);
  $('#rpick', ov).addEventListener('click', () => input.click());
  const curImg = () => newFile ? (newFile.type === 'img' ? newFile.id : null) : (e?.receiptId && e.receiptType !== 'pdf' ? e.receiptId : null);
  const refreshPrev = id => { $('#rprevBox', ov).innerHTML = receiptThumb({ receiptId: id, receiptType: 'img' }); hydrate(ov); };
  $('#rcrop', ov).addEventListener('click', async () => {
    const id = curImg(); if (!id) return;
    if (await cropReceipt(id)) { refreshPrev(id); toast('Fiş kırpıldı ✓'); }
  });
  input.addEventListener('change', async () => {
    const f = input.files[0]; if (!f) return;
    try {
      if (newFile) files.del(newFile.id).catch(() => {});
      newFile = await storeReceipt(f);
      $('#rprevBox', ov).innerHTML = receiptThumb({ receiptId: newFile.id, receiptType: newFile.type });
      hydrate(ov);
      $('#rpick', ov).textContent = 'Değiştir';
      $('#rcrop', ov).hidden = newFile.type !== 'img';
      if (newFile.type === 'img' && await cropReceipt(newFile.id)) refreshPrev(newFile.id);
    } catch (err) { toast('Fiş kaydedilemedi'); }
  });
}

/* ---------------- fişler (IndexedDB) ---------------- */
const files = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('aren-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => open().then(d => new Promise((res, rej) => {
    const t = d.transaction('files', mode);
    const req = fn(t.objectStore('files'));
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
  }));
  return {
    get: k => tx('readonly', s => s.get(k)),
    set: (k, v) => tx('readwrite', s => s.put(v, k)),
    del: k => { if (urlCache[k]) { URL.revokeObjectURL(urlCache[k]); delete urlCache[k]; } return tx('readwrite', s => s.delete(k)); },
    clear: () => tx('readwrite', s => s.clear()),
  };
})();
const urlCache = {};
async function fileURL(id) {
  if (urlCache[id]) return urlCache[id];
  const f = await files.get(id);
  if (!f) return null;
  return (urlCache[id] = URL.createObjectURL(f.blob));
}
function hydrate(root = document) {
  root.querySelectorAll('[data-rid]').forEach(async el => {
    const u = await fileURL(el.dataset.rid).catch(() => null);
    if (!u) return;
    if (el.tagName === 'IMG') el.src = u; else el.href = u;
  });
}
function receiptThumb(e) {
  if (!e?.receiptId) return '';
  const inner = e.receiptType === 'pdf' ? '<span>PDF</span>' : `<img alt="Fiş" data-rid="${esc(e.receiptId)}">`;
  return `<a data-rid="${esc(e.receiptId)}" target="_blank" rel="noopener" class="rlink">${inner}</a>`;
}
const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
async function compressImage(file) {
  if (!file.type.startsWith('image/')) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.75));
  } catch (err) { return file; }
  finally { URL.revokeObjectURL(url); }
}
async function storeReceipt(f) {
  const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const blob = isPdf ? f : await compressImage(f);
  const id = 'r' + uid();
  await files.set(id, { blob, type: blob.type || f.type, name: f.name });
  return { id, type: isPdf ? 'pdf' : 'img' };
}
async function uploadReceipts(list) {
  if (!list.length) return;
  toast('Fişler yükleniyor…');
  let n = 0;
  for (const f of list) {
    try {
      const r = await storeReceipt(f);
      db.expenses.push({ id: uid(), title: '', category: '', amount: 0, date: today(), pending: true, receiptId: r.id, receiptType: r.type, note: '' });
      n++;
    } catch (err) { /* tek dosya hatası diğerlerini durdurmasın */ }
  }
  save();
  st.tab = 'finans'; st.finF = 'gider'; st.clientId = null;
  render(); $('#main').scrollTo(0, 0);
  toast(n ? `${n} fiş yüklendi — bilgilerini istediğin zaman işle` : 'Fiş yüklenemedi');
}
/* ---------------- fiş kırpma ---------------- */
function cropReceipt(id) {
  return new Promise(async resolve => {
    const f = await files.get(id).catch(() => null);
    if (!f) { resolve(false); return; }
    let src = URL.createObjectURL(f.blob), img;
    const root = document.createElement('div');
    root.className = 'cropper';
    root.innerHTML = `<div class="crop-head"><button class="link" data-x="cancel">Vazgeç</button><b>Fişi kırp</b><button class="link strong" data-x="save">Bitti</button></div>
      <div class="crop-stage"><div class="crop-wrap"><img alt="Fiş"><div class="crop-box"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div></div>
      <div class="crop-foot"><button class="btn soft" data-x="rot">↻ Döndür</button><button class="btn soft" data-x="reset">Tümünü seç</button></div>`;
    document.body.appendChild(root);
    const wrap = $('.crop-wrap', root), box = $('.crop-box', root), el = $('img', root), stage = $('.crop-stage', root);
    let W = 0, H = 0, r = { x: 0, y: 0, w: 0, h: 0 };
    const MIN = 40;
    const draw = () => Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    const layout = async () => {
      img = await loadImg(src);
      el.src = src;
      const sw = stage.clientWidth - 24, sh = stage.clientHeight - 24;
      const k = Math.min(sw / img.naturalWidth, sh / img.naturalHeight, 1.5);
      W = Math.round(img.naturalWidth * k); H = Math.round(img.naturalHeight * k);
      Object.assign(wrap.style, { width: W + 'px', height: H + 'px' });
      const m = Math.round(Math.min(W, H) * 0.04);
      r = { x: m, y: m, w: W - 2 * m, h: H - 2 * m }; draw();
    };
    let drag = null;
    root.addEventListener('pointerdown', ev => {
      const h = ev.target.dataset.h || (ev.target === box ? 'move' : null);
      if (!h) return;
      ev.preventDefault();
      drag = { h, sx: ev.clientX, sy: ev.clientY, r0: { ...r } };
      ev.target.setPointerCapture?.(ev.pointerId);
    });
    root.addEventListener('pointermove', ev => {
      if (!drag) return;
      ev.preventDefault();
      const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy, o = drag.r0;
      let { x, y, w, h } = o;
      if (drag.h === 'move') {
        x = Math.min(Math.max(0, o.x + dx), W - o.w); y = Math.min(Math.max(0, o.y + dy), H - o.h);
      } else {
        let L = o.x, T = o.y, R = o.x + o.w, B = o.y + o.h;
        if (drag.h.includes('w')) L = Math.min(Math.max(0, o.x + dx), R - MIN);
        if (drag.h.includes('e')) R = Math.max(Math.min(W, R + dx), L + MIN);
        if (drag.h.includes('n')) T = Math.min(Math.max(0, o.y + dy), B - MIN);
        if (drag.h.includes('s')) B = Math.max(Math.min(H, B + dy), T + MIN);
        x = L; y = T; w = R - L; h = B - T;
      }
      r = { x, y, w, h }; draw();
    });
    const end = () => { drag = null; };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
    const close = ok => { root.remove(); URL.revokeObjectURL(src); resolve(ok); };
    root.addEventListener('click', async ev => {
      const x = ev.target.closest('[data-x]')?.dataset.x;
      if (!x) return;
      if (x === 'cancel') close(false);
      if (x === 'reset') { r = { x: 0, y: 0, w: W, h: H }; draw(); }
      if (x === 'rot') {
        const c = document.createElement('canvas');
        c.width = img.naturalHeight; c.height = img.naturalWidth;
        const g = c.getContext('2d'); g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(img, 0, 0);
        const b = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9));
        URL.revokeObjectURL(src); src = URL.createObjectURL(b); await layout();
      }
      if (x === 'save') {
        const k = img.naturalWidth / W;
        const c = document.createElement('canvas');
        c.width = Math.round(r.w * k); c.height = Math.round(r.h * k);
        c.getContext('2d').drawImage(img, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, c.width, c.height);
        const b = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
        if (!b) { toast('Kırpılamadı'); return; }
        await files.set(id, { ...f, blob: b, type: 'image/jpeg' });
        if (urlCache[id]) { URL.revokeObjectURL(urlCache[id]); delete urlCache[id]; }
        close(true);
      }
    });
    layout().catch(() => { toast('Görsel açılamadı'); close(false); });
  });
}
const pendingReceipts = () => db.expenses.filter(e => e.pending).sort((a, b) => b.date.localeCompare(a.date));
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

/* ---------------- takvim (.ics) ---------------- */
const CAL_FIELD = hint => ({ name: 'cal', label: '📅 iPhone Takvimine ekle', type: 'toggle', hint });
const icsEsc = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsFold = line => { const out = []; let s = line; while (s.length > 70) { out.push(s.slice(0, 70)); s = ' ' + s.slice(70); } out.push(s); return out.join('\r\n'); };
const icsStamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
function icsEvent({ id, title, date, time = '09:00', desc = '' }) {
  const [h, m] = (time || '09:00').split(':').map(Number);
  const start = new Date(`${date}T00:00:00`); start.setHours(h || 0, m || 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60000);
  const now = new Date();
  return [
    'BEGIN:VEVENT',
    `UID:${id}-${date}@aren-media`,
    `DTSTAMP:${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsEsc(title)}`,
    ...(desc ? [`DESCRIPTION:${icsEsc(desc)}`] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(title)}`, 'TRIGGER:PT0S', 'END:VALARM',
    'END:VEVENT',
  ];
}
const calTask = t => ({ id: t.id, title: `İş: ${t.title}`, date: t.due || today(), time: '09:00', desc: [t.clientId ? 'Müşteri: ' + clientName(t.clientId) : '', t.notes].filter(Boolean).join('\n') });
const calFollow = m => ({ id: m.id, title: `Takip: ${clientName(m.clientId)} – ${m.nextStep || 'görüşme'}`, date: m.nextDate, time: '10:00', desc: `Son görüşme (${fmtDate(m.date)}): ${m.summary || ''}` });
const calDebt = x => ({ id: x.id, title: `Borç ödemesi: ${x.person} ${money(debtLeft(x))}`, date: x.due, time: '10:00', desc: `${x.note || 'Borç'}. Ödeyince uygulamada “Öde” ile işaretle.` });
const calInvoice = i => ({ id: i.id, title: `Tahsilat: ${clientName(i.clientId)} ${money(i.amount)} gelecek`, date: i.dueDate, time: '10:00', desc: `${fmtMonth(i.period)} faturası${i.no ? ' · No ' + i.no : ''}. Para geldiyse uygulamada “Para geldi”ye dokun.` });
function calendarAdd(items, name = 'aren-hatirlatma.ics') {
  if (!items.length) return 'Takvime eklenecek kayıt yok';
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Aren Media//Takip//TR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...items.flatMap(icsEvent), 'END:VCALENDAR'].map(icsFold).join('\r\n');
  const url = URL.createObjectURL(new Blob([body], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return items.length > 1 ? `${items.length} hatırlatma takvime gönderildi — “Tümünü Ekle” de` : 'Takvime gönderildi — açılan ekranda “Ekle” de';
}
function calendarAll() {
  const t = today();
  return calendarAdd([
    ...db.tasks.filter(x => x.status !== 'done' && x.due && x.due >= t).map(calTask),
    ...db.meetings.filter(m => m.nextDate && !m.nextDone && m.nextDate >= t).map(calFollow),
    ...db.invoices.filter(i => !i.paid && i.dueDate && i.dueDate >= t).map(calInvoice),
    ...db.debts.filter(x => debtLeft(x) > 0 && x.due && x.due >= t).map(calDebt),
  ], `aren-tum-hatirlatmalar-${t}.ics`);
}

/* ---------------- ikon rozeti ---------------- */
function attentionCount() {
  const t = today();
  return db.invoices.filter(i => !i.paid && i.dueDate && i.dueDate < t).length
    + db.tasks.filter(x => x.status !== 'done' && x.due && x.due <= t).length
    + db.meetings.filter(m => m.nextDate && !m.nextDone && m.nextDate <= t).length
    // Vadesi çoktan geçmiş devlet borçları rozeti sürekli doldurmasın: kişi borçları + son 3 günün vadeleri
    + db.debts.filter(x => debtLeft(x) > 0 && x.due && x.due <= t && (debtCat(x) === 'kisi' || x.due >= addDays(t, -3))).length;
}
function updateBadge() {
  if (!('setAppBadge' in navigator)) return;
  const n = attentionCount();
  (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
function badgeState() {
  if (!('setAppBadge' in navigator) || !('Notification' in window)) return isStandalone() ? ['off', 'Bu iOS sürümü desteklemiyor (iOS 16.4+ gerekir)'] : ['off', 'Ana ekrana ekledikten sonra oradan açınca açılabilir'];
  if (Notification.permission === 'granted') return ['on', `Açık · şu an ${attentionCount()} bekleyen`];
  if (Notification.permission === 'denied') return ['off', 'İzin reddedildi — Ayarlar › Bildirimler › Aren Media'];
  return ['ask', 'Kapalı — açmak için dokun'];
}

/* ---------------- mali müşavir paketi (.zip) ---------------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function makeZip(entries) { // [{ name, data: Uint8Array }] — sıkıştırmasız (fotoğraflar zaten sıkışık)
  const enc = new TextEncoder();
  const d = new Date();
  const dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const parts = [], central = [];
  let off = 0, csz = 0;
  for (const e of entries) {
    const nm = enc.encode(e.name), crc = crc32(e.data), sz = e.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(10, tm, true); lh.setUint16(12, dt, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, sz, true); lh.setUint32(22, sz, true); lh.setUint16(26, nm.length, true);
    parts.push(lh.buffer, nm, e.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(12, tm, true); ch.setUint16(14, dt, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, sz, true); ch.setUint32(24, sz, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(ch.buffer, nm);
    off += 30 + nm.length + sz; csz += 46 + nm.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, csz, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
const ascii = s => String(s || '').replace(/[çÇğĞıİöÖşŞüÜ]/g, c => ({ ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' }[c]))
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const csvNum = n => (+n || 0).toFixed(2).replace('.', ',');
const csv = rows => '﻿' + rows.map(r => r.map(v => { v = String(v ?? ''); return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(';')).join('\r\n');

async function buildAccountantZip(p) {
  const enc = new TextEncoder();
  const s = monthStats(p);
  const exp = [...s.exp].sort((a, b) => a.date.localeCompare(b.date));
  const pend = pendingReceipts().filter(e => e.date.startsWith(p));
  const entries = [];
  const used = new Set();
  const addReceipt = async (e, base) => {
    if (!e.receiptId) return '';
    const f = await files.get(e.receiptId).catch(() => null);
    if (!f) return '';
    const ext = e.receiptType === 'pdf' ? 'pdf' : (f.type || '').includes('png') ? 'png' : 'jpg';
    let name = `fisler/${base}.${ext}`, i = 2;
    while (used.has(name)) name = `fisler/${base}-${i++}.${ext}`;
    used.add(name);
    entries.push({ name, data: new Uint8Array(await f.blob.arrayBuffer()) });
    return name;
  };
  const expRows = [['Tarih', 'Açıklama', 'Kategori', 'Tutar (TL)', 'Fiş dosyası', 'Not']];
  for (const e of exp) {
    const fn = await addReceipt(e, `${e.date}_${ascii(e.category) || 'Diger'}_${ascii(e.title)}_${Math.round(e.amount)}TL`);
    expRows.push([e.date, e.title, e.category || 'Diğer', csvNum(e.amount), fn || 'fiş yok', e.note || '']);
  }
  for (const e of pend) {
    const fn = await addReceipt(e, `${e.date}_ISLENMEMIS`);
    expRows.push([e.date, '(işlenmemiş fiş)', '', '', fn, 'Tutar henüz girilmedi']);
  }
  expRows.push([], ['', 'TOPLAM', '', csvNum(s.spent), '', '']);
  const inv = [...s.inv].sort((a, b) => (a.issueDate || '').localeCompare(b.issueDate || ''));
  const ix = i => i.base != null ? tax(i.base, i.kdv, i.tev) : { base: +i.amount || 0, kdvAmt: 0, total: +i.amount || 0, tevAmt: 0, net: +i.amount || 0 };
  const T = k => inv.reduce((a, i) => a + ix(i)[k], 0);
  const invRows = [['Fatura no', 'Müşteri', 'Dönem', 'Fatura tarihi', 'Son ödeme', 'Matrah (TL)', 'KDV oranı', 'KDV (TL)', 'Fatura toplamı (TL)', 'Tevkifat', 'Tevkif edilen KDV (TL)', 'Tahsil edilecek (TL)', 'Durum', 'Ödeme tarihi', 'Açıklama'],
    ...inv.map(i => { const x = ix(i); return [i.no || '', clientName(i.clientId), i.period, i.issueDate || '', i.dueDate || '', csvNum(x.base), i.base != null && +i.kdv ? '%' + i.kdv : '', csvNum(x.kdvAmt), csvNum(x.total), i.tev || '', csvNum(x.tevAmt), csvNum(i.amount), i.paid ? 'Ödendi' : 'Ödenmedi', i.paidDate || '', i.note || '']; }),
    [], ['', 'TOPLAM', '', '', '', csvNum(T('base')), '', csvNum(T('kdvAmt')), csvNum(T('total')), '', csvNum(T('tevAmt')), csvNum(s.billed), `Tahsil: ${csvNum(s.collected)}`, '', '']];
  const byCat = {};
  exp.forEach(e => byCat[e.category || 'Diğer'] = (byCat[e.category || 'Diğer'] || 0) + (+e.amount || 0));
  const summary = [
    `Aren Media — ${fmtMonth(p)} dökümü`, `Hazırlanma: ${fmtDate(today())}`, '',
    `Kesilen fatura : ${inv.length} adet, ${money(s.billed)}`,
    `Tahsil edilen  : ${money(s.collected)}`,
    `Bekleyen       : ${money(s.pending)}`,
    `Giderler       : ${exp.length} kalem, ${money(s.spent)}`,
    ...(pend.length ? [`İşlenmemiş fiş : ${pend.length} adet (tutarı girilmedi)`] : []), '',
    'Gider kalemleri:', ...Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => `  - ${c}: ${money(v)}`), '',
    'Dosyalar: giderler.csv ve faturalar.csv Excel ile açılır; fiş görselleri "fisler" klasöründedir.',
  ].join('\r\n');
  entries.unshift(
    { name: 'ozet.txt', data: enc.encode(summary) },
    { name: 'giderler.csv', data: enc.encode(csv(expRows)) },
    { name: 'faturalar.csv', data: enc.encode(csv(invRows)) },
  );
  return new File([makeZip(entries)], `ArenMedia_${p}_mali-musavir.zip`, { type: 'application/zip' });
}

function accountantSheet(p) {
  const s = monthStats(p);
  const pend = pendingReceipts().filter(e => e.date.startsWith(p));
  const noRec = s.exp.filter(e => !e.receiptId).length;
  const acc = db.accountant || {};
  const sent = db.accSent?.[p];
  const ov = openSheet(`
    <div class="sheet-head"><button class="link" data-close>Kapat</button><b>Mali müşavir</b><span></span></div>
    <div class="sheet-body">
      <div class="card" style="padding:14px">
        <div style="display:flex;justify-content:space-between;align-items:center"><div style="font-size:20px;font-weight:750">${esc(fmtMonth(p))} dökümü</div>${sent ? badge('good', 'Gönderildi ' + fmtDate(sent)) : badge('warn', 'Gönderilmedi')}</div>
        <div class="facts">
          <div><div class="l">Giderler</div><div class="v">${s.exp.length} kalem · ${money(s.spent)}</div></div>
          <div><div class="l">Fiş görseli</div><div class="v">${s.exp.length - noRec + pend.length} dosya</div></div>
          <div><div class="l">Kesilen fatura</div><div class="v">${s.inv.length} · ${money(s.billed)}</div></div>
          <div><div class="l">Tahsil edilen</div><div class="v">${money(s.collected)}</div></div>
        </div>
      </div>
      ${pend.length ? `<button class="notice" data-close data-goto-receipts style="margin-top:12px">${ic.alert}<span>${pend.length} fiş henüz işlenmedi. Önce işlemen önerilir (dokun).</span></button>` : ''}
      ${noRec ? `<div class="help" style="margin-top:10px">ℹ︎ ${noRec} giderin fişi yok; listede “fiş yok” yazacak.</div>` : ''}
      <h2 class="sec">Mali müşavir bilgisi</h2>
      <div class="field"><label for="accName">Ad soyad</label><input id="accName" value="${esc(acc.name || '')}" placeholder="Örn. Mehmet Bey"></div>
      <div class="field"><label for="accEmail">E-posta</label><input id="accEmail" type="email" inputmode="email" autocapitalize="off" value="${esc(acc.email || '')}" placeholder="musavir@ornek.com"></div>
      <button class="btn primary block" id="accShare" disabled>Paket hazırlanıyor…</button>
      <div class="help" style="margin-top:10px">Paylaş ekranından <b>Mail</b> ya da <b>WhatsApp</b>’ı seç${acc.email ? `, alıcıya <b>${esc(acc.email)}</b> yaz (e-posta panoya kopyalanır)` : ''}.<br>Paket (.zip) içinde: <b>giderler.csv</b>, <b>faturalar.csv</b> (Excel’de açılır), <b>ozet.txt</b> ve <b>fisler</b> klasörü.</div>
    </div>`);
  const saveAcc = () => { db.accountant = { name: $('#accName', ov).value.trim(), email: $('#accEmail', ov).value.trim() }; save(); };
  $('#accName', ov).addEventListener('change', saveAcc);
  $('#accEmail', ov).addEventListener('change', saveAcc);
  ov.querySelector('[data-goto-receipts]')?.addEventListener('click', () => acts.goReceipts());
  const btn = $('#accShare', ov);
  buildAccountantZip(p).then(file => {
    btn.disabled = false;
    btn.textContent = `📤 Gönder (${file.size < 1048576 ? Math.max(1, Math.round(file.size / 1024)) + ' KB' : (file.size / 1048576).toFixed(1) + ' MB'})`;
    btn.addEventListener('click', async () => {
      saveAcc();
      const email = db.accountant?.email;
      if (email && navigator.clipboard) navigator.clipboard.writeText(email).catch(() => {});
      const ok = await shareOrDownload(file, `Aren Media ${fmtMonth(p)} gider ve fatura dökümü`);
      if (ok) { db.accSent = { ...(db.accSent || {}), [p]: today() }; save(); closeSheet(); render(); toast(`${fmtMonth(p)} dökümü gönderildi olarak işaretlendi`); }
    });
  }).catch(() => { btn.textContent = 'Paket hazırlanamadı'; });
}

/* ---------------- toplu işlemler ---------------- */
function genInvoices(p) {
  const [y, m] = p.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  let n = 0;
  for (const c of db.clients) {
    if (c.status !== 'aktif' || !(c.fee > 0)) continue;
    if (db.invoices.some(i => i.clientId === c.id && i.period === p)) continue;
    const d = Math.min(Math.max(1, parseInt(c.billingDay, 10) || 1), days);
    db.invoices.push({ id: uid(), clientId: c.id, period: p, base: c.fee, kdv: c.kdv ?? '0', tev: c.tev || '', amount: clientNet(c), issueDate: `${p}-01`, dueDate: `${p}-${pad(d)}`, paid: false, paidDate: '', no: '', note: `${fmtMonth(p)} hizmet bedeli` });
    n++;
  }
  save(); render();
  toast(n ? `${n} fatura oluşturuldu` : 'Yeni fatura yok — aktif ve aylık ücreti girilmiş müşterilerin bu ay faturası zaten var');
}
function copyRecurring(p) {
  const key = e => `${e.title}|${e.category}`.toLocaleLowerCase('tr-TR');
  const latest = {};
  for (const e of db.expenses) {
    if (!e.recurring || !e.date || e.date.slice(0, 7) >= p) continue;
    const k = key(e);
    if (!latest[k] || latest[k].date < e.date) latest[k] = e;
  }
  const [y, m] = p.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  let n = 0;
  for (const e of Object.values(latest)) {
    if (db.expenses.some(x => (x.date || '').startsWith(p) && key(x) === key(e))) continue;
    db.expenses.push({ ...e, id: uid(), date: `${p}-${pad(Math.min(+e.date.slice(8, 10), days))}` });
    n++;
  }
  save(); render();
  toast(n ? `${n} sabit gider eklendi` : 'Eklenecek sabit gider yok');
}

/* ---------------- ayarlar / yedek ---------------- */
function settings() {
  const ov = openSheet(`
    <div class="sheet-head"><span></span><b>Ayarlar</b><button class="link strong" data-close>Bitti</button></div>
    <div class="sheet-body">
      <div class="list menu">
        <button class="row" data-s="export">${ic.download}<div class="main"><div class="t">Yedek al</div><div class="s">${db.lastBackup ? 'Son yedek: ' + fmtDate(db.lastBackup) : 'Henüz yedek yok'}</div></div></button>
        <button class="row" data-s="import">${ic.upload}<div class="main"><div class="t">Yedekten geri yükle</div><div class="s">.json yedek dosyası seç</div></div></button>
      </div>
      <input type="file" accept="application/json,.json" id="importFile" hidden>
      <h2 class="sec">Hatırlatmalar</h2>
      <div class="list menu">
        <button class="row" data-s="calAll"><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg><div class="main"><div class="t">Tüm yaklaşan tarihleri Takvime ekle</div><div class="s">Açık işler, takipler ve ödeme günleri</div></div></button>
        <button class="row" data-s="badge"><svg viewBox="0 0 24 24"><rect x="3.5" y="6" width="14" height="14" rx="3.5"/><circle cx="18" cy="6" r="3.2" fill="currentColor" stroke="none" style="fill:var(--bad)"/></svg><div class="main"><div class="t">İkon rozeti</div><div class="s wrap" id="badgeState">${esc(badgeState()[1])}</div></div></button>
      </div>
      <div class="help" style="margin-top:8px">Rozet; geciken ödeme, bugün/geciken iş ve vadesi gelen takip sayısını ana ekran ikonunda gösterir ve uygulamayı her açtığında güncellenir.</div>
      <h2 class="sec">Kayıtlar</h2>
      <div class="card" style="padding:12px 14px;font-size:15px;color:var(--ink-2)">
        ${db.clients.length} müşteri · ${db.tasks.length} iş · ${db.meetings.length} görüşme · ${db.invoices.length} fatura · ${db.expenses.length} gider
      </div>
      <h2 class="sec">Ana ekrana ekleme</h2>
      <div class="help"><ol>
        <li>Bu sayfayı iPhone’da <b>Safari</b> ile aç.</li>
        <li>Alttaki <b>Paylaş</b> düğmesine (kare + yukarı ok) dokun.</li>
        <li><b>Ana Ekrana Ekle</b>’yi seç, sonra <b>Ekle</b>.</li>
      </ol>Veriler yalnızca bu telefonda saklanır. Telefon değişirse ya da Safari verileri silinirse kaybolmaması için düzenli <b>yedek al</b> (Dosyalar / iCloud Drive’a kaydet).</div>
      ${cloud.on ? `<h2 class="sec">Bulut</h2>
      <div class="list menu">${cloud.user
        ? `<div class="row"><div class="main"><div class="t">☁️ Bağlı — veriler otomatik kaydediliyor</div><div class="s">${esc(cloud.user.email || '')}</div></div></div>
           <button class="row" data-s="logout"><div class="main"><div class="t">Çıkış yap</div></div></button>`
        : `<button class="row" data-s="login"><div class="main"><div class="t">Giriş yap</div><div class="s">Verilerini her cihazda görmek için</div></div></button>`}</div>` : ''}
      <h2 class="sec">Uygulama</h2>
      <div class="list menu"><button class="row" data-s="update"><div class="main"><div class="t">Güncellemeyi kontrol et</div><div class="s">Sürüm ${APP_VER}</div></div></button></div>
      <h2 class="sec">Tehlikeli alan</h2>
      <div class="list menu"><button class="row danger" data-s="wipe">${ic.trash}<div class="main"><div class="t">Tüm verileri sil</div></div></button></div>
    </div>`);
  const file = $('#importFile', ov);
  ov.addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    if (b.dataset.s === 'export') exportData();
    if (b.dataset.s === 'import') file.click();
    if (b.dataset.s === 'update') checkUpdate(true);
    if (b.dataset.s === 'login') { closeSheet(); cloud.loginScreen(); }
    if (b.dataset.s === 'logout' && confirm('Çıkış yapılsın mı? Veriler bulutta kalır, tekrar girişte geri gelir.')) cloud.logout();
    if (b.dataset.s === 'calAll') toast(calendarAll());
    if (b.dataset.s === 'badge') {
      const [s, txt] = badgeState();
      if (s !== 'ask') { toast(txt); return; }
      Notification.requestPermission().then(p => {
        $('#badgeState').textContent = badgeState()[1];
        if (p === 'granted') { updateBadge(); toast('İkon rozeti açıldı'); }
      });
    }
    if (b.dataset.s === 'wipe' && confirm('TÜM veriler silinecek. Emin misin?') && confirm('Bu işlem geri alınamaz. Son kez onaylıyor musun?')) {
      db = normalize({}); save(); files.clear().catch(() => {}); closeSheet(); st.clientId = null; render(); toast('Tüm veriler silindi');
    }
  });
  // iPhone paylaşım ekranı dokunuştan hemen sonra açılmalı; yedek dosyasını önceden hazırla
  readyBackup = null;
  buildBackup().then(f => { readyBackup = f; }).catch(() => {});
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || !Array.isArray(d.clients)) throw new Error('format');
      const n = d.clients.length;
      if (d.merge) {
        const has = (k, x) => db[k].some(y => y.id === x.id);
        const add = {};
        for (const k of ['clients', 'tasks', 'meetings', 'invoices', 'expenses', 'debts']) add[k] = (d[k] || []).filter(x => x && x.id && !has(k, x));
        const tot = Object.values(add).reduce((a, x) => a + x.length, 0);
        if (!tot) { toast('Bu dosyadaki kayıtlar zaten ekli'); return; }
        if (!confirm(`${add.clients.length} müşteri, ${add.tasks.length} iş, ${add.invoices.length} fatura${add.debts.length ? ', ' + add.debts.length + ' borç' : ''} mevcut verilerine eklenecek. Var olan hiçbir şey silinmez. Devam?`)) return;
        for (const k in add) db[k].push(...add[k]);
        save(); closeSheet(); st.clientId = null; render(); toast(`${tot} kayıt eklendi`);
        return;
      }
      if (!confirm(`Yedekte ${n} müşteri var. Mevcut verilerin yerine yüklensin mi?`)) return;
      const fl = d.files && typeof d.files === 'object' ? d.files : null;
      delete d.files;
      if (fl) {
        await files.clear();
        for (const [id, x] of Object.entries(fl)) {
          try { const blob = await (await fetch(x.data)).blob(); await files.set(id, { blob, type: x.type, name: x.name }); } catch (err) {}
        }
      }
      db = normalize(d); save(); closeSheet(); st.clientId = null; render(); toast('Yedek yüklendi');
    } catch (e) { toast('Dosya okunamadı — geçerli bir yedek değil'); }
  });
}
let readyBackup = null;
async function buildBackup() {
  const out = { ...db, files: {} };
  const ids = db.expenses.map(e => e.receiptId).filter(Boolean);
  for (const id of ids) {
    const f = await files.get(id).catch(() => null);
    if (f) out.files[id] = { type: f.type, name: f.name, data: await blobToDataURL(f.blob) };
  }
  const name = `aren-media-yedek-${today()}.json`;
  return new File([JSON.stringify(out)], name, { type: 'application/json' });
}
async function shareOrDownload(file, title) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}
async function exportData() {
  const file = readyBackup || await buildBackup();
  if (await shareOrDownload(file, file.name)) {
    db.lastBackup = today(); save(); closeSheet(); render(); toast('Yedek hazır');
  }
}

/* ---------------- olaylar ---------------- */
const acts = {
  go: d => { st.tab = d.tab; st.clientId = null; render(); $('#main').scrollTo(0, 0); },
  settings,
  back: () => { st.clientId = null; render(); $('#main').scrollTo(0, 0); },
  openClient: d => { st.clientId = d.id; render(); $('#main').scrollTo(0, 0); },
  newClient: () => clientForm(null),
  newProspect: () => clientForm(null, { status: 'aday', stage: 'yeni' }),
  editClient: d => clientForm(client(d.id)),
  newTask: d => taskForm(null, d.client ? { clientId: d.client } : {}),
  editTask: d => taskForm(byId('tasks', d.id)),
  toggleTask: d => { const t = byId('tasks', d.id); if (t.repeat && t.status !== 'done') { t.lastDone = today(); t.due = nextDue(t); t.status = 'todo'; save(); render(); return toast('Yapıldı ✓ Sıradaki: ' + relDate(t.due)); } t.status = t.status === 'done' ? 'todo' : 'done'; t.doneAt = t.status === 'done' ? today() : ''; save(); render(); if (t.status === 'done') toast('Tamamlandı ✓'); },
  newMeeting: d => meetingForm(null, d.client ? { clientId: d.client } : {}),
  editMeeting: d => meetingForm(byId('meetings', d.id)),
  followDone: d => {
    const m = byId('meetings', d.id); m.nextDone = true; save();
    meetingForm(null, { clientId: m.clientId, summary: m.nextStep ? m.nextStep + ' — ' : '' });
    toast('Takip tamamlandı — istersen yeni görüşmeyi kaydet');
  },
  stage: d => { const msg = setStage(client(d.id), d.v); save(); render(); toast(msg); },
  newInvoice: d => invoiceForm(null, d.client ? { clientId: d.client } : {}),
  editInvoice: d => invoiceForm(byId('invoices', d.id)),
  togglePaid: d => {
    const i = byId('invoices', d.id);
    i.paid = !i.paid; i.paidDate = i.paid ? today() : '';
    save(); render(); toast(i.paid ? `${money(i.amount)} tahsil edildi ✓` : 'Para gelmedi olarak işaretlendi');
  },
  newExpense: () => expenseForm(null),
  login: () => cloud.loginScreen(),
  newDebt: () => debtForm(null),
  editDebt: d => debtForm(byId('debts', d.id)),
  payDebt: d => payDebtForm(byId('debts', d.id)),
  accountant: d => accountantSheet(d.v || st.month),
  uploadReceipt: () => $('#receiptInput').click(),
  goReceipts: () => { st.tab = 'finans'; st.finF = 'gider'; st.clientId = null; render(); $('#main').scrollTo(0, 0); },
  editExpense: d => expenseForm(byId('expenses', d.id)),
  genInvoices: () => genInvoices(st.month),
  copyRecurring: () => copyRecurring(st.month),
  month: d => { st.month = addMonth(st.month, +d.v); render(); },
  clientF: d => { st.clientF = d.v; render(); },
  taskF: d => { st.taskF = d.v; render(); },
  debtF: d => { st.debtF = d.v; render(); },
  finF: d => { st.finF = d.v; render(); },
};

document.addEventListener('click', e => {
  const tab = e.target.closest('#tabbar [data-tab]');
  if (tab) {
    const same = st.tab === tab.dataset.tab && !st.clientId;
    st.tab = tab.dataset.tab; st.clientId = null; render();
    $('#main').scrollTo({ top: 0, behavior: same ? 'smooth' : 'auto' });
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el || el.closest('#sheet-root .sheet-body form')) return;
  const fn = acts[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el.dataset); }
});
document.addEventListener('input', e => {
  if (e.target.dataset.input === 'q') { st.q = e.target.value; $('#clist').innerHTML = clientList(); }
});
$('#receiptInput').addEventListener('change', e => { const l = [...e.target.files]; e.target.value = ''; uploadReceipts(l); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#sheet-root').firstChild) closeSheet(); });
// gün değişirse (uygulama arka planda açık kaldıysa) yenile
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#sheet-root').firstChild) render(); });

/* ---------------- bulut (Firebase) ---------------- */
const cloud = {
  on: !!window.FIREBASE_CONFIG, user: null, fb: null, ref: null, timer: null, unsub: null,
  async init() {
    if (!this.on) return;
    try {
      const V = '10.14.1', B = `https://www.gstatic.com/firebasejs/${V}/`;
      const [app, auth, fs] = await Promise.all([import(B + 'firebase-app.js'), import(B + 'firebase-auth.js'), import(B + 'firebase-firestore.js')]);
      const a = app.initializeApp(window.FIREBASE_CONFIG);
      const au = auth.getAuth(a);
      await auth.setPersistence(au, auth.browserLocalPersistence).catch(() => {});
      this.fb = { auth, fs, au, db: fs.getFirestore(a) };
      auth.onAuthStateChanged(au, u => {
        this.user = u; this.unsub?.(); this.unsub = null;
        if (u) { $('.login-screen')?.remove(); this.listen(); }
        else this.loginScreen();
        render();
      });
    } catch (e) { console.warn('bulut', e); }
  },
  listen() {
    const { fs } = this.fb;
    this.ref = fs.doc(this.fb.db, 'users', this.user.uid);
    this.unsub = fs.onSnapshot(this.ref, snap => {
      if (snap.metadata.hasPendingWrites) return;
      const r = snap.exists() ? snap.data() : null;
      const lt = db.updatedAt || 0;
      if (!r) { this.push(true); return; }
      if (r.updatedAt > lt) {
        try { db = normalize(JSON.parse(r.data)); save(true); if (!$('#sheet-root').firstChild) render(); else updateBadge(); } catch (e) {}
      } else if (r.updatedAt < lt) this.push(true);
      runSeeds();
    }, err => console.warn('bulut dinleme', err));
  },
  push(now) {
    if (!this.user || !this.ref) return;
    clearTimeout(this.timer);
    const go = () => this.fb.fs.setDoc(this.ref, { data: JSON.stringify(db), updatedAt: db.updatedAt || Date.now() })
      .catch(e => { console.warn('bulut kayıt', e); toast('Buluta kaydedilemedi — internet gelince tekrar denenecek'); });
    if (now) go(); else this.timer = setTimeout(go, 600);
  },
  loginScreen() {
    if (!this.fb || $('.login-screen')) return;
    const el = document.createElement('div');
    el.className = 'login-screen';
    el.innerHTML = `<form novalidate>
      <img src="icons/icon-192.png?v=2" alt="" class="logo">
      <h1>Aren Media</h1><p>Verilerine her cihazdan ulaşmak için giriş yap.</p>
      <input name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="off" placeholder="E-posta" required>
      <input name="pw" type="password" autocomplete="current-password" placeholder="Şifre" required>
      <button class="btn primary block" type="submit">Giriş yap</button>
      <div class="err" hidden></div>
      <button type="button" class="link" data-reset>Şifremi unuttum</button>
      ${db.clients.length ? '<button type="button" class="link" data-skip style="color:var(--ink-3)">Şimdilik girmeden devam et</button>' : ''}
    </form>`;
    document.body.appendChild(el);
    const f = $('form', el), err = $('.err', el);
    const show = m => { err.textContent = m; err.hidden = false; };
    const msg = c => ({ 'auth/invalid-credential': 'E-posta ya da şifre yanlış.', 'auth/wrong-password': 'Şifre yanlış.', 'auth/user-not-found': 'Bu e-postayla kullanıcı yok.', 'auth/too-many-requests': 'Çok fazla deneme. Biraz sonra tekrar dene.', 'auth/network-request-failed': 'İnternet bağlantısı yok.', 'auth/invalid-email': 'E-posta geçersiz.' }[c] || 'Giriş yapılamadı (' + c + ')');
    f.addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Giriş yapılıyor…';
      try { await this.fb.auth.signInWithEmailAndPassword(this.fb.au, f.email.value.trim(), f.pw.value); }
      catch (x) { show(msg(x.code)); b.disabled = false; b.textContent = 'Giriş yap'; }
    });
    $('[data-reset]', el).addEventListener('click', async () => {
      const m = f.email.value.trim(); if (!m) { show('Önce e-postanı yaz.'); return; }
      try { await this.fb.auth.sendPasswordResetEmail(this.fb.au, m); show('Şifre yenileme bağlantısı e-postana gönderildi.'); } catch (x) { show(msg(x.code)); }
    });
    $('[data-skip]', el)?.addEventListener('click', () => el.remove());
  },
  async logout() {
    this.unsub?.(); this.unsub = null; this.ref = null;
    await this.fb.auth.signOut(this.fb.au).catch(() => {});
    closeSheet();
  },
};

render();
cloud.init();

if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}

/* ---------------- güncelleme kontrolü ---------------- */
const APP_VER = 29;
async function hardRefresh() {
  try { for (const r of await navigator.serviceWorker?.getRegistrations() || []) await r.update().catch(() => {}); } catch (e) {}
  try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) {}
  location.replace(location.pathname + '?u=' + Date.now());
}
async function checkUpdate(manual) {
  if (location.protocol === 'file:') return;
  try {
    const v = parseInt(await (await fetch('version.txt?t=' + Date.now(), { cache: 'no-store' })).text(), 10);
    if (v > APP_VER) {
      if (manual || sessionStorage.getItem('aren-upd') !== String(v)) {
        sessionStorage.setItem('aren-upd', String(v));
        toast('Yeni sürüm yükleniyor…');
        setTimeout(hardRefresh, 600);
      }
    } else if (manual) toast(`Uygulama güncel ✓ (sürüm ${APP_VER})`);
  } catch (e) { if (manual) toast('İnternet yok — güncelleme kontrol edilemedi'); }
}
checkUpdate();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
if (/[?&]u=/.test(location.search)) history.replaceState(null, '', location.pathname);
