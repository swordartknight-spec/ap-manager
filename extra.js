// AP Manager add-ons: meter grid (Begin/End), floor bills, yearly tracker + bank match, spare-parts stock + ใบเบิก
import { getApps } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js'
import { getFirestore, collection, doc, getDocs, getDoc, setDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp, runTransaction } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js'

const ready = () => new Promise(r => window.APP ? r() : window.addEventListener('app-ready', r, { once: true }))
await ready()
const A = window.APP
const db = getFirestore(getApps()[0])
const { STATE, $, val, setVal, toast, money, esc, fmt, MONTHS_TH, FLOORS } = A
const FLOOR_ORDER = [4, 3, 2, 1]
const ROOMS_BY_FLOOR = f => FLOORS[f] || []
const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isNaN(n) ? null : n }
const monthKey = d => `${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`
const prevKey = k => { const [m, y] = k.split('-').map(Number); return m === 1 ? `12-${y - 1}` : `${String(m - 1).padStart(2, '0')}-${y}` }
const monthLabel = k => { const [m, y] = k.split('-').map(Number); return `${MONTHS_TH[m - 1]} ${y + 543}` }
const monthOpts = (sel) => A.getMonthOpts().map(o => `<option value="${o.key}" ${o.key === sel ? 'selected' : ''}>${o.lbl}</option>`).join('')
const thisMonth = () => monthKey(new Date())
const localDate = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10) }

// ── shared data loaders (cached per month) ──
const CACHE = { meters: {}, pays: {} }
const loadMeters = async (k, force) => {
  if (!force && CACHE.meters[k]) return CACHE.meters[k]
  const out = {}; try { (await getDocs(collection(db, 'meters', k, 'rooms'))).forEach(d => out[d.id] = d.data()) } catch {}
  STATE.meters[k] = out; return CACHE.meters[k] = out
}
const loadPays = async (k, force) => {
  if (!force && CACHE.pays[k]) return CACHE.pays[k]
  const out = {}; try { (await getDocs(collection(db, 'payments', k, 'rooms'))).forEach(d => out[d.id] = d.data()) } catch {}
  return CACHE.pays[k] = out
}
const rates = () => ({ w: Number(STATE.cfg.water) || 30, e: Number(STATE.cfg.elec) || 7 })
// one room's bill for a month (meters + rent + parking)
const billFor = (room, m, pay) => {
  const t = STATE.tenants[String(room)], { w, e } = rates()
  const wp = num(m?.wp), wc = num(m?.wc), ep = num(m?.ep), ec = num(m?.ec)
  const wu = wp != null && wc != null ? wc - wp : 0, eu = ep != null && ec != null ? ec - ep : 0
  const wamt = wu * w, eamt = eu * e
  const rent = pay?.rent != null ? Number(pay.rent) : Number(t?.rent || 0)
  const parking = Number(pay?.parking ?? t?.parking ?? 0) || 0
  return { t, wp, wc, ep, ec, wu, eu, wamt, eamt, rent, parking, total: Math.round(wamt + eamt + rent + parking) }
}

// ════════════ STYLE + NAV ════════════
document.head.insertAdjacentHTML('beforeend', `<style>
.xg{border-collapse:collapse;font-size:12px;width:auto}
.xg th,.xg td{border:1px solid var(--border);padding:0;text-align:center}
.xg th{background:var(--surface2);color:var(--text-muted);font-weight:600;padding:5px 6px;font-size:11px;white-space:nowrap}
.xg td.fl{background:var(--surface2);color:var(--text-muted);font-weight:600;padding:4px 8px;white-space:nowrap}
.xg input{width:66px;border:0;background:transparent;color:var(--text);font:12px var(--mono);padding:6px 5px;text-align:right;outline:none}
.xg input:focus{background:var(--primary-dim)}
.xg input.ch{color:var(--accent)}
.xg td.u{font-family:var(--mono);padding:5px 6px;text-align:right;min-width:56px}
.xg td.neg{color:var(--danger);font-weight:700}
.xg td.na{background:var(--bg)}
.xb{border-collapse:collapse;font-size:12px;width:100%}
.xb th,.xb td{border:1px solid var(--border);padding:5px 6px}
.xb th{background:var(--surface2);color:var(--text-muted);font-weight:600;font-size:11px;white-space:nowrap}
.xb td.n{font-family:var(--mono);text-align:right;white-space:nowrap}
.xb tr.paid td{background:rgba(34,197,94,.07)}
.xb tr.tot td{background:var(--surface2);font-weight:700}
.xb input{width:100%;min-width:70px;border:0;background:transparent;color:var(--text);font:12px var(--font);padding:3px 2px;outline:none}
.xb input:focus{background:var(--primary-dim)}
.xb td.ok{color:var(--green);text-align:center;font-weight:700;cursor:pointer}
.xb td.no{color:var(--danger);text-align:center;cursor:pointer}
.xh{font-size:11px;font-weight:700;color:var(--text-muted);letter-spacing:.5px;margin:16px 0 8px}
.xsub{font-size:12px;color:var(--text-muted);margin-bottom:10px;line-height:1.6}
.low td{background:rgba(239,68,68,.08)}
</style>`)
const ICON = {
  grid: '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1" y="1" width="12" height="12" rx="1"/><path d="M1 5h12M1 9h12M5 1v12M9 1v12"/></svg>',
  floor: '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="1" width="10" height="12" rx="1"/><path d="M2 5h10M2 9h10"/></svg>',
  year: '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12V7M5 12V4M8 12V8M11 12V2"/></svg>',
  box: '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 4.5L7 1.5l5.5 3v5L7 12.5l-5.5-3z"/><path d="M1.5 4.5L7 7.5l5.5-3M7 7.5v5"/></svg>'
}
const navItem = (page, icon, label, badge) => `<div class="ni" data-page="${page}" onclick="navTo('${page}')">${icon}${label}${badge ? `<span class="nbadge" id="${badge}" style="display:none">0</span>` : ''}</div>`
document.querySelector('.ni[data-page="meter"]').insertAdjacentHTML('beforebegin', navItem('mgrid', ICON.grid, 'จดมิเตอร์ (ตาราง)'))
document.querySelector('.ni[data-page="billing"]').insertAdjacentHTML('afterend', navItem('fbill', ICON.floor, 'บิลรายชั้น') + navItem('yearly', ICON.year, 'สรุปรายปี / จับคู่โอน'))
document.querySelector('.ni[data-page="repair"]').insertAdjacentHTML('afterend', navItem('stock', ICON.box, 'สต็อก & ใบเบิก', 'rq-badge'))
const content = document.querySelector('.content')
for (const id of ['mgrid', 'fbill', 'yearly', 'stock']) content.insertAdjacentHTML('beforeend', `<div id="${id}-page" class="page"></div>`)

window.EXTRA = {
  titles: { mgrid: 'จดมิเตอร์ (ตาราง)', fbill: 'บิลรายชั้น', yearly: 'สรุปรายปี / จับคู่โอน', stock: 'สต็อกอะไหล่ & ใบเบิก' },
  actions: {},
  renders: {},
  onLoad: () => refreshRqBadge()
}

// ════════════ 1. METER GRID (Begin / End / Calculation) ════════════
let MG = { month: thisMonth(), kind: 'e', begin: {}, end: {}, dirty: false }
const KIND = { e: { label: 'ไฟฟ้า', p: 'ep', c: 'ec' }, w: { label: 'น้ำ', p: 'wp', c: 'wc' } }
EXTRA.renders.mgrid = async () => {
  const pg = $('mgrid-page')
  pg.innerHTML = `<div class="fbar">
      <select class="fi" id="mg-month" style="width:165px" onchange="mgMonth(this.value)">${monthOpts(MG.month)}</select>
      <div class="tab-bar" style="margin:0;border:0">${Object.entries(KIND).map(([k, v]) => `<div class="tab ${MG.kind === k ? 'active' : ''}" onclick="mgKind('${k}')">${k === 'e' ? '⚡' : '💧'} ${v.label}</div>`).join('')}</div>
      <button class="btn btn-p btn-sm" onclick="mgSave()">บันทึก</button>
      <button class="btn btn-sm" onclick="mgExport()">⬇ Excel</button>
    </div>
    <div class="xsub">พิมพ์ <b>ครั้งนี้ (End)</b> ทีละห้อง กด Enter ไปห้องถัดไป · <b>ครั้งก่อน (Begin)</b> ดึงจากเดือนก่อนให้อัตโนมัติ แก้ได้ (เช่น เปลี่ยนมิเตอร์) · ช่องสีแดง = หน่วยติดลบ ตรวจอีกครั้ง</div>
    <div id="mg-body">กำลังโหลด...</div>`
  if (MG.loaded !== MG.month) await mgLoad()
  mgDraw()
}
window.addEventListener('beforeunload', e => { if (MG.dirty) { e.preventDefault(); e.returnValue = '' } })
const mgLoad = async () => {
  const cur = await loadMeters(MG.month), prev = await loadMeters(prevKey(MG.month))
  MG.begin = {}; MG.end = {}
  for (const f of FLOOR_ORDER) for (const r of ROOMS_BY_FLOOR(f)) {
    const id = String(r), m = cur[id] || {}, pm = prev[id] || {}
    for (const k of ['e', 'w']) {
      const { p, c } = KIND[k]
      const b = num(m[p]) ?? num(pm[c]); const e = num(m[c])
      MG.begin[k + id] = b; MG.end[k + id] = e
    }
  }
  MG.dirty = false; MG.loaded = MG.month
}
const mgGrid = (title, sub, cell) => {
  const maxCols = Math.max(...FLOOR_ORDER.map(f => ROOMS_BY_FLOOR(f).length))
  return `<div class="xh">${title}</div><div class="card tbl-wrap" style="margin-bottom:6px"><table class="xg"><thead><tr><th>${sub}</th>${Array.from({ length: maxCols }, (_, i) => `<th>${String(i + 1).padStart(2, '0')}</th>`).join('')}</tr></thead><tbody>
    ${FLOOR_ORDER.map(f => `<tr><td class="fl">ชั้น ${f}</td>${Array.from({ length: maxCols }, (_, i) => { const r = ROOMS_BY_FLOOR(f)[i]; return r ? cell(String(r)) : '<td class="na"></td>' }).join('')}</tr>`).join('')}
  </tbody></table></div>`
}
const mgDraw = () => {
  const k = MG.kind, { w, e } = rates(), rate = k === 'e' ? e : w
  const inp = (grp, id) => `<td title="ห้อง ${id}"><div style="font-size:9px;color:var(--text-dim);text-align:left;padding:2px 4px 0">${id}</div><input inputmode="numeric" data-g="${grp}" data-id="${id}" value="${MG[grp][k + id] ?? ''}" onchange="mgSet(this)" onkeydown="mgKey(event,this)"></td>`
  let totU = 0
  const calc = id => { const b = MG.begin[k + id], en = MG.end[k + id]; if (b == null || en == null) return '<td class="u" style="color:var(--text-dim)">–</td>'; const u = en - b; totU += u
    return `<td class="u ${u < 0 ? 'neg' : ''}" title="฿${money(u * rate)}">${money(u)}<div style="font-size:9px;color:var(--text-muted)">฿${money(u * rate)}</div></td>` }
  $('mg-body').innerHTML =
    mgGrid(`ครั้งนี้ (End) · ${KIND[k].label} · ${monthLabel(MG.month)}`, 'ห้อง', id => inp('end', id)) +
    mgGrid('ครั้งก่อน (Begin)', 'ห้อง', id => inp('begin', id)) +
    mgGrid(`หน่วยที่ใช้ (Calculation) · ฿${rate}/หน่วย`, 'ห้อง', calc) +
    `<div class="xsub" style="margin-top:8px">รวมทั้งตึก: <b style="color:#fff">${money(totU)} หน่วย · ฿${money(totU * rate)}</b></div>`
}
window.mgSet = el => { const v = num(el.value); MG[el.dataset.g][MG.kind + el.dataset.id] = v; el.classList.add('ch'); MG.dirty = true; clearTimeout(MG.t); MG.t = setTimeout(() => { const a = document.activeElement; const sel = a?.dataset?.id ? `[data-g="${a.dataset.g}"][data-id="${a.dataset.id}"]` : null; mgDraw(); if (sel) $('mg-body').querySelector('input' + sel)?.focus() }, 600) }
window.mgKey = (ev, el) => { if (ev.key !== 'Enter') return; ev.preventDefault(); el.dispatchEvent(new Event('change')); const all = [...$('mg-body').querySelectorAll(`input[data-g="${el.dataset.g}"]`)]; const i = all.indexOf(el); all[i + 1]?.focus(); all[i + 1]?.select() }
window.mgKind = async k => { MG.kind = k; await EXTRA.renders.mgrid() }
window.mgMonth = async m => { if (MG.dirty && !confirm('ยังไม่ได้บันทึก เปลี่ยนเดือนเลย?')) return EXTRA.renders.mgrid(); MG.month = m; MG.loaded = null; await EXTRA.renders.mgrid() }
window.mgSave = async () => {
  let n = 0
  for (const f of FLOOR_ORDER) for (const r of ROOMS_BY_FLOOR(f)) {
    const id = String(r), data = {}
    for (const k of ['e', 'w']) { const { p, c } = KIND[k]; if (MG.begin[k + id] != null) data[p] = MG.begin[k + id]; if (MG.end[k + id] != null) data[c] = MG.end[k + id] }
    if (Object.keys(data).length) { await setDoc(doc(db, 'meters', MG.month, 'rooms', id), data, { merge: true }); n++ }
  }
  await loadMeters(MG.month, true); MG.dirty = false; toast(`บันทึกมิเตอร์ ${n} ห้อง · ${monthLabel(MG.month)} ✓`); mgDraw()
}
const loadXLSX = () => new Promise((res, rej) => { if (window.XLSX) return res(window.XLSX); const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = () => res(window.XLSX); s.onerror = rej; document.head.appendChild(s) })
window.mgExport = async () => {
  const X = await loadXLSX(), wb = X.utils.book_new()
  for (const [title, grp] of [['Begin', 'begin'], ['End', 'end'], ['Calculation', null]]) {
    const aoa = []
    for (const k of ['e', 'w']) {
      aoa.push([k === 'e' ? 'Electricity' : 'Water'])
      for (const f of FLOOR_ORDER) {
        const rs = ROOMS_BY_FLOOR(f); aoa.push(['', ...rs])
        aoa.push([`Floor ${f}`, ...rs.map(r => { const id = String(r); if (grp) return MG[grp][k + id] ?? ''; const b = MG.begin[k + id], e = MG.end[k + id]; return b == null || e == null ? '' : e - b })])
      }
      aoa.push([])
    }
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(aoa), title)
  }
  X.writeFile(wb, `meter_${MG.month}.xlsx`)
}

// ════════════ 2. FLOOR BILLS (like Floor 4–1 sheets) ════════════
let FB = { month: thisMonth() }
EXTRA.renders.fbill = async () => {
  $('fbill-page').innerHTML = `<div class="fbar">
      <select class="fi" style="width:165px" onchange="FB_month(this.value)">${monthOpts(FB.month)}</select>
      <button class="btn btn-sm" onclick="fbPrint()">🖨 พิมพ์</button>
      <button class="btn btn-sm" onclick="fbExport()">⬇ Excel</button>
      <span style="font-size:11.5px;color:var(--text-muted)">น้ำ ฿${rates().w} · ไฟ ฿${rates().e} ต่อหน่วย (แก้ที่หน้า มิเตอร์น้ำ-ไฟ)</span>
    </div>
    <div class="xsub">มิเตอร์มาจากหน้า <b>จดมิเตอร์ (ตาราง)</b> · ใส่ <b>วันที่จ่าย</b> + <b>ผู้รับเงิน</b> แล้วระบบบันทึกเองทันที (แถวเป็นสีเขียว = จ่ายแล้ว)</div>
    <div id="fb-body">กำลังโหลด...</div>`
  await Promise.all([loadMeters(FB.month), loadPays(FB.month)]); fbDraw()
}
window.FB_month = m => { FB.month = m; EXTRA.renders.fbill() }
const fbRows = () => {
  const md = CACHE.meters[FB.month] || {}, pd = CACHE.pays[FB.month] || {}
  return FLOOR_ORDER.map(f => ({ f, rows: ROOMS_BY_FLOOR(f).map(r => { const id = String(r); return { id, b: billFor(r, md[id], pd[id]), p: pd[id] || {} } }) }))
}
const fbDraw = () => {
  let gW = 0, gE = 0, gT = 0, gPaid = 0
  const html = fbRows().map(({ f, rows }) => {
    let fW = 0, fE = 0, fT = 0
    const tr = rows.map(({ id, b, p }) => {
      fW += b.wamt; fE += b.eamt; fT += b.total; if (p.paidDate) gPaid += b.total
      const inp = (field, v, type = 'text', w = '') => `<input type="${type}" value="${esc(v ?? '')}" style="${w}" onchange="fbSet('${id}','${field}',this.value)">`
      return `<tr class="${p.paidDate ? 'paid' : ''}"><td style="font-family:var(--mono);font-weight:700;color:var(--primary)">${id}</td><td>${esc(b.t?.name || '')}</td>
        <td class="n">${b.wp ?? ''}</td><td class="n">${b.wc ?? ''}</td><td class="n">${b.wc != null ? b.wu : ''}</td><td class="n">${money(b.wamt)}</td>
        <td class="n">${b.ep ?? ''}</td><td class="n">${b.ec ?? ''}</td><td class="n">${b.ec != null ? b.eu : ''}</td><td class="n">${money(b.eamt)}</td>
        <td class="n">${money(b.rent)}</td><td>${inp('parking', b.parking || '', 'number', 'width:60px;text-align:right')}</td>
        <td class="n" style="font-weight:700;color:#fff">${money(b.total)}</td>
        <td>${inp('paidDate', p.paidDate || '', 'date', 'min-width:118px')}</td><td>${inp('receiver', p.receiver)}</td><td>${inp('note', p.note)}</td></tr>`
    }).join('')
    gW += fW; gE += fE; gT += fT
    return `<div class="xh">ชั้น ${f}</div><div class="card tbl-wrap"><table class="xb"><thead>
      <tr><th rowspan="2">ห้อง</th><th rowspan="2">ชื่อผู้เช่า</th><th colspan="4">ค่าน้ำ</th><th colspan="4">ค่าไฟฟ้า</th><th rowspan="2">ค่าเช่าห้อง</th><th rowspan="2">ค่าจอดรถ</th><th rowspan="2">รวมเป็นเงิน</th><th rowspan="2">วันที่จ่าย</th><th rowspan="2">ผู้รับเงิน</th><th rowspan="2">หมายเหตุ</th></tr>
      <tr><th>จดครั้งก่อน</th><th>จดครั้งนี้</th><th>หน่วย</th><th>รวมเป็น</th><th>จดครั้งก่อน</th><th>จดครั้งนี้</th><th>หน่วย</th><th>รวมเป็น</th></tr></thead>
      <tbody>${tr}<tr class="tot"><td></td><td>รวมยอดชั้น ${f}</td><td colspan="3"></td><td class="n">${money(fW)}</td><td colspan="3"></td><td class="n">${money(fE)}</td><td colspan="2"></td><td class="n">${money(fT)}</td><td colspan="3"></td></tr></tbody></table></div>`
  }).join('')
  $('fb-body').innerHTML = `<div class="card" style="padding:12px 16px;display:flex;gap:28px;flex-wrap:wrap;font-size:12.5px">
      <div>รวมทั้งตึก <b style="color:#fff;font-size:16px">฿${money(gT)}</b></div><div>ค่าน้ำ ฿${money(gW)}</div><div>ค่าไฟ ฿${money(gE)}</div>
      <div style="color:var(--green)">รับแล้ว ฿${money(gPaid)}</div><div style="color:var(--danger)">ค้าง ฿${money(gT - gPaid)}</div></div>` + html
}
window.fbSet = async (id, field, v) => {
  const k = FB.month, pd = CACHE.pays[k] || (CACHE.pays[k] = {}), p = pd[id] || (pd[id] = {})
  p[field] = field === 'parking' ? (num(v) || 0) : v
  const b = billFor(id, (CACHE.meters[k] || {})[id], p)
  const data = { [field]: p[field], amount: b.total, rent: b.rent, updatedAt: serverTimestamp() }
  if (field === 'paidDate' && v && !p.receiver) { p.receiver = data.receiver = STATE.user?.email === 'pin@ap-manager.app' ? 'แอดมิน' : (STATE.user?.email || '') }
  await setDoc(doc(db, 'payments', k, 'rooms', id), data, { merge: true })
  if (field === 'parking' && b.t) { await setDoc(doc(db, 'tenants', id), { parking: p.parking }, { merge: true }); b.t.parking = p.parking }
  fbDraw(); toast('บันทึกแล้ว ✓')
}
const fbAoa = () => {
  const aoa = [['เดือน :', monthLabel(FB.month)]]
  for (const { f, rows } of fbRows()) {
    aoa.push([], [`ชั้น ${f}`], ['ห้อง', 'ชื่อผู้เช่า', 'น้ำ ครั้งก่อน', 'น้ำ ครั้งนี้', 'หน่วย', 'รวมเป็น', 'ไฟ ครั้งก่อน', 'ไฟ ครั้งนี้', 'หน่วย', 'รวมเป็น', 'ค่าเช่าห้อง', 'ค่าจอดรถ', 'รวมเป็นเงิน', 'วันที่จ่าย', 'ผู้รับเงิน', 'หมายเหตุ'])
    for (const { id, b, p } of rows) aoa.push([Number(id), b.t?.name || '', b.wp ?? '', b.wc ?? '', b.wc != null ? b.wu : '', b.wamt, b.ep ?? '', b.ec ?? '', b.ec != null ? b.eu : '', b.eamt, b.rent, b.parking || '', b.total, p.paidDate || '', p.receiver || '', p.note || ''])
  }
  return aoa
}
window.fbExport = async () => { const X = await loadXLSX(), wb = X.utils.book_new(); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(fbAoa()), 'Bills'); X.writeFile(wb, `bills_${FB.month}.xlsx`) }
window.fbPrint = () => {
  const w = window.open('', '_blank'); if (!w) return toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์', 'error')
  const body = fbRows().map(({ f, rows }) => `<h3>ชั้น ${f}</h3><table><tr><th>ห้อง</th><th>ชื่อผู้เช่า</th><th>น้ำก่อน</th><th>น้ำนี้</th><th>หน่วย</th><th>ค่าน้ำ</th><th>ไฟก่อน</th><th>ไฟนี้</th><th>หน่วย</th><th>ค่าไฟ</th><th>ค่าเช่า</th><th>จอดรถ</th><th>รวม</th><th>วันที่จ่าย</th><th>ผู้รับเงิน</th></tr>
    ${rows.map(({ id, b, p }) => `<tr><td>${id}</td><td style="text-align:left">${esc(b.t?.name || '')}</td><td>${b.wp ?? ''}</td><td>${b.wc ?? ''}</td><td>${b.wc != null ? b.wu : ''}</td><td>${money(b.wamt)}</td><td>${b.ep ?? ''}</td><td>${b.ec ?? ''}</td><td>${b.ec != null ? b.eu : ''}</td><td>${money(b.eamt)}</td><td>${money(b.rent)}</td><td>${b.parking || ''}</td><td><b>${money(b.total)}</b></td><td>${esc(p.paidDate || '')}</td><td>${esc(p.receiver || '')}</td></tr>`).join('')}</table>`).join('')
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>บิลรายชั้น ${monthLabel(FB.month)}</title><style>body{font-family:'Sarabun','IBM Plex Sans Thai',sans-serif;font-size:11px;padding:12px}table{border-collapse:collapse;width:100%;margin-bottom:8px}th,td{border:1px solid #999;padding:3px 4px;text-align:right}th{background:#eee;text-align:center}h3{margin:10px 0 4px}h2{margin:0 0 6px}@media print{button{display:none}h3{page-break-before:auto}}</style></head><body><h2>พิธานทอง · บิลประจำเดือน ${monthLabel(FB.month)}</h2>${body}<button onclick="print()">🖨 พิมพ์</button></body></html>`)
  w.document.close()
}

// ════════════ 3. YEARLY TRACKER (Sheet5) + BANK MATCH (Sheet6) ════════════
let YR = { year: new Date().getFullYear(), month: thisMonth(), bank: [] }
window.YR = YR
EXTRA.renders.yearly = async () => {
  const years = [0, 1, 2].map(i => new Date().getFullYear() - i)
  $('yearly-page').innerHTML = `<div class="tab-bar"><div class="tab ${!YR.tab ? 'active' : ''}" onclick="YR_tab('')">สรุปรายปี (จ่ายแล้ว ✓)</div><div class="tab ${YR.tab === 'bank' ? 'active' : ''}" onclick="YR_tab('bank')">จับคู่รายการโอน (เดินบัญชี)</div></div><div id="yr-body"></div>`
  if (YR.tab === 'bank') return bankDraw()
  $('yr-body').innerHTML = `<div class="fbar"><select class="fi" style="width:130px" onchange="YR_year(this.value)">${years.map(y => `<option value="${y}" ${y === YR.year ? 'selected' : ''}>ปี ${y + 543}</option>`).join('')}</select>
    <span class="xsub" style="margin:0">ยอดบิลแต่ละเดือน · ✓ = จ่ายแล้ว (มีวันที่จ่าย) · แตะ ✗ เพื่อบันทึกว่าจ่ายแล้ววันนี้</span></div><div id="yr-grid">กำลังโหลด...</div>`
  const keys = Array.from({ length: 12 }, (_, i) => `${String(i + 1).padStart(2, '0')}-${YR.year}`)
  await Promise.all(keys.flatMap(k => [loadMeters(k), loadPays(k)]))
  const inc = Array(12).fill(0), billed = Array(12).fill(0)
  const rows = FLOOR_ORDER.flatMap(f => ROOMS_BY_FLOOR(f)).map(r => {
    const id = String(r)
    return `<tr><td style="font-family:var(--mono);font-weight:700;color:var(--primary)">${id}</td>${keys.map((k, i) => {
      const m = CACHE.meters[k][id], p = CACHE.pays[k][id]
      const amt = p?.amount != null ? Number(p.amount) : (m && (m.ec != null || m.wc != null) && STATE.tenants[id] ? billFor(r, m, p).total : null)
      if (amt == null && !p?.paidDate) return '<td></td><td></td>'
      billed[i] += amt || 0; if (p?.paidDate) inc[i] += amt || 0
      return `<td class="n">${amt != null ? money(amt) : ''}</td>${p?.paidDate ? `<td class="ok" title="${esc(p.paidDate)} ${esc(p.receiver || '')}">✓</td>` : `<td class="no" onclick="yrMarkPaid('${k}','${id}')">✗</td>`}`
    }).join('')}</tr>`
  }).join('')
  $('yr-grid').innerHTML = `<div class="card tbl-wrap"><table class="xb"><thead><tr><th rowspan="2">ห้อง</th>${keys.map(k => `<th colspan="2">${MONTHS_TH[Number(k.slice(0, 2)) - 1].slice(0, 3)}.</th>`).join('')}</tr><tr>${keys.map(() => '<th>ยอด</th><th>จ่าย</th>').join('')}</tr></thead>
    <tbody>${rows}<tr class="tot"><td>รับแล้ว</td>${inc.map(v => `<td class="n" colspan="2">${v ? money(v) : ''}</td>`).join('')}</tr><tr class="tot"><td>ยอดบิล</td>${billed.map(v => `<td class="n" colspan="2">${v ? money(v) : ''}</td>`).join('')}</tr></tbody></table></div>
    <div class="xsub" style="margin-top:8px">รายได้รวมทั้งปี (รับแล้ว): <b style="color:#fff">฿${money(inc.reduce((a, b) => a + b, 0))}</b></div>`
}
window.YR_tab = t => { YR.tab = t; EXTRA.renders.yearly() }
window.YR_year = y => { YR.year = Number(y); EXTRA.renders.yearly() }
window.yrMarkPaid = async (k, id) => {
  if (!confirm(`บันทึกว่าห้อง ${id} จ่ายแล้ว (${monthLabel(k)}) วันนี้?`)) return
  const b = billFor(id, CACHE.meters[k][id], CACHE.pays[k][id])
  const data = { paidDate: localDate(), receiver: 'แอดมิน', amount: b.total, rent: b.rent, updatedAt: serverTimestamp() }
  await setDoc(doc(db, 'payments', k, 'rooms', id), data, { merge: true }); CACHE.pays[k][id] = { ...(CACHE.pays[k][id] || {}), ...data }
  toast('บันทึกแล้ว ✓'); EXTRA.renders.yearly()
}

// bank statement → rooms (match by exact bill amount)
const TH_MON = { 'ม.ค.': 1, 'ก.พ.': 2, 'มี.ค.': 3, 'เม.ย.': 4, 'พ.ค.': 5, 'มิ.ย.': 6, 'ก.ค.': 7, 'ส.ค.': 8, 'ก.ย.': 9, 'ต.ค.': 10, 'พ.ย.': 11, 'ธ.ค.': 12 }
const parseDate = s => {
  s = String(s ?? '').trim(); let m
  if ((m = s.match(/(\d{1,2})\s*(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.)\s*(\d{2,4})(?:\s+(\d{1,2}:\d{2}))?/))) {
    let y = Number(m[3]); if (y < 100) y += 2500; if (y > 2400) y -= 543
    return { date: `${y}-${String(TH_MON[m[2]]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`, time: m[4] || '' }
  }
  if ((m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:\s+(\d{1,2}:\d{2}))?/))) {
    let y = Number(m[3]); if (y < 100) y += 2000; if (y > 2400) y -= 543
    return { date: `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`, time: m[4] || '' }
  }
  if ((m = s.match(/(\d{4})-(\d{2})-(\d{2})/))) return { date: m[0], time: '' }
  return null
}
const bankDraw = () => {
  $('yr-body').innerHTML = `<div class="xsub">วางรายการเดินบัญชี (คัดลอกจาก Excel / เว็บธนาคาร) หรือเลือกไฟล์ .xlsx / .csv · ระบบจับคู่ <b>ยอดเงินเข้า</b> กับ <b>ยอดบิลของห้อง</b> ในเดือนที่เลือก (ห้องที่ยังไม่จ่าย) แล้วกดบันทึก</div>
    <div class="fbar"><select class="fi" id="bk-m" style="width:165px" onchange="YR.month=this.value;bankMatch()">${monthOpts(YR.month)}</select>
      <label class="btn btn-sm" style="cursor:pointer">📄 เลือกไฟล์<input type="file" accept=".xlsx,.xls,.csv" style="display:none" onchange="bankFile(this)"></label>
      <button class="btn btn-sm" onclick="bankParse(document.getElementById('bk-paste').value)">อ่านข้อความที่วาง</button></div>
    <textarea class="fi" id="bk-paste" rows="4" placeholder="วางรายการเดินบัญชีที่นี่ (ทั้งตาราง รวมหัวตาราง)"></textarea>
    <div id="bk-cols" style="margin-top:10px"></div><div id="bk-out" style="margin-top:10px"></div>`
  if (YR.bank.length) bankCols()
}
window.bankFile = async inp => {
  const f = inp.files[0]; if (!f) return
  const X = await loadXLSX(), wb = X.read(await f.arrayBuffer(), { type: 'array' })
  YR.raw = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }); inp.value = ''; bankGuess()
}
window.bankParse = txt => {
  if (!txt.trim()) return toast('ยังไม่ได้วางข้อมูล', 'error')
  YR.raw = txt.split(/\r?\n/).filter(l => l.trim()).map(l => l.includes('\t') ? l.split('\t') : l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.replace(/^"|"$/g, '')))
  bankGuess()
}
const bankGuess = () => {
  const rows = YR.raw || []; const hi = rows.findIndex(r => r.some(c => /เข้าบัญชี|ฝาก|deposit|credit|จำนวนเงินเข้า/i.test(c)))
  const head = hi >= 0 ? rows[hi] : []
  const find = re => head.findIndex(c => re.test(c))
  const ncol = Math.max(...rows.map(r => r.length))
  const dateCol = Math.max(0, find(/วันที่|date|เวลา/i) >= 0 ? find(/วันที่|date|เวลา/i) : [...Array(ncol).keys()].find(i => rows.slice(hi + 1, hi + 6).some(r => parseDate(r[i]))) ?? 0)
  YR.cols = { start: hi + 1, date: dateCol, amt: find(/เข้าบัญชี|ฝาก|deposit|credit|จำนวนเงินเข้า/i), desc: [find(/คำอธิบาย|description|detail/i), head.findIndex((c, i) => /รายการ/.test(c) && !/วันที่|เวลา/.test(c))].find(i => i >= 0) ?? -1 }
  YR.ncol = ncol; bankCols()
}
const bankCols = () => {
  const c = YR.cols, sample = (YR.raw || [])[c.start] || []
  const sel = (key, label) => `<label style="font-size:11.5px;color:var(--text-muted)">${label} <select class="fi" style="width:auto;display:inline-block;padding:4px 6px" onchange="YR.cols.${key}=Number(this.value);bankMatch()"><option value="-1">–</option>${Array.from({ length: YR.ncol }, (_, i) => `<option value="${i}" ${c[key] === i ? 'selected' : ''}>คอลัมน์ ${i + 1}: ${esc(String(sample[i] ?? '').slice(0, 18))}</option>`).join('')}</select></label>`
  $('bk-cols').innerHTML = `<div class="fbar">${sel('date', 'วันที่')} ${sel('amt', 'ยอดเงินเข้า')} ${sel('desc', 'คำอธิบาย')}</div>`
  bankMatch()
}
window.bankMatch = async () => {
  if (!YR.raw) return
  const k = YR.month, c = YR.cols; await Promise.all([loadMeters(k), loadPays(k)])
  if (c.amt < 0) { $('bk-out').innerHTML = '<div class="xsub">เลือกคอลัมน์ "ยอดเงินเข้า" ก่อน</div>'; return }
  const unpaid = {}
  for (const f of FLOOR_ORDER) for (const r of ROOMS_BY_FLOOR(f)) { const id = String(r); const p = CACHE.pays[k][id]; if (p?.paidDate || !STATE.tenants[id]) continue; const amt = billFor(r, CACHE.meters[k][id], p).total; if (amt > 0) (unpaid[amt] = unpaid[amt] || []).push(id) }
  YR.bank = YR.raw.slice(c.start).map((r, i) => ({ i, d: parseDate(r[c.date]), amt: num(r[c.amt]), desc: c.desc >= 0 ? r[c.desc] : '' })).filter(x => x.amt > 0)
  const used = new Set()
  for (const x of YR.bank) { const cands = (unpaid[Math.round(x.amt)] || []).filter(id => !used.has(id)); x.cands = unpaid[Math.round(x.amt)] || []; x.room = cands.length === 1 ? cands[0] : ''; if (x.room) used.add(x.room) }
  const allRooms = FLOOR_ORDER.flatMap(f => ROOMS_BY_FLOOR(f)).map(String)
  $('bk-out').innerHTML = !YR.bank.length ? '<div class="xsub">ไม่พบยอดเงินเข้าในคอลัมน์ที่เลือก</div>' : `<div class="card tbl-wrap"><table class="xb"><thead><tr><th></th><th>วันที่</th><th>ยอดเข้า</th><th>คำอธิบาย</th><th>ห้อง</th><th>ยอดบิล</th></tr></thead><tbody>
    ${YR.bank.map((x, j) => `<tr><td style="text-align:center"><input type="checkbox" id="bk-c${j}" ${x.room ? 'checked' : ''} style="width:16px;height:16px"></td><td>${esc(x.d ? fmt(x.d.date) + ' ' + x.d.time : '?')}</td><td class="n">${money(x.amt)}</td><td>${esc(String(x.desc).slice(0, 40))}</td>
      <td><select class="fi" id="bk-r${j}" style="padding:3px 5px;width:auto" onchange="document.getElementById('bk-c${j}').checked=!!this.value"><option value="">${x.cands.length > 1 ? 'เลือก (' + x.cands.join('/') + ')' : 'Not found'}</option>${allRooms.map(id => `<option ${x.room === id ? 'selected' : ''}>${id}</option>`).join('')}</select></td>
      <td class="n">${x.room ? money(billFor(x.room, CACHE.meters[k][x.room], CACHE.pays[k][x.room]).total) : ''}</td></tr>`).join('')}
    </tbody></table></div><div class="fbar" style="margin-top:10px"><button class="btn btn-p btn-sm" onclick="bankSave()">✓ บันทึกการชำระที่เลือก (${monthLabel(k)})</button><span class="xsub" style="margin:0">จับคู่ได้ ${YR.bank.filter(x => x.room).length}/${YR.bank.length} รายการ</span></div>`
}
window.bankSave = async () => {
  const k = YR.month; let n = 0
  for (const [j, x] of YR.bank.entries()) {
    if (!$('bk-c' + j)?.checked) continue; const id = $('bk-r' + j).value; if (!id) continue
    const b = billFor(id, CACHE.meters[k][id], CACHE.pays[k][id])
    const data = { paidDate: x.d?.date || localDate(), receiver: 'โอนธนาคาร', bankRef: `${x.d?.time || ''} ${String(x.desc).slice(0, 60)}`.trim(), paidAmount: x.amt, amount: b.total, rent: b.rent, updatedAt: serverTimestamp() }
    await setDoc(doc(db, 'payments', k, 'rooms', id), data, { merge: true }); CACHE.pays[k][id] = { ...(CACHE.pays[k][id] || {}), ...data }; n++
  }
  toast(`บันทึกการชำระ ${n} ห้อง ✓`); bankMatch()
}

// ════════════ 4. SPARE-PARTS STOCK + ใบเบิก ════════════
let ST = { tab: 'stock', items: [], rqs: [] }
const loadStock = async () => { ST.items = (await getDocs(collection(db, 'stock_items'))).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.cat || '').localeCompare(b.cat || '') || a.name.localeCompare(b.name)) }
const loadRqs = async () => { ST.rqs = (await getDocs(query(collection(db, 'requisitions'), orderBy('createdAt', 'desc')))).docs.map(d => ({ id: d.id, ...d.data() })) }
const refreshRqBadge = async () => { try { await loadRqs(); const n = ST.rqs.filter(r => r.status === 'pending').length; const b = $('rq-badge'); if (b) { b.style.display = n ? 'inline' : 'none'; b.textContent = n } } catch (e) { console.warn(e) } }
const rqNo = r => 'RQ-' + (r.createdAt?.toDate ? r.createdAt.toDate().toISOString().slice(2, 10).replace(/-/g, '') : '') + '-' + r.id.slice(-4).toUpperCase()
const rqWhen = r => r.createdAt?.toDate ? r.createdAt.toDate().toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
const reqUrl = () => new URL('requisition.html', location.href.split('?')[0].split('#')[0]).toString()
EXTRA.renders.stock = async () => {
  $('stock-page').innerHTML = `<div class="tab-bar">${[['stock', 'สต็อกคงเหลือ'], ['pending', 'ใบเบิกรออนุมัติ'], ['history', 'ประวัติใบเบิก']].map(([k, l]) => `<div class="tab ${ST.tab === k ? 'active' : ''}" onclick="ST_tab('${k}')">${l}${k === 'pending' ? ` <span id="st-pn"></span>` : ''}</div>`).join('')}
    <div style="margin-left:auto;display:flex;gap:6px;align-items:center"><a class="btn btn-p btn-sm" href="requisition.html" target="_blank">📝 เขียนใบเบิก</a><button class="btn btn-sm owner-only" onclick="stLink()">🔗 ลิงก์ใบเบิกสำหรับช่าง</button></div></div><div id="st-body">กำลังโหลด...</div>`
  await Promise.all([loadStock(), loadRqs()]); stDraw()
}
window.ST_tab = t => { ST.tab = t; EXTRA.renders.stock() }
const stDraw = () => {
  const pend = ST.rqs.filter(r => r.status === 'pending'); $('st-pn').textContent = pend.length ? `(${pend.length})` : ''
  const b = $('rq-badge'); if (b) { b.style.display = pend.length ? 'inline' : 'none'; b.textContent = pend.length }
  if (ST.tab === 'stock') {
    const low = ST.items.filter(i => Number(i.qty) <= Number(i.min || 0)).length
    $('st-body').innerHTML = `<div class="fbar"><button class="btn btn-p btn-sm owner-only" onclick="stEdit()">+ เพิ่มรายการอะไหล่</button>${low ? `<span style="color:var(--danger);font-size:12px">⚠ ใกล้หมด ${low} รายการ</span>` : ''}</div>
      <div class="card tbl-wrap"><table class="xb"><thead><tr><th>หมวด</th><th>รายการ</th><th>หน่วย</th><th>คงเหลือ</th><th>ขั้นต่ำ</th><th class="owner-only">ราคา/หน่วย</th><th>ที่เก็บ</th><th class="owner-only"></th></tr></thead><tbody>
      ${ST.items.map(i => `<tr class="${Number(i.qty) <= Number(i.min || 0) ? 'low' : ''}"><td>${esc(i.cat || '')}</td><td>${esc(i.name)}</td><td>${esc(i.unit || '')}</td><td class="n" style="font-weight:700;color:${Number(i.qty) <= Number(i.min || 0) ? 'var(--danger)' : '#fff'}">${money(i.qty)}</td><td class="n">${money(i.min || 0)}</td><td class="n owner-only">${i.cost ? money(i.cost) : ''}</td><td>${esc(i.loc || '')}</td>
        <td class="owner-only" style="white-space:nowrap"><button class="btn btn-xs" onclick="stIn('${i.id}')">+ รับเข้า</button> <button class="btn btn-xs" onclick="stEdit('${i.id}')">แก้ไข</button></td></tr>`).join('') || '<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:20px">ยังไม่มีรายการ · กด "+ เพิ่มรายการอะไหล่"</td></tr>'}
      </tbody></table></div>`
    return
  }
  const list = ST.tab === 'pending' ? pend : ST.rqs.filter(r => r.status !== 'pending')
  $('st-body').innerHTML = list.map(r => {
    const lines = (r.items || []).map(x => { const it = ST.items.find(i => i.id === x.itemId); const short = ST.tab === 'pending' && it && Number(it.qty) < Number(x.qty)
      return `<tr><td>${esc(x.name)}</td><td class="n">${money(x.qty)} ${esc(x.unit || '')}</td>${ST.tab === 'pending' ? `<td class="n" style="color:${short ? 'var(--danger)' : 'var(--text-muted)'}">${it ? 'คงเหลือ ' + money(it.qty) : 'ไม่พบในสต็อก'}</td>` : ''}</tr>` }).join('')
    const st = { approved: '<span class="badge bo">อนุมัติแล้ว</span>', rejected: '<span class="badge br">ไม่อนุมัติ</span>' }[r.status] || '<span class="badge bm">รออนุมัติ</span>'
    return `<div class="card" style="padding:14px 16px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px"><div style="font-weight:600;color:#fff">${esc(rqNo(r))} · ${esc(r.requester)} ${st}</div><div style="font-size:11px;color:var(--text-muted)">${esc(rqWhen(r))}</div></div>
      <div style="font-size:12.5px;margin-bottom:6px">สถานที่: <b>${esc(r.place || '-')}</b> · เหตุผล: ${esc(r.reason || '')}</div>
      <table class="xb" style="width:auto;min-width:320px">${lines}</table>
      ${r.status !== 'pending' ? `<div style="font-size:11px;color:var(--text-muted);margin-top:6px">${r.status === 'approved' ? 'อนุมัติ' : 'ไม่อนุมัติ'} ${r.decidedAt?.toDate ? r.decidedAt.toDate().toLocaleString('th-TH') : ''}${r.rejectNote ? ' · ' + esc(r.rejectNote) : ''}</div>` : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">${ST.tab === 'pending' ? (window.isStaff?.() ? '<span style="font-size:12px;color:var(--text-muted)">รอเจ้าของอนุมัติ</span>' : `<button class="btn btn-sm" onclick="rqReject('${r.id}')">ไม่อนุมัติ</button><button class="btn btn-p btn-sm" onclick="rqApprove('${r.id}')">✓ อนุมัติ · ตัดสต็อก</button>`) : ''}<button class="btn btn-sm" onclick="rqPrint('${r.id}')">🖨 พิมพ์ใบเบิก</button></div></div>`
  }).join('') || `<div class="card" style="padding:30px;text-align:center;color:var(--text-muted)">${ST.tab === 'pending' ? 'ไม่มีใบเบิกรออนุมัติ' : 'ยังไม่มีประวัติ'}</div>`
}
// add / edit item
document.body.insertAdjacentHTML('beforeend', `
<div class="modal-bg" id="st-modal"><div class="modal" style="width:420px">
  <div class="mh"><h2 id="st-title">อะไหล่</h2><button class="btn btn-sm" onclick="closeModal('st-modal')">✕</button></div>
  <div class="mb2">
    <div class="fr"><div class="fg"><label class="fl">หมวด</label><input class="fi" id="st-cat" list="st-cats" placeholder="ไฟฟ้า / ประปา / แอร์ ..."><datalist id="st-cats"></datalist></div><div class="fg"><label class="fl">หน่วย</label><input class="fi" id="st-unit" placeholder="ชิ้น / หลอด / ม้วน"></div></div>
    <div class="fg"><label class="fl">ชื่อรายการ *</label><input class="fi" id="st-name" placeholder="เช่น หลอด LED 18W"></div>
    <div class="fr"><div class="fg"><label class="fl">คงเหลือ</label><input class="fi" type="number" id="st-qty"></div><div class="fg"><label class="fl">ขั้นต่ำ (เตือนใกล้หมด)</label><input class="fi" type="number" id="st-min"></div></div>
    <div class="fr"><div class="fg"><label class="fl">ราคา/หน่วย (฿)</label><input class="fi" type="number" id="st-cost"></div><div class="fg"><label class="fl">ที่เก็บ</label><input class="fi" id="st-loc" placeholder="ห้องเก็บของ ชั้น 1"></div></div>
  </div>
  <div class="mf"><button class="btn btn-d" id="st-del" onclick="stDelete()">ลบ</button><button class="btn" onclick="closeModal('st-modal')">ยกเลิก</button><button class="btn btn-p" onclick="stSave()">บันทึก</button></div>
</div></div>
<div class="modal-bg" id="stl-modal"><div class="modal" style="width:380px">
  <div class="mh"><h2>ลิงก์ใบเบิกสำหรับช่าง / พนักงาน</h2><button class="btn btn-sm" onclick="closeModal('stl-modal')">✕</button></div>
  <div class="mb2"><div class="xsub">ช่างเปิดลิงก์นี้ (ไม่ต้องล็อกอิน) เลือกอะไหล่ + จำนวน แล้วส่ง → ใบเบิกเข้ามารออนุมัติที่นี่ · สต็อกจะถูกตัดเมื่อคุณกดอนุมัติ</div>
    <div id="stl-qr" style="background:#fff;padding:12px;border-radius:10px;width:224px;height:224px;margin:0 auto 12px"></div><input class="fi" id="stl-url" readonly onclick="this.select()" style="font-size:11px"></div>
  <div class="mf"><a class="btn" id="stl-open" target="_blank">เปิด</a><button class="btn btn-p" onclick="stCopy()">คัดลอกลิงก์</button></div>
</div></div>`)
window.stCopy = () => navigator.clipboard.writeText(val('stl-url')).then(()=>toast('คัดลอกลิงก์แล้ว ✓')).catch(()=>{ $('stl-url').select(); toast('กดค้างที่ลิงก์เพื่อคัดลอก','error') })
window.stLink = () => { const u = reqUrl(); setVal('stl-url', u); $('stl-open').href = u; $('stl-qr').innerHTML = ''; if (window.QRCode) new QRCode($('stl-qr'), { text: u, width: 200, height: 200 }); A.openModal('stl-modal') }
window.stEdit = id => {
  const i = ST.items.find(x => x.id === id) || {}; ST.editId = id || null
  $('st-title').textContent = id ? 'แก้ไขอะไหล่' : 'เพิ่มรายการอะไหล่'; $('st-del').style.display = id ? '' : 'none'
  $('st-cats').innerHTML = [...new Set(ST.items.map(x => x.cat).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('')
  for (const f of ['cat', 'unit', 'name', 'qty', 'min', 'cost', 'loc']) setVal('st-' + f, i[f] ?? '')
  A.openModal('st-modal')
}
window.stSave = async () => {
  const d = { cat: val('st-cat').trim(), unit: val('st-unit').trim(), name: val('st-name').trim(), qty: num(val('st-qty')) || 0, min: num(val('st-min')) || 0, cost: num(val('st-cost')) || 0, loc: val('st-loc').trim() }
  if (!d.name) return toast('ใส่ชื่อรายการ', 'error')
  if (ST.editId) { const old = ST.items.find(x => x.id === ST.editId); await setDoc(doc(db, 'stock_items', ST.editId), d, { merge: true }); if (old && Number(old.qty) !== d.qty) await addDoc(collection(db, 'stock_moves'), { itemId: ST.editId, name: d.name, qty: d.qty - Number(old.qty || 0), type: 'adjust', note: 'แก้ไขยอด', at: serverTimestamp() }) }
  else { const ref = await addDoc(collection(db, 'stock_items'), d); if (d.qty) await addDoc(collection(db, 'stock_moves'), { itemId: ref.id, name: d.name, qty: d.qty, type: 'in', note: 'ยอดเริ่มต้น', at: serverTimestamp() }) }
  A.closeModal('st-modal'); toast('บันทึกแล้ว ✓'); await loadStock(); stDraw()
}
window.stDelete = async () => { const i = ST.items.find(x => x.id === ST.editId); if (!i || !confirm(`ลบ "${i.name}" ออกจากสต็อก?`)) return; await deleteDoc(doc(db, 'stock_items', i.id)); A.closeModal('st-modal'); toast('ลบแล้ว'); await loadStock(); stDraw() }
window.stIn = async id => {
  const i = ST.items.find(x => x.id === id); const q = num(prompt(`รับเข้า "${i.name}" จำนวน (${i.unit || 'หน่วย'})`, '')); if (!q) return
  await runTransaction(db, async tx => { const ref = doc(db, 'stock_items', id); const s = await tx.get(ref); tx.update(ref, { qty: Number(s.data().qty || 0) + q }) })
  await addDoc(collection(db, 'stock_moves'), { itemId: id, name: i.name, qty: q, type: 'in', note: 'รับเข้า', at: serverTimestamp() })
  toast(`รับเข้า ${q} ${i.unit || ''} ✓`); await loadStock(); stDraw()
}
window.rqApprove = async id => {
  const r = ST.rqs.find(x => x.id === id); if (!r) return
  try {
    await runTransaction(db, async tx => {
      const refs = (r.items || []).map(x => doc(db, 'stock_items', x.itemId)), snaps = []
      for (const ref of refs) snaps.push(await tx.get(ref))
      snaps.forEach((s, k) => { const x = r.items[k]; if (!s.exists()) throw new Error(`ไม่พบ "${x.name}" ในสต็อก`); if (Number(s.data().qty || 0) < Number(x.qty)) throw new Error(`"${x.name}" คงเหลือ ${s.data().qty} ไม่พอ (ขอ ${x.qty})`) })
      snaps.forEach((s, k) => tx.update(refs[k], { qty: Number(s.data().qty || 0) - Number(r.items[k].qty) }))
      tx.update(doc(db, 'requisitions', id), { status: 'approved', decidedAt: serverTimestamp() })
    })
    for (const x of r.items) await addDoc(collection(db, 'stock_moves'), { itemId: x.itemId, name: x.name, qty: -Number(x.qty), type: 'out', note: `${rqNo(r)} · ${r.place || ''}`, rqId: id, at: serverTimestamp() })
    toast('อนุมัติ · ตัดสต็อกแล้ว ✓')
  } catch (e) { toast(e.message || 'อนุมัติไม่สำเร็จ', 'error') }
  await Promise.all([loadStock(), loadRqs()]); stDraw()
}
window.rqReject = async id => { const note = prompt('เหตุผลที่ไม่อนุมัติ (ไม่บังคับ)', ''); if (note === null) return; await updateDoc(doc(db, 'requisitions', id), { status: 'rejected', rejectNote: note, decidedAt: serverTimestamp() }); toast('บันทึกไม่อนุมัติแล้ว'); await loadRqs(); stDraw() }
window.rqPrint = id => {
  const r = ST.rqs.find(x => x.id === id); if (!r) return; const w = window.open('', '_blank'); if (!w) return toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์', 'error')
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${rqNo(r)}</title><style>body{font-family:'Sarabun','IBM Plex Sans Thai',sans-serif;padding:24px;max-width:640px;margin:auto;font-size:14px}h1{text-align:center;font-size:20px;margin:0}p.c{text-align:center;margin:2px 0 14px;color:#555}table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #888;padding:6px 8px}th{background:#eee}.sig{display:flex;justify-content:space-between;margin-top:46px;text-align:center}.sig div{width:30%}.ln{border-top:1px dotted #000;padding-top:4px}@media print{button{display:none}}</style></head><body>
  <h1>ใบเบิกอะไหล่ / วัสดุ</h1><p class="c">พิธานทอง อพาร์ทเม้นท์</p>
  <div>เลขที่: <b>${esc(rqNo(r))}</b> &nbsp; วันที่: ${esc(rqWhen(r))}</div><div>ผู้เบิก: <b>${esc(r.requester)}</b> &nbsp; สถานที่/ห้อง: <b>${esc(r.place || '-')}</b></div><div>เหตุผล / งาน: ${esc(r.reason || '')}</div>
  <table><tr><th>#</th><th>รายการ</th><th>จำนวน</th><th>หน่วย</th></tr>${(r.items || []).map((x, k) => `<tr><td style="text-align:center">${k + 1}</td><td>${esc(x.name)}</td><td style="text-align:right">${x.qty}</td><td>${esc(x.unit || '')}</td></tr>`).join('')}</table>
  <div>สถานะ: ${{ approved: 'อนุมัติแล้ว', rejected: 'ไม่อนุมัติ', pending: 'รออนุมัติ' }[r.status]}</div>
  <div class="sig"><div><div class="ln">ผู้เบิก</div></div><div><div class="ln">ผู้อนุมัติ</div></div><div><div class="ln">ผู้จ่ายของ</div></div></div>
  <br><button onclick="print()">🖨 พิมพ์</button></body></html>`); w.document.close()
}

// ════════════ 5. RENTAL CONTRACT (สัญญาเช่าห้องเพื่อพักอาศัย) filled from step 2 ════════════
const TH_MONTH = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม']
const bahtText = n => {
  n = Math.round(Number(n) || 0); if (!n) return 'ศูนย์บาทถ้วน'
  const D = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'], P = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน']
  const six = x => { const s = String(x); let o = ''; for (let i = 0; i < s.length; i++) { const d = +s[i], p = s.length - i - 1; if (!d) continue
    o += (p === 1 && d === 1) ? 'สิบ' : (p === 1 && d === 2) ? 'ยี่สิบ' : (p === 0 && d === 1 && s.length > 1) ? 'เอ็ด' : D[d] + P[p] } return o }
  let out = '', m = Math.floor(n / 1e6), r = n % 1e6
  if (m) out += six(m) + 'ล้าน'
  return out + six(r) + 'บาทถ้วน'
}
const parts = iso => { const [y, m, d] = String(iso || '').split('-').map(Number); return y ? { d, m: TH_MONTH[m - 1], y: y + 543 } : { d: '', m: '', y: '' } }
const addYear = iso => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(y + 1, m - 1, d - 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` }
const ID_LABEL = { thai: 'บัตรประจำตัวประชาชน', pink: 'บัตรประจำตัวคนซึ่งไม่มีสัญชาติไทย', passport: 'หนังสือเดินทาง', other: 'บัตร' }
const fmtDoc = (t, n) => (t || 'thai') === 'thai' || t === 'pink' ? String(n || '').replace(/^(\d)(\d{4})(\d{5})(\d{2})(\d)$/, '$1-$2-$3-$4-$5') : (n || '')
const LESSOR = { company: 'บริษัท พิธานทอง จำกัด', rep: 'นางวรงรอง รมยานนท์', repSign: 'วรงรอง รมยานนท์', addr: 'อาคารเลขที่ 267/42 ซอยเสริมสุข ถนนประชาชื่น แขวงจตุจักร เขตจตุจักร กรุงเทพมหานคร' }

window.printContract = async (regId, room) => {
  if (window.isStaff?.()) return toast('เฉพาะเจ้าของ', 'error')
  const w = window.open('', '_blank'); if (!w) return toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์', 'error')
  w.document.write('<p style="font-family:sans-serif">กำลังเตรียมสัญญา...</p>')
  try {
    const reg = regId ? (await getDoc(doc(db, 'registrations', regId))).data() || {} : {}
    room = room || reg.room
    const t = STATE.tenants[String(room)]?.regId === regId || !regId ? STATE.tenants[String(room)] : null
    const h = regId ? (await getDoc(doc(db, 'handovers', regId))).data() : null
    const rent = Number(t?.rent ?? h?.rent ?? STATE.cfg.rent ?? 0), dep = Number(t?.deposit ?? h?.deposit ?? STATE.cfg.deposit ?? 0)
    const start = t?.startDateRaw || h?.date || reg.moveIn || localDate(), signed = h?.date || localDate()
    const people = regId ? [{ ...reg }, ...(reg.others || [])] : [{ firstName: t?.name || '', lastName: '', idType: 'thai', idCard: t?.idCard, phone: t?.phone }, ...((t?.residents) || [])]
    const S = parts(signed), A = parts(start), B = parts(addYear(start))
    const code = regId ? String(regId).slice(-6).toUpperCase() : ''
    const fullName = p => `${p.firstName || ''} ${p.lastName || ''}`.trim()
    // filled value: bold with a solid underline; empty → dotted space for handwriting
    const v = (x, w = 28) => (x ?? '') !== '' ? `<span class="v">${esc(x)}</span>` : `<span class="blank" style="min-width:${w}mm"></span>`
    const addr = p => [p.houseNo && `เลขที่ ${p.houseNo}`, p.moo && `หมู่ ${p.moo}`, p.subdistrict && `ตำบล/แขวง ${p.subdistrict}`, p.district && `อำเภอ/เขต ${p.district}`, p.province && `จังหวัด ${p.province}`].filter(Boolean).join(' ')
    const party = (p, i) => `<table class="party blk"><tr><th colspan="4">ผู้เช่าคนที่ ${i + 1}</th></tr>
      <tr><td class="k">ชื่อ-นามสกุล</td><td class="val">${v(fullName(p), 50)}</td><td class="k">ผู้ถือบัตร</td><td class="val">${esc(ID_LABEL[p.idType] || ID_LABEL.thai)}<br>เลขที่ ${v(fmtDoc(p.idType, p.idCard), 40)}</td></tr>
      <tr><td class="k">ที่อยู่ตามบัตร</td><td class="val" colspan="3">${v(addr(p), 120)}</td></tr>
      <tr><td class="k">โทรศัพท์</td><td class="val">${v(p.phone, 35)}</td><td class="k">สถานที่ทำงาน</td><td class="val">${v(p.work, 40)}${p.workPhone ? `<br>โทร. ${esc(p.workPhone)}` : ''}</td></tr></table>`
    const emergency = `<table class="party blk"><tr><td class="k">ผู้ติดต่อในกรณีฉุกเฉิน</td><td class="val">${v(reg.emName, 50)}</td><td class="k">โทรศัพท์</td><td class="val">${v(reg.emPhone, 35)}</td></tr></table>`
    const sigImg = /^data:image\/png;base64,/.test(h?.signature || '') ? h.signature : ''
    const sig = (role, name, img = '') => `<div class="sig blk"><div class="line">${img ? `<img src="${img}">` : ''}</div><div class="nm">( ${name ? esc(name) : '<span class="blank" style="min-width:50mm"></span>'} )</div><div class="role">${role}</div><div class="dt">วันที่ ......../......../........</div></div>`
    const C = (n, body) => `<div class="cl blk"><span class="no">ข้อ ${n}.</span><div class="tx">${body}</div></div>`
    const blocks = [
      `<div class="letterhead blk"><div class="co">${LESSOR.company}</div><div class="ad">${LESSOR.addr}</div></div>`,
      `<h1 class="blk">สัญญาเช่าห้องเพื่อพักอาศัย</h1>`,
      `<div class="meta blk"><div>ห้องเลขที่ <b>${esc(room)}</b>${code ? ` &nbsp;·&nbsp; เลขที่อ้างอิง <b>${code}</b>` : ''}</div><div class="r">สัญญาฉบับนี้ทำขึ้นที่ ${LESSOR.company}<br>วันที่ ${v(S.d, 10)} เดือน ${v(S.m, 25)} พ.ศ. ${v(S.y, 15)}</div></div>`,
      `<p class="blk">สัญญานี้ทำขึ้นระหว่าง${LESSOR.company.replace('บริษัท ', 'บริษัท')} โดย ${LESSOR.rep} ผู้ได้รับมอบอำนาจจากบริษัทฯ ซึ่งต่อไปในสัญญานี้เรียกว่า <b>“ผู้ให้เช่า”</b> ฝ่ายหนึ่ง กับ บุคคลดังต่อไปนี้</p>`,
      ...people.map(party), emergency,
      `<p class="blk">ซึ่งต่อไปในสัญญานี้เรียกว่า <b>“ผู้เช่า”</b> อีกฝ่ายหนึ่ง ผู้เช่า และ ผู้ให้เช่า ได้ตกลงทำสัญญากันดังนี้</p>`,
      C(1, `ผู้ให้เช่าตกลงให้เช่า และผู้เช่าตกลงเช่าที่พักอาศัยห้องหมายเลข ${v(room, 15)} ณ ${LESSOR.addr} พร้อมด้วยทรัพย์อันเป็นส่วนควบ อุปกรณ์ ไฟฟ้า ประปา และเครื่องสุขภัณฑ์ต่างๆ อันได้ติดตรึงตรา ณ สถานที่เช่าดังกล่าว มีกำหนดระยะเวลาเช่าอย่างน้อย 12 เดือน โดยนับตั้งแต่วันที่ ${v(A.d, 10)} เดือน ${v(A.m, 25)} พ.ศ. ${v(A.y, 15)} ถึงวันที่ ${v(B.d, 10)} เดือน ${v(B.m, 25)} พ.ศ. ${v(B.y, 15)}`),
      C(2, `ผู้เช่าตกลงชำระค่าเช่าในอัตราเดือนละ ${v(money(rent), 20)} บาท (${v(bahtText(rent), 50)}) ให้แก่ผู้ให้เช่า โดยผู้เช่าต้องชำระให้แก่ผู้ให้เช่าเป็นการล่วงหน้าภายในวันที่ 5 ของแต่ละเดือน โดยโอนค่าเช่าผ่านทางบัญชีธนาคารตามที่ผู้ให้เช่ากำหนดไว้ หากล่าช้าเกินกำหนดดังกล่าวผู้เช่ายินดีให้ผู้ให้เช่าปรับเป็นเงินวันละ 100 บาท (หนึ่งร้อยบาทถ้วน) ตั้งแต่วันที่ 1 จนถึงวันที่ได้ชำระเงินเรียบร้อย เพื่อเป็นประกันการปฏิบัติตามสัญญาผู้เช่าได้วางเงินประกันให้ไว้แก่ผู้ให้เช่าเป็นเงิน ${v(money(dep), 20)} บาท (${v(bahtText(dep), 50)}) เงินจำนวนนี้ผู้ให้เช่าจะคืนให้แก่ผู้เช่า เมื่อผู้เช่าย้ายออก โดยไม่มีภาระติดค้างใดๆ อยู่กับผู้ให้เช่า และมีการบอกเลิกสัญญาเช่าเป็นลายลักษณ์อักษรล่วงหน้าอย่างน้อย 30 วัน`),
      C(3, `ผู้เช่ายินดีชำระ ค่าไฟฟ้า ค่าน้ำประปา ในอัตราที่ผู้ให้เช่ากำหนด โดยผู้เช่าต้องชำระพร้อมกับค่าเช่าใน ข้อ 2.`),
      C(4, `ผู้เช่าต้องรับผิดชอบ เปลี่ยนหลอดไฟ สายฉีดชำระ ก๊อกวาล์ว และค่าใช้จ่ายอื่นๆ ที่อาจเกิดขึ้นจากการกระทำของผู้เช่าตลอดระยะเวลาของสัญญาเช่าฉบับนี้`),
      C(5, `คู่สัญญาตกลงกันว่า การเช่าตามสัญญานี้เป็นการเช่าใช้เฉพาะภายในห้องที่เช่า ส่วนด้านนอกของห้องเป็นสิทธิของผู้ให้เช่าที่จะใช้เพื่อการอื่นอย่างใดก็ได้ และผู้เช่าจะต้องอำนวยความสะดวกในการที่ผู้ให้เช่าจะใช้ประโยชน์นอกห้องที่เช่าดังกล่าว`),
      C(6, `หากทรัพย์สินของผู้เช่าและผู้พักอาศัยในพื้นที่ให้เช่า สูญหาย หรือเกิดความสูญเสียอันเนื่องมาจาก ไฟไหม้ ไฟช็อต น้ำท่วม ฝนตก พายุ ฯลฯ หรือ ผู้เช่าตกลงที่จะไม่เรียกร้องค่าความเสียหาย หรือความสูญเสียจากผู้ให้เช่า`),
      C(7, `ผู้เช่าต้องไม่นำสินค้า สิ่งของ หรือ วัสดุที่ผิดกฎหมาย หรืออันตรายเข้ามาใช้, เก็บไว้, แจกจ่าย หากผู้ให้เช่าพิจารณาเห็นว่าสิ่งของหรือวัตถุใดๆ ไม่สมควรอยู่ในพื้นที่ให้เช่า ผู้เช่าต้องขนย้ายสิ่งของนั้นๆ ออกจากพื้นที่ให้เช่าทันทีด้วยค่าใช้จ่ายของผู้เช่าเอง`),
      C(8, `ห้ามไม่ให้ผู้เช่านำพื้นที่ให้เช่าทั้งหมด หรือบางส่วนไปปล่อยเช่า หรือโอนสิทธิการเช่าให้แก่บุคคลอื่น และห้ามผู้เช่านำพื้นที่ให้เช่าตามสัญญานี้ไปประกอบกิจการอันผิดต่อกฎหมาย ศีลธรรม และ ขนบธรรมเนียม หรือทำให้ห้องใกล้เคียงได้รับความเดือดร้อนโดยเด็ดขาด`),
      C(9, `ห้ามผู้เช่าทำการดัดแปลง ต่อเติม รื้อถอน ตอกติดตรึง ตกแต่งถาวร เจาะรูกำแพง พื้น และ เครื่องใช้ต่างๆ หรือกระทำการใดๆ ต่อห้องเช่าไม่ว่าบางส่วน หรือ ทั้งหมด เว้นแต่ผู้เช่าจะได้รับความยินยอมเป็นหนังสือจากผู้ให้เช่าก่อน`),
      C(10, `ในกรณีที่ผู้เช่าผิดสัญญาข้อใดข้อหนึ่งในสัญญาฉบับนี้ หรือสัญญาฉบับนี้เป็นอันต้องยกเลิก ผู้เช่ายินยอมให้ผู้ให้เช่าระงับการจ่ายกระแสไฟฟ้า น้ำประปา และยึดพื้นที่ให้เช่าคืนได้ทันที และริบเงินประกันตามสัญญาเช่า ข้อ 2. ทั้งหมด โดยผู้เช่าต้องขนย้ายทรัพย์สิน และบริวารออกไปจากพื้นที่ให้เช่าด้วยค่าใช้จ่ายของผู้เช่าเอง หากผู้เช่าไม่สามารถปฏิบัติตามได้ผู้เช่ายินยอมให้ผู้ให้เช่า หรือผู้แทนของผู้ให้เช่าเข้าไปในห้องเช่าเพื่อขนสัมภาระของผู้เช่าออกจากห้องเช่าโดยมิต้องบอกกล่าวล่วงหน้าไม่ว่าผู้เช่าจะอยู่ด้วยในขณะนั้นหรือไม่ก็ตาม ทั้งนี้ผู้เช่าจะไม่สามารถนำการกระทำดังกล่าวของผู้ให้เช่า หรือตัวแทนของผู้ให้เช่าไปฟ้องร้องแจ้งความดำเนินคดีในทางแพ่ง หรือทางอาญาในข้อหาบุกรุก ทำลายทรัพย์สิน หรือก่อเหตุแห่งการละเมิดสิทธิส่วนบุคคล อีกทั้งไม่ตัดสิทธิของผู้ให้เช่าที่จะเรียกร้องค่าเสียหายต่างๆ อันเกิดจากความผิดของผู้เช่า`),
      `<p class="blk closing">คู่สัญญาทั้งสองฝ่ายได้อ่านข้อความในสัญญานี้แล้วเห็นว่าถูกต้องตรงตามเจตนารมณ์แห่งตน พร้อมทั้งได้ตรวจสอบอุปกรณ์อำนวยความสะดวกต่างๆ ภายในห้องแล้วว่าทุกอย่างอยู่ในสภาพดีใช้งานได้ และเมื่อเลิกสัญญาผู้เช่าจะต้องคืนห้องให้อยู่ในสภาพดังเดิม จึงได้ลงลายมือชื่อไว้ต่อหน้าพยานเป็นสำคัญ ณ วัน เดือน ปี ดังกล่าวข้างต้น</p>`,
      `<div class="sigs blk">${sig('ผู้ให้เช่า', LESSOR.repSign)}${people.map((p, i) => sig('ผู้เช่า', fullName(p), i === 0 ? sigImg : '')).join('')}${sig('พยาน', '')}</div>`
    ]
    const footer = `ผู้เช่า ลงชื่อย่อ ............ &nbsp;&nbsp; ผู้ให้เช่า ลงชื่อย่อ ............`
    w.document.open(); w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>สัญญาเช่า ห้อง ${esc(room)} · ${esc(fullName(people[0]))}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet"><style>
@page{size:A4;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:#e6e6e6;font-family:'Sarabun',sans-serif;color:#111}
.page{overflow-wrap:anywhere;width:210mm;height:297mm;margin:10mm auto;padding:18mm 20mm 24mm;background:#fff;box-shadow:0 2px 14px rgba(0,0,0,.18);position:relative;overflow:hidden;font-size:var(--fs,11.5pt);line-height:1.55}
.body{height:100%;overflow:hidden}
.foot{position:absolute;left:20mm;right:20mm;bottom:10mm;border-top:.6pt solid #999;padding-top:2.5mm;display:flex;justify-content:space-between;font-size:8.5pt;color:#555}
.letterhead{text-align:center;border-bottom:1.4pt solid #111;padding-bottom:2.5mm;margin-bottom:5mm}
.letterhead .co{font-size:1.35em;font-weight:700;letter-spacing:.5px}
.letterhead .ad{font-size:.82em;color:#444}
h1{text-align:center;font-size:1.5em;font-weight:700;margin:0 0 4mm;letter-spacing:.3px}
.meta{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:4mm;font-size:.95em}
.r{text-align:right}
p{margin:0 0 2.5mm;text-indent:10mm;text-align:justify}
.v{font-weight:600;border-bottom:.6pt solid #333;padding:0 1.2mm}
.blank{display:inline-block;border-bottom:.6pt dotted #333;height:1.1em;vertical-align:baseline}
table.party{width:100%;border-collapse:collapse;margin:0 0 2.5mm;font-size:.93em}
table.party th{background:#efefef;text-align:left;font-weight:700;padding:1mm 2.5mm;border:.6pt solid #888}
table.party td{border:.6pt solid #888;padding:1mm 2.5mm;vertical-align:top}
table.party td.k{width:28mm;color:#444;background:#fafafa;white-space:nowrap}
table.party td.val{width:auto}
table.party .v{border:0;padding:0}
.cl{display:flex;gap:2.5mm;margin:0 0 2.2mm;text-align:justify}
.cl .no{flex:0 0 13mm;font-weight:700}
.cl .tx{flex:1}
.nw{white-space:nowrap}
.closing{margin-top:3mm}
.sigs{display:grid;grid-template-columns:1fr 1fr;gap:7mm 14mm;margin-top:8mm}
.sig{text-align:center;font-size:.95em}
.sig .line{height:13mm;border-bottom:.6pt solid #333;margin:0 6mm 1.5mm;display:flex;align-items:flex-end;justify-content:center}
.sig .line img{max-height:12mm;max-width:100%}
.sig .role{font-weight:700}
.sig .dt{font-size:.85em;color:#555}
.bar{position:sticky;top:0;z-index:5;background:#fff8d6;border-bottom:1px solid #e6c84a;padding:8px 12px;font:13px 'Sarabun',sans-serif;text-align:center}
.bar button{font:inherit;padding:4px 14px;margin-left:8px;cursor:pointer}
@media print{body{background:#fff}.bar{display:none!important}.page{margin:0;box-shadow:none;break-after:page;page-break-after:always}.page:last-child{break-after:auto;page-break-after:auto}}
</style></head><body>
<div class="bar">ตรวจ / แก้ข้อความได้โดยคลิกที่ตัวหนังสือ แล้วกด <button onclick="print()">🖨 พิมพ์ / บันทึก PDF</button> <span style="color:#777">(ตั้งค่า: A4 · สเกล 100% · ปิด Headers and footers)</span></div>
<div id="src" style="display:none">${blocks.join('\n')}</div>
<div id="pages"></div>
<script>
const FOOT = ${JSON.stringify(footer)}, LABEL = ${JSON.stringify(`สัญญาเช่าห้อง ${room}${code ? ' · ' + code : ''}`)}
function newPage(){ const pg=document.createElement('div'); pg.className='page'; pg.innerHTML='<div class="body" contenteditable="true"></div><div class="foot"><span class="lbl"></span><span>'+FOOT+'</span><span class="pno"></span></div>'; document.getElementById('pages').appendChild(pg); return pg }
// flow the blocks onto A4 pages: try 11.5pt; if that needs more than 2 pages, step down (not below 10.5pt) before adding a 3rd page
function paginate(){
  const host=document.getElementById('pages'), src=document.getElementById('src')
  const blocks=[...host.querySelectorAll('.body > .blk'), ...src.children].filter((b,i,a)=>a.indexOf(b)===i)
  blocks.forEach(b=>src.appendChild(b)); host.innerHTML=''
  let fs=11.5, result
  while(true){
    host.innerHTML=''; let pg=newPage(); pg.style.setProperty('--fs',fs+'pt'); let body=pg.querySelector('.body')
    for(const b of [...src.children]){ body.appendChild(b)
      if(body.scrollHeight>body.clientHeight+1 && body.children.length>1){ pg=newPage(); pg.style.setProperty('--fs',fs+'pt'); body=pg.querySelector('.body'); body.appendChild(b) } }
    result=host.children.length
    if(result<=2 || fs<=10.5) break
    [...host.querySelectorAll('.body > .blk')].forEach(b=>src.appendChild(b)); fs=+(fs-0.25).toFixed(2)
  }
  const n=host.children.length; [...host.children].forEach((pg,i)=>{ pg.querySelector('.pno').textContent='หน้า '+(i+1)+'/'+n; pg.querySelector('.lbl').textContent=LABEL; pg.dataset.fs=fs })
}
// keep each space-separated Thai phrase on one line (Chrome otherwise splits words like บริษัทฯ)
function lockPhrases(root){ const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT), nodes=[]; let n; while(n=w.nextNode()){ if(/[\u0E00-\u0E7F]/.test(n.nodeValue) && !n.parentNode.closest('.nw,td,.sig')) nodes.push(n) }
  for(const t of nodes){ const f=document.createDocumentFragment(); for(const part of t.nodeValue.split(/(\\s+)/)){ if(!part) continue; if(/\\s/.test(part) || part.length>34 || !/[\u0E00-\u0E7F]/.test(part)) f.appendChild(document.createTextNode(part)); else { const s=document.createElement('span'); s.className='nw'; s.textContent=part; f.appendChild(s) } } t.parentNode.replaceChild(f,t) } }
lockPhrases(document.getElementById('src'))
document.fonts.ready.then(paginate)
let tm; document.addEventListener('input',()=>{ clearTimeout(tm); tm=setTimeout(()=>{ if([...document.querySelectorAll('.page .body')].some(b=>b.scrollHeight>b.clientHeight+1)) paginate() },900) })
window.addEventListener('beforeprint', paginate)
<\/script></body></html>`); w.document.close()
  } catch (e) { console.error(e); w.document.body.innerHTML = 'โหลดข้อมูลสัญญาไม่สำเร็จ: ' + esc(e.message) }
}
