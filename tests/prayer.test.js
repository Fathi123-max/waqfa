'use strict';
/* اختبار حساب المواقيت: node tests/prayer.test.js */
global.window = {};
const assert = require('assert');
require('../js/data.js');
const prayerTimesFor = window.prayerTimesFor;
assert.strictEqual(typeof prayerTimesFor, 'function');
const fmt = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
function mins(d) { return d.getHours() * 60 + d.getMinutes(); }

// القاهرة — منتصف يناير (توقيت قياسي دون صيفي). النطاقات القيمية تُفحص فقط تحت TZ=Africa/Cairo؛
// الترتيب والحنفي يُفحصان في أي منطقة زمنية.
const cairo = prayerTimesFor(new Date(2025, 0, 15, 12), 30.0444, 31.2357, 1);
if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Africa/Cairo') {
  assert.ok(mins(cairo.fajr) > mins(new Date(2025, 0, 15, 5, 0)) && mins(cairo.fajr) < mins(new Date(2025, 0, 15, 5, 40)), 'fajr cairo ' + fmt(cairo.fajr));
  assert.ok(mins(cairo.dhuhr) > mins(new Date(2025, 0, 15, 11, 40)) && mins(cairo.dhuhr) < mins(new Date(2025, 0, 15, 12, 15)), 'dhuhr cairo ' + fmt(cairo.dhuhr));
  assert.ok(mins(cairo.maghrib) > mins(new Date(2025, 0, 15, 17, 0)) && mins(cairo.maghrib) < mins(new Date(2025, 0, 15, 17, 45)), 'maghrib cairo ' + fmt(cairo.maghrib));
}
// الترتيب الصارم خلال اليوم
const order = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
for (let i = 1; i < order.length; i++) assert.ok(cairo[order[i]] > cairo[order[i - 1]], order[i] + ' after ' + order[i - 1]);
// العصر الحنفي لاحقٌ للشافعي
const hanafi = prayerTimesFor(new Date(2025, 0, 15, 12), 30.0444, 31.2357, 2);
assert.ok(hanafi.asr > cairo.asr, 'hanafi asr later');
// الرياض — شتاءً: الظهر ≈ 11:45 (يُشغَّل تحت TZ=Asia/Riyadh)
if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Riyadh') {
  const riyadh = prayerTimesFor(new Date(2025, 0, 15, 12), 24.7136, 46.6753, 1);
  assert.ok(mins(riyadh.dhuhr) > mins(new Date(2025, 0, 15, 11, 20)) && mins(riyadh.dhuhr) < mins(new Date(2025, 0, 15, 12, 10)), 'dhuhr riyadh ' + fmt(riyadh.dhuhr));
}
console.log('prayer tests passed:', Object.entries(cairo).map(([k, v]) => k + ' ' + fmt(v)).join(', '));
