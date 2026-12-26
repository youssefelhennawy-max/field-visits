/* =====================================================================
   FORM CONFIG — the only file that changes when fields are added.
   type: text | textarea | number | date | tel | email | url | select | radio | chips
   options: list for select / radio / chips
   required: true   full: true (full width)
   title: true  → used as the visit's name in lists
   log: true    → shown as a column in the visit log
   chart: true  → select / radio / chips get a breakdown chart; number gets total & average
   ===================================================================== */
window.SECTIONS = [
  { title: 'Visit', fields: [
    { id: 'name',  label: 'Customer name', type: 'text', required: true, full: true, title: true },
    { id: 'notes', label: 'Notes',         type: 'textarea', full: true }
  ]}
];

/* Backend (Supabase project logibake-visits). The publishable key is safe in a web page:
   all data access goes through code-checked database functions. */
window.BACKEND = {
  url: 'https://adqptzeogibyzspmtikl.supabase.co',
  key: 'sb_publishable_Zi_1CUlAHbT4JbweUc5XCw_b5iXYWcM'
};
