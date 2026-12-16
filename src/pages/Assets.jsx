import PageJump from '../components/PageJump';
import { assetCategoryLabel } from '../utils/assetCategories';
import { recordAudit, loadAuditLog } from '../utils/audit';
import AssetOfficialDocument from '../components/AssetOfficialDocument';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../supabase';
import * as XLSX from 'xlsx';
import { translateAssetName } from '../utils/assetTranslations';
import { REGISTER_COLUMNS, REGISTER_DB_COLUMNS, REGISTER_SELECT_OPTIONS, SUB_CATEGORY_SUGGESTIONS, canSeeFullRegister, dbRowToRegister, registerValue, parseRegisterSheet, registerInputToDb, registerDbToInput } from '../utils/assetRegister';

const ASSETS = [];

const NURSERIES_AR=['الرحمانية الجديدة','مركز اللؤلؤية للطفولة المبكرة','مركز السيوح للطفولة المبكرة','واسط 2','مركز الرحمانية للطفولة المبكرة','البديع','اللية','القليعة','مركز البستان للطفولة المبكرة','مركز كلباء للطفولة المبكرة','الغيل','الطيبة','الحرس الأميري','الحمرية','المدينة الباسمة','الشرطي الصغير','الثميد','سهيلة','سهيلة الجديدة','البرير','مليحة','القادسية','دبا الحصن','السياقة','الشارقة النموذجية','مغيدر','الشيماء','المستقبل','غرفتي الصغيرة','جميلة','الباحثة','النحوة','جامعة خورفكان','جامعة كلباء','وادي الحلو','شيص'];
const NURSERIES_EN=['New Al Rahmaniya','Al Luluya Early Childhood Center','Al Suyoh Early Childhood Center','Wasit 2','Al Rahmaniya Early Childhood Center','Al Badie','Al Layyah','Al Qulayaa','Al Bustan Early Childhood Center','Kalba Early Childhood Center','Al Ghail','Al Taybah','Amiri Guard','Al Hamriyah','Al Madina Al Basma','Little Policeman','Al Thameed','Suhaila','New Suhaila','Al Brayer','Mleiha','Al Qadisiyah','Dibba Al Hisn','Driving Nursery','Sharjah Model Nursery','Mughaider','Al Shaimaa','Al Mustaqbal','My Little Room','Jameela','Al Bahitha','Al Nahwa','University of Khorfakkan','University of Kalba','Wadi Al Helo','Shees'];
const NURSERY_EN_BY_AR=Object.fromEntries(NURSERIES_AR.map((name,index)=>[name,NURSERIES_EN[index]]));
function hasArabic(value){return /[\u0600-\u06FF]/.test(String(value||''))}
function englishNursery(value){return NURSERY_EN_BY_AR[String(value||'').trim()]||value||''}
function englishCategory(value){return assetCategoryLabel('',value,'en')}
function categoryLabel(asset,ar){return assetCategoryLabel(asset.categoryAr,asset.categoryEn,ar?'ar':'en')}

const EXTRA_TRANSFER_DESTINATIONS_AR=['المخزن','المبنى الرئيسي'];
const EXTRA_TRANSFER_DESTINATIONS_EN=['Warehouse','Main Building'];


const COPY={
 ar:{title:'إدارة الأصول',sub:'سجل الأصول وطلبات النقل والفائض والإسقاط في شاشة موحدة.',admin:'الإدارة',nursery:'الحضانة',add:'إضافة أصل',register:'سجل الأصول',requests:'طلبات الأصول',transfer:'طلب نقل',surplus:'طلب فائض',disposal:'طلب إسقاط',barcode:'الباركود الداخلي',centralBarcode:'باركود المالية المركزية',asset:'اسم الأصل',from:'من',to:'إلى',reason:'السبب',scan:'تصوير الباركود',upload:'رفع صورة الباركود',manual:'أو أدخلي الرقم يدويًا',lookup:'البحث عن الأصل',found:'تم التعرف على الأصل',notFound:'لم يتم العثور على أصل بهذا الباركود',submit:'إرسال الطلب',cancel:'إلغاء',status:'الحالة',date:'التاريخ',type:'نوع الطلب',pending:'قيد الاعتماد',approved:'معتمد',returned:'معاد',rejected:'مرفوض',approve:'اعتماد',reject:'رفض',actions:'الإجراءات',rejectionReason:'سبب الرفض',confirmReject:'تأكيد الرفض',previewNursery:'معاينة طلبات الحضانة',exitPreview:'العودة لوضع الإدارة',viewRequest:'عرض الطلب',all:'الكل',category:'التصنيف',location:'الموقع الحالي',save:'حفظ الأصل',assetName:'اسم الأصل',choose:'اختاري',notes:'ملاحظات',cameraHint:'وجهي الكاميرا على الباركود حتى تتم قراءته تلقائيًا.',cameraUnsupported:'المتصفح لا يدعم قراءة الباركود مباشرة. استخدمي رفع الصورة أو اكتبي الرقم.',closeCamera:'إغلاق الكاميرا',requestSent:'تم إرسال الطلب بنجاح',assetSaved:'تمت إضافة الأصل بنجاح',adminOnly:'إضافة الأصول متاحة للإدارة فقط',destinationNotNeeded:'الفائض لا يحتاج تحديد جهة مستلمة.',disposalHint:'أرفقي سبب الإسقاط بشكل واضح ليتم عرضه على الإدارة.',surplusHint:'حددي سبب اعتبار الأصل فائضًا، ولن يظهر حقل «إلى».',transferHint:'حددي الحضانة المنقول منها وإليها مع سبب النقل.',edit:'تعديل',delete:'حذف',editAsset:'تعديل الأصل',deleteConfirm:'هل أنتِ متأكدة من حذف هذا الأصل؟ لا يمكن التراجع عن الحذف.',assetUpdated:'تم تحديث الأصل بنجاح',assetDeleted:'تم حذف الأصل بنجاح',duplicateBarcode:'هذا الأصل مسجل مسبقًا في النظام',duplicateBarcodeDetail:'الموقع الحالي',duplicateBarcodeBlocked:'لا يمكن حفظ أصل جديد إذا كان أي من الباركودين مسجلاً مسبقًا',excelTemplate:'تحميل قالب Excel',excelUpload:'رفع Excel',excelReading:'جاري قراءة الملف...',excelBadFile:'تعذر قراءة ملف Excel. تأكدي من استخدام القالب المعتمد.',excelMissingHeaders:'أعمدة ملف Excel غير مطابقة للقالب المعتمد.',excelNoRows:'لا توجد أصول مكتملة في الملف.',excelConfirm:'سيتم فحص الملف وحفظ الأصول الصحيحة فقط. هل تريدين المتابعة؟',excelDone:'اكتمل رفع الأصول من Excel',excelTemplateMade:'تم تنزيل قالب Excel المعتمد',excelParsed:'تمت قراءة ملف Excel بنجاح',excelDbError:'تمت قراءة Excel لكن تعذر الاتصال ببيانات الأصول'},
 en:{title:'Asset Management',sub:'A unified register for asset transfers, surplus, and disposal requests.',admin:'Administration',nursery:'Nursery',add:'Add Asset',register:'Asset Register',requests:'Asset Requests',transfer:'Transfer Request',surplus:'Surplus Request',disposal:'Disposal Request',barcode:'Internal Barcode',centralBarcode:'Central Finance Barcode',asset:'Asset Name',from:'From',to:'To',reason:'Reason',scan:'Scan Barcode',upload:'Upload Barcode Image',manual:'or enter the number manually',lookup:'Find Asset',found:'Asset identified',notFound:'No asset found for this barcode',submit:'Submit Request',cancel:'Cancel',status:'Status',date:'Date',type:'Request Type',pending:'Pending Approval',approved:'Approved',returned:'Returned',rejected:'Rejected',approve:'Approve',reject:'Reject',actions:'Actions',rejectionReason:'Rejection Reason',confirmReject:'Confirm Rejection',previewNursery:'Preview Nursery Requests',exitPreview:'Back to Admin Mode',viewRequest:'View Request',all:'All',category:'Category',location:'Current Location',save:'Save Asset',assetName:'Asset Name',choose:'Choose',notes:'Notes',cameraHint:'Point the camera at the barcode to scan it automatically.',cameraUnsupported:'Barcode scanning is not supported by this browser. Upload an image or enter the number manually.',closeCamera:'Close Camera',requestSent:'Request submitted successfully',assetSaved:'Asset added successfully',adminOnly:'Only administration can add assets',destinationNotNeeded:'Surplus requests do not require a destination.',disposalHint:'Provide a clear disposal reason for administration review.',surplusHint:'Explain why the asset is surplus. The “To” field is not required.',transferHint:'Select the source and destination nurseries and state the transfer reason.',edit:'Edit',delete:'Delete',editAsset:'Edit Asset',deleteConfirm:'Are you sure you want to delete this asset? This action cannot be undone.',assetUpdated:'Asset updated successfully',assetDeleted:'Asset deleted successfully',duplicateBarcode:'This asset is already registered in the system',duplicateBarcodeDetail:'Current location',duplicateBarcodeBlocked:'A new asset cannot be saved if either barcode is already registered',excelTemplate:'Download Excel Template',excelUpload:'Upload Excel',excelReading:'Reading file...',excelBadFile:'Could not read the Excel file. Please use the approved template.',excelMissingHeaders:'Excel columns do not match the approved template.',excelNoRows:'No complete asset rows were found.',excelConfirm:'The file will be validated and only valid assets will be saved. Continue?',excelDone:'Excel asset import completed',excelTemplateMade:'Approved Excel template downloaded',excelParsed:'Excel file read successfully',excelDbError:'Excel was read, but asset data could not be loaded'}
};

function assetLabel(a,ar){
 if(ar)return a.nameAr||a.nameEn||'';
 return translateAssetName(a.nameEn,a.nameAr);
}
function nurseryLabel(a,ar){if(ar)return a.nurseryAr;const value=a.nurseryEn||a.nurseryAr;return hasArabic(value)?englishNursery(a.nurseryAr||value):value}
function normalizeBarcode(value){return String(value||'').trim().replace(/\s+/g,'').toLowerCase()}

const NURSERY_IMPORT_ALIASES={
 'اللؤلؤية':'مركز اللؤلؤية للطفولة المبكرة',
 'السيوح':'مركز السيوح للطفولة المبكرة',
 'الرحمانية':'مركز الرحمانية للطفولة المبكرة',
 'البستان':'مركز البستان للطفولة المبكرة',
 'كلباء':'مركز كلباء للطفولة المبكرة',
 'الساف':'الغيل'
};
function normalizeNurseryForImport(value){
 let name=String(value||'').replace(/[ًٌٍَُِّْـ]/g,'').replace(/\s+/g,' ').trim();
 name=name.replace(/^حضانة\s+/,'').trim();
 return NURSERY_IMPORT_ALIASES[name]||name;
}

function rebuildAssetsFromAudit(){
 const logs=loadAuditLog().filter(x=>x.entityType==='asset').slice().reverse();
 const byBarcode=new Map();
 for(const row of logs){
  const key=normalizeBarcode(row.entityId||row.after?.barcode||row.before?.barcode);
  if(!key) continue;
  if(row.actionType==='delete'){byBarcode.delete(key);continue}
  const src=row.after||row.before;
  if(src?.barcode) byBarcode.set(key,{...src});
 }
 return [...byBarcode.values()];
}

function dbAssetToUi(row){
 const n=Array.isArray(row.nurseries)?row.nurseries[0]:row.nurseries;
 return {id:row.id,barcode:row.barcode||'',centralBarcode:row.central_finance_barcode||'',nameAr:row.name_ar||row.name_en||'',nameEn:row.name_en||row.name_ar||'',nurseryId:row.nursery_id||null,nurseryAr:n?.name_ar||row.location_name_ar||row.location_name_en||'',nurseryEn:n?.name_en||row.location_name_en||row.location_name_ar||'',categoryAr:row.category_ar||row.category_en||'',categoryEn:row.category_en||row.category_ar||'',status:row.status||'active',notes:row.notes||'',createdAt:row.created_at||'',isNewAsset:row.is_new_asset===true,register:dbRowToRegister(row),registerUpdatedAt:row.register_updated_at||null};
}
const NEW_ASSET_DAYS=30;
// «جديد» only for assets the authorised employee marked as a NEW acquisition when adding them.
function isNewAsset(a){if(!a?.isNewAsset||!a?.createdAt)return false;const t=new Date(a.createdAt).getTime();return Number.isFinite(t)&&Date.now()-t<=NEW_ASSET_DAYS*24*60*60*1000}

async function fetchAllAssetRows({withRegister=false}={}){
 const pageSize=1000;
 let from=0;
 let all=[];
 let supportsCentralBarcode=true, supportsNewFlag=true, supportsLocation=true, supportsRegister=withRegister;
 const columns=()=>['id','barcode',supportsCentralBarcode&&'central_finance_barcode','name_ar','name_en','category_ar','category_en','nursery_id',supportsLocation&&'location_type,location_name_ar,location_name_en','status','notes','created_at',supportsNewFlag&&'is_new_asset',supportsRegister&&[...REGISTER_DB_COLUMNS,'register_updated_at'].join(','),'nurseries(name_ar,name_en)'].filter(Boolean).join(',');
 while(true){
  let response;
  for(let attempt=0;attempt<4;attempt++){
   response=await supabase.from('assets').select(columns()).order('created_at',{ascending:false}).range(from,from+pageSize-1);
   if(!response.error||response.error.code!=='42703')break;
   const missing=String(response.error.message||'');
   if(supportsRegister&&REGISTER_DB_COLUMNS.concat('register_updated_at').some(c=>missing.includes(c))) supportsRegister=false;
   else if(missing.includes('is_new_asset')&&supportsNewFlag) supportsNewFlag=false;
   else if(missing.includes('central_finance_barcode')&&supportsCentralBarcode) supportsCentralBarcode=false;
   else if(missing.includes('location_')&&supportsLocation) supportsLocation=false;
   else if(supportsRegister) supportsRegister=false;
   else if(supportsNewFlag) supportsNewFlag=false;
   else if(supportsLocation) supportsLocation=false;
   else break;
  }
  if(response.error)return {data:null,error:response.error,supportsCentralBarcode,supportsNewFlag,supportsRegister};
  const rows=(response.data||[]).map(r=>({...r,central_finance_barcode:supportsCentralBarcode?r.central_finance_barcode:null,is_new_asset:supportsNewFlag?r.is_new_asset:false}));
  all=all.concat(rows);
  if(rows.length<pageSize)break;
  from+=pageSize;
 }
 return {data:all,error:null,supportsCentralBarcode,supportsNewFlag,supportsRegister};
}

function registerPayloadFrom(reg){
 const out={};
 for(const c of REGISTER_COLUMNS) out[c.db]=registerInputToDb(c.key,reg?.[c.key]);
 out.register_updated_at=new Date().toISOString();
 return out;
}
function hasRegisterInput(reg){return REGISTER_COLUMNS.some(c=>String(reg?.[c.key]??'').trim()!=='')}
function assetSelectAfterWrite(withNewFlag,withRegister=false){return `id,barcode,central_finance_barcode,name_ar,name_en,category_ar,category_en,nursery_id,status,notes,created_at,${withNewFlag?'is_new_asset,':''}${withRegister?[...REGISTER_DB_COLUMNS,'register_updated_at'].join(',')+',':''}nurseries(name_ar,name_en)`}

function dbRequestToUi(row){
 return {
  dbId:row.id,
  id:row.request_code||String(row.id||''),
  type:row.request_type||'transfer',
  barcode:row.barcode||'',
  centralBarcode:row.central_finance_barcode||'',
  assetAr:row.asset_name_ar||row.asset_name_en||'',
  assetEn:row.asset_name_en||row.asset_name_ar||'',
  fromAr:row.from_name_ar||row.from_name_en||'',
  fromEn:row.from_name_en||row.from_name_ar||'',
  toAr:row.to_name_ar||row.to_name_en||'',
  toEn:row.to_name_en||row.to_name_ar||'',
  reasonAr:row.reason_ar||row.reason_en||'',
  reasonEn:row.reason_en||row.reason_ar||'',
  status:row.status||'pending',
  date:row.created_at?new Date(row.created_at).toLocaleDateString('en-GB'):'',
  rejectionReasonAr:row.rejection_reason_ar||row.rejection_reason_en||'',
  rejectionReasonEn:row.rejection_reason_en||row.rejection_reason_ar||'',
  decisionDate:row.decision_at?new Date(row.decision_at).toLocaleDateString('en-GB'):'',
  transportStatus:row.transport_status||'', pickupAt:row.pickup_at||null, deliveredAt:row.delivered_at||null,
  createdBy:row.created_by||null
 };
}

async function fetchAllAssetRequestRows(){
 const pageSize=1000;
 let from=0;
 let all=[];
 while(true){
  const {data,error}=await supabase.from('asset_requests')
   .select('*')
   .order('created_at',{ascending:false})
   .range(from,from+pageSize-1);
  if(error)return {data:null,error};
  const rows=data||[];
  all=all.concat(rows);
  if(rows.length<pageSize)break;
  from+=pageSize;
 }
 return {data:all,error:null};
}


function requestStatusTextFor(r, ar, t){
 if(r.status==='completed') return ar?'مكتمل — تم التسليم':'Completed — Delivered';
 if(r.status==='approved'&&r.type==='transfer'){
  if(r.transportStatus==='in_transit') return ar?'قيد النقل':'In Transit';
  if(r.transportStatus==='delivered') return ar?'تم التسليم':'Delivered';
  return ar?'معتمد — بانتظار النقل':'Approved — Awaiting Transport';
 }
 return t[r.status]||r.status;
}

export default function Assets({lang,profile}){
 const ar=lang==='ar',t=COPY[lang]||COPY.ar;
 const isAdmin=profile?.role!=='nursery';
 const canFullRegister=canSeeFullRegister(profile);
 const accountNursery=profile?.nursery||'';
 const nurseries=ar?NURSERIES_AR:NURSERIES_EN;
 const [tab,setTab]=useState('register');
 const [modal,setModal]=useState(null);
 const [rejecting,setRejecting]=useState(null);
 const [viewing,setViewing]=useState(null);
 const [historyAsset,setHistoryAsset]=useState(null);
 const [editingAsset,setEditingAsset]=useState(null);
 const [officialDocument,setOfficialDocument]=useState(null);
 const [previewNursery,setPreviewNursery]=useState(false);
 const [toast,setToast]=useState('');
 const [assets,setAssets]=useState(ASSETS);
 const [assetsLoading,setAssetsLoading]=useState(true);
 const [assetsDbReady,setAssetsDbReady]=useState(false);
 const [newFlagReady,setNewFlagReady]=useState(false);
 const [importQuestion,setImportQuestion]=useState(null);
 const [showFullRegister,setShowFullRegister]=useState(false);
 const [registerReady,setRegisterReady]=useState(null);
 const [registerImport,setRegisterImport]=useState(null);
 const registerInputRef=useRef(null);
 const [requests,setRequests]=useState([]);
 const [requestsDbReady,setRequestsDbReady]=useState(false);
 const [search,setSearch]=useState('');
 const [nurseryFilter,setNurseryFilter]=useState('');
 const [categoryFilter,setCategoryFilter]=useState('');
 const [excelImporting,setExcelImporting]=useState(false);
 const [assetPage,setAssetPage]=useState(1);
 const ASSET_PAGE_SIZE=50;
 const excelInputRef=useRef(null);

 useEffect(()=>{let alive=true;(async()=>{
  const auditFallback=rebuildAssetsFromAudit();
  try{
   const {data,error,supportsNewFlag:fetchFlag,supportsRegister}=await fetchAllAssetRows({withRegister:canFullRegister});
   if(alive&&canFullRegister)setRegisterReady(Boolean(supportsRegister));
   if(error) throw error;
   let rows=data||[];

   // Recover assets that were added in older builds where they only lived in the browser audit log.
   // We only insert barcodes that are missing from Supabase, so existing production rows are never overwritten.
   // Only an administration account (which sees every asset) may run this recovery. A nursery account only sees its own
   // assets, so every other nursery's barcode would look "missing", the insert is refused, and the screen used to fall back
   // to the few assets cached in the browser instead of the real list. A failed recovery never replaces the database rows.
   if(auditFallback.length&&isAdmin){
    try{
    const existing=new Set(rows.map(r=>normalizeBarcode(r.barcode)));
    const missing=auditFallback.filter(a=>a?.barcode&&!existing.has(normalizeBarcode(a.barcode)));
    if(missing.length){
      const {data:nurseryRows,error:nErr}=await supabase.from('nurseries').select('id,name_ar,name_en'); if(nErr) throw nErr;
      const nurseryMap=new Map();
      for(const n of nurseryRows||[]){if(n.name_ar)nurseryMap.set(n.name_ar,n.id);if(n.name_en)nurseryMap.set(n.name_en,n.id)}
      const payload=missing.map(a=>({
        barcode:String(a.barcode||'').trim(),central_finance_barcode:String(a.centralBarcode||'').trim()||null,name_ar:a.nameAr||a.nameEn||'',name_en:a.nameEn||a.nameAr||'',
        category_ar:a.categoryAr||a.categoryEn||'',category_en:a.categoryEn||a.categoryAr||'',
        nursery_id:nurseryMap.get(a.nurseryAr)||nurseryMap.get(a.nurseryEn)||a.nurseryId||null,
        status:a.status||'active',notes:a.notes||'',created_by:profile?.id||null
      })).filter(x=>x.barcode);
      if(payload.length){
        const {error:insertErr}=await supabase.from('assets').insert(payload);
        if(insertErr && insertErr.code!=='23505') throw insertErr;
        const refreshed=await fetchAllAssetRows({withRegister:canFullRegister});
        if(refreshed.error) throw refreshed.error; rows=refreshed.data||rows;
      }
    }
    }catch(recoveryError){console.warn('Local asset recovery skipped',recoveryError)}
   }
   if(alive){setAssets(rows.map(dbAssetToUi));setAssetsDbReady(true);setNewFlagReady(data!==null&&fetchFlag!==false)}
  }catch(e){
    console.warn('Assets database unavailable',e);
    if(alive){setAssets(auditFallback);setAssetsDbReady(false);notify(ar?'تعذر الاتصال بجدول الأصول. لن يتم اعتبار أي إضافة محفوظة حتى يتم إصلاح الاتصال.':'Assets database is unavailable. New assets will not be treated as saved until the connection is fixed.')}
  }finally{if(alive)setAssetsLoading(false)}
 })();return()=>{alive=false}},[profile?.id]);

 // Nursery account: scope by the linked nursery id — the same rule as the home dashboard count and database permissions —
 // so the totals always match. Name matching is only a fallback for rows without a nursery id.
 const accountNurseryId=profile?.nursery_id||null;
 const scopedAssets=useMemo(()=>{
  if(isAdmin||previewNursery)return assets;
  return assets
   .filter(a=>(accountNurseryId&&a.nurseryId)?String(a.nurseryId)===String(accountNurseryId):(a.nurseryAr===accountNursery||a.nurseryEn===accountNursery))
   .map(a=>a.nurseryAr?a:{...a,nurseryAr:accountNursery,nurseryEn:a.nurseryEn||accountNursery});
 },[assets,isAdmin,previewNursery,accountNursery,accountNurseryId]);
 async function loadRequests(){
  try{
   const {data,error}=await fetchAllAssetRequestRows();
   if(error) throw error;
   setRequests((data||[]).map(dbRequestToUi));
   setRequestsDbReady(true);
  }catch(err){
   console.warn('asset_requests load failed',err);
   setRequestsDbReady(false);
  }
 }
 useEffect(()=>{
  let alive=true;
  const run=async()=>{if(!alive)return;await loadRequests()};
  run();
  const timer=setInterval(run,15000);
  const onFocus=()=>run();
  const onSync=()=>run();
  window.addEventListener('focus',onFocus);
  window.addEventListener('saams:data-changed',onSync);
  return()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',onFocus);window.removeEventListener('saams:data-changed',onSync)};
 },[profile?.id]);

 const newAssetCount=useMemo(()=>scopedAssets.filter(isNewAsset).length,[scopedAssets]);
 const scopedRequests=useMemo(()=>isAdmin||previewNursery?requests:requests.filter(r=>r.fromAr===accountNursery||r.fromEn===accountNursery),[requests,isAdmin,previewNursery,accountNursery]);
 const nurseryFilterOptions=useMemo(()=>[...new Set(scopedAssets.map(a=>nurseryLabel(a,ar)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,ar?'ar':'en')),[scopedAssets,ar]);
 const categoryFilterOptions=useMemo(()=>[...new Set(scopedAssets.map(a=>categoryLabel(a,ar)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,ar?'ar':'en')),[scopedAssets,ar]);
 const filtered=useMemo(()=>{
  const q=search.trim().toLowerCase();
  return scopedAssets.filter(a=>{
   const nursery=nurseryLabel(a,ar)||'';
   const category=(categoryLabel(a,ar))||'';
   const registerText=canFullRegister&&a.register?REGISTER_COLUMNS.flatMap(c=>[a.register[c.key],registerValue(c.key,a.register[c.key],true)]):[];
   const matchesSearch=!q||[a.barcode,a.centralBarcode,a.nameAr,a.nameEn,assetLabel(a,false),a.nurseryAr,a.nurseryEn,nurseryLabel(a,false),a.categoryAr,a.categoryEn,englishCategory(a.categoryEn||a.categoryAr),...registerText].some(v=>String(v||'').toLowerCase().includes(q));
   const matchesNursery=!nurseryFilter||nursery===nurseryFilter;
   const matchesCategory=!categoryFilter||category===categoryFilter;
   return matchesSearch&&matchesNursery&&matchesCategory;
  });
 },[scopedAssets,search,nurseryFilter,categoryFilter,ar,canFullRegister]);
 const assetPageCount=Math.max(1,Math.ceil(filtered.length/ASSET_PAGE_SIZE));
 const safeAssetPage=Math.min(assetPage,assetPageCount);
 const pagedAssets=useMemo(()=>filtered.slice((safeAssetPage-1)*ASSET_PAGE_SIZE,safeAssetPage*ASSET_PAGE_SIZE),[filtered,safeAssetPage]);
 useEffect(()=>{setAssetPage(1)},[search,nurseryFilter,categoryFilter,previewNursery,accountNursery,tab]);
 useEffect(()=>{if(assetPage>assetPageCount)setAssetPage(assetPageCount)},[assetPage,assetPageCount]);
 useEffect(()=>{if(!isAdmin&&tab==='requests')setTab('register')},[isAdmin,tab]);
 function notify(msg){setToast(msg);setTimeout(()=>setToast(''),2600)}
 async function addAsset(form){
  const barcode=String(form.barcode||'').trim();
  const centralBarcode=String(form.centralBarcode||'').trim();
  if(!barcode){notify(ar?'الباركود الداخلي إلزامي':'Internal Barcode is required');return false}
  if(form.isNew!=='yes'&&form.isNew!=='no'){notify(ar?'حددي: هل هذا أصل جديد؟':'Please answer: is this a new asset?');return false}
  if(canFullRegister&&registerReady!==true&&hasRegisterInput(form.register)){notify(ar?'لحفظ بيانات السجل الكامل شغلي ملف 21_FULL_ASSET_REGISTER.sql أولاً.':'Run 21_FULL_ASSET_REGISTER.sql first to save full register data.');return false}
  if(form.isNew==='yes'&&!newFlagReady){notify(ar?'لتسجيل «أصل جديد» شغلي ملف 18_NEW_ASSET_FLAG.sql في Supabase أولاً.':'Run 18_NEW_ASSET_FLAG.sql in Supabase first to record new assets.');return false}
  const duplicate=assets.find(a=>normalizeBarcode(a.barcode)===normalizeBarcode(barcode)||(centralBarcode&&normalizeBarcode(a.centralBarcode)===normalizeBarcode(centralBarcode)));
  if(duplicate){notify(`${t.duplicateBarcode}: ${duplicate.barcode}${duplicate.centralBarcode?` / ${duplicate.centralBarcode}`:''} — ${nurseryLabel(duplicate,ar)}`);return false}
  const next={barcode,centralBarcode,nameAr:form.name,nameEn:form.name,nurseryAr:form.from,nurseryEn:form.from,categoryAr:form.category,categoryEn:form.category,status:'active',notes:form.notes||''};
  if(!assetsDbReady){notify(ar?'تعذر حفظ الأصل: قاعدة بيانات الأصول غير جاهزة. شغلي ملف 10_ASSETS_LIVE_DASHBOARD.sql أولاً.':'Could not save the asset: the assets database is not ready. Run 10_ASSETS_LIVE_DASHBOARD.sql first.');return false}
  const {data:nurseryRows,error:nurseryErr}=await supabase.from('nurseries').select('id,name_ar,name_en').or(`name_ar.eq.${form.from},name_en.eq.${form.from}`).limit(1);
  if(nurseryErr){notify(ar?'تعذر التحقق من الحضانة':'Could not verify the nursery');return false}
  const nurseryId=nurseryRows?.[0]?.id||null;
  if(!nurseryId){notify(ar?'تعذر حفظ الأصل: لم يتم العثور على الحضانة المحددة في قاعدة البيانات':'Could not save the asset: selected nursery was not found');return false}
  const {data,error}=await supabase.from('assets').insert({barcode,central_finance_barcode:centralBarcode||null,name_ar:form.name,name_en:form.name,category_ar:form.category,category_en:form.category,nursery_id:nurseryId,status:'active',notes:form.notes||'',created_by:profile?.id||null,...(newFlagReady?{is_new_asset:form.isNew==='yes'}:{}),...(canFullRegister&&registerReady===true&&hasRegisterInput(form.register)?registerPayloadFrom(form.register):{})}).select(assetSelectAfterWrite(newFlagReady,canFullRegister&&registerReady===true)).single();
  if(error){if(error.code==='23505'){notify(`${t.duplicateBarcode}: ${barcode}`);return false}console.error('Asset insert failed',error);notify(ar?`تعذر حفظ الأصل في قاعدة البيانات: ${error.message||'خطأ غير معروف'}`:`Could not save the asset: ${error.message||'Unknown error'}`);return false}
  const saved=dbAssetToUi(data);setAssets(x=>[saved,...x]);next.id=saved.id;next.nurseryId=saved.nurseryId;
  setModal(null);notify(t.assetSaved);recordAudit({profile,screen:'الأصول',action:form.isNew==='yes'?'إضافة أصل جديد':'إضافة أصل',actionType:'create',entityType:'asset',entityId:next.barcode,nursery:next.nurseryAr,details:next.nameAr,after:next});window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'assets'}}));return true;
 }
 async function updateAsset(form){
  if(!editingAsset)return;
  const centralBarcode=String(form.centralBarcode||'').trim();
  const duplicateCentral=assets.find(a=>(editingAsset.id?a.id!==editingAsset.id:a.barcode!==editingAsset.barcode)&&centralBarcode&&normalizeBarcode(a.centralBarcode)===normalizeBarcode(centralBarcode));
  if(duplicateCentral){notify(`${t.duplicateBarcode}: ${centralBarcode}`);return}
  const before=editingAsset; let updated={...editingAsset,centralBarcode,nameAr:form.name,nameEn:form.name,nurseryAr:form.from,nurseryEn:form.from,categoryAr:form.category,categoryEn:form.category};
  if(assetsDbReady){
   const {data:nurseryRows}=await supabase.from('nurseries').select('id,name_ar,name_en').or(`name_ar.eq.${form.from},name_en.eq.${form.from}`).limit(1); const nurseryId=nurseryRows?.[0]?.id||null;
   let q=supabase.from('assets').update({central_finance_barcode:centralBarcode||null,name_ar:form.name,name_en:form.name,category_ar:form.category,category_en:form.category,nursery_id:nurseryId,...(newFlagReady?{is_new_asset:!!form.isNew}:{}),...(canFullRegister&&registerReady===true&&form.register?registerPayloadFrom(form.register):{}),updated_at:new Date().toISOString()}); q=editingAsset.id?q.eq('id',editingAsset.id):q.eq('barcode',editingAsset.barcode);
   const {data,error}=await q.select(assetSelectAfterWrite(newFlagReady,canFullRegister&&registerReady===true)).single(); if(error){notify(ar?'تعذر تحديث الأصل':'Could not update the asset');return} updated=dbAssetToUi(data);
  }
  setAssets(x=>x.map(a=>(editingAsset.id&&a.id===editingAsset.id)||(!editingAsset.id&&a.barcode===editingAsset.barcode)?updated:a));setEditingAsset(null);notify(t.assetUpdated);recordAudit({profile,screen:'الأصول',action:'تعديل أصل',actionType:'update',entityType:'asset',entityId:updated.barcode,nursery:updated.nurseryAr,details:updated.nameAr,before,after:updated});window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'assets'}}));
 }
 async function deleteAsset(asset){
  if(!window.confirm(t.deleteConfirm))return;
  if(assetsDbReady){let q=supabase.from('assets').delete();q=asset.id?q.eq('id',asset.id):q.eq('barcode',asset.barcode);const {error}=await q;if(error){notify(ar?'تعذر حذف الأصل':'Could not delete the asset');return}}
  setAssets(x=>x.filter(a=>(asset.id?a.id!==asset.id:a.barcode!==asset.barcode)));if(historyAsset?.barcode===asset.barcode)setHistoryAsset(null);notify(t.assetDeleted);recordAudit({profile,screen:'الأصول',action:'حذف أصل',actionType:'delete',entityType:'asset',entityId:asset.barcode,nursery:asset.nurseryAr,details:asset.nameAr,before:asset});window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'assets'}}));
 }
 function downloadAssetExcelTemplate(){
  try{
   const rows=[['الباركود الداخلي','باركود المالية المركزية','اسم الأصل','التصنيف','الحضانة / الموقع الحالي','ملاحظات']];
   const ws=XLSX.utils.aoa_to_sheet(rows);
   ws['!cols']=[{wch:22},{wch:32},{wch:30},{wch:24},{wch:38},{wch:34}];
   const nurseryWs=XLSX.utils.aoa_to_sheet([['قائمة الحضانات الرسمية'],...NURSERIES_AR.map(n=>[n])]);
   nurseryWs['!cols']=[{wch:40}];
   const guideWs=XLSX.utils.aoa_to_sheet([
    ['طريقة الاستخدام'],
    ['1','كل أصل يكون في صف مستقل.'],
    ['2','لا تغيري أسماء الأعمدة أو ترتيبها.'],
    ['3','الباركود الداخلي إلزامي وفريد. باركود المالية اختياري، ويجب أن يكون فريدًا عند إضافته.'],
    ['4','اكتبي اسم الحضانة كما يظهر في ورقة «قائمة الحضانات».'],
    ['5','الملاحظات وباركود المالية اختياريان. اسم الأصل والتصنيف والحضانة والباركود الداخلي إلزامية.'],
    ['6','احفظي الملف بصيغة XLSX ثم ارفعيه من زر «رفع Excel».']
   ]);
   guideWs['!cols']=[{wch:8},{wch:75}];
   const wb=XLSX.utils.book_new();
   XLSX.utils.book_append_sheet(wb,ws,'الأصول');
   XLSX.utils.book_append_sheet(wb,nurseryWs,'قائمة الحضانات');
   XLSX.utils.book_append_sheet(wb,guideWs,'تعليمات');
   XLSX.writeFile(wb,'SAAMS_Asset_Bulk_Import_Template.xlsx',{compression:true});
   notify(t.excelTemplateMade||t.excelTemplate);
  }catch(e){
   console.error('Excel template generation failed',e);
   notify(ar?'تعذر إنشاء قالب Excel. أعيدي المحاولة.':'Could not generate the Excel template. Please try again.');
  }
 }

 async function readExcelWorkbook(file){
  const buffer=await file.arrayBuffer();
  let lastError=null;
  try{return XLSX.read(new Uint8Array(buffer),{type:'array',cellDates:false,cellText:true})}catch(e){lastError=e}
  try{
   const bytes=new Uint8Array(buffer); let binary=''; const chunk=0x8000;
   for(let i=0;i<bytes.length;i+=chunk) binary+=String.fromCharCode(...bytes.subarray(i,i+chunk));
   return XLSX.read(binary,{type:'binary',cellDates:false,cellText:true});
  }catch(e){lastError=e}
  throw new Error(`XLSX_PARSE:${lastError?.message||'Unknown Excel parsing error'}`);
 }

 async function importAssetsExcel(file){
  if(!file||!isAdmin||previewNursery)return;
  setExcelImporting(true);
  try{
   if(!/\.(xlsx|xls)$/i.test(file.name||'')) throw new Error('BAD_EXTENSION');
   const wb=await readExcelWorkbook(file);
   const ws=wb.Sheets['الأصول']||wb.Sheets[wb.SheetNames[0]];
   if(!ws) throw new Error('NO_SHEET');
   const raw=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',raw:false,blankrows:false});
   if(!Array.isArray(raw)||!raw.length) throw new Error('EMPTY_SHEET');
   const normalizeHeader=(value)=>String(value||'')
    .replace(/[\u200B-\u200D\uFEFF]/g,'')
    .replace(/[ًٌٍَُِّْـ]/g,'')
    .replace(/\*/g,'')
    .replace(/[\/\\|:_–—-]/g,' ')
    .replace(/\s+/g,' ')
    .trim()
    .toLowerCase();
   const aliases={
    barcode:['الباركود الداخلي','رقم الباركود الداخلي','رقم الباركود','الباركود','internal barcode','barcode number','barcode','asset barcode','asset code','كود الأصل','رقم الأصل'],
    centralBarcode:['باركود المالية المركزية','رقم باركود المالية المركزية','باركود المالية','central finance barcode','finance barcode','central barcode'],
    name:['اسم الأصل','اسم الاصل','الأصل','الاصل','asset name','asset'],
    category:['التصنيف','الفئة','نوع الأصل','نوع الاصل','category','asset category'],
    nursery:['الحضانة الموقع الحالي','الحضانة','الموقع الحالي','الموقع','nursery current location','nursery','current location','location'],
    notes:['ملاحظات','ملاحظة','notes','note']
   };
   const normAliases=Object.fromEntries(Object.entries(aliases).map(([k,arr])=>[k,arr.map(normalizeHeader)]));
   const findCol=(headers,names)=>headers.findIndex(h=>names.some(n=>h===n||h.includes(n)||n.includes(h)));
   let headerIndex=-1, indices=null;
   const scanLimit=Math.min(raw.length,25);
   for(let ri=0;ri<scanLimit;ri++){
    const headers=(raw[ri]||[]).map(normalizeHeader);
    const cand={
     barcode:findCol(headers,normAliases.barcode),
     centralBarcode:findCol(headers,normAliases.centralBarcode),
     name:findCol(headers,normAliases.name),
     category:findCol(headers,normAliases.category),
     nursery:findCol(headers,normAliases.nursery),
     notes:findCol(headers,normAliases.notes)
    };
    const score=['barcode','centralBarcode','name','category','nursery'].filter(k=>cand[k]>=0).length;
    if(score===5){headerIndex=ri;indices=cand;break}
   }
   // Official template fallback: columns A:E in this exact order.
   if(headerIndex<0 && raw.length>=3){
    const third=(raw[2]||[]).map(normalizeHeader);
    if(third.length>=5 && third.some(Boolean)){
     headerIndex=2; indices={barcode:0,centralBarcode:1,name:2,category:3,nursery:4,notes:5};
    }
   }
   // Simple template fallback: headers in the first row, A:E.
   if(headerIndex<0 && raw.length){
    const first=(raw[0]||[]).map(normalizeHeader);
    if(first.length>=5 && first.some(Boolean)){
     headerIndex=0; indices={barcode:0,centralBarcode:1,name:2,category:3,nursery:4,notes:5};
    }
   }
   if(headerIndex<0||!indices) throw new Error('HEADERS');
   const iBarcode=indices.barcode;
   const iCentralBarcode=indices.centralBarcode;
   const iName=indices.name;
   const iCategory=indices.category;
   const iNursery=indices.nursery;
   const iNotes=indices.notes;
   if([iBarcode,iCentralBarcode,iName,iCategory,iNursery].some(i=>i<0)) throw new Error('HEADERS');

   const sourceRows=raw.slice(headerIndex+1).map((r,idx)=>({
    excelRow:headerIndex+2+idx,
    barcode:String(r[iBarcode]||'').trim(),
    centralBarcode:String(r[iCentralBarcode]||'').trim(),
    name:String(r[iName]||'').trim(),
    category:String(r[iCategory]||'').trim(),
    nursery:String(r[iNursery]||'').trim(),
    notes:iNotes>=0?String(r[iNotes]||'').trim():''
   })).filter(r=>r.barcode||r.centralBarcode||r.name||r.category||r.nursery||r.notes);
   if(!sourceRows.length){notify(t.excelNoRows);return}
   const importKind=await new Promise(resolve=>setImportQuestion({count:sourceRows.length,resolve}));
   setImportQuestion(null);
   if(!importKind)return;
   if(importKind==='new'&&!newFlagReady){notify(ar?'لتسجيل «أصول جديدة» شغلي ملف 18_NEW_ASSET_FLAG.sql في Supabase أولاً.':'Run 18_NEW_ASSET_FLAG.sql in Supabase first to record new assets.');return}

   const {data:nurseryRows,error:nurseryErr}=await supabase.from('nurseries').select('id,name_ar,name_en').eq('active',true);
   if(nurseryErr) throw new Error(`DB_NURSERIES:${nurseryErr.message||nurseryErr.code||'error'}`);
   const nurseryMap=new Map();
   for(const n of nurseryRows||[]){
    if(n.name_ar){const raw=String(n.name_ar).trim();nurseryMap.set(raw,n.id);nurseryMap.set(normalizeNurseryForImport(raw),n.id)}
    if(n.name_en){const raw=String(n.name_en).trim();nurseryMap.set(raw,n.id);nurseryMap.set(normalizeNurseryForImport(raw),n.id)}
   }
   const seen=new Set(); const seenCentral=new Set();
   const valid=[]; const issues=[];
   for(const r of sourceRows){
    const key=normalizeBarcode(r.barcode); const centralKey=normalizeBarcode(r.centralBarcode);
    if(!r.barcode||!r.name||!r.category||!r.nursery){issues.push({row:r.excelRow,reason:ar?'بيانات إلزامية ناقصة':'Missing required data'});continue}
    if(seen.has(key)){issues.push({row:r.excelRow,reason:`${ar?'الباركود الداخلي مكرر داخل الملف':'Duplicate internal barcode in file'}: ${r.barcode}`});continue}
    if(centralKey&&seenCentral.has(centralKey)){issues.push({row:r.excelRow,reason:`${ar?'باركود المالية المركزية مكرر داخل الملف':'Duplicate Central Finance barcode in file'}: ${r.centralBarcode}`});continue}
    const normalizedNursery=normalizeNurseryForImport(r.nursery);
    const nurseryId=nurseryMap.get(normalizedNursery)||nurseryMap.get(r.nursery);
    if(!nurseryId){issues.push({row:r.excelRow,reason:`${ar?'الحضانة غير فعالة/غير موجودة بالقائمة الرسمية وتحتاج مراجعة':'Nursery is not active/in the official list and needs review'}: ${r.nursery}`});continue}
    seen.add(key); if(centralKey)seenCentral.add(centralKey);
    valid.push({excelRow:r.excelRow,barcode:r.barcode,centralBarcode:r.centralBarcode,payload:{barcode:r.barcode,central_finance_barcode:r.centralBarcode||null,name_ar:r.name,name_en:r.name,category_ar:r.category,category_en:r.category,nursery_id:nurseryId,status:'active',notes:r.notes,created_by:profile?.id||null,...(newFlagReady?{is_new_asset:importKind==='new'}:{})}});
   }
   let imported=0;
   // Production-safe Excel import:
   // 1) read the current barcodes from Supabase,
   // 2) skip only the assets that already exist,
   // 3) INSERT new assets without ON CONFLICT.
   // This avoids depending on a database UNIQUE constraint and prevents one duplicate
   // from blocking an entire Excel batch.
   const existingResult=await fetchAllAssetRows();
   if(existingResult.error) throw new Error(`DB_ASSETS:${existingResult.error.message||existingResult.error.code||'error'}`);
   if(existingResult.supportsCentralBarcode===false) throw new Error('DB_ASSETS:شغلي ملف 12_DUAL_ASSET_BARCODES.sql في Supabase أولاً لإضافة باركود المالية المركزية');
   const existingRows=existingResult.data||[];
   const existingByInternal=new Map(existingRows.map(r=>[normalizeBarcode(r.barcode),r]).filter(([k])=>k));
   const existingByCentral=new Map(existingRows.map(r=>[normalizeBarcode(r.central_finance_barcode),r]).filter(([k])=>k));
   const existingKeys=new Set(existingByInternal.keys());
   const existingCentralKeys=new Set(existingByCentral.keys());
   const pending=[];
   let updatedExisting=0;
   for(const item of valid){
    const key=normalizeBarcode(item.barcode); const centralKey=normalizeBarcode(item.centralBarcode);
    const byInternal=existingByInternal.get(key);
    const byCentral=existingByCentral.get(centralKey);
    if(byInternal){
      if(!centralKey){issues.push({row:item.excelRow,reason:ar?'الأصل موجود — لم يتم تغيير باركود المالية':'Existing asset — Central Finance barcode left unchanged'});continue}
      const currentCentral=normalizeBarcode(byInternal.central_finance_barcode);
      if(!currentCentral){
        if(byCentral && byCentral.id!==byInternal.id){
          issues.push({row:item.excelRow,reason:`${ar?'باركود المالية المركزية مرتبط بأصل آخر':'Central Finance barcode belongs to another asset'}: ${item.centralBarcode}`});
          continue;
        }
        const {error:updateErr}=await supabase.from('assets').update({central_finance_barcode:item.centralBarcode,updated_at:new Date().toISOString()}).eq('id',byInternal.id);
        if(updateErr){issues.push({row:item.excelRow,reason:`${ar?'تعذر تحديث باركود المالية المركزية':'Could not update Central Finance barcode'}: ${updateErr.message||updateErr.code||'Database error'}`});continue}
        byInternal.central_finance_barcode=item.centralBarcode;
        existingCentralKeys.add(centralKey); existingByCentral.set(centralKey,byInternal); updatedExisting++;
        continue;
      }
      if(currentCentral===centralKey){
        issues.push({row:item.excelRow,reason:`${ar?'الأصل مسجل مسبقًا بالباركودين — تم تخطيه':'Asset already exists with both barcodes — skipped'}: ${item.barcode} / ${item.centralBarcode}`});
      }else{
        issues.push({row:item.excelRow,reason:`${ar?'الباركود الداخلي مسجل مسبقًا بباركود مالية مختلف':'Internal barcode already exists with a different Central Finance barcode'}: ${item.barcode}`});
      }
      continue;
    }
    if(byCentral){
      issues.push({row:item.excelRow,reason:`${ar?'باركود المالية المركزية مسجل مسبقًا لأصل آخر':'Central Finance barcode already exists for another asset'}: ${item.centralBarcode}`});
      continue;
    }
    pending.push(item);
   }
   async function insertEntries(entries){
    if(!entries.length)return;
    const payload=entries.map(x=>x.payload);
    const {data,error}=await supabase.from('assets').insert(payload).select('id,barcode,central_finance_barcode');
    if(error){
      // Isolate the exact bad row; all other valid rows continue saving.
      if(entries.length>1){
        const mid=Math.ceil(entries.length/2);
        await insertEntries(entries.slice(0,mid));
        await insertEntries(entries.slice(mid));
        return;
      }
      const item=entries[0];
      if(error.code==='23505'){
        issues.push({row:item.excelRow,reason:`${ar?'الباركود موجود مسبقًا — تم تخطيه بدون تكرار':'Barcode already exists — skipped without duplication'}: ${item.barcode}${item.centralBarcode?` / ${item.centralBarcode}`:''}`});
        existingKeys.add(normalizeBarcode(item.barcode));
      }else{
        issues.push({row:item.excelRow,reason:`${ar?'تعذر حفظ هذا الأصل':'Could not save this asset'}: ${error.message||error.code||'Database error'}`});
      }
      return;
    }
    const rows=data||[];
    imported+=rows.length;
    for(const row of rows){ existingKeys.add(normalizeBarcode(row.barcode)); existingCentralKeys.add(normalizeBarcode(row.central_finance_barcode)); }
   }
   for(let i=0;i<pending.length;i+=200){
    await insertEntries(pending.slice(i,i+200));
   }
   const refreshed=await fetchAllAssetRows({withRegister:canFullRegister});
   if(!refreshed.error)setAssets((refreshed.data||[]).map(dbAssetToUi));
   window.dispatchEvent(new CustomEvent('saams:data-updated',{detail:{table:'assets'}}));
   const issueLines=issues.slice(0,12).map(x=>`${ar?'صف':'Row'} ${x.row}: ${x.reason}`).join('\n');
   const more=issues.length>12?`\n${ar?'... وملاحظات إضافية':'... and more issues'}: ${issues.length-12}`:'';
   window.alert(`${t.excelDone}\n\n${ar?'تمت إضافة أصول جديدة':'New assets added'}: ${imported}\n${ar?'تم استكمال باركود المالية لأصول موجودة':'Existing assets updated with Central Finance barcode'}: ${updatedExisting}\n${ar?'لم يتم الحفظ/تم التخطي':'Skipped'}: ${issues.length}${issueLines?`\n\n${issueLines}${more}`:''}`);
   if(imported||updatedExisting) recordAudit({profile,screen:'الأصول',action:importKind==='new'?'رفع أصول جديدة من Excel':'رفع أصول من Excel',actionType:'create',entityType:'asset_bulk_import',entityId:`BULK-${Date.now()}`,details:`${imported} assets imported; ${updatedExisting} existing assets updated with Central Finance barcode`});
  }catch(e){
   console.error('Excel asset import failed',e);
   const msg=String(e?.message||'');
   if(msg==='HEADERS') notify(t.excelMissingHeaders);
   else if(msg.startsWith('DB_')) notify(`${t.excelDbError||'تعذر تحميل بيانات الأصول'}: ${msg.split(':').slice(1).join(':')}`);
   else if(msg.startsWith('XLSX_PARSE:')) notify(`${t.excelBadFile} (${msg.slice(11)})`);
   else if(msg==='BAD_EXTENSION') notify(ar?'الملف يجب أن يكون بصيغة XLSX أو XLS.':'The file must be XLSX or XLS.');
   else if(msg==='EMPTY_SHEET'||msg==='NO_SHEET') notify(ar?'ملف Excel فارغ أو لا يحتوي ورقة الأصول.':'The Excel file is empty or does not contain the assets sheet.');
   else notify(`${t.excelBadFile}${msg?` — ${msg}`:''}`);
  }finally{
   setExcelImporting(false);
   if(excelInputRef.current)excelInputRef.current.value='';
  }
 }

 // Fill the administration columns from the «Consolidated Asset Register» Excel (matched by internal barcode).
 async function importRegisterExcel(file){
  if(!file||!canFullRegister)return;
  try{
   if(!/\.(xlsx|xls)$/i.test(file.name||''))throw new Error('BAD_EXTENSION');
   setRegisterImport({stage:'reading'});
   const wb=await readExcelWorkbook(file);
   const ws=wb.Sheets[wb.SheetNames[0]];
   const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true,blankrows:false});
   const parsed=parseRegisterSheet(rows);
   if(!parsed.length)throw new Error('EMPTY_SHEET');
   if(!window.confirm(ar?`سيتم تحديث بيانات الإدارة (الموقع، التمويل، التصنيفات، الوصف، الموديل، التكلفة، المورد، التواريخ، الحالة...) لـ ${parsed.length.toLocaleString('en-US')} أصل حسب الباركود الداخلي.\n\nلن يتم تغيير اسم الأصل أو الحضانة أو الباركود، ولن تُضاف أصول جديدة.\nباركود المالية المركزية يُضاف فقط للأصول التي لا تملكه.\n\nمتابعة؟`:`Administration data will be updated for ${parsed.length} assets by internal barcode. Names, nurseries and barcodes are not changed and no assets are added. Continue?`)){setRegisterImport(null);return}
   const total=parsed.length;let done=0,financeFilled=0;const unmatched=new Set();
   setRegisterImport({stage:'saving',done,total});
   for(let i=0;i<parsed.length;i+=500){
    const batch=parsed.slice(i,i+500);
    const {data,error}=await supabase.rpc('saams_apply_asset_register',{p_rows:batch});
    if(error){
     const msg=String(error.message||'');
     if(error.code==='PGRST202'||/saams_apply_asset_register/.test(msg))throw new Error('REGISTER_SQL_MISSING');
     if(/ASSET_REGISTER_FORBIDDEN/.test(msg))throw new Error('REGISTER_FORBIDDEN');
     throw error;
    }
    financeFilled+=Number(data?.finance_filled||0);
    for(const b of data?.unmatched||[])unmatched.add(normalizeBarcode(b));
    done=Math.min(total,i+batch.length);setRegisterImport({stage:'saving',done,total});
   }
   const uniqueAll=new Set(parsed.map(r=>normalizeBarcode(r.barcode)));
   const unmatchedRows=parsed.filter(r=>unmatched.has(normalizeBarcode(r.barcode)));
   const byCustomer={};for(const r of unmatchedRows){const k=r.customer_name||'—';byCustomer[k]=(byCustomer[k]||0)+1}
   const refreshed=await fetchAllAssetRows({withRegister:true});
   if(!refreshed.error){setAssets((refreshed.data||[]).map(dbAssetToUi));setRegisterReady(Boolean(refreshed.supportsRegister))}
   setRegisterImport({stage:'done',total,matched:uniqueAll.size-unmatched.size,financeFilled,unmatchedRows,byCustomer});
   setShowFullRegister(true);
   recordAudit({profile,screen:'الأصول',action:'تحديث السجل الكامل للأصول من Excel',actionType:'update',entityType:'asset_register',entityId:`REG-${Date.now()}`,details:`${uniqueAll.size-unmatched.size} أصل محدث؛ ${unmatched.size} غير موجود في النظام؛ ${financeFilled} باركود مالية مضاف`});
  }catch(e){
   console.error('Register import failed',e);
   const m=String(e?.message||'');
   const text=m==='REGISTER_HEADERS'?(ar?'أعمدة الملف لا تطابق «السجل الموحد للأصول». تأكدي أن الصف الأول فيه: Barcode, Fund Source, Main Category ...':'File columns do not match the Consolidated Asset Register.')
    :m==='REGISTER_SQL_MISSING'?(ar?'شغلي ملف 21_FULL_ASSET_REGISTER.sql في Supabase أولاً.':'Run 21_FULL_ASSET_REGISTER.sql in Supabase first.')
    :m==='REGISTER_FORBIDDEN'?(ar?'ليس لديك صلاحية «السجل الكامل للأصول».':'You do not have the full asset register permission.')
    :m==='BAD_EXTENSION'?(ar?'الملف يجب أن يكون بصيغة XLSX أو XLS.':'The file must be XLSX or XLS.')
    :(ar?`تعذر تحديث السجل: ${m||'خطأ غير معروف'}`:`Could not update the register: ${m||'Unknown error'}`);
   setRegisterImport(null);window.alert(text);
  }finally{if(registerInputRef.current)registerInputRef.current.value=''}
 }
 function downloadUnmatchedRegister(rows){
  const sheet=rows.map(r=>({'الحضانة في السجل':r.customer_name||'','الباركود الداخلي':r.barcode,'التصنيف الرئيسي':r.main_category||'','التصنيف الفرعي 2':r.sub_category_2||'','وصف الأصل':r.item_description||'','الموقع':r.site_location||''}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(sheet),'غير موجودة في النظام');
  XLSX.writeFile(wb,`SAAMS_Register_Not_In_System_${new Date().toISOString().slice(0,10)}.xlsx`);
 }

 async function addRequest(form){
  const a=assets.find(x=>normalizeBarcode(x.barcode)===normalizeBarcode(form.barcode)||normalizeBarcode(x.centralBarcode)===normalizeBarcode(form.barcode));
  const requestCode=`AST-REQ-${Date.now().toString().slice(-9)}`;
  const payload={
   request_code:requestCode,
   request_type:modal,
   asset_id:a?.id||null,
   category_ar:a?.categoryAr||form.category||null,
   category_en:a?.categoryEn||form.category||null,
   barcode:a?.barcode||form.barcode,
   central_finance_barcode:a?.centralBarcode||'',
   asset_name_ar:a?.nameAr||form.asset,
   asset_name_en:a?.nameEn||form.asset,
   from_name_ar:form.from,
   from_name_en:form.from,
   to_name_ar:modal==='transfer'?(form.to||''):null,
   to_name_en:modal==='transfer'?(form.to||''):null,
   reason_ar:form.reason,
   reason_en:form.reason,
   status:'pending',
   created_by:profile?.id||null
  };
  try{
   let {data,error}=await supabase.from('asset_requests').insert(payload).select('*').single();
   // Databases that have not run 17_ASSET_REQUESTS_REPAIR_AND_NURSERY_LINKS.sql yet have no category columns.
   if(error&&(error.code==='PGRST204'||error.code==='42703')&&/category_/.test(String(error.message||''))){
    const {category_ar,category_en,...legacyPayload}=payload;
    ({data,error}=await supabase.from('asset_requests').insert(legacyPayload).select('*').single());
   }
   if(error) throw error;
   const saved=dbRequestToUi(data);
   setRequests(x=>[saved,...x.filter(r=>r.id!==saved.id)]);
   setRequestsDbReady(true);
   setModal(null);
   notify(t.requestSent);
   recordAudit({profile,screen:'الأصول',action:modal==='transfer'?'طلب نقل أصل':modal==='surplus'?'طلب فائض أصل':'طلب إسقاط أصل',actionType:modal,entityType:'asset_request',entityId:saved.id,nursery:form.from,details:`${saved.assetAr} — ${saved.barcode}`,after:{status:'pending',to:form.to||null}});
   // Let the receiving nursery know an asset is coming to it after administration approval.
   if(modal==='transfer'&&form.to&&!EXTRA_TRANSFER_DESTINATIONS_AR.includes(form.to)&&!EXTRA_TRANSFER_DESTINATIONS_EN.includes(form.to)) recordAudit({profile,screen:'الأصول',action:'أصل وارد لحضانتكم بانتظار اعتماد الإدارة',actionType:'transfer',entityType:'asset_request_incoming',metadata:{strictNursery:true},entityId:saved.id,nursery:form.to,details:`${saved.assetAr} — ${saved.barcode} — من ${form.from}`,after:{status:'pending',from:form.from,to:form.to}});
   window.dispatchEvent(new CustomEvent('saams:data-changed',{detail:{entity:'asset_request',action:'insert'}}));
  }catch(err){
   console.error('asset request save failed',err);
   const message=[err?.message,err?.details,err?.hint].filter(Boolean).join(' — ');
   const code=err?.code?` [${err.code}]`:'';
   const setupHint=/asset_requests|schema cache|row-level security|permission denied|does not exist/i.test(message)
    ?(ar?'\n\nالحل: شغلي ملف 17_ASSET_REQUESTS_REPAIR_AND_NURSERY_LINKS.sql في Supabase ثم أعيدي المحاولة.':'\n\nFix: run 17_ASSET_REQUESTS_REPAIR_AND_NURSERY_LINKS.sql in Supabase, then try again.'):'';
   alert(ar?`تعذر إرسال الطلب إلى الإدارة.\n\nتفاصيل الخطأ${code}: ${message||'غير معروف'}${setupHint}`:`Could not send request to administration.\n\nError${code}: ${message||'Unknown'}${setupHint}`);
  }
 }
 async function approveRequest(id){
  const req=requests.find(r=>r.id===id);
  if(!req)return;
  const decisionAt=new Date().toISOString();
  try{
   const query=supabase.from('asset_requests').update({status:'approved',transport_status:req.type==='transfer'?'awaiting_pickup':null,decision_at:decisionAt,decided_by:profile?.id||null}).eq(req.dbId?'id':'request_code',req.dbId||req.id).select('*').single();
   const {data,error}=await query;
   if(error)throw error;
   const updated=dbRequestToUi(data);
   setRequests(x=>x.map(r=>r.id===id?updated:r));setViewing(null);notify(ar?'تم اعتماد الطلب بنجاح':'Request approved successfully');
   const typeAr=req.type==='transfer'?'نقل':req.type==='surplus'?'فائض':'إسقاط';
   recordAudit({profile,screen:'الأصول',action:`اعتماد طلب ${typeAr} أصل`,actionType:'approve',entityType:'asset_request',entityId:req.id,nursery:req.fromAr,details:`${req.assetAr} — ${req.barcode}`,before:{status:req.status},after:{status:'approved',decisionDate:updated.decisionDate}});
   if(req.type==='transfer'&&req.toAr&&!EXTRA_TRANSFER_DESTINATIONS_AR.includes(req.toAr)) recordAudit({profile,screen:'الأصول',action:'اعتماد نقل أصل إلى حضانتكم — بانتظار النقل',actionType:'approve',entityType:'asset_request_incoming',metadata:{strictNursery:true},entityId:req.id,nursery:req.toAr,details:`${req.assetAr} — ${req.barcode} — من ${req.fromAr}`,after:{status:'approved',from:req.fromAr,to:req.toAr}});
   window.dispatchEvent(new CustomEvent('saams:data-changed',{detail:{entity:'asset_request',action:'approve'}}));
  }catch(err){console.error(err);alert(ar?'تعذر اعتماد الطلب. حاولي مرة أخرى.':'Could not approve request.')}
 }
 function requestStatusText(r){ return requestStatusTextFor(r,ar,t); }

 async function rejectRequest(id,reason){
  const req=requests.find(r=>r.id===id);if(!req)return;
  const decisionAt=new Date().toISOString();
  try{
   const {data,error}=await supabase.from('asset_requests').update({status:'rejected',rejection_reason_ar:reason,rejection_reason_en:reason,decision_at:decisionAt,decided_by:profile?.id||null}).eq(req.dbId?'id':'request_code',req.dbId||req.id).select('*').single();
   if(error)throw error;
   const updated=dbRequestToUi(data);
   setRequests(x=>x.map(r=>r.id===id?updated:r));setRejecting(null);setViewing(null);notify(ar?'تم رفض الطلب وإضافة سبب الرفض':'Request rejected with reason');
   const typeAr=req.type==='transfer'?'نقل':req.type==='surplus'?'فائض':'إسقاط';
   recordAudit({profile,screen:'الأصول',action:`رفض طلب ${typeAr} أصل`,actionType:'reject',entityType:'asset_request',entityId:req.id,nursery:req.fromAr,details:`${req.assetAr} — ${req.barcode}`,reason,before:{status:req.status},after:{status:'rejected'}});
   window.dispatchEvent(new CustomEvent('saams:data-changed',{detail:{entity:'asset_request',action:'reject'}}));
  }catch(err){console.error(err);alert(ar?'تعذر رفض الطلب. حاولي مرة أخرى.':'Could not reject request.')}
 }
 return <section className="assets-page">
  <div className="module-heading assets-heading"><div><span className="eyebrow">SAAMS Official 3.3</span><h1>{t.title}</h1><p>{t.sub}</p></div><div className="assets-heading-actions">{isAdmin&&<button className="preview-nursery-btn" onClick={()=>setPreviewNursery(v=>!v)}>{previewNursery?t.exitPreview:t.previewNursery}</button>}<div className="role-pill">{isAdmin&&!previewNursery?t.admin:t.nursery}</div></div></div>
  <div className="asset-stat-grid">
   <article><span>◇</span><div><small>{ar?'إجمالي الأصول':'Total Assets'}</small><strong>{scopedAssets.length}</strong>{newAssetCount>0&&<em className="asset-new-count">{ar?`منها ${newAssetCount} جديد خلال 30 يومًا`:`${newAssetCount} new in the last 30 days`}</em>}</div></article>
   <article><span>⇄</span><div><small>{ar?'طلبات النقل':'Transfer Requests'}</small><strong>{scopedRequests.filter(r=>r.type==='transfer').length}</strong></div></article>
   <article><span>▱</span><div><small>{ar?'طلبات الفائض':'Surplus Requests'}</small><strong>{scopedRequests.filter(r=>r.type==='surplus').length}</strong></div></article>
   <article><span>⌫</span><div><small>{ar?'طلبات الإسقاط':'Disposal Requests'}</small><strong>{scopedRequests.filter(r=>r.type==='disposal').length}</strong></div></article>
  </div>
  <div className="asset-tabs">
   <button className={tab==='register'?'active':''} onClick={()=>setTab('register')}>{t.register}</button>
   {isAdmin&&<button className={tab==='requests'?'active':''} onClick={()=>setTab('requests')}>{t.requests}</button>}
  </div>
  {tab==='register'?<>
   <div className="asset-toolbar asset-toolbar-stacked">
    <div className="asset-filter-row">
     <div className="invoice-search asset-search-main"><span>⌕</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={isAdmin||previewNursery?(ar?'ابحثي باسم الأصل أو أي باركود أو الحضانة أو التصنيف...':'Search asset, either barcode, nursery, or category...'):(ar?'ابحثي باسم الأصل أو أي باركود أو التصنيف...':'Search asset, either barcode, or category...')}/></div>
     {isAdmin||previewNursery?<select className="asset-filter-select" value={nurseryFilter} onChange={e=>setNurseryFilter(e.target.value)}><option value="">{ar?'كل الحضانات':'All nurseries'}</option>{nurseryFilterOptions.map(n=><option key={n} value={n}>{n}</option>)}</select>:<div className="asset-nursery-fixed-filter"><small>{ar?'الحضانة':'Nursery'}</small><strong>{accountNursery||'—'}</strong></div>}
     <select className="asset-filter-select" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">{ar?'كل التصنيفات':'All categories'}</option>{categoryFilterOptions.map(c=><option key={c} value={c}>{c}</option>)}</select>
     <button type="button" className="asset-clear-filters" disabled={!search&&!nurseryFilter&&!categoryFilter} onClick={()=>{setSearch('');setNurseryFilter('');setCategoryFilter('')}}>{ar?'مسح الفلاتر':'Clear filters'}</button>
    </div>
    <div className="asset-filter-summary">{ar?`تم العثور على ${filtered.length.toLocaleString('en-US')} أصل من أصل ${scopedAssets.length.toLocaleString('en-US')}`:`Found ${filtered.length.toLocaleString('en-US')} of ${scopedAssets.length.toLocaleString('en-US')} assets`}</div>
    <div className="asset-actions">
     {(!isAdmin||previewNursery)&&<><button onClick={()=>setModal('transfer')}>⇄ {t.transfer}</button><button onClick={()=>setModal('surplus')}>▱ {t.surplus}</button><button onClick={()=>setModal('disposal')}>⌫ {t.disposal}</button></>}
     {isAdmin&&!previewNursery&&<><button type="button" className="asset-excel-template-btn" onClick={downloadAssetExcelTemplate}>⇩ {t.excelTemplate}</button><button type="button" className="asset-excel-upload-btn" disabled={excelImporting} onClick={()=>excelInputRef.current?.click()}>{excelImporting?'… '+t.excelReading:'⇧ '+t.excelUpload}</button><input ref={excelInputRef} className="asset-excel-hidden-input" type="file" accept=".xlsx,.xls" onChange={e=>e.target.files?.[0]&&importAssetsExcel(e.target.files[0])}/><button className="primary-action" onClick={()=>setModal('add')}>＋ {t.add}</button></>}
     {isAdmin&&!previewNursery&&canFullRegister&&<><button type="button" className={`asset-register-toggle ${showFullRegister?'active':''}`} onClick={()=>setShowFullRegister(v=>!v)}>{showFullRegister?(ar?'▤ العرض المختصر':'▤ Compact view'):(ar?'▦ عرض السجل الكامل':'▦ Full register view')}</button><button type="button" className="asset-register-upload" disabled={!!registerImport&&registerImport.stage!=='done'} onClick={()=>registerInputRef.current?.click()}>{registerImport?.stage==='saving'?(ar?`⏳ تحديث السجل ${registerImport.done}/${registerImport.total}`:`⏳ Updating ${registerImport.done}/${registerImport.total}`):registerImport?.stage==='reading'?(ar?'⏳ قراءة الملف...':'⏳ Reading...'):(ar?'⇧ تحديث السجل الكامل من Excel':'⇧ Update full register from Excel')}</button><input ref={registerInputRef} className="asset-excel-hidden-input" type="file" accept=".xlsx,.xls" onChange={e=>e.target.files?.[0]&&importRegisterExcel(e.target.files[0])}/></>}
    </div>
   </div>
   {isAdmin&&!previewNursery&&canFullRegister&&showFullRegister&&registerReady===false&&<div className="asset-register-note warn">{ar?'لإظهار بيانات السجل الكامل شغلي ملف 21_FULL_ASSET_REGISTER.sql في Supabase، ثم ارفعي ملف السجل من زر «تحديث السجل الكامل من Excel».':'Run 21_FULL_ASSET_REGISTER.sql in Supabase, then upload the register Excel.'}</div>}
   {isAdmin&&!previewNursery&&canFullRegister&&showFullRegister&&registerReady!==false&&!assets.some(a=>a.registerUpdatedAt)&&<div className="asset-register-note">{ar?'لا توجد بيانات سجل بعد. ارفعي ملف «السجل الموحد للأصول» من زر «تحديث السجل الكامل من Excel».':'No register data yet. Upload the Consolidated Asset Register Excel.'}</div>}
   {isAdmin&&!previewNursery&&canFullRegister&&showFullRegister?<div className="asset-list-card"><div className="asset-list-wrap asset-full-register-wrap"><table className="asset-list-table asset-full-register-table"><thead><tr><th className="sticky-col">{t.barcode}</th><th>{t.centralBarcode}</th><th>{t.asset}</th><th>{t.location}</th><th>{t.category}</th>{REGISTER_COLUMNS.map(c=><th key={c.key}>{ar?c.ar:c.en}</th>)}<th>{t.actions}</th></tr></thead><tbody>{filtered.length?pagedAssets.map((a,index)=><tr key={`full-${a.barcode}-${(safeAssetPage-1)*ASSET_PAGE_SIZE+index}`}><td className="sticky-col"><span className="asset-barcode-cell">{a.barcode}</span></td><td><span className="asset-barcode-cell central-finance-barcode">{a.centralBarcode||''}</span></td><td><button className="asset-history-link asset-name-cell" type="button" onClick={()=>setHistoryAsset(a)}>{assetLabel(a,ar)}</button>{isNewAsset(a)&&<span className="asset-new-badge">{ar?'جديد':'New'}</span>}</td><td>{nurseryLabel(a,ar)}</td><td>{categoryLabel(a,ar)}</td>{REGISTER_COLUMNS.map(c=><td key={c.key} className={`reg-${c.key}`} title={a.register?.[c.key]?String(a.register[c.key]):''}>{registerValue(c.key,a.register?.[c.key],ar)}</td>)}<td><div className="asset-row-actions"><button className="asset-edit-btn" onClick={()=>setEditingAsset(a)}>✎ {t.edit}</button><button className="asset-delete-btn" onClick={()=>deleteAsset(a)}>⌫ {t.delete}</button></div></td></tr>):<tr><td colSpan={REGISTER_COLUMNS.length+6} className="asset-empty-row">{ar?'لا توجد أصول مسجلة حاليًا':'No assets are currently registered'}</td></tr>}</tbody></table></div>{filtered.length>0&&<div className="asset-pagination"><div className="asset-pagination-summary">{ar?`عرض ${(safeAssetPage-1)*ASSET_PAGE_SIZE+1}–${Math.min(safeAssetPage*ASSET_PAGE_SIZE,filtered.length)} من ${filtered.length.toLocaleString('en-US')} أصل`:`Showing ${(safeAssetPage-1)*ASSET_PAGE_SIZE+1}–${Math.min(safeAssetPage*ASSET_PAGE_SIZE,filtered.length)} of ${filtered.length.toLocaleString('en-US')} assets`}</div><div className="asset-pagination-controls"><button type="button" disabled={safeAssetPage<=1} onClick={()=>setAssetPage(1)}>«</button><button type="button" disabled={safeAssetPage<=1} onClick={()=>setAssetPage(p=>Math.max(1,p-1))}>{ar?'السابق':'Previous'}</button><span><PageJump ar={ar} page={safeAssetPage} pageCount={assetPageCount} onChange={setAssetPage} /></span><button type="button" disabled={safeAssetPage>=assetPageCount} onClick={()=>setAssetPage(p=>Math.min(assetPageCount,p+1))}>{ar?'التالي':'Next'}</button><button type="button" disabled={safeAssetPage>=assetPageCount} onClick={()=>setAssetPage(assetPageCount)}>»</button></div></div>}</div>:
   <div className="asset-list-card"><div className="asset-list-wrap"><table className="asset-list-table"><thead><tr><th>{t.barcode}</th><th>{t.centralBarcode}</th><th>{t.asset}</th><th>{t.location}</th><th>{t.category}</th><th>{t.actions}</th></tr></thead><tbody>{filtered.length?pagedAssets.map((a,index)=><tr key={`${a.barcode}-${a.nurseryAr}-${(safeAssetPage-1)*ASSET_PAGE_SIZE+index}`}><td><span className="asset-barcode-cell">{a.barcode}</span></td><td><span className="asset-barcode-cell central-finance-barcode">{a.centralBarcode||''}</span></td><td><button className="asset-history-link asset-name-cell" type="button" onClick={()=>setHistoryAsset(a)}>{assetLabel(a,ar)}</button>{isNewAsset(a)&&<span className="asset-new-badge" title={ar?'أضيف خلال آخر 30 يومًا':'Added in the last 30 days'}>{ar?'جديد':'New'}</span>}</td><td>{nurseryLabel(a,ar)}</td><td>{categoryLabel(a,ar)}</td><td><div className="asset-row-actions">{isAdmin&&!previewNursery?<><button className="asset-edit-btn" onClick={()=>setEditingAsset(a)}>✎ {t.edit}</button><button className="asset-delete-btn" onClick={()=>deleteAsset(a)}>⌫ {t.delete}</button></>:<><button title={t.transfer} onClick={()=>setModal('transfer')}>⇄</button><button title={t.surplus} onClick={()=>setModal('surplus')}>▱</button><button title={t.disposal} onClick={()=>setModal('disposal')}>⌫</button></>}</div></td></tr>):<tr><td colSpan="6" className="asset-empty-row">{ar?'لا توجد أصول مسجلة حاليًا':'No assets are currently registered'}</td></tr>}</tbody></table></div>{filtered.length>0&&<div className="asset-pagination"><div className="asset-pagination-summary">{ar?`عرض ${(safeAssetPage-1)*ASSET_PAGE_SIZE+1}–${Math.min(safeAssetPage*ASSET_PAGE_SIZE,filtered.length)} من ${filtered.length.toLocaleString('en-US')} أصل`:`Showing ${(safeAssetPage-1)*ASSET_PAGE_SIZE+1}–${Math.min(safeAssetPage*ASSET_PAGE_SIZE,filtered.length)} of ${filtered.length.toLocaleString('en-US')} assets`}</div><div className="asset-pagination-controls"><button type="button" disabled={safeAssetPage<=1} onClick={()=>setAssetPage(1)}>«</button><button type="button" disabled={safeAssetPage<=1} onClick={()=>setAssetPage(p=>Math.max(1,p-1))}>{ar?'السابق':'Previous'}</button><span><PageJump ar={ar} page={safeAssetPage} pageCount={assetPageCount} onChange={setAssetPage} /></span><button type="button" disabled={safeAssetPage>=assetPageCount} onClick={()=>setAssetPage(p=>Math.min(assetPageCount,p+1))}>{ar?'التالي':'Next'}</button><button type="button" disabled={safeAssetPage>=assetPageCount} onClick={()=>setAssetPage(assetPageCount)}>»</button></div></div>}</div>}
  </>:<div className="invoice-table-card"><div className="invoice-table-wrap"><table className="invoice-table asset-request-table"><thead><tr><th>{ar?'رقم الطلب':'Request ID'}</th><th>{t.type}</th><th>{t.asset}</th><th>{t.barcode}</th><th>{t.centralBarcode}</th><th>{t.from}</th><th>{t.to}</th><th>{t.reason}</th><th>{t.status}</th><th>{t.date}</th><th>{t.actions}</th></tr></thead><tbody>{scopedRequests.map(r=><tr key={r.id}><td><button className="request-link" onClick={()=>setViewing(r)}>{r.id}</button></td><td><span className={`request-type ${r.type}`}>{t[r.type]}</span></td><td>{ar?r.assetAr:translateAssetName(r.assetEn,r.assetAr)}</td><td>{r.barcode}</td><td>{r.centralBarcode||''}</td><td>{ar?r.fromAr:r.fromEn}</td><td>{r.type==='transfer'?(ar?r.toAr:r.toEn):'—'}</td><td>{ar?r.reasonAr:r.reasonEn}</td><td><span className={`invoice-status ${r.status==='pending'?'review':r.status}`}>{requestStatusText(r)}</span>{r.status==='rejected'&&<small className="rejection-inline">{ar?r.rejectionReasonAr:r.rejectionReasonEn}</small>}</td><td>{r.date}</td><td><div className="request-actions-cell"><button onClick={()=>setViewing(r)}>{t.viewRequest}</button>{isAdmin&&r.status==='pending'&&<><button className="approve-request-btn" onClick={()=>approveRequest(r.id)}>✓ {t.approve}</button><button className="reject-request-btn" onClick={()=>setRejecting(r)}>✕ {t.reject}</button></>}</div></td></tr>)}</tbody></table></div></div>}
  {officialDocument&&<AssetOfficialDocument request={officialDocument} ar={ar} onClose={()=>setOfficialDocument(null)} />}
  {historyAsset&&<AssetHistory asset={historyAsset} ar={ar} showRegister={canFullRegister&&isAdmin&&!previewNursery} onClose={()=>setHistoryAsset(null)} />}
  {registerImport?.stage==='done'&&<RegisterImportResult ar={ar} result={registerImport} onDownload={()=>downloadUnmatchedRegister(registerImport.unmatchedRows)} onClose={()=>setRegisterImport(null)}/>}
  {editingAsset&&<AssetEditModal asset={editingAsset} ar={ar} t={t} nurseries={nurseries} showRegister={canFullRegister&&registerReady===true} onClose={()=>setEditingAsset(null)} onSave={updateAsset}/>}
  {modal&&<AssetModal type={modal} showRegister={modal==='add'&&canFullRegister&&registerReady===true} ar={ar} defaultNursery={accountNursery} t={t} assets={isAdmin&&!previewNursery?assets:scopedAssets} nurseries={nurseries} isAdmin={isAdmin&&!previewNursery} onClose={()=>setModal(null)} onSave={modal==='add'?addAsset:addRequest}/>}
  {viewing&&<RequestDetails request={viewing} ar={ar} t={t} isAdmin={isAdmin} onClose={()=>setViewing(null)} onApprove={()=>approveRequest(viewing.id)} onReject={()=>setRejecting(viewing)}/>}
  {rejecting&&<RejectModal request={rejecting} ar={ar} t={t} onClose={()=>setRejecting(null)} onConfirm={reason=>rejectRequest(rejecting.id,reason)}/>}
  {importQuestion&&<NewAssetQuestion ar={ar} count={importQuestion.count} onAnswer={importQuestion.resolve}/>}
  {toast&&<div className="asset-toast">✓ {toast}</div>}
 </section>
}

function AssetEditModal({asset,ar,t,nurseries,onClose,onSave,showRegister=false}){
 const [form,setForm]=useState({centralBarcode:asset.centralBarcode||'',name:ar?asset.nameAr:assetLabel(asset,false),category:categoryLabel(asset,ar),from:ar?asset.nurseryAr:nurseryLabel(asset,false),isNew:!!asset.isNewAsset,register:Object.fromEntries(REGISTER_COLUMNS.map(c=>[c.key,registerDbToInput(c.key,asset.register?.[c.key])]))});
 return <div className="invoice-overlay" onClick={onClose}><form className="asset-modal" onSubmit={e=>{e.preventDefault();onSave(form)}} onClick={e=>e.stopPropagation()}>
  <div className="drawer-header"><div><small>SAAMS Assets</small><h2>{t.editAsset}</h2></div><button type="button" onClick={onClose}>×</button></div>
  <div className="asset-form-grid">
   <label><span>{t.barcode}</span><input value={asset.barcode} readOnly className="readonly-input"/></label><label><span>{t.centralBarcode}</span><input value={form.centralBarcode} onChange={e=>setForm({...form,centralBarcode:e.target.value})}/></label>
   <label><span>{t.assetName}</span><input required autoFocus value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
   <label><span>{t.category}</span><input required value={form.category} onChange={e=>setForm({...form,category:e.target.value})}/></label>
   <label><span>{t.location}</span><select value={form.from} onChange={e=>setForm({...form,from:e.target.value})}>{nurseries.map(n=><option key={n}>{n}</option>)}</select></label>
   {showRegister&&<RegisterFields ar={ar} value={form.register} onChange={register=>setForm(f=>({...f,register}))}/>}
   <label className="wide new-asset-toggle"><input type="checkbox" checked={form.isNew} onChange={e=>setForm({...form,isNew:e.target.checked})}/><span>{ar?'أصل جديد (يُحتسب في تقارير الأصول الجديدة ويظهر للحضانة كأصل جديد)':'New asset (counted in new-asset reports and shown to the nursery as new)'}</span></label>
  </div>
  <div className="asset-modal-actions"><button type="button" className="secondary-action" onClick={onClose}>{t.cancel}</button><button className="primary-action">✓ {t.edit}</button></div>
 </form></div>
}

function AssetModal({type,ar,t,assets,nurseries,onClose,onSave,defaultNursery,isAdmin=false,showRegister=false}){
 const [form,setForm]=useState({barcode:'',centralBarcode:'',asset:'',from:defaultNursery||'',to:'',reason:'',name:'',category:'',notes:'',isNew:'',register:{registerStatus:'Active'}});
 const [lookup,setLookup]=useState(null),[camera,setCamera]=useState(false),[scanMsg,setScanMsg]=useState('');
 const [pickCategory,setPickCategory]=useState('');
 const requestCategories=useMemo(()=>{const counts=new Map();for(const a of assets){const c=categoryLabel(a,ar)||(ar?'بدون تصنيف':'Uncategorized');counts.set(c,(counts.get(c)||0)+1)}return [...counts.entries()].sort((x,y)=>x[0].localeCompare(y[0],ar?'ar':'en'))},[assets,ar]);
 const pickerAssets=useMemo(()=>{const list=pickCategory?assets.filter(a=>(categoryLabel(a,ar)||(ar?'بدون تصنيف':'Uncategorized'))===pickCategory):assets;return list.slice().sort((x,y)=>assetLabel(x,ar).localeCompare(assetLabel(y,ar),ar?'ar':'en'))},[assets,pickCategory,ar]);
 const videoRef=useRef(null),streamRef=useRef(null);
 const selected=form.barcode?assets.find(a=>normalizeBarcode(a.barcode)===normalizeBarcode(form.barcode)||normalizeBarcode(a.centralBarcode)===normalizeBarcode(form.barcode)):null;
 const transferDestinations=[...nurseries,...(ar?EXTRA_TRANSFER_DESTINATIONS_AR:EXTRA_TRANSFER_DESTINATIONS_EN)];
 const duplicateOnAdd=type==='add'?assets.find(a=>(form.barcode&&normalizeBarcode(a.barcode)===normalizeBarcode(form.barcode))||(form.centralBarcode&&normalizeBarcode(a.centralBarcode)===normalizeBarcode(form.centralBarcode))):null;
 function applyAsset(a){if(!a)return;setLookup('found');setPickCategory(c=>c&&c!==(categoryLabel(a,ar)||(ar?'بدون تصنيف':'Uncategorized'))?(categoryLabel(a,ar)||(ar?'بدون تصنيف':'Uncategorized')):c);setForm(f=>({...f,barcode:a.barcode,centralBarcode:a.centralBarcode||'',asset:assetLabel(a,ar),category:categoryLabel(a,ar),from:nurseryLabel(a,ar),to:f.to===nurseryLabel(a,ar)?'':f.to}))}
 function findAsset(){if(selected)applyAsset(selected);else setLookup('missing')}
 function handleRequestBarcode(value){
  const match=assets.find(a=>normalizeBarcode(a.barcode)===normalizeBarcode(value)||normalizeBarcode(a.centralBarcode)===normalizeBarcode(value));
  if(match){applyAsset(match);return}
  setForm(f=>({...f,barcode:value,asset:'',category:'',from:defaultNursery||f.from}));setLookup(value?'missing':null);
 }
 function chooseRequestAsset(value){const a=assets.find(x=>x.id===value||normalizeBarcode(x.barcode)===normalizeBarcode(value)||normalizeBarcode(x.centralBarcode)===normalizeBarcode(value));if(a)applyAsset(a)}
 async function decodeImage(file){
  try{if(!('BarcodeDetector' in window)){setScanMsg(t.cameraUnsupported);return}const detector=new BarcodeDetector({formats:['code_128','code_39','ean_13','ean_8','qr_code']});const bmp=await createImageBitmap(file);const codes=await detector.detect(bmp);if(codes[0]){const value=codes[0].rawValue;setForm(f=>({...f,barcode:value}));const a=assets.find(x=>normalizeBarcode(x.barcode)===normalizeBarcode(value)||normalizeBarcode(x.centralBarcode)===normalizeBarcode(value));if(a)applyAsset(a);else setLookup('missing')}else setScanMsg(ar?'لم يتم اكتشاف باركود واضح في الصورة.':'No clear barcode was detected in the image.')}catch(e){setScanMsg(t.cameraUnsupported)}
 }
 async function startCamera(){
  if(!navigator.mediaDevices?.getUserMedia||!('BarcodeDetector' in window)){setScanMsg(t.cameraUnsupported);return}
  try{const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});streamRef.current=stream;setCamera(true);setTimeout(async()=>{if(videoRef.current)videoRef.current.srcObject=stream;const detector=new BarcodeDetector({formats:['code_128','code_39','ean_13','ean_8','qr_code']});const tick=async()=>{if(!streamRef.current)return;try{const codes=await detector.detect(videoRef.current);if(codes[0]){const value=codes[0].rawValue;setForm(f=>({...f,barcode:value}));const a=assets.find(x=>normalizeBarcode(x.barcode)===normalizeBarcode(value)||normalizeBarcode(x.centralBarcode)===normalizeBarcode(value));if(a)applyAsset(a);else setLookup('missing');stopCamera();return}}catch{}requestAnimationFrame(tick)};requestAnimationFrame(tick)},150)}catch{setScanMsg(t.cameraUnsupported)}
 }
 function stopCamera(){streamRef.current?.getTracks().forEach(x=>x.stop());streamRef.current=null;setCamera(false)}
 function submit(e){e.preventDefault();if(type==='add'&&duplicateOnAdd){setLookup('duplicate');return}if(type!=='add'&&!selected)return setLookup('missing');if(type==='transfer'&&!form.to)return;onSave(form)}
 const hint=type==='transfer'?t.transferHint:type==='surplus'?t.surplusHint:type==='disposal'?t.disposalHint:'';
 return createPortal(<div className="invoice-overlay asset-request-overlay" onClick={()=>{stopCamera();onClose()}}><form className="asset-modal" onSubmit={submit} onClick={e=>e.stopPropagation()}><div className="drawer-header"><div><small>SAAMS Assets</small><h2>{type==='add'?t.add:t[type]}</h2></div><button type="button" onClick={()=>{stopCamera();onClose()}}>×</button></div>
  {type==='add'?<div className="asset-form-grid"><label><span>{t.barcode}</span><input required value={form.barcode} onChange={e=>{setForm({...form,barcode:e.target.value});setLookup(null)}}/>{duplicateOnAdd&&<div className="duplicate-asset-warning"><b>⚠ {t.duplicateBarcode}</b><span>{duplicateOnAdd.barcode} · {assetLabel(duplicateOnAdd,ar)} · {t.duplicateBarcodeDetail}: {nurseryLabel(duplicateOnAdd,ar)}</span><small>{t.duplicateBarcodeBlocked}</small></div>}</label><label><span>{t.centralBarcode}</span><input value={form.centralBarcode} onChange={e=>setForm({...form,centralBarcode:e.target.value})}/></label><label><span>{t.assetName}</span><input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label><span>{t.category}</span><input required value={form.category} onChange={e=>setForm({...form,category:e.target.value})}/></label><label><span>{t.location}</span><select value={form.from} onChange={e=>setForm({...form,from:e.target.value})}>{nurseries.map(n=><option key={n}>{n}</option>)}</select></label>{showRegister&&<RegisterFields ar={ar} value={form.register} onChange={register=>setForm(f=>({...f,register,category:f.category||(register.mainCategory?(REGISTER_SELECT_OPTIONS.mainCategory.find(o=>o.value===register.mainCategory)?.ar||''):'')}))}/>}<fieldset className="wide new-asset-question"><legend>{ar?'هل هذا أصل جديد؟':'Is this a new asset?'} <b>*</b></legend><label className={form.isNew==='yes'?'active':''}><input type="radio" name="isNew" value="yes" required checked={form.isNew==='yes'} onChange={()=>setForm({...form,isNew:'yes'})}/><span><strong>{ar?'نعم، أصل جديد':'Yes, new asset'}</strong><small>{ar?'شراء أو استلام جديد — يظهر للحضانة كأصل جديد ويُحتسب في التقارير':'Newly purchased or received — shown to the nursery as new and counted in reports'}</small></span></label><label className={form.isNew==='no'?'active':''}><input type="radio" name="isNew" value="no" checked={form.isNew==='no'} onChange={()=>setForm({...form,isNew:'no'})}/><span><strong>{ar?'لا، أصل موجود مسبقًا':'No, existing asset'}</strong><small>{ar?'تسجيل أصل موجود في الحضانة من قبل':'Registering an asset that already existed'}</small></span></label></fieldset><label className="wide"><span>{t.notes}</span><textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label></div>:<>
   <p className="request-hint">{hint}</p><div className="request-asset-pickers"><label className="nursery-asset-picker request-category-picker"><span>{ar?'١. اختاري التصنيف':'1. Choose category'}</span><select value={pickCategory} onChange={e=>setPickCategory(e.target.value)}><option value="">{ar?`كل التصنيفات (${assets.length})`:`All categories (${assets.length})`}</option>{requestCategories.map(([c,n])=><option key={c} value={c}>{c} ({n})</option>)}</select></label><label className="nursery-asset-picker"><span>{ar?(isAdmin?'٢. اختاري الأصل':'٢. اختاري الأصل من أصول الحضانة'):(isAdmin?'2. Choose asset':'2. Choose from nursery assets')}</span><select value={selected?.id||selected?.barcode||''} onChange={e=>chooseRequestAsset(e.target.value)}><option value="">{ar?`اختاري الأصل... (${pickerAssets.length})`:`Choose asset... (${pickerAssets.length})`}</option>{pickerAssets.map(a=><option key={a.id||a.barcode} value={a.id||a.barcode}>{assetLabel(a,ar)} — {a.barcode}{a.centralBarcode?` / ${a.centralBarcode}`:''}{isAdmin?` — ${nurseryLabel(a,ar)}`:''}</option>)}</select></label></div><div className="barcode-panel"><label><span>{ar?'أي باركود للأصل':'Either Asset Barcode'}</span><div className="barcode-input-row"><input required value={form.barcode} onChange={e=>handleRequestBarcode(e.target.value)} placeholder="SEA-000000"/><button type="button" onClick={findAsset}>{t.lookup}</button></div></label><div className="barcode-tools"><button type="button" onClick={startCamera}>▣ {t.scan}</button><label className="upload-barcode">⇧ {t.upload}<input type="file" accept="image/*" capture="environment" onChange={e=>e.target.files[0]&&decodeImage(e.target.files[0])}/></label></div><small>{ar?'يمكنك اختيار الأصل من القائمة أو إدخال كوده مباشرة، وسيتم تعبئة البيانات تلقائيًا.':'Choose an asset from the list or enter its code; details will fill automatically.'}</small>{scanMsg&&<div className="scan-warning">{scanMsg}</div>}{lookup==='found'&&selected&&<div className="asset-found"><b>✓ {t.found}</b><strong>{assetLabel(selected,ar)}</strong><span>{nurseryLabel(selected,ar)} · {selected.barcode}{selected.centralBarcode?` · ${selected.centralBarcode}`:''}</span></div>}{lookup==='missing'&&form.barcode&&<div className="scan-error">! {t.notFound}</div>}</div>
   {camera&&<div className="camera-box"><video ref={videoRef} autoPlay muted playsInline/><div className="scan-frame"></div><p>{t.cameraHint}</p><button type="button" onClick={stopCamera}>{t.closeCamera}</button></div>}
   <div className="asset-form-grid"><label><span>{t.asset}</span><input readOnly value={form.asset}/></label><label><span>{t.category}</span><input readOnly value={form.category}/></label><label><span>{t.from}</span>{isAdmin?<select required value={form.from} onChange={e=>setForm({...form,from:e.target.value,to:e.target.value===form.to?'':form.to})}><option value="">{ar?'اختاري الحضانة...':'Choose nursery...'}</option>{nurseries.map(n=><option key={n}>{n}</option>)}</select>:<input readOnly value={form.from||defaultNursery||''}/>}</label>{type==='transfer'&&<label><span>{t.to}</span><select required value={form.to} onChange={e=>setForm({...form,to:e.target.value})}><option value="">{ar?'اختاري الحضانة المنقول إليها...':'Choose destination nursery...'}</option>{transferDestinations.filter(n=>n!==form.from).map(n=><option key={n} value={n}>{n}</option>)}</select></label>}<label className="wide"><span>{t.reason}</span><textarea required value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label></div>
  </>}
  <div className="asset-modal-actions"><button type="button" className="secondary-action" onClick={()=>{stopCamera();onClose()}}>{t.cancel}</button><button className="primary-action" disabled={(type==='add'&&!!duplicateOnAdd)||(type!=='add'&&!selected)}>{type==='add'?t.save:t.submit}</button></div></form></div>, document.body)
}


function RequestDetails({request,ar,t,isAdmin,onClose,onApprove,onReject}){
 return <div className="invoice-overlay" onClick={onClose}><div className="asset-modal request-details-modal" onClick={e=>e.stopPropagation()}>
  <div className="drawer-header"><div><small>{t.viewRequest}</small><h2>{request.id}</h2></div><button type="button" onClick={onClose}>×</button></div>
  <div className="request-detail-badge-row"><span className={`request-type ${request.type}`}>{t[request.type]}</span><span className={`invoice-status ${request.status==='pending'?'review':request.status}`}>{requestStatusTextFor(request,ar,t)}</span></div>
  <div className="request-detail-grid">
   <div><small>{t.asset}</small><strong>{ar?request.assetAr:translateAssetName(request.assetEn,request.assetAr)}</strong></div>
   <div><small>{t.barcode}</small><strong>{request.barcode}</strong></div><div><small>{t.centralBarcode}</small><strong>{request.centralBarcode||''}</strong></div>
   <div><small>{t.from}</small><strong>{ar?request.fromAr:request.fromEn}</strong></div>
   {request.type==='transfer'&&<div><small>{t.to}</small><strong>{ar?request.toAr:request.toEn}</strong></div>}
   <div className="wide"><small>{t.reason}</small><strong>{ar?request.reasonAr:request.reasonEn}</strong></div>
   <div><small>{t.date}</small><strong>{request.date}</strong></div>
   {request.status==='rejected'&&<div className="wide rejection-detail"><small>{t.rejectionReason}</small><strong>{ar?request.rejectionReasonAr:request.rejectionReasonEn}</strong></div>}
  </div>
  {isAdmin&&request.status==='pending'&&<div className="request-decision-actions"><button className="reject-request-btn" onClick={onReject}>✕ {t.reject}</button><button className="approve-request-btn" onClick={onApprove}>✓ {t.approve}</button></div>}
 </div></div>
}

function RejectModal({request,ar,t,onClose,onConfirm}){
 const [reason,setReason]=useState('');
 return <div className="invoice-overlay" onClick={onClose}><form className="asset-modal reject-modal" onSubmit={e=>{e.preventDefault();if(reason.trim())onConfirm(reason.trim())}} onClick={e=>e.stopPropagation()}>
  <div className="drawer-header"><div><small>{request.id}</small><h2>{t.reject}</h2></div><button type="button" onClick={onClose}>×</button></div>
  <div className="reject-request-summary"><strong>{ar?request.assetAr:translateAssetName(request.assetEn,request.assetAr)}</strong><span>{request.barcode}{request.centralBarcode?` / ${request.centralBarcode}`:''}</span></div>
  <label className="reject-reason-label"><span>{t.rejectionReason}</span><textarea required autoFocus value={reason} onChange={e=>setReason(e.target.value)} placeholder={ar?'اكتبي سبب الرفض بشكل واضح ليظهر للحضانة...':'Enter a clear rejection reason for the nursery...'}/></label>
  <div className="asset-modal-actions"><button type="button" className="secondary-action" onClick={onClose}>{t.cancel}</button><button className="reject-confirm-btn" disabled={!reason.trim()}>✕ {t.confirmReject}</button></div>
 </form></div>
}


function AssetHistory({asset,ar,onClose,showRegister=false}){
 const logs=loadAuditLog().filter(x=>x.entityId===asset.barcode || x.details?.includes(asset.barcode)).filter(x=>['transfer','surplus','disposal','approve','reject','return'].includes(x.actionType));
 const fallback=[];
 const rows=logs.length?logs.slice().reverse():fallback;
 return <div className="invoice-overlay" onClick={onClose}><aside className="asset-history-modal" onClick={e=>e.stopPropagation()}>
  <div className="drawer-header"><div><small>{ar?'سجل الأصل':'Asset History'}</small><h2>{asset.barcode}</h2></div><button onClick={onClose}>×</button></div>
  <div className="asset-history-summary"><div className="asset-card-icon">◇</div><div><strong>{assetLabel(asset,ar)}</strong><span>{nurseryLabel(asset,ar)}</span><small>{ar?'الباركود الداخلي':'Internal Barcode'}: {asset.barcode} · {ar?'باركود المالية المركزية':'Central Finance Barcode'}: {asset.centralBarcode||''}</small><small>{categoryLabel(asset,ar)}</small></div></div>
  {showRegister&&asset.register&&<div className="asset-register-details"><h3>{ar?'بيانات السجل الكامل':'Full register data'}</h3><div className="asset-register-grid">{REGISTER_COLUMNS.map(c=><div key={c.key} className={c.key==='itemDescription'?'wide':''}><small>{ar?c.ar:c.en}</small><strong>{registerValue(c.key,asset.register[c.key],ar)}</strong></div>)}</div></div>}
  <div className="asset-history-note">{ar?'يعرض هذا السجل حركات النقل والفائض والإسقاط فقط.':'This history shows transfer, surplus, and disposal movements only.'}</div>
  <div className="entity-timeline asset-timeline">{rows.map((x,i)=><div key={x.id}><span>{i+1}</span><div><strong>{x.action}</strong><small>{x.date} · {x.time} · {x.user}</small><p>{x.details}</p>{x.reason&&<p className="timeline-reason">{x.reason}</p>}</div></div>)}</div>
 </aside></div>
}

function NewAssetQuestion({ar,count,onAnswer}){
 return createPortal(<div className="invoice-overlay"><div className="asset-modal new-asset-import-question" role="dialog" aria-modal="true">
  <div className="drawer-header"><div><small>{ar?'رفع أصول من Excel':'Excel asset import'}</small><h2>{ar?'هل الأصول في هذا الملف أصول جديدة؟':'Are the assets in this file new?'}</h2></div><button type="button" onClick={()=>onAnswer(null)}>×</button></div>
  <p className="request-hint">{ar?`عدد الصفوف في الملف: ${count}. سيتم فحص الملف وحفظ الأصول الصحيحة فقط.`:`Rows in file: ${count}. Only valid assets will be saved.`}</p>
  <div className="new-asset-import-choices">
   <button type="button" className="primary-action" onClick={()=>onAnswer('new')}><strong>{ar?'نعم، أصول جديدة':'Yes, new assets'}</strong><small>{ar?'شراء أو استلام جديد — تظهر للحضانة كأصول جديدة وتُحتسب في التقارير':'Newly purchased/received — shown as new and counted in reports'}</small></button>
   <button type="button" className="secondary-action" onClick={()=>onAnswer('existing')}><strong>{ar?'لا، أصول موجودة مسبقًا':'No, existing assets'}</strong><small>{ar?'تسجيل أصول موجودة في الحضانات من قبل (لا تُحتسب جديدة)':'Registering assets that already existed (not counted as new)'}</small></button>
  </div>
  <div className="asset-modal-actions"><button type="button" className="secondary-action" onClick={()=>onAnswer(null)}>{ar?'إلغاء الرفع':'Cancel import'}</button></div>
 </div></div>,document.body);
}

function RegisterImportResult({ar,result,onDownload,onClose}){
 const missing=result.unmatchedRows?.length||0;
 return createPortal(<div className="invoice-overlay" onClick={onClose}><div className="asset-modal register-import-result" onClick={e=>e.stopPropagation()}>
  <div className="drawer-header"><div><small>{ar?'السجل الكامل للأصول':'Full asset register'}</small><h2>{ar?'اكتمل تحديث السجل':'Register update complete'}</h2></div><button type="button" onClick={onClose}>×</button></div>
  <div className="register-result-stats">
   <article><small>{ar?'أصول في الملف':'Assets in file'}</small><strong>{Number(result.total).toLocaleString('en-US')}</strong></article>
   <article className="ok"><small>{ar?'تم تحديث بياناتها':'Updated'}</small><strong>{Number(result.matched).toLocaleString('en-US')}</strong></article>
   <article><small>{ar?'باركود مالية أُضيف':'Finance barcodes added'}</small><strong>{Number(result.financeFilled).toLocaleString('en-US')}</strong></article>
   <article className={missing?'warn':''}><small>{ar?'غير موجودة في النظام':'Not in the system'}</small><strong>{missing.toLocaleString('en-US')}</strong></article>
  </div>
  {missing>0&&<><p className="request-hint">{ar?'هذه الأصول موجودة في ملف السجل لكن باركودها غير مسجل في النظام، فلم تتم إضافتها:':'These register rows have barcodes that are not in the system and were not added:'}</p>
  <ul className="register-missing-list">{Object.entries(result.byCustomer||{}).sort((a,b)=>b[1]-a[1]).map(([name,count])=><li key={name}><span>{name}</span><b>{count}</b></li>)}</ul></>}
  <div className="asset-modal-actions">{missing>0&&<button type="button" className="secondary-action" onClick={onDownload}>⇩ {ar?'تنزيل قائمة غير الموجودة (Excel)':'Download missing list (Excel)'}</button>}<button type="button" className="primary-action" onClick={onClose}>{ar?'تم':'Done'}</button></div>
 </div></div>,document.body);
}

// «بيانات السجل الكامل» inside the add / edit asset card (same fields as the asset details card).
function RegisterFields({ar,value={},onChange}){
 const set=(key,v)=>onChange({...value,[key]:v});
 const field=(c)=>{
  const v=value?.[c.key]??'';
  const label=ar?c.ar:c.en;
  if(REGISTER_SELECT_OPTIONS[c.key]) return <label key={c.key}><span>{label}</span><select value={v} onChange={e=>set(c.key,e.target.value)}><option value="">{ar?'— اختاري —':'— Choose —'}</option>{REGISTER_SELECT_OPTIONS[c.key].map(o=><option key={o.value} value={o.value}>{ar?o.ar:o.value}</option>)}</select></label>;
  if(c.key==='subCategory1'||c.key==='subCategory2') return <label key={c.key}><span>{label}</span><input list="saams-sub-categories" value={v} onChange={e=>set(c.key,e.target.value)} placeholder={ar?'اختاري أو اكتبي':'Choose or type'}/></label>;
  if(c.key==='receivingDate'||c.key==='warrantyExpiry') return <label key={c.key}><span>{label}</span><input type="date" value={v} onChange={e=>set(c.key,e.target.value)}/></label>;
  if(c.key==='cost') return <label key={c.key}><span>{label}</span><input type="number" min="0" step="0.01" inputMode="decimal" value={v} onChange={e=>set(c.key,e.target.value)} placeholder="0.00"/></label>;
  if(c.key==='itemDescription') return <label key={c.key} className="wide"><span>{label}</span><textarea value={v} onChange={e=>set(c.key,e.target.value)} rows={2}/></label>;
  return <label key={c.key}><span>{label}</span><input value={v} onChange={e=>set(c.key,e.target.value)}/></label>;
 };
 return <fieldset className="wide register-fields">
  <legend>{ar?'بيانات السجل الكامل':'Full register data'} <small>{ar?'(اختياري — تظهر للإدارة فقط)':'(optional — administration only)'}</small></legend>
  <datalist id="saams-sub-categories">{SUB_CATEGORY_SUGGESTIONS.map(o=><option key={o.value} value={ar?o.ar:o.value}/>)}</datalist>
  <div className="register-fields-grid">{REGISTER_COLUMNS.map(field)}</div>
 </fieldset>;
}
