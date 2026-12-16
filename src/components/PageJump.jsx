import { useEffect, useState } from 'react';

// «صفحة [ 5 ] من 17» — type a page number and press Enter (or leave the box) to jump to it.
export default function PageJump({ page, pageCount, onChange, ar = true }) {
  const [value, setValue] = useState(String(page));
  useEffect(() => { setValue(String(page)); }, [page]);
  function go() {
    const n = parseInt(String(value).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10);
    if (!Number.isFinite(n)) { setValue(String(page)); return; }
    const target = Math.min(Math.max(1, n), Math.max(1, pageCount));
    setValue(String(target));
    if (target !== page) onChange(target);
  }
  return (
    <span className="page-jump">
      {ar ? 'صفحة' : 'Page'}
      <input
        type="text"
        inputMode="numeric"
        dir="ltr"
        value={value}
        aria-label={ar ? 'رقم الصفحة' : 'Page number'}
        title={ar ? 'اكتبي رقم الصفحة واضغطي Enter' : 'Type a page number and press Enter'}
        onChange={(e) => setValue(e.target.value.replace(/[^0-9٠-٩]/g, '').slice(0, 5))}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go(); e.currentTarget.blur(); } if (e.key === 'Escape') { setValue(String(page)); e.currentTarget.blur(); } }}
        onBlur={go}
        style={{ width: `${Math.max(2, String(pageCount).length) + 2}ch` }}
      />
      {ar ? `من ${pageCount}` : `of ${pageCount}`}
    </span>
  );
}
