import { recordAudit } from '../utils/audit';
import { useEffect, useMemo, useState } from 'react';
import {
  createAdvance as createAdvanceDb,
  listAdvances as listAdvancesDb,
  listNurseries,
  toggleAdvanceStatus,
  deleteAdvance as deleteAdvanceDb,
  updateAllocationAmount,
  addAdvanceNurseries,
} from '../data/supabaseData';
import { toEnglishDisplay, toArabicDisplay } from '../utils/globalI18n';
import { computeLateNurseries, lateReasonText, IDLE_DAYS, MONTH_DAY } from '../utils/lateNurseries';

const SETTINGS_KEY = 'saams-system-settings-v1';

const DEFAULT_ADVANCE_TYPES = [
  { id: 'ADV-T-1', value: 'monthly', nameAr: 'سلفة شهرية', nameEn: 'Monthly Advance', active: true },
  { id: 'ADV-T-2', value: 'event', nameAr: 'سلفة فعاليات', nameEn: 'Event Advance', active: true },
];

// Next advance code = highest existing number + 1 (never reuses a code after a deletion).
// Late nurseries: one quiet collapsible bar; opens to a compact table (one row per nursery + advance).
function lateShort(reason, ar) {
  if (reason.code === 'ended') return { tone: 'red', text: ar ? 'انتهت بدون فواتير' : 'Ended, no invoices' };
  if (reason.code === 'idle') return { tone: 'amber', text: ar ? (reason.hasUploads ? `${reason.days} يوم بدون فاتورة` : `لا فواتير منذ البداية (${reason.days} يوم)`) : (reason.hasUploads ? `${reason.days} days idle` : `None since start (${reason.days}d)`) };
  return { tone: 'blue', text: ar ? 'لا فواتير هذا الشهر' : 'None this month' };
}
function LateNurseriesPanel({ ar, list, onPick }) {
  const [open, setOpen] = useState(false);
  const rows = list.flatMap(n => n.items.map(i => ({ n, i, severity: i.reasons.some(r => r.code === 'ended') ? 0 : i.lastUpload ? 2 : 1 })))
    .sort((a, b) => a.n.nurseryAr.localeCompare(b.n.nurseryAr, 'ar') || a.severity - b.severity);
  const counts = { ended: 0, idle: 0, noMonth: 0 };
  rows.forEach(({ i }) => i.reasons.forEach(r => { counts[r.code] = (counts[r.code] || 0) + 1; }));
  if (!list.length) return <div className="late-bar ok">✓ {ar ? 'كل الحضانات ملتزمة بتسليم الفواتير' : 'All nurseries are up to date'}</div>;
  return <section className={`late-bar ${open ? 'open' : ''}`}>
    <button type="button" className="late-bar-head" onClick={() => setOpen(v => !v)} aria-expanded={open}>
      <b>{list.length}</b>
      <strong>{ar ? 'حضانة متأخرة في تسليم الفواتير' : 'nurseries late with invoices'}</strong>
      <span className="late-bar-chips">
        {counts.ended > 0 && <i className="red">{ar ? `انتهت بدون فواتير ${counts.ended}` : `Ended ${counts.ended}`}</i>}
        {counts.idle > 0 && <i className="amber">{ar ? `بدون فاتورة 14+ يوم ${counts.idle}` : `14+ days ${counts.idle}`}</i>}
        {counts.noMonth > 0 && <i className="blue">{ar ? `لا فواتير هذا الشهر ${counts.noMonth}` : `None this month ${counts.noMonth}`}</i>}
      </span>
      <em>{open ? (ar ? 'إخفاء ▲' : 'Hide ▲') : (ar ? 'عرض القائمة ▼' : 'Show list ▼')}</em>
    </button>
    {open && <div className="late-table-wrap"><table className="late-table">
      <thead><tr><th>{ar ? 'الحضانة' : 'Nursery'}</th><th>{ar ? 'السلفة' : 'Advance'}</th><th>{ar ? 'الحالة' : 'Status'}</th><th>{ar ? 'فواتير مرفوعة' : 'Uploaded'}</th><th>{ar ? 'آخر رفع' : 'Last upload'}</th></tr></thead>
      <tbody>{rows.map(({ n, i }, index) => <tr key={`${n.nurseryId || n.nurseryAr}-${i.advanceId}`} className={index > 0 && rows[index - 1].n === n ? 'same-nursery' : ''}>
        <td>{index > 0 && rows[index - 1].n === n ? null : <button type="button" className="late-nursery-link" onClick={() => onPick(n.nurseryAr)} title={ar ? 'عرض سلف هذه الحضانة' : 'Show this nursery\'s advances'}>{ar ? n.nurseryAr : (n.nurseryEn || n.nurseryAr)}</button>}</td>
        <td>{ar ? i.advanceAr : i.advanceEn}</td>
        <td>{i.reasons.map(r => { const x = lateShort(r, ar); return <span key={r.code} className={`late-tag ${x.tone}`}>{x.text}</span>; })}</td>
        <td>{i.invoices}</td>
        <td>{i.lastUpload || '—'}</td>
      </tr>)}</tbody>
    </table>
    <p className="late-rules">{ar ? 'تُحسب السلف المفتوحة بمبالغ فقط. متأخرة إذا: انتهت فترة السلفة بدون فواتير، أو 14 يوم بدون فاتورة، أو لا فواتير هذا الشهر بعد يوم 20. اضغطي اسم الحضانة لعرض سلفها.' : 'Open fixed-amount advances only. Click a nursery to show its advances.'}</p>
    </div>}
  </section>;
}

// Arabic-friendly search: ignores أ/إ/آ vs ا, ة vs ه, ى vs ي, diacritics and extra spaces.
function normalizeSearch(value) {
  return String(value ?? '').toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ').trim();
}

function nextAdvanceCode(list) {
  const year = new Date().getFullYear();
  const max = (list || []).reduce((m, a) => { const n = Number(String(a?.id || '').match(/(\d+)\s*$/)?.[1] || 0); return n > m ? n : m; }, 8);
  return `ADV-${year}-${String(max + 1).padStart(3, '0')}`;
}

function advanceTypeValue(type) {
  if (!type) return '';
  if (type.value) return String(type.value);
  if (type.id === 'ADV-T-1' || type.nameAr === 'سلفة شهرية') return 'monthly';
  if (type.id === 'ADV-T-2' || type.nameAr === 'سلفة فعاليات' || type.nameAr === 'سلفة فعالية') return 'event';
  if (type.id === 'ADV-T-3' || type.nameAr === 'سلفة طارئة') return 'emergency';
  return `custom_${String(type.id || type.nameAr || 'advance').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function loadAdvanceTypes() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    const rows = Array.isArray(parsed?.advanceTypes) ? parsed.advanceTypes : DEFAULT_ADVANCE_TYPES;
    return rows
      .filter((type) => type?.active !== false)
      .map((type) => ({ ...type, value: advanceTypeValue(type) }));
  } catch {
    return DEFAULT_ADVANCE_TYPES;
  }
}

const NURSERIES = [
  { ar: 'الرحمانية الجديدة', en: 'New Al Rahmaniya' },
  { ar: 'مركز اللؤلؤية للطفولة المبكرة', en: 'Al Luluyah Early Childhood Center' },
  { ar: 'واسط 2', en: 'Wasit 2' },
  { ar: 'مركز السيوح للطفولة المبكرة', en: 'Al Suyoh Early Childhood Center' },
  { ar: 'القليعة', en: 'Al Qulaya' },
  { ar: 'البديع', en: 'Al Badie' },
  { ar: 'مركز الرحمانية للطفولة المبكرة', en: 'Al Rahmaniya Early Childhood Center' },
  { ar: 'مركز البستان للطفولة المبكرة', en: 'Al Bustan Early Childhood Center' },
];

const COPY = {
  ar: {
    title: 'إدارة السلف',
    sub: 'إنشاء السلف الشهرية وسلف الفعاليات، ومتابعة المصروف والمتبقي لكل حضانة تلقائيًا.',
    admin: 'الإدارة', nursery: 'الحضانة', create: 'إدراج سلفة جديدة', allAdvances: 'جميع السلف', myAdvances: 'سلف الحضانة',
    totalAllocated: 'إجمالي السلف المدرجة', totalSpent: 'إجمالي المصروف', totalRemaining: 'إجمالي المتبقي', openAdvances: 'السلف المفتوحة',
    monthly: 'سلفة شهرية', event: 'سلفة فعالية', all: 'الكل', open: 'مفتوحة', closed: 'مغلقة', draft: 'مسودة',
    advanceName: 'اسم السلفة', type: 'نوع السلفة', period: 'الفترة', nurseries: 'الحضانات', allocated: 'المبلغ المخصص', spent: 'المصروف', remaining: 'المتبقي', status: 'الحالة', actions: 'الإجراءات',
    view: 'عرض التفاصيل', manage: 'إدارة السلفة', close: 'إغلاق السلفة', reopen: 'إعادة فتح السلفة', uploadOpen: 'رفع الفواتير متاح', uploadClosed: 'رفع الفواتير مغلق',
    createTitle: 'إدراج سلفة جديدة', customName: 'اسم السلفة كما سيظهر للحضانات', customNameHint: 'مثال: سلفة أغسطس وسبتمبر 2026 أو سلفة اليوم الوطني',
    fromDate: 'من تاريخ', toDate: 'إلى تاريخ', chooseNurseries: 'تحديد الحضانات والمبالغ', selectAll: 'اختيار الكل', clearAll: 'إلغاء الكل', amount: 'المبلغ',
    sameAmount: 'تطبيق مبلغ موحد', apply: 'تطبيق', save: 'حفظ وفتح السلفة', saveDraft: 'حفظ كمسودة', cancel: 'إلغاء',
    details: 'تفاصيل السلفة', invoices: 'الفواتير المرتبطة', invoiceNo: 'رقم الفاتورة', supplier: 'المورد', date: 'التاريخ', invoiceAmount: 'قيمة الفاتورة', noInvoices: 'لا توجد فواتير مرتبطة حتى الآن.',
    nurseryBalance: 'رصيد الحضانة', usage: 'نسبة الاستخدام', invoicesCount: 'عدد الفواتير', addInvoiceDemo: 'محاكاة إضافة فاتورة', invoiceDeductionNote: 'عند رفع أي فاتورة مرتبطة بهذه السلفة يُخصم مبلغها مباشرة من رصيد الحضانة، وإذا أُعيدت الفاتورة للتعديل أو رُفضت يرجع مبلغها للرصيد.',
    created: 'تم إدراج السلفة بنجاح', closedMsg: 'تم إغلاق السلفة', reopenedMsg: 'تمت إعادة فتح السلفة', invalid: 'اختاري حضانة واحدة على الأقل وحددي مبلغًا أكبر من صفر.',
    pendingInvoices: 'بانتظار المراجعة', returnedInvoices: 'معادة للتعديل', approvedInvoices: 'معتمدة', closeBlockedInvoices: 'لا يمكن إغلاق السلفة الآن. توجد فواتير بانتظار المراجعة أو معادة للتعديل.', balanceRule: 'المصروف = الفواتير المعتمدة + الفواتير قيد المراجعة. الفواتير المعادة أو المرفوضة لا تُخصم.', approvedPart: 'معتمد', pendingPart: 'قيد المراجعة',
    search: 'بحث باسم السلفة أو الحضانة...', previewNursery: 'معاينة شاشة الحضانة', backAdmin: 'العودة لوضع الإدارة',
    deleteAdvance: 'حذف السلفة', deleteConfirm: 'هل أنتِ متأكدة من حذف هذه السلفة؟ لا يمكن التراجع عن الحذف.', deleteSuccess: 'تم حذف السلفة بنجاح', deleteBlocked: 'لا يمكن حذف السلفة لأنها مرتبطة بفواتير. أغلقي السلفة بدلًا من حذفها.', deleteFailed: 'تعذر حذف السلفة من قاعدة البيانات.', nurseriesLoading: 'جاري تحديث قائمة الحضانات...', noNurseries: 'لا توجد حضانات نشطة متاحة حاليًا.',
  },
  en: {
    title: 'Advance Management',
    sub: 'Create monthly and event advances and automatically track allocated, spent, and remaining balances by nursery.',
    admin: 'Administration', nursery: 'Nursery', create: 'Create New Advance', allAdvances: 'All Advances', myAdvances: 'Nursery Advances',
    totalAllocated: 'Total Allocated', totalSpent: 'Total Spent', totalRemaining: 'Total Remaining', openAdvances: 'Open Advances',
    monthly: 'Monthly Advance', event: 'Event Advance', all: 'All', open: 'Open', closed: 'Closed', draft: 'Draft',
    advanceName: 'Advance Name', type: 'Advance Type', period: 'Period', nurseries: 'Nurseries', allocated: 'Allocated', spent: 'Spent', remaining: 'Remaining', status: 'Status', actions: 'Actions',
    view: 'View Details', manage: 'Manage Advance', close: 'Close Advance', reopen: 'Reopen Advance', uploadOpen: 'Invoice upload open', uploadClosed: 'Invoice upload closed',
    createTitle: 'Create New Advance', customName: 'Advance name shown to nurseries', customNameHint: 'Example: August & September 2026 Advance or National Day Advance',
    fromDate: 'From Date', toDate: 'To Date', chooseNurseries: 'Choose nurseries and amounts', selectAll: 'Select All', clearAll: 'Clear All', amount: 'Amount',
    sameAmount: 'Apply same amount', apply: 'Apply', save: 'Save and Open', saveDraft: 'Save Draft', cancel: 'Cancel',
    details: 'Advance Details', invoices: 'Linked Invoices', invoiceNo: 'Invoice No.', supplier: 'Supplier', date: 'Date', invoiceAmount: 'Invoice Amount', noInvoices: 'No linked invoices yet.',
    nurseryBalance: 'Nursery Balance', usage: 'Usage', invoicesCount: 'Invoice Count', addInvoiceDemo: 'Simulate Invoice', invoiceDeductionNote: 'A linked invoice is deducted from the nursery balance as soon as it is uploaded; if it is returned or rejected, its amount goes back to the balance.',
    created: 'Advance created successfully', closedMsg: 'Advance closed', reopenedMsg: 'Advance reopened', invalid: 'Select at least one nursery and enter an amount greater than zero.',
    pendingInvoices: 'Pending Review', returnedInvoices: 'Returned for Editing', approvedInvoices: 'Approved', closeBlockedInvoices: 'This advance cannot be closed yet. Some invoices are pending review or returned for editing.', balanceRule: 'Spent = approved + under-review invoices. Returned or rejected invoices are not deducted.', approvedPart: 'approved', pendingPart: 'under review',
    search: 'Search advance or nursery...', previewNursery: 'Preview Nursery View', backAdmin: 'Back to Admin View',
    deleteAdvance: 'Delete Advance', deleteConfirm: 'Are you sure you want to delete this advance? This cannot be undone.', deleteSuccess: 'Advance deleted successfully', deleteBlocked: 'This advance cannot be deleted because invoices are linked to it. Close it instead.', deleteFailed: 'Could not delete advance from the database.', nurseriesLoading: 'Refreshing nursery list...', noNurseries: 'No active nurseries are currently available.',
  }
};

const INITIAL_ADVANCES = [
  {
    id: 'ADV-2026-008', nameAr: 'سلفة أغسطس وسبتمبر 2026', nameEn: 'August & September 2026 Advance', type: 'monthly', from: '2026-08-01', to: '2026-09-30', status: 'open',
    allocations: [
      { nurseryAr: 'الرحمانية الجديدة', nurseryEn: 'New Al Rahmaniya', allocated: 2500, invoices: [{ no: 'INV-2026-134', supplierAr: 'مكتبة دبي للتوزيع', supplierEn: 'Dubai Distribution Library', date: '03/08/2026', amount: 315 }, { no: 'INV-2026-141', supplierAr: 'جمعية الشارقة', supplierEn: 'Sharjah Coop', date: '04/08/2026', amount: 428.5 }] },
      { nurseryAr: 'مركز اللؤلؤية للطفولة المبكرة', nurseryEn: 'Al Luluyah Early Childhood Center', allocated: 2200, invoices: [{ no: 'INV-2026-133', supplierAr: 'مركز الإمارات للقرطاسية', supplierEn: 'Emirates Stationery Centre', date: '02/08/2026', amount: 504 }] },
      { nurseryAr: 'واسط 2', nurseryEn: 'Wasit 2', allocated: 2400, invoices: [{ no: 'INV-2026-140', supplierAr: 'سوبرماركت المدينة', supplierEn: 'Al Madina Supermarket', date: '03/08/2026', amount: 126.5 }] },
    ]
  },
  {
    id: 'ADV-2026-007', nameAr: 'سلفة نشاط التخرج 2026', nameEn: 'Graduation Event Advance 2026', type: 'event', from: '2026-06-01', to: '2026-06-30', status: 'closed',
    allocations: [
      { nurseryAr: 'البديع', nurseryEn: 'Al Badie', allocated: 1500, invoices: [{ no: 'INV-2026-131', supplierAr: 'زهور الشارقة', supplierEn: 'Sharjah Flowers', date: '28/06/2026', amount: 850 }, { no: 'INV-2026-128', supplierAr: 'مطبعة الإمارات', supplierEn: 'Emirates Printing', date: '25/06/2026', amount: 300 }] },
      { nurseryAr: 'القليعة', nurseryEn: 'Al Qulaya', allocated: 1500, invoices: [{ no: 'INV-2026-125', supplierAr: 'مركز الحفلات', supplierEn: 'Events Centre', date: '24/06/2026', amount: 1120 }] },
    ]
  },
  {
    id: 'ADV-2026-006', nameAr: 'سلفة يوليو 2026', nameEn: 'July 2026 Advance', type: 'monthly', from: '2026-07-01', to: '2026-07-31', status: 'closed',
    allocations: [
      { nurseryAr: 'مركز السيوح للطفولة المبكرة', nurseryEn: 'Al Suyoh Early Childhood Center', allocated: 1800, invoices: [{ no: 'INV-2026-129', supplierAr: 'مطابع الاتحاد', supplierEn: 'Al Ittihad Printing', date: '22/07/2026', amount: 410.75 }] },
      { nurseryAr: 'مركز البستان للطفولة المبكرة', nurseryEn: 'Al Bustan Early Childhood Center', allocated: 1800, invoices: [{ no: 'INV-2026-122', supplierAr: 'الخليج للتنظيف', supplierEn: 'Gulf Cleaning', date: '18/07/2026', amount: 620 }] },
    ]
  }
];

const money = value => Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
import { balanceBreakdown } from '../utils/advanceBalance';
const breakdownOf = allocation => balanceBreakdown(allocation?.allInvoices || allocation?.invoices || []);
const spentOf = allocation => (allocation.invoices || []).reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
const statusCountsOf = allocation => (allocation?.allInvoices || allocation?.invoices || []).reduce((acc, invoice) => { const st=invoice.status||'approved'; if(st==='approved') acc.approved++; else if(st==='returned') acc.returned++; else acc.review++; return acc; }, {approved:0,review:0,returned:0});
const totalsOf = advance => advance.allocations.reduce((acc, allocation) => {
  const spent = spentOf(allocation);
  acc.allocated += Number(allocation.allocated || 0);
  acc.spent += spent;
  return acc;
}, { allocated: 0, spent: 0 });

export default function Advances({ lang, profile, databaseMode }) {
  const ar = lang === 'ar';
  const t = COPY[lang] || COPY.ar;
  const isAdmin = profile?.role !== 'nursery';
  const [previewNursery, setPreviewNursery] = useState(false);
  const nurseryMode = !isAdmin || previewNursery;
  const nurseryNameAr = profile?.nursery || 'الرحمانية الجديدة';
  const nurseryNameEn = profile?.nursery || 'New Al Rahmaniya';
  const [advances, setAdvances] = useState(INITIAL_ADVANCES);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [toast, setToast] = useState('');
  const [dbNurseries, setDbNurseries] = useState([]);
  const [dbLoading, setDbLoading] = useState(databaseMode);
  const [advanceTypes, setAdvanceTypes] = useState(() => loadAdvanceTypes());

  const typeLabel = (value) => {
    const configured = advanceTypes.find((type) => type.value === value);
    if (configured) return ar ? toArabicDisplay(configured.nameAr || configured.nameEn) : toEnglishDisplay(configured.nameEn || configured.nameAr);
    if (value === 'monthly') return t.monthly;
    if (value === 'event') return t.event;
    if (value === 'emergency') return ar ? 'سلفة طارئة' : 'Emergency Advance';
    return value || (ar ? 'سلفة' : 'Advance');
  };

  useEffect(() => {
    let active = true;
    async function loadDatabaseData() {
      if (!databaseMode) {
        setDbLoading(false);
        return;
      }
      try {
        const [advanceRows, nurseryRows] = await Promise.all([listAdvancesDb(), listNurseries()]);
        if (active) {
          setAdvances(advanceRows);
          setDbNurseries(nurseryRows);
        }
      } catch (error) {
        console.error('Advance database load failed:', error);
        if (active) notify(ar ? 'تعذر تحميل السلف من Supabase. تأكدي من تشغيل ملف SQL.' : 'Could not load advances from Supabase.');
      } finally {
        if (active) setDbLoading(false);
      }
    }
    loadDatabaseData();
    const refresh = () => loadDatabaseData();
    window.addEventListener('focus', refresh);
    window.addEventListener('saams:invoice-status-changed', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); window.removeEventListener('saams:invoice-status-changed', refresh); };
  }, [databaseMode]);

  useEffect(() => {
    const refreshAdvanceTypes = () => setAdvanceTypes(loadAdvanceTypes());
    refreshAdvanceTypes();
    window.addEventListener('focus', refreshAdvanceTypes);
    window.addEventListener('storage', refreshAdvanceTypes);
    window.addEventListener('saams:settings-updated', refreshAdvanceTypes);
    return () => {
      window.removeEventListener('focus', refreshAdvanceTypes);
      window.removeEventListener('storage', refreshAdvanceTypes);
      window.removeEventListener('saams:settings-updated', refreshAdvanceTypes);
    };
  }, []);

  function notify(message) { setToast(message); setTimeout(() => setToast(''), 2600); }
  function currentNurseryAllocation(advance) {
    const matched = advance.allocations.find(a => a.nurseryAr === nurseryNameAr || a.nurseryEn === nurseryNameEn);
    return matched || (previewNursery ? advance.allocations[0] : undefined);
  }
  // Search: by advance name/code (whole advance) or by nursery name. A nursery search shows only the
  // advances of that nursery, and every card + the summary cards show that nursery's figures only.
  const searchTerm = normalizeSearch(search);
  const visibleAdvances = useMemo(() => advances.flatMap(advance => {
    if (nurseryMode && !currentNurseryAllocation(advance)) return [];
    if (filter !== 'all' && advance.type !== filter && advance.status !== filter) return [];
    if (!searchTerm) return [advance];
    if ([advance.id, advance.nameAr, advance.nameEn].some(v => normalizeSearch(v).includes(searchTerm))) return [advance];
    if (nurseryMode) return [];
    const matched = advance.allocations.filter(a => [a.nurseryAr, a.nurseryEn].some(v => normalizeSearch(v).includes(searchTerm)));
    return matched.length ? [{ ...advance, allocations: matched, _full: advance }] : [];
  }), [advances, filter, searchTerm, nurseryMode]);
  const searchedNurseries = useMemo(() => [...new Set(visibleAdvances.filter(a => a._full).flatMap(a => a.allocations.map(x => ar ? x.nurseryAr : (x.nurseryEn || x.nurseryAr))))], [visibleAdvances, ar]);

  const lateNurseries = useMemo(() => computeLateNurseries(advances), [advances]);
  const summary = visibleAdvances.reduce((acc, advance) => {
    const allocations = nurseryMode ? [currentNurseryAllocation(advance)].filter(Boolean) : advance.allocations;
    allocations.forEach(allocation => { acc.allocated += Number(allocation.allocated || 0); acc.spent += spentOf(allocation); });
    if (advance.status === 'open') acc.open += 1;
    return acc;
  }, { allocated: 0, spent: 0, open: 0 });

  async function createAdvance(form, status) {
    // «سلفة مفتوحة»: nurseries only, no amount per nursery.
    const allocations = form.rows.filter(row => row.selected && (form.openAmount || Number(row.amount) > 0)).map(row => ({ nurseryId: row.id || null, nurseryAr: row.ar, nurseryEn: row.en, allocated: form.openAmount ? 0 : Number(row.amount), invoices: [] }));
    if (form.openAmount && !allocations.length) { notify(ar ? 'اختاري حضانة واحدة على الأقل.' : 'Select at least one nursery.'); return false; }
    if (!allocations.length) { notify(t.invalid); return false; }
    const next = {
      id: nextAdvanceCode(advances),
      nameAr: form.name, nameEn: toEnglishDisplay(form.name),
      type: form.type, from: form.from, to: form.to, status, openAmount: Boolean(form.openAmount),
      allocations: allocations.map((row) => {
        const match = row.nurseryId ? null : dbNurseries.find((nursery) => nursery.name_ar === row.nurseryAr || nursery.name_en === row.nurseryEn);
        return { ...row, nurseryId: row.nurseryId || match?.id };
      }),
    };
    if (databaseMode) {
      if (next.allocations.some((row) => !row.nurseryId)) {
        notify(ar ? 'تعذر مطابقة إحدى الحضانات مع قاعدة البيانات.' : 'A nursery could not be matched.');
        return false;
      }
      try {
        next.dbId = await createAdvanceDb(next);
      } catch (error) {
        console.error(error);
        const raw = [error?.code, error?.message, error?.details, error?.hint].filter(Boolean).join(' — ');
        notify(/is_open_amount/.test(raw) ? (ar ? 'لإنشاء سلفة مفتوحة شغلي ملف 22_OPEN_ADVANCE_AND_INVOICE_MONTH.sql في Supabase أولاً.' : 'Run 22_OPEN_ADVANCE_AND_INVOICE_MONTH.sql first.') : `${ar ? 'تعذر حفظ السلفة في قاعدة البيانات' : 'Could not save advance to database'}${raw ? `: ${raw}` : '.'}`);
        return false;
      }
    }
    setAdvances(current => [next, ...current]);
    window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'advances'}}));
    setCreating(false); notify(t.created); return true;
  }
  async function toggleStatus(id) {
    const item = advances.find(a => a.id === id);
    const nextStatus = item?.status === 'open' ? 'closed' : 'open';
    if (item?.status === 'open') {
      const blockers=(item.allocations||[]).reduce((a,x)=>{const c=statusCountsOf(x);a.review+=c.review;a.returned+=c.returned;return a;},{review:0,returned:0});
      if(blockers.review||blockers.returned){ notify(`${t.closeBlockedInvoices} (${t.pendingInvoices}: ${blockers.review}، ${t.returnedInvoices}: ${blockers.returned})`); return; }
    }
    if (databaseMode && item) {
      try {
        await toggleAdvanceStatus(item, nextStatus);
      } catch (error) {
        console.error(error);
        notify(ar ? 'تعذر تحديث حالة السلفة في قاعدة البيانات.' : 'Could not update advance status.');
        return;
      }
    }
    setAdvances(current => current.map(a => a.id === id ? { ...a, status: nextStatus } : a));
    window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'advances'}}));
    notify(item?.status === 'open' ? t.closedMsg : t.reopenedMsg);
  }
  // System administrator only: edit a nursery's allocated amount from the advance details.
  const canEditAmounts = profile?.role === 'super_admin';
  async function changeAllocationAmount(advanceId, allocation, amount) {
    const value = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(value) || value < 0) { notify(ar ? 'اكتبي مبلغًا صحيحًا.' : 'Enter a valid amount.'); return false; }
    if (databaseMode) {
      try { await updateAllocationAmount(allocation.dbId, value); }
      catch (error) {
        console.error(error);
        const raw = [error?.code, error?.message].filter(Boolean).join(' — ');
        notify(`${ar ? 'تعذر تعديل المبلغ' : 'Could not update the amount'}${raw ? `: ${raw}` : '.'}`);
        return false;
      }
    }
    const before = Number(allocation.allocated || 0);
    setAdvances(current => current.map(a => a.id !== advanceId ? a : { ...a, allocations: a.allocations.map(x => (x.dbId ? x.dbId === allocation.dbId : x.nurseryAr === allocation.nurseryAr) ? { ...x, allocated: value } : x) }));
    setViewing(v => v && v.advance.id === advanceId ? { ...v, advance: { ...v.advance, allocations: v.advance.allocations.map(x => (x.dbId ? x.dbId === allocation.dbId : x.nurseryAr === allocation.nurseryAr) ? { ...x, allocated: value } : x) } } : v);
    recordAudit({ profile, screen: 'السلف', action: 'تعديل مبلغ سلفة', actionType: 'update', entityType: 'advance', entityId: advanceId, nursery: allocation.nurseryAr, details: `${allocation.nurseryAr}: ${before.toFixed(2)} → ${value.toFixed(2)} AED`, before: { allocated: before }, after: { allocated: value } });
    window.dispatchEvent(new CustomEvent('saams:data-updated', { detail: { table: 'advances' } }));
    notify(ar ? 'تم تعديل المبلغ.' : 'Amount updated.');
    return true;
  }
  async function addNurseriesToAdvance(advance, picks) {
    // picks: [{ nurseryId, nurseryAr, nurseryEn, allocated }]
    if (!picks.length) return false;
    let created = picks.map((p, i) => ({ ...p, dbId: `local-${Date.now()}-${i}` }));
    if (databaseMode) {
      try {
        const rows = await addAdvanceNurseries(advance.dbId, picks);
        created = picks.map((p) => ({ ...p, dbId: rows.find((r) => r.nursery_id === p.nurseryId)?.id || p.nurseryId }));
      } catch (error) {
        console.error(error);
        const raw = [error?.code, error?.message].filter(Boolean).join(' — ');
        notify(error?.code === '23505'
          ? (ar ? 'إحدى الحضانات موجودة مسبقًا في هذه السلفة.' : 'One of these nurseries is already in this advance.')
          : `${ar ? 'تعذر إضافة الحضانات' : 'Could not add nurseries'}${raw ? `: ${raw}` : '.'}`);
        return false;
      }
    }
    const newAllocations = created.map((p) => ({ dbId: p.dbId, nurseryId: p.nurseryId, nurseryAr: p.nurseryAr, nurseryEn: p.nurseryEn, allocated: Number(p.allocated || 0), invoices: [], allInvoices: [] }));
    const merge = (a) => a.id !== advance.id ? a : { ...a, allocations: [...a.allocations, ...newAllocations] };
    setAdvances((current) => current.map(merge));
    setViewing((v) => v && v.advance.id === advance.id ? { ...v, advance: merge(v.advance) } : v);
    recordAudit({ profile, screen: 'السلف', action: 'إضافة حضانات لسلفة', actionType: 'update', entityType: 'advance', entityId: advance.id,
      details: `${advance.nameAr || advance.id}: ${newAllocations.map((x) => `${x.nurseryAr}${advance.openAmount ? '' : ` (${x.allocated.toFixed(2)} AED)`}`).join('، ')}`, after: { added: newAllocations.map((x) => x.nurseryAr) } });
    window.dispatchEvent(new CustomEvent('saams:data-updated', { detail: { table: 'advances' } }));
    notify(ar ? `تمت إضافة ${newAllocations.length} حضانة للسلفة.` : `${newAllocations.length} nurseries added.`);
    return true;
  }

  async function loadNurseriesForAdding() {
    if (!databaseMode) return NURSERIES.map((n, index) => ({ id: `demo-${index}`, name_ar: n.ar, name_en: n.en }));
    if (dbNurseries.length) return dbNurseries;
    try { const rows = await listNurseries(); setDbNurseries(rows); return rows; } catch { return []; }
  }

  async function openCreateAdvance() {
    if (databaseMode) {
      setDbLoading(true);
      try {
        const nurseryRows = await listNurseries();
        setDbNurseries(nurseryRows);
      } catch (error) {
        console.error('Nursery refresh failed:', error);
        notify(ar ? 'تعذر تحديث قائمة الحضانات من قاعدة البيانات.' : 'Could not refresh nursery list.');
        return;
      } finally {
        setDbLoading(false);
      }
    }
    setCreating(true);
  }

  async function deleteAdvance(item) {
    if (!item || !window.confirm(t.deleteConfirm)) return;
    if (databaseMode) {
      try {
        await deleteAdvanceDb(item);
      } catch (error) {
        console.error('Advance delete failed:', error);
        if (error?.code === 'ADVANCE_HAS_INVOICES' || String(error?.message || '').includes('ADVANCE_HAS_INVOICES')) {
          notify(t.deleteBlocked);
        } else {
          notify(t.deleteFailed);
        }
        return;
      }
    } else if (item.allocations.some((allocation) => (allocation.invoices || []).length > 0)) {
      notify(t.deleteBlocked);
      return;
    }
    setAdvances((current) => current.filter((advance) => advance.id !== item.id));
    window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'advances'}}));
    if (viewing?.advance?.id === item.id) setViewing(null);
    notify(t.deleteSuccess);
  }

  function addDemoInvoice(advanceId, nurseryAr) {
    const amount = 125;
    setAdvances(current => current.map(a => a.id !== advanceId ? a : { ...a, allocations: a.allocations.map(allocation => allocation.nurseryAr !== nurseryAr ? allocation : { ...allocation, invoices: [...allocation.invoices, { no: `INV-DEMO-${allocation.invoices.length + 1}`, supplierAr: 'مورد تجريبي', supplierEn: 'Demo Supplier', date: new Date().toLocaleDateString('en-GB'), amount }] }) }));
  }

  return <section className="advances-page">
    {databaseMode&&<div className="database-connected-banner">● {ar?'السلف مرتبطة بقاعدة البيانات. مبلغ الفاتورة يُخصم من سلفة الحضانة عند رفعها، ويرجع للرصيد إذا أُعيدت للتعديل أو رُفضت.':'Advances are connected to the database. An invoice is deducted when uploaded and returned to the balance if it is returned or rejected.'}</div>}
    {dbLoading&&<div className="database-loading-banner">◷ {ar?'جاري تحميل السلف...':'Loading advances...'}</div>}
    <div className="module-heading advances-heading">
      <div><span className="eyebrow">SAAMS Official 3.3</span><h1>{t.title}</h1><p>{t.sub}</p></div>
      <div className="advances-heading-actions">
        {isAdmin && <button className="preview-nursery-btn" onClick={() => setPreviewNursery(v => !v)}>{previewNursery ? t.backAdmin : t.previewNursery}</button>}
        <div className="role-pill">{nurseryMode ? t.nursery : t.admin}</div>
        {!nurseryMode && <button className="primary-action" onClick={openCreateAdvance}>＋ {t.create}</button>}
      </div>
    </div>

    {searchTerm && <div className="advance-search-scope">{searchedNurseries.length
      ? <>{ar ? 'نتائج البحث للحضانة:' : 'Search results for:'} <b>{searchedNurseries.slice(0, 4).join('، ')}{searchedNurseries.length > 4 ? (ar ? ` و${searchedNurseries.length - 4} أخرى` : ` +${searchedNurseries.length - 4}`) : ''}</b> — {ar ? `${visibleAdvances.length} سلفة، والأرقام لهذه الحضانة فقط` : `${visibleAdvances.length} advance(s); figures for this nursery only`}</>
      : <>{ar ? `نتائج البحث: ${visibleAdvances.length} سلفة` : `Search results: ${visibleAdvances.length} advance(s)`}</>}
      <button type="button" onClick={() => setSearch('')}>{ar ? 'مسح البحث' : 'Clear'}</button></div>}
    <div className="advance-stat-grid">
      <article className="allocated"><span>▥</span><div><small>{t.totalAllocated}</small><strong>{money(summary.allocated)} <b>AED</b></strong></div></article>
      <article className="spent"><span>↘</span><div><small>{t.totalSpent}</small><strong>{money(summary.spent)} <b>AED</b></strong></div></article>
      <article className="remaining"><span>◉</span><div><small>{t.totalRemaining}</small><strong>{money(summary.allocated - summary.spent)} <b>AED</b></strong></div></article>
      <article className="opened"><span>▣</span><div><small>{t.openAdvances}</small><strong>{summary.open}</strong></div></article>
    </div>

    {!nurseryMode && <LateNurseriesPanel ar={ar} list={lateNurseries} onPick={(name) => setSearch(name)} />}

    <div className="advance-toolbar">
      <div className="invoice-search"><span>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder={t.search} />{search && <button type="button" className="search-clear" onClick={() => setSearch('')} aria-label={ar ? 'مسح البحث' : 'Clear search'}>×</button>}</div>
      <div className="advance-filters">
        {[{value:'all',label:t.all}, ...advanceTypes.map(type => ({ value:type.value, label: ar ? toArabicDisplay(type.nameAr || type.nameEn) : toEnglishDisplay(type.nameEn || type.nameAr) })), {value:'open',label:t.open}, {value:'closed',label:t.closed}].map(item => <button key={item.value} className={filter === item.value ? 'active' : ''} onClick={() => setFilter(item.value)}>{item.label}</button>)}
      </div>
    </div>

    <div className="advance-card-list">
      {visibleAdvances.map(advance => {
        const totals = totalsOf(advance);
        const allocation = nurseryMode ? currentNurseryAllocation(advance) : null;
        const allocated = allocation ? allocation.allocated : totals.allocated;
        const spent = allocation ? spentOf(allocation) : totals.spent;
        const openAmount = Boolean(advance.openAmount);
        const remaining = allocated - spent;
        const usage = allocated ? Math.min(100, (spent / allocated) * 100) : 0;
        return <article className={`advance-card ${openAmount ? 'open-amount' : ''}`} key={advance.id}>
          <div className="advance-card-top">
            <div className={`advance-type-icon ${advance.type}`}>{advance.type === 'monthly' ? '▥' : advance.type === 'event' ? '☆' : '▣'}</div>
            <div className="advance-title"><div><span className={`advance-type-badge ${advance.type}`}>{typeLabel(advance.type)}</span><span className={`advance-status ${advance.status}`}>{t[advance.status]}</span>{advance.openAmount && <span className="advance-open-badge">{ar ? 'مبلغ مفتوح' : 'Open amount'}</span>}</div><h3>{ar ? toArabicDisplay(advance.nameAr || advance.nameEn) : toEnglishDisplay(advance.nameEn || advance.nameAr)}</h3><p>{advance.id} · {advance.from} — {advance.to}</p></div>
            <div className="advance-card-actions"><button onClick={() => setViewing({ advance: advance._full || advance, allocation: allocation || (advance._full ? advance.allocations[0] : null) })}>{t.view}</button>{!nurseryMode && <><button className={advance.status === 'open' ? 'close-advance' : 'reopen-advance'} onClick={() => toggleStatus(advance.id)}>{advance.status === 'open' ? t.close : t.reopen}</button><button className="delete-advance" onClick={() => deleteAdvance(advance)}>⌫ {t.deleteAdvance}</button></>}</div>
          </div>
          {!openAmount&&(()=>{
            // Over-budget warning (red): nursery sees its own; administration sees every nursery that exceeded.
            const over=nurseryMode?(remaining<0?[{name:ar?(allocation?.nurseryAr||''):(allocation?.nurseryEn||allocation?.nurseryAr||''),by:-remaining}]:[])
              :advance.allocations.map(a=>({name:ar?a.nurseryAr:(a.nurseryEn||a.nurseryAr),by:spentOf(a)-Number(a.allocated||0)})).filter(x=>x.by>0.004);
            if(!over.length)return null;
            return <div className="over-budget-alert" role="alert"><b>!</b><div>{nurseryMode
              ?<><strong>{ar?'تجاوزتم المبلغ المخصص لهذه السلفة':'You have exceeded the amount allocated to this advance'}</strong><span>{ar?`بمبلغ ${money(over[0].by)} درهم.`:`by AED ${money(over[0].by)}.`}</span></>
              :<><strong>{ar?`${over.length} ${over.length===1?'حضانة تجاوزت':'حضانات تجاوزت'} المبلغ المخصص`:`${over.length} nurser${over.length===1?'y':'ies'} exceeded the allocation`}</strong><span>{over.map(x=>`${x.name}: ${money(x.by)} AED`).join(' • ')}</span></>}</div></div>;
          })()}
          <div className="advance-balance-grid">
            <div><small>{t.allocated}</small><strong>{openAmount ? (ar ? 'مفتوح' : 'Open') : `${money(allocated)} AED`}</strong></div>
            <div><small>{t.spent}</small><strong>{money(spent)} AED</strong>{(()=>{const b=allocation?breakdownOf(allocation):advance.allocations.reduce((acc,a)=>{const x=breakdownOf(a);acc.approved+=x.approved;acc.pending+=x.pending;return acc},{approved:0,pending:0});return b.pending>0?<em className="spent-breakdown">{t.approvedPart} {money(b.approved)} · {t.pendingPart} {money(b.pending)}</em>:null})()}</div>
            <div><small>{t.remaining}</small><strong className={openAmount ? '' : remaining < 0 ? 'low negative' : remaining < allocated * .2 ? 'low' : ''}>{openAmount ? '—' : `${money(remaining)} AED`}</strong></div>
            <div><small>{t.invoicesCount}</small><strong>{allocation ? allocation.invoices.length : advance.allocations.reduce((sum,a)=>sum+a.invoices.length,0)}</strong></div>
          </div>
          {!openAmount && <div className="advance-progress"><div className="advance-progress-label"><span>{t.usage}</span><b>{usage.toFixed(0)}%</b></div><div className="advance-progress-track"><i style={{ width: `${usage}%` }} /></div></div>}
          <div className="advance-card-footer"><span className={advance.status === 'open' ? 'upload-open' : 'upload-closed'}>{advance.status === 'open' ? '● ' + t.uploadOpen : '● ' + t.uploadClosed}</span><span>{nurseryMode ? `${ar ? allocation?.nurseryAr : allocation?.nurseryEn}` : `${advance.allocations.length} ${t.nurseries}`}</span></div>
        </article>;
      })}
    </div>

    {creating && <CreateAdvanceModal ar={ar} t={t} advanceTypes={advanceTypes} nurseries={databaseMode ? dbNurseries : NURSERIES.map((n, index) => ({ id: `demo-${index}`, name_ar: n.ar, name_en: n.en, active: true }))} loading={dbLoading} onClose={() => setCreating(false)} onSave={createAdvance} />}
    {viewing && <AdvanceDetails ar={ar} t={t} data={viewing} nurseryMode={nurseryMode} canEditAmounts={canEditAmounts && !nurseryMode} onAmountChange={(allocation, amount) => changeAllocationAmount(viewing.advance.id, allocation, amount)} onAddNurseries={(picks) => addNurseriesToAdvance(viewing.advance, picks)} loadNurseries={loadNurseriesForAdding} onClose={() => setViewing(null)} onToggle={() => { toggleStatus(viewing.advance.id); setViewing(null); }} onDelete={() => deleteAdvance(viewing.advance)} onDemo={allocation => addDemoInvoice(viewing.advance.id, allocation.nurseryAr)} />}
    {toast && <div className="asset-toast">✓ {toast}</div>}
  </section>;
}

function CreateAdvanceModal({ ar, t, advanceTypes, nurseries, loading, onClose, onSave }) {
  const activeNurseries = (nurseries || []).filter((nursery) => nursery.active !== false);
  const availableTypes = (advanceTypes || []).length ? advanceTypes : DEFAULT_ADVANCE_TYPES;
  const [form, setForm] = useState({ name: '', type: availableTypes[0]?.value || 'monthly', from: '2026-08-01', to: '2026-09-30', sameAmount: '', openAmount: false, rows: activeNurseries.map((nursery) => ({ id: nursery.id, ar: nursery.name_ar, en: nursery.name_en || nursery.name_ar, selected: false, amount: '' })) });
  function setRows(fn) { setForm(current => ({ ...current, rows: fn(current.rows) })); }
  function applySame() { if (!Number(form.sameAmount)) return; setRows(rows => rows.map(row => row.selected ? { ...row, amount: form.sameAmount } : row)); }
  function submit(status) { if (!form.name.trim()) return; onSave(form, status); }
  return <div className="invoice-overlay" onClick={onClose}><div className="create-advance-modal" onClick={e => e.stopPropagation()}>
    <div className="drawer-header"><div><small>SAAMS Advances</small><h2>{t.createTitle}</h2></div><button onClick={onClose}>×</button></div>
    <div className="advance-form-grid">
      <label className="wide"><span>{t.customName}</span><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder={t.customNameHint} /></label>
      <label><span>{t.type}</span><select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>{availableTypes.map(type => <option key={type.value} value={type.value}>{ar ? toArabicDisplay(type.nameAr || type.nameEn) : toEnglishDisplay(type.nameEn || type.nameAr)}</option>)}</select></label>
      <label><span>{t.fromDate}</span><input type="date" value={form.from} onChange={e => setForm({ ...form, from: e.target.value })} /></label>
      <label><span>{t.toDate}</span><input type="date" value={form.to} onChange={e => setForm({ ...form, to: e.target.value })} /></label>
    </div>
    <label className={`open-advance-toggle ${form.openAmount ? 'active' : ''}`}><input type="checkbox" checked={form.openAmount} onChange={e => setForm({ ...form, openAmount: e.target.checked })} /><span><strong>{ar ? 'سلفة مفتوحة — بدون تحديد مبلغ لكل حضانة' : 'Open advance — no amount per nursery'}</strong><small>{ar ? 'للفواتير القديمة والفواتير المطلوب تعديلها وفواتير الفعاليات. يُحسب المصروف فقط بدون متبقي أو تنبيه تجاوز.' : 'For old invoices, invoices to be corrected and activity invoices. Only spending is tracked — no remaining balance or over-budget alert.'}</small></span></label>
    <div className={`nursery-allocation-section ${form.openAmount ? 'open-amount' : ''}`}>
      <div className="allocation-heading"><div><h3>{form.openAmount ? (ar ? 'تحديد الحضانات' : 'Choose nurseries') : t.chooseNurseries}</h3><p>{form.openAmount ? (ar ? 'اختاري الحضانات اللي تقدر ترفع فواتيرها على هذه السلفة.' : 'Choose the nurseries that can upload invoices to this advance.') : (ar ? 'يمكن تحديد مبلغ مختلف لكل حضانة حسب احتياجها.' : 'Each nursery can receive a different amount.')}</p></div><div><button onClick={() => setRows(rows => rows.map(r => ({ ...r, selected: true })))}>{t.selectAll}</button><button onClick={() => setRows(rows => rows.map(r => ({ ...r, selected: false })))}>{t.clearAll}</button></div></div>
      {!form.openAmount && <div className="same-amount-row"><span>{t.sameAmount}</span><input type="number" min="0" step="0.01" value={form.sameAmount} onChange={e => setForm({ ...form, sameAmount: e.target.value })} placeholder="0.00" /><button onClick={applySame}>{t.apply}</button></div>}
      {loading ? <div className="advance-empty">◷<span>{t.nurseriesLoading}</span></div> : form.rows.length ? <div className="nursery-allocation-list">{form.rows.map((row, index) => <label className={row.selected ? 'selected' : ''} key={row.id || row.ar}><input type="checkbox" checked={row.selected} onChange={e => setRows(rows => rows.map((r,i) => i === index ? { ...r, selected: e.target.checked } : r))} /><strong>{ar ? row.ar : row.en}</strong>{!form.openAmount && <div><span>{t.amount}</span><input type="number" min="0" step="0.01" disabled={!row.selected} value={row.amount} onChange={e => setRows(rows => rows.map((r,i) => i === index ? { ...r, amount: e.target.value } : r))} /><b>AED</b></div>}</label>)}</div> : <div className="advance-empty">⌁<span>{t.noNurseries}</span></div>}
    </div>
    <div className="create-advance-actions"><button className="secondary-action" onClick={onClose}>{t.cancel}</button><button className="draft-action" onClick={() => submit('draft')}>{t.saveDraft}</button><button className="primary-action" onClick={() => submit('open')}>{t.save}</button></div>
  </div></div>;
}

function AddNurseriesPanel({ ar, advance, loadNurseries, onCancel, onSave }) {
  const [list, setList] = useState(null);
  const [picked, setPicked] = useState({});
  const [sameAmount, setSameAmount] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; loadNurseries().then((rows) => { if (alive) setList(rows || []); }); return () => { alive = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const existing = new Set(advance.allocations.flatMap((a) => [a.nurseryId, a.nurseryAr].filter(Boolean)));
  const available = (list || []).filter((n) => !existing.has(n.id) && !existing.has(n.name_ar))
    .filter((n) => !query.trim() || `${n.name_ar} ${n.name_en}`.includes(query.trim()));
  const chosen = Object.entries(picked).filter(([, v]) => v.on);
  const needsAmount = !advance.openAmount;
  async function save() {
    if (!chosen.length || busy) return;
    if (needsAmount && chosen.some(([, v]) => !(Number(v.amount) > 0))) return;
    setBusy(true);
    const all = list || [];
    await onSave(chosen.map(([id, v]) => { const n = all.find((x) => String(x.id) === id); return { nurseryId: n.id, nurseryAr: n.name_ar, nurseryEn: n.name_en || n.name_ar, allocated: needsAmount ? Number(v.amount) : 0 }; }));
    setBusy(false);
  }
  return <div className="add-nurseries-panel">
    <div className="add-nurseries-head"><strong>{ar ? 'إضافة حضانات' : 'Add nurseries'}</strong><small>{needsAmount ? (ar ? 'اختاري الحضانات واكتبي مبلغ كل حضانة.' : 'Pick nurseries and enter each amount.') : (ar ? 'سلفة مفتوحة بدون مبالغ — اختاري الحضانات فقط.' : 'Open-amount advance — pick nurseries only.')}</small></div>
    <div className="add-nurseries-tools">
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={ar ? 'بحث باسم الحضانة...' : 'Search nursery...'} />
      {needsAmount && <><input type="number" min="0" step="0.01" value={sameAmount} onChange={(e) => setSameAmount(e.target.value)} placeholder={ar ? 'نفس المبلغ للمختارة' : 'Same amount'} /><button type="button" onClick={() => setPicked((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.on ? { ...v, amount: sameAmount } : v])))}>{ar ? 'تطبيق' : 'Apply'}</button></>}
    </div>
    {list === null ? <p className="add-nurseries-empty">{ar ? 'جاري تحميل الحضانات...' : 'Loading nurseries...'}</p>
      : !available.length ? <p className="add-nurseries-empty">{ar ? 'كل الحضانات موجودة في هذه السلفة.' : 'All nurseries are already in this advance.'}</p>
      : <div className="add-nurseries-list">{available.map((n) => { const v = picked[n.id] || {}; return <label key={n.id} className={v.on ? 'on' : ''}>
          <input type="checkbox" checked={!!v.on} onChange={(e) => setPicked((p) => ({ ...p, [n.id]: { ...v, on: e.target.checked, amount: v.amount ?? sameAmount } }))} />
          <span>{ar ? n.name_ar : (n.name_en || n.name_ar)}</span>
          {needsAmount && v.on && <input type="number" min="0" step="0.01" value={v.amount || ''} onChange={(e) => setPicked((p) => ({ ...p, [n.id]: { ...v, amount: e.target.value } }))} placeholder="AED" />}
        </label>; })}</div>}
    <div className="add-nurseries-actions">
      <button type="button" className="save" disabled={!chosen.length || busy || (needsAmount && chosen.some(([, v]) => !(Number(v.amount) > 0)))} onClick={save}>{busy ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? `إضافة ${chosen.length || ''} حضانة` : `Add ${chosen.length || ''}`)}</button>
      <button type="button" disabled={busy} onClick={onCancel}>{ar ? 'إلغاء' : 'Cancel'}</button>
      {needsAmount && chosen.some(([, v]) => !(Number(v.amount) > 0)) && <small>{ar ? 'اكتبي مبلغ كل حضانة مختارة.' : 'Enter an amount for each selected nursery.'}</small>}
    </div>
  </div>;
}

function AdvanceDetails({ ar, t, data, nurseryMode, canEditAmounts, onAmountChange, onAddNurseries, loadNurseries, onClose, onToggle, onDelete, onDemo }) {
  const [adding, setAdding] = useState(false);
  const { advance, allocation } = data;
  const [selectedKey, setSelectedKey] = useState((allocation || advance.allocations[0])?.nurseryAr);
  const selected = advance.allocations.find(a => a.nurseryAr === selectedKey) || advance.allocations[0];
  const setSelected = a => { setSelectedKey(a.nurseryAr); setEditingAmount(null); };
  const [editingAmount, setEditingAmount] = useState(null);
  const [savingAmount, setSavingAmount] = useState(false);
  async function saveAmount() {
    setSavingAmount(true);
    const ok = await onAmountChange(selected, editingAmount);
    setSavingAmount(false);
    if (ok) setEditingAmount(null);
  }
  const spent = spentOf(selected), remaining = selected.allocated - spent, usage = selected.allocated ? (spent / selected.allocated) * 100 : 0;
  return <div className="invoice-overlay" onClick={onClose}><aside className="advance-details-drawer" onClick={e => e.stopPropagation()}>
    <div className="drawer-header"><div><small>{t.details}</small><h2>{ar ? toArabicDisplay(advance.nameAr || advance.nameEn) : toEnglishDisplay(advance.nameEn || advance.nameAr)}</h2><p>{advance.id}</p></div><button onClick={onClose}>×</button></div>
    {!nurseryMode && <div className="advance-nursery-section">
      <div className="advance-nursery-section-head">
        <strong>{ar ? 'الحضانات المشمولة' : 'Included nurseries'}</strong>
        <span>{advance.allocations.length} {t.nurseries}</span>
      </div>
      {canEditAmounts && advance.status !== 'closed' && <button type="button" className="add-nurseries-button" onClick={() => setAdding(true)}>＋ {ar ? 'إضافة حضانات لهذه السلفة' : 'Add nurseries to this advance'}</button>}
      {adding && <AddNurseriesPanel ar={ar} advance={advance} loadNurseries={loadNurseries} onCancel={() => setAdding(false)} onSave={async (picks) => { const ok = await onAddNurseries(picks); if (ok) { setAdding(false); setSelectedKey(picks[0]?.nurseryAr); } return ok; }} />}
      <div className="advance-nursery-tabs">{advance.allocations.map(a => <button title={ar ? a.nurseryAr : a.nurseryEn} key={a.nurseryAr} className={selected.nurseryAr === a.nurseryAr ? 'active' : ''} onClick={() => setSelected(a)}>{ar ? a.nurseryAr : a.nurseryEn}</button>)}</div>
      <div className="selected-nursery-line"><small>{ar ? 'الحضانة المحددة' : 'Selected nursery'}</small><strong>{ar ? selected.nurseryAr : selected.nurseryEn}</strong></div>
    </div>}
    {advance.openAmount&&<div className="open-advance-note">◌ {ar?'سلفة مفتوحة بدون مبلغ محدد — يُعرض المصروف فقط.':'Open advance with no set amount — only spending is shown.'}</div>}
    {!advance.openAmount&&remaining<0&&<div className="over-budget-alert" role="alert"><b>!</b><div><strong>{nurseryMode?(ar?'تجاوزتم المبلغ المخصص لهذه السلفة':'You have exceeded this advance'):(ar?`${selected.nurseryAr} تجاوزت المبلغ المخصص`:`${selected.nurseryEn||selected.nurseryAr} exceeded the allocation`)}</strong><span>{ar?`المصروف ${money(spent)} من أصل ${money(selected.allocated)} درهم — التجاوز ${money(-remaining)} درهم.`:`Spent AED ${money(spent)} of ${money(selected.allocated)} — over by AED ${money(-remaining)}.`}</span></div></div>}
    {advance.openAmount
      ? <div className="detail-balance-hero open"><small>{t.spent}</small><h3>{money(spent)} AED</h3><div><span>{ar?'سلفة مفتوحة':'Open advance'}</span><span>{(selected.allInvoices || selected.invoices).length} {t.invoicesCount}</span></div></div>
      : <div className={`detail-balance-hero ${remaining<0?'over':''}`}><small>{t.nurseryBalance}</small><h3>{money(remaining)} AED</h3><div><span>{money(spent)} {t.spent}</span><span>{money(selected.allocated)} {t.allocated}</span></div><div className="advance-progress-track"><i style={{ width: `${Math.min(100, usage)}%` }} /></div></div>}
    {canEditAmounts && !advance.openAmount && <div className="allocation-amount-editor">
      {editingAmount === null
        ? <button type="button" onClick={() => setEditingAmount(String(selected.allocated ?? ''))}>✎ {ar ? `تعديل مبلغ ${selected.nurseryAr}` : `Edit amount — ${selected.nurseryEn || selected.nurseryAr}`}</button>
        : <><label><span>{ar ? 'المبلغ المخصص الجديد' : 'New allocated amount'}</span><div><input type="number" min="0" step="0.01" autoFocus value={editingAmount} onChange={e => setEditingAmount(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveAmount(); if (e.key === 'Escape') setEditingAmount(null); }} /><b>AED</b></div></label>
          <button type="button" className="save" disabled={savingAmount} onClick={saveAmount}>{savingAmount ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ' : 'Save')}</button>
          <button type="button" disabled={savingAmount} onClick={() => setEditingAmount(null)}>{ar ? 'إلغاء' : 'Cancel'}</button></>}
    </div>}
    <div className="detail-mini-stats"><div><small>{t.allocated}</small><strong>{advance.openAmount?(ar?'مفتوح':'Open'):`${money(selected.allocated)} AED`}</strong></div><div><small>{t.spent}</small><strong>{money(spent)} AED</strong>{breakdownOf(selected).pending>0&&<em className="spent-breakdown">{t.approvedPart} {money(breakdownOf(selected).approved)} · {t.pendingPart} {money(breakdownOf(selected).pending)}</em>}</div><div><small>{t.remaining}</small><strong className={!advance.openAmount&&remaining<0?'low negative':''}>{advance.openAmount?'—':`${money(remaining)} AED`}</strong></div><div><small>{t.invoicesCount}</small><strong>{(selected.allInvoices || selected.invoices).length}</strong></div></div>
    <div className="advance-status-summary"><div><small>{t.approvedInvoices}</small><strong>{statusCountsOf(selected).approved}</strong></div><div><small>{t.pendingInvoices}</small><strong>{statusCountsOf(selected).review}</strong></div><div><small>{t.returnedInvoices}</small><strong>{statusCountsOf(selected).returned}</strong></div></div>
    <div className="advance-deduction-note">✓ {t.balanceRule}</div>
    <div className="invoice-deduction-note">ⓘ {t.invoiceDeductionNote}</div>
    <div className="linked-invoices-heading"><h3>{t.invoices}</h3>{advance.status === 'open' && <button onClick={() => onDemo(selected)}>＋ {t.addInvoiceDemo}</button>}</div>
    <div className="linked-invoices-list">{(selected.allInvoices || selected.invoices).length ? (selected.allInvoices || selected.invoices).map((invoice,index) => <article key={`${invoice.no}-${index}`}><div><strong>{invoice.no}</strong><span>{ar ? invoice.supplierAr : invoice.supplierEn}</span><em className={`linked-invoice-status ${invoice.status || 'approved'}`}>{invoice.status === 'returned' ? t.returnedInvoices : invoice.status === 'review' ? t.pendingInvoices : t.approvedInvoices}</em></div><div><b>{money(invoice.amount)} AED</b><small>{invoice.date}</small></div></article>) : <div className="advance-empty">▤<span>{t.noInvoices}</span></div>}</div>
    {!nurseryMode && <div className="advance-detail-actions"><button className={advance.status === 'open' ? 'close-advance wide-action' : 'reopen-advance wide-action'} onClick={onToggle}>{advance.status === 'open' ? t.close : t.reopen}</button><button className="delete-advance wide-action" onClick={onDelete}>⌫ {t.deleteAdvance}</button></div>}
  </aside></div>;
}
