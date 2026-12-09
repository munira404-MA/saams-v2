import { supabase } from '../supabase';
import { isSameInvoice } from '../utils/invoiceDuplicates';
import { isDeductedInvoice } from '../utils/advanceBalance';

export function isSupabaseConfigured() {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}

function safeFileName(name = 'file') {
  return name.replace(/[^\w.\-]+/g, '_');
}

export async function getCurrentProfile() {
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('*, nurseries(id,name_ar,name_en)')
    .eq('id', authData.user.id)
    .single();
  if (error) throw error;
  return {
    id: data.id,
    username: data.username,
    full_name: data.full_name,
    role: data.role,
    nursery_id: data.nursery_id,
    nursery: data.nurseries?.name_ar || '',
    nursery_en: data.nurseries?.name_en || '',
    permissions: data.permissions || {},
    active: data.active,
    email: data.contact_email || '',
    contact_email: data.contact_email || '',
    job_title_ar: data.job_title_ar || '',
    job_title_en: data.job_title_en || '',
  };
}

export async function signInWithUsername(username, password) {
  const normalized = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (!normalized) throw new Error('INVALID_USERNAME');
  const email = `${normalized}@saams.local`;
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const profile = await getCurrentProfile();
  if (!profile?.active) {
    await supabase.auth.signOut();
    throw new Error('ACCOUNT_DISABLED');
  }
  return profile;
}

export async function signOut() {
  await supabase.auth.signOut();
}

export async function listNurseries() {
  const { data, error } = await supabase
    .from('nurseries')
    .select('id,name_ar,name_en,active')
    .order('name_ar');
  if (error) throw error;
  return data || [];
}

export async function findNurseryByName(name) {
  if (!name) return null;
  const { data, error } = await supabase
    .from('nurseries')
    .select('id,name_ar,name_en')
    .or(`name_ar.eq.${name},name_en.eq.${name}`)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function listInvoices() {
  const rows = [];
  const batchSize = 1000;
  for (let from = 0; ; from += batchSize) {
    const { data, error } = await supabase
      .from('invoices')
      .select(`
        *,
        nurseries(name_ar,name_en),
        advance_allocations(
          id,
          advances(code,name_ar,name_en,status)
        )
      `)
      .order('created_at', { ascending: false })
      .range(from, from + batchSize - 1);
    if (error) throw error;
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < batchSize) break;
  }
  return rows.map((row) => ({
    dbId: row.id,
    id: row.invoice_number,
    nurseryId: row.nursery_id,
    nurseryAr: row.nurseries?.name_ar || '',
    nurseryEn: row.nurseries?.name_en || '',
    advanceAllocationId: row.advance_allocation_id,
    advanceStatus: row.advance_allocations?.advances?.status || null,
    advanceAr: row.advance_allocations?.advances?.name_ar || '',
    advanceEn: row.advance_allocations?.advances?.name_en || '',
    supplierAr: row.supplier_name,
    supplierEn: row.supplier_name,
    date: row.invoice_date || '',
    subtotal: Number(row.subtotal || 0),
    total: Number(row.total_amount || 0),
    vat: Number(row.vat_amount || 0),
    payment: row.payment_method,
    status: row.status,
    trn: row.trn || '',
    returnReason: row.return_reason || '',
    invoiceMonth: row.invoice_month || row.ocr_payload?.invoice_month || '',
    activityName: row.activity_name || row.ocr_payload?.activity_name || '',
    attachmentPath: row.attachment_path || '',
    receiptPath: row.receipt_path || '',
    approvedAt: row.approved_at,
    returnedAt: row.returned_at,
    createdAt: row.created_at,
    ocrPayload: row.ocr_payload || {},
  }));
}

export async function listOpenAdvanceAllocations(nurseryId = null) {
  let query = supabase
    .from('advance_allocations')
    .select(`
      id, nursery_id, allocated,
      nurseries(name_ar,name_en),
      advances!inner(*)
    `)
    .eq('advances.status', 'open');
  if (nurseryId) query = query.eq('nursery_id', nurseryId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

// Phone photos are often 2–5 MB, which made viewing/downloading attachments slow.
// Large photos are resized to a sharp, readable size (long side 2000px, JPEG ~85%) before upload.
// PDFs and small images are uploaded unchanged; any failure falls back to the original file.
export async function compressInvoiceImage(file) {
  try {
    if (!file || !/^image\/(jpeg|jpg|png|webp)$/i.test(file.type || '') || file.size < 700 * 1024) return file;
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    const name = String(file.name || 'image').replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  }
}

export async function uploadInvoiceFile({ nurseryId, invoiceDbId, file: originalFile, kind }) {
  if (!originalFile) return '';
  const file = await compressInvoiceImage(originalFile);
  const path = `${nurseryId}/${invoiceDbId}/${kind}_${Date.now()}_${safeFileName(file.name)}`;
  const { error } = await supabase.storage
    .from('saams-invoices')
    .upload(path, file, { contentType: file.type || undefined, upsert: false, cacheControl: '31536000' });
  if (error) throw error;
  return path;
}

export async function createInvoice(payload, invoiceFile, receiptFile) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const userId = userData?.user?.id || null;
  if (!userId) throw new Error('AUTH_SESSION_MISSING');

  // Resolve the current user's scope from Supabase at save time.
  // Nursery accounts are never allowed to trust a nursery id coming from the UI.
  const { data: liveProfile, error: profileError } = await supabase
    .from('profiles')
    .select('id,role,nursery_id,active,nurseries(id,name_ar,name_en)')
    .eq('id', userId)
    .single();
  if (profileError) throw profileError;
  if (liveProfile?.active === false) throw new Error('ACCOUNT_DISABLED');

  let resolvedNurseryId = payload.nurseryId || null;
  let resolvedAllocationId = payload.advanceAllocationId || null;

  if (liveProfile?.role === 'nursery') {
    resolvedNurseryId = liveProfile.nursery_id || null;
    if (!resolvedNurseryId) throw new Error('NURSERY_SCOPE_MISSING');

    // Validate a chosen allocation against the logged-in nursery.
    if (resolvedAllocationId) {
      const { data: selectedAllocation, error: allocationCheckError } = await supabase
        .from('advance_allocations')
        .select('id,nursery_id,advances!inner(status)')
        .eq('id', resolvedAllocationId)
        .eq('nursery_id', resolvedNurseryId)
        .eq('advances.status', 'open')
        .maybeSingle();
      if (allocationCheckError) throw allocationCheckError;
      if (!selectedAllocation?.id) resolvedAllocationId = null;
    }

    // If the nursery has exactly one open allocation, attach it automatically.
    if (!resolvedAllocationId) {
      const { data: openAllocations, error: openAllocationError } = await supabase
        .from('advance_allocations')
        .select('id,advances!inner(status)')
        .eq('nursery_id', resolvedNurseryId)
        .eq('advances.status', 'open')
        .limit(2);
      if (openAllocationError) throw openAllocationError;
      if ((openAllocations || []).length === 1) {
        resolvedAllocationId = openAllocations[0].id;
      } else if ((openAllocations || []).length === 0) {
        const err = new Error('NO_OPEN_ADVANCE');
        err.code = 'NO_OPEN_ADVANCE';
        throw err;
      } else {
        const err = new Error('MULTIPLE_OPEN_ADVANCES');
        err.code = 'MULTIPLE_OPEN_ADVANCES';
        throw err;
      }
    }
  }

  if (!resolvedNurseryId) throw new Error('NURSERY_NOT_FOUND');

  const normalizedInvoiceNumber = String(payload.id || '').trim();
  const normalizedSupplier = String(payload.supplierAr || payload.supplierEn || '').trim();

  // Duplicate = same supplier + invoice number + invoice date + total amount (all four).
  // Same supplier or same date alone is allowed. The database index (20_INVOICE_DUPLICATE_RULE.sql)
  // is the final guard; this check gives the user a clear message first.
  if (normalizedInvoiceNumber && normalizedSupplier) {
    const invoiceDate = normalizeDate(payload.date);
    const total = Number(payload.total || 0);
    let candidates = supabase
      .from('invoices')
      .select('id,invoice_number,supplier_name,invoice_date,total_amount')
      .eq('total_amount', total)
      .limit(200);
    candidates = invoiceDate ? candidates.eq('invoice_date', invoiceDate) : candidates.is('invoice_date', null);
    const { data: sameDateAndAmount, error: duplicateCheckError } = await candidates;
    if (duplicateCheckError) throw duplicateCheckError;
    // The same supplier may be stored in Arabic or English (older invoices were read in English),
    // so compare every name the invoice carries.
    const names = [...new Set([normalizedSupplier, payload.supplierEn, payload.ocrPayload?.supplier_name_en, payload.ocrPayload?.supplier_name].map((v) => String(v || '').trim()).filter(Boolean))];
    const existingInvoice = (sameDateAndAmount || []).find((row) => names.some((name) => isSameInvoice(
      { supplier: name, number: normalizedInvoiceNumber, date: invoiceDate, total },
      { supplier: row.supplier_name, number: row.invoice_number, date: row.invoice_date, total: row.total_amount },
    )));
    if (existingInvoice?.id) {
      const err = new Error('DUPLICATE_INVOICE');
      err.code = 'DUPLICATE_INVOICE';
      err.existingInvoiceId = existingInvoice.id;
      throw err;
    }
  }

  const insertPayload = {
    invoice_number: normalizedInvoiceNumber,
    nursery_id: resolvedNurseryId,
    advance_allocation_id: resolvedAllocationId,
    supplier_name: normalizedSupplier,
    invoice_date: normalizeDate(payload.date),
    subtotal: Number(payload.subtotal || Math.max(0, Number(payload.total || 0) - Number(payload.vat || 0))),
    vat_amount: Number(payload.vat || 0),
    total_amount: Number(payload.total || 0),
    trn: payload.trn || null,
    payment_method: payload.payment || 'cash',
    status: payload.status || 'review',
    ocr_payload: payload.ocrPayload || {},
    uploaded_by: userId,
    // Compatibility with existing SAAMS databases where created_by is required.
    created_by: userId,
    // Which month / which activity the invoice is for (22_OPEN_ADVANCE_AND_INVOICE_MONTH.sql).
    ...(payload.invoiceMonth ? { invoice_month: payload.invoiceMonth } : {}),
    ...(payload.activityName ? { activity_name: payload.activityName } : {}),
  };

  let { data, error } = await supabase
    .from('invoices')
    .insert(insertPayload)
    .select('id')
    .single();
  if (error && (error.code === 'PGRST204' || error.code === '42703') && /invoice_month|activity_name/.test(String(error.message || ''))) {
    // Database without file 22 yet: save the invoice anyway (month/activity kept in ocr_payload).
    const { invoice_month, activity_name, ...legacy } = insertPayload;
    legacy.ocr_payload = { ...(legacy.ocr_payload || {}), invoice_month: invoice_month || null, activity_name: activity_name || null };
    ({ data, error } = await supabase.from('invoices').insert(legacy).select('id').single());
  }
  if (error) throw error;

  let attachmentPath = '';
  let receiptPath = '';
  try {
    attachmentPath = await uploadInvoiceFile({
      nurseryId: resolvedNurseryId,
      invoiceDbId: data.id,
      file: invoiceFile,
      kind: 'invoice',
    });
    receiptPath = await uploadInvoiceFile({
      nurseryId: resolvedNurseryId,
      invoiceDbId: data.id,
      file: receiptFile,
      kind: 'receipt',
    });
    if (attachmentPath || receiptPath) {
      const { error: updateError } = await supabase
        .from('invoices')
        .update({ attachment_path: attachmentPath || null, receipt_path: receiptPath || null })
        .eq('id', data.id);
      if (updateError) throw updateError;
    }
  } catch (fileError) {
    console.error('Invoice file upload failed:', fileError);
  }
  return { dbId: data.id, attachmentPath, receiptPath };
}

export async function updateInvoiceStatus(invoice, status, reason = '') {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData?.user?.id || null;
  const now = new Date().toISOString();
  const patch = { status, return_reason: reason || null };
  if (status === 'approved') {
    patch.approved_by = userId;
    patch.approved_at = now;
    patch.returned_by = null;
    patch.returned_at = null;
  }
  if (status === 'returned' || status === 'rejected') {
    patch.returned_by = userId;
    patch.returned_at = now;
    // A returned invoice is no longer approved.
    patch.approved_by = null;
    patch.approved_at = null;
  }
  const query = supabase.from('invoices').update(patch);
  const { error } = invoice.dbId
    ? await query.eq('id', invoice.dbId)
    : await query.eq('invoice_number', invoice.id).eq('nursery_id', invoice.nurseryId);
  if (error) throw error;
  return now;
}

// Correct the total amount when the OCR read it wrongly (amount before VAT follows: total − VAT).
export async function updateInvoiceTotal(invoiceDbId, total, vat = 0) {
  const value = Math.round(Number(total) * 100) / 100;
  if (!invoiceDbId || !Number.isFinite(value) || value <= 0) throw new Error('INVALID_TOTAL');
  const vatValue = Math.max(0, Math.min(Number(vat) || 0, value));
  const patch = { total_amount: value, amount_before_vat: Math.round((value - vatValue) * 100) / 100 };
  let { data, error } = await supabase.from('invoices').update(patch).eq('id', invoiceDbId).select('id,total_amount');
  if (error && (error.code === 'PGRST204' || error.code === '42703') && /amount_before_vat/.test(error.message || '')) {
    ({ data, error } = await supabase.from('invoices').update({ total_amount: value }).eq('id', invoiceDbId).select('id,total_amount'));
  }
  if (error) throw error;
  if (!data || !data.length) throw new Error('INVOICE_DATE_LOCKED');
  return Number(data[0].total_amount);
}

// Correct the invoice number when the OCR read it wrongly.
export async function updateInvoiceNumber(invoiceDbId, invoiceNumber) {
  const value = String(invoiceNumber || '').replace(/\s+/g, ' ').trim();
  if (!invoiceDbId || !value) throw new Error('INVALID_INVOICE_NUMBER');
  const { data, error } = await supabase.from('invoices').update({ invoice_number: value }).eq('id', invoiceDbId).select('id,invoice_number');
  if (error) throw error;
  if (!data || !data.length) throw new Error('INVOICE_DATE_LOCKED');
  return data[0].invoice_number;
}

// Correct the supplier name when the OCR read it wrongly.
export async function updateInvoiceSupplier(invoiceDbId, supplierName) {
  const value = String(supplierName || '').replace(/\s+/g, ' ').trim();
  if (!invoiceDbId || !value) throw new Error('INVALID_SUPPLIER');
  const { data, error } = await supabase.from('invoices').update({ supplier_name: value }).eq('id', invoiceDbId).select('id,supplier_name');
  if (error) throw error;
  if (!data || !data.length) throw new Error('INVOICE_DATE_LOCKED');
  return data[0].supplier_name;
}

// Correct the invoice date (e.g. a handwritten invoice the OCR read wrongly).
export async function updateInvoiceDate(invoiceDbId, date) {
  const value = normalizeDate(date);
  if (!invoiceDbId || !value) throw new Error('INVALID_DATE');
  const { data, error } = await supabase.from('invoices').update({ invoice_date: value }).eq('id', invoiceDbId).select('id,invoice_date');
  if (error) throw error;
  if (!data || !data.length) throw new Error('INVOICE_DATE_LOCKED');
  return data[0].invoice_date;
}

export async function deleteInvoice(invoiceDbId) {
  if (!invoiceDbId) throw new Error('INVOICE_NOT_FOUND');
  const { error } = await supabase.rpc('delete_saams_invoice', { p_invoice_id: invoiceDbId });
  if (error) throw error;
}

export async function getSignedInvoiceUrl(path, expiresIn = 900, options = undefined) {
  if (!path) return '';
  const { data, error } = await supabase.storage
    .from('saams-invoices')
    .createSignedUrl(path, expiresIn, options);
  if (error) throw error;
  return data?.signedUrl || '';
}

// Open-advance balance of one nursery, with the V18 rule (review + approved are deducted).
export async function getNurseryOpenBalance(nurseryId) {
  if (!nurseryId) return null;
  const { data, error } = await supabase
    .from('advance_allocations')
    .select('id,allocated,advances!inner(*),invoices(total_amount,status)')
    .eq('nursery_id', nurseryId)
    .eq('advances.status', 'open');
  if (error) throw error;
  // Open-amount advances (سلفة مفتوحة) have no limit, so they have no «remaining».
  const rows = (data || []).filter((row) => !row.advances?.is_open_amount);
  if (!rows.length) return null;
  let allocated = 0, deducted = 0;
  for (const row of rows) {
    allocated += Number(row.allocated || 0);
    for (const inv of row.invoices || []) if (isDeductedInvoice(inv.status)) deducted += Number(inv.total_amount || 0);
  }
  return { allocated, deducted, remaining: allocated - deducted, names: rows.map((r) => r.advances?.name_ar || r.advances?.name_en).filter(Boolean) };
}

// Nurseries whose deducted invoices exceed their allocation in an OPEN advance (for administration alerts).
export async function listOverBudgetAllocations() {
  const { data, error } = await supabase
    .from('advance_allocations')
    .select('id,allocated,nurseries(name_ar,name_en),advances!inner(*),invoices(total_amount,status)')
    .eq('advances.status', 'open');
  if (error) throw error;
  return (data || []).filter((row) => !row.advances?.is_open_amount).map((row) => {
    let deducted = 0;
    for (const inv of row.invoices || []) if (isDeductedInvoice(inv.status)) deducted += Number(inv.total_amount || 0);
    return { nurseryAr: row.nurseries?.name_ar || '', nurseryEn: row.nurseries?.name_en || '', advance: row.advances?.name_ar || '', allocated: Number(row.allocated || 0), deducted, over: deducted - Number(row.allocated || 0) };
  }).filter((x) => x.over > 0.004).sort((a, b) => b.over - a.over);
}

export async function listAdvances() {
  const { data, error } = await supabase
    .from('advances')
    .select(`
      *,
      advance_allocations(
        id, nursery_id, allocated,
        nurseries(name_ar,name_en),
        invoices(invoice_number,supplier_name,invoice_date,total_amount,status,created_at)
      )
    `)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => ({
    dbId: row.id,
    id: row.code,
    nameAr: row.name_ar,
    nameEn: row.name_en || row.name_ar,
    type: row.advance_type,
    from: row.date_from,
    to: row.date_to,
    status: row.status,
    openAmount: row.is_open_amount === true,
    allocations: (row.advance_allocations || []).map((allocation) => {
      const allInvoices = (allocation.invoices || []).map((invoice) => ({
        no: invoice.invoice_number,
        supplierAr: invoice.supplier_name,
        supplierEn: invoice.supplier_name,
        date: invoice.invoice_date,
        amount: Number(invoice.total_amount || 0),
        status: invoice.status || 'review',
        createdAt: invoice.created_at || '',
      }));
      return {
        dbId: allocation.id,
        nurseryId: allocation.nursery_id,
        nurseryAr: allocation.nurseries?.name_ar || '',
        nurseryEn: allocation.nurseries?.name_en || '',
        allocated: Number(allocation.allocated || 0),
        allInvoices,
        // Deducted from the balance: under review + approved (returned/rejected give the amount back).
        invoices: allInvoices.filter((invoice) => isDeductedInvoice(invoice.status)),
      };
    }),
  }));
}

function bumpAdvanceCode(code, step) {
  const m = String(code || '').match(/^(.*?)(\d+)$/);
  if (!m) return `${code || 'ADV'}-${step}`;
  return `${m[1]}${String(Number(m[2]) + step).padStart(m[2].length, '0')}`;
}

export async function createAdvance(payload) {
  const { data: userData } = await supabase.auth.getUser();
  // The code is unique in the database: if it is already taken (e.g. after a deleted advance), try the next number.
  let advance = null;
  let error = null;
  for (let step = 0; step < 40; step += 1) {
    const code = step ? bumpAdvanceCode(payload.id, step) : payload.id;
    ({ data: advance, error } = await supabase
    .from('advances')
    .insert({
      code,
      name_ar: payload.nameAr,
      name_en: payload.nameEn,
      advance_type: payload.type,
      date_from: payload.from || null,
      date_to: payload.to || null,
      status: payload.status,
      created_by: userData?.user?.id || null,
      ...(payload.openAmount ? { is_open_amount: true } : {}),
    })
    .select('id')
    .single());
    if (!error) { payload.id = code; break; }
    if (error.code !== '23505' || !/code/i.test(`${error.message} ${error.details}`)) break;
  }
  if (error) throw error;

  const allocations = payload.allocations.map((row) => ({
    advance_id: advance.id,
    nursery_id: row.nurseryId,
    allocated: Number(row.allocated || 0),
  }));
  const { error: allocationError } = await supabase
    .from('advance_allocations')
    .insert(allocations);
  if (allocationError) {
    // Do not leave an advance without nurseries behind.
    await supabase.from('advances').delete().eq('id', advance.id);
    throw allocationError;
  }
  return advance.id;
}

// Add nurseries to an advance that is already open (system administrator, from the advance details).
export async function addAdvanceNurseries(advanceDbId, rows) {
  if (!advanceDbId || !rows?.length) throw new Error('NOTHING_TO_ADD');
  const payload = rows.map((row) => ({ advance_id: advanceDbId, nursery_id: row.nurseryId, allocated: Math.max(0, Math.round(Number(row.allocated || 0) * 100) / 100) }));
  const { data, error } = await supabase.from('advance_allocations').insert(payload).select('id,nursery_id,allocated');
  if (error) throw error;
  return data || [];
}

// Change one nursery's allocated amount (system administrator only, from the advance details).
export async function updateAllocationAmount(allocationDbId, amount) {
  if (!allocationDbId) throw new Error('ALLOCATION_NOT_FOUND');
  const value = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(value) || value < 0) throw new Error('INVALID_AMOUNT');
  const { data, error } = await supabase.from('advance_allocations').update({ allocated: value }).eq('id', allocationDbId).select('id,allocated');
  if (error) throw error;
  if (!data || !data.length) throw new Error('ALLOCATION_UPDATE_BLOCKED');
  return value;
}

export async function toggleAdvanceStatus(advance, status) {
  const query = supabase.from('advances').update({ status });
  const { error } = advance.dbId
    ? await query.eq('id', advance.dbId)
    : await query.eq('code', advance.id);
  if (error) throw error;
}


export async function deleteAdvance(advance) {
  let advanceId = advance?.dbId || null;
  if (!advanceId && advance?.id) {
    const { data, error } = await supabase
      .from('advances')
      .select('id')
      .eq('code', advance.id)
      .maybeSingle();
    if (error) throw error;
    advanceId = data?.id || null;
  }
  if (!advanceId) throw new Error('ADVANCE_NOT_FOUND');

  const { data: allocations, error: allocationsError } = await supabase
    .from('advance_allocations')
    .select('id')
    .eq('advance_id', advanceId);
  if (allocationsError) throw allocationsError;

  const allocationIds = (allocations || []).map((row) => row.id);
  if (allocationIds.length) {
    const { count, error: invoiceError } = await supabase
      .from('invoices')
      .select('id', { count: 'exact', head: true })
      .in('advance_allocation_id', allocationIds);
    if (invoiceError) throw invoiceError;
    if (Number(count || 0) > 0) {
      const error = new Error('ADVANCE_HAS_INVOICES');
      error.code = 'ADVANCE_HAS_INVOICES';
      error.invoiceCount = Number(count || 0);
      throw error;
    }
  }

  const { error } = await supabase.from('advances').delete().eq('id', advanceId);
  if (error) throw error;
}

let nurseryIdCache = null;
async function nurseryIdByName(name) {
  const key = String(name || '').trim();
  if (!key) return null;
  if (!nurseryIdCache) {
    const { data, error } = await supabase.from('nurseries').select('id,name_ar,name_en');
    if (error) return null;
    nurseryIdCache = new Map();
    for (const row of data || []) {
      if (row.name_ar) nurseryIdCache.set(String(row.name_ar).trim(), row.id);
      if (row.name_en) nurseryIdCache.set(String(row.name_en).trim(), row.id);
    }
  }
  return nurseryIdCache.get(key) || null;
}

export async function writeAuditLog(payload) {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) return;
  // Tag the row with the nursery the action is ABOUT (not only the actor's nursery),
  // so an approval/rejection/new asset by the administration appears in that nursery's activity.
  const nurseryId = payload.nurseryId
    || await nurseryIdByName(payload.nurseryName).catch(() => null)
    || payload.fallbackNurseryId
    || null;
  const { error } = await supabase.from('audit_logs').insert({
    user_id: userData.user.id,
    nursery_id: nurseryId,
    screen: payload.screen,
    action: payload.action,
    action_type: payload.actionType,
    entity_type: payload.entityType || null,
    entity_id: payload.entityId || null,
    details: payload.details || null,
    reason: payload.reason || null,
    before_data: payload.before || null,
    after_data: payload.after || null,
  });
  if (error) console.error('Audit insert failed:', error);
}


export async function listAllAssets(nurseryId = null) {
  const rows = [];
  const batchSize = 1000;
  for (let from = 0; ; from += batchSize) {
    let query = supabase
      .from('assets')
      .select('id,barcode,central_finance_barcode,name_ar,name_en,category_ar,category_en,nursery_id,status,notes,created_at,updated_at,nurseries(name_ar,name_en)')
      .order('created_at', { ascending: false })
      .range(from, from + batchSize - 1);
    if (nurseryId) query = query.eq('nursery_id', nurseryId);
    const { data, error } = await query;
    if (error) throw error;
    const batch = data || [];
    rows.push(...batch.map((row) => ({
      dbId: row.id,
      id: row.barcode,
      barcode: row.barcode,
      centralBarcode: row.central_finance_barcode || '',
      nameAr: row.name_ar || '',
      nameEn: row.name_en || row.name_ar || '',
      categoryAr: row.category_ar || '',
      categoryEn: row.category_en || row.category_ar || '',
      nurseryId: row.nursery_id,
      nurseryAr: row.nurseries?.name_ar || '',
      nurseryEn: row.nurseries?.name_en || '',
      status: row.status || 'active',
      notes: row.notes || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })));
    if (batch.length < batchSize) break;
  }
  return rows;
}

export async function listAuditLogs({ nurseryId = null, limit = 200 } = {}) {
  let query = supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (nurseryId) query = query.eq('nursery_id', nurseryId);
  const { data, error } = await query;
  if (error) throw error;

  const userIds = [...new Set((data || []).map((row) => row.user_id).filter(Boolean))];
  const nurseryIds = [...new Set((data || []).map((row) => row.nursery_id).filter(Boolean))];
  const [profilesResult, nurseriesResult] = await Promise.all([
    userIds.length ? supabase.from('profiles').select('id,full_name,username').in('id', userIds) : Promise.resolve({ data: [] }),
    nurseryIds.length ? supabase.from('nurseries').select('id,name_ar,name_en').in('id', nurseryIds) : Promise.resolve({ data: [] }),
  ]);
  const profileMap = new Map((profilesResult.data || []).map((row) => [row.id, row]));
  const nurseryMap = new Map((nurseriesResult.data || []).map((row) => [row.id, row]));
  return (data || []).map((row) => {
    const created = row.created_at ? new Date(row.created_at) : new Date();
    const user = profileMap.get(row.user_id);
    const nursery = nurseryMap.get(row.nursery_id);
    return {
      id: row.id,
      createdAt: row.created_at,
      date: created.toLocaleDateString('ar-AE'),
      time: created.toLocaleTimeString('ar-AE', { hour: '2-digit', minute: '2-digit' }),
      userId: row.user_id || '',
      user: user?.full_name || user?.username || 'المستخدم',
      username: user?.username || '',
      nurseryId: row.nursery_id || '',
      nursery: nursery?.name_ar || nursery?.name_en || '',
      screen: row.screen || '',
      action: row.action || '',
      actionType: row.action_type || 'update',
      entityType: row.entity_type || '',
      entityId: row.entity_id || '',
      details: row.details || '',
      reason: row.reason || '',
      before: row.before_data || null,
      after: row.after_data || null,
    };
  });
}

function fileMime(path = '') {
  const p = String(path).toLowerCase();
  if (p.endsWith('.pdf')) return 'application/pdf';
  if (/\.(jpe?g)$/.test(p)) return 'image/jpeg';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.webp')) return 'image/webp';
  if (/\.(heic|heif)$/.test(p)) return 'image/heic';
  return 'image/*';
}

export async function listAttachmentIndex(nurseryId = null) {
  const rows = [];
  const batchSize = 1000;
  for (let from = 0; ; from += batchSize) {
    let query = supabase
      .from('invoices')
      .select('id,invoice_number,supplier_name,nursery_id,status,attachment_path,receipt_path,created_at,nurseries(name_ar,name_en),advance_allocations(advances(name_ar,name_en))')
      .order('created_at', { ascending: false })
      .range(from, from + batchSize - 1);
    if (nurseryId) query = query.eq('nursery_id', nurseryId);
    const { data, error } = await query;
    if (error) throw error;
    const batch = data || [];
    for (const row of batch) {
      const nurseryAr = row.nurseries?.name_ar || '';
      const nurseryEn = row.nurseries?.name_en || '';
      const base = {
        entityType: 'invoice',
        entityId: row.invoice_number || row.id,
        dbId: row.id,
        nurseryId: row.nursery_id,
        nursery: nurseryAr || nurseryEn,
        nurseryAr,
        nurseryEn,
        supplier: row.supplier_name || '',
        status: row.status || 'review',
        advanceAr: row.advance_allocations?.advances?.name_ar || '',
        advanceEn: row.advance_allocations?.advances?.name_en || '',
        createdAt: row.created_at,
      };
      if (row.attachment_path) rows.push({
        ...base, id: `db-invoice-${row.id}`, kind: 'invoice', path: row.attachment_path,
        name: row.attachment_path.split('/').pop() || `${row.invoice_number || row.id}.pdf`,
        mime: fileMime(row.attachment_path),
        source: 'database',
      });
      if (row.receipt_path) rows.push({
        ...base, id: `db-receipt-${row.id}`, kind: 'receipt', path: row.receipt_path,
        name: row.receipt_path.split('/').pop() || `${row.invoice_number || row.id}_receipt`,
        mime: fileMime(row.receipt_path),
        source: 'database',
      });
    }
    if (batch.length < batchSize) break;
  }
  return rows;
}

export function normalizeDate(value) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parts = String(value).split(/[\/.-]/);
  if (parts.length === 3) {
    if (parts[0].length === 4) return `${parts[0]}-${parts[1].padStart(2,'0')}-${parts[2].padStart(2,'0')}`;
    return `${parts[2]}-${parts[1].padStart(2,'0')}-${parts[0].padStart(2,'0')}`;
  }
  return null;
}
