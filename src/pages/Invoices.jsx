import { recordAudit, loadAuditLog } from '../utils/audit';
import { canDeleteInvoice, deleteBlockedReason, canEditInvoiceDate } from '../utils/invoiceDeletion';
import { registerAttachment } from '../utils/attachments';
import { detectPotentialDuplicates } from '../utils/intelligence';
import { isSameInvoice, normalizeInvoiceDate } from '../utils/invoiceDuplicates';
import {
  createInvoice as createInvoiceDb,
  deleteInvoice as deleteInvoiceDb,
  updateInvoiceDate as updateInvoiceDateDb,
  updateInvoiceSupplier as updateInvoiceSupplierDb,
  updateInvoiceNumber as updateInvoiceNumberDb,
  updateInvoiceTotal as updateInvoiceTotalDb,
  findNurseryByName,
  listInvoices as listInvoicesDb,
  listOpenAdvanceAllocations,
  getNurseryOpenBalance,
  getSignedInvoiceUrl,
  updateInvoiceStatus,
} from '../data/supabaseData';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import PageJump from '../components/PageJump';
import { combineImagesToPdf } from '../utils/invoicePages';
import { supabase } from '../supabase';

const initialData = [
  {
    id: 'INV-2026-134',
    nurseryAr: 'الرحمانية الجديدة',
    nurseryEn: 'New Al Rahmaniya',
    advanceAr: 'فواتير أغسطس 2026',
    advanceEn: 'August 2026 Invoices',
    supplierAr: 'مكتبة دبي للتوزيع',
    supplierEn: 'Dubai Distribution Library',
    date: '03/08/2026',
    total: 315.00,
    vat: 15.00,
    payment: 'card',
    status: 'review',
    pages: 2,
    trn: '100312456700003',
  },
  {
    id: 'INV-2026-133',
    nurseryAr: 'اللؤلؤية',
    nurseryEn: 'Al Luluyah',
    advanceAr: 'فواتير أغسطس 2026',
    advanceEn: 'August 2026 Invoices',
    supplierAr: 'مركز الإمارات للقرطاسية',
    supplierEn: 'Emirates Stationery Centre',
    date: '02/08/2026',
    total: 504.00,
    vat: 24.00,
    payment: 'cash',
    status: 'approved',
    pages: 1,
    trn: '100288145600003',
  },
  {
    id: 'INV-2026-132',
    nurseryAr: 'واسط 2',
    nurseryEn: 'Wasit 2',
    advanceAr: 'فواتير يوليو 2026',
    advanceEn: 'July 2026 Invoices',
    supplierAr: 'سوبرماركت المدينة',
    supplierEn: 'Al Madina Supermarket',
    date: '31/07/2026',
    total: 126.50,
    vat: 6.02,
    payment: 'card',
    status: 'returned',
    pages: 2,
    trn: '100221145600003',
  },
  {
    id: 'INV-2026-131',
    nurseryAr: 'البديع',
    nurseryEn: 'Al Badie',
    advanceAr: 'سلفة نشاط التخرج 2026',
    advanceEn: 'Graduation Event Advance 2026',
    supplierAr: 'زهور الشارقة',
    supplierEn: 'Sharjah Flowers',
    date: '28/07/2026',
    total: 850.00,
    vat: 40.48,
    payment: 'cash',
    status: 'approved',
    pages: 1,
    trn: '100144445600003',
  },
  {
    id: 'INV-2026-130',
    nurseryAr: 'القليعة',
    nurseryEn: 'Al Qulaya',
    advanceAr: 'فواتير يوليو 2026',
    advanceEn: 'July 2026 Invoices',
    supplierAr: 'الخليج للتنظيف',
    supplierEn: 'Gulf Cleaning',
    date: '25/07/2026',
    total: 220.00,
    vat: 10.48,
    payment: 'card',
    status: 'late',
    pages: 3,
    trn: '100392445600003',
  },
  {
    id: 'INV-2026-129',
    nurseryAr: 'السيوح',
    nurseryEn: 'Al Suyoh',
    advanceAr: 'فواتير يوليو 2026',
    advanceEn: 'July 2026 Invoices',
    supplierAr: 'مطابع الاتحاد',
    supplierEn: 'Al Ittihad Printing',
    date: '22/07/2026',
    total: 410.75,
    vat: 19.56,
    payment: 'cash',
    status: 'review',
    pages: 1,
    trn: '100777145600003',
  },
];

const emptyOcr = {
  supplier_name: '',
  invoice_number: '',
  invoice_date: '',
  amount_before_vat: '',
  vat_amount: '',
  total_amount: '',
  trn: '',
  payment_method: 'unknown',
  card_receipt_detected: false,
  bank_receipt_over_invoice: false,
  multiple_documents_same_page: false,
  invoice_cropped: false,
  important_fields_obscured: false,
  can_save: false,
  currency: 'AED',
  document_quality: 'clear',
  missing_fields: [],
  rejection_reasons: [],
  confidence: 0,
  sequence_mark: '',
  payment_proof_pages: [],
  payment_proof_types: [],
  needs_review: false,
  review_message: '',
};

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!(file instanceof Blob)) {
      reject(new Error('الملف المحدد غير صالح. يرجى اختيار الفاتورة أو تصويرها مرة أخرى.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('تعذر قراءة الملف. يرجى المحاولة مرة أخرى.'));
    reader.readAsDataURL(file);
  });
}

const copy = {
  ar: {
    approveConfirm: 'هل تريدين اعتماد هذه الفاتورة؟',
    approvedSuccess: 'تم اعتماد الفاتورة بنجاح.',
    returnTitle: 'إرجاع الفاتورة للحضانة',
    returnInstruction: 'اكتبي سببًا واضحًا حتى تتمكن الحضانة من تصحيح الفاتورة.',
    returnPlaceholder: 'مثال: أرفقي إثبات خصم واضح بشكل منفصل، أو صححي المبلغ الإجمالي...',
    cancel: 'إلغاء',
    confirmReturn: 'تأكيد الإرجاع',
    returnReasonRequired: 'اكتبي سبب الإرجاع.',
    returnedSuccess: 'تم إرجاع الفاتورة للحضانة.',
    currentReturnReason: 'سبب الإرجاع الحالي',
    title: 'إدارة الفواتير',
    subtitle: 'رفع الفواتير، مراجعتها، اعتمادها، وإرجاعها للحضانة عند الحاجة.',
    upload: 'رفع فاتورة جديدة',
    export: 'تصدير Excel',
    downloadInvoices: 'تنزيل الفواتير',
    noAttachmentsToDownload: 'لا توجد مرفقات فعلية ضمن النتائج الحالية لتنزيلها.',
    originalFullScreen: 'عرض بالحجم الكامل',
    downloadFile: 'تنزيل الملف',
    all: 'الكل',
    search: 'بحث برقم الفاتورة أو المورد أو الحضانة...',
    nursery: 'كل الحضانات',
    advance: 'كل السلف',
    status: 'كل الحالات',
    approved: 'معتمدة',
    review: 'قيد المراجعة',
    returned: 'معادة للحضانة',
    late: 'متأخرة',
    total: 'إجمالي الفواتير',
    pending: 'بانتظار المراجعة',
    approvedCount: 'فواتير معتمدة',
    returnedCount: 'معادة للتعديل',
    amount: 'إجمالي المصروف',
    invoiceNo: 'رقم الفاتورة',
    supplier: 'المورد',
    invoiceDate: 'التاريخ',
    nurseryName: 'الحضانة',
    advanceName: 'السلفة',
    totalAmount: 'الإجمالي',
    payment: 'الدفع',
    actions: 'الإجراءات',
    card: 'بطاقة',
    cash: 'نقد',
    view: 'تفاصيل',
    viewInvoice: 'عرض الفاتورة',
    approve: 'اعتماد',
    return: 'إرجاع',
    details: 'تفاصيل الفاتورة',
    vat: 'الضريبة',
    beforeVat: 'قبل الضريبة',
    trn: 'الرقم الضريبي',
    pages: 'عدد الصفحات',
    close: 'إغلاق',
    uploadTitle: 'رفع فواتير جديدة',
    batchHint: 'يمكنك اختيار عدة فواتير دفعة واحدة، ثم مراجعتها وحفظها بالترتيب.',
    selectedInvoices: 'الفواتير المختارة',
    detectedInvoices: 'جدول مراجعة الملف الكامل',
    detectedPages: 'صفحة الفاتورة',
    linkedReceiptPages: 'صفحات إثبات الخصم',
    pageTypeInvoice: 'فاتورة',
    pageTypeReceipt: 'إيصال بطاقة',
    pageTypeBankMessage: 'رسالة خصم بنكية',
    pageTypeBankApp: 'إثبات من تطبيق البنك',
    pageTypeOrderSummary: 'ملخص طلب',
    pageTypeOther: 'صفحة أخرى',
    sequence: 'المتسلسل',
    proof: 'إثبات الخصم',
    reviewStatus: 'حالة المراجعة',
    ready: 'جاهزة',
    select: 'مراجعة',
    missingProof: 'غير مرفق',
    invoiceOf: 'فاتورة',
    nextInvoice: 'الانتقال للفاتورة التالية',
    chooseNursery: 'اختاري الحضانة',
    chooseAdvance: 'اختاري السلفة',
    drag: 'اسحبي ملف PDF أو صورة الفاتورة هنا',
    browse: 'اختيار ملف',
    uploadFromDevice: 'رفع ملف',
    uploadFromDeviceHint: 'PDF أو صورة من الجهاز',
    takeInvoicePhoto: 'تصوير الفاتورة',
    takeInvoicePhotoHint: 'فتح الكاميرا والتقاط الفاتورة مباشرة',
    takeAnotherPage: 'تصوير صفحة أخرى',
    cameraAutoRead: 'فاتورة من أكثر من صفحة؟ صوّري كل الصفحات ثم اقرئيها مرة وحدة.',
    photographReceipt: 'تصوير إثبات الخصم',
    uploadReceipt: 'رفع إثبات الخصم',
    save: 'رفع وحفظ الفاتورة',
    noResults: 'لا توجد فواتير مطابقة للفلاتر الحالية.',
    reason: 'سبب الإرجاع',
    bankReceipt: 'إثبات الخصم مرفق',
    preview: 'معاينة المستند',
    viewOriginal: 'عرض الفاتورة الأصلية',
    originalInvoice: 'الفاتورة الأصلية',
    noOriginalAttachment: 'لا يوجد مرفق أصلي لهذه الفاتورة التجريبية.',
    openOriginal: 'فتح الفاتورة بالحجم الكامل',
    attachmentPreview: 'المرفق المختار',
    noAttachment: 'لم يتم اختيار مرفق بعد',
    removeAttachment: 'حذف المرفق',
    openFull: 'فتح بالحجم الكامل',
    fileName: 'اسم الملف',
    fileSize: 'حجم الملف',
    fileType: 'نوع الملف',
    analyze: 'قراءة الفاتورة بالذكاء الاصطناعي',
    analyzing: 'جاري قراءة الفاتورة...',
    selectFile: 'اختاري ملفًا أولًا.',
    fileTooLarge: 'حجم الملف كبير. الحد الحالي 3 ميجابايت.',
    readFailed: 'تعذر قراءة الفاتورة. راجعي الإعدادات أو جربي ملفًا أوضح.',
    extracted: 'البيانات المقروءة — راجعيها قبل الحفظ',
    confidence: 'درجة الثقة',
    quality: 'جودة المستند',
    currency: 'العملة',
    receiptFound: 'تم اكتشاف إثبات الخصم',
    receiptMissing: 'لم يتم إرفاق إثبات الخصم',
    savePreview: 'حفظ الفاتورة تجريبيًا',
    unknown: 'غير محدد',
    clear: 'واضح',
    needs_review: 'تحتاج مراجعة',
    rejected: 'مرفوض',
    uploadRejected: 'تم رفض المرفق',
    reviewNeeded: 'الفاتورة واضحة، لكن بعض البيانات تحتاج مراجعة أو إدخالًا يدويًا.',
    blockedSave: 'لا يمكن حفظ الفاتورة قبل استكمال الحقول المطلوبة أو إرفاق أحد إثباتات الخصم المقبولة عند الدفع بالبطاقة.',
    manualInvoice: 'فاتورة يدوية / غير ضريبية',
    manualInvoiceHint: 'فعّلي هذا الخيار للفواتير اليدوية التي لا تحتوي رقمًا ضريبيًا. يجب إدخال البيانات الأساسية يدويًا.',
    receiptAttachment: 'إرفاق إثبات الخصم',
    receiptHint: 'يُقبل أحد الخيارات التالية: إيصال الخصم، رسالة الخصم من البنك، أو لقطة شاشة لعملية الخصم من تطبيق البنك. يجب أن يكون الإثبات واضحًا ومنفصلًا عن الفاتورة.',
    chooseReceipt: 'اختيار إيصال',
    removeReceipt: 'حذف الإيصال',
    receiptAttached: 'تم إرفاق إثبات الخصم',
  },
  en: {
    title: 'Invoice Management',
    subtitle: 'Upload, review, approve, and return nursery invoices when required.',
    upload: 'Upload New Invoice',
    export: 'Export Excel',
    downloadInvoices: 'Download Invoices',
    noAttachmentsToDownload: 'There are no actual attachments in the current results to download.',
    originalFullScreen: 'Full Screen View',
    downloadFile: 'Download File',
    all: 'All',
    search: 'Search invoice number, supplier, or nursery...',
    nursery: 'All Nurseries',
    advance: 'All Advances',
    status: 'All Statuses',
    approved: 'Approved',
    review: 'Under Review',
    returned: 'Returned to Nursery',
    late: 'Late',
    total: 'Total Invoices',
    pending: 'Awaiting Review',
    approvedCount: 'Approved Invoices',
    returnedCount: 'Returned for Editing',
    amount: 'Total Spent',
    invoiceNo: 'Invoice No.',
    supplier: 'Supplier',
    invoiceDate: 'Date',
    nurseryName: 'Nursery',
    advanceName: 'Advance',
    totalAmount: 'Total',
    payment: 'Payment',
    actions: 'Actions',
    card: 'Card',
    cash: 'Cash',
    view: 'Details',
    viewInvoice: 'View Invoice',
    approve: 'Approve',
    return: 'Return',
    details: 'Invoice Details',
    vat: 'VAT',
    beforeVat: 'Before VAT',
    trn: 'TRN',
    pages: 'Pages',
    close: 'Close',
    uploadTitle: 'Upload New Invoices',
    batchHint: 'Select multiple invoices at once, then review and save them in order.',
    selectedInvoices: 'Selected Invoices',
    detectedInvoices: 'Full File Review Table',
    detectedPages: 'Invoice Page',
    linkedReceiptPages: 'Payment Proof Pages',
    pageTypeInvoice: 'Invoice',
    pageTypeReceipt: 'Card Receipt',
    pageTypeBankMessage: 'Bank Debit Message',
    pageTypeBankApp: 'Banking App Proof',
    pageTypeOrderSummary: 'Order Summary',
    pageTypeOther: 'Other Page',
    sequence: 'Sequence',
    proof: 'Payment Proof',
    reviewStatus: 'Review Status',
    ready: 'Ready',
    select: 'Review',
    missingProof: 'Missing',
    invoiceOf: 'Invoice',
    nextInvoice: 'Move to Next Invoice',
    chooseNursery: 'Choose Nursery',
    chooseAdvance: 'Choose Advance',
    drag: 'Drag a PDF or invoice image here',
    browse: 'Choose File',
    uploadFromDevice: 'Upload File',
    uploadFromDeviceHint: 'PDF or image from your device',
    takeInvoicePhoto: 'Take Invoice Photo',
    takeInvoicePhotoHint: 'Open the camera and capture the invoice directly',
    takeAnotherPage: 'Take Another Page',
    cameraAutoRead: 'Multi-page invoice? Photograph every page, then read it once.',
    photographReceipt: 'Photograph Payment Proof',
    uploadReceipt: 'Upload Payment Proof',
    save: 'Upload and Save Invoice',
    noResults: 'No invoices match the current filters.',
    reason: 'Return Reason',
    bankReceipt: 'Payment proof attached',
    preview: 'Document Preview',
    viewOriginal: 'View Original Invoice',
    originalInvoice: 'Original Invoice',
    noOriginalAttachment: 'No original attachment is available for this sample invoice.',
    openOriginal: 'Open Full-Size Invoice',
    attachmentPreview: 'Selected Attachment',
    noAttachment: 'No attachment selected yet',
    removeAttachment: 'Remove Attachment',
    openFull: 'Open Full Size',
    fileName: 'File Name',
    fileSize: 'File Size',
    fileType: 'File Type',
    analyze: 'Read Invoice with AI',
    analyzing: 'Reading invoice...',
    selectFile: 'Choose a file first.',
    fileTooLarge: 'File is too large. Current limit is 3 MB.',
    readFailed: 'Invoice reading failed. Check setup or try a clearer file.',
    extracted: 'Extracted Data — Review Before Saving',
    confidence: 'Confidence',
    quality: 'Document Quality',
    currency: 'Currency',
    receiptFound: 'Payment proof detected',
    receiptMissing: 'Payment proof not attached',
    savePreview: 'Save Invoice in Preview',
    unknown: 'Unknown',
    clear: 'Clear',
    needs_review: 'Needs Review',
    rejected: 'Rejected',
    uploadRejected: 'Attachment Rejected',
    blockedSave: 'This invoice cannot be saved. Complete the required fields and attach one accepted payment proof when payment is by card.',
    manualInvoice: 'Handwritten / Non-tax Invoice',
    manualInvoiceHint: 'Enable for handwritten invoices without a TRN. Enter the core details manually.',
    receiptAttachment: 'Attach Payment Proof',
    receiptHint: 'Accepted: debit/card receipt, bank debit SMS/message, or a screenshot of the debit transaction from the banking app. The proof must be clear and separate from the invoice.',
    chooseReceipt: 'Choose Receipt',
    removeReceipt: 'Remove Receipt',
    receiptAttached: 'Payment proof attached',
    approveConfirm: 'Approve this invoice?',
    approvedSuccess: 'Invoice approved successfully.',
    returnTitle: 'Return Invoice to Nursery',
    returnInstruction: 'Enter a clear reason so the nursery can correct the invoice.',
    returnPlaceholder: 'Example: Attach a valid payment proof separately or correct the total amount...',
    cancel: 'Cancel',
    confirmReturn: 'Confirm Return',
    returnReasonRequired: 'Enter a return reason.',
    returnedSuccess: 'Invoice returned to the nursery.',
    currentReturnReason: 'Return Reason',
  },
};

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// «الشهر / الفعالية» — only asked for invoices on an open-amount advance.
// Typing the return reason only re-renders this small form, not the whole invoices screen
// (the screen holds hundreds of invoices, so every keystroke used to redraw all of it).
function ReturnReasonForm({ t, initial, onCancel, onConfirm }) {
  const [text, setText] = useState(initial || '');
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (busy) return;
    setBusy(true);
    try { await onConfirm(text); } finally { setBusy(false); }
  }
  return <>
    <p>{t.returnInstruction}</p>
    <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder={t.returnPlaceholder} rows={6} autoFocus />
    <div className="return-modal-actions">
      <button className="secondary-action" type="button" disabled={busy} onClick={onCancel}>{t.cancel}</button>
      <button className="return-button" type="button" disabled={busy} onClick={submit}>↩ {t.confirmReturn}</button>
    </div>
  </>;
}

// Pages to show for a saved invoice from a multi-invoice PDF: its invoice pages, its payment-proof pages,
// and continuation pages the reader classified as belonging to the same invoice.
function viewPagesFor(ocr, linkedReceiptPages, pageClassification) {
  const invoicePages = (Array.isArray(ocr?.invoice_pages) && ocr.invoice_pages.length ? ocr.invoice_pages : [ocr?.invoice_page || 1]).map(Number);
  const proof = [...(ocr?.payment_proof_pages || []), ...(ocr?.receipt_pages || []), ...(linkedReceiptPages || [])].map(Number);
  const set = new Set([...invoicePages, ...proof]);
  const seq = String(ocr?.sequence_mark || '').trim();
  for (const page of pageClassification || []) {
    const n = Number(page?.page_number);
    if (!Number.isInteger(n) || n < 1) continue;
    if (page?.linked_invoice_page != null && set.has(Number(page.linked_invoice_page))) set.add(n);
    if (seq && String(page?.sequence_mark || '').trim() === seq) set.add(n);
  }
  return [...set].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
}

// Invoice numbers repeat across nurseries/suppliers (e.g. «5»), so always match by the database id.
function sameInvoice(a, b) {
  if (!a || !b) return false;
  if (a.dbId || b.dbId) return a.dbId === b.dbId;
  return a.id === b.id && a.nurseryId === b.nurseryId;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// A date the calendar input can show (YYYY-MM-DD) or '' when the OCR text is not a real date.
function isoDateOrEmpty(value) {
  const iso = normalizeInvoiceDate(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, day] = iso.split('-').map(Number);
  const d = new Date(y, m - 1, day);
  return y >= 2000 && y <= 2100 && d.getFullYear() === y && d.getMonth() === m - 1 && d.getDate() === day ? iso : '';
}

// Warn when the read date looks wrong — common with handwritten invoices.
function invoiceDateWarning(value, ar) {
  const iso = isoDateOrEmpty(value);
  if (!iso) return ar ? 'لم يُقرأ التاريخ — اختاريه من التقويم' : 'Date not read — pick it from the calendar';
  if (iso > todayIso()) return ar ? 'التاريخ في المستقبل — تأكدي منه' : 'Date is in the future — please check';
  const yearAgo = new Date(); yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  if (new Date(`${iso}T00:00:00`) < yearAgo) return ar ? 'التاريخ أقدم من سنة — تأكدي منه' : 'Date is over a year old — please check';
  return '';
}

function invoiceNoteOf(item, ar) {
  return [item?.invoiceMonth ? formatMonth(item.invoiceMonth, ar) : '', item?.activityName || ''].filter(Boolean).join(' · ');
}

function formatMonth(value, ar) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return value || '';
  const name = (ar ? AR_MONTHS : EN_MONTHS)[Number(m[2]) - 1] || m[2];
  return `${name} ${m[1]}`;
}

function StatusBadge({ status, t }) {
  return <span className={`invoice-status ${status}`}>{t[status]}</span>;
}

export default function Invoices({ lang, profile, databaseMode }) {
  const invoiceFileInputRef = useRef(null);
  const invoiceCameraInputRef = useRef(null);
  const receiptFileInputRef = useRef(null);
  const receiptCameraInputRef = useRef(null);
  const ar = lang === 'ar';
  const isNursery = profile?.role === 'nursery';
  const accountNursery = profile?.nursery || '';
  const t = copy[lang] || copy.ar;
  const [search, setSearch] = useState('');
  const [nursery, setNursery] = useState('all');
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState(null);
  const [dateEdit, setDateEdit] = useState(null);
  const selectedHistory = useMemo(() => (selected ? loadAuditLog().filter((x) => x.entityId === selected.id || (selected.dbId && x.entityId === selected.dbId)) : []), [selected]);
  const [savingDate, setSavingDate] = useState(false);
  const [supplierEdit, setSupplierEdit] = useState(null);
  const [numberEdit, setNumberEdit] = useState(null);
  const [totalEdit, setTotalEdit] = useState(null);
  const [savingTotal, setSavingTotal] = useState(false);
  const [savingNumber, setSavingNumber] = useState(false);
  const [savingSupplier, setSavingSupplier] = useState(false);
  useEffect(() => { setDateEdit(null); setSupplierEdit(null); setNumberEdit(null); setTotalEdit(null); }, [selected?.dbId]);
  const [showUpload, setShowUpload] = useState(false);
  const [rows, setRows] = useState(initialData);
  const [selectedFiles, setSelectedFiles] = useState([]);
  // Pages of ONE invoice being collected (photos / images) before reading. null = not collecting.
  const [pageDraft, setPageDraft] = useState(null);
  const [combiningPages, setCombiningPages] = useState(false);
  const pageAddCameraRef = useRef(null);
  const pageAddGalleryRef = useRef(null);
  const pageDraftUrls = useMemo(() => (pageDraft || []).map((file) => URL.createObjectURL(file)), [pageDraft]);
  useEffect(() => () => pageDraftUrls.forEach((url) => URL.revokeObjectURL(url)), [pageDraftUrls]);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const selectedFile = selectedFiles[activeFileIndex] || null;
  const [selectedFileUrl, setSelectedFileUrl] = useState('');
  const [reading, setReading] = useState(false);
  const [ocrError, setOcrError] = useState('');
  const [duplicateTarget, setDuplicateTarget] = useState(null);
  const [savingInvoice, setSavingInvoice] = useState(false);
  const [nurseryBalance, setNurseryBalance] = useState(null);
  // The nursery sees its remaining advance balance while uploading (V18 rule: uploaded invoices are deducted).
  useEffect(() => {
    if (!showUpload || !databaseMode || !isNursery || !profile?.nursery_id) return;
    let alive = true;
    getNurseryOpenBalance(profile.nursery_id).then((b) => { if (alive) setNurseryBalance(b); }).catch(() => {});
    return () => { alive = false; };
  }, [showUpload, databaseMode, isNursery, profile?.nursery_id, rows.length]);
  const saveInFlight = useRef(false);
  useEffect(() => { if (!ocrError) setDuplicateTarget(null); }, [ocrError]);
  const [ocr, setOcr] = useState(null);
  const [detectedInvoices, setDetectedInvoices] = useState([]);
  // How many invoices the reader found in the whole uploaded file (kept while saving them one by one).
  const sourceInvoiceCountRef = useRef(0);
  const [activeDetectedIndex, setActiveDetectedIndex] = useState(0);
  const [pageClassification, setPageClassification] = useState([]);
  const [uploadNursery, setUploadNursery] = useState('');
  const [uploadAdvance, setUploadAdvance] = useState('');
  // Which month / which activity the invoice is for (month kept between uploads; activity cleared).
  const [uploadActivity, setUploadActivity] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [manualInvoice, setManualInvoice] = useState(false);
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptFileUrl, setReceiptFileUrl] = useState('');
  const [fullScreenAttachment, setFullScreenAttachment] = useState(null);
  // Invoice being reviewed inside the full-size viewer (review without closing the image).
  const [viewerInvoice, setViewerInvoice] = useState(null);
  const [viewerZoom, setViewerZoom] = useState(1);
  // Drag the zoomed invoice with the mouse (wheel / touch scrolling also work).
  const panRef = useRef(null);
  // Width of the image when it fits the screen (100%); zoom multiplies this real size.
  const fitWidthRef = useRef(0);
  const viewerImgRef = useRef(null);
  function startImagePan(event) {
    if (viewerZoom <= 1 || event.pointerType === 'touch') return;
    const box = event.currentTarget;
    panRef.current = { x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop };
    box.classList.add('panning');
  }
  function moveImagePan(event) {
    const pan = panRef.current;
    if (!pan) return;
    const box = event.currentTarget;
    box.scrollLeft = pan.left - (event.clientX - pan.x);
    box.scrollTop = pan.top - (event.clientY - pan.y);
  }
  function endImagePan(event) {
    panRef.current = null;
    event.currentTarget.classList.remove('panning');
  }
  const [viewerRotate, setViewerRotate] = useState(0);
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnReason, setReturnReason] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const deleteInFlight = useRef(false);
  const [deleteError, setDeleteError] = useState('');
  const [dbLoading, setDbLoading] = useState(databaseMode);
  const [advanceOptions, setAdvanceOptions] = useState([]);
  const uploadIsOpenAdvance = Boolean(advanceOptions.find((option) => option.id === uploadAdvance)?.advances?.is_open_amount);
  const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

  useEffect(() => {
    let active = true;
    async function loadDatabaseRows() {
      if (!databaseMode) {
        setDbLoading(false);
        return;
      }
      try {
        const dbRows = await listInvoicesDb();
        if (active) setRows(dbRows);
        const options = await listOpenAdvanceAllocations(profile?.nursery_id || null);
        if (active) setAdvanceOptions(options);
      } catch (error) {
        console.error('Invoice database load failed:', error);
        if (active) {
          setOcrError(ar ? 'تعذر تحميل بيانات الفواتير من Supabase. تأكدي من تشغيل ملف SQL.' : 'Could not load invoices from Supabase.');
        }
      } finally {
        if (active) setDbLoading(false);
      }
    }
    loadDatabaseRows();
    return () => { active = false; };
  }, [databaseMode, profile?.nursery_id]);

  useEffect(() => {
    if (!selectedFile) {
      setSelectedFileUrl('');
      return undefined;
    }
    const nextUrl = URL.createObjectURL(selectedFile);
    setSelectedFileUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [selectedFile]);

  useEffect(() => {
    if (!receiptFile) {
      setReceiptFileUrl('');
      return undefined;
    }
    const nextUrl = URL.createObjectURL(receiptFile);
    setReceiptFileUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [receiptFile]);

  const scopedRows = isNursery ? rows.filter((item) => databaseMode
    ? Boolean(profile?.nursery_id) && item.nurseryId === profile.nursery_id
    : item.nurseryAr === accountNursery || item.nurseryEn === accountNursery) : rows;
  const nurseries = [...new Set(scopedRows.map((item) => ar ? item.nurseryAr : item.nurseryEn))];

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return scopedRows.filter((item) => {
      const matchesText = !term || [
        item.id,
        item.supplierAr,
        item.supplierEn,
        item.nurseryAr,
        item.nurseryEn,
        item.activityName || '',
      ].some((value) => String(value || '').toLowerCase().includes(term));
      const currentNursery = ar ? item.nurseryAr : item.nurseryEn;
      const matchesNursery = nursery === 'all' || currentNursery === nursery;
      const matchesStatus = status === 'all' || item.status === status;
      // Filter by the advance (the advances created by the administration), not by the free text nurseries type.
      const matchesMonth = monthFilter === 'all' || (monthFilter === '__none' ? !item.advanceAr : item.advanceAr === monthFilter);
      return matchesText && matchesNursery && matchesStatus && matchesMonth;
    });
  }, [search, nursery, status, monthFilter, ar, scopedRows]);

  // Pages: the list used to render every invoice at once (very long scroll).
  const [invoicePage, setInvoicePage] = useState(1);
  const [pageSize, setPageSize] = useState(() => { try { return Number(localStorage.getItem('saams-invoice-page-size')) || 20; } catch { return 20; } });
  useEffect(() => { try { localStorage.setItem('saams-invoice-page-size', String(pageSize)); } catch { /* ignore */ } }, [pageSize]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(invoicePage, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const pageRows = filtered.slice(pageStart, pageStart + pageSize);
  useEffect(() => { setInvoicePage(1); }, [search, status, monthFilter, nursery]);
  const firstPageRender = useRef(true);
  useEffect(() => {
    if (firstPageRender.current) { firstPageRender.current = false; return; }
    document.querySelector('.invoice-table-card')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [currentPage, pageSize]);
  const stats = [
    { label: t.total, value: scopedRows.length, icon: '▤', tone: 'blue' },
    { label: t.pending, value: scopedRows.filter((x) => x.status === 'review').length, icon: '◷', tone: 'orange' },
    { label: t.approvedCount, value: scopedRows.filter((x) => x.status === 'approved').length, icon: '✓', tone: 'green' },
    { label: t.returnedCount, value: scopedRows.filter((x) => x.status === 'returned').length, icon: '↩', tone: 'violet' },
    { label: t.amount, value: `${scopedRows.reduce((sum, x) => sum + x.total, 0).toLocaleString(undefined, {minimumFractionDigits: 2})} AED`, icon: '◉', tone: 'teal' },
  ];

  function safeFileName(value) {
    return String(value || 'invoice')
      .replace(/[\\/:*?\"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function dataUrlParts(dataUrl) {
    const match = String(dataUrl || '').match(/^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/s);
    if (!match) return null;
    return {
      mimeType: match[1] || 'application/octet-stream',
      isBase64: Boolean(match[2]),
      payload: match[3] || '',
    };
  }

  function dataUrlToBlob(dataUrl) {
    const parts = dataUrlParts(dataUrl);
    if (!parts) return null;
    const binary = parts.isBase64 ? atob(parts.payload) : decodeURIComponent(parts.payload);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: parts.mimeType });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function showFullAttachment({ dataUrl, name, type, revokeOnClose = false, wholeFile = null, missingReason = '' }) {
    if (!dataUrl && type !== 'none') return;
    setFullScreenAttachment({ dataUrl, name: name || 'invoice', type: type || '', revokeOnClose, wholeFile, missingReason });
  }

  function closeFullAttachment() {
    setViewerInvoice(null);
    setViewerZoom(1);
    setViewerRotate(0);
    setFullScreenAttachment((current) => {
      if (current?.revokeOnClose && String(current?.dataUrl || '').startsWith('blob:')) {
        try { URL.revokeObjectURL(current.dataUrl); } catch {}
      }
      return null;
    });
  }

  function invoicePageNumbers(item) {
    const payload = item?.ocrPayload || {};
    // The file holds only this invoice (e.g. receipt page + invoice pages): show the WHOLE file.
    if (Number(payload.source_invoice_count) === 1) return [];
    if (Array.isArray(payload.view_pages) && payload.view_pages.length) {
      return [...new Set(payload.view_pages.map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
    }
    const raw = item?.ocrPayload?.invoice_pages || item?.ocrPayload?.invoicePages || item?.invoicePages || item?.invoice_pages || [item?.ocrPayload?.invoice_page || item?.invoicePage].filter(Boolean);
    // Older invoices: also show the payment-proof / receipt pages that belong to the invoice.
    const proof = [...(payload.payment_proof_pages || []), ...(payload.linked_receipt_pages || []), ...(payload.receipt_pages || []), ...(item?.receiptPages || [])];
    return [...new Set([...(Array.isArray(raw) ? raw : [raw]), ...proof].map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a,b)=>a-b);
  }

  async function showInvoicePagesOnly({ sourceUrl, name, type, pages = [] }) {
    const normalizedType = type || guessAttachmentType(name);
    if (normalizedType !== 'application/pdf' && !String(name || '').toLowerCase().endsWith('.pdf')) {
      showFullAttachment({ dataUrl: sourceUrl, name, type: normalizedType });
      return;
    }
    const pageNumbers = [...new Set((pages || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a,b)=>a-b);
    if (!pageNumbers.length) {
      showFullAttachment({ dataUrl: sourceUrl, name, type: 'application/pdf' });
      return;
    }
    try {
      const { PDFDocument } = await import('pdf-lib');
      const response = await fetch(sourceUrl);
      if (!response.ok) throw new Error(`PDF_FETCH_${response.status}`);
      const originalBytes = await response.arrayBuffer();
      const original = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
      const validIndexes = pageNumbers.map((n) => n - 1).filter((index) => index >= 0 && index < original.getPageCount());
      if (!validIndexes.length) throw new Error('INVOICE_PAGES_NOT_FOUND');
      const output = await PDFDocument.create();
      const copied = await output.copyPages(original, validIndexes);
      copied.forEach((page) => output.addPage(page));
      const bytes = await output.save();
      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const pageLabel = pageNumbers.join('-');
      const baseName = String(name || 'invoice.pdf').replace(/\.pdf$/i, '');
      showFullAttachment({ dataUrl: blobUrl, name: `${baseName}_invoice_pages_${pageLabel}.pdf`, type: 'application/pdf', revokeOnClose: true,
        wholeFile: original.getPageCount() > validIndexes.length ? { dataUrl: sourceUrl, name, pageCount: original.getPageCount(), shownPages: pageNumbers } : null });
    } catch (error) {
      console.error('Invoice page extraction failed:', error);
      showActionMessage(ar ? 'تعذر فصل صفحات الفاتورة وحدها؛ سيتم فتح الملف على صفحة الفاتورة.' : 'Could not isolate the invoice pages; opening the source at the invoice page.');
      const firstPage = pageNumbers[0] || 1;
      showFullAttachment({ dataUrl: `${sourceUrl}#page=${firstPage}`, name, type: 'application/pdf' });
    }
  }

  function exportInvoicesExcel() {
    // Approved template order first (الرقم … TRN), then the system columns; total row at the end.
    const headers = ar
      ? ['الرقم', 'رقم الفاتورة', 'التاريخ', 'المورد', 'المبلغ بدون الضريبة', 'الضريبة', 'الاجمالي', 'TRN', 'الحضانة', 'السلفة', 'الشهر / الفعالية', 'طريقة الدفع', 'الحالة', 'المرفق', 'إيصال البطاقة']
      : ['No.', 'Invoice No.', 'Date', 'Supplier', 'Amount before VAT', 'VAT', 'Total', 'TRN', 'Nursery', 'Advance', 'Month / Activity', 'Payment', 'Status', 'Attachment', 'Card Receipt'];
    const bodyRows = filtered.map((item, index) => [
      index + 1,
      item.id,
      item.date,
      ar ? item.supplierAr : item.supplierEn,
      (Number(item.total) - Number(item.vat)).toFixed(2),
      Number(item.vat).toFixed(2),
      Number(item.total).toFixed(2),
      item.trn || '',
      ar ? item.nurseryAr : item.nurseryEn,
      ar ? item.advanceAr : item.advanceEn,
      invoiceNoteOf(item, ar),
      t[item.payment] || item.payment,
      t[item.status] || item.status,
      item.attachmentName || '',
      item.receiptName || '',
    ]);
    const sumOf = (fn) => filtered.reduce((s, item) => s + fn(item), 0).toFixed(2);
    const totalRow = filtered.length ? [ar ? 'الإجمالي' : 'Total', '', '', '', sumOf((x) => Number(x.total) - Number(x.vat)), sumOf((x) => Number(x.vat)), sumOf((x) => Number(x.total)), '', '', '', '', '', '', '', ''] : null;
    const escapeCell = (value) => String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const html = `<!doctype html><html><head><meta charset="UTF-8"><style>
      table{border-collapse:collapse;font-family:Arial,sans-serif;direction:${ar ? 'rtl' : 'ltr'}}
      th,td{border:1px solid #9aa9b6;padding:8px;white-space:nowrap}th{background:#FFFF99;color:#C00000;font-weight:700}
      td.amount{mso-number-format:'0.00'}tr.total td{background:#FFFF99;font-weight:700}
    </style></head><body><table><thead><tr>${headers.map((h) => `<th>${escapeCell(h)}</th>`).join('')}</tr></thead>
      <tbody>${bodyRows.map((row) => `<tr>${row.map((cell, index) => `<td${index >= 4 && index <= 6 ? ' class="amount"' : ''}>${escapeCell(cell)}</td>`).join('')}</tr>`).join('')}
      ${totalRow ? `<tr class="total">${totalRow.map((cell, index) => `<td${index >= 4 && index <= 6 ? ' class="amount"' : ''}>${escapeCell(cell)}</td>`).join('')}</tr>` : ''}</tbody>
    </table></body></html>`;
    downloadBlob(new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8' }), `SAAMS_Invoices_${new Date().toISOString().slice(0, 10)}.xls`);
  }

  async function downloadInvoiceAttachments() {
    const attachmentRows = filtered.filter((item) => item.attachmentDataUrl || item.receiptDataUrl);
    if (!attachmentRows.length) {
      window.alert(t.noAttachmentsToDownload);
      return;
    }
    const zip = new JSZip();
    for (const item of attachmentRows) {
      const folder = zip.folder(safeFileName(item.id || 'invoice'));
      if (item.attachmentDataUrl) {
        const parts = dataUrlParts(item.attachmentDataUrl);
        if (parts) {
          const fallbackExt = parts.mimeType === 'application/pdf' ? '.pdf' : parts.mimeType.includes('png') ? '.png' : '.jpg';
          const invoiceName = safeFileName(item.attachmentName || `${item.id}${fallbackExt}`);
          folder.file(invoiceName, parts.payload, { base64: parts.isBase64 });
        }
      }
      if (item.receiptDataUrl) {
        const parts = dataUrlParts(item.receiptDataUrl);
        if (parts) {
          const fallbackExt = parts.mimeType === 'application/pdf' ? '.pdf' : parts.mimeType.includes('png') ? '.png' : '.jpg';
          const receiptName = safeFileName(item.receiptName || `${item.id}_card_receipt${fallbackExt}`);
          folder.file(`Card_Receipt_${receiptName}`, parts.payload, { base64: parts.isBase64 });
        }
      }
    }
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    downloadBlob(blob, `SAAMS_Invoice_Attachments_${new Date().toISOString().slice(0, 10)}.zip`);
  }

  function addSelectedFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const valid = incoming.filter((file) => file.size <= MAX_UPLOAD_BYTES);
    const rejectedCount = incoming.length - valid.length;
    setSelectedFiles((current) => {
      const existing = new Set(current.map((file) => `${file.name}-${file.size}-${file.lastModified}`));
      const unique = valid.filter((file) => !existing.has(`${file.name}-${file.size}-${file.lastModified}`));
      return [...current, ...unique];
    });
    if (rejectedCount) setOcrError(t.fileTooLarge);
    else setOcrError('');
    setOcr(null);
  }

  function selectQueuedFile(index) {
    setActiveFileIndex(index);
    setOcr(null);
    setOcrError('');
    setManualInvoice(false);
    setReceiptFile(null);
    setDetectedInvoices([]);
    setActiveDetectedIndex(0);
    setPageClassification([]);
  }

  function normalizeDetectedInvoice(item) {
    const rawTotal = Number(item?.total_amount);
    const rawVat = Number(item?.vat_amount);
    const rawSubtotal = Number(item?.amount_before_vat);
    const hasTotal = Number.isFinite(rawTotal) && rawTotal >= 0;
    const hasVat = Number.isFinite(rawVat) && rawVat >= 0;
    const hasSubtotal = Number.isFinite(rawSubtotal) && rawSubtotal >= 0;
    const calculatedSubtotal = hasTotal && hasVat ? Number((rawTotal - rawVat).toFixed(2)) : rawSubtotal;
    const amountsMismatch = hasTotal && hasVat && hasSubtotal && Math.abs((rawSubtotal + rawVat) - rawTotal) > 0.05;
    const amountFixedItem = {
      ...item,
      amount_before_vat: (!hasSubtotal || amountsMismatch) && Number.isFinite(calculatedSubtotal) ? calculatedSubtotal : item?.amount_before_vat,
      review_message: amountsMismatch && /amounts? missing|invoice amounts/i.test(String(item?.review_message || '')) ? '' : item?.review_message,
    };
    const proofPages = Array.isArray(amountFixedItem?.payment_proof_pages) && amountFixedItem.payment_proof_pages.length
      ? item.payment_proof_pages
      : (Array.isArray(amountFixedItem?.receipt_pages) ? amountFixedItem.receipt_pages : []);
    const proofTypes = Array.isArray(amountFixedItem?.payment_proof_types) ? amountFixedItem.payment_proof_types : [];
    const normalized = {
      ...emptyOcr,
      ...amountFixedItem,
      linked_receipt_pages: proofPages,
      payment_proof_pages: proofPages,
      payment_proof_types: proofTypes,
      invoice_page: Number(amountFixedItem?.invoice_page) || 1,
      invoice_pages: Array.isArray(amountFixedItem?.invoice_pages) && amountFixedItem.invoice_pages.length ? amountFixedItem.invoice_pages.map(Number).filter(Boolean) : [Number(amountFixedItem?.invoice_page) || 1],
      sequence_mark: String(amountFixedItem?.sequence_mark || ''),
      card_receipt_detected: Boolean(amountFixedItem?.card_receipt_detected || proofPages.length),
    };
    const validated = applyValidation(normalized, false, Boolean(proofPages.length));
    const ref = String(normalized.sequence_mark || normalized.invoice_number || normalized.invoice_page || '').trim();
    const missingProof = validated.payment_method === 'card' && !validated.card_receipt_detected;
    return {
      ...validated,
      needs_review: Boolean(amountFixedItem?.needs_review || validated.document_quality === 'needs_review' || !validated.can_save),
      review_message: missingProof
        ? `يرجى إرفاق إثبات الخصم للفاتورة متسلسل ${ref}`
        : String(amountFixedItem?.review_message || ''),
    };
  }

  function chooseDetectedInvoice(index) {
    const item = detectedInvoices[index];
    if (!item) return;
    setActiveDetectedIndex(index);
    setManualInvoice(false);
    setReceiptFile(null);
    setOcr(applyValidation(normalizeDetectedInvoice(item), false, Boolean(item?.receipt_pages?.length)));
    setOcrError('');
  }

  async function analyzeInvoice(fileOverride = null) {
    setOcrError('');
    const targetFile = fileOverride || selectedFile;
    if (!targetFile) {
      setOcrError(t.selectFile);
      return;
    }
    if (targetFile.size > MAX_UPLOAD_BYTES) {
      setOcrError(t.fileTooLarge);
      return;
    }

    setReading(true);
    try {
      async function callOcrApi(file, originalPageOffset = 0) {
        const fileData = await fileToDataUrl(file);
        const response = await fetch('/api/ocr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileData,
          }),
        });

        // Vercel can return a plain-text platform error (timeout/function crash).
        // Never feed that directly to JSON.parse; surface a useful Arabic error instead.
        const raw = await response.text();
        let payload = null;
        try { payload = raw ? JSON.parse(raw) : {}; } catch {
          const platformMessage = raw?.trim()?.slice(0, 220) || '';
          throw new Error(platformMessage || (ar ? 'تعذر قراءة جزء من الملف. يرجى المحاولة مرة أخرى.' : 'A PDF chunk could not be read. Please try again.'));
        }
        if (!response.ok) throw new Error(payload?.error || t.readFailed);

        const offsetPage = (value) => {
          const n = Number(value);
          return Number.isInteger(n) && n > 0 ? n + originalPageOffset : value;
        };
        const data = payload?.data || {};
        const page_classification = (Array.isArray(data.page_classification) ? data.page_classification : []).map((page) => ({
          ...page,
          page_number: offsetPage(page.page_number),
          linked_invoice_page: page.linked_invoice_page == null ? null : offsetPage(page.linked_invoice_page),
        }));
        const batch_invoices = (Array.isArray(data.batch_invoices) ? data.batch_invoices : []).map((item) => ({
          ...item,
          invoice_page: offsetPage(item.invoice_page),
          invoice_pages: (Array.isArray(item.invoice_pages) ? item.invoice_pages : [item.invoice_page]).map(offsetPage),
          receipt_pages: (Array.isArray(item.receipt_pages) ? item.receipt_pages : []).map(offsetPage),
          payment_proof_pages: (Array.isArray(item.payment_proof_pages) ? item.payment_proof_pages : []).map(offsetPage),
        }));
        return { ...payload, data: { ...data, page_classification, batch_invoices } };
      }

      let payload;
      const isLargePdf = targetFile.type === 'application/pdf' && targetFile.size > 0;
      if (isLargePdf) {
        const sourceBytes = await targetFile.arrayBuffer();
        const sourcePdf = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
        const totalPages = sourcePdf.getPageCount();
        const CLIENT_CHUNK_PAGES = 7;

        if (totalPages > CLIENT_CHUNK_PAGES) {
          const jobs = [];
          for (let start = 0; start < totalPages; start += CLIENT_CHUNK_PAGES) {
            const end = Math.min(start + CLIENT_CHUNK_PAGES, totalPages);
            const chunkPdf = await PDFDocument.create();
            const indexes = Array.from({ length: end - start }, (_, i) => start + i);
            const copied = await chunkPdf.copyPages(sourcePdf, indexes);
            copied.forEach((page) => chunkPdf.addPage(page));
            const bytes = await chunkPdf.save({ useObjectStreams: false });
            const chunkFile = new File([bytes], `${targetFile.name.replace(/\.pdf$/i, '')}_pages_${start + 1}-${end}.pdf`, { type: 'application/pdf' });
            jobs.push({ start, file: chunkFile });
          }

          // Each chunk is a separate Vercel request, avoiding one long-running 39-page function.
          // Run two at a time to avoid stressing the browser/function concurrency.
          const results = [];
          for (let i = 0; i < jobs.length; i += 2) {
            const batch = jobs.slice(i, i + 2);
            const settled = await Promise.allSettled(batch.map((job) => callOcrApi(job.file, job.start)));
            settled.forEach((result, idx) => {
              if (result.status === 'fulfilled') results.push(result.value);
              else throw new Error(`${ar ? 'تعذر قراءة الصفحات' : 'Failed to read pages'} ${batch[idx].start + 1}-${Math.min(batch[idx].start + CLIENT_CHUNK_PAGES, totalPages)}: ${result.reason?.message || t.readFailed}`);
            });
          }

          payload = {
            requestId: results.map((r) => r.requestId).filter(Boolean).join(','),
            data: {
              page_classification: results.flatMap((r) => r?.data?.page_classification || []),
              batch_invoices: results.flatMap((r) => r?.data?.batch_invoices || []),
            },
          };
        } else {
          payload = await callOcrApi(targetFile, 0);
        }
      } else {
        payload = await callOcrApi(targetFile, 0);
      }

      const found = Array.isArray(payload?.data?.batch_invoices)
        ? payload.data.batch_invoices.map(normalizeDetectedInvoice)
        : [];
      setPageClassification(Array.isArray(payload?.data?.page_classification) ? payload.data.page_classification : []);
      sourceInvoiceCountRef.current = found.length || 1;
      if (found.length) {
        setDetectedInvoices(found);
        setActiveDetectedIndex(0);
        setOcr(applyValidation(found[0], manualInvoice, Boolean(found[0]?.linked_receipt_pages?.length || receiptFile)));
      } else {
        setDetectedInvoices([]);
        setActiveDetectedIndex(0);
        setOcr(applyValidation({ ...emptyOcr, ...payload.data }, manualInvoice, Boolean(receiptFile)));
      }
      console.info('SAAMS OCR request completed:', payload.requestId || '');
    } catch (error) {
      setOcrError(error.message || t.readFailed);
    } finally {
      setReading(false);
    }
  }

  function addDraftPages(fileList) {
    const images = Array.from(fileList || []).filter((file) => /^image\//.test(file.type));
    if (!images.length) return;
    setOcrError('');
    setPageDraft((current) => [...(current || []), ...images]);
  }

  function moveDraftPage(index, delta) {
    setPageDraft((current) => {
      const next = [...(current || [])];
      const target = index + delta;
      if (target < 0 || target >= next.length) return next;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeDraftPage(index) {
    setPageDraft((current) => {
      const next = (current || []).filter((_, i) => i !== index);
      return next.length ? next : null;
    });
  }

  // Each image as its own invoice (old behaviour), when the selected images are different invoices.
  function draftAsSeparateInvoices() {
    const files = pageDraft || [];
    setPageDraft(null);
    addSelectedFiles(files);
  }

  async function finishDraftPages() {
    const files = pageDraft || [];
    if (!files.length || combiningPages) return;
    setCombiningPages(true);
    setOcrError('');
    try {
      let file = files[0];
      if (files.length > 1 || file.size > MAX_UPLOAD_BYTES) {
        file = await combineImagesToPdf(files, { maxBytes: MAX_UPLOAD_BYTES, name: ar ? `فاتورة-${files.length}-صفحات.pdf` : `invoice-${files.length}-pages.pdf` });
      }
      if (file.size > MAX_UPLOAD_BYTES) { setOcrError(t.fileTooLarge); return; }
      setPageDraft(null);
      await readNewInvoiceFile(file);
    } catch (error) {
      console.error(error);
      setOcrError(ar ? 'تعذر تجهيز صفحات الفاتورة. حاولي تصويرها مرة أخرى.' : 'Could not prepare the invoice pages. Please try again.');
    } finally {
      setCombiningPages(false);
    }
  }

  async function handleInvoiceCamera(file) {
    if (!file) return;
    // Collect pages first: a multi-page invoice is photographed page by page, then read once.
    addDraftPages([file]);
  }

  async function readNewInvoiceFile(file) {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setOcrError(t.fileTooLarge);
      return;
    }
    setSelectedFiles((current) => {
      const next = [...current, file];
      setActiveFileIndex(next.length - 1);
      return next;
    });
    setOcr(null);
    setOcrError('');
    setManualInvoice(false);
    setReceiptFile(null);
    setDetectedInvoices([]);
    setActiveDetectedIndex(0);
    setPageClassification([]);
    await analyzeInvoice(file);
  }

  function handleInvoiceFileInput(fileList) {
    const list = Array.from(fileList || []);
    // Several images picked together → most likely pages of one invoice: collect them as pages
    // (with a button to treat them as separate invoices instead). PDFs keep the normal flow.
    const images = list.filter((file) => /^image\//.test(file.type));
    if (images.length > 1 && images.length === list.length) { addDraftPages(images); return; }
    addSelectedFiles(list);
  }

  // «Another page» on a single photo that is already selected: turn it into a multi-page draft.
  function addPageToSelectedImage() {
    if (selectedFile && /^image\//.test(selectedFile.type) && !ocr) {
      const current = selectedFile;
      removeSelectedFile();
      setPageDraft([current]);
    } else if (!pageDraft) {
      setPageDraft([]);
    }
    setTimeout(() => pageAddCameraRef.current?.click(), 0);
  }

  function handleReceiptCamera(file) {
    if (!file) return;
    handleReceiptFile(file);
  }

  function applyValidation(next, isManual = manualInvoice, hasSeparateReceipt = Boolean(receiptFile)) {
    const required = [
      ['supplier_name', next.supplier_name],
      ['invoice_number', next.invoice_number],
      ['invoice_date', next.invoice_date],
      ['amount_before_vat', next.amount_before_vat],
      ['vat_amount', next.vat_amount],
      ['total_amount', next.total_amount],
      ...(!isManual ? [['trn', next.trn]] : []),
      ['payment_method', next.payment_method === 'unknown' ? '' : next.payment_method],
    ];
    const missing = required
      .filter(([, item]) => item === '' || item === null || item === undefined)
      .map(([name]) => name);
    const receiptAvailable = Boolean(next.card_receipt_detected || next.linked_receipt_pages?.length || hasSeparateReceipt);
    const cardReceiptMissing = next.payment_method === 'card' && !receiptAvailable;
    const visuallyRejected = next.document_quality === 'rejected';
    return {
      ...next,
      card_receipt_detected: receiptAvailable,
      missing_fields: missing,
      can_save: !visuallyRejected && !cardReceiptMissing && missing.length === 0,
      document_quality: visuallyRejected ? 'rejected' : (!cardReceiptMissing && missing.length === 0 ? 'clear' : 'needs_review'),
    };
  }

  function updateOcr(field, value) {
    setOcr((current) => current ? applyValidation({ ...current, [field]: value }) : current);
  }

  function toggleManualInvoice(checked) {
    setManualInvoice(checked);
    setOcr((current) => current ? applyValidation(current, checked, Boolean(receiptFile)) : current);
  }

  function handleReceiptFile(file) {
    if (!file) return;
    setReceiptFile(file);
    setOcr((current) => current ? applyValidation({ ...current, card_receipt_detected: true }, manualInvoice, true) : current);
  }

  function removeReceiptFile() {
    setReceiptFile(null);
    setOcr((current) => current ? applyValidation({ ...current, card_receipt_detected: false }, manualInvoice, false) : current);
  }

  function removeSelectedFile() {
    setSelectedFiles((current) => current.filter((_, index) => index !== activeFileIndex));
    setActiveFileIndex((current) => Math.max(0, current - (current >= selectedFiles.length - 1 ? 1 : 0)));
    setOcr(null);
    setOcrError('');
    setManualInvoice(false);
    setReceiptFile(null);
    setDetectedInvoices([]);
    setActiveDetectedIndex(0);
    setPageClassification([]);
  }

  function resetUpload() {
    setShowUpload(false);
    setSelectedFiles([]);
    setActiveFileIndex(0);
    setOcr(null);
    setOcrError('');
    setUploadNursery('');
    setUploadAdvance('');
    setUploadActivity('');
    setPageDraft(null);
    setManualInvoice(false);
    setReceiptFile(null);
    setDetectedInvoices([]);
    setActiveDetectedIndex(0);
    setPageClassification([]);
  }

  function guessAttachmentType(name = '') {
    const lower = String(name).toLowerCase();
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    return '';
  }

  async function openSavedInvoice(item) {
    if (!item) return;
    setViewerInvoice(item);
    setViewerZoom(1);
    setViewerRotate(0);
    const pages = invoicePageNumbers(item);
    if (item.attachmentDataUrl) {
      await showInvoicePagesOnly({
        sourceUrl: item.attachmentDataUrl,
        name: item.attachmentName || item.id,
        type: item.attachmentType || guessAttachmentType(item.attachmentName),
        pages,
      });
      return;
    }
    if (item.attachmentPath && databaseMode) {
      try {
        const { data, error } = await supabase.storage
          .from('saams-invoices')
          .createSignedUrl(item.attachmentPath, 60 * 10);
        if (error) throw error;
        if (!data?.signedUrl) throw new Error('SIGNED_URL_MISSING');
        const fileName = item.attachmentPath.split('/').pop() || item.id;
        await showInvoicePagesOnly({ sourceUrl: data.signedUrl, name: fileName, type: guessAttachmentType(fileName), pages });
        return;
      } catch (error) {
        console.error('Invoice attachment open failed:', error);
        showFullAttachment({ dataUrl: '', name: item.attachmentPath.split('/').pop() || item.id, type: 'none', missingReason: ar ? 'تعذر فتح ملف الفاتورة من التخزين (قد يكون محذوفًا أو الرابط منتهي). حدّثي الصفحة، وإذا تكرر اطلبي من الحضانة رفعه مرة ثانية.' : 'Could not open the invoice file from storage.' });
        return;
      }
    }
    // No invoice file saved: show the payment-proof image if there is one, otherwise the review panel with a note,
    // so the review screen looks the same for every invoice.
    if (item.receiptPath && databaseMode) {
      try {
        const { data, error } = await supabase.storage.from('saams-invoices').createSignedUrl(item.receiptPath, 60 * 10);
        if (error) throw error;
        if (data?.signedUrl) {
          const fileName = item.receiptPath.split('/').pop() || `${item.id}_receipt`;
          showFullAttachment({ dataUrl: data.signedUrl, name: `${ar ? 'إثبات الخصم' : 'Payment proof'} — ${fileName}`, type: guessAttachmentType(fileName) });
          return;
        }
      } catch (error) { console.error('Receipt open failed:', error); }
    }
    if (databaseMode || item.attachmentName) {
      showFullAttachment({ dataUrl: '', name: item.id, type: 'none', missingReason: ar ? 'لا يوجد ملف فاتورة محفوظ لهذه الفاتورة. تقدرين ترجعينها للحضانة وتطلبين رفع الصورة.' : 'No invoice file is saved for this invoice.' });
      return;
    }
    setSelected(item);
  }

  function openExistingDuplicate() {
    const target = duplicateTarget;
    if (!target) return;
    const match = rows.find((row) => (target.dbId && row.dbId === target.dbId))
      || rows.find((row) => isSameInvoice(
        { supplier: row.supplierAr || row.supplierEn, number: row.id, date: row.date, total: row.total },
        target,
      ));
    setShowUpload(false);
    if (match) setSelected(match);
    else setSearch(target.number || '');
  }

  async function savePreviewInvoice() {
    // One save at a time: a second tap while saving used to create the «duplicate» message.
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setSavingInvoice(true);
    try {
      await savePreviewInvoiceOnce();
    } finally {
      saveInFlight.current = false;
      setSavingInvoice(false);
    }
  }

  async function savePreviewInvoiceOnce() {
    if (!ocr) return;
    if (!ocr.can_save || ocr.document_quality === 'rejected') {
      setOcrError(t.blockedSave);
      return;
    }
    if (!isoDateOrEmpty(ocr.invoice_date)) {
      setOcrError(ar ? 'تأكدي من تاريخ الفاتورة واختاريه من التقويم قبل الحفظ.' : 'Check the invoice date and pick it from the calendar before saving.');
      document.querySelector('.invoice-date-field input')?.focus();
      return;
    }
    if (uploadIsOpenAdvance && !uploadActivity.trim()) {
      setOcrError(ar ? 'يرجى ذكر الشهر أو الفعالية للفاتورة قبل الحفظ.' : 'Please state the month or activity for this invoice before saving.');
      document.querySelector('.invoice-month-field input')?.focus();
      return;
    }
    const nurseryName = isNursery ? accountNursery : (uploadNursery || (ar ? 'غير محددة' : 'Not selected'));
    const attachmentDataUrl = selectedFile ? await fileToDataUrl(selectedFile) : '';
    const linkedReceiptPages = Array.isArray(ocr.linked_receipt_pages) ? ocr.linked_receipt_pages : [];
    const receiptDataUrl = receiptFile ? await fileToDataUrl(receiptFile) : (linkedReceiptPages.length ? attachmentDataUrl : '');
    const next = {
      id: ocr.invoice_number || `INV-${Date.now().toString().slice(-6)}`,
      nurseryAr: ar ? nurseryName : 'حضانة مختارة',
      nurseryEn: ar ? 'Selected Nursery' : nurseryName,
      advanceAr: uploadAdvance || 'فواتير مرفوعة',
      advanceEn: uploadAdvance || 'Uploaded Invoices',
      // Arabic name first when printed on the invoice; English kept for the English UI and duplicate checks.
      invoiceMonth: '',
      activityName: uploadIsOpenAdvance ? uploadActivity.trim() : '',
      supplierAr: ocr.supplier_name || ocr.supplier_name_en || 'مورد غير محدد',
      supplierEn: ocr.supplier_name_en || ocr.supplier_name || 'Unknown Supplier',
      date: isoDateOrEmpty(ocr.invoice_date),
      total: Number(ocr.total_amount) || 0,
      vat: Number(ocr.vat_amount) || 0,
      payment: ocr.payment_method === 'card' ? 'card' : 'cash',
      status: 'review',
      pages: Number(ocr.invoice_page) || 1,
      invoicePage: Number(ocr.invoice_page) || 1,
      invoicePages: Array.isArray(ocr.invoice_pages) && ocr.invoice_pages.length ? ocr.invoice_pages.map(Number).filter(Boolean) : [Number(ocr.invoice_page) || 1],
      receiptPages: linkedReceiptPages,
      ocrPayload: { ...ocr, source_invoice_count: sourceInvoiceCountRef.current || 1, view_pages: viewPagesFor(ocr, linkedReceiptPages, pageClassification) },
      trn: ocr.trn || '',
      attachmentDataUrl,
      attachmentName: selectedFile?.name || '',
      attachmentType: selectedFile?.type || '',
      receiptDataUrl,
      receiptName: receiptFile?.name || (linkedReceiptPages.length ? `${selectedFile?.name || 'batch.pdf'} - pages ${linkedReceiptPages.join(', ')}` : ''),
      receiptType: receiptFile?.type || (linkedReceiptPages.length ? selectedFile?.type || 'application/pdf' : ''),
    };
    if (databaseMode) {
      try {
        const nurseryRecord = profile?.nursery_id
          ? { id: profile.nursery_id, name_ar: profile.nursery, name_en: profile.nursery_en }
          : await findNurseryByName(nurseryName);
        if (!nurseryRecord?.id) throw new Error('NURSERY_NOT_FOUND');
        next.nurseryId = nurseryRecord.id;
        next.nurseryAr = nurseryRecord.name_ar || next.nurseryAr;
        next.nurseryEn = nurseryRecord.name_en || next.nurseryEn;
        const chosenAllocation = advanceOptions.find((option) =>
          option.id === uploadAdvance || option.advances?.name_ar === uploadAdvance || option.advances?.code === uploadAdvance
        );
        next.advanceAllocationId = chosenAllocation?.id || null;
        const saved = await createInvoiceDb(next, selectedFile, receiptFile);
        next.dbId = saved.dbId;
        next.attachmentPath = saved.attachmentPath;
        next.receiptPath = saved.receiptPath;
      } catch (error) {
        console.error('Invoice save failed:', error);
        const code = String(error?.code || error?.message || '');
        let messageAr = 'تعذر حفظ الفاتورة في النسخة التشغيلية الجديدة.';
        let messageEn = 'Could not save the invoice in the new production flow.';
        if (code.includes('NO_OPEN_ADVANCE')) {
          messageAr = 'لا توجد سلفة مفتوحة لهذه الحضانة. افتحي السلفة أولًا ثم أعيدي حفظ الفاتورة.';
          messageEn = 'There is no open advance for this nursery. Open an advance first, then save the invoice again.';
        } else if (code.includes('MULTIPLE_OPEN_ADVANCES')) {
          messageAr = 'يوجد أكثر من سلفة مفتوحة لهذه الحضانة. اختاري السلفة المطلوبة قبل حفظ الفاتورة.';
          messageEn = 'More than one advance is open for this nursery. Select the required advance before saving.';
        } else if (code.includes('NURSERY_SCOPE_MISSING') || code.includes('NURSERY_NOT_FOUND')) {
          messageAr = 'تعذر تحديد حضانة الحساب من قاعدة البيانات. سجلي خروجًا ثم دخولًا مرة أخرى، وإذا استمرت الرسالة راجعي ربط المستخدم بالحضانة.';
          messageEn = 'The nursery could not be resolved from the database. Sign out and back in; if it continues, review the user-to-nursery link.';
        } else if (code.includes('AUTH_SESSION_MISSING')) {
          messageAr = 'انتهت جلسة الدخول. سجلي خروجًا ثم دخولًا مرة أخرى قبل حفظ الفاتورة.';
          messageEn = 'Your session has expired. Sign out and back in before saving the invoice.';
        } else if (code.includes('DUPLICATE_INVOICE') || code.includes('23505')) {
          setDuplicateTarget({ dbId: error?.existingInvoiceId || null, number: ocr.invoice_number || '', supplier: ocr.supplier_name || '', date: ocr.invoice_date || '', total: Number(ocr.total_amount) || 0 });
          messageAr = `هذه الفاتورة موجودة مسبقًا: نفس المورد ونفس رقم الفاتورة (${ocr.invoice_number || ''}) ونفس التاريخ ونفس المبلغ. لن يتم حفظ نسخة مكررة.`;
          messageEn = `This invoice already exists: same supplier, invoice number (${ocr.invoice_number || ''}), date and amount. A duplicate copy was not saved.`;
        } else if (code.includes('row-level security') || code.includes('42501')) {
          messageAr = 'رفضت قاعدة البيانات الحفظ بسبب صلاحيات الحضانة. يرجى مراجعة سياسات RLS.';
          messageEn = 'The database rejected the save because of nursery access policies. Review RLS policies.';
        } else if (error?.message) {
          const technicalCode = error?.code ? ` [${error.code}]` : '';
          messageAr = `تعذر حفظ الفاتورة: ${error.message}${technicalCode}`;
          messageEn = `Could not save invoice: ${error.message}${technicalCode}`;
        }
        setOcrError(ar ? messageAr : messageEn);
        if (!code.includes('DUPLICATE_INVOICE') && !code.includes('23505')) setDuplicateTarget(null);
        return;
      }
    }
    // From here the invoice IS saved. Local extras must never stop the screen from moving on.
    // In database mode the file lives in Supabase Storage; don't keep multi-MB copies in memory.
    const { attachmentDataUrl: _a, receiptDataUrl: _r, ...lightRow } = next;
    setRows((current) => [databaseMode ? lightRow : next, ...current]);
    showActionMessage(ar ? `تم حفظ الفاتورة ${next.id} بنجاح` : `Invoice ${next.id} saved`);
    try {
    if (attachmentDataUrl) registerAttachment({entityType:'invoice',entityId:next.id,kind:'invoice',name:next.attachmentName||`${next.id}.pdf`,mime:next.attachmentType,dataUrl:attachmentDataUrl,nursery:next.nurseryAr,supplier:next.supplierAr});
    if (receiptDataUrl) registerAttachment({entityType:'invoice',entityId:next.id,kind:'receipt',name:next.receiptName||`${next.id}_receipt`,mime:next.receiptType,dataUrl:receiptDataUrl,nursery:next.nurseryAr,supplier:next.supplierAr});
    window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'invoices'}}));
    recordAudit({
      profile,
      screen: 'الفواتير',
      action: 'رفع فاتورة',
      actionType: 'create',
      entityType: 'invoice',
      entityId: next.id,
      nursery: next.nurseryAr || profile?.nursery || '',
      details: `${next.supplierAr || next.supplierEn || 'مورد'} — ${Number(next.total || 0).toFixed(2)} AED`,
      after: { status: next.status, total: next.total, supplier: next.supplierAr || next.supplierEn },
    });
    } catch (localError) {
      console.warn('Post-save local steps skipped', localError);
    }
    if (detectedInvoices.length > 1) {
      const remainingDetected = detectedInvoices.filter((_, index) => index !== activeDetectedIndex);
      setDetectedInvoices(remainingDetected);
      const nextIndex = Math.min(activeDetectedIndex, remainingDetected.length - 1);
      setActiveDetectedIndex(nextIndex);
      setManualInvoice(false);
      setReceiptFile(null);
      setOcr(applyValidation(remainingDetected[nextIndex], false, Boolean(remainingDetected[nextIndex]?.linked_receipt_pages?.length)));
      setOcrError('');
    } else if (selectedFiles.length > 1) {
      const remaining = selectedFiles.filter((_, index) => index !== activeFileIndex);
      setSelectedFiles(remaining);
      setActiveFileIndex(Math.min(activeFileIndex, Math.max(0, remaining.length - 1)));
      setDetectedInvoices([]);
      setActiveDetectedIndex(0);
      setPageClassification([]);
      setOcr(null);
      setOcrError('');
      setManualInvoice(false);
      setReceiptFile(null);
    } else {
      resetUpload();
    }
  }

  function showActionMessage(message) {
    setActionMessage(message);
    window.setTimeout(() => setActionMessage(''), 3200);
  }

  async function saveInvoiceTotal() {
    if (!selected || savingTotal) return;
    const value = Math.round(Number(String(totalEdit || '').replace(/,/g, '')) * 100) / 100;
    if (!Number.isFinite(value) || value <= 0) { showActionMessage(ar ? 'اكتبي المبلغ الإجمالي الصحيح.' : 'Enter a valid total amount.'); return; }
    const before = Number(selected.total || 0);
    if (value === before) { setTotalEdit(null); return; }
    setSavingTotal(true);
    try {
      const saved = await updateInvoiceTotalDb(selected.dbId, value, selected.vat);
      const vat = Math.max(0, Math.min(Number(selected.vat) || 0, saved));
      setRows((current) => current.map((item) => sameInvoice(item, selected) ? { ...item, total: saved, vat } : item));
      setSelected((current) => current ? { ...current, total: saved, vat } : current);
      setTotalEdit(null);
      try {
        recordAudit({ profile, screen: 'الفواتير', action: 'تعديل المبلغ الإجمالي', actionType: 'update', entityType: 'invoice', entityId: selected.dbId,
          nursery: selected.nurseryAr, details: `${selected.id}: ${before.toFixed(2)} → ${saved.toFixed(2)} AED`, before: { total: before }, after: { total: saved } });
      } catch { /* ignore */ }
      window.dispatchEvent(new Event('saams:invoice-status-changed'));
      window.dispatchEvent(new CustomEvent('saams:data-updated', { detail: { table: 'invoices' } }));
      showActionMessage(ar ? 'تم تعديل المبلغ الإجمالي.' : 'Total amount updated.');
    } catch (error) {
      const raw = [error?.code, error?.message].filter(Boolean).join(' — ');
      showActionMessage(error?.code === '23505'
        ? (ar ? 'يوجد فاتورة بنفس المورد والرقم والتاريخ والمبلغ — لم يتم تعديل المبلغ.' : 'Another invoice has the same supplier, number, date and amount — not changed.')
        : /INVOICE_DATE_LOCKED|INVOICE_SCOPE/.test(raw)
          ? (ar ? 'لا يمكن التعديل: الفاتورة معتمدة. التعديل للإدارة فقط.' : 'Cannot edit an approved invoice.')
          : `${ar ? 'تعذر تعديل المبلغ' : 'Could not update the amount'}${raw ? `: ${raw}` : '.'}`);
    } finally {
      setSavingTotal(false);
    }
  }

  async function saveInvoiceNumber() {
    if (!selected || savingNumber) return;
    const value = String(numberEdit || '').replace(/\s+/g, ' ').trim();
    if (!value) { showActionMessage(ar ? 'اكتبي رقم الفاتورة.' : 'Enter the invoice number.'); return; }
    setSavingNumber(true);
    try {
      const saved = (await updateInvoiceNumberDb(selected.dbId, value)) || value;
      const before = selected.id;
      setRows((current) => current.map((item) => sameInvoice(item, selected) ? { ...item, id: saved } : item));
      setSelected((current) => current ? { ...current, id: saved } : current);
      setNumberEdit(null);
      try {
        recordAudit({ profile, screen: 'الفواتير', action: 'تعديل رقم الفاتورة', actionType: 'update', entityType: 'invoice', entityId: selected.dbId,
          nursery: selected.nurseryAr, details: `${before || '—'} → ${saved}`, before: { invoiceNumber: before }, after: { invoiceNumber: saved } });
      } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent('saams:data-updated', { detail: { table: 'invoices' } }));
      showActionMessage(ar ? 'تم تعديل رقم الفاتورة.' : 'Invoice number updated.');
    } catch (error) {
      const raw = [error?.code, error?.message].filter(Boolean).join(' — ');
      showActionMessage(error?.code === '23505'
        ? (ar ? 'يوجد فاتورة بنفس المورد والرقم والتاريخ والمبلغ — لم يتم تعديل الرقم.' : 'Another invoice has the same supplier, number, date and amount — not changed.')
        : /INVOICE_DATE_LOCKED|INVOICE_SCOPE/.test(raw)
          ? (ar ? 'لا يمكن التعديل: الفاتورة معتمدة. التعديل للإدارة فقط.' : 'Cannot edit an approved invoice.')
          : `${ar ? 'تعذر تعديل رقم الفاتورة' : 'Could not update the invoice number'}${raw ? `: ${raw}` : '.'}`);
    } finally {
      setSavingNumber(false);
    }
  }

  async function saveInvoiceSupplier() {
    if (!selected || savingSupplier) return;
    const value = String(supplierEdit || '').replace(/\s+/g, ' ').trim();
    if (!value) { showActionMessage(ar ? 'اكتبي اسم المورد.' : 'Enter the supplier name.'); return; }
    setSavingSupplier(true);
    try {
      const saved = (await updateInvoiceSupplierDb(selected.dbId, value)) || value;
      const before = selected.supplierAr || selected.supplierEn;
      setRows((current) => current.map((item) => item.dbId === selected.dbId ? { ...item, supplierAr: saved, supplierEn: saved } : item));
      setSelected((current) => current ? { ...current, supplierAr: saved, supplierEn: saved } : current);
      setSupplierEdit(null);
      try {
        recordAudit({ profile, screen: 'الفواتير', action: 'تعديل اسم المورد', actionType: 'update', entityType: 'invoice', entityId: selected.dbId,
          nursery: selected.nurseryAr, details: `${selected.id}: ${before || '—'} → ${saved}`, before: { supplier: before }, after: { supplier: saved } });
      } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent('saams:data-updated', { detail: { table: 'invoices' } }));
      showActionMessage(ar ? 'تم تعديل اسم المورد.' : 'Supplier name updated.');
    } catch (error) {
      const raw = [error?.code, error?.message].filter(Boolean).join(' — ');
      showActionMessage(error?.code === '23505'
        ? (ar ? 'يوجد فاتورة بنفس المورد والرقم والتاريخ والمبلغ — لم يتم تعديل اسم المورد.' : 'Another invoice has the same supplier, number, date and amount — not changed.')
        : /INVOICE_DATE_LOCKED|INVOICE_SCOPE/.test(raw)
          ? (ar ? 'لا يمكن التعديل: الفاتورة معتمدة. التعديل للإدارة فقط.' : 'Cannot edit an approved invoice.')
          : `${ar ? 'تعذر تعديل اسم المورد' : 'Could not update the supplier'}${raw ? `: ${raw}` : '.'}`);
    } finally {
      setSavingSupplier(false);
    }
  }

  async function saveInvoiceDate() {
    if (!selected || savingDate) return;
    const value = isoDateOrEmpty(dateEdit);
    if (!value) { showActionMessage(ar ? 'اختاري التاريخ من التقويم.' : 'Pick a date from the calendar.'); return; }
    if (value > todayIso()) { showActionMessage(ar ? 'لا يمكن أن يكون تاريخ الفاتورة في المستقبل.' : 'The invoice date cannot be in the future.'); return; }
    setSavingDate(true);
    try {
      const saved = await updateInvoiceDateDb(selected.dbId, value);
      const before = selected.date;
      setRows((current) => current.map((item) => item.dbId === selected.dbId ? { ...item, date: saved || value } : item));
      setSelected((current) => current ? { ...current, date: saved || value } : current);
      setDateEdit(null);
      try {
        recordAudit({ profile, screen: 'الفواتير', action: 'تعديل تاريخ فاتورة', actionType: 'update', entityType: 'invoice', entityId: selected.dbId,
          nursery: selected.nurseryAr, details: `${selected.id}: ${before || '—'} → ${saved || value}`, before: { date: before }, after: { date: saved || value } });
      } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent('saams:data-updated', { detail: { table: 'invoices' } }));
      showActionMessage(ar ? 'تم تعديل تاريخ الفاتورة.' : 'Invoice date updated.');
    } catch (error) {
      const raw = [error?.code, error?.message].filter(Boolean).join(' — ');
      showActionMessage(error?.code === '23505'
        ? (ar ? 'يوجد فاتورة بنفس المورد والرقم والتاريخ والمبلغ — لم يتم تعديل التاريخ.' : 'Another invoice has the same supplier, number, date and amount — date not changed.')
        : /INVOICE_DATE_LOCKED/.test(raw)
          ? (ar ? 'لا يمكن تعديل التاريخ: الفاتورة معتمدة. التعديل للإدارة فقط.' : 'Cannot change the date of an approved invoice.')
          : `${ar ? 'تعذر تعديل التاريخ' : 'Could not update the date'}${raw ? `: ${raw}` : '.'}`);
    } finally {
      setSavingDate(false);
    }
  }

  async function confirmDeleteInvoice() {
    if (deleteInFlight.current || !deleteTarget) return;
    if (!databaseMode || !canDeleteInvoice(profile, deleteTarget)) {
      setDeleteError(ar ? 'ليس لديك صلاحية حذف هذه الفاتورة.' : 'You cannot delete this invoice.');
      return;
    }
    deleteInFlight.current = true;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteInvoiceDb(deleteTarget.dbId);
      // Remove by the database UUID: invoice numbers may repeat across nurseries.
      setRows((current) => current.filter((item) => item.dbId !== deleteTarget.dbId));
      setSelected((current) => current?.dbId === deleteTarget.dbId ? null : current);
      setDeleteTarget(null);
      // The database already wrote the authoritative audit row atomically.
      // Keep Settings' existing local activity view in sync without a second insert.
      try {
        recordAudit({ profile, screen: 'الفواتير', action: 'حذف فاتورة', actionType: 'delete',
          entityType: 'invoice', entityId: deleteTarget.dbId, nursery: deleteTarget.nurseryAr,
          details: `${deleteTarget.id} — ${Number(deleteTarget.total).toFixed(2)} AED`,
          before: deleteTarget, after: null, syncRemote: false });
      } catch { /* Local storage cannot undo or misreport a committed deletion. */ }
      window.dispatchEvent(new Event('saams:invoice-status-changed'));
      window.dispatchEvent(new CustomEvent('saams:data-updated', { detail: { table: 'invoices' } }));
      window.dispatchEvent(new CustomEvent('saams:audit-updated'));
      showActionMessage(ar ? 'تم حذف الفاتورة وتحديث الرصيد والعدادات.' : 'Invoice deleted. Balance and counters updated.');
    } catch (error) {
      const message = String(error?.message || '');
      setDeleteError(message.includes('INVOICE_DELETE_LOCKED')
        ? (ar ? 'لا يمكن الحذف: الفاتورة معتمدة. حذف الفواتير المعتمدة للإدارة فقط. (إذا لم تكن معتمدة: يلزم تشغيل ملف 25 في Supabase)' : 'Approved invoices can only be deleted by the administration.')
        : message.includes('INVOICE_DELETE_FORBIDDEN')
          ? (ar ? 'ليس لديك صلاحية حذف هذه الفاتورة.' : 'You cannot delete this invoice.')
          : message.includes('INVOICE_NOT_FOUND')
            ? (ar ? 'الفاتورة غير موجودة. حدّثي الصفحة.' : 'Invoice no longer exists. Refresh the page.')
            : `${ar ? 'تعذر حذف الفاتورة' : 'Deletion failed'}: ${[error?.code, message].filter(Boolean).join(' — ') || (ar ? 'خطأ غير معروف' : 'unknown error')}`);
    } finally {
      deleteInFlight.current = false;
      setDeleting(false);
    }
  }

  async function approveInvoice(invoice) {
    if (!invoice) return;
    if (!window.confirm(t.approveConfirm)) return;
    let approvedAt = new Date().toISOString();
    if (databaseMode) {
      try {
        approvedAt = await updateInvoiceStatus(invoice, 'approved');
      } catch (error) {
        console.error(error);
        showActionMessage(ar ? 'تعذر اعتماد الفاتورة في قاعدة البيانات.' : 'Database approval failed.');
        return;
      }
    }
    setRows((current) => current.map((item) => sameInvoice(item, invoice)
      ? { ...item, status: 'approved', approvedAt, returnReason: '' }
      : item));
    setSelected((current) => current && sameInvoice(current, invoice)
      ? { ...current, status: 'approved', approvedAt, returnReason: '' }
      : current);
    recordAudit({
      profile,
      screen: 'الفواتير',
      action: 'اعتماد فاتورة',
      actionType: 'approve',
      entityType: 'invoice',
      entityId: invoice.id,
      nursery: invoice.nurseryAr || invoice.nurseryEn || '',
      details: `${invoice.supplierAr || invoice.supplierEn || ''} — ${Number(invoice.total || 0).toFixed(2)} AED`,
      before: { status: invoice.status },
      after: { status: 'approved', approvedAt },
    });
    window.dispatchEvent(new Event('saams:invoice-status-changed'));
    window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'invoices'}}));
    showActionMessage(t.approvedSuccess);
    // Decision made: close the invoice screens automatically.
    closeFullAttachment();
    setSelected(null);
  }

  function openReturnDialog(invoice) {
    if (!invoice) return;
    setReturnTarget(invoice);
    setReturnReason(invoice.returnReason || '');
  }

  async function confirmReturnInvoice(reasonText) {
    const reason = String(reasonText ?? returnReason).trim();
    if (!reason) {
      window.alert(t.returnReasonRequired);
      return;
    }
    let returnedAt = new Date().toISOString();
    if (databaseMode) {
      try {
        returnedAt = await updateInvoiceStatus(returnTarget, 'returned', reason);
      } catch (error) {
        console.error(error);
        showActionMessage(ar ? 'تعذر إرجاع الفاتورة في قاعدة البيانات.' : 'Database return failed.');
        return;
      }
    }
    setRows((current) => current.map((item) => sameInvoice(item, returnTarget)
      ? { ...item, status: 'returned', returnReason: reason, returnedAt }
      : item));
    setSelected((current) => current && sameInvoice(current, returnTarget)
      ? { ...current, status: 'returned', returnReason: reason, returnedAt }
      : current);
    recordAudit({
      profile,
      screen: 'الفواتير',
      action: 'إرجاع فاتورة',
      actionType: 'return',
      entityType: 'invoice',
      entityId: returnTarget.id,
      nursery: returnTarget.nurseryAr || returnTarget.nurseryEn || '',
      details: returnTarget.supplierAr || returnTarget.supplierEn || '',
      reason,
      before: { status: returnTarget.status },
      after: { status: 'returned', returnedAt },
    });
    setReturnTarget(null);
    setReturnReason('');
    window.dispatchEvent(new Event('saams:invoice-status-changed'));
    window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'invoices'}}));
    showActionMessage(t.returnedSuccess);
    closeFullAttachment();
    setSelected(null);
  }

  return (
    <section className="invoice-page">
      {databaseMode&&<div className="database-connected-banner">● {ar?'الفواتير مرتبطة الآن بقاعدة بيانات Supabase والتخزين الآمن.':'Invoices are connected to Supabase database and private storage.'}</div>}
      {dbLoading&&<div className="database-loading-banner">◷ {ar?'جاري تحميل الفواتير من قاعدة البيانات...':'Loading invoices from database...'}</div>}
      {actionMessage && <div className="invoice-action-toast">✓ {actionMessage}</div>}
      <div className="module-heading">
        <div>
          <span className="eyebrow">SAAMS Official 3.3</span>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        <div className="module-actions">
          <button className="secondary-action" type="button" onClick={exportInvoicesExcel}>⇩ {t.export}</button>
          <button className="secondary-action attachments-download-action" type="button" onClick={downloadInvoiceAttachments}>▣ {t.downloadInvoices}</button>
          <button className="primary-action" type="button" onClick={() => setShowUpload(true)}>＋ {t.upload}</button>
        </div>
      </div>

      {detectPotentialDuplicates(rows).length>0&&<button type="button" className="invoice-duplicate-alert" onClick={()=>setSearch('')}>
        <span>⚠</span><div><strong>{ar?'تنبيه: فواتير محتمل تكرارها':'Warning: Potential Duplicate Invoices'}</strong><small>{ar?`تم العثور على ${detectPotentialDuplicates(rows).length} حالة متشابهة في المورد أو المبلغ أو التاريخ.`:`${detectPotentialDuplicates(rows).length} similar case(s) found.`}</small></div>
      </button>}

      <div className="invoice-stats">
        {stats.map((item) => (
          <article className={`invoice-stat ${item.tone}`} key={item.label}>
            <span className="invoice-stat-icon">{item.icon}</span>
            <div><small>{item.label}</small><strong>{item.value}</strong></div>
          </article>
        ))}
      </div>

      <div className="invoice-toolbar">
        <div className="invoice-search">
          <span>⌕</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.search} />
        </div>
        <select value={nursery} onChange={(e) => setNursery(e.target.value)}>
          <option value="all">{t.nursery}</option>
          {nurseries.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} aria-label={ar ? 'السلفة' : 'Advance'}>
          <option value="all">{ar ? 'كل السلف' : 'All advances'}</option>
          {[...new Set(scopedRows.map((r) => r.advanceAr).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar')).map((name) => {
            const sample = scopedRows.find((r) => r.advanceAr === name);
            return <option key={name} value={name}>{ar ? name : (sample?.advanceEn || name)}</option>;
          })}
          {scopedRows.some((r) => !r.advanceAr) && <option value="__none">{ar ? 'بدون سلفة' : 'No advance'}</option>}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">{t.status}</option>
          <option value="review">{t.review}</option>
          <option value="approved">{t.approved}</option>
          <option value="returned">{t.returned}</option>
          <option value="late">{t.late}</option>
        </select>
      </div>

      <div className="invoice-table-card">
        <div className="invoice-table-wrap">
          <table className="invoice-table">
            <thead>
              <tr>
                <th>{t.invoiceNo}</th>
                <th>{t.supplier}</th>
                <th>{t.invoiceDate}</th>
                <th>{t.nurseryName}</th>
                <th>{t.advanceName}</th>
                <th>{t.totalAmount}</th>
                <th>{t.payment}</th>
                <th>{t.status}</th>
                <th>{t.actions}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((item) => (
                <tr key={item.dbId || item.id}>
                  <td><strong className="invoice-id">{item.id}</strong><small>{item.pages} {t.pages}</small>{invoiceNoteOf(item, ar) && <small className="invoice-month-tag">{invoiceNoteOf(item, ar)}</small>}</td>
                  <td><strong>{ar ? item.supplierAr : item.supplierEn}</strong><small>TRN {item.trn.slice(-6)}</small></td>
                  <td>{item.date}</td>
                  <td>{ar ? item.nurseryAr : item.nurseryEn}</td>
                  <td>{ar ? item.advanceAr : item.advanceEn}</td>
                  <td><strong>{item.total.toFixed(2)} AED</strong></td>
                  <td><span className={`payment-badge ${item.payment}`}>{item.payment === 'card' ? '▣' : '●'} {t[item.payment]}</span></td>
                  <td><StatusBadge status={item.status} t={t} /></td>
                  <td>
                    <div className="row-actions">
                      {/* Administration: «تفاصيل» opens the invoice image with the review panel straight away. */}
                      <button type="button" onClick={() => (profile?.role === 'super_admin' || profile?.role === 'admin') ? openSavedInvoice(item) : setSelected(item)}>{t.view}</button>
                      <button className="view-invoice-row" type="button" onClick={() => openSavedInvoice(item)}>↗ {t.viewInvoice}</button>
                      {databaseMode && <button className="delete-invoice-button" type="button"
                        disabled={deleting || !canDeleteInvoice(profile, item)}
                        title={canDeleteInvoice(profile, item) ? (ar ? 'حذف الفاتورة' : 'Delete invoice') : (deleteBlockedReason(profile, item, ar) || 'Only administrators can delete after approval or advance closure')}
                        onClick={() => { setDeleteError(''); setDeleteTarget(item); }}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></svg>
                        {ar ? 'حذف' : 'Delete'}
                      </button>}
                      {!isNursery && item.status === 'review' && <button className="approve-row" type="button" onClick={() => approveInvoice(item)}>{t.approve}</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && <div className="invoice-empty">▤<strong>{t.noResults}</strong></div>}
          {filtered.length > 0 && <div className="asset-pagination invoice-pagination">
            <span className="asset-pagination-summary">{ar ? `عرض ${pageStart + 1}–${Math.min(pageStart + pageSize, filtered.length)} من ${filtered.length} فاتورة` : `Showing ${pageStart + 1}–${Math.min(pageStart + pageSize, filtered.length)} of ${filtered.length} invoices`}</span>
            <div className="asset-pagination-controls">
              <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setInvoicePage(1); }} aria-label={ar ? 'عدد الفواتير في الصفحة' : 'Invoices per page'}>
                {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{ar ? `${n} في الصفحة` : `${n} / page`}</option>)}
              </select>
              <button type="button" disabled={currentPage <= 1} onClick={() => setInvoicePage(1)}>«</button>
              <button type="button" disabled={currentPage <= 1} onClick={() => setInvoicePage(currentPage - 1)}>{ar ? 'السابق' : 'Previous'}</button>
              <span className="asset-pagination-summary"><PageJump ar={ar} page={currentPage} pageCount={pageCount} onChange={setInvoicePage} /></span>
              <button type="button" disabled={currentPage >= pageCount} onClick={() => setInvoicePage(currentPage + 1)}>{ar ? 'التالي' : 'Next'}</button>
              <button type="button" disabled={currentPage >= pageCount} onClick={() => setInvoicePage(pageCount)}>»</button>
            </div>
          </div>}
        </div>
      </div>

      {selected && (
        <div className="invoice-overlay" onClick={() => setSelected(null)}>
          <aside className="invoice-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <div><small>{t.details}</small><h2>{selected.id}</h2></div>
              <button type="button" onClick={() => setSelected(null)}>×</button>
            </div>
            <div className="invoice-review-shortcut">
              <div>
                <strong>{ar ? 'مراجعة الفاتورة' : 'Invoice Review'}</strong>
                <small>{ar ? 'افتحي الفاتورة الأصلية بسرعة أثناء المراجعة.' : 'Open the original invoice quickly while reviewing.'}</small>
              </div>
              <button className="quick-invoice-view" type="button" onClick={() => openSavedInvoice(selected)}>↗ {t.viewInvoice}</button>
            </div>
            <div className={`saved-attachment-viewer ${selected.attachmentDataUrl ? 'has-file' : 'no-file'}`}>
              <div className="saved-attachment-head">
                <div><small>{t.originalInvoice}</small><strong>{selected.attachmentName || selected.id}</strong></div>
                {(selected.attachmentDataUrl || selected.attachmentPath) && (
                  <button className="attachment-open-button" type="button" onClick={() => openSavedInvoice(selected)}>↗ {t.openOriginal}</button>
                )}
              </div>
              {selected.attachmentDataUrl ? (
                selected.attachmentType === 'application/pdf' ? (
                  <iframe src={`${selected.attachmentDataUrl}#toolbar=1&navpanes=0&view=FitH`} title={selected.attachmentName || selected.id} />
                ) : (
                  <img src={selected.attachmentDataUrl} alt={selected.attachmentName || selected.id} />
                )
              ) : (
                <div className="saved-attachment-empty">
                  <span>PDF</span>
                  <strong>{t.preview}</strong>
                  <small>{t.noOriginalAttachment}</small>
                </div>
              )}
            </div>
            <div className="invoice-detail-grid">
              <div className={numberEdit !== null ? 'detail-wide' : ''}><small>{t.invoiceNo}</small>
                {numberEdit === null
                  ? <strong className="date-with-edit">{selected.id || '—'}{databaseMode && canEditInvoiceDate(profile, selected) && <button type="button" className="edit-date-button" onClick={() => setNumberEdit(selected.id || '')}>✎ {ar ? 'تعديل الرقم' : 'Edit number'}</button>}</strong>
                  : <div className="date-edit-row"><input className="supplier-edit-input" dir="ltr" value={numberEdit} maxLength={80} autoFocus onChange={(e) => setNumberEdit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveInvoiceNumber(); if (e.key === 'Escape') setNumberEdit(null); }} /><button type="button" className="save" disabled={savingNumber} onClick={saveInvoiceNumber}>{savingNumber ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ' : 'Save')}</button><button type="button" disabled={savingNumber} onClick={() => setNumberEdit(null)}>{ar ? 'إلغاء' : 'Cancel'}</button></div>}
              </div>
              <div className={supplierEdit !== null ? 'detail-wide' : ''}><small>{t.supplier}</small>
                {supplierEdit === null
                  ? <strong className="date-with-edit">{ar ? selected.supplierAr : selected.supplierEn}{databaseMode && canEditInvoiceDate(profile, selected) && <button type="button" className="edit-date-button" onClick={() => setSupplierEdit(ar ? (selected.supplierAr || '') : (selected.supplierEn || ''))}>✎ {ar ? 'تعديل المورد' : 'Edit supplier'}</button>}</strong>
                  : <div className="date-edit-row"><input className="supplier-edit-input" value={supplierEdit} maxLength={150} autoFocus onChange={(e) => setSupplierEdit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveInvoiceSupplier(); if (e.key === 'Escape') setSupplierEdit(null); }} /><button type="button" className="save" disabled={savingSupplier} onClick={saveInvoiceSupplier}>{savingSupplier ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ' : 'Save')}</button><button type="button" disabled={savingSupplier} onClick={() => setSupplierEdit(null)}>{ar ? 'إلغاء' : 'Cancel'}</button></div>}
              </div>
              <div><small>{t.nurseryName}</small><strong>{ar ? selected.nurseryAr : selected.nurseryEn}</strong></div>
              <div className={dateEdit !== null ? 'detail-wide' : ''}><small>{t.invoiceDate}</small>
                {dateEdit === null
                  ? <strong className="date-with-edit">{selected.date || '—'}{databaseMode && canEditInvoiceDate(profile, selected) && <button type="button" className="edit-date-button" onClick={() => setDateEdit(isoDateOrEmpty(selected.date))}>✎ {ar ? 'تعديل التاريخ' : 'Edit date'}</button>}</strong>
                  : <div className="date-edit-row"><input type="date" value={dateEdit} max={todayIso()} autoFocus onChange={(e) => setDateEdit(e.target.value)} /><button type="button" className="save" disabled={savingDate} onClick={saveInvoiceDate}>{savingDate ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ' : 'Save')}</button><button type="button" disabled={savingDate} onClick={() => setDateEdit(null)}>{ar ? 'إلغاء' : 'Cancel'}</button></div>}
              </div>
              {invoiceNoteOf(selected, ar) && <div><small>{ar ? 'الشهر / الفعالية' : 'Month / activity'}</small><strong>{invoiceNoteOf(selected, ar)}</strong></div>}
              {/* Without a month/activity note the payment box spans the row, so «before VAT» and «VAT» always sit side by side (no empty gap). */}
              <div className={invoiceNoteOf(selected, ar) ? '' : 'detail-wide'}><small>{t.payment}</small><strong>{t[selected.payment]}</strong></div>
              <div><small>{t.beforeVat}</small><strong>{(selected.total - selected.vat).toFixed(2)} AED</strong></div>
              <div><small>{t.vat}</small><strong>{selected.vat.toFixed(2)} AED</strong></div>
              <div className="detail-wide"><small>{t.totalAmount}</small>
                {totalEdit === null
                  ? <strong className="detail-total date-with-edit">{selected.total.toFixed(2)} AED{databaseMode && canEditInvoiceDate(profile, selected) && <button type="button" className="edit-date-button" onClick={() => setTotalEdit(selected.total.toFixed(2))}>✎ {ar ? 'تعديل المبلغ' : 'Edit amount'}</button>}</strong>
                  : <div className="date-edit-row"><input type="number" min="0.01" step="0.01" dir="ltr" value={totalEdit} autoFocus onChange={(e) => setTotalEdit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveInvoiceTotal(); if (e.key === 'Escape') setTotalEdit(null); }} /><b className="aed-tag">AED</b><button type="button" className="save" disabled={savingTotal} onClick={saveInvoiceTotal}>{savingTotal ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ' : 'Save')}</button><button type="button" disabled={savingTotal} onClick={() => setTotalEdit(null)}>{ar ? 'إلغاء' : 'Cancel'}</button></div>}
              </div>
              <div className="detail-wide"><small>{t.trn}</small><strong>{selected.trn}</strong></div>
            </div>
            {selected.payment === 'card' && (
              <>
                <div className="receipt-check">✓ {t.bankReceipt}</div>
                {selected.receiptDataUrl && (
                  <button className="saved-receipt-link" type="button" onClick={() => showFullAttachment({ dataUrl: selected.receiptDataUrl, name: selected.receiptName || `${selected.id}_receipt`, type: selected.receiptType })}>↗ {ar ? 'عرض إثبات الخصم' : 'View Payment Proof'}</button>
                )}
              </>
            )}

            <div className="entity-history">
              <div className="entity-history-head"><strong>{ar?'سجل الفاتورة':'Invoice History'}</strong><small>{ar?'آخر الحركات المسجلة على الفاتورة':'Latest recorded actions'}</small></div>
              <div className="entity-timeline">
                {selectedHistory.slice().reverse().map((x,i)=><div key={x.id}><span>{i+1}</span><div><strong>{x.action}</strong><small>{x.date} · {x.time} · {x.user}</small>{x.reason&&<p>{x.reason}</p>}</div></div>)}
                {!selectedHistory.length&&<div><span>1</span><div><strong>{ar?'تم رفع الفاتورة':'Invoice Uploaded'}</strong><small>{selected.date}</small></div></div>}
              </div>
            </div>
            {selected.returnReason && <div className="saved-return-reason"><small>{t.currentReturnReason}</small><strong>{selected.returnReason}</strong></div>}
            <div className="drawer-actions">
              {!isNursery && <>
              <button className="return-button" type="button" onClick={() => openReturnDialog(selected)}>↩ {t.return}</button>
              <button className="primary-action" type="button" onClick={() => approveInvoice(selected)} disabled={selected.status === 'approved'}>✓ {t.approve}</button>
              </>}
            </div>
          </aside>
        </div>
      )}

      {showUpload && (
        <div className="invoice-overlay" onClick={resetUpload}>
          <div className="upload-modal ocr-modal" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <div><small>SAAMS AI OCR</small><h2>{t.uploadTitle}</h2></div>
              <button type="button" onClick={resetUpload}>×</button>
            </div>
            {isNursery && nurseryBalance && (
              <div className={`upload-balance-note ${nurseryBalance.remaining < 0 ? 'negative' : ''}`}>
                {nurseryBalance.remaining < 0 && <b className="upload-over-budget">{ar ? `⚠ تجاوزتم المبلغ المخصص بمبلغ ${Number(-nurseryBalance.remaining).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} درهم` : `⚠ You exceeded the allocation by AED ${Number(-nurseryBalance.remaining).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</b>}
                <span>{ar ? 'المتبقي في سلفتك الحالية' : 'Remaining in your current advance'}</span>
                <strong>{Number(nurseryBalance.remaining).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</strong>
                <small>{ar ? `من ${Number(nurseryBalance.allocated).toLocaleString('en-US', { minimumFractionDigits: 2 })} AED — يُخصم مبلغ الفاتورة عند حفظها، ويرجع إذا أُعيدت أو رُفضت.` : `of ${Number(nurseryBalance.allocated).toLocaleString('en-US', { minimumFractionDigits: 2 })} AED — deducted when saved, returned if the invoice is returned or rejected.`}</small>
              </div>
            )}
            <p className="batch-upload-hint">{t.batchHint}</p>
            {selectedFiles.length > 0 && (
              <div className="batch-file-queue">
                <div className="batch-queue-title"><strong>{t.selectedInvoices}</strong><span>{activeFileIndex + 1} / {selectedFiles.length}</span></div>
                <div className="batch-queue-items">
                  {selectedFiles.map((file, index) => (
                    <button key={`${file.name}-${file.lastModified}-${index}`} type="button" className={index === activeFileIndex ? 'active' : ''} onClick={() => selectQueuedFile(index)}>
                      <span>{index + 1}</span>
                      <b>{file.name}</b>
                      <small>{(file.size / (1024 * 1024)).toFixed(2)} MB</small>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="upload-form-grid">
              {!isNursery ? <label><span>{t.chooseNursery}</span><select value={uploadNursery} onChange={(e) => setUploadNursery(e.target.value)}><option value="">{t.nursery}</option>{nurseries.map((name) => <option key={name}>{name}</option>)}</select></label> : <label><span>{t.chooseNursery}</span><input value={accountNursery} readOnly /></label>}
              <label><span>{t.chooseAdvance}</span><select value={uploadAdvance} onChange={(e) => setUploadAdvance(e.target.value)}>
                <option value="">{t.advance}</option>
                {advanceOptions
                  .filter((option) => {
                    if (isNursery) return !profile?.nursery_id || option.nursery_id === profile.nursery_id;
                    if (!uploadNursery) return true;
                    const optionNursery = ar ? option.nurseries?.name_ar : option.nurseries?.name_en;
                    return optionNursery === uploadNursery || option.nurseries?.name_ar === uploadNursery || option.nurseries?.name_en === uploadNursery;
                  })
                  .map((option) => (
                    <option key={option.id} value={option.id}>
                      {ar ? (option.advances?.name_ar || option.advances?.code) : (option.advances?.name_en || option.advances?.name_ar || option.advances?.code)}
                    </option>
                  ))}
              </select></label>
              {uploadIsOpenAdvance && <label className="invoice-month-field wide"><span>{ar ? 'يرجى ذكر الشهر أو الفعالية للفاتورة *' : 'Please state the month or activity for this invoice *'}</span><input value={uploadActivity} maxLength={150} required onChange={(e) => setUploadActivity(e.target.value)} placeholder={ar ? 'مثال: فاتورة شهر مايو — أو — فعالية اليوم الوطني' : 'e.g. May invoice — or — National Day activity'} /></label>}
            </div>

            <div className={`attachment-workspace ${ocr ? 'with-results' : ''}`}>
              <section
                  className="attachment-preview-panel invoice-drop-zone"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    addSelectedFiles(event.dataTransfer.files);
                  }}
                >
                <div className="attachment-panel-head">
                  <div><small>{t.attachmentPreview}</small><strong>{selectedFile?.name || t.noAttachment}</strong></div>
                  {selectedFileUrl && <button className="attachment-open-button" type="button" onClick={() => showFullAttachment({ dataUrl: selectedFileUrl, name: selectedFile?.name, type: selectedFile?.type })}>↗ {t.openFull}</button>}
                </div>

                <input ref={pageAddCameraRef} className="hidden-file-input" type="file" accept="image/*" capture="environment" onChange={(e) => { addDraftPages(e.target.files); e.target.value = ''; }} />
                <input ref={pageAddGalleryRef} className="hidden-file-input" type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={(e) => { addDraftPages(e.target.files); e.target.value = ''; }} />
                {pageDraft && (
                  <div className="invoice-pages-tray">
                    <div className="pages-tray-head">
                      <strong>{ar ? `صفحات الفاتورة (${pageDraft.length})` : `Invoice pages (${pageDraft.length})`}</strong>
                      <small>{ar ? 'صوّري كل صفحات نفس الفاتورة بالترتيب، ثم اضغطي «قراءة الفاتورة».' : 'Photograph every page of the same invoice in order, then press “Read invoice”.'}</small>
                    </div>
                    <div className="pages-tray-grid">
                      {pageDraft.map((file, index) => (
                        <figure key={`${file.name}-${file.lastModified}-${index}`}>
                          <img src={pageDraftUrls[index]} alt={`${index + 1}`} />
                          <figcaption>{ar ? `صفحة ${index + 1}` : `Page ${index + 1}`}</figcaption>
                          <div className="page-tools">
                            <button type="button" disabled={index === 0} onClick={() => moveDraftPage(index, -1)} title={ar ? 'قبل' : 'Earlier'}>{ar ? '→' : '←'}</button>
                            <button type="button" className="danger" onClick={() => removeDraftPage(index)} title={ar ? 'حذف الصفحة' : 'Remove page'}>×</button>
                            <button type="button" disabled={index === pageDraft.length - 1} onClick={() => moveDraftPage(index, 1)} title={ar ? 'بعد' : 'Later'}>{ar ? '←' : '→'}</button>
                          </div>
                        </figure>
                      ))}
                      <button type="button" className="pages-add-tile" onClick={() => pageAddCameraRef.current?.click()}><span>📷</span>{ar ? 'تصوير الصفحة التالية' : 'Photograph next page'}</button>
                      <button type="button" className="pages-add-tile" onClick={() => pageAddGalleryRef.current?.click()}><span>🖼</span>{ar ? 'إضافة من الصور' : 'Add from photos'}</button>
                    </div>
                    <div className="pages-tray-actions">
                      <button type="button" className="pages-read" disabled={!pageDraft.length || combiningPages} onClick={finishDraftPages}>{combiningPages ? (ar ? 'جاري تجهيز الصفحات...' : 'Preparing pages...') : (ar ? `✓ قراءة الفاتورة (${pageDraft.length} ${pageDraft.length === 1 ? 'صفحة' : 'صفحات'})` : `✓ Read invoice (${pageDraft.length} page${pageDraft.length === 1 ? '' : 's'})`)}</button>
                      {pageDraft.length > 1 && <button type="button" className="pages-separate" disabled={combiningPages} onClick={draftAsSeparateInvoices}>{ar ? 'كل صورة فاتورة مستقلة' : 'Each image is a separate invoice'}</button>}
                      <button type="button" className="pages-cancel" disabled={combiningPages} onClick={() => setPageDraft(null)}>{ar ? 'إلغاء' : 'Cancel'}</button>
                    </div>
                  </div>
                )}

                {!selectedFile && !pageDraft && (
                  <div className="invoice-source-picker">
                    <input ref={invoiceFileInputRef} className="hidden-file-input" type="file" multiple accept=".pdf,image/png,image/jpeg,image/webp" onChange={(e) => handleInvoiceFileInput(e.target.files)} />
                    <input ref={invoiceCameraInputRef} className="hidden-file-input" type="file" accept="image/*" capture="environment" onChange={(e) => { handleInvoiceCamera(e.target.files?.[0]); e.target.value = ''; }} />
                    <button type="button" className="invoice-source-card file-source" onClick={() => invoiceFileInputRef.current?.click()}>
                      <span className="source-icon">📁</span>
                      <strong>{t.uploadFromDevice}</strong>
                      <small>{t.uploadFromDeviceHint}</small>
                    </button>
                    <div className="source-divider"><span>{ar ? 'أو' : 'OR'}</span></div>
                    <button type="button" className="invoice-source-card camera-source" onClick={() => invoiceCameraInputRef.current?.click()}>
                      <span className="source-icon">📷</span>
                      <strong>{t.takeInvoicePhoto}</strong>
                      <small>{t.takeInvoicePhotoHint}</small>
                      <em>{t.cameraAutoRead}</em>
                    </button>
                    <p className="source-formats">PDF, JPG, PNG, WEBP — Max 3 MB</p>
                  </div>
                )}

                {selectedFile && (
                  <>
                    <div className="attachment-viewer">
                      {selectedFile.type === 'application/pdf' ? (
                        <iframe src={`${selectedFileUrl}#toolbar=1&navpanes=0&view=FitH`} title={selectedFile.name} />
                      ) : (
                        <img src={selectedFileUrl} alt={selectedFile.name} />
                      )}
                    </div>
                    <div className="attachment-meta">
                      <div><small>{t.fileName}</small><strong>{selectedFile.name}</strong></div>
                      <div><small>{t.fileSize}</small><strong>{(selectedFile.size / 1024 / 1024).toFixed(2)} MB</strong></div>
                      <div><small>{t.fileType}</small><strong>{selectedFile.type || '—'}</strong></div>
                    </div>
                    <div className="selected-attachment-actions">
                      {/^image\//.test(selectedFile.type) && !ocr && <button className="secondary-camera-action" type="button" onClick={addPageToSelectedImage}>📷 {ar ? 'إضافة صفحة لنفس الفاتورة' : 'Add a page to this invoice'}</button>}
                      <button className="remove-attachment" type="button" onClick={removeSelectedFile}>× {t.removeAttachment}</button>
                    </div>
                  </>
                )}
              </section>

              <section className="attachment-data-panel">
                {!ocr && (
                  <div className="attachment-read-panel">
                    <span className="ai-orb">✦</span>
                    <h3>{t.analyze}</h3>
                    <p>{ar ? 'بعد اختيار المرفق، سيقرأ النظام البيانات ويعرضها هنا بجانب الفاتورة للمراجعة.' : 'After choosing an attachment, the system will extract and display its data here beside the invoice.'}</p>
                    {ocrError && <div className="ocr-error">! {ocrError}{duplicateTarget && <button type="button" className="duplicate-invoice-open" onClick={openExistingDuplicate}>{ar ? '👁 عرض الفاتورة الموجودة' : '👁 View existing invoice'}</button>}</div>}
                    <button className="primary-action upload-save" type="button" disabled={reading || !selectedFile} onClick={() => analyzeInvoice()}>{reading ? `◌ ${t.analyzing}` : `✦ ${t.analyze}`}</button>
                  </div>
                )}

                {ocr && (
                  <div className="ocr-results embedded-results">
                    {detectedInvoices.length > 0 && (
                      <div className="detected-invoice-queue batch-review-card">
                        <div className="detected-queue-head"><strong>{t.detectedInvoices}</strong><span>{ar ? `${pageClassification.length} صفحة • ${detectedInvoices.length} فاتورة فعلية • ${pageClassification.filter(p=>['card_receipt','bank_message','bank_app_proof'].includes(p.document_type)).length} إثبات خصم` : `${pageClassification.length} pages • ${detectedInvoices.length} logical invoices • ${pageClassification.filter(p=>['card_receipt','bank_message','bank_app_proof'].includes(p.document_type)).length} payment proofs`}</span></div>
                        <div className="batch-review-table-wrap">
                          <table className="batch-review-table">
                            <thead><tr>
                              <th>{t.sequence}</th><th>{t.detectedPages}</th><th>{t.invoiceNo}</th><th>{t.supplier}</th><th>{t.totalAmount}</th><th>{t.payment}</th><th>{t.proof}</th><th>{t.reviewStatus}</th><th>{t.actions}</th>
                            </tr></thead>
                            <tbody>
                              {detectedInvoices.map((item, index) => {
                                const proofPages = item.payment_proof_pages || item.linked_receipt_pages || [];
                                const proofTypes = item.payment_proof_types || [];
                                const proofLabel = proofPages.length
                                  ? `${proofPages.join(', ')}${proofTypes.length ? ` • ${proofTypes.map((kind) => kind === 'card_receipt' ? t.pageTypeReceipt : kind === 'bank_message' ? t.pageTypeBankMessage : t.pageTypeBankApp).join(' / ')}` : ''}`
                                  : t.missingProof;
                                const needsReview = item.needs_review || item.document_quality === 'needs_review' || !item.can_save;
                                return <tr key={`${item.invoice_page}-${item.invoice_number}-${index}`} className={index === activeDetectedIndex ? 'active' : ''}>
                                  <td><strong>{item.sequence_mark || '—'}</strong></td>
                                  <td>{ar ? `ص${(item.invoice_pages || [item.invoice_page]).join('،')}` : `p.${(item.invoice_pages || [item.invoice_page]).join(', ')}`}</td>
                                  <td><strong>{item.invoice_number || '—'}</strong></td>
                                  <td>{item.supplier_name || '—'}</td>
                                  <td>{Number(item.total_amount || 0).toFixed(2)} AED</td>
                                  <td>{item.payment_method === 'card' ? t.card : item.payment_method === 'cash' ? t.cash : t.unknown}</td>
                                  <td><span className={`batch-proof ${proofPages.length ? 'ok' : 'missing'}`}>{proofLabel}</span></td>
                                  <td><span className={`batch-review-status ${item.document_quality === 'rejected' ? 'rejected' : needsReview ? 'review' : 'ready'}`}>{item.document_quality === 'rejected' ? t.rejected : needsReview ? t.needs_review : t.ready}</span>{item.review_message && <small className="batch-review-message">{item.review_message}</small>}</td>
                                  <td><button type="button" className="batch-review-select" onClick={() => chooseDetectedInvoice(index)}>{t.select}</button></td>
                                </tr>;
                              })}
                            </tbody>
                          </table>
                        </div>
                        {detectedInvoices.some((item) => item.payment_method === 'card' && !(item.payment_proof_pages?.length || item.linked_receipt_pages?.length)) && (
                          <div className="batch-missing-proof-summary">
                            <strong>! {ar ? 'إثباتات خصم ناقصة' : 'Missing payment proof'}</strong>
                            {detectedInvoices.filter((item) => item.payment_method === 'card' && !(item.payment_proof_pages?.length || item.linked_receipt_pages?.length)).map((item, index) => <span key={`${item.invoice_page}-${index}`}>{item.review_message || (ar ? `يرجى إرفاق إثبات الخصم للفاتورة متسلسل ${item.sequence_mark || item.invoice_number || item.invoice_page}` : `Please attach payment proof for invoice ${item.sequence_mark || item.invoice_number || item.invoice_page}`)}</span>)}
                          </div>
                        )}
                      </div>
                    )}
                    {!!pageClassification.length && (
                      <div className="page-classification-strip">
                        {pageClassification.map((page) => <span key={page.page_number} className={page.document_type}>ص{page.page_number}: {page.document_type === 'invoice' ? t.pageTypeInvoice : page.document_type === 'card_receipt' ? t.pageTypeReceipt : page.document_type === 'bank_message' ? t.pageTypeBankMessage : page.document_type === 'bank_app_proof' ? t.pageTypeBankApp : page.document_type === 'order_summary' ? t.pageTypeOrderSummary : t.pageTypeOther}</span>)}
                      </div>
                    )}
                    <div className="ocr-results-head">
                      <div><small>AI OCR</small><h3>{t.extracted}</h3></div>
                      <span className={`quality-pill ${ocr.document_quality}`}>{t[ocr.document_quality] || ocr.document_quality}</span>
                    </div>
                    <div className="ocr-confidence"><span>{t.confidence}</span><div><i style={{ width: `${Math.round((Number(ocr.confidence) || 0) * 100)}%` }} /></div><b>{Math.round((Number(ocr.confidence) || 0) * 100)}%</b></div>
                    {ocr.document_quality === 'rejected' && (
                      <div className="ocr-blocked-banner">
                        <strong>✕ {t.uploadRejected}</strong>
                        <span>{t.blockedSave}</span>
                      </div>
                    )}
                    {ocr.document_quality === 'needs_review' && (
                      <div className="ocr-review-banner">
                        <strong>! {t.needs_review}</strong>
                        <span>{t.reviewNeeded}</span>
                      </div>
                    )}
                    <label className="manual-invoice-option">
                      <input type="checkbox" checked={manualInvoice} onChange={(e) => toggleManualInvoice(e.target.checked)} />
                      <span><strong>{t.manualInvoice}</strong><small>{t.manualInvoiceHint}</small></span>
                    </label>
                    <div className={`ocr-form-grid ${ocr.document_quality === 'rejected' ? 'ocr-form-blocked' : ''}`}>
                      <label><span>{t.supplier}</span><input value={ocr.supplier_name} onChange={(e) => updateOcr('supplier_name', e.target.value)} /></label>
                      <label><span>{t.invoiceNo}</span><input value={ocr.invoice_number} onChange={(e) => updateOcr('invoice_number', e.target.value)} /></label>
                      <label className={`invoice-date-field ${invoiceDateWarning(ocr.invoice_date, ar) ? 'warn' : ''}`}><span>{t.invoiceDate} *</span><input type="date" value={isoDateOrEmpty(ocr.invoice_date)} max={todayIso()} onChange={(e) => updateOcr('invoice_date', e.target.value)} />{invoiceDateWarning(ocr.invoice_date, ar) && <small>{invoiceDateWarning(ocr.invoice_date, ar)}</small>}</label>
                      <label><span>{t.trn}{manualInvoice ? ` (${ar ? 'اختياري' : 'Optional'})` : ''}</span><input value={ocr.trn} onChange={(e) => updateOcr('trn', e.target.value)} /></label>
                      <label><span>{t.beforeVat}</span><input type="number" step="0.01" value={ocr.amount_before_vat} onChange={(e) => updateOcr('amount_before_vat', e.target.value)} /></label>
                      <label><span>{t.vat}</span><input type="number" step="0.01" value={ocr.vat_amount} onChange={(e) => updateOcr('vat_amount', e.target.value)} /></label>
                      <label><span>{t.totalAmount}</span><input type="number" step="0.01" value={ocr.total_amount} onChange={(e) => updateOcr('total_amount', e.target.value)} /></label>
                      <label><span>{t.payment}</span><select value={ocr.payment_method} onChange={(e) => updateOcr('payment_method', e.target.value)}><option value="unknown">{t.unknown}</option><option value="card">{t.card}</option><option value="cash">{t.cash}</option></select></label>
                    </div>
                    {ocr.payment_method === 'card' && (
                      <div className="receipt-upload-card">
                        <div className="receipt-upload-head">
                          <div>
                            <strong>{t.receiptAttachment}</strong>
                            <small>{t.receiptHint}</small>
                            <div className="accepted-payment-proof-types">
                              <span>✓ {ar ? 'إيصال الخصم' : 'Debit / card receipt'}</span>
                              <span>✓ {ar ? 'رسالة الخصم من البنك' : 'Bank debit message / SMS'}</span>
                              <span>✓ {ar ? 'لقطة شاشة من تطبيق البنك' : 'Banking app debit screenshot'}</span>
                            </div>
                          </div>
                          {!receiptFile && <div className="receipt-source-actions">
                            <input ref={receiptFileInputRef} className="hidden-file-input" type="file" accept=".pdf,image/*" onChange={(e) => handleReceiptFile(e.target.files?.[0])} />
                            <input ref={receiptCameraInputRef} className="hidden-file-input" type="file" accept="image/*" capture="environment" onChange={(e) => handleReceiptCamera(e.target.files?.[0])} />
                            <button type="button" className="receipt-file-button" onClick={() => receiptFileInputRef.current?.click()}>📁 {t.uploadReceipt}</button>
                            <button type="button" className="receipt-camera-button" onClick={() => receiptCameraInputRef.current?.click()}>📷 {t.photographReceipt}</button>
                          </div>}
                        </div>
                        {receiptFile && (
                          <div className="receipt-file-preview">
                            <div className="receipt-thumb">
                              {receiptFile.type?.startsWith('image/') ? <img src={receiptFileUrl} alt="receipt" /> : <span>PDF</span>}
                            </div>
                            <div><strong>{receiptFile.name}</strong><small>{(receiptFile.size / (1024 * 1024)).toFixed(2)} MB</small></div>
                            <button type="button" onClick={removeReceiptFile}>× {t.removeReceipt}</button>
                          </div>
                        )}
                      </div>
                    )}
                    <div className={`receipt-check ${ocr.payment_method === 'card' && !ocr.card_receipt_detected ? 'receipt-warning' : ''}`}>{ocr.card_receipt_detected ? '✓' : '!'} {ocr.card_receipt_detected ? (ocr.linked_receipt_pages?.length ? `${t.receiptAttached} (${t.linkedReceiptPages}: ${ocr.linked_receipt_pages.join(', ')})` : (receiptFile ? t.receiptAttached : t.receiptFound)) : t.receiptMissing}</div>
                    {!!ocr.rejection_reasons?.length && <div className="ocr-reasons">{ocr.rejection_reasons.map((reason) => <span key={reason}>! {reason}</span>)}</div>}
                    {ocrError && <div className="ocr-error">! {ocrError}{duplicateTarget && <button type="button" className="duplicate-invoice-open" onClick={openExistingDuplicate}>{ar ? '👁 عرض الفاتورة الموجودة' : '👁 View existing invoice'}</button>}</div>}
                    <div className="ocr-actions">
                      <button className="secondary-action" type="button" onClick={() => analyzeInvoice()}>↻ {t.analyze}</button>
                      <button className="primary-action" type="button" disabled={!ocr.can_save || savingInvoice} aria-busy={savingInvoice} onClick={savePreviewInvoice}>{savingInvoice ? (ar ? '⏳ جاري حفظ الفاتورة...' : '⏳ Saving invoice...') : `✓ ${t.savePreview}`}</button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="return-invoice-overlay" onClick={() => { if (!deleting) setDeleteTarget(null); }}>
          <div className="return-invoice-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-invoice-title" aria-describedby="delete-invoice-description"
            onClick={(event) => event.stopPropagation()} onKeyDown={(event) => {
              if (event.key === 'Escape' && !deleting) setDeleteTarget(null);
              if (event.key === 'Tab') {
                const buttons = event.currentTarget.querySelectorAll('button:not(:disabled)');
                const first = buttons[0], last = buttons[buttons.length - 1];
                if (!first) { event.preventDefault(); return; }
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
              }
            }}>
            <div className="drawer-header"><h2 id="delete-invoice-title">{ar ? 'تأكيد حذف الفاتورة' : 'Confirm invoice deletion'}</h2></div>
            <p id="delete-invoice-description">{ar ? 'هل أنت متأكد من حذف هذه الفاتورة؟' : 'Are you sure you want to delete this invoice?'}</p>
            <p><strong>{deleteTarget.id}</strong> — {deleteTarget.supplierAr} — {Number(deleteTarget.total).toFixed(2)} AED</p>
            <p>{ar ? 'سيتم تحديث الرصيد والعدادات وتسجيل الحذف في سجل العمليات. لا يمكن التراجع عن الحذف من هذه الشاشة.' : 'The balance and counters will update and the deletion will be audited. This screen cannot undo deletion.'}</p>
            {deleteError && <p className="ocr-error" role="alert">{deleteError}</p>}
            <div className="return-modal-actions">
              <button className="secondary-action" type="button" autoFocus disabled={deleting} onClick={() => setDeleteTarget(null)}>{ar ? 'إلغاء' : 'Cancel'}</button>
              <button className="delete-invoice-button" type="button" disabled={deleting} onClick={confirmDeleteInvoice}>{deleting ? (ar ? 'جارٍ الحذف…' : 'Deleting…') : (ar ? 'حذف الفاتورة' : 'Delete invoice')}</button>
            </div>
          </div>
        </div>
      )}

      {!isNursery && returnTarget && createPortal(
        <div className="return-invoice-overlay" onClick={() => setReturnTarget(null)}>
          <div className="return-invoice-modal" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-header">
              <div><small>{returnTarget.id}</small><h2>{t.returnTitle}</h2></div>
              <button type="button" onClick={() => setReturnTarget(null)}>×</button>
            </div>
            <ReturnReasonForm t={t} initial={returnReason} onCancel={() => setReturnTarget(null)} onConfirm={confirmReturnInvoice} />
          </div>
        </div>, document.body
      )}

      {fullScreenAttachment && (() => {
        const vi = viewerInvoice ? (rows.find((r) => sameInvoice(r, viewerInvoice)) || viewerInvoice) : null;
        const pending = rows.filter((r) => r.status === 'review' && (!vi || !sameInvoice(r, vi)));
        const isImage = fullScreenAttachment.type !== 'none' && !(fullScreenAttachment.type === 'application/pdf' || fullScreenAttachment.name?.toLowerCase().endsWith('.pdf'));
        return createPortal(
        <div className={`full-attachment-overlay ${vi ? 'with-review' : ''}`} onClick={closeFullAttachment}>
          <button className="full-attachment-floating-close" type="button" aria-label={ar ? 'إغلاق الفاتورة' : 'Close invoice'} onClick={closeFullAttachment}>× <span>{ar ? 'إغلاق' : 'Close'}</span></button>
          <div className="full-attachment-modal" onClick={(event) => event.stopPropagation()}>
            <header>
              <div><small>{t.originalFullScreen}</small><strong>{fullScreenAttachment.name}</strong></div>
              <div className="full-attachment-actions">
                {fullScreenAttachment.wholeFile && <button type="button" className="whole-file-button" title={ar ? `المعروض: صفحة ${fullScreenAttachment.wholeFile.shownPages.join('، ')}` : `Showing page(s) ${fullScreenAttachment.wholeFile.shownPages.join(', ')}`} onClick={() => {
                  const whole = fullScreenAttachment.wholeFile;
                  if (fullScreenAttachment.revokeOnClose) { try { URL.revokeObjectURL(fullScreenAttachment.dataUrl); } catch { /* ignore */ } }
                  setFullScreenAttachment({ dataUrl: whole.dataUrl, name: whole.name, type: 'application/pdf', revokeOnClose: false, wholeFile: null });
                }}>📄 {ar ? `الملف كامل (${fullScreenAttachment.wholeFile.pageCount} صفحات)` : `Whole file (${fullScreenAttachment.wholeFile.pageCount} pages)`}</button>}
                <button type="button" disabled={fullScreenAttachment.type === 'none'} onClick={() => {
                  if (fullScreenAttachment.type === 'none') return;
                  const blob = fullScreenAttachment.dataUrl.startsWith('blob:')
                    ? null
                    : dataUrlToBlob(fullScreenAttachment.dataUrl);
                  if (blob) downloadBlob(blob, safeFileName(fullScreenAttachment.name));
                  else {
                    const anchor = document.createElement('a');
                    anchor.href = fullScreenAttachment.dataUrl;
                    anchor.download = safeFileName(fullScreenAttachment.name);
                    anchor.click();
                  }
                }}>⇩ {t.downloadFile}</button>
                <button className="full-attachment-close" type="button" onClick={closeFullAttachment}>×</button>
              </div>
            </header>
            <div className="full-attachment-body">
            <div className="full-attachment-content">
              {isImage && (
                <div className="viewer-tools" onClick={(e) => e.stopPropagation()}>
                  <button type="button" onClick={() => { if (viewerZoom <= 1 && viewerImgRef.current) fitWidthRef.current = viewerImgRef.current.clientWidth; setViewerZoom((z) => Math.min(4, +(z + 0.25).toFixed(2))); }} title={ar ? 'تكبير' : 'Zoom in'}>＋</button>
                  <span>{Math.round(viewerZoom * 100)}%</span>
                  <button type="button" onClick={() => { if (viewerZoom === 1 && viewerImgRef.current) fitWidthRef.current = viewerImgRef.current.clientWidth; setViewerZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2))); }} title={ar ? 'تصغير' : 'Zoom out'}>－</button>
                  <button type="button" onClick={() => setViewerRotate((r) => (r + 90) % 360)} title={ar ? 'تدوير' : 'Rotate'}>⟳</button>
                  <button type="button" onClick={() => { setViewerZoom(1); setViewerRotate(0); }}>{ar ? 'ملاءمة' : 'Fit'}</button>
                </div>
              )}
              {fullScreenAttachment.type === 'none' ? (
                <div className="viewer-missing-file"><span>🗎</span><strong>{ar ? 'ملف الفاتورة غير متوفر' : 'Invoice file not available'}</strong><p>{fullScreenAttachment.missingReason}</p></div>
              ) : !isImage ? (
                <iframe src={`${fullScreenAttachment.dataUrl}#toolbar=1&navpanes=1&view=FitH`} title={fullScreenAttachment.name} />
              ) : (
                <div className={`viewer-image-scroll ${viewerZoom > 1 ? 'zoomed' : viewerZoom < 1 ? 'zoomed-out' : ''}`} onPointerDown={startImagePan} onPointerMove={moveImagePan} onPointerUp={endImagePan} onPointerLeave={endImagePan}>
                  {/* Zoom changes the real image size (not a CSS scale), so the area scrolls up/down and sideways. */}
                  <img ref={viewerImgRef} src={fullScreenAttachment.dataUrl} alt={fullScreenAttachment.name} draggable={false}
                    onLoad={(e) => { if (viewerZoom === 1) fitWidthRef.current = e.currentTarget.clientWidth; }}
                    style={viewerZoom !== 1
                      ? { width: `${Math.round((fitWidthRef.current || 600) * viewerZoom)}px`, transform: `rotate(${viewerRotate}deg)` }
                      : { transform: `rotate(${viewerRotate}deg)` }} />
                </div>
              )}
            </div>
            {vi && (
              <aside className="viewer-review-panel" onClick={(e) => e.stopPropagation()}>
                <div className="viewer-review-head">
                  <div><small>{ar ? 'مراجعة الفاتورة' : 'Invoice review'}</small><strong>{vi.id}</strong></div>
                  <StatusBadge status={vi.status} t={t} />
                </div>
                <div className="viewer-review-grid">
                  <div className="wide"><small>{t.supplier}</small><strong>{ar ? vi.supplierAr : vi.supplierEn}</strong></div>
                  <div className="wide"><small>{t.nurseryName}</small><strong>{ar ? vi.nurseryAr : vi.nurseryEn}</strong></div>
                  <div><small>{t.invoiceDate}</small><strong>{vi.date}</strong></div>
                  {invoiceNoteOf(vi, ar) && <div className="wide"><small>{ar ? 'الشهر / الفعالية' : 'Month / activity'}</small><strong>{invoiceNoteOf(vi, ar)}</strong></div>}
                  <div><small>{t.payment}</small><strong>{t[vi.payment]}</strong></div>
                  <div><small>{t.beforeVat}</small><strong>{(Number(vi.total || 0) - Number(vi.vat || 0)).toFixed(2)}</strong></div>
                  <div><small>{t.vat}</small><strong>{Number(vi.vat || 0).toFixed(2)}</strong></div>
                  <div className="wide total"><small>{t.totalAmount}</small><strong>{Number(vi.total || 0).toFixed(2)} AED</strong></div>
                  <div className="wide"><small>{t.trn}</small><strong>{vi.trn || '—'}</strong></div>
                  <div className="wide viewer-edit-link"><button type="button" onClick={() => { const item = vi; closeFullAttachment(); setSelected(item); }}>✎ {ar ? 'تعديل البيانات وسجل الفاتورة' : 'Edit details & history'}</button></div>
                </div>
                {vi.payment === 'card' && (
                  <div className="viewer-review-proof">
                    {vi.receiptDataUrl || vi.receiptPath
                      ? <button type="button" onClick={async () => {
                          if (vi.receiptDataUrl) { showFullAttachment({ dataUrl: vi.receiptDataUrl, name: vi.receiptName || `${vi.id}_receipt`, type: vi.receiptType }); return; }
                          try { const url = await getSignedInvoiceUrl(vi.receiptPath, 900); if (url) showFullAttachment({ dataUrl: url, name: vi.receiptPath.split('/').pop(), type: /\.pdf$/i.test(vi.receiptPath) ? 'application/pdf' : 'image/jpeg' }); } catch (e) { console.error(e); }
                        }}>↗ {ar ? 'عرض إثبات الخصم' : 'View payment proof'}</button>
                      : <span className="missing">{ar ? '⚠ لا يوجد إثبات خصم' : '⚠ No payment proof'}</span>}
                    <button type="button" className="back-to-invoice" onClick={() => openSavedInvoice(vi)}>↺ {ar ? 'عرض الفاتورة' : 'Show invoice'}</button>
                  </div>
                )}
                {vi.returnReason && <div className="viewer-review-reason"><small>{t.currentReturnReason}</small><strong>{vi.returnReason}</strong></div>}
                {!isNursery && (
                  <div className="viewer-review-actions">
                    <button className="primary-action" type="button" disabled={vi.status === 'approved'} onClick={() => approveInvoice(vi)}>✓ {t.approve}</button>
                    <button className="return-button" type="button" disabled={vi.status === 'approved'} onClick={() => openReturnDialog(vi)}>↩ {t.return}</button>
                  </div>
                )}
                {!isNursery && pending.length > 0 && (
                  <button className="viewer-next-invoice" type="button" onClick={() => openSavedInvoice(pending[0])}>
                    {ar ? `الفاتورة التالية بانتظار المراجعة (${pending.length}) ←` : `Next invoice pending review (${pending.length}) →`}
                  </button>
                )}
              </aside>
            )}
            </div>
          </div>
        </div>, document.body
        );
      })()}
    </section>
  );
}
